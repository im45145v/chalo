// Host photo uploads: raw image bodies, magic-byte validation, random file names. No native deps.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { err, uuid, jparse } from './util.js';
import { sanitizeImage } from './imgsanitize.js';

export const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;
export const MAX_UPLOADS_PER_HOST = 20;
export const MAX_BYTES_PER_HOST = 40 * 1024 * 1024;
export const MAX_GLOBAL_BYTES = 2 * 1024 * 1024 * 1024; // whole upload dir
export const ORPHAN_MAX_AGE_MS = 24 * 3600000;
export const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

export function sniff(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

export function saveUpload(ctx, userId, buf, contentType) {
  const ct = String(contentType || '').split(';')[0].trim().toLowerCase();
  if (!TYPES[ct]) throw err(415, 'UNSUPPORTED_TYPE', 'Send the image as the raw body with Content-Type image/jpeg, image/png or image/webp');
  if (!Buffer.isBuffer(buf) || buf.length === 0) throw err(400, 'VALIDATION', 'Empty upload');
  if (buf.length > MAX_UPLOAD_BYTES) throw err(413, 'TOO_LARGE', 'Photo must be 3 MB or smaller');
  if (sniff(buf) !== ct) throw err(415, 'BAD_IMAGE', 'That file is not a valid image of the declared type');
  try { buf = sanitizeImage(buf, ct); } catch (e) { if (e.malformed) throw err(415, 'BAD_IMAGE', 'That file is not a valid, well-formed image'); throw e; } // strips EXIF/GPS/XMP/comments for every upload
  const q = ctx.get(`SELECT COUNT(*) n, COALESCE(SUM(bytes),0) b FROM media WHERE owner_id=? AND kind='photo'`, userId);
  if (q.n >= MAX_UPLOADS_PER_HOST || q.b + buf.length > MAX_BYTES_PER_HOST) throw err(429, 'UPLOAD_LIMIT', `Upload limit reached (${MAX_UPLOADS_PER_HOST} photos / ${MAX_BYTES_PER_HOST / 1048576} MB per host). Delete unused photos or events first.`);
  const globalMax = Number(ctx.env?.UPLOAD_GLOBAL_MAX_BYTES) || MAX_GLOBAL_BYTES;
  if (ctx.get(`SELECT COALESCE(SUM(bytes),0) b FROM media WHERE kind='photo'`).b + buf.length > globalMax) throw err(503, 'UPLOADS_FULL', 'Photo uploads are temporarily unavailable. Please try again later.');
  fs.mkdirSync(ctx.uploadDir, { recursive: true });
  const name = crypto.randomBytes(16).toString('hex') + '.' + TYPES[ct];
  fs.writeFileSync(path.join(ctx.uploadDir, name), buf, { flag: 'wx' });
  const id = uuid(), url = '/uploads/' + name;
  ctx.run('INSERT INTO media(id,owner_id,event_id,url,kind,bytes,created_at) VALUES (?,?,?,?,?,?,?)', id, userId, null, url, 'photo', buf.length, ctx.nowISO());
  return { id, url, bytes: buf.length, content_type: ct };
}

export const isUploadUrl = (u) => typeof u === 'string' && /^\/uploads\/[a-f0-9]{32}\.(jpg|png|webp)$/.test(u);

/** Validate a photos[] input for `ownerUserId`. Returns the normalised list. */
export function validatePhotos(ctx, photos, ownerUserId) {
  if (!Array.isArray(photos) || photos.length > 8) throw err(400, 'VALIDATION', 'photos: up to 8 urls');
  const out = [];
  for (const p of photos) {
    if (typeof p !== 'string') throw err(400, 'VALIDATION', 'photos must be urls');
    if (p.startsWith('/uploads/')) {
      const m = isUploadUrl(p) ? ctx.get('SELECT owner_id FROM media WHERE url=?', p) : null;
      if (!m || m.owner_id !== ownerUserId) throw err(403, 'PHOTO_NOT_OWNED', 'You can only use photos you uploaded yourself');
    } else throw err(400, 'VALIDATION', 'photos must be /uploads/ urls from POST /host/uploads (external links are not allowed)');
    if (!out.includes(p)) out.push(p);
  }
  return out;
}

export function deleteFile(ctx, url) {
  if (!isUploadUrl(url)) return;
  try { fs.unlinkSync(path.join(ctx.uploadDir, path.basename(url))); } catch { /* already gone */ }
  ctx.run('DELETE FROM media WHERE url=?', url);
}
const referencedElsewhere = (ctx, url, exceptEventId) => ctx.all('SELECT id, photos FROM events WHERE id<>? AND photos LIKE ?', exceptEventId, `%${url}%`).length > 0;

/** Attach uploaded files to an event and delete files that are no longer used by it. */
export function syncEventMedia(ctx, evId, before, after) {
  for (const url of after) if (isUploadUrl(url)) ctx.run('UPDATE media SET event_id=? WHERE url=? AND (event_id IS NULL OR event_id=?)', evId, url, evId);
  for (const url of before) if (!after.includes(url) && isUploadUrl(url) && !referencedElsewhere(ctx, url, evId)) deleteFile(ctx, url);
}
export function deleteEventMedia(ctx, ev) {
  const urls = new Set([...jparse(ev.photos, []), ...ctx.all('SELECT url FROM media WHERE event_id=?', ev.id).map((x) => x.url)]);
  for (const url of urls) if (isUploadUrl(url) && !referencedElsewhere(ctx, url, ev.id)) deleteFile(ctx, url);
}

/** Orphan cleanup: uploads never attached to an event (older than maxAge) and files on disk with no media row. Returns counts. */
export function cleanupOrphans(ctx, { maxAgeMs = ORPHAN_MAX_AGE_MS } = {}) {
  let rows = 0, files = 0;
  const cutoff = new Date(ctx.nowMs() - maxAgeMs).toISOString();
  for (const m of ctx.all(`SELECT url FROM media WHERE kind='photo' AND event_id IS NULL AND created_at<=?`, cutoff)) {
    if (referencedAnywhere(ctx, m.url)) continue;
    deleteFile(ctx, m.url); rows++;
  }
  let names = [];
  try { names = fs.readdirSync(ctx.uploadDir); } catch { /* no dir yet */ }
  for (const n of names) {
    if (!/^[a-f0-9]{32}\.(jpg|png|webp)$/.test(n)) continue;
    const url = '/uploads/' + n;
    if (ctx.get('SELECT 1 x FROM media WHERE url=?', url)) continue;
    try { const st = fs.statSync(path.join(ctx.uploadDir, n)); if (Date.now() - st.mtimeMs >= maxAgeMs && !referencedAnywhere(ctx, url)) { fs.unlinkSync(path.join(ctx.uploadDir, n)); files++; } } catch { /* raced */ }
  }
  return { rows, files };
}
const referencedAnywhere = (ctx, url) => ctx.all('SELECT id FROM events WHERE photos LIKE ?', `%${url}%`).length > 0;
