import {
  Bookmark,
  Captions,
  Hash,
  History,
  Info,
  Lock,
  NotebookText,
  PlaySquare,
  SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react';
import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { BacklinksPanel, BookmarksPanel, TagsPanel } from '@/components/panels/ConnectionsPanels';
import { FolderHighlights, ItemHighlights } from '@/components/highlights/HighlightList';
import { FolderDetails, ItemDetails } from '@/components/panels/DetailsPanel';
import { OutlinePanel } from '@/components/panels/OutlinePanel';
import { PropertiesPanel } from '@/components/panels/PropertiesPanel';
import { SourcePanel } from '@/components/panels/SourcePanel';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { youtubeId } from '@/lib/embed';
import { ICONS, ICON_STROKE } from '@/lib/icons';
import { useIsDesktop } from '@/lib/media';
import type { Folder, Item } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useAiOn } from '@/store/ai';
import { useFeature } from '@/lib/features';
import {
  closeCard,
  collapseCard,
  setPanelWidth,
  showPanel,
  togglePanel,
  usePanels,
  type PanelId,
  type PanelKind,
} from '@/store/panels';
import { useChrome } from '@/store/chrome';
import { useCanEdit } from '@/store/store';
import { isFocusedPane, usePane } from '@/components/workspace/pane';
import { useUi } from '@/store/ui';

// The column on the right of a page: tools that work alongside it (Outline, Source, Highlights, Ask
// AI and the rest), stacked as cards on a tinted background. Several can be open at once, each
// collapsible; a rail of icons beside them adds or removes one. Phones get the same panels in a
// bottom sheet. In full screen reading only the page's notes card stays, if it's switched on.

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
  // The note links point at: the item, or the folder's linked notes.
  linkKey?: string;
  aiOn: boolean;
  canEdit: boolean;
};

// Rail groups, top to bottom: tools for the page itself, how it connects, then the whole space.
type PanelGroup = 'page' | 'links' | 'space';
const GROUP_ORDER: PanelGroup[] = ['page', 'links', 'space'];
const GROUP_LABEL: Record<PanelGroup, string> = { page: 'This page', links: 'Connections', space: 'This space' };

type PanelDef = {
  id: PanelId;
  group: PanelGroup;
  label: string;
  // A few words for the rail's tooltip.
  hint: string;
  icon: LucideIcon;
  show: (c: Context) => boolean;
  render: (c: Context) => ReactNode;
  // Panels that scroll themselves (editors, previews) fill the column; the rest scroll in it.
  fills?: boolean;
};

