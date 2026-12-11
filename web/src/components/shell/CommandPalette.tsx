import {
  Archive,
  CalendarCheck,
  Columns2,
  FolderPlus,
  Import,
  Inbox,
  Link2,
  Maximize2,
  PanelLeft,
  Monitor,
  Moon,
  Palette,
  Paperclip,
  Puzzle,
  Repeat,
  RotateCcw,
  Settings,
  Sparkles,
  StickyNote,
  Sun,
  Trash2,
  Waypoints,
  CircleCheckBig,
  House,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useParams } from 'react-router';
import { FolderGlyph } from '@/components/folders/FolderGlyph';
import { Favicon } from '@/components/items/ItemParts';
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from '@/components/ui/command';
import { api } from '@/lib/api';
import { useFeature } from '@/lib/features';
import { ICONS, ICON_STROKE } from '@/lib/icons';
import { extractUrls, formatSessionDate } from '@/lib/format';
import { itemSubtitle, openItem } from '@/lib/items';
import { openAddTask } from '@/store/addTask';
import { navigateMain, navigateTo } from '@/lib/navigation';
import { notesPath } from '@/lib/places';
import { setTheme } from '@/lib/theme';
import { folderPath, folderStatus } from '@/lib/tree';
import type { Folder, Item, SearchHit } from '@/lib/types';
import { addFromText, createFolder, useCanEdit, useStore } from '@/store/store';
import { toggleSidebar, useChrome } from '@/store/chrome';
import { focusFolderTitle, openPalette, openSettings, setFocusMode, useUi } from '@/store/ui';
import { reopenClosedTab, SPLIT_PANES, toggleSplit, useWorkspace } from '@/store/workspace';
import { pickFiles } from '@/store/uploads';

type Action = { id: string; label: string; keywords?: string; icon: ReactNode; run: () => void };

const words = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean);

// Every word must appear somewhere; title matches rank first, then newer items.
function searchItems(items: Record<string, Item>, terms: string[], limit: number): Item[] {
  const scored: [Item, number][] = [];
  for (const item of Object.values(items)) {
    if (item.deletedAt) continue;
    const title = item.title.toLowerCase();
    const text = `${title} ${item.url} ${item.notes} ${item.description} ${item.file?.name ?? ''}`.toLowerCase();
    if (!terms.every((term) => text.includes(term))) continue;
    const score = (title.startsWith(terms[0]) ? 4 : 0) + (terms.every((term) => title.includes(term)) ? 2 : 0);
    scored.push([item, score]);
  }
  return scored
    .sort((a, b) => b[1] - a[1] || b[0].createdAt.localeCompare(a[0].createdAt))
    .slice(0, limit)
    .map(([item]) => item);
}

const FIELD_LABELS: Record<SearchHit['field'], string> = {
  title: 'Title',
  notes: 'Notes',
  page: 'Page',
  highlight: 'Highlight',
  session: 'Linked notes',
  transcript: 'Transcript',
};

// Server snippets mark matched words with \u0002 … \u0003.
function Snippet({ text }: { text: string }) {
  return text.split(/(\u0002[^\u0003]*\u0003)/).map((part, index) =>
    part.startsWith('\u0002') ? (
      <mark key={index} className="text-foreground">
        {part.slice(1, -1)}
      </mark>
    ) : (
      part
    )
  );
}

