// Co-host invites: an invite never grants access by itself. The invitee must accept; invites expire.
// Answering is identical whether or not the phone has an account (no phone enumeration).
import { err, uuid, firstName, HOUR } from './util.js';
import { notify, getEvent, getUser, isStaff, audit } from './lifecycle.js';

export const INVITE_TTL_MS = 7 * 24 * HOUR;
export const MAX_COHOSTS = 5;
const normPhoneLoose = (ph) => { const d = String(ph ?? '').replace(/\D/g, '').slice(-10); return /^[6-9]\d{9}$/.test(d) ? '+91' + d : null; };

function sendInvite(ctx, inv, ev, userId) {
  const host = ctx.get('SELECT display_name FROM hosts WHERE id=?', ev.host_id);
  notify(ctx, userId, 'cohost_invite', 'You are invited to co-host a plan', `${host?.display_name || 'A host'} invited you to co-host ${ev.title}. Open the invite to accept or decline.`, ev.id, { invite_id: inv.id, event_id: ev.id });
}

/** Create (or refresh) invites. Never throws for unknown / malformed numbers: the caller always sees the same answer. */
export function inviteCohosts(ctx, ev, invitedBy, phones) {
  if (!Array.isArray(phones)) return;
  for (const raw of phones.slice(0, 10)) {
    const phone = normPhoneLoose(raw);
    if (!phone) continue;
    const u = ctx.get('SELECT id FROM users WHERE phone=?', phone);
    if (u && isStaff(ctx, ev, u.id)) continue; // already staff (or the owner): nothing to do
    const now = ctx.nowISO(), exp = new Date(ctx.nowMs() + INVITE_TTL_MS).toISOString();
    const open = ctx.get('SELECT COUNT(*) n FROM cohost_invites WHERE event_id=? AND status IN (\'pending\',\'accepted\')', ev.id).n;
    const ex = ctx.get('SELECT * FROM cohost_invites WHERE event_id=? AND phone=?', ev.id, phone);
    if (!ex && open >= MAX_COHOSTS) continue;
    let inv;
    if (ex) {
      if (ex.status === 'accepted' || (ex.status === 'pending' && ex.expires_at > now)) continue;
      ctx.run(`UPDATE cohost_invites SET status='pending', user_id=?, invited_by=?, created_at=?, expires_at=? WHERE id=?`, u?.id || null, invitedBy, now, exp, ex.id);
      inv = ctx.get('SELECT * FROM cohost_invites WHERE id=?', ex.id);
    } else {
      const id = uuid();
      ctx.run('INSERT INTO cohost_invites(id,event_id,phone,user_id,invited_by,created_at,expires_at) VALUES (?,?,?,?,?,?,?)', id, ev.id, phone, u?.id || null, invitedBy, now, exp);
      inv = ctx.get('SELECT * FROM cohost_invites WHERE id=?', id);
    }
    if (u) sendInvite(ctx, inv, ev, u.id);
  }
}

/** A person who just signed up with an invited number sees their pending invites straight away. */
export function linkInvitesOnSignup(ctx, user) {
  for (const inv of ctx.all(`SELECT * FROM cohost_invites WHERE phone=? AND status='pending' AND expires_at>?`, user.phone, ctx.nowISO())) {
    ctx.run('UPDATE cohost_invites SET user_id=? WHERE id=?', user.id, inv.id);
    const ev = getEvent(ctx, inv.event_id);
    if (ev && !['cancelled', 'completed'].includes(ev.status)) sendInvite(ctx, inv, ev, user.id);
  }
}

export function myInvites(ctx, user) {
  const rows = ctx.all(`SELECT * FROM cohost_invites WHERE (phone=? OR user_id=?) AND status='pending' AND expires_at>? ORDER BY created_at DESC`, user.phone, user.id, ctx.nowISO());
  return rows.map((i) => ({ i, ev: getEvent(ctx, i.event_id) })).filter((x) => x.ev && !['cancelled', 'completed'].includes(x.ev.status)).map(({ i, ev }) => ({
    id: i.id, event: { id: ev.id, title: ev.title, starts_at: ev.starts_at, area: ev.area }, host_name: ctx.get('SELECT display_name FROM hosts WHERE id=?', ev.host_id)?.display_name || null, expires_at: i.expires_at }));
}

