import { generateKeyBetween } from 'fractional-indexing';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { newId } from '@/lib/ids';
import { dayLabel, nextDue } from '@/lib/task-dates';
import type { ColorName, Task, TaskList } from '@/lib/types';
import { save, useStore } from '@/store/store';

// To-do (2.3): tasks and lists change on screen at once and are put back if the server refuses.

const set = useStore.setState;
const get = useStore.getState;

const lastPosition = (rows: { position: string }[]) =>
  rows.reduce<string | null>((max, row) => (max === null || row.position > max ? row.position : max), null);

export type NewTask = Partial<
  Pick<
    Task,
    'listId' | 'notes' | 'priority' | 'dueDate' | 'dueTime' | 'estimate' | 'checklist' | 'repeat' | 'links' | 'source'
  >
> & {
  title: string;
};

export async function createTask(input: NewTask): Promise<Task | undefined> {
  const { spaceId, tasks, user } = get();
  if (!spaceId) return undefined;
  const listId = input.listId ?? null;
  const now = new Date().toISOString();
  const task: Task = {
    id: newId(),
    spaceId,
    listId,
    title: input.title.trim(),
    notes: input.notes ?? '',
    priority: input.priority ?? 4,
    dueDate: input.dueDate ?? null,
    dueTime: input.dueDate ? (input.dueTime ?? null) : null,
    estimate: input.estimate ?? null,
    doneAt: null,
    checklist: input.checklist ?? [],
    repeat: input.repeat ?? null,
    links: input.links ?? [],
    source: input.source ?? null,
    spent: 0,
    remindTime: null,
    assigneeId: null,
    position: generateKeyBetween(lastPosition(Object.values(tasks).filter((row) => row.listId === listId)), null),
    createdBy: user?.id ?? null,
    createdAt: now,
    updatedAt: now,
  };
  set((state) => ({ tasks: { ...state.tasks, [task.id]: task } }));
  const saved = await save(
    [task.id],
    () =>
      api.post<Task>('/tasks', {
        id: task.id,
        spaceId,
        title: task.title,
        notes: task.notes,
        listId,
        priority: task.priority,
        dueDate: task.dueDate,
        dueTime: task.dueTime,
        estimate: task.estimate,
        position: task.position,
        checklist: task.checklist,
        repeat: task.repeat,
        links: task.links,
        source: task.source,
      }),
    () => set((state) => ({ tasks: withoutKey(state.tasks, task.id) }))
  );
  if (saved) set((state) => ({ tasks: { ...state.tasks, [saved.id]: saved } }));
  return saved;
}

export type TaskPatch = Partial<
  Pick<
    Task,
    | 'title'
    | 'notes'
    | 'listId'
    | 'priority'
    | 'dueDate'
    | 'dueTime'
    | 'estimate'
    | 'position'
    | 'checklist'
    | 'repeat'
    | 'links'
    | 'source'
    | 'remindTime'
    | 'assigneeId'
  >
> & { done?: boolean };

export async function updateTask(id: string, patch: TaskPatch) {
  const before = get().tasks[id];
  if (!before) return;
  const { done, ...fields } = patch;
  const next: Task = { ...before, ...fields, updatedAt: new Date().toISOString() };
  if (done !== undefined) next.doneAt = done ? (before.doneAt ?? new Date().toISOString()) : null;
  if (fields.dueDate === null) next.dueTime = null;
  if (fields.listId !== undefined && fields.listId !== before.listId && !fields.position) {
    next.position = generateKeyBetween(
      lastPosition(Object.values(get().tasks).filter((row) => row.listId === fields.listId && row.id !== id)),
      null
    );
    patch = { ...patch, position: next.position };
  }
  set((state) => ({ tasks: { ...state.tasks, [id]: next } }));
  await save(
    [id],
    () => api.patch<Task>(`/tasks/${id}`, patch),
    () => set((state) => ({ tasks: { ...state.tasks, [id]: before } }))
  );
}

// Ticking a repeating task with a day moves it to its next day, with its checklist cleared, and
// says where it went (with an Undo).
export async function toggleTask(task: Task) {
  if (!task.doneAt && task.repeat && task.dueDate) {
    const next = nextDue(task.dueDate, task.repeat);
    const checklist = task.checklist.map((step) => ({ ...step, done: false }));
    await updateTask(task.id, { dueDate: next, ...(task.checklist.some((s) => s.done) ? { checklist } : {}) });
    toast(`Done. Next: ${dayLabel(next)}`, {
      action: {
        label: 'Undo',
        onClick: () =>
          void updateTask(task.id, { dueDate: task.dueDate, dueTime: task.dueTime, checklist: task.checklist }),
      },
    });
    return;
  }
  await updateTask(task.id, { done: !task.doneAt });
}

// ---- Checklist ----
// Each reads the task again from the store, so two quick changes in a row both count.

const latest = (task: Task) => get().tasks[task.id] ?? task;

export function addStep(task: Task, text: string) {
  const step = { id: newId(), text: text.trim(), done: false };
  if (!step.text) return;
  return updateTask(task.id, { checklist: [...latest(task).checklist, step] });
}

export const updateStep = (task: Task, id: string, patch: Partial<{ text: string; done: boolean }>) =>
  updateTask(task.id, {
    checklist: latest(task).checklist.map((step) => (step.id === id ? { ...step, ...patch } : step)),
  });

