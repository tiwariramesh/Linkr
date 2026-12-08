import { generateKeyBetween } from 'fractional-indexing';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { newId } from '@/lib/ids';
import { dayKey } from '@/lib/tasks';
import type { Task, TaskList, TaskRef } from '@/lib/types';
import { save, useStore } from '@/store/store';

// To-do actions. Like the rest of the store: shown at once, saved in the background, put back if
// the server refuses.

const set = useStore.setState;
const get = useStore.getState;

const drop = <T>(map: Record<string, T>, id: string) => {
  const next = { ...map };
  delete next[id];
  return next;
};

export type NewTask = Partial<
  Pick<Task, 'listId' | 'notes' | 'priority' | 'dueDate' | 'dueTime' | 'durationMin' | 'links' | 'source'>
> & { title: string };

export async function createTask(input: NewTask): Promise<Task | undefined> {
  const { spaceId, tasks } = get();
  if (!spaceId) return;
  const last = Object.values(tasks).reduce<string | null>(
    (max, task) => (max === null || task.position > max ? task.position : max),
    null
  );
  const now = new Date().toISOString();
  const task: Task = {
    id: newId(),
    spaceId,
    listId: input.listId ?? null,
    title: input.title.trim(),
    notes: input.notes ?? '',
    priority: input.priority ?? 4,
    dueDate: input.dueDate ?? null,
    dueTime: input.dueTime ?? null,
    durationMin: input.durationMin ?? null,
    doneAt: null,
    position: generateKeyBetween(last, null),
    links: input.links ?? [],
    source: input.source ?? null,
    createdAt: now,
    updatedAt: now,
  };
  set((state) => ({ tasks: { ...state.tasks, [task.id]: task } }));
  const { position: _position, doneAt: _doneAt, createdAt: _c, updatedAt: _u, ...body } = task;
  const ok = await save(
    [task.id],
    () => api.post('/tasks', body),
    () => set((state) => ({ tasks: drop(state.tasks, task.id) }))
  );
  return ok ? task : undefined;
}

export type TaskPatch = Partial<
  Pick<Task, 'title' | 'notes' | 'listId' | 'priority' | 'dueDate' | 'dueTime' | 'durationMin' | 'links'>
> & { done?: boolean };

export async function updateTask(id: string, patch: TaskPatch) {
  const before = get().tasks[id];
  if (!before) return;
  const { done, ...fields } = patch;
  const doneAt = done === undefined ? before.doneAt : done ? (before.doneAt ?? new Date().toISOString()) : null;
  set((state) => ({ tasks: { ...state.tasks, [id]: { ...before, ...fields, doneAt } } }));
  await save(
    [id],
    () => api.patch(`/tasks/${id}`, patch),
    () => set((state) => ({ tasks: { ...state.tasks, [id]: before } }))
  );
}

// Ticking a task off says so, with Undo, since the row leaves the list.
export function toggleTask(id: string) {
  const task = get().tasks[id];
  if (!task) return;
  const done = !task.doneAt;
  void updateTask(id, { done });
  if (done)
    toast('Task done', {
      description: task.title,
      action: { label: 'Undo', onClick: () => updateTask(id, { done: false }) },
    });
}

export async function deleteTask(id: string) {
  const before = get().tasks[id];
  if (!before) return;
  set((state) => ({ tasks: drop(state.tasks, id) }));
  const ok = await save(
    [id],
    () => api.delete(`/tasks/${id}`),
    () => set((state) => ({ tasks: { ...state.tasks, [id]: before } }))
  );
  if (ok !== undefined)
    toast('Task deleted', {
      description: before.title,
      action: {
        label: 'Undo',
        onClick: () => {
          const { id: _id, position: _p, doneAt: _d, createdAt: _c, updatedAt: _u, spaceId: _s, ...rest } = before;
          void createTask(rest);
        },
      },
    });
}

export async function createTaskList(title: string, color: string | null = null): Promise<TaskList | undefined> {
  const { spaceId, taskLists } = get();
  if (!spaceId || !title.trim()) return;
  const last = Object.values(taskLists).reduce<string | null>(
    (max, list) => (max === null || list.position > max ? list.position : max),
    null
  );
  const list: TaskList = { id: newId(), spaceId, title: title.trim(), color, position: generateKeyBetween(last, null) };
  set((state) => ({ taskLists: { ...state.taskLists, [list.id]: list } }));
  const ok = await save(
    [list.id],
    () => api.post('/task-lists', { id: list.id, spaceId, title: list.title, color }),
    () => set((state) => ({ taskLists: drop(state.taskLists, list.id) }))
  );
  return ok ? list : undefined;
}

export async function updateTaskList(id: string, patch: Partial<Pick<TaskList, 'title' | 'color'>>) {
  const before = get().taskLists[id];
  if (!before) return;
  set((state) => ({ taskLists: { ...state.taskLists, [id]: { ...before, ...patch } } }));
  await save(
    [id],
    () => api.patch(`/task-lists/${id}`, patch),
    () => set((state) => ({ taskLists: { ...state.taskLists, [id]: before } }))
  );
}

// Its tasks stay, in the to-do Inbox.
export async function deleteTaskList(id: string) {
  const before = get().taskLists[id];
  if (!before) return;
  const moved = Object.values(get().tasks).filter((task) => task.listId === id);
  set((state) => ({
    taskLists: drop(state.taskLists, id),
    tasks: { ...state.tasks, ...Object.fromEntries(moved.map((task) => [task.id, { ...task, listId: null }])) },
  }));
  await save([id, ...moved.map((task) => task.id)], () => api.delete(`/task-lists/${id}`));
}

// Tasks that point at a page in Notes, or were written in it.
export const tasksFor = (ref: TaskRef) =>
  Object.values(get().tasks).filter(
    (task) =>
      (task.source?.kind === ref.kind && task.source.id === ref.id) ||
      task.links.some((link) => link.kind === ref.kind && link.id === ref.id)
  );

export const todayKey = () => dayKey(new Date());
