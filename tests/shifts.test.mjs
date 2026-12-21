import test from 'node:test';
import assert from 'node:assert/strict';
import { shiftMinutes, hoursLabel, buildShiftGrid, hhmm } from '../lib/shifts.ts';

const days = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27'];
const people = [{ id: 'a', full_name: 'Ana' }, { id: 'b', full_name: 'Bo' }];

test('shiftMinutes counts the hours and wraps past midnight', () => {
  assert.equal(shiftMinutes('16:00:00', '21:00:00'), 300);
  assert.equal(shiftMinutes('22:00', '02:00'), 240);
  assert.equal(shiftMinutes(null, '10:00'), 0);
});

test('hoursLabel and hhmm', () => {
  assert.equal(hoursLabel(1500), '25h');
  assert.equal(hoursLabel(390), '6h 30m');
  assert.equal(hoursLabel(45), '45m');
  assert.equal(hoursLabel(0), '—');
  assert.equal(hhmm('16:00:00'), '16:00');
});

test('the grid puts the shift and the tasks of each day in the right cell', () => {
  const shifts = [
    { id: '1', user_id: 'a', shift_date: '2026-12-21', kind: 'work', start_time: '16:00:00', end_time: '21:00:00' },
    { id: '2', user_id: 'a', shift_date: '2026-12-22', kind: 'work', start_time: '16:00:00', end_time: '20:00:00' },
    { id: '3', user_id: 'a', shift_date: '2026-12-23', kind: 'off', start_time: null, end_time: null },
  ];
  const tasks = [
    { id: 't1', title: 'Design hero', status: 'todo', assignee_id: 'a', assigned_date: '2026-12-21' },
    { id: 't2', title: 'Another', status: 'done', assignee_id: 'a', assigned_date: '2026-12-21' },
    { id: 't3', title: 'Aaa first', status: 'todo', assignee_id: 'a', assigned_date: '2026-12-21' },
    { id: 't4', title: 'Bo task', status: 'todo', assignee_id: 'b', assigned_date: '2026-12-21' },
    { id: 't5', title: 'Nobody', status: 'todo', assignee_id: null, assigned_date: '2026-12-21' },
  ];
  const g = buildShiftGrid(people, shifts, tasks, days);
  const a = g.rows[0];
  assert.equal(a.minutes, 540);
  assert.equal(a.shifts, 2);
  assert.equal(a.cells[0].kind, 'work');
  assert.deepEqual(a.cells[0].slots, [{ start: '16:00', end: '21:00' }]);
  assert.deepEqual(a.cells[0].tasks.map((t) => t.title), ['Aaa first', 'Design hero', 'Another']); // open first, done last
  assert.equal(a.cells[2].kind, 'off');
  assert.equal(a.cells[3].kind, 'none');
  assert.equal(a.cells[5].weekend, true);
  assert.equal(a.cells[4].weekend, false);
  assert.deepEqual(g.rows[1].cells[0].tasks.map((t) => t.title), ['Bo task']);
  assert.equal(g.dayMinutes[0], 300);
  assert.equal(g.dayShifts[1], 1);
  assert.equal(g.totalMinutes, 540);
});

import { copyWeek, applyShift, hasOverlap } from '../lib/shifts.ts';

test('copyWeek moves every shift seven days on and keeps person, kind and times', () => {
  const prev = [
    { id: '1', user_id: 'a', shift_date: '2026-12-14', kind: 'work', start_time: '16:00:00', end_time: '21:00:00' },
    { id: '2', user_id: 'b', shift_date: '2026-12-20', kind: 'off', start_time: null, end_time: null },
  ];
  const next = copyWeek(prev, '2026-12-14', '2026-12-21');
  assert.deepEqual(next[0], { user_id: 'a', shift_date: '2026-12-21', kind: 'work', start_time: '16:00:00', end_time: '21:00:00' });
  assert.deepEqual(next[1], { user_id: 'b', shift_date: '2026-12-27', kind: 'off', start_time: null, end_time: null });
});

