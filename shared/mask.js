// Contact-detail masking shared by server (and importable by web).
// Hides phone numbers (any obfuscation we can reasonably normalise), UPI ids / emails and chat-app links.
// maskSensitive(text) -> { text, masked, kinds }

const DIGIT_ZEROS = [0x30, 0x660, 0x6f0, 0x7c0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66, 0xe50, 0xed0, 0xf20, 0x1040, 0x17e0, 0x1810, 0xff10];
function digitOf(ch) {
  const cp = ch.codePointAt(0);
  for (const z of DIGIT_ZEROS) if (cp >= z && cp <= z + 9) return cp - z;
  if (cp < 0x80) return -1;
  const n = ch.normalize('NFKC'); // circled / superscript / math digits
  return n.length === 1 && n >= '0' && n <= '9' ? Number(n) : -1;
}

const W = (d, list) => list.forEach((w) => { WORDS[w] = d; });
const WORDS = {};
W(0, ['zero', 'shunya', 'sunya', 'sifar', 'शून्य', 'शुन्य', 'सिफर']);
W(1, ['one', 'ek', 'एक']);
W(2, ['two', 'do', 'doh', 'दो']);
W(3, ['three', 'teen', 'tin', 'तीन']);
W(4, ['four', 'char', 'chaar', 'chaar', 'चार']);
W(5, ['five', 'paanch', 'panch', 'paach', 'pach', 'pãch', 'पांच', 'पाँच', 'पाच']);
W(6, ['six', 'chhe', 'chhah', 'chah', 'che', 'cheh', 'chhey', 'छह', 'छः', 'छे', 'छ']);
W(7, ['seven', 'saat', 'sat', 'saath', 'सात']);
W(8, ['eight', 'aath', 'ath', 'aat', 'आठ']);
W(9, ['nine', 'nau', 'nao', 'nav', 'नौ', 'नव']);
const MULT = { double: 2, dabal: 2, dubal: 2, triple: 3, tipal: 3, 'डबल': 2, 'ट्रिपल': 3 };

const SEP = new Set([',', '/', ':', ';', '\\', '=', '\u00d7', '\u00ad', ' ', '\t', '\n', '\r', '_', '-', '.', '\u00b7', '\u2022', '|', '(', ')', '+', '*', '~', '\u2013', '\u2014', '\u00a0', '\u200b', '\u200c', '\u200d', '\ufe0f', '\u20e3', '\u2009', '\u202f', '\u2060']);
const SOFT = new Set([',', '/', ':', ';', '\\', '=', '\u00d7']); // separators that also appear in normal prose: need a full 10 digits
const LETTER = /[\p{L}\p{M}]/u;

function scan(text) {
  const items = [];
  let i = 0;
  while (i < text.length) {
    const cp = text.codePointAt(i), ch = String.fromCodePoint(cp), len = ch.length;
    const dv = digitOf(ch);
    if (dv >= 0) {
      let e = i + len;
      while (e < text.length && (text[e] === '\ufe0f' || text[e] === '\u20e3')) e++; // keycap emoji
      items.push({ t: 'd', v: dv, s: i, e, n: 1 });
      i = e; continue;
    }
    if (LETTER.test(ch)) {
      let e = i + len;
      while (e < text.length) { const c2 = String.fromCodePoint(text.codePointAt(e)); if (!LETTER.test(c2)) break; e += c2.length; }
      const w = text.slice(i, e).normalize('NFKC').toLowerCase();
      if (w === 'x') items.push({ t: 's', s: i, e, ch: 'x', soft: true }); // "98x76x54..." split-digit trick
      else if (w in WORDS) items.push({ t: 'd', v: WORDS[w], s: i, e, n: 1, word: true });
      else if (w in MULT) items.push({ t: 'm', n: MULT[w], s: i, e });
      else items.push({ t: 'x', s: i, e });
      i = e; continue;
    }
    if (SEP.has(ch)) { items.push({ t: 's', s: i, e: i + len, ch, soft: SOFT.has(ch) }); i += len; continue; }
    items.push({ t: 'x', s: i, e: i + len, ch });
    i += len;
  }
  return items;
}

