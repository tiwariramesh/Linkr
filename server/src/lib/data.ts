import { and, desc, eq, gt, inArray, max, sql } from 'drizzle-orm';
import { db } from '../db/client.ts';
import {
  changes,
  files,
  folders,
  highlights,
  items,
  itemTags,
  spaceMembers,
  spaces,
  tags,
  taskLists,
  tasks,
  user,
} from '../db/schema.ts';

type ItemRow = typeof items.$inferSelect;
type FolderRow = typeof folders.$inferSelect;
type TagRow = typeof tags.$inferSelect;
type SpaceRow = typeof spaces.$inferSelect;
type FileRow = typeof files.$inferSelect;
type HighlightRow = typeof highlights.$inferSelect;
type TaskRow = typeof tasks.$inferSelect;
type TaskListRow = typeof taskLists.$inferSelect;

// ---- Wire format (what the web app receives) ----

export const spaceWire = (space: SpaceRow, role: string) => ({
  id: space.id,
  name: space.name,
  icon: space.icon,
  color: space.color,
  kind: space.kind,
  shows: space.shows,
  primary: space.primary,
  role,
  createdAt: space.createdAt,
  updatedAt: space.updatedAt,
});

export const folderWire = (folder: FolderRow) => ({
  id: folder.id,
  spaceId: folder.spaceId,
  parentId: folder.parentId,
  title: folder.title,
  description: folder.description,
  cover: folder.cover,
  icon: folder.icon,
  color: folder.color,
  position: folder.position,
  sessionDate: folder.sessionDate,
  term: folder.term,
  view: folder.view ?? {},
  body: folder.body,
  notes: folder.notes,
  pinned: folder.pinned,
  archivedAt: folder.archivedAt,
  deletedAt: folder.deletedAt,
  copiedFrom: folder.copiedFrom,
  shareToken: folder.shareToken,
  shareNotes: folder.shareNotes,
  createdAt: folder.createdAt,
  updatedAt: folder.updatedAt,
});

export const itemWire = (item: ItemRow, tagIds: string[], file: FileRow | undefined) => ({
  id: item.id,
  spaceId: item.spaceId,
  folderId: item.folderId,
  kind: item.kind,
  title: item.title,
  url: item.url,
  description: item.description,
  notes: item.notes,
  body: item.body,
  image: item.image,
  favicon: item.favicon,
  siteName: item.siteName,
  color: item.color,
  pinned: item.pinned,
  position: item.position,
  fetchStatus: item.fetchStatus,
  frameable: item.frameable,
  file: file ? { id: file.id, name: file.name, mime: file.mime, size: file.size } : null,
  tagIds,
  createdBy: item.createdBy,
  createdAt: item.createdAt,
  updatedAt: item.updatedAt,
  deletedAt: item.deletedAt,
});

export const tagWire = (tag: TagRow) => ({
  id: tag.id,
  spaceId: tag.spaceId,
  parentId: tag.parentId,
  title: tag.title,
  color: tag.color,
});

export const highlightWire = (highlight: HighlightRow) => ({
  id: highlight.id,
  spaceId: highlight.spaceId,
  itemId: highlight.itemId,
  quote: highlight.quote,
  prefix: highlight.prefix,
  suffix: highlight.suffix,
  start: highlight.start,
  color: highlight.color,
  comment: highlight.comment,
  page: highlight.page,
  rects: highlight.rects,
  createdBy: highlight.createdBy,
  createdAt: highlight.createdAt,
  updatedAt: highlight.updatedAt,
});

export const taskListWire = (list: TaskListRow) => ({
  id: list.id,
  spaceId: list.spaceId,
  title: list.title,
  color: list.color,
  position: list.position,
  createdAt: list.createdAt,
  updatedAt: list.updatedAt,
});

