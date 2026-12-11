import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Check, GripVertical, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { checklistProgress } from '@/lib/tasks';
import type { ChecklistEntry, Task } from '@/lib/types';
import { cn } from '@/lib/utils';
import { addStep, moveSteps, removeStep, updateStep } from '@/store/tasks';

// The steps inside a task: tick them one by one, rename them in place, drag them into order.

export function TaskChecklist({ task, canEdit }: { task: Task; canEdit: boolean }) {
  const { done, total } = checklistProgress(task);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const ids = task.checklist.map((step) => step.id);
    void moveSteps(task, arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))));
  };
  if (!canEdit && total === 0) return null;
  return (
    <section aria-label="Checklist">
      <h2 className="text-muted-foreground mb-1.5 flex items-center gap-2 text-xs font-semibold tracking-wide uppercase">
        Checklist
        {total > 0 && (
          <span className="font-mono font-medium tracking-normal normal-case tabular-nums">
            {done} of {total}
          </span>
        )}
      </h2>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={task.checklist.map((step) => step.id)} strategy={verticalListSortingStrategy}>
          <ul className="flex flex-col">
            {task.checklist.map((step) => (
              <Step key={step.id} task={task} step={step} canEdit={canEdit} />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      {canEdit && <NewStep task={task} />}
    </section>
  );
}

function Step({ task, step, canEdit }: { task: Task; step: ChecklistEntry; canEdit: boolean }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: step.id,
    disabled: !canEdit,
  });
  const [draft, setDraft] = useState(step.text);
  useEffect(() => setDraft(step.text), [step.text]);
  const commit = () => {
    const text = draft.replace(/\s+/g, ' ').trim();
    if (!text) void removeStep(task, step.id);
    else if (text !== step.text) void updateStep(task, step.id, { text });
  };
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        'group/step bg-background relative flex items-center gap-2 rounded-md py-1 pr-1',
        isDragging && 'z-10 shadow-md'
      )}
    >
      {canEdit && (
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={`Move “${step.text}”`}
          className="text-muted-foreground/60 hover:text-foreground -ml-5 grid w-4 cursor-grab place-items-center opacity-0 group-hover/step:opacity-100 focus-visible:opacity-100 active:cursor-grabbing max-md:hidden"
        >
          <GripVertical className="size-3.5" />
        </button>
      )}
      <button
        type="button"
        role="checkbox"
        aria-checked={step.done}
        aria-label={step.done ? `Mark “${step.text}” as not done` : `Mark “${step.text}” as done`}
        disabled={!canEdit}
        onClick={() => void updateStep(task, step.id, { done: !step.done })}
        className={cn(
          'grid size-4 shrink-0 place-items-center rounded-[5px] border-[1.5px] transition-colors duration-(--duration-fast)',
          step.done ? 'border-primary bg-primary text-primary-foreground' : 'border-input hover:border-primary/60'
        )}
      >
        {step.done && <Check className="size-[11px]" strokeWidth={3} />}
      </button>
      <input
        value={draft}
        readOnly={!canEdit}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape') {
            setDraft(step.text);
            event.currentTarget.blur();
          }
        }}
        maxLength={500}
        aria-label="Step"
        className={cn(
          'min-w-0 flex-1 bg-transparent py-0.5 text-sm outline-none',
          step.done && 'text-muted-foreground line-through decoration-muted-foreground/50'
        )}
      />
      {canEdit && (
        <button
          type="button"
          onClick={() => void removeStep(task, step.id)}
          aria-label={`Remove “${step.text}”`}
          className="text-muted-foreground hover:text-foreground hover:bg-muted grid size-6 place-items-center rounded opacity-0 group-hover/step:opacity-100 focus-visible:opacity-100 max-md:opacity-100"
        >
          <X className="size-3.5" />
        </button>
      )}
    </li>
  );
}

// Enter adds the step and keeps the box open for the next one.
function NewStep({ task }: { task: Task }) {
  const [text, setText] = useState('');
  return (
    <div className="flex items-center gap-2 py-1">
      <span aria-hidden className="border-input size-4 shrink-0 rounded-[5px] border-[1.5px] border-dashed" />
      <input
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && text.trim()) {
            event.preventDefault();
            void addStep(task, text);
            setText('');
          }
        }}
        onBlur={() => {
          if (text.trim()) {
            void addStep(task, text);
            setText('');
          }
        }}
        maxLength={500}
        placeholder="Add a step"
        aria-label="Add a step"
        className="placeholder:text-muted-foreground min-w-0 flex-1 bg-transparent py-0.5 text-sm outline-none"
      />
    </div>
  );
}
