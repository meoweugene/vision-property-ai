// Sprint 2 – EİDS authorization governance (US09, US10, US11).
// Project rule 2: a property is published only with an active EİDS authorization.
const { transaction } = require('./db');
const repo = require('./repository');

// Local calendar date as YYYY-MM-DD (not toISOString, which is UTC).
function today(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const AUTH_TYPES = ['Exclusive', 'NonExclusive'];

function validDate(s) {
  if (!ISO_DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

// US09 acceptance criteria: every field is required and the end date is after the start date.
function validateAuthorization(input, now = today()) {
  const t = (v) => (typeof v === 'string' ? v.trim() : '');
  const value = {
    immovable_no: t(input.immovable_no),
    eids_verification_code: t(input.eids_verification_code).toUpperCase(),
    authorization_type: t(input.authorization_type),
    start_date: t(input.start_date),
    end_date: t(input.end_date),
  };
  const errors = {};
  if (!value.immovable_no) errors.immovable_no = 'Immovable number (taşınmaz no) is required.';
  if (!value.eids_verification_code) errors.eids_verification_code = 'EİDS verification code is required.';
  else if (!/^[A-Z0-9-]{6,32}$/.test(value.eids_verification_code))
    errors.eids_verification_code = 'Use 6–32 letters, digits or dashes.';
  if (!AUTH_TYPES.includes(value.authorization_type)) errors.authorization_type = 'Choose Exclusive or NonExclusive.';
  if (!validDate(value.start_date)) errors.start_date = 'Start date is required (YYYY-MM-DD).';
  if (!validDate(value.end_date)) errors.end_date = 'End date is required (YYYY-MM-DD).';
  if (!errors.start_date && !errors.end_date && value.end_date <= value.start_date)
    errors.end_date = 'End date must be after the start date.';
  if (!errors.end_date && value.end_date < now) errors.end_date = 'This authorization has already ended.';
  return { value, errors };
}

// US09 + US11 renewal: a new authorization replaces the active one; nothing is overwritten or deleted.
function recordAuthorization(db, propertyId, a, consultantId) {
  if (!repo.getProperty(db, propertyId)) throw Object.assign(new Error('Property not found.'), { field: 'property_id' });
  return transaction(db, () => {
    db.prepare("UPDATE listing_authorization SET status = 'Replaced' WHERE property_id = ? AND status = 'Active'").run(propertyId);
    const r = db.prepare(`INSERT INTO listing_authorization (property_id, immovable_no, eids_verification_code,
      authorization_type, start_date, end_date, status, recorded_by) VALUES (?, ?, ?, ?, ?, ?, 'Active', ?)`)
      .run(propertyId, a.immovable_no, a.eids_verification_code, a.authorization_type, a.start_date, a.end_date, consultantId ?? null);
    return Number(r.lastInsertRowid);
  });
}

const listAuthorizations = (db, propertyId) => db.prepare(`SELECT a.*, c.full_name AS recorded_by_name
  FROM listing_authorization a LEFT JOIN consultant c ON c.id = a.recorded_by
  WHERE a.property_id = ? ORDER BY a.id DESC`).all(propertyId);

// Active = status Active, already started and not yet ended.
function activeAuthorization(db, propertyId, now = today()) {
  return db.prepare(`SELECT * FROM listing_authorization WHERE property_id = ? AND status = 'Active'
    AND start_date <= ? AND end_date >= ? ORDER BY id DESC LIMIT 1`).get(propertyId, now, now) || null;
}

// US10: Draft or Paused → Published only with an active authorization.
function publishProperty(db, propertyId, consultantId, now = today()) {
  const p = repo.getProperty(db, propertyId);
  if (!p) throw Object.assign(new Error('Property not found.'), { code: 'NOT_FOUND' });
  if (!['Draft', 'Paused'].includes(p.status))
    throw Object.assign(new Error(`A ${p.status} property cannot be published.`), { code: 'BAD_STATUS' });
  const auth = activeAuthorization(db, propertyId, now);
  if (!auth)
    throw Object.assign(new Error('This property has no active EİDS authorization. Record a valid authorization first.'),
      { code: 'NO_AUTHORIZATION' });
  return transaction(db, () => {
    db.prepare("UPDATE property SET status = 'Published', verified_at = datetime('now') WHERE id = ?").run(propertyId);
    return repo.appendVersion(db, propertyId, p.price_try, 'Published',
      `Published with EİDS authorization ${auth.eids_verification_code} (until ${auth.end_date})`, consultantId);
  });
}

// US11: daily job. Ended authorizations become Expired; their published properties are paused with a new version.
function expireAuthorizations(db, now = today()) {
  const ended = db.prepare(`SELECT a.id, a.property_id, a.eids_verification_code, a.end_date FROM listing_authorization a
    WHERE a.status = 'Active' AND a.end_date < ?`).all(now);
  let paused = 0;
  transaction(db, () => {
    for (const a of ended) {
      db.prepare("UPDATE listing_authorization SET status = 'Expired' WHERE id = ?").run(a.id);
      const p = db.prepare('SELECT id, price_try, status FROM property WHERE id = ?').get(a.property_id);
      if (p && p.status === 'Published') {
        db.prepare("UPDATE property SET status = 'Paused' WHERE id = ?").run(p.id);
        repo.appendVersion(db, p.id, p.price_try, 'Paused',
          `Paused automatically: EİDS authorization ${a.eids_verification_code} ended on ${a.end_date}`, null);
        paused += 1;
      }
    }
  });
  return { expired: ended.length, paused };
}

// Sprint 3 – US12: authorizations that end within the next `days` days (today included), soonest first.
function endingSoon(db, now = today(), days = 14) {
  const until = today(new Date(new Date(`${now}T12:00:00`).getTime() + days * 864e5));
  return db.prepare(`SELECT a.*, p.reference_code, p.title, p.status AS property_status,
    CAST(julianday(a.end_date) - julianday(?) AS INTEGER) AS days_left
    FROM listing_authorization a JOIN property p ON p.id = a.property_id
    WHERE a.status = 'Active' AND a.end_date >= ? AND a.end_date <= ? ORDER BY a.end_date, p.reference_code`).all(now, now, until);
}

// Runs the expiry job now and then once a day.
function startExpiryJob(db, { log = console.log, intervalMs = 24 * 60 * 60 * 1000 } = {}) {
  const run = () => {
    const r = expireAuthorizations(db);
    if (r.expired) log(`EİDS expiry job: ${r.expired} authorization(s) expired, ${r.paused} listing(s) paused.`);
  };
  run();
  const timer = setInterval(run, intervalMs);
  timer.unref();
  return timer;
}

module.exports = {
  today, AUTH_TYPES, validateAuthorization, recordAuthorization, listAuthorizations, activeAuthorization,
  publishProperty, expireAuthorizations, startExpiryJob, endingSoon,
};