function mine(ctx, user, id) {
  const inv = ctx.get('SELECT * FROM cohost_invites WHERE id=?', id);
  if (!inv || !(inv.phone === user.phone || inv.user_id === user.id)) throw err(404, 'INVITE_NOT_FOUND', 'Invite not found');
  return inv;
}
export function acceptInvite(ctx, user, id) {
  const inv = mine(ctx, user, id);
  if (inv.status !== 'pending') throw err(409, 'INVITE_NOT_PENDING', `This invite was already ${inv.status}`);
  if (inv.expires_at <= ctx.nowISO()) throw err(410, 'INVITE_EXPIRED', 'This invite has expired. Ask the host to send a new one.');
  const ev = getEvent(ctx, inv.event_id);
  if (!ev || ['cancelled', 'completed'].includes(ev.status)) throw err(409, 'EVENT_CLOSED', 'This plan is no longer running');
  if (ctx.get(`SELECT 1 x FROM registrations WHERE event_id=? AND user_id=? AND state IN ('maybe','sure','waitlist','pending_approval','attended')`, ev.id, user.id))
    throw err(409, 'ALREADY_ATTENDEE', 'You are already signed up as an attendee of this plan');
  ctx.run('INSERT OR IGNORE INTO event_cohosts(event_id,user_id) VALUES (?,?)', ev.id, user.id);
  ctx.run(`UPDATE cohost_invites SET status='accepted', user_id=? WHERE id=?`, user.id, inv.id);
  const room = ctx.get('SELECT * FROM chat_rooms WHERE event_id=?', ev.id);
  if (room) ctx.run(`INSERT INTO chat_memberships(room_id,user_id,role,joined_at) VALUES (?,?, 'cohost', ?) ON CONFLICT(room_id,user_id) DO UPDATE SET role='cohost', removed=0`, room.id, user.id, ctx.nowISO());
  const hostUser = ctx.get('SELECT user_id FROM hosts WHERE id=?', ev.host_id)?.user_id;
  if (hostUser) notify(ctx, hostUser, 'cohost_accepted', 'Co-host joined', `${firstName(user.name)} accepted your co-host invite for ${ev.title}.`, ev.id);
  audit(ctx, user.id, 'cohost.accept', 'event', ev.id, { invite_id: inv.id });
  return { ok: true, event_id: ev.id };
}
export function declineInvite(ctx, user, id) {
  const inv = mine(ctx, user, id);
  if (inv.status !== 'pending') throw err(409, 'INVITE_NOT_PENDING', `This invite was already ${inv.status}`);
  ctx.run(`UPDATE cohost_invites SET status='declined', user_id=? WHERE id=?`, user.id, inv.id);
  return { ok: true };
}

export function listEventInvites(ctx, ev) {
  const now = ctx.nowISO();
  return ctx.all('SELECT * FROM cohost_invites WHERE event_id=? ORDER BY created_at', ev.id).filter((i) => i.status !== 'revoked').map((i) => ({
    id: i.id, phone_masked: i.phone.slice(0, 3) + ' •••••• ' + i.phone.slice(-2), status: i.status === 'pending' && i.expires_at <= now ? 'expired' : i.status, expires_at: i.expires_at }));
}
export function revokeInvite(ctx, ev, inviteId) {
  const inv = ctx.get('SELECT * FROM cohost_invites WHERE id=? AND event_id=?', inviteId, ev.id);
  if (!inv) throw err(404, 'INVITE_NOT_FOUND', 'Invite not found');
  if (inv.status === 'accepted' && inv.user_id) {
    ctx.run('DELETE FROM event_cohosts WHERE event_id=? AND user_id=?', ev.id, inv.user_id);
    const room = ctx.get('SELECT id FROM chat_rooms WHERE event_id=?', ev.id);
    if (room) ctx.run(`UPDATE chat_memberships SET removed=1 WHERE room_id=? AND user_id=? AND role='cohost'`, room.id, inv.user_id);
  }
  ctx.run(`UPDATE cohost_invites SET status='revoked' WHERE id=?`, inv.id);
  return { ok: true };
}
