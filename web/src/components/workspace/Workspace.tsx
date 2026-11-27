import { Columns2, Layers, RotateCcw, X } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Outlet, useLocation, useNavigate, useParams } from 'react-router';
import { PaneContext } from '@/components/workspace/pane';
import { PaneRouter } from '@/components/workspace/PaneRouter';
import { TabBar, useTabInfo } from '@/components/workspace/TabBar';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useIsDesktop } from '@/lib/media';
import { parsePlace, pathOnly } from '@/lib/places';
import { cn } from '@/lib/utils';
import { setFocusMode, useUi } from '@/store/ui';
import {
  activateTab,
  activateTabAt,
  activeTab,
  closeTab,
  cycleTab,
  focusPane,
  loadWorkspace,
  moveTab,
  notePointerInPane,
  registerNavigator,
  reopenClosedTab,
  setSplit,
  syncLocation,
  toggleSplit,
  useWorkspace,
  type PaneId,
} from '@/store/workspace';

// The space's open pages: a row of tabs over each pane, one pane or two side by side.

// Each tab's scroll position, so coming back to a tab lands where you left it. Pages mark their
// scrolling area with data-tab-scroll.
const scrollPositions = new Map<string, number>();

function useScrollMemory(pane: PaneId, container: React.RefObject<HTMLDivElement | null>) {
  const path = useWorkspace((state) => {
    const current = state.panes[pane];
    return current?.tabs.find((tab) => tab.id === current.activeId)?.path ?? null;
  });
  useEffect(() => {
    if (!path) return;
    const saved = scrollPositions.get(pathOnly(path));
    if (!saved) return;
    // The page may still be loading; try for a moment.
    let frames = 0;
    let handle = 0;
    const restore = () => {
      const scroller = container.current?.querySelector<HTMLElement>('[data-tab-scroll]');
      if (scroller && scroller.scrollHeight > saved) {
        scroller.scrollTop = saved;
        return;
      }
      if (++frames < 30) handle = requestAnimationFrame(restore);
    };
    handle = requestAnimationFrame(restore);
    return () => cancelAnimationFrame(handle);
  }, [path, container]);
  return (event: React.UIEvent) => {
    const target = event.target as HTMLElement;
    if (!path || !target.hasAttribute?.('data-tab-scroll')) return;
    scrollPositions.set(pathOnly(path), target.scrollTop);
  };
}

function PaneFrame({ pane, children, style }: { pane: PaneId; children: ReactNode; style?: React.CSSProperties }) {
  const container = useRef<HTMLDivElement>(null);
  const onScroll = useScrollMemory(pane, container);
  const isDesktop = useIsDesktop();
  return (
    <PaneContext.Provider value={pane}>
      <section
        className="flex min-h-0 min-w-0 flex-col"
        style={style}
        onPointerDownCapture={() => {
          focusPane(pane);
          notePointerInPane();
        }}
        onFocusCapture={() => focusPane(pane)}
        aria-label={pane === 0 ? 'Main pane' : 'Second pane'}
      >
        {isDesktop && <TabBar pane={pane} />}
        <div ref={container} className="relative flex min-h-0 flex-1 flex-col" onScrollCapture={onScroll}>
          {children}
          {pane === 0 && <BesideDropZone />}
        </div>
      </section>
    </PaneContext.Provider>
  );
}

// While a tab is dragged, the right of the first pane takes it to open beside.
function BesideDropZone() {
  const dragging = useWorkspace((state) => state.draggingTab);
  const split = useWorkspace((state) => !!state.panes[1]);
  const [over, setOver] = useState(false);
  if (!dragging || split) return null;
  return (
    <div
      className={cn(
        'absolute inset-y-2 right-2 z-30 flex w-1/3 items-center justify-center rounded-xl border-2 border-dashed text-sm font-medium transition-colors duration-(--duration-fast)',
        over ? 'border-primary bg-primary/10 text-foreground' : 'border-border bg-background/70 text-muted-foreground'
      )}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        useWorkspace.setState({ draggingTab: null });
        moveTab(dragging.pane, dragging.id, 1, null);
      }}
    >
      <span className="bg-background flex items-center gap-2 rounded-full border px-3 py-1.5 shadow-sm">
        <Columns2 className="size-4" /> Open beside
      </span>
    </div>
  );
}

function SplitDivider() {
  const [dragging, setDragging] = useState(false);
  const start = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const box = event.currentTarget.parentElement!.getBoundingClientRect();
    setDragging(true);
    const move = (moveEvent: PointerEvent) => setSplit((moveEvent.clientX - box.left) / box.width);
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
        aria-label="Resize panes"
        tabIndex={0}
        onPointerDown={start}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          event.preventDefault();
          const { split } = useWorkspace.getState();
          setSplit(split + (event.key === 'ArrowLeft' ? -0.05 : 0.05));
        }}
        className="bg-border hover:bg-primary/40 focus-visible:bg-primary/50 relative w-px shrink-0 cursor-col-resize outline-none after:absolute after:inset-y-0 after:-inset-x-1.5"
      />
      {/* Keeps framed pages from swallowing the pointer while resizing. */}
      {dragging && <div className="fixed inset-0 z-50 cursor-col-resize" />}
    </>
  );
}

