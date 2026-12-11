import { and, eq, gt, isNotNull, isNull, like, ne, or } from 'drizzle-orm';
import { db, nowIso } from '../db/client.ts';
import { notifications, spaceMembers, tasks, user } from '../db/schema.ts';
import { notifyUser } from '../events.ts';
import { newId } from './ids.ts';
import { loadPrefs } from './prefs.ts';

// Notifications: one row per person told, carrying what it shows (so it reads right after the source
// changes), and a live nudge to their open apps.

export type NotificationKind = 'invite' | 'sent' | 'joined' | 'noteChanged' | 'assigned' | 'mention';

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

// ---- @mentions in notes (2.10) ----

type Node = { type?: string; text?: string; props?: Record<string, unknown>; content?: unknown; children?: unknown };

// Who a note mentions ({ type: 'mention', props: { userId } } inline content), each with the text of
// the block they're mentioned in, for the notification.
export function mentionsIn(body: string | null): Map<string, string> {
  const found = new Map<string, string>();
  if (!body || !body.includes('"mention"')) return found;
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return found;
  }
  const textOf = (content: unknown): string =>
    Array.isArray(content)
      ? content
          .map((part: Node) =>
            part.type === 'mention'
              ? `@${String(part.props?.label ?? '')}`
              : part.type === 'ref'
                ? String(part.props?.label ?? '')
                : (part.text ?? textOf(part.content))
          )
          .join('')
      : '';
  const visit = (value: unknown, depth: number) => {
    if (depth > 60 || !value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      for (const entry of value) visit(entry, depth + 1);
      return;
    }
    const node = value as Node;
    if (Array.isArray(node.content)) {
      for (const part of node.content as Node[]) {
        const userId = part?.type === 'mention' ? part.props?.userId : undefined;
        if (typeof userId === 'string' && !found.has(userId)) found.set(userId, textOf(node.content).slice(0, 200));
      }
    }
    for (const inner of Object.values(node)) visit(inner, depth + 1);
  };
  visit(parsed, 0);
  return found;
}

// People newly mentioned in a note hear about it, if they're in its space (never the writer).
export function notifyMentions(
  spaceId: string,
  docKey: string,
  title: string,
  body: string | null | undefined,
  before: string | null | undefined,
  writer: { id: string; name: string }
) {
  if (!body) return;
  const now = mentionsIn(body);
  if (!now.size) return;
  const already = mentionsIn(before ?? null);
  for (const [userId, excerpt] of now) {
    if (already.has(userId) || userId === writer.id) continue;
    const member = db
      .select({ userId: spaceMembers.userId })
      .from(spaceMembers)
      .where(and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.userId, userId)))
      .get();
    if (!member) continue;
    notify(userId, 'mention', { doc: docKey, title, from: writer.name, excerpt, spaceId });
  }
}
