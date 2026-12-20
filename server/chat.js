import { err, uuid, maskSensitive, maskField, firstName, jparse } from './util.js';
import { tx, getEvent, getUser, isStaff, sysMsg, notify, cancelRegistration } from './lifecycle.js';
import { publicUser } from './serializers.js';
import { leaveCrew } from './r5/crews.js';

export function membership(ctx, roomId, userId) {
  const m = ctx.get('SELECT * FROM chat_memberships WHERE room_id=? AND user_id=?', roomId, userId);
  if (!m || m.removed) throw err(403, 'NOT_IN_ROOM', 'You are not in this chat');
  return m;
}
export function getRoom(ctx, id) {
  const r = ctx.get('SELECT * FROM chat_rooms WHERE id=?', id);
  if (!r) throw err(404, 'ROOM_NOT_FOUND', 'Chat not found');
  return r;
}
const isMod = (m) => m.role === 'host' || m.role === 'cohost';

export function pollView(ctx, pollId, userId) {
  const p = ctx.get('SELECT * FROM polls WHERE id=?', pollId);
  if (!p) return null;
  const opts = ctx.all('SELECT * FROM poll_options WHERE poll_id=? ORDER BY pos', pollId);
  const votes = ctx.all('SELECT option_id, COUNT(*) n FROM poll_votes WHERE poll_id=? GROUP BY option_id', pollId);
  const mine = ctx.get('SELECT option_id FROM poll_votes WHERE poll_id=? AND user_id=?', pollId, userId);
  return { id: p.id, question: p.question, options: opts.map((o) => ({ id: o.id, label: o.label, votes: votes.find((v) => v.option_id === o.id)?.n || 0 })),
    my_vote: mine ? mine.option_id : null, total_votes: votes.reduce((a, v) => a + v.n, 0) };
}

export const roleBadge = (role) => (role === 'host' ? 'Host' : role === 'cohost' ? 'Co-host' : null);

export function msgView(ctx, m, viewerId, roles) {
  const u = m.user_id ? getUser(ctx, m.user_id) : null;
  return { id: m.id, seq: m.seq, room_id: m.room_id, type: m.type, body: m.body, client_msg_id: m.client_msg_id, masked: !!m.masked, created_at: m.created_at,
    user: u ? { ...publicUser(u), role: roles.get(u.id) || 'member', role_badge: roleBadge(roles.get(u.id)) } : null, poll: m.poll_id ? pollView(ctx, m.poll_id, viewerId) : undefined };
}
const rolesOf = (ctx, roomId) => new Map(ctx.all('SELECT user_id, role FROM chat_memberships WHERE room_id=?', roomId).map((r) => [r.user_id, r.role]));

/** Predicate: is this message hidden from `viewerId`? Things I blocked are always hidden; in crew rooms, things written by someone who blocked me AFTER the block are hidden too. */
export function hiddenFor(ctx, room, viewerId) {
  const iBlocked = new Set(ctx.all('SELECT blocked_id FROM blocks WHERE blocker_id=?', viewerId).map((b) => b.blocked_id));
  const blockedMe = room.crew_id ? new Map(ctx.all('SELECT blocker_id, created_at FROM blocks WHERE blocked_id=?', viewerId).map((b) => [b.blocker_id, b.created_at])) : new Map();
  return (m) => !!m.user_id && (iBlocked.has(m.user_id) || (blockedMe.has(m.user_id) && m.created_at >= blockedMe.get(m.user_id)));
}
export function listMessages(ctx, roomId, user, after = 0, limit = 100) {
  const room = getRoom(ctx, roomId); membership(ctx, roomId, user.id);
  const hidden = hiddenFor(ctx, room, user.id);
  let rows;
  if (after > 0) rows = ctx.all('SELECT * FROM messages WHERE room_id=? AND seq>? ORDER BY seq LIMIT ?', roomId, after, limit);
  else rows = ctx.all('SELECT * FROM (SELECT * FROM messages WHERE room_id=? ORDER BY seq DESC LIMIT ?) ORDER BY seq', roomId, limit);
  const roles = rolesOf(ctx, roomId);
  const messages = rows.filter((m) => !hidden(m)).map((m) => msgView(ctx, m, user.id, roles));
  const last = rows.length ? rows[rows.length - 1].seq : after;
  return { messages, last_seq: last, room: { mode: room.mode, archived: !!room.archived, pinned_message_id: room.pinned_message_id, banner: room.banner } };
}

