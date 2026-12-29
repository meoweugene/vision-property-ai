// Sprint 3 – US15: turns a buyer's sentence (TR / EN / DE) into search criteria (a SearchProfile).
// The rule-based parser always works offline. A language-model provider (ai.js) can be plugged in;
// its answer is checked with normalizeCriteria() before it is used, and the parser is the fallback.

const PROPERTY_TYPES = ['Apartment', 'Villa', 'Land'];
const PURPOSES = ['Living', 'Holiday', 'Investment', 'Retirement'];
const URGENCIES = ['Now', 'Within6Months', 'Later'];
const CURRENCIES = ['TRY', 'EUR', 'GBP'];

// Demo exchange rates (TRY per unit). Set real ones with EXCHANGE_RATES="EUR=..,GBP=.." in production.
function exchangeRates(env = process.env.EXCHANGE_RATES) {
  const rates = { TRY: 1, EUR: 40, GBP: 47 };
  for (const part of String(env || '').split(',')) {
    const [k, v] = part.split('=').map((s) => s && s.trim().toUpperCase());
    if (CURRENCIES.includes(k) && Number(v) > 0) rates[k] = Number(v);
  }
  return rates;
}

const fold = (s) => String(s || '').toLocaleLowerCase('tr')
  .replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ç/g, 'c').replace(/ö/g, 'o').replace(/ü/g, 'u')
  .replace(/ä/g, 'a').replace(/ß/g, 'ss');

const has = (t, words) => words.some((w) => new RegExp(`(^|[^a-z])${w}`, 'i').test(t));

// "110.000" → 110000, "4,5" + "milyon" → 4500000, "110k" → 110000, "1.2m" → 1200000, "200 bin" → 200000
function toNumber(raw, unit) {
  let s = raw.replace(/\s/g, '');
  const mult = /^(k|bin|tsd|tausend)$/i.test(unit || '') ? 1e3 : /^(m|mio|million|milyon|millionen)$/i.test(unit || '') ? 1e6 : 1;
  if (mult > 1 && /^\d+[.,]\d{1,2}$/.test(s)) return Math.round(Number(s.replace(',', '.')) * mult);
  s = s.replace(/[.,](?=\d{3}(\D|$))/g, '');
  const n = Number(s.replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * mult) : null;
}

const MONEY = /(€|£|₺)?\s*(\d{1,3}(?:[.,\s]\d{3})+|\d+(?:[.,]\d{1,2})?)\s*(k|bin|tsd|tausend|m|mio|million|millionen|milyon)?\b\s*(€|£|₺|eur|euro|euros|gbp|pound|pounds|sterling|tl|try|lira)?/gi;

function findBudget(text, lang) {
  let best = null;
  for (const m of text.matchAll(MONEY)) {
    const [, pre, num, unit, post] = m;
    if (/^\d\s*\+/.test(text.slice(m.index).trim()) && !pre && !post) continue; // "2+1" is not money
    const sym = (pre || post || '').toLowerCase();
    let currency = null;
    if (/€|eur/.test(sym)) currency = 'EUR';
    else if (/£|gbp|pound|sterling/.test(sym)) currency = 'GBP';
    else if (/₺|tl|try|lira/.test(sym)) currency = 'TRY';
    if (unit && /^m$/i.test(unit) && !pre && !post) continue; // "500 m to the sea" is metres, not millions
    const amount = toNumber(num, unit);
    if (!amount) continue;
    if (!currency && !unit && amount < 10000) continue; // "2 bedrooms", "500 m" are not budgets
    if (!currency) currency = lang === 'tr' ? 'TRY' : 'EUR';
    if (!best || amount * (currency === 'TRY' ? 1 : 40) > best.amount * (best.currency === 'TRY' ? 1 : 40)) best = { amount, currency };
  }
  return best;
}

function findRooms(t) {
  const plus = t.match(/(\d)\s*\+\s*(\d)/);
  if (plus) return `${plus[1]}+${plus[2]}`;
  const bed = t.match(/(\d)\s*(?:-|\s)?(?:bed(?:room)?s?|yatak odal?i?|schlafzimmer)/);
  if (bed) return `${bed[1]}+1`;
  const zimmer = t.match(/(\d)\s*-?\s*zimmer/); // German "3-Zimmer" counts the living room
  if (zimmer && Number(zimmer[1]) > 1) return `${Number(zimmer[1]) - 1}+1`;
  return null;
}

