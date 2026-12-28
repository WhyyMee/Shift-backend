import { openDb, migrate } from '../src/db.js';
console.log('Applied:', migrate(openDb()).join(', ') || 'nothing new');
