import { addDays, dateOfDay, dayOf } from './task-dates.ts';
import { isOpen, quadrantOf, type Quadrant } from './tasks.ts';
import type { Task } from './types.ts';

// Numbers for Home, Insights and the weekly review (2.6), worked out from the tasks alone. Kept
// free of app imports so tests can load it (web/test/insights.test.ts).

// The calendar day a task was finished, in the person's own time zone.
export const doneDay = (task: Task): string | null => (task.doneAt ? dayOf(new Date(task.doneAt)) : null);

export const daysBetween = (from: string, to: string): string[] => {
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
};

// Per day: minutes planned (estimates of tasks due that day) and minutes done (estimates of tasks
// finished that day).
export type DayLoad = { day: string; planned: number; done: number; count: number };
export function dailyLoad(all: Task[], days: string[]): DayLoad[] {
  const byDay = new Map(days.map((day) => [day, { day, planned: 0, done: 0, count: 0 }]));
  for (const task of all) {
    const due = task.dueDate ? byDay.get(task.dueDate) : undefined;
    if (due) due.planned += task.estimate ?? 0;
    const finished = doneDay(task);
    const done = finished ? byDay.get(finished) : undefined;
    if (done) {
      done.done += task.estimate ?? 0;
      done.count += 1;
    }
  }
  return days.map((day) => byDay.get(day)!);
}

export type PeriodStats = {
  // Tasks finished in the period, and their estimated minutes.
  done: number;
  doneMinutes: number;
  // Tasks due in the period, and how many of them were finished by their day.
  planned: number;
  plannedDone: number;
  onTime: number;
  // Finished tasks that were due, so on-time has something to be a share of.
  doneWithDay: number;
  // Due in the period, still open, day passed.
  slipped: Task[];
};

export function periodStats(all: Task[], from: string, to: string, today: string): PeriodStats {
  const inPeriod = (day: string | null) => !!day && day >= from && day <= to;
  const stats: PeriodStats = {
    done: 0,
    doneMinutes: 0,
    planned: 0,
    plannedDone: 0,
    onTime: 0,
    doneWithDay: 0,
    slipped: [],
  };
  for (const task of all) {
    const finished = doneDay(task);
    if (inPeriod(finished)) {
      stats.done += 1;
      stats.doneMinutes += task.estimate ?? 0;
      if (task.dueDate) {
        stats.doneWithDay += 1;
        if (finished! <= task.dueDate) stats.onTime += 1;
      }
    }
    if (inPeriod(task.dueDate)) {
      stats.planned += 1;
      if (finished && finished <= to) stats.plannedDone += 1;
      else if (isOpen(task) && task.dueDate! < today) stats.slipped.push(task);
    }
  }
  return stats;
}

export const share = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);

// A change in percentage points, or in a count, as a trend badge reads it.
export function trend(
  now: number,
  before: number,
  unit: '' | ' pts' = ''
): { direction: 'up' | 'down' | 'flat'; label: string } {
  const diff = Math.round(now - before);
  if (diff === 0) return { direction: 'flat', label: unit ? '0 pts' : '0' };
  return { direction: diff > 0 ? 'up' : 'down', label: `${diff > 0 ? '+' : ''}${diff}${unit}` };
}

// Estimated minutes finished in the period, per list (null = the inbox), largest first.
export function minutesByList(all: Task[], from: string, to: string): { listId: string | null; minutes: number }[] {
  const totals = new Map<string | null, number>();
  for (const task of all) {
    const finished = doneDay(task);
    if (!finished || finished < from || finished > to) continue;
    totals.set(task.listId, (totals.get(task.listId) ?? 0) + (task.estimate ?? 0));
  }
  return [...totals.entries()]
    .map(([listId, minutes]) => ({ listId, minutes }))
    .filter((row) => row.minutes > 0)
    .sort((a, b) => b.minutes - a.minutes);
}

// Which matrix box finished work came from, judged on the day it was done.
export function matrixBalance(all: Task[], from: string, to: string, urgentDays: number): Record<Quadrant, number> {
  const totals: Record<Quadrant, number> = { do: 0, schedule: 0, delegate: 0, later: 0 };
  for (const task of all) {
    const finished = doneDay(task);
    if (!finished || finished < from || finished > to) continue;
    totals[quadrantOf({ ...task, doneAt: null }, finished, urgentDays)] += task.estimate || 15;
  }
  return totals;
}

// When tasks get finished: a count per hour of the day (0 to 23).
export function finishHours(all: Task[], from: string, to: string): number[] {
  const hours = Array.from({ length: 24 }, () => 0);
  for (const task of all) {
    const finished = doneDay(task);
    if (!finished || finished < from || finished > to) continue;
    hours[new Date(task.doneAt!).getHours()] += 1;
  }
  return hours;
}

// The period an Insights range covers, ending today.
export type Range = 'week' | 'month' | 'quarter';
export function rangeDays(
  range: Range,
  today: string
): { from: string; to: string; before: { from: string; to: string } } {
  const length = range === 'week' ? 7 : range === 'month' ? 30 : 91;
  const from = addDays(today, -(length - 1));
  return { from, to: today, before: { from: addDays(from, -length), to: addDays(from, -1) } };
}

export const weekNumber = (day: string): number => {
  // ISO week: the week with the year's first Thursday is week 1.
  const date = dateOfDay(day);
  const thursday = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 3 - ((date.getDay() + 6) % 7));
  const firstThursday = new Date(thursday.getFullYear(), 0, 4);
  return (
    1 +
    Math.round(
      ((thursday.getTime() - firstThursday.getTime()) / 86_400_000 - 3 + ((firstThursday.getDay() + 6) % 7)) / 7
    )
  );
};
