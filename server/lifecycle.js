// Single source of truth for event + registration state transitions, seat counting,
// deadlines, waitlist, refunds. All mutating flows run in BEGIN IMMEDIATE transactions.
import { err, uuid, token, jparse, inr, firstName, HOUR, ageFromDob, istWhen } from './util.js';
import * as pay from './payments.js';
import { queueOutbound } from './outbound.js';
import { renderNotification } from '../shared/i18n.js';
import { stripUrls } from '../shared/mask.js';
import crypto from 'node:crypto';

export const OPEN_EVENT = ['published', 'confirmed', 'full'];
export const ACTIVE_REG = ['maybe', 'sure', 'waitlist', 'pending_approval'];

export const EVENT_TRANSITIONS = {
  draft: ['published', 'cancelled'],
  published: ['confirmed', 'full', 'cancelled'],
  confirmed: ['published', 'full', 'running', 'cancelled'],
  full: ['confirmed', 'published', 'running', 'cancelled'],
  running: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};
export const REG_TRANSITIONS = {
  none: ['maybe', 'waitlist', 'pending_approval'],
  pending_approval: ['maybe', 'rejected', 'cancelled'],
  maybe: ['sure', 'waitlist', 'cancelled'],
  waitlist: ['sure', 'cancelled'],
  sure: ['attended', 'no_show', 'cancelled', 'refunded'],
  cancelled: ['maybe', 'pending_approval', 'waitlist'],
  no_show: ['attended'], // only via an admin-accepted "I attended" claim
  rejected: [], attended: [], refunded: [],
};
export const canEventTransition = (from, to) => (EVENT_TRANSITIONS[from] || []).includes(to);
export const canRegTransition = (from, to) => (REG_TRANSITIONS[from] || []).includes(to);

export function tx(ctx, fn) {
  if (ctx.txDepth > 0) return fn();
  ctx.db.exec('BEGIN IMMEDIATE');
  ctx.txDepth = 1;
  try { const r = fn(); ctx.db.exec('COMMIT'); ctx.txDepth = 0; return r; }
  catch (e) { ctx.txDepth = 0; try { ctx.db.exec('ROLLBACK'); } catch {} throw e; }
}

export const getEvent = (ctx, id) => ctx.get('SELECT * FROM events WHERE id=?', id);
export const getReg = (ctx, id) => ctx.get('SELECT * FROM registrations WHERE id=?', id);
export const getUser = (ctx, id) => ctx.get('SELECT * FROM users WHERE id=?', id);
const mustEvent = (ctx, id) => { const e = getEvent(ctx, id); if (!e) throw err(404, 'EVENT_NOT_FOUND', 'Event not found'); return e; };

export function audit(ctx, actor, action, type, id, meta) {
  ctx.run('INSERT INTO audit_log(actor,action,target_type,target_id,meta,created_at) VALUES (?,?,?,?,?,?)', actor, action, type, id, meta ? JSON.stringify(meta) : null, ctx.nowISO());
}
const cleanVars = (vars) => (vars ? Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, typeof v === 'string' ? stripUrls(v) : v])) : vars);
/** Growth / social nudges: capped per recipient per day. Transactional types (payments, cancellations, reminders...) are never capped. */
export const NON_TRANSACTIONAL = new Set(['same_again', 'run_again', 'request_fulfilled', 'request_expired', 'crew_offer', 'crew_event_invite', 'thanks', 'invite_joined']);
export const DAILY_NUDGE_BUDGET = 5;
function insertNotification(ctx, userId, type, title, body, eventId, data, template, vars) {
  if (NON_TRANSACTIONAL.has(type)) {
    const ph = [...NON_TRANSACTIONAL].map(() => '?').join(',');
    if (ctx.get(`SELECT COUNT(*) n FROM notifications WHERE user_id=? AND type IN (${ph}) AND created_at>?`, userId, ...NON_TRANSACTIONAL, new Date(ctx.nowMs() - 24 * 3600000).toISOString()).n >= DAILY_NUDGE_BUDGET) return null;
  }
  title = title == null ? title : stripUrls(title); body = body == null ? body : stripUrls(body); vars = cleanVars(vars); // no links in notifications, ever
  const id = uuid();
  const user = getUser(ctx, userId);
  const channels = queueOutbound(ctx, user, id, type, vars || null);
  ctx.run('INSERT INTO notifications(id,user_id,type,title,body,event_id,data,created_at,template,vars,channels) VALUES (?,?,?,?,?,?,?,?,?,?,?)', id, userId, type, title, body, eventId || null,
    data ? JSON.stringify(data) : null, ctx.nowISO(), template || null, vars ? JSON.stringify(vars) : null, JSON.stringify(channels));
  return id;
}
export function notify(ctx, userId, type, title, body, eventId, data) {
  return insertNotification(ctx, userId, type, title, body, eventId, data, null, null);
}
/** Templated notification: English is stored, other locales are rendered at read time from (type, vars). */
export function notifyT(ctx, userId, type, vars, eventId, data) {
  vars = cleanVars(vars);
  const r = renderNotification(type, 'en', vars);
  return insertNotification(ctx, userId, type, r.title, r.body, eventId, data, type, vars);
}

export function transitionEvent(ctx, eventId, to, extra = {}) {
  const ev = mustEvent(ctx, eventId);
  if (ev.status === to) return ev;
  if (!canEventTransition(ev.status, to)) throw err(409, 'ILLEGAL_EVENT_TRANSITION', `Event cannot go ${ev.status} -> ${to}`);
  ctx.run('UPDATE events SET status=?, updated_at=? WHERE id=?', to, ctx.nowISO(), eventId);
  audit(ctx, extra.actor || 'system', 'event.' + to, 'event', eventId, { from: ev.status, reason: extra.reason });
  return getEvent(ctx, eventId);
}
export function transitionReg(ctx, reg, to, patch = {}) {
  if (!canRegTransition(reg.state, to)) throw err(409, 'ILLEGAL_REG_TRANSITION', `Registration cannot go ${reg.state} -> ${to}`);
  const sets = ['state=?', 'updated_at=?'], vals = [to, ctx.nowISO()];
  for (const [k, v] of Object.entries(patch)) { sets.push(`${k}=?`); vals.push(v); }
  ctx.run(`UPDATE registrations SET ${sets.join(',')} WHERE id=?`, ...vals, reg.id);
  return getReg(ctx, reg.id);
}

