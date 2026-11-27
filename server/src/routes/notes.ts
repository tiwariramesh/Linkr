import { and, asc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { db, nowIso } from '../db/client.ts';
import { bookmarks, folders, items, noteBlocks, noteLinks } from '../db/schema.ts';
import { HttpError, parseInput, type AppEnv } from '../http.ts';
import { loadFolder, loadItem, loadTag, requireRole } from '../lib/access.ts';
import { idSchema, newId } from '../lib/ids.ts';
import { fetchLinkMetadata } from '../lib/metadata.ts';
import type { DocKind } from '../lib/note-index.ts';

// Connected notes: finding blocks to link to, what links to a note (backlinks), where a note is
// mentioned without a link, bookmarked blocks, and which notes use a #tag. All of it reads the note
// index kept by lib/note-index.ts.

const kindSchema = z.enum(['item', 'folder']);

const PREVIEW_TTL_MS = 30 * 60 * 1000;
const previews = new Map<string, { at: number; preview: object }>();

function loadDoc(userId: string, kind: DocKind, id: string, minimum: 'viewer' | 'editor') {
  if (kind === 'item') {
    const item = loadItem(userId, id, minimum);
    return { spaceId: item.spaceId, title: item.title };
  }
  const folder = loadFolder(userId, id, minimum);
  return { spaceId: folder.spaceId, title: folder.title };
}

// Folders in the Trash, with everything inside them (trashing a folder marks only the folder).
export function trashedFolders(spaceId: string): Set<string> {
  const rows = db.all<{ id: string }>(sql`
    WITH RECURSIVE gone(id) AS (
      SELECT id FROM folders WHERE space_id = ${spaceId} AND deleted_at IS NOT NULL
      UNION SELECT f.id FROM folders f JOIN gone g ON f.parent_id = g.id
    )
    SELECT id FROM gone`);
  return new Set(rows.map((row) => row.id));
}

// Titles of the notes blocks belong to, leaving out anything in the Trash (or in a trashed folder).
export function liveDocs(spaceId: string, rows: { docKind: DocKind; docId: string }[]) {
  const itemIds = [...new Set(rows.filter((r) => r.docKind === 'item').map((r) => r.docId))];
  const folderIds = [...new Set(rows.filter((r) => r.docKind === 'folder').map((r) => r.docId))];
  const titles = new Map<string, string>();
  if (!itemIds.length && !folderIds.length) return titles;
  const gone = trashedFolders(spaceId);
  if (itemIds.length) {
    for (const row of db
      .select({ id: items.id, title: items.title, folderId: items.folderId })
      .from(items)
      .where(and(eq(items.spaceId, spaceId), inArray(items.id, itemIds), isNull(items.deletedAt)))
      .all())
      if (!row.folderId || !gone.has(row.folderId)) titles.set(`item:${row.id}`, row.title);
  }
  if (folderIds.length) {
    for (const row of db
      .select({ id: folders.id, title: folders.title })
      .from(folders)
      .where(and(eq(folders.spaceId, spaceId), inArray(folders.id, folderIds)))
      .all())
      if (!gone.has(row.id)) titles.set(`folder:${row.id}`, row.title);
  }
  return titles;
}

type Hit = { docKind: DocKind; docId: string; blockId: string; text: string };

// Groups blocks by the note they are in, in the order first seen.
function byDoc(hits: (Hit & { via?: string })[], titles: Map<string, string>) {
  const groups = new Map<
    string,
    { docKind: DocKind; docId: string; title: string; blocks: { blockId: string; text: string; via?: string }[] }
  >();
  for (const hit of hits) {
    const key = `${hit.docKind}:${hit.docId}`;
    const title = titles.get(key);
    if (title === undefined) continue;
    const group = groups.get(key) ?? { docKind: hit.docKind, docId: hit.docId, title, blocks: [] };
    if (!group.blocks.some((block) => block.blockId === hit.blockId)) {
      group.blocks.push({ blockId: hit.blockId, text: hit.text, ...(hit.via ? { via: hit.via } : {}) });
    }
    groups.set(key, group);
  }
  return [...groups.values()];
}

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (ch) => `\\${ch}`);

