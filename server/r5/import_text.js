// Smart paste import (rule-based demo). Deterministic parser for Indian WhatsApp-style event announcements (English / Hinglish, Indic digits).
// It NEVER guesses price or minimum seats: those come back in `missing` unless the text states them unambiguously. Contacts are masked first.
import { maskSensitive, stripUrls } from '../../shared/mask.js';
import { CITIES } from '../cities.js';
import { getLlmProvider } from './llm_provider.js';
import { defaultCover } from '../events.js';

export const PARSER = 'rule-based-demo';
const ZEROS = [0x660, 0x6f0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66];
export function normalizeDigits(s) {
  let out = '';
  for (const ch of String(s)) {
    const cp = ch.codePointAt(0); let done = false;
    for (const z of ZEROS) if (cp >= z && cp <= z + 9) { out += String(cp - z); done = true; break; }
    if (!done) out += ch;
  }
  return out;
}
const MONTHS = { jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12 };
const MON = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const WD = { sun: 0, mon: 1, tue: 2, tues: 2, wed: 3, thu: 4, thur: 4, thurs: 4, fri: 5, sat: 6, sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6, ravivar: 0, somvar: 1, shanivar: 6 };
const EMOJI = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu;
const CATEGORY_WORDS = {
  trek: /\b(trek|trekking|trail|hike|hiking|sunrise (climb|trek)|summit|camping|waterfall)\b/i, craft: /\b(pottery|clay|craft|crafts|painting|sketch|calligraphy|candle|resin|macrame|weaving)\b/i,
  food: /\b(food|biryani|dosa|chai|crawl|breakfast|brunch|tasting|street food|thali|cafe walk|food walk)\b/i, workshop: /\b(workshop|class|masterclass|learn|session on|bootcamp)\b/i,
  games: /\b(board games?|games? night|quiz|trivia|cards|chess|catan|jigsaw)\b/i, music: /\b(open mic|jam|jamming|music|singing|gig|bhajan|unplugged|karaoke)\b/i,
  sports: /\b(run|running|badminton|cricket|football|futsal|yoga|cycling|cyclothon|swim|volleyball|pickleball|zumba|marathon)\b/i,
};
const PLACES = [
  ...CITIES.flatMap((c) => c.areas.map((a) => ({ name: a.name.split(' / ')[0], city: c.id }))),
  ...[['Nandi Hills', 'blr'], ['Skandagiri', 'blr'], ['Savandurga', 'blr'], ['Anthargange', 'blr'], ['Ramanagara', 'blr'], ['Lalbagh', 'blr'], ['Bannerghatta', 'blr'], ['Hebbal', 'blr'], ['Electronic City', 'blr'], ['Church Street', 'blr'],
    ['Ananthagiri', 'hyd'], ['Vikarabad', 'hyd'], ['Bhongir', 'hyd'], ['Golconda', 'hyd'], ['Charminar', 'hyd'], ['Shamirpet', 'hyd'], ['Hussain Sagar', 'hyd'], ['Necklace Road', 'hyd'], ['Warangal', 'hyd']].map(([name, city]) => ({ name, city })),
];
const CITY_WORDS = [[/\b(bengaluru|bangalore|blr)\b/i, 'blr'], [/\b(hyderabad|hydrabad|hyd)\b/i, 'hyd']];
const DEPOSIT_CTX = /(deposit|advance|token|caution|refundable)/i;

