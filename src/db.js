// Database layer for the Vision Property AI office panel (Sprint 1 – Sprint 3).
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

-- Sprint 2 ---------------------------------------------------------------
-- US09: EİDS authorization of a listing. A renewal is a new row (US11).
CREATE TABLE IF NOT EXISTS listing_authorization (
  id INTEGER PRIMARY KEY,
  property_id INTEGER NOT NULL REFERENCES property(id),
  immovable_no TEXT NOT NULL,
  eids_verification_code TEXT NOT NULL,
  authorization_type TEXT NOT NULL CHECK (authorization_type IN ('Exclusive', 'NonExclusive')),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Expired', 'Replaced')),
  recorded_by INTEGER REFERENCES consultant(id),
  recorded_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (end_date > start_date)
);
CREATE INDEX IF NOT EXISTS idx_auth_property ON listing_authorization (property_id, status, end_date);
CREATE TRIGGER IF NOT EXISTS auth_no_delete BEFORE DELETE ON listing_authorization
BEGIN SELECT RAISE(ABORT, 'Authorizations cannot be deleted'); END;

-- US13: indexes for the buyer search.
CREATE INDEX IF NOT EXISTS idx_property_search ON property (status, neighborhood_id, property_type, build_status, price_try);

-- US22: buyers and viewing requests.
CREATE TABLE IF NOT EXISTS buyer (
  id INTEGER PRIMARY KEY,
  full_name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  preferred_language TEXT NOT NULL CHECK (preferred_language IN ('TR', 'DE', 'EN')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (phone IS NOT NULL OR email IS NOT NULL)
);
CREATE TABLE IF NOT EXISTS appointment (
  id INTEGER PRIMARY KEY,
  property_id INTEGER NOT NULL REFERENCES property(id),
  buyer_id INTEGER NOT NULL REFERENCES buyer(id),
  appointment_type TEXT NOT NULL CHECK (appointment_type IN ('InPerson', 'LiveVideo')),
  preferred_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Confirmed', 'Completed', 'Cancelled')),
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- US29: consent records are append-only; a withdrawal is a new row with granted = 0.
CREATE TABLE IF NOT EXISTS consent_record (
  id INTEGER PRIMARY KEY,
  subject_type TEXT NOT NULL CHECK (subject_type IN ('Buyer', 'Seller')),
  subject_id INTEGER NOT NULL,
  consent_type TEXT NOT NULL CHECK (consent_type IN ('KVKK', 'IYS', 'VoiceRecording')),
  channel TEXT NOT NULL CHECK (channel IN ('Web', 'WhatsApp', 'SMS', 'Email', 'Phone')),
  granted INTEGER NOT NULL CHECK (granted IN (0, 1)),
  source TEXT NOT NULL,
  recorded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_consent_subject ON consent_record (subject_type, subject_id, consent_type, channel);
CREATE TRIGGER IF NOT EXISTS consent_no_delete BEFORE DELETE ON consent_record
BEGIN SELECT RAISE(ABORT, 'Consent records cannot be deleted'); END;
CREATE TRIGGER IF NOT EXISTS consent_no_update BEFORE UPDATE ON consent_record
BEGIN SELECT RAISE(ABORT, 'Consent records are append-only'); END;

-- US29: every outgoing message attempt is logged; blocked ones too.
CREATE TABLE IF NOT EXISTS message_log (
  id INTEGER PRIMARY KEY,
  subject_type TEXT NOT NULL,
  subject_id INTEGER NOT NULL,
  channel TEXT NOT NULL,
  body TEXT NOT NULL,
  result TEXT NOT NULL CHECK (result IN ('Queued', 'BlockedNoConsent')),
  created_by INTEGER REFERENCES consultant(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Sprint 3 ---------------------------------------------------------------
-- US15: what the buyer asked for, as structured criteria. Only the masked text is stored (US17).
CREATE TABLE IF NOT EXISTS search_profile (
  id INTEGER PRIMARY KEY,
  masked_text TEXT NOT NULL,
  language TEXT NOT NULL CHECK (language IN ('tr', 'en', 'de')),
  budget_max_try INTEGER,
  budget_amount INTEGER,
  currency TEXT CHECK (currency IN ('TRY', 'EUR', 'GBP')),
  rooms TEXT,
  property_type TEXT,
  neighborhood_id INTEGER REFERENCES neighborhood(id),
  purpose TEXT CHECK (purpose IN ('Living', 'Holiday', 'Investment', 'Retirement')),
  urgency TEXT CHECK (urgency IN ('Now', 'Within6Months', 'Later')),
  near_sea INTEGER NOT NULL DEFAULT 0,
  wants_pool INTEGER NOT NULL DEFAULT 0,
  wants_garden INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL CHECK (source IN ('RuleBased', 'AiProvider', 'Corrected')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- US17: every call to the language service is logged with the masked text only.
CREATE TABLE IF NOT EXISTS ai_log (
  id INTEGER PRIMARY KEY,
  provider TEXT NOT NULL,
  masked_input TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('Ok', 'Fallback', 'Skipped')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

// Columns added after the first release are added to an existing database file too.
const ADDED_COLUMNS = [
  ['property', 'has_pool', 'INTEGER NOT NULL DEFAULT 0'],          // US16a
  ['property', 'has_garden', 'INTEGER NOT NULL DEFAULT 0'],        // US16a
  ['property', 'sea_distance_m', 'INTEGER'],                       // US16a
  ['appointment', 'consultant_id', 'INTEGER REFERENCES consultant(id)'], // US23
  ['appointment', 'scheduled_at', 'TEXT'],                         // US23
  ['appointment', 'search_profile_id', 'INTEGER REFERENCES search_profile(id)'], // US23
];

function migrate(db) {
  for (const [table, column, type] of ADDED_COLUMNS) {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }
}

function openDatabase(file = ':memory:') {
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  migrate(db);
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
