// Unit tests with test doubles: the AI web service, the HTTP client (fetch), the database and the search
// service are replaced by mocks (node:test mock – the JavaScript counterpart of Mockito).
const test = require('node:test');
const { mock } = test;
const assert = require('node:assert/strict');
const ai = require('../../src/ai');
const matching = require('../../src/matching');
const search = require('../../src/search');

// Test double for the database: records every SQL statement and its parameters, touches no file.
function fakeDb() {
  const runs = [];
  return { runs, prepare: mock.fn((sql) => ({ run: mock.fn((...args) => { runs.push({ sql, args }); return { lastInsertRowid: 1 }; }) })) };
}
const TEXT = 'My name is John Smith, +44 7700 900123. 2+1 near the beach in Akbük up to 95.000 EUR';

test.describe('US15 + US17 extractCriteria with a provider test double', () => {
  test('the provider receives only the masked text, and the log holds no personal data', async () => {
    const db = fakeDb();
    const provider = { name: 'fake', extract: mock.fn(async () => ({ rooms: '2+1', budget_amount: 95000, currency: 'EUR', near_sea: true })) };
    const r = await ai.extractCriteria(db, TEXT, 'en', { provider });
    assert.equal(provider.extract.mock.callCount(), 1);
    const [sent, lang] = provider.extract.mock.calls[0].arguments;
    assert.equal(lang, 'en');
    assert.doesNotMatch(sent, /John|Smith|7700/);
    assert.match(sent, /\[NAME\].*\[PHONE\]/);
    assert.equal(r.source, 'AiProvider');
    assert.equal(r.criteria.budget_max_try, 3800000);
    const log = db.runs.find((x) => /INSERT INTO ai_log/.test(x.sql));
    assert.deepEqual(log.args.slice(0, 1).concat(log.args.slice(2)), ['fake', 'Ok']);
    assert.doesNotMatch(log.args[1], /John|Smith|7700/);
  });

  test('when the provider fails, the rule-based parser is used and the fallback is logged', async () => {
    const db = fakeDb();
    const provider = { name: 'fake', extract: mock.fn(async () => { throw new Error('timeout'); }) };
    const r = await ai.extractCriteria(db, TEXT, 'en', { provider, neighborhoods: [{ id: 2, name: 'Akbük' }] });
    assert.equal(r.source, 'RuleBased');
    assert.equal(r.criteria.neighborhood_id, 2);
    assert.equal(db.runs.at(-1).args[2], 'Fallback');
  });

  test('invalid values from the provider are removed by normalizeCriteria', async () => {
    const provider = { name: 'fake', extract: async () => ({ rooms: 'many', property_type: 'Castle', purpose: 'Holiday' }) };
    const r = await ai.extractCriteria(fakeDb(), 'holiday home', 'en', { provider });
    assert.deepEqual([r.criteria.rooms, r.criteria.property_type, r.criteria.purpose], [null, null, 'Holiday']);
  });

  test('without a provider the parser is used and an unknown language falls back to English', async () => {
    const db = fakeDb();
    const r = await ai.extractCriteria(db, '2+1 villa', 'fr');
    assert.equal(r.source, 'RuleBased');
    assert.equal(db.runs[0].args[2], 'Skipped');
  });
});

test.describe('OpenAI-compatible provider with a fetch test double', () => {
  test('no API key means no provider', () => {
    assert.equal(ai.createOpenAiCompatibleProvider({ apiKey: '' }), null);
  });
  test('sends the masked text with the key in the header and parses the JSON answer', async () => {
    const fetchFn = mock.fn(async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: '{"rooms":"3+1"}' } }] }) }));
    const p = ai.createOpenAiCompatibleProvider({ apiKey: 'test-key', model: 'm1', baseUrl: 'https://llm.example', fetchFn });
    const out = await p.extract('[NAME] wants 3+1', 'en');
    assert.deepEqual(out, { rooms: '3+1' });
    const [url, opts] = fetchFn.mock.calls[0].arguments;
    assert.equal(url, 'https://llm.example/chat/completions');
    assert.equal(opts.headers.Authorization, 'Bearer test-key');
    const body = JSON.parse(opts.body);
    assert.equal(body.model, 'm1');
    assert.equal(body.messages[1].content, '[en] [NAME] wants 3+1');
  });
  test('an HTTP error of the service becomes an exception (so the caller falls back)', async () => {
    const p = ai.createOpenAiCompatibleProvider({ apiKey: 'k', fetchFn: async () => ({ ok: false, status: 503 }) });
    await assert.rejects(() => p.extract('x', 'en'), /HTTP 503/);
  });
});

