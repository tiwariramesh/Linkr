import { ChevronRight, Pencil, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useParams } from 'react-router';
import { useShallow } from 'zustand/react/shallow';
import { confirmAction } from '@/components/ConfirmHost';
import { AddTask, type AddTaskHandle } from '@/components/todo/AddTask';
import { ListSwatch, LoadMeter } from '@/components/todo/TaskParts';
import { TaskRow } from '@/components/todo/TaskRow';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { COLORS } from '@/lib/colors';
import { ICONS, ICON_STROKE } from '@/lib/icons';
import { navigateTo } from '@/lib/navigation';
import { todoPath, type TodoView } from '@/lib/places';
import { durationLabel, today } from '@/lib/task-dates';
import {
  byDue,
  CAPACITY_MINUTES,
  isOpen,
  listTasks,
  plannedMinutes,
  todayGroups,
  upcomingGroups,
  type TaskGroup,
} from '@/lib/tasks';
import type { ColorName, Task } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useCanEdit, useStore } from '@/store/store';
import { deleteTaskList, updateTaskList } from '@/store/tasks';

// To-do's pages: Today, Next 7 days, All tasks, the inbox, and each list. They share one layout:
// a header, the add box, then the tasks in groups.

// The calendar day, kept current if the page stays open past midnight.
function useToday() {
  const [day, setDay] = useState(today);
  useEffect(() => {
    const timer = window.setInterval(() => setDay((current) => (current === today() ? current : today())), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return day;
}

export function TodoPage() {
  const { spaceId, view: viewParam, listId } = useParams();
  const view: TodoView | 'list' = listId ? 'list' : ((viewParam as TodoView | undefined) ?? 'today');
  const day = useToday();
  const canEdit = useCanEdit();
  const tasks = useStore(useShallow((state) => Object.values(state.tasks)));
  const list = useStore((state) => (listId ? state.taskLists[listId] : undefined));
  const loading = useStore((state) => state.loading);
  const [showDone, setShowDone] = useState(false);
  const add = useRef<AddTaskHandle>(null);

  // "q" (or "n") anywhere on the page goes to the add box, like the mockups' quick add.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.metaKey || event.ctrlKey || event.altKey || target.closest('input, textarea, [contenteditable="true"]'))
        return;
      if ((event.key === 'q' || event.key === 'n') && canEdit) {
        event.preventDefault();
        add.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canEdit]);

  const page = useMemo(() => {
    if (view === 'today') {
      const { groups, done, due } = todayGroups(tasks, day);
      return { groups, done, planned: plannedMinutes(due) };
    }
    if (view === 'upcoming') return { groups: upcomingGroups(tasks, day), done: [] as Task[] };
    if (view === 'all') {
      const lists = Object.values(useStore.getState().taskLists).sort((a, b) => (a.position < b.position ? -1 : 1));
      const groups: TaskGroup[] = [
        { id: 'inbox', title: 'Inbox', tasks: listTasks(tasks, null).open },
        ...lists.map((l) => ({ id: l.id, title: l.title, tasks: listTasks(tasks, l.id).open })),
      ].filter((group) => group.tasks.length);
      return {
        groups,
        done: tasks.filter((t) => !isOpen(t)).sort((a, b) => ((a.doneAt ?? '') < (b.doneAt ?? '') ? 1 : -1)),
      };
    }
    const { open, done } = listTasks(tasks, view === 'inbox' ? null : (listId ?? null));
    return { groups: [{ id: 'open', title: '', tasks: open }], done };
  }, [tasks, view, day, listId]);

  if (view === 'list' && !list) {
    return (
      <Shell>
        <p className="text-muted-foreground py-12 text-center text-sm">
          {loading ? 'Loading…' : 'This list was deleted, or is in another space.'}
        </p>
      </Shell>
    );
  }

  const openCount = page.groups.reduce((sum, group) => sum + group.tasks.length, 0);
  const heading: Record<string, { title: string; sub: string; icon: ReactNode }> = {
    today: {
      title: 'Today',
      sub: new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }),
      icon: <ICONS.sun className="text-primary size-5" strokeWidth={ICON_STROKE} />,
    },
    upcoming: {
      title: 'Next 7 days',
      sub: 'What is coming up, a day at a time.',
      icon: <ICONS.upcoming className="text-primary size-5" strokeWidth={ICON_STROKE} />,
    },
    all: {
      title: 'All tasks',
      sub: 'Every open task in this space, by list.',
      icon: <ICONS.allTasks className="text-primary size-5" strokeWidth={ICON_STROKE} />,
    },
    inbox: {
      title: 'Inbox',
      sub: 'Tasks not in a list yet.',
      icon: <ICONS.inbox className="text-primary size-5" strokeWidth={ICON_STROKE} />,
    },
    list: {
      title: list?.title ?? '',
      sub: `${openCount === 1 ? '1 open task' : `${openCount} open tasks`}`,
      icon: <ListSwatch color={list?.color ?? null} className="size-3.5 rounded" />,
    },
  };
  const head = heading[view];
  const emptyText =
    view === 'today'
      ? 'Nothing due today. Add a task, or pick one from Next 7 days.'
      : view === 'upcoming'
        ? 'Nothing planned for the week ahead.'
        : view === 'all'
          ? 'No open tasks. Add one above.'
          : 'No open tasks here. Add one above.';

  return (
    <Shell>
      <header className="flex flex-wrap items-end gap-x-6 gap-y-4">
        <div className="min-w-60 flex-1">
          <div className="flex items-center gap-2.5">
            <span className="flex size-6 items-center justify-center">{head.icon}</span>
            {view === 'list' && list && canEdit ? (
              <>
                <ListTitle key={list.id} listId={list.id} />
                <ListMenu listId={list.id} spaceId={spaceId!} />
              </>
            ) : (
              <h1 className="text-2xl font-semibold tracking-tight">{head.title}</h1>
            )}
          </div>
          <p className="text-muted-foreground mt-1 text-sm">{head.sub}</p>
        </div>
        {view === 'today' && 'planned' in page && <LoadMeter planned={page.planned ?? 0} capacity={CAPACITY_MINUTES} />}
      </header>

      {canEdit && (
        <AddTask
          ref={add}
          defaults={{
            dueDate: view === 'today' ? day : null,
            listId: view === 'list' ? listId : null,
          }}
          placeholder={
            view === 'today' ? 'Add a task for today' : view === 'list' ? `Add to ${list?.title}` : 'Add a task'
          }
        />
      )}

      <div className="flex flex-col gap-6">
        {page.groups.map((group) =>
          view === 'upcoming' || group.tasks.length || group.id === 'today' || group.id === 'open' ? (
            <Group key={group.id} group={group} day={day} view={view} showTitle={!!group.title} />
          ) : null
        )}
        {openCount === 0 && view !== 'upcoming' && (
          <p className="text-muted-foreground -mt-4 rounded-xl border border-dashed px-6 py-10 text-center text-sm">
            {emptyText}
          </p>
        )}
      </div>

      {page.done.length > 0 && (
        <section>
          <button
            type="button"
            onClick={() => setShowDone(!showDone)}
            aria-expanded={showDone}
            className="text-muted-foreground hover:text-foreground flex items-center gap-1.5 text-sm font-medium"
          >
            <ChevronRight
              className={cn('size-4 transition-transform duration-(--duration-fast)', showDone && 'rotate-90')}
            />
            {view === 'today' ? 'Done today' : 'Completed'}
            <span className="tabular-nums">{page.done.length}</span>
          </button>
          {showDone && (
            <div className="mt-2 flex flex-col">
              {page.done.slice(0, 200).map((task) => (
                <TaskRow key={task.id} task={task} day={day} showList={view !== 'list'} />
              ))}
            </div>
          )}
        </section>
      )}
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-4 pb-16 sm:p-8">{children}</div>
    </div>
  );
}

