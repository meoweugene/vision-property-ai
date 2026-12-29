// Vision Property AI – office panel and buyer site (Sprint 1 + Sprint 2 increment).
const path = require('node:path');
const express = require('express');
const session = require('express-session');
const repo = require('./repository');
const v = require('./validation');
const auth = require('./authorization');
const search = require('./search');
const { languageMiddleware } = require('./i18n');

function createApp(db, { sessionSecret = process.env.SESSION_SECRET || 'dev-only-secret-change-me' } = {}) {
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
  app.get('/listings/:ref', (req, res) => {
    const p = search.getPublicListing(db, req.params.ref);
    if (!p) return res.status(404).render('site/missing', { title: res.locals.t('listing.notfound') });
    res.render('site/listing', { title: p.title, p });
  });

  app.use(requireLogin);

  // ---------- dashboard ----------
  app.get('/', (req, res) => {
    res.render('dashboard', { title: 'Dashboard', counts: repo.counts(db), properties: repo.listProperties(db).slice(-5).reverse() });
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
    repo.createSeller(db, value);
    flash(req, `Seller ${value.full_name} saved.`);
    res.redirect('/sellers');
  });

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
