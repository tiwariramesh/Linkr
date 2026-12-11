import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type Modifier,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';
import { GripVertical } from 'lucide-react';
import { TaskRow } from '@/components/todo/TaskRow';
import type { Task } from '@/lib/types';
import { cn } from '@/lib/utils';
import { updateTask } from '@/store/tasks';

// Up and down only.
const restrictToVerticalAxis: Modifier = ({ transform }) => ({ ...transform, x: 0 });

// A list in its own order: drag a task by its handle (or focus the handle and use the arrow keys)
// to put it somewhere else. Only the moved task gets a new position.

export function SortableTasks({ tasks, day, showList }: { tasks: Task[]; day: string; showList: boolean }) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const ids = tasks.map((task) => task.id);
    const order = arrayMove(tasks, ids.indexOf(String(active.id)), ids.indexOf(String(over.id)));
    const at = order.findIndex((task) => task.id === active.id);
    const before = order[at - 1]?.position ?? null;
    const after = order[at + 1]?.position ?? null;
    try {
      void updateTask(String(active.id), { position: generateKeyBetween(before, after) });
    } catch {
      // Two tasks shared a position (made on two devices at once): number the whole list again.
      generateNKeysBetween(null, null, order.length).forEach((position, index) => {
        if (order[index].position !== position) void updateTask(order[index].id, { position });
      });
    }
  };
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[restrictToVerticalAxis]}
      onDragEnd={onDragEnd}
      accessibility={{
        screenReaderInstructions: {
          draggable: 'To move a task, press Space, use the arrow keys, then press Space again to drop it.',
        },
      }}
    >
      <SortableContext items={tasks.map((task) => task.id)} strategy={verticalListSortingStrategy}>
        <div className="flex flex-col">
          {tasks.map((task) => (
            <SortableRow key={task.id} task={task} day={day} showList={showList} />
          ))}
        </div>
      </SortableContext>
    </DndContext>
  );
}

function SortableRow({ task, day, showList }: { task: Task; day: string; showList: boolean }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
  });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn('group/sort relative', isDragging && 'bg-background z-10 rounded-lg shadow-lg')}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={`Move “${task.title}”`}
        className="text-muted-foreground/60 hover:text-foreground absolute top-3 -left-5 z-10 grid h-5 w-4 cursor-grab place-items-center opacity-0 group-hover/sort:opacity-100 focus-visible:opacity-100 active:cursor-grabbing max-md:hidden"
      >
        <GripVertical className="size-3.5" />
      </button>
      <TaskRow task={task} day={day} showList={showList} />
    </div>
  );
}
