import { Play } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { TaskCheck } from '@/components/todo/TaskParts';
import { Pill } from '@/components/ui/badges';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ICONS, ICON_STROKE } from '@/lib/icons';
import { navigateTo } from '@/lib/navigation';
import { taskPath } from '@/lib/places';
import { durationLabel } from '@/lib/task-dates';
import { pickForTime } from '@/lib/tasks';
import { cn } from '@/lib/utils';
import { startFocus } from '@/store/focus';
import { useCanEdit, useStore } from '@/store/store';
import { toggleTask } from '@/store/tasks';

// "I have time" (2.7): say how long you have, see the overdue, today's and undated tasks that fit,
// and start a focus block on one of them.

const CHOICES = [15, 30, 45, 60, 90, 120];

export function IHaveTime({ day }: { day: string }) {
  const [minutes, setMinutes] = useState(30);
  const canEdit = useCanEdit();
  const tasks = useStore(useShallow((state) => Object.values(state.tasks)));
  const picked = useMemo(() => pickForTime(tasks, minutes, day), [tasks, minutes, day]);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline">
          <ICONS.clock strokeWidth={ICON_STROKE} /> I have time
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[22rem] p-0">
        <div className="border-b p-3">
          <p className="text-sm font-semibold">How long do you have?</p>
          <div role="radiogroup" aria-label="Time" className="bg-muted mt-2 grid grid-cols-6 gap-0.5 rounded-lg p-0.5">
            {CHOICES.map((choice) => (
              <button
                key={choice}
                type="button"
                role="radio"
                aria-checked={minutes === choice}
                onClick={() => setMinutes(choice)}
                className={cn(
                  'text-muted-foreground hover:text-foreground h-7 rounded-md text-xs font-medium tabular-nums',
                  minutes === choice && 'bg-background text-foreground ring-border shadow-xs ring-1'
                )}
              >
                {choice < 60 ? `${choice}m` : `${choice / 60}h`.replace('1.5h', '1h 30m')}
              </button>
            ))}
          </div>
        </div>
        <div className="max-h-80 overflow-y-auto p-1.5">
          {picked.tasks.length === 0 ? (
            <p className="text-muted-foreground px-2 py-4 text-center text-sm">
              Nothing with an estimate fits. Give tasks an estimate (like “15m”) and they show up here.
            </p>
          ) : (
            picked.tasks.map((task) => (
              <div
                key={task.id}
                className="hover:bg-muted/60 group/fit flex items-center gap-2.5 rounded-md px-2 py-1.5"
              >
                <TaskCheck task={task} onToggle={() => void toggleTask(task)} disabled={!canEdit} />
                <button
                  type="button"
                  onClick={() => navigateTo(taskPath(task.spaceId, task.id))}
                  className="min-w-0 flex-1 truncate text-left text-sm"
                >
                  {task.title}
                </button>
                <Pill tone="muted" size="sm">
                  {durationLabel(task.estimate!)}
                </Pill>
                {canEdit && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Start focus on “${task.title}”`}
                    title="Start a focus block for its estimate"
                    onClick={() => startFocus(task, Math.min(240, task.estimate!))}
                  >
                    <Play />
                  </Button>
                )}
              </div>
            ))
          )}
        </div>
        {picked.tasks.length > 0 && (
          <p className="text-muted-foreground border-t px-3 py-2 text-xs">
            {picked.tasks.length === 1 ? '1 task' : `${picked.tasks.length} tasks`}, {durationLabel(picked.total)} of
            your {durationLabel(minutes)}. Overdue first, then today’s, then by priority.
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