const DATE_LIKE = /^(\d{1,2}[\s./-]\d{1,2}[\s./-]\d{2,4}|\d{4}[\s./-]\d{1,2}[\s./-]\d{1,2})$/;
const TIME_RANGE = /^\d{1,2}:\d{2}(?:\s{0,3}(?:-|\u2013|\u2014|to)\s{0,3}\d{1,2}:\d{2})+$/;
const CURRENCY_BEFORE = /(?:₹|rs\.?|inr|\$|usd|€|£)\s*$/i;

function phoneSpans(text) {
  const items = scan(text), spans = [];
  let run = null, mult = 1, multStart = -1;
  const close = () => {
    if (run && run.count >= (run.soft ? 10 : 8)) {
      const raw = text.slice(run.s, run.e);
      const pureNum = !run.hasWord && /^[\d\s./:-]+$/.test(raw);
      const isDate = pureNum && (DATE_LIKE.test(raw.trim()) || TIME_RANGE.test(raw.trim()));
      const isPrice = run.count < 10 && CURRENCY_BEFORE.test(text.slice(Math.max(0, run.s - 6), run.s));
      if (!isDate && !isPrice) spans.push([run.s, run.e]);
    }
    run = null; mult = 1; multStart = -1;
  };
  for (const it of items) {
    if (it.t === 'd') {
      if (!run) run = { s: multStart >= 0 ? multStart : it.s, e: it.e, count: 0, hasWord: false };
      run.count += mult; run.e = it.e; if (it.word) run.hasWord = true;
      mult = 1; multStart = -1;
    } else if (it.t === 'm') {
      if (!run) { run = { s: it.s, e: it.e, count: 0, hasWord: true }; }
      mult = it.n; run.hasWord = true;
    } else if (it.t === 's') { if (run && it.soft) run.soft = true; /* separators neither extend nor break */ }
    else close();
  }
  close();
  return spans;
}

const BANKS = '(?:ybl|ibl|axl|oksbi|okhdfcbank|okicici|okaxis|sbi|hdfcbank|icici|axisbank|paytm|apl|upi|fbl|ikwik|pingpay|yesbank|barodampay|postbank|airtel|jio|freecharge|waicici|wahdfcbank|waaxis|wasbi|rbl|kotak|pnb|idfcbank|cnrb|aubank|equitas|unionbank|ezetap|axisb|abfspay|yapl|ptyes|ptsbi|pthdfc|ptaxis)';
// Hosts people use to move a conversation off-platform. Dots/slashes may be spaced out ("t . me /") or spelled "(dot)".
const DOT = '\\s{0,3}(?:[.\\u3002]|\\(dot\\)|\\[dot\\])\\s{0,3}';
const SLASH = '\\s{0,3}\\/\\s{0,3}';
const hostRe = (h) => h.split('.').join(DOT).split('/').join(SLASH);
const LINK_HOSTS = ['wa.me', 'wa.link', 't.me', 'telegram.me', 'telegram.dog', 'chat.whatsapp.com', 'api.whatsapp.com', 'whatsapp.com/channel', 'whatsapp.com/send', 'signal.me', 'signal.group',
  'discord.gg', 'discord.com/invite', 'discordapp.com/invite', 'bit.ly', 't.co', 'tinyurl.com', 'rb.gy', 'cutt.ly', 'is.gd', 'ow.ly', 'shorturl.at', 'lnkd.in', 'linktr.ee', 'ig.me',
  'instagram.com', 'snapchat.com', 'fb.me', 'm.me', 'facebook.com', 'messenger.com', 'join.skype.com'];
