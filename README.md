# Vision Property AI – Office Panel (Sprint 1 increment)

CSE 305 Software Engineering · Assignment #3 · Team: Kübra Ardıç, Sena Buse Bayram

This is the working increment of **Sprint 1** (23 Nov – 4 Dec 2026). Sprint goal:

> Consultants can log in and keep one record of sellers, neighborhoods and properties, with full version history.

| Story | What works |
|---|---|
| US01 Login / logout | Email + password login, salted `scrypt` password hashes, session cookie, every staff page needs login, logout ends the session |
| US02 Roles | `Consultant` and `Manager` roles; the Staff page is manager-only, consultants get "Access denied" (HTTP 403) |
| US03 Seller | Seller type (ForeignOwner / LocalOwner / Contractor), country, preferred language (TR / DE / EN), phone or email required |
| US04 Neighborhood | Eight Didim neighborhoods seeded, unique names, neighborhood card shown on every property page |
| US05 Property | Generated reference code (V101, V102 …), type, build status, price > 0, rooms, net/gross area, seller and neighborhood required, starts as **Draft** |
| US08 Version history | Every price or status change writes a new `property_version` in the same transaction; properties and versions cannot be deleted or rewritten (database triggers) |

"Published" is not available yet: it needs an active EİDS authorization (US09–US10, Sprint 2).

## Run it

Requirements: Node.js 22.13 or newer (uses the built-in `node:sqlite` module).

```bash
npm install
npm start            # http://localhost:3000
npm test             # 22 automated tests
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
src/app.js           Express routes, login and role checks
src/seed.js          demo agency, two staff accounts, 8 Didim neighborhoods, 3 sellers, 3 properties
views/               server-rendered pages (EJS)
public/style.css     navy + yellow theme of the approved v8.6 design
test/                node:test unit, database and HTTP tests (supertest)
```

## Notes

- No real personal data is used; seller records are synthetic (project rule: test data is anonymous).
- SQLite is used for local development and the office demo. The schema is plain SQL so it can move to PostgreSQL when the cloud decision of Faz 0 is made.
