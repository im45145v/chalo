// Final persona round: host verification requests, grouped admin reports, admin notes + audit log view.
import { err, uuid, firstName } from './util.js';
import * as L from './lifecycle.js';
import * as S from './serializers.js';
import { maskSensitive } from '../shared/mask.js';

export const NOTE_MAX = 300;
export const VREQ_NOTE_MAX = 500;
export const VREQ_MAX_PER_30D = 3;

/** Required short admin note: trimmed, 1..300 chars, contact details masked. */
export function requireNote(v, field = 'note') {
  if (typeof v !== 'string' || !v.trim()) throw err(400, 'NOTE_REQUIRED', `Add a short ${field} (1-${NOTE_MAX} characters) explaining this action`);
  if (v.trim().length > NOTE_MAX) throw err(400, 'NOTE_TOO_LONG', `${field} must be at most ${NOTE_MAX} characters`);
  return maskSensitive(v.trim()).text;
}

export function completionStats(ctx, hostId) {
  const done = ctx.get(`SELECT COUNT(*) n FROM events WHERE host_id=? AND status='completed'`, hostId).n;
  const cancelled = ctx.get(`SELECT COUNT(*) n FROM events WHERE host_id=? AND status='cancelled' AND published_at IS NOT NULL`, hostId).n;
  return { events_hosted: done, completion_rate: done + cancelled ? Math.round((done / (done + cancelled)) * 100) / 100 : null };
}
function reportCountForHost(ctx, ho) {
  const n = (sql, ...p) => ctx.get(sql, ...p).n;
  return n(`SELECT COUNT(*) n FROM reports WHERE (target_type='event' AND target_id IN (SELECT id FROM events WHERE host_id=?)) OR (target_type='user' AND target_id=?)`, ho.id, ho.user_id);
}

const vreqView = (ctx, v, { admin = false } = {}) => {
  const ho = ctx.get('SELECT * FROM hosts WHERE id=?', v.host_id);
  const base = { id: v.id, status: v.status, note: v.note, tier: v.tier, decision_note: v.decision_note, created_at: v.created_at, decided_at: v.decided_at };
  if (!admin) return base;
  return { ...base, host: ho && { id: ho.id, handle: ho.handle, display_name: ho.display_name, verified: !!ho.verified, tier: ho.tier, city_id: ho.city_id },
    ...completionStats(ctx, v.host_id), report_count: ho ? reportCountForHost(ctx, ho) : 0 };
};