export function CommandPalette() {
  const open = useUi((state) => state.paletteOpen);
  const { spaceId, folderId } = useParams();
  const items = useStore((state) => state.items);
  const folders = useStore((state) => state.folders);
  const spaces = useStore((state) => state.spaces);
  const graphOn = useFeature('graph');
  const todoOn = useFeature('todo');
  const dailyNotesOn = useFeature('dailyNotes');
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  // The dialog normally focuses its input, but not when reopened mid-way through closing.
  useEffect(() => {
    if (open) requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  const terms = useMemo(() => words(query), [query]);
  const here: Folder | null =
    folderId && folders[folderId] && folderStatus(folders, folderId) !== 'trashed' ? folders[folderId] : null;
  const hereName = here?.title ?? 'Inbox';
  const base = `/s/${spaceId}`;

  const paths = useMemo(
    () =>
      Object.values(folders)
        .filter((folder) => folderStatus(folders, folder.id) !== 'trashed')
        .map((folder) => ({
          folder,
          path: folderPath(folders, folder.id)
            .map((f) => f.title)
            .join(' / '),
        }))
        .sort((a, b) => a.path.localeCompare(b.path)),
    [folders]
  );

  const foundItems = useMemo(() => {
    if (terms.length) return searchItems(items, terms, 8);
    return Object.values(items)
      .filter((item) => !item.deletedAt)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 5);
  }, [items, terms]);

  const foundFolders = terms.length
    ? paths.filter(({ path }) => terms.every((term) => path.toLowerCase().includes(term))).slice(0, 6)
    : [];

  // Full-text matches from the server (notes, saved pages, highlights, linked notes), shortly after typing
  // stops. Results are kept with the query they answer, so a slow reply never shows under newer text.
  const [found, setFound] = useState<{ query: string; hits: SearchHit[] } | null>(null);
  useEffect(() => {
    const q = query.trim();
    if (!open || !spaceId || q.length < 2) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      api
        .get<{ hits: SearchHit[] }>(`/spaces/${spaceId}/search?q=${encodeURIComponent(q)}`)
        .then((result) => !cancelled && setFound({ query: q, hits: result.hits }))
        .catch(() => {});
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, open, spaceId]);
  const shownItemIds = new Set(foundItems.map((item) => item.id));
  const shownFolderIds = new Set(foundFolders.map(({ folder }) => folder.id));
  const textHits = (found && found.query === query.trim() ? found.hits : []).filter((hit) =>
    hit.type === 'item' ? items[hit.id] && !shownItemIds.has(hit.id) : folders[hit.id] && !shownFolderIds.has(hit.id)
  );

  const close = () => {
    openPalette(false);
    setQuery('');
  };
  const run = (action: () => void) => () => {
    close();
    action();
  };

  const urls = query.trim() ? extractUrls(query) : null;
  const canEdit = useCanEdit();
  const save: Action[] =
    canEdit && query.trim()
      ? [
          {
            id: 'save',
            label: urls
              ? `Save ${urls.length === 1 ? 'link' : `${urls.length} links`} to ${hereName}`
              : `Save as a note in ${hereName}`,
            icon: urls ? <Link2 /> : <StickyNote />,
            run: () => void addFromText(query, here?.id ?? null),
          },
        ]
      : [];

  const newFolder = async (parentId: string | null) => {
    const folder = await createFolder({ parentId, title: 'Untitled folder' });
    if (folder) {
      focusFolderTitle(folder.id);
      navigateTo(`${base}/f/${folder.id}`);
    }
  };

  const actions: Action[] = [
    {
      id: 'upload',
      label: `Upload files to ${hereName}`,
      keywords: 'add attach file image',
      icon: <Paperclip />,
      run: () => pickFiles(here?.id ?? null),
    },
    {
      id: 'new-folder',
      label: 'New folder',
      keywords: 'create add',
      icon: <FolderPlus />,
      run: () => void newFolder(null),
    },
    ...(here
      ? [
          {
            id: 'new-subfolder',
            label: `New subfolder in ${here.title}`,
            keywords: 'create add',
            icon: <FolderPlus />,
            run: () => void newFolder(here.id),
          },
        ]
      : []),
    {
      id: 'add-task',
      label: 'Add task',
      keywords: 'todo to-do new create remind',
      icon: <CircleCheckBig />,
      run: () => openAddTask(),
    },
    {
      id: 'home',
      label: 'Go to Home',
      keywords: 'dashboard start',
      icon: <House />,
      run: () => navigateTo(`${base}/home`),
    },
    {
      id: 'todo-today',
      label: 'Go to To-do: Today',
      keywords: 'tasks due todo',
      icon: <CircleCheckBig />,
      run: () => navigateTo(`${base}/todo`),
    },
    {
      id: 'todo-upcoming',
      label: 'Go to To-do: Next 7 days',
      keywords: 'tasks week upcoming',
      icon: <CircleCheckBig />,
      run: () => navigateTo(`${base}/todo/upcoming`),
    },
    { id: 'inbox', label: 'Go to Inbox', icon: <Inbox />, run: () => navigateTo(base) },
    {
      id: 'todo-today',
      label: 'To-do: Today',
      keywords: 'tasks due agenda',
      icon: <ICONS.sun strokeWidth={ICON_STROKE} />,
      run: () => navigateTo(`${base}/todo`),
    },
    {
      id: 'todo-upcoming',
      label: 'To-do: Next 7 days',
      keywords: 'tasks week upcoming',
      icon: <ICONS.upcoming strokeWidth={ICON_STROKE} />,
      run: () => navigateTo(`${base}/todo/upcoming`),
    },
    {
      id: 'todo-all',
      label: 'To-do: All tasks',
      keywords: 'tasks list',
      icon: <ICONS.allTasks strokeWidth={ICON_STROKE} />,
      run: () => navigateTo(`${base}/todo/all`),
    },
    {
      id: 'todo-calendar',
      label: 'To-do: Calendar',
      keywords: 'tasks month schedule',
      icon: <ICONS.today strokeWidth={ICON_STROKE} />,
      run: () => navigateTo(`${base}/todo/calendar`),
    },
    {
      id: 'todo-matrix',
      label: 'To-do: Priority matrix',
      keywords: 'tasks eisenhower urgent important',
      icon: <ICONS.matrix strokeWidth={ICON_STROKE} />,
      run: () => navigateTo(`${base}/todo/matrix`),
    },
    {
      id: 'notifications',
      label: 'Notifications',
      keywords: 'bell inbox invites reminders alerts',
      icon: <ICONS.alert strokeWidth={ICON_STROKE} />,
      run: () => navigateTo(`${base}/notifications`),
    },
    {
      id: 'todo-insights',
      label: 'To-do: Insights',
      keywords: 'tasks stats statistics done charts report',
      icon: <ICONS.insights strokeWidth={ICON_STROKE} />,
      run: () => navigateTo(`${base}/todo/insights`),
    },
    {
      id: 'todo-review',
      label: 'To-do: Weekly review',
      keywords: 'tasks week review slipped plan report',
      icon: <ICONS.review strokeWidth={ICON_STROKE} />,
      run: () => navigateTo(`${base}/todo/review`),
    },
    {
      id: 'todo-board',
      label: 'To-do: Board',
      keywords: 'tasks week columns kanban',
      icon: <ICONS.board strokeWidth={ICON_STROKE} />,
      run: () => navigateTo(`${base}/todo/upcoming?as=board`),
    },
    {
      id: 'graph',
      label: 'Open the graph',
      keywords: 'links map network notes',
      icon: <Waypoints />,
      run: () => navigateTo(`${base}/graph`),
    },
    { id: 'archive', label: 'Go to Archive', icon: <Archive />, run: () => navigateTo(`${base}/archive`) },
    {
      id: 'trash',
      label: 'Go to Trash',
      keywords: 'deleted bin',
      icon: <Trash2 />,
      run: () => navigateTo(`${base}/trash`),
    },
    {
      id: 'today',
      label: 'Today’s note',
      keywords: 'daily journal date',
      icon: <CalendarCheck />,
      run: () => void import('@/lib/templates').then((m) => m.openTodaysNote()),
    },
    {
      id: 'reopen-tab',
      label: 'Reopen closed tab',
      keywords: 'undo close',
      icon: <RotateCcw />,
      run: reopenClosedTab,
    },
    ...(SPLIT_PANES
      ? [
          {
            id: 'split',
            label: useWorkspace.getState().panes[1] ? 'Close the second pane' : 'Open this page beside',
            keywords: 'split pane side',
            icon: <Columns2 />,
            run: toggleSplit,
          },
        ]
      : []),
    {
      id: 'focus',
      label: useUi.getState().focusMode ? 'Leave full screen' : 'Full screen reading',
      keywords: 'zen focus hide sidebar reading',
      icon: <Maximize2 />,
      run: () => setFocusMode(!useUi.getState().focusMode),
    },
    {
      id: 'sidebar',
      label: useChrome.getState().sidebar === 'expanded' ? 'Collapse the sidebar' : 'Open the sidebar',
      keywords: 'rail navigation hide',
      icon: <PanelLeft />,
      run: toggleSidebar,
    },
    ...spaces
      .filter((space) => space.id !== spaceId)
      .map((space) => ({
        id: `space-${space.id}`,
        label: `Switch to ${space.name}`,
        keywords: `space go ${space.kind === 'personal' ? 'personal private' : 'shared team'}`,
        icon: <Repeat />,
        run: () => navigateMain(`/s/${space.id}`),
      })),
    {
      id: 'import',
      label: 'Import bookmarks or notes',
      keywords: 'pocket raindrop browser markdown obsidian vault md zip',
      icon: <Import />,
      run: () => openSettings('import'),
    },
    {
      id: 'settings',
      label: 'Settings',
      keywords: 'account password preferences',
      icon: <Settings />,
      run: () => openSettings(),
    },
    {
      id: 'settings-ai',
      label: 'Open AI settings',
      keywords: 'provider model key anthropic openai ollama',
      icon: <Sparkles />,
      run: () => openSettings('ai'),
    },
    {
      id: 'settings-appearance',
      label: 'Appearance and features',
      keywords: 'settings theme turn off graph daily notes',
      icon: <Palette />,
      run: () => openSettings('appearance'),
    },
    {
      id: 'settings-browser',
      label: 'Browser extension settings',
      keywords: 'chrome edge connected token',
      icon: <Puzzle />,
      run: () => openSettings('browser'),
    },
    { id: 'light', label: 'Light theme', keywords: 'appearance', icon: <Sun />, run: () => setTheme('light') },
    { id: 'dark', label: 'Dark theme', keywords: 'appearance', icon: <Moon />, run: () => setTheme('dark') },
    {
      id: 'system',
      label: 'System theme',
      keywords: 'appearance auto',
      icon: <Monitor />,
      run: () => setTheme('system'),
    },
  ];
  // Viewers get the actions that only look and move around.
  // Features switched off in Settings › Appearance leave the palette too.
  const off = [
    ...(graphOn ? [] : ['graph']),
    ...(dailyNotesOn ? [] : ['today']),
    ...(todoOn
      ? []
      : [
          'todo-today',
          'todo-upcoming',
          'todo-all',
          'todo-calendar',
          'todo-matrix',
          'todo-board',
          'todo-insights',
          'todo-review',
        ]),
  ];
  const shown = actions.filter((action) => !off.includes(action.id));
  const allowed = canEdit
    ? shown
    : shown.filter((action) => !['upload', 'new-folder', 'new-subfolder', 'import'].includes(action.id));
  const foundActions = terms.length
    ? allowed.filter((action) =>
        terms.every((term) => `${action.label} ${action.keywords ?? ''}`.toLowerCase().includes(term))
      )
    : allowed.slice(0, 6);

  const folderLabel = (item: Item) =>
    item.folderId
      ? folderPath(folders, item.folderId)
          .map((f) => f.title)
          .join(' / ')
      : 'Inbox';

  const whenFolder = (folder: Folder) =>
    [folder.term, folder.sessionDate && formatSessionDate(folder.sessionDate)].filter(Boolean).join(' · ') ||
    folderLabel({ folderId: folder.parentId } as Item);
  const whereItem = (item: Item) => {
    const folder = item.folderId ? folders[item.folderId] : undefined;
    return [folderLabel(item), folder?.term].filter(Boolean).join(' · ');
  };

  const actionGroup = (heading: string, list: Action[]) =>
    list.length > 0 && (
      <CommandGroup heading={heading}>
        {list.map((action) => (
          <CommandItem key={action.id} value={action.id} onSelect={run(action.run)}>
            {action.icon}
            {action.label}
          </CommandItem>
        ))}
      </CommandGroup>
    );

  return (
    <CommandDialog
      open={open}
      onOpenChange={(next) => !next && close()}
      title="Search Linkr"
      description="Find items and folders, or run an action"
      className="sm:top-[16svh] sm:max-w-xl"
    >
      {/* Results are ranked here, so cmdk's own filtering is off. */}
      <Command shouldFilter={false} loop>
        <CommandInput
          ref={inputRef}
          value={query}
          onValueChange={setQuery}
          placeholder="Search, paste a link, or type a note…"
        />
        <CommandList className="max-h-[min(420px,60svh)]">
          <CommandEmpty>Nothing found.</CommandEmpty>
          {/* A link goes first so Enter saves it. Typed words find things first; saving them as a note comes last. */}
          {urls && actionGroup('Save', save)}
          {foundItems.length > 0 && (
            <CommandGroup heading={terms.length ? 'Items' : 'Recent'}>
              {foundItems.map((item) => (
                <CommandItem key={item.id} value={`item-${item.id}`} onSelect={run(() => openItem(item))}>
                  <Favicon item={item} />
                  <span className="min-w-0 flex-1 truncate">{item.title}</span>
                  <CommandShortcut className="max-w-40 truncate tracking-normal">
                    {terms.length ? folderLabel(item) : itemSubtitle(item)}
                  </CommandShortcut>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {textHits.length > 0 && (
            <CommandGroup heading="Found in notes and pages">
              {textHits.slice(0, 10).map((hit) => {
                const item = hit.type === 'item' ? items[hit.id] : undefined;
                const folder = hit.type === 'folder' ? folders[hit.id] : undefined;
                return (
                  <CommandItem
                    key={`${hit.type}-${hit.id}`}
                    value={`hit-${hit.type}-${hit.id}`}
                    onSelect={run(() => {
                      if (item) openItem(item);
                      else if (folder) {
                        navigateTo(
                          hit.field === 'session' ? notesPath(folder.spaceId, folder.id) : `${base}/f/${folder.id}`
                        );
                      }
                    })}
                    className="items-start"
                  >
                    {item ? <Favicon item={item} className="mt-0.5" /> : folder && <FolderGlyph folder={folder} />}
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate">
                        {item?.title ?? folder?.title}
                        {/* The same link or session can exist in several terms: say which this is. */}
                        <span className="text-muted-foreground">
                          {' '}
                          · {item ? whereItem(item) : folder && whenFolder(folder)}
                        </span>
                      </span>
                      <span className="text-muted-foreground line-clamp-2 text-xs">
                        <span className="font-medium">{FIELD_LABELS[hit.field]}: </span>
                        <Snippet text={hit.snippet} />
                      </span>
                    </span>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          )}
          {foundFolders.length > 0 && (
            <CommandGroup heading="Folders">
              {foundFolders.map(({ folder, path }) => (
                <CommandItem
                  key={folder.id}
                  value={`folder-${folder.id}`}
                  onSelect={run(() => navigateTo(`${base}/f/${folder.id}`))}
                >
                  <FolderGlyph folder={folder} />
                  <span className="truncate">{path}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {actionGroup('Actions', foundActions)}
          {!urls && actionGroup('Save', save)}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
