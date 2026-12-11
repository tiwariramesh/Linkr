import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { useShallow } from 'zustand/react/shallow';
import { ColumnChart } from '@/components/charts/ColumnChart';
import { ListSwatch } from '@/components/todo/TaskParts';
import { TodoHeader, TodoShell, useToday, ViewSwitch } from '@/components/todo/TodoShell';
import { Panel, StatCard } from '@/components/ui/stat-card';
import { useTodoPrefs } from '@/lib/features';
import { ICONS, ICON_STROKE } from '@/lib/icons';
import {
  dailyLoad,
  daysBetween,
  doneDay,
  finishHours,
  matrixBalance,
  minutesByList,
  periodStats,
  rangeDays,
  share,
  trend,
  type Range,
} from '@/lib/insights';
import { dateOfDay, dayOf, durationLabel } from '@/lib/task-dates';
import { docOf, isOpen, QUADRANTS, tasksOfFolder } from '@/lib/tasks';
import { cn } from '@/lib/utils';
import { useStore } from '@/store/store';

// Insights (2.6): how much got done, how much on time, where the time went, and how notes and tasks
// work together. All of it from the tasks' estimates and the days they were finished.

const RANGES: { id: Range; label: string }[] = [
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'quarter', label: 'Quarter' },
];

const hours = (minutes: number) => {
  const h = minutes / 60;
  return h >= 10 ? `${Math.round(h)}h` : `${Math.round(h * 10) / 10}h`;
};

function useRange(): [Range, (range: Range) => void] {
  const [params, setParams] = useSearchParams();
  const raw = params.get('range');
  const range: Range = raw === 'week' || raw === 'quarter' ? raw : 'month';
  const set = (next: Range) =>
    setParams(
      (current) => {
        const copy = new URLSearchParams(current);
        if (next === 'month') copy.delete('range');
        else copy.set('range', next);
        return copy;
      },
      { replace: true }
    );
  return [range, set];
}

const QUADRANT_MARK = { do: 'bg-p1', schedule: 'bg-p3', delegate: 'bg-p2', later: 'bg-p4' } as const;

