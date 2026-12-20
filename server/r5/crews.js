// Crews: small groups (3-8) who mutually said "would meet again" after the same event. Opt-in, persistent group chat (no DMs, no host).
import { err, uuid, firstName, jparse, maskField } from '../util.js';
import * as L from '../lifecycle.js';
import { createRequest, requestView } from './requests.js';

export const MAX_CREWS = 3, MIN_SIZE = 3, MAX_SIZE = 8;
const lastInitial = (name) => { const p = String(name || '').trim().split(/\s+/); return p.length > 1 ? (p[p.length - 1].match(/\p{L}/u)?.[0] || '').toUpperCase() || null : null; };
const blockedPair = (ctx, a, b) => !!ctx.get('SELECT 1 x FROM blocks WHERE (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?)', a, b, b, a);
export const crewCount = (ctx, uid) => ctx.get(`SELECT COUNT(*) n FROM crew_members m JOIN crews c ON c.id=m.crew_id WHERE m.user_id=? AND m.state IN ('invited','member') AND c.status='active'`, uid).n;

/** Greedy cliques of 3-8 attendees where every pair mutually picked each other. Pure over the DB state. */
export function computeCliques(ctx, evId) {
  const att = ctx.all(`SELECT user_id FROM registrations WHERE event_id=? AND state='attended'`, evId).map((x) => x.user_id);
  const attSet = new Set(att);
  const done = new Set(ctx.all(`SELECT m.user_id FROM crew_members m JOIN crews c ON c.id=m.crew_id WHERE c.source_event_id=?`, evId).map((x) => x.user_id));
  const eligible = att.filter((u) => !done.has(u) && crewCount(ctx, u) < MAX_CREWS);
  const picks = new Set(ctx.all('SELECT from_user, to_user FROM would_meet_again WHERE event_id=?', evId).map((x) => x.from_user + '>' + x.to_user));
  const adj = new Map(eligible.map((u) => [u, new Set()]));
  for (const a of eligible) for (const b of eligible) if (a < b && attSet.has(b) && picks.has(a + '>' + b) && picks.has(b + '>' + a) && !blockedPair(ctx, a, b)) { adj.get(a).add(b); adj.get(b).add(a); }
  const remaining = new Set(eligible), out = [];
  for (;;) {
    let best = null;
    const deg = (u) => [...adj.get(u)].filter((v) => remaining.has(v)).length;
    for (const seed of [...remaining].sort((a, b) => deg(b) - deg(a) || (a < b ? -1 : 1))) {
      const clique = [seed];
      for (const c of [...adj.get(seed)].filter((v) => remaining.has(v)).sort((a, b) => deg(b) - deg(a) || (a < b ? -1 : 1))) {
        if (clique.length >= MAX_SIZE) break;
        if (clique.every((m) => adj.get(m).has(c))) clique.push(c);
      }
      if (clique.length >= MIN_SIZE && (!best || clique.length > best.length)) best = clique;
    }
    if (!best) break;
    out.push(best); for (const u of best) remaining.delete(u);
  }
  return out;
}

export function offerCrews(ctx, ev) {
  if (ev.status !== 'completed') return [];
  const made = [];
  for (const members of computeCliques(ctx, ev.id)) {
    const id = uuid(), now = ctx.nowISO(), name = maskField((ev.title.split(/\s+/).slice(0, 2).join(' ') + ' crew').slice(0, 40), 'name').text;
    ctx.run('INSERT INTO crews(id,name,source_event_id,created_at) VALUES (?,?,?,?)', id, name, ev.id, now);
    for (const u of members) {
      ctx.run('INSERT INTO crew_members(crew_id,user_id,state,invited_at) VALUES (?,?,?,?)', id, u, 'invited', now);
      L.notify(ctx, u, 'crew_offer', 'You and a few others clicked', `${members.length - 1} people from ${ev.title} also want to meet again. Start a crew (a private group chat for you all)? You can rename it and leave any time.`, ev.id, { crew_id: id, suggested_name: name });
    }
    made.push(id);
  }
  return made;
}

const mustCrew = (ctx, id) => { const c = ctx.get('SELECT * FROM crews WHERE id=?', id); if (!c || c.status !== 'active') throw err(404, 'CREW_NOT_FOUND', 'Crew not found'); return c; };
const myRow = (ctx, crewId, uid) => ctx.get('SELECT * FROM crew_members WHERE crew_id=? AND user_id=?', crewId, uid);
const needMember = (ctx, crewId, user) => { const m = myRow(ctx, crewId, user.id); if (!m || m.state !== 'member') throw err(403, 'NOT_IN_CREW', 'You are not in this crew'); return m; };