// ---------- counting ----------
export function counts(ctx, evId) {
  const m = {};
  for (const r of ctx.all('SELECT state, COUNT(*) n, SUM(seats) s FROM registrations WHERE event_id=? GROUP BY state', evId)) m[r.state] = r;
  const n = (s) => (m[s] && m[s].n) || 0, seats = (s) => (m[s] && m[s].s) || 0;
  const held = ctx.get(`SELECT COALESCE(SUM(seats),0) s FROM registrations WHERE event_id=? AND state='waitlist' AND claim_expires_at>?`, evId, ctx.nowISO()).s;
  return { sure: seats('sure') + seats('attended'), maybe: n('maybe'), waitlist: n('waitlist'), pending: n('pending_approval'), held,
    attended: n('attended'), no_show: n('no_show') };
}
export function menSeats(ctx, evId) {
  return ctx.get(`SELECT COALESCE(SUM(r.seats),0) s FROM registrations r JOIN users u ON u.id=r.user_id
    WHERE r.event_id=? AND r.state IN ('sure','attended') AND u.gender='male'`, evId).s;
}
export function availableSeats(ctx, ev, excludeRegId) {
  const c = counts(ctx, ev.id);
  let held = c.held;
  if (excludeRegId) { const r = getReg(ctx, excludeRegId); if (r && r.state === 'waitlist' && r.claim_expires_at > ctx.nowISO()) held -= r.seats; }
  return ev.max_seats - c.sure - held;
}
export function depositDue(ev, seats = 1) {
  let per = 0;
  if (ev.deposit_mode === 'fixed') per = ev.deposit_amount;
  else if (ev.deposit_mode === 'percent') { per = Math.round(ev.price_paise * ev.deposit_amount / 100); if (ev.deposit_cap > 0) per = Math.min(per, ev.deposit_cap); }
  return per * seats;
}
export function refundPct(ev, nowMs) {
  if (ev.postponed_free_cancel_until && ev.postponed_free_cancel_until > new Date(nowMs).toISOString()) return 100;
  const hrs = (Date.parse(ev.starts_at) - nowMs) / HOUR;
  const tiers = [...(jparse(ev.refund_tiers, null) || [{ hours_before: 24, refund_pct: 100 }])].sort((a, b) => b.hours_before - a.hours_before);
  for (const t of tiers) if (hrs >= t.hours_before) return t.refund_pct;
  return 0;
}
const hostUserId = (ctx, ev) => ctx.get('SELECT user_id FROM hosts WHERE id=?', ev.host_id)?.user_id;
export function isStaff(ctx, ev, userId) {
  if (!userId) return false;
  return hostUserId(ctx, ev) === userId || !!ctx.get('SELECT 1 x FROM event_cohosts WHERE event_id=? AND user_id=?', ev.id, userId)
    || !!ctx.get('SELECT 1 x FROM host_members WHERE host_id=? AND user_id=?', ev.host_id, userId);
}
export const isOwner = (ctx, ev, userId) => !!userId && hostUserId(ctx, ev) === userId;

const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
/** Single visibility rule for every by-id/by-slug event route. Drafts: staff/admin only. Unlisted: share token, staff/admin, or someone already registered. */
export function canView(ctx, ev, user, shareToken) {
  const privileged = !!user && (!!user.is_admin || isStaff(ctx, ev, user.id));
  if (ev.status === 'draft') return privileged;
  // early access (same-again broadcast): followers of the host only, until early_access_until
  if (ev.early_access_until && ev.early_access_until > ctx.nowISO() && !privileged) {
    const follower = !!user && !!ctx.get('SELECT 1 x FROM host_follows WHERE host_id=? AND user_id=?', ev.host_id, user.id);
    const registered = !!user && !!ctx.get('SELECT 1 x FROM registrations WHERE event_id=? AND user_id=?', ev.id, user.id);
    if (!follower && !registered) return false;
  }
  if (ev.visibility !== 'unlisted') return true;
  if (typeof shareToken === 'string' && ev.share_token && safeEq(shareToken, ev.share_token)) return true;
  if (typeof shareToken === 'string' && shareToken && inviteGrantsView(ctx, ev, shareToken)) return true; // bring-one invite link: one event, until redeemed or expired
  return privileged || (!!user && !!ctx.get('SELECT 1 x FROM registrations WHERE event_id=? AND user_id=?', ev.id, user.id));
}
export const INVITE_TTL_MS = 14 * 24 * 3600000;
/** An unredeemed, unexpired bring-one token grants view of exactly its own event (never the share token). */
export function inviteGrantsView(ctx, ev, tok) {
  const inv = ctx.get('SELECT * FROM invites WHERE event_id=? AND token=?', ev.id, tok);
  return !!inv && !inv.redeemed_at && Date.parse(inv.created_at) + INVITE_TTL_MS > ctx.nowMs() && ev.starts_at > ctx.nowISO();
}
export function assertCanView(ctx, ev, user, shareToken) {
  if (!canView(ctx, ev, user, shareToken)) throw err(404, 'EVENT_NOT_FOUND', 'Event not found');
}

// ---------- chat helpers (system side) ----------
export function sysMsg(ctx, roomId, body) {
  ctx.run(`INSERT INTO messages(id,room_id,user_id,type,body,created_at) VALUES (?,?,NULL,'system',?,?)`, uuid(), roomId, body, ctx.nowISO());
}
export function ensureRoom(ctx, ev) {
  let room = ctx.get('SELECT * FROM chat_rooms WHERE event_id=?', ev.id);
  if (room) return room;
  const id = uuid(), now = ctx.nowISO();
  ctx.run('INSERT INTO chat_rooms(id,event_id,mode,created_at) VALUES (?,?,?,?)', id, ev.id, ev.chat_mode, now);
  const add = (uid, role) => ctx.run('INSERT OR IGNORE INTO chat_memberships(room_id,user_id,role,joined_at) VALUES (?,?,?,?)', id, uid, role, now);
  add(hostUserId(ctx, ev), 'host');
  for (const c of ctx.all('SELECT user_id FROM event_cohosts WHERE event_id=?', ev.id)) add(c.user_id, 'cohost');
  const sures = ctx.all(`SELECT user_id FROM registrations WHERE event_id=? AND state IN ('sure','attended')`, ev.id);
  for (const r of sures) add(r.user_id, 'member');
  sysMsg(ctx, id, 'Squad ready hai! Chat khul gayi.');
  for (const r of sures) notifyT(ctx, r.user_id, 'chat_open', { event: ev.title }, ev.id, { room_id: id });
  notify(ctx, hostUserId(ctx, ev), 'event_confirmed', 'Plan confirmed!', `${ev.title} has enough sure members and is confirmed. The group chat is open.`, ev.id, { room_id: id });
  return ctx.get('SELECT * FROM chat_rooms WHERE id=?', id);
}
function addToRoom(ctx, ev, userId) {
  const room = ctx.get('SELECT * FROM chat_rooms WHERE event_id=?', ev.id);
  if (!room) return;
  const ex = ctx.get('SELECT removed FROM chat_memberships WHERE room_id=? AND user_id=?', room.id, userId);
  if (ex && !ex.removed) return;
  const u = getUser(ctx, userId);
  ctx.run(`INSERT INTO chat_memberships(room_id,user_id,role,joined_at) VALUES (?,?, 'member', ?) ON CONFLICT(room_id,user_id) DO UPDATE SET removed=0`, room.id, userId, ctx.nowISO());
  sysMsg(ctx, room.id, `${firstName(u.name)} joined the squad.`);
  notifyT(ctx, userId, 'chat_open', { event: ev.title }, ev.id, { room_id: room.id });
}
function leaveRoom(ctx, ev, userId, text) {
  const room = ctx.get('SELECT * FROM chat_rooms WHERE event_id=?', ev.id);
  if (!room) return;
  const m = ctx.get('SELECT * FROM chat_memberships WHERE room_id=? AND user_id=?', room.id, userId);
  if (m && m.role === 'member' && !m.removed) {
    ctx.run('UPDATE chat_memberships SET removed=1 WHERE room_id=? AND user_id=?', room.id, userId);
    sysMsg(ctx, room.id, text || `${firstName(getUser(ctx, userId).name)} left the plan.`);
  }
}

