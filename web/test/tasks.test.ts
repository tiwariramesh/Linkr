import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  loadTone,
  monthWeeks,
  moveToQuadrant,
  quadrantOf,
  shiftMonth,
  tasksOfDoc,
  tasksOfFolder,
  checklistProgress,
  pickForTime,
  timeGroups,
  filterTasks,
  todayGroups,
  weekStartOf,
} from '../src/lib/tasks.ts';
import type { Task } from '../src/lib/types.ts';

// Wednesday 9 December 2026.
const DAY = '2026-12-09';
let n = 0;
const task = (fields: Partial<Task>): Task => ({
  id: `t${++n}`,
  spaceId: 's',
  listId: null,
  title: 'Task',
  notes: '',
  priority: 4,
  dueDate: null,
  dueTime: null,
  estimate: null,
  doneAt: null,
  position: 'a0',
  checklist: [],
  repeat: null,
  links: [],
  source: null,
  spent: 0,
  remindTime: null,
  assigneeId: null,
  createdBy: null,
  createdAt: '',
  updatedAt: '',
  ...fields,
});

test('matrix boxes come from priority and the urgent window', () => {
  assert.equal(quadrantOf(task({ priority: 1, dueDate: '2026-12-08' }), DAY, 2), 'do');
  assert.equal(quadrantOf(task({ priority: 2, dueDate: '2026-12-11' }), DAY, 2), 'do');
  assert.equal(quadrantOf(task({ priority: 2, dueDate: '2026-12-12' }), DAY, 2), 'schedule');
  assert.equal(quadrantOf(task({ priority: 2 }), DAY, 2), 'schedule');
  assert.equal(quadrantOf(task({ priority: 3, dueDate: DAY }), DAY, 2), 'delegate');
  assert.equal(quadrantOf(task({ priority: 4 }), DAY, 2), 'later');
  // A zero-day window: only today and overdue are urgent.
  assert.equal(quadrantOf(task({ priority: 1, dueDate: '2026-12-10' }), DAY, 0), 'schedule');
});

test('dragging into a box changes only what it has to', () => {
  const later = task({ priority: 4 });
  assert.deepEqual(moveToQuadrant(later, 'do', DAY, 2), { priority: 2, dueDate: DAY, dueTime: null });
  assert.deepEqual(moveToQuadrant(later, 'schedule', DAY, 2), { priority: 2 });
  assert.deepEqual(moveToQuadrant(later, 'later', DAY, 2), {});
  const urgentP1 = task({ priority: 1, dueDate: DAY, dueTime: '09:00' });
  assert.deepEqual(moveToQuadrant(urgentP1, 'schedule', DAY, 2), { dueDate: '2026-12-12', dueTime: null });
  assert.deepEqual(moveToQuadrant(urgentP1, 'delegate', DAY, 2), { priority: 3 });
  assert.deepEqual(moveToQuadrant(urgentP1, 'later', DAY, 2), { priority: 3, dueDate: null, dueTime: null });
  // Whatever moved, it lands in the box it was dropped on.
  for (const target of ['do', 'schedule', 'delegate', 'later'] as const) {
    for (const start of [later, urgentP1, task({ priority: 3, dueDate: '2026-12-30' })]) {
      assert.equal(quadrantOf({ ...start, ...moveToQuadrant(start, target, DAY, 2) }, DAY, 2), target);
    }
  }
});

test('quick tasks follow the setting', () => {
  const five = task({ dueDate: DAY, estimate: 5 });
  const ten = task({ dueDate: DAY, estimate: 10 });
  const ids = (quick: number) =>
    todayGroups([five, ten], DAY, quick)
      .groups.find((g) => g.id === 'quick')
      ?.tasks.map((t) => t.id) ?? [];
  assert.deepEqual(ids(5), [five.id]);
  assert.deepEqual(ids(10), [five.id, ten.id]);
});

test('load tone', () => {
  assert.equal(loadTone(60, 360), 'ok');
  assert.equal(loadTone(320, 360), 'warn');
  assert.equal(loadTone(400, 360), 'bad');
});

