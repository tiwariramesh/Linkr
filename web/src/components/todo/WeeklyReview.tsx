import { Check } from 'lucide-react';
import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { useShallow } from 'zustand/react/shallow';
import { TaskCheck } from '@/components/todo/TaskParts';
import { TodoHeader, TodoShell, useToday } from '@/components/todo/TodoShell';
import { Pill } from '@/components/ui/badges';
import { Button } from '@/components/ui/button';
import { Panel, StatCard } from '@/components/ui/stat-card';
import { useTodoPrefs } from '@/lib/features';
import { ICONS, ICON_STROKE } from '@/lib/icons';
import { periodStats, share, weekNumber } from '@/lib/insights';
import { itemPath } from '@/lib/items';
import { navigateTo } from '@/lib/navigation';
import { addDays, dateOfDay, durationLabel } from '@/lib/task-dates';
import { isOpen, loadTone, plannedMinutes, tasksOfDoc, weekStartOf } from '@/lib/tasks';
import type { Task } from '@/lib/types';
import { cn } from '@/lib/utils';
import { markReviewSaved, reviewKey, useReminderState } from '@/store/reminders';
import { useCanEdit, useStore } from '@/store/store';
import { deleteTask, toggleTask, updateTask } from '@/store/tasks';

// The weekly review (2.6): look back at last week, decide what happens to what slipped, check this
// week against the working day, and save the report as a note in Reviews.

const short = (day: string) => dateOfDay(day).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
const weekday = (day: string) => dateOfDay(day).toLocaleDateString(undefined, { weekday: 'long' });

// Which week is being reviewed (?w=<its first day>); by default the one that just ended.
function useReviewWeek(day: string, weekStart: 'mon' | 'sun'): [string, (start: string) => void] {
  const [params, setParams] = useSearchParams();
  const fallback = addDays(weekStartOf(day, weekStart), -7);
  const raw = params.get('w');
  const start = raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? weekStartOf(raw, weekStart) : fallback;
  const set = (next: string) =>
    setParams(
      (current) => {
        const copy = new URLSearchParams(current);
        if (next === fallback) copy.delete('w');
        else copy.set('w', next);
        return copy;
      },
      { replace: true }
    );
  return [start, set];
}

