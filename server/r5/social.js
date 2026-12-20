// Chai on us (private thanks), plan memories + shared album, host followers summary and same-again broadcast.
import { err, uuid, firstName, jparse, maskField } from '../util.js';
import * as L from '../lifecycle.js';
import { saveUpload, deleteFile } from '../uploads.js';

export const STICKERS = { chai: 'a chai', haldi: 'a pinch of haldi', rangoli: 'a rangoli' };
const blocked = (ctx, a, b) => !!ctx.get('SELECT 1 x FROM blocks WHERE (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?)', a, b, b, a);
const attended = (ctx, evId, uid) => ctx.get(`SELECT 1 x FROM registrations WHERE event_id=? AND user_id=? AND state='attended'`, evId, uid);

// ---------- thanks (private; no public counts, no leaderboards)
export const THANKS_PER_DAY = 10;
const accepts = (ctx, uid) => jparse(L.getUser(ctx, uid)?.prefs, {}).accept_thanks !== false;
export function sendThanks(ctx, user, ev, b = {}) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw err(400, 'VALIDATION', 'A JSON object is required');
  if (typeof b.sticker !== 'string' || !STICKERS[b.sticker]) throw err(400, 'VALIDATION', 'sticker must be chai, haldi or rangoli');
  if (ev.status !== 'completed') throw err(409, 'EVENT_NOT_COMPLETED', 'You can say thanks once the plan is over');
  if (!attended(ctx, ev.id, user.id)) throw err(403, 'NOT_ATTENDED', 'Only people who attended can send thanks');
  if (ctx.get('SELECT COUNT(*) n FROM thanks WHERE from_user=? AND created_at>?', user.id, new Date(ctx.nowMs() - 24 * 3600000).toISOString()).n >= THANKS_PER_DAY) throw err(429, 'THANKS_LIMIT', `You can send up to ${THANKS_PER_DAY} thanks a day.`);
  let toKey, toUser = null, toHost = null, recipient;
  if (b.host === true) {
    toHost = ev.host_id; toKey = 'host:' + ev.host_id; recipient = ctx.get('SELECT user_id FROM hosts WHERE id=?', ev.host_id)?.user_id;
    if (recipient && blocked(ctx, user.id, recipient)) throw err(403, 'BLOCKED', 'You cannot send thanks to this person');
  } else {
    if (b.to_user_id != null && typeof b.to_user_id !== 'string') throw err(400, 'VALIDATION', 'to_user_id must be text');
    toUser = String(b.to_user_id || '');
    if (!toUser || toUser === user.id) throw err(400, 'VALIDATION', 'to_user_id (another attendee) or host:true required');
    if (!attended(ctx, ev.id, toUser)) throw err(403, 'NOT_ATTENDED', 'You can only thank people who attended this plan');
    if (blocked(ctx, user.id, toUser)) throw err(403, 'BLOCKED', 'You cannot send thanks to this person');
    toKey = toUser; recipient = toUser;
  }
  // recipient opted out: accept silently (the sender cannot tell who opted out) but store nothing and notify nobody
  if (recipient && !accepts(ctx, recipient)) return { ok: true, sticker: b.sticker };
  try { ctx.run('INSERT INTO thanks(id,event_id,from_user,to_key,to_user,to_host,sticker,reveal,created_at) VALUES (?,?,?,?,?,?,?,?,?)', uuid(), ev.id, user.id, toKey, toUser, toHost, b.sticker, b.reveal ? 1 : 0, ctx.nowISO()); }
  catch (e) { if (/UNIQUE/.test(String(e.message))) throw err(409, 'ALREADY_THANKED', 'You already sent thanks to them for this plan'); throw e; }
  if (recipient) L.notify(ctx, recipient, 'thanks', `Someone sent you ${STICKERS[b.sticker]}`, `${b.reveal ? firstName(user.name) : 'A fellow attendee'} sent you ${STICKERS[b.sticker]} after ${ev.title}.`, ev.id, { sticker: b.sticker });
  return { ok: true, sticker: b.sticker };
}
export function thanksSummary(ctx, where, vals) {
  const rows = ctx.all(`SELECT t.*, e.title FROM thanks t JOIN events e ON e.id=t.event_id WHERE ${where} AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id=t.from_user AND b.blocked_id=COALESCE(t.to_user,(SELECT user_id FROM hosts WHERE id=t.to_host))) OR (b.blocked_id=t.from_user AND b.blocker_id=COALESCE(t.to_user,(SELECT user_id FROM hosts WHERE id=t.to_host)))) ORDER BY t.created_at DESC`, ...vals);
  const by = { chai: 0, haldi: 0, rangoli: 0 }, ev = new Map();
  for (const r of rows) { by[r.sticker]++; const x = ev.get(r.event_id) || { event_id: r.event_id, title: r.title, count: 0 }; x.count++; ev.set(r.event_id, x); }
  return { total: rows.length, by_sticker: by, by_event: [...ev.values()],
    revealed: rows.filter((r) => r.reveal).map((r) => ({ first_name: firstName(L.getUser(ctx, r.from_user)?.name), sticker: r.sticker, event_title: r.title, created_at: r.created_at })), rows };
}
export function myThanks(ctx, user) {
  const s = thanksSummary(ctx, 't.to_user=?', [user.id]); delete s.rows;
  return { ...s, sent: ctx.get('SELECT COUNT(*) n FROM thanks WHERE from_user=?', user.id).n, private: true };
}
export function hostThanks(ctx, host) {
  const s = thanksSummary(ctx, 't.to_host=?', [host.id]); delete s.rows; delete s.revealed;
  return { ...s, private: true };
}

