// Tests for the planning rules. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, daysBetween, taskBar, milestoneBar, chartRange, findConflicts, wouldCycle, cascade, downstream, dragged, outsideMilestone } from '../../lib/pm/plan.ts';

const task = (id, o = {}) => ({ id, title: id, status: 'todo', due_date: '2026-12-10', start_date: null, milestone_id: null, is_blocked: false, progress: 0, assignee: null, ...o });
const dep = (task_id, depends_on_task_id, lag_days = 0) => ({ id: `${task_id}<-${depends_on_task_id}`, task_id, depends_on_task_id, lag_days });
const barMap = (...tasks) => new Map(tasks.map((t) => [t.id, taskBar(t)]));

test('date helpers', () => {
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(daysBetween('2026-12-05', '2026-12-09'), 4);
});

test('a task becomes a bar that ends on its due date', () => {
  assert.deepEqual(taskBar(task('a')), { id: 'a', kind: 'task', title: 'a', start: '2026-12-10', end: '2026-12-10', milestoneId: null, done: false, progress: 0, blocked: false, assignee: null });
  assert.equal(taskBar(task('a', { start_date: '2026-12-07' })).start, '2026-12-07');
  // a planned start after the due date is ignored
  assert.equal(taskBar(task('a', { start_date: '2026-12-20' })).start, '2026-12-10');
  // no due date: it cannot be drawn
  assert.equal(taskBar(task('a', { due_date: null })), null);
  // a finished task is 100% and is never "blocked"
  const done = taskBar(task('a', { status: 'done', progress: 10, is_blocked: true }));
  assert.equal(done.progress, 100);
  assert.equal(done.blocked, false);
});

test('a milestone bar runs from its start to its end', () => {
  const m = { id: 'm', title: 'M', start_date: '2026-12-05', due_date: '2026-12-09', completed_at: null, progress: 40 };
  const b = milestoneBar(m);
  assert.equal(b.start, '2026-12-05');
  assert.equal(b.end, '2026-12-09');
  assert.equal(b.progress, 40);
  assert.equal(milestoneBar({ ...m, due_date: null }), null);
  assert.equal(milestoneBar({ ...m, start_date: null }).start, '2026-12-09');
  assert.equal(milestoneBar({ ...m, completed_at: '2026-12-09' }).progress, 100);
});

test('the chart covers every bar and today with room around them', () => {
  const r = chartRange([taskBar(task('a', { due_date: '2026-12-10' })), taskBar(task('b', { due_date: '2026-12-20' }))], '2026-12-15');
  assert.equal(r.start, '2026-12-03');
  assert.equal(r.end, '2027-01-03');
  assert.equal(r.days, daysBetween(r.start, r.end) + 1);
  // with nothing to draw it still shows today
  assert.equal(chartRange([], '2026-12-15').start, '2026-12-08');
});

test('a dependency is broken when the task starts before the other one finishes', () => {
  const a = task('a', { due_date: '2026-12-10' });
  const b = task('b', { due_date: '2026-12-12', start_date: '2026-12-10' }); // starts the day a ends
  const c = task('c', { due_date: '2026-12-12', start_date: '2026-12-11' }); // starts the day after: fine
  assert.deepEqual(findConflicts(barMap(a, b), [dep('b', 'a')]).map((x) => x.days), [1]);
  assert.deepEqual(findConflicts(barMap(a, c), [dep('c', 'a')]), []);
  // a lag of 2 days needs two more days
  assert.deepEqual(findConflicts(barMap(a, c), [dep('c', 'a', 2)]).map((x) => x.days), [2]);
  // a task that is not drawn (no date) cannot conflict
  assert.deepEqual(findConflicts(barMap(a, task('d', { due_date: null })), [dep('d', 'a')]), []);
});

test('loops are refused', () => {
  const deps = [dep('b', 'a'), dep('c', 'b')];
  assert.equal(wouldCycle(deps, 'a', 'c'), true); // a waits for c, but c waits for b which waits for a
  assert.equal(wouldCycle(deps, 'a', 'b'), true);
  assert.equal(wouldCycle(deps, 'c', 'a'), false); // c already depends on a through b, no loop
  assert.equal(wouldCycle(deps, 'a', 'a'), true);
  assert.equal(wouldCycle(deps, 'd', 'a'), false);
});

