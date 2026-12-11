import type { Task } from '@/lib/types';
import { addDays, dayLabel } from '@/lib/task-dates';

// Which tasks each To-do page shows, and in what order.

// The working day every load meter is measured against, and the longest a quick task can take.
// (Both become To-do settings in a later phase.)
export const CAPACITY_MINUTES = 6 * 60;
export const QUICK_MINUTES = 5;

export const isOpen = (task: Task) => !task.doneAt;

// Soonest first; then by time on the day; then the more urgent; then the list's own order.
export function byDue(a: Task, b: Task): number {
  if (a.dueDate !== b.dueDate) {
    if (!a.dueDate) return 1;
    if (!b.dueDate) return -1;
    return a.dueDate < b.dueDate ? -1 : 1;
  }
  if (a.dueTime !== b.dueTime) {
    if (!a.dueTime) return 1;
    if (!b.dueTime) return -1;
    return a.dueTime < b.dueTime ? -1 : 1;
  }
  if (a.priority !== b.priority) return a.priority - b.priority;
  return a.position < b.position ? -1 : a.position > b.position ? 1 : 0;
}

export const byPosition = (a: Task, b: Task) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0);

// Most recently done first.
export const byDone = (a: Task, b: Task) => ((a.doneAt ?? '') < (b.doneAt ?? '') ? 1 : -1);

export type TaskGroup = { id: string; title: string; tasks: Task[]; tone?: 'late' | 'quick'; note?: string };

export const plannedMinutes = (tasks: Task[]) => tasks.reduce((sum, task) => sum + (task.estimate ?? 0), 0);

// Done on this calendar day, in the person's own time zone.
const doneOn = (task: Task, day: string) => {
  if (!task.doneAt) return false;
  const date = new Date(task.doneAt);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` === day;
};

export function todayGroups(all: Task[], day: string): { groups: TaskGroup[]; done: Task[]; due: Task[] } {
  const open = all.filter(isOpen);
  const overdue = open.filter((task) => task.dueDate && task.dueDate < day).sort(byDue);
  const due = open.filter((task) => task.dueDate === day).sort(byDue);
  const quick = due.filter((task) => task.estimate !== null && task.estimate <= QUICK_MINUTES && !task.dueTime);
  const rest = due.filter((task) => !quick.includes(task));
  const groups: TaskGroup[] = [];
  if (overdue.length) groups.push({ id: 'overdue', title: 'Overdue', tasks: overdue, tone: 'late' });
  if (quick.length)
    groups.push({
      id: 'quick',
      title: 'Quick tasks',
      tasks: quick,
      tone: 'quick',
      note: `${QUICK_MINUTES} min or less`,
    });
  groups.push({ id: 'today', title: 'Today', tasks: rest });
  const done = all.filter((task) => doneOn(task, day)).sort(byDone);
  return { groups, done, due };
}

// The next seven days, one group each, with anything overdue first.
export function upcomingGroups(all: Task[], day: string): TaskGroup[] {
  const open = all.filter(isOpen);
  const groups: TaskGroup[] = [];
  const overdue = open.filter((task) => task.dueDate && task.dueDate < day).sort(byDue);
  if (overdue.length) groups.push({ id: 'overdue', title: 'Overdue', tasks: overdue, tone: 'late' });
  for (let i = 0; i < 7; i++) {
    const date = addDays(day, i);
    const tasks = open.filter((task) => task.dueDate === date).sort(byDue);
    groups.push({ id: date, title: dayLabel(date, day), tasks, note: date });
  }
  return groups;
}

// A list (or the inbox, null): open tasks soonest first, undated ones at the end (until lists can be
// put in an order of their own by dragging).
export function listTasks(all: Task[], listId: string | null): { open: Task[]; done: Task[] } {
  const inList = all.filter((task) => task.listId === listId);
  return { open: inList.filter(isOpen).sort(byDue), done: inList.filter((task) => !isOpen(task)).sort(byDone) };
}

// A task is late once its day has passed (or, with a time, once that time today has).
export function isLate(task: Task, day: string, now = new Date()): boolean {
  if (task.doneAt || !task.dueDate) return false;
  if (task.dueDate < day) return true;
  if (task.dueDate > day || !task.dueTime) return false;
  const [h, m] = task.dueTime.split(':').map(Number);
  return now.getHours() * 60 + now.getMinutes() > h * 60 + m;
}

export const PRIORITY_LABEL: Record<number, string> = { 1: 'Urgent', 2: 'High', 3: 'Medium', 4: 'None' };
