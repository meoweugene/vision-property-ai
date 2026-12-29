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

const listAppointments = (db) => db.prepare(`SELECT a.*, p.reference_code, p.title, b.full_name AS buyer_name, b.email, b.phone,
  b.preferred_language FROM appointment a JOIN property p ON p.id = a.property_id JOIN buyer b ON b.id = a.buyer_id
  ORDER BY a.id DESC`).all();

module.exports = { VIEWING_TYPES, LANGUAGES, validateViewingRequest, requestViewing, listAppointments };
