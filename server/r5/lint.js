// Host description risk nudges. Rule based, nudge only: never blocks publishing.
import { maskSensitive } from '../../shared/mask.js';

const T = (v) => (Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : [x?.time, x?.text].filter(Boolean).join(' '))).join(' ') : v == null ? '' : String(v));
const textOf = (d) => [d.title, d.description, T(d.itinerary), d.what_to_bring, d.rain_plan, T(d.vibe_tags), T(d.inclusions), T(d.exclusions), d.meeting_point, d.venue_name].map(T).join('\n');

const RULES = [
  { code: 'DATING_TONE', field: 'description', re: /\b(singles?|mingle|mingling|dating|speed[- ]?dating|find (a|your) (partner|date|match)|looking for (a )?(girlfriend|boyfriend|partner)|hook[- ]?up|flirt)\b/i,
    message: 'Wording that sounds like a dating or "singles" event. Chalo plans are for activities and friendships; dating wording attracts the wrong crowd and puts women off.' },
  { code: 'APPEARANCE_REQUIREMENT', field: 'description', re: /\b(must be (pretty|handsome|good[- ]looking|attractive|slim|fair)|only (pretty|beautiful|hot|attractive|slim|fair)|hot (girls|ladies|women)|good looking (girls|guys)|(pretty|beautiful|hot) (girls|ladies) (only|welcome))\b/i,
    message: 'Appearance requirements are not allowed. Describe the activity and who it suits (skill, age), not how people look.' },
  { code: 'OFF_APP_CONTACT', field: 'description', test: (t) => maskSensitive(t).masked,
    message: 'Phone numbers, UPI ids and chat links get hidden automatically. Keep payments and chat inside Chalo; it protects you and your guests.' },
  { code: 'NIGHT_ADVENTURE_SAFETY', field: 'emergency_contact', test: (t, d) => /\b(night|midnight|after dark|overnight|2 ?am|3 ?am|1 ?am)\b/i.test(t) && /\b(trek|trail|hike|camp|adventure|climb|rappel|raft|cycling ride)\b/i.test(t)
      && (!String(d.emergency_contact || '').trim() || !/\b(guide|guides|instructor|marshal|ratio|leader|leaders|first[- ]?aid|sweeper)\b/i.test(t)),
    message: 'Night treks and adventure plans should list an emergency contact and say how many guides or leaders will be there (for example "1 guide per 8 people", first-aid kit).' },
  { code: 'MINORS_NO_GUARDIAN_RULE', field: 'age_min', test: (t, d) => (/\b(kids?|children|child|teens?|teenagers?|school|minors?|under[- ]?18|below 18|ages? ?(1[0-7]|[5-9])\b)/i.test(t) || (Number.isFinite(Number(d.age_min)) && d.age_min !== '' && d.age_min != null && Number(d.age_min) < 18))
      && !/\b(guardian|parent|parents|accompanied|accompany)\b/i.test(t),
    message: 'This mentions children or under-18s. Chalo is 18+; if minors may join, say that a parent or guardian must accompany them.' },
  { code: 'ALCOHOL_NO_ADULT_RULE', field: 'age_min', test: (t, d) => /\b(alcohol|beer|pub crawl|brewery|brewpub|wine tasting|cocktails?|whisky|whiskey|bar hop|booze)\b/i.test(t) && !/\bno alcohol\b/i.test(t)
      && !(Number(d.age_min) >= 18 && d.age_min != null && d.age_min !== '') && !/\b(18\+|21\+|18 and above|21 and above|adults only)\b/i.test(t),
    message: 'Alcohol is mentioned. Set the minimum age to 18+ (21+ where the law requires) and say so in the description.' },
  { code: 'WOMEN_ONLY_NOT_SET', field: 'gender_rule', test: (t, d) => /\b(women only|ladies only|girls only|for women)\b/i.test(t) && d.gender_rule !== 'women_only',
    message: 'The text says women only but the plan is not set to Women only, so anyone can join. Set the women-only rule on the plan.' },
];

export function lintDraft(draft = {}) {
  const t = textOf(draft), warnings = [];
  for (const r of RULES) {
    const hit = r.re ? r.re.test(t) : r.test(t, draft);
    if (hit) warnings.push({ code: r.code, severity: 'nudge', field: r.field, message: r.message });
  }
  return { warnings, blocked: false };
}

/** Compute and store risk flags on an event row (used to feed the admin review list). */
export function refreshRiskFlags(ctx, evId) {
  const ev = ctx.get('SELECT * FROM events WHERE id=?', evId); if (!ev) return [];
  const draft = { ...ev, itinerary: safe(ev.itinerary), vibe_tags: safe(ev.vibe_tags), inclusions: safe(ev.inclusions), exclusions: safe(ev.exclusions) };
  const flags = lintDraft(draft).warnings.map((w) => ({ code: w.code, message: w.message }));
  ctx.run('UPDATE events SET risk_flags=? WHERE id=?', flags.length ? JSON.stringify(flags) : null, evId);
  return flags;
}
const safe = (s) => { try { return JSON.parse(s); } catch { return s; } };
