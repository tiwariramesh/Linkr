import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, nowIso } from '../db/client.ts';
import { userPrefs, type UserPrefs } from '../db/schema.ts';

// The optional features a person can switch off (web/src/lib/features.ts has their labels and
// defaults). Adding one here and there is all a new feature needs.
export const FEATURE_NAMES = ['dashboard', 'graph', 'dailyNotes'] as const;

export const prefsPatchSchema = z.strictObject({
  features: z.partialRecord(z.enum(FEATURE_NAMES), z.boolean()).optional(),
});

// Stored choices, minus any for features that no longer exist.
export function loadPrefs(userId: string): UserPrefs {
  const row = db.select({ prefs: userPrefs.prefs }).from(userPrefs).where(eq(userPrefs.userId, userId)).get();
  const features: Partial<Record<string, boolean>> = {};
  for (const name of FEATURE_NAMES) {
    const value = row?.prefs.features?.[name];
    if (typeof value === 'boolean') features[name] = value;
  }
  return { features };
}

export function savePrefs(userId: string, patch: z.infer<typeof prefsPatchSchema>): UserPrefs {
  const current = loadPrefs(userId);
  const next: UserPrefs = { features: { ...current.features, ...patch.features } };
  const updatedAt = nowIso();
  db.insert(userPrefs)
    .values({ userId, prefs: next, updatedAt })
    .onConflictDoUpdate({ target: userPrefs.userId, set: { prefs: next, updatedAt } })
    .run();
  return next;
}