function parseCriteria(text, lang = 'en', { neighborhoods = [], rates = exchangeRates() } = {}) {
  const t = fold(text);
  const c = { budget_amount: null, currency: null, budget_max_try: null, rooms: findRooms(t), property_type: null,
    neighborhood_id: null, neighborhood_name: null, purpose: null, urgency: null, near_sea: false, wants_pool: false, wants_garden: false };
  const budget = findBudget(String(text || ''), lang);
  if (budget) Object.assign(c, { budget_amount: budget.amount, currency: budget.currency, budget_max_try: Math.round(budget.amount * rates[budget.currency]) });
  if (has(t, ['villa', 'mustakil', 'detached', 'haus'])) c.property_type = 'Villa';
  else if (has(t, ['apartment', 'flat', 'daire', 'wohnung', 'apartman', 'residence'])) c.property_type = 'Apartment';
  else if (has(t, ['land', 'arsa', 'grundstuck', 'plot'])) c.property_type = 'Land';
  for (const n of neighborhoods) if (t.includes(fold(n.name))) { c.neighborhood_id = n.id; c.neighborhood_name = n.name; break; }
  c.near_sea = has(t, ['sea', 'beach', 'deniz', 'sahil', 'plaj', 'meer', 'strand', 'seaside']);
  c.wants_pool = has(t, ['pool', 'havuz', 'schwimmbad']);
  c.wants_garden = has(t, ['garden', 'bahce', 'garten']);
  if (has(t, ['retire', 'retirement', 'emekli', 'rente', 'ruhestand', 'pension'])) c.purpose = 'Retirement';
  else if (has(t, ['invest', 'rent out', 'rental income', 'yatirim', 'kiraya', 'kira geliri', 'investition', 'vermiet', 'rendite'])) c.purpose = 'Investment';
  else if (has(t, ['holiday', 'summer', 'vacation', 'tatil', 'yazlik', 'urlaub', 'ferien', 'sommer'])) c.purpose = 'Holiday';
  else if (has(t, ['live', 'living', 'permanent', 'family', 'school', 'oturmak', 'yasamak', 'aile', 'okul', 'wohnen', 'leben', 'familie', 'schule'])) c.purpose = 'Living';
  if (has(t, ['now', 'asap', 'immediately', 'urgent', 'hemen', 'acil', 'sofort', 'dringend'])) c.urgency = 'Now';
  else if (has(t, ['this year', 'within 6 months', 'six months', '6 months', '6 ay', 'bu yil', 'dieses jahr', 'sechs monat', '6 monat'])) c.urgency = 'Within6Months';
  else if (has(t, ['later', 'next year', 'no rush', 'acele yok', 'gelecek yil', 'spater', 'nachstes jahr', 'keine eile'])) c.urgency = 'Later';
  return c;
}

// Checks criteria from any source (provider JSON, corrected form) and keeps only allowed values.
function normalizeCriteria(raw = {}, { neighborhoods = [], rates = exchangeRates() } = {}) {
  const int = (v) => { const n = Number(String(v ?? '').replace(/[.,\s]/g, '')); return Number.isFinite(n) && n > 0 ? Math.round(n) : null; };
  const bool = (v) => v === true || v === 1 || v === '1' || v === 'on' || v === 'yes' || v === 'true';
  const c = {
    budget_amount: int(raw.budget_amount),
    currency: CURRENCIES.includes(String(raw.currency || '').toUpperCase()) ? String(raw.currency).toUpperCase() : null,
    rooms: /^\d\+\d$/.test(String(raw.rooms || '')) ? String(raw.rooms) : null,
    property_type: PROPERTY_TYPES.includes(raw.property_type) ? raw.property_type : null,
    neighborhood_id: null, neighborhood_name: null,
    purpose: PURPOSES.includes(raw.purpose) ? raw.purpose : null,
    urgency: URGENCIES.includes(raw.urgency) ? raw.urgency : null,
    near_sea: bool(raw.near_sea), wants_pool: bool(raw.wants_pool), wants_garden: bool(raw.wants_garden),
  };
  const nb = neighborhoods.find((n) => n.id === Number(raw.neighborhood_id) || (raw.neighborhood_name && fold(n.name) === fold(raw.neighborhood_name)));
  if (nb) { c.neighborhood_id = nb.id; c.neighborhood_name = nb.name; }
  if (c.budget_amount && !c.currency) c.currency = 'EUR';
  c.budget_max_try = c.budget_amount ? Math.round(c.budget_amount * rates[c.currency]) : null;
  return c;
}

module.exports = { PROPERTY_TYPES, PURPOSES, URGENCIES, CURRENCIES, exchangeRates, parseCriteria, normalizeCriteria, fold };
