import { navigateTo } from '@/lib/navigation';
import { taskPath } from '@/lib/places';
import { useStore } from '@/store/store';
import { TaskCheck, TaskMeta } from './parts';

// A task inside a note (the /task block): the live task, ticked here or in To-do alike.
export function TaskBlock({ taskId }: { taskId: string }) {
  const task = useStore((state) => state.tasks[taskId]);
  // Outside the app (a public page) the space's tasks aren't loaded.
  const inSpace = useStore((state) => !!state.spaceId);
  if (!task && !inSpace)
    return (
      <div contentEditable={false} className="text-muted-foreground my-1 text-sm">
        A task from To-do
      </div>
    );
  if (!task)
    return (
      <div
        contentEditable={false}
        className="text-muted-foreground my-1 w-full rounded-lg border border-dashed px-3 py-2 text-sm"
      >
        This task was deleted.
      </div>
    );
  return (
    <div
      contentEditable={false}
      className="bg-card hover:bg-muted/40 my-1 flex w-full cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors"
      onClick={() => navigateTo(taskPath(task.spaceId, task.id))}
    >
      <TaskCheck task={task} />
      <div className="min-w-0 flex-1">
        <p className={task.doneAt ? 'text-muted-foreground text-sm leading-5 line-through' : 'text-sm leading-5'}>
          {task.title}
        </p>
        <TaskMeta task={task} />
      </div>
    </div>
  );
}