export function postMessage(ctx, roomId, user, { body, client_msg_id, type = 'text' }) {
  return tx(ctx, () => {
    const room = getRoom(ctx, roomId), m = membership(ctx, roomId, user.id);
    if (room.archived) throw err(403, 'ROOM_ARCHIVED', 'This chat is archived');
    if (typeof body !== 'string' || !body.trim() || body.length > 2000) throw err(400, 'VALIDATION', 'body must be 1-2000 characters');
    if (!['text', 'announcement'].includes(type)) throw err(400, 'VALIDATION', 'type must be text or announcement');
    if (type === 'announcement' && !isMod(m)) throw err(403, 'FORBIDDEN', 'Only hosts can post announcements');
    if (room.mode === 'announcement_only' && !isMod(m)) throw err(403, 'ANNOUNCEMENT_ONLY', 'Only the host can post in this chat');
    const cid = client_msg_id ? String(client_msg_id).slice(0, 64) : uuid();
    const dup = ctx.get('SELECT * FROM messages WHERE room_id=? AND user_id=? AND client_msg_id=?', roomId, user.id, cid);
    if (dup) return { message: msgView(ctx, dup, user.id, rolesOf(ctx, roomId)), duplicate: true };
    const recent = ctx.get('SELECT COUNT(*) n FROM messages WHERE room_id=? AND user_id=? AND created_at>?', roomId, user.id, new Date(ctx.nowMs() - 10000).toISOString()).n;
    if (recent >= 15) throw err(429, 'RATE_LIMITED', 'Slow down a little');
    const mk = maskSensitive(body.trim());
    const id = uuid();
    ctx.run('INSERT INTO messages(id,room_id,user_id,type,body,client_msg_id,masked,created_at) VALUES (?,?,?,?,?,?,?,?)', id, roomId, user.id, type, mk.text, cid, mk.masked ? 1 : 0, ctx.nowISO());
    const row = ctx.get('SELECT * FROM messages WHERE id=?', id);
    return { message: msgView(ctx, row, user.id, rolesOf(ctx, roomId)), masked: mk.masked };
  });
}

