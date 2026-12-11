import { useDroppable } from '@dnd-kit/core';
import {
  Archive,
  Check,
  Import,
  LogOut,
  Monitor,
  Moon,
  Plus,
  Puzzle,
  Sparkles,
  Sun,
  Trash2,
  UserRound,
} from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { NavLink, useParams } from 'react-router';
import { useShallow } from 'zustand/react/shallow';
import { useDragState, type DropData } from '@/components/dnd/dnd';
import { FolderGlyph } from '@/components/folders/FolderGlyph';
import { FolderTree } from '@/components/shell/FolderTree';
import { SpaceSwitcher } from '@/components/shell/SpaceSwitcher';
import { ModeSwitch, TodoLists, TodoPlaces, useTodoMode } from '@/components/todo/TodoNav';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { ICONS, ICON_STROKE } from '@/lib/icons';
import { linkHandlers, navigateTo } from '@/lib/navigation';
import { setTheme, useTheme, type Theme } from '@/lib/theme';
import { folderStatus, itemCounts } from '@/lib/tree';
import { cn } from '@/lib/utils';
import { createFolder, logout, useCanEdit, useStore } from '@/store/store';
import { NotificationsBell } from '@/components/sharing/NotificationsBell';
import { useFeature } from '@/lib/features';
import { toggleSidebar } from '@/store/chrome';
import { focusFolderTitle, openPalette, openSettings, setMobileNav } from '@/store/ui';

function NavItem({
  to,
  icon,
  label,
  count,
  end,
  dropRef,
  highlight,
  dropFolder,
}: {
  to: string;
  icon: ReactNode;
  label: string;
  count?: number;
  end?: boolean;
  dropRef?: (node: HTMLElement | null) => void;
  highlight?: boolean;
  // Files and links dragged in from outside the app land in this folder ('' = Inbox).
  dropFolder?: string;
}) {
  return (
    <NavLink
      ref={dropRef}
      to={to}
      end={end}
      data-drop-folder={dropFolder}
      {...linkHandlers(to, () => setMobileNav(false))}
      className={({ isActive }) =>
        cn(
          'data-[file-over]:bg-primary/10 data-[file-over]:ring-primary flex h-8 items-center gap-2 rounded-md px-2 text-sm transition-colors duration-(--duration-fast) data-[file-over]:ring-2 max-md:h-10',
          isActive ? 'bg-sidebar-accent text-sidebar-accent-foreground font-medium' : 'hover:bg-sidebar-accent/60',
          highlight && 'bg-primary/10 ring-primary/40 ring-1'
        )
      }
    >
      {icon}
      <span className="flex-1 truncate">{label}</span>
      {count ? <span className="text-muted-foreground text-xs tabular-nums">{count}</span> : null}
    </NavLink>
  );
}

