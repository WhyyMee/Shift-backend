import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { fileURLToPath } from 'node:url';
import { checkShift, minutesBetween, RULES } from './rules.js';
import { monthlyReport, toCsv } from './report.js';

class HttpError extends Error {
  constructor(status, message, details) { super(message); Object.assign(this, { status, details }); }
}
const fail = (...a) => { throw new HttpError(...a); };
const parse = (schema, data) => {
  const r = schema.safeParse(data);
  return r.success ? r.data : fail(400, 'Validation failed', r.error.issues.map(
    i => ({ field: i.path.join('.'), message: i.message })));
};

const id = z.coerce.number().int().positive();
const instant = z.string().datetime({ offset: true }).transform(s => new Date(s).toISOString());
const schemas = {
  login: z.object({ email: z.string().email(), password: z.string().min(1).max(72) }),
  user: z.object({ name: z.string().trim().min(2).max(80), email: z.string().email(),
    password: z.string().min(8).max(72), role: z.enum(['manager', 'staff']), branchId: id }),
  shift: z.object({ userId: id, branchId: id, startsAt: instant, endsAt: instant }),
  clock: z.object({ shiftId: id }),
  manual: z.object({ shiftId: id, clockIn: instant, clockOut: instant }),
  month: z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), branchId: id.optional(),
    format: z.enum(['json', 'csv']).default('json') })
};

