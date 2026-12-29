// System tests (Selenium WebDriver) – office panel: US01–US05, US08–US12.
// Every story has one successful (a) and one unsuccessful (b) scenario. IDs match the report (ST-xx).
const test = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');

let app, d;
test.before(async () => { app = await h.startApp(); d = await h.newDriver(); });
test.after(async () => { await d?.quit(); await app?.stop(); });

test('ST-01 US01 (a) valid login opens the dashboard; logout returns to login', async () => {
  await h.login(d, app.base, 'Consultant');
  assert.match(await h.bodyText(d), /Good day, Demo Consultant/);
  await h.logout(d);
  assert.match(await d.getCurrentUrl(), /\/login$/);
});

test('ST-02 US01 (b) wrong password shows an error and stays on the login page', async () => {
  await d.get(`${app.base}/login`);
  await h.type(d, 'email', 'consultant@vision.test');
  await h.type(d, 'password', 'wrong-password');
  await h.click(d, 'main button[type=submit]');
  assert.match(await h.bodyText(d), /Wrong email or password/);
  assert.match(await d.getCurrentUrl(), /\/login/);
});

test('ST-03 US02 (a) the manager adds a consultant on the Staff page', async () => {
  await h.login(d, app.base, 'Manager');
  await d.get(`${app.base}/staff`);
  await h.type(d, 'full_name', 'New Consultant');
  await h.type(d, 'email', 'new.consultant@vision.test');
  await h.set(d, 'role', 'Consultant');
  await h.type(d, 'password', 'StrongPass2027');
  await h.click(d, 'main form button[type=submit]');
  assert.match(await h.bodyText(d), /New Consultant was added as Consultant/);
  await h.logout(d);
});

test('ST-04 US02 (b) a consultant opening the Staff page gets "Access denied"', async () => {
  await h.login(d, app.base, 'Consultant');
  await d.get(`${app.base}/staff`);
  assert.match(await h.bodyText(d), /Access denied/);
});

test('ST-05 US03 (a) a seller with an e-mail is saved', async () => {
  await d.get(`${app.base}/sellers/new`);
  await h.type(d, 'full_name', 'Seller E (test)');
  await h.set(d, 'seller_type', 'ForeignOwner');
  await h.type(d, 'country_of_residence', 'Netherlands');
  await h.set(d, 'preferred_language', 'EN');
  await h.type(d, 'email', 'seller.e@example.com');
  await h.click(d, 'main form button[type=submit]');
  assert.match(await h.bodyText(d), /Seller Seller E \(test\) saved/);
});

test('ST-06 US03 (b) a seller without phone and e-mail is refused', async () => {
  await d.get(`${app.base}/sellers/new`);
  await h.type(d, 'full_name', 'Seller F (test)');
  await h.set(d, 'seller_type', 'LocalOwner');
  await h.type(d, 'country_of_residence', 'Türkiye');
  await h.set(d, 'preferred_language', 'TR');
  await h.click(d, 'main form button[type=submit]');
  assert.match(await h.bodyText(d), /Enter a phone number or an email address/);
});

test('ST-07 US04 (a) a new neighborhood card is saved', async () => {
  await d.get(`${app.base}/neighborhoods`);
  await h.type(d, 'name', 'Didim Merkez');
  await h.type(d, 'description', 'Town centre with the market');
  await h.click(d, 'main form button[type=submit]');
  assert.match(await h.bodyText(d), /Neighborhood Didim Merkez saved/);
});

test('ST-08 US04 (b) a duplicate neighborhood name is refused', async () => {
  await d.get(`${app.base}/neighborhoods`);
  await h.type(d, 'name', 'akbük');
  await h.click(d, 'main form button[type=submit]');
  assert.match(await h.bodyText(d), /already exists/);
});

async function propertyForm(values) {
  await d.get(`${app.base}/properties/new`);
  await h.type(d, 'title', values.title);
  await h.set(d, 'seller_id', '1');
  await h.set(d, 'neighborhood_id', '1');
  await h.set(d, 'property_type', 'Apartment');
  await h.set(d, 'build_status', 'Resale');
  await h.type(d, 'price_try', values.price);
  await h.type(d, 'rooms', '1+1');
  await h.type(d, 'net_area_sqm', values.net);
  await h.type(d, 'gross_area_sqm', values.gross);
  await h.click(d, 'main form button[type=submit]');
}