const RE_LINK = new RegExp(`(?<![\\p{L}\\p{N}.-])(?:https?:\\/\\/)?(?:www\\s{0,3}\\.\\s{0,3})?(?:${LINK_HOSTS.map(hostRe).join('|')})(?:${SLASH}[^\\s<>"']{0,300})?(?![\\p{L}\\p{N}])`, 'giu');
const RE_UPI_LINK = /\bupi:\/\/[^\s<>"']{1,300}/gi;
const RE_EMAIL_UPI = /[\p{L}\p{N}._+-]{1,64}@[\p{L}][\p{L}\p{N}.-]{0,255}/gu;
const RE_SPOKEN_UPI = new RegExp(`[\\p{L}\\p{N}._-]{1,64}\\s{0,3}(?:\\(at\\)|\\[at\\]|\\bat\\b|@)\\s{0,3}${BANKS}\\b`, 'giu');
const RE_SPACED_UPI = new RegExp(`[\\p{L}\\p{N}._-]{1,64}\\s{1,3}@\\s{0,3}${BANKS}\\b`, 'giu');
// "instagram: foo", "ig - @foo", "snap id foo", "discord: foo#1234"
const RE_SOCIAL = /(?<![\p{L}\p{N}])(?:insta(?:gram)?|ig|snap(?:chat)?|telegram|tg|discord|twitter|fb|facebook)\s{0,3}(?:id|handle|username|user)?\s{0,3}(?:[:=]\s{0,3}@?|[-\u2013\u2014]\s{0,3}@)[A-Za-z0-9_.]{2,30}(?:#\d{3,4})?/giu;
const RE_HANDLE = /(?<![\p{L}\p{N}_@.])@[A-Za-z_][A-Za-z0-9_.]{2,29}(?![\p{L}\p{N}_])/gu;

const isPict = (c) => !!c && /\p{Extended_Pictographic}/u.test(c);
/** Remove invisible format chars (zero-width, soft hyphen, bidi marks) used to split a number or link; keep the joiner inside emoji sequences. */
function stripInvisible(t) {
  if (!/\p{Cf}/u.test(t)) return t;
  return t.replace(/\p{Cf}/gu, (m, off, str) => {
    if (m !== '\u200d') return '';
    const nx = str.codePointAt(off + 1);
    return nx !== undefined && isPict(String.fromCodePoint(nx)) ? m : '';
  });
}
function normaliseLook(t) {
  // full-width ASCII and mathematical alphanumerics ("ｗａ．ｍｅ", "𝗪𝗔") -> plain
  t = t.replace(/[\uFF01-\uFF5E]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/[\u3002\uFF61\uFE52]/g, '.').replace(/[\uFE6B]/g, '@');
  return t.replace(/[\u{1D400}-\u{1D7FF}]/gu, (c) => c.normalize('NFKC'));
}

/** maskSensitive(text, {allowPhone}) -> {text, masked, kinds}. allowPhone: staff-only contact fields keep phone numbers but still lose links/UPI/handles. */
export function maskSensitive(input, { allowPhone = false } = {}) {
  const kinds = new Set();
  let out = normaliseLook(stripInvisible(String(input ?? '')));
  const sub = (re, repl, kind) => { out = out.replace(re, () => { kinds.add(kind); return repl; }); };
  sub(RE_UPI_LINK, '[UPI/email hidden]', 'upi');
  sub(RE_LINK, '[link hidden]', 'link');
  sub(RE_EMAIL_UPI, '[UPI/email hidden]', 'upi');
  sub(RE_SPOKEN_UPI, '[UPI/email hidden]', 'upi');
  sub(RE_SPACED_UPI, '[UPI/email hidden]', 'upi');
  sub(RE_SOCIAL, '[handle hidden]', 'handle');
  sub(RE_HANDLE, '[handle hidden]', 'handle');
  if (!allowPhone) {
    const spans = phoneSpans(out);
    if (spans.length) {
      kinds.add('phone');
      for (const [s, e] of spans.reverse()) out = out.slice(0, s) + '[number hidden]' + out.slice(e);
    }
  }
  return { text: out, masked: kinds.size > 0, kinds: [...kinds] };
}

const URL_RE = /(?:https?:\/\/|www\s?\.)[^\s<>"']{0,300}|(?<![\p{L}\p{N}@.-])[\p{L}\p{N}-]{1,63}(?:\s?\.\s?[\p{L}\p{N}-]{1,63}){0,3}\s?\.\s?(?:com|in|me|io|ly|co|app|org|net|link|xyz|gg|page|site|info|biz|dev|store|online|ai)\b(?:\/[^\s<>"']{0,300})?/giu;
/** Remove URLs / bare domains from short display text (titles, notification variables). */
export function stripUrls(input) {
  return String(input ?? '').replace(URL_RE, '').replace(/\s{2,}/g, ' ').trim();
}

export const looksSensitive = (t) => maskSensitive(t).masked;
export default maskSensitive;
