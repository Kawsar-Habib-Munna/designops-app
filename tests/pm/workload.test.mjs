import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWorkload, weekStartOf, weekDays, levelFor, hoursText, RULES } from '../../lib/pm/workload.ts';

const TODAY = '2026-03-11'; // a Wednesday
const WEEK = '2026-03-09'; // its Monday
const ann = { id: 'a', full_name: 'Ann', role: 'Designer', avatar_color: null, avatar_url: null };
const bob = { id: 'b', full_name: 'Bob', role: 'Designer', avatar_color: null, avatar_url: null };
const task = (o) => ({ id: o.id, title: o.id, project_id: 'p', project: 'P', assignee_id: null, status: 'todo', priority: null, due_date: null, is_blocked: false, estimated_hours: null, ...o });

test('week starts on Monday', () => {
  assert.equal(weekStartOf('2026-03-11'), '2026-03-09');
  assert.equal(weekStartOf('2026-03-09'), '2026-03-09');
  assert.equal(weekStartOf('2026-03-15'), '2026-03-09'); // Sunday belongs to the week before
  assert.equal(weekDays('2026-03-09')[6], '2026-03-15');
});

test('planned hours: this week plus overdue, done tasks ignored', () => {
  const tasks = [
    task({ id: '1', assignee_id: 'a', due_date: '2026-03-12', estimated_hours: 10 }),
    task({ id: '2', assignee_id: 'a', due_date: '2026-03-01', estimated_hours: 6 }), // overdue
    task({ id: '3', assignee_id: 'a', due_date: '2026-03-20', estimated_hours: 50 }), // next week: not counted
    task({ id: '4', assignee_id: 'a', due_date: '2026-03-12', estimated_hours: 8, status: 'done' }),
  ];
  const [r] = buildWorkload([ann], tasks, [], WEEK, TODAY);
  assert.equal(r.plannedHours, 16);
  assert.equal(r.open, 3);
  assert.equal(r.overdue, 1);
  assert.equal(r.dueWeek, 1);
});

test('an overdue task is not counted twice in the week it fell due', () => {
  const tasks = [task({ id: '1', assignee_id: 'a', due_date: '2026-03-10', estimated_hours: 5 })]; // due Tuesday, today Wednesday
  const [r] = buildWorkload([ann], tasks, [], WEEK, TODAY);
  assert.equal(r.plannedHours, 5);
});

test('missing estimates are reported, not hidden', () => {
  const tasks = [task({ id: '1', assignee_id: 'a', due_date: '2026-03-12' }), task({ id: '2', assignee_id: 'a', due_date: '2026-03-13', estimated_hours: 4 })];
  const [r] = buildWorkload([ann], tasks, [], WEEK, TODAY);
  assert.equal(r.noEstimate, 1);
  assert.equal(r.plannedHours, 4);
});

test('load levels', () => {
  assert.equal(levelFor(0, 0), 'free');
  assert.equal(levelFor(0.3, 12), 'ok');
  assert.equal(levelFor(0.8, 32), 'busy');
  assert.equal(levelFor(1, 40), 'busy'); // exactly full is busy, not over
  assert.equal(levelFor(1.1, 44), 'over');
  const tasks = [task({ id: '1', assignee_id: 'a', due_date: '2026-03-12', estimated_hours: RULES.weekHours + 4 })];
  assert.equal(buildWorkload([ann], tasks, [], WEEK, TODAY)[0].level, 'over');
});

test('logged time lands on the right person and day, other weeks ignored', () => {
  const entries = [
    { id: 'e1', task_id: '1', user_id: 'a', work_date: '2026-03-09', minutes: 90, note: null },
    { id: 'e2', task_id: '1', user_id: 'a', work_date: '2026-03-09', minutes: 30, note: null },
    { id: 'e3', task_id: '1', user_id: 'a', work_date: '2026-03-02', minutes: 600, note: null }, // last week
    { id: 'e4', task_id: '1', user_id: 'b', work_date: '2026-03-10', minutes: 60, note: null },
  ];
  const rows = buildWorkload([ann, bob], [], entries, WEEK, TODAY);
  const a = rows.find((r) => r.person?.id === 'a');
  const b = rows.find((r) => r.person?.id === 'b');
  assert.equal(a.loggedMinutes, 120);
  assert.deepEqual(a.byDay, [120, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(b.byDay, [0, 60, 0, 0, 0, 0, 0]);
});

test('sorted most loaded first; unassigned row only when it has work', () => {
  const tasks = [
    task({ id: '1', assignee_id: 'a', due_date: '2026-03-12', estimated_hours: 5 }),
    task({ id: '2', assignee_id: 'b', due_date: '2026-03-12', estimated_hours: 30 }),
  ];
  let rows = buildWorkload([ann, bob], tasks, [], WEEK, TODAY);
  assert.deepEqual(rows.map((r) => r.person?.id), ['b', 'a']);
  rows = buildWorkload([ann, bob], [...tasks, task({ id: '3', due_date: '2026-03-12' })], [], WEEK, TODAY);
  assert.equal(rows[rows.length - 1].person, null);
  assert.equal(rows[rows.length - 1].open, 1);
});

test('blocked count and hours text', () => {
  const tasks = [task({ id: '1', assignee_id: 'a', is_blocked: true }), task({ id: '2', assignee_id: 'a', is_blocked: true, status: 'done' })];
  assert.equal(buildWorkload([ann], tasks, [], WEEK, TODAY)[0].blocked, 1);
  assert.equal(hoursText(45), '45m');
  assert.equal(hoursText(120), '2h');
  assert.equal(hoursText(135), '2h 15m');
});