export function WeeklyReview() {
  const day = useToday();
  const canEdit = useCanEdit();
  const { capacity, weekStart, reviewNotes } = useTodoPrefs();
  const [start, setStart] = useReviewWeek(day, weekStart);
  const end = addDays(start, 6);
  const tasks = useStore(useShallow((state) => Object.values(state.tasks)));
  const items = useStore(useShallow((state) => Object.values(state.items)));
  const spaceId = useStore((state) => state.spaceId);
  const savedId = useReminderState((state) => state.reviews[reviewKey(spaceId, start)]);

  const review = useMemo(() => {
    const stats = periodStats(tasks, start, end, day);
    const plannedMinutesInWeek = plannedMinutes(
      tasks.filter((t) => t.dueDate && t.dueDate >= start && t.dueDate <= end)
    );
    // Notes edited during the week that have tasks.
    const notes = items.filter((item) => {
      if (item.kind !== 'note' || item.deletedAt) return false;
      const edited = item.updatedAt.slice(0, 10);
      return edited >= start && edited <= addDays(end, 1) && tasksOfDoc(tasks, `item:${item.id}`).length > 0;
    });
    // The week after the reviewed one, against the working day.
    const next = weekStartOf(addDays(end, 1), weekStart);
    const plan = Array.from({ length: 7 }, (_, i) => {
      const date = addDays(next, i);
      const due = tasks.filter((task) => isOpen(task) && task.dueDate === date);
      return { date, minutes: plannedMinutes(due), tasks: due };
    });
    return { stats, plannedMinutesInWeek, notes, plan };
  }, [tasks, items, start, end, day, weekStart]);

  const { stats, plan } = review;
  const slipped = stats.slipped.filter(isOpen);
  const over = plan.find((d) => d.date >= day && d.minutes > capacity);
  // The lightest day still ahead, for moving work off a heavy one.
  const lightest = plan.filter((d) => d.date >= day && d !== over).sort((a, b) => a.minutes - b.minutes)[0];
  const movable = over?.tasks
    .filter((t) => t.estimate)
    .sort((a, b) => b.priority - a.priority || (b.estimate ?? 0) - (a.estimate ?? 0))[0];

  const steps = [
    { label: 'Look back', done: true },
    { label: 'Slipped tasks', done: slipped.length === 0 },
    { label: 'Plan the week', done: !over },
    { label: 'Save', done: !!savedId },
  ];

  const save = async (open: boolean) => {
    const markdown = reportMarkdown({
      start,
      end,
      stats,
      plannedMinutes: review.plannedMinutesInWeek,
      notes: review.notes.map((n) => n.title || 'Untitled'),
      slipped,
      plan,
      capacity,
    });
    const { saveMarkdownNote, REVIEWS_FOLDER } = await import('@/lib/templates');
    const note = await saveMarkdownNote(REVIEWS_FOLDER, '🎯', `Week ${weekNumber(start)} review`, markdown);
    if (!note) return;
    markReviewSaved(spaceId, start, note.id);
    toast.success(`Saved to ${REVIEWS_FOLDER}`, {
      action: { label: 'Open', onClick: () => navigateTo(itemPath(note)) },
    });
    if (open) navigateTo(itemPath(note));
  };

  const thisWeek = weekStartOf(day, weekStart);
  return (
    <TodoShell wide>
      <ol aria-label="Review steps" className="flex flex-wrap gap-1.5">
        {steps.map((step, i) => (
          <li key={step.label}>
            <Pill tone={step.done ? 'ok' : i === steps.findIndex((s) => !s.done) ? 'brand' : 'muted'}>
              {step.done ? <Check className="size-3" strokeWidth={2.5} /> : <span className="font-mono">{i + 1}</span>}
              {step.label}
            </Pill>
          </li>
        ))}
      </ol>
      <TodoHeader
        icon={<ICONS.review className="text-primary size-5" strokeWidth={ICON_STROKE} />}
        title={`Week ${weekNumber(start)}`}
        sub={`${short(start)} to ${short(end)}`}
      >
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Week before"
            onClick={() => setStart(addDays(start, -7))}
          >
            <ICONS.back strokeWidth={ICON_STROKE} />
          </Button>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Week after"
            disabled={addDays(start, 7) >= thisWeek}
            onClick={() => setStart(addDays(start, 7))}
          >
            <ICONS.forward strokeWidth={ICON_STROKE} />
          </Button>
        </div>
        {canEdit && (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => void save(true)}>
              <ICONS.note strokeWidth={ICON_STROKE} /> {savedId && savedId !== 'done' ? 'Save again' : 'Save as note'}
            </Button>
            {!savedId && (
              <Button
                onClick={() => {
                  // Settings > To-do can keep reviews out of Notes: then finishing just marks it done.
                  if (reviewNotes) void save(false);
                  else {
                    markReviewSaved(spaceId, start, 'done');
                    toast.success('Review finished');
                  }
                }}
              >
                <Check /> Finish review
              </Button>
            )}
          </div>
        )}
      </TodoHeader>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Planned tasks done"
          value={stats.planned ? `${stats.plannedDone} / ${stats.planned}` : '—'}
          trend={
            stats.planned ? { direction: 'flat', label: `${share(stats.plannedDone, stats.planned)}%` } : undefined
          }
          note={slipped.length ? `${slipped.length} slipped` : stats.planned ? 'Nothing slipped' : 'Nothing was due'}
        />
        <StatCard
          label="Time done"
          value={durationLabel(stats.doneMinutes) || '0 min'}
          note={`${durationLabel(review.plannedMinutesInWeek) || '0 min'} was planned`}
        />
        <StatCard
          label="Linked notes updated"
          value={review.notes.length}
          note={
            review.notes.length
              ? review.notes
                  .slice(0, 2)
                  .map((n) => n.title || 'Untitled')
                  .join(', ') + (review.notes.length > 2 ? ` and ${review.notes.length - 2} more` : '')
              : 'No notes with tasks were edited'
          }
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Slipped tasks" description="Due last week and still open. Choose what happens to each one.">
          {slipped.length === 0 ? (
            <p className="text-muted-foreground flex items-center gap-2 text-sm">
              <Check className="text-ok size-4" /> Nothing slipped.
            </p>
          ) : (
            <ul className="-my-1 flex flex-col">
              {slipped.map((task) => (
                <SlippedRow key={task.id} task={task} day={day} canEdit={canEdit} />
              ))}
            </ul>
          )}
        </Panel>
        <Panel
          title={`${weekStartOf(addDays(end, 1), weekStart) === thisWeek ? 'This week' : 'The week after'} against your day`}
          description={`Your working day is ${durationLabel(capacity)}.`}
          footer={
            over && movable && lightest && canEdit ? (
              <>
                <ICONS.alert className="size-3.5 shrink-0" strokeWidth={ICON_STROKE} />
                <span className="min-w-0 flex-1">
                  {weekday(over.date)} is over by {durationLabel(over.minutes - capacity)}. Move “{movable.title}” to{' '}
                  {weekday(lightest.date)}?
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void updateTask(movable.id, { dueDate: lightest.date })}
                >
                  Move it
                </Button>
              </>
            ) : undefined
          }
        >
          <ul className="flex flex-col gap-2.5">
            {plan.map((d) => {
              const tone = loadTone(d.minutes, capacity);
              return (
                <li key={d.date} className={cn('flex items-center gap-3 text-[13px]', d.date < day && 'opacity-50')}>
                  <span className="w-10 shrink-0">
                    {dateOfDay(d.date).toLocaleDateString(undefined, { weekday: 'short' })}
                  </span>
                  <div className="bg-muted h-1.5 flex-1 overflow-hidden rounded-full">
                    <i
                      className={cn(
                        'block h-full rounded-full',
                        tone === 'bad' ? 'bg-bad' : tone === 'warn' ? 'bg-warn' : 'bg-ok'
                      )}
                      style={{ width: `${Math.min(1, d.minutes / capacity) * 100}%` }}
                    />
                  </div>
                  <span
                    className={cn(
                      'w-16 shrink-0 text-right font-mono tabular-nums',
                      tone === 'bad' ? 'text-bad' : 'text-muted-foreground'
                    )}
                  >
                    {durationLabel(d.minutes) || '0 min'}
                  </span>
                </li>
              );
            })}
          </ul>
        </Panel>
      </div>
    </TodoShell>
  );
}

