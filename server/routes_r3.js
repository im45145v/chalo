// Round 3 routes: uploads, host dashboard data, safety/share, payouts, richer metrics.
import express from 'express';
import { err, uuid, token, jparse, maskField, stripUrls, maskPhone, firstName, istMidnight, istDow, DAY, HOUR } from './util.js';
import * as L from './lifecycle.js';
import * as E from './events.js';
import * as S from './serializers.js';
import * as pay from './payments.js';
import { saveUpload, MAX_UPLOAD_BYTES } from './uploads.js';

const IST = 330 * 60000;
const weekStart = (ms) => { const mid = istMidnight(ms), back = (istDow(ms) + 6) % 7; return new Date(mid - back * DAY + IST).toISOString().slice(0, 10); };
const csvCell = (v) => { let t = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
const normPhone = (p) => { const d = String(p || '').replace(/\D/g, '').slice(-10); if (!/^[6-9]\d{9}$/.test(d)) throw err(400, 'BAD_PHONE', 'Enter a valid 10-digit Indian mobile number'); return '+91' + d; };

export function mountRound3(r, { ctx, h, need, needHost, staffEvent, resolveEvent }) {
  // ---- uploads
  r.post('/host/uploads', (req, _res, next) => { try { needHost(req); next(); } catch (e) { next(e); } },
    express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: MAX_UPLOAD_BYTES }),
    h((req, res) => { const u = need(req); const out = saveUpload(ctx, u.id, req.body, req.headers['content-type']); res.status(201); return out; }));

  r.delete('/host/events/:id', h((req) => E.deleteEvent(ctx, staffEvent(req, true))));

  // ---- pre-publish preview: exactly what a stranger would see
  r.get('/host/events/:id/attendee-preview', h((req) => {
    const ev = staffEvent(req);
    const miss = E.missingForPublish(ev);
    return { preview: true, as: 'attendee', event: S.eventDetail(ctx, ev, null), missing_for_publish: miss, publishable: ev.status === 'draft' && !miss.length };
  }));

  r.post('/host/events/:id/approve-all', h((req) => { const ev = staffEvent(req); return L.approveAll(ctx, req.user, ev.id); }));

  // ---- payouts (mock): deposits only, platform fee 0
  const payoutData = (ev) => {
    const rows = ctx.all(`SELECT p.*, r.state rstate, u.name FROM payments p JOIN registrations r ON r.id=p.registration_id JOIN users u ON u.id=p.user_id
      WHERE p.event_id=? AND p.status IN ('captured','refunded','forfeited') ORDER BY p.captured_at, p.created_at`, ev.id);
    const lines = rows.map((p) => ({ registration_id: p.registration_id, first_name: firstName(p.name), state: p.rstate, collected_paise: p.amount_paise, refunded_paise: p.refunded_paise,
      forfeited_paise: p.forfeited_paise, held_paise: pay.held(p), status: p.status, captured_at: p.captured_at }));
    const sum = (k) => lines.reduce((a, l) => a + l[k], 0);
    return { event_id: ev.id, title: ev.title, currency: 'INR', collected_paise: sum('collected_paise'), refunded_paise: sum('refunded_paise'), forfeited_paise: sum('forfeited_paise'),
      held_paise: sum('held_paise'), net_paise: sum('forfeited_paise'), platform_fee_paise: 0, lines, mock: true,
      note: 'Prototype ledger: deposits only. Net = forfeited deposits owed to the host; held deposits are still refundable.' };
  };
  r.get('/host/events/:id/payouts-summary', h((req, res) => {
    const ev = staffEvent(req, true), d = payoutData(ev);
    if (req.query.format === 'csv') {
      const head = ['registration_id', 'first_name', 'state', 'collected_paise', 'refunded_paise', 'forfeited_paise', 'held_paise', 'status', 'captured_at'];
      const body = [head.join(','), ...d.lines.map((l) => head.map((k) => csvCell(l[k])).join(',')),
        ['TOTAL', '', '', d.collected_paise, d.refunded_paise, d.forfeited_paise, d.held_paise, `net=${d.net_paise}`, ''].map(csvCell).join(',')].join('\n') + '\n';
      res.set('Content-Type', 'text/csv; charset=utf-8').set('Content-Disposition', `attachment; filename="payouts-${ev.slug}.csv"`).send(body);
      return undefined;
    }
    return d;
  }));

  // ---- richer metrics (superset of round 1)
  r.get('/host/metrics', h((req) => {
    const ho = needHost(req), g = (sql, ...p) => ctx.get(sql, ...p), pct = (a, b) => (b ? Math.round((a / b) * 1000) / 1000 : null);
    const done = g(`SELECT COUNT(*) n FROM events WHERE host_id=? AND status='completed'`, ho.id).n;
    const cancelled = g(`SELECT COUNT(*) n FROM events WHERE host_id=? AND status='cancelled'`, ho.id).n;
    // Definitions (all in SEATS, completed events only for the headline):
    //   confirmed = seats that were 'sure' when the plan ran (attended + no_show)
    //   fill_rate = confirmed / max_seats      show_up_rate = attended / confirmed
    const t = g(`SELECT COALESCE(SUM(CASE WHEN r.state='attended' THEN r.seats END),0) att, COALESCE(SUM(CASE WHEN r.state IN ('attended','no_show') THEN r.seats END),0) sure FROM registrations r JOIN events e ON e.id=r.event_id WHERE e.host_id=? AND e.status='completed'`, ho.id);
    const cap = g(`SELECT COALESCE(SUM(max_seats),0) c FROM events WHERE host_id=? AND status='completed'`, ho.id).c;
    const rep = g(`SELECT COUNT(*) total, COALESCE(SUM(CASE WHEN n>=2 THEN 1 ELSE 0 END),0) repeaters FROM (SELECT r.user_id, COUNT(DISTINCT r.event_id) n FROM registrations r JOIN events e ON e.id=r.event_id WHERE e.host_id=? AND r.state='attended' GROUP BY r.user_id)`, ho.id);
    const hs = S.hostSummary(ctx, ho.id);
    const money = (evId) => ctx.all(`SELECT amount_paise a, refunded_paise r, forfeited_paise f, status FROM payments WHERE event_id=? AND status IN ('captured','refunded','forfeited')`, evId)
      .reduce((m, p) => ({ collected: m.collected + p.a, refunded: m.refunded + p.r, forfeited: m.forfeited + p.f, held: m.held + (p.status === 'captured' ? p.a - p.r - p.f : 0) }), { collected: 0, refunded: 0, forfeited: 0, held: 0 });
    const evs = ctx.all(`SELECT * FROM events WHERE host_id=? AND status<>'draft' ORDER BY starts_at`, ho.id);
    const rev = { collected: 0, refunded: 0, forfeited: 0, held: 0 }, weeks = new Map();
    const per_event = evs.map((e) => {
      const c = L.counts(ctx, e.id), m = money(e.id);
      for (const k of Object.keys(rev)) rev[k] += m[k];
      const w = weeks.get(weekStart(Date.parse(e.starts_at))) || { week_start: weekStart(Date.parse(e.starts_at)), events: 0, attended: 0, deposits_collected_paise: 0, forfeited_paise: 0 };
      w.events++; w.attended += c.attended; w.deposits_collected_paise += m.collected; w.forfeited_paise += m.forfeited; weeks.set(w.week_start, w);
      const sx = ctx.get(`SELECT COALESCE(SUM(CASE WHEN state='attended' THEN seats END),0) att, COALESCE(SUM(CASE WHEN state='no_show' THEN seats END),0) ns, COALESCE(SUM(CASE WHEN state='sure' THEN seats END),0) sure FROM registrations WHERE event_id=?`, e.id);
      const confirmed = sx.att + sx.ns + sx.sure, done = e.status === 'completed';
      return { event_id: e.id, title: e.title, starts_at: e.starts_at, status: e.status, max_seats: e.max_seats, capacity: e.max_seats, confirmed, sure: confirmed, attended: sx.att, no_show: sx.ns,
        fill_pct: e.max_seats ? Math.round((confirmed / e.max_seats) * 100) : null, show_up_pct: done && confirmed ? Math.round((sx.att / confirmed) * 100) : null };
    });
    return { events_completed: done, events_cancelled: cancelled, attended_total: t.att, confirmed_total: t.sure, capacity_total: cap, fill_rate: pct(t.sure, cap), show_up_rate: pct(t.att, t.sure),
      fill_rate_pct: cap ? Math.round((t.sure / cap) * 100) : null, show_up_rate_pct: t.sure ? Math.round((t.att / t.sure) * 100) : null,
      definitions: { confirmed: 'seats confirmed (sure) when the plan ran = attended + no-show', fill_rate: 'confirmed seats / max seats', show_up_rate: 'attended seats / confirmed seats' },
      repeat_attendee_rate: pct(rep.repeaters, rep.total), unique_attendees: rep.total, followers: hs.followers, avg_rating: hs.avg_rating, basis: 'completed events; seats',
      revenue: { deposits_collected_paise: rev.collected, refunded_paise: rev.refunded, forfeited_paise: rev.forfeited, held_paise: rev.held, net_paise: rev.forfeited },
      per_event, trend_by_week: [...weeks.values()].sort((a, b) => a.week_start.localeCompare(b.week_start)).slice(-12) };
  }));

  // ---- trusted contacts + share links
  const contactView = (c) => ({ id: c.id, name: c.name, phone_masked: maskPhone(c.phone) });
  r.get('/me/trusted-contacts', h((req) => ({ contacts: ctx.all('SELECT * FROM trusted_contacts WHERE user_id=? ORDER BY created_at', need(req).id).map(contactView), max: 3 })));
  r.post('/me/trusted-contacts', h((req, res) => {
    const u = need(req), b = req.body || {};
    const name = typeof b.name === 'string' ? b.name.trim() : '';
    if (!name || name.length > 40) throw err(400, 'VALIDATION', 'name is required (max 40 characters)');
    const phone = normPhone(b.phone);
    if (phone === u.phone) throw err(400, 'VALIDATION', 'Add someone else as your trusted contact');
    if (ctx.get('SELECT 1 x FROM trusted_contacts WHERE user_id=? AND phone=?', u.id, phone)) throw err(409, 'DUPLICATE_CONTACT', 'That person is already a trusted contact');
    if (ctx.get('SELECT COUNT(*) n FROM trusted_contacts WHERE user_id=?', u.id).n >= 3) throw err(409, 'MAX_CONTACTS', 'You can add up to 3 trusted contacts. Remove one first.');
    const id = uuid(); ctx.run('INSERT INTO trusted_contacts(id,user_id,name,phone,created_at) VALUES (?,?,?,?,?)', id, u.id, maskField(name, 'name').text, phone, ctx.nowISO());
    res.status(201); return { contact: contactView(ctx.get('SELECT * FROM trusted_contacts WHERE id=?', id)) };
  }));
  r.delete('/me/trusted-contacts/:id', h((req) => { ctx.run('DELETE FROM trusted_contacts WHERE id=? AND user_id=?', req.params.id, need(req).id); return { ok: true }; }));

  const SHARE_TTL = 6 * HOUR;
  const baseOf = (req) => ctx.baseUrl(req);
  const memberOf = (u, ev) => { const reg = ctx.get('SELECT * FROM registrations WHERE event_id=? AND user_id=?', ev.id, u.id); return (reg && ['sure', 'attended'].includes(reg.state)) || L.isStaff(ctx, ev, u.id); };
  const shareFor = (ev, u) => {
    let sl = ctx.get('SELECT * FROM share_links WHERE event_id=? AND user_id=?', ev.id, u.id);
    if (!sl) { ctx.run('INSERT INTO share_links(token,event_id,user_id,created_at) VALUES (?,?,?,?)', token(12), ev.id, u.id, ctx.nowISO()); sl = ctx.get('SELECT * FROM share_links WHERE event_id=? AND user_id=?', ev.id, u.id); }
    return sl;
  };
  const expiresAt = (ev) => new Date(Date.parse(ev.ends_at) + SHARE_TTL).toISOString();
  r.post('/events/:id/share-plan', h((req) => {
    const u = need(req), ev = resolveEvent(req.params.id);
    L.assertCanView(ctx, ev, u, typeof req.query.t === 'string' ? req.query.t : null);
    if (!memberOf(u, ev)) throw err(403, 'NOT_CONFIRMED', 'Confirm your seat first, then you can share the plan with someone you trust');
    if (ev.status === 'cancelled') throw err(409, 'EVENT_CANCELLED', 'This plan was cancelled');
    const sl = shareFor(ev, u), url = `${baseOf(req)}/s/${sl.token}`;
    const host = ctx.get('SELECT display_name FROM hosts WHERE id=?', ev.host_id);
    const when = new Date(ev.starts_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
    const text = `Hi! I'm going to "${stripUrls(ev.title)}" on ${when}${ev.meeting_point ? ` (meeting point: ${stripUrls(ev.meeting_point)})` : ''}. Host: ${host.display_name}. You can follow my plan live here: ${url}`;
    let to = '';
    if (req.body?.contact_id) { const c = ctx.get('SELECT * FROM trusted_contacts WHERE id=? AND user_id=?', String(req.body.contact_id), u.id); if (!c) throw err(404, 'NOT_FOUND', 'Contact not found'); to = c.phone.replace(/\D/g, ''); }
    return { text, wa_url: `https://wa.me/${to}?text=${encodeURIComponent(text)}`, share_url: url, token: sl.token, expires_at: expiresAt(ev) };
  }));
  r.get('/share/:token', h((req, res) => {
    const sl = ctx.get('SELECT * FROM share_links WHERE token=?', req.params.token);
    res.set('Cache-Control', 'no-store').set('X-Robots-Tag', 'noindex, nofollow').set('Referrer-Policy', 'no-referrer');
    if (!sl) throw err(404, 'SHARE_NOT_FOUND', 'This link is not valid');
    const ev = L.getEvent(ctx, sl.event_id), user = L.getUser(ctx, sl.user_id), exp = ev && expiresAt(ev);
    if (!ev || ctx.nowISO() > exp) throw err(410, 'SHARE_EXPIRED', 'This live link has expired');
    const host = ctx.get('SELECT user_id FROM hosts WHERE id=?', ev.host_id);
    return { event: { title: ev.title, starts_at: ev.starts_at, ends_at: ev.ends_at, area: ev.area, meeting_point: ev.meeting_point, status: ev.status },
      host_first_name: firstName(L.getUser(ctx, host.user_id).name), sharer_first_name: firstName(user.name), expires_at: exp, arrived: { arrived_at: sl.arrived_at, home_at: sl.home_at } };
  }));
  r.post('/events/:id/arrived-safe', h((req) => {
    const u = need(req), ev = resolveEvent(req.params.id), status = req.body?.status;
    if (!['arrived', 'home'].includes(status)) throw err(400, 'VALIDATION', "status must be 'arrived' or 'home'");
    if (!memberOf(u, ev)) throw err(403, 'NOT_CONFIRMED', 'Only people going to this plan can do this');
    const sl = shareFor(ev, u), col = status === 'arrived' ? 'arrived_at' : 'home_at';
    if (!sl[col]) ctx.run(`UPDATE share_links SET ${col}=? WHERE token=?`, ctx.nowISO(), sl.token);
    const contacts = ctx.all('SELECT * FROM trusted_contacts WHERE user_id=?', u.id);
    for (const c of contacts) ctx.run('INSERT INTO outbound_messages(id,user_id,notification_id,channel,template_id,vars,to_phone,status,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      uuid(), u.id, null, 'whatsapp', `chalo_trusted_${status}_v1`, JSON.stringify({ contact: c.name, person: firstName(u.name), event: ev.title }), c.phone, 'queued', ctx.nowISO());
    const row = ctx.get('SELECT arrived_at, home_at FROM share_links WHERE token=?', sl.token);
    return { ok: true, status, notified_contacts: contacts.length, ...row };
  }));
}
