import { useDroppable } from '@dnd-kit/core';
import {
  CalendarDays,
  ChevronDown,
  CornerDownLeft,
  FolderInput,
  FolderSync,
  FolderPlus,
  LayoutTemplate,
  NotebookPen,
  Paperclip,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { useDragState, type DropData } from '@/components/dnd/dnd';
import { isFocusedPane, usePane } from '@/components/workspace/pane';
import { FolderGlyph } from '@/components/folders/FolderGlyph';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { COLORS } from '@/lib/colors';
import { extractUrls, formatSessionDate } from '@/lib/format';
import type { Folder } from '@/lib/types';
import { cn } from '@/lib/utils';
import { itemPath } from '@/lib/items';
import { addFromText, createFolder, createItem, setSelection, trashItems, useStore } from '@/store/store';
import { askMoveItems, askMoveToSpace, focusFolderTitle, focusItemTitle } from '@/store/ui';
import { pickFiles, uploadFiles } from '@/store/uploads';

// A plain page heading for the Inbox, Archive and Trash, on the same scale as a folder's title.
export function PageTitle({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
      <div className="min-w-0 flex-1">
        <h1 className="text-3xl leading-tight font-bold tracking-tight">{title}</h1>
        <p className="text-muted-foreground mt-1 text-sm sm:text-base">{description}</p>
      </div>
      {children}
    </div>
  );
}

// One box for everything: paste links (one or many) or type a note, then press Enter.
// Files can be pasted, dropped or picked with the paperclip.
export function QuickAdd({ folderId }: { folderId: string | null }) {
  const [text, setText] = useState('');
  const ref = useRef<HTMLTextAreaElement>(null);
  const urls = text.trim() ? extractUrls(text) : null;

  const submit = async () => {
    if (!text.trim()) return;
    const value = text;
    setText('');
    await addFromText(value, folderId);
    ref.current?.focus();
  };

  return (
    <div className="bg-card focus-within:ring-ring/30 flex items-start gap-2 rounded-xl border px-3 py-2 shadow-xs transition focus-within:ring-3">
      <Plus className="text-muted-foreground mt-1.5 size-4 shrink-0" />
      <textarea
        ref={ref}
        rows={1}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          event.target.style.height = 'auto';
          event.target.style.height = `${Math.min(event.target.scrollHeight, 200)}px`;
        }}
        onPaste={(event) => {
          const files = [...event.clipboardData.files];
          if (files.length) {
            event.preventDefault();
            uploadFiles(files, folderId);
          }
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void submit();
            event.currentTarget.style.height = 'auto';
          }
        }}
        placeholder="Paste a link, type a note, or drop files here"
        aria-label="Add a link or note"
        id="quick-add"
        className="placeholder:text-muted-foreground max-h-48 min-h-7 flex-1 resize-none bg-transparent py-1 text-sm outline-none"
      />
      {text.trim() ? (
        <span className="text-muted-foreground mt-1 hidden shrink-0 items-center gap-1 text-xs sm:flex">
          {urls ? (urls.length > 1 ? `Add ${urls.length} links` : 'Add link') : 'Add note'}
          <CornerDownLeft className="size-3" />
        </span>
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground -mr-1"
          onClick={() => pickFiles(folderId)}
          aria-label="Upload files"
          title="Upload files"
        >
          <Paperclip />
        </Button>
      )}
    </div>
  );
}

// Search within the folder: an icon that opens into a box. "/" opens it from the keyboard.
export function FolderSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const pane = usePane();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const expanded = open || !!value;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.key !== '/' || target.closest('input, textarea, [contenteditable="true"]')) return;
      if (!isFocusedPane(pane)) return;
      if (document.querySelector('[role="dialog"]')) return;
      event.preventDefault();
      setOpen(true);
      requestAnimationFrame(() => ref.current?.focus());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pane]);
  if (!expanded) {
    return (
      <Button
        variant="ghost"
        size="icon-sm"
        className="max-sm:size-10"
        aria-label="Search this folder (/)"
        title="Search this folder (/)"
        onClick={() => {
          setOpen(true);
          requestAnimationFrame(() => ref.current?.focus());
        }}
      >
        <Search />
      </Button>
    );
  }
  return (
    <div className="relative">
      <Search className="text-muted-foreground absolute top-1/2 left-2 size-3.5 -translate-y-1/2" />
      <input
        ref={ref}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={() => !value && setOpen(false)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            onChange('');
            setOpen(false);
          }
        }}
        placeholder="Search this folder"
        aria-label="Search this folder"
        className="border-input focus-visible:ring-ring/40 item-in h-8 w-40 rounded-md border bg-transparent pr-2 pl-7 text-sm outline-none focus-visible:ring-3 max-sm:h-10 max-sm:w-32 max-sm:text-base sm:w-52"
      />
    </div>
  );
}

// Starts a new note in the folder (null = Inbox) and opens it with its title ready to type.
// The template picker comes with the editor, so it loads when first wanted.
const TemplatePicker = lazy(() => import('@/components/editor/menus').then((m) => ({ default: m.TemplatePicker })));

