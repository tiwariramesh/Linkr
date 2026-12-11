import { documentFormat, startWriting } from '@/lib/document-files';
import { sectionMeta } from '@/components/settings/meta';
import { BookOpen, ExternalLink, FolderOpen, Globe, History, Menu, MonitorUp, NotebookPen } from 'lucide-react';
import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { FolderMenuItems } from '@/components/folders/FolderMenu';
import { ItemMenuItems } from '@/components/items/ItemParts';
import { useTabInfo } from '@/components/workspace/TabBar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { videoEmbedUrl } from '@/lib/embed';
import { formatSessionDate } from '@/lib/format';
import { ICONS, ICON_STROKE, type IconName } from '@/lib/icons';
import { externalUrl, itemPath } from '@/lib/items';
import { useIsDesktop } from '@/lib/media';
import { navigateTo } from '@/lib/navigation';
import { notesPath, parsePlace, taskListPath, todoPath, type Place } from '@/lib/places';
import { startPresenting } from '@/lib/present';
import { useSiblings } from '@/lib/siblings';
import { folderPath, folderStatus } from '@/lib/tree';
import { sameLinkElsewhere } from '@/lib/urls';
import type { Folder, Item } from '@/lib/types';
import { cn } from '@/lib/utils';
import {
  setLinkMode,
  setPageMode,
  setSidebar,
  useChrome,
  usePageMode,
  type PageMode,
  type SidebarState,
} from '@/store/chrome';
import { toggleColumn, usePanels, type PanelKind } from '@/store/panels';
import { catchUp, refetchItem, updateFolder, updateItem, useCanEdit, useStore } from '@/store/store';
import {
  askSendItem,
  askShareFolder,
  focusFolderTitle,
  openPalette,
  setFocusMode,
  setMobileNav,
  useUi,
} from '@/store/ui';
import { goHistory, openInTab, useWorkspace, type PaneId } from '@/store/workspace';

// The one bar under the tabs, browser style: back, forward, up and reload; an address pill with
// where the page is (or a link's address), its star and its place in the folder; then the
// Editing/Viewing chip, Share, Full screen, More and the side panels. On a phone it shrinks to the
// page's name, with the rest in More.

const menuParts = {
  Item: DropdownMenuItem,
  Separator: DropdownMenuSeparator,
  Sub: DropdownMenuSub,
  SubTrigger: DropdownMenuSubTrigger,
  SubContent: DropdownMenuSubContent,
};

const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent);
const MOD = isMac ? '⌘' : 'Ctrl+';
const ALT = isMac ? '⌥' : 'Alt+';

// What the bar needs to know about the page in a pane.
export type PageInfo = {
  path: string;
  place: Place | null;
  // A task's list, for its crumbs and Up.
  taskListId?: string | null;
  taskListTitle?: string;
  item?: Item;
  // The folder page, the linked notes' folder, or the folder an item is in.
  folder?: Folder;
  spaceName: string;
  canEdit: boolean;
  // Pages with Editing and Viewing: items and linked notes.
  modeKey?: string;
  mode: PageMode;
  panelKind?: PanelKind;
};