// ---------- event status sync ----------
export function syncEventStatus(ctx, evId) {
  let ev = mustEvent(ctx, evId);
  if (!OPEN_EVENT.includes(ev.status)) return ev;
  const c = counts(ctx, evId);
  let target;
  if (c.sure >= ev.max_seats) target = 'full';
  else if (c.sure >= ev.min_seats) target = 'confirmed';
  else if (ev.force_confirmed && c.sure >= 1) target = 'confirmed';
  else target = 'published';
  if (target !== ev.status) {
    const prev = ev.status;
    ev = transitionEvent(ctx, evId, target);
    if (target === 'confirmed' || target === 'full') {
      const room = ensureRoom(ctx, ev);
      if (room.banner) ctx.run('UPDATE chat_rooms SET banner=NULL WHERE id=?', room.id);
      // tell everyone still deciding that the plan is going ahead
      if (prev === 'published') for (const r of ctx.all(`SELECT user_id FROM registrations WHERE event_id=? AND state IN ('maybe','waitlist')`, evId))
        notifyT(ctx, r.user_id, 'event_confirmed', { event: ev.title }, evId, { status: target });
    } else if (target === 'published' && ['confirmed', 'full'].includes(prev)) {
      for (const r of ctx.all(`SELECT user_id FROM registrations WHERE event_id=? AND state IN ('sure','maybe')`, evId))
        notifyT(ctx, r.user_id, 'event_unconfirmed', { event: ev.title, n: Math.max(1, ev.min_seats - c.sure) }, evId, { status: target, needed: Math.max(1, ev.min_seats - c.sure) });
    }
  }
  const room = ctx.get('SELECT * FROM chat_rooms WHERE event_id=?', evId);
  if (room && !room.archived) {
    if (ev.status === 'published') {
      const need = ev.min_seats - c.sure, banner = `Waiting for ${need} more sure member${need > 1 ? 's' : ''} to lock the plan.`;
      if (room.banner !== banner) { ctx.run('UPDATE chat_rooms SET banner=? WHERE id=?', banner, room.id); sysMsg(ctx, room.id, banner); }
    } else if (room.banner) ctx.run('UPDATE chat_rooms SET banner=NULL WHERE id=?', room.id);
  }
  return ev;
}

function checkConfirmWindow(ctx, evId) {
  const ev = mustEvent(ctx, evId);
  if (!OPEN_EVENT.includes(ev.status)) return;
  const c = counts(ctx, evId);
  const due = new Date(Math.min(ctx.nowMs() + 12 * HOUR, Date.parse(ev.decision_deadline))).toISOString();
  if (!ev.confirm_window_opened_at) {
    if (c.sure + c.maybe < ev.min_seats) return;
    ctx.run('UPDATE events SET confirm_window_opened_at=? WHERE id=?', ctx.nowISO(), evId);
  }
  for (const r of ctx.all(`SELECT * FROM registrations WHERE event_id=? AND state='maybe' AND payment_due_at IS NULL`, evId)) {
    ctx.run('UPDATE registrations SET payment_due_at=? WHERE id=?', due, r.id);
    notifyT(ctx, r.user_id, 'confirm_window', { event: ev.title, n: Math.max(1, ev.min_seats - c.sure), time: istWhen(due) }, evId, { confirm_by: due, needed: Math.max(1, ev.min_seats - c.sure) });
  }
}

// ---------- joining ----------
function eligibility(ctx, ev, user) {
  if (isStaff(ctx, ev, user.id)) throw err(403, 'HOST_CANNOT_JOIN', 'Hosts cannot join their own event');
  if (ev.priority_until && ev.priority_until > ctx.nowISO() && !ctx.get('SELECT 1 x FROM event_priority WHERE event_id=? AND user_id=?', ev.id, user.id))
    throw err(403, 'PRIORITY_WINDOW', 'The host opened this plan to last time\'s group first. It opens to everyone at ' + ev.priority_until + '.', { priority_until: ev.priority_until });
  if (ev.gender_rule === 'women_only' && user.gender !== 'female') throw err(403, 'WOMEN_ONLY', 'This plan is for women only');
  if (ev.gender_rule === 'women_only' && ev.require_verified_gender && !user.gender_verified) throw err(403, 'GENDER_NOT_VERIFIED', 'This plan only accepts members whose gender Chalo has verified. Ask support to verify your profile.');
  if (ev.age_min && user.dob) { const a = ageFromDob(user.dob, ctx.nowMs()); if (a != null && a < ev.age_min) throw err(403, 'AGE_RESTRICTED', `Minimum age is ${ev.age_min}`); }
}
function genderCapOk(ctx, ev, user, seats, excludeRegId) {
  if (!ev.max_pct_men || user.gender !== 'male') return true;
  let men = menSeats(ctx, ev.id);
  if (excludeRegId) { const r = getReg(ctx, excludeRegId); if (r && ['sure', 'attended'].includes(r.state)) men -= r.seats; }
  return men + seats <= Math.floor(ev.max_seats * ev.max_pct_men / 100);
}

export function registerInterest(ctx, user, eventId, { state = 'maybe', seats = 1, answers = null, buddy_opt_in = false, shareToken = null, bypassVisibility = false } = {}) {
  if (!['maybe', 'sure'].includes(state)) throw err(400, 'BAD_STATE', 'state must be maybe or sure');
  if (seats == null || seats === '') seats = 1;
  if (typeof seats === 'string' && /^\d+$/.test(seats)) seats = Number(seats);
  if (!Number.isInteger(seats)) throw err(400, 'VALIDATION', 'seats must be a whole number between 1 and 4');
  if (seats < 1) throw err(400, 'VALIDATION', 'seats must be at least 1');
  if (seats > 4) throw err(400, 'VALIDATION', 'You can book at most 4 seats at a time');
  return tx(ctx, () => {
    const ev = mustEvent(ctx, eventId);
    if (!bypassVisibility) assertCanView(ctx, ev, user, shareToken);
    if (ev.status === 'cancelled') throw err(409, 'EVENT_CANCELLED', 'This plan was cancelled');
    if (!OPEN_EVENT.includes(ev.status)) throw err(409, 'EVENT_NOT_OPEN', 'This plan is not open for joining');
    if (ev.starts_at <= ctx.nowISO()) throw err(409, 'EVENT_STARTED', 'This plan has already started');
    eligibility(ctx, ev, user);
    let reg = ctx.get('SELECT * FROM registrations WHERE event_id=? AND user_id=?', ev.id, user.id);
    const out = {};
    if (reg && ACTIVE_REG.includes(reg.state)) {
      if (state === 'maybe' || reg.state === 'sure') return finish(ctx, ev, reg, out);
      if (reg.state === 'pending_approval') throw err(409, 'AWAITING_APPROVAL', 'Waiting for host approval');
      return confirmInner(ctx, ev, reg);
    }
    if (reg && reg.state === 'attended') return finish(ctx, ev, reg, out);
    if (reg && ['rejected', 'no_show', 'refunded'].includes(reg.state)) throw err(409, 'CANNOT_REJOIN', 'You cannot rejoin this plan');
    const now = ctx.nowISO();
    const target = ev.join_mode === 'approval' ? 'pending_approval' : 'maybe';
    const ans = JSON.stringify({ ...(answers || {}), intent: state });
    if (!reg) {
      const id = uuid();
      ctx.run('INSERT INTO registrations(id,event_id,user_id,state,seats,answers,qr_token,buddy_opt_in,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
        id, ev.id, user.id, 'maybe', seats, ans, token(12), buddy_opt_in ? 1 : 0, now, now);
      assignPassCode(ctx, id, ev.id);
      reg = getReg(ctx, id);
      if (target === 'pending_approval') ctx.run(`UPDATE registrations SET state='pending_approval' WHERE id=?`, id); // creation path none->pending_approval
    } else {
      reg = transitionReg(ctx, reg, target, { seats, answers: ans, payment_due_at: null, claim_expires_at: null, waitlist_at: null, buddy_opt_in: buddy_opt_in ? 1 : 0 });
    }
    reg = getReg(ctx, reg.id);
    if (target === 'pending_approval') {
      notify(ctx, hostUserId(ctx, ev), 'approval_request', 'New join request', `${firstName(user.name)} wants to join ${ev.title}`, ev.id, { registration_id: reg.id });
      return finish(ctx, ev, reg, out);
    }
    checkConfirmWindow(ctx, ev.id);
    if (state === 'sure' || ev.status === 'full') return confirmInner(ctx, ev, getReg(ctx, reg.id));
    return finish(ctx, ev, getReg(ctx, reg.id), out);
  });
}