test('applyShift builds one row per chosen day, with times only for a work shift', () => {
  assert.deepEqual(applyShift('a', ['2026-12-21', '2026-12-22'], 'work', [{ start: '09:00', end: '17:00' }]), [
    { user_id: 'a', shift_date: '2026-12-21', kind: 'work', start_time: '09:00', end_time: '17:00' },
    { user_id: 'a', shift_date: '2026-12-22', kind: 'work', start_time: '09:00', end_time: '17:00' },
  ]);
  assert.deepEqual(applyShift('a', ['2026-12-23'], 'off', [{ start: '09:00', end: '17:00' }]), [{ user_id: 'a', shift_date: '2026-12-23', kind: 'off', start_time: null, end_time: null }]);
});

test('a day can hold several shifts: they are listed in order and their hours add up', () => {
  const shifts = [
    { id: '1', user_id: 'a', shift_date: '2026-12-21', kind: 'work', start_time: '16:00:00', end_time: '20:00:00' },
    { id: '2', user_id: 'a', shift_date: '2026-12-21', kind: 'work', start_time: '09:00:00', end_time: '13:00:00' },
  ];
  const g = buildShiftGrid(people, shifts, [], days);
  const cell = g.rows[0].cells[0];
  assert.deepEqual(cell.slots, [{ start: '09:00', end: '13:00' }, { start: '16:00', end: '20:00' }]);
  assert.equal(cell.minutes, 480);
  assert.equal(g.rows[0].shifts, 2);
  assert.equal(g.dayShifts[0], 2);
});

test('applyShift with two shifts gives two rows per chosen day', () => {
  const rows = applyShift('a', ['2026-12-21', '2026-12-22'], 'work', [{ start: '09:00', end: '13:00' }, { start: '16:00', end: '20:00' }]);
  assert.equal(rows.length, 4);
});

test('hasOverlap finds shifts that share time, also across midnight', () => {
  assert.equal(hasOverlap([{ start: '09:00', end: '13:00' }, { start: '16:00', end: '20:00' }]), false);
  assert.equal(hasOverlap([{ start: '09:00', end: '13:00' }, { start: '12:00', end: '16:00' }]), true);
  assert.equal(hasOverlap([{ start: '09:00', end: '13:00' }, { start: '13:00', end: '16:00' }]), false);
  assert.equal(hasOverlap([{ start: '22:00', end: '02:00' }, { start: '01:00', end: '03:00' }]), false); // the second is the same morning of the next day only if it starts later; the check is by start order within the day
});

import { timelineSegments } from '../lib/shifts.ts';

test('timelineSegments draws each shift on the 24 hour line and carries a night shift over midnight', () => {
  const today = { slots: [{ start: '09:00', end: '13:00' }, { start: '22:00', end: '02:00' }] };
  const yesterday = { slots: [{ start: '23:00', end: '03:00' }] };
  const segs = timelineSegments(today, yesterday);
  assert.deepEqual(segs.map((s) => [s.from, s.to, s.fromPrev, s.toNext]), [
    [0, 180, true, false], // the end of last night's shift
    [540, 780, false, false],
    [1320, 1440, false, true], // runs on to the next day
  ]);
  assert.deepEqual(timelineSegments({ slots: [] }, null), []);
});

import { minutesToTime } from '../lib/shifts.ts';

test('minutesToTime writes the end of the day as 00:00, and a shift ending then stays on its day', () => {
  assert.equal(minutesToTime(540), '09:00');
  assert.equal(minutesToTime(1290), '21:30');
  assert.equal(minutesToTime(1440), '00:00');
  const segs = timelineSegments({ slots: [{ start: '20:00', end: '00:00' }] }, null);
  assert.deepEqual(segs.map((s) => [s.from, s.to, s.toNext]), [[1200, 1440, false]]);
  assert.equal(shiftMinutes('20:00', '00:00'), 240);
});
