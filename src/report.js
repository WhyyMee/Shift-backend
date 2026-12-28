import { computeOvertime, weekStart, localDate } from './rules.js';

export function monthlyReport(db, month, branchId) {
  const first = `${month}-01`;
  const [y, m] = month.split('-').map(Number);
  const next = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  // Start from the Monday before the 1st so weekly overtime is right at month edges.
  const from = new Date(`${weekStart(first)}T00:00:00+05:30`).toISOString();
  const to = new Date(`${next}T00:00:00+05:30`).toISOString();

  const rows = db.prepare(`
    SELECT u.id AS user_id, u.name, s.branch_id, a.clock_in, a.clock_out
    FROM attendance a JOIN shifts s ON s.id = a.shift_id JOIN users u ON u.id = s.user_id
    WHERE a.clock_out IS NOT NULL AND a.clock_in >= ? AND a.clock_in < ?
    ORDER BY u.name, u.id, a.clock_in`).all(from, to);

  const people = Map.groupBy(rows, r => r.user_id);
  const report = [];
  for (const [userId, records] of people) {
    // Overtime uses all of a person's hours; the branch filter only picks who is listed.
    const inMonth = records.filter(r => localDate(r.clock_in).startsWith(month));
    if (!inMonth.length || (branchId && !inMonth.some(r => r.branch_id === branchId))) continue;
    const days = computeOvertime(records).filter(d => d.date.startsWith(month));
    const sum = k => days.reduce((t, d) => t + d[k], 0);
    report.push({ userId, name: records[0].name, daysPresent: days.length,
      workedMinutes: sum('worked'), regularMinutes: sum('regular'),
      overtimeMinutes: sum('overtime'), days });
  }
  return report;
}

// Quote every cell and defuse spreadsheet formulas.
const cell = v => {
  const s = String(v);
  return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replaceAll('"', '""')}"`;
};

export function toCsv(report) {
  const hours = m => (m / 60).toFixed(2);
  const lines = [['staff_id', 'name', 'date', 'worked_hours', 'regular_hours', 'overtime_hours']];
  for (const p of report)
    for (const d of p.days)
      lines.push([p.userId, p.name, d.date, hours(d.worked), hours(d.regular), hours(d.overtime)]);
  return lines.map(l => l.map(cell).join(',')).join('\r\n') + '\r\n';
}
