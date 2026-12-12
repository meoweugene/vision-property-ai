// Unit tests written first for the Sprint 1 validation rules (US03, US04, US05, US08).
const test = require('node:test');
const assert = require('node:assert/strict');
const v = require('../src/validation');

test('US03: a seller needs a phone number or an email', () => {
  const { errors } = v.validateSeller({ full_name: 'A', seller_type: 'ForeignOwner', country_of_residence: 'UK', preferred_language: 'EN' });
  assert.ok(errors.contact);
});

test('US03: seller type and language must be from the allowed lists', () => {
  const { errors } = v.validateSeller({ full_name: 'A', seller_type: 'Tenant', country_of_residence: 'UK', preferred_language: 'FR', phone: '+44 7700 900001' });
  assert.ok(errors.seller_type);
  assert.ok(errors.preferred_language);
});

test('US03: a valid foreign owner passes', () => {
  const { errors, value } = v.validateSeller({ full_name: ' Anna ', seller_type: 'ForeignOwner', country_of_residence: 'Germany', preferred_language: 'DE', email: 'Anna@Example.com' });
  assert.deepEqual(errors, {});
  assert.equal(value.full_name, 'Anna');
  assert.equal(value.email, 'anna@example.com');
});

test('US04: neighborhood name and district are required', () => {
  const { errors } = v.validateNeighborhood({ name: '', district: '' });
  assert.ok(errors.name);
  assert.ok(errors.district);
});

const goodProperty = { title: 'Akbük 2+1', property_type: 'Apartment', build_status: 'Resale', price_try: '3.250.000',
  rooms: '2+1', net_area_sqm: '85,5', gross_area_sqm: '95', seller_id: '1', neighborhood_id: '2' };

test('US05: price with thousand separators and decimal area are parsed', () => {
  const { errors, value } = v.validateProperty(goodProperty);
  assert.deepEqual(errors, {});
  assert.equal(value.price_try, 3250000);
  assert.equal(value.net_area_sqm, 85.5);
});

test('US05: price must be greater than 0 and seller/neighborhood are required', () => {
  const { errors } = v.validateProperty({ ...goodProperty, price_try: '0', seller_id: '', neighborhood_id: '' });
  assert.ok(errors.price_try);
  assert.ok(errors.seller_id);
  assert.ok(errors.neighborhood_id);
});

test('US05: gross area cannot be smaller than net area; rooms use the 2+1 format', () => {
  const { errors } = v.validateProperty({ ...goodProperty, gross_area_sqm: '80', rooms: 'two' });
  assert.ok(errors.gross_area_sqm);
  assert.ok(errors.rooms);
});

test('US08: a change needs a reason and must change something', () => {
  const current = { price_try: 3250000, status: 'Draft' };
  assert.ok(v.validateChange({ price_try: '3000000', status: 'Draft', change_reason: '' }, current).errors.change_reason);
  assert.ok(v.validateChange({ price_try: '3250000', status: 'Draft', change_reason: 'x' }, current).errors.change_reason);
  assert.deepEqual(v.validateChange({ price_try: '3000000', status: 'Draft', change_reason: 'Price cut' }, current).errors, {});
});

test('US08/US10: Published cannot be set by hand in Sprint 1', () => {
  const { errors } = v.validateChange({ price_try: '3250000', status: 'Published', change_reason: 'go live' }, { price_try: 3250000, status: 'Draft' });
  assert.ok(errors.status);
});
