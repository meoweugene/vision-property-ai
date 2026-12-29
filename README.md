# Vision Property AI – v1.0 (MVP)

CSE 305 Software Engineering · Assignments #3–#5 · Team: Kübra Ardıç, Sena Buse Bayram

Vision Property AI is the web platform of Vision Turkish Properties (Didim): a public buyer site that shows only
EİDS-authorized listings, searches them by filters or by a sentence in Turkish, English or German, and takes viewing
requests with KVKK / İYS consent; and an office panel in which consultants keep sellers, properties, authorizations,
viewings and consents. A short user manual is in [docs/USER_MANUAL.md](docs/USER_MANUAL.md).

## Sprint 3 – MVP (29 Dec 2026 – 12 Jan 2027)

> Buyers find homes in their own words, with personal data protected, and consultants confirm viewings.

| Story | What works |
|---|---|
| US15 Natural-language search | `/match`: a sentence in TR / EN / DE becomes criteria (budget + currency, rooms, type, neighborhood, purpose, urgency, sea, pool, garden); the buyer can correct them. Rule-based parser by default; an OpenAI-compatible model is used when `AI_API_KEY` is set (fallback to the parser on any error) |
| US16a Top-3 matches | Deterministic score with the client's weights (budget 25, location 20, features 20, lifestyle 15, purpose 10, extras 10) over published + authorized listings; three results with “why it fits” and trade-offs in the buyer's language |
| US17 Data masking | Names, phone numbers and e-mails become `[NAME]`, `[PHONE]`, `[EMAIL]` before the model call; only masked text is logged (`ai_log`) and stored (`search_profile`); the sentence is sent with POST, never in the URL |
| US23 Confirm viewing | Viewing detail page with buyer summary and search profile; only the Consultant role confirms or reschedules; no two confirmed viewings of one consultant within 60 minutes |
| US12 Renewal alert | Dashboard lists EİDS authorizations ending within 14 days |


## Sprint 2 (7 – 18 Dec 2026)

> Only EİDS-authorized properties are published; buyers search them in TR, DE or EN and request viewings with their consent recorded.

| Story | What works |
|---|---|
| US09 EİDS authorization | Immovable no., EİDS verification code, type (Exclusive / NonExclusive), start and end date; end after start; authorizations are never deleted |
| US10 Publish rule | **Publish** works only with an active authorization; otherwise an error message; publishing writes a version |
| US11 Auto-pause | Daily job (at start and every 24 h) expires ended authorizations and pauses the listing with a version; a renewal is a new record |
| US13 Buyer search | Public `/listings`: combine neighborhood, type, rooms, build status and price range; only Published + authorized; indexed (2,000 listings < 2 s in the tests) |
| US14 TR / DE / EN | Language switch on every buyer page, remembered in a cookie, browser language as fallback; all texts in `locales/` |
| US22 Viewing request | In person or live video, preferred date/time, contact language; status **Pending**; only published listings; office list at `/viewings` |
| US29 Consent | KVKK / İYS / voice-recording records per channel with time; withdrawal is a new record; messages are blocked and logged without İYS consent |

## Sprint 1 (23 Nov – 4 Dec 2026)

Sprint goal:

> Consultants can log in and keep one record of sellers, neighborhoods and properties, with full version history.

| Story | What works |
|---|---|
| US01 Login / logout | Email + password login, salted `scrypt` password hashes, session cookie, every staff page needs login, logout ends the session |
| US02 Roles | `Consultant` and `Manager` roles; the Staff page is manager-only, consultants get "Access denied" (HTTP 403) |
| US03 Seller | Seller type (ForeignOwner / LocalOwner / Contractor), country, preferred language (TR / DE / EN), phone or email required |
| US04 Neighborhood | Eight Didim neighborhoods seeded, unique names, neighborhood card shown on every property page |
| US05 Property | Generated reference code (V101, V102 …), type, build status, price > 0, rooms, net/gross area, seller and neighborhood required, starts as **Draft** |
| US08 Version history | Every price or status change writes a new `property_version` in the same transaction; properties and versions cannot be deleted or rewritten (database triggers) |


