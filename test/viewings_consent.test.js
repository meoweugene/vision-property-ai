// Sprint 2 – acceptance criteria of US22 (viewing request) and US29 (KVKK / İYS consent).
require('./setup');
const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { openDatabase } = require('../src/db');
const { seed } = require('../src/seed');
const { createApp } = require('../src/app');
const viewings = require('../src/viewings');
const consent = require('../src/consent');

const quiet = { log() {} };
function setup() { const db = openDatabase(':memory:'); seed(db, quiet); return { db, app: createApp(db, { sessionSecret: 'test' }) }; }
async function login(app, email = 'consultant@vision.test', password = 'Consultant2026!') {
  const agent = request.agent(app);
  await agent.post('/login').type('form').send({ email, password }).expect(302);
  return agent;
}
const future = () => { const d = new Date(Date.now() + 5 * 864e5); d.setHours(11, 0, 0, 0);
  const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T11:00`; };
const form = () => ({ full_name: 'Test Buyer', email: 'buyer@example.com', phone: '', appointment_type: 'LiveVideo',
  preferred_at: future(), preferred_language: 'DE', kvkk: 'yes', iys: 'yes' });

test('US22: viewing type and preferred date/time are required', () => {
  const { errors } = viewings.validateViewingRequest({ ...form(), appointment_type: '', preferred_at: '' });
  assert.equal(errors.appointment_type, 'err.type');
  assert.equal(errors.preferred_at, 'err.when');
});

test('US22: a date in the past is refused', () => {
  const { errors } = viewings.validateViewingRequest({ ...form(), preferred_at: '2020-01-01T10:00' });
  assert.equal(errors.preferred_at, 'err.when');
});

test('US22: a request on a published listing is saved with status Pending', async () => {
  const { db, app } = setup();
  const res = await request(app).post('/listings/V101/viewings').type('form').send(form()).expect(302);
  assert.match(res.headers.location, /sent=1/);
  const a = db.prepare('SELECT * FROM appointment').get();
  assert.equal(a.status, 'Pending');
  assert.equal(a.appointment_type, 'LiveVideo');
  const agent = await login(app);
  const list = await agent.get('/viewings').expect(200);
  assert.match(list.text, /Test Buyer/);
  assert.match(list.text, /Live video/);
});

test('US22: a listing that is not published cannot be requested', async () => {
  const { db, app } = setup();
  await request(app).post('/listings/V103/viewings').type('form').send(form()).expect(404); // V103 is Paused
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM appointment').get().n, 0);
});

test('US22 + US14: form errors are shown in the buyer language', async () => {
  const { app } = setup();
  const agent = request.agent(app);
  await agent.get('/listings?lang=de').expect(200);
  const res = await agent.post('/listings/V101/viewings').type('form').send({ ...form(), kvkk: '' }).expect(422);
  assert.match(res.text, /KVKK-Zustimmung erforderlich/);
});

test('US29: the viewing request records KVKK and İYS consent per channel with the time', () => {
  const { db } = setup();
  const { value } = viewings.validateViewingRequest(form());
  const { buyerId } = viewings.requestViewing(db, 'V101', value);
  const rows = consent.listConsents(db, 'Buyer', buyerId);
  assert.deepEqual(rows.map((r) => `${r.consent_type}/${r.channel}/${r.granted}`).sort(), ['IYS/SMS/1', 'IYS/WhatsApp/1', 'KVKK/Web/1']);
  assert.ok(rows.every((r) => r.recorded_at));
});

test('US29: a withdrawal is a new record and the old record is kept', () => {
  const { db } = setup();
  consent.recordConsent(db, { subject_type: 'Seller', subject_id: 1, consent_type: 'IYS', channel: 'WhatsApp', granted: true, source: 'test' });
  consent.recordConsent(db, { subject_type: 'Seller', subject_id: 1, consent_type: 'IYS', channel: 'WhatsApp', granted: false, source: 'test' });
  assert.equal(consent.listConsents(db, 'Seller', 1).length, 2);
  assert.equal(consent.hasConsent(db, 'Seller', 1, 'IYS', 'WhatsApp'), false);
  assert.throws(() => db.prepare('UPDATE consent_record SET granted = 1').run(), /append-only/);
  assert.throws(() => db.prepare('DELETE FROM consent_record').run(), /cannot be deleted/);
});

test('US29: messaging is blocked without İYS consent and allowed with it', async () => {
  const { app } = setup();
  const agent = await login(app);
  const blocked = await agent.post('/sellers/1/messages').type('form').send({ channel: 'WhatsApp', body: 'Hello' }).expect(403);
  assert.match(blocked.text, /Blocked: no İYS consent for WhatsApp/);
  await agent.post('/sellers/1/consents').type('form').send({ consent_type: 'IYS', channel: 'WhatsApp', granted: '1' }).expect(302);
  await agent.post('/sellers/1/messages').type('form').send({ channel: 'WhatsApp', body: 'Hello' }).expect(302);
  const page = await agent.get('/sellers/1').expect(200);
  assert.match(page.text, /Queued/);
  assert.match(page.text, /BlockedNoConsent/);
});

test('US29: the seller form consent checkboxes become consent records', async () => {
  const { db, app } = setup();
  const agent = await login(app);
  await agent.post('/sellers').type('form').send({ full_name: 'Seller D (test)', seller_type: 'ForeignOwner', country_of_residence: 'Netherlands',
    preferred_language: 'EN', email: 'd@example.com', kvkk: 'yes', iys_whatsapp: 'yes' }).expect(302);
  const id = db.prepare("SELECT id FROM seller WHERE full_name = 'Seller D (test)'").get().id;
  assert.equal(consent.hasConsent(db, 'Seller', id, 'KVKK', 'Web'), true);
  assert.equal(consent.hasConsent(db, 'Seller', id, 'IYS', 'WhatsApp'), true);
});
