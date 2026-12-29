// End-to-end HTTP tests of the Sprint 1 acceptance criteria.
require('./setup');
const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { openDatabase } = require('../src/db');
const { seed } = require('../src/seed');
const { createApp } = require('../src/app');

function setup() { const db = openDatabase(':memory:'); seed(db); return { db, app: createApp(db, { sessionSecret: 'test' }) }; }
async function login(app, email, password) {
  const agent = request.agent(app);
  await agent.post('/login').type('form').send({ email, password }).expect(302);
  return agent;
}

test('US01: staff pages redirect to login when not logged in', async () => {
  const { app } = setup();
  const res = await request(app).get('/properties').expect(302);
  assert.match(res.headers.location, /^\/login\?next=/);
});

test('US01: wrong credentials show an error', async () => {
  const { app } = setup();
  const res = await request(app).post('/login').type('form').send({ email: 'manager@vision.test', password: 'nope' }).expect(401);
  assert.match(res.text, /Wrong email or password/);
});

test('US01: valid login opens the dashboard and logout ends the session', async () => {
  const { app } = setup();
  const agent = await login(app, 'consultant@vision.test', 'Consultant2026!');
  const dash = await agent.get('/').expect(200);
  assert.match(dash.text, /Demo Consultant/);
  await agent.post('/logout').expect(302);
  await agent.get('/').expect(302);
});

test('US02: a consultant gets "access denied" on the manager page; the manager can open it', async () => {
  const { app } = setup();
  const consultant = await login(app, 'consultant@vision.test', 'Consultant2026!');
  const denied = await consultant.get('/staff').expect(403);
  assert.match(denied.text, /Access denied/);
  const manager = await login(app, 'manager@vision.test', 'Manager2026!');
  await manager.get('/staff').expect(200);
});

test('US03: a seller without phone or email is rejected; a valid one is saved', async () => {
  const { app, db } = setup();
  const agent = await login(app, 'consultant@vision.test', 'Consultant2026!');
  await agent.post('/sellers').type('form').send({ full_name: 'X', seller_type: 'LocalOwner', country_of_residence: 'Türkiye', preferred_language: 'TR' }).expect(422);
  await agent.post('/sellers').type('form').send({ full_name: 'Seller D (demo)', seller_type: 'LocalOwner', country_of_residence: 'Türkiye', preferred_language: 'TR', phone: '+90 555 000 0004' }).expect(302);
  assert.ok(db.prepare("SELECT 1 FROM seller WHERE full_name = 'Seller D (demo)'").get());
});

test('US05 + US04: a registered property is Draft and its page shows the neighborhood card', async () => {
  const { app } = setup();
  const agent = await login(app, 'consultant@vision.test', 'Consultant2026!');
  const res = await agent.post('/properties').type('form').send({ title: 'Altınkum 1+1 near the beach', property_type: 'Apartment',
    build_status: 'Resale', price_try: '1.800.000', rooms: '1+1', net_area_sqm: '55', gross_area_sqm: '62', seller_id: '1', neighborhood_id: '1' }).expect(302);
  const page = await agent.get(res.headers.location).expect(200);
  assert.match(page.text, /V108/); // seed has V101–V107 since Sprint 2
  assert.match(page.text, />Draft</);
  assert.match(page.text, /Neighborhood card/);
  assert.match(page.text, /Altınkum/);
});

test('US08: changing the price writes a new version shown first in the history', async () => {
  const { app } = setup();
  const agent = await login(app, 'consultant@vision.test', 'Consultant2026!');
  await agent.post('/properties/1/change').type('form').send({ price_try: '3.050.000', status: 'Draft', change_reason: 'Agreed with seller' }).expect(302);
  const page = await agent.get('/properties/1').expect(200);
  const first = page.text.indexOf('Agreed with seller');
  assert.ok(first > 0 && first < page.text.indexOf('Property registered'));
});
