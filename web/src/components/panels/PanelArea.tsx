import {
  Bookmark,
  Captions,
  Hash,
  Highlighter,
  History,
  Link2,
  Info,
  ListTree,
  Lock,
  NotebookPen,
  NotebookText,
  PanelRight,
  PlaySquare,
  SlidersHorizontal,
  Sparkles,
  Waypoints,
  X,
  type LucideIcon,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { BacklinksPanel, BookmarksPanel, TagsPanel } from '@/components/panels/ConnectionsPanels';
import { FolderHighlights, ItemHighlights } from '@/components/highlights/HighlightList';
import { FolderDetails, ItemDetails } from '@/components/panels/DetailsPanel';
import { OutlinePanel } from '@/components/panels/OutlinePanel';
import { PropertiesPanel } from '@/components/panels/PropertiesPanel';
import { SourcePanel } from '@/components/panels/SourcePanel';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { youtubeId } from '@/lib/embed';
import { useIsDesktop } from '@/lib/media';
import type { Folder, Item } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useAiOn } from '@/store/ai';
import { setPanelWidth, showPanel, togglePanel, usePanels, type PanelId, type PanelKind } from '@/store/panels';
import { useCanEdit } from '@/store/store';
import { isFocusedPane, usePane } from '@/components/workspace/pane';
import { useUi } from '@/store/ui';

// The column on the right of a page: tools that work alongside it, chosen from a rail of icons
// (Outline, Source, Highlights, Ask AI and the rest). Phones get the same panels in a bottom sheet.

const HistoryPanel = lazy(() => import('@/components/panels/HistoryPanel').then((m) => ({ default: m.HistoryPanel })));
// The graph library is large; it loads with the panel.
const LocalGraph = lazy(() => import('@/components/graph/LocalGraph').then((m) => ({ default: m.LocalGraph })));
const TranscriptPanel = lazy(() =>
  import('@/components/panels/TranscriptPanel').then((m) => ({ default: m.TranscriptPanel }))
);
const AskPanel = lazy(() => import('@/components/ai/AskPanel').then((m) => ({ default: m.AskPanel })));
// The note editors are large; they load when a panel that needs one is opened.
const ItemNotes = lazy(() => import('@/components/editor/Notes').then((m) => ({ default: m.ItemNotes })));
const SessionNotes = lazy(() => import('@/components/editor/Notes').then((m) => ({ default: m.SessionNotes })));
const DraftNotes = lazy(() => import('@/components/editor/Notes').then((m) => ({ default: m.DraftNotes })));

type Context = {
  kind: PanelKind;
  // The item on the page (item pages), and the folder it is in or the folder itself.
  item?: Item;
  folder?: Folder;
  // The page's editor document, for the outline.
  docKey?: string;
  // The note links point at: the item, or the folder's session notes.
  linkKey?: string;
  aiOn: boolean;
  canEdit: boolean;
};

type PanelDef = {
  id: PanelId;
  label: string;
  icon: LucideIcon;
  show: (c: Context) => boolean;
  render: (c: Context) => ReactNode;
  // Panels that scroll themselves (editors, previews) fill the column; the rest scroll in it.
  fills?: boolean;
};

