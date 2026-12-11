import { Check, ChevronDown, ChevronRight, GripVertical, Pencil, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { useShallow } from 'zustand/react/shallow';
import { confirmAction } from '@/components/ConfirmHost';
import { AddTask, type AddTaskHandle } from '@/components/todo/AddTask';
import { TaskBoard } from '@/components/todo/TaskBoard';
import { monthTitle, MonthButtons, TaskCalendar, useCalendarMonth } from '@/components/todo/TaskCalendar';
import { IHaveTime } from '@/components/todo/IHaveTime';
import { Insights } from '@/components/todo/Insights';
import { ListFilter } from '@/components/todo/ListFilter';
import { Itinerary, itineraryOf, itineraryRange } from '@/components/todo/Itinerary';
import { TaskMatrix } from '@/components/todo/TaskMatrix';
import { WeeklyReview } from '@/components/todo/WeeklyReview';
import { ListSwatch, LoadMeter } from '@/components/todo/TaskParts';
import { SortableTasks } from '@/components/todo/SortableTasks';
import { TaskRow } from '@/components/todo/TaskRow';
import { TaskTable } from '@/components/todo/TaskTable';
import { TodoHeader, TodoShell, useShownAs, useToday, ViewSwitch } from '@/components/todo/TodoShell';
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
import { useTodoPrefs } from '@/lib/features';
import { ICONS, ICON_STROKE } from '@/lib/icons';
import { navigateTo } from '@/lib/navigation';
import { todoPath, type TodoView } from '@/lib/places';
import { durationLabel } from '@/lib/task-dates';
import {
  byDone,
  byDue,
  isOpen,
  listTasks,
  filterTasks,
  timeGroups,
  manualOrder,
  plannedMinutes,
  todayGroups,
  upcomingGroups,
  type TaskGroup,
} from '@/lib/tasks';
import type { ColorName, Task } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useCanEdit, useStore } from '@/store/store';
import { deleteTaskList, updateTaskList } from '@/store/tasks';

// To-do's pages: Today, Next 7 days (as a list or a board), All tasks (as a list or a table), the
// inbox, each list, the priority matrix and the calendar. They share one frame: a header, the add
// box, then the tasks.

const icon = (name: 'sun' | 'upcoming' | 'allTasks' | 'inbox' | 'today' | 'flag') => {
  const Icon = ICONS[name];
  return <Icon className="text-primary size-5" strokeWidth={ICON_STROKE} />;
};

export function TodoPage() {
  const { view: viewParam, listId } = useParams();
  const view: TodoView | 'list' = listId ? 'list' : ((viewParam as TodoView | undefined) ?? 'today');
  if (view === 'calendar') return <CalendarView />;
  if (view === 'matrix') return <MatrixView />;
  if (view === 'insights') return <Insights />;
  if (view === 'review') return <WeeklyReview />;
  return <TasksView key={view === 'list' ? listId : view} view={view} />;
}

function CalendarView() {
  const day = useToday();
  const [month, setMonth] = useCalendarMonth(day);
  const count = useStore(
    (state) => Object.values(state.tasks).filter((task) => isOpen(task) && task.dueDate?.startsWith(month)).length
  );
  return (
    <TodoShell wide>
      <TodoHeader
        icon={icon('today')}
        title={monthTitle(month)}
        sub={count === 1 ? '1 open task this month' : `${count} open tasks this month`}
      >
        <MonthButtons month={month} day={day} onMonth={setMonth} />
      </TodoHeader>
      <TaskCalendar day={day} month={month} />
    </TodoShell>
  );
}

function MatrixView() {
  const day = useToday();
  const [listFilter, setListFilter] = useState('all');
  return (
    <TodoShell wide>
      <TodoHeader
        icon={icon('flag')}
        title="Priority matrix"
        sub="Drag a task to another box to change its priority and due date."
      />
      <TaskMatrix day={day} listFilter={listFilter} onListFilter={setListFilter} />
    </TodoShell>
  );
}

