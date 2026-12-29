// Selenium WebDriver helpers for the system tests.
// The complete application (Express + SQLite file + seed data) is started on a free port, as in real use,
// and driven through a real Chrome browser.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Builder, By, until } = require('selenium-webdriver');
const chrome = require('selenium-webdriver/chrome');
const { openDatabase } = require('../src/db');
const { seed } = require('../src/seed');
const { createApp } = require('../src/app');

process.env.DEMO_MANAGER_PASSWORD = 'Manager2026!';
process.env.DEMO_CONSULTANT_PASSWORD = 'Consultant2026!';
const USERS = { Manager: ['manager@vision.test', 'Manager2026!'], Consultant: ['consultant@vision.test', 'Consultant2026!'] };

async function startApp({ prepare } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vision-st-'));
  const db = openDatabase(path.join(dir, 'test.db'));
  seed(db, { log() {} });
  if (prepare) prepare(db);
  require('../src/authorization').expireAuthorizations(db); // the daily job also runs at server start
  const server = createApp(db, { sessionSecret: 'system-test', aiProvider: null }).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, db, stop: () => new Promise((r) => server.close(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); r(); })) };
}

// Chrome is found by Selenium Manager. CHROME_BIN / CHROMEDRIVER can point to a fixed browser and driver.
// SELENIUM_HEADFUL=1 shows the browser window (e.g. to watch or record the run).
async function newDriver({ width = 1366, height = 900 } = {}) {
  const o = new chrome.Options().addArguments('--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    `--window-size=${width},${height}`, '--window-position=0,0', '--lang=en-US');
  if (!process.env.SELENIUM_HEADFUL) o.addArguments('--headless=new');
  if (process.env.CHROME_BIN) o.setChromeBinaryPath(process.env.CHROME_BIN);
  if (process.env.CHROME_EXTRA_ARGS) o.addArguments(...process.env.CHROME_EXTRA_ARGS.split(' '));
  const b = new Builder().forBrowser('chrome').setChromeOptions(o);
  if (process.env.CHROMEDRIVER) b.setChromeService(new chrome.ServiceBuilder(process.env.CHROMEDRIVER));
  const d = await b.build();
  await d.manage().setTimeouts({ implicit: 2000, pageLoad: 15000 });
  return d;
}

// SELENIUM_FRAMES=<folder> saves a screenshot after each typing and clicking step (used for the demo video).
let frameNo = 0;
async function snap(d) {
  if (!process.env.SELENIUM_FRAMES) return;
  const png = await d.takeScreenshot();
  require('node:fs').writeFileSync(require('node:path').join(process.env.SELENIUM_FRAMES,
    `${process.pid}-${String(++frameNo).padStart(5, '0')}.png`), png, 'base64');
}

const $ = (d, css) => d.findElement(By.css(css));
const $$ = (d, css) => d.findElements(By.css(css));
const bodyText = async (d) => (await $(d, 'body')).getText();

async function type(d, name, value, scope = 'main') {
  const el = await $(d, `${scope} [name="${name}"]`);
  await el.clear();
  if (value !== '') await el.sendKeys(String(value));
  await snap(d);
}
// Selects, checkboxes, date and datetime inputs: set the value like a user would pick it.
async function set(d, name, value, scope = 'main') {
  await d.executeScript(`const el = document.querySelector(arguments[0]);
    if (el.type === 'checkbox') el.checked = arguments[1] === true; else el.value = arguments[1];
    el.dispatchEvent(new Event('change', { bubbles: true }));`, `${scope} [name="${name}"]`, value);
}
// Clicks and, for buttons that load a new page, waits until the old page is gone and the new one is loaded.
async function click(d, css, { navigates = true } = {}) {
  const el = await $(d, css);
  const oldPage = await $(d, 'html');
  await d.executeScript('arguments[0].scrollIntoView({ block: "center" })', el);
  await snap(d);
  await el.click();
  if (navigates) {
    // The old <html> element becomes stale when the new page replaces it.
    await d.wait(async () => { try { await oldPage.getTagName(); return false; } catch { return true; } }, 10000);
  }
  await d.wait(async () => (await d.executeScript('return document.readyState')) === 'complete', 10000);
  await snap(d);
}
async function login(d, base, role = 'Consultant') {
  await d.get(`${base}/login`);
  await type(d, 'email', USERS[role][0]);
  await type(d, 'password', USERS[role][1]);
  await click(d, 'main button[type=submit]');
}
async function logout(d) { await click(d, 'header form[action="/logout"] button'); }
const futureLocal = (days, hh = '11:00') => {
  const t = new Date(Date.now() + days * 864e5); const p = (n) => String(n).padStart(2, '0');
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}T${hh}`;
};
const dateOnly = (days) => futureLocal(days).slice(0, 10);

module.exports = { By, until, USERS, startApp, newDriver, $, $$, bodyText, type, set, click, login, logout, futureLocal, dateOnly };