test('cascade pushes the chain later, never earlier, and keeps each length', () => {
  const a = task('a', { due_date: '2026-12-12' }); // moved later
  const b = task('b', { due_date: '2026-12-13', start_date: '2026-12-11' }); // 3 days, now conflicts
  const c = task('c', { due_date: '2026-12-15', start_date: '2026-12-14' }); // 2 days, behind b
  const d = task('d', { due_date: '2026-12-30' }); // far away: untouched
  const moves = cascade(barMap(a, b, c, d), [dep('b', 'a'), dep('c', 'b'), dep('d', 'c')], 'a');
  assert.deepEqual(moves, [{ id: 'b', start: '2026-12-13', end: '2026-12-15' }, { id: 'c', start: '2026-12-16', end: '2026-12-17' }]);
  // nothing to push when the dates already hold
  assert.deepEqual(cascade(barMap(task('a', { due_date: '2026-12-01' }), b), [dep('b', 'a')], 'a'), []);
});

test('cascade handles a task that waits for two others', () => {
  const a = task('a', { due_date: '2026-12-12' });
  const x = task('x', { due_date: '2026-12-20' });
  const b = task('b', { due_date: '2026-12-21', start_date: '2026-12-21' });
  const moves = cascade(barMap(a, x, b), [dep('b', 'a'), dep('b', 'x')], 'x');
  assert.deepEqual(moves, []); // x ends on the 20th: starting on the 21st is already fine
  const later = cascade(barMap(a, task('x', { due_date: '2026-12-25' }), b), [dep('b', 'a'), dep('b', 'x')], 'x');
  assert.deepEqual(later, [{ id: 'b', start: '2026-12-26', end: '2026-12-26' }]);
});

test('downstream lists everything that depends on a task', () => {
  const deps = [dep('b', 'a'), dep('c', 'b'), dep('e', 'a'), dep('z', 'q')];
  assert.deepEqual(downstream(deps, 'a').sort(), ['b', 'c', 'e']);
  assert.deepEqual(downstream(deps, 'c'), []);
});

test('dragging: move, resize, minimum one day, and staying inside the milestone', () => {
  const bar = { start: '2026-12-10', end: '2026-12-12' };
  assert.deepEqual(dragged(bar, 'move', 3), { start: '2026-12-13', end: '2026-12-15' });
  assert.deepEqual(dragged(bar, 'move', -4), { start: '2026-12-06', end: '2026-12-08' });
  assert.deepEqual(dragged(bar, 'start', -2), { start: '2026-12-08', end: '2026-12-12' });
  assert.deepEqual(dragged(bar, 'start', 10), { start: '2026-12-12', end: '2026-12-12' }); // cannot pass the end
  assert.deepEqual(dragged(bar, 'end', 4), { start: '2026-12-10', end: '2026-12-16' });
  assert.deepEqual(dragged(bar, 'end', -9), { start: '2026-12-10', end: '2026-12-10' }); // cannot pass the start
  const within = { start: '2026-12-08', end: '2026-12-14' };
  assert.deepEqual(dragged(bar, 'move', 9, within), { start: '2026-12-12', end: '2026-12-14' }); // slides to the edge
  assert.deepEqual(dragged(bar, 'move', -9, within), { start: '2026-12-08', end: '2026-12-10' });
  assert.deepEqual(dragged(bar, 'end', 9, within), { start: '2026-12-10', end: '2026-12-14' });
  assert.deepEqual(dragged(bar, 'start', -9, within), { start: '2026-12-08', end: '2026-12-12' });
});

test('a task outside its milestone is flagged', () => {
  const ms = milestoneBar({ id: 'm', title: 'M', start_date: '2026-12-05', due_date: '2026-12-09', completed_at: null, progress: 0 });
  assert.equal(outsideMilestone(taskBar(task('a', { due_date: '2026-12-07' })), ms), false);
  assert.equal(outsideMilestone(taskBar(task('a', { due_date: '2026-12-12' })), ms), true);
  assert.equal(outsideMilestone(taskBar(task('a', { due_date: '2026-12-01' })), ms), true);
  assert.equal(outsideMilestone(taskBar(task('a')), undefined), false);
});
