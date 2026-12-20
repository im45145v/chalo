// Search by vibe: deterministic keyword/synonym mapper from a free-text query to the existing event filters. No LLM.
import { CITIES } from '../cities.js';

const norm = (s) => String(s || '').toLowerCase().replace(/[₹]/g, ' rs ').replace(/[^\p{L}\p{N}<>+\s-]/gu, ' ').replace(/\s+/g, ' ').trim();
const VIBES = [
  [/\b(quiet|calm|peaceful|relaxed|chill|shant|shaant|low[- ]key|introvert(?:s|ed)?|solo)\b/, 'introvert-friendly', 'Quiet / introvert-friendly'],
  [/\b(no[- ]icebreakers?|no games|no mingling)\b/, 'no-icebreakers', 'No icebreakers'],
  [/\b(beginners?|newbies?|first[- ]time|first timers?|starter|noob|new to this)\b/, 'beginner-friendly', 'Beginner-friendly'],
  [/\b(women|woman|ladies|girls|female|mahila)\b(?: only)?/, 'women-only', 'Women only'],
];
const CATS = [
  [/\b(treks?|trekking|hike|hiking|trail|sunrise|climb|waterfall|camping)\b/, 'trek'],
  [/\b(pottery|clay|craft|crafts|painting|paint|art|sketch|candle|diy)\b/, 'craft'],
  [/\b(food|eat|eating|dosa|biryani|chai|breakfast|street food|khana|foodie|tasting|brunch|coffee)\b/, 'food'],
  [/\b(workshops?|class|classes|learn|masterclass)\b/, 'workshop'],
  [/\b(board games?|games?|quiz|trivia|cards|chess)\b/, 'games'],
  [/\b(music|jam|open mic|sing|singing|gig|karaoke|bhajan)\b/, 'music'],
  [/\b(run|running|badminton|cricket|football|yoga|cycling|sports?|swim|workout|fitness|pickleball)\b/, 'sports'],
];
const AREAS = CITIES.flatMap((c) => c.areas.map((a) => ({ name: a.name.split(' / ')[0], city: c.id, key: a.name.split(' / ')[0].toLowerCase() })))
  .concat([['hitech city', 'HITEC City', 'hyd'], ['hi-tech city', 'HITEC City', 'hyd'], ['indira nagar', 'Indiranagar', 'blr'], ['kormangala', 'Koramangala', 'blr'], ['koramangla', 'Koramangala', 'blr']].map(([key, name, city]) => ({ key, name, city })));
const CITY = [[/\b(bengaluru|bangalore|blr|bangalor)\b/, 'blr', 'Bangalore'], [/\b(hyderabad|hydrabad|hyd)\b/, 'hyd', 'Hyderabad']];

/** -> { params, applied_filters:[{key,value,label,matched}], unmatched:[word] } */
export function parseNl(query) {
  const q = norm(query), applied = [], params = {}, consumed = [];
  const add = (key, value, label, matched) => { if (params[key] !== undefined && key !== 'vibe') return; params[key] = value; applied.push({ key, value, label, matched }); if (matched) consumed.push(matched); };
  const eat = (re) => { const m = re.exec(q); return m; };
  let m;
  for (const [re, id, name] of CITY) if ((m = eat(re))) { add('city', id, name, m[0]); break; }
  for (const a of AREAS) { const re = new RegExp('\\b' + a.key.replace(/[-\s]/g, '[- ]?') + '\\b'); if ((m = eat(re))) { add('area', a.name, a.name, m[0]); if (!params.city) add('city', a.city, a.city === 'blr' ? 'Bangalore' : 'Hyderabad', null); break; } }
  // price: under 500 / below rs 500 / less than 500 / <500 / max 500 / budget 500 / free
  if ((m = /\b(?:under|below|less than|upto|up to|max(?:imum)?|within|budget(?: of)?|<)\s*(?:rs\.?\s*|inr\s*)?(\d{2,6})(?:\s*(?:rs|rupees|inr|\/-))?/.exec(q)) || (m = /(<)\s*(\d{2,6})/.exec(q))) {
    const n = Number(m[m.length - 1]); add('maxPrice', n, `Under ₹${n}`, m[0]);
  } else if ((m = /\b(free|muft|no cost|zero cost)\b/.exec(q))) add('maxPrice', 0, 'Free', m[0]);
  // time words
  if ((m = /\b(today|aaj)\b/.exec(q))) add('when', 'today', 'Today', m[0]);
  else if ((m = /\b(tomorrow|tmrw|kal)\b/.exec(q))) add('when', 'tomorrow', 'Tomorrow', m[0]);
  else if ((m = /\b(this weekend|weekend|saturday|sunday|sat|sun|shanivar|ravivar)\b/.exec(q))) add('when', 'weekend', 'This weekend', m[0]);
  else if ((m = /\b(next week|agle hafte)\b/.exec(q))) add('when', 'next', 'Next week', m[0]);
  if ((m = /\b(early morning|sunrise|subah|morning)\b/.exec(q))) { add('after', '04:30', 'After 4:30 AM', m[0]); params.before = params.before || '11:00'; applied.push({ key: 'before', value: '11:00', label: 'Before 11 AM', matched: null }); }
  else if ((m = /\b(after work|evening|shaam|sham)\b/.exec(q))) { add('after', '17:00', 'After 5 PM', m[0]); params.before = '21:30'; applied.push({ key: 'before', value: '21:30', label: 'Before 9:30 PM', matched: null }); }
  else if ((m = /\b(night|raat|late)\b/.exec(q)) && !/night trek/.test(q)) { add('after', '20:00', 'After 8 PM', m[0]); }
  if ((m = /\b(weekdays?|after office|office|workday)\b/.exec(q))) { add('weekday', '1', 'Weekdays', m[0]); for (const x of q.match(/\b(weekdays?|after|office|workday)\b/g) || []) consumed.push(x); }
  if ((m = /\b(quick|short|micro|1 hour|one hour|chhota|lunch break|under an hour)\b/.exec(q))) add('micro_plan', '1', 'Quick plan (2h or less)', m[0]);
  // vibes (may be several; the existing filter takes one, so the first is applied and the rest are listed as hints)
  const vibes = [];
  for (const [re, tag, label] of VIBES) if ((m = re.exec(q))) vibes.push({ tag, label, matched: m[0] });
  if (vibes.length) { add('vibe', vibes[0].tag, vibes[0].label, vibes[0].matched); for (const v of vibes.slice(1)) { applied.push({ key: 'vibe_hint', value: v.tag, label: v.label, matched: v.matched, applied: false }); consumed.push(v.matched); } }
  if (/\b(women only|ladies only|girls only)\b/.test(q)) { /* women-only vibe above */ }
  for (const [re, cat] of CATS) if ((m = re.exec(q))) { add('category', cat, cat[0].toUpperCase() + cat.slice(1), m[0]); for (const x of q.match(new RegExp(re.source, 'g')) || []) consumed.push(x); break; }
  const stop = new Set(['near', 'in', 'at', 'around', 'for', 'a', 'an', 'the', 'and', 'plan', 'plans', 'something', 'some', 'want', 'to', 'with', 'me', 'find', 'show', 'i', 'under', 'below', 'rs', 'inr', 'of', 'only', 'ke', 'mein', 'me', 'kuch', 'koi', 'ka', 'ki']);
  let rest = ' ' + q + ' ';
  for (const c of consumed) rest = rest.replace(c, ' ');
  const unmatched = rest.split(' ').filter((w) => w && !stop.has(w) && !/^\d+$/.test(w));
  return { params, applied_filters: applied, unmatched };
}
