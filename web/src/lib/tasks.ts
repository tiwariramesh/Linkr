import type { Task, TaskList } from '@/lib/types';

// To-do helpers: local dates as YYYY-MM-DD, durations, and the quick-add parser that reads
// "Send slides tomorrow 9am p1 30m #Office" into a task.

export const dayKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export const fromKey = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const addDays = (date: Date, days: number) => {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
};

// "15 min", "1h", "1h 30m".
export function formatDuration(minutes: number | null | undefined): string {
  if (!minutes) return '';
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

// "Today", "Tomorrow", "Yesterday", a weekday within the coming week, otherwise "12 Dec" (with the
// year when it isn't this year). Times are added as "Today, 9:30".
export function dueLabel(task: Pick<Task, 'dueDate' | 'dueTime'>, now = new Date()): string {
  if (!task.dueDate) return '';
  const today = dayKey(now);
  const date = fromKey(task.dueDate);
  const diff = Math.round((date.getTime() - fromKey(today).getTime()) / 86_400_000);
  let label: string;
  if (diff === 0) label = 'Today';
  else if (diff === 1) label = 'Tomorrow';
  else if (diff === -1) label = 'Yesterday';
  else if (diff > 1 && diff < 7) label = date.toLocaleDateString(undefined, { weekday: 'long' });
  else
    label = date.toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
      year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
    });
  return task.dueTime ? `${label}, ${formatTime(task.dueTime)}` : label;
}

