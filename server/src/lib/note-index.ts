import crypto from 'node:crypto';
import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { db } from '../db/client.ts';
import { bookmarks, folders, items, noteBlockAttrs, noteBlocks, noteDocs, noteLinks } from '../db/schema.ts';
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
type Attr = { blockId: string; key: string; value: string };

export function parseTarget(target: unknown): { kind: DocKind; id: string; block: string | null } | null {
  if (typeof target !== 'string') return null;
  const match = /^(item|folder):([A-Za-z0-9_-]{1,40})(?:#([A-Za-z0-9_-]{1,64}))?$/.exec(target);
  return match ? { kind: match[1] as DocKind, id: match[2], block: match[3] ?? null } : null;
}

// Bodies are only checked to be JSON documents when saved, so the reader trusts nothing about their
// shape: odd values are skipped, and nesting deeper than any real note stops being read.
const MAX_DEPTH = 64;
const isObject = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value);

// A block's words, including what its references and tags say.
function inlineText(content: unknown, onLink?: (part: Json) => void, depth = 0): string {
  if (typeof content === 'string') return content;
  if (depth > MAX_DEPTH) return '';
  if (Array.isArray(content)) {
    return content
      .map((part: unknown) => {
        if (typeof part === 'string') return part;
        if (!isObject(part)) return '';
        if (part.type === 'ref' || part.type === 'tag') onLink?.(part);
        if (typeof part.text === 'string') return part.text;
        const props = isObject(part.props) ? part.props : {};
        if (part.type === 'ref') return String(props.label ?? '');
        if (part.type === 'tag') return `#${String(props.label ?? '')}`;
        return inlineText(part.content, onLink, depth + 1);
      })
      .join('');
  }
  if (isObject(content) && Array.isArray(content.rows)) {
    return content.rows
      .map((row: unknown) =>
        isObject(row) && Array.isArray(row.cells)
          ? row.cells
              .map((cell: unknown) => inlineText(isObject(cell) ? (cell.content ?? cell) : cell, onLink, depth + 1))
              .join(' | ')
          : ''
      )
      .join('\n');
  }
  return '';
}

// Block properties sit beside the blocks: { attrs: { [blockId]: { key: value } } }. Only text keys
// and values of sensible length count, for blocks the note still has.
export const MAX_ATTR_KEY = 60;
export const MAX_ATTR_VALUE = 1000;
function readAttrs(attrs: unknown, present: Set<string>): Attr[] {
  if (!isObject(attrs)) return [];
  const out: Attr[] = [];
  for (const [blockId, pairs] of Object.entries(attrs)) {
    if (!present.has(blockId) || !isObject(pairs)) continue;
    for (const [rawKey, rawValue] of Object.entries(pairs).slice(0, 50)) {
      const key = rawKey.trim();
      if (!key || key.length > MAX_ATTR_KEY) continue;
      if (typeof rawValue !== 'string' && typeof rawValue !== 'number' && typeof rawValue !== 'boolean') continue;
      out.push({ blockId, key, value: String(rawValue).slice(0, MAX_ATTR_VALUE) });
    }
  }
  return out;
}

export function readNote(body: string | null): { blocks: Row[]; links: Link[]; attrs: Attr[] } {
  const blocks: Row[] = [];
  const links: Link[] = [];
  let parsed: unknown = null;
  try {
    parsed = body ? JSON.parse(body) : null;
  } catch {
    parsed = null;
  }
  if (!isObject(parsed) || parsed.type !== 'blocks' || !Array.isArray(parsed.blocks))
    return { blocks, links, attrs: [] };

  const walk = (block: unknown, depth: number) => {
    if (!isObject(block) || depth > MAX_DEPTH) return;
    const id = typeof block.id === 'string' ? block.id : null;
    if (!id) return;
    const props = isObject(block.props) ? block.props : {};
    let text = inlineText(block.content, (part) => {
      const partProps = isObject(part.props) ? part.props : {};
      if (part.type === 'tag' && typeof partProps.tagId === 'string') {
        links.push({ fromBlock: id, toKind: 'tag', toId: partProps.tagId, toBlock: null, via: 'tag' });
      }
      const target = part.type === 'ref' ? parseTarget(partProps.target) : null;
      if (target)
        links.push({ fromBlock: id, toKind: target.kind, toId: target.id, toBlock: target.block, via: 'ref' });
    });
    // Blocks without text read as what they show: a web page's title and address, a file's caption.
    // (Maths, diagrams and callouts keep their source or words as text, so they need nothing here.)
    if (block.type === 'webEmbed') text = [props.title, props.url].filter((v) => typeof v === 'string' && v).join(' ');
    else if (block.type === 'audio') text = String(props.caption || props.name || '');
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
    if (Array.isArray(block.children)) for (const child of block.children) walk(child, depth + 1);
  };
  for (const block of parsed.blocks) walk(block, 0);
  return { blocks, links, attrs: readAttrs(parsed.attrs, new Set(blocks.map((block) => block.blockId))) };
}