function finish(ctx, ev, reg, out) {
  return { registration: getReg(ctx, reg.id), event_status: getEvent(ctx, ev.id).status, ...out };
}

export function confirmRegistration(ctx, user, eventId, { shareToken = null } = {}) {
  return tx(ctx, () => {
    const ev = mustEvent(ctx, eventId);
    assertCanView(ctx, ev, user, shareToken);
    if (ev.status === 'cancelled') throw err(409, 'EVENT_CANCELLED', 'This plan was cancelled');
    if (!OPEN_EVENT.includes(ev.status)) throw err(409, 'EVENT_NOT_OPEN', 'This plan is not open');
    const reg = ctx.get('SELECT * FROM registrations WHERE event_id=? AND user_id=?', ev.id, user.id);
    if (!reg || !ACTIVE_REG.includes(reg.state)) throw err(404, 'NO_REGISTRATION', 'Show interest first');
    if (reg.state === 'pending_approval') throw err(409, 'AWAITING_APPROVAL', 'Waiting for host approval');
    return confirmInner(ctx, ev, reg);
  });
}

function confirmInner(ctx, ev, reg) {
  const out = {};
  if (reg.state === 'sure') return finish(ctx, ev, reg, out);
  const user = getUser(ctx, reg.user_id);
  eligibility(ctx, ev, user); // re-validate women-only / age at confirm time
  if (reg.state === 'waitlist' && !(reg.claim_expires_at && reg.claim_expires_at > ctx.nowISO())) {
    return finish(ctx, ev, reg, { waitlisted: true });
  }
  if (availableSeats(ctx, ev, reg.id) < reg.seats) {
    if (reg.state === 'maybe') reg = transitionReg(ctx, reg, 'waitlist', { waitlist_at: ctx.nowISO() });
    return finish(ctx, ev, reg, { waitlisted: true });
  }
  if (!genderCapOk(ctx, ev, user, reg.seats, reg.id)) throw err(409, 'GENDER_RATIO_FULL', 'Seats for this group are currently balanced; try again if a spot opens');
  const dep = depositDue(ev, reg.seats);
  if (dep > 0) {
    const p = pay.getOrCreateOrder(ctx, reg, dep);
    return finish(ctx, ev, reg, { paymentOrder: pay.orderView(p) });
  }
  makeSure(ctx, ev.id, reg.id);
  return finish(ctx, ev, reg, {});
}

function makeSure(ctx, evId, regId) {
  let reg = getReg(ctx, regId);
  reg = transitionReg(ctx, reg, 'sure', { claim_expires_at: null, payment_due_at: null, waitlist_at: null });
  const ev = syncEventStatus(ctx, evId);
  addToRoom(ctx, ev, reg.user_id); // no-op until room exists; ensureRoom already includes sure members
  notifyT(ctx, reg.user_id, 'confirmed', { event: ev.title, time: istWhen(ev.starts_at) }, evId);
  return reg;
}

// ---------- payments webhook ----------
export function handleWebhook(ctx, payload) {
  const w = pay.provider.parseWebhook(payload);
  return tx(ctx, () => {
    const dup = ctx.get('SELECT id FROM webhook_events WHERE idempotency_key=?', w.idempotency_key);
    const p = ctx.get('SELECT * FROM payments WHERE order_id=?', w.order_id);
    if (!p) throw err(404, 'ORDER_NOT_FOUND', 'Unknown order');
    if (dup) return { duplicate: true, payment: p };
    ctx.run('INSERT INTO webhook_events(id,idempotency_key,payload,created_at) VALUES (?,?,?,?)', uuid(), w.idempotency_key, JSON.stringify(payload), ctx.nowISO());
    if (p.status !== 'created') return { ignored: true, payment: p };
    if (w.outcome === 'fail') {
      ctx.run(`UPDATE payments SET status='failed' WHERE id=?`, p.id);
      notify(ctx, p.user_id, 'payment_failed', 'Payment failed', 'No money was taken from you. Please try again.', p.event_id);
      return { payment: ctx.get('SELECT * FROM payments WHERE id=?', p.id), outcome: 'fail' };
    }
    pay.capture(ctx, p);
    const ev = getEvent(ctx, p.event_id);
    let reg = getReg(ctx, p.registration_id);
    const cap = ctx.get('SELECT * FROM payments WHERE id=?', p.id);
    const refundAll = (why) => { const r = pay.refundPayment(ctx, cap, cap.amount_paise, why); notifyT(ctx, p.user_id, 'refund', { event: ev.title, amount: inr(r) }, p.event_id); return r; };
    let result = 'confirmed';
    if (!OPEN_EVENT.includes(ev.status) || !['maybe', 'waitlist'].includes(reg.state)) { refundAll('payment arrived but plan not joinable'); result = 'refunded'; }
    else if (availableSeats(ctx, ev, reg.id) < reg.seats) {
      refundAll('plan filled up before payment completed');
      if (reg.state === 'maybe') transitionReg(ctx, reg, 'waitlist', { waitlist_at: ctx.nowISO() });
      result = 'waitlisted';
    } else if (!genderCapOk(ctx, ev, getUser(ctx, reg.user_id), reg.seats, reg.id)) { refundAll('group balance full'); result = 'refunded'; }
    else makeSure(ctx, ev.id, reg.id);
    return { payment: ctx.get('SELECT * FROM payments WHERE id=?', p.id), outcome: result, registration: getReg(ctx, p.registration_id) };
  });
}
export function mockPay(ctx, user, orderId, outcome) {
  const p = ctx.get('SELECT * FROM payments WHERE order_id=?', orderId);
  if (!p || p.user_id !== user.id) throw err(404, 'ORDER_NOT_FOUND', 'Unknown order');
  if (!['success', 'fail'].includes(outcome)) throw err(400, 'BAD_OUTCOME', 'outcome must be success or fail');
  return handleWebhook(ctx, { idempotency_key: `mock:${orderId}:${outcome}`, order_id: orderId, outcome });
}

