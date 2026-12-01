import { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { ItemNotes } from '@/components/editor/Notes';
import { ItemBody, useNotesPlace } from '@/components/item-body/ItemBody';
import { countWords, NoteSurface, type Crumb } from '@/components/editor/NoteSurface';
import { Favicon } from '@/components/items/ItemParts';
import { PanelArea } from '@/components/panels/PanelArea';
import { defaultMode } from '@/components/preview/Preview';
import { usePane, isFocusedPane } from '@/components/workspace/pane';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { documentFormat, startWriting } from '@/lib/document-files';
import { hostOf } from '@/lib/format';
import { externalUrl, itemPath, itemSubtitle } from '@/lib/items';
import { navigateTo } from '@/lib/navigation';
import { useSiblings } from '@/lib/siblings';
import { folderPath } from '@/lib/tree';
import type { Item } from '@/lib/types';
import { setLinkMode, setPageMode, useChrome, usePageMode } from '@/store/chrome';
import { updateItem, useCanEdit, useStore } from '@/store/store';
import { focusHighlight, focusItemTitle, useUi } from '@/store/ui';
import { openInTab } from '@/store/workspace';

// An item in its tab. Links and files have two modes, chosen in the browser bar above the page
// (store/chrome.ts): Viewing (the page, video or file, with notes and highlights in the panels) and
// Editing (the notes as a page, the source in a panel beside them). Notes open in Editing; Viewing
// shows them read-only.

const isTyping = (target: EventTarget | null) =>
  target instanceof Element &&
  !!target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])');

// The title, edited in place like a document title. Enter moves on to the text.
function TitleField({ item }: { item: Item }) {
  const [value, setValue] = useState(item.title);
  const ref = useRef<HTMLTextAreaElement>(null);
  const focusId = useUi((s) => s.focusTitleItemId);
  const canEdit = useCanEdit();
  const fit = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  };
  useEffect(fit, []);
  useEffect(() => {
    if (focusId !== item.id) return;
    ref.current?.focus();
    ref.current?.select();
    focusItemTitle(null);
  }, [focusId, item.id]);
  const commit = () => {
    const title = value.trim();
    if (!title) setValue(item.title);
    else if (title !== item.title) void updateItem(item.id, { title });
  };
  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      maxLength={1000}
      onChange={(event) => {
        setValue(event.target.value.replace(/\s*\n\s*/g, ' '));
        fit();
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          commit();
          // On to the note itself.
          (
            event.currentTarget.closest('article')?.querySelector('[contenteditable="true"]') as HTMLElement | null
          )?.focus();
        }
        if (event.key === 'Escape') setValue(item.title);
      }}
      aria-label="Title"
      readOnly={!canEdit}
      placeholder="Untitled"
      className="placeholder:text-muted-foreground/50 block w-full resize-none overflow-hidden bg-transparent text-3xl leading-tight font-bold tracking-tight outline-none sm:text-[2.5rem]"
    />
  );
}

// The notes of an item (or a note itself) as a page.
function WritePage({ item, editable }: { item: Item; editable: boolean }) {
  const folders = useStore((s) => s.folders);
  const crumbs: Crumb[] = [
    item.folderId && folders[item.folderId]
      ? folderPath(folders, item.folderId).map((folder) => ({
          label: folder.title,
          onOpen: () => navigateTo(`/s/${folder.spaceId}/f/${folder.id}`),
        }))
      : [{ label: 'Inbox', onOpen: () => navigateTo(`/s/${item.spaceId}`) }],
  ].flat();
  const source = externalUrl(item);
  const words = countWords(item.notes);
  return (
    <NoteSurface
      docKey={`item:${item.id}`}
      crumbs={crumbs}
      icon={item.kind === 'note' ? undefined : <Favicon item={item} />}
      title={<TitleField key={item.title} item={item} />}
      editable={editable}
      exportTitle={item.title}
      details={[
        item.kind !== 'note' && source && (
          <a href={source} target="_blank" rel="noopener noreferrer" className="hover:text-foreground hover:underline">
            {item.file ? itemSubtitle(item) : hostOf(item.url) || 'Open source'}
          </a>
        ),
        `${item.kind === 'note' ? 'Created' : 'Saved'} ${new Date(item.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`,
        words > 0 && `${words} ${words === 1 ? 'word' : 'words'}`,
      ]}
    >
      <ItemNotes item={item} variant="page" editable={editable} />
    </NoteSurface>
  );
}