export function usePageInfo(path: string): PageInfo {
  const place = parsePlace(path);
  const item = useStore((state) => (place?.kind === 'item' ? state.items[place.itemId] : undefined));
  const folderId = place?.kind === 'folder' || place?.kind === 'notes' ? place.folderId : (item?.folderId ?? undefined);
  const folder = useStore((state) => (folderId ? state.folders[folderId] : undefined));
  const trashed = useStore((state) =>
    folderId && state.folders[folderId] ? folderStatus(state.folders, folderId) === 'trashed' : false
  );
  const spaceName = useStore((state) => state.spaces.find((space) => space.id === place?.spaceId)?.name ?? '');
  const taskListId = useStore((state) => (place?.kind === 'task' ? state.tasks[place.taskId]?.listId : undefined));
  const taskListTitle = useStore((state) => (taskListId ? state.taskLists[taskListId]?.title : undefined));
  const canEdit = useCanEdit() && !trashed && !item?.deletedAt;
  const modeKey =
    place?.kind === 'item' && item ? item.id : place?.kind === 'notes' && folder ? `folder:${folder.id}` : undefined;
  const pageMode = usePageMode(modeKey ?? '', item ? item.kind : 'session', canEdit);
  const mode = modeKey ? pageMode : 'read';
  const panelKind: PanelKind | undefined =
    place?.kind === 'item' && item
      ? item.kind === 'note'
        ? 'note'
        : mode === 'write'
          ? 'item-write'
          : 'item-read'
      : place?.kind === 'notes' && folder
        ? 'session'
        : place?.kind === 'folder' && folder && !trashed
          ? 'folder'
          : undefined;
  return { path, place, item, folder, spaceName, canEdit, modeKey, mode, panelKind, taskListId, taskListTitle };
}

const taskUp = (spaceId: string, listId: string | null | undefined) =>
  listId ? taskListPath(spaceId, listId) : todoPath(spaceId, 'inbox');

// Where the page leads "up" to: an item's folder, a folder's parent, the notes' folder.
function upPath(info: PageInfo): string | null {
  const { place, item, folder } = info;
  if (!place) return null;
  const inFolder = (id: string | null | undefined) => (id ? `/s/${place.spaceId}/f/${id}` : `/s/${place.spaceId}`);
  if (place.kind === 'item') return inFolder(item?.folderId);
  if (place.kind === 'notes') return inFolder(place.folderId);
  if (place.kind === 'folder') return inFolder(folder?.parentId);
  if (place.kind === 'inbox' || place.kind === 'home' || place.kind === 'notifications') return null;
  if (place.kind === 'settings') return null;
  if (place.kind === 'task') return taskUp(place.spaceId, info.taskListId);
  if (place.kind === 'taskList' || (place.kind === 'todo' && place.view !== 'today')) return todoPath(place.spaceId);
  if (place.kind === 'todo') return null;
  return `/s/${place.spaceId}`;
}

const canGo = (pane: PaneId, delta: -1 | 1) => {
  if (pane !== 0) return true;
  const nav = (window as { navigation?: { canGoBack: boolean; canGoForward: boolean } }).navigation;
  if (!nav) return delta < 0 ? window.history.length > 1 : true;
  return delta < 0 ? nav.canGoBack : nav.canGoForward;
};

function BarButton({
  icon,
  label,
  shortcut,
  onClick,
  disabled,
  pressed,
  className,
  children,
}: {
  icon: IconName;
  label: string;
  shortcut?: string;
  onClick?: () => void;
  disabled?: boolean;
  pressed?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const Icon = ICONS[icon];
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onClick}
          disabled={disabled}
          aria-label={children ? undefined : label}
          aria-pressed={pressed}
          className={cn(
            'text-foreground/80 hover:bg-muted hover:text-foreground focus-visible:ring-ring/50 aria-pressed:bg-muted aria-pressed:text-foreground flex h-8 min-w-8 shrink-0 items-center justify-center gap-1.5 rounded-md text-sm transition-colors duration-(--duration-fast) outline-none focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-40 max-md:size-10',
            children && 'px-2.5',
            className
          )}
        >
          <Icon className="size-4" strokeWidth={ICON_STROKE} />
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom">
        {label}
        {shortcut && <span className="opacity-70"> ({shortcut})</span>}
      </TooltipContent>
    </Tooltip>
  );
}

type Crumb = { label: string; to?: string };