// ---------- cancelling ----------
export function cancelRegistration(ctx, user, eventId, { byHost = false, reason = 'user_cancel' } = {}) {
  return tx(ctx, () => {
    const ev = mustEvent(ctx, eventId);
    const reg = ctx.get('SELECT * FROM registrations WHERE event_id=? AND user_id=?', ev.id, user.id);
    if (!reg || !ACTIVE_REG.includes(reg.state)) throw err(409, 'NOTHING_TO_CANCEL', 'No active registration');
    if (!OPEN_EVENT.includes(ev.status)) throw err(409, 'EVENT_NOT_OPEN', 'Plan is no longer open');
    const wasSure = reg.state === 'sure', hadClaim = reg.state === 'waitlist' && reg.claim_expires_at;
    let res = { refunded_paise: 0, forfeited_paise: 0 };
    const pct = byHost ? 100 : refundPct(ev, ctx.nowMs());
    if (wasSure) res = pay.settleDeposit(ctx, reg.id, pct, reason);
    for (const p of ctx.all(`SELECT id FROM payments WHERE registration_id=? AND status='created'`, reg.id)) ctx.run(`UPDATE payments SET status='failed' WHERE id=?`, p.id);
    const updated = transitionReg(ctx, reg, 'cancelled', { claim_expires_at: null, payment_due_at: null });
    if (wasSure) {
      leaveRoom(ctx, ev, user.id, byHost ? `${firstName(user.name)} was removed by the host.` : null);
      syncEventStatus(ctx, ev.id);
    }
    if (wasSure || hadClaim) promoteWaitlist(ctx, ev.id);
    if (res.refunded_paise > 0) notifyT(ctx, user.id, 'refund', { event: ev.title, amount: inr(res.refunded_paise) }, ev.id);
    return { registration: updated, ...res, refund_pct: wasSure ? pct : null, event_status: getEvent(ctx, ev.id).status };
  });
}

export function promoteWaitlist(ctx, evId) {
  for (let guard = 0; guard < 50; guard++) {
    const ev = getEvent(ctx, evId);
    if (!OPEN_EVENT.includes(ev.status)) return;
    const avail = availableSeats(ctx, ev);
    if (avail <= 0) return;
    const cands = ctx.all(`SELECT * FROM registrations WHERE event_id=? AND state='waitlist' AND claim_expires_at IS NULL ORDER BY waitlist_at ASC`, evId);
    const cand = cands.find((r) => r.seats <= avail && genderCapOk(ctx, ev, getUser(ctx, r.user_id), r.seats, r.id));
    if (!cand) return;
    if (depositDue(ev, cand.seats) === 0) {
      makeSure(ctx, evId, cand.id);
      notifyT(ctx, cand.user_id, 'waitlist_promoted', { event: ev.title }, evId);
    } else {
      const until = new Date(ctx.nowMs() + 2 * HOUR).toISOString();
      ctx.run('UPDATE registrations SET claim_expires_at=? WHERE id=?', until, cand.id);
      notifyT(ctx, cand.user_id, 'waitlist_claim', { event: ev.title, time: istWhen(until) }, evId, { claim_by: until });
    }
  }
}

// ---------- host actions ----------
export function approveRegistration(ctx, staffUser, regId, approve) {
  return tx(ctx, () => {
    const reg = getReg(ctx, regId); if (!reg) throw err(404, 'NOT_FOUND', 'Registration not found');
    const ev = mustEvent(ctx, reg.event_id);
    if (!isStaff(ctx, ev, staffUser.id)) throw err(403, 'FORBIDDEN', 'Host only');
    if (reg.state !== 'pending_approval') throw err(409, 'NOT_PENDING', 'Not awaiting approval');
    if (approve) {
      eligibility(ctx, ev, getUser(ctx, reg.user_id));
      const r = transitionReg(ctx, reg, 'maybe');
      notify(ctx, reg.user_id, 'approved', 'Host approved you! Now confirm.', `${ev.title}: the host approved you. Tap Confirm to lock your seat.`, ev.id);
      checkConfirmWindow(ctx, ev.id);
      return getReg(ctx, r.id);
    }
    const r = transitionReg(ctx, reg, 'rejected');
    notify(ctx, reg.user_id, 'rejected', 'No spot in this plan', `The host could not fit you into ${ev.title} this time. There are plenty more plans on Chalo.`, ev.id);
    return r;
  });
}

// Approve every pending request that can be approved; report what was skipped and why.
export function approveAll(ctx, staffUser, eventId) {
  return tx(ctx, () => {
    const ev = mustEvent(ctx, eventId);
    if (!isStaff(ctx, ev, staffUser.id)) throw err(403, 'FORBIDDEN', 'Host only');
    if (!OPEN_EVENT.includes(ev.status)) throw err(409, 'EVENT_NOT_OPEN', 'This plan is not open any more');
    const approved = [], skipped = [];
    for (const reg of ctx.all(`SELECT * FROM registrations WHERE event_id=? AND state='pending_approval' ORDER BY created_at`, eventId)) {
      const u = getUser(ctx, reg.user_id), who = { registration_id: reg.id, first_name: firstName(u.name) };
      try { eligibility(ctx, ev, u); } catch (e) { skipped.push({ ...who, code: e.code, reason: e.message }); continue; }
      if (counts(ctx, ev.id).sure >= ev.max_seats) { skipped.push({ ...who, code: 'EVENT_FULL', reason: 'The plan is full. Approve individually if you want them on the waitlist.' }); continue; }
      if (!genderCapOk(ctx, ev, u, reg.seats)) { skipped.push({ ...who, code: 'GENDER_RATIO_FULL', reason: 'Approving would break your gender balance limit.' }); continue; }
      approveRegistration(ctx, staffUser, reg.id, true);
      approved.push(who);
    }
    audit(ctx, staffUser.id, 'registration.approve_all', 'event', ev.id, { approved: approved.length, skipped: skipped.length });
    return { approved, skipped, counts: { approved: approved.length, skipped: skipped.length } };
  });
}

export function removeMember(ctx, staffUser, eventId, userId) {
  return tx(ctx, () => {
    const ev = mustEvent(ctx, eventId);
    if (!isStaff(ctx, ev, staffUser.id)) throw err(403, 'FORBIDDEN', 'Host only');
    if (isStaff(ctx, ev, userId)) throw err(400, 'CANNOT_REMOVE_HOST', 'Cannot remove a host');
    const u = getUser(ctx, userId); if (!u) throw err(404, 'NOT_FOUND', 'User not found');
    const r = cancelRegistration(ctx, u, eventId, { byHost: true, reason: 'removed_by_host' });
    return r;
  });
}

export function cancelEvent(ctx, evId, { reason = 'host_cancel', byHost = true, actor = 'host' } = {}) {
  return tx(ctx, () => {
    const ev = mustEvent(ctx, evId);
    if (!canEventTransition(ev.status, 'cancelled')) throw err(409, 'ILLEGAL_EVENT_TRANSITION', `Cannot cancel a ${ev.status} event`);
    let refunded = 0, people = 0;
    for (const reg of ctx.all(`SELECT * FROM registrations WHERE event_id=? AND state IN ('maybe','sure','waitlist','pending_approval','attended')`, evId)) {
      if (reg.state === 'sure' || reg.state === 'attended') {
        // attended deposits were already refunded at check-in; sure deposits refunded in full
        const r = pay.settleDeposit(ctx, reg.id, 100, 'event_cancelled');
        refunded += r.refunded_paise; people++;
        if (reg.state === 'sure') transitionReg(ctx, reg, r.refunded_paise > 0 ? 'refunded' : 'cancelled');
      } else transitionReg(ctx, reg, 'cancelled', { claim_expires_at: null });
      for (const p of ctx.all(`SELECT id FROM payments WHERE registration_id=? AND status='created'`, reg.id)) ctx.run(`UPDATE payments SET status='failed' WHERE id=?`, p.id);
      notifyT(ctx, reg.user_id, 'event_cancelled', { event: ev.title }, evId, { reason });
    }
    ctx.run('UPDATE events SET cancel_reason=? WHERE id=?', reason, evId);
    transitionEvent(ctx, evId, 'cancelled', { reason, actor });
    const room = ctx.get('SELECT * FROM chat_rooms WHERE event_id=?', evId);
    if (room) { sysMsg(ctx, room.id, 'Sorry, yeh plan cancel ho gaya. Pura paisa wapas. This chat is now read-only.'); ctx.run('UPDATE chat_rooms SET archived=1, archive_at=?, banner=NULL WHERE id=?', ctx.nowISO(), room.id); }
    if (byHost) ctx.run('UPDATE hosts SET reliability_score = MAX(0, reliability_score - 10) WHERE id=?', ev.host_id);
    return { refunded_paise: refunded, refunded_people: people };
  });
}