const PANELS: PanelDef[] = [
  {
    id: 'notes',
    label: 'Notes',
    icon: NotebookPen,
    show: (c) => c.kind === 'item-read' && !!c.item,
    render: (c) => (
      <Suspense>
        <ItemNotes item={c.item!} />
      </Suspense>
    ),
    fills: true,
  },
  {
    id: 'source',
    label: 'Source',
    icon: PlaySquare,
    show: (c) => c.kind === 'item-write' && !!c.item,
    render: (c) => <SourcePanel item={c.item!} />,
    fills: true,
  },
  {
    id: 'outline',
    label: 'Outline',
    icon: ListTree,
    show: (c) => !!c.docKey && (c.kind === 'item-write' || c.kind === 'note' || c.kind === 'session'),
    render: (c) => <OutlinePanel docKey={c.docKey!} />,
  },
  {
    id: 'backlinks',
    label: 'Backlinks',
    icon: Link2,
    show: (c) => !!c.linkKey,
    render: (c) => <BacklinksPanel key={c.linkKey} docKey={c.linkKey!} />,
  },
  {
    id: 'highlights',
    label: 'Highlights',
    icon: Highlighter,
    // Reader copies and PDFs (uploaded or linked).
    show: (c) => (c.item ? c.item.kind === 'link' || c.item.kind === 'pdf' : !!c.folder),
    render: (c) => (c.item ? <ItemHighlights item={c.item} /> : <FolderHighlights folder={c.folder!} />),
  },
  {
    id: 'transcript',
    label: 'Transcript',
    icon: Captions,
    show: (c) => !!c.item && c.kind !== 'note' && !!youtubeId(c.item.url),
    render: (c) => (
      <Suspense>
        <TranscriptPanel key={c.item!.id} item={c.item!} />
      </Suspense>
    ),
    fills: true,
  },
  {
    id: 'ask',
    label: 'Ask AI',
    icon: Sparkles,
    show: (c) => c.aiOn && !!c.item && c.item.kind !== 'note',
    render: (c) => (
      <Suspense>
        <AskPanel item={c.item!} />
      </Suspense>
    ),
    fills: true,
  },
  {
    id: 'session',
    label: 'Session notes',
    icon: NotebookText,
    show: (c) => !!c.item && !!c.folder,
    render: (c) => (
      <Suspense>
        <SessionNotes folder={c.folder!} />
      </Suspense>
    ),
    fills: true,
  },
  {
    id: 'draft',
    label: 'My draft',
    icon: Lock,
    show: (c) => !!c.folder && c.canEdit,
    render: (c) => (
      <Suspense>
        <DraftNotes folder={c.folder!} />
      </Suspense>
    ),
    fills: true,
  },
  {
    id: 'bookmarks',
    label: 'Bookmarks',
    icon: Bookmark,
    show: () => true,
    render: () => <BookmarksPanel />,
  },
  {
    id: 'tags',
    label: 'Tags',
    icon: Hash,
    show: () => true,
    render: () => <TagsPanel />,
  },
  {
    id: 'history',
    label: 'History',
    icon: History,
    show: (c) => !!c.linkKey,
    render: (c) => (
      <Suspense>
        <HistoryPanel key={c.linkKey} docKey={c.linkKey!} />
      </Suspense>
    ),
  },
  {
    id: 'properties',
    label: 'Properties',
    icon: SlidersHorizontal,
    show: (c) => !!c.linkKey,
    render: (c) => <PropertiesPanel key={c.linkKey} docKey={c.linkKey!} />,
  },
  {
    id: 'graph',
    label: 'Graph',
    icon: Waypoints,
    show: (c) => !!c.linkKey,
    render: (c) => (
      <Suspense>
        <LocalGraph key={c.linkKey} docKey={c.linkKey!} />
      </Suspense>
    ),
    fills: true,
  },
  {
    id: 'details',
    label: 'Details',
    icon: Info,
    show: (c) => !!c.item || !!c.folder,
    render: (c) => (c.item ? <ItemDetails item={c.item} /> : <FolderDetails folder={c.folder!} />),
  },
];

function ResizeHandle() {
  const [dragging, setDragging] = useState(false);
  const start = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const right = event.currentTarget.parentElement!.getBoundingClientRect().right;
    setDragging(true);
    const move = (moveEvent: PointerEvent) => setPanelWidth(right - moveEvent.clientX);
    window.addEventListener('pointermove', move);
    window.addEventListener(
      'pointerup',
      () => {
        window.removeEventListener('pointermove', move);
        setDragging(false);
      },
      { once: true }
    );
  };
  return (
    <>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize panel"
        tabIndex={0}
        onPointerDown={start}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          event.preventDefault();
          setPanelWidth(usePanels.getState().width + (event.key === 'ArrowLeft' ? 24 : -24));
        }}
        className="hover:bg-primary/40 focus-visible:bg-primary/50 absolute inset-y-0 -left-0.5 z-10 w-1 cursor-col-resize outline-none"
      />
      {dragging && <div className="fixed inset-0 z-50 cursor-col-resize" />}
    </>
  );
}

