import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { DueMeta, EstimateMeta, ListMeta, TaskCheck } from '@/components/todo/TaskParts';
import { linkHandlers } from '@/lib/navigation';
import { taskPath } from '@/lib/places';
import { dayLabel, durationLabel, timeLabel, today } from '@/lib/task-dates';
import { isLate } from '@/lib/tasks';
import type { Task } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useCanEdit, useStore } from '@/store/store';
import { toggleTask } from '@/store/tasks';

// Tasks as small cards that can be dragged between places (board columns, matrix boxes, calendar
// days). Each view has its own drag area, apart from the one for items and folders.

export function TaskDragArea({
  children,
  onDrop,
}: {
  children: ReactNode;
  // Where a task was dropped: the drop target's id.
  onDrop: (task: Task, target: string) => void;
}) {
  const sensors = useSensors(
    // A small move first, so a click still opens the task.
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor)
  );
  const [dragging, setDragging] = useState<Task | null>(null);
  const end = (event: DragEndEvent) => {
    setDragging(null);
    const task = event.active.data.current?.task as Task | undefined;
    if (task && event.over) onDrop(task, String(event.over.id));
  };
  return (
    <DndContext
      sensors={sensors}
      onDragStart={(event) => setDragging((event.active.data.current?.task as Task) ?? null)}
      onDragEnd={end}
      onDragCancel={() => setDragging(null)}
      accessibility={{
        screenReaderInstructions: {
          draggable:
            'To move a task, press space or enter, use the arrow keys to pick a place, then press space again.',
        },
      }}
    >
      {children}
      <DragOverlay dropAnimation={null}>{dragging ? <CardBody task={dragging} lifted /> : null}</DragOverlay>
    </DndContext>
  );
}

// A place tasks can be dropped on; `over` is true while one is held above it.
export function TaskDrop({
  id,
  className,
  children,
}: {
  id: string;
  className?: (over: boolean) => string;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <div ref={setNodeRef} className={className?.(isOver)}>
      {children}
    </div>
  );
}

export function TaskCard({ task, show = 'full' }: { task: Task; show?: 'full' | 'row' | 'chip' }) {
  const canEdit = useCanEdit();
  const { setNodeRef, attributes, listeners, isDragging } = useDraggable({
    id: task.id,
    data: { task },
    disabled: !canEdit,
  });
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      aria-roledescription="Task you can move"
      className={cn('touch-manipulation outline-none', isDragging && 'opacity-40')}
    >
      {show === 'chip' ? <ChipBody task={task} /> : show === 'row' ? <RowBody task={task} /> : <CardBody task={task} />}
    </div>
  );
}

function CardBody({ task, lifted = false }: { task: Task; lifted?: boolean }) {
  const canEdit = useCanEdit();
  const list = useStore((state) => (task.listId ? state.taskLists[task.listId] : undefined));
  const day = today();
  const to = taskPath(task.spaceId, task.id);
  return (
    <div
      className={cn(
        'bg-card group/card relative flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-sm transition-shadow duration-(--duration-fast)',
        lifted ? 'shadow-lg ring-ring/30 rotate-1 cursor-grabbing ring-2' : 'hover:shadow-sm'
      )}
    >
      <TaskCheck task={task} onToggle={() => void toggleTask(task)} disabled={!canEdit} className="mt-px size-4" />
      <div className="min-w-0 flex-1">
        <Link
          to={to}
          {...linkHandlers(to)}
          draggable={false}
          className={cn(
            'block leading-5 text-pretty outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-3 focus-visible:after:ring-ring/50',
            task.doneAt && 'text-muted-foreground line-through'
          )}
        >
          {task.title}
        </Link>
        {(task.dueTime || task.estimate || list) && (
          <div className="text-muted-foreground mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            {task.dueTime && <DueMeta task={task} day={day} late={isLate(task, day)} showDay={false} />}
            <EstimateMeta minutes={task.estimate} />
            <ListMeta list={list} />
          </div>
        )}
      </div>
    </div>
  );
}

// One line with its day and estimate, for the matrix.
function RowBody({ task }: { task: Task }) {
  const canEdit = useCanEdit();
  const day = today();
  const to = taskPath(task.spaceId, task.id);
  const late = isLate(task, day);
  return (
    <div className="bg-card group/card relative flex h-10 items-center gap-2.5 rounded-lg border px-3 text-sm transition-shadow duration-(--duration-fast) hover:shadow-sm">
      <TaskCheck task={task} onToggle={() => void toggleTask(task)} disabled={!canEdit} className="size-4" />
      <Link
        to={to}
        {...linkHandlers(to)}
        draggable={false}
        title={task.title}
        className="min-w-0 flex-1 truncate outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-3 focus-visible:after:ring-ring/50"
      >
        {task.title}
      </Link>
      {task.dueDate && (
        <span className={cn('shrink-0 text-xs', late ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground')}>
          {dayLabel(task.dueDate, day)}
        </span>
      )}
      {task.estimate && (
        <span className="text-muted-foreground shrink-0 font-mono text-xs tabular-nums">
          {durationLabel(task.estimate)}
        </span>
      )}
    </div>
  );
}

// One line, for calendar days.
const CHIP_TONE: Record<number, string> = {
  1: 'border-l-red-500',
  2: 'border-l-orange-500',
  3: 'border-l-blue-500',
  4: 'border-l-muted-foreground/40',
};
function ChipBody({ task }: { task: Task }) {
  const to = taskPath(task.spaceId, task.id);
  return (
    <Link
      to={to}
      {...linkHandlers(to)}
      draggable={false}
      title={task.title}
      className={cn(
        'flex h-[22px] items-center gap-1 truncate rounded-[5px] border-l-2 bg-blue-500/10 px-1.5 text-[11.5px] leading-none text-blue-800 hover:bg-blue-500/15 dark:text-blue-200',
        CHIP_TONE[task.priority],
        task.doneAt && 'text-muted-foreground bg-muted line-through dark:text-muted-foreground'
      )}
    >
      {task.dueTime && <span className="shrink-0 font-mono tabular-nums opacity-70">{timeLabel(task.dueTime)}</span>}
      <span className="truncate">{task.title}</span>
    </Link>
  );
}
