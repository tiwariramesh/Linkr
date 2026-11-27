import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { generateNKeysBetween } from 'fractional-indexing';
import { z } from 'zod';
import { db, nowIso } from '../db/client.ts';
import { folders, items, itemTags } from '../db/schema.ts';
import { mutate } from '../events.ts';
import { HttpError } from '../http.ts';
import { assertFolderInSpace, assertTagsInSpace } from './access.ts';
import { documentSchema, idSchema } from './ids.ts';
import { folderPositionAtEnd } from './positions.ts';

// Markdown and Obsidian vaults are read and converted in the browser (it has the editor that turns
// Markdown into notes); it then sends the folders and notes here a batch at a time. IDs are chosen
// by the browser, so links between notes can be written before the notes exist.

const timestamp = z.iso.datetime({ offset: true });

export const noteBatchSchema = z.object({
  // Parents come before their children (or already exist).
  folders: z
    .array(z.object({ id: idSchema, parentId: idSchema.nullable(), title: z.string().trim().min(1).max(200) }))
    .max(500)
    .default([]),
  notes: z
    .array(
      z.object({
        id: idSchema,
        folderId: idSchema.nullable(),
        title: z.string().trim().min(1).max(1000),
        body: documentSchema,
        notes: z.string().max(200_000),
        tagIds: z.array(idSchema).max(200).default([]),
        createdAt: timestamp.optional(),
        updatedAt: timestamp.optional(),
      })
    )
    .max(200)
    .default([]),
});
export type NoteBatch = z.infer<typeof noteBatchSchema>;

export function importNoteBatch(userId: string, spaceId: string, batch: NoteBatch) {
  const folderIds = batch.folders.map((folder) => folder.id);
  const noteIds = batch.notes.map((note) => note.id);
  if (new Set(folderIds).size !== folderIds.length || new Set(noteIds).size !== noteIds.length) {
    throw new HttpError(422, 'The same ID is used twice');
  }
  if (
    (folderIds.length && db.select({ id: folders.id }).from(folders).where(inArray(folders.id, folderIds)).get()) ||
    (noteIds.length && db.select({ id: items.id }).from(items).where(inArray(items.id, noteIds)).get())
  ) {
    throw new HttpError(409, 'Some of these notes or folders were already imported');
  }
  // Every folder named must be in this space: one made earlier, or one in this batch.
  const incoming = new Set<string>();
  for (const folder of batch.folders) {
    if (folder.parentId && !incoming.has(folder.parentId)) assertFolderInSpace(folder.parentId, spaceId);
    incoming.add(folder.id);
  }
  for (const folderId of new Set(batch.notes.map((note) => note.folderId)))
    if (folderId && !incoming.has(folderId)) assertFolderInSpace(folderId, spaceId);
  assertTagsInSpace([...new Set(batch.notes.flatMap((note) => note.tagIds))], spaceId);

  const now = nowIso();
  mutate(spaceId, userId, (tx, touch) => {
    for (const folder of batch.folders) {
      tx.insert(folders)
        .values({
          id: folder.id,
          spaceId,
          parentId: folder.parentId,
          title: folder.title,
          position: folderPositionAtEnd(tx, spaceId, folder.parentId),
          createdBy: userId,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      touch({ entity: 'folder', id: folder.id });
    }
    // Notes go after what is already in their folder, in the order sent.
    const byFolder = new Map<string | null, NoteBatch['notes']>();
    for (const note of batch.notes) byFolder.set(note.folderId, [...(byFolder.get(note.folderId) ?? []), note]);
    for (const [folderId, notes] of byFolder) {
      const last = tx
        .select({ position: items.position })
        .from(items)
        .where(and(eq(items.spaceId, spaceId), folderId ? eq(items.folderId, folderId) : isNull(items.folderId)))
        .orderBy(desc(items.position))
        .limit(1)
        .get();
      const positions = generateNKeysBetween(last?.position || null, null, notes.length);
      notes.forEach((note, index) => {
        tx.insert(items)
          .values({
            id: note.id,
            spaceId,
            folderId,
            kind: 'note',
            title: note.title,
            body: note.body,
            notes: note.notes,
            position: positions[index],
            createdBy: userId,
            createdAt: note.createdAt ?? now,
            updatedAt: note.updatedAt ?? now,
          })
          .run();
        const tagIds = [...new Set(note.tagIds)];
        if (tagIds.length)
          tx.insert(itemTags)
            .values(tagIds.map((tagId) => ({ itemId: note.id, tagId })))
            .run();
        touch({ entity: 'item', id: note.id });
      });
    }
  });
  return { folders: batch.folders.length, notes: batch.notes.length };
}
