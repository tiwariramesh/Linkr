import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { TaskCard, TaskDragArea, TaskDrop } from '@/components/todo/TaskCards';
import { ListFilter } from '@/components/todo/ListFilter';
import { useTodoPrefs } from '@/lib/features';
import { durationLabel } from '@/lib/task-dates';
import { byDue, isOpen, moveToQuadrant, plannedMinutes, quadrantOf, QUADRANTS, type Quadrant } from '@/lib/tasks';
import type { Task } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useStore } from '@/store/store';
import { updateTask } from '@/store/tasks';

// Urgency from the due date, importance from priority. Dragging a task to another box changes both.

const MARK: Record<Quadrant, string> = {
  do: 'bg-red-500',
  schedule: 'bg-blue-500',
  delegate: 'bg-orange-500',
  later: 'bg-muted-foreground/40',
};

export function TaskMatrix({
  day,
  listFilter,
  onListFilter,
}: {
  day: string;
  listFilter: string;
  onListFilter: (value: string) => void;
}) {
  const { urgentDays } = useTodoPrefs();
  const tasks = useStore(useShallow((state) => Object.values(state.tasks).filter(isOpen)));
  const boxes = useMemo(() => {
    const shown = tasks.filter(
      (task) => listFilter === 'all' || (listFilter === 'inbox' ? task.listId === null : task.listId === listFilter)
    );
    const out: Record<Quadrant, Task[]> = { do: [], schedule: [], delegate: [], later: [] };
    for (const task of shown) out[quadrantOf(task, day, urgentDays)].push(task);
    for (const key of Object.keys(out) as Quadrant[]) out[key].sort(byDue);
    return out;
  }, [tasks, listFilter, day, urgentDays]);

  const onDrop = (task: Task, target: string) => {
    if (quadrantOf(task, day, urgentDays) === target) return;
    const patch = moveToQuadrant(task, target as Quadrant, day, urgentDays);
    if (Object.keys(patch).length) void updateTask(task.id, patch);
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <ListFilter value={listFilter} onChange={onListFilter} />
        <p className="text-muted-foreground text-xs">
          Urgent means due within {urgentDays === 0 ? 'today' : urgentDays === 1 ? 'a day' : `${urgentDays} days`}.
          Important means priority 1 or 2.
        </p>
      </div>
      <TaskDragArea onDrop={onDrop}>
        <div className="grid gap-4 md:grid-cols-2 md:gap-3">
          {QUADRANTS.map((quadrant) => {
            const list = boxes[quadrant.id];
            const planned = plannedMinutes(list);
            return (
              <TaskDrop
                key={quadrant.id}
                id={quadrant.id}
                className={(over) =>
                  cn(
                    'bg-card flex min-h-56 flex-col rounded-xl border p-4 transition-[background-color,box-shadow] duration-(--duration-fast) md:h-[max(17rem,calc((100svh-21rem)/2))]',
                    over && 'bg-primary/5 ring-primary/40 ring-2'
                  )
                }
              >
                <div className="mb-3 flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <h2 className="flex items-center gap-2 text-[15px] font-semibold">
                      <span className={cn('size-2.5 rounded-[3px]', MARK[quadrant.id])} />
                      {quadrant.title}
                    </h2>
                    <p className="text-muted-foreground mt-0.5 text-[13px]">{quadrant.description}</p>
                  </div>
                  <span className="bg-muted text-muted-foreground inline-flex h-6 shrink-0 items-center rounded-md px-2 text-xs font-medium tabular-nums">
                    {list.length === 1 ? '1 task' : `${list.length} tasks`}
                    {planned > 0 && `, ${durationLabel(planned)}`}
                  </span>
                </div>
                <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-1 pb-1">
                  {list.map((task) => (
                    <TaskCard key={task.id} task={task} show="row" />
                  ))}
                  {list.length === 0 && (
                    <p className="text-muted-foreground rounded-lg border border-dashed py-6 text-center text-xs">
                      Drop a task here
                    </p>
                  )}
                </div>
              </TaskDrop>
            );
          })}
        </div>
      </TaskDragArea>
    </>
  );
}
