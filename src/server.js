import { openDb, migrate } from './db.js';
import { createApp } from './app.js';

const db = openDb();
migrate(db);
const port = process.env.PORT || 3000;
createApp(db, { secret: process.env.JWT_SECRET }).listen(port, () =>
  console.log(`http://localhost:${port}`));
