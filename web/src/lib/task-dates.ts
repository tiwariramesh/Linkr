// Days, times and the quick-add parser for To-do. Kept free of app imports so tests can load it
// directly (web/test/task-dates.test.ts).

import type { Repeat } from './types.ts';

export type { Repeat };

// A calendar day is 'YYYY-MM-DD' in the person's own time zone; such strings sort like the days do.
export function dayOf(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function dateOfDay(day: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(day: string, count: number): string {
  const date = dateOfDay(day);
  date.setDate(date.getDate() + count);
  return dayOf(date);
}

export const today = () => dayOf(new Date());

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

// "Today", "Tomorrow", "Yesterday", "Friday" (this week), "Mon 14 Dec", or "14 Dec 2027" further out.
export function dayLabel(day: string, from: string = today()): string {
  const diff = Math.round((dateOfDay(day).getTime() - dateOfDay(from).getTime()) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  const date = dateOfDay(day);
  if (diff > 1 && diff < 7) return date.toLocaleDateString(undefined, { weekday: 'long' });
  const sameYear = date.getFullYear() === dateOfDay(from).getFullYear();
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

// "9:30" or "14:00" as the person's clock shows it.
export function timeLabel(time: string): string {
  const [h, m] = time.split(':').map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

// 15 -> "15 min", 90 -> "1h 30m", 120 -> "2h".
export function durationLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

// ---- Repeats ----

export const BASIC_REPEATS = ['daily', 'weekdays', 'weekly', 'monthly', 'yearly'] as const;
const BASIC_LABEL: Record<(typeof BASIC_REPEATS)[number], [string, string]> = {
  daily: ['Every day', 'Daily'],
  weekdays: ['Every weekday', 'Weekdays'],
  weekly: ['Every week', 'Weekly'],
  monthly: ['Every month', 'Monthly'],
  yearly: ['Every year', 'Yearly'],
};

// 'days:3' -> ['days', 3]; null for the named repeats.
export function repeatEvery(repeat: Repeat): ['days' | 'weeks', number] | null {
  const match = /^(days|weeks):(\d+)$/.exec(repeat);
  return match ? [match[1] as 'days' | 'weeks', Number(match[2])] : null;
}

// "Every 3 days", "Every week".
export function repeatLabel(repeat: Repeat): string {
  const every = repeatEvery(repeat);
  if (every) return `Every ${every[1]} ${every[0]}`;
  return BASIC_LABEL[repeat as (typeof BASIC_REPEATS)[number]]?.[0] ?? 'Repeats';
}

// "Every 3 days" stays as it is; the named ones are one word on a row ("Weekly").
export function repeatShort(repeat: Repeat): string {
  return repeatEvery(repeat)
    ? repeatLabel(repeat)
    : (BASIC_LABEL[repeat as (typeof BASIC_REPEATS)[number]]?.[1] ?? 'Repeats');
}

// The same day of the month (or year), or the last one when that month is shorter.
function addMonths(day: string, count: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const target = new Date(y, m - 1 + count, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  return dayOf(new Date(target.getFullYear(), target.getMonth(), Math.min(d, last)));
}

function stepOnce(day: string, repeat: Repeat): string {
  const every = repeatEvery(repeat);
  if (every) return addDays(day, every[0] === 'weeks' ? every[1] * 7 : every[1]);
  switch (repeat) {
    case 'daily':
      return addDays(day, 1);
    case 'weekdays': {
      let next = addDays(day, 1);
      while ([0, 6].includes(dateOfDay(next).getDay())) next = addDays(next, 1);
      return next;
    }
    case 'weekly':
      return addDays(day, 7);
    case 'monthly':
      return addMonths(day, 1);
    case 'yearly':
      return addMonths(day, 12);
    default:
      return addDays(day, 1);
  }
}

// When a repeating task is ticked: its next day after today (a missed one isn't owed again).
export function nextDue(due: string, repeat: Repeat, from: string = today()): string {
  let next = stepOnce(due, repeat);
  // Monthly and yearly keep counting from the first day so a 31st stays the 31st where it exists.
  for (let n = 2; next <= from; n++) {
    next =
      repeat === 'monthly' || repeat === 'yearly'
        ? addMonths(due, (repeat === 'monthly' ? 1 : 12) * n)
        : stepOnce(next, repeat);
  }
  return next;
}

// ---- Quick add ----
// "Send the slides tomorrow 9:30 p1 15m #week" -> title, day, time, priority, estimate and list.

export type TokenKind = 'date' | 'time' | 'priority' | 'estimate' | 'list' | 'repeat';
export type Token = { kind: TokenKind; start: number; end: number };

export type ParsedTask = {
  title: string;
  dueDate: string | null;
  dueTime: string | null;
  priority: 1 | 2 | 3 | 4 | null;
  estimate: number | null;
  listId: string | null;
  repeat: Repeat | null;
  // Where each recognised part sits in the text, for highlighting as it is typed.
  tokens: Token[];
};

type Rule = { kind: TokenKind; re: RegExp; read: (m: RegExpExecArray, from: string) => unknown };

const lead = String.raw`(?:^|(?<=\s))(?:(?:on|by|due|at|for)\s+)?`;
// A word ends at a space, the end, or punctuation that is itself followed by one (not "Monday.com").
const end = String.raw`(?=$|\s|[,.;!?](?:\s|$))`;
const monthRe = String.raw`(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?`;

// The next time a day and month come round (this year, or next if it has passed).
function nextDate(from: string, month: number, date: number, year?: number): string | null {
  const base = dateOfDay(from);
  const make = (y: number) => {
    const d = new Date(y, month, date);
    return d.getMonth() === month ? dayOf(d) : null;
  };
  if (year) return make(year);
  const thisYear = make(base.getFullYear());
  if (thisYear && thisYear >= from) return thisYear;
  return make(base.getFullYear() + 1);
}

function toTime(hour: number, minute: number, meridiem?: string): string | null {
  let h = hour;
  if (meridiem) {
    if (h < 1 || h > 12) return null;
    if (meridiem.startsWith('p') && h !== 12) h += 12;
    if (meridiem.startsWith('a') && h === 12) h = 0;
  }
  if (h > 23 || minute > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

const RULES: Rule[] = [
  // Repeats go first, so "every Monday" isn't read as just Monday. "Every 3 days", "every other week":
  {
    kind: 'repeat',
    re: new RegExp(`${lead}every (\\d{1,2}|other) (day|days|week|weeks)${end}`, 'gi'),
    read: (m) => {
      const count = m[1].toLowerCase() === 'other' ? 2 : Number(m[1]);
      const unit = m[2].toLowerCase().startsWith('week') ? 'weeks' : 'days';
      if (count < 1) return null;
      if (count === 1) return { repeat: unit === 'weeks' ? 'weekly' : 'daily' };
      return { repeat: `${unit}:${count}` };
    },
  },
  {
    kind: 'repeat',
    re: new RegExp(
      `${lead}(?:every (day|weekday|week|month|year)|(daily|weekdays|weekly|monthly|yearly|annually))${end}`,
      'gi'
    ),
    read: (m) => {
      const word = (m[1] ?? m[2]).toLowerCase();
      const map: Record<string, Repeat> = {
        day: 'daily',
        daily: 'daily',
        weekday: 'weekdays',
        weekdays: 'weekdays',
        week: 'weekly',
        weekly: 'weekly',
        month: 'monthly',
        monthly: 'monthly',
        year: 'yearly',
        yearly: 'yearly',
        annually: 'yearly',
      };
      return { repeat: map[word] };
    },
  },
  {
    kind: 'repeat',
    re: new RegExp(`${lead}every (sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|sday|urday)?${end}`, 'gi'),
    // Weekly, starting on the coming one.
    read: (m, from) => {
      const target = WEEKDAYS.findIndex((day) => day.startsWith(m[1].toLowerCase().slice(0, 3)));
      return { repeat: 'weekly', date: addDays(from, (target - dateOfDay(from).getDay() + 7) % 7 || 7) };
    },
  },
  { kind: 'date', re: new RegExp(`${lead}(today|tod)${end}`, 'gi'), read: (_m, from) => from },
  { kind: 'date', re: new RegExp(`${lead}(tomorrow|tmrw?)${end}`, 'gi'), read: (_m, from) => addDays(from, 1) },
  {
    kind: 'date',
    re: new RegExp(`${lead}next week${end}`, 'gi'),
    // The Monday after this week.
    read: (_m, from) => addDays(from, (8 - dateOfDay(from).getDay()) % 7 || 7),
  },
  {
    kind: 'date',
    re: new RegExp(`${lead}in (\\d{1,3}) (day|days|week|weeks)${end}`, 'gi'),
    read: (m, from) => addDays(from, Number(m[1]) * (m[2].startsWith('week') ? 7 : 1)),
  },
  {
    kind: 'date',
    re: new RegExp(
      `${lead}(next )?(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|sday|urday)?${end}`,
      'gi'
    ),
    // The coming one (a week on if it is today); "next Friday" also means the coming Friday.
    read: (m, from) => {
      const target = WEEKDAYS.findIndex((day) => day.startsWith(m[2].toLowerCase().slice(0, 3)));
      const diff = (target - dateOfDay(from).getDay() + 7) % 7 || 7;
      return addDays(from, diff);
    },
  },
  {
    kind: 'date',
    re: new RegExp(`${lead}(\\d{4})-(\\d{2})-(\\d{2})${end}`, 'gi'),
    read: (m) => nextDate('0000-01-01', Number(m[2]) - 1, Number(m[3]), Number(m[1])),
  },
  {
    kind: 'date',
    re: new RegExp(`${lead}(\\d{1,2})(?:st|nd|rd|th)? ${monthRe}(?: (\\d{4}))?${end}`, 'gi'),
    read: (m, from) =>
      nextDate(from, MONTHS.indexOf(m[2].toLowerCase()), Number(m[1]), m[3] ? Number(m[3]) : undefined),
  },
  {
    kind: 'date',
    re: new RegExp(`${lead}${monthRe} (\\d{1,2})(?:st|nd|rd|th)?(?:,? (\\d{4}))?${end}`, 'gi'),
    read: (m, from) =>
      nextDate(from, MONTHS.indexOf(m[1].toLowerCase()), Number(m[2]), m[3] ? Number(m[3]) : undefined),
  },
  {
    kind: 'time',
    re: new RegExp(`${lead}(\\d{1,2})(?::(\\d{2}))? ?(am|pm|a\\.m\\.|p\\.m\\.)${end}`, 'gi'),
    read: (m) => toTime(Number(m[1]), Number(m[2] ?? 0), m[3].toLowerCase()),
  },
  {
    kind: 'time',
    re: new RegExp(`${lead}(\\d{1,2}):(\\d{2})${end}`, 'gi'),
    read: (m) => toTime(Number(m[1]), Number(m[2])),
  },
  { kind: 'priority', re: new RegExp(`(?:^|(?<=\\s))p([1-4])${end}`, 'gi'), read: (m) => Number(m[1]) },
  {
    kind: 'estimate',
    re: new RegExp(`${lead}(\\d{1,2})h(?:ours?)? ?(\\d{1,2}) ?m(?:in(?:ute)?s?)?${end}`, 'gi'),
    read: (m) => Number(m[1]) * 60 + Number(m[2]),
  },
  {
    kind: 'estimate',
    re: new RegExp(`${lead}(\\d+(?:\\.\\d+)?) ?(h|hr|hrs|hour|hours|m|min|mins|minute|minutes)${end}`, 'gi'),
    read: (m) => {
      const minutes = m[2].startsWith('h') ? Number(m[1]) * 60 : Number(m[1]);
      return minutes >= 1 ? Math.round(minutes) : null;
    },
  },
];

export function parseTask(
  text: string,
  lists: { id: string; title: string }[] = [],
  from: string = today()
): ParsedTask {
  const result: ParsedTask = {
    title: '',
    dueDate: null,
    dueTime: null,
    priority: null,
    estimate: null,
    listId: null,
    repeat: null,
    tokens: [],
  };
  const taken: Token[] = [];
  const free = (start: number, stop: number) => taken.every((t) => stop <= t.start || start >= t.end);
  const seen = new Set<TokenKind>();

  // A list: "#" and the start of its name, as many words of it as were typed ("#kyoto", "#week 3").
  const hash = /(?:^|(?<=\s))#(?=\S)/g;
  for (let m = hash.exec(text); m && !seen.has('list'); m = hash.exec(text)) {
    const after = text.slice(m.index + 1);
    const lower = after.toLowerCase();
    let best: { id: string; length: number } | null = null;
    for (const word of after.matchAll(/\S+/g)) {
      const length = word.index + word[0].length;
      const typed = lower.slice(0, length);
      const list = lists.find((candidate) => candidate.title.toLowerCase().startsWith(typed));
      if (!list) break;
      best = { id: list.id, length };
    }
    if (!best) continue;
    taken.push({ kind: 'list', start: m.index, end: m.index + 1 + best.length });
    result.listId = best.id;
    seen.add('list');
  }

  for (const rule of RULES) {
    if (seen.has(rule.kind)) continue;
    rule.re.lastIndex = 0;
    for (let m = rule.re.exec(text); m; m = rule.re.exec(text)) {
      const start = m.index;
      const stop = start + m[0].length;
      if (!free(start, stop)) continue;
      const value = rule.read(m, from);
      if (value === null || value === undefined) continue;
      taken.push({ kind: rule.kind, start, end: stop });
      seen.add(rule.kind);
      if (rule.kind === 'date') result.dueDate = value as string;
      if (rule.kind === 'time') result.dueTime = value as string;
      if (rule.kind === 'priority') result.priority = value as 1 | 2 | 3 | 4;
      if (rule.kind === 'estimate') result.estimate = value as number;
      if (rule.kind === 'repeat') {
        const { repeat, date } = value as { repeat: Repeat; date?: string };
        result.repeat = repeat;
        if (date) {
          result.dueDate = date;
          seen.add('date');
        }
      }
      break;
    }
  }

  // A time without a day means today; so does a repeat (it needs a day to move on from).
  if ((result.dueTime || result.repeat) && !result.dueDate) result.dueDate = from;

  taken.sort((a, b) => a.start - b.start);
  let title = '';
  let at = 0;
  for (const token of taken) {
    title += text.slice(at, token.start);
    at = token.end;
  }
  title += text.slice(at);
  result.title = title
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;!?])/g, '$1')
    .trim();
  // Never let the parse eat the whole title: then the words were the title.
  if (!result.title) result.title = text.trim();
  result.tokens = taken;
  return result;
}
