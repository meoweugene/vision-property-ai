// Sprint 2 – US22: a buyer requests an in-person or live video viewing of a published listing.
const { transaction } = require('./db');
const search = require('./search');
const consent = require('./consent');

const VIEWING_TYPES = ['InPerson', 'LiveVideo'];
const LANGUAGES = ['TR', 'DE', 'EN'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[0-9 ()-]{7,20}$/;

// Error values are translation keys (US14), so the buyer sees them in the chosen language.
function validateViewingRequest(input, now = new Date()) {
  const t = (v) => (typeof v === 'string' ? v.trim() : '');
  const value = {
    full_name: t(input.full_name),
    email: t(input.email).toLowerCase() || null,
    phone: t(input.phone) || null,
    appointment_type: t(input.appointment_type),
    preferred_at: t(input.preferred_at),
    preferred_language: t(input.preferred_language).toUpperCase(),
    kvkk: input.kvkk === 'yes',
    iys: input.iys === 'yes',
  };
  const errors = {};
  if (!value.full_name) errors.full_name = 'err.name';
  if (!value.email && !value.phone) errors.contact = 'err.contact';
  if (value.email && !EMAIL.test(value.email)) errors.email = 'err.email';
  if (value.phone && !PHONE.test(value.phone)) errors.phone = 'err.phone';
  if (!VIEWING_TYPES.includes(value.appointment_type)) errors.appointment_type = 'err.type';
  const when = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value.preferred_at) ? new Date(value.preferred_at) : null;
  if (!when || Number.isNaN(when.getTime()) || when <= now) errors.preferred_at = 'err.when';
  if (!LANGUAGES.includes(value.preferred_language)) errors.preferred_language = 'err.language';
  if (!value.kvkk) errors.kvkk = 'err.kvkk';
  return { value, errors };
}

// Buyer, consent records and the Pending appointment are written in one transaction.
function requestViewing(db, referenceCode, v) {
  const listing = search.getPublicListing(db, referenceCode);
  if (!listing) throw Object.assign(new Error('This listing is not published.'), { code: 'NOT_PUBLISHED' });
  return transaction(db, () => {
    const buyerId = Number(db.prepare(`INSERT INTO buyer (full_name, email, phone, preferred_language) VALUES (?, ?, ?, ?)`)
      .run(v.full_name, v.email, v.phone, v.preferred_language).lastInsertRowid);
    consent.recordConsent(db, { subject_type: 'Buyer', subject_id: buyerId, consent_type: 'KVKK', channel: 'Web', granted: true,
      source: `Viewing request ${listing.reference_code}` });
    for (const channel of ['WhatsApp', 'SMS'])
      consent.recordConsent(db, { subject_type: 'Buyer', subject_id: buyerId, consent_type: 'IYS', channel, granted: v.iys,
        source: `Viewing request ${listing.reference_code}` });
    const id = Number(db.prepare(`INSERT INTO appointment (property_id, buyer_id, appointment_type, preferred_at, status, search_profile_id)
      VALUES (?, ?, ?, ?, 'Pending', ?)`).run(listing.id, buyerId, v.appointment_type, v.preferred_at, v.search_profile_id ?? null).lastInsertRowid);
    return { appointmentId: id, buyerId };
  });
}

// ---------- Sprint 3 – US23: consultants confirm or reschedule viewings ----------
const DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const CLASH_MINUTES = 60;
const minutes = (s) => new Date(s).getTime() / 60000;

