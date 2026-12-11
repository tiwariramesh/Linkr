import { addDays, dateOfDay } from './task-dates.ts';
import type { Task } from './types.ts';

// Reminders (2.8): worked out on this device from the tasks, not stored. A task with a time today
// becomes a reminder from an hour before it, or from its own reminder time (and stays while it's open); the weekly review becomes
// one on the first two days of the week until last week's review is saved.

export type Reminder = {
  id: string;
  kind: 'due' | 'review';
  title: string;
  // When it became a reminder, for sorting with notifications.
  at: string;
  task?: Task;
  // The week a review reminder is about (its first day).
  week?: string;
};

const LEAD_MS = 60 * 60 * 1000;

export function dueReminders(tasks: Task[], today: string, now: Date, snoozed: Record<string, string>): Reminder[] {
  const list: Reminder[] = [];
  for (const task of tasks) {
    // A reminder time of its own wins; otherwise an hour before a timed task is due.
    if (task.doneAt || task.dueDate !== today || !(task.remindTime || task.dueTime)) continue;
    const [h, m] = (task.remindTime ?? task.dueTime!).split(':').map(Number);
    const at = dateOfDay(today);
    at.setHours(h, m, 0, 0);
    const from = task.remindTime ? at.getTime() : at.getTime() - LEAD_MS;
    if (now.getTime() < from) continue;
    const until = snoozed[task.id];
    if (until && new Date(until).getTime() > now.getTime()) continue;
    list.push({ id: `due:${task.id}`, kind: 'due', title: task.title, at: new Date(from).toISOString(), task });
  }
  return list.sort((a, b) => (a.at < b.at ? 1 : -1));
}

export function reviewReminder(today: string, weekStart: string, savedLastWeek: boolean): Reminder | null {
  if (savedLastWeek || (today !== weekStart && today !== addDays(weekStart, 1))) return null;
  const week = addDays(weekStart, -7);
  return {
    id: `review:${week}`,
    kind: 'review',
    title: 'Weekly review',
    at: dateOfDay(weekStart).toISOString(),
    week,
  };
}
