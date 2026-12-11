import { addDays, dateOfDay, dayLabel, dayOf } from './task-dates.ts';
import type { Priority, Task } from './types.ts';

// Which tasks each To-do page shows, and in what order. Free of app imports so tests can load it
// (web/test/tasks.test.ts); the planning numbers come from the person's To-do settings.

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

// Most recently done first.
export const byDone = (a: Task, b: Task) => ((a.doneAt ?? '') < (b.doneAt ?? '') ? 1 : -1);

export type TaskGroup = { id: string; title: string; tasks: Task[]; tone?: 'late' | 'quick'; note?: string };

export const plannedMinutes = (tasks: Task[]) => tasks.reduce((sum, task) => sum + (task.estimate ?? 0), 0);

// How full a day is against the working day: room, nearly full, or over.
export function loadTone(planned: number, capacity: number): 'ok' | 'warn' | 'bad' {
  if (planned > capacity) return 'bad';
  if (planned >= capacity * 0.85) return 'warn';
  return 'ok';
}

// Done on this calendar day, in the person's own time zone.
const doneOn = (task: Task, day: string) => !!task.doneAt && dayOf(new Date(task.doneAt)) === day;

export function todayGroups(
  all: Task[],
  day: string,
  quickMinutes: number
): { groups: TaskGroup[]; done: Task[]; due: Task[] } {
  const open = all.filter(isOpen);
  const overdue = open.filter((task) => task.dueDate && task.dueDate < day).sort(byDue);
  const due = open.filter((task) => task.dueDate === day).sort(byDue);
  const quick = due.filter((task) => task.estimate !== null && task.estimate <= quickMinutes && !task.dueTime);
  const rest = due.filter((task) => !quick.includes(task));
  const groups: TaskGroup[] = [];
  if (overdue.length) groups.push({ id: 'overdue', title: 'Overdue', tasks: overdue, tone: 'late' });
  if (quick.length)
    groups.push({
      id: 'quick',
      title: 'Quick tasks',
      tasks: quick,
      tone: 'quick',
      note: `${quickMinutes} min or less`,
    });
  groups.push({ id: 'today', title: 'Today', tasks: rest });
  const done = all.filter((task) => doneOn(task, day)).sort(byDone);
  return { groups, done, due };
}

// The next seven days, one group each (the id is the day), with anything overdue first.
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

// ---- Priority matrix ----
// Urgent: due within `urgentDays` of today (or overdue). Important: priority 1 or 2.

export type Quadrant = 'do' | 'schedule' | 'delegate' | 'later';

export const QUADRANTS: { id: Quadrant; title: string; description: string; important: boolean; urgent: boolean }[] = [
  { id: 'do', title: 'Do now', description: 'Important and urgent', important: true, urgent: true },
  { id: 'schedule', title: 'Schedule', description: 'Important, not urgent', important: true, urgent: false },
  { id: 'delegate', title: 'Delegate', description: 'Urgent, not important', important: false, urgent: true },
  { id: 'later', title: 'Later', description: 'Neither', important: false, urgent: false },
];

export const isUrgent = (task: Task, day: string, urgentDays: number) =>
  !!task.dueDate && task.dueDate <= addDays(day, urgentDays);
export const isImportant = (task: Task) => task.priority <= 2;

export function quadrantOf(task: Task, day: string, urgentDays: number): Quadrant {
  const urgent = isUrgent(task, day, urgentDays);
  if (isImportant(task)) return urgent ? 'do' : 'schedule';
  return urgent ? 'delegate' : 'later';
}

// What changes when a task is dragged into another box: only what has to. Made important it
// becomes P2 (P1 stays P1); made unimportant, P3. Made urgent it is due today; no longer urgent,
// it moves to the first day past the urgent window (Schedule) or loses its date (Later).
export function moveToQuadrant(
  task: Task,
  target: Quadrant,
  day: string,
  urgentDays: number
): Partial<Pick<Task, 'priority' | 'dueDate' | 'dueTime'>> {
  const want = QUADRANTS.find((q) => q.id === target)!;
  const patch: Partial<Pick<Task, 'priority' | 'dueDate' | 'dueTime'>> = {};
  if (want.important && !isImportant(task)) patch.priority = 2;
  if (!want.important && isImportant(task)) patch.priority = 3 as Priority;
  const urgent = isUrgent(task, day, urgentDays);
  if (want.urgent && !urgent) {
    patch.dueDate = day;
    patch.dueTime = null;
  }
  if (!want.urgent && urgent) {
    patch.dueDate = target === 'later' ? null : addDays(day, urgentDays + 1);
    patch.dueTime = null;
  }
  return patch;
}

// ---- Calendar ----

// The weeks that show a month: whole weeks from the one holding the 1st to the one holding the last
// day, each starting on Monday or Sunday.
export function monthWeeks(month: string, weekStart: 'mon' | 'sun'): string[][] {
  const first = dateOfDay(`${month}-01`);
  const startDay = weekStart === 'mon' ? 1 : 0;
  const lead = (first.getDay() - startDay + 7) % 7;
  let day = addDays(`${month}-01`, -lead);
  const last = dayOf(new Date(first.getFullYear(), first.getMonth() + 1, 0));
  const weeks: string[][] = [];
  while (day <= last) {
    const week: string[] = [];
    for (let i = 0; i < 7; i++) {
      week.push(day);
      day = addDays(day, 1);
    }
    weeks.push(week);
  }
  return weeks;
}