function ensureRoom(ctx, crew) {
  let room = ctx.get('SELECT * FROM chat_rooms WHERE crew_id=?', crew.id);
  if (!room) {
    const id = uuid();
    ctx.run('INSERT INTO chat_rooms(id,event_id,mode,crew_id,created_at) VALUES (?,?,?,?,?)', id, 'crew:' + crew.id, 'open', crew.id, ctx.nowISO());
    room = ctx.get('SELECT * FROM chat_rooms WHERE id=?', id);
  }
  return room;
}
export const roomOfCrew = (ctx, crewId) => ctx.get('SELECT * FROM chat_rooms WHERE crew_id=?', crewId);

export function crewView(ctx, crew, viewer) {
  const my = myRow(ctx, crew.id, viewer.id);
  const members = ctx.all(`SELECT u.*, m.state FROM crew_members m JOIN users u ON u.id=m.user_id WHERE m.crew_id=? AND m.state IN ('invited','member')`, crew.id)
    .filter((u) => u.id === viewer.id || !blockedPair(ctx, viewer.id, u.id))
    .map((u) => ({ first_name: firstName(u.name), initial: lastInitial(u.name), avatar: jparse(u.avatar, null), state: u.state, is_me: u.id === viewer.id }));
  const room = my?.state === 'member' ? roomOfCrew(ctx, crew.id) : null;
  const src = crew.source_event_id ? ctx.get('SELECT title FROM events WHERE id=?', crew.source_event_id) : null;
  return { id: crew.id, name: crew.name, my_state: my?.state || null, members, member_count: members.filter((m) => m.state === 'member').length, room_id: room?.id || null, origin: { event_title: src?.title || null }, created_at: crew.created_at };
}
export function myCrews(ctx, user) {
  const rows = ctx.all(`SELECT c.* FROM crews c JOIN crew_members m ON m.crew_id=c.id WHERE m.user_id=? AND m.state IN ('invited','member') AND c.status='active' ORDER BY c.created_at DESC`, user.id);
  const crews = rows.map((c) => crewView(ctx, c, user));
  return { crews, invites_count: crews.filter((c) => c.my_state === 'invited').length, max_crews: MAX_CREWS };
}