const plainOf = (l) => l.replace(EMOJI, ' ').replace(/[*_~`]/g, '').replace(/\s+/g, ' ').trim();
const to24 = (h, m, ap) => { h = Number(h); m = Number(m || 0); if (ap) { const a = ap.toLowerCase().replace(/\./g, ''); if (a === 'pm' && h < 12) h += 12; if (a === 'am' && h === 12) h = 0; } return h * 60 + m; };
const fmt = (mins) => { const h = Math.floor(mins / 60), m = mins % 60, ap = h >= 12 ? 'PM' : 'AM'; return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${ap}`; };
const pad = (n) => String(n).padStart(2, '0');
const toIso = (y, mo, d, mins) => new Date(`${y}-${pad(mo)}-${pad(d)}T${pad(Math.floor(mins / 60))}:${pad(mins % 60)}:00+05:30`).toISOString();

const TIME_RE = /(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)(?![a-z])/i;
const BAJE_RE = /(\d{1,2})(?:[:.](\d{2}))?\s*baje/i;
const H24_RE = /\b(\d{1,2})[:.]?(\d{2})\s*(?:hrs|hours)\b/i;
function findTime(line) {
  let m = TIME_RE.exec(line); if (m) return { mins: to24(m[1], m[2], m[3]), idx: m.index, len: m[0].length };
  m = H24_RE.exec(line); if (m && Number(m[1]) < 24 && Number(m[2]) < 60) return { mins: to24(m[1], m[2]), idx: m.index, len: m[0].length };
  m = BAJE_RE.exec(line);
  if (m) { let h = Number(m[1]); const ctx = line.toLowerCase(); if (/\b(shaam|sham|raat|dopahar|evening|night|afternoon)\b/.test(ctx) && h < 12) h += 12; return { mins: to24(h, m[2]), idx: m.index, len: m[0].length }; }
  return null;
}
function findRange(line) {
  const m = /(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?\s*(?:-|–|—|to|se)\s*(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)/i.exec(line);
  if (!m) return null;
  const ap2 = m[6], ap1 = m[3] || (Number(m[1]) <= Number(m[4]) || Number(m[1]) === 12 ? ap2 : (/p/i.test(ap2) ? 'am' : 'pm'));
  return { start: to24(m[1], m[2], ap1), end: to24(m[4], m[5], ap2) };
}

function nextOccurrence(nowMs, mo, d, y) {
  const now = new Date(nowMs + 330 * 60000), ny = now.getUTCFullYear();
  if (y) return y;
  const cand = Date.UTC(ny, mo - 1, d, 23, 59) - 330 * 60000;
  return cand < nowMs ? ny + 1 : ny;
}

export function parseAnnouncement(rawText, { nowMs = Date.now() } = {}) {
  const input = normalizeDigits(String(rawText || '').slice(0, 6000));
  const masked = maskSensitive(input);
  const text = stripUrls(masked.text);
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const draft = {}, conf = {}, candidates = {}, warnings = [];
  const set = (k, v, c) => { draft[k] = v; conf[k] = c; };

  // ---- structure: itinerary + carry lists + labelled lines
  const itinerary = [], used = new Set();
  const itinRe = /^(?:(?:[-•*▪▫●○◆◇➤➡✅✔☑▶→>]|\d{1,2}[.)])\s*)?(\d{1,2}(?:[:.]\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?)\s*(?:[-–—:|→]\s*|\s+)(.{3,})$/i;
  lines.forEach((raw, i) => {
    const l = plainOf(raw);
    const m = itinRe.exec(l);
    if (!m) return;
    const tm = findTime(m[1] + (/(a|p)\.?m/i.test(m[1]) ? '' : ' x'));
    const hasAp = /(a|p)\.?m/i.test(m[1]);
    if (!hasAp && !/[:.]\d{2}/.test(m[1])) return; // a bare number is not a time
    if (new RegExp('^(' + MON + ')\\b', 'i').test(m[2])) return; // "28 Dec ..." is a date
    const mins = hasAp ? tm?.mins : to24(m[1].split(/[:.]/)[0], m[1].split(/[:.]/)[1]);
    if (mins == null || mins >= 24 * 60) return;
    itinerary.push({ time: fmt(mins), text: m[2].trim().slice(0, 200), mins }); used.add(i);
  });
  // headed bullet list without times
  lines.forEach((raw, i) => {
    if (!/^(?:[^\p{L}]*)(itinerary|schedule|agenda|plan of the day|flow)\s*:?\s*$/iu.test(plainOf(raw))) return;
    for (let j = i + 1; j < lines.length && lines[j]; j++) {
      if (used.has(j)) continue;
      const t = plainOf(lines[j]).replace(/^[-•*\d.)\s]+/, '');
      if (t.length >= 3 && /^[-•*▪●✅🔸➡\d]/u.test(lines[j].replace(EMOJI, (c) => '•').trim())) { itinerary.push({ time: '', text: t.slice(0, 200) }); used.add(j); } else break;
    }
  });
  const carry = [];
  lines.forEach((raw, i) => {
    const l = plainOf(raw), m = /^(?:please\s+|must\s+|do\s+)?(carry|bring|what to (?:bring|carry)|things to (?:bring|carry)|pack|wear)\b\s*[:\-–]?\s*(.*)$/i.exec(l);
    if (!m) return;
    const first = (m[1].toLowerCase().startsWith('carry') || m[1].toLowerCase() === 'bring' || m[1].toLowerCase() === 'pack') && m[2] && !/^(:|-)/.test(m[2]) ? `${m[2]}` : m[2];
    if (first) carry.push(first.replace(/[.]+$/, ''));
    used.add(i);
    for (let j = i + 1; j < lines.length && lines[j]; j++) { const t = plainOf(lines[j]).replace(/^[-•*\d.)\s]+/, ''); if (!/^(?:[-•*▪●✅✔➡➤🔸🔹]|\d{1,2}[.)]|\p{Extended_Pictographic})/u.test(lines[j]) || /^[a-z ]+:/i.test(t) || used.has(j) || t.length < 2) break; carry.push(t.replace(/[.]+$/, '')); used.add(j); }
  });
  if (itinerary.length) set('itinerary', itinerary.map(({ time, text }) => ({ time, text })), 0.8);
  if (carry.length) set('what_to_bring', carry.join(', ').slice(0, 500), 0.8);

  const body = lines.filter((l, i) => !used.has(i)).map(plainOf).filter(Boolean);
  const flat = body.join('\n');

  // ---- title
  for (const l of body) { const m = /^(?:title|event|plan|name)\s*[:\-–]\s*(.{3,})$/i.exec(l); if (m) { set('title', m[1].slice(0, 120), 0.95); break; } }
  if (!draft.title) {
    const cand = body.find((l) => l.length >= 4 && /\p{L}{3}/u.test(l) && !/^(join|hello|hi|hey|namaste|dear|hi all|hello everyone|guys|friends)\b/i.test(l) && !/^(date|time|venue|location|meeting|price|fee|cost|seats|carry|bring|note|when|where)\b/i.test(l));
    if (cand) set('title', cand.replace(/^[^\p{L}\d]+/u, '').replace(/[!.:]+$/, '').slice(0, 120), 0.65);
  }

  // ---- concise title: first sentence/line, no emojis/hashtags, <= 80 chars; remainder goes to the description
  let titleRest = '';
  if (draft.title) {
    const clean = draft.title.replace(EMOJI, ' ').replace(/#[\p{L}\d_]+/gu, ' ').replace(/\s+/g, ' ').trim();
    const m = /^(.+?[.!?])(\s+.*)?$/.exec(clean);
    let t = m ? m[1].replace(/[.!?]+$/, '') : clean, rest = m && m[2] ? m[2].trim() : '';
    if (t.length > 80) { const cut = t.slice(0, 80), sp = cut.lastIndexOf(' '); t = (sp > 40 ? cut.slice(0, sp) : cut).replace(/[\s,;:\-–]+$/, ''); rest = (clean.slice(t.length)).trim(); }
    titleRest = rest;
    if (t.length >= 3) draft.title = t;
  }

  // ---- date
  const dateRes = [];
  let m;
  const reDM = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?[\\s\\-/.,]*(${MON})\\b\\.?(?:[\\s,]*(\\d{4}))?`, 'ig');
  while ((m = reDM.exec(flat))) dateRes.push({ d: +m[1], mo: MONTHS[m[2].toLowerCase()], y: m[3] ? +m[3] : null, idx: m.index });
  const reMD = new RegExp(`\\b(${MON})\\.?[\\s\\-/]*(\\d{1,2})(?:st|nd|rd|th)?\\b(?!\\s*(?:am|pm|:))(?:[\\s,]*(\\d{4}))?`, 'ig');
  if (!dateRes.length) while ((m = reMD.exec(flat))) dateRes.push({ d: +m[2], mo: MONTHS[m[1].toLowerCase()], y: m[3] ? +m[3] : null, idx: m.index });
  if (!dateRes.length) { const r = /(?<![\d/])(\d{1,2})[/\-](\d{1,2})(?:[/\-](\d{2,4}))?(?![\d/])/.exec(flat); if (r && +r[2] >= 1 && +r[2] <= 12 && +r[1] <= 31) dateRes.push({ d: +r[1], mo: +r[2], y: r[3] ? (+r[3] < 100 ? 2000 + +r[3] : +r[3]) : null, idx: r.index, slash: true }); }
  let dateInfo = null;
  const valid = dateRes.filter((x) => x.mo && x.d >= 1 && x.d <= 31);
  if (valid.length) {
    const x = valid[0], y = nextOccurrence(nowMs, x.mo, x.d, x.y);
    dateInfo = { y, mo: x.mo, d: x.d };
    candidates.date = `${y}-${pad(x.mo)}-${pad(x.d)}`;
    // weekday cross-check ("Sun 28 Dec")
    const around = flat.slice(Math.max(0, x.idx - 12), x.idx + 4).toLowerCase(), wd = /\b(sun|mon|tues?|wed|thur?s?|fri|sat)[a-z]*\b/.exec(around);
    let c = x.slash ? 0.6 : 0.85;
    if (wd) { const dow = new Date(Date.UTC(y, x.mo - 1, x.d)).getUTCDay(); if (WD[wd[1]] !== undefined && WD[wd[1]] !== dow) { c = 0.4; warnings.push({ code: 'WEEKDAY_MISMATCH', message: `The text says ${wd[0]} but ${candidates.date} is a different weekday. Please check the date.` }); } }
    conf.starts_at = c;
  } else {
    const w = /\b(?:this\s+|coming\s+|next\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday|ravivar|somvar|shanivar)\b/i.exec(flat);
    if (w) { const target = WD[w[1].toLowerCase()], now = new Date(nowMs + 330 * 60000); const add = ((target - now.getUTCDay() + 7) % 7) || 7; const dt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + add)); dateInfo = { y: dt.getUTCFullYear(), mo: dt.getUTCMonth() + 1, d: dt.getUTCDate() }; candidates.date = `${dateInfo.y}-${pad(dateInfo.mo)}-${pad(dateInfo.d)}`; conf.starts_at = 0.45; warnings.push({ code: 'DATE_FROM_WEEKDAY', message: 'Only a weekday was given; the date is the next one. Please confirm.' }); }
  }

  // ---- time (start / end)
  let startMins = null, endMins = null, startConf = 0;
  const clauses = body.flatMap((l) => l.split(/[.;|]\s+|[.;|]$|,\s+(?=[A-Za-z])/).map((c) => c.trim()).filter(Boolean));
  const timeLines = clauses.map((l) => ({ l, t: findTime(l), r: findRange(l) })).filter((x) => x.t || x.r);
  for (const x of timeLines) {
    if (x.r && !/\b(back|return|reach|drop)\b/i.test(x.l)) { startMins = x.r.start; endMins = x.r.end; startConf = 0.85; break; }
  }
  if (startMins == null) for (const x of timeLines) if (x.t && /(start|begin|report|meet|depart|assembl|gather|time|kick ?off|shuru|at)\b/i.test(x.l) && !/\b(back by|return|end|finish|reach back|drop|wrap)/i.test(x.l)) { startMins = x.t.mins; startConf = 0.85; break; }
  if (startMins == null && timeLines.length) { const x = timeLines.find((y) => y.t && !/\b(back by|return|end|finish|reach back)/i.test(y.l)) || timeLines[0]; if (x.t) { startMins = x.t.mins; startConf = 0.6; } }
  if (endMins == null) for (const x of timeLines) if (x.t && /\b(back by|return(?:ing)?|ends?|ending|finish|reach back|wrap ?up|done by|drop)\b/i.test(x.l)) { endMins = x.t.mins; break; }
  if (startMins == null && itinerary.length && itinerary[0].mins != null) { startMins = itinerary[0].mins; startConf = 0.5; }
  if (endMins == null && itinerary.length > 1) { /* never guess an end from the itinerary */ }
  if (dateInfo && startMins != null) {
    set('starts_at', toIso(dateInfo.y, dateInfo.mo, dateInfo.d, startMins), Math.min(conf.starts_at || 0.5, startConf));
    if (endMins != null) { let e = endMins; const endsNext = e <= startMins; set('ends_at', toIso(dateInfo.y, dateInfo.mo, dateInfo.d, e).replace(/^/, '') && new Date(Date.parse(toIso(dateInfo.y, dateInfo.mo, dateInfo.d, e)) + (endsNext ? 86400000 : 0)).toISOString(), 0.7); }
  } else if (dateInfo) delete conf.starts_at;
  else if (startMins != null) candidates.time = fmt(startMins);
  if (startMins != null) candidates.start_time = fmt(startMins);

  // ---- price (never guessed)
  const amounts = [], deposits = [];
  const amt = (s) => Number(String(s).replace(/,/g, ''));
  const addAmt = (v, line, idx) => { if (!isFinite(v) || v < 20 || v > 100000) return; (DEPOSIT_CTX.test(line) ? deposits : amounts).push({ v, line, idx }); };
  for (const l of body) {
    let mm; const r1 = /(?:₹|rs\.?|inr|rupees?)\s*([\d,]+(?:\.\d+)?)/gi; while ((mm = r1.exec(l))) addAmt(amt(mm[1]), l, mm.index);
    const r2 = /\b([\d,]{2,7})\s*(?:rs\.?|rupees|inr|₹)(?![a-z])/gi; while ((mm = r2.exec(l))) addAmt(amt(mm[1]), l, mm.index);
    const r3 = /\b([\d,]{2,7})\s*\/-/g; while ((mm = r3.exec(l))) addAmt(amt(mm[1]), l, mm.index);
    const r4 = /\b(?:fees?|cost|price|charges?|contribution|registration|entry)\s*[:\-–=]\s*([\d,]{2,7})\b/gi; while ((mm = r4.exec(l))) addAmt(amt(mm[1]), l, mm.index);
  }
  const distinct = [...new Set(amounts.map((a) => a.v))];
  if (/\b(free entry|free event|free of cost|entry free|free to join|no charge|muft|free for all)\b/i.test(flat) && !distinct.length) set('price_paise', 0, 0.85);
  else if (distinct.length === 1) { const perHead = /\b(per (head|person|pax)|pp|each|only)\b/i.test(amounts[0].line); set('price_paise', Math.round(distinct[0] * 100), perHead ? 0.9 : 0.75); }
  else if (distinct.length > 1) { candidates.price_paise = distinct.map((v) => v * 100); warnings.push({ code: 'PRICE_AMBIGUOUS', message: 'Several amounts were found, so the price was left blank. Pick the per-person price.' }); }
  if (deposits.length) candidates.deposit_paise = [...new Set(deposits.map((a) => a.v * 100))];

  // ---- seats (max explicit; min only when stated)
  const seatRe = /\b(?:only|limited(?: to)?|max(?:imum)?\.?|just|total|upto|up to|capacity(?: of)?)?\s*(\d{1,3})\s*(?:seats?|spots?|slots?|people|persons|pax|participants|members|ppl)\b(\s*(?:left|remaining|available|bachi|baki))?/gi;
  let sm; const seatsFound = [];
  while ((sm = seatRe.exec(flat))) { const ctxm = flat.slice(Math.max(0, sm.index - 14), sm.index + sm[0].length); if (/\bmin(?:imum)?\b/i.test(ctxm) && !/\bmax/i.test(ctxm)) continue; seatsFound.push({ n: +sm[1], left: !!sm[2], strong: /(only|limited|max|total|capacity|upto|up to)/i.test(sm[0]) }); }
  const mx = seatsFound.find((x) => !x.left && x.n >= 1);
  if (mx) set('max_seats', mx.n, mx.strong || /seats?|spots?|slots?/i.test('seats') ? 0.85 : 0.7);
  const lf = seatsFound.find((x) => x.left); if (lf) candidates.seats_left = lf.n;
  const minm = /\bmin(?:imum)?\.?\s*(?:of\s*)?(\d{1,3})\s*(?:people|persons|pax|seats|participants|members|ppl|needed|required|to (?:go|confirm|run))?/i.exec(flat);
  if (minm && +minm[1] >= 1 && /(people|persons|pax|seats|participants|members|ppl|needed|required|to (go|confirm|run)|min)/i.test(minm[0])) set('min_seats', +minm[1], 0.85);

  // ---- location
  for (const l of body) {
    let mm = /^(?:meeting\s*point|meet(?:ing)?\s*(?:at|point|location)|reporting\s*(?:point|location|at)|pick-?up(?: point)?|assembly(?: point)?)\s*[:\-–]\s*(.{3,})$/i.exec(l);
    if (mm) { set('meeting_point', mm[1].replace(/[.]+$/, '').slice(0, 200), 0.9); break; }
  }
  if (!draft.meeting_point) for (const l of body) { const mm = /^(?:venue|location|where|place)\s*[:\-–]\s*(.{3,})$/i.exec(l); if (mm) { set('venue_name', mm[1].replace(/[.]+$/, '').slice(0, 120), 0.85); set('meeting_point', mm[1].replace(/[.]+$/, '').slice(0, 200), 0.5); break; } }
  if (!draft.meeting_point) { const mm = /\b(?:meeting\s*point|reporting\s*point|assembly\s*point)\s*[:\-–]\s*([^.\n;|]{3,80}?)(?=\s*(?:\.|\n|;|\||$|\s(?:WhatsApp|call|dm|book|carry|bring)\b))/i.exec(flat); if (mm) set('meeting_point', mm[1].trim().replace(/[.,]+$/, ''), 0.7); }
  if (!draft.meeting_point) { const mm = /\bmeet(?:ing)?\s+(?:at|@)\s+([^.,\n;]{3,60}?)(?=\s+(?:at|by|around)\s+\d|[.,\n;]|$)/i.exec(flat); if (mm) set('meeting_point', mm[1].trim(), 0.6); }
  let place = null, firstIdx = 1e9;
  for (const p of PLACES) { const i = flat.toLowerCase().indexOf(p.name.toLowerCase()); if (i >= 0 && i < firstIdx) { firstIdx = i; place = p; } }
  if (place) { set('area', place.name, 0.8); set('city_id', place.city, 0.75); }
  else for (const [re, id] of CITY_WORDS) if (re.test(flat)) { set('city_id', id, 0.6); break; }

  // ---- category, difficulty, vibes, description
  let bestCat = null, bestN = 0;
  for (const [cat, re] of Object.entries(CATEGORY_WORDS)) { const n = (flat.match(new RegExp(re.source, 'gi')) || []).length + (draft.title && re.test(draft.title) ? 2 : 0); if (n > bestN) { bestN = n; bestCat = cat; } }
  if (bestCat) set('category', bestCat, Math.min(0.85, 0.5 + bestN * 0.1));
  const dm = /\b(easy|moderate|difficult|hard|beginner[- ]friendly|beginners? welcome)\b/i.exec(flat);
  if (dm) set('difficulty', /easy|beginner/i.test(dm[1]) ? 'easy' : /moderate/i.test(dm[1]) ? 'moderate' : 'hard', 0.7);
  const vibes = [];
  if (/\b(beginner[- ]?friendly|beginners? welcome|no experience)\b/i.test(flat)) vibes.push('beginner-friendly');
  if (/\b(women only|ladies only|girls only|only for women|women-only)\b/i.test(flat)) { vibes.push('women-only'); set('gender_rule', 'women_only', 0.85); }
  if (/\b(18\+|18 and above|18 & above|adults only)\b/i.test(flat)) vibes.push('18+');
  if (/\b(introvert|solo friendly|come alone|solo travell?ers)\b/i.test(flat)) vibes.push('introvert-friendly');
  if (vibes.length) set('vibe_tags', [...new Set(vibes)], 0.75);
  // description = prose only: drop anything that is really date / time / price / contact logistics (those live in their own fields)
  const MONTH_DATE = new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?[\\s\\-/.,]*(?:${MON})\\b|\\b(?:${MON})\\.?\\s*\\d{1,2}\\b|\\b\\d{1,2}[/-]\\d{1,2}[/-]\\d{2,4}\\b`, 'i');
  const WEEKDAY_LINE = /^(?:[^\p{L}]*)(?:this\s+|coming\s+|next\s+)?(?:sun|mon|tues?|wed|thur?s?|fri|sat)[a-z]*\b[^.]{0,25}$/iu;
  const isLogistics = (l) => !!(findTime(l) || findRange(l) || MONTH_DATE.test(l) || WEEKDAY_LINE.test(l) || /(?:₹|\brs\.?|\binr\b|rupees?)\s*\d|\b\d[\d,]*\s*(?:rs\.?|rupees|inr|₹|\/-)|\b(?:fees?|cost|price|charges?)\s*[:\-–=]|\[number hidden\]|\[link hidden\]|\[UPI\/email hidden\]|\[handle hidden\]|\b(?:call|whatsapp|wa me|dm|contact|book(?:ing)? (?:at|on|via))\b/i.test(l));
  const stripLogistics = (t) => t.split(/(?<=[.!?])\s+/).filter((x) => x && !isLogistics(x)).join(' ').trim();
  const prose = body.filter((l) => l !== draft.title && !/^(title|event|date|time|venue|location|meeting|price|fee|cost|seats|when|where|note)\b\s*[:\-–]/i.test(l) && l.length > 25 && !itinRe.test(l) && !isLogistics(l)).slice(0, 4).map(stripLogistics).filter(Boolean).join(' ');
  const descAll = [stripLogistics(titleRest), prose].filter(Boolean).join(' ');
  if (descAll) set('description', descAll.slice(0, 600), 0.5);

  // ---- finish
  // area/city that cannot be resolved is reported honestly (never defaulted to a neighbourhood)
  const needsArea = !draft.area;
  if (needsArea) draft.area = null;
  const cat = draft.category || null;
  const coverHint = cat ? defaultCover(cat) : null;
  const missing = ['title', 'category', 'city_id', 'starts_at', 'ends_at', 'area', 'meeting_point', 'price_paise', 'min_seats', 'max_seats'].filter((k) => draft[k] === undefined || draft[k] === null);
  return { parser: PARSER, needs_area: needsArea, cover_hint: coverHint, draft, missing, confidence: conf, candidates, warnings, masked: masked.masked, masked_kinds: masked.kinds, notes: ['Price and minimum seats are never guessed; fill them in before publishing.', 'Phone numbers, UPI ids and links in the pasted text were removed.'] };
}

