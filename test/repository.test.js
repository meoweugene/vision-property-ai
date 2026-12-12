// Database rules for US01, US05 and US08.
require('./setup');
const test = require('node:test');
const assert = require('node:assert/strict');
const { openDatabase } = require('../src/db');
const { seed } = require('../src/seed');
const repo = require('../src/repository');

function freshDb() { const db = openDatabase(':memory:'); seed(db); return db; }

test('US01: passwords are stored as salted hashes, never as plain text', () => {
  const db = freshDb();
  const row = db.prepare("SELECT password_hash FROM consultant WHERE email = 'manager@vision.test'").get();
  assert.match(row.password_hash, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.ok(!row.password_hash.includes('Manager2026!'));
  assert.ok(repo.authenticate(db, 'MANAGER@vision.test', 'Manager2026!'));
  assert.equal(repo.authenticate(db, 'manager@vision.test', 'wrong'), null);
});

test('US05: reference codes are generated in sequence and new properties start as Draft', () => {
  const db = freshDb();
  const before = repo.nextReferenceCode(db);
  const created = repo.createProperty(db, { title: 'Test', property_type: 'Land', build_status: 'Resale', price_try: 900000, rooms: 'Land',
    net_area_sqm: 500, gross_area_sqm: 500, seller_id: 1, neighborhood_id: 1 }, 1);
  assert.equal(created.reference_code, before);
  assert.equal(repo.getProperty(db, created.id).status, 'Draft');
  assert.equal(repo.listVersions(db, created.id).length, 1);
});

test('US05: a property cannot be saved for an unknown seller', () => {
  const db = freshDb();
  assert.throws(() => repo.createProperty(db, { title: 'X', property_type: 'Villa', build_status: 'New', price_try: 1, rooms: '3+1',
    net_area_sqm: 100, gross_area_sqm: 120, seller_id: 999, neighborhood_id: 1 }, 1), /Seller not found/);
});

test('US04: neighborhood names are unique (case-insensitive)', () => {
  const db = freshDb();
  assert.throws(() => repo.createNeighborhood(db, { name: 'akbük', district: 'Didim' }), /already exists/);
});

test('US08: each change appends a version; versions are listed newest first', () => {
  const db = freshDb();
  const id = repo.listProperties(db)[0].id;
  const n = repo.changeProperty(db, id, { price_try: 3000000, status: 'Paused', change_reason: 'Owner travelling' }, 1);
  const versions = repo.listVersions(db, id);
  assert.equal(versions[0].version_number, n);
  assert.equal(versions[0].recorded_status, 'Paused');
  assert.equal(repo.getProperty(db, id).price_try, 3000000);
});

test('US08: properties and versions cannot be deleted or rewritten, even with SQL', () => {
  const db = freshDb();
  assert.throws(() => db.prepare('DELETE FROM property WHERE id = 1').run(), /cannot be deleted/);
  assert.throws(() => db.prepare('DELETE FROM property_version').run(), /cannot be deleted/);
  assert.throws(() => db.prepare('UPDATE property_version SET recorded_price_try = 1').run(), /append-only/);
});
