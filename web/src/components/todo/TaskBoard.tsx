import { useState } from 'react';
import { AddTask } from '@/components/todo/AddTask';
import { TaskCard, TaskDragArea, TaskDrop } from '@/components/todo/TaskCards';
import { LoadBadge } from '@/components/todo/TodoShell';
import { useTodoPrefs } from '@/lib/features';
import { ICONS, ICON_STROKE } from '@/lib/icons';
import { dateOfDay, durationLabel } from '@/lib/task-dates';
import { loadTone, plannedMinutes, type TaskGroup } from '@/lib/tasks';
import { cn } from '@/lib/utils';
import { useCanEdit, useStore } from '@/store/store';
import { updateTask } from '@/store/tasks';

// Next 7 days as columns, one a day (and Overdue first when there is any). Each column shows its
// planned time against the working day, so a heavy day stands out before anything is dragged on.

export function TaskBoard({ groups, day }: { groups: TaskGroup[]; day: string }) {
  const { capacity } = useTodoPrefs();
  const onDrop = (task: { id: string; dueDate: string | null }, target: string) => {
    // Overdue only gives; the days take.
    if (target === 'overdue' || target === task.dueDate) return;
    void updateTask(task.id, { dueDate: target });
  };
  return (
    <TaskDragArea onDrop={(task, target) => onDrop(task, target)}>
      <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:-mx-8 sm:px-8">
        <div className="grid auto-cols-[minmax(232px,1fr)] grid-flow-col gap-3">
          {groups.map((group) => (
            <Column key={group.id} group={group} day={day} capacity={capacity} />
          ))}
        </div>
      </div>
    </TaskDragArea>
  );
}

function Column({ group, day, capacity }: { group: TaskGroup; day: string; capacity: number }) {
  const canEdit = useCanEdit();
  const [adding, setAdding] = useState(false);
  const planned = plannedMinutes(group.tasks);
  const late = group.id === 'overdue';
  const date = late ? null : group.id;
  const loading = useStore((state) => state.loading);
  return (
    <TaskDrop
      id={group.id}
      className={(over) =>
        cn(
          'bg-muted/60 flex min-h-64 flex-col rounded-xl p-2 transition-colors duration-(--duration-fast)',
          over && !late && 'bg-primary/10 ring-primary/40 ring-1',
          late && 'bg-red-500/5'
        )
      }
    >
      <div className="flex items-center gap-2 px-1.5 pt-0.5 pb-2">
        <div className="min-w-0 flex-1">
          <h2 className={cn('truncate text-sm font-semibold', late && 'text-red-600 dark:text-red-400')}>
            {group.title}
          </h2>
          {date && (
            <p className="text-muted-foreground text-xs">
              {dateOfDay(date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
              {date === day && ' · today'}
            </p>
          )}
        </div>
        {planned > 0 && (
          <LoadBadge
            tone={late ? 'bad' : loadTone(planned, capacity)}
            title={late ? 'Estimated time overdue' : `Planned, of a ${durationLabel(capacity)} day`}
          >
            {durationLabel(planned)}
          </LoadBadge>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        {group.tasks.map((task) => (
          <TaskCard key={task.id} task={task} />
        ))}
        {group.tasks.length === 0 && !adding && (
          <p className="text-muted-foreground px-1.5 py-3 text-center text-xs">
            {loading ? 'Loading…' : late ? 'Nothing overdue' : 'Nothing planned'}
          </p>
        )}
      </div>
      {canEdit && date && (
        <div className="mt-1.5">
          {adding ? (
            <AddTask
              compact
              autoFocus
              defaults={{ dueDate: date }}
              placeholder="Add a task"
              onClose={() => setAdding(false)}
            />
          ) : (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="text-muted-foreground hover:text-foreground hover:bg-background/70 flex h-8 w-full items-center gap-1.5 rounded-lg px-2 text-[13px]"
            >
              <ICONS.plus className="size-4" strokeWidth={ICON_STROKE} /> Add
            </button>
          )}
        </div>
      )}
    </TaskDrop>
  );
}
