import { and, desc, eq, inArray } from 'drizzle-orm';
import { generateKeyBetween } from 'fractional-indexing';
import { Hono } from 'hono';
import { z } from 'zod';
import { db, nowIso } from '../db/client.ts';
import { folders, items, taskLists, tasks, type TaskLink } from '../db/schema.ts';
import { mutate } from '../events.ts';
import { HttpError, parseInput, type AppEnv } from '../http.ts';
import { loadTask, loadTaskList, requireRole } from '../lib/access.ts';
import { taskListWire, taskWire } from '../lib/data.ts';
import { idSchema, newId } from '../lib/ids.ts';

// To-do mode (2.0): tasks and task lists, kept per space and synced through mutate() like the rest.

// List colours are hex values (#2563eb), chosen from the set in web/src/components/todo/TodoNav.tsx.
const listColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a hex colour like #2563eb');
const linkSchema = z.object({ kind: z.enum(['item', 'folder']), id: idSchema });
const taskFields = {
  title: z.string().trim().min(1, 'A task needs a title').max(500),
  notes: z.string().max(20_000),
  listId: idSchema.nullable(),
  priority: z.number().int().min(1).max(4),
  dueDate: z.iso.date().nullable(),
  dueTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a 24-hour time like 09:30')
    .nullable(),
  durationMin: z
    .number()
    .int()
    .min(1)
    .max(24 * 60)
    .nullable(),
  links: z.array(linkSchema).max(50),
};

// Links and the source note must be in the task's own space; anything else is dropped as an error.
function assertInSpace(spaceId: string, refs: TaskLink[]) {
  const itemIds = refs.filter((r) => r.kind === 'item').map((r) => r.id);
  const folderIds = refs.filter((r) => r.kind === 'folder').map((r) => r.id);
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
  if (found !== new Set(refs.map((r) => `${r.kind}:${r.id}`)).size) {
    throw new HttpError(422, 'A linked page is not in this space');
  }
}

function assertList(spaceId: string, listId: string | null | undefined) {
  if (!listId) return;
  const list = db.select({ spaceId: taskLists.spaceId }).from(taskLists).where(eq(taskLists.id, listId)).get();
  if (!list || list.spaceId !== spaceId) throw new HttpError(422, 'That list is not in this space');
}

const lastTaskPosition = (spaceId: string) =>
  db
    .select({ position: tasks.position })
    .from(tasks)
    .where(eq(tasks.spaceId, spaceId))
    .orderBy(desc(tasks.position))
    .limit(1)
    .get()?.position ?? null;

export const taskRoutes = new Hono<AppEnv>()
  .post('/tasks', async (c) => {
    const userId = c.var.user.id;
    const input = parseInput(
      z.object({
        id: idSchema.optional(),
        spaceId: idSchema,
        ...taskFields,
        notes: taskFields.notes.default(''),
        listId: taskFields.listId.default(null),
        priority: taskFields.priority.default(4),
        dueDate: taskFields.dueDate.default(null),
        dueTime: taskFields.dueTime.default(null),
        durationMin: taskFields.durationMin.default(null),
        links: taskFields.links.default([]),
        source: linkSchema.nullable().default(null),
      }),
      await c.req.json()
    );
    requireRole(userId, input.spaceId, 'editor');
    assertList(input.spaceId, input.listId);
    assertInSpace(input.spaceId, [...input.links, ...(input.source ? [input.source] : [])]);
    const id = input.id ?? newId();
    if (db.select({ id: tasks.id }).from(tasks).where(eq(tasks.id, id)).get()) {
      throw new HttpError(409, 'A task with this ID already exists');
    }
    const now = nowIso();
    mutate(input.spaceId, userId, (tx, touch) => {
      tx.insert(tasks)
        .values({
          ...input,
          id,
          position: generateKeyBetween(lastTaskPosition(input.spaceId), null),
          createdBy: userId,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      touch({ entity: 'task', id });
    });
    return c.json(taskWire(db.select().from(tasks).where(eq(tasks.id, id)).get()!), 201);
  })
  .patch('/tasks/:id', async (c) => {
    const task = loadTask(c.var.user.id, c.req.param('id'), 'editor');
    const input = parseInput(z.object({ ...taskFields, done: z.boolean() }).partial(), await c.req.json());
    if (input.listId !== undefined) assertList(task.spaceId, input.listId);
    if (input.links) assertInSpace(task.spaceId, input.links);
    const { done, ...fields } = input;
    const doneAt = done === undefined ? undefined : done ? (task.doneAt ?? nowIso()) : null;
    mutate(task.spaceId, c.var.user.id, (tx, touch) => {
      tx.update(tasks)
        .set({ ...fields, ...(doneAt !== undefined ? { doneAt } : {}), updatedAt: nowIso() })
        .where(eq(tasks.id, task.id))
        .run();
      touch({ entity: 'task', id: task.id });
    });
    return c.json(taskWire(db.select().from(tasks).where(eq(tasks.id, task.id)).get()!));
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
        title: z.string().trim().min(1, 'A list needs a name').max(120),
        color: listColor.nullable().optional(),
      }),
      await c.req.json()
    );
    requireRole(userId, input.spaceId, 'editor');
    const id = input.id ?? newId();
    const last = db
      .select({ position: taskLists.position })
      .from(taskLists)
      .where(eq(taskLists.spaceId, input.spaceId))
      .orderBy(desc(taskLists.position))
      .limit(1)
      .get();
    const now = nowIso();
    mutate(input.spaceId, userId, (tx, touch) => {
      tx.insert(taskLists)
        .values({
          id,
          spaceId: input.spaceId,
          title: input.title,
          color: input.color ?? null,
          position: generateKeyBetween(last?.position ?? null, null),
          createdAt: now,
          updatedAt: now,
        })
        .run();
      touch({ entity: 'taskList', id });
    });
    return c.json(taskListWire(db.select().from(taskLists).where(eq(taskLists.id, id)).get()!), 201);
  })
  .patch('/task-lists/:id', async (c) => {
    const list = loadTaskList(c.var.user.id, c.req.param('id'), 'editor');
    const input = parseInput(
      z.object({ title: z.string().trim().min(1).max(120), color: listColor.nullable() }).partial(),
      await c.req.json()
    );
    mutate(list.spaceId, c.var.user.id, (tx, touch) => {
      tx.update(taskLists)
        .set({ ...input, updatedAt: nowIso() })
        .where(eq(taskLists.id, list.id))
        .run();
      touch({ entity: 'taskList', id: list.id });
    });
    return c.json(taskListWire(db.select().from(taskLists).where(eq(taskLists.id, list.id)).get()!));
  })
  // Deleting a list keeps its tasks: they move to the space's to-do Inbox.
  .delete('/task-lists/:id', (c) => {
    const list = loadTaskList(c.var.user.id, c.req.param('id'), 'editor');
    const inList = db.select({ id: tasks.id }).from(tasks).where(eq(tasks.listId, list.id)).all();
    mutate(list.spaceId, c.var.user.id, (tx, touch) => {
      tx.update(tasks).set({ listId: null, updatedAt: nowIso() }).where(eq(tasks.listId, list.id)).run();
      tx.delete(taskLists).where(eq(taskLists.id, list.id)).run();
      touch({ entity: 'taskList', id: list.id, op: 'delete' });
      inList.forEach((row) => touch({ entity: 'task', id: row.id }));
    });
    return c.body(null, 204);
  });
