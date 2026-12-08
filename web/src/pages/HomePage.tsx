import { FileText, Plus } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { useParams } from 'react-router';
import { openAddTask } from '@/store/addTask';
import { LoadBadge, TaskRow } from '@/components/todo/parts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useTodoPrefs } from '@/lib/features';
import { ICONS, ICON_STROKE } from '@/lib/icons';
import { itemPath } from '@/lib/items';
import { linkHandlers, navigateTo } from '@/lib/navigation';
import { todoPath } from '@/lib/places';
import { addDays, byUrgency, dayKey, dueLabel, formatDuration, fromKey, sumMinutes } from '@/lib/tasks';
import type { Task } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useCanEdit, useStore } from '@/store/store';

// Home: what's on today, what changed in your notes, and what's coming up. Shared by both modes.

function Card({
  title,
  desc,
  action,
  children,
  className,
}: {
  title: string;
  desc?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('bg-card min-w-0 rounded-xl border', className)}>
      <header className="flex items-start gap-3 px-4 pt-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>
          {desc && <p className="text-muted-foreground mt-0.5 text-[13px]">{desc}</p>}
        </div>
        {action}
      </header>
      <div className="px-4 pt-3 pb-4">{children}</div>
    </section>
  );
}

function Stat({
  label,
  value,
  note,
  tone,
}: {
  label: string;
  value: string | number;
  note: string;
  tone?: 'danger' | 'good';
}) {
  return (
    <div className="bg-card rounded-xl border p-4">
      <p className="text-muted-foreground text-[13px]">{label}</p>
      <p className="mt-1.5 font-mono text-[26px] leading-none font-semibold tracking-tight tabular-nums">{value}</p>
      <p
        className={cn(
          'mt-2 text-[12.5px]',
          tone === 'danger'
            ? 'text-red-600 dark:text-red-400'
            : tone === 'good'
              ? 'text-emerald-700 dark:text-emerald-400'
              : 'text-muted-foreground'
        )}
      >
        {note}
      </p>
    </div>
  );
}

