// Bring-one: a Sure member gets a personal link for ONE friend. No cash, no credits: purely a way to bring someone along.
import { err, uuid, token, firstName } from '../util.js';
import * as L from '../lifecycle.js';

export function createInvite(ctx, user, ev, baseUrl) {
  const reg = ctx.get('SELECT * FROM registrations WHERE event_id=? AND user_id=?', ev.id, user.id);
  if (!reg || !['sure'].includes(reg.state)) throw err(403, 'NOT_SURE', 'Lock your own seat (Sure) first, then you can bring one friend.');
  if (reg.invited_by) throw err(403, 'GUEST_CANNOT_INVITE', 'You joined through a friend\'s invite. Guests cannot invite further.');
  if (!L.OPEN_EVENT.includes(ev.status) || ev.starts_at <= ctx.nowISO()) throw err(409, 'EVENT_NOT_OPEN', 'This plan is not open for joining');
  let inv = ctx.get('SELECT * FROM invites WHERE event_id=? AND inviter_id=?', ev.id, user.id);
  if (inv && inv.redeemed_at) throw err(409, 'INVITE_LIMIT', 'You already brought a friend to this plan (one guest per member).');
  if (!inv) {
    const id = uuid();
    ctx.run('INSERT INTO invites(id,event_id,inviter_id,token,created_at) VALUES (?,?,?,?,?)', id, ev.id, user.id, token(9), ctx.nowISO());
    inv = ctx.get('SELECT * FROM invites WHERE id=?', id);
  }
  const url = `${baseUrl}/e/${ev.slug}?inv=${inv.token}`; // the inv token alone grants view of this one event until redeemed or expired; never embed the share token
  return { url, token: inv.token, invite: { id: inv.id, redeemed: false } };
}

/** What the landing page needs about a ?inv= token (works for anonymous viewers). */
export function inviteInfo(ctx, ev, tok) {
  if (typeof tok !== 'string' || !tok) return null;
  const inv = ctx.get('SELECT * FROM invites WHERE event_id=? AND token=?', ev.id, tok);
  if (!inv) return { valid: false, inviter_first_name: null, can_join: false, reason: 'INVITE_NOT_FOUND' };
  const inviter = L.getUser(ctx, inv.inviter_id), ireg = ctx.get('SELECT state FROM registrations WHERE event_id=? AND user_id=?', ev.id, inv.inviter_id);
  const open = L.OPEN_EVENT.includes(ev.status) && ev.starts_at > ctx.nowISO();
  let reason = null;
  if (inv.redeemed_at) reason = 'INVITE_USED'; else if (Date.parse(inv.created_at) + L.INVITE_TTL_MS <= ctx.nowMs()) reason = 'INVITE_EXPIRED'; else if (!ireg || !['sure', 'attended'].includes(ireg.state)) reason = 'INVITER_NOT_GOING'; else if (!open) reason = 'EVENT_NOT_OPEN';
  return { valid: !reason, inviter_first_name: firstName(inviter?.name), can_join: !reason, reason, women_only: ev.gender_rule === 'women_only' };
}

/** After a successful /interest with a token: records invited_by + pair_id. Never throws (an invite must not block joining). */
export function applyInvite(ctx, user, ev, tok) {
  if (typeof tok !== 'string' || !tok) return null;
  const inv = ctx.get('SELECT * FROM invites WHERE event_id=? AND token=?', ev.id, tok);
  if (!inv) return { applied: false, reason: 'INVITE_NOT_FOUND' };
  if (inv.inviter_id === user.id) return { applied: false, reason: 'OWN_INVITE' };
  const reg = ctx.get('SELECT * FROM registrations WHERE event_id=? AND user_id=?', ev.id, user.id);
  if (!reg || !L.ACTIVE_REG.includes(reg.state)) return { applied: false, reason: 'NOT_REGISTERED' };
  if (inv.guest_user_id === user.id) return { applied: true, reason: null };
  if (inv.redeemed_at) return { applied: false, reason: 'INVITE_USED' };
  if (Date.parse(inv.created_at) + L.INVITE_TTL_MS <= ctx.nowMs()) return { applied: false, reason: 'INVITE_EXPIRED' };
  const ireg = ctx.get('SELECT * FROM registrations WHERE event_id=? AND user_id=?', ev.id, inv.inviter_id);
  if (!ireg || ireg.state !== 'sure') return { applied: false, reason: 'INVITER_NOT_GOING' };
  if (reg.invited_by || reg.created_at < inv.created_at) return { applied: false, reason: 'ALREADY_JOINED' };
  L.tx(ctx, () => {
    ctx.run('UPDATE registrations SET invited_by=?, pair_id=? WHERE id=?', inv.inviter_id, inv.id, reg.id);
    ctx.run('UPDATE registrations SET pair_id=? WHERE id=?', inv.id, ireg.id);
    ctx.run('UPDATE invites SET guest_user_id=?, redeemed_at=? WHERE id=?', user.id, ctx.nowISO(), inv.id);
  });
  L.notify(ctx, inv.inviter_id, 'invite_joined', 'Your friend is in', `${firstName(user.name)} joined ${ev.title} through your link. Nudge them to lock their seat.`, ev.id);
  return { applied: true, reason: null };
}

export const cameWithFriendCount = (ctx, evId) => ctx.get(`SELECT COUNT(*) n FROM registrations WHERE event_id=? AND invited_by IS NOT NULL AND state IN ('maybe','sure','attended')`, evId).n;

export function inviteStats(ctx, { hostId = null, eventId = null } = {}) {
  const evs = eventId ? [eventId] : hostId ? ctx.all('SELECT id FROM events WHERE host_id=?', hostId).map((x) => x.id) : ctx.all('SELECT id FROM events').map((x) => x.id);
  let sent = 0, maybe = 0, sure = 0, attended = 0, sureSeats = 0, inviteSureSeats = 0;
  for (const id of evs) {
    sent += ctx.get('SELECT COUNT(*) n FROM invites WHERE event_id=?', id).n;
    for (const g of ctx.all(`SELECT r.state, r.seats FROM invites i JOIN registrations r ON r.event_id=i.event_id AND r.user_id=i.guest_user_id WHERE i.event_id=? AND i.guest_user_id IS NOT NULL`, id)) {
      maybe++; if (['sure', 'attended'].includes(g.state)) { sure++; inviteSureSeats += g.seats; } if (g.state === 'attended') attended++;
    }
    sureSeats += ctx.get(`SELECT COALESCE(SUM(seats),0) s FROM registrations WHERE event_id=? AND state IN ('sure','attended')`, id).s;
  }
  return { invites: { sent, joined_maybe: maybe, invite_to_maybe_pct: sent ? Math.round(maybe * 100 / sent) : null, joined_sure: sure, attended, sure_seats_from_invites_pct: sureSeats ? Math.round(inviteSureSeats * 100 / sureSeats) : null } };
}
