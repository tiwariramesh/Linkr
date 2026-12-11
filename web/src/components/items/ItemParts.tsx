import {
  Columns2,
  LayoutTemplate,
  Copy,
  Download,
  ExternalLink,
  FolderInput,
  FolderSync,
  Loader2,
  MoreHorizontal,
  PanelsLeftRight,
  Pencil,
  Play,
  RefreshCw,
  Send,
  Trash2,
  FileDown,
  PenLine,
  SquareCheck,
} from 'lucide-react';
import { Pill } from '@/components/ui/badges';
import { SPLIT_PANES } from '@/store/workspace';
import { useState } from 'react';
import { toast } from 'sonner';
import { useShallow } from 'zustand/react/shallow';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { COLORS } from '@/lib/colors';
import { documentFormat, editAsNote, saveBack } from '@/lib/document-files';
import { fileExtension, fileUrl, KIND_ICON, notePreview, openInNewTab, openItem } from '@/lib/items';
import type { Item } from '@/lib/types';
import { cn } from '@/lib/utils';
import { refetchItem, toggleSelected, trashItems, useCanEdit, useStore } from '@/store/store';
import { askMoveItems, askMoveToSpace, askSendItem, editItem } from '@/store/ui';
import { useUploads } from '@/store/uploads';

export function Favicon({ item, className }: { item: Item; className?: string }) {
  const [failed, setFailed] = useState(false);
  const Icon = KIND_ICON[item.kind];
  if (!item.favicon || failed) return <Icon className={cn('text-muted-foreground size-4 shrink-0', className)} />;
  return (
    <img
      src={item.favicon}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={cn('size-4 shrink-0 rounded-sm', className)}
    />
  );
}

// Preview area of a card: the page's image, a note's text, or a tinted placeholder.
export function ItemThumb({ item, className }: { item: Item; className?: string }) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const preview = useUploads((state) => state.previews[item.id]);
  const progress = useUploads((state) => state.progress[item.id]);
  const Icon = KIND_ICON[item.kind];

  if (item.kind === 'note') {
    return (
      <div
        className={cn(
          'bg-amber-50 p-3 text-sm leading-relaxed text-amber-950 pointer-coarse:pr-11 dark:bg-amber-950/30 dark:text-amber-50',
          className
        )}
      >
        <p className="line-clamp-5 whitespace-pre-line">
          {notePreview(item) || <span className="text-amber-900 italic dark:text-amber-200">Empty note</span>}
        </p>
      </div>
    );
  }

  // Uploaded images the browser couldn't shrink (e.g. SVG) show the original.
  const remote = item.image
    ? `/api/items/${item.id}/image?v=${encodeURIComponent(item.updatedAt)}`
    : item.kind === 'image' && item.file?.id
      ? fileUrl(item.file)
      : null;
  const src = preview ?? (failed ? null : remote);
  const showImage = !!src;
  const extension = item.file && item.kind === 'file' ? fileExtension(item.file.name) : '';
  return (
    <div
      className={cn(
        'bg-muted relative flex items-center justify-center overflow-hidden',
        item.color && COLORS[item.color].soft,
        className
      )}
    >
      {showImage ? (
        // Fades in once loaded rather than painting in strips; a cached image is shown at once.
        <img
          src={src}
          alt=""
          loading="lazy"
          ref={(img) => {
            if (img?.complete && img.naturalWidth > 0 && !loaded) setLoaded(true);
          }}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className={cn(
            'size-full object-cover transition-opacity duration-(--duration-slow) ease-(--ease-out-soft)',
            loaded ? 'opacity-100' : 'opacity-0'
          )}
        />
      ) : item.fetchStatus === 'pending' ? (
        <Loader2 className="text-muted-foreground size-5 animate-spin" />
      ) : (
        <span className="text-muted-foreground/60 flex flex-col items-center gap-1">
          <Icon className="size-8" />
          {extension && <span className="text-xs font-semibold tracking-wide">{extension}</span>}
        </span>
      )}
      {progress !== undefined && (
        <span className="absolute inset-x-3 bottom-3 h-1.5 overflow-hidden rounded-full bg-black/15 dark:bg-white/15">
          <span
            role="progressbar"
            aria-label="Uploading"
            aria-valuenow={Math.round(progress * 100)}
            className="bg-primary block h-full rounded-full transition-[width]"
            style={{ width: `${Math.max(4, progress * 100)}%` }}
          />
        </span>
      )}
      {item.kind === 'video' && showImage && (
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="flex size-10 items-center justify-center rounded-full bg-black/60 text-white">
            <Play className="size-5 fill-current" />
          </span>
        </span>
      )}
      {item.kind === 'pdf' && (
        <span className="absolute top-2 left-2 inline-flex h-5 items-center rounded bg-red-600 px-1.5 text-xs leading-none font-semibold text-white">
          PDF
        </span>
      )}
    </div>
  );
}

