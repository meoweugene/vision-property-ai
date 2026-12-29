// Data access for Sprint 1 stories (US01–US05, US08).
const crypto = require('node:crypto');
const { transaction } = require('./db');

// ---------- passwords (US01) ----------
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function checkPassword(password, stored) {
  const [scheme, salt, hash] = String(stored).split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const candidate = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return expected.length === candidate.length && crypto.timingSafeEqual(expected, candidate);
}

// ---------- consultants (US01, US02) ----------
function createConsultant(db, c) {
  const r = db.prepare(`INSERT INTO consultant (agency_id, full_name, email, phone, spoken_languages, role, password_hash)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(c.agency_id ?? 1, c.full_name, c.email.toLowerCase(), c.phone ?? null,
    c.spoken_languages ?? null, c.role, hashPassword(c.password));
  return Number(r.lastInsertRowid);
}

function authenticate(db, email, password) {
  const row = db.prepare('SELECT * FROM consultant WHERE email = ?').get(String(email || '').trim().toLowerCase());
  if (!row || !checkPassword(password, row.password_hash)) return null;
  return { id: row.id, full_name: row.full_name, email: row.email, role: row.role };
}

const listConsultants = (db) =>
  db.prepare('SELECT id, full_name, email, phone, spoken_languages, role FROM consultant ORDER BY role DESC, full_name').all();

// ---------- sellers (US03) ----------
function createSeller(db, s) {
  const r = db.prepare(`INSERT INTO seller (full_name, seller_type, country_of_residence, preferred_language, phone, email)
    VALUES (?, ?, ?, ?, ?, ?)`).run(s.full_name, s.seller_type, s.country_of_residence, s.preferred_language, s.phone, s.email);
  return Number(r.lastInsertRowid);
}
const listSellers = (db) => db.prepare(`SELECT s.*, (SELECT COUNT(*) FROM property p WHERE p.seller_id = s.id) AS property_count
  FROM seller s ORDER BY s.full_name`).all();
const getSeller = (db, id) => db.prepare('SELECT * FROM seller WHERE id = ?').get(id);

// ---------- neighborhoods (US04) ----------
function createNeighborhood(db, n) {
  const exists = db.prepare('SELECT id FROM neighborhood WHERE name = ? COLLATE NOCASE').get(n.name);
  if (exists) {
    const err = new Error('A neighborhood with this name already exists.');
    err.field = 'name';
    throw err;
  }
  const r = db.prepare(`INSERT INTO neighborhood (name, district, description, sea_proximity_summary)
    VALUES (?, ?, ?, ?)`).run(n.name, n.district, n.description, n.sea_proximity_summary);
  return Number(r.lastInsertRowid);
}
const listNeighborhoods = (db) => db.prepare(`SELECT n.*, (SELECT COUNT(*) FROM property p WHERE p.neighborhood_id = n.id) AS property_count
  FROM neighborhood n ORDER BY n.name`).all();
const getNeighborhood = (db, id) => db.prepare('SELECT * FROM neighborhood WHERE id = ?').get(id);

// ---------- properties (US05) and versions (US08) ----------
function nextReferenceCode(db) {
  const row = db.prepare(`SELECT MAX(CAST(SUBSTR(reference_code, 2) AS INTEGER)) AS n FROM property
    WHERE reference_code GLOB 'V[0-9]*'`).get();
  return `V${Math.max(Number(row.n) || 100, 100) + 1}`;
}

function createProperty(db, p, consultantId) {
  if (!getSeller(db, p.seller_id)) throw Object.assign(new Error('Seller not found.'), { field: 'seller_id' });
  if (!getNeighborhood(db, p.neighborhood_id)) throw Object.assign(new Error('Neighborhood not found.'), { field: 'neighborhood_id' });
  return transaction(db, () => {
    const code = nextReferenceCode(db);
    const r = db.prepare(`INSERT INTO property (reference_code, title, property_type, build_status, price_try, rooms,
      net_area_sqm, gross_area_sqm, floor, facade_direction, monthly_dues, status, seller_id, neighborhood_id, created_by,
      has_pool, has_garden, sea_distance_m)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Draft', ?, ?, ?, ?, ?, ?)`).run(code, p.title, p.property_type, p.build_status,
      p.price_try, p.rooms, p.net_area_sqm, p.gross_area_sqm, p.floor ?? null, p.facade_direction ?? null, p.monthly_dues ?? null,
      p.seller_id, p.neighborhood_id, consultantId ?? null, p.has_pool ? 1 : 0, p.has_garden ? 1 : 0, p.sea_distance_m ?? null);
    const id = Number(r.lastInsertRowid);
    appendVersion(db, id, p.price_try, 'Draft', 'Property registered', consultantId);
    return { id, reference_code: code };
  });
}

function appendVersion(db, propertyId, price, status, reason, consultantId) {
  const { n } = db.prepare('SELECT COALESCE(MAX(version_number), 0) AS n FROM property_version WHERE property_id = ?').get(propertyId);
  db.prepare(`INSERT INTO property_version (property_id, version_number, recorded_price_try, recorded_status, change_reason, changed_by)
    VALUES (?, ?, ?, ?, ?, ?)`).run(propertyId, Number(n) + 1, price, status, reason, consultantId ?? null);
  return Number(n) + 1;
}

// Price or status change: the property row and the new version are written together.
function changeProperty(db, propertyId, change, consultantId) {
  return transaction(db, () => {
    db.prepare('UPDATE property SET price_try = ?, status = ? WHERE id = ?').run(change.price_try, change.status, propertyId);
    return appendVersion(db, propertyId, change.price_try, change.status, change.change_reason, consultantId);
  });
}

const PROPERTY_SELECT = `SELECT p.*, s.full_name AS seller_name, s.preferred_language AS seller_language,
  n.name AS neighborhood_name, n.district, n.description AS neighborhood_description,
  n.sea_proximity_summary, c.full_name AS created_by_name
  FROM property p JOIN seller s ON s.id = p.seller_id JOIN neighborhood n ON n.id = p.neighborhood_id
  LEFT JOIN consultant c ON c.id = p.created_by`;

const listProperties = (db) => db.prepare(`${PROPERTY_SELECT} ORDER BY p.reference_code`).all();
const getProperty = (db, id) => db.prepare(`${PROPERTY_SELECT} WHERE p.id = ?`).get(id);
const listVersions = (db, propertyId) => db.prepare(`SELECT v.*, c.full_name AS changed_by_name FROM property_version v
  LEFT JOIN consultant c ON c.id = v.changed_by WHERE v.property_id = ? ORDER BY v.version_number DESC`).all(propertyId);

function counts(db) {
  const one = (sql) => Number(db.prepare(sql).get().n);
  return {
    properties: one('SELECT COUNT(*) AS n FROM property'),
    drafts: one("SELECT COUNT(*) AS n FROM property WHERE status = 'Draft'"),
    sellers: one('SELECT COUNT(*) AS n FROM seller'),
    neighborhoods: one('SELECT COUNT(*) AS n FROM neighborhood'),
    versions: one('SELECT COUNT(*) AS n FROM property_version'),
  };
}

module.exports = {
  hashPassword, checkPassword, createConsultant, authenticate, listConsultants,
  createSeller, listSellers, getSeller, createNeighborhood, listNeighborhoods, getNeighborhood,
  nextReferenceCode, createProperty, changeProperty, appendVersion, listProperties, getProperty, listVersions, counts,
};
