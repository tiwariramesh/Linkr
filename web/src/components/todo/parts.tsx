import { Check, FileText, Folder as FolderIcon, Link2, MoreHorizontal, Paperclip, Search, Trash2 } from 'lucide-react';
import { useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ICONS, ICON_STROKE } from '@/lib/icons';
import { itemPath } from '@/lib/items';
import { navigateTo } from '@/lib/navigation';
import { taskPath, todoPath } from '@/lib/places';
import { dueLabel, formatDuration, isOverdue } from '@/lib/tasks';
import type { Task, TaskRef } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useCanEdit, useStore } from '@/store/store';
import { deleteTask, toggleTask, updateTask } from '@/store/tasks';

// The pieces every To-do screen shares (and notes use too): the task row, link chips, the
// capacity badge and the link picker.

export const PRIORITY_LABEL = { 1: 'Priority 1', 2: 'Priority 2', 3: 'Priority 3', 4: 'No priority' } as const;
const PRIORITY_RING: Record<number, string> = {
  1: 'border-red-500 dark:border-red-400',
  2: 'border-orange-500 dark:border-orange-400',
  3: 'border-blue-500 dark:border-blue-400',
  4: 'border-muted-foreground/50',
};

// A round tick box whose ring shows the priority.
export function TaskCheck({ task, className }: { task: Task; className?: string }) {
  const canEdit = useCanEdit();
  const done = !!task.doneAt;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={done ? `Mark “${task.title}” not done` : `Mark “${task.title}” done`}
      disabled={!canEdit}
      onClick={(event) => {
        event.stopPropagation();
        toggleTask(task.id);
      }}
      className={cn(
        "relative mt-px flex size-[18px] shrink-0 items-center justify-center rounded-full border-[1.75px] transition-colors duration-(--duration-fast) after:absolute after:-inset-2.5 after:content-[''] disabled:cursor-default",
        done ? 'border-emerald-600 bg-emerald-600 text-white' : PRIORITY_RING[task.priority],
        !done && 'hover:bg-muted',
        className
      )}
    >
      {done && <Check className="size-3" strokeWidth={3} />}
    </button>
  );
}