export function postponeEvent(ctx, evId, startsAt, endsAt) {
  return tx(ctx, () => {
    const ev = mustEvent(ctx, evId);
    if (!OPEN_EVENT.includes(ev.status)) throw err(409, 'EVENT_NOT_OPEN', 'Only open plans can be postponed');
    const s = new Date(startsAt), e = new Date(endsAt || (Date.parse(ev.ends_at) - Date.parse(ev.starts_at) + s.getTime()));
    if (isNaN(s) || isNaN(e) || e <= s) throw err(400, 'BAD_TIME', 'Invalid new time');
    if (s.getTime() <= ctx.nowMs()) throw err(400, 'BAD_TIME', 'New time must be in the future');
    const shift = s.getTime() - Date.parse(ev.starts_at);
    const dl = new Date(Math.min(Date.parse(ev.decision_deadline) + shift, s.getTime() - HOUR)).toISOString();
    ctx.run('UPDATE events SET starts_at=?, ends_at=?, decision_deadline=?, deadline_locked=0, postponed_free_cancel_until=?, updated_at=? WHERE id=?',
      s.toISOString(), e.toISOString(), dl, new Date(ctx.nowMs() + 24 * HOUR).toISOString(), ctx.nowISO(), evId);
    for (const r of ctx.all(`SELECT user_id FROM registrations WHERE event_id=? AND state IN ('maybe','sure','waitlist')`, evId))
      notifyT(ctx, r.user_id, 'postponed', { event: ev.title, time: istWhen(s.toISOString()) }, evId, { starts_at: s.toISOString() });
    const room = ctx.get('SELECT * FROM chat_rooms WHERE event_id=?', evId);
    if (room) sysMsg(ctx, room.id, 'Host ne plan ka time badla hai. Agle 24 ghante free cancel.');
    return getEvent(ctx, evId);
  });
}

// Short, typeable check-in code: 6 chars, uppercase, no 0/O/1/I/L. Unique per event. Lazily assigned for older registrations.
export const PASS_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function assignPassCode(ctx, regId, eventId) {
  for (let i = 0; i < 40; i++) {
    let c = ''; const b = crypto.randomBytes(6); for (let k = 0; k < 6; k++) c += PASS_ALPHABET[b[k] % PASS_ALPHABET.length];
    if (ctx.get('SELECT 1 x FROM registrations WHERE event_id=? AND pass_code=?', eventId, c)) continue;
    ctx.run('UPDATE registrations SET pass_code=? WHERE id=?', c, regId); return c;
  }
  return null;
}
export const normPassCode = (v) => String(v || '').toUpperCase().replace(/[\s-]/g, '');
export function passCodeOf(ctx, reg) { return reg.pass_code || assignPassCode(ctx, reg.id, reg.event_id); }

export function checkIn(ctx, staffUser, eventId, { qr_token, registration_id, pass_code }) {
  return tx(ctx, () => {
    const ev = mustEvent(ctx, eventId);
    if (!isStaff(ctx, ev, staffUser.id)) throw err(403, 'FORBIDDEN', 'Host only');
    if (!['confirmed', 'full', 'running'].includes(ev.status)) throw err(409, 'NOT_CHECKIN_TIME', 'Check-in opens once the plan is confirmed');
    const opensAt = new Date(Date.parse(ev.starts_at) - 2 * HOUR).toISOString();
    if (ctx.nowISO() < opensAt) throw err(409, 'CHECKIN_NOT_OPEN', 'Check-in opens 2 hours before the start time', { opens_at: opensAt });
    const code = normPassCode(pass_code || (typeof qr_token === 'string' && qr_token.length <= 8 ? qr_token : ''));
    const reg = (qr_token ? ctx.get('SELECT * FROM registrations WHERE qr_token=? AND event_id=?', qr_token, ev.id) : null)
      || (code ? ctx.get('SELECT * FROM registrations WHERE pass_code=? AND event_id=?', code, ev.id) : null)
      || (registration_id && !qr_token && !pass_code ? ctx.get('SELECT * FROM registrations WHERE id=? AND event_id=?', registration_id, ev.id) : null);
    if (!reg) throw err(404, 'NOT_FOUND', 'No matching registration for this event');
    if (reg.state === 'attended') return { registration: reg, already: true, refunded_paise: 0, deposit_refunded_paise: 0, name: firstName(getUser(ctx, reg.user_id).name) };
    if (reg.state !== 'sure') throw err(409, 'NOT_SURE', `Registration is ${reg.state}, not sure`);
    const r = pay.settleDeposit(ctx, reg.id, 100, 'checked_in');
    const upd = transitionReg(ctx, reg, 'attended', { checked_in_at: ctx.nowISO() });
    if (r.refunded_paise > 0) notify(ctx, reg.user_id, 'checkin_refund', `Deposit refunded: ${inr(r.refunded_paise)} to your UPI account.`, `Checked in to ${ev.title}. Your ${inr(r.refunded_paise)} deposit is on its way back to your UPI account.`, ev.id);
    return { registration: upd, refunded_paise: r.refunded_paise, deposit_refunded_paise: r.refunded_paise, name: firstName(getUser(ctx, reg.user_id).name) };
  });
}

// Forfeited deposits only become final after a dispute window (ends_at + 24h) in which an attendee can file "I attended".
export const DISPUTE_WINDOW_MS = 24 * HOUR;
export const disputeEndsAt = (ev) => new Date(Date.parse(ev.ends_at) + DISPUTE_WINDOW_MS).toISOString();