// Run again copies a folder's notes for a new term. Links and embeds that pointed inside the copied
// folders now point at the copies (block ids are kept, so "#<blockId>" still finds its block).
// taskIds: task blocks in the note point at copied tasks too (Run again, 2.8).
export function remapTargets(
  body: string | null,
  folderIds: Map<string, string>,
  itemIds: Map<string, string>,
  taskIds: Map<string, string> = new Map()
) {
  if (!body || !body.includes(':')) return body;
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return body;
  }
  let changed = false;
  const remap = (target: unknown) => {
    const found = parseTarget(target);
    const next = found && (found.kind === 'item' ? itemIds : folderIds).get(found.id);
    if (!found || !next) return target;
    changed = true;
    return `${found.kind}:${next}${found.block ? `#${found.block}` : ''}`;
  };
  const visit = (value: unknown, depth: number): void => {
    if (depth > MAX_DEPTH * 2) return;
    if (Array.isArray(value)) {
      for (const entry of value) visit(entry, depth + 1);
      return;
    }
    if (!isObject(value)) return;
    if ((value.type === 'ref' || value.type === 'blockEmbed') && isObject(value.props)) {
      value.props.target = remap(value.props.target);
    }
    if ((value.type === 'task' || value.type === 'taskRef') && isObject(value.props)) {
      const next = taskIds.get(String(value.props.taskId));
      if (next) {
        value.props.taskId = next;
        changed = true;
      }
    }
    for (const inner of Object.values(value)) visit(inner, depth + 1);
  };
  visit(parsed, 0);
  return changed ? JSON.stringify(parsed) : body;
}

function removeNote(tx: Tx, kind: DocKind, id: string) {
  tx.delete(noteBlocks)
    .where(and(eq(noteBlocks.docKind, kind), eq(noteBlocks.docId, id)))
    .run();
  tx.delete(noteLinks)
    .where(and(eq(noteLinks.fromKind, kind), eq(noteLinks.fromId, id)))
    .run();
  tx.delete(noteBlockAttrs)
    .where(and(eq(noteBlockAttrs.docKind, kind), eq(noteBlockAttrs.docId, id)))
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
    // Gone for good (purged): its bookmarks go with it.
    removeNote(tx, kind, id);
    tx.delete(bookmarks)
      .where(and(eq(bookmarks.docKind, kind), eq(bookmarks.docId, id)))
      .run();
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
  const { blocks, links, attrs } = readNote(row.body);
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
  // Keys are unique per block once trimmed (" status" and "status" are one property).
  const attrKeys = new Set<string>();
  for (const attr of attrs) {
    const unique = `${attr.blockId}
${attr.key}`;
    if (attrKeys.has(unique)) continue;
    attrKeys.add(unique);
    tx.insert(noteBlockAttrs)
      .values({ spaceId: row.spaceId, docKind: kind, docId: id, ...attr })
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
  // One note at a time, so a note that can't be read is skipped (and reported) rather than stopping
  // the server from starting.
  for (const [kind, id] of docs) {
    try {
      db.transaction((tx) => reindexNote(tx, kind, id));
    } catch (error) {
      console.error(`Couldn't index ${kind} ${id}:`, error);
    }
  }
  db.transaction((tx) => {
    tx.run(sql`DELETE FROM bookmarks WHERE (doc_kind = 'item' AND doc_id NOT IN (SELECT id FROM items))
      OR (doc_kind = 'folder' AND doc_id NOT IN (SELECT id FROM folders))`);
    tx.run(sql`DELETE FROM note_docs WHERE (doc_kind = 'item' AND doc_id NOT IN (SELECT id FROM items))
      OR (doc_kind = 'folder' AND doc_id NOT IN (SELECT id FROM folders))`);
    tx.run(sql`DELETE FROM note_blocks WHERE NOT EXISTS (SELECT 1 FROM note_docs d
      WHERE d.doc_kind = note_blocks.doc_kind AND d.doc_id = note_blocks.doc_id)`);
    tx.run(sql`DELETE FROM note_links WHERE NOT EXISTS (SELECT 1 FROM note_docs d
      WHERE d.doc_kind = note_links.from_kind AND d.doc_id = note_links.from_id)`);
    tx.run(sql`DELETE FROM note_block_attrs WHERE NOT EXISTS (SELECT 1 FROM note_docs d
      WHERE d.doc_kind = note_block_attrs.doc_kind AND d.doc_id = note_block_attrs.doc_id)`);
  });
}

// A note on a public folder page. Links to anything outside the shared folder become plain words: a
// block link's label is that block's text, which mustn't leak from a private note.
export function publicBody(body: string | null, shared: Set<string>) {
  if (!body || !body.includes('"ref"')) return body;
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return body;
  }
  const visit = (value: unknown, depth: number): void => {
    if (depth > MAX_DEPTH * 2) return;
    if (Array.isArray(value)) {
      value.forEach((entry, index) => {
        if (isObject(entry) && entry.type === 'ref') {
          const target = parseTarget(isObject(entry.props) ? entry.props.target : null);
          if (!target || !shared.has(`${target.kind}:${target.id}`)) {
            value[index] = { type: 'text', text: 'a private note', styles: { italic: true } };
            return;
          }
        }
        visit(entry, depth + 1);
      });
      return;
    }
    if (isObject(value)) for (const inner of Object.values(value)) visit(inner, depth + 1);
  };
  visit(parsed, 0);
  return JSON.stringify(parsed);
}
