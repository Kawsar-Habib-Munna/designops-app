// Tests for the Control Center rules. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeHealth, buildPortfolio, bySeverity, daysBetween, RULES } from '../../lib/pm/portfolio.ts';

const TODAY = '2026-12-17';
const day = (n) => new Date(Date.parse(TODAY) + n * 86400000).toISOString().slice(0, 10);
const proj = (o = {}) => ({ id: 'p1', name: 'Site', status: 'active', progress: 50, budget: null, currency: 'BDT', start_date: day(-20), due_date: day(20), client: 'Acme', manager: null, ...o });
const task = (o = {}) => ({ project_id: 'p1', status: 'todo', due_date: day(5), is_blocked: false, ...o });
const ms = (o = {}) => ({ project_id: 'p1', id: 'm' + Math.random(), title: 'Design', due_date: day(5), completed_at: null, progress: 0, ...o });

test('days between dates', () => {
  assert.equal(daysBetween('2026-12-05', '2026-12-09'), 4);
  assert.equal(daysBetween('2026-12-09', '2026-12-05'), -4);
});

test('a healthy project is on track', () => {
  const h = computeHealth(proj(), [ms()], [task()], TODAY);
  assert.equal(h.level, 'green');
  assert.equal(h.label, 'On track');
  assert.deepEqual(h.reasons, []);
});

test('past the due date is critical', () => {
  const h = computeHealth(proj({ due_date: day(-3), progress: 60 }), [], [], TODAY);
  assert.equal(h.level, 'red');
  assert.match(h.reasons[0].text, /Past its due date by 3 days/);
});

test('due within a week with little done is at risk; with enough done it is fine', () => {
  assert.equal(computeHealth(proj({ due_date: day(3), start_date: day(-3), progress: 40 }), [], [], TODAY).level, 'amber');
  assert.equal(computeHealth(proj({ due_date: day(3), start_date: day(-30), progress: 90 }), [], [], TODAY).level, 'green');
  // due today counts as "due in 0 days"
  assert.ok(computeHealth(proj({ due_date: day(0), start_date: null, progress: 50 }), [], [], TODAY).reasons.some((x) => /Due today with only 50% done/.test(x.text)));
});

test('behind the clock: 10 to 30 points is at risk, more is critical', () => {
  // 40 of 40 days passed -> 100% expected... use a 40 day span, 20 days gone = 50% expected
  const base = { start_date: day(-20), due_date: day(20) };
  assert.equal(computeHealth(proj({ ...base, progress: 45 }), [], [], TODAY).level, 'green'); // 5 behind
  assert.equal(computeHealth(proj({ ...base, progress: 35 }), [], [], TODAY).level, 'amber'); // 15 behind
  assert.equal(computeHealth(proj({ ...base, progress: 10 }), [], [], TODAY).level, 'red'); // 40 behind
  assert.equal(computeHealth(proj({ ...base, progress: 50 }), [], [], TODAY).behind, 0);
});

test('a project that has not started is not "behind"', () => {
  assert.equal(computeHealth(proj({ start_date: day(5), due_date: day(30), progress: 0 }), [], [], TODAY).level, 'green');
});

test('a late milestone: up to a week is at risk, longer is critical; completed ones do not count', () => {
  assert.equal(computeHealth(proj(), [ms({ due_date: day(-2) })], [], TODAY).level, 'amber');
  assert.equal(computeHealth(proj(), [ms({ due_date: day(-9) })], [], TODAY).level, 'red');
  assert.equal(computeHealth(proj(), [ms({ due_date: day(-9), completed_at: day(-8) })], [], TODAY).level, 'green');
  const h = computeHealth(proj(), [ms({ title: 'A', due_date: day(-2) }), ms({ title: 'B', due_date: day(-4) })], [], TODAY);
  assert.match(h.reasons[0].text, /"B" is 4 days late \(\+1 more\)/);
});

test('overdue tasks: a few = at risk, five or a big share = critical; done tasks never count', () => {
  const late = (n) => Array.from({ length: n }, () => task({ due_date: day(-1) }));
  const fine = Array.from({ length: 30 }, () => task());
  assert.equal(computeHealth(proj(), [], [...late(1), ...fine], TODAY).level, 'amber');
  assert.equal(computeHealth(proj(), [], [...late(5), ...fine], TODAY).level, 'red');
  assert.equal(computeHealth(proj(), [], [...late(3), ...Array.from({ length: 5 }, () => task())], TODAY).level, 'red'); // 3 of 8 = 37%
  assert.equal(computeHealth(proj(), [], [...late(2), ...Array.from({ length: 2 }, () => task())], TODAY).level, 'amber'); // 2 is below the minimum
  assert.equal(computeHealth(proj(), [], [task({ status: 'done', due_date: day(-9) })], TODAY).level, 'green');
});

test('blocked tasks make a project at risk; a missing due date is only a note', () => {
  assert.equal(computeHealth(proj(), [], [task({ is_blocked: true })], TODAY).level, 'amber');
  const h = computeHealth(proj({ due_date: null, start_date: null }), [], [], TODAY);
  assert.equal(h.level, 'green');
  assert.deepEqual(h.reasons.map((r) => r.level), ['info']);
});

