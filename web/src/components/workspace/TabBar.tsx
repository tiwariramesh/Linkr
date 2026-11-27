import { Archive, Columns2, Inbox, Maximize2, Minimize2, NotebookPen, Trash2, Waypoints, X } from 'lucide-react';
import { useState, type DragEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import { FolderGlyph } from '@/components/folders/FolderGlyph';
import { Favicon } from '@/components/items/ItemParts';
import { Button } from '@/components/ui/button';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { docKeyOf, parsePlace } from '@/lib/places';
import { cn } from '@/lib/utils';
import { useEditors } from '@/store/editors';
import { useStore } from '@/store/store';
import { setFocusMode, useUi } from '@/store/ui';
import {
  activateTab,
  closeOtherTabs,
  closeTab,
  closeTabsToRight,
  keepTab,
  moveTab,
  toggleSplit,
  useWorkspace,
  type PaneId,
  type Tab,
} from '@/store/workspace';

const TAB_TYPE = 'application/x-linkr-tab';
const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent);
export const ALT = isMac ? '⌥' : 'Alt+';

// What a tab shows: the page's own title and icon.
export function useTabInfo(path: string): { title: string; icon: ReactNode; detail?: string } {
  const place = parsePlace(path);
  const folder = useStore((state) =>
    place && (place.kind === 'folder' || place.kind === 'notes') ? state.folders[place.folderId] : undefined
  );
  const item = useStore((state) => (place?.kind === 'item' ? state.items[place.itemId] : undefined));
  const loading = useStore((state) => state.loading);
  const icon = 'size-4 shrink-0';
  switch (place?.kind) {
    case 'inbox':
      return { title: 'Inbox', icon: <Inbox className={icon} /> };
    case 'archive':
      return { title: 'Archive', icon: <Archive className={icon} /> };
    case 'trash':
      return { title: 'Trash', icon: <Trash2 className={icon} /> };
    case 'graph':
      return { title: 'Graph', icon: <Waypoints className={icon} /> };
    case 'folder':
      return folder
        ? { title: folder.title, icon: <FolderGlyph folder={folder} className={icon} /> }
        : {
            title: loading ? 'Loading…' : 'Folder not found',
            icon: <FolderGlyph folder={{ icon: null, color: null }} />,
          };
    case 'notes':
      return {
        title: folder ? folder.title : loading ? 'Loading…' : 'Folder not found',
        detail: 'Notes',
        icon: <NotebookPen className={cn(icon, 'text-primary')} />,
      };
    case 'item':
      return item
        ? { title: item.title || 'Untitled', icon: <Favicon item={item} /> }
        : { title: loading ? 'Loading…' : 'Item not found', icon: <NotebookPen className={icon} /> };
    default:
      return { title: 'Page', icon: <Inbox className={icon} /> };
  }
}

function TabView({
  pane,
  tab,
  active,
  focused,
  dropBefore,
  onDragOverTab,
  onDropTab,
}: {
  pane: PaneId;
  tab: Tab;
  active: boolean;
  focused: boolean;
  dropBefore: boolean;
  onDragOverTab: (event: DragEvent, tab: Tab) => void;
  onDropTab: (event: DragEvent, tab: Tab) => void;
}) {
  const { title, icon, detail } = useTabInfo(tab.path);
  const docKey = docKeyOf(tab.path);
  const editing = useEditors((state) => (docKey ? state.status[docKey] === 'editing' : false));
  const split = useWorkspace((state) => !!state.panes[1]);
  const otherSide = pane === 0 ? 'Open beside' : 'Move to the left';

  const copyLink = () => {
    void navigator.clipboard
      ?.writeText(window.location.origin + tab.path)
      .then(() => toast.success('Link copied'))
      .catch(() => {});
  };

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          role="tab"
          aria-selected={active}
          tabIndex={active ? 0 : -1}
          draggable
          title={detail ? `${title} · ${detail}` : title}
          onDragStart={(event) => {
            event.dataTransfer.setData(TAB_TYPE, JSON.stringify({ pane, id: tab.id }));
            event.dataTransfer.effectAllowed = 'move';
            useWorkspace.setState({ draggingTab: { pane, id: tab.id } });
          }}
          onDragEnd={() => useWorkspace.setState({ draggingTab: null })}
          onDragOver={(event) => onDragOverTab(event, tab)}
          onDrop={(event) => onDropTab(event, tab)}
          onClick={() => activateTab(pane, tab.id)}
          onDoubleClick={() => keepTab(pane, tab.id)}
          onAuxClick={(event) => {
            if (event.button === 1) {
              event.preventDefault();
              closeTab(pane, tab.id);
            }
          }}
          onMouseDown={(event) => event.button === 1 && event.preventDefault()}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              activateTab(pane, tab.id);
            }
          }}
          className={cn(
            'group/tab relative flex h-8 max-w-56 min-w-24 shrink-0 cursor-default items-center gap-1.5 rounded-t-lg border border-b-0 pr-1 pl-2.5 text-[13px] select-none',
            // A new tab rises into place; colours shift quickly on hover and selection.
            'animate-in fade-in-0 slide-in-from-bottom-1 transition-colors duration-(--duration-base) ease-(--ease-out-soft) outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
            active
              ? 'bg-background text-foreground -mb-px border-border'
              : 'text-muted-foreground hover:bg-background/60 hover:text-foreground border-transparent',
            active &&
              focused &&
              split &&
              'before:bg-primary before:absolute before:inset-x-2 before:top-0 before:h-0.5 before:rounded-full'
          )}
        >
          {dropBefore && <span className="bg-primary absolute inset-y-1 -left-[3px] w-0.5 rounded-full" />}
          <span className="flex size-4 shrink-0 items-center justify-center">{icon}</span>
          <span className={cn('min-w-0 flex-1 truncate', tab.temp && 'italic')}>
            {title}
            {detail && <span className="text-muted-foreground"> · {detail}</span>}
          </span>
          <span className="relative flex size-5 shrink-0 items-center justify-center">
            {editing && (
              <span
                className="bg-primary size-1.5 rounded-full group-hover/tab:invisible"
                aria-label="Saving changes"
              />
            )}
            <button
              type="button"
              tabIndex={-1}
              aria-label={`Close ${title}`}
              title={`Close (${ALT}W)`}
              onClick={(event) => {
                event.stopPropagation();
                closeTab(pane, tab.id);
              }}
              className={cn(
                'hover:bg-muted hover:text-foreground focus-visible:ring-ring/50 absolute inset-0 flex items-center justify-center rounded text-muted-foreground transition-colors duration-(--duration-fast) focus-visible:ring-2',
                active ? 'visible' : 'invisible group-hover/tab:visible',
                editing && 'invisible'
              )}
            >
              <X className="size-3.5" />
            </button>
          </span>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-56">
        {tab.temp && <ContextMenuItem onSelect={() => keepTab(pane, tab.id)}>Keep open</ContextMenuItem>}
        <ContextMenuItem onSelect={() => moveTab(pane, tab.id, pane === 0 ? 1 : 0, null)}>{otherSide}</ContextMenuItem>
        <ContextMenuItem onSelect={copyLink}>Copy link</ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={() => closeTab(pane, tab.id)}>
          Close <ContextMenuShortcut>{ALT}W</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => closeOtherTabs(pane, tab.id)}>Close others</ContextMenuItem>
        <ContextMenuItem onSelect={() => closeTabsToRight(pane, tab.id)}>Close to the right</ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