export function mountRound6(r, { ctx, h, need, needHost, needAdmin }) {
  // ---- host verification requests
  r.post('/host/verification-request', h((req, res) => {
    const ho = needHost(req), b = req.body || {};
    if (b.note !== undefined && b.note !== null && typeof b.note !== 'string') throw err(400, 'VALIDATION', 'note must be text');
    const note = typeof b.note === 'string' ? b.note.trim() : '';
    if (note.length > VREQ_NOTE_MAX) throw err(400, 'NOTE_TOO_LONG', `note must be at most ${VREQ_NOTE_MAX} characters`);
    if (ho.verified && ho.tier !== 'T0') throw err(409, 'ALREADY_VERIFIED', 'Your host profile is already verified');
    if (ctx.get(`SELECT 1 x FROM verification_requests WHERE host_id=? AND status='pending'`, ho.id)) throw err(409, 'REQUEST_OPEN', 'You already have a verification request waiting for review');
    const since = new Date(ctx.nowMs() - 30 * 86400000).toISOString();
    if (ctx.get('SELECT COUNT(*) n FROM verification_requests WHERE host_id=? AND created_at>?', ho.id, since).n >= VREQ_MAX_PER_30D)
      throw err(429, 'VERIFICATION_RATE_LIMITED', `You can send at most ${VREQ_MAX_PER_30D} verification requests in 30 days`);
    const id = uuid();
    ctx.run('INSERT INTO verification_requests(id,host_id,note,created_at) VALUES (?,?,?,?)', id, ho.id, note ? maskSensitive(note).text : null, ctx.nowISO());
    L.audit(ctx, req.user.id, 'host.verification_request', 'host', ho.id, { request_id: id });
    res.status(201);
    return { request: vreqView(ctx, ctx.get('SELECT * FROM verification_requests WHERE id=?', id)) };
  }));
  r.get('/host/verification-request', h((req) => {
    const ho = needHost(req);
    const v = ctx.get('SELECT * FROM verification_requests WHERE host_id=? ORDER BY created_at DESC, rowid DESC LIMIT 1', ho.id);
    return { request: v ? vreqView(ctx, v) : null, verified: !!ho.verified, tier: ho.tier };
  }));

  // ---- admin: verification requests (pending first)
  r.get('/admin/verification-requests', h((req) => {
    needAdmin(req); const st = req.query.status;
    const where = ['pending', 'approved', 'rejected'].includes(st) ? 'WHERE status=?' : '';
    const rows = ctx.all(`SELECT * FROM verification_requests ${where} ORDER BY (status='pending') DESC, created_at ${where ? 'DESC' : 'ASC'} LIMIT 200`, ...(where ? [st] : []));
    const requests = rows.map((v) => vreqView(ctx, v, { admin: true }));
    return { requests, pending: requests.filter((x) => x.status === 'pending').length, count: requests.length };
  }));
  r.post('/admin/verification-requests/:id/decide', h((req) => {
    const a = needAdmin(req), v = ctx.get('SELECT * FROM verification_requests WHERE id=?', req.params.id);
    if (!v) throw err(404, 'NOT_FOUND', 'Request not found');
    const action = req.body?.action; if (!['approve', 'reject'].includes(action)) throw err(400, 'VALIDATION', 'action approve|reject');
    const note = requireNote(req.body?.note);
    if (v.status !== 'pending') throw err(409, 'ALREADY_DECIDED', 'This request was already decided');
    const tier = req.body?.tier || 'T1'; if (!['T0', 'T1', 'T2'].includes(tier)) throw err(400, 'VALIDATION', 'tier T0|T1|T2');
    L.tx(ctx, () => {
      ctx.run('UPDATE verification_requests SET status=?, tier=?, decision_note=?, decided_by=?, decided_at=? WHERE id=?', action === 'approve' ? 'approved' : 'rejected', action === 'approve' ? tier : null, note, a.id, ctx.nowISO(), v.id);
      if (action === 'approve') ctx.run('UPDATE hosts SET verified=1, tier=? WHERE id=?', tier, v.host_id);
      L.audit(ctx, a.id, action === 'approve' ? 'host.verify' : 'host.verification_rejected', 'host', v.host_id, { request_id: v.id, tier: action === 'approve' ? tier : null, note });
      const ho = ctx.get('SELECT * FROM hosts WHERE id=?', v.host_id);
      L.notify(ctx, ho.user_id, 'verification', action === 'approve' ? 'You are verified' : 'Verification not approved', action === 'approve' ? 'Your host profile now shows the verified badge.' : `We could not verify your profile yet: ${note}`, null, { request_id: v.id });
    });
    return { request: vreqView(ctx, ctx.get('SELECT * FROM verification_requests WHERE id=?', v.id), { admin: true }), host: S.hostSummary(ctx, v.host_id) };
  }));

  // ---- admin: reports grouped by target
  const eventIdOf = (type, id) => {
    if (type === 'event') return id;
    if (type === 'message') { const m = ctx.get('SELECT room_id FROM messages WHERE id=?', id); return (m && ctx.get('SELECT event_id FROM chat_rooms WHERE id=?', m.room_id)?.event_id) || null; }
    if (type === 'room') return ctx.get('SELECT event_id FROM chat_rooms WHERE id=?', id)?.event_id || null;
    return null;
  };
  const targetSummary = (type, id) => {
    if (type === 'event') { const e = L.getEvent(ctx, id); return e && { id: e.id, title: e.title, status: e.status, host_id: e.host_id }; }
    if (type === 'user') return S.publicUser(L.getUser(ctx, id));
    if (type === 'message') { const m = ctx.get('SELECT * FROM messages WHERE id=?', id); return m && { body: m.body, user: S.publicUser(L.getUser(ctx, m.user_id)) }; }
    if (type === 'room') { const rm = ctx.get('SELECT * FROM chat_rooms WHERE id=?', id); return rm && { room_id: rm.id, crew_id: rm.crew_id || null, kind: rm.crew_id ? 'crew' : 'event' }; }
    return null;
  };
  const groupedReports = (status) => {
    const rows = ctx.all('SELECT * FROM reports WHERE status=? ORDER BY created_at DESC LIMIT 1000', status);
    const map = new Map();
    for (const x of rows) {
      const k = x.target_type + ':' + x.target_id; let g = map.get(k);
      if (!g) { g = { target_type: x.target_type, target_id: x.target_id, status, report_count: 0, _reporters: new Set(), _reasons: new Map(), report_ids: [], last_reported_at: x.created_at, first_reported_at: x.created_at }; map.set(k, g); }
      g.report_count++; g._reporters.add(x.reporter_id); g.report_ids.push(x.id); g.first_reported_at = x.created_at;
      const rs = x.reason.trim().slice(0, 200); g._reasons.set(rs, (g._reasons.get(rs) || 0) + 1);
    }
    const groups = [...map.values()].map(({ _reporters, _reasons, ...g }) => ({ ...g, reporter_count: _reporters.size,
      reasons: [..._reasons.entries()].sort((a, b) => b[1] - a[1]).map(([reason, count]) => ({ reason, count })),
      event_id: eventIdOf(g.target_type, g.target_id), target: targetSummary(g.target_type, g.target_id) }));
    groups.sort((a, b) => b.reporter_count - a.reporter_count || b.last_reported_at.localeCompare(a.last_reported_at));
    return groups;
  };
  r.get('/admin/reports/grouped', h((req) => { needAdmin(req); const groups = groupedReports(req.query.status || 'open'); return { groups, count: groups.length }; }));
  // resolve every open report on one target at once
  r.post('/admin/reports/group-resolve', h((req) => {
    const a = needAdmin(req), b = req.body || {};
    if (!['message', 'user', 'event', 'room'].includes(b.target_type) || typeof b.target_id !== 'string') throw err(400, 'VALIDATION', 'target_type and target_id required');
    const action = b.action; if (!['dismiss', 'warn', 'cancel_event'].includes(action)) throw err(400, 'VALIDATION', 'action dismiss|warn|cancel_event');
    const note = action === 'dismiss' && !(typeof b.note === 'string' && b.note.trim()) ? null : requireNote(b.note);
    const open = ctx.all(`SELECT id FROM reports WHERE status='open' AND target_type=? AND target_id=?`, b.target_type, b.target_id);
    if (!open.length) throw err(404, 'NOT_FOUND', 'No open reports for this target');
    L.tx(ctx, () => {
      if (action === 'cancel_event' && b.target_type === 'event') L.cancelEvent(ctx, b.target_id, { reason: 'admin_action', byHost: true, actor: a.id });
      for (const x of open) ctx.run(`UPDATE reports SET status='resolved', resolution=?, resolved_at=? WHERE id=?`, action + (note ? ': ' + note : ''), ctx.nowISO(), x.id);
      L.audit(ctx, a.id, 'report.resolve_group', b.target_type, b.target_id, { action, note, resolved: open.length });
    });
    return { ok: true, resolved: open.length };
  }));

  // ---- admin: audit log (read-only)
  r.get('/admin/audit-log', h((req) => {
    needAdmin(req); const conds = [], vals = [];
    if (typeof req.query.target_type === 'string') { conds.push('target_type=?'); vals.push(req.query.target_type); }
    if (typeof req.query.target_id === 'string') { conds.push('target_id=?'); vals.push(req.query.target_id); }
    if (typeof req.query.action === 'string') { conds.push('action=?'); vals.push(req.query.action); }
    const lim = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const rows = ctx.all(`SELECT * FROM audit_log ${conds.length ? 'WHERE ' + conds.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`, ...vals, lim);
    return { entries: rows.map((x) => ({ id: x.id, actor: x.actor, actor_name: x.actor && L.getUser(ctx, x.actor) ? firstName(L.getUser(ctx, x.actor).name) : null, action: x.action, target_type: x.target_type, target_id: x.target_id, meta: x.meta ? JSON.parse(x.meta) : null, created_at: x.created_at })) };
  }));
}
