import fs from 'node:fs';
import path from 'node:path';
import { and, eq, inArray } from 'drizzle-orm';
import { config } from '../config.ts';
import { db, nowIso } from '../db/client.ts';
import {
  bookmarks,
  drafts,
  files,
  folders,
  highlights,
  items,
  itemTags,
  noteVersions,
  spaceMembers,
  tags,
} from '../db/schema.ts';
import { mutate, type Tx } from '../events.ts';
import { HttpError } from '../http.ts';
import { assertFolderInSpace, requireRole } from './access.ts';
import { newId } from './ids.ts';
import { folderPositionAtEnd, itemPositionsAtTop } from './positions.ts';

// "Move to space": folders (with everything below them, Trash included) and loose items leave one
// space for another, keeping their IDs. Because IDs stay, uploaded files (stored by item and file ID),
// cached images, history, bookmarks and public links come along without copying; only the rows'
// space changes. Tags are matched by name in the destination, and missing ones are made there.
// References between moved and unmoved notes stay as they are and may now point across spaces.
// Both spaces get change-log entries: deletes in the old one, upserts in the new one.

export type MoveToSpace = {
  spaceId: string;
  folderIds: string[];
  itemIds: string[];
  // Where it lands: a folder in the destination, or null (folders: top level, items: the Inbox).
  targetFolderId: string | null;
};

function subtree(rootIds: string[]) {
  const rows = rootIds.length ? db.select().from(folders).where(inArray(folders.id, rootIds)).all() : [];
  for (let i = 0; i < rows.length; i++) {
    rows.push(...db.select().from(folders).where(eq(folders.parentId, rows[i].id)).all());
  }
  return rows;
}

const chunked = <T>(list: T[], size = 500) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));

// Tag chips inside a note body carry their tag's ID.
function remapTagIds(body: string | null, map: Map<string, string>) {
  if (!body || map.size === 0 || !body.includes('tagId')) return body;
  return body.replace(/("tagId"\s*:\s*")([^"]+)(")/g, (whole, start, id, end) =>
    map.has(id) ? `${start}${map.get(id)}${end}` : whole
  );
}

