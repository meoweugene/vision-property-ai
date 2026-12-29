// Sprint 3 – US15 + US17: the AI middleware.
// The buyer's text is masked first (US17); only the masked text is sent to a language-model provider and logged.
// Without a provider (no AI_API_KEY) or when the provider fails, the rule-based parser is used.
const { maskPersonalData } = require('./masking');
const { parseCriteria, normalizeCriteria } = require('./criteria');

const SYSTEM_PROMPT = 'Extract real estate search criteria from the buyer text. Answer only with JSON with the keys '
  + 'budget_amount (number), currency (TRY|EUR|GBP), rooms (like "2+1"), property_type (Apartment|Villa|Land), '
  + 'neighborhood_name, purpose (Living|Holiday|Investment|Retirement), urgency (Now|Within6Months|Later), '
  + 'near_sea, wants_pool, wants_garden (booleans). Use null when the text does not say it.';

// Provider for any OpenAI-compatible chat completions API. fetchFn is injected so tests can replace it.
function createOpenAiCompatibleProvider({ apiKey, model = 'gpt-4o-mini', baseUrl = 'https://api.openai.com/v1', fetchFn = globalThis.fetch,
  timeoutMs = 8000 } = {}) {
  if (!apiKey) return null;
  return {
    name: `openai-compatible:${model}`,
    async extract(maskedText, language) {
      const res = await fetchFn(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ model, temperature: 0, response_format: { type: 'json_object' },
          messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: `[${language}] ${maskedText}` }] }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) throw new Error(`Provider answered HTTP ${res.status}`);
      const body = await res.json();
      return JSON.parse(body.choices[0].message.content);
    },
  };
}

function providerFromEnv(env = process.env) {
  return createOpenAiCompatibleProvider({ apiKey: env.AI_API_KEY, model: env.AI_MODEL || undefined, baseUrl: env.AI_BASE_URL || undefined });
}

const LANGS = ['tr', 'en', 'de'];

// Returns { criteria, masked, source } and writes one ai_log row with the masked text only.
async function extractCriteria(db, text, language, { provider = null, neighborhoods = [] } = {}) {
  const lang = LANGS.includes(language) ? language : 'en';
  const { masked } = maskPersonalData(text);
  const log = (name, outcome) => db.prepare('INSERT INTO ai_log (provider, masked_input, outcome) VALUES (?, ?, ?)').run(name, masked, outcome);
  if (provider) {
    try {
      const raw = await provider.extract(masked, lang);
      log(provider.name, 'Ok');
      return { criteria: normalizeCriteria(raw, { neighborhoods }), masked, source: 'AiProvider' };
    } catch (err) {
      log(provider.name, 'Fallback');
    }
  } else {
    log('rule-based', 'Skipped');
  }
  return { criteria: parseCriteria(masked, lang, { neighborhoods }), masked, source: 'RuleBased' };
}

function saveSearchProfile(db, { criteria, masked, source }, language) {
  const r = db.prepare(`INSERT INTO search_profile (masked_text, language, budget_max_try, budget_amount, currency, rooms, property_type,
    neighborhood_id, purpose, urgency, near_sea, wants_pool, wants_garden, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(masked, LANGS.includes(language) ? language : 'en', criteria.budget_max_try, criteria.budget_amount, criteria.currency,
      criteria.rooms, criteria.property_type, criteria.neighborhood_id, criteria.purpose, criteria.urgency,
      criteria.near_sea ? 1 : 0, criteria.wants_pool ? 1 : 0, criteria.wants_garden ? 1 : 0, source);
  return Number(r.lastInsertRowid);
}

const getSearchProfile = (db, id) => db.prepare(`SELECT sp.*, n.name AS neighborhood_name FROM search_profile sp
  LEFT JOIN neighborhood n ON n.id = sp.neighborhood_id WHERE sp.id = ?`).get(id) || null;

module.exports = { SYSTEM_PROMPT, createOpenAiCompatibleProvider, providerFromEnv, extractCriteria, saveSearchProfile, getSearchProfile };