// One slipped task: tick it if it was done after all, or move it on, to someday, or away.
function SlippedRow({ task, day, canEdit }: { task: Task; day: string; canEdit: boolean }) {
  const choices = [
    { label: 'Today', run: () => updateTask(task.id, { dueDate: day }) },
    { label: 'Someday', run: () => updateTask(task.id, { dueDate: null }) },
    { label: 'Delete', run: () => deleteTask(task.id) },
  ];
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b py-2 last:border-b-0">
      <TaskCheck task={task} onToggle={() => void toggleTask(task)} disabled={!canEdit} />
      <span className="min-w-40 flex-1 text-sm">
        {task.title}
        <span className="text-muted-foreground block text-xs">Was due {weekday(task.dueDate!)}</span>
      </span>
      {canEdit && (
        <div
          role="group"
          aria-label={`What happens to “${task.title}”`}
          className="bg-muted flex gap-0.5 rounded-lg p-0.5"
        >
          {choices.map((choice) => (
            <button
              key={choice.label}
              type="button"
              onClick={() => void choice.run()}
              className="text-muted-foreground hover:bg-background hover:text-foreground h-7 rounded-md px-2.5 text-xs font-medium max-sm:h-9"
            >
              {choice.label}
            </button>
          ))}
        </div>
      )}
    </li>
  );
}

function reportMarkdown(input: {
  start: string;
  end: string;
  stats: ReturnType<typeof periodStats>;
  plannedMinutes: number;
  notes: string[];
  slipped: Task[];
  plan: { date: string; minutes: number }[];
  capacity: number;
}) {
  const { stats } = input;
  const lines = [
    `**${short(input.start)} to ${short(input.end)}**`,
    '',
    '## Looking back',
    '',
    `- Planned tasks done: ${stats.plannedDone} of ${stats.planned} (${share(stats.plannedDone, stats.planned)}%)`,
    `- Tasks done in all: ${stats.done}`,
    `- Time done: ${durationLabel(stats.doneMinutes) || '0 min'} (${durationLabel(input.plannedMinutes) || '0 min'} planned)`,
    `- Notes with tasks that changed: ${input.notes.length ? input.notes.join(', ') : 'none'}`,
    '',
    '## Slipped',
    '',
    ...(input.slipped.length ? input.slipped.map((t) => `- ${t.title}`) : ['- Nothing slipped']),
    '',
    '## The week ahead',
    '',
    ...input.plan.map(
      (d) =>
        `- ${dateOfDay(d.date).toLocaleDateString(undefined, { weekday: 'long' })}: ${durationLabel(d.minutes) || '0 min'}${
          d.minutes > input.capacity ? ' (over the working day)' : ''
        }`
    ),
    '',
    '## Reflection',
    '',
    '- What went well?',
    '- What would I change?',
    '',
  ];
  return lines.join('\n');
}
