import { Bookmark, CornerDownRight, FileText, Folder as FolderIcon, Hash, RefreshCw, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { api, ApiError } from '@/lib/api';
import { itemPath, KIND_ICON } from '@/lib/items';
import { navigateTo, openOptionsFor } from '@/lib/navigation';
import { makeTarget, openTarget } from '@/lib/targets';
import { cn } from '@/lib/utils';
import { useCanEdit, useStore } from '@/store/store';
import { useUi } from '@/store/ui';

// Panels for connected notes: what links here (Backlinks), bookmarked blocks, and tags.

type DocGroup = {
  docKind: 'item' | 'folder';
  docId: string;
  title: string;
  blocks: { blockId: string; text: string; via?: string }[];
};

function Section({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return (
    <section className="px-3 py-2">
      <h3 className="text-muted-foreground px-1 pb-1.5 text-xs font-medium">
        {title} <span className="tabular-nums">{count}</span>
      </h3>
      {children}
    </section>
  );
}

function DocGroups({ groups, muted }: { groups: DocGroup[]; muted?: boolean }) {
  return (
    <ul className="grid gap-2">
      {groups.map((group) => {
        const docKey = `${group.docKind}:${group.docId}`;
        return (
          <li key={docKey} className="rounded-lg border">
            <button
              type="button"
              onClick={(event) => openTarget(docKey, event)}
              className="hover:bg-muted/60 flex w-full items-center gap-2 rounded-t-lg px-2.5 py-1.5 text-left text-sm font-medium"
            >
              {group.docKind === 'folder' ? (
                <FolderIcon className="text-muted-foreground size-3.5 shrink-0" />
              ) : (
                <FileText className="text-muted-foreground size-3.5 shrink-0" />
              )}
              <span className="truncate">{group.title}</span>
            </button>
            <ul className="border-t">
              {group.blocks.map((block) => (
                <li key={block.blockId}>
                  <button
                    type="button"
                    onClick={(event) => openTarget(makeTarget(docKey, block.blockId), event)}
                    className={cn(
                      'hover:bg-muted/60 flex w-full gap-1.5 px-2.5 py-1.5 text-left text-xs leading-relaxed',
                      muted ? 'text-muted-foreground' : 'text-foreground/85'
                    )}
                  >
                    <CornerDownRight className="text-muted-foreground mt-0.5 size-3 shrink-0" />
                    <span className={cn('line-clamp-3 min-w-0 flex-1', !block.text && 'italic')}>
                      {block.text || (block.via === 'embed' ? 'Shows a block from this note' : 'An empty block')}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </li>
        );
      })}
    </ul>
  );
}

export function BacklinksPanel({ docKey }: { docKey: string }) {
  const [data, setData] = useState<{ links: DocGroup[]; mentions: DocGroup[] } | null>(null);
  const [kind, id] = docKey.split(':');
  const load = useCallback(() => {
    api
      .get<{ links: DocGroup[]; mentions: DocGroup[] }>(`/notes/${kind}/${id}/backlinks`)
      .then(setData)
      .catch(() => setData({ links: [], mentions: [] }));
  }, [kind, id]);
  useEffect(() => {
    load();
    // Links saved elsewhere: look again when coming back to the window.
    window.addEventListener('focus', load);
    return () => window.removeEventListener('focus', load);
  }, [load]);

  if (!data) return <p className="text-muted-foreground p-4 text-sm">Looking for links…</p>;
  return (
    <div className="pb-4">
      <div className="flex justify-end px-2 pt-1">
        <Button
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground"
          onClick={load}
          aria-label="Refresh"
          title="Refresh"
        >
          <RefreshCw />
        </Button>
      </div>
      <Section title="Linked from" count={data.links.length}>
        {data.links.length ? (
          <DocGroups groups={data.links} />
        ) : (
          <p className="text-muted-foreground px-1 text-sm">
            Nothing links here yet. In another note, type <kbd className="bg-muted rounded px-1">@</kbd> or{' '}
            <kbd className="bg-muted rounded px-1">[[</kbd> to link to this one.
          </p>
        )}
      </Section>
      {data.mentions.length > 0 && (
        <Section title="Mentioned without a link" count={data.mentions.length}>
          <DocGroups groups={data.mentions} muted />
        </Section>
      )}
    </div>
  );
}

type BookmarkRow = {
  id: string;
  docKind: 'item' | 'folder';
  docId: string;
  blockId: string;
  label: string;
  docTitle: string;
};

export function BookmarksPanel() {
  const spaceId = useStore((state) => state.spaceId);
  const canEdit = useCanEdit();
  const [rows, setRows] = useState<BookmarkRow[] | null>(null);
  const load = useCallback(() => {
    if (!spaceId) return;
    api
      .get<{ bookmarks: BookmarkRow[] }>(`/spaces/${spaceId}/bookmarks`)
      .then((data) => setRows(data.bookmarks))
      .catch(() => setRows([]));
  }, [spaceId]);
  useEffect(() => {
    load();
    window.addEventListener('linkr:bookmarks', load);
    window.addEventListener('focus', load);
    return () => {
      window.removeEventListener('linkr:bookmarks', load);
      window.removeEventListener('focus', load);
    };
  }, [load]);

  const remove = async (row: BookmarkRow) => {
    try {
      await api.delete(`/bookmarks/${row.id}`);
      setRows((list) => list?.filter((r) => r.id !== row.id) ?? null);
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : 'Couldn’t remove the bookmark');
    }
  };

  if (!rows) return <p className="text-muted-foreground p-4 text-sm">Loading…</p>;
  if (!rows.length) {
    return (
      <div className="text-muted-foreground flex flex-col items-center gap-2 px-6 py-10 text-center text-sm">
        <Bookmark className="size-5" />
        Bookmark any block from its handle (⋮⋮ beside it) to find it here.
      </div>
    );
  }
  return (
    <ul className="grid gap-0.5 p-2">
      {rows.map((row) => (
        <li key={row.id} className="group/row hover:bg-muted/60 flex items-start gap-2 rounded-md px-2 py-1.5">
          <Bookmark className="text-primary mt-0.5 size-3.5 shrink-0" />
          <button
            type="button"
            className="min-w-0 flex-1 text-left"
            onClick={(event) => openTarget(makeTarget(`${row.docKind}:${row.docId}`, row.blockId), event)}
          >
            <span className="line-clamp-2 text-sm">{row.label}</span>
            <span className="text-muted-foreground block truncate text-xs">{row.docTitle}</span>
          </button>
          {canEdit && (
            <button
              type="button"
              onClick={() => void remove(row)}
              aria-label="Remove bookmark"
              className="text-muted-foreground hover:text-foreground invisible shrink-0 group-hover/row:visible"
            >
              <X className="size-3.5" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

export function TagsPanel() {
  const tags = useStore((state) => state.tags);
  const items = useStore((state) => state.items);
  const focus = useUi((state) => state.tagFocus);
  const [selected, setSelected] = useState<string | null>(focus);
  const [notes, setNotes] = useState<DocGroup[] | null>(null);
  // Take the tag clicked in a note, then clear it so it opens the panel only once.
  useEffect(() => {
    if (!focus) return;
    setSelected(focus);
    useUi.setState({ tagFocus: null });
  }, [focus]);

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of Object.values(items)) {
      if (item.deletedAt) continue;
      for (const id of item.tagIds) map.set(id, (map.get(id) ?? 0) + 1);
    }
    return map;
  }, [items]);

  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    setNotes(null);
    api
      .get<{ notes: DocGroup[] }>(`/tags/${selected}/notes`)
      .then((data) => !cancelled && setNotes(data.notes))
      .catch(() => !cancelled && setNotes([]));
    return () => {
      cancelled = true;
    };
  }, [selected]);

  const list = Object.values(tags).sort((a, b) => a.title.localeCompare(b.title));
  if (!list.length) {
    return (
      <div className="text-muted-foreground flex flex-col items-center gap-2 px-6 py-10 text-center text-sm">
        <Hash className="size-5" />
        No tags yet. Type <kbd className="bg-muted rounded px-1">#</kbd> in a note to add one.
      </div>
    );
  }
  const tagged = selected
    ? Object.values(items).filter((item) => !item.deletedAt && item.tagIds.includes(selected))
    : [];
  return (
    <div className="pb-4">
      <div className="flex flex-wrap gap-1.5 p-3">
        {list.map((tag) => (
          <button
            key={tag.id}
            type="button"
            onClick={() => {
              setSelected(tag.id === selected ? null : tag.id);
            }}
            className={cn(
              'rounded-full border px-2.5 py-0.5 text-xs transition-colors duration-(--duration-fast)',
              tag.id === selected
                ? 'border-primary bg-primary/10 text-foreground'
                : 'text-muted-foreground hover:bg-muted'
            )}
          >
            #{tag.title} {counts.get(tag.id) ? <span className="tabular-nums">· {counts.get(tag.id)}</span> : null}
          </button>
        ))}
      </div>
      {selected && (
        <>
          {tagged.length > 0 && (
            <Section title="Items" count={tagged.length}>
              <ul className="grid gap-0.5">
                {tagged.map((item) => {
                  const Icon = KIND_ICON[item.kind];
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={(event) => navigateTo(itemPath(item), openOptionsFor(event))}
                        className="hover:bg-muted/60 flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-sm"
                      >
                        <Icon className="text-muted-foreground size-3.5 shrink-0" />
                        <span className="truncate">{item.title}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </Section>
          )}
          <Section title="In notes" count={notes?.length ?? 0}>
            {notes === null ? (
              <p className="text-muted-foreground px-1 text-sm">Looking…</p>
            ) : notes.length ? (
              <DocGroups groups={notes} />
            ) : (
              <p className="text-muted-foreground px-1 text-sm">No notes use this tag yet.</p>
            )}
          </Section>
        </>
      )}
    </div>
  );
}
