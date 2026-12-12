// Database layer for the Vision Property AI office panel (Sprint 1).
// SQLite is used for local development and the office demo; the schema uses
// plain SQL so it can be moved to PostgreSQL without changing the domain rules.
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS agency (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  region TEXT NOT NULL,
  trade_license_no TEXT
);

CREATE TABLE IF NOT EXISTS consultant (
  id INTEGER PRIMARY KEY,
  agency_id INTEGER NOT NULL REFERENCES agency(id),
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT,
  spoken_languages TEXT,
  role TEXT NOT NULL CHECK (role IN ('Consultant', 'Manager')),
  password_hash TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS seller (
  id INTEGER PRIMARY KEY,
  full_name TEXT NOT NULL,
  seller_type TEXT NOT NULL CHECK (seller_type IN ('ForeignOwner', 'LocalOwner', 'Contractor')),
  country_of_residence TEXT NOT NULL,
  preferred_language TEXT NOT NULL CHECK (preferred_language IN ('TR', 'DE', 'EN')),
  phone TEXT,
  email TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (phone IS NOT NULL OR email IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS neighborhood (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  district TEXT NOT NULL,
  description TEXT,
  sea_proximity_summary TEXT
);

CREATE TABLE IF NOT EXISTS property (
  id INTEGER PRIMARY KEY,
  reference_code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  property_type TEXT NOT NULL CHECK (property_type IN ('Apartment', 'Villa', 'Land')),
  build_status TEXT NOT NULL CHECK (build_status IN ('New', 'Resale', 'OffPlan')),
  price_try INTEGER NOT NULL CHECK (price_try > 0),
  rooms TEXT NOT NULL,
  net_area_sqm REAL NOT NULL CHECK (net_area_sqm > 0),
  gross_area_sqm REAL NOT NULL CHECK (gross_area_sqm >= net_area_sqm),
  floor TEXT,
  facade_direction TEXT,
  monthly_dues INTEGER,
  status TEXT NOT NULL DEFAULT 'Draft'
    CHECK (status IN ('Draft', 'Published', 'Paused', 'Sold', 'AuthorizationExpired')),
  verified_at TEXT,
  seller_id INTEGER NOT NULL REFERENCES seller(id),
  neighborhood_id INTEGER NOT NULL REFERENCES neighborhood(id),
  created_by INTEGER REFERENCES consultant(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS property_version (
  id INTEGER PRIMARY KEY,
  property_id INTEGER NOT NULL REFERENCES property(id),
  version_number INTEGER NOT NULL,
  recorded_price_try INTEGER NOT NULL,
  recorded_status TEXT NOT NULL,
  change_reason TEXT NOT NULL,
  changed_by INTEGER REFERENCES consultant(id),
  changed_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (property_id, version_number)
);

-- Rule 4 of the project file: a listing is never deleted, every change is a new version.
CREATE TRIGGER IF NOT EXISTS property_no_delete BEFORE DELETE ON property
BEGIN SELECT RAISE(ABORT, 'Properties cannot be deleted'); END;
CREATE TRIGGER IF NOT EXISTS version_no_delete BEFORE DELETE ON property_version
BEGIN SELECT RAISE(ABORT, 'Property versions cannot be deleted'); END;
CREATE TRIGGER IF NOT EXISTS version_no_update BEFORE UPDATE ON property_version
BEGIN SELECT RAISE(ABORT, 'Property versions are append-only'); END;
`;

function openDatabase(file = ':memory:') {
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  return db;
}

// Runs fn inside one transaction; rolls back if fn throws.
function transaction(db, fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

module.exports = { openDatabase, transaction };
