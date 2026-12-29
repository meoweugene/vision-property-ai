# Vision Property AI – Office Panel and Buyer Site (Sprint 2 increment)

CSE 305 Software Engineering · Assignment #3 and #4 · Team: Kübra Ardıç, Sena Buse Bayram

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


## Run it

Requirements: Node.js 22.13 or newer (uses the built-in `node:sqlite` module).

```bash
npm install
npm start            # buyer site http://localhost:3000/listings · office panel http://localhost:3000/login
npm test             # 49 automated tests
npm run coverage     # tests with line/branch coverage
```

Demo accounts (synthetic data only): `manager@vision.test` (Manager) and `consultant@vision.test` (Consultant).
No password is stored in the code. On the first start the server creates the accounts with random passwords and
prints them once in the terminal. To choose them yourself, set `DEMO_MANAGER_PASSWORD` and
`DEMO_CONSULTANT_PASSWORD` before the first start. To start again from scratch, delete `vision.db`.

Environment variables: `PORT` (default 3000), `DB_FILE` (default `vision.db`), `SESSION_SECRET` (set it in any shared environment), `DEMO_MANAGER_PASSWORD`, `DEMO_CONSULTANT_PASSWORD`.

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
src/app.js           Express routes, login and role checks
src/seed.js          demo agency, two staff accounts, 8 Didim neighborhoods, 3 sellers, 7 properties (5 published)
locales/             tr.json, en.json, de.json
views/               server-rendered pages (EJS)
public/style.css     navy + yellow theme of the approved v8.6 design
test/                node:test unit, database and HTTP tests (supertest)
```

## Notes

- No real personal data is used; seller records are synthetic (project rule: test data is anonymous).
- SQLite is used for local development and the office demo. The schema is plain SQL so it can move to PostgreSQL when the cloud decision of Faz 0 is made.
