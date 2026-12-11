import { useMemo } from 'react';
import { Link, useParams } from 'react-router';
import { useShallow } from 'zustand/react/shallow';
import { ColumnChart } from '@/components/charts/ColumnChart';
import { TaskRow } from '@/components/todo/TaskRow';
import { useToday } from '@/components/todo/TodoShell';
import { Pill, TypeBadge } from '@/components/ui/badges';
import { Button } from '@/components/ui/button';
import { Panel, StatCard } from '@/components/ui/stat-card';
import { useFeature, useTodoPrefs } from '@/lib/features';
import { timeAgo } from '@/lib/format';
import { ICONS, ICON_STROKE } from '@/lib/icons';
import { dailyLoad, daysBetween, periodStats, share, trend } from '@/lib/insights';
import { itemPath } from '@/lib/items';
import { linkHandlers } from '@/lib/navigation';
import { todoPath } from '@/lib/places';
import { addDays, dateOfDay, dayLabel, durationLabel } from '@/lib/task-dates';
import { docOf, isOpen, plannedMinutes, tasksOfDoc, weekStartOf } from '@/lib/tasks';
import type { Item, Task } from '@/lib/types';
import { cn } from '@/lib/utils';
import { openAddTask } from '@/store/addTask';
import { useCanEdit, useStore } from '@/store/store';

// Home (2.6): shared by To-do and Notes. It answers three questions: what is on today, what changed
// in my notes, and what is coming up. With To-do switched off it keeps to the notes.

const byPriorityThenTime = (a: Task, b: Task) =>
  a.priority - b.priority ||
  (a.dueTime ?? '99').localeCompare(b.dueTime ?? '99') ||
  a.position.localeCompare(b.position);

function greeting(now = new Date()) {
  const hour = now.getHours();
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}

export function HomePage() {
  const { spaceId } = useParams();
  const day = useToday();
  const todoOn = useFeature('todo');
  const canEdit = useCanEdit();
  const { capacity, weekStart } = useTodoPrefs();
  const user = useStore((state) => state.user);
  const tasks = useStore(useShallow((state) => Object.values(state.tasks)));
  const items = useStore(useShallow((state) => Object.values(state.items)));
  const folders = useStore((state) => state.folders);

  const numbers = useMemo(() => {
    const open = tasks.filter(isOpen);
    const due = open.filter((task) => task.dueDate && task.dueDate <= day).sort(byPriorityThenTime);
    const overdue = due.filter((task) => task.dueDate! < day).length;
    const week = open.filter((task) => task.dueDate && task.dueDate >= day && task.dueDate <= addDays(day, 6));
    const thisWeek = weekStartOf(day, weekStart);
    const last = periodStats(tasks, addDays(thisWeek, -7), addDays(thisWeek, -1), day);
    const before = periodStats(tasks, addDays(thisWeek, -14), addDays(thisWeek, -8), day);
    const since = new Date(Date.now() - 2 * 86_400_000).toISOString();
    const notes = items
      .filter((item) => item.kind === 'note' && !item.deletedAt && item.updatedAt >= since)
      .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
    const linkedNotes = notes.filter((note) => tasksOfDoc(open, `item:${note.id}`).length > 0).length;
    const focus = dailyLoad(tasks, daysBetween(thisWeek, addDays(thisWeek, 6)));
    return { due, overdue, week, last, before, notes, linkedNotes, focus };
  }, [tasks, items, day, weekStart]);

  const planned = plannedMinutes(numbers.due);
  const name = user?.name || user?.username || '';
  const lastRate = share(numbers.last.plannedDone, numbers.last.planned);
  const beforeRate = share(numbers.before.plannedDone, numbers.before.planned);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 p-4 pb-16 sm:p-8">
        <header className="flex flex-wrap items-end gap-x-6 gap-y-3 pb-2">
          <div className="min-w-60 flex-1">
            <h1 className="text-[26px] leading-tight font-semibold tracking-tight">
              {greeting()}
              {name && `, ${name}`}
            </h1>
            <p className="text-muted-foreground mt-1.5 text-sm">
              {dateOfDay(day).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}.
              {todoOn &&
                (planned
                  ? ` You have ${durationLabel(planned)} planned out of a ${durationLabel(capacity)} day.`
                  : ' Nothing with an estimate is planned for today yet.')}
            </p>
          </div>
          {todoOn && canEdit && (
            <Button onClick={() => openAddTask({ dueDate: day })}>
              <ICONS.plus strokeWidth={ICON_STROKE} /> Add task
            </Button>
          )}
        </header>

        {todoOn && (
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard
              label="Due today"
              value={numbers.due.length}
              trend={numbers.overdue ? { direction: 'down', label: `${numbers.overdue} overdue` } : undefined}
              note={planned ? `${durationLabel(planned)} estimated` : 'No estimates yet'}
            />
            <StatCard
              label="Next 7 days"
              value={numbers.week.length}
              note={`${durationLabel(plannedMinutes(numbers.week)) || '0 min'} estimated`}
            />
            <StatCard
              label="Done last week"
              value={numbers.last.planned ? `${lastRate}%` : '—'}
              trend={numbers.last.planned && numbers.before.planned ? trend(lastRate, beforeRate, ' pts') : undefined}
              note={
                numbers.last.planned
                  ? `${numbers.last.plannedDone} of ${numbers.last.planned} planned`
                  : 'No tasks were due last week'
              }
            />
            <StatCard
              label="Notes edited"
              value={numbers.notes.length}
              note={`In the last two days${numbers.linkedNotes ? `, ${numbers.linkedNotes} linked to open tasks` : ''}`}
            />
          </div>
        )}

        <div className={cn('grid gap-4', todoOn && 'lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]')}>
          {todoOn && (
            <Panel
              title="Today"
              description="Sorted by priority, then time."
              action={<OpenLink to={todoPath(spaceId!)} label="Open" />}
            >
              <PriorityMeter tasks={numbers.due} capacity={capacity} />
              <div className="-mx-2 mt-2 flex flex-col">
                {numbers.due.slice(0, 6).map((task) => (
                  <TaskRow key={task.id} task={task} day={day} showDay={task.dueDate !== day} />
                ))}
                {numbers.due.length === 0 && (
                  <p className="text-muted-foreground px-2 py-6 text-center text-sm">Nothing due today.</p>
                )}
                {numbers.due.length > 6 && (
                  <Link
                    to={todoPath(spaceId!)}
                    {...linkHandlers(todoPath(spaceId!))}
                    className="text-muted-foreground hover:text-foreground px-2 pt-2 text-[13px]"
                  >
                    {numbers.due.length - 6} more on Today
                  </Link>
                )}
              </div>
            </Panel>
          )}
          <div className="grid min-w-0 content-start gap-4">
            <RecentNotes notes={numbers.notes} tasks={tasks} folders={folders} />
            <ComingUp day={day} tasks={todoOn ? tasks : []} />
          </div>
        </div>

        {todoOn && (
          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title="Focus this week" description="Hours of estimated work: finished each day against planned.">
              <ColumnChart
                label="Hours finished and planned each day this week"
                data={numbers.focus.map((load) => ({
                  key: load.day,
                  label: dateOfDay(load.day).toLocaleDateString(undefined, { weekday: 'short' }),
                  value: load.done / 60,
                  target: load.planned / 60,
                  highlight: load.day === day,
                }))}
                format={(hours) => `${Math.round(hours * 10) / 10}h`}
                valueName="Finished"
                targetName="Planned"
              />
            </Panel>
            <ChangedNotes tasks={tasks} items={items} />
          </div>
        )}
      </div>
    </div>
  );
}

