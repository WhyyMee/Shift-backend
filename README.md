# Staff Shift & Attendance Backend

Shift planning, attendance and overtime for a chain of gyms and yoga studios.
Node.js 22, Express, SQLite (`node:sqlite`), JWT auth, Zod validation.

## Run
    npm install
    cp .env.example .env      # set a long random JWT_SECRET
    node --env-file=.env scripts/migrate.js
    node --env-file=.env scripts/seed.js
    node --env-file=.env src/server.js
    npm test

Open http://localhost:3000 for the report page (month 2026-11 has seed data).
Demo logins (password `Password@123`): admin@, manager@, ravi@, neha@ example.com.

## API
All `/api` routes except login need `Authorization: Bearer <token>`.

| Method and path | Who | Body / query |
|---|---|---|
| POST /api/auth/login | anyone | email, password |
| POST /api/users | admin | name, email, password, role, branchId |
| GET /api/shifts | all (scoped by role) | |
| POST /api/shifts, PUT /api/shifts/:id | admin, manager | userId, branchId, startsAt, endsAt (ISO 8601 with offset) |
| DELETE /api/shifts/:id | admin, manager | only before attendance exists |
| POST /api/attendance/clock-in, clock-out | own shift | shiftId |
| PUT /api/attendance | admin, manager | shiftId, clockIn, clockOut (correction) |
| GET /api/reports/monthly | admin, manager | month=YYYY-MM, format=json or csv, branchId |

## Shift and overtime rules
- Shifts last 1 to 12 hours, need 8 hours of rest between them and never overlap
  (checked in the API and by database triggers).
- Overtime: time above 9 h in a day, plus regular time above 48 h in a Monday to
  Sunday week. No minute counts twice. Weeks crossing a month edge are counted in full.
- A shift belongs to its clock-in date in IST. Breaks are not tracked.
- Branch managers see their own branch; a listed person's hours include all branches.
- These are project assumptions, not legal advice on labour law.

## Schema
![ER diagram](docs/er-diagram.png)

## Accessibility (target: WCAG 2.1 AA)
The one page uses labelled inputs, a skip link, visible focus, table headers and
a live status message. Automated checks alone do not prove conformance.
Test it by keyboard, at 400% zoom and with a screen reader before claiming it.
