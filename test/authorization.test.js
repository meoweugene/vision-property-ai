// Sprint 2 – acceptance criteria of US09, US10 and US11 (EİDS authorization governance).
require('./setup');
const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { openDatabase } = require('../src/db');
const { seed } = require('../src/seed');
const { createApp } = require('../src/app');
const repo = require('../src/repository');
const auth = require('../src/authorization');

const quiet = { log() {} };
function setup() { const db = openDatabase(':memory:'); seed(db, quiet); return { db, app: createApp(db, { sessionSecret: 'test' }) }; }
async function login(app, email = 'consultant@vision.test', password = 'Consultant2026!') {
  const agent = request.agent(app);
  await agent.post('/login').type('form').send({ email, password }).expect(302);
  return agent;
}
const draftId = (db) => db.prepare("SELECT id FROM property WHERE status = 'Draft' ORDER BY id LIMIT 1").get().id;
const valid = { immovable_no: 'TN-48211', eids_verification_code: 'EIDS-7Q2K9', authorization_type: 'Exclusive',
  start_date: '2026-12-01', end_date: '2027-06-01' };

test('US09: all fields are required', () => {
  const { errors } = auth.validateAuthorization({}, '2026-12-20');
  assert.deepEqual(Object.keys(errors).sort(),
    ['authorization_type', 'eids_verification_code', 'end_date', 'immovable_no', 'start_date']);
});

test('US09: the end date must be after the start date', () => {
  const { errors } = auth.validateAuthorization({ ...valid, end_date: '2026-11-30' }, '2026-11-01');
  assert.equal(errors.end_date, 'End date must be after the start date.');
});

test('US09: a valid authorization is saved as Active and shown on the property page', async () => {
  const { db, app } = setup();
  const id = draftId(db);
  const agent = await login(app);
  await agent.post(`/properties/${id}/authorizations`).type('form').send({ ...valid, end_date: auth.today(new Date(Date.now() + 90 * 864e5)) }).expect(302);
  const page = await agent.get(`/properties/${id}`).expect(200);
  assert.match(page.text, /Active: <b>EIDS-7Q2K9<\/b>/);
});

test('US09: the database refuses deleting an authorization', () => {
  const { db } = setup();
  assert.throws(() => db.prepare('DELETE FROM listing_authorization').run(), /cannot be deleted/);
});

test('US10: publishing without an authorization is refused with an error message', async () => {
  const { db, app } = setup();
  const id = draftId(db);
  const agent = await login(app);
  const res = await agent.post(`/properties/${id}/publish`).expect(409);
  assert.match(res.text, /no active EİDS authorization/);
  assert.equal(repo.getProperty(db, id).status, 'Draft');
});

test('US10: publishing with an active authorization sets Published and writes a version', () => {
  const { db } = setup();
  const id = draftId(db);
  auth.recordAuthorization(db, id, valid, 1);
  auth.publishProperty(db, id, 1, '2026-12-20');
  assert.equal(repo.getProperty(db, id).status, 'Published');
  assert.match(repo.listVersions(db, id)[0].change_reason, /Published with EİDS authorization EIDS-7Q2K9/);
});

test('US10: an authorization whose end date has passed does not allow publishing', () => {
  const { db } = setup();
  const id = draftId(db);
  auth.recordAuthorization(db, id, valid, 1);
  assert.throws(() => auth.publishProperty(db, id, 1, '2027-06-02'), (e) => e.code === 'NO_AUTHORIZATION');
});

test('US11: the daily job expires ended authorizations and pauses the listing with a version', () => {
  const { db } = setup();
  const id = draftId(db);
  auth.recordAuthorization(db, id, valid, 1);
  auth.publishProperty(db, id, 1, '2026-12-20');
  const r = auth.expireAuthorizations(db, '2027-06-02');
  assert.ok(r.expired >= 1 && r.paused >= 1);
  assert.equal(repo.getProperty(db, id).status, 'Paused');
  assert.equal(auth.listAuthorizations(db, id)[0].status, 'Expired');
  assert.match(repo.listVersions(db, id)[0].change_reason, /Paused automatically/);
});

test('US11: a renewal creates a new authorization record and keeps the old one', () => {
  const { db } = setup();
  const id = draftId(db);
  auth.recordAuthorization(db, id, valid, 1);
  auth.recordAuthorization(db, id, { ...valid, eids_verification_code: 'EIDS-RENEW1', start_date: '2027-06-01', end_date: '2027-12-01' }, 1);
  const list = auth.listAuthorizations(db, id);
  assert.equal(list.length, 2);
  assert.deepEqual(list.map((a) => a.status), ['Active', 'Replaced']);
});