export function moveToSpace(actorId: string, input: MoveToSpace) {
  const destination = input.spaceId;
  requireRole(actorId, destination, 'editor');
  if (input.folderIds.length + input.itemIds.length === 0) throw new HttpError(422, 'Nothing to move');

  const roots = input.folderIds.length
    ? db.select().from(folders).where(inArray(folders.id, input.folderIds)).all()
    : [];
  const chosenItems = input.itemIds.length ? db.select().from(items).where(inArray(items.id, input.itemIds)).all() : [];
  if (roots.length !== new Set(input.folderIds).size) throw new HttpError(404, 'Folder not found');
  if (chosenItems.length !== new Set(input.itemIds).size) throw new HttpError(404, 'Item not found');
  const sources = new Set([...roots.map((f) => f.spaceId), ...chosenItems.map((i) => i.spaceId)]);
  if (sources.size !== 1) throw new HttpError(422, 'Move things from one space at a time');
  const [source] = sources;
  requireRole(actorId, source, 'editor');
  if (source === destination) throw new HttpError(422, 'That’s already in this space');
  if (roots.some((f) => f.deletedAt) || chosenItems.some((i) => i.deletedAt)) {
    throw new HttpError(422, 'Restore it from the Trash before moving it');
  }
  assertFolderInSpace(input.targetFolderId, destination);
  if (input.targetFolderId) {
    const target = db.select().from(folders).where(eq(folders.id, input.targetFolderId)).get()!;
    if (target.deletedAt) throw new HttpError(422, 'That folder is in the Trash');
  }

  // A folder inside another chosen folder goes with it; so does an item inside a chosen folder.
  const tree = subtree(roots.map((f) => f.id));
  const folderIds = [...new Set(tree.map((f) => f.id))];
  const inTree = new Set(folderIds);
  const topFolders = roots.filter((f) => !f.parentId || !inTree.has(f.parentId));
  const looseItems = chosenItems.filter((item) => !item.folderId || !inTree.has(item.folderId));
  const treeItems = folderIds.length
    ? chunked(folderIds).flatMap((ids) => db.select().from(items).where(inArray(items.folderId, ids)).all())
    : [];
  const allItems = [...new Map([...treeItems, ...looseItems].map((item) => [item.id, item])).values()];
  const itemIds = allItems.map((item) => item.id);
  const highlightIds = chunked(itemIds).flatMap((ids) =>
    db.select({ id: highlights.id }).from(highlights).where(inArray(highlights.itemId, ids)).all()
  );
  const itemTagRows = chunked(itemIds).flatMap((ids) =>
    db.select().from(itemTags).where(inArray(itemTags.itemId, ids)).all()
  );

  // Tags by name: reuse the destination's, make the missing ones (top level, same colour).
  const usedTagIds = [...new Set(itemTagRows.map((row) => row.tagId))];
  const usedTags = usedTagIds.length ? db.select().from(tags).where(inArray(tags.id, usedTagIds)).all() : [];
  const destTags = new Map(
    db
      .select()
      .from(tags)
      .where(eq(tags.spaceId, destination))
      .all()
      .map((tag) => [tag.title.toLowerCase(), tag.id])
  );
  const tagMap = new Map<string, string>();
  const newTags: (typeof tags.$inferInsert)[] = [];
  const now = nowIso();
  for (const tag of usedTags) {
    const key = tag.title.toLowerCase();
    let id = destTags.get(key);
    if (!id) {
      id = newId();
      destTags.set(key, id);
      newTags.push({
        id,
        spaceId: destination,
        parentId: null,
        title: tag.title,
        color: tag.color,
        createdAt: now,
        updatedAt: now,
      });
    }
    tagMap.set(tag.id, id);
  }

  const docIds = [...folderIds, ...itemIds];
  mutate(destination, actorId, (tx: Tx, touch) => {
    const both = (entity: 'folder' | 'item' | 'highlight', id: string) => {
      touch({ entity, id, op: 'delete', spaceId: source });
      touch({ entity, id });
    };
    for (const tag of newTags) {
      tx.insert(tags).values(tag).run();
      touch({ entity: 'tag', id: tag.id! });
    }

    for (const folder of tree) {
      const isTop = topFolders.some((f) => f.id === folder.id);
      tx.update(folders)
        .set({
          spaceId: destination,
          body: remapTagIds(folder.body, tagMap),
          ...(isTop
            ? { parentId: input.targetFolderId, position: folderPositionAtEnd(tx, destination, input.targetFolderId) }
            : {}),
          updatedAt: now,
        })
        .where(eq(folders.id, folder.id))
        .run();
      both('folder', folder.id);
    }

    const loose = new Set(looseItems.map((item) => item.id));
    const positions = itemPositionsAtTop(tx, destination, input.targetFolderId, looseItems.length);
    let next = 0;
    for (const item of allItems) {
      tx.update(items)
        .set({
          spaceId: destination,
          body: remapTagIds(item.body, tagMap),
          ...(loose.has(item.id) ? { folderId: input.targetFolderId, position: positions[next++] } : {}),
          updatedAt: now,
        })
        .where(eq(items.id, item.id))
        .run();
      both('item', item.id);
    }

    for (const ids of chunked(itemIds)) {
      tx.update(highlights).set({ spaceId: destination }).where(inArray(highlights.itemId, ids)).run();
      tx.update(files).set({ spaceId: destination }).where(inArray(files.itemId, ids)).run();
      tx.delete(itemTags).where(inArray(itemTags.itemId, ids)).run();
    }
    for (const row of itemTagRows) {
      tx.insert(itemTags)
        .values({ itemId: row.itemId, tagId: tagMap.get(row.tagId)! })
        .onConflictDoNothing()
        .run();
    }
    for (const { id } of highlightIds) both('highlight', id);

    // History and bookmarks follow their note.
    for (const ids of chunked(docIds)) {
      tx.update(noteVersions).set({ spaceId: destination }).where(inArray(noteVersions.docId, ids)).run();
      tx.update(bookmarks).set({ spaceId: destination }).where(inArray(bookmarks.docId, ids)).run();
    }
    // Private drafts of people who aren't in the new space go.
    if (folderIds.length) {
      const members = tx
        .select({ userId: spaceMembers.userId })
        .from(spaceMembers)
        .where(eq(spaceMembers.spaceId, destination))
        .all()
        .map((row) => row.userId);
      for (const ids of chunked(folderIds)) {
        const stale = tx
          .select({ folderId: drafts.folderId, userId: drafts.userId })
          .from(drafts)
          .where(inArray(drafts.folderId, ids))
          .all()
          .filter((row) => !members.includes(row.userId));
        for (const row of stale) {
          tx.delete(drafts)
            .where(and(eq(drafts.folderId, row.folderId), eq(drafts.userId, row.userId)))
            .run();
        }
      }
    }
  });

  // Uploaded covers live under the space's directory.
  for (const folder of tree) {
    const from = path.join(config.coverDir, source, folder.id);
    if (!fs.existsSync(from)) continue;
    const to = path.join(config.coverDir, destination, folder.id);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.rmSync(to, { recursive: true, force: true });
    try {
      fs.renameSync(from, to);
    } catch {
      fs.cpSync(from, to, { recursive: true });
      fs.rmSync(from, { recursive: true, force: true });
    }
  }

  return {
    sourceSpaceId: source,
    folders: folderIds.length,
    items: itemIds.length,
    tagsCreated: newTags.length,
  };
}