export function acceptCrew(ctx, user, crewId, name) {
  return L.tx(ctx, () => {
    const crew = mustCrew(ctx, crewId), m = myRow(ctx, crewId, user.id);
    if (!m || m.state === 'declined' || m.state === 'left') throw err(404, 'CREW_NOT_FOUND', 'Crew not found');
    if (m.state === 'member') return crewView(ctx, crew, user);
    for (const o of ctx.all(`SELECT user_id FROM crew_members WHERE crew_id=? AND state='member'`, crewId)) if (blockedPair(ctx, o.user_id, user.id)) throw err(409, 'CREW_BLOCKED', 'You cannot join this crew.');
    if (name != null) { if (typeof name !== 'string' || !name.trim() || name.length > 40) throw err(400, 'VALIDATION', 'name must be 1-40 characters'); ctx.run('UPDATE crews SET name=? WHERE id=?', maskField(name.trim(), 'name').text, crewId); }
    ctx.run(`UPDATE crew_members SET state='member', joined_at=? WHERE crew_id=? AND user_id=?`, ctx.nowISO(), crewId, user.id);
    const room = ensureRoom(ctx, crew);
    ctx.run(`INSERT INTO chat_memberships(room_id,user_id,role,joined_at) VALUES (?,?, 'member', ?) ON CONFLICT(room_id,user_id) DO UPDATE SET removed=0`, room.id, user.id, ctx.nowISO());
    L.sysMsg(ctx, room.id, `${firstName(user.name)} joined the crew.`);
    return crewView(ctx, ctx.get('SELECT * FROM crews WHERE id=?', crewId), user);
  });
}
export function declineCrew(ctx, user, crewId) {
  const crew = mustCrew(ctx, crewId), m = myRow(ctx, crewId, user.id);
  if (!m || m.state !== 'invited') throw err(409, 'NOT_INVITED', 'No pending invite');
  ctx.run(`UPDATE crew_members SET state='declined' WHERE crew_id=? AND user_id=?`, crewId, user.id);
  maybeDissolve(ctx, crew);
  return { declined: true };
}
export function leaveCrew(ctx, user, crewId) {
  const crew = mustCrew(ctx, crewId); needMember(ctx, crewId, user);
  ctx.run(`UPDATE crew_members SET state='left' WHERE crew_id=? AND user_id=?`, crewId, user.id);
  const room = roomOfCrew(ctx, crewId);
  if (room) { ctx.run('UPDATE chat_memberships SET removed=1 WHERE room_id=? AND user_id=?', room.id, user.id); L.sysMsg(ctx, room.id, `${firstName(user.name)} left the crew.`); }
  maybeDissolve(ctx, crew);
  return { left: true };
}
function maybeDissolve(ctx, crew) {
  const n = ctx.get(`SELECT COUNT(*) n FROM crew_members WHERE crew_id=? AND state IN ('invited','member')`, crew.id).n;
  if (n < 2) dissolveCrew(ctx, crew, 'not_enough_members');
}
export function dissolveCrew(ctx, crew, reason = 'admin') {
  ctx.run(`UPDATE crews SET status='dissolved' WHERE id=?`, crew.id);
  const room = roomOfCrew(ctx, crew.id);
  if (room) { L.sysMsg(ctx, room.id, 'This crew was closed.'); ctx.run('UPDATE chat_rooms SET archived=1 WHERE id=?', room.id); }
  if (reason === 'admin') for (const m of ctx.all(`SELECT user_id FROM crew_members WHERE crew_id=? AND state IN ('invited','member')`, crew.id)) L.notify(ctx, m.user_id, 'crew_closed', 'Your crew was closed', `The crew "${crew.name}" was closed by Chalo support.`, null, { crew_id: crew.id });
  return { dissolved: true };
}
export function renameCrew(ctx, user, crewId, name) {
  const crew = mustCrew(ctx, crewId); needMember(ctx, crewId, user);
  if (typeof name !== 'string' || !name.trim() || name.length > 40) throw err(400, 'VALIDATION', 'name must be 1-40 characters');
  ctx.run('UPDATE crews SET name=? WHERE id=?', maskField(name.trim(), 'name').text, crewId);
  return crewView(ctx, ctx.get('SELECT * FROM crews WHERE id=?', crewId), user);
}
export function proposePlan(ctx, user, crewId, body) {
  const crew = mustCrew(ctx, crewId); needMember(ctx, crewId, user);
  const r = createRequest(ctx, user, body || {}, { crew_id: crewId });
  const room = roomOfCrew(ctx, crewId);
  if (room) L.sysMsg(ctx, room.id, `${firstName(user.name)} proposed a plan: ${r.title}. It is on the request board; tap +1 to back it.`);
  return { request: requestView(ctx, r, user) };
}
export const CREW_INVITES_PER_WEEK = 2;
export function inviteToEvent(ctx, user, crewId, ev) {
  const crew = mustCrew(ctx, crewId); needMember(ctx, crewId, user);
  if (ctx.get(`SELECT COUNT(*) n FROM event_nudges WHERE kind=? AND sent_at>?`, 'crew_invite:' + crewId, new Date(ctx.nowMs() - 7 * 86400000).toISOString()).n >= CREW_INVITES_PER_WEEK) throw err(429, 'CREW_INVITE_LIMIT', `A crew can suggest up to ${CREW_INVITES_PER_WEEK} plans a week.`);
  if (!ctx.run('INSERT OR IGNORE INTO event_nudges(event_id,kind,sent_at) VALUES (?,?,?)', ev.id, 'crew_invite:' + crewId, ctx.nowISO()).changes) throw err(409, 'ALREADY_INVITED', 'Your crew was already invited to this plan');
  let n = 0;
  for (const m of ctx.all(`SELECT user_id FROM crew_members WHERE crew_id=? AND state='member' AND user_id<>?`, crewId, user.id)) {
    if (blockedPair(ctx, m.user_id, user.id)) continue;
    L.notify(ctx, m.user_id, 'crew_event_invite', 'Your crew is looking at a plan', `${firstName(user.name)} suggests ${ev.title} for the crew. Take a look.`, ev.id, { crew_id: crewId, event_id: ev.id }); n++;
  }
  const room = roomOfCrew(ctx, crewId);
  if (room) L.sysMsg(ctx, room.id, `${firstName(user.name)} suggested a plan: ${ev.title}.`);
  return { notified: n };
}
export const adminCrews = (ctx) => ({ crews: ctx.all(`SELECT * FROM crews ORDER BY created_at DESC LIMIT 200`).map((c) => ({ id: c.id, name: c.name, status: c.status, created_at: c.created_at, actions: c.status === 'dissolved' ? [] : ['dissolve'],
  members: ctx.all(`SELECT u.id, u.name, m.state FROM crew_members m JOIN users u ON u.id=m.user_id WHERE m.crew_id=?`, c.id).map((u) => ({ user_id: u.id, first_name: firstName(u.name), state: u.state })) })) });
