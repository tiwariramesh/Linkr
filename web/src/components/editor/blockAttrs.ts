import type { BlockAttrs } from '@/store/editors';

// Block properties: key/value pairs on any block (status: done, due: Friday…), kept beside the
// blocks in the note body as { type: 'blocks', blocks, attrs: { [blockId]: { key: value } } }. The
// server indexes them so blocks can be found by property (see server/src/lib/note-index.ts).

export const MAX_KEY = 60;
export const MAX_VALUE = 1000;

type BlockLike = { id?: string; children?: BlockLike[] };

export function blockIds(blocks: readonly BlockLike[]): Set<string> {
  const ids = new Set<string>();
  const walk = (block: BlockLike) => {
    if (block.id) ids.add(block.id);
    block.children?.forEach(walk);
  };
  blocks.forEach(walk);
  return ids;
}

// Only text keys and values of a sensible length (bodies come from the server, which other members
// can write).
export function cleanAttrs(attrs: unknown): BlockAttrs {
  if (!attrs || typeof attrs !== 'object' || Array.isArray(attrs)) return {};
  const out: BlockAttrs = {};
  for (const [blockId, pairs] of Object.entries(attrs as Record<string, unknown>)) {
    if (!pairs || typeof pairs !== 'object' || Array.isArray(pairs)) continue;
    const clean: Record<string, string> = {};
    for (const [key, value] of Object.entries(pairs as Record<string, unknown>)) {
      if (key.trim() && typeof value !== 'object' && value !== undefined) {
        clean[key.trim().slice(0, MAX_KEY)] = String(value).slice(0, MAX_VALUE);
      }
    }
    if (Object.keys(clean).length) out[blockId] = clean;
  }
  return out;
}

// The saved body. Properties of blocks that are gone are left out (but kept in memory meanwhile, so
// undoing a deletion brings them back); a note without properties is saved just as before.
export function noteJson(blocks: readonly BlockLike[], attrs: BlockAttrs): string {
  const ids = blockIds(blocks);
  const kept = Object.fromEntries(
    Object.entries(attrs).filter(([id, pairs]) => ids.has(id) && Object.keys(pairs).length)
  );
  return JSON.stringify(
    Object.keys(kept).length ? { type: 'blocks', blocks, attrs: kept } : { type: 'blocks', blocks }
  );
}

export const describeAttrs = (pairs: Record<string, string>) =>
  Object.entries(pairs)
    .map(([key, value]) => (value ? `${key}: ${value}` : key))
    .join(' · ');

// A CSS string: no way out of the quotes, and no markup.
const cssString = (text: string) =>
  `"${text
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/</g, '\\3C ')
    .replace(/[\n\r]/g, ' ')}"`;

// A small dot beside blocks that have properties, and what they are while the block is hovered. The
// editor redraws its own elements, so this is a style rule rather than changes to them.
export function attrsStyle(scope: string, attrs: BlockAttrs, blocks: readonly BlockLike[]): string | null {
  const ids = blockIds(blocks);
  const rules: string[] = [];
  for (const [id, pairs] of Object.entries(attrs)) {
    if (!ids.has(id) || !Object.keys(pairs).length) continue;
    const sel = `${scope} .bn-block-outer[data-id="${CSS.escape(id)}"] > .bn-block`;
    const summary = describeAttrs(pairs);
    rules.push(
      `${sel} { position: relative; }`,
      `${sel}::after { content: ""; position: absolute; top: 0.7em; right: -14px; width: 6px; height: 6px; border-radius: 9999px; background: var(--primary); opacity: 0.55; pointer-events: none; }`,
      `${sel}:hover::before { content: ${cssString(summary.length > 90 ? `${summary.slice(0, 89)}…` : summary)}; position: absolute; top: -1.35em; right: 0; z-index: 5; max-width: 70%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 11px; line-height: 1.5; padding: 0 6px; border-radius: 6px; color: var(--muted-foreground); background: var(--popover); box-shadow: 0 0 0 1px var(--border); pointer-events: none; }`
    );
  }
  return rules.length ? rules.join('\n') : null;
}
