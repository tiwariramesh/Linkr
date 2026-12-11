import type { ReactNode } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { useShallow } from 'zustand/react/shallow';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useFeature } from '@/lib/features';
import { ICONS, ICON_STROKE, type IconName } from '@/lib/icons';
import { linkHandlers } from '@/lib/navigation';
import { childFolders, folderPath } from '@/lib/tree';
import { cn } from '@/lib/utils';
import { setSidebar } from '@/store/chrome';
import { useStore } from '@/store/store';
import { openPalette, openSettings } from '@/store/ui';

// The sidebar collapsed to a slim dark rail: the space's mark, the main places, the top folders as
// initials (each with a tooltip), Settings, and the way back to the full sidebar.

const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent);

// "Week 3" -> "W3", "Research" -> "Re".
export function initials(title: string) {
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2);
  return (words[0][0] + words[1][0]).toUpperCase();
}

const RAIL_BUTTON =
  'text-rail-foreground hover:bg-rail-accent hover:text-white focus-visible:ring-ring/60 flex size-10 shrink-0 items-center justify-center rounded-[9px] text-sm font-semibold outline-none transition-colors duration-(--duration-fast) focus-visible:ring-2';

function Tip({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="right" sideOffset={8}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

function RailIcon({ name }: { name: IconName }) {
  const Icon = ICONS[name];
  return <Icon className="size-[18px]" strokeWidth={ICON_STROKE} />;
}

export function SidebarRail() {
  const { spaceId } = useParams();
  const { pathname } = useLocation();
  const space = useStore((state) => state.spaces.find((s) => s.id === spaceId));
  const folders = useStore(useShallow((state) => childFolders(state.folders, null)));
  // The top folder the open page is in, marked in the rail.
  const currentTop = useStore((state) => {
    const match = /\/f\/([^/]+)/.exec(pathname);
    const itemMatch = /\/i\/([^/]+)/.exec(pathname);
    const folderId = match?.[1] ?? (itemMatch ? state.items[itemMatch[1]]?.folderId : null);
    return folderId && state.folders[folderId] ? folderPath(state.folders, folderId)[0]?.id : null;
  });
  const graph = useFeature('graph');
  const dailyNotes = useFeature('dailyNotes');
  const todo = useFeature('todo');
  if (!spaceId) return null;
  const base = `/s/${spaceId}`;
  // (Tooltip triggers merge class names as strings, so links get theirs worked out here.)
  const navClass = (to: string) => cn(RAIL_BUTTON, pathname === to && 'bg-rail-accent text-white');

  return (
    <nav
      aria-label="Sidebar, collapsed"
      className="animate-in fade-in-0 flex h-full w-[60px] flex-col items-center gap-1 py-2.5 duration-120"
    >
      <Tip label={space?.name ?? 'Linkr'}>
        <button
          type="button"
          onClick={() => setSidebar('expanded')}
          aria-label={`${space?.name ?? 'Linkr'}: open the sidebar`}
          className="mb-2 flex size-[34px] items-center justify-center rounded-[9px]"
        >
          <img src="/logo.svg" alt="" className="size-[30px]" />
        </button>
      </Tip>
      <Tip label={`Search (${isMac ? '⌘K' : 'Ctrl K'})`}>
        <button type="button" className={RAIL_BUTTON} onClick={() => openPalette(true)} aria-label="Search">
          <RailIcon name="search" />
        </button>
      </Tip>
      <Tip label="Home">
        <Link
          to={`${base}/home`}
          aria-label="Home"
          className={navClass(`${base}/home`)}
          {...linkHandlers(`${base}/home`)}
        >
          <RailIcon name="home" />
        </Link>
      </Tip>
      {todo && (
        <Tip label="To-do: Today">
          <Link
            to={`${base}/todo`}
            aria-label="To-do"
            className={cn(RAIL_BUTTON, pathname.startsWith(`${base}/todo`) && 'bg-rail-accent text-white')}
            {...linkHandlers(`${base}/todo`)}
          >
            <RailIcon name="todo" />
          </Link>
        </Tip>
      )}
      {dailyNotes && (
        <Tip label="Today’s note">
          <button
            type="button"
            className={RAIL_BUTTON}
            aria-label="Today’s note"
            onClick={() => void import('@/lib/templates').then((m) => m.openTodaysNote())}
          >
            <RailIcon name="today" />
          </button>
        </Tip>
      )}
      <Tip label="Inbox">
        <Link to={base} aria-label="Inbox" className={navClass(base)} {...linkHandlers(base)}>
          <RailIcon name="inbox" />
        </Link>
      </Tip>
      {graph && (
        <Tip label="Graph">
          <Link
            to={`${base}/graph`}
            aria-label="Graph"
            className={navClass(`${base}/graph`)}
            {...linkHandlers(`${base}/graph`)}
          >
            <RailIcon name="graph" />
          </Link>
        </Tip>
      )}
      <span className="bg-rail-accent my-1.5 h-px w-6 shrink-0" />
      <div className="flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto [scrollbar-width:none]">
        {folders.map((folder) => {
          const to = `${base}/f/${folder.id}`;
          return (
            <Tip key={folder.id} label={folder.title}>
              <Link
                to={to}
                aria-label={folder.title}
                className={cn(RAIL_BUTTON, folder.id === currentTop && 'bg-rail-accent text-white')}
                {...linkHandlers(to)}
              >
                {folder.icon ? <span className="text-base leading-none">{folder.icon}</span> : initials(folder.title)}
              </Link>
            </Tip>
          );
        })}
      </div>
      <Tip label="Settings">
        <button type="button" className={RAIL_BUTTON} onClick={() => openSettings()} aria-label="Settings">
          <RailIcon name="settings" />
        </button>
      </Tip>
      <Tip label={`Expand the sidebar (${isMac ? '⌘' : 'Ctrl+'}\\)`}>
        <button
          type="button"
          className={RAIL_BUTTON}
          onClick={() => setSidebar('expanded')}
          aria-label="Expand the sidebar"
        >
          <RailIcon name="sidebar" />
        </button>
      </Tip>
    </nav>
  );
}