// "2026-12" and the months either side of it.
export const monthOf = (day: string) => day.slice(0, 7);
export function shiftMonth(month: string, count: number): string {
  const [y, m] = month.split('-').map(Number);
  const date = new Date(y, m - 1 + count, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

// Weekday names in order, starting on the person's first day of the week.
export function weekdayNames(weekStart: 'mon' | 'sun', style: 'short' | 'long' = 'short'): string[] {
  // 4 January 2026 was a Sunday.
  const sunday = new Date(2026, 0, 4);
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date(sunday);
    date.setDate(4 + i + (weekStart === 'mon' ? 1 : 0));
    return date.toLocaleDateString(undefined, { weekday: style });
  });
}

// The first day of the week holding `day`.
export function weekStartOf(day: string, weekStart: 'mon' | 'sun'): string {
  const startDay = weekStart === 'mon' ? 1 : 0;
  return addDays(day, -((dateOfDay(day).getDay() - startDay + 7) % 7));
}

// ---- Notes and tasks (2.5) ----

// The note a link points into, without the block: "item:abc#blk" -> "item:abc".
export const docOf = (target: string) => target.split('#')[0];

// Tasks written in a note, or linking to it.
export function tasksOfDoc(all: Task[], docKey: string): Task[] {
  return all.filter((task) => task.source === docKey || task.links.some((link) => docOf(link) === docKey));
}

// A folder's tasks: written in it or one of its notes, or linking to either.
export function tasksOfFolder(all: Task[], folderId: string, folderOfItem: (itemId: string) => string | null): Task[] {
  const belongs = (target: string | null) => {
    if (!target) return false;
    const [kind, id] = docOf(target).split(':');
    return kind === 'folder' ? id === folderId : folderOfItem(id) === folderId;
  };
  return all.filter((task) => belongs(task.source) || task.links.some(belongs));
}

export function checklistProgress(task: Pick<Task, 'checklist'>): { done: number; total: number } {
  return { done: task.checklist.filter((step) => step.done).length, total: task.checklist.length };
}

// A list in the order it was arranged by hand (dragging), open tasks first.
export function manualOrder(all: Task[], listId: string | null): { open: Task[]; done: Task[] } {
  const mine = all.filter((task) => task.listId === listId);
  return {
    open: mine.filter(isOpen).sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0)),
    done: mine.filter((task) => !isOpen(task)).sort(byDone),
  };
}

// ---- I have time (2.7) ----

// What fits in the minutes you have: open tasks with an estimate that are overdue, due today or
// have no day, most pressing first (overdue, then today, then by priority, then the shorter one),
// taken while they still fit.
export function pickForTime(all: Task[], minutes: number, day: string): { tasks: Task[]; total: number } {
  const urgency = (task: Task) => (task.dueDate && task.dueDate < day ? 0 : task.dueDate === day ? 1 : 2);
  const candidates = all
    .filter(
      (task) => isOpen(task) && task.estimate && task.estimate <= minutes && (!task.dueDate || task.dueDate <= day)
    )
    .sort(
      (a, b) =>
        urgency(a) - urgency(b) ||
        a.priority - b.priority ||
        (a.estimate ?? 0) - (b.estimate ?? 0) ||
        (a.position < b.position ? -1 : 1)
    );
  const picked: Task[] = [];
  let total = 0;
  for (const task of candidates) {
    if (total + task.estimate! > minutes) continue;
    picked.push(task);
    total += task.estimate!;
  }
  return { tasks: picked, total };
}

// ---- Today, grouped by time and filtered (2.11) ----

// Splits a day's tasks by when they're due: Morning (before 12:00), Afternoon (to 17:00), Evening,
// and Any time (no time). Empty groups are left out.
export function timeGroups(tasks: Task[]): TaskGroup[] {
  const parts: [string, string, (task: Task) => boolean][] = [
    ['morning', 'Morning', (t) => !!t.dueTime && t.dueTime < '12:00'],
    ['afternoon', 'Afternoon', (t) => !!t.dueTime && t.dueTime >= '12:00' && t.dueTime < '17:00'],
    ['evening', 'Evening', (t) => !!t.dueTime && t.dueTime >= '17:00'],
    ['anytime', 'Any time', (t) => !t.dueTime],
  ];
  return parts
    .map(([id, title, test]) => ({ id, title, tasks: tasks.filter(test).sort(byDue) }))
    .filter((group) => group.tasks.length > 0);
}

// One list ('inbox' for no list, 'all' for every list) and priorities up to `maxPriority` (4 is all).
export function filterTasks(tasks: Task[], list: string, maxPriority: number): Task[] {
  return tasks.filter(
    (task) =>
      (list === 'all' || (list === 'inbox' ? task.listId === null : task.listId === list)) &&
      task.priority <= maxPriority
  );
}