function checkSchedule(db, appointmentId, consultant, scheduledAt, now) {
  if (!consultant || consultant.role !== 'Consultant')
    throw Object.assign(new Error('Only a consultant can confirm or reschedule a viewing.'), { code: 'FORBIDDEN' });
  if (!DATETIME.test(String(scheduledAt || '')) || Number.isNaN(minutes(scheduledAt)) || new Date(scheduledAt) <= now)
    throw Object.assign(new Error('Choose a date and time in the future.'), { code: 'BAD_TIME' });
  // No two confirmed viewings of one consultant within 1 hour (the 60th minute is allowed).
  const others = db.prepare(`SELECT a.id, a.scheduled_at, p.reference_code FROM appointment a JOIN property p ON p.id = a.property_id
    WHERE a.status = 'Confirmed' AND a.consultant_id = ? AND a.id <> ?`).all(consultant.id, appointmentId);
  const clash = others.find((o) => Math.abs(minutes(o.scheduled_at) - minutes(scheduledAt)) < CLASH_MINUTES);
  if (clash)
    throw Object.assign(new Error(`Time clash: you already have a confirmed viewing of ${clash.reference_code} at ${clash.scheduled_at.replace('T', ' ')}.`),
      { code: 'CLASH' });
}

function confirmViewing(db, appointmentId, consultant, scheduledAt, now = new Date()) {
  const a = db.prepare('SELECT * FROM appointment WHERE id = ?').get(appointmentId);
  if (!a) throw Object.assign(new Error('Viewing request not found.'), { code: 'NOT_FOUND' });
  if (a.status !== 'Pending') throw Object.assign(new Error(`A ${a.status} viewing cannot be confirmed.`), { code: 'BAD_STATUS' });
  checkSchedule(db, appointmentId, consultant, scheduledAt, now);
  db.prepare("UPDATE appointment SET status = 'Confirmed', consultant_id = ?, scheduled_at = ? WHERE id = ?").run(consultant.id, scheduledAt, appointmentId);
}

function rescheduleViewing(db, appointmentId, consultant, scheduledAt, now = new Date()) {
  const a = db.prepare('SELECT * FROM appointment WHERE id = ?').get(appointmentId);
  if (!a) throw Object.assign(new Error('Viewing request not found.'), { code: 'NOT_FOUND' });
  if (a.status !== 'Confirmed') throw Object.assign(new Error('Only a confirmed viewing can be rescheduled.'), { code: 'BAD_STATUS' });
  checkSchedule(db, appointmentId, consultant, scheduledAt, now);
  db.prepare('UPDATE appointment SET consultant_id = ?, scheduled_at = ? WHERE id = ?').run(consultant.id, scheduledAt, appointmentId);
}

// Buyer summary for the consultant: contact, language, consents and the buyer's search profile.
function getAppointment(db, id) {
  const a = db.prepare(`SELECT a.*, p.reference_code, p.title, p.price_try, p.rooms, n.name AS neighborhood_name,
    b.full_name AS buyer_name, b.email, b.phone, b.preferred_language, c.full_name AS consultant_name
    FROM appointment a JOIN property p ON p.id = a.property_id JOIN neighborhood n ON n.id = p.neighborhood_id
    JOIN buyer b ON b.id = a.buyer_id LEFT JOIN consultant c ON c.id = a.consultant_id WHERE a.id = ?`).get(id);
  if (!a) return null;
  a.profile = a.search_profile_id ? db.prepare(`SELECT sp.*, n.name AS neighborhood_name FROM search_profile sp
    LEFT JOIN neighborhood n ON n.id = sp.neighborhood_id WHERE sp.id = ?`).get(a.search_profile_id) : null;
  return a;
}

const listAppointments = (db) => db.prepare(`SELECT a.*, p.reference_code, p.title, b.full_name AS buyer_name, b.email, b.phone,
  b.preferred_language, c.full_name AS consultant_name FROM appointment a JOIN property p ON p.id = a.property_id
  JOIN buyer b ON b.id = a.buyer_id LEFT JOIN consultant c ON c.id = a.consultant_id ORDER BY a.id DESC`).all();

module.exports = { VIEWING_TYPES, LANGUAGES, CLASH_MINUTES, validateViewingRequest, requestViewing, listAppointments,
  confirmViewing, rescheduleViewing, getAppointment };
