import { useEffect, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { useFeature } from '@/lib/features';
import { ICONS, ICON_STROKE } from '@/lib/icons';
import { navigateTo } from '@/lib/navigation';
import { isTodoPlace, parsePlace, todoPath } from '@/lib/places';
import { cn } from '@/lib/utils';
import { rememberMode, useMode, type Mode } from '@/store/mode';
import { useStore } from '@/store/store';
import { setMobileNav } from '@/store/ui';

// The mode follows the page: To-do pages switch the sidebar to To-do, Notes pages to Notes, and
// Home (shared by both) keeps whichever was last used.
export function useRouteMode(): Mode {
  const { pathname } = useLocation();
  const mode = useMode((state) => state.mode);
  const place = parsePlace(pathname);
  const routeMode: Mode | null = !place || place.kind === 'home' ? null : isTodoPlace(place) ? 'todo' : 'notes';
  useEffect(() => {
    if (routeMode) rememberMode(routeMode, pathname);
  }, [routeMode, pathname]);
  return routeMode ?? mode;
}

// Which modes this space shows (Settings > Spaces and members), with To-do also needing the
// feature switched on. At least one is always true.
export function useSpaceModes(): { todo: boolean; notes: boolean } {
  const todoOn = useFeature('todo');
  const shows = useStore((state) => state.spaces.find((space) => space.id === state.spaceId)?.shows ?? 'both');
  const todo = todoOn && shows !== 'notes';
  return { todo, notes: shows !== 'todo' || !todo };
}

// The mode the sidebar shows: the page's, unless this space doesn't show it.
export function useShownMode(): Mode {
  const mode = useRouteMode();
  const modes = useSpaceModes();
  return !modes.todo ? 'notes' : !modes.notes ? 'todo' : mode;
}

// To-do and Notes as two tabs on a panel: the chosen tab joins the panel below it, so the pages
// inside clearly belong to that mode. Switching returns to the last page seen in the other mode.
// With To-do switched off there is nothing to switch: just the Notes panel.
export function ModePanel({ spaceId, mode, children }: { spaceId: string; mode: Mode; children: ReactNode }) {
  const modes = useSpaceModes();
  const todoOn = modes.todo && modes.notes;
  const last = useMode((state) => state.last);
  const go = (next: Mode) => {
    if (next === mode) return;
    setMobileNav(false);
    const remembered = last[next];
    const fallback = next === 'todo' ? todoPath(spaceId) : `/s/${spaceId}`;
    navigateTo(remembered && remembered.startsWith(`/s/${spaceId}/`) ? remembered : fallback);
  };
  const shown: Mode = todoOn ? mode : modes.todo ? 'todo' : 'notes';
  const tabs: [Mode, string, typeof ICONS.todo][] = [
    ['todo', 'To-do', ICONS.todo],
    ['notes', 'Notes', ICONS.note],
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col px-2 pt-2">
      {todoOn && (
        <div role="tablist" aria-label="Mode" className="relative z-10 grid grid-cols-2">
          {tabs.map(([value, label, Icon]) => {
            const on = shown === value;
            return (
              <button
                key={value}
                type="button"
                role="tab"
                id={`mode-tab-${value}`}
                aria-selected={on}
                aria-controls="mode-panel"
                onClick={() => go(value)}
                className={cn(
                  'relative flex h-9 items-center justify-center gap-1.5 rounded-t-xl border border-transparent text-[13px] font-medium transition-colors duration-(--duration-fast) max-md:h-11',
                  on
                    ? 'bg-background border-sidebar-border text-foreground -mb-px border-b-transparent pb-px'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {/* The chosen mode's mark: a short brand-coloured bar along the top of the tab. */}
                {on && <span aria-hidden className="bg-primary absolute inset-x-6 top-0 h-0.5 rounded-b-full" />}
                <Icon className={cn('size-4', on && 'text-primary')} strokeWidth={ICON_STROKE} />
                {label}
              </button>
            );
          })}
        </div>
      )}
      <div
        role={todoOn ? 'tabpanel' : undefined}
        id="mode-panel"
        aria-labelledby={todoOn ? `mode-tab-${shown}` : undefined}
        className={cn(
          'bg-background border-sidebar-border flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border shadow-xs',
          todoOn && (shown === 'todo' ? 'rounded-tl-none' : 'rounded-tr-none')
        )}
      >
        {children}
      </div>
    </div>
  );
}