export function createApp(db, { secret, now = () => new Date() }) {
  if (!secret) throw new Error('JWT secret is required');
  const app = express();
  app.use(express.json({ limit: '20kb' }));
  app.use(express.static(fileURLToPath(new URL('../public', import.meta.url))));

  const failures = new Map(); // simple in-memory login throttle
  app.post('/api/auth/login', (req, res) => {
    const { email, password } = parse(schemas.login, req.body);
    const key = `${req.ip}|${email}`;
    const f = failures.get(key);
    if (f && f.count >= 5 && Date.now() - f.at < 15 * 60_000) fail(429, 'Too many attempts, try later');
    const u = db.prepare('SELECT * FROM users WHERE email = ? AND active = 1').get(email);
    if (!u || !bcrypt.compareSync(password, u.password_hash)) {
      failures.set(key, { count: (f?.count || 0) + 1, at: Date.now() });
      fail(401, 'Invalid email or password');
    }
    failures.delete(key);
    res.json({ token: jwt.sign({ sub: String(u.id) }, secret, { expiresIn: '8h' }), role: u.role });
  });

  const auth = (req, res, next) => {
    let payload;
    try {
      payload = jwt.verify((req.headers.authorization || '').replace(/^Bearer /, ''), secret,
        { algorithms: ['HS256'] });
    } catch { fail(401, 'Authentication required'); }
    req.user = db.prepare('SELECT id, role, branch_id FROM users WHERE id = ? AND active = 1')
      .get(Number(payload.sub)) || fail(401, 'Authentication required');
    next();
  };
  const allow = (...roles) => (req, res, next) =>
    roles.includes(req.user.role) ? next() : fail(403, 'Not allowed');
  const ownBranch = (user, branchId) => {
    if (user.role === 'manager' && user.branch_id !== branchId) fail(403, 'Outside your branch');
  };
  const getShift = shiftId =>
    db.prepare('SELECT * FROM shifts WHERE id = ?').get(shiftId) || fail(404, 'Shift not found');

  const api = express.Router();
  app.use('/api', auth, api);

  api.post('/users', allow('admin'), (req, res) => {
    const u = parse(schemas.user, req.body);
    if (!db.prepare('SELECT 1 FROM branches WHERE id = ?').get(u.branchId)) fail(404, 'Branch not found');
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(u.email)) fail(409, 'Email already used');
    const r = db.prepare('INSERT INTO users (name,email,password_hash,role,branch_id) VALUES (?,?,?,?,?)')
      .run(u.name, u.email, bcrypt.hashSync(u.password, 10), u.role, u.branchId);
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  });

  function validateShift(req, ignoreId = 0) {
    const s = parse(schemas.shift, req.body);
    ownBranch(req.user, s.branchId);
    if (!db.prepare('SELECT 1 FROM branches WHERE id = ?').get(s.branchId)) fail(404, 'Branch not found');
    const person = db.prepare('SELECT branch_id FROM users WHERE id = ? AND active = 1').get(s.userId)
      || fail(404, 'Staff member not found');
    ownBranch(req.user, person.branch_id);
    const others = db.prepare('SELECT * FROM shifts WHERE user_id = ? AND id <> ?').all(s.userId, ignoreId);
    const problem = checkShift({ starts_at: s.startsAt, ends_at: s.endsAt }, others);
    if (problem) fail(409, problem);
    return [s.userId, s.branchId, s.startsAt, s.endsAt];
  }

  api.post('/shifts', allow('admin', 'manager'), (req, res) => {
    const r = db.prepare('INSERT INTO shifts (user_id,branch_id,starts_at,ends_at,created_by) VALUES (?,?,?,?,?)')
      .run(...validateShift(req), req.user.id);
    res.status(201).json(getShift(r.lastInsertRowid));
  });

  api.get('/shifts', (req, res) => {
    const { role, id: me, branch_id } = req.user;
    const where = role === 'staff' ? ['WHERE user_id = ?', me]
      : role === 'manager' ? ['WHERE branch_id = ?', branch_id] : [''];
    res.json(db.prepare(`SELECT * FROM shifts ${where[0]} ORDER BY starts_at`).all(...where.slice(1)));
  });

  const editable = req => {
    const s = getShift(parse(id, req.params.id));
    ownBranch(req.user, s.branch_id);
    if (db.prepare('SELECT 1 FROM attendance WHERE shift_id = ?').get(s.id))
      fail(409, 'Shift already has attendance');
    return s;
  };
  api.put('/shifts/:id', allow('admin', 'manager'), (req, res) => {
    const s = editable(req);
    db.prepare('UPDATE shifts SET user_id=?, branch_id=?, starts_at=?, ends_at=? WHERE id=?')
      .run(...validateShift(req, s.id), s.id);
    res.json(getShift(s.id));
  });
  api.delete('/shifts/:id', allow('admin', 'manager'), (req, res) => {
    db.prepare('DELETE FROM shifts WHERE id = ?').run(editable(req).id);
    res.status(204).end();
  });

  const ownShift = req => {
    const s = getShift(parse(schemas.clock, req.body).shiftId);
    if (s.user_id !== req.user.id) fail(403, 'Not your shift');
    return s;
  };
  api.post('/attendance/clock-in', (req, res) => {
    const s = ownShift(req), at = now().toISOString();
    if (minutesBetween(at, s.starts_at) > 30 || at >= s.ends_at)
      fail(409, 'Clock-in opens 30 minutes before the shift and closes when it ends');
    if (db.prepare('SELECT 1 FROM attendance WHERE shift_id = ?').get(s.id)) fail(409, 'Already clocked in');
    db.prepare('INSERT INTO attendance (shift_id, clock_in) VALUES (?,?)').run(s.id, at);
    res.status(201).json({ shiftId: s.id, clockIn: at });
  });
  api.post('/attendance/clock-out', (req, res) => {
    const s = ownShift(req), at = now().toISOString();
    const a = db.prepare('SELECT * FROM attendance WHERE shift_id = ? AND clock_out IS NULL').get(s.id)
      || fail(409, 'No open attendance for this shift');
    const length = minutesBetween(a.clock_in, at);
    if (length < 1 || length > 16 * 60) fail(409, 'Invalid duration; ask a manager to correct it');
    db.prepare('UPDATE attendance SET clock_out = ? WHERE id = ?').run(at, a.id);
    res.json({ shiftId: s.id, clockIn: a.clock_in, clockOut: at });
  });
  // Manager correction for missed or wrong punches.
  api.put('/attendance', allow('admin', 'manager'), (req, res) => {
    const b = parse(schemas.manual, req.body);
    const s = getShift(b.shiftId);
    ownBranch(req.user, s.branch_id);
    if (s.user_id === req.user.id) fail(403, 'You cannot correct your own attendance');
    const length = minutesBetween(b.clockIn, b.clockOut);
    if (length < 1 || length > 16 * 60) fail(400, 'Clock-out must be 1 minute to 16 hours after clock-in');
    if (Math.abs(minutesBetween(s.starts_at, b.clockIn)) > RULES.maxShiftMinutes || b.clockOut > now().toISOString())
      fail(400, 'Times must be near the shift and not in the future');
    const clash = db.prepare(`SELECT 1 FROM attendance a JOIN shifts x ON x.id = a.shift_id
      WHERE x.user_id = ? AND x.id <> ? AND a.clock_in < ? AND COALESCE(a.clock_out, '9999') > ?`)
      .get(s.user_id, s.id, b.clockOut, b.clockIn);
    if (clash) fail(409, 'Overlaps other attendance');
    db.prepare(`INSERT INTO attendance (shift_id, clock_in, clock_out) VALUES (?,?,?)
      ON CONFLICT(shift_id) DO UPDATE SET clock_in = excluded.clock_in, clock_out = excluded.clock_out`)
      .run(s.id, b.clockIn, b.clockOut);
    res.json({ shiftId: s.id, clockIn: b.clockIn, clockOut: b.clockOut });
  });

  api.get('/reports/monthly', allow('admin', 'manager'), (req, res) => {
    const q = parse(schemas.month, req.query);
    const branchId = req.user.role === 'manager' ? req.user.branch_id : q.branchId;
    const report = monthlyReport(db, q.month, branchId);
    if (q.format === 'json') return res.json(report);
    res.attachment(`attendance-${q.month}.csv`).type('text/csv').send(toCsv(report));
  });

  app.use((req, res) => res.status(404).json({ error: 'Not found' }));
  app.use((err, req, res, next) => {
    if (String(err.message).includes('SHIFT_OVERLAP')) return res.status(409).json({ error: 'Shift overlaps' });
    const status = err.status || 500;
    if (status === 500) console.error(err);
    res.status(status).json({ error: status === 500 ? 'Server error' : err.message, details: err.details });
  });
  return app;
}
