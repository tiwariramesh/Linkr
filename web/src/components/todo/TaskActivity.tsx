import { useEffect, useState, type ReactNode } from 'react';
import { useLinkInfo } from '@/components/todo/TaskLinks';
import { api } from '@/lib/api';
import { timeAgo } from '@/lib/format';
import { ICONS, ICON_STROKE, type IconName } from '@/lib/icons';
import { dateOfDay, durationLabel, REPEAT_LABEL } from '@/lib/task-dates';
import type { Repeat, Task, TaskEvent } from '@/lib/types';
import { cn } from '@/lib/utils';
import { memberName, useSpaceMembers } from '@/store/members';
import { useStore } from '@/store/store';

// A task's activity (2.7): made, ticked, moved, renamed, steps finished and focus sessions, newest
// first, with who did it. Read from the server when the task changes.

export function TaskActivity({ task }: { task: Task }) {
  const [events, setEvents] = useState<TaskEvent[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    // A moment after the latest change, so a burst of edits asks once.
    const timer = window.setTimeout(() => {
      api
        .get<TaskEvent[]>(`/tasks/${task.id}/events`)
        .then((rows) => live && (setEvents(rows), setFailed(false)))
        .catch(() => live && setFailed(true));
    }, 400);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [task.id, task.updatedAt]);

  return (
    <section aria-label="Activity" className="flex flex-col gap-1.5">
      <h2 className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">Activity</h2>
      {failed && !events ? (
        <p className="text-muted-foreground text-sm">Couldn’t load the activity.</p>
      ) : !events ? (
        <p className="text-muted-foreground text-sm">Loading…</p>
      ) : events.length === 0 ? (
        <p className="text-muted-foreground text-sm">Nothing yet.</p>
      ) : (
        <ol className="flex flex-col">
          {events.slice(0, 30).map((event) => (
            <EventRow key={event.id} event={event} />
          ))}
        </ol>
      )}
    </section>
  );
}

const ICON: Record<TaskEvent['kind'], IconName> = {
  created: 'plus',
  done: 'check',
  reopened: 'todo',
  due: 'today',
  priority: 'flag',
  list: 'allTasks',
  renamed: 'edit',
  repeat: 'repeat',
  step: 'checklist',
  focus: 'clock',
  assigned: 'people',
};

function EventRow({ event }: { event: TaskEvent }) {
  const me = useStore((state) => state.user?.id);
  const Icon = ICONS[ICON[event.kind]];
  const who = event.actorId === me ? 'You' : (event.actorName ?? 'Someone');
  return (
    <li className="flex items-center gap-3 border-b py-2 text-sm last:border-b-0">
      <span
        className={cn(
          'grid size-6 shrink-0 place-items-center rounded-md',
          event.kind === 'done'
            ? 'bg-ok-soft text-ok'
            : event.kind === 'focus'
              ? 'bg-brand-soft text-brand-ink'
              : 'bg-muted text-muted-foreground'
        )}
      >
        <Icon className="size-3.5" strokeWidth={ICON_STROKE} />
      </span>
      <span className="min-w-0 flex-1">
        <EventText event={event} />
      </span>
      <span
        className="text-muted-foreground shrink-0 text-xs whitespace-nowrap"
        title={new Date(event.at).toLocaleString()}
      >
        {who}, {timeAgo(event.at)}
      </span>
    </li>
  );
}

// History keeps real dates ("Thu 10 Dec"), since "tomorrow" stops being true.
const day = (value: unknown) =>
  typeof value === 'string'
    ? dateOfDay(value).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
    : null;

function EventText({ event }: { event: TaskEvent }): ReactNode {
  const d = event.detail;
  switch (event.kind) {
    case 'created':
      return typeof d.source === 'string' ? <FromNote target={d.source} /> : 'Created';
    case 'done':
      return 'Marked done';
    case 'reopened':
      return 'Opened again';
    case 'due': {
      const from = day(d.from);
      const to = day(d.to);
      if (!to) return 'Due date cleared';
      return from ? `Due date moved from ${from} to ${to}` : `Due ${to}`;
    }
    case 'priority':
      return `Priority changed from P${d.from} to P${d.to}`;
    case 'list':
      return <ListChange from={d.from as string | null} to={d.to as string | null} />;
    case 'renamed':
      return `Renamed from “${String(d.from ?? '')}”`;
    case 'repeat':
      return d.to ? `Set to repeat: ${REPEAT_LABEL[d.to as Repeat]?.toLowerCase() ?? d.to}` : 'Stopped repeating';
    case 'step':
      return `Finished the step “${String(d.text ?? '')}”`;
    case 'focus':
      return `Focused for ${durationLabel(Number(d.minutes) || 0)}`;
    case 'assigned':
      return <Assigned to={(d.to as string | null) ?? null} />;
  }
}

function FromNote({ target }: { target: string }) {
  const info = useLinkInfo(target);
  return <>Created in the note “{info.title}”</>;
}

function ListChange({ from, to }: { from: string | null; to: string | null }) {
  const lists = useStore((state) => state.taskLists);
  const name = (id: string | null) => (id ? (lists[id]?.title ?? 'a deleted list') : 'Inbox');
  return (
    <>
      Moved from {name(from)} to {name(to)}
    </>
  );
}

function Assigned({ to }: { to: string | null }) {
  const members = useSpaceMembers();
  const me = useStore((state) => state.user?.id);
  if (!to) return <>No longer given to anyone</>;
  return <>Given to {to === me ? 'you' : memberName(members.find((m) => m.userId === to))}</>;
}
