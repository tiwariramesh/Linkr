import { BookOpen, ChevronLeft, ChevronRight, ExternalLink, Globe, History, PenLine, Presentation } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { ItemNotes } from '@/components/editor/Notes';
import { ItemBody, useNotesInBody } from '@/components/item-body/ItemBody';
import { countWords, NoteSurface, type Crumb } from '@/components/editor/NoteSurface';
import { Favicon, ItemMenu } from '@/components/items/ItemParts';
import { PanelArea } from '@/components/panels/PanelArea';
import { defaultMode, type LinkMode } from '@/components/preview/Preview';
import { usePane, isFocusedPane } from '@/components/workspace/pane';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/skeleton';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { documentFormat, startWriting } from '@/lib/document-files';
import { videoEmbedUrl } from '@/lib/embed';
import { formatSessionDate, hostOf } from '@/lib/format';
import { readInboxView } from '@/lib/inbox-view';
import { externalUrl, itemPath, itemSubtitle } from '@/lib/items';
import { navigateTo } from '@/lib/navigation';
import { startPresenting } from '@/lib/present';
import { folderPath, itemsInFolder } from '@/lib/tree';
import { sameLinkElsewhere } from '@/lib/urls';
import type { Item } from '@/lib/types';
import { cn } from '@/lib/utils';
import { updateItem, useCanEdit, useStore } from '@/store/store';
import { focusHighlight, focusItemTitle, useUi } from '@/store/ui';
import { openInTab } from '@/store/workspace';

// An item in its tab. Links and files have two modes: Read (the page, video or file, with notes and
// highlights in the panels) and Write (the notes as a page, the source in a panel beside them).
// Notes are always written.

type Mode = 'read' | 'write';
const MODES_KEY = 'linkr-item-modes';

function readMode(itemId: string): Mode {
  try {
    return (JSON.parse(localStorage.getItem(MODES_KEY) ?? '{}') as Record<string, Mode>)[itemId] ?? 'read';
  } catch {
    return 'read';
  }
}
function writeMode(itemId: string, mode: Mode) {
  try {
    const modes = JSON.parse(localStorage.getItem(MODES_KEY) ?? '{}') as Record<string, Mode>;
    delete modes[itemId];
    if (mode === 'write') modes[itemId] = mode;
    // Most recent last; old entries fall off.
    const entries = Object.entries(modes).slice(-300);
    localStorage.setItem(MODES_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // storage blocked
  }
}

// One option of the Read/Write switch: the chosen one sits raised on the muted track.
// Both switches in the header (Read/Write and Live/Reader) share this look.
const TRACK = 'bg-muted gap-0.5 rounded-lg p-0.5';
const SEGMENT =
  'text-muted-foreground hover:text-foreground hover:bg-transparent data-[state=on]:bg-background data-[state=on]:text-foreground h-7 rounded-md px-2.5 transition-[color,background-color,box-shadow] duration-(--duration-fast) data-[state=on]:shadow-xs max-sm:h-9 max-sm:px-3';
// Header buttons: 32px on a desktop, 40px to tap on a phone.
const HEADER_BUTTON = 'max-sm:size-10';

const isTyping = (target: EventTarget | null) =>
  target instanceof Element &&
  !!target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])');

