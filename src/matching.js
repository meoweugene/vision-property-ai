// Sprint 3 – US16a: deterministic scoring of published, authorized listings against a SearchProfile.
// fits and tradeoffs are [translationKey, vars] pairs, shown in the buyer's language (US14).
// Weights from the client's technical specification: budget 25, location 20, features 20, lifestyle 15, purpose 10, extras 10.
const search = require('./search');

const WEIGHTS = { budget: 25, location: 20, features: 20, lifestyle: 15, purpose: 10, extras: 10 };

// Neighborhoods that suit a purpose (client's area knowledge, kept here so it can be tuned in one place).
const PURPOSE_AREAS = {
  Holiday: ['Altınkum', 'Mavişehir', 'Akbük'],
  Retirement: ['Akbük', 'Yeşiltepe', 'Mavişehir'],
  Living: ['Efeler', 'Çamlık', 'Hisar', 'Yeni Mahalle'],
  Investment: ['Altınkum', 'Mavişehir'],
};
const fmt = (n) => Number(n).toLocaleString('tr-TR');
const NEAR_SEA_M = 1000;

function scoreListing(p, c) {
  const fits = [], tradeoffs = [];
  const parts = {};
  // budget (25): full points within budget, linear drop to 0 at 20 % over
  if (c.budget_max_try) {
    const over = (p.price_try - c.budget_max_try) / c.budget_max_try;
    parts.budget = over <= 0 ? 1 : Math.max(0, 1 - over / 0.2);
    if (over <= 0) fits.push(['fit.budget', { price: fmt(p.price_try), budget: fmt(c.budget_max_try) }]);
    else tradeoffs.push(['trade.budget', { pct: Math.round(over * 100), price: fmt(p.price_try) }]);
  } else parts.budget = 0.5;
  // location (20): asked neighborhood, or near the sea if that was asked
  if (c.neighborhood_id) {
    parts.location = p.neighborhood_id === c.neighborhood_id ? 1 : 0;
    if (parts.location) fits.push(['fit.area', { n: p.neighborhood_name }]); else tradeoffs.push(['trade.area', { n: p.neighborhood_name, asked: c.neighborhood_name }]);
  } else parts.location = 0.5;
  // features (20): rooms and property type
  let f = 0, fn = 0;
  if (c.rooms) { fn += 1; if (p.rooms === c.rooms) { f += 1; fits.push(['fit.rooms', { r: p.rooms }]); } else tradeoffs.push(['trade.rooms', { r: p.rooms, asked: c.rooms }]); }
  if (c.property_type) { fn += 1; if (p.property_type === c.property_type) f += 1; else tradeoffs.push(['trade.type', { type: p.property_type, asked: c.property_type }]); }
  parts.features = fn ? f / fn : 0.5;
  // lifestyle (15): near the sea
  if (c.near_sea) {
    const near = p.sea_distance_m != null && p.sea_distance_m <= NEAR_SEA_M;
    parts.lifestyle = near ? 1 : 0;
    if (near) fits.push(['fit.sea', { m: p.sea_distance_m }]); else tradeoffs.push(p.sea_distance_m != null ? ['trade.sea', { m: p.sea_distance_m }] : ['trade.seaUnknown', {}]);
  } else parts.lifestyle = 0.5;
  // purpose (10): neighborhood suits the purpose
  if (c.purpose) {
    parts.purpose = (PURPOSE_AREAS[c.purpose] || []).includes(p.neighborhood_name) ? 1 : 0;
    if (parts.purpose) fits.push(['fit.purpose', { n: p.neighborhood_name, purpose: c.purpose }]);
  } else parts.purpose = 0.5;
  // extras (10): pool and garden
  let e = 0, en = 0;
  if (c.wants_pool) { en += 1; if (p.has_pool) { e += 1; fits.push(['fit.pool', {}]); } else tradeoffs.push(['trade.pool', {}]); }
  if (c.wants_garden) { en += 1; if (p.has_garden) { e += 1; fits.push(['fit.garden', {}]); } else tradeoffs.push(['trade.garden', {}]); }
  parts.extras = en ? e / en : 0.5;
  const score = Math.round(Object.entries(WEIGHTS).reduce((s, [k, w]) => s + w * parts[k], 0));
  return { score, parts, fits, tradeoffs };
}

// Only listings that the buyer search may show (published + active EİDS authorization) are scored.
function topMatches(db, criteria, n = 3, now) {
  return search.searchListings(db, {}, now)
    .map((p) => ({ listing: p, ...scoreListing(p, criteria) }))
    .sort((a, b) => b.score - a.score || a.listing.price_try - b.listing.price_try)
    .slice(0, n);
}

module.exports = { WEIGHTS, PURPOSE_AREAS, NEAR_SEA_M, scoreListing, topMatches };
