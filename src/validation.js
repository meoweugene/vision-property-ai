// Input validation for Sprint 1 records. Each function returns
// { value, errors }: value is the cleaned record, errors maps field -> message.

const SELLER_TYPES = ['ForeignOwner', 'LocalOwner', 'Contractor'];
const LANGUAGES = ['TR', 'DE', 'EN'];
const PROPERTY_TYPES = ['Apartment', 'Villa', 'Land'];
const BUILD_STATUSES = ['New', 'Resale', 'OffPlan'];
// Statuses a consultant may set by hand. "Published" goes through the publish action,
// which checks the EİDS authorization (US10); "Sold" comes from a sale transaction (US28).
const MANUAL_STATUSES = ['Draft', 'Paused'];

const text = (v) => (typeof v === 'string' ? v.trim() : '');
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[0-9 ()-]{7,20}$/;

function validateSeller(input) {
  const value = {
    full_name: text(input.full_name),
    seller_type: text(input.seller_type),
    country_of_residence: text(input.country_of_residence),
    preferred_language: text(input.preferred_language),
    phone: text(input.phone) || null,
    email: text(input.email).toLowerCase() || null,
  };
  const errors = {};
  if (!value.full_name) errors.full_name = 'Full name is required.';
  if (!SELLER_TYPES.includes(value.seller_type)) errors.seller_type = 'Choose ForeignOwner, LocalOwner or Contractor.';
  if (!value.country_of_residence) errors.country_of_residence = 'Country of residence is required.';
  if (!LANGUAGES.includes(value.preferred_language)) errors.preferred_language = 'Preferred language must be TR, DE or EN.';
  if (!value.phone && !value.email) errors.contact = 'Enter a phone number or an email address.';
  if (value.email && !EMAIL.test(value.email)) errors.email = 'Email address is not valid.';
  if (value.phone && !PHONE.test(value.phone)) errors.phone = 'Phone number is not valid.';
  return { value, errors };
}

function validateNeighborhood(input) {
  const value = {
    name: text(input.name),
    district: text(input.district),
    description: text(input.description) || null,
    sea_proximity_summary: text(input.sea_proximity_summary) || null,
  };
  const errors = {};
  if (!value.name) errors.name = 'Name is required.';
  if (!value.district) errors.district = 'District is required.';
  return { value, errors };
}

// Prices are whole TRY amounts and may be typed with thousand separators ("4.500.000").
function positiveNumber(v) {
  const n = Number(String(v ?? '').replace(/[.,\s]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

// Areas may have decimals ("95,5" or "95.5").
function positiveDecimal(v) {
  const n = Number(String(v ?? '').trim().replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function validateProperty(input) {
  const value = {
    title: text(input.title),
    property_type: text(input.property_type),
    build_status: text(input.build_status),
    price_try: positiveNumber(input.price_try),
    rooms: text(input.rooms),
    net_area_sqm: positiveDecimal(input.net_area_sqm),
    gross_area_sqm: positiveDecimal(input.gross_area_sqm),
    floor: text(input.floor) || null,
    facade_direction: text(input.facade_direction) || null,
    monthly_dues: positiveNumber(input.monthly_dues),
    seller_id: Number(input.seller_id) || null,
    neighborhood_id: Number(input.neighborhood_id) || null,
    has_pool: input.has_pool === 'yes' ? 1 : 0,          // Sprint 3 (US16a)
    has_garden: input.has_garden === 'yes' ? 1 : 0,
    sea_distance_m: text(input.sea_distance_m) === '' ? null : Number(text(input.sea_distance_m)),
  };
  const errors = {};
  if (!value.title) errors.title = 'Title is required.';
  if (!PROPERTY_TYPES.includes(value.property_type)) errors.property_type = 'Choose Apartment, Villa or Land.';
  if (!BUILD_STATUSES.includes(value.build_status)) errors.build_status = 'Choose New, Resale or OffPlan.';
  if (!value.price_try) errors.price_try = 'Price (TRY) must be greater than 0.';
  if (!value.rooms) errors.rooms = 'Rooms are required (e.g. 2+1).';
  else if (value.property_type !== 'Land' && !/^\d\+\d$/.test(value.rooms)) errors.rooms = 'Use the format 2+1.';
  if (!value.net_area_sqm) errors.net_area_sqm = 'Net area must be greater than 0.';
  if (!value.gross_area_sqm) errors.gross_area_sqm = 'Gross area must be greater than 0.';
  if (value.net_area_sqm && value.gross_area_sqm && value.gross_area_sqm < value.net_area_sqm)
    errors.gross_area_sqm = 'Gross area cannot be smaller than net area.';
  if (!value.seller_id) errors.seller_id = 'Choose the seller.';
  if (!value.neighborhood_id) errors.neighborhood_id = 'Choose the neighborhood.';
  if (value.sea_distance_m !== null && (!Number.isInteger(value.sea_distance_m) || value.sea_distance_m < 0 || value.sea_distance_m > 50000))
    errors.sea_distance_m = 'Distance to the sea must be a whole number of metres between 0 and 50,000.';
  if (value.price_try) value.price_try = Math.round(value.price_try);
  if (value.monthly_dues) value.monthly_dues = Math.round(value.monthly_dues);
  return { value, errors };
}

function validateChange(input, current) {
  const value = {
    price_try: positiveNumber(input.price_try),
    status: text(input.status),
    change_reason: text(input.change_reason),
  };
  const errors = {};
  if (!value.price_try) errors.price_try = 'Price (TRY) must be greater than 0.';
  if (!MANUAL_STATUSES.includes(value.status) && value.status !== current.status)
    errors.status = 'Use the Publish button to publish; here a property can only be set to Draft or Paused.';
  if (!value.change_reason) errors.change_reason = 'A reason is required for every change.';
  if (value.price_try) value.price_try = Math.round(value.price_try);
  if (!Object.keys(errors).length && value.price_try === current.price_try && value.status === current.status)
    errors.change_reason = 'Nothing changed: change the price or the status.';
  return { value, errors };
}

module.exports = {
  SELLER_TYPES, LANGUAGES, PROPERTY_TYPES, BUILD_STATUSES, MANUAL_STATUSES,
  validateSeller, validateNeighborhood, validateProperty, validateChange,
};
