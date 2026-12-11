import { toast } from 'sonner';
import { create } from 'zustand';
import { api } from '@/lib/api';
import type { Task } from '@/lib/types';
import { useStore } from '@/store/store';

// The focus timer (2.7): one block of focus on one task at a time, kept on this device so it carries
// on across pages and reloads. When the block ends, its minutes are logged against the task (and
// show in the task's activity); stopping early logs the whole minutes spent so far.

const KEY = 'linkr-focus';

export type Focus = {
  taskId: string;
  title: string;
  // Length of the block, in minutes.
  minutes: number;
  // Running: when it ends (ms). Paused: null, with `left` ms to go.
  endsAt: number | null;
  left: number;
};

function read(): Focus | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Focus | null;
    return saved && typeof saved.taskId === 'string' ? saved : null;
  } catch {
    return null;
  }
}

export const useFocus = create<{ focus: Focus | null }>(() => ({ focus: read() }));

function write(focus: Focus | null) {
  useFocus.setState({ focus });
  try {
    if (focus) localStorage.setItem(KEY, JSON.stringify(focus));
    else localStorage.removeItem(KEY);
  } catch {
    // storage blocked: the timer lasts for this visit
  }
}

export const focusLeft = (focus: Focus, now = Date.now()) =>
  focus.endsAt ? Math.max(0, focus.endsAt - now) : focus.left;

export function startFocus(task: Pick<Task, 'id' | 'title'>, minutes: number) {
  write({ taskId: task.id, title: task.title, minutes, endsAt: Date.now() + minutes * 60_000, left: minutes * 60_000 });
}

export function pauseFocus() {
  const { focus } = useFocus.getState();
  if (focus?.endsAt) write({ ...focus, endsAt: null, left: focusLeft(focus) });
}

export function resumeFocus() {
  const { focus } = useFocus.getState();
  if (focus && !focus.endsAt) write({ ...focus, endsAt: Date.now() + focus.left });
}

// Stops the block. Whole minutes already spent are logged (none if under a minute).
export async function stopFocus(log = true) {
  const { focus } = useFocus.getState();
  if (!focus) return;
  const minutes = Math.floor((focus.minutes * 60_000 - focusLeft(focus)) / 60_000);
  write(null);
  if (log && minutes > 0) await logFocus(focus.taskId, minutes, focus.title);
}

// The block ran out: log all of it and say so.
export async function finishFocus() {
  const { focus } = useFocus.getState();
  if (!focus) return;
  write(null);
  await logFocus(focus.taskId, focus.minutes, focus.title);
  toast.success(`Focus done: ${focus.minutes} min on “${focus.title}”`);
}

export async function logFocus(taskId: string, minutes: number, title?: string) {
  try {
    const task = await api.post<Task>(`/tasks/${taskId}/focus`, { minutes });
    useStore.setState((state) => ({ tasks: { ...state.tasks, [task.id]: task } }));
    return task;
  } catch {
    toast.error(`Couldn’t log ${minutes} min${title ? ` on “${title}”` : ''}. Try again.`);
    return undefined;
  }
}