const PANELS: PanelDef[] = [
  {
    id: 'notes',
    group: 'page',
    hint: 'Your notes on this page',
    label: 'Notes',
    icon: ICONS.note,
    show: (c) => (c.kind === 'item-read' || c.kind === 'item-side') && !!c.item,
    render: (c) => (
      <Suspense>
        <ItemNotes item={c.item!} />
      </Suspense>
    ),
    fills: true,
  },
  {
    id: 'source',
    group: 'page',
    hint: 'The original video, page or file',
    label: 'Source',
    icon: PlaySquare,
    show: (c) => c.kind === 'item-write' && !!c.item,
    render: (c) => <SourcePanel item={c.item!} />,
    fills: true,
  },
  {
    id: 'outline',
    group: 'page',
    hint: 'Headings on this page',
    label: 'Outline',
    icon: ICONS.outline,
    show: (c) => !!c.docKey && (c.kind === 'item-write' || c.kind === 'note' || c.kind === 'session'),
    render: (c) => <OutlinePanel docKey={c.docKey!} />,
  },
  {
    id: 'backlinks',
    group: 'links',
    hint: 'Notes that link here',
    label: 'Backlinks',
    icon: ICONS.backlinks,
    show: (c) => !!c.linkKey,
    render: (c) => <BacklinksPanel key={c.linkKey} docKey={c.linkKey!} />,
  },
  {
    id: 'highlights',
    group: 'page',
    hint: 'Passages you marked',
    label: 'Highlights',
    icon: ICONS.highlight,
    // Reader copies and PDFs (uploaded or linked).
    show: (c) => (c.item ? c.item.kind === 'link' || c.item.kind === 'pdf' : !!c.folder),
    render: (c) => (c.item ? <ItemHighlights item={c.item} /> : <FolderHighlights folder={c.folder!} />),
  },
  {
    id: 'transcript',
    group: 'page',
    hint: 'What the video says, line by line',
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
    group: 'page',
    hint: 'Ask questions about this page',
    label: 'Ask AI',
    icon: ICONS.ai,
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
    group: 'page',
    hint: 'Shared notes for this session',
    label: 'Linked notes',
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
    group: 'page',
    hint: 'Private notes only you can see',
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
    group: 'space',
    hint: 'Pages you bookmarked in this space',
    label: 'Bookmarks',
    icon: Bookmark,
    show: () => true,
    render: () => <BookmarksPanel />,
  },
  {
    id: 'tags',
    group: 'space',
    hint: 'Every tag in this space',
    label: 'Tags',
    icon: Hash,
    show: () => true,
    render: () => <TagsPanel />,
  },
  {
    id: 'history',
    group: 'links',
    hint: 'Earlier versions',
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
    group: 'links',
    hint: 'Fields such as status and dates',
    label: 'Properties',
    icon: SlidersHorizontal,
    show: (c) => !!c.linkKey,
    render: (c) => <PropertiesPanel key={c.linkKey} docKey={c.linkKey!} />,
  },
  {
    id: 'graph',
    group: 'links',
    hint: 'How this page connects to others',
    label: 'Graph',
    icon: ICONS.graph,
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
    group: 'links',
    hint: 'Dates, size and where it lives',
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

// The card each kind of page keeps beside it in full screen.
const FULLSCREEN_CARD: Partial<Record<PanelKind, PanelId>> = {
  'item-read': 'notes',
  'item-write': 'source',
  note: 'outline',
  session: 'outline',
};

const CARD_EXIT_MS = 120;

function Card({
  panel,
  collapsed,
  active,
  onCollapse,
  onClose,
  children,
}: {
  panel: PanelDef;
  collapsed: boolean;
  // Just brought forward from the rail: scrolled into view.
  active?: boolean;
  onCollapse?: () => void;
  onClose?: () => void;
  children: ReactNode;
}) {
  const [leaving, setLeaving] = useState(false);
  const timer = useRef(0);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const close = () => {
    if (!onClose) return;
    setLeaving(true);
    timer.current = window.setTimeout(onClose, CARD_EXIT_MS);
  };
  const Chevron = ICONS.chevron;
  const Close = ICONS.close;
  return (
    <aside
      ref={ref}
      aria-label={`${panel.label} panel`}
      className={cn(
        'bg-background flex min-h-0 flex-col overflow-hidden rounded-xl border shadow-xs',
        // Cards with an editor or a preview take the room; the others fit their contents.
        collapsed ? 'shrink-0' : panel.fills ? 'min-h-64 flex-[1_1_0]' : 'max-h-[70%] min-h-24 shrink',
        leaving
          ? 'animate-out fade-out-0 slide-out-to-right-3 fill-mode-forwards duration-120 ease-(--ease-in-soft)'
          : 'animate-in fade-in-0 slide-in-from-right-3 duration-180 ease-(--ease-out-soft)'
      )}
    >
      <div className={cn('flex h-10 shrink-0 items-center gap-2 pr-1 pl-3', !collapsed && 'border-border/60 border-b')}>
        <panel.icon className="text-muted-foreground size-4 shrink-0" strokeWidth={ICON_STROKE} />
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{panel.label}</h2>
        {onCollapse && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground size-7"
            onClick={onCollapse}
            aria-expanded={!collapsed}
            aria-label={collapsed ? `Expand ${panel.label}` : `Collapse ${panel.label}`}
            title={collapsed ? 'Expand' : 'Collapse'}
          >
            <Chevron
              strokeWidth={ICON_STROKE}
              className={cn('transition-transform duration-(--duration-fast)', collapsed && '-rotate-90')}
            />
          </Button>
        )}
        {onClose && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground size-7"
            onClick={close}
            aria-label={`Close ${panel.label}`}
            title="Close"
          >
            <Close strokeWidth={ICON_STROKE} />
          </Button>
        )}
      </div>
      {!collapsed && children}
    </aside>
  );
}

