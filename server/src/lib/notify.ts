import { and, eq, gt, isNotNull, isNull, like, ne, or } from 'drizzle-orm';
import { db, nowIso } from '../db/client.ts';
import { notifications, spaceMembers, tasks, user } from '../db/schema.ts';
import { notifyUser } from '../events.ts';
import { newId } from './ids.ts';
import { loadPrefs } from './prefs.ts';

// Notifications: one row per person told, carrying what it shows (so it reads right after the source
// changes), and a live nudge to their open apps.

export type NotificationKind = 'invite' | 'sent' | 'joined' | 'noteChanged';

export function notify(userId: string, kind: NotificationKind, data: Record<string, unknown>) {
  db.insert(notifications).values({ id: newId(), userId, kind, data, createdAt: nowIso() }).run();
  notifyUser(userId, { type: 'notifications' });
}

const QUIET_MS = 6 * 60 * 60 * 1000;

// Someone edited a note (or a folder's linked notes): tell the people whose open tasks were written
// in it or link to it, once per note every six hours, and never the person who made the edit.
export function notifyNoteChanged(spaceId: string, docKey: string, title: string, editorId: string) {
  const linked = db
    .select({ createdBy: tasks.createdBy })
    .from(tasks)
    .where(
      and(
        eq(tasks.spaceId, spaceId),
        isNull(tasks.doneAt),
        isNotNull(tasks.createdBy),
        ne(tasks.createdBy, editorId),
        or(
          eq(tasks.source, docKey),
          like(tasks.source, `${docKey}#%`),
          like(tasks.links, `%"${docKey}"%`),
          like(tasks.links, `%"${docKey}#%`)
        )
      )
    )
    .all();
  if (!linked.length) return;
  const counts = new Map<string, number>();
  for (const row of linked) counts.set(row.createdBy!, (counts.get(row.createdBy!) ?? 0) + 1);
  const editor = db.select({ name: user.name }).from(user).where(eq(user.id, editorId)).get();
  const since = new Date(Date.now() - QUIET_MS).toISOString();
  for (const [userId, count] of counts) {
    // Only people still in the space.
    const member = db
      .select({ userId: spaceMembers.userId })
      .from(spaceMembers)
      .where(and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.userId, userId)))
      .get();
    if (!member) continue;
    // They can switch these off in Settings > Notifications.
    if (loadPrefs(userId).notify?.noteChanged === false) continue;
    const recent = db
      .select({ id: notifications.id })
      .from(notifications)
      .where(
        and(
          eq(notifications.userId, userId),
          eq(notifications.kind, 'noteChanged'),
          gt(notifications.createdAt, since),
          like(notifications.data, `%"doc":"${docKey}"%`)
        )
      )
      .get();
    if (recent) continue;
    notify(userId, 'noteChanged', { doc: docKey, title, who: editor?.name ?? 'Someone', count, spaceId });
  }
}