## Install and run

Requirements: Node.js 22.13 or newer (uses the built-in `node:sqlite` module). Google Chrome only for the system tests.

```bash
git clone https://github.com/meoweugene/vision-property-ai
cd vision-property-ai
git checkout v1.0
npm ci                # or: npm install
npm start             # buyer site http://localhost:3000/listings · office panel http://localhost:3000/login
```

On a server, set at least `SESSION_SECRET` and `DB_FILE` (a path that is backed up) and run `npm start` behind a
reverse proxy with HTTPS (for example nginx or Caddy) under a process manager (systemd or pm2).

## Test

```bash
npm test              # 87 unit and integration tests (node:test, test doubles with node:test mock)
npm run coverage      # the same with line / branch / function coverage
npm run test:system   # 42 Selenium WebDriver system tests (ST-01 – ST-36, NFR-01 – NFR-03) in headless Chrome
```

The system tests start the whole application on a free port with its own database file. Selenium Manager finds
Chrome and the matching ChromeDriver. To use a fixed browser and driver, set `CHROME_BIN` and `CHROMEDRIVER`
(and `CHROME_EXTRA_ARGS` for extra Chrome flags). Results of the non-functional tests are written to `test-results/nfr.json`.
`SELENIUM_HEADFUL=1` shows the browser window; `SELENIUM_FRAMES=<folder>` saves a screenshot after each step.

Demo accounts (synthetic data only): `manager@vision.test` (Manager) and `consultant@vision.test` (Consultant).
No password is stored in the code. On the first start the server creates the accounts with random passwords and
prints them once in the terminal. To choose them yourself, set `DEMO_MANAGER_PASSWORD` and
`DEMO_CONSULTANT_PASSWORD` before the first start. To start again from scratch, delete `vision.db`.

Environment variables: `PORT` (default 3000), `DB_FILE` (default `vision.db`), `SESSION_SECRET` (set it in any shared environment), `DEMO_MANAGER_PASSWORD`, `DEMO_CONSULTANT_PASSWORD`, `AI_API_KEY` / `AI_MODEL` / `AI_BASE_URL` (optional OpenAI-compatible model for US15), `EXCHANGE_RATES` (e.g. `EUR=40,GBP=47`; the built-in values are demo rates).

## Structure

```
server.js            start-up: open database, seed demo data, start HTTP server
src/db.js            schema (tables from the domain model + append-only triggers)
src/validation.js    input rules for sellers, neighborhoods, properties and changes
src/repository.js    data access, password hashing, versioning
src/authorization.js EİDS authorizations, publish rule, daily expiry job (Sprint 2)
src/search.js        buyer search over published + authorized listings (Sprint 2)
src/i18n.js          TR / EN / DE texts and language choice (Sprint 2)
src/viewings.js      viewing requests (Sprint 2)
src/consent.js       KVKK / İYS consent records and messaging check (Sprint 2)
src/masking.js       personal data masking (Sprint 3)
src/criteria.js      rule-based TR / EN / DE criteria parser, exchange rates (Sprint 3)
src/ai.js            AI middleware: masking → provider or parser → ai_log, search profiles (Sprint 3)
src/matching.js      top-3 scoring with fits and trade-offs (Sprint 3)
src/app.js           Express routes, login and role checks
src/seed.js          demo agency, two staff accounts, 8 Didim neighborhoods, 3 sellers, 7 properties (5 published)
locales/             tr.json, en.json, de.json
views/               server-rendered pages (EJS)
public/style.css     navy + yellow theme of the approved v8.6 design
test/                node:test unit (test/unit, with test doubles), database and HTTP tests (supertest)
test-system/         Selenium WebDriver system and non-functional tests
docs/                user manual with screenshots
```

## Notes

- No real personal data is used; seller records are synthetic (project rule: test data is anonymous).
- SQLite is used for local development and the office demo. The schema is plain SQL so it can move to PostgreSQL when the cloud decision of Faz 0 is made.