export function ItemPage() {
  const { itemId } = useParams();
  return <ItemView key={itemId} />;
}

function ItemView() {
  const { spaceId, itemId = '' } = useParams();
  const pane = usePane();
  const ready = useStore((state) => state.spaceId === spaceId && !state.loading);
  const item = useStore((state) => state.items[itemId]);
  const folder = useStore((state) => (item?.folderId ? state.folders[item.folderId] : undefined));
  const canEdit = useCanEdit();
  const mode = usePageMode(itemId, item?.kind ?? 'link', canEdit);
  const linkMode = useChrome((state) => state.linkModes[itemId]) ?? (item ? defaultMode(item) : 'reader');
  const [searchParams] = useSearchParams();
  const focusId = useUi((s) => s.focusHighlightId);

  // Opened from a folder's highlights (?h=id): go to that highlight.
  useEffect(() => {
    const id = searchParams.get('h');
    if (id) focusHighlight(id);
  }, [searchParams]);

  // A link to a block in this item's notes opens them.
  const blockParam = searchParams.get('b');
  useEffect(() => {
    if (blockParam) setPageMode(itemId, 'write', false);
  }, [blockParam, itemId]);

  // Highlights live in the reader view (PDF highlights in the PDF viewer), so picking one views the page.
  const kind = item?.kind;
  useEffect(() => {
    if (!focusId || (kind !== 'link' && kind !== 'pdf')) return;
    setPageMode(itemId, 'read', false);
    if (kind === 'link') setLinkMode(itemId, 'reader');
  }, [focusId, kind, itemId]);

  // ← and → step through the folder (the bar shows where you are); Alt+M switches Editing and Viewing.
  const { previous, next } = useSiblings(item);
  const keys = useRef({ previous, next, mode, canEdit });
  useEffect(() => {
    keys.current = { previous, next, mode, canEdit };
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!isFocusedPane(pane) || isTyping(event.target) || document.querySelector('[role="dialog"]')) return;
      const { previous: before, next: after, mode: current, canEdit: may } = keys.current;
      if (event.altKey && !event.ctrlKey && !event.metaKey && event.code === 'KeyM') {
        event.preventDefault();
        const shown = useStore.getState().items[itemId];
        // Writing with a text file first asks what that means (lib/document-files.ts).
        if (may && current === 'read' && shown && documentFormat(shown)) startWriting(shown);
        else if (may) setPageMode(itemId, current === 'read' ? 'write' : 'read');
        return;
      }
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key === 'ArrowLeft' && before) openInTab(pane, itemPath(before));
      else if (event.key === 'ArrowRight' && after) openInTab(pane, itemPath(after));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pane, itemId]);

  const notesPlace = useNotesPlace(item, item?.kind === 'note' || mode === 'write');

  if (!ready) {
    return (
      <div className="flex flex-1 gap-4 p-4">
        <Skeleton className="flex-[3]" />
        <Skeleton className="flex-[2]" />
      </div>
    );
  }
  if (!item || item.deletedAt) {
    return (
      <div className="text-muted-foreground flex flex-1 flex-col items-center justify-center gap-3 text-sm">
        {item ? 'This item is in the Trash.' : 'This item doesn’t exist any more.'}
        <Button
          variant="outline"
          size="sm"
          onClick={() => navigateTo(folder ? `/s/${spaceId}/f/${folder.id}` : `/s/${spaceId}`)}
        >
          Open {folder?.title ?? 'Inbox'}
        </Button>
      </div>
    );
  }

  const isNote = item.kind === 'note';
  const writing = isNote || mode === 'write';

  const panelKind = isNote
    ? 'note'
    : notesPlace === 'body'
      ? 'item-view'
      : notesPlace === 'panel'
        ? 'item-side'
        : writing
          ? 'item-write'
          : 'item-read';

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1">
        {/* Keyed by mode so switching cross-fades the new view in (opacity only, nothing moves). */}
        <section key={mode} className="animate-in fade-in min-h-0 min-w-0 flex-1 duration-150 ease-(--ease-out-soft)">
          <ItemBody
            item={item}
            writing={writing}
            linkMode={linkMode}
            onModeChange={(next) => setLinkMode(item.id, next)}
            writePage={<WritePage item={item} editable={canEdit && mode === 'write'} />}
          />
        </section>
        <PanelArea kind={panelKind} item={item} folder={folder} docKey={writing ? `item:${item.id}` : undefined} />
      </div>
    </div>
  );
}
