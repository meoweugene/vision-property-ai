// Demo data for the office pilot. No real personal data is used (project rule:
// test data is anonymous or synthetic).
const crypto = require('node:crypto');
const repo = require('./repository');
const auth = require('./authorization');

// No password is written in the code. Use the environment variable if it is set,
// otherwise generate a random one that is printed once on the server console.
function initialPassword(envName, generated) {
  if (process.env[envName]) return process.env[envName];
  const pw = crypto.randomBytes(9).toString('base64url');
  generated.push(pw);
  return pw;
}

const NEIGHBORHOODS = [
  ['Altınkum', 'Didim', 'Lively centre with the main beach, cafés and shops; popular for summer stays.', 'Beach within 5–10 min walk'],
  ['Akbük', 'Didim', 'Quiet bay north of Didim with pine forest and a long promenade.', 'Bay and promenade within 5 min walk'],
  ['Mavişehir', 'Didim', 'Newer seafront district with modern sites and pools.', 'Sea within 5 min walk'],
  ['Efeler', 'Didim', 'Residential area close to markets, schools and the health centre.', 'Sea about 15 min walk'],
  ['Yeşiltepe', 'Didim', 'Hillside villas with sea views and quiet streets.', 'Sea views; beach about 10 min drive'],
  ['Çamlık', 'Didim', 'Central and green, close to the town centre and daily needs.', 'Beach about 20 min walk'],
  ['Hisar', 'Didim', 'Established neighbourhood near the town centre.', 'Beach about 10 min drive'],
  ['Yeni Mahalle', 'Didim', 'Mixed residential area with good access to the main road.', 'Beach about 10 min drive'],
];

