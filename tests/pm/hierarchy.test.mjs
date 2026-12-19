import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTree, branchIds, visibleRows, filterTree } from '../../lib/pm/hierarchy.ts';

const TODAY = '2026-03-11';
const project = { id: 'p', name: 'CRYZEN', status: 'active', progress: 40, client: 'Acme' };
const ms = (o) => ({ project_id: 'p', start_date: null, due_date: null, completed_at: null, progress: null, ...o });
const task = (o) => ({ project_id: 'p', milestone_id: null, status: 'todo', due_date: null, assignee: null, progress: null, is_blocked: false, ...o });

test('without phases the milestones sit straight under the project', () => {
  const [p] = buildTree({ projects: [project], phases: [], milestonePhase: new Map(), milestones: [ms({ id: 'm1', title: 'A' })], tasks: [], subtasks: [] }, TODAY);
  assert.deepEqual(p.children.map((c) => c.kind), ['milestone']);
});

test('phases group their milestones; the rest go under No phase', () => {
  const [p] = buildTree({
    projects: [project],
    phases: [{ id: 'ph2', project_id: 'p', title: 'UI Design', position: 2 }, { id: 'ph1', project_id: 'p', title: 'UX Research', position: 1 }],
    milestonePhase: new Map([['m1', 'ph1'], ['m2', 'ph2']]),
    milestones: [ms({ id: 'm1', title: 'Research done' }), ms({ id: 'm2', title: 'Design approved' }), ms({ id: 'm3', title: 'Loose' })],
    tasks: [], subtasks: [],
  }, TODAY);
  assert.deepEqual(p.children.map((c) => c.title), ['UX Research', 'UI Design', 'No phase']);
  assert.equal(p.children[2].virtual, true);
  assert.deepEqual(p.children[0].children.map((c) => c.id), ['m1']);
  assert.equal(p.children[0].children[0].phaseId, 'ph1');
});

test('a phase pointing at nothing real puts its milestone outside any phase', () => {
  const [p] = buildTree({ projects: [project], phases: [{ id: 'ph1', project_id: 'p', title: 'X', position: 0 }], milestonePhase: new Map([['m1', 'gone']]), milestones: [ms({ id: 'm1', title: 'A' })], tasks: [], subtasks: [] }, TODAY);
  assert.equal(p.children[1].title, 'No phase');
});

test('tasks sort by due date, subtasks come from the checklist, progress follows them', () => {
  const [p] = buildTree({
    projects: [project], phases: [], milestonePhase: new Map(),
    milestones: [ms({ id: 'm1', title: 'M', progress: 50, due_date: '2026-03-20' })],
    tasks: [task({ id: 't2', milestone_id: 'm1', title: 'Later', due_date: '2026-03-18' }), task({ id: 't1', milestone_id: 'm1', title: 'Sooner', due_date: '2026-03-12' })],
    subtasks: [{ task_id: 't1', label: 'a', is_done: true, position: 0 }, { task_id: 't1', label: 'b', is_done: false, position: 1 }],
  }, TODAY);
  const m = p.children[0];
  assert.deepEqual(m.children.map((t) => t.id), ['t1', 't2']);
  assert.equal(m.children[0].progress, 50);
  assert.deepEqual([m.children[0].done, m.children[0].total], [1, 2]);
  assert.deepEqual(m.children[0].children.map((s) => s.kind), ['subtask', 'subtask']);
  assert.equal(m.progress, 50); // a milestone keeps the progress the database worked out
});

test('done tasks are 100 and never late; open past-due tasks are late', () => {
  const [p] = buildTree({ projects: [project], phases: [], milestonePhase: new Map(), milestones: [ms({ id: 'm1', title: 'M' })], tasks: [task({ id: 'a', milestone_id: 'm1', title: 'a', status: 'done', due_date: '2026-01-01', progress: 10 }), task({ id: 'b', milestone_id: 'm1', title: 'b', due_date: '2026-03-01' })], subtasks: [] }, TODAY);
  const [a, b] = p.children[0].children;
  assert.equal(a.progress, 100);
  assert.equal(a.late, false);
  assert.equal(b.late, true);
  assert.equal(p.children[0].done, 1);
});

test('tasks with no milestone get a No milestone group; late and blocked bubble up sensibly', () => {
  const [p] = buildTree({ projects: [project], phases: [], milestonePhase: new Map(), milestones: [ms({ id: 'm1', title: 'M', due_date: '2026-03-01' })], tasks: [task({ id: 'x', title: 'Loose', is_blocked: true })], subtasks: [] }, TODAY);
  const last = p.children[p.children.length - 1];
  assert.equal(last.title, 'No milestone');
  assert.equal(last.virtual, true);
  assert.equal(last.children[0].blocked, true);
  assert.equal(p.children[0].late, true); // the milestone is past due
  assert.equal(p.late, true);
});

test('phase progress is the average of its milestones, dates span them', () => {
  const [p] = buildTree({
    projects: [project], phases: [{ id: 'ph', project_id: 'p', title: 'P', position: 0 }], milestonePhase: new Map([['a', 'ph'], ['b', 'ph']]),
    milestones: [ms({ id: 'a', title: 'a', progress: 100, completed_at: '2026-03-05', start_date: '2026-03-01', due_date: '2026-03-05' }), ms({ id: 'b', title: 'b', progress: 20, start_date: '2026-03-06', due_date: '2026-03-30' })],
    tasks: [], subtasks: [],
  }, TODAY);
  const ph = p.children[0];
  assert.equal(ph.progress, 60);
  assert.deepEqual([ph.done, ph.total], [1, 2]);
  assert.deepEqual([ph.start, ph.end], ['2026-03-01', '2026-03-30']);
});

test('completed projects read 100; groups follow the status', () => {
  const [a, b] = buildTree({ projects: [{ ...project, status: 'completed', progress: 30 }, { ...project, id: 'q', status: 'on_hold' }], phases: [], milestonePhase: new Map(), milestones: [], tasks: [], subtasks: [] }, TODAY);
  assert.deepEqual([a.progress, a.group, b.group], [100, 'done', 'hold']);
});

test('visible rows, expand all and search', () => {
  const tree = buildTree({ projects: [project], phases: [], milestonePhase: new Map(), milestones: [ms({ id: 'm1', title: 'Research Completion' })], tasks: [task({ id: 't', milestone_id: 'm1', title: 'Competitor Analysis' })], subtasks: [] }, TODAY);
  assert.equal(visibleRows(tree, new Set()).length, 1);
  assert.equal(visibleRows(tree, new Set(['p'])).length, 2);
  assert.deepEqual(visibleRows(tree, new Set(branchIds(tree))).map((r) => r.depth), [0, 1, 2]);
  const hit = filterTree(tree, 'competitor');
  assert.equal(hit.length, 1);
  assert.equal(hit[0].children[0].children[0].title, 'Competitor Analysis');
  assert.equal(filterTree(tree, 'zzz').length, 0);
  assert.equal(filterTree(tree, ' ').length, 1);
});
