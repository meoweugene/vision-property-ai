// Non-functional system tests (Selenium WebDriver) with measurable criteria.
// NFR-01 response time, NFR-02 security, NFR-03 usability on a phone screen.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const h = require('./helpers');

let app, d;
const results = {};
test.before(async () => {
  // 2,000 extra published and authorized listings, as in a busy season.
  app = await h.startApp({ prepare: (db) => {
    const nbs = db.prepare('SELECT id FROM neighborhood').all().map((n) => n.id);
    const ins = db.prepare(`INSERT INTO property (reference_code, title, property_type, build_status, price_try, rooms, net_area_sqm,
      gross_area_sqm, status, seller_id, neighborhood_id, sea_distance_m, has_pool) VALUES (?, ?, 'Apartment', 'Resale', ?, ?, 80, 90, 'Published', 1, ?, ?, ?)`);
    const auth = db.prepare(`INSERT INTO listing_authorization (property_id, immovable_no, eids_verification_code, authorization_type, start_date, end_date)
      VALUES (?, 'LOAD', 'LOAD-NFR', 'Exclusive', date('now', '-1 day'), date('now', '+300 day'))`);
    db.exec('BEGIN');
    for (let i = 0; i < 2000; i++) auth.run(Number(ins.run(`L${i}`, `Load test listing ${i}`, 1500000 + i * 2500, ['1+1', '2+1', '3+1'][i % 3],
      nbs[i % nbs.length], 100 + (i % 30) * 100, i % 2).lastInsertRowid));
    db.exec('COMMIT');
  } });
  d = await h.newDriver();
});
test.after(async () => {
  await d?.quit(); await app?.stop();
  fs.mkdirSync('test-results', { recursive: true });
  fs.writeFileSync('test-results/nfr.json', JSON.stringify(results, null, 2));
});

// Page load time from the browser's Navigation Timing (request start → load event end), median of 5 loads.
async function loadMs(url) {
  const times = [];
  for (let i = 0; i < 5; i++) {
    await d.get(url);
    times.push(await d.executeScript(`const n = performance.getEntriesByType('navigation')[0]; return n.loadEventEnd - n.startTime;`));
  }
  times.sort((a, b) => a - b);
  return Math.round(times[2]);
}

test('NFR-01 response time: buyer search pages load in under 2 seconds with 2,000+ listings (median of 5)', async () => {
  const filtered = await loadMs(`${app.base}/listings?lang=en&rooms=2%2B1&max_price=4.000.000`);
  const detail = await loadMs(`${app.base}/listings/V101?lang=en`);
  await d.get(`${app.base}/match?lang=en`);
  await h.type(d, 'q', 'Near the beach in Akbük, 2+1 with a pool, up to 95.000 EUR', '#match-form');
  const t0 = Date.now();
  await h.click(d, '#match-btn');
  const match = Date.now() - t0;
  const all = await loadMs(`${app.base}/listings?lang=en`);
  Object.assign(results, { 'NFR-01': { filtered_ms: filtered, detail_ms: detail, match_ms: match, all_listings_ms: all, limit_ms: 2000 } });
  for (const ms of [filtered, detail, match, all]) assert.ok(ms < 2000, `${ms} ms`);
});

test('NFR-02a security: every office page needs a login (no access without a session)', async () => {
  await d.manage().deleteAllCookies();
  const pages = ['/', '/properties', '/properties/1', '/sellers', '/sellers/1', '/neighborhoods', '/staff', '/viewings', '/viewings/1'];
  for (const p of pages) {
    await d.get(app.base + p);
    assert.match(await d.getCurrentUrl(), /\/login\?next=/, p);
  }
  results['NFR-02a'] = { pages_checked: pages.length, redirected_to_login: pages.length };
});

test('NFR-02b security: SQL injection in the login form does not log in', async () => {
  await d.get(`${app.base}/login`);
  // An attacker skips the browser's e-mail check, so the server itself must refuse the input.
  await d.executeScript("const e = document.querySelector('[name=email]'); e.type = 'text'; e.removeAttribute('required');");
  await h.type(d, 'email', "' OR '1'='1' --");
  await h.type(d, 'password', "' OR '1'='1");
  await h.click(d, 'main button[type=submit]');
  assert.match(await h.bodyText(d), /Wrong email or password/);
  results['NFR-02b'] = { logged_in: false };
});

test('NFR-02c security: a script typed into a form is shown as text, not run (XSS)', async () => {
  await h.login(d, app.base, 'Consultant');
  await d.get(`${app.base}/sellers/new`);
  await h.type(d, 'full_name', '<img src=x onerror="window.__xss=1">Seller X');
  await h.set(d, 'seller_type', 'LocalOwner');
  await h.type(d, 'country_of_residence', 'Türkiye');
  await h.set(d, 'preferred_language', 'TR');
  await h.type(d, 'phone', '+90 555 000 0099');
  await h.click(d, 'main form button[type=submit]');
  assert.match(await h.bodyText(d), /<img src=x onerror="window.__xss=1">Seller X/);
  assert.equal(await d.executeScript('return window.__xss === undefined'), true);
  results['NFR-02c'] = { script_executed: false };
});

test('NFR-02d security: the session cookie cannot be read by page scripts (HttpOnly) and passwords are hashed', async () => {
  const cookie = await d.manage().getCookie('vision.sid');
  assert.equal(cookie.httpOnly, true);
  assert.doesNotMatch(await d.executeScript('return document.cookie'), /vision\.sid/);
  const hashes = app.db.prepare('SELECT password_hash FROM consultant').all().map((r) => r.password_hash);
  assert.ok(hashes.every((x) => x.startsWith('scrypt$') && !x.includes('Consultant2026!')));
  results['NFR-02d'] = { httpOnly: true, hashed_passwords: hashes.length };
  await h.logout(d);
});

test('NFR-03 usability: on a 375 px phone screen the buyer pages need no sideways scrolling', async () => {
  const phone = await h.newDriver({ width: 375, height: 812 });
  try {
    const widths = {};
    for (const p of ['/listings?lang=de', '/listings/V101?lang=de', '/match?lang=de']) {
      await phone.get(app.base + p);
      widths[p] = await phone.executeScript('return [document.documentElement.scrollWidth, window.innerWidth]');
      assert.ok(widths[p][0] <= widths[p][1], `${p}: ${widths[p]}`);
    }
    results['NFR-03'] = widths;
  } finally { await phone.quit(); }
});
