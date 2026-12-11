import { CornerDownRight, Pencil, SlidersHorizontal } from 'lucide-react';
import { Pill } from '@/components/ui/badges';
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { cleanAttrs, describeAttrs } from '@/components/editor/blockAttrs';
import { BlockPropertiesDialog } from '@/components/editor/BlockProperties';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { makeTarget, openTarget } from '@/lib/targets';
import { useEditors, type BlockAttrs } from '@/store/editors';
import { useCanEdit, useStore } from '@/store/store';

// Block properties: the ones in this note (click to go to the block), and finding blocks anywhere in
// the space by a property and its value.

type BlockLike = { id: string; type?: string; content?: unknown; children?: BlockLike[] };
type Found = {
  docKind: 'item' | 'folder';
  docId: string;
  blockId: string;
  text: string;
  docTitle: string;
  attrs: Record<string, string>;
};
type Key = { key: string; count: number; values: { value: string; count: number }[] };

const textOf = (content: unknown): string =>
  Array.isArray(content)
    ? content
        .map(
          (part: { text?: string; content?: unknown; props?: { label?: string } }) =>
            part.text ?? part.props?.label ?? textOf(part.content)
        )
        .join('')
    : '';

function blockTexts(blocks: BlockLike[]) {
  const out = new Map<string, string>();
  const walk = (block: BlockLike) => {
    out.set(block.id, textOf(block.content).trim());
    block.children?.forEach(walk);
  };
  blocks.forEach(walk);
  return out;
}

// The note's blocks and properties: from its open editor, or else as last saved.
function useNoteAttrs(docKey: string): { attrs: BlockAttrs; texts: Map<string, string>; live: boolean } {
  const entry = useEditors((state) => state.entries[docKey]);
  useEditors((state) => state.version[docKey]);
  const [kind, id] = docKey.split(':');
  const body = useStore((state) => (kind === 'item' ? state.items[id]?.body : state.folders[id]?.body) ?? null);
  if (entry?.attrs)
    return { attrs: entry.attrs(), texts: blockTexts(entry.editor.document as BlockLike[]), live: true };
  try {
    const parsed = body ? JSON.parse(body) : null;
    if (parsed?.type === 'blocks') {
      return { attrs: cleanAttrs(parsed.attrs), texts: blockTexts(parsed.blocks ?? []), live: false };
    }
  } catch {
    // not a block document
  }
  return { attrs: {}, texts: new Map(), live: false };
}

function Chips({ pairs }: { pairs: Record<string, string> }) {
  return (
    <span className="flex flex-wrap items-center gap-1">
      {Object.entries(pairs).map(([key, value]) => (
        <Pill key={key} tone="muted" size="sm">
          {value ? `${key}: ${value}` : key}
        </Pill>
      ))}
    </span>
  );
}