function crumbsFor(info: PageInfo, folders: Record<string, Folder>, title: string): Crumb[] {
  const { place, item, folder, spaceName } = info;
  if (!place) return [];
  const space: Crumb = { label: spaceName || 'Space', to: `/s/${place.spaceId}` };
  const trail = (id: string | null | undefined): Crumb[] =>
    id && folders[id] ? folderPath(folders, id).map((f) => ({ label: f.title, to: `/s/${f.spaceId}/f/${f.id}` })) : [];
  switch (place.kind) {
    case 'item':
      return [
        space,
        ...(item?.folderId ? trail(item.folderId) : [{ label: 'Inbox', to: `/s/${place.spaceId}` }]),
        { label: title },
      ];
    case 'folder':
      return [space, ...trail(folder?.parentId), { label: title }];
    case 'notes':
      return [space, ...trail(place.folderId), { label: 'Linked notes' }];
    case 'todo':
    case 'taskList':
      return [space, { label: 'To-do', to: todoPath(place.spaceId) }, { label: title }];
    case 'task':
      return [
        space,
        { label: 'To-do', to: todoPath(place.spaceId) },
        info.taskListId
          ? { label: info.taskListTitle ?? 'List', to: taskListPath(place.spaceId, info.taskListId) }
          : { label: 'Inbox', to: todoPath(place.spaceId, 'inbox') },
        { label: title },
      ];
    case 'settings':
      return [
        { label: 'Settings', to: `/s/${place.spaceId}/settings/profile` },
        { label: sectionMeta(place.section).label },
      ];
    default:
      return [space, { label: title }];
  }
}

// The address pill: the path (or a link's address), the star, and "2 of 5" with previous and next.
function AddressPill({ pane, info, compact }: { pane: PaneId; info: PageInfo; compact: boolean }) {
  const folders = useStore((state) => state.folders);
  const { title, icon } = useTabInfo(info.path);
  const { item, folder, place } = info;
  const siblings = useSiblings(item);
  const crumbs = crumbsFor(info, folders, title);
  const url = item?.kind === 'link' || item?.kind === 'video' ? item.url : '';
  const starred = place?.kind === 'item' ? item?.pinned : place?.kind === 'folder' ? folder?.pinned : undefined;
  const Star = ICONS.star;
  const Back = ICONS.back;
  const Forward = ICONS.forward;
  const LinkIcon = ICONS.link;

  const toggleStar = () => {
    if (place?.kind === 'item' && item) void updateItem(item.id, { pinned: !item.pinned });
    else if (place?.kind === 'folder' && folder) void updateFolder(folder.id, { pinned: !folder.pinned });
  };

  return (
    <div className="bg-muted text-muted-foreground mx-1.5 flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-full pr-1 pl-3 text-sm md:mx-2 max-md:h-10">
      {compact ? (
        <span className="text-foreground flex min-w-0 flex-1 items-center gap-2 font-medium">
          <span className="text-muted-foreground flex size-4 shrink-0 items-center justify-center">{icon}</span>
          <span className="truncate">{title}</span>
        </span>
      ) : url ? (
        <button
          type="button"
          className="hover:text-foreground flex min-w-0 flex-1 items-center gap-2 text-left"
          title="Copy the address"
          onClick={() => {
            void navigator.clipboard
              ?.writeText(url)
              .then(() => toast.success('Link copied'))
              .catch(() => {});
          }}
        >
          <LinkIcon className="size-3.5 shrink-0" strokeWidth={ICON_STROKE} />
          <span className="text-foreground truncate">{url.replace(/^https?:\/\/(www\.)?/, '')}</span>
        </button>
      ) : (
        <nav aria-label="Where this is" className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
          {crumbs.map((crumb, index) => {
            const last = index === crumbs.length - 1;
            return (
              <Fragment key={index}>
                {index > 0 && (
                  <span aria-hidden className="text-muted-foreground/60 shrink-0">
                    /
                  </span>
                )}
                {crumb.to && !last ? (
                  <button
                    type="button"
                    onClick={() => navigateTo(crumb.to!)}
                    className="hover:text-foreground max-w-40 min-w-0 shrink truncate rounded transition-colors duration-(--duration-fast)"
                  >
                    {crumb.label}
                  </button>
                ) : (
                  <span
                    className={cn('min-w-0 truncate', last ? 'text-foreground shrink-0 font-medium' : 'max-w-40')}
                    aria-current={last ? 'page' : undefined}
                  >
                    {crumb.label}
                  </span>
                )}
              </Fragment>
            );
          })}
        </nav>
      )}
      {starred !== undefined && !compact && (
        <button
          type="button"
          onClick={toggleStar}
          disabled={!info.canEdit}
          aria-pressed={starred}
          aria-label={starred ? 'Remove from favourites' : 'Add to favourites'}
          title={starred ? 'Remove from favourites' : 'Add to favourites'}
          className="hover:text-foreground flex size-7 shrink-0 items-center justify-center rounded-full transition-colors duration-(--duration-fast) disabled:opacity-50"
        >
          <Star className={cn('size-[15px]', starred && 'fill-brand-400 text-brand-400')} strokeWidth={ICON_STROKE} />
        </button>
      )}
      {item && siblings.count > 0 && !compact && (
        <>
          <span className="ml-1 shrink-0 text-xs whitespace-nowrap tabular-nums">
            {siblings.index + 1} of {siblings.count}
          </span>
          <button
            type="button"
            disabled={!siblings.previous}
            onClick={() => siblings.previous && openInTab(pane, itemPath(siblings.previous))}
            aria-label="Previous item (←)"
            title="Previous in this folder (←)"
            className="hover:bg-background hover:text-foreground flex size-[26px] shrink-0 items-center justify-center rounded-full transition-colors duration-(--duration-fast) disabled:opacity-40"
          >
            <Back className="size-3.5" strokeWidth={ICON_STROKE} />
          </button>
          <button
            type="button"
            disabled={!siblings.next}
            onClick={() => siblings.next && openInTab(pane, itemPath(siblings.next))}
            aria-label="Next item (→)"
            title="Next in this folder (→)"
            className="hover:bg-background hover:text-foreground flex size-[26px] shrink-0 items-center justify-center rounded-full transition-colors duration-(--duration-fast) disabled:opacity-40"
          >
            <Forward className="size-3.5" strokeWidth={ICON_STROKE} />
          </button>
        </>
      )}
    </div>
  );
}