export function createPoll(ctx, roomId, user, { question, options }) {
  return tx(ctx, () => {
    const room = getRoom(ctx, roomId), m = membership(ctx, roomId, user.id);
    if (room.archived) throw err(403, 'ROOM_ARCHIVED', 'This chat is archived');
    if (room.mode === 'announcement_only' && !isMod(m)) throw err(403, 'ANNOUNCEMENT_ONLY', 'Only the host can post in this chat');
    if (!isMod(m) && !room.members_can_poll) throw err(403, 'POLL_HOST_ONLY', 'Only the host can create polls in this chat');
    if (typeof question !== 'string' || !question.trim() || question.length > 200) throw err(400, 'VALIDATION', 'question required (max 200)');
    if (!Array.isArray(options) || options.length < 2 || options.length > 6 || options.some((o) => typeof o !== 'string' || !o.trim() || o.length > 80)) throw err(400, 'VALIDATION', '2-6 options required');
    const pid = uuid(), now = ctx.nowISO(), q = maskSensitive(question.trim()).text;
    ctx.run('INSERT INTO polls(id,room_id,question,created_by,created_at) VALUES (?,?,?,?,?)', pid, roomId, q, user.id, now);
    options.forEach((o, i) => ctx.run('INSERT INTO poll_options(id,poll_id,label,pos) VALUES (?,?,?,?)', uuid(), pid, maskSensitive(o.trim()).text, i));
    const mid = uuid();
    ctx.run(`INSERT INTO messages(id,room_id,user_id,type,body,poll_id,created_at) VALUES (?,?,?,'poll',?,?,?)`, mid, roomId, user.id, q, pid, now);
    return { message: msgView(ctx, ctx.get('SELECT * FROM messages WHERE id=?', mid), user.id, rolesOf(ctx, roomId)) };
  });
}
export function votePoll(ctx, pollId, user, optionId) {
  return tx(ctx, () => {
    const p = ctx.get('SELECT * FROM polls WHERE id=?', pollId); if (!p) throw err(404, 'NOT_FOUND', 'Poll not found');
    membership(ctx, p.room_id, user.id);
    if (getRoom(ctx, p.room_id).archived) throw err(403, 'ROOM_ARCHIVED', 'This chat is archived');
    if (!ctx.get('SELECT 1 x FROM poll_options WHERE id=? AND poll_id=?', optionId, pollId)) throw err(400, 'VALIDATION', 'Unknown option');
    ctx.run('INSERT INTO poll_votes(poll_id,user_id,option_id) VALUES (?,?,?) ON CONFLICT(poll_id,user_id) DO UPDATE SET option_id=excluded.option_id', pollId, user.id, optionId);
    return { poll: pollView(ctx, pollId, user.id) };
  });
}
export function pinMessage(ctx, roomId, user, msgId) {
  const m = membership(ctx, roomId, user.id);
  if (!isMod(m)) throw err(403, 'FORBIDDEN', 'Only hosts can pin');
  const msg = ctx.get('SELECT * FROM messages WHERE id=? AND room_id=?', msgId, roomId);
  if (!msg) throw err(404, 'NOT_FOUND', 'Message not found');
  const room = getRoom(ctx, roomId);
  const next = room.pinned_message_id === msgId ? null : msgId; // toggle
  ctx.run('UPDATE chat_rooms SET pinned_message_id=? WHERE id=?', next, roomId);
  return { pinned_message_id: next };
}
export function setMode(ctx, roomId, user, body) {
  const m = membership(ctx, roomId, user.id);
  if (!isMod(m)) throw err(403, 'FORBIDDEN', 'Only hosts can change chat settings');
  const { mode, members_can_poll } = typeof body === 'string' ? { mode: body } : (body || {});
  if (mode === undefined && members_can_poll === undefined) throw err(400, 'VALIDATION', 'mode or members_can_poll required');
  const room = getRoom(ctx, roomId);
  if (mode !== undefined) {
    if (!['open', 'announcement_only'].includes(mode)) throw err(400, 'VALIDATION', 'bad mode');
    if (room.archived) throw err(403, 'ROOM_ARCHIVED', 'This chat is archived');
    if (mode !== room.mode) {
      ctx.run('UPDATE chat_rooms SET mode=? WHERE id=?', mode, roomId);
      sysMsg(ctx, roomId, mode === 'announcement_only' ? 'Host switched the chat to announcements only.' : 'Chat is open for everyone again.');
    }
  }
  if (members_can_poll !== undefined) ctx.run('UPDATE chat_rooms SET members_can_poll=? WHERE id=?', members_can_poll ? 1 : 0, roomId);
  const nr = getRoom(ctx, roomId);
  return { mode: nr.mode, members_can_poll: !!nr.members_can_poll };
}
export function toggleMute(ctx, roomId, user, muted) {
  const m = membership(ctx, roomId, user.id);
  const v = muted === undefined ? !m.muted : !!muted;
  ctx.run('UPDATE chat_memberships SET muted=? WHERE room_id=? AND user_id=?', v ? 1 : 0, roomId, user.id);
  return { muted: v };
}
export function leaveChat(ctx, roomId, user) {
  const m = membership(ctx, roomId, user.id);
  if (getRoom(ctx, roomId).crew_id) return leaveCrew(ctx, user, getRoom(ctx, roomId).crew_id);
  if (m.role === 'host') throw err(400, 'HOST_CANNOT_LEAVE', 'Hosts cannot leave their own chat');
  ctx.run('UPDATE chat_memberships SET removed=1 WHERE room_id=? AND user_id=?', roomId, user.id);
  sysMsg(ctx, roomId, `${firstName(user.name)} left the chat.`);
  return { left: true };
}
export function removeFromRoom(ctx, roomId, user, targetId) {
  const m = membership(ctx, roomId, user.id);
  if (!isMod(m)) throw err(403, 'FORBIDDEN', 'Only hosts can remove members');
  const room = getRoom(ctx, roomId), ev = getEvent(ctx, room.event_id), target = getUser(ctx, targetId);
  if (!target) throw err(404, 'NOT_FOUND', 'User not found');
  const tm = ctx.get('SELECT * FROM chat_memberships WHERE room_id=? AND user_id=?', roomId, targetId);
  if (!tm || tm.removed) throw err(404, 'NOT_FOUND', 'Not in this chat');
  if (isMod(tm)) throw err(400, 'CANNOT_REMOVE_HOST', 'Cannot remove a host');
  // Removing someone from the plan = full refund + seat freed + waitlist promotion
  const res = cancelRegistration(ctx, target, ev.id, { byHost: true, reason: 'removed_by_host' });
  // removal behaves like a rejection: no self-rejoin (host can re-admit via POST /host/events/:id/readmit)
  ctx.run(`UPDATE registrations SET state='rejected', updated_at=? WHERE event_id=? AND user_id=?`, ctx.nowISO(), ev.id, targetId);
  ctx.run('UPDATE chat_memberships SET removed=1 WHERE room_id=? AND user_id=?', roomId, targetId);
  notify(ctx, targetId, 'removed', 'The host removed you from the plan', `The host removed you from ${ev.title}.${res.refunded_paise ? ' Your full deposit is refunded.' : ''}`, ev.id);
  return { removed: true, refunded_paise: res.refunded_paise };
}

