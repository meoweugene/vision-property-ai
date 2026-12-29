// Unit tests – business logic without database or network: US17 masking and US15 criteria parsing.
// Each rule is tested with valid input, invalid input and boundary values.
const test = require('node:test');
const assert = require('node:assert/strict');
const { maskPersonalData, containsPersonalData } = require('../../src/masking');
const { parseCriteria, normalizeCriteria, exchangeRates } = require('../../src/criteria');

const NBS = [{ id: 1, name: 'Altınkum' }, { id: 2, name: 'Akbük' }, { id: 3, name: 'Yeşiltepe' }];
const RATES = { TRY: 1, EUR: 40, GBP: 47 };

test.describe('US17 maskPersonalData', () => {
  test('valid: name, phone and e-mail are replaced with placeholders', () => {
    const r = maskPersonalData('My name is John Smith, call +44 7700 900123 or john.smith@example.com');
    assert.equal(r.masked, 'My name is [NAME], call [PHONE] or [EMAIL]');
    assert.deepEqual(r.found, { email: 1, phone: 1, name: 1 });
  });
  test('valid: Turkish and German introductions', () => {
    assert.equal(maskPersonalData('Merhaba, ben Ayşe Yılmaz').masked, 'Merhaba, ben [NAME]');
    assert.equal(maskPersonalData('Ich heiße Klaus Becker').masked, 'Ich heiße [NAME]');
  });
  test('invalid / empty input: null, undefined and empty text give an empty result', () => {
    for (const x of [null, undefined, '']) assert.equal(maskPersonalData(x).masked, '');
  });
  test('boundary: prices with 9 digits stay, phone numbers with 10 digits are masked', () => {
    assert.equal(maskPersonalData('budget 110.000.000 TL').masked, 'budget 110.000.000 TL');
    assert.equal(maskPersonalData('5321234567').masked, '[PHONE]');
    assert.equal(maskPersonalData('0532 123 45 67').masked, '[PHONE]');
  });
  test('boundary: a lower-case word after "I am" is not a name', () => {
    assert.equal(containsPersonalData('I am looking for a villa'), false);
    assert.equal(containsPersonalData('ben emekliyim'), false);
  });
});

test.describe('US15 parseCriteria', () => {
  test('valid English sentence', () => {
    const c = parseCriteria('Near the beach in Altınkum, 2+1 with a pool, max 110.000 EUR, for holidays, this year', 'en', { neighborhoods: NBS, rates: RATES });
    assert.deepEqual([c.budget_amount, c.currency, c.budget_max_try, c.rooms, c.neighborhood_name, c.purpose, c.urgency, c.near_sea, c.wants_pool],
      [110000, 'EUR', 4400000, '2+1', 'Altınkum', 'Holiday', 'Within6Months', true, true]);
  });
  test('valid Turkish sentence; amount without currency is TRY in Turkish', () => {
    const c = parseCriteria('Denize yakın havuzlu 2+1 daire en fazla 4.500.000, emekliyim, acele yok', 'tr', { rates: RATES });
    assert.deepEqual([c.budget_max_try, c.currency, c.property_type, c.purpose, c.urgency], [4500000, 'TRY', 'Apartment', 'Retirement', 'Later']);
  });
  test('valid German sentence: "3-Zimmer" is 2+1 and "Garten" a garden', () => {
    const c = parseCriteria('3-Zimmer Wohnung in Akbük bis 150000 Euro mit Garten, sofort', 'de', { neighborhoods: NBS, rates: RATES });
    assert.deepEqual([c.rooms, c.property_type, c.neighborhood_id, c.wants_garden, c.urgency, c.budget_max_try], ['2+1', 'Apartment', 2, true, 'Now', 6000000]);
  });
  test('valid: k / milyon / £ forms of money', () => {
    assert.equal(parseCriteria('flat under €95k', 'en', { rates: RATES }).budget_amount, 95000);
    assert.equal(parseCriteria('4,5 milyon TL villa', 'tr', { rates: RATES }).budget_amount, 4500000);
    assert.equal(parseCriteria('villa up to £200k to rent out', 'en', { rates: RATES }).budget_max_try, 9400000);
  });
  test('invalid: a sentence without criteria gives empty criteria', () => {
    const c = parseCriteria('hello', 'en', { rates: RATES });
    assert.deepEqual([c.budget_amount, c.rooms, c.property_type, c.purpose, c.near_sea], [null, null, null, null, false]);
  });
  test('boundary: 9,999 without currency is not a budget, 10,000 is', () => {
    assert.equal(parseCriteria('9999', 'en', { rates: RATES }).budget_amount, null);
    assert.equal(parseCriteria('10000', 'en', { rates: RATES }).budget_amount, 10000);
  });
  test('boundary: "500 m to the sea" is a distance, not 500 million', () => {
    const c = parseCriteria('2 bedroom flat under €95k, 500 m to the sea', 'en', { rates: RATES });
    assert.equal(c.budget_amount, 95000);
    assert.equal(c.rooms, '2+1');
  });
});

test.describe('US15 normalizeCriteria (answers of the AI provider and the correction form)', () => {
  test('invalid values are dropped, valid ones kept', () => {
    const c = normalizeCriteria({ budget_amount: '120.000', currency: 'usd', rooms: 'two', property_type: 'Castle', purpose: 'Holiday',
      urgency: 'Yesterday', near_sea: 'yes', neighborhood_name: 'yesiltepe' }, { neighborhoods: NBS, rates: RATES });
    assert.deepEqual([c.budget_amount, c.currency, c.budget_max_try, c.rooms, c.property_type, c.purpose, c.urgency, c.near_sea, c.neighborhood_id],
      [120000, 'EUR', 4800000, null, null, 'Holiday', null, true, 3]);
  });
  test('boundary: budget 0 or negative is no budget', () => {
    assert.equal(normalizeCriteria({ budget_amount: 0 }).budget_max_try, null);
    assert.equal(normalizeCriteria({ budget_amount: -5 }).budget_max_try, null);
  });
  test('exchange rates can be set from the environment', () => {
    assert.deepEqual(exchangeRates('EUR=45,GBP=52,XYZ=9'), { TRY: 1, EUR: 45, GBP: 52 });
    assert.deepEqual(exchangeRates('EUR=-1'), { TRY: 1, EUR: 40, GBP: 47 });
  });
});
