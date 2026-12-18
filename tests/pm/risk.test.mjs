import test from 'node:test';
import assert from 'node:assert/strict';
import { levelOf, scoreOf, sortRisks, summarize, heatmap, isLate, RULES } from '../../lib/pm/risk.ts';

const risk = (o) => ({ id: o.id, project_id: 'p', project: 'P', title: o.id, description: null, probability: 3, impact: 3, status: 'open', owner_id: null, owner: null, mitigation: null, due_date: null, ...o });
const TODAY = '2026-03-11';

test('score and level bands', () => {
  assert.equal(scoreOf(4, 5), 20);
  assert.equal(levelOf(1), 'low');
  assert.equal(levelOf(RULES.medium - 1), 'low');
  assert.equal(levelOf(RULES.medium), 'medium');
  assert.equal(levelOf(RULES.high - 1), 'medium');
  assert.equal(levelOf(RULES.high), 'high');
  assert.equal(levelOf(RULES.critical - 1), 'high');
  assert.equal(levelOf(RULES.critical), 'critical');
  assert.equal(levelOf(25), 'critical');
});

test('a closed risk is never late, a live one past its date is', () => {
  assert.equal(isLate(risk({ id: 'a', due_date: '2026-03-01' }), TODAY), true);
  assert.equal(isLate(risk({ id: 'a', due_date: '2026-03-01', status: 'closed' }), TODAY), false);
  assert.equal(isLate(risk({ id: 'a', due_date: '2026-03-11' }), TODAY), false); // due today is not late yet
  assert.equal(isLate(risk({ id: 'a' }), TODAY), false);
});

test('sorting: happened first, then score, closed last', () => {
  const list = [
    risk({ id: 'closed-big', status: 'closed', probability: 5, impact: 5 }),
    risk({ id: 'low', probability: 1, impact: 1 }),
    risk({ id: 'big', probability: 5, impact: 4 }),
    risk({ id: 'happened', status: 'occurred', probability: 1, impact: 2 }),
    risk({ id: 'mitigating-big', status: 'mitigating', probability: 5, impact: 5 }),
  ];
  assert.deepEqual(sortRisks(list).map((r) => r.id), ['happened', 'big', 'low', 'mitigating-big', 'closed-big']);
});

test('same score: the sooner due date comes first', () => {
  const list = [risk({ id: 'later', due_date: '2026-04-01' }), risk({ id: 'none' }), risk({ id: 'sooner', due_date: '2026-03-15' })];
  assert.deepEqual(sortRisks(list).map((r) => r.id), ['sooner', 'later', 'none']);
});

test('summary counts live risks only for levels', () => {
  const list = [
    risk({ id: '1', probability: 5, impact: 5 }), // critical
    risk({ id: '2', probability: 4, impact: 4, status: 'mitigating' }), // high
    risk({ id: '3', probability: 5, impact: 5, status: 'closed' }), // closed: not counted as critical
    risk({ id: '4', probability: 1, impact: 1, due_date: '2026-03-01' }), // late
    risk({ id: '5', status: 'occurred' }),
  ];
  assert.deepEqual(summarize(list, TODAY), { live: 4, high: 1, critical: 1, late: 1, occurred: 1, closed: 1 });
});

test('heat map: impact rows, probability columns, closed ignored', () => {
  const g = heatmap([risk({ id: '1', probability: 2, impact: 5 }), risk({ id: '2', probability: 2, impact: 5 }), risk({ id: '3', probability: 5, impact: 1, status: 'closed' })]);
  assert.equal(g[4][1], 2);
  assert.equal(g[0][4], 0);
  assert.equal(g.flat().reduce((s, n) => s + n, 0), 2);
});