export function Insights() {
  const day = useToday();
  const [range, setRange] = useRange();
  const { urgentDays } = useTodoPrefs();
  const tasks = useStore(useShallow((state) => Object.values(state.tasks)));
  const lists = useStore((state) => state.taskLists);
  const items = useStore((state) => state.items);
  const folders = useStore((state) => state.folders);

  const data = useMemo(() => {
    const period = rangeDays(range, day);
    const now = periodStats(tasks, period.from, period.to, day);
    const before = periodStats(tasks, period.before.from, period.before.to, day);
    const days = daysBetween(period.from, period.to);
    const load = dailyLoad(tasks, days);
    // A quarter reads better by the week.
    const columns =
      range === 'quarter'
        ? Array.from({ length: Math.ceil(days.length / 7) }, (_, i) => {
            const week = load.slice(i * 7, i * 7 + 7);
            return {
              key: week[0].day,
              label: dateOfDay(week[0].day).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }),
              value: week.reduce((sum, d) => sum + d.done, 0) / 60,
              highlight: week.some((d) => d.day === day),
            };
          })
        : load.map((d) => ({
            key: d.day,
            label:
              range === 'week'
                ? dateOfDay(d.day).toLocaleDateString(undefined, { weekday: 'short' })
                : dateOfDay(d.day).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }),
            value: d.done / 60,
            highlight: d.day === day,
          }));
    const overdue = tasks.filter((task) => isOpen(task) && task.dueDate && task.dueDate < day);
    const doneInPeriod = tasks.filter((task) => {
      const finished = doneDay(task);
      return !!finished && finished >= period.from && finished <= period.to;
    });
    const linked = doneInPeriod.filter((task) => task.source || task.links.length).length;
    const writtenInNotes = tasks.filter((task) => {
      const made = dayOf(new Date(task.createdAt));
      return !!task.source && made >= period.from && made <= period.to;
    }).length;
    const sessions = Object.values(folders).filter(
      (folder) =>
        !folder.deletedAt && folder.sessionDate && folder.sessionDate >= period.from && folder.sessionDate <= period.to
    );
    const sessionsWithTasks = sessions.filter(
      (folder) => tasksOfFolder(tasks, folder.id, (id) => items[id]?.folderId ?? null).length > 0
    ).length;
    const linkCounts = new Map<string, number>();
    for (const task of tasks) {
      for (const target of new Set([task.source, ...task.links].filter((t): t is string => !!t).map(docOf))) {
        linkCounts.set(target, (linkCounts.get(target) ?? 0) + 1);
      }
    }
    const [topTarget] = [...linkCounts.entries()].sort((a, b) => b[1] - a[1]);
    const topTitle = topTarget
      ? (() => {
          const [kind, id] = topTarget[0].split(':');
          return kind === 'item' ? items[id]?.title : folders[id]?.title;
        })()
      : undefined;
    return {
      period,
      now,
      before,
      columns,
      overdue,
      byList: minutesByList(tasks, period.from, period.to),
      matrix: matrixBalance(tasks, period.from, period.to, urgentDays),
      finish: finishHours(tasks, period.from, period.to),
      notes: {
        linked,
        done: doneInPeriod.length,
        writtenInNotes,
        sessions: sessions.length,
        sessionsWithTasks,
        topTitle,
      },
    };
  }, [tasks, items, folders, range, day, urgentDays]);

  const { now, before } = data;
  const onTime = share(now.onTime, now.doneWithDay);
  const onTimeBefore = share(before.onTime, before.doneWithDay);
  const days = data.period.from === data.period.to ? 1 : daysBetween(data.period.from, data.period.to).length;
  const matrixTotal = Object.values(data.matrix).reduce((sum, value) => sum + value, 0);
  const bestHour = data.finish.indexOf(Math.max(...data.finish));
  const listMax = Math.max(1, ...data.byList.map((row) => row.minutes));
  const periodLabel = `${dateOfDay(data.period.from).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} to ${dateOfDay(
    data.period.to
  ).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;

  return (
    <TodoShell wide>
      <TodoHeader
        icon={<ICONS.insights className="text-primary size-5" strokeWidth={ICON_STROKE} />}
        title="Insights"
        sub={`${periodLabel}, all lists.`}
      >
        <ViewSwitch
          label="Period"
          value={range}
          onChange={setRange}
          options={RANGES.map((r) => ({ ...r, icon: null }))}
        />
      </TodoHeader>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Tasks done"
          value={now.done}
          trend={trend(now.done, before.done)}
          note={`Compared with the ${range === 'week' ? 'week' : range === 'month' ? '30 days' : 'quarter'} before`}
        />
        <StatCard
          label="Estimated time done"
          value={hours(now.doneMinutes)}
          note={`About ${durationLabel(Math.round(now.doneMinutes / days)) || '0 min'} a day`}
        />
        <StatCard
          label="Done on time"
          value={now.doneWithDay ? `${onTime}%` : '—'}
          trend={now.doneWithDay && before.doneWithDay ? trend(onTime, onTimeBefore, ' pts') : undefined}
          note={now.doneWithDay ? `${now.onTime} of ${now.doneWithDay} with a day` : 'No dated tasks done yet'}
        />
        <StatCard
          label="Overdue now"
          value={data.overdue.length}
          note={data.overdue.length ? `${now.slipped.length} slipped in this period` : 'Nothing overdue'}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Panel
          title={range === 'quarter' ? 'Hours done per week' : 'Hours done per day'}
          description="Estimated time of finished tasks. The orange column is today."
        >
          <ColumnChart
            label={range === 'quarter' ? 'Hours done per week' : 'Hours done per day'}
            data={data.columns}
            format={(value) => `${Math.round(value * 10) / 10}h`}
            every={range === 'month' ? 5 : 1}
            valueName="Done"
          />
        </Panel>
        <Panel title="Where the time went" description="Estimated time of finished tasks, by list.">
          {data.byList.length === 0 ? (
            <p className="text-muted-foreground text-sm">Nothing with an estimate was finished yet.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {data.byList.slice(0, 6).map((row) => {
                const list = row.listId ? lists[row.listId] : undefined;
                return (
                  <li key={row.listId ?? 'inbox'}>
                    <div className="flex items-center gap-2 text-[13px]">
                      <ListSwatch color={list?.color ?? null} />
                      <span className="min-w-0 flex-1 truncate">{list?.title ?? 'Inbox'}</span>
                      <span className="text-muted-foreground font-mono tabular-nums">{hours(row.minutes)}</span>
                    </div>
                    <div className="bg-muted mt-1.5 h-1.5 overflow-hidden rounded-full">
                      <i
                        className="bg-task block h-full rounded-full"
                        style={{ width: `${(row.minutes / listMax) * 100}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel
          title="Matrix balance"
          description="Share of finished work from each box, judged on the day it was done."
          footer={
            <>
              <ICONS.alert className="size-3.5 shrink-0" strokeWidth={ICON_STROKE} />
              More in Do now than Schedule means plans are being made late.
            </>
          }
        >
          <div className="grid grid-cols-2 gap-2">
            {QUADRANTS.map((quadrant) => (
              <div key={quadrant.id} className="rounded-lg border px-3 py-2.5">
                <div className="text-muted-foreground flex items-center gap-1.5 text-xs">
                  <i className={cn('block size-2.5 rounded-[3px]', QUADRANT_MARK[quadrant.id])} />
                  {quadrant.title}
                </div>
                <div className="mt-1 font-mono text-xl font-semibold tabular-nums">
                  {matrixTotal ? `${share(data.matrix[quadrant.id], matrixTotal)}%` : '—'}
                </div>
              </div>
            ))}
          </div>
        </Panel>
        <Panel title="Notes and tasks" description="How the two modes work together in this period.">
          <dl className="flex flex-col text-sm">
            {[
              [
                'Finished tasks linked to a note',
                data.notes.done ? `${share(data.notes.linked, data.notes.done)}%` : '—',
              ],
              ['Tasks written inside notes', String(data.notes.writtenInNotes)],
              [
                'Sessions with tasks',
                data.notes.sessions ? `${data.notes.sessionsWithTasks} of ${data.notes.sessions}` : 'No sessions',
              ],
              ['Most-linked note', data.notes.topTitle ?? '—'],
            ].map(([label, value]) => (
              <div key={label} className="flex items-center gap-3 border-b py-2.5 last:border-b-0">
                <dt className="min-w-0 flex-1">{label}</dt>
                <dd className="max-w-40 truncate font-mono font-medium tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </Panel>
        <Panel
          title="Best hours"
          description="When tasks get finished."
          footer={
            now.done > 0 ? (
              <>
                <ICONS.clock className="size-3.5 shrink-0" strokeWidth={ICON_STROKE} />
                Most tasks are finished between {bestHour}:00 and {bestHour + 1}:00.
              </>
            ) : undefined
          }
        >
          <ColumnChart
            label="Tasks finished by hour of the day"
            data={data.finish.slice(6, 23).map((count, i) => ({
              key: String(i + 6),
              label: `${i + 6}`,
              value: count,
              highlight: false,
            }))}
            format={(value) => String(Math.round(value))}
            every={3}
            height={130}
            valueName="Tasks"
          />
        </Panel>
      </div>
    </TodoShell>
  );
}
