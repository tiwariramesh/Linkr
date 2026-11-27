import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { db, nowIso } from '../db/client.ts';
import { folders, items, noteBlockAttrs, noteBlocks, noteVersions, user } from '../db/schema.ts';
import { mutate } from '../events.ts';
import { HttpError, type AppEnv } from '../http.ts';
import { loadFolder, loadItem, requireRole, type Role } from '../lib/access.ts';
import { idSchema } from '../lib/ids.ts';
import { keepLatestVersion, recordVersion } from '../lib/note-history.ts';
import { MAX_ATTR_KEY, MAX_ATTR_VALUE, type DocKind } from '../lib/note-index.ts';
import { liveDocs } from './notes.ts';

// Note history (earlier versions of a note, kept by lib/note-history.ts; compare and restore) and
// finding blocks by their properties (indexed by lib/note-index.ts).

const kindSchema = z.enum(['item', 'folder']);
const versionId = z.coerce.number().int().positive();

function loadDoc(userId: string, kind: DocKind, id: string, minimum: Role) {
  const row = kind === 'item' ? loadItem(userId, id, minimum) : loadFolder(userId, id, minimum);
  return { spaceId: row.spaceId };
}

function docParams(c: { req: { param: (name: string) => string } }) {
  return { kind: kindSchema.parse(c.req.param('kind')), id: idSchema.parse(c.req.param('id')) };
}

const versionFields = {
  id: noteVersions.id,
  savedAt: noteVersions.savedAt,
  startedAt: noteVersions.startedAt,
  reason: noteVersions.reason,
  restoredFrom: noteVersions.restoredFrom,
  kept: noteVersions.kept,
  size: noteVersions.size,
  notes: noteVersions.notes,
  authorId: noteVersions.authorId,
  authorName: user.name,
};
type VersionRow = { notes: string; authorId: string | null; authorName: string | null } & Record<string, unknown>;

const describe = ({ notes, authorId, authorName, ...row }: VersionRow) => ({
  ...row,
  author: authorId ? { id: authorId, name: authorName ?? 'Someone' } : null,
  // The first line, to tell versions apart at a glance.
  preview: notes.trim().split('\n')[0].slice(0, 140),
  words: notes.trim() ? notes.trim().split(/\s+/).length : 0,
});