export function PanelArea(props: { kind: PanelKind; item?: Item; folder?: Folder; docKey?: string }) {
  const aiOn = useAiOn();
  const graphOn = useFeature('graph');
  const canEdit = useCanEdit();
  const focusMode = useUi((state) => state.focusMode);
  const fullscreenNotes = useChrome((state) => state.fullscreenNotes);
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
  const available = PANELS.filter((panel) => panel.show(context) && (panel.id !== 'graph' || graphOn));
  // Full screen: the one card kept beside the page, if any (the page leaves room for it).
  const fullscreenCard =
    focusMode && isDesktop && fullscreenNotes
      ? available.find((panel) => panel.id === FULLSCREEN_CARD[props.kind])
      : undefined;
  const showsCard = !!fullscreenCard;
  useEffect(() => {
    if (!showsCard) return;
    useChrome.setState({ fullscreenCard: true });
    return () => useChrome.setState({ fullscreenCard: false });
  }, [showsCard]);
  if (!available.length) return null;

  const body = (panel: PanelDef) => (
    <div className={cn('min-h-0 flex-1', panel.fills ? 'flex flex-col' : 'overflow-y-auto')}>
      {panel.render(context)}
    </div>
  );

  if (focusMode) {
    if (!fullscreenCard) return null;
    return (
      <div className="fixed top-16 right-6 bottom-10 z-20 flex w-[380px] flex-col">
        <Card panel={fullscreenCard} collapsed={false}>
          {body(fullscreenCard)}
        </Card>
      </div>
    );
  }

  const active = available.find((panel) => panel.id === placement.active) ?? available[0];
  const ordered = GROUP_ORDER.flatMap((group) => available.filter((panel) => panel.group === group));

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
          <ICONS.panel strokeWidth={ICON_STROKE} />
        </Button>
        <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
          <SheetContent side="bottom" className="flex h-[80svh] flex-col gap-0 rounded-t-2xl p-0">
            <SheetTitle className="sr-only">Panels</SheetTitle>
            <div className="flex shrink-0 gap-1 overflow-x-auto border-b px-3 pt-3 pb-2 pr-12 [scrollbar-width:none]">
              {ordered.map((panel) => (
                <button
                  key={panel.id}
                  type="button"
                  onClick={() => showPanel(props.kind, panel.id)}
                  aria-pressed={panel.id === active.id}
                  className={cn(
                    'flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors duration-(--duration-fast)',
                    panel.id === active.id
                      ? 'border-foreground/15 bg-muted text-foreground font-medium'
                      : 'text-muted-foreground'
                  )}
                >
                  <panel.icon className="size-4" strokeWidth={ICON_STROKE} /> {panel.label}
                </button>
              ))}
            </div>
            {body(active)}
          </SheetContent>
        </Sheet>
      </>
    );
  }

  // The cards in the column: those chosen that this page has (or its first panel, if none of them).
  const chosen = placement.cards
    .map((id) => available.find((panel) => panel.id === id))
    .filter((panel): panel is PanelDef => !!panel);
  const cards = chosen.length ? chosen : [available[0]];
  const addable = ordered.filter((panel) => !cards.includes(panel));
  const Plus = ICONS.plus;

  return (
    <div className="flex h-full shrink-0">
      {placement.open && (
        <div
          className="bg-muted/60 animate-in fade-in-0 slide-in-from-right-3 relative flex min-h-0 flex-col gap-3 overflow-y-auto border-l p-3 duration-180 ease-(--ease-out-soft)"
          style={{ width }}
          role="region"
          aria-label="Side panels"
        >
          <ResizeHandle />
          {cards.map((panel) => {
            const collapsed = placement.collapsed.includes(panel.id);
            return (
              <Card
                key={panel.id}
                panel={panel}
                collapsed={collapsed}
                active={panel.id === placement.active}
                onCollapse={() => collapseCard(props.kind, panel.id, !collapsed)}
                onClose={() => closeCard(props.kind, panel.id)}
              >
                {body(panel)}
              </Card>
            );
          })}
          {addable.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="text-muted-foreground hover:text-foreground hover:bg-background/60 border-input flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-dashed text-sm transition-colors duration-(--duration-fast)"
                >
                  <Plus className="size-3.5" strokeWidth={ICON_STROKE} /> Add a panel
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="center" className="w-56">
                {addable.map((panel) => (
                  <DropdownMenuItem key={panel.id} onSelect={() => showPanel(props.kind, panel.id)}>
                    <panel.icon strokeWidth={ICON_STROKE} /> {panel.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      )}
      <nav aria-label="Panels" className="bg-muted/30 flex w-11 shrink-0 flex-col items-center gap-1 border-l py-2">
        {GROUP_ORDER.map((group, index) => {
          const list = available.filter((panel) => panel.group === group);
          if (!list.length) return null;
          return (
            <div
              key={group}
              role="group"
              aria-label={GROUP_LABEL[group]}
              className={cn(
                'flex flex-col items-center gap-1',
                // Space-wide panels sit at the foot of the rail; the others are split by a hairline.
                group === 'space' ? 'mt-auto' : index > 0 && 'border-border/70 mt-1 border-t pt-2'
              )}
            >
              {list.map((panel) => {
                const on = placement.open && cards.includes(panel);
                return (
                  <Tooltip key={panel.id}>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => togglePanel(props.kind, panel.id)}
                        aria-pressed={on}
                        aria-label={panel.label}
                        className={cn(
                          'text-muted-foreground relative',
                          on && 'bg-background text-foreground ring-border shadow-xs ring-1',
                          panel.id === 'ask' && 'text-primary'
                        )}
                      >
                        <panel.icon strokeWidth={ICON_STROKE} />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="left" sideOffset={6} className="flex-col items-start gap-0">
                      <span className="font-medium">{panel.label}</span>
                      <span className="opacity-75">{panel.hint}</span>
                    </TooltipContent>
                  </Tooltip>
                );
              })}
            </div>
          );
        })}
      </nav>
    </div>
  );
}
