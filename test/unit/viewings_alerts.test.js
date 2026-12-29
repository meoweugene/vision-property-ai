// Unit tests – US23 confirm / reschedule rules and US12 renewal alert, with the clock injected as a test double.
require('../setup');
const test = require('node:test');
const assert = require('node:assert/strict');
const { openDatabase } = require('../../src/db');
const { seed } = require('../../src/seed');
const viewings = require('../../src/viewings');
const auth = require('../../src/authorization');

const NOW = new Date('2027-01-05T09:00'); // fixed clock
const consultant = (db) => ({ ...db.prepare("SELECT id, role FROM consultant WHERE role = 'Consultant'").get() });
function setup(requests = 3) {
  const db = openDatabase(':memory:');
  seed(db, { log() {} });
  const ids = [];
  for (let i = 0; i < requests; i++) {
    const { appointmentId } = viewings.requestViewing(db, 'V101', { full_name: `Buyer ${i}`, email: `b${i}@example.com`, phone: null,
      appointment_type: 'InPerson', preferred_at: '2027-01-10T10:00', preferred_language: 'EN', kvkk: true, iys: false });
    ids.push(appointmentId);
  }
  return { db, ids, c: consultant(db) };
}
const status = (db, id) => db.prepare('SELECT status, scheduled_at FROM appointment WHERE id = ?').get(id);

test.describe('US23 confirmViewing', () => {
  test('valid: a consultant confirms a pending request', () => {
    const { db, ids, c } = setup(1);
    viewings.confirmViewing(db, ids[0], c, '2027-01-10T10:00', NOW);
    assert.deepEqual({ ...status(db, ids[0]) }, { status: 'Confirmed', scheduled_at: '2027-01-10T10:00' });
  });
  test('invalid: the manager role and a missing user cannot confirm', () => {
    const { db, ids } = setup(1);
    const manager = db.prepare("SELECT id, role FROM consultant WHERE role = 'Manager'").get();
    assert.throws(() => viewings.confirmViewing(db, ids[0], manager, '2027-01-10T10:00', NOW), (e) => e.code === 'FORBIDDEN');
    assert.throws(() => viewings.confirmViewing(db, ids[0], null, '2027-01-10T10:00', NOW), (e) => e.code === 'FORBIDDEN');
  });
  test('invalid: a time in the past or in a wrong format is refused', () => {
    const { db, ids, c } = setup(1);
    assert.throws(() => viewings.confirmViewing(db, ids[0], c, '2027-01-05T09:00', NOW), (e) => e.code === 'BAD_TIME'); // = now
    assert.throws(() => viewings.confirmViewing(db, ids[0], c, '10.01.2027 10:00', NOW), (e) => e.code === 'BAD_TIME');
  });
  test('boundary: a second viewing 59 minutes later clashes, 60 minutes later is allowed', () => {
    const { db, ids, c } = setup(3);
    viewings.confirmViewing(db, ids[0], c, '2027-01-10T10:00', NOW);
    assert.throws(() => viewings.confirmViewing(db, ids[1], c, '2027-01-10T10:59', NOW), (e) => e.code === 'CLASH');
    assert.throws(() => viewings.confirmViewing(db, ids[1], c, '2027-01-10T09:01', NOW), (e) => e.code === 'CLASH');
    viewings.confirmViewing(db, ids[1], c, '2027-01-10T11:00', NOW);
    viewings.confirmViewing(db, ids[2], c, '2027-01-10T09:00', NOW);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM appointment WHERE status = 'Confirmed'").get().n, 3);
  });
  test('invalid: an already confirmed viewing cannot be confirmed again', () => {
    const { db, ids, c } = setup(1);
    viewings.confirmViewing(db, ids[0], c, '2027-01-10T10:00', NOW);
    assert.throws(() => viewings.confirmViewing(db, ids[0], c, '2027-01-11T10:00', NOW), (e) => e.code === 'BAD_STATUS');
  });
});

test.describe('US23 rescheduleViewing', () => {
  test('valid: a confirmed viewing moves; its own old time is not a clash', () => {
    const { db, ids, c } = setup(1);
    viewings.confirmViewing(db, ids[0], c, '2027-01-10T10:00', NOW);
    viewings.rescheduleViewing(db, ids[0], c, '2027-01-10T10:30', NOW);
    assert.equal(status(db, ids[0]).scheduled_at, '2027-01-10T10:30');
  });
  test('invalid: a pending request cannot be rescheduled', () => {
    const { db, ids, c } = setup(1);
    assert.throws(() => viewings.rescheduleViewing(db, ids[0], c, '2027-01-10T10:30', NOW), (e) => e.code === 'BAD_STATUS');
  });
});

test.describe('US12 endingSoon', () => {
  function withAuth(endDate) {
    const db = openDatabase(':memory:');
    seed(db, { log() {} });
    const id = db.prepare("SELECT id FROM property WHERE status = 'Draft' LIMIT 1").get().id;
    auth.recordAuthorization(db, id, { immovable_no: 'TN-1', eids_verification_code: 'EIDS-TEST01', authorization_type: 'Exclusive',
      start_date: '2026-12-01', end_date: endDate }, 1);
    return auth.endingSoon(db, '2027-01-05').filter((a) => a.eids_verification_code === 'EIDS-TEST01');
  }
  test('boundary: ending today (0 days left) and in exactly 14 days are listed', () => {
    assert.equal(withAuth('2027-01-05')[0].days_left, 0);
    assert.equal(withAuth('2027-01-19')[0].days_left, 14);
  });
  test('boundary: ending in 15 days or already ended is not listed', () => {
    assert.equal(withAuth('2027-01-20').length, 0);
    assert.equal(withAuth('2027-01-04').length, 0);
  });
});
