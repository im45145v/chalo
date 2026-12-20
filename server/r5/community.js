// Communities (tech parks, campuses, apartments, co-working), festival/seasonal shelves, host nudges. All counts only, no member lists.
import { err, jparse, DAY } from '../util.js';
import * as S from '../serializers.js';
import * as L from '../lifecycle.js';
import { entriesAt, seasonAt } from './calendar.js';
import { listRequests } from './requests.js';
import { communityMeta } from '../seo.js';

const openEvents = (ctx) => ctx.all(`SELECT * FROM events WHERE status IN ('published','confirmed','full') AND visibility='public' AND starts_at>? ORDER BY starts_at`, ctx.nowISO());
const visible = (ctx, e, user) => L.canView(ctx, e, user, null); // the single visibility rule (early access, unlisted, drafts)
export const eventHasCommunity = (e, slug) => jparse(e.community_ids, []).includes(slug);

export function communityView(ctx, c, user) {
  const upcoming = openEvents(ctx).filter((e) => eventHasCommunity(e, c.slug) && visible(ctx, e, user)).length;
  return { slug: c.slug, name: c.name, kind: c.kind, city_id: c.city_id, area: c.area, description: c.description,
    member_count: ctx.get('SELECT COUNT(*) n FROM community_members WHERE community_id=?', c.id).n, upcoming_count: upcoming,
    joined: !!user && !!ctx.get('SELECT 1 x FROM community_members WHERE community_id=? AND user_id=?', c.id, user.id), demo: !!c.demo };
}
export function listCommunities(ctx, user, q = {}) {
  let rows = ctx.all('SELECT * FROM communities ORDER BY name');
  if (q.city) rows = rows.filter((c) => c.city_id === q.city);
  if (q.kind) rows = rows.filter((c) => c.kind === q.kind);
  return { communities: rows.map((c) => communityView(ctx, c, user)) };
}
export const getCommunity = (ctx, slug) => ctx.get('SELECT * FROM communities WHERE slug=?', slug) || (() => { throw err(404, 'COMMUNITY_NOT_FOUND', 'Community not found'); })();
export function communityDetail(ctx, user, slug, base, cardOf) {
  const c = getCommunity(ctx, slug);
  const events = openEvents(ctx).filter((e) => eventHasCommunity(e, slug) && visible(ctx, e, user)).map((e) => cardOf(e));
  const url = `${base}/c/${c.slug}`;
  const meta = communityMeta(ctx, c, base);
  return { community: communityView(ctx, c, user), events, count: events.length, share: { url, meta, whatsapp_text: `${c.name} on Chalo: ${events.length} upcoming plan${events.length === 1 ? '' : 's'}. ${url}` } };
}
export function joinCommunity(ctx, user, slug, join) {
  const c = getCommunity(ctx, slug);
  if (join) ctx.run('INSERT OR IGNORE INTO community_members(community_id,user_id,joined_at) VALUES (?,?,?)', c.id, user.id, ctx.nowISO());
  else ctx.run('DELETE FROM community_members WHERE community_id=? AND user_id=?', c.id, user.id);
  return { joined: join, member_count: ctx.get('SELECT COUNT(*) n FROM community_members WHERE community_id=?', c.id).n };
}

export function shelves(ctx, user, q, cardOf) {
  const now = ctx.nowMs();
  let city = null;
  if (q.city) { const c = ctx.get('SELECT id FROM cities WHERE id=? OR LOWER(name)=LOWER(?)', q.city, q.city); if (!c) throw err(400, 'VALIDATION', 'unknown city'); city = c.id; }
  const open = openEvents(ctx).filter((e) => visible(ctx, e, user) && (!city || e.city_id === city));
  const out = entriesAt(now, city).map((en) => {
    const events = open.filter((e) => jparse(e.collection, []).includes(en.slug)).map((e) => cardOf(e));
    return { slug: en.slug, name: en.name, kind: en.kind, status: en.status, starts_on: en.starts_on, ends_on: en.ends_on, weeks_away: en.weeks_away, days_away: en.days_away, description: en.description, approx: !!en.approx, season: en.season, has_events: events.length > 0, events };
  }).filter((s) => s.has_events || q.include_empty === '1' || q.include_empty === 'true')
    .sort((a, b) => (a.status === b.status ? a.days_away - b.days_away : a.status === 'active' ? -1 : 1));
  return { season: seasonAt(now), shelves: out, count: out.length };
}