function UserMenu() {
  const user = useStore((state) => state.user);
  const theme = useTheme((state) => state.theme);
  const themes: [Theme, string, ReactNode][] = [
    ['light', 'Light', <Sun key="l" />],
    ['dark', 'Dark', <Moon key="d" />],
    ['system', 'System', <Monitor key="s" />],
  ];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="hover:bg-sidebar-accent/60 aria-expanded:bg-sidebar-accent/60 flex w-full items-center gap-2 rounded-lg p-2 text-left text-sm transition-colors duration-(--duration-fast)"
          aria-label="Account and settings"
        >
          <span className="bg-muted flex size-7 items-center justify-center rounded-full">
            <UserRound className="size-4" />
          </span>
          <span className="flex-1 truncate font-medium">{user?.username}</span>
          <ICONS.settings className="text-muted-foreground size-4" strokeWidth={ICON_STROKE} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" className="w-56">
        <DropdownMenuLabel className="truncate font-normal">{user?.email}</DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => openSettings()}>
          <ICONS.settings strokeWidth={ICON_STROKE} /> Settings
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => openSettings('import')}>
          <Import /> Import
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => openSettings('browser')}>
          <Puzzle /> Browser extension
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => openSettings('ai')}>
          <Sparkles /> AI
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {themes.map(([value, label, icon]) => (
          <DropdownMenuItem key={value} onSelect={() => setTheme(value)}>
            {icon} {label}
            {theme === value && <Check className="ml-auto size-4" />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void logout()}>
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent);

// inSheet: shown in the phone's slide-over, whose close button sits at the top right.
export function Sidebar({ inSheet = false }: { inSheet?: boolean }) {
  const { spaceId } = useParams();
  const canEdit = useCanEdit();
  const items = useStore((state) => state.items);
  const counts = useMemo(() => itemCounts(items), [items]);
  const favourites = useStore(
    useShallow((state) =>
      Object.values(state.folders)
        .filter((folder) => folder.pinned && folderStatus(state.folders, folder.id) === 'active')
        .sort((a, b) => a.title.localeCompare(b.title))
    )
  );
  const trashCount = useStore(
    (state) =>
      Object.values(state.items).filter((item) => item.deletedAt).length +
      Object.values(state.folders).filter((folder) => folder.deletedAt).length
  );
  const dragging = useDragState((state) => state.dragging);
  const graph = useFeature('graph');
  const dailyNotes = useFeature('dailyNotes');
  const todoMode = useTodoMode();

  const inboxDrop = useDroppable({ id: 'inbox', data: { type: 'inbox' } satisfies DropData });
  const { setNodeRef: setRootDropRef, isOver: overRoot } = useDroppable({
    id: 'folder-root',
    data: { type: 'folder-root' } satisfies DropData,
  });

  const newFolder = async () => {
    const folder = await createFolder({ parentId: null, title: 'Untitled folder' });
    if (folder) {
      focusFolderTitle(folder.id);
      setMobileNav(false);
      navigateTo(`/s/${folder.spaceId}/f/${folder.id}`);
    }
  };

  if (!spaceId) return null;
  const base = `/s/${spaceId}`;
  return (
    <div className="flex h-full w-full flex-col">
      {/* The space, then the main places; a hairline; then the folders and pages. */}
      <div className="flex flex-col gap-0.5 p-2 pb-0">
        <div className={cn('mb-1 flex items-center gap-1', inSheet && 'pr-10')}>
          <div className="min-w-0 flex-1">
            <SpaceSwitcher />
          </div>
          {!inSheet && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="text-muted-foreground shrink-0"
                  onClick={toggleSidebar}
                  aria-label="Collapse the sidebar"
                >
                  <ICONS.sidebar strokeWidth={ICON_STROKE} />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">
                Collapse the sidebar <span className="opacity-70">({isMac ? '⌘' : 'Ctrl+'}\)</span>
              </TooltipContent>
            </Tooltip>
          )}
        </div>
        <ModeSwitch spaceId={spaceId} />
        <nav aria-label="Places" className="flex flex-col gap-0.5">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setMobileNav(false);
                openPalette(true);
              }}
              className="hover:bg-sidebar-accent/60 flex h-8 flex-1 items-center gap-2 rounded-md px-2 text-sm transition-colors duration-(--duration-fast) max-md:h-10"
            >
              <ICONS.search className="size-4" strokeWidth={ICON_STROKE} />
              <span className="flex-1 text-left">Search</span>
              <kbd className="bg-background text-muted-foreground rounded border px-1.5 font-sans text-xs leading-5 max-md:hidden">
                {isMac ? '⌘K' : 'Ctrl K'}
              </kbd>
            </button>
            <NotificationsBell />
          </div>
          {todoMode && <TodoPlaces spaceId={spaceId} />}
          {!todoMode && dailyNotes && (
            <button
              type="button"
              onClick={() => {
                setMobileNav(false);
                void import('@/lib/templates').then((m) => m.openTodaysNote());
              }}
              className="hover:bg-sidebar-accent/60 flex h-8 items-center gap-2 rounded-md px-2 text-left text-sm transition-colors duration-(--duration-fast) max-md:h-10"
              title="Today's note, in your Daily notes folder"
            >
              <ICONS.today className="size-4" strokeWidth={ICON_STROKE} />
              <span className="flex-1">Today</span>
            </button>
          )}
          {!todoMode && (
            <NavItem
              to={base}
              end
              icon={<ICONS.inbox className="size-4" strokeWidth={ICON_STROKE} />}
              label="Inbox"
              count={counts.get('')}
              dropRef={inboxDrop.setNodeRef}
              highlight={inboxDrop.isOver && dragging?.type === 'item'}
              dropFolder=""
            />
          )}
          {!todoMode && graph && (
            <NavItem
              to={`${base}/graph`}
              icon={<ICONS.graph className="size-4" strokeWidth={ICON_STROKE} />}
              label="Graph"
            />
          )}
        </nav>
        <div className="bg-sidebar-border mx-1 mt-2.5 h-px" />
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <nav aria-label={todoMode ? 'Lists' : 'Folders and pages'} className="flex flex-col gap-0.5 px-2 pt-1 pb-4">
          {todoMode ? (
            <TodoLists spaceId={spaceId} />
          ) : (
            <>
              {favourites.length > 0 && (
                <>
                  <p className="text-muted-foreground mt-2 mb-1 px-2 text-xs font-medium">Favourites</p>
                  {favourites.map((folder) => (
                    <NavItem
                      key={folder.id}
                      to={`${base}/f/${folder.id}`}
                      icon={<FolderGlyph folder={folder} />}
                      label={folder.title}
                      dropFolder={folder.id}
                    />
                  ))}
                </>
              )}

              <div
                className={cn(
                  'group/folders mb-1 flex items-center justify-between px-2',
                  favourites.length > 0 ? 'mt-4' : 'mt-2'
                )}
              >
                <p className="text-muted-foreground text-xs font-medium">Folders and pages</p>
                {canEdit && (
                  <Button variant="ghost" size="icon-xs" onClick={newFolder} aria-label="New folder" title="New folder">
                    <ICONS.plus strokeWidth={ICON_STROKE} />
                  </Button>
                )}
              </div>
              <FolderTree counts={counts} />
              <div
                ref={setRootDropRef}
                className={cn(
                  'text-muted-foreground mt-1 rounded-md border border-dashed border-transparent px-2 py-1.5 text-xs',
                  dragging?.type === 'folder' && 'border-border',
                  overRoot && dragging?.type === 'folder' && 'border-primary/50 bg-primary/5'
                )}
              >
                {dragging?.type === 'folder'
                  ? 'Drop here to move to the top level'
                  : canEdit && (
                      <button
                        type="button"
                        onClick={newFolder}
                        className="hover:text-foreground flex items-center gap-1.5"
                      >
                        <Plus className="size-3.5" /> New folder
                      </button>
                    )}
              </div>

              <div className="mt-4 flex flex-col gap-0.5">
                <NavItem to={`${base}/archive`} icon={<Archive className="size-4" />} label="Archive" />
                <NavItem to={`${base}/trash`} icon={<Trash2 className="size-4" />} label="Trash" count={trashCount} />
              </div>
            </>
          )}
        </nav>
      </ScrollArea>
      <div className="border-t p-2">
        <UserMenu />
      </div>
    </div>
  );
}
