// Sprint 3 – US17: personal data is replaced with placeholders before any text leaves the system.
// KVKK: names, phone numbers and e-mail addresses are never sent to the language service or written to its log.

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// International or Turkish phone numbers: 7–15 digits with optional +, spaces, dashes, dots or brackets.
const PHONE = /(?:\+|00)?\d[\d\s().-]{5,}\d/g;
// "My name is …" in the three site languages; the name is the next one to three capitalised words.
const NAME_INTRO = /\b(my name is|i am|i'm|this is|benim adım|adım|ben|ich heiße|ich bin|mein name ist)\s+((?:[A-ZÇĞİÖŞÜÄß][\p{L}'-]+)(?:\s+[A-ZÇĞİÖŞÜÄ][\p{L}'-]+){0,2})/giu;

function countDigits(s) { return (s.match(/\d/g) || []).length; }

function maskPersonalData(text) {
  const found = { email: 0, phone: 0, name: 0 };
  let out = String(text ?? '');
  out = out.replace(EMAIL, () => { found.email += 1; return '[EMAIL]'; });
  out = out.replace(PHONE, (m) => {
    const digits = countDigits(m);
    // Prices such as "110.000" or "4 500 000" are not phone numbers: they have at most 9 digits
    // and no leading + or 0. A phone number has 10–15 digits or starts with + / 0.
    const looksLikePhone = (digits >= 10 && digits <= 15) || (/^(\+|00|0)/.test(m.trim()) && digits >= 7 && digits <= 15);
    if (!looksLikePhone) return m;
    found.phone += 1;
    return '[PHONE]';
  });
  out = out.replace(NAME_INTRO, (m, intro, name) => {
    // "I am looking …", "ben emekliyim": a lower-case word after the intro is not a name.
    if (!/^[A-ZÇĞİÖŞÜÄ]/u.test(name)) return m;
    found.name += 1;
    return `${intro} [NAME]`;
  });
  return { masked: out, found };
}

const containsPersonalData = (text) => {
  const { found } = maskPersonalData(text);
  return found.email + found.phone + found.name > 0;
};

module.exports = { maskPersonalData, containsPersonalData };
