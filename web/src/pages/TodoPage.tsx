import { Plus, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useLocation } from 'react-router';
import { openAddTask } from '@/store/addTask';
import { LoadBadge, TaskGroup, TaskRow } from '@/components/todo/parts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/skeleton';
import { useTodoPrefs } from '@/lib/features';
import { ICONS, ICON_STROKE } from '@/lib/icons';
import { parsePlace, type TodoView } from '@/lib/places';
import { addDays, byUrgency, dayKey, dueLabel, formatDuration, sumMinutes } from '@/lib/tasks';
import type { Task, TaskList } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useCanEdit, useStore } from '@/store/store';

// The To-do pages: Today, the next 7 days, the Inbox (tasks with no list), everything, or a list.
// Each shows its tasks in groups with their time, measured against the working day.

type Group = { title: string; tasks: Task[]; tone?: 'danger' | 'info'; load?: boolean };

const QUICK_PRESETS = [15, 30, 60, 120];

function groupsFor(
  view: TodoView,
  tasks: Task[],
  listId: string | undefined,
  quickMinutes: number,
  taskLists: Record<string, TaskList>
): Group[] {
  const today = dayKey(new Date());
  const open = tasks.filter((t) => !t.doneAt).sort(byUrgency);
  const doneToday = tasks.filter((t) => t.doneAt && dayKey(new Date(t.doneAt)) === today);
  switch (view) {
    case 'today': {
      const due = open.filter((t) => t.dueDate && t.dueDate <= today);
      const overdue = due.filter((t) => t.dueDate! < today);
      const rest = due.filter((t) => t.dueDate === today);
      const quick = rest.filter((t) => t.durationMin && t.durationMin <= quickMinutes);
      return [
        { title: 'Overdue', tasks: overdue, tone: 'danger' },
        { title: 'Quick tasks', tasks: quick, tone: 'info' },
        { title: 'Today', tasks: rest.filter((t) => !quick.includes(t)) },
        { title: 'Done today', tasks: doneToday },
      ];
    }
    case 'upcoming':
      return Array.from({ length: 7 }, (_, i) => {
        const key = dayKey(addDays(new Date(), i + 1));
        return {
          title: dueLabel({ dueDate: key, dueTime: null }),
          tasks: open.filter((t) => t.dueDate === key),
          load: true,
        };
      });
    case 'inbox': {
      const inbox = open.filter((t) => !t.listId);
      return [
        { title: 'Scheduled', tasks: inbox.filter((t) => t.dueDate) },
        { title: 'No date', tasks: inbox.filter((t) => !t.dueDate) },
      ];
    }
    case 'list': {
      const inList = open.filter((t) => t.listId === listId);
      return [
        { title: 'Overdue', tasks: inList.filter((t) => t.dueDate && t.dueDate < today), tone: 'danger' },
        { title: 'Today', tasks: inList.filter((t) => t.dueDate === today) },
        { title: 'Coming up', tasks: inList.filter((t) => t.dueDate && t.dueDate > today) },
        { title: 'No date', tasks: inList.filter((t) => !t.dueDate) },
      ];
    }
    default: {
      const lists = Object.values(taskLists).sort((a, b) => a.position.localeCompare(b.position));
      return [
        { title: 'Inbox', tasks: open.filter((t) => !t.listId) },
        ...lists.map((list) => ({ title: list.title, tasks: open.filter((t) => t.listId === list.id) })),
      ];
    }
  }
}