export const historyRoutes = new Hono<AppEnv>()
  // A note's versions, newest first (without their bodies).
  .get('/notes/:kind/:id/versions', (c) => {
    const { kind, id } = docParams(c);
    loadDoc(c.var.user.id, kind, id, 'viewer');
    const rows = db
      .select(versionFields)
      .from(noteVersions)
      .leftJoin(user, eq(user.id, noteVersions.authorId))
      .where(and(eq(noteVersions.docKind, kind), eq(noteVersions.docId, id)))
      .orderBy(desc(noteVersions.id))
      .all();
    return c.json({ versions: rows.map(describe) });
  })
  .get('/notes/:kind/:id/versions/:versionId', (c) => {
    const { kind, id } = docParams(c);
    loadDoc(c.var.user.id, kind, id, 'viewer');
    const row = db
      .select({ ...versionFields, body: noteVersions.body })
      .from(noteVersions)
      .leftJoin(user, eq(user.id, noteVersions.authorId))
      .where(
        and(
          eq(noteVersions.id, versionId.parse(c.req.param('versionId'))),
          eq(noteVersions.docKind, kind),
          eq(noteVersions.docId, id)
        )
      )
      .get();
    if (!row) throw new HttpError(404, 'That version isn’t in this note’s history');
    return c.json({ ...describe(row), body: row.body, notes: row.notes });
  })
  // Puts a version back. It's an ordinary edit (synced, indexed, logged); the note as it was just
  // before is kept in the history, so a restore can itself be undone.
  .post('/notes/:kind/:id/versions/:versionId/restore', (c) => {
    const { kind, id } = docParams(c);
    const userId = c.var.user.id;
    const doc = loadDoc(userId, kind, id, 'editor');
    const version = db
      .select({ id: noteVersions.id, body: noteVersions.body, notes: noteVersions.notes })
      .from(noteVersions)
      .where(
        and(
          eq(noteVersions.id, versionId.parse(c.req.param('versionId'))),
          eq(noteVersions.docKind, kind),
          eq(noteVersions.docId, id)
        )
      )
      .get();
    if (!version) throw new HttpError(404, 'That version isn’t in this note’s history');
    mutate(doc.spaceId, userId, (tx, touch) => {
      keepLatestVersion(tx, kind, id);
      const fields = { body: version.body, notes: version.notes, updatedAt: nowIso() };
      if (kind === 'item') tx.update(items).set(fields).where(eq(items.id, id)).run();
      else tx.update(folders).set(fields).where(eq(folders.id, id)).run();
      recordVersion(tx, kind, id, userId, { reason: 'restore', restoredFrom: version.id });
      touch({ entity: kind, id });
    });
    return c.json({ body: version.body, notes: version.notes });
  })

  // Blocks by property: ?key=status&value=done (or ?attr=status:done). Without a key, the keys in
  // use in the space with how many blocks have each, and their commonest values.
  .get('/spaces/:spaceId/block-properties', (c) => {
    const spaceId = idSchema.parse(c.req.param('spaceId'));
    requireRole(c.var.user.id, spaceId, 'viewer');
    const attr = c.req.query('attr');
    const split = attr?.includes(':') ? attr.indexOf(':') : -1;
    const key = (split >= 0 ? attr!.slice(0, split) : (attr ?? c.req.query('key') ?? '')).trim().slice(0, MAX_ATTR_KEY);
    const rawValue = split >= 0 ? attr!.slice(split + 1) : c.req.query('value');
    const value = rawValue === undefined || rawValue === '' ? null : rawValue.trim().slice(0, MAX_ATTR_VALUE);

    if (!key) {
      const rows = db
        .select({
          docKind: noteBlockAttrs.docKind,
          docId: noteBlockAttrs.docId,
          key: noteBlockAttrs.key,
          value: noteBlockAttrs.value,
        })
        .from(noteBlockAttrs)
        .where(eq(noteBlockAttrs.spaceId, spaceId))
        .limit(20_000)
        .all();
      const titles = liveDocs(spaceId, rows);
      const keys = new Map<string, Map<string, number>>();
      for (const row of rows) {
        if (!titles.has(`${row.docKind}:${row.docId}`)) continue;
        const values = keys.get(row.key) ?? new Map<string, number>();
        values.set(row.value, (values.get(row.value) ?? 0) + 1);
        keys.set(row.key, values);
      }
      return c.json({
        keys: [...keys.entries()]
          .map(([name, values]) => ({
            key: name,
            count: [...values.values()].reduce((a, b) => a + b, 0),
            values: [...values.entries()]
              .sort((a, b) => b[1] - a[1])
              .slice(0, 20)
              .map(([text, n]) => ({ value: text, count: n })),
          }))
          .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key)),
      });
    }

    const matches = db
      .select({
        docKind: noteBlockAttrs.docKind,
        docId: noteBlockAttrs.docId,
        blockId: noteBlockAttrs.blockId,
        type: noteBlocks.type,
        text: noteBlocks.text,
      })
      .from(noteBlockAttrs)
      .innerJoin(
        noteBlocks,
        and(
          eq(noteBlocks.docKind, noteBlockAttrs.docKind),
          eq(noteBlocks.docId, noteBlockAttrs.docId),
          eq(noteBlocks.blockId, noteBlockAttrs.blockId)
        )
      )
      .where(
        and(
          eq(noteBlockAttrs.spaceId, spaceId),
          eq(noteBlockAttrs.key, key),
          ...(value !== null ? [eq(noteBlockAttrs.value, value)] : [])
        )
      )
      .orderBy(asc(noteBlockAttrs.docId), asc(noteBlocks.position))
      .limit(500)
      .all();
    const titles = liveDocs(spaceId, matches);
    const live = matches.filter((row) => titles.has(`${row.docKind}:${row.docId}`)).slice(0, 200);
    // Every property of each block found, not just the one asked about.
    const attrs = new Map<string, Record<string, string>>();
    const docIds = [...new Set(live.map((row) => row.docId))];
    if (docIds.length) {
      for (const row of db
        .select()
        .from(noteBlockAttrs)
        .where(and(eq(noteBlockAttrs.spaceId, spaceId), inArray(noteBlockAttrs.docId, docIds)))
        .all()) {
        const at = `${row.docKind}:${row.docId}#${row.blockId}`;
        attrs.set(at, { ...attrs.get(at), [row.key]: row.value });
      }
    }
    return c.json({
      blocks: live.map((row) => ({
        ...row,
        text: row.text.slice(0, 300),
        docTitle: titles.get(`${row.docKind}:${row.docId}`),
        attrs: attrs.get(`${row.docKind}:${row.docId}#${row.blockId}`) ?? {},
      })),
    });
  });