export function hostNudges(ctx, host) {
  const now = ctx.nowMs(), nudges = [];
  const mine = ctx.all('SELECT * FROM events WHERE host_id=?', host.id);
  const upcoming = mine.filter((e) => ['draft', 'published', 'confirmed', 'full'].includes(e.status) && e.starts_at > ctx.nowISO());
  for (const en of entriesAt(now, host.city_id)) {
    if (upcoming.some((e) => jparse(e.collection, []).includes(en.slug))) continue;
    const when = en.status === 'active' ? `${en.name} is on now (until ${en.ends_on}).` : `${en.name} is in ${en.weeks_away} week${en.weeks_away === 1 ? '' : 's'}${en.approx ? ' (dates approximate)' : ''}.`;
    nudges.push({ id: 'calendar:' + en.slug, kind: 'calendar', text: `${when} Plans tagged "${en.slug}" show on the ${en.name} shelf. Want to host one?`, cta: { label: 'Create a plan', path: '/host/new?collection=' + en.slug } });
  }
  const completed = mine.filter((e) => e.status === 'completed').sort((a, b) => b.ends_at.localeCompare(a.ends_at));
  if (!upcoming.some((e) => e.status !== 'draft') && completed.length) {
    const last = completed[0], att = ctx.get(`SELECT COUNT(*) n FROM registrations WHERE event_id=? AND state='attended'`, last.id).n;
    if (att > 0) nudges.push({ id: 'run-again:' + last.id, kind: 'run_again', text: `${att} people came to "${last.title}" and you have nothing listed. Run it again with the same crowd (they get first pick for 24 hours).`, cta: { label: 'Run again', path: `/host/events/${last.id}` } });
  }
  const drafts = upcoming.filter((e) => e.status === 'draft' && !e.series_id);
  if (drafts.length) nudges.push({ id: 'draft:' + drafts[0].id, kind: 'draft', text: `"${drafts[0].title}" is still a draft. People cannot see it until you publish.`, cta: { label: 'Review draft', path: `/host/events/${drafts[0].id}` } });
  for (const e of mine.filter((x) => x.series_state === 'awaiting_confirm' && x.status === 'draft').slice(0, 2)) nudges.push({ id: 'series:' + e.id, kind: 'series_confirm', text: `Session ${e.series_index} of "${e.title}" is ready to publish. One tap to confirm.`, cta: { label: 'Confirm', path: `/host/events/${e.id}` } });
  const fol = ctx.get('SELECT COUNT(*) n FROM host_follows WHERE host_id=?', host.id).n;
  if (fol > 0 && !upcoming.some((e) => e.status !== 'draft')) nudges.push({ id: 'followers', kind: 'followers', text: `${fol} follower${fol === 1 ? '' : 's'} would hear about your next plan. Nothing is listed right now.`, cta: { label: 'Create a plan', path: '/host/new' } });
  const demand = listRequests(ctx, null, { city: host.city_id, status: 'open' }).requests.filter((r) => r.status === 'open' && r.plus_count >= 2).slice(0, 2);
  for (const r of demand) nudges.push({ id: 'request:' + r.id, kind: 'demand', text: `${r.plus_count} people asked for "${r.title}"${r.area ? ' around ' + r.area : ''}. No host has taken it yet.`, cta: { label: 'See request', path: '/host/requests' } });
  return { nudges };
}
