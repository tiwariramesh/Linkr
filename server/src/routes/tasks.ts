import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { generateKeyBetween } from 'fractional-indexing';
import { Hono } from 'hono';
import { z } from 'zod';
import { db, nowIso } from '../db/client.ts';
import { folders, items, spaceMembers, TASK_REPEATS, taskEvents, taskLists, tasks, user } from '../db/schema.ts';
import { notify } from '../lib/notify.ts';
import { describeTaskChange, recordTaskEvents } from '../lib/task-events.ts';
import { mutate, type Tx } from '../events.ts';
import { HttpError, parseInput, type AppEnv } from '../http.ts';
import { assertListInSpace, loadTask, loadTaskList, requireRole } from '../lib/access.ts';
import { taskListWire, taskWire } from '../lib/data.ts';
import { idSchema, newId } from '../lib/ids.ts';
import { isValidPosition } from '../lib/positions.ts';
import { colorSchema } from './spaces.ts';

// To-do (2.3): tasks and the lists they sit in. Both live in a space, so its editors can change
// them and its viewers can read them, and every change syncs like folders and items do.

const title = z.string().trim().min(1, 'A task needs a title').max(500, 'That title is too long');
const listTitle = z.string().trim().min(1, 'A list needs a name').max(120, 'That name is too long');
// A calendar day and a time on it, as the person sees them (no time zone: "Friday" stays Friday).
const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-31')
  .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), 'Not a real date');
const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 09:30');
const positionSchema = z.string().max(200).refine(isValidPosition, 'Invalid position');
// Something in Notes, written like links inside notes: "item:<id>" or "folder:<id>", maybe "#<block>".
const targetSchema = z
  .string()
  .regex(/^(item|folder):[A-Za-z0-9_-]{1,40}(#[A-Za-z0-9_-]{1,64})?$/, 'Not a link to a note');

const taskFields = z.object({
  title,
  notes: z.string().max(100_000, 'Those notes are too long'),
  listId: idSchema.nullable(),
  priority: z.number().int().min(1).max(4),
  dueDate: dateSchema.nullable(),
  dueTime: timeSchema.nullable(),
  estimate: z
    .number()
    .int()
    .min(1)
    .max(24 * 60 * 7)
    .nullable(),
  position: positionSchema,
  checklist: z
    .array(
      z.object({
        id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
        text: z.string().max(500, 'That step is too long'),
        done: z.boolean(),
      })
    )
    .max(200, 'That checklist is too long'),
  repeat: z
    .union([z.enum(TASK_REPEATS), z.string().regex(/^(days|weeks):([2-9]|[1-9]\d)$/, 'Repeat every 2 to 99 days or weeks')])
    .nullable(),
  remindTime: timeSchema.nullable(),
  assigneeId: idSchema.nullable(),
  links: z
    .array(targetSchema)
    .max(30, 'That is too many links')
    .transform((list) => [...new Set(list)]),
  source: targetSchema.nullable(),
});

// New tasks and lists go to the end of theirs.
function taskPositionAtEnd(tx: Tx, spaceId: string, listId: string | null) {
  const last = tx
    .select({ position: tasks.position })
    .from(tasks)
    .where(and(eq(tasks.spaceId, spaceId), listId ? eq(tasks.listId, listId) : isNull(tasks.listId)))
    .orderBy(desc(tasks.position))
    .limit(1)
    .get();
  return generateKeyBetween(last?.position || null, null);
}

function listPositionAtEnd(tx: Tx, spaceId: string) {
  const last = tx
    .select({ position: taskLists.position })
    .from(taskLists)
    .where(eq(taskLists.spaceId, spaceId))
    .orderBy(desc(taskLists.position))
    .limit(1)
    .get();
  return generateKeyBetween(last?.position || null, null);
}

// Links and the note a task came from must be in the task's own space (a link into another space
// would show its title to people who can't open it).
function assertTargetsInSpace(spaceId: string, targets: (string | null | undefined)[]) {
  const refs = targets
    .filter((target): target is string => !!target)
    .map((target) => target.split('#')[0].split(':') as ['item' | 'folder', string]);
  if (!refs.length) return;
  const itemIds = [...new Set(refs.filter(([kind]) => kind === 'item').map(([, id]) => id))];
  const folderIds = [...new Set(refs.filter(([kind]) => kind === 'folder').map(([, id]) => id))];
  const found =
    (itemIds.length
      ? db
          .select({ id: items.id })
          .from(items)
          .where(and(inArray(items.id, itemIds), eq(items.spaceId, spaceId)))
          .all().length
      : 0) +
    (folderIds.length
      ? db
          .select({ id: folders.id })
          .from(folders)
          .where(and(inArray(folders.id, folderIds), eq(folders.spaceId, spaceId)))
          .all().length
      : 0);
  if (found !== itemIds.length + folderIds.length) throw new HttpError(422, 'A linked page is not in this space');
}

// A time only means something on a day.
function checkDue(
  dueDate: string | null | undefined,
  dueTime: string | null | undefined,
  remindTime?: string | null | undefined
) {
  if (dueTime && !dueDate) throw new HttpError(422, 'Pick a day for that time');
  if (remindTime && !dueDate) throw new HttpError(422, 'Pick a day to be reminded on');
}

// A task can only be given to someone in its space.
function assertAssignee(spaceId: string, userId: string | null | undefined) {
  if (!userId) return;
  const member = db
    .select({ userId: spaceMembers.userId })
    .from(spaceMembers)
    .where(and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.userId, userId)))
    .get();
  if (!member) throw new HttpError(422, 'That person isn’t in this space');
}