export const taskWire = (task: TaskRow) => ({
  id: task.id,
  spaceId: task.spaceId,
  listId: task.listId,
  title: task.title,
  notes: task.notes,
  priority: task.priority,
  dueDate: task.dueDate,
  dueTime: task.dueTime,
  estimate: task.estimate,
  doneAt: task.doneAt,
  position: task.position,
  checklist: task.checklist,
  repeat: task.repeat,
  links: task.links,
  source: task.source,
  spent: task.spent,
  remindTime: task.remindTime,
  assigneeId: task.assigneeId,
  createdBy: task.createdBy,
  createdAt: task.createdAt,
  updatedAt: task.updatedAt,
});

function tagIdsFor(itemIds: string[]) {
  const map = new Map<string, string[]>();
  if (itemIds.length === 0) return map;
  // SQLite caps bound parameters; chunk large requests.
  for (let i = 0; i < itemIds.length; i += 500) {
    const rows = db
      .select()
      .from(itemTags)
      .where(inArray(itemTags.itemId, itemIds.slice(i, i + 500)))
      .all();
    for (const row of rows) map.set(row.itemId, [...(map.get(row.itemId) ?? []), row.tagId]);
  }
  return map;
}

function filesFor(fileIds: string[]) {
  const map = new Map<string, FileRow>();
  for (let i = 0; i < fileIds.length; i += 500) {
    const rows = db
      .select()
      .from(files)
      .where(inArray(files.id, fileIds.slice(i, i + 500)))
      .all();
    for (const row of rows) map.set(row.id, row);
  }
  return map;
}

export function itemsWire(rows: ItemRow[]) {
  const tagMap = tagIdsFor(rows.map((row) => row.id));
  const fileMap = filesFor(rows.flatMap((row) => (row.fileId ? [row.fileId] : [])));
  return rows.map((row) => itemWire(row, tagMap.get(row.id) ?? [], row.fileId ? fileMap.get(row.fileId) : undefined));
}

export function getItemWire(itemId: string) {
  const row = db.select().from(items).where(eq(items.id, itemId)).get();
  return row ? itemsWire([row])[0] : null;
}

// ---- Spaces for a user ----

export function userSpaces(userId: string) {
  const rows = db
    .select({ space: spaces, role: spaceMembers.role })
    .from(spaceMembers)
    .innerJoin(spaces, eq(spaces.id, spaceMembers.spaceId))
    .where(eq(spaceMembers.userId, userId))
    .orderBy(spaces.createdAt)
    .all();
  // Who is in each space, for the avatars in the switcher (owners first, then by joining).
  const people = new Map<string, { userId: string; username: string }[]>();
  const ids = rows.map((row) => row.space.id);
  if (ids.length) {
    const found = db
      .select({
        spaceId: spaceMembers.spaceId,
        userId: user.id,
        username: user.username,
        name: user.name,
        display: user.displayUsername,
      })
      .from(spaceMembers)
      .innerJoin(user, eq(user.id, spaceMembers.userId))
      .where(inArray(spaceMembers.spaceId, ids))
      .orderBy(sql`${spaceMembers.role} = 'owner' desc`, spaceMembers.createdAt)
      .all();
    for (const row of found) {
      const list = people.get(row.spaceId) ?? [];
      list.push({ userId: row.userId, username: row.display ?? row.username ?? row.name });
      people.set(row.spaceId, list);
    }
  }
  return rows.map(({ space, role }) => {
    const members = people.get(space.id) ?? [];
    return { ...spaceWire(space, role), memberCount: members.length, members: members.slice(0, 5) };
  });
}

export function currentSeq(spaceId: string): number {
  return (
    db
      .select({ seq: max(changes.seq) })
      .from(changes)
      .where(eq(changes.spaceId, spaceId))
      .get()?.seq ?? 0
  );
}

// ---- Sync ----