// The same link saved in other folders: where else it has been used, across sessions and terms.
function UsedIn({ item }: { item: Item }) {
  const items = useStore((s) => s.items);
  const folders = useStore((s) => s.folders);
  const others = useMemo(() => sameLinkElsewhere(items, item), [items, item]);
  if (others.length === 0) return null;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" title="Where else this link is saved">
          <History /> <span className="hidden lg:inline">Used in</span> {others.length}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-1">
        <p className="text-muted-foreground px-2 pt-1.5 pb-1 text-xs">Also saved in</p>
        {others.map((other) => {
          const folder = other.folderId ? folders[other.folderId] : undefined;
          return (
            <button
              key={other.id}
              type="button"
              onClick={() => navigateTo(itemPath(other))}
              className="hover:bg-muted flex w-full flex-col rounded-md px-2 py-1.5 text-left"
            >
              <span className="truncate text-sm">
                {folder
                  ? folderPath(folders, folder.id)
                      .map((f) => f.title)
                      .join(' / ')
                  : 'Inbox'}
              </span>
              <span className="text-muted-foreground truncate text-xs">
                {[
                  folder?.term,
                  folder?.sessionDate && formatSessionDate(folder.sessionDate),
                  other.deletedAt && 'in Trash',
                ]
                  .filter(Boolean)
                  .join(' · ') || `Saved ${new Date(other.createdAt).toLocaleDateString()}`}
              </span>
            </button>
          );
        })}
      </PopoverContent>
    </Popover>
  );
}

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
function WritePage({ item }: { item: Item }) {
  const folders = useStore((s) => s.folders);
  const canEdit = useCanEdit();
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
      editable={canEdit}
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
      <ItemNotes item={item} variant="page" />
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
  const items = useStore((state) => state.items);
  const [linkMode, setLinkMode] = useState<LinkMode>(() => (item ? defaultMode(item) : 'reader'));
  const [mode, setModeState] = useState<Mode>(() => readMode(itemId));
  const [searchParams] = useSearchParams();
  const focusId = useUi((s) => s.focusHighlightId);

  const setMode = (next: Mode) => {
    // Writing with a text file first asks what that means (lib/document-files.ts).
    if (next === 'write' && item && documentFormat(item)) return void startWriting(item);
    setModeState(next);
    writeMode(itemId, next);
  };

  // "Edit as note" on an uploaded .md or .docx file opens Write mode (lib/document-files.ts).
  useEffect(() => {
    const listen = (event: Event) => {
      const detail = (event as CustomEvent<{ itemId: string; mode: Mode }>).detail;
      if (detail?.itemId !== itemId) return;
      setModeState(detail.mode);
      writeMode(itemId, detail.mode);
    };
    window.addEventListener('linkr:item-mode', listen);
    return () => window.removeEventListener('linkr:item-mode', listen);
  }, [itemId]);

  // Opened from a folder's highlights (?h=id): go to that highlight.
  useEffect(() => {
    const id = searchParams.get('h');
    if (id) focusHighlight(id);
  }, [searchParams]);

  // A link to a block in this item's notes opens them.
  const blockParam = searchParams.get('b');
  useEffect(() => {
    if (blockParam) setModeState('write');
  }, [blockParam]);

  // Highlights live in the reader view, so picking one reads the page.
  if (focusId && item?.kind === 'link' && (mode !== 'read' || linkMode !== 'reader')) {
    setModeState('read');
    setLinkMode('reader');
  }
  // PDF highlights are in the PDF viewer, shown in Read mode.
  if (focusId && item?.kind === 'pdf' && mode !== 'read') setModeState('read');

  // Previous and next follow the folder's order on screen.
  const siblings = useMemo(() => {
    if (!item) return [];
    const sort = (folder ? folder.view.sort : readInboxView().sort) ?? 'manual';
    return itemsInFolder(items, item.folderId, sort);
  }, [items, item, folder]);
  const index = siblings.findIndex((sibling) => sibling.id === itemId);
  const previous = index > 0 ? siblings[index - 1] : undefined;
  const next = index >= 0 ? siblings[index + 1] : undefined;
  const keys = useRef({ previous, next, mode, isNote: item?.kind === 'note', item });
  useEffect(() => {
    keys.current = { previous, next, mode, isNote: item?.kind === 'note', item };
  });

  // ← and → step through the folder; Alt+M switches between reading and writing.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!isFocusedPane(pane) || isTyping(event.target) || document.querySelector('[role="dialog"]')) return;
      const { previous: before, next: after, mode: current, isNote, item: shown } = keys.current;
      if (event.altKey && !event.ctrlKey && !event.metaKey && event.code === 'KeyM' && !isNote) {
        event.preventDefault();
        const nextMode = current === 'read' ? 'write' : 'read';
        if (nextMode === 'write' && shown && documentFormat(shown)) return void startWriting(shown);
        setModeState(nextMode);
        writeMode(itemId, nextMode);
        return;
      }
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key === 'ArrowLeft' && before) openInTab(pane, itemPath(before));
      else if (event.key === 'ArrowRight' && after) openInTab(pane, itemPath(after));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pane, itemId]);

  const notesInBody = useNotesInBody(item, item?.kind === 'note' || mode === 'write');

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
  const hasLinkModes = item.kind === 'link' && !videoEmbedUrl(item.url);
  const external = externalUrl(item);
  const panelKind = isNote ? 'note' : notesInBody ? 'item-view' : writing ? 'item-write' : 'item-read';

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-11 shrink-0 items-center gap-1 border-b px-2">
        <div className="flex items-center">
          <Button
            variant="ghost"
            size="icon-sm"
            className={HEADER_BUTTON}
            disabled={!previous}
            onClick={() => previous && openInTab(pane, itemPath(previous))}
            aria-label="Previous item (←)"
            title="Previous in this folder (←)"
          >
            <ChevronLeft />
          </Button>
          <span className="text-muted-foreground hidden w-11 text-center text-xs tabular-nums sm:block">
            {index + 1} / {siblings.length}
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            className={HEADER_BUTTON}
            disabled={!next}
            onClick={() => next && openInTab(pane, itemPath(next))}
            aria-label="Next item (→)"
            title="Next in this folder (→)"
          >
            <ChevronRight />
          </Button>
        </div>
        <div className="min-w-0 flex-1 px-1">
          <p className="truncate text-sm font-medium">{item.title}</p>
        </div>
        {!isNote && (
          <ToggleGroup
            type="single"
            variant="default"
            size="sm"
            value={mode}
            onValueChange={(value) => value && setMode(value as Mode)}
            aria-label="Mode"
            className={TRACK}
          >
            <ToggleGroupItem
              value="read"
              className={SEGMENT}
              aria-label="Read"
              title="Read: the page, with notes beside it (Alt+M)"
            >
              <BookOpen /> <span className="hidden md:inline">Read</span>
            </ToggleGroupItem>
            <ToggleGroupItem
              value="write"
              className={SEGMENT}
              aria-label="Write"
              title="Write: your notes as a page, the source beside them (Alt+M)"
            >
              <PenLine /> <span className="hidden md:inline">Write</span>
            </ToggleGroupItem>
          </ToggleGroup>
        )}
        {hasLinkModes && !writing && !notesInBody && (
          <ToggleGroup
            type="single"
            variant="default"
            size="sm"
            value={linkMode}
            onValueChange={(value) => value && setLinkMode(value as LinkMode)}
            className={cn(TRACK, 'hidden sm:flex')}
            aria-label="Page view"
          >
            <ToggleGroupItem value="live" className={SEGMENT} aria-label="Live page" title="Live page">
              <Globe /> <span className="hidden xl:inline">Live</span>
            </ToggleGroupItem>
            <ToggleGroupItem value="reader" className={SEGMENT} aria-label="Reader view" title="Reader view">
              <BookOpen /> <span className="hidden xl:inline">Reader</span>
            </ToggleGroupItem>
          </ToggleGroup>
        )}
        <UsedIn item={item} />
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => startPresenting(item.spaceId, item.folderId, item.id)}
          aria-label="Present from here"
          title="Present the folder from this item"
          className="hidden sm:inline-flex"
        >
          <Presentation />
        </Button>
        {external && (
          <Button variant="ghost" size="icon-sm" className={HEADER_BUTTON} asChild>
            <a
              href={external}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Open in new tab"
              title="Open in a browser tab"
            >
              <ExternalLink />
            </a>
          </Button>
        )}
        <ItemMenu item={item} className="size-8 border-0 shadow-none max-sm:size-10" />
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Keyed by mode so switching fades the new view in (opacity only, nothing moves). */}
        <section
          key={writing ? 'write' : 'read'}
          className="animate-in fade-in min-h-0 min-w-0 flex-1 duration-(--duration-slow) ease-(--ease-out-soft)"
        >
          <ItemBody
            item={item}
            writing={writing}
            linkMode={linkMode}
            onModeChange={setLinkMode}
            writePage={<WritePage item={item} />}
          />
        </section>
        <PanelArea
          kind={panelKind}
          item={item}
          folder={folder}
          docKey={writing ? `item:${item.id}` : undefined}
        />
      </div>
    </div>
  );
}