// ---------- memories + album
export const ALBUM_MAX_PER_USER = 3;
const visiblePhotos = (ctx, evId, viewerId) => ctx.all(`SELECT * FROM album_photos WHERE event_id=? AND hidden=0 ORDER BY created_at`, evId)
  .filter((p) => !ctx.get('SELECT 1 x FROM album_reports WHERE photo_id=? AND reporter_id=?', p.id, viewerId) && (p.user_id === viewerId || !blocked(ctx, viewerId, p.user_id)));
export function myMemories(ctx, user) {
  const rows = ctx.all(`SELECT e.* FROM registrations r JOIN events e ON e.id=r.event_id WHERE r.user_id=? AND r.state='attended' AND e.status IN ('completed','running') ORDER BY e.starts_at DESC`, user.id);
  const memories = rows.map((e) => {
    const host = ctx.get('SELECT display_name, handle FROM hosts WHERE id=?', e.host_id), photos = visiblePhotos(ctx, e.id, user.id);
    const mine = ctx.get(`SELECT COUNT(*) n FROM album_photos WHERE event_id=? AND user_id=?`, e.id, user.id).n; // hidden photos still count toward the limit
    const eph = jparse(e.photos, []);
    return { event: { id: e.id, slug: e.slug, title: e.title, category: e.category, area: e.area, starts_at: e.starts_at, cover: jparse(e.cover, null), cover_photo: eph[e.cover_photo_index ?? 0] || null },
      host: host && { display_name: host.display_name, handle: host.handle }, attended_count: L.counts(ctx, e.id).attended, chai_count: ctx.get('SELECT COUNT(*) n FROM thanks WHERE event_id=? AND to_user=?', e.id, user.id).n,
      album_count: photos.length, my_photo_count: mine, can_upload: mine < ALBUM_MAX_PER_USER };
  });
  return { memories, count: memories.length };
}
function albumEvent(ctx, user, ev) {
  if (!attended(ctx, ev.id, user.id)) throw err(403, 'NOT_ATTENDED', 'The album is for people who attended this plan');
  if (!['running', 'completed'].includes(ev.status)) throw err(409, 'EVENT_NOT_OPEN', 'The album opens once the plan has started');
}
export function uploadAlbumPhoto(ctx, user, ev, buf, contentType) {
  albumEvent(ctx, user, ev);
  if (ctx.get(`SELECT COUNT(*) n FROM album_photos WHERE event_id=? AND user_id=?`, ev.id, user.id).n >= ALBUM_MAX_PER_USER) throw err(409, 'ALBUM_LIMIT', `You can add up to ${ALBUM_MAX_PER_USER} photos per plan.`);
  const up = saveUpload(ctx, user.id, buf, contentType), id = uuid();
  ctx.run('UPDATE media SET event_id=? WHERE url=?', ev.id, up.url); // attached, so orphan cleanup leaves it alone
  ctx.run('INSERT INTO album_photos(id,event_id,user_id,url,created_at) VALUES (?,?,?,?,?)', id, ev.id, user.id, up.url, ctx.nowISO());
  return { photo: { id, url: up.url, mine: true } };
}
export function listAlbum(ctx, user, ev) {
  albumEvent(ctx, user, ev);
  const photos = visiblePhotos(ctx, ev.id, user.id).map((p) => ({ id: p.id, url: p.url, mine: p.user_id === user.id, uploader_first_name: firstName(L.getUser(ctx, p.user_id)?.name), created_at: p.created_at }));
  const myHidden = ctx.all('SELECT id, appealed, created_at FROM album_photos WHERE event_id=? AND user_id=? AND hidden=1', ev.id, user.id).map((p) => ({ id: p.id, hidden: true, appealed: !!p.appealed, created_at: p.created_at }));
  return { photos, count: photos.length, max_per_user: ALBUM_MAX_PER_USER, my_count: photos.filter((p) => p.mine).length + myHidden.length, my_hidden: myHidden };
}
export function removeAlbumPhoto(ctx, user, id) {
  const p = ctx.get('SELECT * FROM album_photos WHERE id=?', id);
  if (!p) throw err(404, 'NOT_FOUND', 'Photo not found');
  if (p.user_id !== user.id && !user.is_admin) throw err(403, 'FORBIDDEN', 'You can only remove your own photos');
  ctx.run('DELETE FROM album_photos WHERE id=?', id); ctx.run('DELETE FROM album_reports WHERE photo_id=?', id);
  deleteFile(ctx, p.url);
  return { removed: true };
}
export const ALBUM_REPORTERS_TO_HIDE = 2, REPORTER_MIN_AGE_MS = 24 * 3600000;
export function reportAlbumPhoto(ctx, user, id, reason) {
  const p = ctx.get('SELECT * FROM album_photos WHERE id=?', id);
  if (!p || !attended(ctx, p.event_id, user.id)) throw err(404, 'NOT_FOUND', 'Photo not found'); // reporters must have attended the same plan
  if (p.user_id === user.id) throw err(400, 'SELF_REPORT', 'You cannot report your own photo');
  if (reason != null && typeof reason !== 'string') throw err(400, 'VALIDATION', 'reason must be text');
  ctx.run('INSERT OR IGNORE INTO album_reports(photo_id,reporter_id,reason,created_at) VALUES (?,?,?,?)', id, user.id, maskField(String(reason || '').slice(0, 300), 'reason').text, ctx.nowISO());
  // auto-hide needs reports from >= 2 DISTINCT accounts that are at least a day old and attended this plan; reports before an admin restore do not count again
  const since = p.restored_at || '';
  const n = ctx.all(`SELECT r.reporter_id FROM album_reports r JOIN users u ON u.id=r.reporter_id WHERE r.photo_id=? AND r.created_at>? AND u.created_at<=? AND r.reporter_id<>?`, id, since, new Date(ctx.nowMs() - REPORTER_MIN_AGE_MS).toISOString(), p.user_id)
    .filter((x) => attended(ctx, p.event_id, x.reporter_id)).length;
  const hide = n >= ALBUM_REPORTERS_TO_HIDE && !p.hidden;
  if (hide) { ctx.run('UPDATE album_photos SET hidden=1 WHERE id=?', id); L.notify(ctx, p.user_id, 'album_photo_hidden', 'A photo was hidden', 'One of your album photos was hidden after reports. You can appeal from your album.', p.event_id, { photo_id: id }); }
  return { ok: true, hidden_for_you: true, auto_hidden: hide || !!p.hidden };
}
export function appealAlbumPhoto(ctx, user, id) {
  const p = ctx.get('SELECT * FROM album_photos WHERE id=?', id);
  if (!p || p.user_id !== user.id) throw err(404, 'NOT_FOUND', 'Photo not found');
  if (!p.hidden) throw err(409, 'NOT_HIDDEN', 'This photo is not hidden');
  ctx.run('UPDATE album_photos SET appealed=1 WHERE id=?', id);
  return { ok: true, appealed: true };
}
export function restoreAlbumPhoto(ctx, admin, id) {
  const p = ctx.get('SELECT * FROM album_photos WHERE id=?', id);
  if (!p) throw err(404, 'NOT_FOUND', 'Photo not found');
  ctx.run('UPDATE album_photos SET hidden=0, appealed=0, restored_at=? WHERE id=?', ctx.nowISO(), id);
  L.audit(ctx, admin.id, 'album.restore', 'album_photo', id, null);
  L.notify(ctx, p.user_id, 'album_photo_restored', 'Photo restored', 'Your album photo was reviewed and is visible again.', p.event_id, { photo_id: id });
  return { ok: true, hidden: false };
}
export function hideAlbumPhoto(ctx, admin, id) {
  const p = ctx.get('SELECT * FROM album_photos WHERE id=?', id);
  if (!p) throw err(404, 'NOT_FOUND', 'Photo not found');
  ctx.run('UPDATE album_photos SET hidden=1 WHERE id=?', id);
  L.audit(ctx, admin.id, 'album.hide', 'album_photo', id, null);
  return { ok: true, hidden: true };
}
export const adminAlbumReports = (ctx) => ({ photos: ctx.all(`SELECT p.id, p.event_id, p.hidden, p.appealed, p.url, p.created_at, (SELECT COUNT(*) FROM album_reports r WHERE r.photo_id=p.id) reports FROM album_photos p WHERE p.id IN (SELECT photo_id FROM album_reports) OR p.appealed=1 ORDER BY p.appealed DESC, p.created_at DESC LIMIT 200`).map((p) => ({ ...p, actions: [p.hidden ? 'restore' : 'hide'] })) });