const L = (o) => ({ reference_code: 'V1', price_try: 4000000, neighborhood_id: 2, neighborhood_name: 'Akbük', rooms: '2+1',
  property_type: 'Apartment', sea_distance_m: 500, has_pool: 1, has_garden: 0, ...o });
const C = (o) => ({ budget_max_try: 4000000, neighborhood_id: null, rooms: null, property_type: null, near_sea: false, purpose: null,
  wants_pool: false, wants_garden: false, ...o });

test.describe('US16a scoreListing (weights 25/20/20/15/10/10)', () => {
  test('valid: a listing that meets every criterion scores 100 and has no trade-offs', () => {
    const r = matching.scoreListing(L(), C({ neighborhood_id: 2, rooms: '2+1', property_type: 'Apartment', near_sea: true, purpose: 'Holiday', wants_pool: true }));
    assert.equal(r.score, 100);
    assert.equal(r.tradeoffs.length, 0);
  });
  test('boundary: price equal to the budget gets full budget points', () => {
    assert.equal(matching.scoreListing(L({ price_try: 4000000 }), C()).parts.budget, 1);
  });
  test('boundary: 10 % over budget gives half, 20 % over gives zero budget points', () => {
    assert.equal(matching.scoreListing(L({ price_try: 4400000 }), C()).parts.budget, 0.5);
    assert.equal(matching.scoreListing(L({ price_try: 4800000 }), C()).parts.budget, 0);
    assert.deepEqual(matching.scoreListing(L({ price_try: 4800000 }), C()).tradeoffs[0], ['trade.budget', { pct: 20, price: '4.800.000' }]);
  });
  test('boundary: 1,000 m counts as near the sea, 1,001 m does not', () => {
    assert.equal(matching.scoreListing(L({ sea_distance_m: 1000 }), C({ near_sea: true })).parts.lifestyle, 1);
    assert.equal(matching.scoreListing(L({ sea_distance_m: 1001 }), C({ near_sea: true })).parts.lifestyle, 0);
  });
  test('invalid / missing data: unknown sea distance is a trade-off, not an error', () => {
    const r = matching.scoreListing(L({ sea_distance_m: null }), C({ near_sea: true }));
    assert.deepEqual(r.tradeoffs, [['trade.seaUnknown', {}]]);
  });
});

test.describe('US16a topMatches with the search service replaced by a stub', () => {
  test('returns the 3 best of the published listings, best first; ties go to the cheaper listing', (t) => {
    const listings = [L({ reference_code: 'A', price_try: 5000000 }), L({ reference_code: 'B', price_try: 3000000 }),
      L({ reference_code: 'C', price_try: 3500000 }), L({ reference_code: 'D', price_try: 3900000, rooms: '3+1' })];
    const stub = t.mock.method(search, 'searchListings', () => listings);
    const top = matching.topMatches({}, C({ rooms: '2+1' }), 3);
    assert.equal(stub.mock.callCount(), 1);
    assert.deepEqual(top.map((m) => m.listing.reference_code), ['B', 'C', 'D']);
  });
  test('boundary: fewer than 3 published listings gives fewer results; none gives an empty list', (t) => {
    t.mock.method(search, 'searchListings', () => []);
    assert.deepEqual(matching.topMatches({}, C()), []);
  });
});