export const removeStep = (task: Task, id: string) =>
  updateTask(task.id, { checklist: latest(task).checklist.filter((step) => step.id !== id) });

export const moveSteps = (task: Task, ids: string[]) => {
  const byId = new Map(latest(task).checklist.map((step) => [step.id, step]));
  return updateTask(task.id, { checklist: ids.map((id) => byId.get(id)).filter((step) => !!step) });
};

// ---- Links ----

export function addLink(task: Task, target: string) {
  const links = latest(task).links;
  return links.includes(target) ? undefined : updateTask(task.id, { links: [...links, target] });
}

export const removeLink = (task: Task, target: string) =>
  updateTask(task.id, { links: latest(task).links.filter((link) => link !== target) });

// Puts a task between two others in its list (drag to reorder).
export function moveTask(task: Task, before: Task | null, after: Task | null) {
  const position = generateKeyBetween(before?.position ?? null, after?.position ?? null);
  return updateTask(task.id, { position });
}

// Quick to make again, so no question first: an Undo in the toast instead.
export async function deleteTask(id: string) {
  const before = get().tasks[id];
  if (!before) return;
  set((state) => ({ tasks: withoutKey(state.tasks, id) }));
  const ok = await save(
    [id],
    () => api.delete(`/tasks/${id}`).then(() => true),
    () => set((state) => ({ tasks: { ...state.tasks, [id]: before } }))
  );
  if (ok) {
    toast('Task deleted', {
      action: { label: 'Undo', onClick: () => void restoreTask(before) },
    });
  }
}

async function restoreTask(task: Task) {
  set((state) => ({ tasks: { ...state.tasks, [task.id]: task } }));
  await save(
    [task.id],
    () =>
      api.post('/tasks', {
        id: task.id,
        spaceId: task.spaceId,
        title: task.title,
        notes: task.notes,
        listId: task.listId && get().taskLists[task.listId] ? task.listId : null,
        priority: task.priority,
        dueDate: task.dueDate,
        dueTime: task.dueTime,
        estimate: task.estimate,
        position: task.position,
        checklist: task.checklist,
        repeat: task.repeat,
        links: task.links,
        source: task.source,
        done: !!task.doneAt,
      }),
    () => set((state) => ({ tasks: withoutKey(state.tasks, task.id) }))
  );
}

// ---- Lists ----

export async function createTaskList(title: string, color: ColorName | null = null): Promise<TaskList | undefined> {
  const { spaceId, taskLists } = get();
  if (!spaceId) return undefined;
  const now = new Date().toISOString();
  const list: TaskList = {
    id: newId(),
    spaceId,
    title: title.trim(),
    color,
    position: generateKeyBetween(lastPosition(Object.values(taskLists)), null),
    createdAt: now,
    updatedAt: now,
  };
  set((state) => ({ taskLists: { ...state.taskLists, [list.id]: list } }));
  const saved = await save(
    [list.id],
    () =>
      api.post<TaskList>('/task-lists', { id: list.id, spaceId, title: list.title, color, position: list.position }),
    () => set((state) => ({ taskLists: withoutKey(state.taskLists, list.id) }))
  );
  return saved;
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

// Its tasks stay, in the inbox.
export async function deleteTaskList(id: string) {
  const { taskLists, tasks } = get();
  const before = taskLists[id];
  if (!before) return false;
  const moved = Object.values(tasks).filter((task) => task.listId === id);
  set((state) => ({
    taskLists: withoutKey(state.taskLists, id),
    tasks: { ...state.tasks, ...Object.fromEntries(moved.map((task) => [task.id, { ...task, listId: null }])) },
  }));
  const ok = await save(
    [id, ...moved.map((task) => task.id)],
    () => api.delete(`/task-lists/${id}`).then(() => true),
    () =>
      set((state) => ({
        taskLists: { ...state.taskLists, [id]: before },
        tasks: { ...state.tasks, ...Object.fromEntries(moved.map((task) => [task.id, task])) },
      }))
  );
  return !!ok;
}

function withoutKey<T>(map: Record<string, T>, id: string) {
  const next = { ...map };
  delete next[id];
  return next;
}

// ---- Several at once (the table's bulk actions) ----

export async function updateTasks(ids: string[], patch: TaskPatch) {
  await Promise.all(ids.map((id) => updateTask(id, patch)));
}

export async function deleteTasks(ids: string[]) {
  const { tasks } = get();
  const before = ids.map((id) => tasks[id]).filter(Boolean);
  if (!before.length) return;
  set((state) => {
    const next = { ...state.tasks };
    for (const task of before) delete next[task.id];
    return { tasks: next };
  });
  const results = await Promise.all(
    before.map((task) =>
      save(
        [task.id],
        () => api.delete(`/tasks/${task.id}`).then(() => true),
        () => set((state) => ({ tasks: { ...state.tasks, [task.id]: task } }))
      )
    )
  );
  const gone = before.filter((_, index) => results[index]);
  if (gone.length) {
    toast(gone.length === 1 ? 'Task deleted' : `${gone.length} tasks deleted`, {
      action: { label: 'Undo', onClick: () => gone.forEach((task) => void restoreTask(task)) },
    });
  }
}