export function PanelArea(props: { kind: PanelKind; item?: Item; folder?: Folder; docKey?: string }) {
  const aiOn = useAiOn();
  const canEdit = useCanEdit();
  const focusMode = useUi((state) => state.focusMode);
  const isDesktop = useIsDesktop();
  const placement = usePanels((state) => state.byKind[props.kind]);
  const width = usePanels((state) => state.width);
  const [sheetOpen, setSheetOpen] = useState(false);
  const tagFocus = useUi((state) => state.tagFocus);
  const linkKey = props.item ? `item:${props.item.id}` : props.folder ? `folder:${props.folder.id}` : undefined;
  const context: Context = { ...props, linkKey, aiOn, canEdit };
  const pane = usePane();
  // A #tag clicked in a note opens the Tags panel, once, in the pane it was clicked in (the Tags
  // panel takes the tag and clears it).
  useEffect(() => {
    if (tagFocus && isFocusedPane(pane)) showPanel(props.kind, 'tags');
  }, [tagFocus, props.kind, pane]);
  const available = PANELS.filter((panel) => panel.show(context));
  if (!available.length || focusMode) return null;
  const active = available.find((panel) => panel.id === placement.active) ?? available[0];

  const body = (panel: PanelDef) => (
    <div className={cn('min-h-0 flex-1', panel.fills ? 'flex flex-col' : 'overflow-y-auto')}>
      {panel.render(context)}
    </div>
  );

  if (!isDesktop) {
    return (
      <>
        <Button
          size="icon-lg"
          variant="outline"
          className="bg-background fixed right-4 bottom-4 z-30 size-11 rounded-full shadow-lg"
          onClick={() => setSheetOpen(true)}
          aria-label="Panels"
        >
          <PanelRight />
        </Button>
        <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
          <SheetContent side="bottom" className="flex h-[80svh] flex-col gap-0 rounded-t-2xl p-0">
            <SheetTitle className="sr-only">Panels</SheetTitle>
            <div className="flex shrink-0 gap-1 overflow-x-auto border-b px-3 pt-3 pb-2 pr-12 [scrollbar-width:none]">
              {available.map((panel) => (
                <button
                  key={panel.id}
                  type="button"
                  onClick={() => showPanel(props.kind, panel.id)}
                  className={cn(
                    'flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs',
                    panel.id === active.id ? 'border-primary bg-primary/10' : 'text-muted-foreground'
                  )}
                >
                  <panel.icon className="size-3.5" /> {panel.label}
                </button>
              ))}
            </div>
            {body(active)}
          </SheetContent>
        </Sheet>
      </>
    );
  }

  return (
    <div className="flex h-full shrink-0">
      {placement.open && (
        <aside
          className="bg-background relative flex min-h-0 flex-col border-l"
          style={{ width }}
          aria-label={`${active.label} panel`}
        >
          <ResizeHandle />
          <div className="flex h-10 shrink-0 items-center justify-between border-b pr-1 pl-4">
            <h2 className="text-sm font-medium">{active.label}</h2>
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground"
              onClick={() => showPanel(props.kind, null)}
              aria-label="Close panel"
            >
              <X />
            </Button>
          </div>
          {body(active)}
        </aside>
      )}
      <nav aria-label="Panels" className="bg-muted/30 flex w-11 shrink-0 flex-col items-center gap-1 border-l py-2">
        {available.map((panel) => {
          const on = placement.open && panel.id === active.id;
          return (
            <Button
              key={panel.id}
              variant="ghost"
              size="icon-sm"
              onClick={() => togglePanel(props.kind, panel.id)}
              aria-pressed={on}
              aria-label={panel.label}
              title={panel.label}
              className={cn(
                'text-muted-foreground',
                on && 'bg-background text-foreground ring-border shadow-xs ring-1',
                panel.id === 'ask' && 'text-primary'
              )}
            >
              <panel.icon />
            </Button>
          );
        })}
      </nav>
    </div>
  );
}
