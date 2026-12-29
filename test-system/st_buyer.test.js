// System tests (Selenium WebDriver) – buyer site and viewing handling: US11, US13–US17, US22, US23, US29.
// Every story has one successful (a) and one unsuccessful (b) scenario. IDs match the report (ST-xx).
const test = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');

let app, d;
test.before(async () => { app = await h.startApp(); d = await h.newDriver(); });
test.after(async () => { await d?.quit(); await app?.stop(); });
const refsOnPage = async (css) => Promise.all((await h.$$(d, css)).map((e) => e.getAttribute('data-ref')));
const cardRefs = async () => Promise.all((await h.$$(d, '.listing .ref')).map((e) => e.getText()));

test.describe('US11 – expiry job (separate application with an ended authorization)', () => {
  let app2;
  test.before(async () => {
    // Test data: the authorization of V101 ended yesterday. The daily job runs when the server starts.
    app2 = await h.startApp({ prepare: (db) => db.prepare(`UPDATE listing_authorization SET end_date = date('now', 'localtime', '-1 day')
      WHERE property_id = (SELECT id FROM property WHERE reference_code = 'V101')`).run() });
  });
  test.after(async () => app2.stop());

  test('ST-17 US11 (a) a listing whose authorization ended is paused with a version and leaves the buyer site', async () => {
    await d.get(`${app2.base}/listings?lang=en`);
    assert.ok(!(await cardRefs()).includes('V101'));
    await h.login(d, app2.base, 'Consultant');
    await d.get(`${app2.base}/properties/1`);
    const t = await h.bodyText(d);
    assert.match(t, /Paused automatically: EİDS authorization DEMO-EIDS-2001 ended/);
    await h.logout(d);
  });

  test('ST-18 US11 (b) a listing with a valid authorization is not paused', async () => {
    await d.get(`${app2.base}/listings?lang=en`);
    assert.ok((await cardRefs()).includes('V102'));
    assert.equal(app2.db.prepare("SELECT status FROM property WHERE reference_code = 'V102'").get().status, 'Published');
  });
});

test('ST-21 US13 (a) combined filters (Akbük + 2+1) return only matching published listings', async () => {
  await d.get(`${app.base}/listings?lang=en`);
  const akbuk = app.db.prepare("SELECT id FROM neighborhood WHERE name = 'Akbük'").get().id;
  await h.set(d, 'neighborhood_id', String(akbuk), '#search-form');
  await h.set(d, 'rooms', '2+1', '#search-form');
  await h.click(d, '#search-form button[type=submit]');
  assert.match(await h.bodyText(d), /2 listings found/);
  for (const card of await h.$$(d, '.listing')) assert.match(await card.getText(), /Akbük/);
});

test('ST-22 US13 (b) a price range without listings shows the "no listing" message', async () => {
  await d.get(`${app.base}/listings?lang=en`);
  await h.type(d, 'max_price', '1.000.000', '#search-form');
  await h.click(d, '#search-form button[type=submit]');
  assert.match(await h.bodyText(d), /No listing matches these filters/);
});

test('ST-23 US14 (a) switching to German translates the page and the choice is remembered', async () => {
  await d.get(`${app.base}/listings?lang=en`);
  await h.click(d, 'a[hreflang="de"]');
  assert.match(await h.bodyText(d), /Angebote gefunden/);
  await d.get(`${app.base}/listings/V101`); // no ?lang=
  assert.equal(await (await h.$(d, 'html')).getAttribute('lang'), 'de');
  assert.match(await h.bodyText(d), /Besichtigung anfragen/);
});

test('ST-24 US14 (b) an unsupported language (?lang=fr) is ignored; the remembered language stays', async () => {
  await d.get(`${app.base}/listings?lang=fr`);
  assert.equal(await (await h.$(d, 'html')).getAttribute('lang'), 'de');
  await d.get(`${app.base}/listings?lang=en`); // back to English for the next tests
});

const NL = 'Near the beach in Akbük, 2+1 with a pool, up to 95.000 EUR, for holidays';
async function ask(sentence) {
  await d.get(`${app.base}/match?lang=en`);
  await h.type(d, 'q', sentence, '#match-form');
  await h.click(d, '#match-btn');
}

test('ST-25 US15 (a) a sentence becomes criteria the buyer can see and correct', async () => {
  await d.get(`${app.base}/match?lang=en`);
  await h.type(d, 'q', NL, '#match-form');
  await h.click(d, '#match-btn');
  assert.equal(await (await h.$(d, '#crit-rooms')).getAttribute('value'), '2+1');
  assert.match(await (await h.$(d, '#crit-neighborhood option:checked')).getText(), /Akbük/);
  assert.equal(await (await h.$(d, '#crit-budget')).getAttribute('value'), '95000');
  await h.set(d, 'rooms', '3+1', '#criteria');
  await h.click(d, '#correct-btn');
  assert.equal(await (await h.$(d, '#crit-rooms')).getAttribute('value'), '3+1');
  assert.equal(app.db.prepare('SELECT source FROM search_profile ORDER BY id DESC LIMIT 1').get().source, 'Corrected');
});

test('ST-26 US15 (b) an empty sentence is refused with a message', async () => {
  await d.get(`${app.base}/match?lang=en`);
  await h.type(d, 'q', '', '#match-form');
  await h.click(d, '#match-btn');
  assert.match(await h.bodyText(d), /Please describe the home you are looking for/);
  assert.equal((await h.$$(d, '.match')).length, 0);
});