function crewSummary(ctx, room, user) {
  const crew = ctx.get('SELECT * FROM crews WHERE id=?', room.crew_id);
  const m = ctx.get('SELECT * FROM chat_memberships WHERE room_id=? AND user_id=?', room.id, user.id);
  const hid = hiddenFor(ctx, room, user.id);
  const last = ctx.all('SELECT * FROM messages WHERE room_id=? ORDER BY seq DESC LIMIT 20', room.id).find((m) => !hid(m));
  return { id: room.id, kind: 'crew', crew_id: crew.id, event_id: null, title: crew.name, cover: null, starts_at: null, event_status: null, mode: room.mode, archived: !!room.archived,
    banner: null, role: m.role, muted: !!m.muted, can_post: !room.archived, member_count: ctx.get('SELECT COUNT(*) n FROM chat_memberships WHERE room_id=? AND removed=0', room.id).n,
    last_message: last ? { body: last.body, type: last.type, created_at: last.created_at, seq: last.seq } : null };
}
export function roomSummary(ctx, room, user) {
  if (room.crew_id) return crewSummary(ctx, room, user);
  const ev = getEvent(ctx, room.event_id);
  const m = ctx.get('SELECT * FROM chat_memberships WHERE room_id=? AND user_id=?', room.id, user.id);
  const last = ctx.get('SELECT * FROM messages WHERE room_id=? ORDER BY seq DESC LIMIT 1', room.id);
  const cover = jparse(ev.cover, null);
  return { id: room.id, event_id: ev.id, title: ev.title, cover, starts_at: ev.starts_at, event_status: ev.status, mode: room.mode, archived: !!room.archived,
    banner: room.banner, role: m.role, muted: !!m.muted, can_post: !room.archived && (room.mode === 'open' || isMod(m)), member_count: ctx.get('SELECT COUNT(*) n FROM chat_memberships WHERE room_id=? AND removed=0', room.id).n,
    last_message: last ? { body: last.body, type: last.type, created_at: last.created_at, seq: last.seq } : null };
}
export function roomDetail(ctx, roomId, user) {
  const room = getRoom(ctx, roomId), m = membership(ctx, roomId, user.id);
  if (room.crew_id) {
    const members = ctx.all(`SELECT u.*, cm.role FROM chat_memberships cm JOIN users u ON u.id=cm.user_id WHERE cm.room_id=? AND cm.removed=0 ORDER BY cm.joined_at`, roomId).map((u) => ({ ...publicUser(u), gender: undefined, initial: (String(u.name).trim().split(/\s+/).slice(1).pop() || '').slice(0, 1).toUpperCase() || null, role: 'member', role_badge: null }));
    return { ...crewSummary(ctx, room, user), members, pinned: null, meeting_card: null, members_can_poll: false, can_poll: false, icebreakers: [], first_timer_buddy: false };
  }
  const ev = getEvent(ctx, room.event_id);
  const roles = rolesOf(ctx, roomId);
  const members = ctx.all(`SELECT u.*, cm.role FROM chat_memberships cm JOIN users u ON u.id=cm.user_id WHERE cm.room_id=? AND cm.removed=0 ORDER BY cm.joined_at`, roomId)
    .map((u) => ({ ...publicUser(u), role: u.role, role_badge: roleBadge(u.role) }))
    .sort((a, b) => ({ Host: 0, 'Co-host': 1 }[a.role_badge] ?? 2) - ({ Host: 0, 'Co-host': 1 }[b.role_badge] ?? 2));
  const pinned = room.pinned_message_id ? ctx.get('SELECT * FROM messages WHERE id=?', room.pinned_message_id) : null;
  return { ...roomSummary(ctx, room, user), members,
    pinned: pinned ? msgView(ctx, pinned, user.id, roles) : null,
    meeting_card: { meeting_point: ev.meeting_point, maps_link: ev.maps_link, starts_at: ev.starts_at, ends_at: ev.ends_at, area: ev.area,
      what_to_bring: ev.what_to_bring, rain_plan: ev.rain_plan, emergency_contact: isStaff(ctx, ev, user.id) ? ev.emergency_contact : undefined },
    members_can_poll: !!room.members_can_poll, can_poll: !room.archived && (isMod(m) || !!room.members_can_poll) && (room.mode === 'open' || isMod(m)), icebreakers: ev.first_timer_buddy || ev.icebreakers ? jparse(ev.icebreakers, []) : [], first_timer_buddy: !!ev.first_timer_buddy };
}
