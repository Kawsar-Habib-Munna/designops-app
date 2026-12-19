import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanStructure, instantiate, fromProject, spanDays, addDays } from '../../lib/pm/templates.ts';

test('cleanStructure survives rubbish', () => {
  assert.deepEqual(cleanStructure(null), { milestones: [], tasks: [] });
  assert.deepEqual(cleanStructure('x'), { milestones: [], tasks: [] });
  assert.deepEqual(cleanStructure({ milestones: 5, tasks: {} }), { milestones: [], tasks: [] });
});

test('cleanStructure drops nameless items, fixes offsets, unknown milestones become none', () => {
  const s = cleanStructure({
    milestones: [{ key: 'a', title: ' Design ', startOffset: 5, endOffset: 2 }, { key: 'b', title: '' }, { title: 'No key' }],
    tasks: [
      { title: 'T1', milestone: 'a', startOffset: 9, dueOffset: 4, priority: 'weird', estimatedHours: -3 },
      { title: 'T2', milestone: 'gone', dueOffset: 3 },
      { title: '  ' },
    ],
  });
  assert.deepEqual(s.milestones, [{ key: 'a', title: 'Design', startOffset: 5, endOffset: 5 }, { key: 'm2', title: 'No key', startOffset: 0, endOffset: 0 }]);
  assert.equal(s.tasks.length, 2);
  assert.deepEqual(s.tasks[0], { title: 'T1', milestone: 'a', startOffset: 4, dueOffset: 4, priority: 'normal', estimatedHours: null });
  assert.equal(s.tasks[1].milestone, null);
});

test('instantiate counts days from the start date', () => {
  const s = cleanStructure({ milestones: [{ key: 'a', title: 'Design', startOffset: 0, endOffset: 9 }], tasks: [{ title: 'Wire', milestone: 'a', startOffset: 2, dueOffset: 5, priority: 'high', estimatedHours: 6 }, { title: 'One day', milestone: 'a', startOffset: 5, dueOffset: 5 }] });
  const r = instantiate(s, '2026-03-02');
  assert.deepEqual(r.milestones, [{ key: 'a', title: 'Design', start: '2026-03-02', end: '2026-03-11', position: 0 }]);
  assert.equal(r.tasks[0].start, '2026-03-04');
  assert.equal(r.tasks[0].due, '2026-03-07');
  assert.equal(r.tasks[0].estimatedHours, 6);
  assert.equal(r.tasks[1].start, null); // a one-day task needs no start date
});

test('duplicate keys are made unique', () => {
  const s = cleanStructure({ milestones: [{ key: 'm2', title: 'A' }, { key: 'm2', title: 'B' }] });
  assert.notEqual(s.milestones[0].key, s.milestones[1].key);
});

test('month ends and leap days are counted right', () => {
  assert.equal(addDays('2028-02-27', 3), '2028-03-01');
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
});

test('a project saved as a template and applied again keeps its shape', () => {
  const ms = [{ id: 'x', title: 'Design', start_date: '2026-03-02', due_date: '2026-03-11' }, { id: 'y', title: 'Build', start_date: '2026-03-12', due_date: '2026-03-31' }];
  const tasks = [
    { title: 'Wire', milestone_id: 'x', start_date: '2026-03-03', due_date: '2026-03-06', priority: 'high', estimated_hours: 5 },
    { title: 'Code', milestone_id: 'y', start_date: null, due_date: '2026-03-20', priority: null, estimated_hours: null },
    { title: 'Loose', milestone_id: null, start_date: null, due_date: null, priority: null, estimated_hours: null },
  ];
  const s = fromProject(ms, tasks);
  assert.equal(s.milestones[0].startOffset, 0);
  assert.equal(s.milestones[1].startOffset, 10);
  assert.equal(s.tasks[0].milestone, 'm1');
  assert.equal(s.tasks[1].milestone, 'm2');
  assert.equal(s.tasks[2].milestone, null);
  const r = instantiate(s, '2026-09-01');
  assert.equal(r.milestones[0].start, '2026-09-01');
  assert.equal(r.milestones[1].end, '2026-09-30');
  assert.equal(r.tasks[0].start, '2026-09-02');
  assert.equal(r.tasks[0].due, '2026-09-05');
  assert.equal(r.tasks[1].due, '2026-09-19');
  assert.equal(spanDays(s), 30);
});

test('a project with no dates at all still saves', () => {
  const s = fromProject([{ id: 'x', title: 'M', start_date: null, due_date: null }], [{ title: 'T', milestone_id: 'x', start_date: null, due_date: null, priority: null, estimated_hours: null }]);
  assert.equal(s.milestones.length, 1);
  assert.equal(s.tasks.length, 1);
  assert.equal(spanDays({ milestones: [], tasks: [] }), 0);
});
