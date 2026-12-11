import { Link } from 'react-router';
import { TaskLinkChips } from '@/components/todo/TaskLinks';
import { TaskCheck } from '@/components/todo/TaskParts';
import { TaskRow } from '@/components/todo/TaskRow';
import { Panel } from '@/components/ui/stat-card';
import { linkHandlers } from '@/lib/navigation';
import { taskPath } from '@/lib/places';
import { dateOfDay, timeLabel } from '@/lib/task-dates';
import { byDue } from '@/lib/tasks';
import type { Task } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useCanEdit } from '@/store/store';
import { toggleTask } from '@/store/tasks';

// A list as an itinerary (2.8): tasks with a day and a time become stops, one card a day along a
// timeline, carrying the notes, files and links they need. Tasks without a time sit underneath.

export function itineraryOf(tasks: Task[]) {
  const stops = tasks.filter((task) => task.dueDate && task.dueTime).sort(byDue);
  const days = new Map<string, Task[]>();
  for (const stop of stops) days.set(stop.dueDate!, [...(days.get(stop.dueDate!) ?? []), stop]);
  const rest = tasks.filter((task) => !task.dueDate || !task.dueTime).sort(byDue);
  return { days: [...days.entries()], rest, stops: stops.length };
}

const longDay = (day: string) =>
  dateOfDay(day).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

export function itineraryRange(days: [string, Task[]][]) {
  if (!days.length) return null;
  const first = dateOfDay(days[0][0]);
  const last = dateOfDay(days.at(-1)![0]);
  const fmt = (d: Date, year: boolean) =>
    d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', ...(year ? { year: 'numeric' } : {}) });
  return days.length === 1 ? fmt(first, true) : `${fmt(first, false)} to ${fmt(last, true)}`;
}

export function Itinerary({ tasks, day }: { tasks: Task[]; day: string }) {
  const { days, rest } = itineraryOf(tasks);
  return (
    <>
      {days.length === 0 ? (
        <p className="text-muted-foreground rounded-xl border border-dashed px-6 py-10 text-center text-sm">
          No stops yet. Give tasks in this list a day and a time (“14 Apr 9:30 Fushimi Inari”) and they appear here, day
          by day.
        </p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {days.map(([date, stops]) => (
            <Panel
              key={date}
              title={longDay(date)}
              description={`${stops.length === 1 ? '1 stop' : `${stops.length} stops`}${date === day ? ', today' : ''}`}
              className={cn(date === day && 'ring-primary/40 ring-1')}
            >
              <ol className="flex flex-col">
                {stops.map((stop, index) => (
                  <Stop key={stop.id} task={stop} last={index === stops.length - 1} />
                ))}
              </ol>
            </Panel>
          ))}
        </div>
      )}
      {rest.length > 0 && (
        <Panel title="Before and around" description="Tasks in this list without a time.">
          <div className="-mx-2 flex flex-col">
            {rest.map((task) => (
              <TaskRow key={task.id} task={task} day={day} showList={false} />
            ))}
          </div>
        </Panel>
      )}
    </>
  );
}

function Stop({ task, last }: { task: Task; last: boolean }) {
  const canEdit = useCanEdit();
  const to = taskPath(task.spaceId, task.id);
  const done = !!task.doneAt;
  return (
    <li className="grid grid-cols-[3.75rem_14px_minmax(0,1fr)] gap-x-2.5">
      <span className="text-muted-foreground pt-0.5 font-mono text-[12.5px] leading-5 tabular-nums">
        {timeLabel(task.dueTime!)}
      </span>
      {/* The rail: a dot for the stop, a line on to the next. */}
      <span className="flex flex-col items-center" aria-hidden>
        <i
          className={cn(
            'mt-1.5 block size-2.5 shrink-0 rounded-full border-2',
            done ? 'border-ok bg-ok' : 'border-primary bg-card'
          )}
        />
        {!last && <b className="bg-border mt-1 block w-0.5 flex-1" />}
      </span>
      <div className={cn('min-w-0', last ? 'pb-1' : 'pb-4')}>
        <div className="flex items-start gap-2">
          <Link
            to={to}
            {...linkHandlers(to)}
            className={cn(
              'min-w-0 flex-1 text-sm leading-5 font-medium hover:underline hover:underline-offset-2',
              done && 'text-muted-foreground line-through'
            )}
          >
            {task.title}
          </Link>
          <TaskCheck task={task} onToggle={() => void toggleTask(task)} disabled={!canEdit} className="mt-px size-4" />
        </div>
        {(task.links.length > 0 || task.source) && (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <TaskLinkChips task={task} max={3} />
          </div>
        )}
      </div>
    </li>
  );
}
