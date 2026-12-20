// Round 5 routes (growth & retention). Mounted from routes.js. Business logic lives in the sibling modules.
import express from 'express';
import { err, uuid, firstName, jparse, maskField } from '../util.js';
import * as L from '../lifecycle.js';
import * as E from '../events.js';
import * as S from '../serializers.js';
import * as C from '../chat.js';
import { MAX_UPLOAD_BYTES } from '../uploads.js';
import * as INV from './invites.js';
import * as REQ from './requests.js';
import * as SER from './series.js';
import * as CREW from './crews.js';
import * as COM from './community.js';
import * as SOC from './social.js';
import * as MISC from './misc.js';
import { importText } from './import_text.js';
import { lintDraft } from './lint.js';
import { parseNl } from './nl.js';
import { measureJson } from '../jsonguard.js';

export { parseNl };
/** Reject oversized drafts BEFORE any regex work: <= 20k characters of text in total, <= 5k per field. */
export const LINT_MAX_TOTAL = 20000, LINT_MAX_FIELD = 5000;
function assertDraftSize(d) {
  try { measureJson(d, { maxString: LINT_MAX_FIELD, maxTotal: LINT_MAX_TOTAL, maxNodes: 500, maxDepth: 4 }); }
  catch (e) { throw err(e.status === 400 ? 400 : 413, e.status === 400 ? 'VALIDATION' : 'TOO_LARGE', 'draft is too large: at most 20000 characters in total, 5000 per field'); }
}
/** async-safe wrapper (Express 5 forwards rejected promises to the error middleware) */
const ha = (fn) => async (req, res, next) => { try { const r = await fn(req, res, next); if (r !== undefined && !res.headersSent) res.json(r); } catch (e) { next(e); } };

