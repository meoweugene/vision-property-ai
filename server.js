// Starts the office panel: node server.js  (PORT and DB_FILE can be set in the environment)
const { openDatabase } = require('./src/db');
const { seed } = require('./src/seed');
const { createApp } = require('./src/app');

const db = openDatabase(process.env.DB_FILE || 'vision.db');
seed(db);
const port = Number(process.env.PORT) || 3000;
createApp(db).listen(port, () => console.log(`Vision Property AI office panel on http://localhost:${port}`));
