// Sprint 2 – acceptance criteria of US13 (buyer search) and US14 (TR/DE/EN interface).
require('./setup');
const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { openDatabase } = require('../src/db');
const { seed } = require('../src/seed');
const { createApp } = require('../src/app');
const repo = require('../src/repository');
const auth = require('../src/authorization');
const search = require('../src/search');
const { MESSAGES } = require('../src/i18n');

const quiet = { log() {} };
function setup() { const db = openDatabase(':memory:'); seed(db, quiet); return { db, app: createApp(db, { sessionSecret: 'test' }) }; }
const nbId = (db, name) => db.prepare('SELECT id FROM neighborhood WHERE name = ?').get(name).id;

test('US13: only Published properties with an active authorization are found', () => {
  const { db } = setup();
  const refs = search.searchListings(db, {}).map((p) => p.reference_code);
  const statuses = db.prepare('SELECT reference_code, status FROM property').all();
  for (const s of statuses) if (s.status !== 'Published') assert.ok(!refs.includes(s.reference_code), `${s.reference_code} is ${s.status}`);
  assert.ok(refs.length >= 4);
});

test('US13: a listing whose authorization has ended disappears from the search at once', () => {
  const { db } = setup();
  const later = '2099-01-01';
  assert.equal(search.searchListings(db, {}, later).length, 0);
});

test('US13: filters can be combined (neighborhood + type + rooms + build status + price range)', () => {
  const { db } = setup();
  const f = search.parseFilters({ neighborhood_id: String(nbId(db, 'Akbük')), property_type: 'Apartment', rooms: '2+1',
    build_status: 'New', min_price: '3.000.000', max_price: '3.600.000' });
  const r = search.searchListings(db, f);
  assert.deepEqual(r.map((p) => p.title), ['Akbük 2+1 garden flat in a pool complex']);
});

test('US13: unknown filter values are ignored and a reversed price range is corrected', () => {
  const f = search.parseFilters({ property_type: 'Castle', rooms: '9+9', min_price: '5000000', max_price: '1000000' });
  assert.equal(f.property_type, null);
  assert.equal(f.rooms, null);
  assert.deepEqual([f.min_price, f.max_price], [1000000, 5000000]);
});

test('US13: results come back in under 2 seconds with 2,000 published listings', () => {
  const { db } = setup();
  const sellerId = db.prepare('SELECT id FROM seller LIMIT 1').get().id;
  const nbs = db.prepare('SELECT id FROM neighborhood').all().map((n) => n.id);
  const insert = db.prepare(`INSERT INTO property (reference_code, title, property_type, build_status, price_try, rooms,
    net_area_sqm, gross_area_sqm, status, seller_id, neighborhood_id) VALUES (?, ?, 'Apartment', 'Resale', ?, '2+1', 80, 90, 'Published', ?, ?)`);
  const ins = db.prepare(`INSERT INTO listing_authorization (property_id, immovable_no, eids_verification_code, authorization_type,
    start_date, end_date) VALUES (?, 'LOAD', 'LOAD-TEST', 'Exclusive', '2026-01-01', '2099-01-01')`);
  db.exec('BEGIN');
  for (let i = 0; i < 2000; i++) {
    const id = Number(insert.run(`L${i}`, `Load test ${i}`, 1500000 + i * 1000, sellerId, nbs[i % nbs.length]).lastInsertRowid);
    ins.run(id);
  }
  db.exec('COMMIT');
  const t0 = performance.now();
  const all = search.searchListings(db, {});
  const some = search.searchListings(db, search.parseFilters({ neighborhood_id: String(nbs[0]), min_price: '1600000', max_price: '2500000' }));
  const ms = performance.now() - t0;
  assert.ok(all.length >= 2000 && some.length > 0);
  assert.ok(ms < 2000, `search took ${ms.toFixed(0)} ms`);
});

test('US13: the buyer page lists results and a listing page opens without login', async () => {
  const { app } = setup();
  const list = await request(app).get('/listings?lang=en&rooms=2%2B1').expect(200);
  assert.match(list.text, /listings found/);
  await request(app).get('/listings/V101').expect(200);
  await request(app).get('/listings/V103').expect(404); // V103 is Paused
});

test('US14: every buyer text exists in Turkish, English and German', () => {
  const keys = Object.keys(MESSAGES.en).sort();
  assert.deepEqual(Object.keys(MESSAGES.tr).sort(), keys);
  assert.deepEqual(Object.keys(MESSAGES.de).sort(), keys);
  for (const l of ['tr', 'en', 'de']) for (const k of keys) assert.ok(MESSAGES[l][k].trim(), `${l}.${k} is empty`);
});

test('US14: the language switch is on every buyer page and the choice is remembered', async () => {
  const { app } = setup();
  const agent = request.agent(app);
  const first = await agent.get('/listings?lang=de').expect(200);
  assert.match(first.text, /<html lang="de">/);
  assert.match(first.text, /Angebote gefunden/);
  assert.match(first.text, /hreflang="tr"/);
  const detail = await agent.get('/listings/V101').expect(200); // no ?lang= : the cookie is used
  assert.match(detail.text, /<html lang="de">/);
  assert.match(detail.text, /Zimmer/);
  const tr = await agent.get('/listings?lang=tr').expect(200);
  assert.match(tr.text, /ilan bulundu/);
});

test('US14: without a choice the browser language is used', async () => {
  const { app } = setup();
  const res = await request(app).get('/listings').set('Accept-Language', 'tr-TR,tr;q=0.9').expect(200);
  assert.match(res.text, /<html lang="tr">/);
});