// Tells someone a task was given to them (not when they gave it to themselves).
function notifyAssigned(
  task: { id: string; spaceId: string; title: string; dueDate: string | null },
  to: string,
  from: { id: string; name: string }
) {
  if (to === from.id) return;
  notify(to, 'assigned', {
    taskId: task.id,
    spaceId: task.spaceId,
    title: task.title,
    due: task.dueDate,
    from: from.name,
  });
}

const getTask = (id: string) => taskWire(db.select().from(tasks).where(eq(tasks.id, id)).get()!);
const getList = (id: string) => taskListWire(db.select().from(taskLists).where(eq(taskLists.id, id)).get()!);

export const taskRoutes = new Hono<AppEnv>()
  .post('/tasks', async (c) => {
    const userId = c.var.user.id;
    const input = parseInput(
      taskFields.partial().extend({ id: idSchema.optional(), spaceId: idSchema, title, done: z.boolean().optional() }),
      await c.req.json()
    );
    requireRole(userId, input.spaceId, 'editor');
    const listId = input.listId ?? null;
    assertListInSpace(listId, input.spaceId);
    checkDue(input.dueDate, input.dueTime, input.remindTime);
    assertTargetsInSpace(input.spaceId, [...(input.links ?? []), input.source]);
    assertAssignee(input.spaceId, input.assigneeId);
    const id = input.id ?? newId();
    if (db.select({ id: tasks.id }).from(tasks).where(eq(tasks.id, id)).get()) {
      throw new HttpError(409, 'A task with this ID already exists');
    }
    const now = nowIso();
    mutate(input.spaceId, userId, (tx, touch) => {
      tx.insert(tasks)
        .values({
          id,
          spaceId: input.spaceId,
          listId,
          title: input.title,
          notes: input.notes ?? '',
          priority: input.priority ?? 4,
          dueDate: input.dueDate ?? null,
          dueTime: input.dueTime ?? null,
          estimate: input.estimate ?? null,
          checklist: input.checklist ?? [],
          repeat: input.repeat ?? null,
          links: input.links ?? [],
          source: input.source ?? null,
          remindTime: input.dueDate ? (input.remindTime ?? null) : null,
          assigneeId: input.assigneeId ?? null,
          doneAt: input.done ? now : null,
          position: input.position ?? taskPositionAtEnd(tx, input.spaceId, listId),
          createdBy: userId,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      recordTaskEvents(
        tx,
        { id, spaceId: input.spaceId },
        userId,
        [{ kind: 'created', detail: input.source ? { source: input.source } : {} }],
        now
      );
      touch({ entity: 'task', id });
    });
    const made = getTask(id);
    if (made.assigneeId) notifyAssigned(made, made.assigneeId, c.var.user);
    return c.json(made, 201);
  })
  .patch('/tasks/:id', async (c) => {
    const task = loadTask(c.var.user.id, c.req.param('id'), 'editor');
    const { done, ...input } = parseInput(
      taskFields.partial().extend({ done: z.boolean().optional() }),
      await c.req.json()
    );
    if (input.listId !== undefined) assertListInSpace(input.listId, task.spaceId);
    assertTargetsInSpace(task.spaceId, [...(input.links ?? []), input.source]);
    const dueDate = input.dueDate === undefined ? task.dueDate : input.dueDate;
    // Clearing the day clears its time and reminder too.
    if (input.dueDate === null && input.dueTime === undefined) input.dueTime = null;
    if (input.dueDate === null && input.remindTime === undefined) input.remindTime = null;
    checkDue(
      dueDate,
      input.dueTime === undefined ? task.dueTime : input.dueTime,
      input.remindTime === undefined ? task.remindTime : input.remindTime
    );
    assertAssignee(task.spaceId, input.assigneeId);
    const now = nowIso();
    mutate(task.spaceId, c.var.user.id, (tx, touch) => {
      const movedList = input.listId !== undefined && input.listId !== task.listId;
      tx.update(tasks)
        .set({
          ...input,
          // Moved to another list without a place in it: the end of that list.
          ...(movedList && !input.position ? { position: taskPositionAtEnd(tx, task.spaceId, input.listId!) } : {}),
          // Ticking keeps the first time it was done; unticking clears it.
          ...(done === undefined ? {} : { doneAt: done ? (task.doneAt ?? now) : null }),
          updatedAt: now,
        })
        .where(eq(tasks.id, task.id))
        .run();
      const after = tx.select().from(tasks).where(eq(tasks.id, task.id)).get()!;
      recordTaskEvents(tx, task, c.var.user.id, describeTaskChange(task, after), now);
      touch({ entity: 'task', id: task.id });
    });
    const saved = getTask(task.id);
    if (input.assigneeId && input.assigneeId !== task.assigneeId) notifyAssigned(saved, input.assigneeId, c.var.user);
    return c.json(saved);
  })
  // A focus session finished on this task: its minutes count towards the time spent.
  .post('/tasks/:id/focus', async (c) => {
    const task = loadTask(c.var.user.id, c.req.param('id'), 'editor');
    const { minutes } = parseInput(z.object({ minutes: z.number().int().min(1).max(240) }), await c.req.json());
    const now = nowIso();
    mutate(task.spaceId, c.var.user.id, (tx, touch) => {
      tx.update(tasks)
        .set({ spent: sql`${tasks.spent} + ${minutes}`, updatedAt: now })
        .where(eq(tasks.id, task.id))
        .run();
      recordTaskEvents(tx, task, c.var.user.id, [{ kind: 'focus', detail: { minutes } }], now);
      touch({ entity: 'task', id: task.id });
    });
    return c.json(getTask(task.id));
  })
  // The activity log, newest first; anyone who can see the task can read it.
  .get('/tasks/:id/events', (c) => {
    const task = loadTask(c.var.user.id, c.req.param('id'), 'viewer');
    const rows = db
      .select({
        id: taskEvents.id,
        kind: taskEvents.kind,
        detail: taskEvents.detail,
        at: taskEvents.at,
        actorId: taskEvents.actorId,
        actorName: user.name,
      })
      .from(taskEvents)
      .leftJoin(user, eq(user.id, taskEvents.actorId))
      .where(eq(taskEvents.taskId, task.id))
      // Events from one change share a time; rowid keeps the order they were written in.
      .orderBy(desc(taskEvents.at), desc(sql`${taskEvents}.rowid`))
      .limit(100)
      .all();
    return c.json(rows);
  })
  .delete('/tasks/:id', (c) => {
    const task = loadTask(c.var.user.id, c.req.param('id'), 'editor');
    mutate(task.spaceId, c.var.user.id, (tx, touch) => {
      tx.delete(tasks).where(eq(tasks.id, task.id)).run();
      touch({ entity: 'task', id: task.id, op: 'delete' });
    });
    return c.body(null, 204);
  })
  .post('/task-lists', async (c) => {
    const userId = c.var.user.id;
    const input = parseInput(
      z.object({
        id: idSchema.optional(),
        spaceId: idSchema,
        title: listTitle,
        color: colorSchema.nullable().optional(),
        position: positionSchema.optional(),
      }),
      await c.req.json()
    );
    requireRole(userId, input.spaceId, 'editor');
    const id = input.id ?? newId();
    if (db.select({ id: taskLists.id }).from(taskLists).where(eq(taskLists.id, id)).get()) {
      throw new HttpError(409, 'A list with this ID already exists');
    }
    const now = nowIso();
    mutate(input.spaceId, userId, (tx, touch) => {
      tx.insert(taskLists)
        .values({
          id,
          spaceId: input.spaceId,
          title: input.title,
          color: input.color ?? null,
          position: input.position ?? listPositionAtEnd(tx, input.spaceId),
          createdBy: userId,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      touch({ entity: 'taskList', id });
    });
    return c.json(getList(id), 201);
  })
  .patch('/task-lists/:id', async (c) => {
    const list = loadTaskList(c.var.user.id, c.req.param('id'), 'editor');
    const input = parseInput(
      z.object({ title: listTitle, color: colorSchema.nullable(), position: positionSchema }).partial(),
      await c.req.json()
    );
    mutate(list.spaceId, c.var.user.id, (tx, touch) => {
      tx.update(taskLists)
        .set({ ...input, updatedAt: nowIso() })
        .where(eq(taskLists.id, list.id))
        .run();
      touch({ entity: 'taskList', id: list.id });
    });
    return c.json(getList(list.id));
  })
  // The list goes; its tasks stay, in the To-do inbox (reported as changed so devices move them).
  .delete('/task-lists/:id', (c) => {
    const list = loadTaskList(c.var.user.id, c.req.param('id'), 'editor');
    const inList = db.select({ id: tasks.id }).from(tasks).where(eq(tasks.listId, list.id)).all();
    mutate(list.spaceId, c.var.user.id, (tx, touch) => {
      tx.delete(taskLists).where(eq(taskLists.id, list.id)).run();
      touch({ entity: 'taskList', id: list.id, op: 'delete' });
      inList.forEach((row) => touch({ entity: 'task', id: row.id }));
    });
    return c.body(null, 204);
  });