test('month weeks start on the chosen day and cover the month', () => {
  // December 2026 starts on a Tuesday and ends on a Thursday.
  const mon = monthWeeks('2026-12', 'mon');
  assert.equal(mon[0][0], '2026-11-30');
  assert.equal(mon.at(-1)!.at(-1), '2027-01-03');
  assert.equal(mon.length, 5);
  const sun = monthWeeks('2026-12', 'sun');
  assert.equal(sun[0][0], '2026-11-29');
  assert.ok(sun.every((week) => week.length === 7));
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(weekStartOf(DAY, 'mon'), '2026-12-07');
  assert.equal(weekStartOf(DAY, 'sun'), '2026-12-06');
});

test('a note and a folder find their tasks', () => {
  const written = task({ source: 'item:plan' });
  const linked = task({ links: ['item:plan#blk'] });
  const inFolder = task({ source: 'folder:wk3' });
  const viaNote = task({ links: ['item:other'] });
  const elsewhere = task({ links: ['folder:x'] });
  const all = [written, linked, inFolder, viaNote, elsewhere];
  assert.deepEqual(
    tasksOfDoc(all, 'item:plan').map((t) => t.id),
    [written.id, linked.id]
  );
  // "plan" and "other" are notes inside the folder.
  const folderOf = (id: string) => (id === 'plan' || id === 'other' ? 'wk3' : null);
  assert.deepEqual(
    tasksOfFolder(all, 'wk3', folderOf).map((t) => t.id),
    [written.id, linked.id, inFolder.id, viaNote.id]
  );
  assert.deepEqual(
    checklistProgress({
      checklist: [
        { id: 'a', text: 'A', done: true },
        { id: 'b', text: 'B', done: false },
      ],
    }),
    { done: 1, total: 2 }
  );
});

test('I have time picks what fits, most pressing first', () => {
  const late = task({ dueDate: '2026-12-07', estimate: 20, priority: 3 });
  const todayP1 = task({ dueDate: DAY, estimate: 30, priority: 1 });
  const undated = task({ estimate: 10, priority: 2 });
  const tooLong = task({ dueDate: DAY, estimate: 90, priority: 1 });
  const future = task({ dueDate: '2026-12-20', estimate: 5 });
  const noEstimate = task({ dueDate: DAY });
  const done = task({ dueDate: DAY, estimate: 5, doneAt: 'x' });
  const all = [undated, tooLong, future, noEstimate, done, todayP1, late];
  const half = pickForTime(all, 60, DAY);
  assert.deepEqual(
    half.tasks.map((t) => t.id),
    [late.id, todayP1.id, undated.id]
  );
  assert.equal(half.total, 60);
  // With 45 minutes the 30-minute task still fits after the overdue one; the next 10 does not.
  assert.deepEqual(
    pickForTime(all, 45, DAY).tasks.map((t) => t.id),
    [late.id, undated.id]
  );
});

test('a day grouped by time, and filtered', () => {
  const nine = task({ dueDate: DAY, dueTime: '09:00', priority: 1, listId: 'a' });
  const two = task({ dueDate: DAY, dueTime: '14:00', listId: 'a' });
  const six = task({ dueDate: DAY, dueTime: '18:30', priority: 2 });
  const any = task({ dueDate: DAY, priority: 3 });
  const groups = timeGroups([any, six, two, nine]);
  assert.deepEqual(
    groups.map((g) => [g.title, g.tasks.map((t) => t.id)]),
    [
      ['Morning', [nine.id]],
      ['Afternoon', [two.id]],
      ['Evening', [six.id]],
      ['Any time', [any.id]],
    ]
  );
  assert.deepEqual(
    timeGroups([any]).map((g) => g.id),
    ['anytime']
  );
  const all = [nine, two, six, any];
  assert.deepEqual(
    filterTasks(all, 'a', 4).map((t) => t.id),
    [nine.id, two.id]
  );
  assert.deepEqual(
    filterTasks(all, 'inbox', 2).map((t) => t.id),
    [six.id]
  );
  assert.deepEqual(
    filterTasks(all, 'all', 1).map((t) => t.id),
    [nine.id]
  );
});
