export const RULES = {
  minShiftMinutes: 60,
  maxShiftMinutes: 12 * 60,
  minRestMinutes: 8 * 60,
  dailyRegularMinutes: 9 * 60,
  weeklyRegularMinutes: 48 * 60,
  utcOffsetMinutes: 330 // IST
};

const DAY = 86_400_000;
export const minutesBetween = (a, b) => Math.floor((Date.parse(b) - Date.parse(a)) / 60_000);
export const localDate = iso =>
  new Date(Date.parse(iso) + RULES.utcOffsetMinutes * 60_000).toISOString().slice(0, 10);

/** Monday of the week containing a YYYY-MM-DD date. */
export function weekStart(date) {
  const d = new Date(`${date}T00:00:00Z`);
  return new Date(d - ((d.getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10);
}

/** Returns an error message, or null. `others` = the same person's other shifts. */
export function checkShift(shift, others) {
  const length = minutesBetween(shift.starts_at, shift.ends_at);
  if (length < RULES.minShiftMinutes) return 'Shift must be at least 1 hour';
  if (length > RULES.maxShiftMinutes) return 'Shift cannot exceed 12 hours';
  for (const o of others) {
    // Back-to-back is not an overlap, but it still breaks the rest rule.
    if (shift.starts_at < o.ends_at && shift.ends_at > o.starts_at) return `Overlaps shift #${o.id}`;
    const gap = shift.starts_at >= o.ends_at
      ? minutesBetween(o.ends_at, shift.starts_at)
      : minutesBetween(shift.ends_at, o.starts_at);
    if (gap < RULES.minRestMinutes) return `Less than 8 hours rest from shift #${o.id}`;
  }
  return null;
}

/**
 * records: [{clock_in, clock_out}] for ONE person, covering whole weeks.
 * Overtime = time beyond 9h in a day, plus regular time beyond 48h in a
 * Monday-Sunday week. No minute is counted twice. A shift belongs to the
 * IST date on which the person clocked in.
 */
export function computeOvertime(records) {
  const days = new Map();
  for (const r of records) {
    const date = localDate(r.clock_in);
    days.set(date, (days.get(date) || 0) + minutesBetween(r.clock_in, r.clock_out));
  }
  const weekly = new Map();
  return [...days.keys()].sort().map(date => {
    const worked = days.get(date);
    const week = weekStart(date);
    const before = weekly.get(week) || 0;
    const underDaily = Math.min(worked, RULES.dailyRegularMinutes);
    const regular = Math.min(underDaily, Math.max(0, RULES.weeklyRegularMinutes - before));
    weekly.set(week, before + regular);
    return { date, worked, regular, overtime: worked - regular };
  });
}
