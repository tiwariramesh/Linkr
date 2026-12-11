import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useShallow } from 'zustand/react/shallow';
import { AddTask } from '@/components/todo/AddTask';
import { TaskCard, TaskDragArea, TaskDrop } from '@/components/todo/TaskCards';
import { LoadBadge } from '@/components/todo/TodoShell';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useTodoPrefs } from '@/lib/features';
import { ICONS, ICON_STROKE } from '@/lib/icons';
import { linkHandlers } from '@/lib/navigation';
import { dateOfDay, durationLabel } from '@/lib/task-dates';
import { byDue, isOpen, loadTone, monthOf, monthWeeks, plannedMinutes, shiftMonth, weekdayNames } from '@/lib/tasks';
import type { Folder, Task } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useCanEdit, useStore } from '@/store/store';
import { updateTask } from '@/store/tasks';

// A month of tasks, with the dated sessions from Notes beside them. A day over the working day gets
// a red badge instead of hiding what doesn't fit; drag a task to another day to move it.

const SHOWN = 3;

export function useCalendarMonth(day: string): [string, (month: string) => void] {
  const [params, setParams] = useSearchParams();
  const raw = params.get('m');
  const month = raw && /^\d{4}-\d{2}$/.test(raw) ? raw : monthOf(day);
  const set = (next: string) =>
    setParams(
      (current) => {
        const copy = new URLSearchParams(current);
        if (next === monthOf(day)) copy.delete('m');
        else copy.set('m', next);
        return copy;
      },
      { replace: true }
    );
  return [month, set];
}

