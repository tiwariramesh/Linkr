import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useShallow } from 'zustand/react/shallow';
import { AddTask } from '@/components/todo/AddTask';
import { TaskRow } from '@/components/todo/TaskRow';
import { Counter, Pill, ProgressBadge } from '@/components/ui/badges';
import { useFeature } from '@/lib/features';
import { ICONS, ICON_STROKE } from '@/lib/icons';
import { dateOfDay, durationLabel, today } from '@/lib/task-dates';
import { byDone, byDue, isOpen, plannedMinutes, tasksOfFolder } from '@/lib/tasks';
import type { Folder, Task } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useStore } from '@/store/store';

// A Notes folder's tasks (2.5): the ones written in it or its notes, and the ones linking to them.
// A session folder shows how far its checklist has got.

export function useFolderTasks(folderId: string | null): Task[] {
  const tasks = useStore(useShallow((state) => Object.values(state.tasks)));
  const items = useStore((state) => state.items);
  return useMemo(
    () => (folderId ? tasksOfFolder(tasks, folderId, (id) => items[id]?.folderId ?? null) : []),
    [tasks, items, folderId]
  );
}

// Items or Tasks, kept in the address (?show=tasks) so Back and links keep it.
export function useFolderShow(): ['items' | 'tasks', (value: 'items' | 'tasks') => void] {
  const [params, setParams] = useSearchParams();
  const todoOn = useFeature('todo');
  const value = todoOn && params.get('show') === 'tasks' ? 'tasks' : 'items';
  const set = (next: 'items' | 'tasks') =>
    setParams(
      (current) => {
        const copy = new URLSearchParams(current);
        if (next === 'items') copy.delete('show');
        else copy.set('show', next);
        return copy;
      },
      { replace: true }
    );
  return [value, set];
}

export function FolderTabs({
  show,
  onShow,
  items,
  tasks,
}: {
  show: 'items' | 'tasks';
  onShow: (value: 'items' | 'tasks') => void;
  items: number;
  tasks: number;
}) {
  const todoOn = useFeature('todo');
  if (!todoOn) {
    return (
      <h2 className="text-sm font-semibold">
        Items <span className="text-muted-foreground font-normal tabular-nums">{items}</span>
      </h2>
    );
  }
  const tab = (id: 'items' | 'tasks', label: string, count: number) => (
    <button
      type="button"
      role="tab"
      aria-selected={show === id}
      onClick={() => onShow(id)}
      className={cn(
        'text-muted-foreground hover:text-foreground flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium transition-colors duration-(--duration-fast) max-sm:h-9',
        show === id && 'bg-background text-foreground ring-border shadow-xs ring-1'
      )}
    >
      {label}
      <span className="text-muted-foreground font-mono text-[11px] tabular-nums">{count}</span>
    </button>
  );
  return (
    <div role="tablist" aria-label="Show" className="bg-muted flex gap-0.5 rounded-lg p-0.5">
      {tab('items', 'Items', items)}
      {tab('tasks', 'Tasks', tasks)}
    </div>
  );
}

export function FolderTasks({ folder, tasks, readOnly }: { folder: Folder; tasks: Task[]; readOnly: boolean }) {
  const day = today();
  const [showDone, setShowDone] = useState(false);
  const open = tasks.filter(isOpen).sort(byDue);
  const done = tasks.filter((task) => !isOpen(task)).sort(byDone);
  const total = tasks.length;
  const share = total ? Math.round((done.length / total) * 100) : 0;
  const planned = plannedMinutes(open);
  return (
    <div className="flex flex-col gap-4">
      <section aria-label="Progress" className="bg-card rounded-xl border shadow-xs">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-4">
          <div className="min-w-40 flex-1">
            <h3 className="text-sm font-semibold">Progress</h3>
            <p className="text-muted-foreground text-[13px]">
              {total === 0
                ? 'No tasks yet.'
                : `${done.length} of ${total} done${planned ? `, ${durationLabel(planned)} left` : ''}.`}
            </p>
          </div>
          {folder.sessionDate && (
            <Pill tone="brand" icon={ICONS.today}>
              Session,{' '}
              {dateOfDay(folder.sessionDate).toLocaleDateString(undefined, {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
              })}
            </Pill>
          )}
          {total > 0 && <ProgressBadge done={done.length} total={total} />}
        </div>
        <div className="flex items-center gap-3 px-4 pt-3 pb-4">
          <div className="bg-muted h-1.5 flex-1 overflow-hidden rounded-full">
            <div
              className="bg-ok h-full rounded-full transition-[width] duration-(--duration-slow)"
              style={{ width: `${share}%` }}
            />
          </div>
          <span className="font-mono text-xs tabular-nums">{share}%</span>
        </div>
      </section>

      {!readOnly && (
        <AddTask
          defaults={{ source: `folder:${folder.id}`, dueDate: null }}
          placeholder={`Add a task for ${folder.title}`}
        />
      )}

      <div className="flex flex-col">
        {open.map((task) => (
          <TaskRow key={task.id} task={task} day={day} />
        ))}
        {total === 0 && (
          <div className="text-muted-foreground flex flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-10 text-center text-sm">
            <ICONS.todo className="size-6 opacity-60" strokeWidth={ICON_STROKE} />
            <p>
              Tasks added here, written in this folder’s notes with <span className="font-mono">/task</span>, or linked
              to them show up here.
            </p>
          </div>
        )}
      </div>

      {done.length > 0 && (
        <section aria-label="Done">
          <button
            type="button"
            onClick={() => setShowDone((value) => !value)}
            aria-expanded={showDone}
            className="text-muted-foreground hover:text-foreground flex items-center gap-2 px-2 py-1 text-[13px] font-semibold"
          >
            <ICONS.chevron
              className={cn('size-4 transition-transform duration-(--duration-fast)', !showDone && '-rotate-90')}
              strokeWidth={ICON_STROKE}
            />
            Done <Counter value={done.length} muted />
          </button>
          {showDone && done.map((task) => <TaskRow key={task.id} task={task} day={day} />)}
        </section>
      )}
    </div>
  );
}
