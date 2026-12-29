// Starts the buyer site and the office panel: node server.js  (PORT and DB_FILE can be set in the environment)
const { openDatabase } = require('./src/db');
const { seed } = require('./src/seed');
const { createApp } = require('./src/app');
const { startExpiryJob } = require('./src/authorization');

const db = openDatabase(process.env.DB_FILE || 'vision.db');
seed(db);
startExpiryJob(db); // US11: pause listings whose EİDS authorization has ended (now and daily)
const port = Number(process.env.PORT) || 3000;
createApp(db).listen(port, () => console.log(`Vision Property AI on http://localhost:${port}  (buyer site: /listings, office panel: /login)`));