function Group({
  group,
  day,
  view,
  showTitle,
}: {
  group: TaskGroup;
  day: string;
  view: TodoView | 'list';
  showTitle: boolean;
}) {
  const planned = plannedMinutes(group.tasks);
  const sorted = view === 'all' ? [...group.tasks].sort(byDue) : group.tasks;
  return (
    <section aria-label={group.title || undefined}>
      {showTitle && (
        <div className="mb-1 flex items-center gap-2.5 px-2">
          <h2 className={cn('text-sm font-semibold', group.tone === 'late' && 'text-red-600 dark:text-red-400')}>
            {group.title}
          </h2>
          <span className="text-muted-foreground text-xs tabular-nums">{group.tasks.length || ''}</span>
          {group.note && view !== 'upcoming' && <span className="text-muted-foreground text-xs">{group.note}</span>}
          <span className="bg-border h-px flex-1" />
          {planned > 0 && (
            <span
              className={cn(
                'text-xs tabular-nums',
                view === 'upcoming' && planned > CAPACITY_MINUTES
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-muted-foreground'
              )}
              title="Estimated time"
            >
              {durationLabel(planned)}
            </span>
          )}
        </div>
      )}
      {group.tasks.length > 0 ? (
        <div className="flex flex-col">
          {sorted.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              day={day}
              showList={view !== 'list' && !(view === 'all')}
              showDay={group.id === 'overdue' || view === 'all' || view === 'inbox' || view === 'list'}
            />
          ))}
        </div>
      ) : (
        view === 'upcoming' && <p className="text-muted-foreground px-2 py-1.5 text-xs">Nothing planned</p>
      )}
    </section>
  );
}