// Everything a device needs to show a space, including trashed rows (for the Trash view).
export function spaceSnapshot(spaceId: string) {
  const seq = currentSeq(spaceId);
  return {
    seq,
    folders: db.select().from(folders).where(eq(folders.spaceId, spaceId)).all().map(folderWire),
    items: itemsWire(db.select().from(items).where(eq(items.spaceId, spaceId)).orderBy(desc(items.createdAt)).all()),
    tags: db.select().from(tags).where(eq(tags.spaceId, spaceId)).all().map(tagWire),
    highlights: db.select().from(highlights).where(eq(highlights.spaceId, spaceId)).all().map(highlightWire),
    taskLists: db.select().from(taskLists).where(eq(taskLists.spaceId, spaceId)).all().map(taskListWire),
    tasks: db.select().from(tasks).where(eq(tasks.spaceId, spaceId)).all().map(taskWire),
  };
}

// Current state of every row that changed after `since`. Rows that no longer exist are reported as deleted.
export function changesSince(spaceId: string, since: number) {
  const touched = db
    .selectDistinct({ entity: changes.entity, id: changes.entityId })
    .from(changes)
    .where(and(eq(changes.spaceId, spaceId), gt(changes.seq, since)))
    .all();
  const ids = {
    space: [] as string[],
    folder: [] as string[],
    item: [] as string[],
    tag: [] as string[],
    highlight: [] as string[],
    task: [] as string[],
    taskList: [] as string[],
  };
  for (const row of touched) ids[row.entity].push(row.id);

  const found = {
    // Only rows still in this space: one moved to another space reads as deleted here.
    folders: ids.folder.length
      ? db
          .select()
          .from(folders)
          .where(and(inArray(folders.id, ids.folder), eq(folders.spaceId, spaceId)))
          .all()
      : [],
    items: ids.item.length
      ? db
          .select()
          .from(items)
          .where(and(inArray(items.id, ids.item), eq(items.spaceId, spaceId)))
          .all()
      : [],
    tags: ids.tag.length
      ? db
          .select()
          .from(tags)
          .where(and(inArray(tags.id, ids.tag), eq(tags.spaceId, spaceId)))
          .all()
      : [],
    highlights: ids.highlight.length
      ? db
          .select()
          .from(highlights)
          .where(and(inArray(highlights.id, ids.highlight), eq(highlights.spaceId, spaceId)))
          .all()
      : [],
    tasks: ids.task.length
      ? db
          .select()
          .from(tasks)
          .where(and(inArray(tasks.id, ids.task), eq(tasks.spaceId, spaceId)))
          .all()
      : [],
    taskLists: ids.taskList.length
      ? db
          .select()
          .from(taskLists)
          .where(and(inArray(taskLists.id, ids.taskList), eq(taskLists.spaceId, spaceId)))
          .all()
      : [],
  };
  const foundTasks = ids.task.length
    ? db
        .select()
        .from(tasks)
        .where(and(inArray(tasks.id, ids.task), eq(tasks.spaceId, spaceId)))
        .all()
    : [];
  const foundLists = ids.taskList.length
    ? db
        .select()
        .from(taskLists)
        .where(and(inArray(taskLists.id, ids.taskList), eq(taskLists.spaceId, spaceId)))
        .all()
    : [];
  const missing = (requested: string[], rows: { id: string }[]) => {
    const present = new Set(rows.map((row) => row.id));
    return requested.filter((id) => !present.has(id));
  };
  const space = ids.space.length ? db.select().from(spaces).where(eq(spaces.id, spaceId)).get() : undefined;

  return {
    seq: currentSeq(spaceId),
    space: space ? { id: space.id, name: space.name, icon: space.icon, color: space.color, kind: space.kind } : null,
    folders: found.folders.map(folderWire),
    items: itemsWire(found.items),
    tags: found.tags.map(tagWire),
    highlights: found.highlights.map(highlightWire),
    tasks: found.tasks.map(taskWire),
    taskLists: found.taskLists.map(taskListWire),
    deleted: {
      folders: missing(ids.folder, found.folders),
      items: missing(ids.item, found.items),
      tags: missing(ids.tag, found.tags),
      highlights: missing(ids.highlight, found.highlights),
      tasks: missing(ids.task, found.tasks),
      taskLists: missing(ids.taskList, found.taskLists),
    },
  };
}