function HaveTime({ value, onChange }: { value: number | null; onChange: (minutes: number | null) => void }) {
  const [custom, setCustom] = useState('');
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant={value ? 'secondary' : 'outline'} size="sm">
          <ICONS.clock strokeWidth={ICON_STROKE} />
          {value ? `I have ${formatDuration(value)}` : 'I have time'}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64">
        <p className="text-sm font-medium">How much time do you have?</p>
        <p className="text-muted-foreground mt-0.5 text-xs">Shows open tasks that fit, most urgent first.</p>
        <div className="mt-3 grid grid-cols-4 gap-1.5">
          {QUICK_PRESETS.map((m) => (
            <Button key={m} variant={value === m ? 'default' : 'outline'} size="sm" onClick={() => onChange(m)}>
              {formatDuration(m)}
            </Button>
          ))}
        </div>
        <form
          className="mt-2 flex gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            const minutes = Number(custom);
            if (minutes > 0) onChange(minutes);
          }}
        >
          <input
            inputMode="numeric"
            value={custom}
            onChange={(event) => setCustom(event.target.value.replace(/\D/g, ''))}
            placeholder="Minutes"
            aria-label="Minutes available"
            className="border-input h-8 min-w-0 flex-1 rounded-md border bg-transparent px-2 text-sm"
          />
          <Button type="submit" size="sm" variant="outline">
            Show
          </Button>
        </form>
        {value && (
          <Button variant="ghost" size="sm" className="mt-2 w-full" onClick={() => onChange(null)}>
            Clear
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

export function TodoPage() {
  const { pathname } = useLocation();
  const place = parsePlace(pathname);
  const view: TodoView = place?.kind === 'todo' ? place.view : 'today';
  const listId = place?.kind === 'todo' ? place.listId : undefined;
  const ready = useStore((state) => !state.loading && !!state.spaceId);
  const tasks = useStore((state) => state.tasks);
  const list = useStore((state) => (listId ? state.taskLists[listId] : undefined));
  const canEdit = useCanEdit();
  const { dayMinutes, quickMinutes } = useTodoPrefs();
  const [fit, setFit] = useState<number | null>(null);

  const all = useMemo(() => Object.values(tasks), [tasks]);
  const taskLists = useStore((state) => state.taskLists);
  const groups = useMemo(
    () => groupsFor(view, all, listId, quickMinutes, taskLists),
    [view, all, listId, quickMinutes, taskLists]
  );
  const today = dayKey(new Date());
  const openToday = all.filter((t) => !t.doneAt && t.dueDate && t.dueDate <= today);
  const fitting = useMemo(
    () =>
      fit
        ? all
            .filter(
              (t) => !t.doneAt && t.durationMin && t.durationMin <= fit && (view !== 'list' || t.listId === listId)
            )
            .sort(byUrgency)
        : [],
    [fit, all, view, listId]
  );

  if (!ready)
    return (
      <div className="mx-auto w-full max-w-4xl space-y-4 p-6">
        <Skeleton className="h-9 w-48" />
        <Skeleton className="h-6 w-72" />
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-12 w-full" />
        ))}
      </div>
    );
  if (view === 'list' && !list)
    return <div className="text-muted-foreground p-10 text-center">This list doesn’t exist any more.</div>;

  const titles: Record<TodoView, string> = {
    today: 'Today',
    upcoming: 'Next 7 days',
    inbox: 'Inbox',
    all: 'All tasks',
    list: list?.title ?? '',
  };
  const subtitles: Record<TodoView, string> = {
    today: new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }),
    upcoming: 'What’s due over the coming week, day by day.',
    inbox: 'Tasks that aren’t in a list yet.',
    all: 'Every open task, by list.',
    list: 'A list in this space.',
  };
  const shown = groups.filter((g) => g.tasks.length);
  const openCount = shown.filter((g) => g.title !== 'Done today').reduce((n, g) => n + g.tasks.length, 0);
  const addDefaults = { listId: view === 'list' ? listId : null, dueDate: view === 'today' ? today : null };

  return (
    <div data-tab-scroll className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-4xl px-4 pt-7 pb-24 sm:px-8">
        <header className="flex flex-wrap items-end gap-4">
          <div className="min-w-0 flex-1">
            <h1 className="flex items-center gap-2.5 text-[26px] leading-tight font-semibold tracking-tight">
              {view === 'list' && (
                <span className="size-3 rounded" style={{ background: list?.color ?? 'var(--color-primary)' }} />
              )}
              {titles[view]}
            </h1>
            <p className="text-muted-foreground mt-1 text-sm">{subtitles[view]}</p>
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <Badge variant="secondary" className="gap-1 tabular-nums">
                <ICONS.task className="size-3" strokeWidth={ICON_STROKE} />
                {openCount} open
              </Badge>
              {view === 'today' && <LoadBadge minutes={sumMinutes(openToday)} capacity={dayMinutes} />}
              {view === 'today' && openToday.some((t) => t.dueDate! < today) && (
                <Badge
                  variant="secondary"
                  className="border-transparent bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300"
                >
                  {openToday.filter((t) => t.dueDate! < today).length} overdue
                </Badge>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <HaveTime value={fit} onChange={setFit} />
            {canEdit && (
              <Button size="sm" onClick={() => openAddTask(addDefaults)}>
                <Plus /> Add task
              </Button>
            )}
          </div>
        </header>

        {fit && (
          <section className="bg-muted/40 mt-6 rounded-xl border px-3 pt-2 pb-1">
            <header className="flex items-center gap-2 px-1 pb-1">
              <h2 className="text-[13px] font-semibold">Fits in {formatDuration(fit)}</h2>
              <span className="text-muted-foreground text-xs">{fitting.length} tasks with an estimate</span>
              <span className="flex-1" />
              <Button variant="ghost" size="icon-xs" aria-label="Clear" onClick={() => setFit(null)}>
                <X />
              </Button>
            </header>
            {fitting.length ? (
              <TaskGroupInline tasks={fitting.slice(0, 8)} />
            ) : (
              <p className="text-muted-foreground px-1 pb-3 text-sm">
                No task with an estimate fits. Add estimates like “20m” when you write tasks.
              </p>
            )}
          </section>
        )}

        {shown.length === 0 && !fit ? (
          <EmptyState view={view} onAdd={canEdit ? () => openAddTask(addDefaults) : undefined} />
        ) : (
          shown.map((group) => (
            <TaskGroup
              key={group.title}
              title={group.title}
              tasks={group.tasks}
              tone={group.tone}
              showList={view !== 'list'}
              action={group.load ? <LoadBadge minutes={sumMinutes(group.tasks)} capacity={dayMinutes} /> : undefined}
            />
          ))
        )}
        {canEdit && shown.length > 0 && (
          <button
            type="button"
            onClick={() => openAddTask(addDefaults)}
            className="text-muted-foreground hover:text-foreground mt-3 flex h-10 items-center gap-2 px-1 text-sm"
          >
            <Plus className="text-primary size-4" /> Add task
          </button>
        )}
      </div>
    </div>
  );
}

function TaskGroupInline({ tasks }: { tasks: Task[] }) {
  return (
    <div role="list">
      {tasks.map((task) => (
        <TaskRow key={task.id} task={task} />
      ))}
    </div>
  );
}

function EmptyState({ view, onAdd }: { view: TodoView; onAdd?: () => void }) {
  const copy: Record<TodoView, [string, string]> = {
    today: ['Nothing due today', 'Add a task, or plan one for today from your lists.'],
    upcoming: ['A clear week', 'Tasks with a date in the next 7 days show up here.'],
    inbox: ['Inbox is empty', 'Tasks without a list land here.'],
    all: ['No open tasks', 'Everything is done. Add the next thing when it comes up.'],
    list: ['This list is empty', 'Add the first task. Type #listname in any task to put it here.'],
  };
  const [title, hint] = copy[view];
  return (
    <div
      className={cn('mt-10 flex flex-col items-center gap-1 rounded-xl border border-dashed px-6 py-14 text-center')}
    >
      <ICONS.task className="text-muted-foreground mb-2 size-6" strokeWidth={ICON_STROKE} />
      <p className="text-sm font-medium">{title}</p>
      <p className="text-muted-foreground max-w-sm text-sm">{hint}</p>
      {onAdd && (
        <Button size="sm" className="mt-4" onClick={onAdd}>
          <Plus /> Add task
        </Button>
      )}
    </div>
  );
}
