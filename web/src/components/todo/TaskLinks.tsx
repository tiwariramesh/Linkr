import { X } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { LinkChip, Pill, type ChipKind } from '@/components/ui/badges';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ICONS, ICON_STROKE } from '@/lib/icons';
import { notePreview } from '@/lib/items';
import { openTarget, parseTarget } from '@/lib/targets';
import { docOf } from '@/lib/tasks';
import type { Item, Task } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useStore } from '@/store/store';
import { addLink } from '@/store/tasks';

// What a task points at in Notes, shown as chips that open it, and the picker that adds one.

export type LinkInfo = { kind: ChipKind; title: string; item?: Item; folderId?: string };

const itemChip = (item: Item): ChipKind => (item.kind === 'note' ? 'note' : item.kind === 'link' ? 'link' : 'file');

export function useLinkInfo(target: string): LinkInfo {
  const parsed = parseTarget(target);
  const item = useStore((state) => (parsed?.kind === 'item' ? state.items[parsed.id] : undefined));
  const folder = useStore((state) => (parsed?.kind === 'folder' ? state.folders[parsed.id] : undefined));
  if (item && !item.deletedAt) return { kind: itemChip(item), title: item.title || 'Untitled', item };
  if (folder && !folder.deletedAt) {
    // A block in a folder's session notes reads as a note; the folder itself as a folder.
    return { kind: parsed?.block ? 'note' : 'folder', title: folder.title, folderId: folder.id };
  }
  return { kind: 'gone', title: 'Deleted' };
}

// One link: click opens it (Ctrl for a new tab, Alt beside); the cross removes it.
export function TaskLinkChip({ target, onRemove }: { target: string; onRemove?: () => void }) {
  const info = useLinkInfo(target);
  return (
    <LinkChip
      kind={info.kind}
      title={info.kind === 'gone' ? 'This was deleted' : `Open ${info.title}`}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (info.kind !== 'gone') openTarget(target, event);
      }}
      className={cn('relative z-10', onRemove && 'pr-1')}
      trailing={
        onRemove && (
          <span
            role="button"
            tabIndex={0}
            aria-label={`Remove the link to ${info.title}`}
            onClick={(event) => {
              event.stopPropagation();
              onRemove();
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                event.stopPropagation();
                onRemove();
              }
            }}
            className="hover:bg-foreground/10 grid size-4 place-items-center rounded"
          >
            <X className="size-3" />
          </span>
        )
      }
    >
      {info.title}
    </LinkChip>
  );
}

// Everything a task links to, with where it was written first. Rows show at most `max`.
export function taskTargets(task: Task): string[] {
  const all = task.source ? [task.source, ...task.links] : task.links;
  return all.filter((target, index, list) => list.findIndex((other) => docOf(other) === docOf(target)) === index);
}

export function TaskLinkChips({ task, max = 2 }: { task: Task; max?: number }) {
  const targets = taskTargets(task);
  if (!targets.length) return null;
  return (
    <>
      {targets.slice(0, max).map((target) => (
        <TaskLinkChip key={target} target={target} />
      ))}
      {targets.length > max && (
        <Pill tone="muted" size="sm">
          +{targets.length - max}
        </Pill>
      )}
    </>
  );
}

// Finds a note, folder, file or link in this space to link to.
export function LinkPicker({
  onPick,
  exclude = [],
  children,
}: {
  onPick: (target: string) => void;
  exclude?: string[];
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const items = useStore(useShallow((state) => Object.values(state.items)));
  const folders = useStore(useShallow((state) => Object.values(state.folders)));
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const hit = (title: string) => !q || title.toLowerCase().includes(q);
    const skip = new Set(exclude);
    const notes = items
      .filter((item) => !item.deletedAt && hit(item.title) && !skip.has(`item:${item.id}`))
      .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
      .slice(0, 30);
    const places = folders
      .filter((folder) => !folder.deletedAt && hit(folder.title) && !skip.has(`folder:${folder.id}`))
      .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
      .slice(0, 12);
    return { notes, places };
  }, [items, folders, query, exclude]);

  const pick = (target: string) => {
    onPick(target);
    setOpen(false);
    setQuery('');
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-0">
        <Command shouldFilter={false}>
          <CommandInput value={query} onValueChange={setQuery} placeholder="Find a note, folder or file" />
          <CommandList className="max-h-72">
            <CommandEmpty>Nothing with that name.</CommandEmpty>
            {results.notes.length > 0 && (
              <CommandGroup heading="Notes, files and links">
                {results.notes.map((item) => {
                  const Icon = item.kind === 'note' ? ICONS.note : item.kind === 'link' ? ICONS.link : ICONS.file;
                  return (
                    <CommandItem key={item.id} value={`item:${item.id}`} onSelect={() => pick(`item:${item.id}`)}>
                      <Icon strokeWidth={ICON_STROKE} />
                      <span className="truncate">{item.title || 'Untitled'}</span>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            )}
            {results.places.length > 0 && (
              <CommandGroup heading="Folders">
                {results.places.map((folder) => (
                  <CommandItem
                    key={folder.id}
                    value={`folder:${folder.id}`}
                    onSelect={() => pick(`folder:${folder.id}`)}
                  >
                    <ICONS.folder strokeWidth={ICON_STROKE} />
                    <span className="truncate">{folder.title}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export function AddLinkButton({ task }: { task: Task }) {
  const add = (target: string) => {
    const current = useStore.getState().tasks[task.id];
    if (current) void addLink(current, target);
  };
  return (
    <LinkPicker onPick={add} exclude={taskTargets(task)}>
      <Button variant="outline" size="sm" className="h-[22px] gap-1 border-dashed px-2 text-xs font-medium">
        <ICONS.plus className="size-3" strokeWidth={ICON_STROKE} /> Link
      </Button>
    </LinkPicker>
  );
}

// A linked note or file as a small card: what it is and the start of its text. Opens it.
export function LinkedCard({ target, from }: { target: string; from?: boolean }) {
  const info = useLinkInfo(target);
  const folder = useStore((state) => (info.folderId ? state.folders[info.folderId] : undefined));
  const text = info.item
    ? info.item.kind === 'note'
      ? notePreview(info.item)
      : info.item.description || info.item.siteName || ''
    : (folder?.description ?? '');
  const tile =
    info.kind === 'note'
      ? 'bg-note-soft text-note'
      : info.kind === 'folder'
        ? 'bg-brand-soft text-brand-ink'
        : 'bg-muted text-muted-foreground';
  const Icon =
    info.kind === 'note'
      ? ICONS.note
      : info.kind === 'folder'
        ? ICONS.folder
        : info.kind === 'link'
          ? ICONS.link
          : ICONS.file;
  return (
    <button
      type="button"
      disabled={info.kind === 'gone'}
      onClick={(event) => openTarget(target, event)}
      className="bg-card hover:bg-muted/50 flex w-full gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors duration-(--duration-fast) disabled:opacity-60"
    >
      <span className={cn('grid size-7 shrink-0 place-items-center rounded-lg', tile)}>
        <Icon className="size-[15px]" strokeWidth={ICON_STROKE} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <b className={cn('truncate text-sm font-semibold', info.kind === 'gone' && 'line-through')}>{info.title}</b>
          {from && (
            <Pill tone="note" size="sm">
              Written here
            </Pill>
          )}
        </span>
        {text && <span className="text-muted-foreground mt-1 line-clamp-2 block text-[13px] leading-snug">{text}</span>}
      </span>
    </button>
  );
}
