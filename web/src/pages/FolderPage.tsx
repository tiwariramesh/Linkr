import { FolderTabs, FolderTasks, useFolderShow, useFolderTasks } from '@/components/folders/FolderTasks';
import { ArchiveRestore, Eye, LayoutGrid, List, Table2, Undo2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router';
import { useFeature } from '@/lib/features';
import { useShallow } from 'zustand/react/shallow';
import { FindResourcesButton } from '@/components/ai/ResourceFinder';
import { FolderHeader } from '@/components/folders/FolderHeader';
import {
  FolderSearch,
  NewNoteButton,
  PageTitle,
  QuickAdd,
  SelectionBar,
  SubfolderTiles,
} from '@/components/folders/FolderPageParts';
import { ItemsView } from '@/components/items/ItemsView';
import { PanelArea } from '@/components/panels/PanelArea';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { readInboxView, saveInboxView } from '@/lib/inbox-view';
import { childFolders, folderStatus, itemCounts, itemsInFolder } from '@/lib/tree';
import type { FolderView, Item, SortMode, Tag } from '@/lib/types';
import { cn } from '@/lib/utils';
import { restoreFolder, setSelection, updateFolder, useCanEdit, useStore } from '@/store/store';

const SORT_LABELS: Record<SortMode, string> = {
  manual: 'Custom order',
  newest: 'Newest first',
  oldest: 'Oldest first',
  title: 'Title A–Z',
};

function matches(item: Item, tags: Record<string, Tag>, query: string) {
  const q = query.toLowerCase();
  return (
    item.title.toLowerCase().includes(q) ||
    item.url.toLowerCase().includes(q) ||
    item.notes.toLowerCase().includes(q) ||
    item.description.toLowerCase().includes(q) ||
    item.tagIds.some((id) => tags[id]?.title.toLowerCase().includes(q.replace(/^#/, '')))
  );
}

// The kind filter: everything, or just links, notes or files (images, videos and PDFs count as files).
type KindFilter = 'all' | 'link' | 'note' | 'file';
const KIND_FILTERS: { id: KindFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'link', label: 'Links' },
  { id: 'note', label: 'Notes' },
  { id: 'file', label: 'Files' },
];
const kindGroup = (item: Item): KindFilter => (item.kind === 'link' || item.kind === 'note' ? item.kind : 'file');

function EmptyItems({
  query,
  onClear,
  title,
  hint,
}: {
  query: string;
  onClear: () => void;
  title: string;
  hint: string;
}) {
  return (
    <div className="item-in flex flex-col items-center gap-1 rounded-xl border border-dashed px-6 py-12 text-center">
      {query ? (
        <>
          <p className="text-sm font-medium">Nothing matches “{query}”</p>
          <p className="text-muted-foreground text-sm">Try fewer words, or a #tag.</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={onClear}>
            Clear search
          </Button>
        </>
      ) : (
        <>
          <p className="text-sm font-medium">{title}</p>
          <p className="text-muted-foreground max-w-sm text-sm">{hint}</p>
        </>
      )}
    </div>
  );
}

// A fresh page per folder, so search text and selection never carry over.
export function FolderPage() {
  const { folderId } = useParams();
  return <FolderContents key={folderId ?? 'inbox'} />;
}

function FolderContents() {
  const { spaceId, folderId = null } = useParams();
  const ready = useStore((state) => state.spaceId === spaceId && !state.loading);
  const folder = useStore((state) => (folderId ? state.folders[folderId] : undefined));
  const status = useStore((state) =>
    folderId && state.folders[folderId] ? folderStatus(state.folders, folderId) : 'active'
  );
  const subfolders = useStore(useShallow((state) => childFolders(state.folders, folderId)));
  const allItems = useStore((state) => state.items);
  const tags = useStore((state) => state.tags);
  const canEdit = useCanEdit();
  const [inboxView, setInboxView] = useState(readInboxView);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<KindFilter>('all');

  const view = folderId ? (folder?.view ?? {}) : inboxView;
  const layout = view.layout ?? 'cards';
  const sort = view.sort ?? 'manual';

  const counts = useMemo(() => itemCounts(allItems), [allItems]);
  const inFolder = useMemo(() => itemsInFolder(allItems, folderId, sort), [allItems, folderId, sort]);
  const kindCounts = useMemo(() => {
    const out: Record<KindFilter, number> = { all: inFolder.length, link: 0, note: 0, file: 0 };
    for (const item of inFolder) out[kindGroup(item)]++;
    return out;
  }, [inFolder]);
  const items = useMemo(
    () =>
      inFolder.filter(
        (item) => (kind === 'all' || kindGroup(item) === kind) && (!query.trim() || matches(item, tags, query.trim()))
      ),
    [inFolder, query, tags, kind]
  );
  const total = inFolder.length;
  const [show, setShow] = useFolderShow();
  const folderTasks = useFolderTasks(folderId);
  const todoOn = useFeature('todo');
  const filtering = kind !== 'all' || !!query.trim();

  // Selection belongs to the folder on screen; Escape clears it.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelection([]);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      setSelection([]);
    };
  }, []);

  const changeView = (patch: FolderView) => {
    if (folderId) {
      void updateFolder(folderId, { view: patch });
    } else {
      const next = { ...inboxView, ...patch };
      setInboxView(next);
      saveInboxView(next);
    }
  };

  if (!ready) {
    return (
      <div className="mx-auto w-full max-w-6xl space-y-6 p-6">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-12 w-full" />
        <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="aspect-[4/3] rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  if (folderId && !folder) {
    return <div className="text-muted-foreground p-10 text-center">This folder doesn’t exist any more.</div>;
  }

  // Trashed folders, and anything for viewers of a shared space, can be looked at but not changed.
  const readOnly = status === 'trashed' || !canEdit;
  return (
    <div className="flex min-h-0 flex-1">
      <div data-tab-scroll className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 pb-24 sm:p-6">
          {status === 'trashed' && folder && (
            <div className="bg-destructive/10 text-destructive flex items-center justify-between gap-3 rounded-lg px-4 py-2 text-sm">
              This folder is in the Trash.
              <Button size="sm" variant="outline" onClick={() => restoreFolder(folder.id)}>
                <Undo2 /> Restore
              </Button>
            </div>
          )}
          {status === 'archived' && folder && (
            <div className="bg-muted flex items-center justify-between gap-3 rounded-lg px-4 py-2 text-sm">
              This folder is archived. It stays searchable but out of the sidebar.
              {folder.archivedAt && (
                <Button size="sm" variant="outline" onClick={() => updateFolder(folder.id, { archived: false })}>
                  <ArchiveRestore /> Unarchive
                </Button>
              )}
            </div>
          )}

          {folder ? (
            <FolderHeader folder={folder} />
          ) : (
            <PageTitle
              title="Inbox"
              description="Everything you save lands here first. Drag it into a folder when you’re ready."
            />
          )}

          {!canEdit && (
            <div className="bg-muted text-muted-foreground flex items-center gap-2 rounded-lg px-4 py-2 text-sm">
              <Eye className="size-4" /> You can view this space. Ask its owner if you need to make changes.
            </div>
          )}

          {folder && status !== 'trashed' && (subfolders.length > 0 || (canEdit && items.length === 0)) && (
            <SubfolderTiles parent={folder} folders={subfolders} counts={counts} canAdd={canEdit} />
          )}

          {!readOnly && show === 'items' && (
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <QuickAdd folderId={folderId} />
              </div>
              <FindResourcesButton folderId={folderId} />
            </div>
          )}

          {/* The items' own toolbar: the heading and a kind filter on the left; search, sort, view and
              New note on the right. On a phone the tools take a row of their own. */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-3 border-b pb-3">
            {folder && todoOn ? (
              <FolderTabs show={show} onShow={setShow} items={total} tasks={folderTasks.length} />
            ) : (
              <h2 className="flex items-center gap-2 text-base font-semibold">
                Items
                <span className="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-xs font-medium tabular-nums">
                  {total}
                </span>
              </h2>
            )}
            {total > 0 && show === 'items' && (
              <div role="radiogroup" aria-label="Show" className="flex items-center gap-1">
                {KIND_FILTERS.filter((f) => f.id === 'all' || kindCounts[f.id] > 0).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    role="radio"
                    aria-checked={kind === f.id}
                    onClick={() => setKind(f.id)}
                    className={cn(
                      'flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium transition-colors duration-(--duration-fast) max-sm:h-9',
                      kind === f.id ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-muted'
                    )}
                  >
                    {f.label}
                    {f.id !== 'all' && <span className="tabular-nums opacity-70">{kindCounts[f.id]}</span>}
                  </button>
                ))}
              </div>
            )}
            {total > 0 && show === 'items' && (
              <div className="order-last flex w-full items-center gap-1.5 sm:order-none sm:ml-auto sm:w-auto">
                <FolderSearch value={query} onChange={setQuery} />
                <Select value={sort} onValueChange={(value) => changeView({ sort: value as SortMode })}>
                  <SelectTrigger size="sm" className="w-36 max-sm:h-10! max-sm:flex-1" aria-label="Sort">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(SORT_LABELS) as SortMode[]).map((mode) => (
                      <SelectItem key={mode} value={mode}>
                        {SORT_LABELS[mode]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  value={layout}
                  onValueChange={(value) => value && changeView({ layout: value as FolderView['layout'] })}
                >
                  <ToggleGroupItem value="cards" aria-label="Cards" title="Cards" className="max-sm:size-10!">
                    <LayoutGrid />
                  </ToggleGroupItem>
                  <ToggleGroupItem value="list" aria-label="List" title="List" className="max-sm:size-10!">
                    <List />
                  </ToggleGroupItem>
                  <ToggleGroupItem value="table" aria-label="Table" title="Table" className="max-sm:size-10!">
                    <Table2 />
                  </ToggleGroupItem>
                </ToggleGroup>
              </div>
            )}
            {!readOnly && show === 'items' && (
              <div className={cn('ml-auto', total > 0 && 'sm:ml-0')}>
                <NewNoteButton folderId={folderId} />
              </div>
            )}
          </div>

          {show === 'tasks' && folder ? (
            <FolderTasks folder={folder} tasks={folderTasks} readOnly={readOnly} />
          ) : items.length > 0 ? (
            <ItemsView items={items} layout={layout} reorderable={sort === 'manual' && !filtering && !readOnly} />
          ) : (
            <EmptyItems
              query={
                query.trim() || (kind !== 'all' ? KIND_FILTERS.find((f) => f.id === kind)!.label.toLowerCase() : '')
              }
              onClear={() => {
                setQuery('');
                setKind('all');
              }}
              title={folderId ? 'Nothing here yet' : 'Your Inbox is empty'}
              hint={
                readOnly
                  ? 'Items added to this folder will show up here.'
                  : 'Paste a link or type a note in the box above, or drop files anywhere on this page.'
              }
            />
          )}
        </div>
        <SelectionBar />
      </div>
      {folder && status !== 'trashed' && <PanelArea kind="folder" folder={folder} />}
    </div>
  );
}