function SpaceSearch() {
  const spaceId = useStore((state) => state.spaceId);
  const [keys, setKeys] = useState<Key[]>([]);
  const [key, setKey] = useState('');
  const [value, setValue] = useState('');
  const [found, setFound] = useState<Found[] | null>(null);
  const loadKeys = useCallback(() => {
    if (!spaceId) return;
    api
      .get<{ keys: Key[] }>(`/spaces/${spaceId}/block-properties`)
      .then((data) => setKeys(data.keys))
      .catch(() => {});
  }, [spaceId]);
  useEffect(() => {
    loadKeys();
    window.addEventListener('focus', loadKeys);
    return () => window.removeEventListener('focus', loadKeys);
  }, [loadKeys]);
  useEffect(() => {
    if (!spaceId || !key) {
      setFound(null);
      return;
    }
    let cancelled = false;
    const query = new URLSearchParams({ key, ...(value ? { value } : {}) });
    api
      .get<{ blocks: Found[] }>(`/spaces/${spaceId}/block-properties?${query}`)
      .then((data) => !cancelled && setFound(data.blocks))
      .catch(() => !cancelled && setFound([]));
    return () => {
      cancelled = true;
    };
  }, [spaceId, key, value]);
  const values = keys.find((k) => k.key === key)?.values ?? [];

  return (
    <section className="grid gap-2 px-4 py-3">
      <h3 className="text-muted-foreground text-xs font-medium">Find blocks by property</h3>
      {keys.length === 0 ? (
        <p className="text-muted-foreground text-sm">No blocks in this space have properties yet.</p>
      ) : (
        <div className="flex gap-2">
          <select
            value={key}
            onChange={(event) => {
              setKey(event.target.value);
              setValue('');
            }}
            aria-label="Property"
            className="bg-background min-w-0 flex-1 rounded-md border px-2 py-1 text-sm"
          >
            <option value="">Choose a property…</option>
            {keys.map((k) => (
              <option key={k.key} value={k.key}>
                {k.key} ({k.count})
              </option>
            ))}
          </select>
          <select
            value={value}
            onChange={(event) => setValue(event.target.value)}
            aria-label="Value"
            disabled={!key}
            className="bg-background min-w-0 flex-1 rounded-md border px-2 py-1 text-sm"
          >
            <option value="">Any value</option>
            {values.map((v) => (
              <option key={v.value} value={v.value}>
                {v.value || '(empty)'} ({v.count})
              </option>
            ))}
          </select>
        </div>
      )}
      {found && (
        <ul className="grid gap-1" aria-label="Blocks found">
          {found.length === 0 && <li className="text-muted-foreground text-sm">No blocks match.</li>}
          {found.map((block) => (
            <li key={`${block.docId}-${block.blockId}`}>
              <button
                type="button"
                onClick={(event) => openTarget(makeTarget(`${block.docKind}:${block.docId}`, block.blockId), event)}
                className="hover:bg-muted/60 grid w-full gap-1 rounded-lg border px-2.5 py-1.5 text-left"
              >
                <span className="text-muted-foreground truncate text-xs">{block.docTitle}</span>
                <span className="line-clamp-2 text-xs">{block.text || 'An empty block'}</span>
                <Chips pairs={block.attrs} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function PropertiesPanel({ docKey }: { docKey: string }) {
  const canEdit = useCanEdit();
  const { attrs, texts, live } = useNoteAttrs(docKey);
  const entry = useEditors((state) => state.entries[docKey]);
  const [, setParams] = useSearchParams();
  const [editing, setEditing] = useState<string | null>(null);
  const rows = Object.entries(attrs).filter(([id]) => texts.has(id));
  const go = (blockId: string) => {
    if (live) {
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.set('b', blockId);
          return next;
        },
        { replace: true }
      );
    } else openTarget(makeTarget(docKey, blockId));
  };

  return (
    <div className="pb-4">
      <section className="grid gap-2 px-4 py-3">
        <h3 className="text-muted-foreground text-xs font-medium">
          In this note <span className="tabular-nums">{rows.length}</span>
        </h3>
        {rows.length === 0 ? (
          <p className="text-muted-foreground flex gap-2 text-sm">
            <SlidersHorizontal className="mt-0.5 size-4 shrink-0" />
            {canEdit
              ? 'Give a block properties (like status: done) from the handle beside it: choose “Properties…”.'
              : 'No blocks in this note have properties.'}
          </p>
        ) : (
          <ul className="grid gap-1">
            {rows.map(([blockId, pairs]) => (
              <li key={blockId} className="flex items-start gap-1 rounded-lg border">
                <button
                  type="button"
                  onClick={() => go(blockId)}
                  className="hover:bg-muted/60 grid min-w-0 flex-1 gap-1 rounded-lg px-2.5 py-1.5 text-left"
                >
                  <span className="flex gap-1.5 text-xs">
                    <CornerDownRight className="text-muted-foreground mt-0.5 size-3 shrink-0" />
                    <span className="line-clamp-2">{texts.get(blockId) || 'An empty block'}</span>
                  </span>
                  <Chips pairs={pairs} />
                </button>
                {canEdit && entry?.setAttrs && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="text-muted-foreground m-1"
                    aria-label={`Edit properties: ${describeAttrs(pairs)}`}
                    title="Edit properties"
                    onClick={() => setEditing(blockId)}
                  >
                    <Pencil />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <SpaceSearch />
      <BlockPropertiesDialog
        blockId={editing}
        label={editing ? (texts.get(editing) ?? '') : ''}
        pairs={(editing && attrs[editing]) || {}}
        editable={canEdit}
        onSave={(pairs) => editing && entry?.setAttrs?.(editing, pairs)}
        onClose={() => setEditing(null)}
      />
    </div>
  );
}
