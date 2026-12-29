// Sprint 2 – US29: KVKK, İYS and voice-recording consent per channel.
// Records are append-only: a withdrawal is a new record with granted = 0, and the latest record counts.
const SUBJECT_TYPES = ['Buyer', 'Seller'];
const CONSENT_TYPES = ['KVKK', 'IYS', 'VoiceRecording'];
const CHANNELS = ['Web', 'WhatsApp', 'SMS', 'Email', 'Phone'];
const MESSAGE_CHANNELS = ['WhatsApp', 'SMS', 'Email'];

function recordConsent(db, c) {
  if (!SUBJECT_TYPES.includes(c.subject_type)) throw new Error('Unknown subject type.');
  if (!CONSENT_TYPES.includes(c.consent_type)) throw new Error('Unknown consent type.');
  if (!CHANNELS.includes(c.channel)) throw new Error('Unknown channel.');
  const r = db.prepare(`INSERT INTO consent_record (subject_type, subject_id, consent_type, channel, granted, source)
    VALUES (?, ?, ?, ?, ?, ?)`).run(c.subject_type, c.subject_id, c.consent_type, c.channel, c.granted ? 1 : 0, c.source);
  return Number(r.lastInsertRowid);
}

// Latest record for one subject, consent type and channel (or null if never asked).
function currentConsent(db, subjectType, subjectId, consentType, channel) {
  return db.prepare(`SELECT * FROM consent_record WHERE subject_type = ? AND subject_id = ? AND consent_type = ? AND channel = ?
    ORDER BY id DESC LIMIT 1`).get(subjectType, subjectId, consentType, channel) || null;
}

const hasConsent = (db, subjectType, subjectId, consentType, channel) =>
  currentConsent(db, subjectType, subjectId, consentType, channel)?.granted === 1;

const listConsents = (db, subjectType, subjectId) => db.prepare(`SELECT * FROM consent_record
  WHERE subject_type = ? AND subject_id = ? ORDER BY id DESC`).all(subjectType, subjectId);

// Current state per consent type and channel, for the office page.
function consentSummary(db, subjectType, subjectId) {
  const rows = db.prepare(`SELECT c.* FROM consent_record c WHERE c.subject_type = ? AND c.subject_id = ?
    AND c.id = (SELECT MAX(id) FROM consent_record x WHERE x.subject_type = c.subject_type AND x.subject_id = c.subject_id
                AND x.consent_type = c.consent_type AND x.channel = c.channel)
    ORDER BY c.consent_type, c.channel`).all(subjectType, subjectId);
  return rows;
}

// Messaging is blocked without İYS consent for that channel. Every attempt is logged.
function sendMessage(db, { subject_type, subject_id, channel, body }, consultantId) {
  if (!MESSAGE_CHANNELS.includes(channel)) throw Object.assign(new Error('Choose WhatsApp, SMS or Email.'), { field: 'channel' });
  if (!String(body || '').trim()) throw Object.assign(new Error('Write the message.'), { field: 'body' });
  const allowed = hasConsent(db, subject_type, subject_id, 'IYS', channel);
  const result = allowed ? 'Queued' : 'BlockedNoConsent';
  db.prepare(`INSERT INTO message_log (subject_type, subject_id, channel, body, result, created_by) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(subject_type, subject_id, channel, String(body).trim(), result, consultantId ?? null);
  return { allowed, result };
}

const listMessages = (db, subjectType, subjectId) => db.prepare(`SELECT * FROM message_log
  WHERE subject_type = ? AND subject_id = ? ORDER BY id DESC`).all(subjectType, subjectId);

module.exports = {
  SUBJECT_TYPES, CONSENT_TYPES, CHANNELS, MESSAGE_CHANNELS,
  recordConsent, currentConsent, hasConsent, listConsents, consentSummary, sendMessage, listMessages,
};
