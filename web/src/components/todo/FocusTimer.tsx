import { Pause, Play, Square } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { ICONS, ICON_STROKE } from '@/lib/icons';
import { linkHandlers } from '@/lib/navigation';
import { taskPath } from '@/lib/places';
import { durationLabel } from '@/lib/task-dates';
import type { Task } from '@/lib/types';
import { cn } from '@/lib/utils';
import { finishFocus, focusLeft, pauseFocus, resumeFocus, startFocus, stopFocus, useFocus } from '@/store/focus';
import { useStore } from '@/store/store';

// The focus timer's faces: a card on the task page, and a chip in the status bar while it runs.

const LENGTHS = [15, 25, 50];

const clock = (ms: number) => {
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

// Re-renders every second while a block is running.
function useTicking(running: boolean) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setTick((n) => n + 1), 1000);
    return () => window.clearInterval(timer);
  }, [running]);
}

export function FocusCard({ task, canEdit }: { task: Task; canEdit: boolean }) {
  const focus = useFocus((state) => state.focus);
  const [length, setLength] = useState(25);
  const mine = focus?.taskId === task.id ? focus : null;
  useTicking(!!mine?.endsAt);
  const left = mine ? focusLeft(mine) : length * 60_000;
  const share = mine ? 1 - left / (mine.minutes * 60_000) : 0;

  return (
    <section aria-label="Focus" className="bg-card flex flex-col gap-3 rounded-xl border p-4 shadow-xs">
      <div>
        <h2 className="text-sm font-semibold">Focus</h2>
        <p className="text-muted-foreground mt-0.5 text-xs">
          A block of focus, logged against the estimate.
          {task.spent > 0 &&
            ` ${durationLabel(task.spent)} so far${task.estimate ? ` of ${durationLabel(task.estimate)}` : ''}.`}
        </p>
      </div>
      <div className="flex items-center gap-3">
        <span
          className="font-mono text-[26px] leading-none font-semibold tabular-nums"
          role="timer"
          aria-live="off"
          aria-label={`${Math.ceil(left / 60_000)} minutes left`}
        >
          {clock(left)}
        </span>
        <span className="flex-1" />
        {mine ? (
          <>
            <Button
              variant="outline"
              size="icon-sm"
              onClick={mine.endsAt ? pauseFocus : resumeFocus}
              aria-label={mine.endsAt ? 'Pause' : 'Resume'}
            >
              {mine.endsAt ? <Pause /> : <Play />}
            </Button>
            <Button
              variant="outline"
              size="icon-sm"
              onClick={() => void stopFocus()}
              aria-label="Stop and log the time"
            >
              <Square />
            </Button>
          </>
        ) : (
          <Button
            size="sm"
            disabled={!canEdit || !!task.doneAt}
            onClick={() => {
              if (focus && focus.taskId !== task.id) void stopFocus();
              startFocus(task, length);
            }}
          >
            <Play /> Start
          </Button>
        )}
      </div>
      {mine ? (
        <div className="bg-muted h-1 overflow-hidden rounded-full" aria-hidden>
          <i className="bg-primary block h-full rounded-full" style={{ width: `${share * 100}%` }} />
        </div>
      ) : (
        <div role="radiogroup" aria-label="Length" className="bg-muted flex gap-0.5 self-start rounded-lg p-0.5">
          {LENGTHS.map((minutes) => (
            <button
              key={minutes}
              type="button"
              role="radio"
              aria-checked={length === minutes}
              onClick={() => setLength(minutes)}
              className={cn(
                'text-muted-foreground hover:text-foreground h-6 rounded-md px-2 text-xs font-medium',
                length === minutes && 'bg-background text-foreground ring-border shadow-xs ring-1'
              )}
            >
              {minutes} min
            </button>
          ))}
        </div>
      )}
      {focus && !mine && (
        <p className="text-muted-foreground text-xs">Starting here stops the focus on “{focus.title}” and logs it.</p>
      )}
    </section>
  );
}

// In the status bar, from any page: time left, the task, pause and stop. Also the one place that
// notices the block has ended, so it is logged even when the task page isn't open.
export function FocusChip() {
  const focus = useFocus((state) => state.focus);
  const spaceId = useStore((state) => state.spaceId);
  const task = useStore((state) => (focus ? state.tasks[focus.taskId] : undefined));
  useTicking(!!focus?.endsAt);
  const left = focus ? focusLeft(focus) : 0;
  useEffect(() => {
    if (focus?.endsAt && left <= 0) void finishFocus();
  }, [focus, left]);
  if (!focus) return null;
  const to = taskPath(task?.spaceId ?? spaceId ?? '', focus.taskId);
  return (
    <div className="absolute inset-y-0 left-3 z-10 flex items-center gap-1.5 text-xs">
      <ICONS.clock
        className={cn('size-3.5', focus.endsAt ? 'text-primary' : 'text-muted-foreground')}
        strokeWidth={ICON_STROKE}
      />
      <span className="font-mono font-medium tabular-nums">{clock(left)}</span>
      <Link
        to={to}
        {...linkHandlers(to)}
        className="text-muted-foreground hover:text-foreground max-w-56 truncate"
        title={`Focus on “${focus.title}”`}
      >
        {task?.title ?? focus.title}
      </Link>
      <button
        type="button"
        onClick={focus.endsAt ? pauseFocus : resumeFocus}
        aria-label={focus.endsAt ? 'Pause focus' : 'Resume focus'}
        className="text-muted-foreground hover:text-foreground hover:bg-muted grid size-5 place-items-center rounded"
      >
        {focus.endsAt ? <Pause className="size-3" /> : <Play className="size-3" />}
      </button>
      <button
        type="button"
        onClick={() => void stopFocus()}
        aria-label="Stop focus and log the time"
        className="text-muted-foreground hover:text-foreground hover:bg-muted grid size-5 place-items-center rounded"
      >
        <Square className="size-3" />
      </button>
    </div>
  );
}
