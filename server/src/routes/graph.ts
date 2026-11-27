import { and, eq, isNull, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { db } from '../db/client.ts';
import { folders, items, itemTags, noteDocs, noteLinks, tags } from '../db/schema.ts';
import { parseInput, type AppEnv } from '../http.ts';
import { requireRole } from '../lib/access.ts';
import { idSchema } from '../lib/ids.ts';
import { parseTarget } from '../lib/note-index.ts';
import { trashedFolders } from './notes.ts';

// The graph view: a space's notes as points and the links between them as lines, read from the
// note index. Anything in the Trash (or in a trashed folder) is left out. With ?center=<target> it
// is the neighbourhood of one note instead: the notes within `depth` links of it.

type NodeKind = 'item' | 'folder' | 'tag';
type GraphNode = { id: string; kind: NodeKind; title: string; itemKind?: string; folderId: string | null };
type GraphEdge = { source: string; target: string; count: number };

export const graphRoutes = new Hono<AppEnv>().get('/spaces/:spaceId/graph', (c) => {
  const spaceId = idSchema.parse(c.req.param('spaceId'));
  requireRole(c.var.user.id, spaceId, 'viewer');
  const query = parseInput(
    z.object({
      center: z.string().max(120).optional(),
      depth: z.coerce.number().int().min(1).max(3).default(1),
    }),
    c.req.query()
  );

  const gone = trashedFolders(spaceId);
  const live = new Map<string, GraphNode>();
  for (const row of db
    .select({ id: items.id, title: items.title, kind: items.kind, folderId: items.folderId })
    .from(items)
    .where(and(eq(items.spaceId, spaceId), isNull(items.deletedAt)))
    .all()) {
    if (row.folderId && gone.has(row.folderId)) continue;
    live.set(`item:${row.id}`, {
      id: `item:${row.id}`,
      kind: 'item',
      title: row.title,
      itemKind: row.kind,
      folderId: row.folderId,
    });
  }
  for (const row of db
    .select({ id: folders.id, title: folders.title, parentId: folders.parentId })
    .from(folders)
    .where(eq(folders.spaceId, spaceId))
    .all()) {
    if (gone.has(row.id)) continue;
    live.set(`folder:${row.id}`, { id: `folder:${row.id}`, kind: 'folder', title: row.title, folderId: row.parentId });
  }

  // Lines between notes, one per pair and direction, counting how many times it links.
  const edges = new Map<string, GraphEdge>();
  const addEdge = (source: string, target: string) => {
    const key = `${source}>${target}`;
    const edge = edges.get(key);
    if (edge) edge.count++;
    else edges.set(key, { source, target, count: 1 });
  };
  const tagEdges: GraphEdge[] = [];
  const linkRows = db
    .select({ fromKind: noteLinks.fromKind, fromId: noteLinks.fromId, toKind: noteLinks.toKind, toId: noteLinks.toId })
    .from(noteLinks)
    .where(eq(noteLinks.spaceId, spaceId))
    .all();
  const tagged = new Set<string>();
  for (const row of linkRows) {
    const source = `${row.fromKind}:${row.fromId}`;
    if (!live.has(source)) continue;
    const target = `${row.toKind}:${row.toId}`;
    if (row.toKind === 'tag') {
      if (!tagged.has(`${source}>${target}`)) tagEdges.push({ source, target, count: 1 });
      tagged.add(`${source}>${target}`);
    } else if (target !== source && live.has(target)) addEdge(source, target);
  }
  // Tags given to items directly count too (an imported note's front matter tags, say).
  for (const row of db
    .select({ itemId: itemTags.itemId, tagId: itemTags.tagId })
    .from(itemTags)
    .innerJoin(items, eq(items.id, itemTags.itemId))
    .where(eq(items.spaceId, spaceId))
    .all()) {
    const source = `item:${row.itemId}`;
    const target = `tag:${row.tagId}`;
    const node = live.get(source);
    if (!node || node.itemKind !== 'note' || tagged.has(`${source}>${target}`)) continue;
    tagged.add(`${source}>${target}`);
    tagEdges.push({ source, target, count: 1 });
  }

  // Which notes are points: every note item, folders with session notes, and anything linked.
  const shown = new Set<string>();
  for (const node of live.values()) if (node.itemKind === 'note') shown.add(node.id);
  for (const row of db
    .select({ docKind: noteDocs.docKind, docId: noteDocs.docId })
    .from(noteDocs)
    .where(
      and(
        eq(noteDocs.spaceId, spaceId),
        eq(noteDocs.docKind, 'folder'),
        // An empty session note (no text anywhere) isn't worth a point.
        sql`EXISTS (SELECT 1 FROM note_blocks b WHERE b.doc_kind = 'folder' AND b.doc_id = ${noteDocs.docId} AND b.text != '')`
      )
    )
    .all()) {
    const key = `folder:${row.docId}`;
    if (live.has(key)) shown.add(key);
  }
  for (const edge of edges.values()) {
    shown.add(edge.source);
    shown.add(edge.target);
  }

  // A neighbourhood: walk the links (either way) out from the centre.
  let keep: Set<string> | null = null;
  const center = query.center ? parseTarget(query.center) : null;
  if (center) {
    const start = `${center.kind}:${center.id}`;
    const near = new Map<string, Set<string>>();
    const link = (a: string, b: string) => {
      if (!near.has(a)) near.set(a, new Set());
      near.get(a)!.add(b);
    };
    for (const edge of edges.values()) {
      link(edge.source, edge.target);
      link(edge.target, edge.source);
    }
    keep = new Set(live.has(start) ? [start] : []);
    let ring = [...keep];
    for (let hop = 0; hop < query.depth && ring.length; hop++) {
      const next: string[] = [];
      for (const id of ring)
        for (const other of near.get(id) ?? [])
          if (!keep.has(other)) {
            keep.add(other);
            next.push(other);
          }
      ring = next;
    }
    for (const id of keep) shown.add(id);
  }
  const visible = (id: string) => shown.has(id) && (!keep || keep.has(id));

  const nodes = [...live.values()].filter((node) => visible(node.id));
  const tagLines = tagEdges.filter((edge) => visible(edge.source));
  const usedTags = new Set(tagLines.map((edge) => edge.target));
  if (usedTags.size) {
    for (const tag of db.select({ id: tags.id, title: tags.title }).from(tags).where(eq(tags.spaceId, spaceId)).all())
      if (usedTags.has(`tag:${tag.id}`))
        nodes.push({ id: `tag:${tag.id}`, kind: 'tag', title: tag.title, folderId: null });
  }
  const known = new Set(nodes.map((node) => node.id));
  return c.json({
    nodes,
    edges: [
      ...[...edges.values()].filter((edge) => visible(edge.source) && visible(edge.target)),
      ...tagLines.filter((edge) => known.has(edge.target)),
    ],
  });
});