function seed(db, { log = console.log } = {}) {
  if (Number(db.prepare('SELECT COUNT(*) AS n FROM agency').get().n) > 0) return;
  const managerPw = [], consultantPw = [];
  db.prepare("INSERT INTO agency (id, name, region, trade_license_no) VALUES (1, 'Vision Turkish Properties', 'Didim, Aydın', 'DEMO-0001')").run();
  const manager = repo.createConsultant(db, { full_name: 'Demo Manager', email: 'manager@vision.test', role: 'Manager',
    spoken_languages: 'TR, EN', password: initialPassword('DEMO_MANAGER_PASSWORD', managerPw) });
  const consultant = repo.createConsultant(db, { full_name: 'Demo Consultant', email: 'consultant@vision.test', role: 'Consultant',
    spoken_languages: 'TR, DE, EN', password: initialPassword('DEMO_CONSULTANT_PASSWORD', consultantPw) });

  const nb = {};
  for (const [name, district, description, sea] of NEIGHBORHOODS)
    nb[name] = repo.createNeighborhood(db, { name, district, description, sea_proximity_summary: sea });

  const s1 = repo.createSeller(db, { full_name: 'Seller A (demo)', seller_type: 'ForeignOwner', country_of_residence: 'United Kingdom',
    preferred_language: 'EN', phone: '+44 7700 900001', email: null });
  const s2 = repo.createSeller(db, { full_name: 'Seller B (demo)', seller_type: 'ForeignOwner', country_of_residence: 'Germany',
    preferred_language: 'DE', phone: null, email: 'seller.b@example.com' });
  const s3 = repo.createSeller(db, { full_name: 'Seller C (demo)', seller_type: 'Contractor', country_of_residence: 'Türkiye',
    preferred_language: 'TR', phone: '+90 555 000 0003', email: null });

  const base = { floor: null, facade_direction: null, monthly_dues: null };
  const p1 = repo.createProperty(db, { ...base, title: 'Akbük 2+1 apartment near the bay', property_type: 'Apartment', build_status: 'Resale',
    price_try: 3270000, rooms: '2+1', net_area_sqm: 85, gross_area_sqm: 95, floor: '1', facade_direction: 'South', monthly_dues: 750,
    seller_id: s1, neighborhood_id: nb['Akbük'] }, consultant);
  repo.createProperty(db, { ...base, title: 'Mavişehir 2+1 new build with pool', property_type: 'Apartment', build_status: 'New',
    price_try: 2970000, rooms: '2+1', net_area_sqm: 92, gross_area_sqm: 105, floor: '2', facade_direction: 'South-West', monthly_dues: 1200,
    seller_id: s3, neighborhood_id: nb['Mavişehir'] }, consultant);
  const p3 = repo.createProperty(db, { ...base, title: 'Yeşiltepe 3+1 villa with sea view', property_type: 'Villa', build_status: 'Resale',
    price_try: 5250000, rooms: '3+1', net_area_sqm: 140, gross_area_sqm: 165, floor: 'Ground + 1', facade_direction: 'West',
    seller_id: s2, neighborhood_id: nb['Yeşiltepe'] }, manager);
  repo.changeProperty(db, p1.id, { price_try: 3150000, status: 'Draft', change_reason: 'Seller lowered the price after valuation' }, consultant);
  repo.changeProperty(db, p3.id, { price_try: 5250000, status: 'Paused', change_reason: 'Seller abroad until March; listing on hold' }, manager);

  // Sprint 2: EİDS authorizations (synthetic numbers) and published listings for the buyer site.
  const plusDays = (n) => auth.today(new Date(Date.now() + n * 86400000));
  const p2 = db.prepare("SELECT id FROM property WHERE title LIKE 'Mavişehir%'").get().id;
  const extra = [
    ['Altınkum 1+1 apartment 300 m from the beach', 'Apartment', 'Resale', 2150000, '1+1', 55, 62, 'Altınkum', s1],
    ['Efeler 3+1 family apartment near schools', 'Apartment', 'Resale', 3650000, '3+1', 120, 135, 'Efeler', s3],
    ['Akbük 2+1 garden flat in a pool complex', 'Apartment', 'New', 3480000, '2+1', 90, 100, 'Akbük', s3],
    ['Çamlık 4+1 detached villa with garden', 'Villa', 'Resale', 7400000, '4+1', 190, 220, 'Çamlık', s2],
  ].map(([title, property_type, build_status, price_try, rooms, net, gross, n, seller]) => repo.createProperty(db, { ...base, title,
    property_type, build_status, price_try, rooms, net_area_sqm: net, gross_area_sqm: gross, seller_id: seller, neighborhood_id: nb[n] }, consultant).id);
  // Sprint 3 (US16a): distance to the sea and extras of the demo listings.
  const setExtras = db.prepare('UPDATE property SET sea_distance_m = ?, has_pool = ?, has_garden = ? WHERE id = ?');
  [[p1.id, 400, 0, 0], [p2, 350, 1, 0], [p3.id, 2500, 1, 1], [extra[0], 300, 0, 0], [extra[1], 1200, 0, 0],
    [extra[2], 600, 1, 1], [extra[3], 1800, 1, 1]].forEach(([id, sea, pool, garden]) => setExtras.run(sea, pool, garden, id));
  const toPublish = [p1.id, p2, ...extra.slice(0, 3)];
  toPublish.forEach((id, i) => {
    auth.recordAuthorization(db, id, { immovable_no: `DEMO-TN-${1000 + id}`, eids_verification_code: `DEMO-EIDS-${2000 + id}`,
      authorization_type: i % 2 ? 'NonExclusive' : 'Exclusive', start_date: plusDays(-20), end_date: plusDays(i === 4 ? 10 : 160) }, consultant);
    auth.publishProperty(db, id, consultant);
  });

  if (managerPw.length || consultantPw.length) {
    log('First start: demo accounts created. Note these passwords now, they are not shown again:');
    if (managerPw.length) log(`  Manager     manager@vision.test     ${managerPw[0]}`);
    if (consultantPw.length) log(`  Consultant  consultant@vision.test  ${consultantPw[0]}`);
  }
}

module.exports = { seed, NEIGHBORHOODS };
