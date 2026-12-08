import { MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { confirmAction } from '@/components/ConfirmHost';
import { NavItem } from '@/components/shell/NavItem';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ScrollArea } from '@/components/ui/scroll-area';
import { ICONS, ICON_STROKE } from '@/lib/icons';
import { navigateTo } from '@/lib/navigation';
import { todoPath } from '@/lib/places';
import { addDays, dayKey } from '@/lib/tasks';
import type { TaskList } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useCanEdit, useStore } from '@/store/store';
import { createTaskList, deleteTaskList, updateTaskList } from '@/store/tasks';

// List colours: the same hues as folder colours, so a space's lists and folders feel like one set.
export const LIST_COLORS = ['#2563eb', '#16a34a', '#ea580c', '#7c3aed', '#db2777', '#0891b2', '#ca8a04', '#64748b'];

const icon = 'size-4';

function ListRow({ list, count }: { list: TaskList; count: number }) {
  const [renaming, setRenaming] = useState(false);
  const canEdit = useCanEdit();
  const input = useRef<HTMLInputElement>(null);
  const finish = (save: boolean) => {
    const title = input.current?.value.trim();
    setRenaming(false);
    if (save && title && title !== list.title) void updateTaskList(list.id, { title });
  };
  const remove = async () => {
    if (
      count > 0 &&
      !(await confirmAction({
        title: `Delete the list “${list.title}”?`,
        description: `Its ${count} open ${count === 1 ? 'task moves' : 'tasks move'} to the To-do inbox.`,
        confirmLabel: 'Delete list',
      }))
    )
      return;
    void deleteTaskList(list.id);
    navigateTo(todoPath(list.spaceId, 'inbox'));
  };
  const swatch = (
    <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: list.color ?? LIST_COLORS[0] }} />
  );
  if (renaming)
    return (
      <div className="flex h-8 items-center gap-2 px-2">
        {swatch}
        <input
          ref={input}
          autoFocus
          defaultValue={list.title}
          aria-label="List name"
          onBlur={() => finish(true)}
          onKeyDown={(event: KeyboardEvent) => {
            if (event.key === 'Enter') finish(true);
            if (event.key === 'Escape') finish(false);
          }}
          className="bg-background min-w-0 flex-1 rounded border px-1 py-0.5 text-sm outline-none"
        />
      </div>
    );
  return (
    <div className="group/list relative">
      <NavItem to={todoPath(list.spaceId, 'list', list.id)} icon={swatch} label={list.title} count={count} />
      {canEdit && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={`Options for ${list.title}`}
              className="text-muted-foreground hover:text-foreground bg-sidebar absolute top-1 right-1 hidden size-6 items-center justify-center rounded group-hover/list:flex aria-expanded:flex max-md:top-2 max-md:flex"
            >
              <MoreHorizontal className="size-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="right" className="w-48">
            <DropdownMenuItem onSelect={() => setRenaming(true)}>
              <Pencil /> Rename
            </DropdownMenuItem>
            <div className="flex flex-wrap gap-1.5 px-2 py-1.5" role="group" aria-label="Colour">
              {LIST_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  aria-label={`Colour ${color}`}
                  onClick={() => void updateTaskList(list.id, { color })}
                  className={cn('size-5 rounded-full', list.color === color && 'ring-foreground ring-2 ring-offset-2')}
                  style={{ background: color }}
                />
              ))}
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => void remove()}>
              <Trash2 /> Delete list
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

export function TodoNav({ spaceId }: { spaceId: string }) {
  const canEdit = useCanEdit();
  const lists = useStore(
    useShallow((state) => Object.values(state.taskLists).sort((a, b) => a.position.localeCompare(b.position)))
  );
  const tasks = useStore((state) => state.tasks);
  const [adding, setAdding] = useState(false);
  const cancelled = useRef(false);
  const counts = useMemo(() => {
    const today = dayKey(new Date());
    const week = dayKey(addDays(new Date(), 7));
    const open = Object.values(tasks).filter((task) => !task.doneAt);
    const byList = new Map<string, number>();
    for (const task of open) if (task.listId) byList.set(task.listId, (byList.get(task.listId) ?? 0) + 1);
    return {
      today: open.filter((task) => task.dueDate && task.dueDate <= today).length,
      upcoming: open.filter((task) => task.dueDate && task.dueDate > today && task.dueDate <= week).length,
      inbox: open.filter((task) => !task.listId).length,
      all: open.length,
      byList,
    };
  }, [tasks]);

  const add = async (title: string) => {
    setAdding(false);
    if (!title.trim()) return;
    const list = await createTaskList(title, LIST_COLORS[lists.length % LIST_COLORS.length]);
    if (list) navigateTo(todoPath(spaceId, 'list', list.id));
  };

  return (
    <ScrollArea className="min-h-0 flex-1 [&_[data-slot=scroll-area-viewport]>div]:!block">
      <nav aria-label="To-do" className="flex flex-col gap-0.5 px-2 pt-1 pb-4">
        <NavItem
          to={todoPath(spaceId)}
          icon={<ICONS.sun className={icon} strokeWidth={ICON_STROKE} />}
          label="Today"
          count={counts.today}
        />
        <NavItem
          to={todoPath(spaceId, 'upcoming')}
          icon={<ICONS.week className={icon} strokeWidth={ICON_STROKE} />}
          label="Next 7 days"
          count={counts.upcoming}
        />
        <NavItem
          to={todoPath(spaceId, 'inbox')}
          icon={<ICONS.inbox className={icon} strokeWidth={ICON_STROKE} />}
          label="Inbox"
          count={counts.inbox}
        />
        <NavItem
          to={todoPath(spaceId, 'all')}
          icon={<ICONS.outline className={icon} strokeWidth={ICON_STROKE} />}
          label="All tasks"
          count={counts.all}
        />

        <div className="mt-4 mb-1 flex items-center justify-between px-2">
          <p className="text-muted-foreground text-xs font-medium">Lists</p>
          {canEdit && (
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={() => {
                cancelled.current = false;
                setAdding(true);
              }}
              aria-label="New list"
              title="New list"
            >
              <Plus strokeWidth={ICON_STROKE} />
            </Button>
          )}
        </div>
        {lists.map((list) => (
          <ListRow key={list.id} list={list} count={counts.byList.get(list.id) ?? 0} />
        ))}
        {adding ? (
          <div className="flex h-8 items-center gap-2 px-2">
            <span
              className="size-2.5 shrink-0 rounded-[3px]"
              style={{ background: LIST_COLORS[lists.length % LIST_COLORS.length] }}
            />
            <input
              autoFocus
              placeholder="List name"
              aria-label="New list name"
              onBlur={(event) => void add(cancelled.current ? '' : event.currentTarget.value)}
              // Enter and leaving the box both save, once; Escape cancels.
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur();
                if (event.key === 'Escape') {
                  cancelled.current = true;
                  event.currentTarget.blur();
                }
              }}
              className="bg-background min-w-0 flex-1 rounded border px-1 py-0.5 text-sm outline-none"
            />
          </div>
        ) : (
          canEdit && (
            <button
              type="button"
              onClick={() => {
                cancelled.current = false;
                setAdding(true);
              }}
              className="text-muted-foreground hover:text-foreground flex h-8 items-center gap-2 px-2 text-xs"
            >
              <Plus className="size-3.5" /> New list
            </button>
          )
        )}
      </nav>
    </ScrollArea>
  );
}