test('reasons are listed most serious first', () => {
  const h = computeHealth(proj({ due_date: day(-1) }), [ms({ due_date: day(-2) })], [task({ is_blocked: true })], TODAY);
  assert.deepEqual(h.reasons.map((r) => r.level), ['red', 'amber', 'amber']);
});

test('portfolio: groups, counts and ignores drafts', () => {
  const projects = [
    proj({ id: 'a', name: 'A' }),
    proj({ id: 'b', name: 'B', due_date: day(-1) }),
    proj({ id: 'c', name: 'C', status: 'on_hold' }),
    proj({ id: 'd', name: 'D', status: 'completed', progress: 70 }),
    proj({ id: 'e', name: 'E', status: 'draft' }),
    proj({ id: 'f', name: 'F', status: 'review', due_date: day(3), start_date: day(-3), progress: 10 }),
  ];
  const { rows, kpis } = buildPortfolio({ projects, milestones: [], tasks: [task({ project_id: 'a', due_date: day(-1) })], invoices: [], rates: [] }, TODAY);
  assert.equal(rows.length, 5);
  assert.equal(rows.find((r) => r.id === 'd').progress, 100);
  assert.equal(rows.find((r) => r.id === 'c').health, null);
  // A: one overdue task (at risk). B: past its due date (critical). F: 10% done halfway through its time (critical).
  assert.deepEqual(kpis, { running: 3, green: 0, amber: 1, red: 2, dueSoon: 1, overdueTasks: 1, onHold: 1, done: 1 });
  assert.deepEqual([...rows].sort(bySeverity).map((r) => r.id), ['b', 'f', 'a', 'c', 'd']);
});

test('portfolio: next milestone, task counts, manager', () => {
  const manager = { id: 'u', full_name: 'Sam', avatar_color: null, avatar_url: null };
  const milestones = [ms({ id: 'm1', project_id: 'p1', title: 'Done one', due_date: day(-9), completed_at: day(-9) }), ms({ project_id: 'p1', title: 'Soon', due_date: day(4) }), ms({ project_id: 'p1', title: 'Later', due_date: day(40) })];
  const tasks = [task(), task({ due_date: day(-2) }), task({ is_blocked: true }), task({ status: 'done' })];
  const { rows } = buildPortfolio({ projects: [proj({ manager })], milestones, tasks, invoices: [], rates: [] }, TODAY);
  const r = rows[0];
  assert.deepEqual(r.nextMilestone, { title: 'Soon', due: day(4), late: false });
  assert.equal(r.milestonesDone, 1);
  assert.equal(r.milestonesTotal, 3);
  assert.equal(r.tasksOpen, 3);
  assert.equal(r.tasksOverdue, 1);
  assert.equal(r.tasksBlocked, 1);
  assert.equal(r.manager.full_name, 'Sam');
});

test('portfolio: money is paid versus budget, with exchange rates', () => {
  const invoices = [
    { project_id: 'p1', amount: 20000, currency: 'BDT', status: 'paid' },
    { project_id: 'p1', amount: 100, currency: 'USD', status: 'paid' },
    { project_id: 'p1', amount: 99999, currency: 'BDT', status: 'pending' }, // not paid: ignored
    { project_id: 'p2', amount: 5, currency: 'BDT', status: 'paid' }, // another project
  ];
  const rates = [{ currency: 'USD', rate_to_base: 120 }];
  const { rows } = buildPortfolio({ projects: [proj({ budget: 64000, currency: 'BDT' })], milestones: [], tasks: [], invoices, rates }, TODAY);
  assert.equal(rows[0].paid, 32000);
  assert.equal(rows[0].paidPct, 50);
  // a project budgeted in USD
  const usd = buildPortfolio({ projects: [proj({ budget: 1000, currency: 'USD' })], milestones: [], tasks: [], invoices: [invoices[1]], rates }, TODAY).rows[0];
  assert.equal(usd.paid, 100);
  assert.equal(usd.paidPct, 10);
  // a currency without a rate cannot be added up: shown as unknown, never as a wrong number
  const noRate = buildPortfolio({ projects: [proj({ budget: 64000 })], milestones: [], tasks: [], invoices, rates: [] }, TODAY).rows[0];
  assert.equal(noRate.paid, null);
  assert.equal(noRate.paidPct, null);
  // no budget: paid is known, the percentage is not
  const nb = buildPortfolio({ projects: [proj({ budget: null })], milestones: [], tasks: [], invoices: [invoices[0]], rates }, TODAY).rows[0];
  assert.equal(nb.paid, 20000);
  assert.equal(nb.paidPct, null);
});

test('the thresholds are the ones we agreed', () => {
  assert.equal(RULES.dueSoonDays, 7);
  assert.equal(RULES.behindAmber, 10);
  assert.equal(RULES.behindRed, 30);
  assert.equal(RULES.milestoneRedDays, 7);
  assert.equal(RULES.overdueTasksRed, 5);
});
