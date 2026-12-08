import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { ICONS, ICON_STROKE } from '@/lib/icons';
import { navigateTo } from '@/lib/navigation';
import { parsePlace } from '@/lib/places';
import { cn } from '@/lib/utils';
import { rememberMode, useMode, type Mode } from '@/store/mode';
import { setMobileNav } from '@/store/ui';

// The mode follows the page: To-do pages switch the sidebar to To-do, Notes pages to Notes, and
// Home keeps whichever was last used.
export function useRouteMode(): Mode {
  const { pathname } = useLocation();
  const mode = useMode((state) => state.mode);
  const place = parsePlace(pathname);
  const routeMode: Mode | null =
    !place || place.kind === 'home' ? null : place.kind === 'todo' || place.kind === 'task' ? 'todo' : 'notes';
  useEffect(() => {
    if (routeMode) rememberMode(routeMode, pathname);
  }, [routeMode, pathname]);
  return routeMode ?? mode;
}

// One place to switch modes: a two-part toggle under the space switcher.
export function ModeSwitch({ spaceId, mode }: { spaceId: string; mode: Mode }) {
  const last = useMode((state) => state.last);
  const go = (next: Mode) => {
    if (next === mode) return;
    setMobileNav(false);
    const remembered = last[next];
    const fallback = next === 'todo' ? `/s/${spaceId}/todo` : `/s/${spaceId}`;
    navigateTo(remembered && remembered.startsWith(`/s/${spaceId}`) ? remembered : fallback);
  };
  const options: [Mode, string, typeof ICONS.task][] = [
    ['todo', 'To-do', ICONS.task],
    ['notes', 'Notes', ICONS.note],
  ];
  return (
    <div
      role="radiogroup"
      aria-label="Mode"
      className="bg-sidebar-accent/70 mb-2 grid grid-cols-2 gap-0.5 rounded-lg p-0.5"
    >
      {options.map(([value, label, Icon]) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={mode === value}
          onClick={() => go(value)}
          className={cn(
            'flex h-8 items-center justify-center gap-1.5 rounded-md text-[13px] font-medium transition-[background-color,color,box-shadow] duration-(--duration-fast) max-md:h-10',
            mode === value
              ? 'bg-background text-foreground ring-border shadow-xs ring-1'
              : 'text-muted-foreground hover:text-foreground'
          )}
        >
          <Icon className="size-4" strokeWidth={ICON_STROKE} />
          {label}
        </button>
      ))}
    </div>
  );
}