const UPCOMING_AS = ['list', 'board'] as const;
const ALL_AS = ['list', 'table'] as const;
const LIST_AS = ['list', 'itinerary'] as const;

function TasksView({ view }: { view: Exclude<TodoView, 'calendar' | 'matrix'> | 'list' }) {
  const { spaceId, listId } = useParams();
  const day = useToday();
  const canEdit = useCanEdit();
  const { capacity, quick } = useTodoPrefs();
  const tasks = useStore(useShallow((state) => Object.values(state.tasks)));
  const list = useStore((state) => (listId ? state.taskLists[listId] : undefined));
  const loading = useStore((state) => state.loading);
  const [showDone, setShowDone] = useState(false);
  const [upcomingAs, setUpcomingAs] = useShownAs(UPCOMING_AS, 'list');
  const [allAs, setAllAs] = useShownAs(ALL_AS, 'list');
  const [order, setOrder] = useListOrder();
  const ordered = (view === 'list' || view === 'inbox') && order === 'mine';
  const board = view === 'upcoming' && upcomingAs === 'board';
  const table = view === 'all' && allAs === 'table';
  const [listAs, setListAs] = useShownAs(LIST_AS, 'list');
  const itinerary = view === 'list' && listAs === 'itinerary';
  const add = useRef<AddTaskHandle>(null);

  // "q" (or "n") anywhere on the page goes to the add box, like the mockups' quick add.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        target.closest('input, textarea, select, [contenteditable="true"]')
      )
        return;
      if ((event.key === 'q' || event.key === 'n') && canEdit) {
        event.preventDefault();
        add.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canEdit]);

  const [todayView, setTodayView] = useTodayView();
  const page = useMemo(() => {
    if (view === 'today') {
      const shown = filterTasks(tasks, todayView.list, todayView.priority);
      const { groups, done, due } = todayGroups(shown, day, quick);
      // Group by time: the day's own group splits into Morning, Afternoon, Evening and Any time.
      const grouped = todayView.byTime
        ? groups.flatMap((group) => (group.id === 'today' ? timeGroups(group.tasks) : [group]))
        : groups;
      return { groups: grouped, done, planned: plannedMinutes(due) };
    }
    if (view === 'upcoming') return { groups: upcomingGroups(tasks, day), done: [] as Task[] };
    if (view === 'all') {
      const lists = Object.values(useStore.getState().taskLists).sort((a, b) => (a.position < b.position ? -1 : 1));
      const groups: TaskGroup[] = [
        { id: 'inbox', title: 'Inbox', tasks: listTasks(tasks, null).open },
        ...lists.map((l) => ({ id: l.id, title: l.title, tasks: listTasks(tasks, l.id).open })),
      ].filter((group) => group.tasks.length);
      return { groups, done: tasks.filter((t) => !isOpen(t)).sort(byDone) };
    }
    const { open, done } = (ordered ? manualOrder : listTasks)(tasks, view === 'inbox' ? null : (listId ?? null));
    return { groups: [{ id: 'open', title: '', tasks: open }], done };
  }, [tasks, view, day, listId, quick, ordered, todayView]);

  if (view === 'list' && !list) {
    return (
      <TodoShell>
        <p className="text-muted-foreground py-12 text-center text-sm">
          {loading ? 'Loading…' : 'This list was deleted, or is in another space.'}
        </p>
      </TodoShell>
    );
  }

  const openCount = page.groups.reduce((sum, group) => sum + group.tasks.length, 0);
  const heading: Record<string, { title: string; sub: string; icon: ReactNode }> = {
    today: {
      title: 'Today',
      sub: new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }),
      icon: icon('sun'),
    },
    upcoming: {
      title: 'Next 7 days',
      sub: `${openCount === 1 ? '1 task' : `${openCount} tasks`}, ${durationLabel(
        plannedMinutes(page.groups.flatMap((g) => g.tasks))
      )} planned`.replace(', 0 min planned', ''),
      icon: icon('upcoming'),
    },
    all: { title: 'All tasks', sub: 'Every open task in this space, by list.', icon: icon('allTasks') },
    inbox: { title: 'Inbox', sub: 'Tasks not in a list yet.', icon: icon('inbox') },
    list: {
      title: list?.title ?? '',
      sub: itinerary
        ? (() => {
            const plan = itineraryOf(tasks.filter((task) => task.listId === listId));
            const range = itineraryRange(plan.days);
            return range ? `${range}. ${plan.stops === 1 ? '1 stop' : `${plan.stops} stops`}.` : 'No stops yet.';
          })()
        : `${openCount === 1 ? '1 open task' : `${openCount} open tasks`}`,
      icon: <ListSwatch color={list?.color ?? null} className="size-3.5 rounded" />,
    },
  };
  const head = heading[view];
  const emptyText =
    view === 'today'
      ? 'Nothing due today. Add a task, or pick one from Next 7 days.'
      : view === 'all'
        ? 'No open tasks. Add one above.'
        : 'No open tasks here. Add one above.';

  return (
    <TodoShell wide={board || table || itinerary}>
      <TodoHeader
        icon={head.icon}
        title={
          view === 'list' && list && canEdit ? (
            <>
              <ListTitle key={list.id} listId={list.id} />
              <ListMenu listId={list.id} spaceId={spaceId!} />
            </>
          ) : (
            head.title
          )
        }
        sub={head.sub}
      >
        {view === 'today' && 'planned' in page && <LoadMeter planned={page.planned ?? 0} capacity={capacity} />}
        {view === 'today' && <IHaveTime day={day} />}
        {view === 'upcoming' && (
          <ViewSwitch
            value={upcomingAs}
            onChange={setUpcomingAs}
            options={[
              { id: 'list', label: 'List', icon: <ICONS.allTasks strokeWidth={ICON_STROKE} /> },
              { id: 'board', label: 'Board', icon: <ICONS.board strokeWidth={ICON_STROKE} /> },
            ]}
          />
        )}
        {view === 'list' && (
          <ViewSwitch
            value={listAs}
            onChange={setListAs}
            options={[
              { id: 'list', label: 'List', icon: <ICONS.allTasks strokeWidth={ICON_STROKE} /> },
              { id: 'itinerary', label: 'Itinerary', icon: <ICONS.itinerary strokeWidth={ICON_STROKE} /> },
            ]}
          />
        )}
        {(view === 'list' || view === 'inbox') && !itinerary && (
          <ViewSwitch
            label="Order"
            value={order}
            onChange={setOrder}
            options={[
              { id: 'mine', label: 'My order', icon: <GripVertical /> },
              { id: 'due', label: 'Due date', icon: <ICONS.today strokeWidth={ICON_STROKE} /> },
            ]}
          />
        )}
        {view === 'all' && (
          <ViewSwitch
            value={allAs}
            onChange={setAllAs}
            options={[
              { id: 'list', label: 'List', icon: <ICONS.allTasks strokeWidth={ICON_STROKE} /> },
              { id: 'table', label: 'Table', icon: <ICONS.table strokeWidth={ICON_STROKE} /> },
            ]}
          />
        )}
      </TodoHeader>

      {canEdit && !board && (
        <AddTask
          ref={add}
          defaults={{
            dueDate: view === 'today' ? day : null,
            listId: view === 'list' ? listId : null,
          }}
          placeholder={
            view === 'today'
              ? 'Add a task for today'
              : itinerary
                ? 'Add a stop: “14 Apr 9:30 Fushimi Inari”'
                : view === 'list'
                  ? `Add to ${list?.title}`
                  : 'Add a task'
          }
        />
      )}

      {view === 'today' && <TodayToolbar value={todayView} onChange={setTodayView} />}

      {itinerary ? (
        <Itinerary tasks={tasks.filter((task) => task.listId === listId)} day={day} />
      ) : board ? (
        <TaskBoard groups={page.groups} day={day} />
      ) : table ? (
        <TaskTable day={day} />
      ) : (
        <>
          <div className="flex flex-col gap-6">
            {page.groups.map((group) =>
              ordered && canEdit && group.tasks.length > 1 ? (
                <SortableTasks key={group.id} tasks={group.tasks} day={day} showList={false} />
              ) : view === 'upcoming' || group.tasks.length || group.id === 'today' || group.id === 'open' ? (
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
        </>
      )}
    </TodoShell>
  );
}

// Lists and the inbox: in the order they were dragged into (the default), or soonest due first.
// Kept in the address (?order=due).
function useListOrder(): ['mine' | 'due', (value: 'mine' | 'due') => void] {
  const [params, setParams] = useSearchParams();
  const value = params.get('order') === 'due' ? 'due' : 'mine';
  const set = (next: 'mine' | 'due') =>
    setParams(
      (current) => {
        const copy = new URLSearchParams(current);
        if (next === 'mine') copy.delete('order');
        else copy.set('order', next);
        return copy;
      },
      { replace: true }
    );
  return [value, set];
}

// Today's filters and grouping, kept in the address (?list=, ?p=, ?group=time).
type TodayView = { list: string; priority: number; byTime: boolean };
function useTodayView(): [TodayView, (next: Partial<TodayView>) => void] {
  const [params, setParams] = useSearchParams();
  const p = Number(params.get('p'));
  const value: TodayView = {
    list: params.get('list') ?? 'all',
    priority: p >= 1 && p <= 3 ? p : 4,
    byTime: params.get('group') === 'time',
  };
  const set = (next: Partial<TodayView>) =>
    setParams(
      (current) => {
        const copy = new URLSearchParams(current);
        const merged = { ...value, ...next };
        if (merged.list === 'all') copy.delete('list');
        else copy.set('list', merged.list);
        if (merged.priority === 4) copy.delete('p');
        else copy.set('p', String(merged.priority));
        if (merged.byTime) copy.set('group', 'time');
        else copy.delete('group');
        return copy;
      },
      { replace: true }
    );
  return [value, set];
}

const PRIORITY_FILTERS: { value: number; label: string }[] = [
  { value: 4, label: 'Any priority' },
  { value: 1, label: 'P1 only' },
  { value: 2, label: 'P1 and P2' },
  { value: 3, label: 'P1 to P3' },
];

function TodayToolbar({ value, onChange }: { value: TodayView; onChange: (next: Partial<TodayView>) => void }) {
  const current = PRIORITY_FILTERS.find((f) => f.value === value.priority) ?? PRIORITY_FILTERS[0];
  return (
    <div className="-mt-2 flex flex-wrap items-center gap-2">
      <ListFilter value={value.list} onChange={(list) => onChange({ list })} />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" className={cn('border-dashed', value.priority < 4 && 'border-solid')}>
            <ICONS.flag strokeWidth={ICON_STROKE} />
            {current.label}
            <ChevronDown className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-44">
          {PRIORITY_FILTERS.map((filter) => (
            <DropdownMenuItem key={filter.value} onSelect={() => onChange({ priority: filter.value })}>
              {filter.label}
              {filter.value === value.priority && <Check className="ml-auto" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {(value.list !== 'all' || value.priority < 4) && (
        <Button variant="ghost" size="sm" onClick={() => onChange({ list: 'all', priority: 4 })}>
          Clear filters
        </Button>
      )}
      <span className="flex-1" />
      <Button
        variant="outline"
        size="sm"
        aria-pressed={value.byTime}
        className={cn(value.byTime && 'bg-muted')}
        onClick={() => onChange({ byTime: !value.byTime })}
      >
        <ICONS.clock strokeWidth={ICON_STROKE} /> Group by time
      </Button>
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
  const { capacity } = useTodoPrefs();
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
                view === 'upcoming' && planned > capacity ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground'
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