// The list's name, edited in place: Enter or leaving the field saves, Escape puts it back.
function ListTitle({ listId }: { listId: string }) {
  const title = useStore((state) => state.taskLists[listId]?.title ?? '');
  const [draft, setDraft] = useState(title);
  useEffect(() => setDraft(title), [title]);
  const commit = () => {
    const next = draft.trim();
    if (next && next !== title) void updateTaskList(listId, { title: next });
    else setDraft(title);
  };
  return (
    <h1 className="min-w-0 flex-1">
      <input
        id={`list-title-${listId}`}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape') {
            setDraft(title);
            requestAnimationFrame(() => (event.target as HTMLInputElement).blur());
          }
        }}
        maxLength={120}
        aria-label="List name"
        className="hover:bg-muted/60 focus:bg-muted/60 -mx-1.5 w-full rounded-md px-1.5 text-2xl font-semibold tracking-tight outline-none"
      />
    </h1>
  );
}

const LIST_COLORS: ColorName[] = [
  'orange',
  'red',
  'amber',
  'green',
  'teal',
  'blue',
  'indigo',
  'purple',
  'pink',
  'gray',
];

function ListMenu({ listId, spaceId }: { listId: string; spaceId: string }) {
  const list = useStore((state) => state.taskLists[listId]);
  const count = useStore((state) => Object.values(state.tasks).filter((task) => task.listId === listId).length);
  if (!list) return null;
  const rename = () => document.getElementById(`list-title-${list.id}`)?.focus();
  const remove = async () => {
    const ok = await confirmAction({
      title: `Delete “${list.title}”?`,
      description:
        count === 0
          ? 'The list is empty.'
          : `Its ${count === 1 ? 'task moves' : `${count} tasks move`} to the inbox; nothing else is deleted.`,
      confirmLabel: 'Delete list',
      destructive: true,
    });
    if (ok && (await deleteTaskList(list.id))) navigateTo(todoPath(spaceId, 'inbox'), { replace: true });
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label="List options">
          <ICONS.more strokeWidth={ICON_STROKE} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-52">
        <DropdownMenuItem onSelect={rename}>
          <Pencil /> Rename
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">Colour</DropdownMenuLabel>
        <div className="grid grid-cols-5 gap-1 px-2 pb-2">
          {LIST_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={COLORS[color].label}
              aria-pressed={list.color === color}
              onClick={() => void updateTaskList(list.id, { color })}
              className={cn(
                'flex size-7 items-center justify-center rounded-md hover:bg-muted',
                list.color === color && 'ring-ring/60 ring-2'
              )}
            >
              <span className={cn('size-3 rounded-[3px]', COLORS[color].dot)} />
            </button>
          ))}
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => void remove()}>
          <Trash2 /> Delete list
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
