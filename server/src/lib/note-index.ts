import crypto from 'node:crypto';
import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { db } from '../db/client.ts';
import { folders, items, noteBlocks, noteDocs, noteLinks } from '../db/schema.ts';
import type { Tx } from '../events.ts';

// Keeps the note index (note_blocks, note_links) in step with notes. Every write goes through
// mutate() in events.ts, which calls reindexNote for each item or folder it touched; a hash of the
// body means unchanged notes cost one lookup.
//
// Notes are BlockNote documents ({ type: 'blocks', blocks }). Linkr's own inline content and blocks
// carry the links: "ref" (a [[reference]] to an item, folder or block), "tag" (#tag) and
// "blockEmbed" (a block shown inside another note). Targets are written "item:<id>",
// "folder:<id>", or either followed by "#<blockId>".

export type DocKind = 'item' | 'folder';
type Json = Record<string, unknown>;
type Link = {
  fromBlock: string;
  toKind: 'item' | 'folder' | 'tag';
  toId: string;
  toBlock: string | null;
  via: 'ref' | 'embed' | 'tag';
};
type Row = { blockId: string; type: string; level: number | null; text: string };

export function parseTarget(target: unknown): { kind: DocKind; id: string; block: string | null } | null {
  if (typeof target !== 'string') return null;
  const match = /^(item|folder):([A-Za-z0-9_-]{1,40})(?:#([A-Za-z0-9_-]{1,64}))?$/.exec(target);
  return match ? { kind: match[1] as DocKind, id: match[2], block: match[3] ?? null } : null;
}

// A block's words, including what its references and tags say.
function inlineText(content: unknown, onLink?: (part: Json) => void): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part: Json) => {
        if (part?.type === 'ref' || part?.type === 'tag') onLink?.(part);
        if (typeof part?.text === 'string') return part.text;
        if (part?.type === 'ref') return String((part.props as Json | undefined)?.label ?? '');
        if (part?.type === 'tag') return `#${String((part.props as Json | undefined)?.label ?? '')}`;
        return inlineText(part?.content, onLink);
      })
      .join('');
  }
  if (content && typeof content === 'object' && Array.isArray((content as Json).rows)) {
    return ((content as { rows: { cells: unknown[] }[] }).rows ?? [])
      .map((row) => row.cells.map((cell) => inlineText((cell as Json)?.content ?? cell, onLink)).join(' | '))
      .join('\n');
  }
  return '';
}

export function readNote(body: string | null): { blocks: Row[]; links: Link[] } {
  const blocks: Row[] = [];
  const links: Link[] = [];
  let parsed: Json | null = null;
  try {
    parsed = body ? JSON.parse(body) : null;
  } catch {
    parsed = null;
  }
  if (parsed?.type !== 'blocks' || !Array.isArray(parsed.blocks)) return { blocks, links };

  const walk = (block: Json) => {
    const id = typeof block?.id === 'string' ? block.id : null;
    if (!id) return;
    const props = (block.props ?? {}) as Json;
    const text = inlineText(block.content, (part) => {
      const partProps = (part.props ?? {}) as Json;
      if (part.type === 'tag' && typeof partProps.tagId === 'string') {
        links.push({ fromBlock: id, toKind: 'tag', toId: partProps.tagId, toBlock: null, via: 'tag' });
      }
      const target = part.type === 'ref' ? parseTarget(partProps.target) : null;
      if (target)
        links.push({ fromBlock: id, toKind: target.kind, toId: target.id, toBlock: target.block, via: 'ref' });
    });
    if (block.type === 'blockEmbed') {
      const target = parseTarget(props.target);
      if (target)
        links.push({ fromBlock: id, toKind: target.kind, toId: target.id, toBlock: target.block, via: 'embed' });
    }
    blocks.push({
      blockId: id,
      type: String(block.type ?? 'paragraph'),
      level: block.type === 'heading' && typeof props.level === 'number' ? props.level : null,
      text: text.slice(0, 4000),
    });
    if (Array.isArray(block.children)) (block.children as Json[]).forEach(walk);
  };
  (parsed.blocks as Json[]).forEach(walk);
  return { blocks, links };
}

function removeNote(tx: Tx, kind: DocKind, id: string) {
  tx.delete(noteBlocks)
    .where(and(eq(noteBlocks.docKind, kind), eq(noteBlocks.docId, id)))
    .run();
  tx.delete(noteLinks)
    .where(and(eq(noteLinks.fromKind, kind), eq(noteLinks.fromId, id)))
    .run();
  tx.delete(noteDocs)
    .where(and(eq(noteDocs.docKind, kind), eq(noteDocs.docId, id)))
    .run();
}

export function reindexNote(tx: Tx, kind: DocKind, id: string) {
  const row =
    kind === 'item'
      ? tx.select({ spaceId: items.spaceId, body: items.body }).from(items).where(eq(items.id, id)).get()
      : tx.select({ spaceId: folders.spaceId, body: folders.body }).from(folders).where(eq(folders.id, id)).get();
  if (!row) {
    removeNote(tx, kind, id);
    return;
  }
  const hash = crypto
    .createHash('sha1')
    .update(`${row.spaceId}\n${row.body ?? ''}`)
    .digest('base64url');
  const indexed = tx
    .select({ hash: noteDocs.hash })
    .from(noteDocs)
    .where(and(eq(noteDocs.docKind, kind), eq(noteDocs.docId, id)))
    .get();
  if (indexed?.hash === hash) return;

  removeNote(tx, kind, id);
  const { blocks, links } = readNote(row.body);
  const seen = new Set<string>();
  blocks.forEach((block, position) => {
    // A copied block can repeat an id within one note; the first one counts.
    if (seen.has(block.blockId)) return;
    seen.add(block.blockId);
    tx.insert(noteBlocks)
      .values({ spaceId: row.spaceId, docKind: kind, docId: id, position, ...block })
      .run();
  });
  for (const link of links) {
    tx.insert(noteLinks)
      .values({ spaceId: row.spaceId, fromKind: kind, fromId: id, ...link })
      .run();
  }
  tx.insert(noteDocs).values({ docKind: kind, docId: id, spaceId: row.spaceId, hash }).run();
}

// On start: index notes written before the index existed (or changed outside the app), and drop
// entries for notes that are gone.
export function refreshNoteIndex() {
  const docs = [
    ...db
      .select({ id: items.id })
      .from(items)
      .where(isNotNull(items.body))
      .all()
      .map((row) => ['item', row.id] as const),
    ...db
      .select({ id: folders.id })
      .from(folders)
      .where(isNotNull(folders.body))
      .all()
      .map((row) => ['folder', row.id] as const),
  ];
  db.transaction((tx) => {
    for (const [kind, id] of docs) reindexNote(tx, kind, id);
    tx.run(sql`DELETE FROM note_docs WHERE (doc_kind = 'item' AND doc_id NOT IN (SELECT id FROM items))
      OR (doc_kind = 'folder' AND doc_id NOT IN (SELECT id FROM folders))`);
    tx.run(sql`DELETE FROM note_blocks WHERE NOT EXISTS (SELECT 1 FROM note_docs d
      WHERE d.doc_kind = note_blocks.doc_kind AND d.doc_id = note_blocks.doc_id)`);
    tx.run(sql`DELETE FROM note_links WHERE NOT EXISTS (SELECT 1 FROM note_docs d
      WHERE d.doc_kind = note_links.from_kind AND d.doc_id = note_links.from_id)`);
  });
}