test('ST-09 US05 (a) a registered property gets a reference code and status Draft', async () => {
  await propertyForm({ title: 'System test 1+1', price: '1.950.000', net: '55', gross: '62' });
  const t = await h.bodyText(d);
  assert.match(t, /Property V108 registered as Draft/);
  assert.match(t, /Neighborhood card/i);
});

test('ST-10 US05 (b) a gross area smaller than the net area is refused', async () => {
  await propertyForm({ title: 'Wrong areas', price: '1.950.000', net: '80', gross: '60' });
  assert.match(await h.bodyText(d), /Gross area cannot be smaller than net area/);
});

test('ST-11 US08 (a) a price change with a reason is saved as a new version shown first', async () => {
  await d.get(`${app.base}/properties/8`);
  await h.type(d, 'price_try', '1.890.000');
  await h.type(d, 'change_reason', 'Seller lowered the price');
  await h.click(d, 'form[action$="/change"] button');
  const t = await h.bodyText(d);
  assert.match(t, /Saved as version 2/);
  const first = await (await h.$(d, 'form[action$="/change"]')).findElement(h.By.xpath('ancestor::div[1]//tbody/tr[1]')).getText();
  assert.match(first, /v2 1\.890\.000/);
});

test('ST-12 US08 (b) a change without a reason is refused and no version is added', async () => {
  await d.get(`${app.base}/properties/8`);
  await h.type(d, 'price_try', '1.800.000');
  await h.click(d, 'form[action$="/change"] button');
  assert.match(await h.bodyText(d), /A reason is required for every change/);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM property_version WHERE property_id = 8').get().n, 2);
});

test('ST-13 US09 (a) a valid EİDS authorization is recorded as Active', async () => {
  await d.get(`${app.base}/properties/8`);
  await h.type(d, 'immovable_no', 'TN-ST-0013');
  await h.type(d, 'eids_verification_code', 'EIDS-ST13A');
  await h.set(d, 'authorization_type', 'Exclusive');
  await h.set(d, 'start_date', h.dateOnly(-1));
  await h.set(d, 'end_date', h.dateOnly(180));
  await h.click(d, '#auth-btn');
  assert.match(await h.bodyText(d), /Active: EIDS-ST13A · Exclusive/);
});

test('ST-14 US09 (b) an end date before the start date is refused', async () => {
  await d.get(`${app.base}/properties/7`);
  await h.type(d, 'immovable_no', 'TN-ST-0014');
  await h.type(d, 'eids_verification_code', 'EIDS-ST14B');
  await h.set(d, 'authorization_type', 'NonExclusive');
  await h.set(d, 'start_date', h.dateOnly(30));
  await h.set(d, 'end_date', h.dateOnly(10));
  await h.click(d, '#auth-btn');
  assert.match(await h.bodyText(d), /End date must be after the start date/);
});

test('ST-15 US10 (a) a property with an active authorization is published', async () => {
  await d.get(`${app.base}/properties/8`);
  await h.click(d, '#publish-btn');
  assert.match(await h.bodyText(d), /V108 is now Published/);
});

test('ST-16 US10 (b) publishing without an authorization is refused', async () => {
  await d.get(`${app.base}/properties/7`);
  await h.click(d, '#publish-btn');
  assert.match(await h.bodyText(d), /no active EİDS authorization/);
  assert.equal(app.db.prepare('SELECT status FROM property WHERE id = 7').get().status, 'Draft');
});

test('ST-19 US12 (a) the dashboard lists an authorization ending within 14 days', async () => {
  await d.get(`${app.base}/`);
  const box = await (await h.$(d, '#ending-soon')).getText();
  assert.match(box, /V106/);
  assert.match(box, /\b10\b/); // days left
});

test('ST-20 US12 (b) an authorization ending in 160 days is not listed', async () => {
  await d.get(`${app.base}/`);
  const box = await (await h.$(d, '#ending-soon')).getText();
  assert.doesNotMatch(box, /V101/);
});
