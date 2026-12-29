// Sprint 2 – US14: buyer pages in Turkish, English and German.
// The choice comes from ?lang=, is remembered in a cookie for a year and falls back to the browser language.
const fs = require('node:fs');
const path = require('node:path');

const LANGS = ['tr', 'en', 'de'];
const DEFAULT_LANG = 'en';
const COOKIE = 'vision.lang';
const MESSAGES = Object.fromEntries(LANGS.map((l) =>
  [l, JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'locales', `${l}.json`), 'utf8'))]));

function readCookie(req, name) {
  const part = String(req.headers.cookie || '').split(';').map((s) => s.trim()).find((s) => s.startsWith(`${name}=`));
  return part ? decodeURIComponent(part.slice(name.length + 1)) : null;
}

function fromAcceptLanguage(header) {
  for (const item of String(header || '').split(',')) {
    const code = item.trim().slice(0, 2).toLowerCase();
    if (LANGS.includes(code)) return code;
  }
  return null;
}

function translator(lang) {
  const dict = MESSAGES[lang] || MESSAGES[DEFAULT_LANG];
  return (key, vars = {}) => {
    const text = dict[key] ?? MESSAGES[DEFAULT_LANG][key] ?? key;
    return text.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  };
}

// Express middleware for buyer pages: sets res.locals.lang, res.locals.t and the language links.
function languageMiddleware(req, res, next) {
  const asked = String(req.query.lang || '').toLowerCase();
  let lang = LANGS.includes(asked) ? asked : null;
  if (lang) res.cookie(COOKIE, lang, { maxAge: 365 * 864e5, sameSite: 'lax', httpOnly: true });
  lang = lang || (LANGS.includes(readCookie(req, COOKIE)) ? readCookie(req, COOKIE) : null)
    || fromAcceptLanguage(req.headers['accept-language']) || DEFAULT_LANG;
  res.locals.lang = lang;
  res.locals.t = translator(lang);
  res.locals.langLink = (l) => {
    const q = new URLSearchParams(req.query);
    q.set('lang', l);
    return `${req.path}?${q}`;
  };
  res.locals.LANGS = LANGS;
  next();
}

module.exports = { LANGS, DEFAULT_LANG, MESSAGES, translator, languageMiddleware, fromAcceptLanguage };