/** Re-applies the invariants to any provider output (LLM or otherwise): digits must literally appear in the pasted text. */
function enforceNoGuess(text, out) {
  const digits = normalizeDigits(text);
  const appears = (n) => new RegExp('(?<![\\d])' + String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',?') + '(?![\\d])').test(digits);
  const d = { ...out.draft };
  if (d.price_paise != null && d.price_paise !== 0 && !appears(Math.round(d.price_paise / 100))) { delete d.price_paise; }
  if (d.price_paise === 0 && !/\b(free|muft|no charge)\b/i.test(digits)) delete d.price_paise;
  if (d.min_seats != null && !appears(d.min_seats)) delete d.min_seats;
  for (const k of ['description', 'meeting_point', 'title', 'area', 'what_to_bring']) if (typeof d[k] === 'string') d[k] = maskSensitive(stripUrls(d[k])).text;
  const missing = ['title', 'category', 'city_id', 'starts_at', 'ends_at', 'area', 'meeting_point', 'price_paise', 'min_seats', 'max_seats'].filter((k) => d[k] === undefined || d[k] === null);
  const nc = d.category ? defaultCover(d.category) : null;
  return { ...out, draft: d, missing, needs_area: !d.area, cover_hint: nc };
}

export async function importText(rawText, { nowMs = Date.now(), env = process.env } = {}) {
  const base = parseAnnouncement(rawText, { nowMs });
  const provider = getLlmProvider(env);
  if (!provider) return base;
  try {
    const r = await provider.parseAnnouncement({ text: maskSensitive(String(rawText)).text, nowIso: new Date(nowMs).toISOString(), categories: Object.keys(CATEGORY_WORDS) });
    if (!r || typeof r.draft !== 'object') return base;
    const merged = enforceNoGuess(normalizeDigits(String(rawText)), { ...base, parser: 'llm:' + provider.name, draft: { ...base.draft, ...r.draft }, confidence: { ...base.confidence, ...(r.confidence || {}) } });
    return merged;
  } catch { return { ...base, warnings: [...base.warnings, { code: 'LLM_FAILED', message: 'The language-model provider failed; rule-based result shown.' }] }; }
}
