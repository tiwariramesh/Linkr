import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dueReminders, reviewReminder } from '../src/lib/reminders.ts';
import type { Task } from '../src/lib/types.ts';

const DAY = '2026-12-09';
let n = 0;
const task = (fields: Partial<Task>): Task => ({
  id: `t${++n}`,
  spaceId: 's',
  listId: null,
  title: 'Task',
  notes: '',
  priority: 4,
  dueDate: DAY,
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
const at = (time: string) => new Date(`${DAY}T${time}:00`);

test('a task with a time reminds from an hour before, until done or snoozed', () => {
  const ten = task({ dueTime: '10:00' });
  const noon = task({ dueTime: '12:00' });
  const done = task({ dueTime: '09:00', doneAt: 'x' });
  const untimed = task({});
  const tomorrow = task({ dueDate: '2026-12-10', dueTime: '09:00' });
  const all = [ten, noon, done, untimed, tomorrow];
  assert.deepEqual(dueReminders(all, DAY, at('08:30'), {}), []);
  assert.deepEqual(
    dueReminders(all, DAY, at('09:15'), {}).map((r) => r.task!.id),
    [ten.id]
  );
  // Still there after its time while it's open; the later one has joined.
  assert.deepEqual(
    dueReminders(all, DAY, at('11:30'), {}).map((r) => r.task!.id),
    [noon.id, ten.id]
  );
  const snoozed = { [ten.id]: at('12:30').toISOString() };
  assert.deepEqual(
    dueReminders(all, DAY, at('11:30'), snoozed).map((r) => r.task!.id),
    [noon.id]
  );
  assert.equal(dueReminders(all, DAY, at('13:00'), snoozed).length, 2);
});

test('the weekly review reminds on the first two days of the week', () => {
  // Monday 7 December 2026 starts the week.
  assert.equal(reviewReminder('2026-12-07', '2026-12-07', false)?.week, '2026-11-30');
  assert.ok(reviewReminder('2026-12-08', '2026-12-07', false));
  assert.equal(reviewReminder('2026-12-09', '2026-12-07', false), null);
  assert.equal(reviewReminder('2026-12-07', '2026-12-07', true), null);
});

test('a reminder time of its own wins, with or without a due time', () => {
  const early = task({ dueTime: '17:00', remindTime: '08:30' });
  const untimed = task({ remindTime: '13:00' });
  assert.deepEqual(
    dueReminders([early, untimed], DAY, at('09:00'), {}).map((r) => r.task!.id),
    [early.id]
  );
  assert.equal(dueReminders([early, untimed], DAY, at('13:05'), {}).length, 2);
});
