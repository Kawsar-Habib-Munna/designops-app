import test from 'node:test';
import assert from 'node:assert/strict';
import { financials, delivery, effort, csvCell, toCsv } from '../../lib/pm/reports.ts';

const row = (o) => ({ id: o.id, name: o.id, client: null, group: 'running', currency: 'BDT', budget: null, paid: null, ...o });
const rates = [{ currency: 'USD', rate_to_base: 120 }];

test('money is converted to the base currency; totals use known projects only', () => {
  const { rows, totals } = financials([
    row({ id: 'a', budget: 100000, paid: 40000 }),
    row({ id: 'b', currency: 'USD', budget: 1000, paid: 250 }), // 120,000 and 30,000
    row({ id: 'c', currency: 'EUR', budget: 500, paid: 100 }), // no rate: left out
    row({ id: 'd', budget: null, paid: 5000 }), // no budget: left out
  ], rates);
  assert.equal(rows[1].budget, 120000);
  assert.equal(rows[1].paid, 30000);
  assert.equal(rows[1].outstanding, 90000);
  assert.equal(rows[1].paidPct, 25);
  assert.equal(rows[2].budget, null);
  assert.equal(rows[3].outstanding, null);
  assert.deepEqual(totals, { budget: 220000, paid: 70000, outstanding: 150000, collectedPct: 32, projects: 2, skipped: 2 });
});

test('outstanding never goes below zero when a project is overpaid', () => {
  const { rows } = financials([row({ id: 'a', budget: 1000, paid: 1500 })], []);
  assert.equal(rows[0].outstanding, 0);
  assert.equal(rows[0].paidPct, 150);
});

test('no projects, no division by zero', () => {
  const { totals } = financials([], []);
  assert.equal(totals.collectedPct, null);
  assert.equal(totals.budget, 0);
});

test('delivery: months, on-time share, open late milestones', () => {
  const d = delivery([
    { due_date: '2026-03-10', completed_at: '2026-03-09' }, // on time, this month
    { due_date: '2026-03-10', completed_at: '2026-03-12' }, // late, this month
    { due_date: '2026-02-20', completed_at: '2026-02-20' }, // on the day: on time
    { due_date: '2025-01-01', completed_at: '2025-01-01' }, // older than the window
    { due_date: '2026-03-01', completed_at: null }, // open and late
    { due_date: '2026-04-01', completed_at: null }, // open, not late
  ], '2026-03-15');
  assert.equal(d.months.length, 6);
  assert.equal(d.months[5].month, '2026-03');
  assert.equal(d.months[0].month, '2025-10');
  assert.deepEqual([d.months[5].done, d.months[5].onTime], [2, 1]);
  assert.deepEqual([d.months[4].done, d.months[4].onTime], [1, 1]);
  assert.equal(d.completed, 4);
  assert.equal(d.onTimePct, 75);
  assert.equal(d.lateOpen, 1);
});

test('delivery with nothing finished', () => {
  const d = delivery([], '2026-01-05');
  assert.equal(d.onTimePct, null);
  assert.equal(d.months[5].month, '2026-01');
  assert.equal(d.months[0].month, '2025-08'); // the window crosses a year
});

test('effort: estimate against logged hours, only projects with either', () => {
  const r = effort(
    [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }],
    [{ project_id: 'a', estimated_hours: 10 }, { project_id: 'a', estimated_hours: 5 }, { project_id: 'b', estimated_hours: null }],
    [{ project_id: 'a', minutes: 450 }, { project_id: 'b', minutes: 90 }, { project_id: null, minutes: 60 }],
  );
  assert.deepEqual(r.rows.map((x) => [x.id, x.estimated, x.logged, x.pct]), [['a', 15, 7.5, 50], ['b', 0, 1.5, null]]);
  assert.equal(r.estimated, 15);
  assert.equal(r.logged, 9);
});

test('csv quoting and formula defusing', () => {
  assert.equal(csvCell('plain'), 'plain');
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(csvCell('+1'), "'+1");
  assert.equal(csvCell(-5), '-5'); // a real negative number is left alone
  assert.equal(csvCell(null), '');
  assert.equal(toCsv([['a', 'b'], [1, 'x,y']]), 'a,b\r\n1,"x,y"');
});