// Keyboard shortcuts for tabs. Browsers keep Ctrl+W and Ctrl+Tab for their own tabs, so these use Alt.
function useTabShortcuts() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey && !event.altKey && event.key === '.') {
        event.preventDefault();
        setFocusMode(!useUi.getState().focusMode);
        return;
      }
      if (event.key === 'Escape' && useUi.getState().focusMode && !document.querySelector('[role="dialog"]')) {
        const typing = (event.target as Element | null)?.closest?.('input, textarea, [contenteditable="true"]');
        if (!typing) setFocusMode(false);
        return;
      }
      if (!event.altKey || event.ctrlKey || event.metaKey) return;
      const { focused } = useWorkspace.getState();
      if (event.code === 'KeyW') {
        const tab = activeTab(focused);
        if (tab) closeTab(focused, tab.id);
      } else if (event.code === 'KeyT' && event.shiftKey) reopenClosedTab();
      else if (event.code === 'BracketLeft') cycleTab(-1);
      else if (event.code === 'BracketRight') cycleTab(1);
      else if (event.code === 'Backslash') toggleSplit();
      else if (/^Digit[1-9]$/.test(event.code)) {
        const n = Number(event.code.slice(5));
        activateTabAt(n === 9 ? -1 : n - 1);
      } else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

function MobileTabRow({ tabId, path, active }: { tabId: string; path: string; active: boolean }) {
  const { title, icon, detail } = useTabInfo(path);
  return (
    <li
      className={cn('flex items-center gap-1 rounded-lg pl-2', active && 'bg-muted')}
      aria-current={active || undefined}
    >
      <button
        type="button"
        onClick={() => {
          activateTab(0, tabId);
          useUi.setState({ mobileTabsOpen: false });
        }}
        className={cn('flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left text-sm', active && 'font-medium')}
      >
        <span className="flex size-4 shrink-0 items-center justify-center">{icon}</span>
        <span className="truncate">
          {title}
          {detail && <span className="text-muted-foreground"> · {detail}</span>}
        </span>
      </button>
      <Button
        variant="ghost"
        size="icon"
        className="text-muted-foreground size-10"
        onClick={() => closeTab(0, tabId)}
        aria-label={`Close ${title}`}
      >
        <X />
      </Button>
    </li>
  );
}

// Phones: the open page's name in the top bar, where desktop has its tab.
export function MobileTitle() {
  const path = useWorkspace((state) => {
    const pane = state.panes[0];
    return pane.tabs.find((tab) => tab.id === pane.activeId)?.path ?? '';
  });
  const { title, icon } = useTabInfo(path);
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2 px-1">
      {path ? (
        <span className="text-muted-foreground flex size-4 shrink-0 items-center justify-center">{icon}</span>
      ) : (
        <img src="/logo.svg" alt="" className="size-5" />
      )}
      <span className="truncate text-[15px] font-semibold">{path ? title : 'Linkr'}</span>
    </span>
  );
}

// Phones: the open pages as a list, from a button in the top bar.
export function MobileTabsButton() {
  const count = useWorkspace((state) => state.panes[0].tabs.length);
  return (
    <Button
      variant="ghost"
      size="icon"
      className="size-10"
      onClick={() => useUi.setState({ mobileTabsOpen: true })}
      aria-label={`Open pages (${count})`}
    >
      <span className="flex h-5 min-w-5 items-center justify-center rounded-md border-[1.5px] border-current px-1 text-xs font-semibold tabular-nums">
        {count}
      </span>
    </Button>
  );
}

function MobileTabsSheet() {
  const open = useUi((state) => state.mobileTabsOpen);
  const pane = useWorkspace((state) => state.panes[0]);
  const closedCount = useWorkspace((state) => state.closed.length);
  return (
    <Sheet open={open} onOpenChange={(value) => useUi.setState({ mobileTabsOpen: value })}>
      <SheetContent side="bottom" className="max-h-[80svh] rounded-t-2xl">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <Layers className="size-4" /> Open pages
          </SheetTitle>
        </SheetHeader>
        <ul className="grid gap-0.5 overflow-y-auto px-2 pb-2">
          {pane.tabs.map((tab) => (
            <MobileTabRow key={tab.id} tabId={tab.id} path={tab.path} active={tab.id === pane.activeId} />
          ))}
        </ul>
        {closedCount > 0 && (
          <Button variant="ghost" className="mx-4 mb-4 h-10 justify-start" onClick={reopenClosedTab}>
            <RotateCcw /> Reopen closed page
          </Button>
        )}
      </SheetContent>
    </Sheet>
  );
}

export function Workspace() {
  const { spaceId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const isDesktop = useIsDesktop();
  const second = useWorkspace((state) => state.panes[1]);
  const split = useWorkspace((state) => state.split);
  // The second pane's router starts on the page it opened with.
  const secondStart = second?.tabs.find((tab) => tab.id === second.activeId)?.path ?? second?.tabs[0]?.path;
  useTabShortcuts();

  useEffect(() => {
    registerNavigator(0, (to) => navigate(to));
    return () => registerNavigator(0, null);
  }, [navigate]);

  useEffect(() => {
    if (!spaceId) return;
    loadWorkspace(spaceId);
    syncLocation(0, location.pathname + location.search);
  }, [spaceId, location.pathname, location.search]);

  // Presenting takes the whole screen.
  if (parsePlace(location.pathname)?.kind === 'present') return <Outlet />;

  const showSecond = isDesktop && !!second && !!secondStart;
  return (
    <div className="flex min-h-0 flex-1">
      <PaneFrame pane={0} style={{ flex: showSecond ? `0 0 ${split * 100}%` : '1 1 0%' }}>
        <Outlet />
      </PaneFrame>
      {showSecond && (
        <>
          <SplitDivider />
          <PaneFrame pane={1} style={{ flex: '1 1 0%' }}>
            <PaneRouter key={spaceId} initialPath={secondStart} />
          </PaneFrame>
        </>
      )}
      {!isDesktop && <MobileTabsSheet />}
    </div>
  );
}
