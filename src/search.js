// Sprint 2 – US13: buyer search. Only Published properties with an active EİDS authorization are shown.
const { today } = require('./authorization');
const { PROPERTY_TYPES, BUILD_STATUSES } = require('./validation');

const ROOMS = ['1+1', '2+1', '3+1', '4+1', '5+1'];

const PUBLIC_SELECT = `SELECT p.id, p.reference_code, p.title, p.property_type, p.build_status, p.price_try, p.rooms,
  p.net_area_sqm, p.gross_area_sqm, p.floor, p.facade_direction, p.monthly_dues, p.status,
  p.has_pool, p.has_garden, p.sea_distance_m,
  n.id AS neighborhood_id, n.name AS neighborhood_name, n.district, n.description AS neighborhood_description,
  n.sea_proximity_summary
  FROM property p JOIN neighborhood n ON n.id = p.neighborhood_id
  WHERE p.status = 'Published'
    AND EXISTS (SELECT 1 FROM listing_authorization a WHERE a.property_id = p.id AND a.status = 'Active'
                AND a.start_date <= @today AND a.end_date >= @today)`;

const wholeNumber = (v) => {
  const n = Number(String(v ?? '').replace(/[.,\s]/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
};

// Turns the query string into safe filters; unknown values are ignored instead of failing.
function parseFilters(q = {}) {
  const f = {
    neighborhood_id: Number(q.neighborhood_id) || null,
    property_type: PROPERTY_TYPES.includes(q.property_type) ? q.property_type : null,
    rooms: ROOMS.includes(q.rooms) ? q.rooms : null,
    build_status: BUILD_STATUSES.includes(q.build_status) ? q.build_status : null,
    min_price: wholeNumber(q.min_price),
    max_price: wholeNumber(q.max_price),
  };
  if (f.min_price && f.max_price && f.min_price > f.max_price) [f.min_price, f.max_price] = [f.max_price, f.min_price];
  return f;
}

// Filters can be combined freely; each one adds an AND condition.
function searchListings(db, filters = {}, now = today()) {
  const where = [];
  const params = { today: now };
  if (filters.neighborhood_id) { where.push('p.neighborhood_id = @neighborhood_id'); params.neighborhood_id = filters.neighborhood_id; }
  if (filters.property_type) { where.push('p.property_type = @property_type'); params.property_type = filters.property_type; }
  if (filters.rooms) { where.push('p.rooms = @rooms'); params.rooms = filters.rooms; }
  if (filters.build_status) { where.push('p.build_status = @build_status'); params.build_status = filters.build_status; }
  if (filters.min_price) { where.push('p.price_try >= @min_price'); params.min_price = filters.min_price; }
  if (filters.max_price) { where.push('p.price_try <= @max_price'); params.max_price = filters.max_price; }
  const sql = `${PUBLIC_SELECT}${where.map((w) => ` AND ${w}`).join('')} ORDER BY p.price_try, p.reference_code`;
  return db.prepare(sql).all(params);
}

// One public listing by its reference code, or null if it is not published with an active authorization.
function getPublicListing(db, referenceCode, now = today()) {
  return db.prepare(`${PUBLIC_SELECT} AND p.reference_code = @ref`).get({ today: now, ref: String(referenceCode) }) || null;
}

module.exports = { ROOMS, parseFilters, searchListings, getPublicListing };
