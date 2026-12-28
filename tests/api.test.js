import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { openDb, migrate } from '../src/db.js';
import { createApp } from '../src/app.js';
import { seed, DEMO_PASSWORD } from '../scripts/seed.js';

const db = openDb(':memory:');
migrate(db); seed(db);
let clock = new Date('2026-12-01T03:30:00Z');
const app = createApp(db, { secret: 'test-secret', now: () => clock });
const token = {};
const as = (who, method, url) => request(app)[method](url).set('Authorization', `Bearer ${token[who]}`);
const body = (startsAt, endsAt, userId = 3, branchId = 1) => ({ userId, branchId, startsAt, endsAt });

before(async () => {
  for (const who of ['admin', 'manager', 'ravi', 'neha']) {
    const r = await request(app).post('/api/auth/login')
      .send({ email: `${who}@example.com`, password: DEMO_PASSWORD });
    token[who] = r.body.token;
  }
});

test('migrations are idempotent', () => assert.deepEqual(migrate(db), []));
test('rejects bad passwords and missing tokens', async () => {
  await request(app).post('/api/auth/login').send({ email: 'ravi@example.com', password: 'no' }).expect(401);
  await request(app).get('/api/shifts').expect(401);
});
test('validates input', async () => {
  const r = await as('manager', 'post', '/api/shifts').send({ userId: -1 }).expect(400);
  assert.ok(r.body.details.length >= 3);
});
test('enforces roles and branch scope', async () => {
  const b = body('2026-12-01T09:00:00+05:30', '2026-12-01T17:00:00+05:30');
  await as('ravi', 'post', '/api/shifts').send(b).expect(403);
  await as('manager', 'post', '/api/shifts').send({ ...b, userId: 4 }).expect(403);
  await as('ravi', 'get', '/api/reports/monthly?month=2026-11').expect(403);
});
test('creates a shift, blocks overlap, allows clocking', async () => {
  const b = body('2026-12-01T09:00:00+05:30', '2026-12-01T17:00:00+05:30');
  const made = await as('manager', 'post', '/api/shifts').send(b).expect(201);
  await as('manager', 'post', '/api/shifts').send(b).expect(409);
  const shiftId = made.body.id;
  await as('neha', 'post', '/api/attendance/clock-in').send({ shiftId }).expect(403);
  await as('ravi', 'post', '/api/attendance/clock-in').send({ shiftId }).expect(201);
  await as('ravi', 'post', '/api/attendance/clock-in').send({ shiftId }).expect(409);
  clock = new Date('2026-12-01T11:30:00Z');
  await as('ravi', 'post', '/api/attendance/clock-out').send({ shiftId }).expect(200);
  await as('manager', 'delete', `/api/shifts/${shiftId}`).expect(409);
});
test('database trigger blocks overlap even without the API', () => {
  assert.throws(() => db.prepare(`INSERT INTO shifts (user_id,branch_id,starts_at,ends_at,created_by)
    SELECT user_id,branch_id,starts_at,ends_at,created_by FROM shifts LIMIT 1`).run(), /SHIFT_OVERLAP/);
});
test('monthly report computes overtime and respects branch', async () => {
  const r = await as('manager', 'get', '/api/reports/monthly?month=2026-11').expect(200);
  assert.deepEqual(r.body.map(p => p.name), ['Ravi Trainer']);
  assert.equal(r.body[0].workedMinutes, 120 * 60);
  assert.equal(r.body[0].overtimeMinutes, 24 * 60);
});
test('exports CSV', async () => {
  const r = await as('admin', 'get', '/api/reports/monthly?month=2026-11&format=csv').expect(200);
  assert.match(r.headers['content-disposition'], /attendance-2026-11\.csv/);
  assert.equal(r.text.trim().split('\r\n').length, 25);
});