function OpenLink({ to, label }: { to: string; label: string }) {
  return (
    <Link
      to={to}
      {...linkHandlers(to)}
      className="text-muted-foreground hover:text-foreground hover:bg-muted -mt-1 -mr-1.5 flex h-7 items-center gap-1 rounded-md px-2 text-[13px] font-medium"
    >
      {label} <ICONS.forward className="size-3.5" strokeWidth={ICON_STROKE} />
    </Link>
  );
}

// Today's planned time, split by priority, against the working day.
function PriorityMeter({ tasks, capacity }: { tasks: Task[]; capacity: number }) {
  const total = plannedMinutes(tasks);
  const parts = ([1, 2, 3, 4] as const).map((priority) => ({
    priority,
    minutes: plannedMinutes(tasks.filter((task) => task.priority === priority)),
  }));
  const scale = Math.max(total, capacity);
  const colour = { 1: 'bg-p1', 2: 'bg-p2', 3: 'bg-p3', 4: 'bg-p4' } as const;
  return (
    <div>
      <div
        className="bg-muted flex h-1.5 gap-0.5 overflow-hidden rounded-full"
        role="img"
        aria-label={parts
          .filter((part) => part.minutes)
          .map((part) => `P${part.priority}: ${durationLabel(part.minutes)}`)
          .join(', ')}
      >
        {parts.map((part) =>
          part.minutes ? (
            <i
              key={part.priority}
              title={`P${part.priority}: ${durationLabel(part.minutes)}`}
              className={cn('block h-full first:rounded-l-full last:rounded-r-full', colour[part.priority])}
              style={{ width: `${(part.minutes / scale) * 100}%` }}
            />
          ) : null
        )}
      </div>
      <div className="text-muted-foreground mt-1.5 flex text-[12.5px]">
        <span className="flex-1 font-mono tabular-nums">
          {durationLabel(total) || '0 min'} of {durationLabel(capacity)}
        </span>
        <span className={cn('font-mono tabular-nums', total > capacity && 'text-bad')}>
          {total > capacity ? `${durationLabel(total - capacity)} over` : `${durationLabel(capacity - total)} free`}
        </span>
      </div>
    </div>
  );
}

