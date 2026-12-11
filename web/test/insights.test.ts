import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dailyLoad, minutesByList, periodStats, rangeDays, share, trend, weekNumber } from '../src/lib/insights.ts';
import type { Task } from '../src/lib/types.ts';

let n = 0;
// Finished at local noon on a day, so the day doesn't shift with the time zone.
const doneOn = (day: string) => new Date(`${day}T12:00:00`).toISOString();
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

test('a week looked back on', () => {
  const tasks = [
    task({ dueDate: '2026-12-01', estimate: 30, doneAt: doneOn('2026-12-01') }), // on time
    task({ dueDate: '2026-12-02', estimate: 60, doneAt: doneOn('2026-12-04') }), // late, still in the week
    task({ dueDate: '2026-12-03', estimate: 20 }), // slipped
    task({ estimate: 15, doneAt: doneOn('2026-12-05') }), // done, never due
    task({ dueDate: '2026-12-10', doneAt: doneOn('2026-12-02') }), // done early, due next week
  ];
  const stats = periodStats(tasks, '2026-11-30', '2026-12-06', '2026-12-09');
  assert.equal(stats.done, 4);
  assert.equal(stats.doneMinutes, 105);
  assert.deepEqual([stats.planned, stats.plannedDone], [3, 2]);
  assert.deepEqual([stats.onTime, stats.doneWithDay], [2, 3]);
  assert.deepEqual(
    stats.slipped.map((t) => t.dueDate),
    ['2026-12-03']
  );
  const load = dailyLoad(tasks, ['2026-12-01', '2026-12-02']);
  assert.deepEqual(
    load.map((d) => [d.planned, d.done]),
    [
      [30, 30],
      [60, 0],
    ]
  );
});

test('time by list, shares, trends and ranges', () => {
  const tasks = [
    task({ listId: 'a', estimate: 30, doneAt: doneOn('2026-12-08') }),
    task({ listId: 'b', estimate: 90, doneAt: doneOn('2026-12-08') }),
    task({ listId: 'a', estimate: 30, doneAt: doneOn('2026-12-08') }),
    task({ listId: 'c', doneAt: doneOn('2026-12-08') }),
  ];
  assert.deepEqual(minutesByList(tasks, '2026-12-01', '2026-12-09'), [
    { listId: 'b', minutes: 90 },
    { listId: 'a', minutes: 60 },
  ]);
  assert.equal(share(2, 3), 67);
  assert.equal(share(1, 0), 0);
  assert.deepEqual(trend(82, 73, ' pts'), { direction: 'up', label: '+9 pts' });
  assert.deepEqual(trend(3, 5), { direction: 'down', label: '-2' });
  assert.deepEqual(trend(4, 4), { direction: 'flat', label: '0' });
  const week = rangeDays('week', '2026-12-09');
  assert.deepEqual(
    [week.from, week.to, week.before.from, week.before.to],
    ['2026-12-03', '2026-12-09', '2026-11-26', '2026-12-02']
  );
  assert.equal(weekNumber('2026-12-01'), 49);
  assert.equal(weekNumber('2027-01-01'), 53);
  assert.equal(weekNumber('2027-01-04'), 1);
});
