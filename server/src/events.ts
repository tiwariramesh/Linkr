import { db, nowIso } from './db/client.ts';
import { changes } from './db/schema.ts';
import { memberIds } from './lib/access.ts';
import { recordVersion } from './lib/note-history.ts';
import { reindexNote } from './lib/note-index.ts';

// Every write records which rows it touched in the `changes` log, then pings the space's members.
// Their devices fetch everything after the last sequence number they saw.

export type Entity = 'space' | 'folder' | 'item' | 'tag' | 'highlight' | 'task' | 'taskList';
// `spaceId` logs the change in another space than mutate()'s own (moving content between spaces).
export type Change = { entity: Entity; id: string; op?: 'upsert' | 'delete'; spaceId?: string };
// What a signed-in tab hears about over /api/events: a space it can see changed, or something about
// the account itself (notifications, which spaces it belongs to, its private drafts).
export type UserEvent =
  | { type: 'change'; spaceId: string; seq: number }
  | { type: 'notifications' }
  | { type: 'spaces' }
  | { type: 'prefs' }
  | { type: 'draft'; folderId: string };

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Listener = (event: UserEvent) => void;

const listeners = new Map<string, Set<Listener>>();

export function subscribe(userId: string, listener: Listener) {
  let set = listeners.get(userId);
  if (!set) {
    set = new Set();
    listeners.set(userId, set);
  }
  set.add(listener);
  return () => {
    set.delete(listener);
    if (set.size === 0) listeners.delete(userId);
  };
}

export function notifySpace(spaceId: string, seq: number) {
  for (const userId of memberIds(spaceId)) notifyUser(userId, { type: 'change', spaceId, seq });
}

export function notifyUser(userId: string, event: UserEvent) {
  for (const listener of listeners.get(userId) ?? []) listener(event);
}

/**
 * Runs `work` in a transaction and logs the rows it reports through `touch`.
 * Returns whatever `work` returns.
 */
export function mutate<T>(spaceId: string, actorId: string | null, work: (tx: Tx, touch: (c: Change) => void) => T): T {
  const lastSeq = new Map<string, number>();
  const result = db.transaction((tx) => {
    const touched: Change[] = [];
    const value = work(tx, (change) => touched.push(change));
    // Notes that may have changed: keep links and backlinks in step, in the same transaction.
    const notes = new Set(
      touched
        .filter((change) => change.entity === 'item' || change.entity === 'folder')
        .map((c) => `${c.entity}:${c.id}`)
    );
    for (const key of notes) {
      const [kind, id] = key.split(':') as ['item' | 'folder', string];
      reindexNote(tx, kind, id);
      // And their history (see lib/note-history.ts).
      recordVersion(tx, kind, id, actorId);
    }
    const at = nowIso();
    for (const change of touched) {
      const row = tx
        .insert(changes)
        .values({
          spaceId: change.spaceId ?? spaceId,
          entity: change.entity,
          entityId: change.id,
          op: change.op ?? 'upsert',
          actorId,
          at,
        })
        .returning({ seq: changes.seq })
        .get();
      lastSeq.set(change.spaceId ?? spaceId, row.seq);
    }
    return value;
  });
  for (const [space, seq] of lastSeq) notifySpace(space, seq);
  return result;
}