export const noteRoutes = new Hono<AppEnv>()
  // Blocks whose text matches, for linking to a single block or embedding it.
  .get('/spaces/:spaceId/blocks', (c) => {
    const spaceId = idSchema.parse(c.req.param('spaceId'));
    requireRole(c.var.user.id, spaceId, 'viewer');
    const q = (c.req.query('q') ?? '').trim().slice(0, 200);
    if (q.length < 2) return c.json({ blocks: [] });
    const rows = db
      .select({
        docKind: noteBlocks.docKind,
        docId: noteBlocks.docId,
        blockId: noteBlocks.blockId,
        type: noteBlocks.type,
        level: noteBlocks.level,
        text: noteBlocks.text,
      })
      .from(noteBlocks)
      .where(
        and(
          eq(noteBlocks.spaceId, spaceId),
          sql`${noteBlocks.text} LIKE ${`%${escapeLike(q)}%`} ESCAPE '\\'`,
          ne(noteBlocks.text, '')
        )
      )
      // Headings first: they make the best link targets.
      .orderBy(sql`CASE WHEN ${noteBlocks.type} = 'heading' THEN 0 ELSE 1 END`, asc(noteBlocks.position))
      .limit(60)
      .all();
    const titles = liveDocs(spaceId, rows);
    const blocks = rows
      .filter((row) => titles.has(`${row.docKind}:${row.docId}`))
      .slice(0, 20)
      .map((row) => ({ ...row, text: row.text.slice(0, 300), docTitle: titles.get(`${row.docKind}:${row.docId}`) }));
    return c.json({ blocks });
  })

  // What links to a note (references, embeds), and where its title appears without a link.
  .get('/notes/:kind/:id/backlinks', (c) => {
    const kind = kindSchema.parse(c.req.param('kind'));
    const id = idSchema.parse(c.req.param('id'));
    const doc = loadDoc(c.var.user.id, kind, id, 'viewer');

    const linked = db
      .select({
        docKind: noteLinks.fromKind,
        docId: noteLinks.fromId,
        blockId: noteLinks.fromBlock,
        via: noteLinks.via,
        text: sql<string>`coalesce(${noteBlocks.text}, '')`,
      })
      .from(noteLinks)
      .leftJoin(
        noteBlocks,
        and(
          eq(noteBlocks.docKind, noteLinks.fromKind),
          eq(noteBlocks.docId, noteLinks.fromId),
          eq(noteBlocks.blockId, noteLinks.fromBlock)
        )
      )
      .where(and(eq(noteLinks.spaceId, doc.spaceId), eq(noteLinks.toKind, kind), eq(noteLinks.toId, id)))
      .orderBy(asc(noteBlocks.position))
      .limit(200)
      .all()
      .filter((row) => !(row.docKind === kind && row.docId === id));

    let mentions: Hit[] = [];
    const title = doc.title.trim();
    if (title.length >= 3) {
      const linkingDocs = new Set(linked.map((row) => `${row.docKind}:${row.docId}`));
      mentions = db
        .select({
          docKind: noteBlocks.docKind,
          docId: noteBlocks.docId,
          blockId: noteBlocks.blockId,
          text: noteBlocks.text,
        })
        .from(noteBlocks)
        .where(
          and(eq(noteBlocks.spaceId, doc.spaceId), sql`${noteBlocks.text} LIKE ${`%${escapeLike(title)}%`} ESCAPE '\\'`)
        )
        .orderBy(asc(noteBlocks.position))
        .limit(100)
        .all()
        .filter(
          (row) => !(row.docKind === kind && row.docId === id) && !linkingDocs.has(`${row.docKind}:${row.docId}`)
        );
    }
    const titles = liveDocs(doc.spaceId, [...linked, ...mentions]);
    return c.json({ links: byDoc(linked, titles), mentions: byDoc(mentions, titles).slice(0, 20) });
  })

  // ---- Bookmarks ----
  .get('/spaces/:spaceId/bookmarks', (c) => {
    const spaceId = idSchema.parse(c.req.param('spaceId'));
    requireRole(c.var.user.id, spaceId, 'viewer');
    const rows = db
      .select()
      .from(bookmarks)
      .where(eq(bookmarks.spaceId, spaceId))
      .orderBy(asc(bookmarks.createdAt))
      .all();
    const titles = liveDocs(spaceId, rows);
    // A bookmark whose block has since been deleted from its note isn't shown.
    const blockIds = [...new Set(rows.map((row) => row.blockId))];
    const present = new Set(
      blockIds.length
        ? db
            .select({ docKind: noteBlocks.docKind, docId: noteBlocks.docId, blockId: noteBlocks.blockId })
            .from(noteBlocks)
            .where(and(eq(noteBlocks.spaceId, spaceId), inArray(noteBlocks.blockId, blockIds)))
            .all()
            .map((row) => `${row.docKind}:${row.docId}#${row.blockId}`)
        : []
    );
    return c.json({
      bookmarks: rows
        .filter(
          (row) =>
            titles.has(`${row.docKind}:${row.docId}`) && present.has(`${row.docKind}:${row.docId}#${row.blockId}`)
        )
        .map((row) => ({
          id: row.id,
          docKind: row.docKind,
          docId: row.docId,
          blockId: row.blockId,
          label: row.label,
          docTitle: titles.get(`${row.docKind}:${row.docId}`),
          createdAt: row.createdAt,
        })),
    });
  })
  .post('/spaces/:spaceId/bookmarks', async (c) => {
    const spaceId = idSchema.parse(c.req.param('spaceId'));
    const input = parseInput(
      z.object({
        docKind: kindSchema,
        docId: idSchema,
        blockId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
        label: z.string().trim().max(300).default(''),
      }),
      await c.req.json()
    );
    const doc = loadDoc(c.var.user.id, input.docKind, input.docId, 'editor');
    if (doc.spaceId !== spaceId) throw new HttpError(422, 'Note not found in this space');
    const existing = db
      .select()
      .from(bookmarks)
      .where(
        and(
          eq(bookmarks.docKind, input.docKind),
          eq(bookmarks.docId, input.docId),
          eq(bookmarks.blockId, input.blockId)
        )
      )
      .get();
    if (existing) return c.json(existing);
    const row = {
      id: newId(),
      spaceId,
      ...input,
      label: input.label || 'Untitled block',
      createdBy: c.var.user.id,
      createdAt: nowIso(),
    };
    db.insert(bookmarks).values(row).run();
    return c.json(row, 201);
  })
  .delete('/bookmarks/:id', (c) => {
    const row = db
      .select()
      .from(bookmarks)
      .where(eq(bookmarks.id, c.req.param('id')))
      .get();
    if (!row) throw new HttpError(404, 'Bookmark not found');
    requireRole(c.var.user.id, row.spaceId, 'editor');
    db.delete(bookmarks).where(eq(bookmarks.id, row.id)).run();
    return c.body(null, 204);
  })

  // Note blocks that use a #tag (items carry tags directly; those come from the space snapshot).
  .get('/tags/:id/notes', (c) => {
    const tag = loadTag(c.var.user.id, c.req.param('id'), 'viewer');
    const rows = db
      .select({
        docKind: noteLinks.fromKind,
        docId: noteLinks.fromId,
        blockId: noteLinks.fromBlock,
        text: noteBlocks.text,
      })
      .from(noteLinks)
      .innerJoin(
        noteBlocks,
        and(
          eq(noteBlocks.docKind, noteLinks.fromKind),
          eq(noteBlocks.docId, noteLinks.fromId),
          eq(noteBlocks.blockId, noteLinks.fromBlock)
        )
      )
      .where(and(eq(noteLinks.spaceId, tag.spaceId), eq(noteLinks.toKind, 'tag'), eq(noteLinks.toId, tag.id)))
      .limit(200)
      .all();
    return c.json({ notes: byDoc(rows, liveDocs(tag.spaceId, rows)) });
  })
  // A web page embedded in a note: its title, picture and whether it may be shown in a frame. The
  // page is fetched by the server (SSRF-guarded) and remembered for a while.
  .get('/link-preview', async (c) => {
    const { url } = parseInput(z.object({ url: z.url({ protocol: /^https?$/ }).max(4000) }), c.req.query());
    const cached = previews.get(url);
    if (cached && cached.at > Date.now() - PREVIEW_TTL_MS) return c.json(cached.preview);
    const meta = await fetchLinkMetadata(url);
    const preview = {
      title: meta.title,
      description: meta.description,
      image: meta.image,
      favicon: meta.favicon,
      siteName: meta.siteName,
      frameable: meta.frameable && meta.kind !== 'pdf',
    };
    previews.delete(url);
    previews.set(url, { at: Date.now(), preview });
    if (previews.size > 500) previews.delete(previews.keys().next().value!);
    return c.json(preview);
  });