export function formatTime(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

export const isOpen = (task: Task) => !task.doneAt;
export const isOverdue = (task: Task, today = dayKey(new Date())) =>
  isOpen(task) && !!task.dueDate && task.dueDate < today;

// Most urgent first: priority, then due date and time, then the order they were made in.
export function byUrgency(a: Task, b: Task): number {
  return (
    a.priority - b.priority ||
    (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') ||
    (a.dueTime ?? '99').localeCompare(b.dueTime ?? '99') ||
    a.position.localeCompare(b.position)
  );
}

export const sumMinutes = (tasks: Task[]) => tasks.reduce((total, task) => total + (task.durationMin ?? 0), 0);

// ---- Quick add ----

export type Parsed = {
  title: string;
  dueDate: string | null;
  dueTime: string | null;
  priority: 1 | 2 | 3 | 4 | null;
  durationMin: number | null;
  listId: string | null;
  // The words that were understood, for showing back as chips.
  found: { kind: 'date' | 'time' | 'priority' | 'duration' | 'list'; text: string }[];
};

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function weekdayIndex(word: string): number {
  const w = word.toLowerCase();
  if (w.length < 3) return -1;
  return WEEKDAYS.findIndex((day) => day.startsWith(w));
}

function monthIndex(word: string): number {
  return MONTHS.indexOf(word.toLowerCase().slice(0, 3));
}

// A date in the future for "12 dec" / "dec 12": this year, or next year if that day has passed.
function upcoming(month: number, day: number, now: Date): string | null {
  if (day < 1 || day > 31) return null;
  let date = new Date(now.getFullYear(), month, day);
  if (date.getMonth() !== month) return null;
  if (dayKey(date) < dayKey(now)) date = new Date(now.getFullYear() + 1, month, day);
  return dayKey(date);
}

export function parseQuickAdd(input: string, lists: TaskList[], now = new Date()): Parsed {
  const out: Parsed = {
    title: '',
    dueDate: null,
    dueTime: null,
    priority: null,
    durationMin: null,
    listId: null,
    found: [],
  };
  let text = ` ${input} `;
  // Tries each place the pattern matches until `fn` accepts one, then removes those words.
  const take = (re: RegExp, fn: (m: RegExpMatchArray) => boolean) => {
    const global = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
    for (const match of text.matchAll(global)) {
      const before = text;
      if (fn(match)) {
        if (text === before) text = text.slice(0, match.index) + ' ' + text.slice(match.index! + match[0].length);
        return;
      }
    }
  };

  // #List: the longest list name that matches what follows the #.
  take(/\s#([^\s#@]+(?:\s[^\s#@]+){0,3})/, (m) => {
    const words = m[1].split(' ');
    for (let n = words.length; n > 0; n--) {
      const name = words.slice(0, n).join(' ').toLowerCase().replace(/-/g, ' ');
      const list =
        lists.find((l) => l.title.toLowerCase() === name) ??
        (n === 1 ? lists.find((l) => l.title.toLowerCase().startsWith(name)) : undefined);
      if (list) {
        out.listId = list.id;
        out.found.push({ kind: 'list', text: list.title });
        // Put back the words after the name.
        text = text.replace(m[0], ` ${words.slice(n).join(' ')} `);
        return false;
      }
    }
    return false;
  });

  take(/\s(?:p|!)([1-4])(?=\s)/i, (m) => {
    out.priority = Number(m[1]) as 1 | 2 | 3 | 4;
    out.found.push({ kind: 'priority', text: `Priority ${m[1]}` });
    return true;
  });

  // Durations: 30m, 45 min, 1h, 1h30, 1h 30m, 1.5h, 2 hours.
  take(/\s(\d+(?:\.\d+)?)\s?(h|hr|hrs|hour|hours)(?:\s?(\d{1,2})\s?(?:m|min|mins)?)?(?=\s)/i, (m) => {
    const minutes = Math.round(Number(m[1]) * 60) + (m[3] ? Number(m[3]) : 0);
    if (!minutes || minutes > 24 * 60) return false;
    out.durationMin = minutes;
    out.found.push({ kind: 'duration', text: formatDuration(minutes) });
    return true;
  });
  if (!out.durationMin)
    take(/\s(\d{1,3})\s?(m|min|mins|minutes)(?=\s)/i, (m) => {
      const minutes = Number(m[1]);
      if (!minutes) return false;
      out.durationMin = minutes;
      out.found.push({ kind: 'duration', text: formatDuration(minutes) });
      return true;
    });

  // Times: 9am, 9:30, 9:30pm, at 14:00, noon.
  take(
    /\s(?:at\s)?(\d{1,2})(?::(\d{2}))?\s?(am|pm)(?=\s)|\s(?:at\s)?([01]?\d|2[0-3]):([0-5]\d)(?=\s)|\s(noon|midday)(?=\s)/i,
    (m) => {
      let h: number;
      let min = 0;
      if (m[6]) h = 12;
      else if (m[3]) {
        h = (Number(m[1]) % 12) + (m[3].toLowerCase() === 'pm' ? 12 : 0);
        min = m[2] ? Number(m[2]) : 0;
      } else {
        h = Number(m[4]);
        min = Number(m[5]);
      }
      if (h > 23 || min > 59) return false;
      out.dueTime = `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
      out.found.push({ kind: 'time', text: formatTime(out.dueTime) });
      return true;
    }
  );

  const setDate = (key: string) => {
    out.dueDate = key;
    out.found.push({ kind: 'date', text: dueLabel({ dueDate: key, dueTime: null }, now) });
    return true;
  };
  take(/\s(today|tonight|tod)(?=\s)/i, () => setDate(dayKey(now)));
  if (!out.dueDate) take(/\s(tomorrow|tmr|tmrw)(?=\s)/i, () => setDate(dayKey(addDays(now, 1))));
  if (!out.dueDate)
    take(/\sin\s(\d{1,3})\s(day|days|week|weeks)(?=\s)/i, (m) =>
      setDate(dayKey(addDays(now, Number(m[1]) * (m[2].startsWith('week') ? 7 : 1))))
    );
  if (!out.dueDate) take(/\snext\sweek(?=\s)/i, () => setDate(dayKey(addDays(now, (8 - now.getDay()) % 7 || 7))));
  if (!out.dueDate)
    take(/\s(?:next\s|on\s)?([a-z]{3,9})(?=\s)/i, (m) => {
      const index = weekdayIndex(m[1]);
      if (index < 0) return false;
      const ahead = (index - now.getDay() + 7) % 7 || 7;
      return setDate(dayKey(addDays(now, ahead)));
    });
  if (!out.dueDate)
    take(/\s(\d{1,2})\s([a-z]{3,9})(?=\s)/i, (m) => {
      const month = monthIndex(m[2]);
      const key = month >= 0 ? upcoming(month, Number(m[1]), now) : null;
      return key ? setDate(key) : false;
    });
  if (!out.dueDate)
    take(/\s([a-z]{3,9})\s(\d{1,2})(?=\s)/i, (m) => {
      const month = monthIndex(m[1]);
      const key = month >= 0 ? upcoming(month, Number(m[2]), now) : null;
      return key ? setDate(key) : false;
    });
  if (!out.dueDate) take(/\s(\d{4}-\d{2}-\d{2})(?=\s)/, (m) => setDate(m[1]));
  // A time alone means today (or tomorrow, once it has passed).
  if (out.dueTime && !out.dueDate) {
    const [h, m] = out.dueTime.split(':').map(Number);
    const passed = now.getHours() * 60 + now.getMinutes() > h * 60 + m;
    out.dueDate = dayKey(passed ? addDays(now, 1) : now);
  }

  out.title = text.replace(/\s+/g, ' ').trim();
  return out;
}
