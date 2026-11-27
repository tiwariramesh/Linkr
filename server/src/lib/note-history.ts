import crypto from 'node:crypto';
import { and, desc, eq, sql } from 'drizzle-orm';
import { db, nowIso } from '../db/client.ts';
import { folders, items, noteVersions } from '../db/schema.ts';
import type { Tx } from '../events.ts';
import type { DocKind } from './note-index.ts';

// Note history: earlier versions of every note (items' notes and folders' session notes; private
// drafts are left out). mutate() in events.ts calls recordVersion for each item or folder a write
// touches, so every way a note changes (typing, Ask AI, run again, restoring) leaves a version.
//
// Each version is the note as it stood after a save. Saves fold into the newest version while it is
// the same person writing, its window (WINDOW_MS, five minutes) hasn't run out and the change isn't
// a big one, so steady typing makes about one version per note every five minutes rather than one
// per keystroke-pause. A big change (pasting or deleting a lot) always starts a new version, so the
// note just before it is kept as it was.
//
// What is kept: the newest RECENT versions as they are; older ones thinned to the last of each day;
// at most MAX versions a note. The note just before a restore, and just before it went to the Trash,
// is never thinned. Versions go with the note when it is deleted for good.

// Tests shorten the window to see coalescing end without waiting five minutes.
const WINDOW_MS = Number(process.env.NOTE_HISTORY_WINDOW_MS) || 5 * 60 * 1000;
const RECENT = 50;
const MAX = 100;
// A change of at least this many characters, and a quarter of the note, is a big one.
const BIG_CHANGE = 1000;

const hashOf = (body: string) => crypto.createHash('sha1').update(body).digest('base64url');

function readDoc(tx: Tx, kind: DocKind, id: string) {
  return kind === 'item'
    ? tx
        .select({ spaceId: items.spaceId, body: items.body, notes: items.notes, deletedAt: items.deletedAt })
        .from(items)
        .where(eq(items.id, id))
        .get()
    : tx
        .select({ spaceId: folders.spaceId, body: folders.body, notes: folders.notes, deletedAt: folders.deletedAt })
        .from(folders)
        .where(eq(folders.id, id))
        .get();
}

function latestVersion(tx: Tx, kind: DocKind, id: string) {
  return tx
    .select({
      id: noteVersions.id,
      hash: noteVersions.hash,
      body: noteVersions.body,
      size: noteVersions.size,
      authorId: noteVersions.authorId,
      startedAt: noteVersions.startedAt,
      sealed: noteVersions.sealed,
      kept: noteVersions.kept,
    })
    .from(noteVersions)
    .where(and(eq(noteVersions.docKind, kind), eq(noteVersions.docId, id)))
    .orderBy(desc(noteVersions.id))
    .limit(1)
    .get();
}

export type VersionOptions = { reason?: 'edit' | 'restore'; restoredFrom?: number };

/** Saves the note's current body as a version, folding it into the newest one where it can. */
export function recordVersion(tx: Tx, kind: DocKind, id: string, actorId: string | null, options: VersionOptions = {}) {
  const doc = readDoc(tx, kind, id);
  if (!doc) {
    // Deleted for good: its history goes with it.
    tx.delete(noteVersions)
      .where(and(eq(noteVersions.docKind, kind), eq(noteVersions.docId, id)))
      .run();
    return;
  }
  const last = latestVersion(tx, kind, id);
  // In the Trash: the note as it went in stays in its history, whatever happens after.
  if (doc.deletedAt) {
    if (last && !(last.sealed && last.kept)) {
      tx.update(noteVersions).set({ sealed: true, kept: true }).where(eq(noteVersions.id, last.id)).run();
    }
  }
  if (!doc.body) return;
  const hash = hashOf(doc.body);
  if (last) {
    // Versions the migration made have no hash yet.
    const lastHash = last.hash || hashOf(last.body);
    if (!last.hash) tx.update(noteVersions).set({ hash: lastHash }).where(eq(noteVersions.id, last.id)).run();
    if (lastHash === hash) return;
  }
  const now = nowIso();
  const reason = options.reason ?? 'edit';
  const size = doc.body.length;
  const big = last ? Math.abs(size - last.size) >= Math.max(BIG_CHANGE, last.size / 4) : false;
  const fold =
    last &&
    reason === 'edit' &&
    !last.sealed &&
    !big &&
    last.authorId === actorId &&
    Date.now() - Date.parse(last.startedAt) < WINDOW_MS;
  if (fold) {
    tx.update(noteVersions)
      .set({ body: doc.body, notes: doc.notes, hash, size, savedAt: now })
      .where(eq(noteVersions.id, last.id))
      .run();
    return;
  }
  tx.insert(noteVersions)
    .values({
      spaceId: doc.spaceId,
      docKind: kind,
      docId: id,
      body: doc.body,
      notes: doc.notes,
      hash,
      size,
      authorId: actorId,
      startedAt: now,
      savedAt: now,
      reason,
      restoredFrom: options.restoredFrom ?? null,
      // A restored version stays exactly as restored; the next edit starts a new one.
      sealed: reason === 'restore',
    })
    .run();
  thin(tx, kind, id);
}

/** Before a restore: the note as it is now is kept, and nothing more folds into it. */
export function keepLatestVersion(tx: Tx, kind: DocKind, id: string) {
  const last = latestVersion(tx, kind, id);
  if (last) tx.update(noteVersions).set({ sealed: true, kept: true }).where(eq(noteVersions.id, last.id)).run();
}

// Past the newest RECENT, one version a day (the day's last) plus the kept ones; never more than MAX.
function thin(tx: Tx, kind: DocKind, id: string) {
  const rows = tx
    .select({ id: noteVersions.id, savedAt: noteVersions.savedAt, kept: noteVersions.kept })
    .from(noteVersions)
    .where(and(eq(noteVersions.docKind, kind), eq(noteVersions.docId, id)))
    .orderBy(desc(noteVersions.id))
    .all();
  if (rows.length <= RECENT) return;
  const drop: number[] = [];
  const days = new Set<string>();
  let left = 0;
  rows.forEach((row, index) => {
    const day = row.savedAt.slice(0, 10);
    const keep = index < RECENT || row.kept || !days.has(day);
    days.add(day);
    if (keep && left < MAX) left++;
    else drop.push(row.id);
  });
  for (let i = 0; i < drop.length; i += 500) {
    const ids = drop.slice(i, i + 500);
    tx.run(sql`DELETE FROM note_versions WHERE id IN (${sql.join(ids, sql`, `)})`);
  }
}

// On start: history of notes that are gone (deleted outside the app) goes too.
export function pruneOrphanVersions() {
  db.run(sql`DELETE FROM note_versions WHERE (doc_kind = 'item' AND doc_id NOT IN (SELECT id FROM items))
    OR (doc_kind = 'folder' AND doc_id NOT IN (SELECT id FROM folders))`);
}
