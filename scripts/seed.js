import bcrypt from 'bcryptjs';
import { pathToFileURL } from 'node:url';
import { openDb, migrate } from '../src/db.js';

export const DEMO_PASSWORD = 'Password@123'; // demo only

export function seed(db) {
  if (db.prepare('SELECT 1 FROM users').get()) return false;
  const hash = bcrypt.hashSync(DEMO_PASSWORD, 10);
  db.exec(`INSERT INTO branches (id,name,type) VALUES (1,'Alkapuri Gym','gym'), (2,'Gotri Yoga Studio','yoga')`);
  const user = db.prepare('INSERT INTO users (id,name,email,password_hash,role,branch_id) VALUES (?,?,?,?,?,?)');
  [[1, 'Asha Admin', 'admin', 'admin', null], [2, 'Manav Manager', 'manager', 'manager', 1],
   [3, 'Ravi Trainer', 'ravi', 'staff', 1], [4, 'Neha Instructor', 'neha', 'staff', 2]]
    .forEach(([id, name, mail, role, branch]) => user.run(id, name, `${mail}@example.com`, hash, role, branch));

  const shift = db.prepare('INSERT INTO shifts (user_id,branch_id,starts_at,ends_at,created_by) VALUES (?,?,?,?,1)');
  const att = db.prepare('INSERT INTO attendance (shift_id,clock_in,clock_out) VALUES (?,?,?)');
  const iso = (d, t) => new Date(`2026-11-${String(d).padStart(2, '0')}T${t}:00+05:30`).toISOString();
  // Two weeks, Monday-Saturday. Ravi works 10h days (daily + weekly OT); Neha 7h.
  for (const day of [2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14]) {
    for (const [uid, branch, from, to] of [[3, 1, '07:00', '17:00'], [4, 2, '08:00', '15:00']]) {
      const r = shift.run(uid, branch, iso(day, from), iso(day, to));
      att.run(r.lastInsertRowid, iso(day, from), iso(day, to));
    }
  }
  return true;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = openDb();
  migrate(db);
  console.log(seed(db) ? 'Seeded demo data' : 'Database already has data; skipped');
}
