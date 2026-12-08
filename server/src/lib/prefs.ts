import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, nowIso } from '../db/client.ts';
import { userPrefs, type UserPrefs } from '../db/schema.ts';

// The optional features a person can switch off (web/src/lib/features.ts has their labels and
// defaults). Adding one here and there is all a new feature needs.
export const FEATURE_NAMES = ['dashboard', 'graph', 'dailyNotes'] as const;

// What writing with a text file (.md, .txt, .docx) means once someone ticks “Remember for …”: edit
// the file itself, make a new note from it, or write notes beside it.
export const DOC_FORMATS = ['md', 'txt', 'docx'] as const;
export const DOC_CHOICES = ['file', 'copy', 'beside'] as const;

export const prefsPatchSchema = z.strictObject({
  features: z.partialRecord(z.enum(FEATURE_NAMES), z.boolean()).optional(),
  // null forgets the choice for that kind of file.
  docChoice: z.partialRecord(z.enum(DOC_FORMATS), z.enum(DOC_CHOICES).nullable()).optional(),
  // To-do mode: the working day (capacity) and the longest "quick" task, in minutes.
  todo: z
    .strictObject({
      dayMinutes: z
        .number()
        .int()
        .min(30)
        .max(16 * 60),
      quickMinutes: z.number().int().min(1).max(60),
    })
    .partial()
    .optional(),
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
  const todo = row?.prefs.todo;
  // Left out until something is remembered.
  return {
    features,
    ...(Object.keys(docChoice).length ? { docChoice } : {}),
    ...(todo && Object.keys(todo).length ? { todo } : {}),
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
  };
  const updatedAt = nowIso();
  db.insert(userPrefs)
    .values({ userId, prefs: next, updatedAt })
    .onConflictDoUpdate({ target: userPrefs.userId, set: { prefs: next, updatedAt } })
    .run();
  return next;
}
