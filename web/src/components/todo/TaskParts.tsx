import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import { COLORS } from '@/lib/colors';
import { ICONS, ICON_STROKE, type IconName } from '@/lib/icons';
import { dayLabel, durationLabel, timeLabel } from '@/lib/task-dates';
import { PRIORITY_LABEL } from '@/lib/tasks';
import type { Priority, Task, TaskList } from '@/lib/types';
import { cn } from '@/lib/utils';

// The pieces a task is drawn from, shared by rows, the task page and the add box.

// The ring takes the priority's colour, so urgency reads at a glance down a list.
const RING: Record<Priority, string> = {
  1: 'border-red-500 hover:bg-red-500/10',
  2: 'border-orange-500 hover:bg-orange-500/10',
  3: 'border-blue-500 hover:bg-blue-500/10',
  4: 'border-muted-foreground/50 hover:bg-muted',
};
export const PRIORITY_TEXT: Record<Priority, string> = {
  1: 'text-red-600 dark:text-red-400',
  2: 'text-orange-600 dark:text-orange-400',
  3: 'text-blue-600 dark:text-blue-400',
  4: 'text-muted-foreground',
};

export function TaskCheck({
  task,
  onToggle,
  disabled,
  className,
}: {
  task: Pick<Task, 'priority' | 'doneAt' | 'title'>;
  onToggle: () => void;
  disabled?: boolean;
  className?: string;
}) {
  const done = !!task.doneAt;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={done ? `Mark “${task.title}” as not done` : `Mark “${task.title}” as done`}
      disabled={disabled}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onToggle();
      }}
      className={cn(
        'group/check flex size-[18px] shrink-0 items-center justify-center rounded-full border-[1.8px] transition-colors duration-(--duration-fast) disabled:cursor-default max-md:size-5',
        done
          ? 'border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-500'
          : RING[task.priority],
        className
      )}
    >
      <Check
        className={cn(
          'size-3 transition-opacity duration-(--duration-fast)',
          done ? 'opacity-100' : 'opacity-0 group-hover/check:opacity-40'
        )}
        strokeWidth={3}
      />
    </button>
  );
}

// One icon and its label: metadata is a row of these, never separated by dots.
export function Meta({
  icon,
  tone,
  children,
  title,
}: {
  icon?: IconName;
  tone?: 'late' | 'today' | 'soon';
  children: ReactNode;
  title?: string;
}) {
  const Icon = icon ? ICONS[icon] : null;
  return (
    <span
      title={title}
      className={cn(
        'inline-flex h-5 items-center gap-1 leading-none whitespace-nowrap',
        tone === 'late' && 'text-red-600 dark:text-red-400',
        tone === 'today' && 'text-primary',
        tone === 'soon' && 'text-blue-600 dark:text-blue-400'
      )}
    >
      {Icon && <Icon className="size-3.5 shrink-0" strokeWidth={ICON_STROKE} />}
      {children}
    </span>
  );
}

export function dueTone(task: Task, day: string, late: boolean): 'late' | 'today' | 'soon' | undefined {
  if (late) return 'late';
  if (task.dueDate === day) return 'today';
  return undefined;
}

export function DueMeta({
  task,
  day,
  late,
  showDay = true,
}: {
  task: Task;
  day: string;
  late: boolean;
  showDay?: boolean;
}) {
  if (!task.dueDate) return null;
  const label = [
    showDay || task.dueDate !== day ? dayLabel(task.dueDate, day) : '',
    task.dueTime ? timeLabel(task.dueTime) : '',
  ]
    .filter(Boolean)
    .join(', ');
  if (!label) return null;
  return (
    <Meta icon="today" tone={dueTone(task, day, late)}>
      {label}
    </Meta>
  );
}

export function EstimateMeta({ minutes }: { minutes: number | null }) {
  return minutes ? <Meta icon="clock">{durationLabel(minutes)}</Meta> : null;
}

export function ListMeta({ list }: { list: TaskList | undefined }) {
  if (!list) return null;
  return (
    <span className="text-muted-foreground inline-flex h-5 min-w-0 items-center gap-1.5 leading-none">
      <ListSwatch color={list.color} />
      <span className="truncate">{list.title}</span>
    </span>
  );
}

export function ListSwatch({ color, className }: { color: TaskList['color']; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn('size-2.5 shrink-0 rounded-[3px]', color ? COLORS[color].dot : 'bg-muted-foreground/40', className)}
    />
  );
}

export function PriorityMeta({ priority }: { priority: Priority }) {
  if (priority === 4) return null;
  return (
    <span className={cn('inline-flex h-5 items-center gap-1 leading-none', PRIORITY_TEXT[priority])}>
      <ICONS.flag className="size-3.5" strokeWidth={ICON_STROKE} />P{priority} {PRIORITY_LABEL[priority]}
    </span>
  );
}

// Planned time against the working day: green with room to spare, amber near it, red over it.
export function LoadMeter({ planned, capacity }: { planned: number; capacity: number }) {
  const share = capacity ? planned / capacity : 0;
  const tone = share > 1 ? 'bad' : share >= 0.85 ? 'warn' : 'ok';
  return (
    <div className="flex min-w-48 flex-col gap-1.5" title="Estimated time of today's open tasks">
      <div className="flex items-baseline justify-between gap-3 text-xs">
        <span className="text-muted-foreground">Planned today</span>
        <span
          className={cn(
            'font-mono tabular-nums',
            tone === 'bad' && 'text-red-600 dark:text-red-400',
            tone === 'warn' && 'text-amber-600 dark:text-amber-400'
          )}
        >
          {durationLabel(planned || 0).replace(/^0 min$/, '0m')} of {durationLabel(capacity)}
        </span>
      </div>
      <div className="bg-muted h-1.5 overflow-hidden rounded-full" role="presentation">
        <div
          className={cn(
            'h-full rounded-full transition-[width] duration-(--duration-slow) ease-(--ease-out-soft)',
            tone === 'bad' ? 'bg-red-500' : tone === 'warn' ? 'bg-amber-500' : 'bg-emerald-500'
          )}
          style={{ width: `${Math.min(100, share * 100)}%` }}
        />
      </div>
    </div>
  );
}
