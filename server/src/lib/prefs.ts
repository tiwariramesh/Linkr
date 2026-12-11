import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, nowIso } from '../db/client.ts';
import { userPrefs, type UserPrefs } from '../db/schema.ts';

// The optional features a person can switch off (web/src/lib/features.ts has their labels and
// defaults). Adding one here and there is all a new feature needs.
export const FEATURE_NAMES = ['dashboard', 'graph', 'dailyNotes', 'todo'] as const;

// What writing with a text file (.md, .txt, .docx) means once someone ticks “Remember for …”: edit
// the file itself, make a new note from it, or write notes beside it.
export const DOC_FORMATS = ['md', 'txt', 'docx'] as const;
export const DOC_CHOICES = ['file', 'copy', 'beside'] as const;

// To-do planning (2.4): the working day loads are measured against (minutes), the first day of the
// week, the longest a quick task takes (minutes), and how many days ahead counts as urgent.
export const todoPrefsSchema = z.strictObject({
  capacity: z
    .number()
    .int()
    .min(30)
    .max(24 * 60),
  weekStart: z.enum(['mon', 'sun']),
  quick: z.number().int().min(1).max(60),
  urgentDays: z.number().int().min(0).max(14),
  // 2.5, notes and tasks: where a task written in a note goes ('inbox' or a list's id), and whether
  // today's note shows the day's tasks.
  noteList: z.string().regex(/^(inbox|[A-Za-z0-9_-]{1,40})$/),
  dailyTasks: z.boolean(),
  // 2.8: a [ ] line written in a note becomes a real task.
  checklistTasks: z.boolean(),
  // Finishing the weekly review saves its report as a note in Reviews.
  reviewNotes: z.boolean(),
});
export type TodoPrefs = z.infer<typeof todoPrefsSchema>;

// 2.9: what you're told about. Missing means on.
export const notifyPrefsSchema = z.strictObject({
  noteChanged: z.boolean(),
  reminders: z.boolean(),
  review: z.boolean(),
});
export type NotifyPrefs = z.infer<typeof notifyPrefsSchema>;

export const prefsPatchSchema = z.strictObject({
  notify: notifyPrefsSchema.partial().optional(),
  todo: todoPrefsSchema.partial().optional(),
  features: z.partialRecord(z.enum(FEATURE_NAMES), z.boolean()).optional(),
  // null forgets the choice for that kind of file.
  docChoice: z.partialRecord(z.enum(DOC_FORMATS), z.enum(DOC_CHOICES).nullable()).optional(),
});

// Stored choices, minus any for features that no longer exist.
export function loadPrefs(userId: string): UserPrefs {
  const row = db.select({ prefs: userPrefs.prefs }).from(userPrefs).where(eq(userPrefs.userId, userId)).get();
  const features: Partial<Record<string, boolean>> = {};
  for (const name of FEATURE_NAMES) {
    const value = row?.prefs.features?.[name];
    if (typeof value === 'boolean') features[name] = value;
  }
  const docChoice: Partial<Record<string, string>> = {};
  for (const format of DOC_FORMATS) {
    const value = row?.prefs.docChoice?.[format];
    if (value && (DOC_CHOICES as readonly string[]).includes(value)) docChoice[format] = value;
  }
  // Only stored values that are still valid; the app's defaults fill in the rest.
  const todo: Partial<TodoPrefs> = {};
  // Names the first To-do build (2.0) stored: dayMinutes is the working day, quickMinutes a quick task.
  const stored: Record<string, unknown> = { ...row?.prefs.todo };
  if (stored.dayMinutes !== undefined && stored.capacity === undefined) stored.capacity = stored.dayMinutes;
  if (stored.quickMinutes !== undefined && stored.quick === undefined) stored.quick = stored.quickMinutes;
  delete stored.dayMinutes;
  delete stored.quickMinutes;
  for (const [key, value] of Object.entries(stored)) {
    const field = todoPrefsSchema.shape[key as keyof TodoPrefs];
    if (field?.safeParse(value).success) (todo as Record<string, unknown>)[key] = value;
  }
  const notify: Partial<NotifyPrefs> = {};
  for (const [key, value] of Object.entries(row?.prefs.notify ?? {})) {
    if (typeof value === 'boolean' && key in notifyPrefsSchema.shape) notify[key as keyof NotifyPrefs] = value;
  }
  // Left out until something is remembered.
  return {
    features,
    ...(Object.keys(docChoice).length ? { docChoice } : {}),
    ...(Object.keys(todo).length ? { todo } : {}),
    ...(Object.keys(notify).length ? { notify } : {}),
  };
}

export function savePrefs(userId: string, patch: z.infer<typeof prefsPatchSchema>): UserPrefs {
  const current = loadPrefs(userId);
  const docChoice: Partial<Record<string, string>> = { ...current.docChoice };
  for (const [format, value] of Object.entries(patch.docChoice ?? {})) {
    if (value) docChoice[format] = value;
    else delete docChoice[format];
  }
  const next: UserPrefs = {
    features: { ...current.features, ...patch.features },
    ...(Object.keys(docChoice).length ? { docChoice } : {}),
    ...(current.todo || patch.todo ? { todo: { ...current.todo, ...patch.todo } } : {}),
    ...(current.notify || patch.notify ? { notify: { ...current.notify, ...patch.notify } } : {}),
  };
  const updatedAt = nowIso();
  db.insert(userPrefs)
    .values({ userId, prefs: next, updatedAt })
    .onConflictDoUpdate({ target: userPrefs.userId, set: { prefs: next, updatedAt } })
    .run();
  return next;
}
