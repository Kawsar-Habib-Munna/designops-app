import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTree } from '../../lib/pm/hierarchy.ts';
import { flowOf, phaseState, moveId, nextPosition, STANDARD_PHASES } from '../../lib/pm/flow.ts';

const TODAY = '2026-03-11';
const project = { id: 'p', name: 'CRYZEN', status: 'active', progress: 40, client: 'Acme' };
const ms = (o) => ({ project_id: 'p', start_date: null, due_date: null, completed_at: null, progress: null, ...o });
const build = (o) => buildTree({ projects: [project], phases: [], milestonePhase: new Map(), milestones: [], tasks: [], subtasks: [], ...o }, TODAY)[0];

test('no phases: every milestone is loose', () => {
  const f = flowOf(build({ milestones: [ms({ id: 'm1', title: 'A' }), ms({ id: 'm2', title: 'B' })] }));
  assert.equal(f.hasPhases, false);
  assert.equal(f.loose.length, 2);
  assert.equal(f.milestones, 2);
});

test('phases in order, milestones inside, the rest loose', () => {
  const f = flowOf(build({
    phases: [{ id: 'b', project_id: 'p', title: 'Build', position: 2 }, { id: 'a', project_id: 'p', title: 'Plan', position: 1 }],
    milestonePhase: new Map([['m1', 'a']]),
    milestones: [ms({ id: 'm1', title: 'A' }), ms({ id: 'm2', title: 'B', due_date: '2026-01-01' })],
  }));
  assert.deepEqual(f.phases.map((p) => p.title), ['Plan', 'Build']);
  assert.deepEqual(f.loose.map((m) => m.id), ['m2']);
  assert.equal(f.late, 1);
  assert.equal(f.milestones, 2);
});

test('tasks with no milestone are not counted as a milestone', () => {
  const f = flowOf(build({ milestones: [], tasks: [{ id: 't', project_id: 'p', milestone_id: null, title: 'x', status: 'todo', due_date: null, assignee: null, progress: null, is_blocked: false }] }));
  assert.equal(f.milestones, 0);
  assert.equal(f.loose.length, 0);
});

test('a phase is planned, active, late or done by its milestones', () => {
  const state = (milestones) => phaseState(flowOf(build({ phases: [{ id: 'a', project_id: 'p', title: 'P', position: 1 }], milestonePhase: new Map(milestones.map((m) => [m.id, 'a'])), milestones })).phases[0]);
  assert.equal(state([ms({ id: 'm1', title: 'x' })]), 'planned');
  assert.equal(state([ms({ id: 'm1', title: 'x', progress: 30 })]), 'active');
  assert.equal(state([ms({ id: 'm1', title: 'x', due_date: '2026-01-01' })]), 'late');
  assert.equal(state([ms({ id: 'm1', title: 'x', completed_at: '2026-02-01' })]), 'done');
  assert.equal(state([ms({ id: 'm1', title: 'x', completed_at: '2026-02-01' }), ms({ id: 'm2', title: 'y' })]), 'active');
});

test('moveId swaps neighbours and stops at the ends', () => {
  assert.deepEqual(moveId(['a', 'b', 'c'], 'b', -1), ['b', 'a', 'c']);
  assert.deepEqual(moveId(['a', 'b', 'c'], 'b', 1), ['a', 'c', 'b']);
  assert.deepEqual(moveId(['a', 'b'], 'a', -1), ['a', 'b']);
  assert.deepEqual(moveId(['a', 'b'], 'zz', 1), ['a', 'b']);
});

test('nextPosition and the standard phases', () => {
  assert.equal(nextPosition([]), 1);
  assert.equal(nextPosition([3, null, 7]), 8);
  assert.equal(STANDARD_PHASES.length, 5);
});
