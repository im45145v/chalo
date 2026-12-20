// Festival / seasonal calendar (server/data/calendar.json). Pure functions of a timestamp: no network, no guessing.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'calendar.json');
let cache = null;
export function loadCalendar() {
  if (!cache) { try { cache = JSON.parse(fs.readFileSync(FILE, 'utf8')).entries || []; } catch { cache = []; } }
  return cache;
}
export const SEASONS = ['monsoon', 'winter', 'sankranti', 'ugadi', 'diwali', 'bonalu', 'none'];
const DAY = 86400000, IST = 330 * 60000;
const istDate = (ms) => new Date(ms + IST).toISOString().slice(0, 10);
const dayMs = (d) => Date.parse(d + 'T00:00:00Z') - IST; // IST midnight of that date

/** Windows [startMs, endMs) of one entry that touch the span [fromMs - 400d, fromMs + 400d]. */
export function windowsOf(entry, nowMs) {
  const out = [];
  if (entry.dates) for (const y of Object.keys(entry.dates)) { const [a, b] = entry.dates[y]; out.push({ start: dayMs(a), end: dayMs(b) + DAY }); }
  if (entry.recurring) {
    const y0 = new Date(nowMs + IST).getUTCFullYear();
    for (const y of [y0 - 1, y0, y0 + 1]) {
      const [fm, fd] = entry.recurring.from.split('-').map(Number), [tm, td] = entry.recurring.to.split('-').map(Number);
      const endYear = tm < fm ? y + 1 : y;
      out.push({ start: dayMs(`${y}-${String(fm).padStart(2, '0')}-${String(fd).padStart(2, '0')}`), end: dayMs(`${endYear}-${String(tm).padStart(2, '0')}-${String(td).padStart(2, '0')}`) + DAY });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Active/upcoming entries at `nowMs` (upcoming = starts within lead_weeks). */
export function entriesAt(nowMs, cityId = null) {
  const res = [];
  for (const e of loadCalendar()) {
    if (cityId && !e.city_ids.includes(cityId)) continue;
    const w = windowsOf(e, nowMs).find((x) => x.end > nowMs && x.start - (e.lead_weeks || 4) * 7 * DAY <= nowMs);
    if (!w) continue;
    const active = w.start <= nowMs;
    res.push({ ...e, status: active ? 'active' : 'upcoming', starts_on: istDate(w.start), ends_on: istDate(w.end - DAY), weeks_away: active ? 0 : Math.ceil((w.start - nowMs) / (7 * DAY)), days_away: active ? 0 : Math.ceil((w.start - nowMs) / DAY) });
  }
  return res;
}

/** Season label for the sim clock: a festival that is ACTIVE wins, then monsoon/winter, else 'none'. */
export function seasonAt(nowMs) {
  const act = entriesAt(nowMs).filter((e) => e.status === 'active');
  const fest = act.find((e) => e.kind === 'festival' && SEASONS.includes(e.season) && e.season !== 'none');
  if (fest) return fest.season;
  const s = act.find((e) => e.kind === 'season' && SEASONS.includes(e.season));
  return s ? s.season : 'none';
}