// Minutes of estimated work finished on each day of this week (Monday first), against what was due.
function WeekChart({ tasks }: { tasks: Task[] }) {
  const monday = addDays(new Date(), -((new Date().getDay() + 6) % 7));
  const days = Array.from({ length: 7 }, (_, i) => dayKey(addDays(monday, i)));
  const done = days.map((key) => sumMinutes(tasks.filter((t) => t.doneAt && dayKey(new Date(t.doneAt)) === key)));
  const planned = days.map((key) => sumMinutes(tasks.filter((t) => t.dueDate === key)));
  const max = Math.max(60, ...done, ...planned);
  const top = Math.ceil(max / 60) * 60;
  const W = 340;
  const H = 110;
  const band = W / 7;
  const today = dayKey(new Date());
  return (
    <figure className="m-0">
      <svg
        viewBox={`-30 -8 ${W + 34} ${H + 30}`}
        className="w-full"
        role="img"
        aria-label="Estimated time finished each day this week"
      >
        {[0, top / 2, top].map((v) => (
          <g key={v}>
            <line x1={0} x2={W} y1={H - (v / top) * H} y2={H - (v / top) * H} className="stroke-border" />
            <text x={-6} y={H - (v / top) * H + 3} textAnchor="end" fontSize={10} className="fill-muted-foreground">
              {v ? formatDuration(v).replace(' min', 'm') : '0'}
            </text>
          </g>
        ))}
        {days.map((key, i) => {
          const x = i * band + band * 0.22;
          const w = band * 0.56;
          return (
            <g key={key}>
              {planned[i] > 0 && (
                <rect
                  x={x}
                  y={H - (planned[i] / top) * H}
                  width={w}
                  height={(planned[i] / top) * H}
                  rx={4}
                  className="fill-muted"
                />
              )}
              {done[i] > 0 && (
                <rect
                  x={x}
                  y={H - (done[i] / top) * H}
                  width={w}
                  height={(done[i] / top) * H}
                  rx={4}
                  className={key === today ? 'fill-primary' : 'fill-blue-600 dark:fill-blue-400'}
                />
              )}
              <text
                x={x + w / 2}
                y={H + 16}
                textAnchor="middle"
                fontSize={10}
                className={key === today ? 'fill-foreground font-semibold' : 'fill-muted-foreground'}
              >
                {fromKey(key).toLocaleDateString(undefined, { weekday: 'short' })}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption className="text-muted-foreground mt-1 flex gap-4 text-xs">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px] bg-blue-600 dark:bg-blue-400" /> Done
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="bg-muted size-2.5 rounded-[3px]" /> Due
        </span>
      </figcaption>
    </figure>
  );
}

export function HomePage() {
  const { spaceId = '' } = useParams();
  const ready = useStore((state) => !state.loading && state.spaceId === spaceId);
  const user = useStore((state) => state.user);
  const taskMap = useStore((state) => state.tasks);
  const items = useStore((state) => state.items);
  const folders = useStore((state) => state.folders);
  const canEdit = useCanEdit();
  const { dayMinutes } = useTodoPrefs();

  const data = useMemo(() => {
    const now = new Date();
    const today = dayKey(now);
    const week = dayKey(addDays(now, 7));
    const tasks = Object.values(taskMap);
    const open = tasks.filter((t) => !t.doneAt);
    const due = open.filter((t) => t.dueDate && t.dueDate <= today).sort(byUrgency);
    const overdue = due.filter((t) => t.dueDate! < today);
    const next7 = open.filter((t) => t.dueDate && t.dueDate > today && t.dueDate <= week);
    const monday = dayKey(addDays(now, -((now.getDay() + 6) % 7)));
    const doneWeek = tasks.filter((t) => t.doneAt && dayKey(new Date(t.doneAt)) >= monday);
    const since = new Date(now.getTime() - 2 * 86_400_000).toISOString();
    const notes = Object.values(items)
      .filter((i) => !i.deletedAt && i.kind === 'note' && i.updatedAt >= since)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 5);
    const taskCount = (id: string) =>
      open.filter((t) => t.source?.id === id || t.links.some((l) => l.id === id)).length;
    const coming = [
      ...Object.values(folders)
        .filter((f) => !f.deletedAt && f.sessionDate && f.sessionDate >= today && f.sessionDate <= week)
        .map((f) => ({
          key: `f${f.id}`,
          date: f.sessionDate!,
          title: f.title,
          kind: 'Session' as const,
          go: `/s/${f.spaceId}/f/${f.id}`,
        })),
      ...next7.map((t) => ({
        key: `t${t.id}`,
        date: t.dueDate!,
        title: t.title,
        kind: 'Task' as const,
        go: `/s/${t.spaceId}/todo/t/${t.id}`,
      })),
    ]
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 6);
    return { due, overdue, next7, doneWeek, notes, taskCount, coming, tasks };
  }, [taskMap, items, folders]);

  if (!ready)
    return (
      <div className="mx-auto w-full max-w-6xl space-y-4 p-8">
        <Skeleton className="h-9 w-72" />
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
        <Skeleton className="h-80" />
      </div>
    );

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const planned = sumMinutes(data.due);
  const free = dayMinutes - planned;

  return (
    <div data-tab-scroll className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-6xl px-4 pt-7 pb-24 sm:px-8">
        <header className="flex flex-wrap items-end gap-4">
          <div className="min-w-0 flex-1">
            <h1 className="text-[26px] leading-tight font-semibold tracking-tight">
              {greeting}
              {user?.username ? `, ${user.username}` : ''}
            </h1>
            <p className="text-muted-foreground mt-1 text-sm">
              {new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}.{' '}
              {data.due.length
                ? `${formatDuration(planned) || 'No time'} planned of your ${formatDuration(dayMinutes)} day${free > 0 ? `, ${formatDuration(free)} free` : ''}.`
                : 'Nothing is due today.'}
            </p>
          </div>
          {canEdit && (
            <Button size="sm" onClick={() => openAddTask({ dueDate: dayKey(new Date()) })}>
              <Plus /> Add task
            </Button>
          )}
        </header>

        <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Stat
            label="Due today"
            value={data.due.length}
            note={
              data.overdue.length
                ? `${data.overdue.length} overdue`
                : planned
                  ? `${formatDuration(planned)} estimated`
                  : 'Nothing overdue'
            }
            tone={data.overdue.length ? 'danger' : undefined}
          />
          <Stat
            label="Next 7 days"
            value={data.next7.length}
            note={`${formatDuration(sumMinutes(data.next7)) || 'No'} estimated`}
          />
          <Stat
            label="Done this week"
            value={data.doneWeek.length}
            note={`${formatDuration(sumMinutes(data.doneWeek)) || 'No time'} of estimated work`}
            tone={data.doneWeek.length ? 'good' : undefined}
          />
          <Stat label="Notes edited" value={data.notes.length} note="In the last two days" />
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          <Card
            title="Today"
            desc="Most urgent first."
            action={
              <div className="flex items-center gap-2">
                <LoadBadge minutes={planned} capacity={dayMinutes} />
                <Button variant="ghost" size="sm" onClick={() => navigateTo(todoPath(spaceId))}>
                  Open
                </Button>
              </div>
            }
          >
            {data.due.length ? (
              <div role="list">
                {data.due.slice(0, 6).map((task) => (
                  <TaskRow key={task.id} task={task} />
                ))}
                {data.due.length > 6 && (
                  <button
                    type="button"
                    className="text-muted-foreground hover:text-foreground mt-2 text-sm"
                    onClick={() => navigateTo(todoPath(spaceId))}
                  >
                    {data.due.length - 6} more in Today
                  </button>
                )}
              </div>
            ) : (
              <p className="text-muted-foreground rounded-lg border border-dashed px-4 py-6 text-center text-sm">
                Nothing due today. Add a task, or pick one from your lists.
              </p>
            )}
          </Card>
          <div className="grid gap-4">
            <Card
              title="Recent notes"
              desc="Edited in the last two days."
              action={
                <Button variant="ghost" size="sm" onClick={() => navigateTo(`/s/${spaceId}`)}>
                  Notes
                </Button>
              }
            >
              {data.notes.length ? (
                <ul className="divide-y">
                  {data.notes.map((note) => {
                    const count = data.taskCount(note.id);
                    const folder = note.folderId ? folders[note.folderId] : undefined;
                    return (
                      <li key={note.id}>
                        <a
                          href={itemPath(note)}
                          {...linkHandlers(itemPath(note))}
                          className="hover:bg-muted/50 -mx-2 flex items-center gap-3 rounded-md px-2 py-2"
                        >
                          <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-violet-50 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300">
                            <FileText className="size-3.5" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{note.title || 'Untitled'}</span>
                            <span className="text-muted-foreground block truncate text-xs">
                              {folder?.title ?? 'Inbox'}
                            </span>
                          </span>
                          {count > 0 && (
                            <Badge variant="secondary" className="h-5 gap-1 px-1.5 text-[11px]">
                              <ICONS.task className="size-3" strokeWidth={ICON_STROKE} />
                              {count}
                            </Badge>
                          )}
                        </a>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-muted-foreground text-sm">No notes edited lately.</p>
              )}
            </Card>
            <Card title="Coming up" desc="Sessions and tasks in the next 7 days.">
              {data.coming.length ? (
                <ul className="divide-y">
                  {data.coming.map((row) => (
                    <li key={row.key}>
                      <a
                        href={row.go}
                        {...linkHandlers(row.go)}
                        className="hover:bg-muted/50 -mx-2 flex items-center gap-3 rounded-md px-2 py-2 text-sm"
                      >
                        <span className="text-muted-foreground w-20 shrink-0 text-xs">
                          {dueLabel({ dueDate: row.date, dueTime: null })}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{row.title}</span>
                        <Badge
                          variant="secondary"
                          className={cn(
                            'h-5 px-1.5 text-[11px]',
                            row.kind === 'Session' && 'bg-primary/10 text-primary border-transparent'
                          )}
                        >
                          {row.kind}
                        </Badge>
                      </a>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground text-sm">Nothing planned for the next week.</p>
              )}
            </Card>
          </div>
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Card title="This week" desc="Estimated time finished each day, against what was due.">
            <WeekChart tasks={data.tasks} />
          </Card>
          <Card title="Linked to notes" desc="Open tasks that point at a note, folder, file or link.">
            {(() => {
              const linked = data.tasks
                .filter((t) => !t.doneAt && (t.source || t.links.length))
                .sort(byUrgency)
                .slice(0, 4);
              return linked.length ? (
                <div role="list">
                  {linked.map((task) => (
                    <TaskRow key={task.id} task={task} />
                  ))}
                </div>
              ) : (
                <p className="text-muted-foreground text-sm">
                  Type /task in a note, or use “Link from Notes” when adding a task, to connect the two.
                </p>
              );
            })()}
          </Card>
        </div>
      </div>
    </div>
  );
}
