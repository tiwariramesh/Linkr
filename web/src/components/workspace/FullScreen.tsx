import { useEffect, useRef, useState } from 'react';
import { usePageInfo } from '@/components/workspace/BrowserBar';
import { useTabInfo } from '@/components/workspace/TabBar';
import { ICONS, ICON_STROKE, type IconName } from '@/lib/icons';
import { itemPath } from '@/lib/items';
import { useSiblings } from '@/lib/siblings';
import { cn } from '@/lib/utils';
import { setPageMode, useChrome } from '@/store/chrome';
import { setFocusMode, useUi } from '@/store/ui';
import { goHistory, openInTab, useWorkspace } from '@/store/workspace';

// Full screen reading: the bars, sidebar and status bar slide away, leaving the page (and the notes
// card, if it's on). A small pill at the top fades out while reading and comes back when the pointer
// nears the top or a key is pressed; a thin line along the foot shows how far through the page you are.

const IDLE_MS = 2200;

function PillButton({
  icon,
  label,
  onClick,
  pressed,
  disabled,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  pressed?: boolean;
  disabled?: boolean;
}) {
  const Icon = ICONS[icon];
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      className="hover:bg-muted aria-pressed:bg-muted focus-visible:ring-ring/50 flex size-8 shrink-0 items-center justify-center rounded-full transition-colors duration-(--duration-fast) outline-none focus-visible:ring-2 disabled:opacity-40"
    >
      <Icon className="size-4" strokeWidth={ICON_STROKE} />
    </button>
  );
}

function Pill() {
  const pane = useWorkspace((state) => (state.panes[1] && state.focused === 1 ? 1 : 0));
  const path = useWorkspace((state) => {
    const current = state.panes[pane];
    return current?.tabs.find((tab) => tab.id === current.activeId)?.path ?? '';
  });
  const info = usePageInfo(path);
  const { title } = useTabInfo(path);
  const siblings = useSiblings(info.item);
  const notes = useChrome((state) => state.fullscreenNotes);
  const [shown, setShown] = useState(true);
  const hovering = useRef(false);

  useEffect(() => {
    let timer = 0;
    const wake = () => {
      setShown(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => !hovering.current && setShown(false), IDLE_MS);
    };
    const onMove = (event: PointerEvent) => {
      if (event.clientY < 80) wake();
    };
    wake();
    window.addEventListener('pointermove', onMove);
    window.addEventListener('keydown', wake);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('keydown', wake);
    };
  }, []);

  const { modeKey, mode, canEdit } = info;
  const ModeIcon = ICONS[mode === 'write' ? 'edit' : 'view'];
  return (
    <div
      role="toolbar"
      aria-label="Full screen"
      onPointerEnter={() => {
        hovering.current = true;
        setShown(true);
      }}
      onPointerLeave={() => (hovering.current = false)}
      onFocusCapture={() => setShown(true)}
      className={cn(
        'bg-background fixed top-3 left-1/2 z-40 flex h-10 max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-0.5 rounded-full border px-1.5 text-sm shadow-md transition-[opacity,translate] duration-200 ease-(--ease-out-soft)',
        !shown && 'pointer-events-none -translate-y-1 opacity-0'
      )}
    >
      <PillButton icon="back" label="Back" onClick={() => goHistory(pane, -1)} />
      {info.item && siblings.count > 1 && (
        <PillButton
          icon="up"
          label="Previous in this folder (←)"
          disabled={!siblings.previous}
          onClick={() => siblings.previous && openInTab(pane, itemPath(siblings.previous))}
        />
      )}
      <span className="min-w-0 truncate px-2.5 font-medium">{title}</span>
      {info.item && siblings.count > 0 && (
        <span className="text-muted-foreground shrink-0 pr-1.5 text-xs tabular-nums">
          {siblings.index + 1} of {siblings.count}
        </span>
      )}
      {modeKey && (
        <button
          type="button"
          disabled={!canEdit}
          onClick={() => setPageMode(modeKey, mode === 'write' ? 'read' : 'write')}
          title={canEdit ? 'Switch between Editing and Viewing (Alt+M)' : 'You can view this page'}
          className="hover:bg-muted flex h-[30px] shrink-0 items-center gap-1.5 rounded-full px-2.5 transition-colors duration-(--duration-fast) disabled:pointer-events-none"
        >
          <span key={mode} className="animate-in fade-in-0 flex items-center gap-1.5 duration-150">
            <ModeIcon
              className={cn('size-4', mode === 'write' ? 'text-primary' : 'text-muted-foreground')}
              strokeWidth={ICON_STROKE}
            />
            {mode === 'write' ? 'Editing' : 'Viewing'}
          </span>
        </button>
      )}
      {info.panelKind && info.panelKind !== 'folder' && (
        <PillButton
          icon="panel"
          label="Notes beside the page"
          pressed={notes}
          onClick={() => useChrome.setState({ fullscreenNotes: !notes })}
        />
      )}
      <PillButton icon="exitFull" label="Exit full screen (Esc)" onClick={() => setFocusMode(false)} />
    </div>
  );
}

// How far through the page: follows whichever area of the page is being scrolled.
function ProgressLine() {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onScroll = (event: Event) => {
      const target = event.target as HTMLElement;
      if (!(target instanceof HTMLElement) || target.closest('[aria-label$=" panel"]')) return;
      const room = target.scrollHeight - target.clientHeight;
      if (room < 40 || !bar.current) return;
      bar.current.style.transform = `scaleX(${Math.min(1, target.scrollTop / room)})`;
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => document.removeEventListener('scroll', onScroll, { capture: true });
  }, []);
  return (
    <div
      aria-hidden
      className="bg-border fixed right-6 bottom-3.5 left-6 z-30 h-1 overflow-hidden rounded-full max-md:inset-x-2"
    >
      <div ref={bar} className="bg-primary h-full origin-left rounded-full" style={{ transform: 'scaleX(0)' }} />
    </div>
  );
}

export function FullScreen() {
  const on = useUi((state) => state.focusMode);
  // Leaving full screen leaves the browser's full screen too, and the other way round.
  useEffect(() => {
    if (!on && document.fullscreenElement && useChrome.getState().displayFullscreen) {
      void document.exitFullscreen().catch(() => {});
      useChrome.setState({ displayFullscreen: false });
    }
  }, [on]);
  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement && useChrome.getState().displayFullscreen) {
        useChrome.setState({ displayFullscreen: false });
        setFocusMode(false);
      }
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  if (!on) return null;
  return (
    <>
      <Pill />
      <ProgressLine />
    </>
  );
}
