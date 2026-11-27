import { diffArrays, diffWords, type Change } from 'diff';
import { cleanAttrs, describeAttrs } from '@/components/editor/blockAttrs';
import { inlineText } from '@/components/editor/schema';

// Comparing two versions of a note block by block. Blocks keep their ids as a note is edited, so a
// block in both versions is matched by id: unchanged, or changed (with the words added and removed);
// the rest were added or removed.

export type Line = { id: string; type: string; depth: number; mark: string; text: string; attrs: string };
export type DiffRow =
  { kind: 'same' | 'added' | 'removed'; line: Line } | { kind: 'changed'; line: Line; before: Line; parts: Change[] };

type BlockLike = {
  id?: string;
  type?: string;
  props?: Record<string, unknown>;
  content?: unknown;
  children?: BlockLike[];
};

const MARKS: Record<string, string> = {
  bulletListItem: '•',
  numberedListItem: '1.',
  quote: '❝',
  codeBlock: '</>',
  table: '▦',
  image: '🖼',
  embed: '▶',
  blockEmbed: '↳',
};

export function linesOf(body: string | null): Line[] | null {
  let parsed: { type?: string; blocks?: BlockLike[]; attrs?: unknown } | null = null;
  try {
    parsed = body ? JSON.parse(body) : { type: 'blocks', blocks: [] };
  } catch {
    return null;
  }
  if (parsed?.type !== 'blocks') return null;
  const attrs = cleanAttrs(parsed.attrs);
  const lines: Line[] = [];
  const seen = new Map<string, number>();
  const walk = (block: BlockLike, depth: number) => {
    const raw = block.id ?? 'block';
    const count = seen.get(raw) ?? 0;
    seen.set(raw, count + 1);
    const type = block.type ?? 'paragraph';
    const props = block.props ?? {};
    const mark =
      type === 'heading'
        ? `H${String(props.level ?? 1)}`
        : type === 'checkListItem'
          ? props.checked
            ? '☑'
            : '☐'
          : (MARKS[type] ?? '');
    const text =
      type === 'embed'
        ? String(props.url ?? '')
        : type === 'blockEmbed'
          ? 'Embedded block'
          : inlineText(block.content) || String(props.name ?? props.caption ?? props.url ?? '');
    lines.push({
      // A copied block can repeat an id; later copies count as different blocks.
      id: count ? `${raw}~${count}` : raw,
      type,
      depth,
      mark,
      text,
      attrs: block.id && attrs[block.id] ? describeAttrs(attrs[block.id]) : '',
    });
    block.children?.forEach((child) => walk(child, depth + 1));
  };
  (parsed.blocks ?? []).forEach((block) => walk(block, 0));
  return lines;
}

export function diffNotes(before: Line[], after: Line[]): DiffRow[] {
  const byId = new Map(before.map((line) => [line.id, line]));
  const afterById = new Map(after.map((line) => [line.id, line]));
  const rows: DiffRow[] = [];
  for (const part of diffArrays(
    before.map((line) => line.id),
    after.map((line) => line.id)
  )) {
    for (const id of part.value) {
      if (part.removed) rows.push({ kind: 'removed', line: byId.get(id)! });
      else if (part.added) rows.push({ kind: 'added', line: afterById.get(id)! });
      else {
        const old = byId.get(id)!;
        const now = afterById.get(id)!;
        const same = old.text === now.text && old.mark === now.mark && old.type === now.type && old.attrs === now.attrs;
        rows.push(
          same
            ? { kind: 'same', line: now }
            : { kind: 'changed', line: now, before: old, parts: diffWords(old.text, now.text) }
        );
      }
    }
  }
  return rows;
}