// A note, folder, file or link a task points at, as a chip that opens it.
export function RefChip({ target, onRemove }: { target: TaskRef; onRemove?: () => void }) {
  const item = useStore((state) => (target.kind === 'item' ? state.items[target.id] : undefined));
  const folder = useStore((state) => (target.kind === 'folder' ? state.folders[target.id] : undefined));
  const gone = target.kind === 'item' ? !item || !!item.deletedAt : !folder || !!folder.deletedAt;
  const title = item?.title || folder?.title || 'Removed page';
  const Icon = folder ? FolderIcon : item?.kind === 'note' ? FileText : item?.file ? Paperclip : Link2;
  const note = item?.kind === 'note' || !!folder;
  const open = (event: MouseEvent) => {
    event.stopPropagation();
    if (item && !gone) navigateTo(itemPath(item));
    else if (folder && !gone) navigateTo(`/s/${folder.spaceId}/f/${folder.id}`);
  };
  return (
    <span
      className={cn(
        'inline-flex h-[22px] max-w-56 items-center gap-1 rounded-md border px-1.5 text-xs font-medium',
        gone
          ? 'text-muted-foreground border-dashed'
          : note
            ? 'border-transparent bg-violet-50 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300'
            : 'bg-background'
      )}
    >
      <button type="button" onClick={open} disabled={gone} className="inline-flex min-w-0 items-center gap-1">
        <Icon className="size-3 shrink-0" />
        <span className="truncate">{title}</span>
      </button>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${title}`}
          className="text-muted-foreground hover:text-foreground -mr-0.5"
        >
          <ICONS.close className="size-3" />
        </button>
      )}
    </span>
  );
}

// "3h 10m of 6h", green while there's room, amber near the limit, red over it.
export function LoadBadge({ minutes, capacity, className }: { minutes: number; capacity: number; className?: string }) {
  const tone =
    minutes > capacity
      ? 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300'
      : minutes > capacity * 0.85
        ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
        : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300';
  return (
    <Badge variant="secondary" className={cn('gap-1 border-transparent tabular-nums', tone, className)}>
      <ICONS.clock className="size-3" strokeWidth={ICON_STROKE} />
      {formatDuration(minutes) || '0 min'} of {formatDuration(capacity)}
    </Badge>
  );
}

// The details under a task's title: when, how long, its list, and what it links to.
export function TaskMeta({ task, showList = true }: { task: Task; showList?: boolean }) {
  const list = useStore((state) => (task.listId ? state.taskLists[task.listId] : undefined));
  const overdue = isOverdue(task);
  const parts: ReactNode[] = [];
  if (task.dueDate)
    parts.push(
      <span key="due" className={cn('inline-flex items-center gap-1', overdue && 'text-red-600 dark:text-red-400')}>
        <ICONS.today className="size-3.5" strokeWidth={ICON_STROKE} />
        {dueLabel(task)}
      </span>
    );
  if (task.durationMin)
    parts.push(
      <span key="dur" className="inline-flex items-center gap-1">
        <ICONS.clock className="size-3.5" strokeWidth={ICON_STROKE} />
        {formatDuration(task.durationMin)}
      </span>
    );
  if (showList && list)
    parts.push(
      <span key="list" className="inline-flex items-center gap-1.5">
        <span className="size-2 rounded-[3px]" style={{ background: list.color ?? 'var(--color-primary)' }} />
        {list.title}
      </span>
    );
  const refs = [
    ...(task.source ? [task.source] : []),
    ...task.links.filter((l) => !(task.source && l.kind === task.source.kind && l.id === task.source.id)),
  ];
  refs.forEach((ref) => parts.push(<RefChip key={`${ref.kind}:${ref.id}`} target={ref} />));
  if (!parts.length) return null;
  return (
    <div className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[12.5px]">
      {parts}
    </div>
  );
}

export function TaskRow({
  task,
  showList = true,
  compact = false,
}: {
  task: Task;
  showList?: boolean;
  compact?: boolean;
}) {
  const canEdit = useCanEdit();
  const done = !!task.doneAt;
  return (
    <div
      role="listitem"
      onClick={() => navigateTo(taskPath(task.spaceId, task.id))}
      className={cn(
        'group/task hover:bg-muted/50 flex cursor-pointer items-start gap-3 border-b px-1 last:border-b-0',
        compact ? 'py-2' : 'py-2.5'
      )}
    >
      <TaskCheck task={task} />
      <div className="min-w-0 flex-1">
        <p className={cn('text-sm leading-5', done && 'text-muted-foreground line-through')}>{task.title}</p>
        {!compact && <TaskMeta task={task} showList={showList} />}
      </div>
      {compact && task.durationMin ? (
        <span className="text-muted-foreground text-xs leading-5 tabular-nums">{formatDuration(task.durationMin)}</span>
      ) : null}
      {canEdit && !compact && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              onClick={(event) => event.stopPropagation()}
              aria-label={`Options for ${task.title}`}
              className="text-muted-foreground hover:text-foreground hover:bg-muted flex size-7 items-center justify-center rounded-md opacity-0 group-hover/task:opacity-100 aria-expanded:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
            >
              <MoreHorizontal className="size-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52" onClick={(event) => event.stopPropagation()}>
            {[1, 2, 3, 4].map((p) => (
              <DropdownMenuItem key={p} onSelect={() => void updateTask(task.id, { priority: p as Task['priority'] })}>
                <span className={cn('size-3 rounded-full border-[1.75px]', PRIORITY_RING[p])} />
                {PRIORITY_LABEL[p as 1]}
                {task.priority === p && <Check className="ml-auto" />}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => void deleteTask(task.id)}>
              <Trash2 /> Delete task
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

// A titled group of rows, with its count and total time.
export function TaskGroup({
  title,
  tasks,
  tone,
  showList,
  action,
}: {
  title: string;
  tasks: Task[];
  tone?: 'danger' | 'info';
  showList?: boolean;
  action?: ReactNode;
}) {
  if (!tasks.length) return null;
  const minutes = tasks.reduce((sum, t) => sum + (t.durationMin ?? 0), 0);
  return (
    <section
      className={cn(
        'mt-6',
        tone === 'info' &&
          'rounded-xl border border-blue-200 bg-blue-50/60 px-3 pt-2 dark:border-blue-900/60 dark:bg-blue-950/20'
      )}
    >
      <header className="flex items-center gap-2 px-1 pb-1">
        <h2
          className={cn(
            'text-[13px] font-semibold',
            tone === 'danger' && 'text-red-600 dark:text-red-400',
            tone === 'info' && 'text-blue-700 dark:text-blue-300'
          )}
        >
          {title}
        </h2>
        <span className="text-muted-foreground text-xs tabular-nums">
          {tasks.length} {tasks.length === 1 ? 'task' : 'tasks'}
          {minutes ? `, ${formatDuration(minutes)}` : ''}
        </span>
        <span className="flex-1" />
        {action}
      </header>
      <div role="list">
        {tasks.map((task) => (
          <TaskRow key={task.id} task={task} showList={showList} />
        ))}
      </div>
    </section>
  );
}

// Pick a note, folder, file or saved link from Notes mode to attach to a task.
export function LinkPicker({ onPick, children }: { onPick: (ref: TaskRef) => void; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const items = useStore((state) => state.items);
  const folders = useStore((state) => state.folders);
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows: { ref: TaskRef; title: string; kind: string; icon: ReactNode; at: string }[] = [];
    for (const folder of Object.values(folders))
      if (!folder.deletedAt && (!q || folder.title.toLowerCase().includes(q)))
        rows.push({
          ref: { kind: 'folder', id: folder.id },
          title: folder.title,
          kind: folder.sessionDate ? 'Session' : 'Folder',
          icon: <FolderIcon className="size-4" />,
          at: folder.updatedAt,
        });
    for (const item of Object.values(items))
      if (!item.deletedAt && (!q || item.title.toLowerCase().includes(q)))
        rows.push({
          ref: { kind: 'item', id: item.id },
          title: item.title || 'Untitled',
          kind: item.kind === 'note' ? 'Note' : item.file ? 'File' : 'Link',
          icon:
            item.kind === 'note' ? (
              <FileText className="size-4" />
            ) : item.file ? (
              <Paperclip className="size-4" />
            ) : (
              <Link2 className="size-4" />
            ),
          at: item.updatedAt,
        });
    return rows.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);
  }, [query, items, folders]);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-1.5">
        <div className="flex h-9 items-center gap-2 border-b px-2">
          <Search className="text-muted-foreground size-4" />
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find a note, folder, file or link"
            aria-label="Find a page to link"
            className="min-w-0 flex-1 bg-transparent text-sm outline-none"
          />
        </div>
        <div className="max-h-72 overflow-y-auto pt-1">
          {results.length === 0 && <p className="text-muted-foreground px-2 py-3 text-sm">Nothing matches.</p>}
          {results.map((row) => (
            <button
              key={`${row.ref.kind}:${row.ref.id}`}
              type="button"
              onClick={() => {
                onPick(row.ref);
                setOpen(false);
                setQuery('');
              }}
              className="hover:bg-muted flex h-9 w-full items-center gap-2.5 rounded-md px-2 text-left text-sm"
            >
              <span className="text-muted-foreground">{row.icon}</span>
              <span className="min-w-0 flex-1 truncate">{row.title}</span>
              <span className="text-muted-foreground text-xs">{row.kind}</span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export const openTodo = (spaceId: string) => navigateTo(todoPath(spaceId));
