import { taskEvents, type TaskEventKind, tasks } from '../db/schema.ts';
import type { Tx } from '../events.ts';
import { newId } from './ids.ts';

// A task's activity log (2.7): what a change did, in a few kinds a person cares about. Notes and
// link edits are left out (they change too often to be news); a renamed task, a moved day, a list
// change, a priority, ticking and finished checklist steps are kept, with focus sessions.

type TaskRow = typeof tasks.$inferSelect;
export type TaskEvent = { kind: TaskEventKind; detail: Record<string, unknown> };

export function describeTaskChange(before: TaskRow, after: TaskRow): TaskEvent[] {
  const events: TaskEvent[] = [];
  if (!before.doneAt && after.doneAt) events.push({ kind: 'done', detail: {} });
  if (before.doneAt && !after.doneAt) events.push({ kind: 'reopened', detail: {} });
  if (before.title !== after.title) events.push({ kind: 'renamed', detail: { from: before.title, to: after.title } });
  if (before.dueDate !== after.dueDate) {
    events.push({ kind: 'due', detail: { from: before.dueDate, to: after.dueDate } });
  }
  if (before.priority !== after.priority) {
    events.push({ kind: 'priority', detail: { from: before.priority, to: after.priority } });
  }
  if (before.listId !== after.listId) events.push({ kind: 'list', detail: { from: before.listId, to: after.listId } });
  if (before.assigneeId !== after.assigneeId) {
    events.push({ kind: 'assigned', detail: { from: before.assigneeId, to: after.assigneeId } });
  }
  if (before.repeat !== after.repeat)
    events.push({ kind: 'repeat', detail: { from: before.repeat, to: after.repeat } });
  const wasDone = new Set(before.checklist.filter((step) => step.done).map((step) => step.id));
  for (const step of after.checklist) {
    if (step.done && !wasDone.has(step.id)) events.push({ kind: 'step', detail: { text: step.text } });
  }
  return events;
}

export function recordTaskEvents(
  tx: Tx,
  task: Pick<TaskRow, 'id' | 'spaceId'>,
  actorId: string | null,
  events: TaskEvent[],
  at: string
) {
  for (const event of events) {
    tx.insert(taskEvents)
      .values({
        id: newId(),
        spaceId: task.spaceId,
        taskId: task.id,
        actorId,
        kind: event.kind,
        detail: event.detail,
        at,
      })
      .run();
  }
}