test('ST-27 US16a (a) three published listings are shown, best first, with fits and trade-offs', async () => {
  await ask(NL);
  const refs = await refsOnPage('.match');
  assert.equal(refs.length, 3);
  const scores = await Promise.all((await h.$$(d, '.match .score b')).map(async (e) => Number(await e.getText())));
  assert.deepEqual([...scores].sort((a, b) => b - a), scores);
  assert.match(await (await h.$(d, '.match')).getText(), /Why it fits[\s\S]*Within budget/i);
  const published = app.db.prepare("SELECT reference_code FROM property WHERE status = 'Published'").all().map((r) => r.reference_code);
  for (const r of refs) assert.ok(published.includes(r));
});

test('ST-28 US16a (b) with a budget no listing meets, the matches show the over-budget trade-off', async () => {
  await ask('2+1 apartment up to 20.000 EUR');
  const first = await (await h.$(d, '.match')).getText();
  assert.match(first, /% over budget/);
  assert.doesNotMatch(first, /Within budget/);
});

test('ST-29 US17 (a) name and phone are masked before analysis and are not in the AI log', async () => {
  await ask('My name is Anna Becker, +49 151 2345 6789. ' + NL);
  assert.doesNotMatch(await d.getCurrentUrl(), /Anna|Becker|2345/); // not in the address (history, server logs)
  const t = await h.bodyText(d);
  assert.match(t, /My name is \[NAME\], \[PHONE\]/);
  assert.doesNotMatch(t, /Anna|Becker|2345/);
  const logs = app.db.prepare('SELECT masked_input FROM ai_log').all().map((r) => r.masked_input).join(' ');
  assert.doesNotMatch(logs, /Anna|Becker|2345 6789/);
});

test('ST-30 US17 (b) a sentence without personal data is not changed (the price is not taken for a phone)', async () => {
  await ask(NL);
  assert.match(await h.bodyText(d), /Your text: “Near the beach in Akbük, 2\+1 with a pool, up to 95\.000 EUR, for holidays”/);
});

async function viewingForm({ kvkk }) {
  await d.get(`${app.base}/listings/V104?lang=en`);
  await h.type(d, 'full_name', 'System Test Buyer', '#viewing');
  await h.type(d, 'email', 'st.buyer@example.com', '#viewing');
  await h.set(d, 'appointment_type', 'LiveVideo', '#viewing');
  await h.set(d, 'preferred_at', h.futureLocal(6), '#viewing');
  await h.set(d, 'preferred_language', 'EN', '#viewing');
  await h.set(d, 'kvkk', kvkk, '#viewing');
  await h.click(d, '#viewing-btn');
}

test('ST-31 US22 (a) a viewing request is sent and saved as Pending', async () => {
  await viewingForm({ kvkk: true });
  assert.match(await h.bodyText(d), /Your request was received\. Status: Pending/);
});

test('ST-32 US22 (b) without KVKK consent the request is refused', async () => {
  const before = app.db.prepare('SELECT COUNT(*) AS n FROM appointment').get().n;
  await viewingForm({ kvkk: false });
  assert.match(await h.bodyText(d), /KVKK consent is required/);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM appointment').get().n, before);
});

test('ST-33 US23 (a) a consultant sees the buyer summary and confirms the viewing', async () => {
  // a second request for the clash test in ST-34
  await viewingForm({ kvkk: true });
  await h.login(d, app.base, 'Consultant');
  await d.get(`${app.base}/viewings/1`);
  assert.match(await h.bodyText(d), /Buyer summary[\s\S]*System Test Buyer/);
  await h.set(d, 'scheduled_at', h.futureLocal(6, '10:00'));
  await h.click(d, '#confirm-btn');
  assert.match(await h.bodyText(d), /Viewing #1 confirmed/);
  assert.equal(app.db.prepare('SELECT status FROM appointment WHERE id = 1').get().status, 'Confirmed');
});

test('ST-34 US23 (b) a second viewing 30 minutes later for the same consultant is refused (time clash)', async () => {
  await d.get(`${app.base}/viewings/2`);
  await h.set(d, 'scheduled_at', h.futureLocal(6, '10:30'));
  await h.click(d, '#confirm-btn');
  assert.match(await (await h.$(d, '#viewing-error')).getText(), /Time clash/);
  assert.equal(app.db.prepare('SELECT status FROM appointment WHERE id = 2').get().status, 'Pending');
});

test('ST-35 US29 (a) with İYS consent for WhatsApp, the message is queued', async () => {
  await d.get(`${app.base}/sellers/2`);
  await h.set(d, 'consent_type', 'IYS');
  await h.set(d, 'channel', 'WhatsApp', 'form[action$="/consents"]');
  await h.set(d, 'granted', '1');
  await h.click(d, '#consent-btn');
  await h.set(d, 'channel', 'WhatsApp', 'form[action$="/messages"]');
  await h.type(d, 'body', 'Your valuation report is ready.', 'form[action$="/messages"]');
  await h.click(d, '#message-btn');
  assert.match(await h.bodyText(d), /Message queued for WhatsApp/);
});

test('ST-36 US29 (b) without İYS consent the message is blocked and logged', async () => {
  await d.get(`${app.base}/sellers/1`);
  await h.set(d, 'channel', 'SMS', 'form[action$="/messages"]');
  await h.type(d, 'body', 'Hello', 'form[action$="/messages"]');
  await h.click(d, '#message-btn');
  assert.match(await h.bodyText(d), /Blocked: no İYS consent for SMS/);
  assert.equal(app.db.prepare("SELECT result FROM message_log ORDER BY id DESC LIMIT 1").get().result, 'BlockedNoConsent');
});