export function mountRound5(r, { ctx, h, need, needHost, needAdmin, staffEvent, resolveEvent, hostOf, tokenOf }) {
  const viewEvent = (req) => { const ev = resolveEvent(req.params.id); L.assertCanView(ctx, ev, req.user, tokenOf(req)); return ev; };
  const hostRow = (req) => needHost(req);
  const cardOf = (req) => (e) => S.eventCard(ctx, e, req.user);

  // ---- 1. bring-one
  r.post('/events/:id/invite-friend', h((req, res) => { const u = need(req), ev = viewEvent(req); const out = INV.createInvite(ctx, u, ev, ctx.baseUrl(req)); res.status(201); return out; }));
  r.get('/host/events/:id/invite-stats', h((req) => ({ event_id: staffEvent(req).id, ...INV.inviteStats(ctx, { eventId: staffEvent(req).id }) })));
  r.get('/host/growth-metrics', h((req) => {
    const ho = hostRow(req);
    return { ...INV.inviteStats(ctx, { hostId: ho.id }), requests: { fulfilled: ctx.get(`SELECT COUNT(*) n FROM plan_requests WHERE fulfilled_by_host=?`, ho.id).n },
      followers: SOC.followersSummary(ctx, ho), thanks: SOC.hostThanks(ctx, ho), reliability: S.hostSummary(ctx, ho.id).reliability, counts_basis: 'attended' };
  }));
  r.get('/admin/growth-metrics', h((req) => { needAdmin(req); return { ...INV.inviteStats(ctx), requests: { open: ctx.get(`SELECT COUNT(*) n FROM plan_requests WHERE status='open' AND hidden=0`).n, fulfilled: ctx.get(`SELECT COUNT(*) n FROM plan_requests WHERE status='fulfilled'`).n },
    crews: ctx.get(`SELECT COUNT(*) n FROM crews WHERE status='active'`).n, communities: ctx.get('SELECT COUNT(*) n FROM communities').n }; }));

  // ---- 2. plan requests
  r.post('/requests', h((req, res) => { const u = need(req); const row = REQ.createRequest(ctx, u, req.body || {}); res.status(201); return { request: REQ.requestView(ctx, row, u) }; }));
  r.get('/requests', h((req) => REQ.listRequests(ctx, req.user, req.query)));
  r.get('/me/requests', h((req) => { const u = need(req); return { requests: ctx.all('SELECT * FROM plan_requests WHERE user_id=? ORDER BY created_at DESC', u.id).map((x) => REQ.requestView(ctx, x, u)) }; }));
  r.post('/requests/:id/plusone', h((req) => ({ request: REQ.plusOne(ctx, need(req), req.params.id) })));
  r.delete('/requests/:id/plusone', h((req) => ({ request: REQ.withdrawPlusOne(ctx, need(req), req.params.id) })));
  r.post('/requests/:id/report', h((req) => REQ.reportRequest(ctx, need(req), req.params.id, req.body?.reason)));
  r.post('/requests/:id/accept', h((req) => { const u = need(req); const out = REQ.accept(ctx, u, req.params.id); const ev = L.getEvent(ctx, out.registration.event_id); return { registration: S.regView(ctx, out.registration, ev), progress: S.progress(ctx, ev), event_id: ev.id }; }));
  r.get('/host/requests', h((req) => { hostRow(req); const out = REQ.listRequests(ctx, req.user, { ...req.query, status: req.query.status || 'open' }); return { ...out, requests: out.requests.map((x) => ({ ...x, demand: { plus_count: x.plus_count } })) }; }));
  r.post('/host/requests/:id/fulfil', h((req, res) => { const ho = hostRow(req); const out = REQ.fulfil(ctx, ho, req.user, req.params.id, req.body || {}); res.status(201); return { event: S.eventDetail(ctx, out.event, req.user), warnings: out.warnings, request: out.request }; }));
  r.get('/admin/requests', h((req) => { needAdmin(req); return REQ.adminList(ctx, req.query.status); }));
  r.post('/admin/requests/:id/restore', h((req) => { const a = needAdmin(req); const rq = ctx.get('SELECT * FROM plan_requests WHERE id=?', req.params.id); if (!rq) throw err(404, 'REQUEST_NOT_FOUND', 'Request not found'); ctx.run('UPDATE plan_requests SET hidden=0 WHERE id=?', rq.id); L.audit(ctx, a.id, 'request.restore', 'request', rq.id, null); return { ok: true, hidden: false }; }));
  r.post('/admin/requests/:id/hide', h((req) => { const a = needAdmin(req); const rq = ctx.get('SELECT * FROM plan_requests WHERE id=?', req.params.id); if (!rq) throw err(404, 'REQUEST_NOT_FOUND', 'Request not found');
    const hidden = req.body?.hidden !== false; ctx.run('UPDATE plan_requests SET hidden=? WHERE id=?', hidden ? 1 : 0, rq.id); L.audit(ctx, a.id, 'request.hide', 'request', rq.id, { hidden }); return { ok: true, hidden }; }));

  // ---- 3. series, holds, run again, templates
  r.post('/host/series', h((req, res) => { const ho = hostRow(req); const out = SER.createSeries(ctx, ho, req.user, req.body || {}); res.status(201); return { series: out.series, events: out.events.map((e) => S.eventDetail(ctx, e, req.user)), warnings: out.warnings }; }));
  r.get('/host/series', h((req) => { const ho = hostRow(req); return { series: ctx.all('SELECT * FROM event_series WHERE host_id=? ORDER BY created_at DESC', ho.id).map((s) => ({ ...SER.seriesView(ctx, s),
    occurrences: ctx.all('SELECT * FROM events WHERE series_id=? ORDER BY series_index, starts_at', s.id).map((e) => ({ id: e.id, slug: e.slug, index: e.series_index, starts_at: e.starts_at, status: e.status, series_state: e.series_state, auto_publish_at: e.auto_publish_at })) })) }; }));
  r.get('/series/:id', h((req) => {
    const s = ctx.get('SELECT * FROM event_series WHERE id=?', req.params.id); if (!s) throw err(404, 'SERIES_NOT_FOUND', 'Series not found');
    const occ = ctx.all(`SELECT * FROM events WHERE series_id=? AND status IN ('published','confirmed','full','running','completed') AND visibility='public' ORDER BY starts_at`, s.id).filter((e) => L.canView(ctx, e, req.user, null)).map(cardOf(req));
    const ownerView = !!req.user && (!!req.user.is_admin || !!ctx.get('SELECT 1 x FROM hosts h WHERE h.id=? AND (h.user_id=? OR EXISTS (SELECT 1 FROM host_members m WHERE m.host_id=h.id AND m.user_id=?))', s.host_id, req.user.id, req.user.id));
    if (!occ.length && !ownerView) throw err(404, 'SERIES_NOT_FOUND', 'Series not found'); // nothing visible to this viewer: do not leak the series title
    return { series: SER.seriesView(ctx, s), occurrences: occ, holds_available: occ.some((o) => !['completed', 'running'].includes(o.status)) || ctx.get(`SELECT COUNT(*) n FROM events WHERE series_id=? AND status='draft'`, s.id).n > 0,
      my_hold: req.user ? SER.myHold(ctx, req.user, s.id) : null, max_holds: SER.MAX_HOLDS };
  }));
  r.post('/series/:id/hold', h((req) => SER.holdSpots(ctx, need(req), req.params.id, req.body?.count)));
  r.delete('/series/:id/hold', h((req) => SER.releaseHold(ctx, need(req), req.params.id)));
  r.get('/me/holds', h((req) => { const u = need(req); return { holds: SER.myHolds(ctx, u).map((sid) => ({ series: SER.seriesView(ctx, ctx.get('SELECT * FROM event_series WHERE id=?', sid)), ...SER.myHold(ctx, u, sid) })), max_holds: SER.MAX_HOLDS }; }));
  r.post('/host/events/:id/series-confirm', h((req) => { const ev = staffEvent(req, true); const out = SER.seriesConfirm(ctx, req.user, ev); return { event: S.eventDetail(ctx, out.event, req.user), warnings: out.warnings }; }));
  r.post('/host/events/:id/series-skip', h((req) => SER.seriesSkip(ctx, staffEvent(req, true))));
  r.post('/host/events/:id/run-again', h((req, res) => { const ev = staffEvent(req, true); const out = SER.runAgain(ctx, req.user, ev, req.body || {}); res.status(201); return { event: S.eventDetail(ctx, out.event, req.user), warnings: out.warnings, priority_invited: out.priority_invited }; }));
  r.post('/host/events/:id/save-template', h((req, res) => { const ev = staffEvent(req, true), ho = hostRow(req); const t = SER.saveTemplate(ctx, ho, ev, req.body?.name); res.status(201); return { template: t }; }));
  r.get('/host/templates', h((req) => { const ho = hostRow(req); return { templates: ctx.all('SELECT * FROM event_templates WHERE host_id=? ORDER BY created_at DESC', ho.id).map(SER.templateView) }; }));
  r.post('/host/templates/:id/create-event', h((req, res) => { const ho = hostRow(req); const t = ctx.get('SELECT * FROM event_templates WHERE id=? AND host_id=?', req.params.id, ho.id); if (!t) throw err(404, 'NOT_FOUND', 'Template not found');
    const out = SER.createFromTemplate(ctx, ho, t, req.body || {}); res.status(201); return { event: S.eventDetail(ctx, out.event, req.user), warnings: out.warnings }; }));
  r.delete('/host/templates/:id', h((req) => { const ho = hostRow(req); const n = ctx.run('DELETE FROM event_templates WHERE id=? AND host_id=?', req.params.id, ho.id).changes; if (!n) throw err(404, 'NOT_FOUND', 'Template not found'); return { deleted: true }; }));

  // ---- 4. crews
  r.get('/me/crews', h((req) => CREW.myCrews(ctx, need(req))));
  r.post('/crews/:id/accept', h((req) => ({ crew: CREW.acceptCrew(ctx, need(req), req.params.id, req.body?.name) })));
  r.post('/crews/:id/decline', h((req) => CREW.declineCrew(ctx, need(req), req.params.id)));
  r.post('/crews/:id/leave', h((req) => CREW.leaveCrew(ctx, need(req), req.params.id)));
  r.patch('/crews/:id', h((req) => ({ crew: CREW.renameCrew(ctx, need(req), req.params.id, req.body?.name) })));
  r.post('/crews/:id/propose-plan', h((req, res) => { const out = CREW.proposePlan(ctx, need(req), req.params.id, req.body); res.status(201); return out; }));
  r.post('/crews/:id/invite-to-event', h((req) => { const u = need(req); if (req.body?.event_id != null && typeof req.body.event_id !== 'string') throw err(400, 'VALIDATION', 'event_id must be text'); const ev = resolveEvent(req.body?.event_id || ''); L.assertCanView(ctx, ev, u, null); return CREW.inviteToEvent(ctx, u, req.params.id, ev); }));
  r.get('/admin/crews', h((req) => { needAdmin(req); return CREW.adminCrews(ctx); }));
  r.post('/admin/crews/:id/dissolve', h((req) => { const a = needAdmin(req); const c = ctx.get('SELECT * FROM crews WHERE id=?', req.params.id); if (!c) throw err(404, 'CREW_NOT_FOUND', 'Crew not found'); L.audit(ctx, a.id, 'crew.dissolve', 'crew', c.id, null); return CREW.dissolveCrew(ctx, c, 'admin'); }));

  // ---- 5. followers & regulars
  r.get('/host/followers-summary', h((req) => SOC.followersSummary(ctx, hostRow(req))));
  r.post('/host/events/:id/same-again', h((req) => { const ev = staffEvent(req, true); return SOC.sameAgain(ctx, hostRow(req), ev, { early_access: !!req.body?.early_access }); }));
  r.post('/hosts/:handle/follow/preferences', h((req) => { const u = need(req); const ho = ctx.get('SELECT id FROM hosts WHERE handle=?', req.params.handle); if (!ho) throw err(404, 'NOT_FOUND', 'Host not found'); return SOC.followPrefs(ctx, u, ho, req.body || {}); }));

  // ---- 7. communities, 8. shelves + nudges
  r.get('/communities', h((req) => COM.listCommunities(ctx, req.user, req.query)));
  r.get('/communities/:slug', h((req) => COM.communityDetail(ctx, req.user, req.params.slug, ctx.baseUrl(req), (e) => S.eventCard(ctx, e, req.user))));
  r.post('/communities/:slug/join', h((req) => COM.joinCommunity(ctx, need(req), req.params.slug, true)));
  r.delete('/communities/:slug/join', h((req) => COM.joinCommunity(ctx, need(req), req.params.slug, false)));
  r.get('/shelves', h((req) => COM.shelves(ctx, req.user, req.query, (e) => S.eventCard(ctx, e, req.user))));
  r.get('/host/nudges', h((req) => COM.hostNudges(ctx, hostRow(req))));

  // ---- 11. smart paste, 14. lint
  r.post('/host/events/import-text', ha(async (req) => {
    hostRow(req);
    const text = req.body?.text;
    if (typeof text === 'string' && text.length > 6000) throw err(413, 'TOO_LARGE', 'text must be at most 6000 characters');
    if (typeof text !== 'string' || text.trim().length < 10) throw err(400, 'VALIDATION', 'text required (10 to 6000 characters)');
    return importText(text, { nowMs: ctx.nowMs(), env: ctx.env });
  }));
  r.post('/host/events/lint', h((req) => { hostRow(req); const d = req.body?.draft; if (!d || typeof d !== 'object' || Array.isArray(d)) throw err(400, 'VALIDATION', 'draft object required'); assertDraftSize(d); return lintDraft(d); }));
  r.get('/admin/flagged-events', h((req) => { needAdmin(req);
    const rows = ctx.all(`SELECT * FROM events WHERE risk_flags IS NOT NULL AND risk_dismissed=0 AND status<>'cancelled' ORDER BY created_at DESC LIMIT 200`);
    return { events: rows.map((e) => ({ id: e.id, slug: e.slug, title: e.title, status: e.status, host: S.hostSummary(ctx, e.host_id) && { handle: ctx.get('SELECT handle FROM hosts WHERE id=?', e.host_id).handle }, flags: jparse(e.risk_flags, []), starts_at: e.starts_at })), count: rows.length }; }));
  r.post('/admin/flagged-events/:id/dismiss', h((req) => { const a = needAdmin(req); const ev = L.getEvent(ctx, req.params.id); if (!ev) throw err(404, 'EVENT_NOT_FOUND', 'Event not found'); ctx.run('UPDATE events SET risk_dismissed=1 WHERE id=?', ev.id); L.audit(ctx, a.id, 'event.flag_dismiss', 'event', ev.id, null); return { ok: true }; }));

  // ---- 12. card, 18. translate, 13. catch me up
  r.get('/events/:id/card', h((req) => MISC.inviteCard(ctx, viewEvent(req), req.user, ctx.baseUrl(req))));
  r.get('/events/:id/translate', ha(async (req) => MISC.translateEvent(ctx, viewEvent(req), String(req.query.lang || ''))));
  r.get('/rooms/:id/catchup', h((req) => { const u = need(req); const room = C.getRoom(ctx, req.params.id); C.membership(ctx, room.id, u.id); return MISC.catchUp(ctx, room, u, Math.max(0, parseInt(req.query.after, 10) || 0)); }));

  // ---- 16. thanks, 17. memories + album
  r.post('/events/:id/thanks', h((req, res) => { const u = need(req); const out = SOC.sendThanks(ctx, u, resolveEvent(req.params.id), req.body || {}); res.status(201); return out; }));
  r.get('/me/thanks', h((req) => SOC.myThanks(ctx, need(req))));
  r.get('/host/thanks', h((req) => SOC.hostThanks(ctx, hostRow(req))));
  r.get('/me/memories', h((req) => SOC.myMemories(ctx, need(req))));
  r.post('/events/:id/album', (req, _res, next) => { try { need(req); next(); } catch (e) { next(e); } }, express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: MAX_UPLOAD_BYTES }),
    h((req, res) => { const u = need(req); const out = SOC.uploadAlbumPhoto(ctx, u, resolveEvent(req.params.id), req.body, req.headers['content-type']); res.status(201); return out; }));
  r.get('/events/:id/album', h((req) => SOC.listAlbum(ctx, need(req), resolveEvent(req.params.id))));
  r.delete('/album/photos/:id', h((req) => SOC.removeAlbumPhoto(ctx, need(req), req.params.id)));
  r.post('/album/photos/:id/report', h((req) => SOC.reportAlbumPhoto(ctx, need(req), req.params.id, req.body?.reason)));
  r.post('/album/photos/:id/appeal', h((req) => SOC.appealAlbumPhoto(ctx, need(req), req.params.id)));
  r.post('/admin/album-photos/:id/restore', h((req) => SOC.restoreAlbumPhoto(ctx, needAdmin(req), req.params.id)));
  r.post('/admin/album-photos/:id/hide', h((req) => SOC.hideAlbumPhoto(ctx, needAdmin(req), req.params.id)));
  r.get('/admin/album-reports', h((req) => { needAdmin(req); return SOC.adminAlbumReports(ctx); }));
}
