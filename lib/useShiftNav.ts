'use client';

// The week / day navigation of the Shifts and Schedule pages: one chosen day decides everything. The Week view shows the week that
// day is in; the Day view shows the day itself. The arrows move a week or a day, depending on the view.
import { useState } from 'react';
import { todayISO } from './format';
import { addDays, weekDays, weekStartOf } from './pm/workload';

export type ShiftView = 'week' | 'day';

export function useShiftNav() {
  const today = todayISO();
  const [view, setView] = useState<ShiftView>('week');
  const [day, setDay] = useState(today);
  const weekStart = weekStartOf(day);
  return {
    today,
    view,
    setView,
    day,
    weekStart,
    weekEnd: addDays(weekStart, 6),
    days: weekDays(weekStart),
    move: (delta: number) => setDay(addDays(day, view === 'week' ? delta * 7 : delta)),
    now: () => setDay(today),
    atNow: view === 'week' ? weekStart === weekStartOf(today) : day === today,
  };
}
export type ShiftNav = ReturnType<typeof useShiftNav>;