export function completeEvent(ctx, evId, { actor = 'system' } = {}) {
  return tx(ctx, () => {
    let ev = mustEvent(ctx, evId);
    if (ev.status === 'completed') return ev;
    if (['confirmed', 'full'].includes(ev.status)) ev = transitionEvent(ctx, evId, 'running', { actor });
    ev = transitionEvent(ctx, evId, 'completed', { actor });
    const anyCheckin = ctx.get(`SELECT COUNT(*) n FROM registrations WHERE event_id=? AND state='attended'`, evId).n > 0;
    const sures = ctx.all(`SELECT * FROM registrations WHERE event_id=? AND state='sure'`, evId);
    // Nobody was checked in at all: the host did not run check-in, so nobody can be blamed for a no-show. Refund everyone and flag the host.
    const hostSkippedCheckin = sures.length > 0 && !anyCheckin;
    for (const reg of ctx.all(`SELECT * FROM registrations WHERE event_id=? AND state IN ('sure','maybe','waitlist','pending_approval')`, evId)) {
      if (reg.state === 'sure') {
        const held = pay.heldForReg(ctx, reg.id);
        if (hostSkippedCheckin || ev.no_show_rule === 'refund') {
          const r = pay.settleDeposit(ctx, reg.id, 100, hostSkippedCheckin ? 'host_no_checkin' : 'no_show');
          transitionReg(ctx, reg, r.refunded_paise > 0 ? 'refunded' : 'no_show');
          if (r.refunded_paise > 0) notifyT(ctx, reg.user_id, 'refund', { event: ev.title, amount: inr(r.refunded_paise) }, evId);
          else notify(ctx, reg.user_id, 'no_show', 'Missed this one', `You did not check in to ${ev.title}. No charge this time.`, evId);
        } else {
          transitionReg(ctx, reg, 'no_show');
          notify(ctx, reg.user_id, 'no_show', held ? `Deposit ${inr(held)} on hold (no check-in)` : 'Missed this one',
            held ? `You were not checked in to ${ev.title}. Your ${inr(held)} deposit is held for 24 hours. If you were there, tap "I attended" and our team will review it. Otherwise it goes to the host as per the plan rules.` : `You did not check in to ${ev.title}. No charge this time.`, evId);
        }
      } else transitionReg(ctx, reg, 'cancelled', { claim_expires_at: null });
    }
    if (hostSkippedCheckin) {
      ctx.run('UPDATE hosts SET reliability_score = MAX(0, reliability_score - 10) WHERE id=?', ev.host_id);
      audit(ctx, actor, 'event.no_checkin_refund_all', 'event', evId, { host_id: ev.host_id, refunded_people: sures.length });
    }
    for (const reg of ctx.all(`SELECT user_id FROM registrations WHERE event_id=? AND state='attended'`, evId))
      notify(ctx, reg.user_id, 'rate_prompt', 'Event done! Rate it.', `How was ${ev.title}? Rate it in 10 seconds.`, evId);
    const room = ctx.get('SELECT * FROM chat_rooms WHERE event_id=?', evId);
    if (room) ctx.run('UPDATE chat_rooms SET archive_at=? WHERE id=?', new Date(Math.max(ctx.nowMs(), Date.parse(ev.ends_at)) + 24 * HOUR).toISOString(), room.id);
    return getEvent(ctx, evId);
  });
}

/** Sweeper step: once the dispute window has closed, held no-show deposits (with no open claim) are forfeited to the host. */
export function finalizeForfeitures(ctx) {
  const cutoff = new Date(ctx.nowMs() - DISPUTE_WINDOW_MS).toISOString();
  let n = 0;
  const rows = ctx.all(`SELECT r.id FROM registrations r JOIN events e ON e.id=r.event_id WHERE e.status='completed' AND r.state='no_show' AND e.ends_at<=?
    AND EXISTS (SELECT 1 FROM payments p WHERE p.registration_id=r.id AND p.status='captured') AND NOT EXISTS (SELECT 1 FROM attendance_claims c WHERE c.registration_id=r.id AND c.status='open')`, cutoff);
  for (const row of rows) tx(ctx, () => {
    const reg = getReg(ctx, row.id), ev = getEvent(ctx, reg.event_id);
    const r = pay.settleDeposit(ctx, reg.id, 0, 'no_show');
    if (r.forfeited_paise > 0) { n++; notify(ctx, reg.user_id, 'no_show_final', `Deposit ${inr(r.forfeited_paise)} forfeited (no-show)`, `You did not check in to ${ev.title}, so the ${inr(r.forfeited_paise)} deposit went to the host as per the plan rules.`, ev.id); }
  });
  return n;
}

export function fileAttendanceClaim(ctx, user, eventId, note) {
  return tx(ctx, () => {
    const ev = mustEvent(ctx, eventId);
    const reg = ctx.get('SELECT * FROM registrations WHERE event_id=? AND user_id=?', ev.id, user.id);
    if (!reg || reg.state !== 'no_show' || ev.status !== 'completed') throw err(409, 'NOT_NO_SHOW', 'You can only say "I attended" on a plan where you were marked as a no-show');
    if (ctx.nowISO() > disputeEndsAt(ev)) throw err(409, 'DISPUTE_WINDOW_CLOSED', 'The 24-hour window to dispute this has closed');
    if (ctx.get('SELECT 1 x FROM attendance_claims WHERE registration_id=?', reg.id)) throw err(409, 'DUPLICATE_CLAIM', 'You already told us you attended. Our team is reviewing it.');
    const id = uuid(), text = note == null ? null : String(note).slice(0, 500);
    ctx.run('INSERT INTO attendance_claims(id,event_id,registration_id,user_id,note,created_at) VALUES (?,?,?,?,?,?)', id, ev.id, reg.id, user.id, text, ctx.nowISO());
    for (const a of ctx.all('SELECT id FROM users WHERE is_admin=1')) notify(ctx, a.id, 'attendance_claim', 'Attendance dispute', `${firstName(user.name)} says they attended ${ev.title} but was marked a no-show.`, ev.id, { claim_id: id });
    audit(ctx, user.id, 'attendance.claim', 'registration', reg.id, { claim_id: id });
    return { claim: { id, status: 'open' } };
  });
}

export function resolveAttendanceClaim(ctx, admin, claimId, action) {
  return tx(ctx, () => {
    const c = ctx.get('SELECT * FROM attendance_claims WHERE id=?', claimId);
    if (!c) throw err(404, 'NOT_FOUND', 'Claim not found');
    if (c.status !== 'open') throw err(409, 'ALREADY_RESOLVED', 'This claim has already been resolved');
    if (!['accept', 'reject'].includes(action)) throw err(400, 'VALIDATION', 'action accept|reject');
    const ev = getEvent(ctx, c.event_id), reg = getReg(ctx, c.registration_id);
    let refunded = 0;
    if (action === 'accept') {
      refunded = pay.settleDeposit(ctx, reg.id, 100, 'attendance_claim_accepted').refunded_paise;
      transitionReg(ctx, reg, 'attended', { checked_in_at: ctx.nowISO() });
      notify(ctx, c.user_id, 'attendance_claim_accepted', 'Sorry about that, you attended', `We reviewed ${ev.title} and marked you as attended.${refunded ? ` Your ${inr(refunded)} deposit is on its way back.` : ''}`, ev.id);
    } else notify(ctx, c.user_id, 'attendance_claim_rejected', 'Attendance review done', `We reviewed your attendance claim for ${ev.title} and could not confirm it.`, ev.id);
    ctx.run('UPDATE attendance_claims SET status=?, resolved_by=?, resolved_at=? WHERE id=?', action === 'accept' ? 'accepted' : 'rejected', admin.id, ctx.nowISO(), c.id);
    audit(ctx, admin.id, 'attendance.' + action, 'registration', reg.id, { claim_id: c.id, refunded_paise: refunded });
    return { ok: true, status: action === 'accept' ? 'accepted' : 'rejected', refunded_paise: refunded };
  });
}