export function TagChips({ item, max = 3 }: { item: Item; max?: number }) {
  const tags = useStore(useShallow((state) => item.tagIds.map((id) => state.tags[id]).filter(Boolean)));
  if (tags.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1">
      {tags.slice(0, max).map((tag) => (
        <Pill key={tag.id} tone="muted" size="sm">
          #{tag.title}
        </Pill>
      ))}
      {tags.length > max && (
        <Pill tone="muted" size="sm">
          +{tags.length - max}
        </Pill>
      )}
    </div>
  );
}

// `selectable`: in a folder's grid or list, where it also offers Select (the way in on touch screens).
export function ItemMenu({ item, className, selectable }: { item: Item; className?: string; selectable?: boolean }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Options for ${item.title}`}
          onClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
          className={cn(
            "bg-background/90 hover:bg-background text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 relative flex size-7 items-center justify-center rounded-md border shadow-xs backdrop-blur transition-opacity duration-(--duration-fast) after:absolute after:-inset-1.5 after:content-[''] focus-visible:opacity-100 focus-visible:ring-3 focus-visible:outline-none",
            className
          )}
        >
          <MoreHorizontal className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48" onClick={(event) => event.stopPropagation()}>
        <ItemMenuItems item={item} selectable={selectable} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// The item's actions, for its "…" menu and the browser bar's More menu (onPage: the item is the page
// on screen, so there is no "Open").
export function ItemMenuItems({ item, selectable, onPage }: { item: Item; selectable?: boolean; onPage?: boolean }) {
  const selection = useStore((state) => state.selection);
  const ids = selection.includes(item.id) ? selection : [item.id];
  const canEdit = useCanEdit();
  return (
    <>
      {!onPage && (
        <DropdownMenuItem onSelect={() => openItem(item)}>
          <PanelsLeftRight /> Open
        </DropdownMenuItem>
      )}
      {SPLIT_PANES && (
        <DropdownMenuItem onSelect={() => openItem(item, { side: true })}>
          <Columns2 /> Open beside
        </DropdownMenuItem>
      )}
      {(item.url || item.file?.id) && (
        <DropdownMenuItem onSelect={() => openInNewTab(item)}>
          <ExternalLink /> Open in new tab
        </DropdownMenuItem>
      )}
      {item.file?.id && (
        <>
          <DropdownMenuItem asChild>
            <a href={fileUrl(item.file, true)} download={item.file.name}>
              <Download /> Download
            </a>
          </DropdownMenuItem>
        </>
      )}
      {selectable && (
        <DropdownMenuItem onSelect={() => toggleSelected(item.id)}>
          <SquareCheck /> {selection.includes(item.id) ? 'Deselect' : 'Select'}
        </DropdownMenuItem>
      )}
      {canEdit && (
        <>
          <DropdownMenuItem onSelect={() => editItem(item.id)}>
            <Pencil /> Edit
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => askMoveItems(ids)}>
            <FolderInput /> Move to…
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => askMoveToSpace({ folderIds: [], itemIds: ids })}>
            <FolderSync /> Move to space…
          </DropdownMenuItem>
        </>
      )}
      {canEdit && documentFormat(item) && (
        <>
          <DropdownMenuItem onSelect={() => void editAsNote(item)}>
            <PenLine /> Edit as note
          </DropdownMenuItem>
          {item.body && (
            <DropdownMenuItem onSelect={() => void saveBack(item, documentFormat(item)!)}>
              <FileDown /> Save back as .{documentFormat(item)}
            </DropdownMenuItem>
          )}
        </>
      )}
      {canEdit && item.kind === 'note' && (
        <DropdownMenuItem
          onSelect={() =>
            void import('@/lib/templates')
              .then((m) => m.saveAsTemplate(item))
              .then((copy) => copy && toast.success('Saved in your Templates folder'))
          }
        >
          <LayoutTemplate /> Save as template
        </DropdownMenuItem>
      )}
      {!item.file && (
        <DropdownMenuItem onSelect={() => askSendItem(item.id)}>
          <Send /> Send to someone…
        </DropdownMenuItem>
      )}
      {item.url && (
        <>
          <DropdownMenuItem
            onSelect={() => {
              void navigator.clipboard.writeText(item.url);
              toast.success('Link copied');
            }}
          >
            <Copy /> Copy link
          </DropdownMenuItem>
          {canEdit && (
            <DropdownMenuItem onSelect={() => refetchItem(item.id)}>
              <RefreshCw /> Refresh preview
            </DropdownMenuItem>
          )}
        </>
      )}
      {canEdit && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => trashItems(ids)}>
            <Trash2 /> {ids.length > 1 ? `Move ${ids.length} to Trash` : 'Move to Trash'}
          </DropdownMenuItem>
        </>
      )}
    </>
  );
}