// ---------- followers / same-again
export function followersSummary(ctx, host) {
  const total = ctx.get('SELECT COUNT(*) n FROM host_follows WHERE host_id=?', host.id).n;
  const regs = ctx.all(`SELECT f.user_id, u.name, (SELECT COUNT(*) FROM registrations r JOIN events e ON e.id=r.event_id WHERE e.host_id=? AND r.user_id=f.user_id AND r.state='attended') att
    FROM host_follows f JOIN users u ON u.id=f.user_id WHERE f.host_id=?`, host.id, host.id).filter((x) => x.att >= 1);
  return { followers: total, regulars: regs.length, broadcast_opt_out: ctx.get('SELECT COUNT(*) n FROM host_follows WHERE host_id=? AND broadcasts=0', host.id).n,
    first_look_followers: ctx.get('SELECT COUNT(*) n FROM host_follows WHERE host_id=? AND first_look=1', host.id).n,
    new_followers_30d: ctx.get('SELECT COUNT(*) n FROM host_follows WHERE host_id=? AND created_at>?', host.id, new Date(ctx.nowMs() - 30 * 86400000).toISOString()).n,
    regular_first_names: regs.map((x) => ({ first_name: firstName(x.name), events_attended: x.att })).sort((a, b) => b.events_attended - a.events_attended).slice(0, 50) };
}
export function sameAgain(ctx, host, ev, { early_access = false } = {}) {
  if (!['published', 'confirmed'].includes(ev.status)) throw err(409, 'EVENT_NOT_OPEN', 'Broadcast an open plan (published and not yet full)');
  if (ev.starts_at <= ctx.nowISO()) throw err(409, 'EVENT_STARTED', 'This plan already started');
  return L.tx(ctx, () => {
    if (ctx.get(`SELECT 1 x FROM event_nudges WHERE event_id=? AND kind='same_again'`, ev.id)) throw err(409, 'BROADCAST_LIMIT', 'You already sent this broadcast (one per plan).');
    if (ctx.get(`SELECT 1 x FROM event_nudges n JOIN events e ON e.id=n.event_id WHERE e.host_id=? AND n.kind='same_again' AND n.sent_at>?`, host.id, new Date(ctx.nowMs() - 24 * 3600000).toISOString())) throw err(429, 'BROADCAST_LIMIT', 'You can send one same-again broadcast per day.');
    ctx.run('INSERT INTO event_nudges(event_id,kind,sent_at) VALUES (?,?,?)', ev.id, 'same_again', ctx.nowISO());
    const hostUser = ctx.get('SELECT user_id FROM hosts WHERE id=?', host.id).user_id;
    let notified = 0;
    for (const f of ctx.all(`SELECT f.user_id FROM host_follows f WHERE f.host_id=? AND f.broadcasts=1 AND (EXISTS (SELECT 1 FROM registrations r JOIN events e ON e.id=r.event_id WHERE e.host_id=f.host_id AND r.user_id=f.user_id AND r.state='attended') OR (? AND f.first_look=1))`, host.id, early_access && ev.status === 'published' ? 1 : 0)) {
      if (blocked(ctx, f.user_id, hostUser)) continue;
      if (ctx.get('SELECT 1 x FROM registrations WHERE event_id=? AND user_id=?', ev.id, f.user_id)) continue;
      L.notify(ctx, f.user_id, 'same_again', 'Same again?', `${host.display_name} just listed ${ev.title}. You have been before, so here is the early heads-up.`, ev.id, { event_id: ev.id, host_handle: host.handle }); notified++;
    }
    let until = null;
    if (early_access && ev.status === 'published' && !ctx.get(`SELECT 1 x FROM registrations WHERE event_id=? AND state IN ('sure','maybe') LIMIT 1`, ev.id)) {
      until = new Date(Math.min(ctx.nowMs() + 24 * 3600000, Date.parse(ev.starts_at) - 3600000)).toISOString();
      ctx.run('UPDATE events SET early_access_until=? WHERE id=?', until, ev.id);
    }
    return { notified, early_access_until: until };
  });
}
export function followPrefs(ctx, user, ho, b = {}) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw err(400, 'VALIDATION', 'A JSON object is required');
  if (!ctx.get('SELECT 1 x FROM host_follows WHERE host_id=? AND user_id=?', ho.id, user.id)) throw err(404, 'NOT_FOLLOWING', 'Follow the host first');
  if (b.broadcasts !== undefined) ctx.run('UPDATE host_follows SET broadcasts=? WHERE host_id=? AND user_id=?', b.broadcasts ? 1 : 0, ho.id, user.id);
  if (b.first_look !== undefined) ctx.run('UPDATE host_follows SET first_look=? WHERE host_id=? AND user_id=?', b.first_look ? 1 : 0, ho.id, user.id);
  const r = ctx.get('SELECT broadcasts, first_look FROM host_follows WHERE host_id=? AND user_id=?', ho.id, user.id);
  return { broadcasts: !!r.broadcasts, first_look: !!r.first_look };
}