// Editing or Viewing, Google Docs style: one chip that always says the mode.
export function ModeChip({ info, compact }: { info: PageInfo; compact?: boolean }) {
  const { modeKey, mode, canEdit, item } = info;
  if (!modeKey) return null;
  const isNote = !item || item.kind === 'note';
  const Edit = ICONS.edit;
  const View = ICONS.view;
  const Chevron = ICONS.chevron;
  const Icon = mode === 'write' ? Edit : View;
  const label = mode === 'write' ? 'Editing' : 'Viewing';
  const chip = (
    <button
      type="button"
      disabled={!canEdit}
      aria-label={`Mode: ${label}`}
      title={canEdit ? `${label} (${ALT}M switches)` : 'You can view this page'}
      className={cn(
        'border-border hover:bg-muted focus-visible:ring-ring/50 aria-expanded:bg-muted flex h-8 shrink-0 items-center gap-1.5 rounded-full border pr-2.5 pl-2 text-sm transition-colors duration-(--duration-fast) outline-none focus-visible:ring-2 disabled:opacity-60 max-md:h-10 max-md:w-10 max-md:justify-center max-md:px-0',
        !canEdit && 'pointer-events-none'
      )}
    >
      {/* Keyed so switching cross-fades the chip's icon and word. */}
      <span key={mode} className="animate-in fade-in-0 flex items-center gap-1.5 duration-150">
        <Icon
          className={cn('size-4', mode === 'write' ? 'text-primary' : 'text-muted-foreground')}
          strokeWidth={ICON_STROKE}
        />
        {!compact && <span>{label}</span>}
      </span>
      {!compact && canEdit && <Chevron className="text-muted-foreground size-3.5" strokeWidth={ICON_STROKE} />}
    </button>
  );
  if (!canEdit) return chip;
  const option = (value: PageMode, title: string, hint: string, OptionIcon: typeof Edit) => (
    <DropdownMenuRadioItem value={value} className="items-start gap-3 py-2.5 pr-8 pl-2.5">
      <OptionIcon
        className={cn('mt-0.5 size-[18px]', value === 'write' ? 'text-primary' : 'text-muted-foreground')}
        strokeWidth={ICON_STROKE}
      />
      <span className="flex flex-col gap-0.5">
        <span className="font-semibold">{title}</span>
        <span className="text-muted-foreground text-xs">{hint}</span>
      </span>
    </DropdownMenuRadioItem>
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{chip}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 p-1.5">
        <DropdownMenuRadioGroup
          value={mode}
          onValueChange={(value) => {
            // Writing with a text file (.md, .docx, .txt) first asks what that means.
            if (value === 'write' && item && documentFormat(item)) return void startWriting(item);
            setPageMode(modeKey, value as PageMode);
          }}
        >
          {option(
            'write',
            'Editing',
            isNote ? 'Write and change the note' : 'Write notes about it, the source beside them',
            Edit
          )}
          {option(
            'read',
            'Viewing',
            isNote ? 'Read it without changing anything' : 'Read the page or source, notes beside it',
            View
          )}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <p className="text-muted-foreground px-2 pt-1 pb-1.5 text-xs">{ALT}M switches</p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// The same link saved in other folders.
function UsedInMenu({ item }: { item: Item }) {
  const items = useStore((s) => s.items);
  const folders = useStore((s) => s.folders);
  const others = useMemo(() => sameLinkElsewhere(items, item), [items, item]);
  if (others.length === 0) return null;
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <History /> Also saved in {others.length}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-72">
        {others.map((other) => {
          const folder = other.folderId ? folders[other.folderId] : undefined;
          return (
            <DropdownMenuItem
              key={other.id}
              onSelect={() => navigateTo(itemPath(other))}
              className="flex-col items-start gap-0"
            >
              <span className="w-full truncate">
                {folder
                  ? folderPath(folders, folder.id)
                      .map((f) => f.title)
                      .join(' / ')
                  : 'Inbox'}
              </span>
              <span className="text-muted-foreground w-full truncate text-xs">
                {[
                  folder?.term,
                  folder?.sessionDate && formatSessionDate(folder.sessionDate),
                  other.deletedAt && 'in Trash',
                ]
                  .filter(Boolean)
                  .join(' · ') || `Saved ${new Date(other.createdAt).toLocaleDateString()}`}
              </span>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

// Phones: the open pages, as a count that opens their list.
function MobileTabsButton() {
  const count = useWorkspace((state) => state.panes[0].tabs.length);
  return (
    <button
      type="button"
      className="hover:bg-muted flex size-10 shrink-0 items-center justify-center rounded-md"
      onClick={() => useUi.setState({ mobileTabsOpen: true })}
      aria-label={`Open pages (${count})`}
    >
      <span className="flex h-5 min-w-5 items-center justify-center rounded-md border-[1.5px] border-current px-1 text-xs font-semibold tabular-nums">
        {count}
      </span>
    </button>
  );
}

export function enterFullscreen(display = false) {
  if (display && document.documentElement.requestFullscreen) {
    void document.documentElement
      .requestFullscreen()
      .then(() => useChrome.setState({ displayFullscreen: true }))
      .catch(() => {});
  }
  setFocusMode(true);
}

function MoreMenu({
  pane,
  info,
  compact,
  actions,
}: {
  pane: PaneId;
  info: PageInfo;
  compact: boolean;
  actions: { back: () => void; forward: () => void; up: string | null; reload: () => void; share?: () => void };
}) {
  const { item, folder, place, mode } = info;
  const sidebar = useChrome((state) => state.sidebar);
  const linkMode =
    useChrome((state) => (item ? state.linkModes[item.id] : undefined)) ?? (item?.frameable ? 'live' : 'reader');
  const hasLinkModes = item?.kind === 'link' && !videoEmbedUrl(item.url) && mode === 'read';
  const external = item ? externalUrl(item) : null;
  const Icon = (name: IconName) => {
    const I = ICONS[name];
    return <I strokeWidth={ICON_STROKE} />;
  };
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="More"
              className="text-foreground/80 hover:bg-muted hover:text-foreground focus-visible:ring-ring/50 aria-expanded:bg-muted flex size-8 shrink-0 items-center justify-center rounded-md transition-colors duration-(--duration-fast) outline-none focus-visible:ring-2 max-md:size-10"
            >
              {Icon('more')}
            </button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom">More</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-60">
        {compact && (
          <>
            <DropdownMenuItem onSelect={() => openPalette(true)}>{Icon('search')} Search</DropdownMenuItem>
            <DropdownMenuItem onSelect={actions.forward}>{Icon('forward')} Forward</DropdownMenuItem>
            {actions.up && (
              <DropdownMenuItem onSelect={() => navigateTo(actions.up!)}>
                {Icon('up')} Up to the folder
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={actions.reload}>{Icon('reload')} Reload</DropdownMenuItem>
            {actions.share && <DropdownMenuItem onSelect={actions.share}>{Icon('share')} Share…</DropdownMenuItem>}
            <DropdownMenuItem onSelect={() => enterFullscreen()}>{Icon('fullscreen')} Full screen</DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        {hasLinkModes && (
          <>
            <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">
              Show the page as
            </DropdownMenuLabel>
            <DropdownMenuRadioGroup value={linkMode} onValueChange={(value) => setLinkMode(item.id, value as never)}>
              <DropdownMenuRadioItem value="live">
                <Globe /> Live page
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="reader">
                <BookOpen /> Reader view
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
          </>
        )}
        {item && place?.kind === 'item' && (
          <>
            <DropdownMenuItem onSelect={() => startPresenting(item.spaceId, item.folderId, item.id)}>
              <MonitorUp /> Present from here
            </DropdownMenuItem>
            {external && (
              <DropdownMenuItem asChild>
                <a href={external} target="_blank" rel="noopener noreferrer">
                  <ExternalLink /> Open in a browser tab
                </a>
              </DropdownMenuItem>
            )}
            <UsedInMenu item={item} />
            <DropdownMenuSeparator />
            <ItemMenuItems item={item} onPage />
          </>
        )}
        {folder && place?.kind === 'folder' && (
          <>
            <DropdownMenuItem onSelect={() => navigateTo(notesPath(folder.spaceId, folder.id), { newTab: true })}>
              <NotebookPen /> Linked notes
            </DropdownMenuItem>
            <FolderMenuItems folder={folder} parts={menuParts} onRename={() => focusFolderTitle(folder.id)} />
          </>
        )}
        {folder && place?.kind === 'notes' && (
          <>
            <DropdownMenuItem onSelect={() => navigateTo(`/s/${folder.spaceId}/f/${folder.id}`)}>
              <FolderOpen /> Open the folder
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => startPresenting(folder.spaceId, folder.id)}>
              <MonitorUp /> Present this folder
            </DropdownMenuItem>
          </>
        )}
        {!compact && (
          <>
            <DropdownMenuSeparator />
            {'requestFullscreen' in document.documentElement && (
              <DropdownMenuItem onSelect={() => enterFullscreen(true)}>
                {Icon('fullscreen')} Full screen, whole display
              </DropdownMenuItem>
            )}
            {pane === 0 && (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>{Icon('sidebar')} Sidebar</DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-48">
                  <DropdownMenuRadioGroup value={sidebar} onValueChange={(value) => setSidebar(value as SidebarState)}>
                    <DropdownMenuRadioItem value="expanded">
                      Open <DropdownMenuShortcut>{MOD}\</DropdownMenuShortcut>
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="collapsed">Collapsed</DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="hidden">
                      Hidden <DropdownMenuShortcut>{MOD}⇧\</DropdownMenuShortcut>
                    </DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            )}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function BrowserBar({ pane }: { pane: PaneId }) {
  const path = useWorkspace((state) => {
    const current = state.panes[pane];
    return current?.tabs.find((tab) => tab.id === current.activeId)?.path ?? '';
  });
  const isDesktop = useIsDesktop();
  const compact = !isDesktop;
  const info = usePageInfo(path);
  const { item, folder, place, panelKind, canEdit } = info;
  const sidebar = useChrome((state) => state.sidebar);
  const panelsOpen = usePanels((state) => (panelKind ? state.byKind[panelKind].open : false));
  const [reloading, setReloading] = useState(false);
  const up = upPath(info);

  const reload = async () => {
    if (reloading) return;
    setReloading(true);
    try {
      // A link's page is read again (a new reader copy); everything else re-syncs.
      if (item && item.kind === 'link' && canEdit) await refetchItem(item.id);
      await catchUp();
      // Panels that look things up (backlinks) look again.
      window.dispatchEvent(new Event('focus'));
    } finally {
      setReloading(false);
    }
  };
  const share =
    place?.kind === 'item' && item && !item.file
      ? () => askSendItem(item.id)
      : (place?.kind === 'folder' || place?.kind === 'notes') && folder && canEdit
        ? () => askShareFolder(folder.id)
        : undefined;
  const back = () => goHistory(pane, -1);
  const forward = () => goHistory(pane, 1);

  return (
    <header className="bg-background flex h-12 shrink-0 items-center gap-0.5 border-b px-2.5 max-md:h-14 max-md:gap-1 max-md:px-2">
      {compact ? (
        <button
          type="button"
          onClick={() => setMobileNav(true)}
          aria-label="Open navigation"
          className="hover:bg-muted flex size-10 shrink-0 items-center justify-center rounded-md"
        >
          <Menu className="size-5" strokeWidth={ICON_STROKE} />
        </button>
      ) : (
        pane === 0 &&
        sidebar === 'hidden' && (
          <BarButton
            icon="sidebar"
            label="Show the sidebar"
            shortcut={`${MOD}\\`}
            onClick={() => setSidebar('expanded')}
          />
        )
      )}
      <BarButton icon="back" label="Back" onClick={back} disabled={!canGo(pane, -1)} />
      {!compact && (
        <>
          <BarButton icon="forward" label="Forward" onClick={forward} disabled={!canGo(pane, 1)} />
          <BarButton icon="up" label="Up to the folder" onClick={() => up && navigateTo(up)} disabled={!up} />
          <BarButton
            icon="reload"
            label={item?.kind === 'link' ? 'Reload: read the page again' : 'Reload'}
            onClick={() => void reload()}
            className={cn(reloading && '[&_svg]:animate-spin')}
          />
        </>
      )}
      <AddressPill pane={pane} info={info} compact={compact} />
      {place?.kind === 'folder' && folder && !compact && (
        <BarButton
          icon="note"
          label="Linked notes, in a new tab"
          onClick={() => navigateTo(notesPath(folder.spaceId, folder.id), { newTab: true })}
        >
          Notes
          {folder.notes.trim() && <span className="bg-primary size-1.5 rounded-full" aria-label="has notes" />}
        </BarButton>
      )}
      <ModeChip info={info} compact={compact} />
      {!compact && (
        <>
          {share && (
            <BarButton
              icon="share"
              label="Share"
              onClick={share}
              className="max-lg:w-8 max-lg:px-0 max-lg:[&>span]:hidden"
            >
              <span>Share</span>
            </BarButton>
          )}
          <BarButton icon="fullscreen" label="Full screen" shortcut={`${MOD}.`} onClick={() => enterFullscreen()} />
        </>
      )}
      {compact && <MobileTabsButton />}
      <MoreMenu
        pane={pane}
        info={info}
        compact={compact}
        actions={{ back, forward, up, reload: () => void reload(), share }}
      />
      {!compact && panelKind && (
        <BarButton
          icon="panel"
          label={panelsOpen ? 'Hide the side panels' : 'Show the side panels'}
          onClick={() => toggleColumn(panelKind)}
          pressed={panelsOpen}
        />
      )}
    </header>
  );
}