// ---------- scheduled nudges (sim-clock aware, idempotent via event_nudges) ----------
export const REMINDER_HOURS = [12, 3];
function markNudge(ctx, evId, kind) {
  return ctx.run('INSERT OR IGNORE INTO event_nudges(event_id,kind,sent_at) VALUES (?,?,?)', evId, kind, ctx.nowISO()).changes > 0;
}
export function sendNudges(ctx) {
  const sent = [], now = ctx.nowMs();
  // 1) decide-by reminders to maybes (only while the plan has met interest but not its minimum of sure)
  for (const ev of ctx.all(`SELECT * FROM events WHERE status='published' AND confirm_window_opened_at IS NOT NULL AND deadline_locked=0 AND decision_deadline>?`, ctx.nowISO())) {
    const dl = Date.parse(ev.decision_deadline);
    const opened = Date.parse(ev.confirm_window_opened_at);
    const dueAll = REMINDER_HOURS.filter((h) => now >= dl - h * HOUR);
    for (const h of dueAll) if (opened >= dl - h * HOUR) markNudge(ctx, ev.id, `reminder:${h}:${ev.decision_deadline}`); // window opened after this slot: skip silently
    const due = dueAll.filter((h) => opened < dl - h * HOUR).sort((a, b) => a - b); // smallest h = most recent
    if (!due.length) continue;
    const fresh = due.filter((h) => markNudge(ctx, ev.id, `reminder:${h}:${ev.decision_deadline}`));
    if (!fresh.length) continue;
    const h = Math.min(...due), c = counts(ctx, ev.id), n = Math.max(1, ev.min_seats - c.sure);
    for (const r of ctx.all(`SELECT user_id FROM registrations WHERE event_id=? AND state='maybe'`, ev.id)) {
      notifyT(ctx, r.user_id, 'confirm_reminder', { event: ev.title, n, hours: h, time: istWhen(ev.decision_deadline) }, ev.id, { hours_left: h, confirm_by: ev.decision_deadline, needed: n });
      sent.push({ event_id: ev.id, user_id: r.user_id, hours_left: h });
    }
  }
  // 2) safety check-ins: arrived-safe at start+30min, reached-home at end+1h (sure/attended people only)
  for (const ev of ctx.all(`SELECT * FROM events WHERE status IN ('confirmed','full','running','completed') AND starts_at<=? AND ends_at>=?`, ctx.nowISO(), new Date(now - 24 * HOUR).toISOString())) {
    const kinds = [['arrived_safe', Date.parse(ev.starts_at) + 30 * 60000], ['reached_home', Date.parse(ev.ends_at) + HOUR]];
    for (const [kind, at] of kinds) {
      if (now < at || now > at + 6 * HOUR || !markNudge(ctx, ev.id, kind)) continue;
      for (const r of ctx.all(`SELECT user_id FROM registrations WHERE event_id=? AND state IN ('sure','attended')`, ev.id)) {
        notifyT(ctx, r.user_id, kind, { event: ev.title }, ev.id, { share: true });
        sent.push({ event_id: ev.id, user_id: r.user_id, kind });
      }
    }
  }
  return sent.length;
}

// ---------- sweeper (simulated clock aware) ----------
function handleDeadline(ctx, ev) {
  const c = counts(ctx, ev.id);
  if (c.sure >= ev.min_seats) { ctx.run('UPDATE events SET deadline_locked=1 WHERE id=?', ev.id); return 'locked'; }
  if (ev.min_policy === 'extend' && ev.extensions_used < 2) {
    const nd = Date.parse(ev.decision_deadline) + 24 * HOUR;
    if (nd < Date.parse(ev.starts_at) - HOUR) {
      ctx.run('UPDATE events SET decision_deadline=?, extensions_used=extensions_used+1, deadline_extended_at=? WHERE id=?', new Date(nd).toISOString(), ctx.nowISO(), ev.id);
      for (const r of ctx.all(`SELECT user_id FROM registrations WHERE event_id=? AND state IN ('maybe','sure','waitlist')`, ev.id))
        notify(ctx, r.user_id, 'deadline_extended', 'Host extended the deadline by 24 hours', `${ev.title}: the host gave 24 more hours. Still need ${ev.min_seats - c.sure} more sure members. Invite a friend?`, ev.id);
      return 'extended';
    }
  }
  if (ev.min_policy === 'run_anyway' && c.sure >= 1) {
    ctx.run('UPDATE events SET deadline_locked=1, force_confirmed=1 WHERE id=?', ev.id);
    syncEventStatus(ctx, ev.id);
    for (const r of ctx.all(`SELECT user_id FROM registrations WHERE event_id=? AND state='sure'`, ev.id))
      notify(ctx, r.user_id, 'run_anyway', 'Plan is on, with a smaller group', `${ev.title} will go ahead with a smaller group of ${c.sure}. See you there!`, ev.id);
    return 'run_anyway';
  }
  cancelEvent(ctx, ev.id, { reason: 'min_not_met', byHost: false, actor: 'system' });
  return 'cancelled';
}

export const sweepHooks = [];
export function sweep(ctx) {
  const out = { deadlines: [], started: [], completed: [], claims_expired: 0, archived: 0, auto_cancelled: [] };
  const now = () => ctx.nowISO();
  for (const e of ctx.all(`SELECT id FROM events WHERE status IN ('published','confirmed','full') AND deadline_locked=0 AND decision_deadline<=? ORDER BY decision_deadline`, now()))
    tx(ctx, () => { out.deadlines.push({ id: e.id, result: handleDeadline(ctx, getEvent(ctx, e.id)) }); });
  for (const r of ctx.all(`SELECT * FROM registrations WHERE state='waitlist' AND claim_expires_at IS NOT NULL AND claim_expires_at<=?`, now()))
    tx(ctx, () => {
      transitionReg(ctx, r, 'cancelled', { claim_expires_at: null });
      notify(ctx, r.user_id, 'claim_expired', 'Claim window ended', 'Your 2-hour window to claim the seat ended, so it went to the next person in line.', r.event_id);
      promoteWaitlist(ctx, r.event_id); out.claims_expired++;
    });
  for (const e of ctx.all(`SELECT * FROM events WHERE status IN ('published','confirmed','full') AND starts_at<=?`, now()))
    tx(ctx, () => {
      if (e.status === 'published') { cancelEvent(ctx, e.id, { reason: 'min_not_met', byHost: false, actor: 'system' }); out.auto_cancelled.push(e.id); }
      else { transitionEvent(ctx, e.id, 'running', { actor: 'system' }); out.started.push(e.id); }
    });
  for (const e of ctx.all(`SELECT id, ends_at FROM events WHERE status='running'`))
    if (Date.parse(e.ends_at) + 2 * HOUR <= ctx.nowMs()) { completeEvent(ctx, e.id); out.completed.push(e.id); }
  out.forfeited_final = finalizeForfeitures(ctx);
  out.nudges = sendNudges(ctx);
  for (const r of ctx.all(`SELECT * FROM chat_rooms WHERE archived=0 AND archive_at IS NOT NULL AND archive_at<=?`, now()))
    tx(ctx, () => { ctx.run('UPDATE chat_rooms SET archived=1 WHERE id=?', r.id); sysMsg(ctx, r.id, 'This chat is now archived (read-only).'); out.archived++; });
  for (const fn of sweepHooks) tx(ctx, () => fn(ctx, out));
  return out;
}

// Host lets a rejected / removed person try again (they must still tap interest themselves).
export function readmit(ctx, staffUser, eventId, userId) {
  return tx(ctx, () => {
    const ev = mustEvent(ctx, eventId);
    if (!isStaff(ctx, ev, staffUser.id)) throw err(403, 'FORBIDDEN', 'Host only');
    const reg = ctx.get('SELECT * FROM registrations WHERE event_id=? AND user_id=?', ev.id, userId);
    if (!reg || reg.state !== 'rejected') throw err(409, 'NOT_REJECTED', 'This person was not rejected or removed');
    ctx.run(`UPDATE registrations SET state='cancelled', updated_at=? WHERE id=?`, ctx.nowISO(), reg.id);
    audit(ctx, staffUser.id, 'registration.readmit', 'registration', reg.id, { event_id: ev.id });
    notify(ctx, userId, 'readmitted', 'The host gave you another chance', `The host says you are welcome to join ${ev.title} again. Tap Interested to rejoin.`, ev.id);
    return getReg(ctx, reg.id);
  });
}