function readDrag(event: DragEvent): { pane: PaneId; id: string } | null {
  try {
    return JSON.parse(event.dataTransfer.getData(TAB_TYPE));
  } catch {
    return null;
  }
}

export function TabBar({ pane }: { pane: PaneId }) {
  const tabs = useWorkspace((state) => state.panes[pane]?.tabs ?? []);
  const activeId = useWorkspace((state) => state.panes[pane]?.activeId);
  const focused = useWorkspace((state) => state.focused === pane);
  const split = useWorkspace((state) => !!state.panes[1]);
  const focusMode = useUi((state) => state.focusMode);
  const [dropBefore, setDropBefore] = useState<string | null | undefined>(undefined);

  const carriesTab = (event: DragEvent) => event.dataTransfer.types.includes(TAB_TYPE);
  const onDragOverTab = (event: DragEvent, tab: Tab) => {
    if (!carriesTab(event)) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const index = tabs.findIndex((t) => t.id === tab.id);
    setDropBefore(event.clientX < rect.left + rect.width / 2 ? tab.id : (tabs[index + 1]?.id ?? null));
  };
  const drop = (event: DragEvent, before: string | null) => {
    const from = readDrag(event);
    setDropBefore(undefined);
    useWorkspace.setState({ draggingTab: null });
    if (!from) return;
    event.preventDefault();
    event.stopPropagation();
    moveTab(from.pane, from.id, pane, before);
  };

  return (
    <div
      className="bg-muted/40 flex h-10 shrink-0 items-end gap-1 border-b pl-1.5"
      onDragOver={(event) => {
        if (!carriesTab(event)) return;
        event.preventDefault();
        setDropBefore(null);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) setDropBefore(undefined);
      }}
      onDrop={(event) => drop(event, null)}
    >
      <div
        role="tablist"
        aria-label={pane === 0 ? 'Open pages' : 'Open pages beside'}
        className="flex min-w-0 flex-1 items-end gap-0.5 overflow-x-auto [scrollbar-width:none]"
        onWheel={(event) => {
          if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) event.currentTarget.scrollLeft += event.deltaY;
        }}
      >
        {tabs.map((tab) => (
          <TabView
            key={tab.id}
            pane={pane}
            tab={tab}
            active={tab.id === activeId}
            focused={focused}
            dropBefore={dropBefore === tab.id}
            onDragOverTab={onDragOverTab}
            onDropTab={(event) => drop(event, dropBefore ?? null)}
          />
        ))}
        {dropBefore === null && <span className="bg-primary mb-1.5 h-5 w-0.5 shrink-0 rounded-full" />}
      </div>
      <div className="flex shrink-0 items-center gap-0.5 self-center pr-1.5">
        {pane === 0 && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground"
            onClick={toggleSplit}
            aria-pressed={split}
            aria-label={split ? 'Close the second pane' : 'Open this page beside'}
            title={split ? `Close the second pane (${ALT}\\)` : `Open beside (${ALT}\\)`}
          >
            <Columns2 />
          </Button>
        )}
        {pane === 1 && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground"
            onClick={toggleSplit}
            aria-label="Close the second pane"
            title={`Close the second pane (${ALT}\\)`}
          >
            <X />
          </Button>
        )}
        {pane === 0 && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground"
            onClick={() => setFocusMode(!focusMode)}
            aria-pressed={focusMode}
            aria-label={focusMode ? 'Leave focus mode' : 'Focus mode'}
            title={focusMode ? 'Leave focus mode (Ctrl+.)' : 'Focus mode: hide the sidebar and panels (Ctrl+.)'}
          >
            {focusMode ? <Minimize2 /> : <Maximize2 />}
          </Button>
        )}
      </div>
    </div>
  );
}