export function NewNoteButton({ folderId }: { folderId: string | null }) {
  const navigate = useNavigate();
  const [choosing, setChoosing] = useState(false);
  const add = async () => {
    const note = await createItem({ kind: 'note', title: 'Untitled', notes: '', folderId });
    if (!note) return;
    focusItemTitle(note.id);
    navigate(itemPath(note));
  };
  return (
    <div className="flex">
      <Button size="sm" onClick={add} className="rounded-r-none max-sm:h-10 max-sm:px-3">
        <NotebookPen /> New note
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="sm"
            className="border-primary-foreground/20 rounded-l-none border-l px-1.5 max-sm:h-10 max-sm:px-2.5"
            aria-label="More ways to start a note"
          >
            <ChevronDown />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuItem onSelect={() => void add()}>
            <NotebookPen /> Blank note
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setChoosing(true)}>
            <LayoutTemplate /> From a template…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {choosing && (
        <Suspense>
          <TemplatePicker
            open
            onClose={() => setChoosing(false)}
            onPick={(template) =>
              void import('@/lib/templates')
                .then((m) => m.createNoteFromTemplate(folderId, template))
                .then((note) => note && navigate(itemPath(note)))
            }
          />
        </Suspense>
      )}
    </div>
  );
}

function FolderTile({ folder, count }: { folder: Folder; count: number }) {
  const data: DropData = { type: 'folder', folderId: folder.id, tile: true };
  const { setNodeRef, isOver } = useDroppable({ id: `tile:${folder.id}`, data });
  const dragging = useDragState((state) => state.dragging);
  return (
    <Link
      ref={setNodeRef}
      to={`/s/${folder.spaceId}/f/${folder.id}`}
      data-drop-folder={folder.id}
      className={cn(
        'bg-card hover:bg-muted/50 data-[file-over]:ring-primary data-[file-over]:bg-primary/5 focus-visible:ring-ring/50 flex items-center gap-3 rounded-xl border p-3 shadow-xs transition-[background-color,box-shadow] duration-(--duration-fast) outline-none focus-visible:ring-3 data-[file-over]:ring-2',
        isOver && dragging && 'ring-primary bg-primary/5 ring-2'
      )}
    >
      <span
        className={cn(
          'flex size-9 shrink-0 items-center justify-center rounded-lg',
          folder.color ? COLORS[folder.color].soft : 'bg-muted'
        )}
      >
        <FolderGlyph folder={folder} className="size-5 text-lg" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{folder.title}</span>
        <span className="text-muted-foreground flex items-center gap-1 truncate text-xs">
          {folder.sessionDate ? (
            <>
              <CalendarDays className="size-3" /> {formatSessionDate(folder.sessionDate)}
            </>
          ) : (
            `${count} ${count === 1 ? 'item' : 'items'}`
          )}
        </span>
      </span>
    </Link>
  );
}

export function SubfolderTiles({
  parent,
  folders,
  counts,
  canAdd = true,
}: {
  parent: Folder;
  folders: Folder[];
  counts: Map<string, number>;
  canAdd?: boolean;
}) {
  const navigate = useNavigate();
  const add = async () => {
    const child = await createFolder({ parentId: parent.id, title: 'Untitled folder' });
    if (child) {
      focusFolderTitle(child.id);
      navigate(`/s/${parent.spaceId}/f/${child.id}`);
    }
  };
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3 sm:grid-cols-[repeat(auto-fill,minmax(200px,1fr))]">
      {folders.map((folder) => (
        <FolderTile key={folder.id} folder={folder} count={counts.get(folder.id) ?? 0} />
      ))}
      {canAdd && (
        <button
          type="button"
          onClick={add}
          className="text-muted-foreground hover:text-foreground hover:bg-muted/50 focus-visible:ring-ring/50 flex min-h-15 items-center gap-2 rounded-xl border border-dashed p-3 text-sm transition-colors duration-(--duration-fast) outline-none focus-visible:ring-3"
        >
          <FolderPlus className="size-4" /> New subfolder
        </button>
      )}
    </div>
  );
}

// Slides up when the first item is selected and drops away when the selection clears.
export function SelectionBar() {
  const selection = useStore((state) => state.selection);
  const [shown, setShown] = useState(selection);
  const [leaving, setLeaving] = useState(false);
  if (selection.length > 0 && (shown !== selection || leaving)) {
    setShown(selection);
    setLeaving(false);
  } else if (selection.length === 0 && shown.length > 0 && !leaving) {
    setLeaving(true);
  }
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => {
      setShown([]);
      setLeaving(false);
    }, 100);
    return () => clearTimeout(timer);
  }, [leaving]);
  if (shown.length === 0) return null;
  return (
    <div
      role="toolbar"
      aria-label="Selected items"
      className={cn(
        'bg-popover text-popover-foreground fixed bottom-[max(1.5rem,env(safe-area-inset-bottom))] left-1/2 z-40 flex -translate-x-1/2 items-center gap-1 rounded-xl border p-1.5 pl-3 shadow-lg',
        leaving ? 'bar-out' : 'bar-in'
      )}
    >
      <span className="mr-2 text-sm font-medium whitespace-nowrap tabular-nums">{shown.length} selected</span>
      <Button variant="ghost" size="sm" className="max-sm:h-9" onClick={() => askMoveItems(shown)}>
        <FolderInput /> Move to…
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="max-sm:size-9 max-sm:px-0"
        onClick={() => askMoveToSpace({ folderIds: [], itemIds: shown })}
        aria-label="Move to space"
        title="Move to another space"
      >
        <FolderSync /> <span className="max-sm:hidden">Space…</span>
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="text-destructive hover:text-destructive max-sm:h-9"
        onClick={() => trashItems(shown)}
      >
        <Trash2 /> Trash
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        className="max-sm:size-9"
        onClick={() => setSelection([])}
        aria-label="Clear selection"
        title="Clear selection (Esc)"
      >
        <X />
      </Button>
    </div>
  );
}