function RecentNotes({
  notes,
  tasks,
  folders,
}: {
  notes: Item[];
  tasks: Task[];
  folders: Record<string, { title: string }>;
}) {
  const todoOn = useFeature('todo');
  return (
    <Panel title="Recent notes" description="Edited in the last two days.">
      {notes.length === 0 ? (
        <p className="text-muted-foreground text-sm">No notes edited lately.</p>
      ) : (
        <ul className="-my-1 flex flex-col">
          {notes.slice(0, 5).map((note) => {
            const open = tasksOfDoc(tasks, `item:${note.id}`).filter(isOpen).length;
            const to = itemPath(note);
            return (
              <li key={note.id} className="border-b last:border-b-0">
                <Link
                  to={to}
                  {...linkHandlers(to)}
                  className="hover:bg-muted/50 -mx-2 flex items-center gap-3 rounded-md px-2 py-2"
                >
                  <span className="bg-note-soft text-note grid size-7 shrink-0 place-items-center rounded-lg">
                    <ICONS.note className="size-[15px]" strokeWidth={ICON_STROKE} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{note.title || 'Untitled'}</span>
                    <span className="text-muted-foreground block truncate text-[12.5px]">
                      {(note.folderId && folders[note.folderId]?.title) || 'Inbox'}, {timeAgo(note.updatedAt)}
                    </span>
                  </span>
                  {todoOn && open > 0 && (
                    <Pill tone="task" size="sm" icon={ICONS.todo}>
                      {open === 1 ? '1 task' : `${open} tasks`}
                    </Pill>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

// The next two weeks: sessions from Notes, and the important tasks with a day.
function ComingUp({ day, tasks }: { day: string; tasks: Task[] }) {
  const sessions = useStore(
    useShallow((state) =>
      Object.values(state.folders).filter(
        (folder) =>
          !folder.deletedAt && folder.sessionDate && folder.sessionDate >= day && folder.sessionDate <= addDays(day, 14)
      )
    )
  );
  const spaceId = useStore((state) => state.spaceId);
  const rows = [
    ...sessions.map((folder) => ({
      id: folder.id,
      day: folder.sessionDate!,
      title: folder.title,
      kind: 'session' as const,
      to: `/s/${folder.spaceId}/f/${folder.id}`,
    })),
    ...tasks
      .filter(
        (task) =>
          isOpen(task) && task.dueDate && task.dueDate > day && task.dueDate <= addDays(day, 14) && task.priority <= 2
      )
      .map((task) => ({
        id: task.id,
        day: task.dueDate!,
        title: task.title,
        kind: task.priority === 1 ? ('deadline' as const) : ('task' as const),
        to: `/s/${spaceId}/todo/t/${task.id}`,
      })),
  ]
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
    .slice(0, 6);
  return (
    <Panel title="Coming up" description="Sessions and important tasks in the next two weeks.">
      {rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">Nothing coming up.</p>
      ) : (
        <ul className="-my-1 flex flex-col">
          {rows.map((row) => (
            <li key={row.id} className="border-b last:border-b-0">
              <Link
                to={row.to}
                {...linkHandlers(row.to)}
                className="hover:bg-muted/50 -mx-2 flex items-center gap-3 rounded-md px-2 py-2 text-sm"
              >
                <span className="text-muted-foreground w-16 shrink-0 font-mono text-[12.5px] tabular-nums">
                  {dateOfDay(row.day).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })}
                </span>
                <span className="min-w-0 flex-1 truncate">{row.title}</span>
                {row.kind === 'deadline' ? (
                  <Pill tone="bad" size="sm">
                    Deadline
                  </Pill>
                ) : (
                  <TypeBadge kind={row.kind} />
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

// Open tasks whose note changed after the task did: worth a look before starting them.
function ChangedNotes({ tasks, items }: { tasks: Task[]; items: Item[] }) {
  const day = useToday();
  const rows = useMemo(() => {
    const byId = new Map(items.map((item) => [item.id, item]));
    const found: { task: Task; note: Item }[] = [];
    for (const task of tasks) {
      if (!isOpen(task)) continue;
      const targets = [task.source, ...task.links].filter((t): t is string => !!t);
      for (const target of targets) {
        const [kind, id] = docOf(target).split(':');
        const note = kind === 'item' ? byId.get(id) : undefined;
        if (note && !note.deletedAt && note.updatedAt > task.updatedAt) {
          found.push({ task, note });
          break;
        }
      }
    }
    return found.sort((a, b) => (a.note.updatedAt < b.note.updatedAt ? 1 : -1)).slice(0, 4);
  }, [tasks, items]);
  return (
    <Panel title="Changed since the task" description="Open tasks whose linked note was edited after the task.">
      {rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">No linked notes have changed.</p>
      ) : (
        <div className="-mx-2 flex flex-col">
          {rows.map(({ task, note }) => (
            <div key={task.id}>
              <TaskRow task={task} day={day} />
              <p className="text-muted-foreground -mt-1.5 pb-1.5 pl-10 text-[12px]">
                “{note.title || 'Untitled'}” edited {timeAgo(note.updatedAt)}
                {task.dueDate ? `, due ${dayLabel(task.dueDate, day).toLowerCase()}` : ''}
              </p>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}