export function monthTitle(month: string) {
  return dateOfDay(`${month}-01`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

export function MonthButtons({ month, day, onMonth }: { month: string; day: string; onMonth: (m: string) => void }) {
  return (
    <div className="flex items-center gap-1">
      <Button
        variant="outline"
        size="icon-sm"
        onClick={() => onMonth(shiftMonth(month, -1))}
        aria-label="Previous month"
      >
        <ICONS.back strokeWidth={ICON_STROKE} />
      </Button>
      <Button variant="outline" size="sm" onClick={() => onMonth(monthOf(day))} disabled={month === monthOf(day)}>
        Today
      </Button>
      <Button variant="outline" size="icon-sm" onClick={() => onMonth(shiftMonth(month, 1))} aria-label="Next month">
        <ICONS.forward strokeWidth={ICON_STROKE} />
      </Button>
    </div>
  );
}

export function TaskCalendar({ day, month }: { day: string; month: string }) {
  const { capacity, weekStart } = useTodoPrefs();
  const weeks = useMemo(() => monthWeeks(month, weekStart), [month, weekStart]);
  const first = weeks[0][0];
  const last = weeks.at(-1)!.at(-1)!;
  const tasks = useStore(
    useShallow((state) =>
      Object.values(state.tasks).filter((task) => task.dueDate && task.dueDate >= first && task.dueDate <= last)
    )
  );
  const sessions = useStore(
    useShallow((state) =>
      Object.values(state.folders).filter(
        (folder) => folder.sessionDate && !folder.deletedAt && folder.sessionDate >= first && folder.sessionDate <= last
      )
    )
  );
  const byDay = useMemo(() => {
    const map = new Map<string, { tasks: Task[]; sessions: Folder[] }>();
    const at = (d: string) => map.get(d) ?? (map.set(d, { tasks: [], sessions: [] }), map.get(d)!);
    for (const task of tasks) at(task.dueDate!).tasks.push(task);
    for (const folder of sessions) at(folder.sessionDate!).sessions.push(folder);
    // Open first, soonest time first; done at the end.
    for (const entry of map.values())
      entry.tasks.sort((a, b) => (isOpen(a) === isOpen(b) ? byDue(a, b) : isOpen(a) ? -1 : 1));
    return map;
  }, [tasks, sessions]);

  const onDrop = (task: Task, target: string) => {
    if (target !== task.dueDate) void updateTask(task.id, { dueDate: target });
  };

  return (
    <>
      <div className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <span className="flex items-center gap-1.5">
          <i className="size-2.5 rounded-[3px] bg-blue-500/70" /> Task
        </span>
        <span className="flex items-center gap-1.5">
          <i className="bg-primary size-2.5 rounded-[3px]" /> Session from Notes
        </span>
        <span className="flex items-center gap-1.5">
          <i className="size-2.5 rounded-[3px] bg-red-500" /> Over your {durationLabel(capacity)} day
        </span>
      </div>
      <TaskDragArea onDrop={onDrop}>
        <div className="-mx-4 overflow-x-auto px-4 sm:-mx-8 sm:px-8">
          <div role="grid" aria-label={monthTitle(month)} className="min-w-[760px] overflow-hidden rounded-xl border">
            <div role="row" className="bg-sidebar grid grid-cols-7 border-b">
              {weekdayNames(weekStart).map((name) => (
                <div role="columnheader" key={name} className="text-muted-foreground px-2.5 py-2 text-xs font-medium">
                  {name}
                </div>
              ))}
            </div>
            {weeks.map((week) => (
              <div role="row" key={week[0]} className="grid grid-cols-7 border-b last:border-b-0">
                {week.map((date) => (
                  <Day
                    key={date}
                    date={date}
                    day={day}
                    inMonth={monthOf(date) === month}
                    entry={byDay.get(date)}
                    capacity={capacity}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
      </TaskDragArea>
    </>
  );
}

function Day({
  date,
  day,
  inMonth,
  entry,
  capacity,
}: {
  date: string;
  day: string;
  inMonth: boolean;
  entry: { tasks: Task[]; sessions: Folder[] } | undefined;
  capacity: number;
}) {
  const canEdit = useCanEdit();
  const [open, setOpen] = useState(false);
  const tasks = entry?.tasks ?? [];
  const sessions = entry?.sessions ?? [];
  const planned = plannedMinutes(tasks.filter(isOpen));
  const over = loadTone(planned, capacity) === 'bad';
  const room = Math.max(0, SHOWN - sessions.length);
  const hidden = tasks.length - room;
  const label = dateOfDay(date).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <TaskDrop
      id={date}
      className={(isOver) =>
        cn(
          'group/day min-h-[116px] min-w-0 border-r p-1.5 transition-colors duration-(--duration-fast) last:border-r-0',
          !inMonth && 'bg-sidebar/70',
          isOver && 'bg-primary/10'
        )
      }
    >
      <div role="gridcell" aria-label={label} className="flex h-full flex-col">
        <div className="mb-1 flex h-6 items-center justify-between gap-1">
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label={`${label}: ${tasks.length === 1 ? '1 task' : `${tasks.length} tasks`}`}
                className={cn(
                  'hover:bg-muted flex size-6 items-center justify-center rounded-full text-xs tabular-nums',
                  inMonth ? 'text-foreground' : 'text-muted-foreground',
                  date === day && 'bg-primary text-primary-foreground hover:bg-primary font-semibold'
                )}
              >
                {Number(date.slice(8))}
              </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-80 p-3">
              <p className="mb-2 text-sm font-semibold">{label}</p>
              <div className="flex max-h-72 flex-col gap-1.5 overflow-y-auto">
                {sessions.map((folder) => (
                  <SessionChip key={folder.id} folder={folder} />
                ))}
                {tasks.map((task) => (
                  <TaskCard key={task.id} task={task} />
                ))}
                {tasks.length + sessions.length === 0 && (
                  <p className="text-muted-foreground text-xs">Nothing on this day.</p>
                )}
              </div>
              {canEdit && (
                <div className="mt-2">
                  <AddTask compact autoFocus defaults={{ dueDate: date }} onClose={() => setOpen(false)} />
                </div>
              )}
            </PopoverContent>
          </Popover>
          {over && (
            <LoadBadge tone="bad" title={`${durationLabel(planned)} planned, over a ${durationLabel(capacity)} day`}>
              Over
            </LoadBadge>
          )}
          {!over && canEdit && (
            <button
              type="button"
              onClick={() => setOpen(true)}
              aria-label={`Add a task on ${label}`}
              className="text-muted-foreground hover:bg-muted hover:text-foreground flex size-6 items-center justify-center rounded-md opacity-0 group-hover/day:opacity-100 focus-visible:opacity-100"
            >
              <ICONS.plus className="size-3.5" strokeWidth={ICON_STROKE} />
            </button>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-[3px]">
          {sessions.map((folder) => (
            <SessionChip key={folder.id} folder={folder} />
          ))}
          {tasks.slice(0, room).map((task) => (
            <TaskCard key={task.id} task={task} show="chip" />
          ))}
          {hidden > 0 && (
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="text-muted-foreground hover:text-foreground px-1 text-left text-[11.5px]"
            >
              {hidden} more
            </button>
          )}
        </div>
      </div>
    </TaskDrop>
  );
}

function SessionChip({ folder }: { folder: Folder }) {
  const to = `/s/${folder.spaceId}/f/${folder.id}`;
  return (
    <Link
      to={to}
      {...linkHandlers(to)}
      title={`Session: ${folder.title}`}
      className="bg-primary/10 text-primary hover:bg-primary/15 flex h-[22px] items-center gap-1 truncate rounded-[5px] px-1.5 text-[11.5px] leading-none font-medium"
    >
      <ICONS.today className="size-3 shrink-0" strokeWidth={ICON_STROKE} />
      <span className="truncate">{folder.title}</span>
    </Link>
  );
}
