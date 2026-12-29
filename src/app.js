// Vision Property AI – office panel and buyer site (Sprint 1 + Sprint 2 increment).
const path = require('node:path');
const express = require('express');
const session = require('express-session');
const repo = require('./repository');
const v = require('./validation');
const auth = require('./authorization');
const search = require('./search');
const { languageMiddleware } = require('./i18n');
const viewings = require('./viewings');
const consent = require('./consent');
const ai = require('./ai');
const matching = require('./matching');
const criteriaLib = require('./criteria');

function createApp(db, { sessionSecret = process.env.SESSION_SECRET || 'dev-only-secret-change-me', aiProvider } = {}) {
  // US15: a language-model provider when AI_API_KEY is set, otherwise the rule-based parser. Tests pass a test double.
  const provider = aiProvider !== undefined ? aiProvider : ai.providerFromEnv();
  const app = express();
  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, '..', 'views'));
  app.use(express.urlencoded({ extended: false }));
  app.use('/static', express.static(path.join(__dirname, '..', 'public')));
  app.use(session({
    name: 'vision.sid', secret: sessionSecret, resave: false, saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'lax', maxAge: 8 * 60 * 60 * 1000 },
  }));
  app.use((req, res, next) => {
    res.locals.user = req.session.user || null;
    res.locals.path = req.path;
    res.locals.flash = req.session.flash || null;
    delete req.session.flash;
    next();
  });

  const flash = (req, msg) => { req.session.flash = msg; };

  // US01: every staff page needs login.
  function requireLogin(req, res, next) {
    if (!req.session.user) return res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
    next();
  }
  // US02: manager-only pages.
  const requireRole = (role) => (req, res, next) => {
    if (req.session.user.role !== role)
      return res.status(403).render('denied', { title: 'Access denied' });
    next();
  };

  // ---------- US01 login / logout ----------
  app.get('/login', (req, res) => {
    if (req.session.user) return res.redirect('/');
    res.render('login', { title: 'Log in', error: null, email: '', next: req.query.next || '/' });
  });

  app.post('/login', (req, res) => {
    const user = repo.authenticate(db, req.body.email, req.body.password);
    const next = typeof req.body.next === 'string' && req.body.next.startsWith('/') && !req.body.next.startsWith('//')
      ? req.body.next : '/';
    if (!user) {
      return res.status(401).render('login', { title: 'Log in', error: 'Wrong email or password.', email: req.body.email || '', next });
    }
    req.session.regenerate((err) => {
      if (err) return res.status(500).send('Session error');
      req.session.user = user;
      res.redirect(next);
    });
  });

  app.post('/logout', (req, res) => {
    req.session.destroy(() => {
      res.clearCookie('vision.sid');
      res.redirect('/login');
    });
  });

  // ---------- buyer site (no login): US13 search, US14 TR/DE/EN ----------
  app.use('/listings', languageMiddleware);
  app.get('/listings', (req, res) => {
    const filters = search.parseFilters(req.query);
    res.render('site/listings', { title: res.locals.t('nav.listings'), filters, results: search.searchListings(db, filters),
      neighborhoods: repo.listNeighborhoods(db), types: v.PROPERTY_TYPES, builds: v.BUILD_STATUSES, rooms: search.ROOMS });
  });
  const listingPage = (req, res, p, status = 200, extra = {}) => res.status(status).render('site/listing', {
    title: p.title, p, types: viewings.VIEWING_TYPES, form: { preferred_language: res.locals.lang.toUpperCase() },
    errors: {}, sent: req.query.sent === '1', ...extra });
  app.get('/listings/:ref', (req, res) => {
    const p = search.getPublicListing(db, req.params.ref);
    if (!p) return res.status(404).render('site/missing', { title: res.locals.t('listing.notfound') });
    listingPage(req, res, p);
  });

  // ---------- US15 / US16a / US17 natural-language search with top-3 matches ----------
  app.use('/match', languageMiddleware);
  const matchPage = (req, res, profile, status = 200) => {
    const criteria = profile ? criteriaLib.normalizeCriteria(profile, { neighborhoods: repo.listNeighborhoods(db) }) : null;
    res.status(status).render('site/match', { title: res.locals.t('match.title'), q: profile ? profile.masked_text : '', profile, criteria,
      matches: criteria ? matching.topMatches(db, criteria) : [], neighborhoods: repo.listNeighborhoods(db), types: v.PROPERTY_TYPES,
      rooms: search.ROOMS, purposes: criteriaLib.PURPOSES, urgencies: criteriaLib.URGENCIES, currencies: criteriaLib.CURRENCIES,
      empty: status === 422 });
  };
  // DF-03: the sentence may hold personal data, so it is sent with POST (never in the URL) and only the masked text is shown again.
  app.get('/match', (req, res) => matchPage(req, res, req.session.profileId ? ai.getSearchProfile(db, req.session.profileId) : null));
  app.post('/match/search', async (req, res, next) => {
    try {
      const q = String(req.body.q || '').trim();
      if (!q || q.length > 600) return matchPage(req, res, null, 422);
      const extracted = await ai.extractCriteria(db, q, res.locals.lang, { provider, neighborhoods: repo.listNeighborhoods(db) });
      const id = ai.saveSearchProfile(db, extracted, res.locals.lang);
      req.session.profileId = id;
      matchPage(req, res, ai.getSearchProfile(db, id));
    } catch (err) { next(err); }
  });
  // The buyer corrects the extracted criteria (US15 acceptance criterion).
  app.post('/match', (req, res) => {
    const criteria = criteriaLib.normalizeCriteria(req.body, { neighborhoods: repo.listNeighborhoods(db) });
    const previous = req.session.profileId ? ai.getSearchProfile(db, req.session.profileId) : null;
    const id = ai.saveSearchProfile(db, { criteria, masked: previous ? previous.masked_text : '(corrected)', source: 'Corrected' }, res.locals.lang);
    req.session.profileId = id;
    matchPage(req, res, ai.getSearchProfile(db, id));
  });

  // ---------- US22 viewing request (+ US29 consent records) ----------
  app.post('/listings/:ref/viewings', (req, res) => {
    const p = search.getPublicListing(db, req.params.ref);
    if (!p) return res.status(404).render('site/missing', { title: res.locals.t('listing.notfound') });
    const { value, errors } = viewings.validateViewingRequest(req.body);
    if (Object.keys(errors).length) return listingPage(req, res, p, 422, { form: req.body, errors });
    viewings.requestViewing(db, p.reference_code, { ...value, search_profile_id: req.session.profileId || null });
    res.redirect(`/listings/${p.reference_code}?sent=1#viewing`);
  });

  app.use(requireLogin);

  // ---------- dashboard ----------
  app.get('/', (req, res) => {
    res.render('dashboard', { title: 'Dashboard', counts: repo.counts(db), properties: repo.listProperties(db).slice(-5).reverse(),
      endingSoon: auth.endingSoon(db), pendingViewings: viewings.listAppointments(db).filter((a) => a.status === 'Pending').length });
  });

  // ---------- US02 staff (manager only) ----------
  app.get('/staff', requireRole('Manager'), (req, res) => {
    res.render('staff', { title: 'Staff', staff: repo.listConsultants(db), errors: {}, form: {} });
  });
  app.post('/staff', requireRole('Manager'), (req, res) => {
    const form = { full_name: (req.body.full_name || '').trim(), email: (req.body.email || '').trim(), role: req.body.role,
      spoken_languages: (req.body.spoken_languages || '').trim(), password: req.body.password || '' };
    const errors = {};
    if (!form.full_name) errors.full_name = 'Full name is required.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) errors.email = 'Enter a valid email.';
    if (!['Consultant', 'Manager'].includes(form.role)) errors.role = 'Choose a role.';
    if (form.password.length < 10) errors.password = 'Password must have at least 10 characters.';
    if (!errors.email && db.prepare('SELECT 1 FROM consultant WHERE email = ?').get(form.email.toLowerCase()))
      errors.email = 'This email is already used.';
    if (Object.keys(errors).length)
      return res.status(422).render('staff', { title: 'Staff', staff: repo.listConsultants(db), errors, form: { ...form, password: '' } });
    repo.createConsultant(db, form);
    flash(req, `${form.full_name} was added as ${form.role}.`);
    res.redirect('/staff');
  });

  // ---------- US03 sellers ----------
  app.get('/sellers', (req, res) => res.render('sellers', { title: 'Sellers', sellers: repo.listSellers(db) }));
  app.get('/sellers/new', (req, res) => res.render('seller_form', { title: 'New seller', form: {}, errors: {} }));
  app.post('/sellers', (req, res) => {
    const { value, errors } = v.validateSeller(req.body);
    if (Object.keys(errors).length) return res.status(422).render('seller_form', { title: 'New seller', form: req.body, errors });
    const sellerId = repo.createSeller(db, value);
    // US29: consent checkboxes of the seller form become consent records.
    const source = `Office seller form (${req.session.user.full_name})`;
    if (req.body.kvkk === 'yes')
      consent.recordConsent(db, { subject_type: 'Seller', subject_id: sellerId, consent_type: 'KVKK', channel: 'Web', granted: true, source });
    if (req.body.iys_whatsapp === 'yes')
      consent.recordConsent(db, { subject_type: 'Seller', subject_id: sellerId, consent_type: 'IYS', channel: 'WhatsApp', granted: true, source });
    flash(req, `Seller ${value.full_name} saved.`);
    res.redirect('/sellers');
  });

  // ---------- US29 seller consents and messaging ----------
  const sellerPage = (req, res, seller, status = 200, errors = {}, form = {}) => res.status(status).render('seller', {
    title: seller.full_name, s: seller, summary: consent.consentSummary(db, 'Seller', seller.id),
    history: consent.listConsents(db, 'Seller', seller.id), messages: consent.listMessages(db, 'Seller', seller.id),
    consentTypes: consent.CONSENT_TYPES, channels: consent.CHANNELS, messageChannels: consent.MESSAGE_CHANNELS, errors, form });
  function loadSeller(req, res, next) {
    const seller = repo.getSeller(db, Number(req.params.id));
    if (!seller) return res.status(404).render('not_found', { title: 'Not found' });
    req.seller = seller;
    next();
  }
  app.get('/sellers/:id', loadSeller, (req, res) => sellerPage(req, res, req.seller));
  app.post('/sellers/:id/consents', loadSeller, (req, res) => {
    const { consent_type, channel, granted } = req.body;
    if (!consent.CONSENT_TYPES.includes(consent_type) || !consent.CHANNELS.includes(channel) || !['1', '0'].includes(granted))
      return sellerPage(req, res, req.seller, 422, { consent: 'Choose the consent type, the channel and given or withdrawn.' });
    consent.recordConsent(db, { subject_type: 'Seller', subject_id: req.seller.id, consent_type, channel, granted: granted === '1',
      source: `Office (${req.session.user.full_name})` });
    flash(req, `${consent_type} ${channel}: ${granted === '1' ? 'consent recorded' : 'withdrawal recorded'}.`);
    res.redirect(`/sellers/${req.seller.id}`);
  });
  app.post('/sellers/:id/messages', loadSeller, (req, res) => {
    try {
      const r = consent.sendMessage(db, { subject_type: 'Seller', subject_id: req.seller.id, channel: req.body.channel, body: req.body.body },
        req.session.user.id);
      if (!r.allowed)
        return sellerPage(req, res, req.seller, 403, { message: `Blocked: no İYS consent for ${req.body.channel}. The attempt was logged.` }, req.body);
      flash(req, `Message queued for ${req.body.channel}.`);
      res.redirect(`/sellers/${req.seller.id}`);
    } catch (err) {
      if (!err.field) throw err;
      sellerPage(req, res, req.seller, 422, { message: err.message }, req.body);
    }
  });

  // ---------- US22 viewing requests (office list; confirming is US23, Sprint 3) ----------
  app.get('/viewings', (req, res) => res.render('viewings', { title: 'Viewing requests', list: viewings.listAppointments(db) }));

  // ---------- US23 confirm / reschedule a viewing, buyer summary ----------
  const viewingPage = (req, res, a, status = 200, error = null, form = {}) =>
    res.status(status).render('viewing', { title: `Viewing #${a.id}`, a, error, form });
  function loadViewing(req, res, next) {
    const a = viewings.getAppointment(db, Number(req.params.id));
    if (!a) return res.status(404).render('not_found', { title: 'Not found' });
    req.viewing = a;
    next();
  }
  app.get('/viewings/:id', loadViewing, (req, res) => viewingPage(req, res, req.viewing));
  for (const [action, fn, done] of [['confirm', viewings.confirmViewing, 'confirmed'], ['reschedule', viewings.rescheduleViewing, 'rescheduled']]) {
    app.post(`/viewings/:id/${action}`, loadViewing, (req, res) => {
      try {
        fn(db, req.viewing.id, req.session.user, req.body.scheduled_at);
        flash(req, `Viewing #${req.viewing.id} ${done} for ${String(req.body.scheduled_at).replace('T', ' ')}.`);
        res.redirect(`/viewings/${req.viewing.id}`);
      } catch (err) {
        if (!err.code) throw err;
        const status = { FORBIDDEN: 403, CLASH: 409, BAD_STATUS: 409, BAD_TIME: 422 }[err.code] || 400;
        viewingPage(req, res, req.viewing, status, err.message, req.body);
      }
    });
  }

  // ---------- US04 neighborhoods ----------
  app.get('/neighborhoods', (req, res) =>
    res.render('neighborhoods', { title: 'Neighborhoods', neighborhoods: repo.listNeighborhoods(db), form: {}, errors: {} }));
  app.post('/neighborhoods', (req, res) => {
    const { value, errors } = v.validateNeighborhood(req.body);
    if (!Object.keys(errors).length) {
      try {
        repo.createNeighborhood(db, value);
        flash(req, `Neighborhood ${value.name} saved.`);
        return res.redirect('/neighborhoods');
      } catch (err) {
        if (!err.field) throw err;
        errors[err.field] = err.message;
      }
    }
    res.status(422).render('neighborhoods', { title: 'Neighborhoods', neighborhoods: repo.listNeighborhoods(db), form: req.body, errors });
  });

  // ---------- US05 properties ----------
  const propertyFormData = () => ({ sellers: repo.listSellers(db), neighborhoods: repo.listNeighborhoods(db),
    types: v.PROPERTY_TYPES, buildStatuses: v.BUILD_STATUSES });

  app.get('/properties', (req, res) => res.render('properties', { title: 'Properties', properties: repo.listProperties(db) }));
  app.get('/properties/new', (req, res) =>
    res.render('property_form', { title: 'Register property', form: { seller_id: req.query.seller_id }, errors: {}, ...propertyFormData() }));
  app.post('/properties', (req, res) => {
    const { value, errors } = v.validateProperty(req.body);
    if (!Object.keys(errors).length) {
      try {
        const created = repo.createProperty(db, value, req.session.user.id);
        flash(req, `Property ${created.reference_code} registered as Draft.`);
        return res.redirect(`/properties/${created.id}`);
      } catch (err) {
        if (!err.field) throw err;
        errors[err.field] = err.message;
      }
    }
    res.status(422).render('property_form', { title: 'Register property', form: req.body, errors, ...propertyFormData() });
  });

  function loadProperty(req, res, next) {
    const property = repo.getProperty(db, Number(req.params.id));
    if (!property) return res.status(404).render('not_found', { title: 'Not found' });
    req.property = property;
    next();
  }

  // ---------- US08 version history ----------
  const detail = (req, res, status = 200, errors = {}, form = null, authForm = {}, publishError = null) => res.status(status).render('property', {
    title: req.property.reference_code, p: req.property, versions: repo.listVersions(db, req.property.id),
    errors, form: form || { price_try: req.property.price_try, status: req.property.status }, statuses: v.MANUAL_STATUSES,
    authorizations: auth.listAuthorizations(db, req.property.id), activeAuth: auth.activeAuthorization(db, req.property.id),
    authForm, authTypes: auth.AUTH_TYPES, publishError,
  });

  app.get('/properties/:id', loadProperty, (req, res) => detail(req, res));
  app.post('/properties/:id/change', loadProperty, (req, res) => {
    const { value, errors } = v.validateChange(req.body, req.property);
    if (Object.keys(errors).length) return detail(req, res, 422, errors, req.body);
    const n = repo.changeProperty(db, req.property.id, value, req.session.user.id);
    flash(req, `Saved as version ${n}.`);
    res.redirect(`/properties/${req.property.id}`);
  });

  // ---------- US09 EİDS authorization ----------
  app.post('/properties/:id/authorizations', loadProperty, (req, res) => {
    const { value, errors } = auth.validateAuthorization(req.body);
    if (Object.keys(errors).length) return detail(req, res, 422, errors, null, req.body);
    auth.recordAuthorization(db, req.property.id, value, req.session.user.id);
    flash(req, `EİDS authorization ${value.eids_verification_code} recorded (valid until ${value.end_date}).`);
    res.redirect(`/properties/${req.property.id}`);
  });

  // ---------- US10 publish only with an active authorization ----------
  app.post('/properties/:id/publish', loadProperty, (req, res) => {
    try {
      const n = auth.publishProperty(db, req.property.id, req.session.user.id);
      flash(req, `${req.property.reference_code} is now Published (version ${n}).`);
      res.redirect(`/properties/${req.property.id}`);
    } catch (err) {
      if (!err.code) throw err;
      detail(req, res, 409, {}, null, {}, err.message);
    }
  });

  // No route deletes a property, a version or an authorization (US08, US09).
  app.use((req, res) => res.status(404).render('not_found', { title: 'Not found' }));
  return app;
}

module.exports = { createApp };
