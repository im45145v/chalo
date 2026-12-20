import { tr } from './i18n.js';
const KEY = 'chalo_token';
const CODE_KEY = { TOO_LARGE: 'err_too_large', BAD_IMAGE: 'err_bad_image', HOST_NOT_VERIFIED: 'err_host_unverified', REQUEST_LOCKED: 'err_req_locked', RUN_AGAIN_EXISTS: 'err_run_again_exists', DRAFT_LIMIT: 'err_draft_limit', CREW_INVITE_LIMIT: 'err_crew_invite_limit', THANKS_LIMIT: 'err_thanks_limit', NOT_HIDDEN: 'err_not_hidden', DUPLICATE_REPORT: 'err_dup_report', NOT_IN_ROOM: 'err_not_in_room', BROADCAST_LIMIT: 'sa_limit_r6' };
/** Friendly, translated message for known backend error codes (falls back to the server text). */
export function friendlyMsg(code, status, fallback, path, method) {
  let lang = 'en'; try { lang = localStorage.getItem('chalo_lang') || 'en'; } catch {}
  const k = CODE_KEY[code] || (status === 413 ? 'err_too_large' : status === 415 ? 'err_bad_image' : (status === 400 && method === 'PATCH' && path === '/me') ? 'err_prefs' : null);
  return k ? tr(lang, k) : fallback;
}
export const getToken = () => localStorage.getItem(KEY);
export const setToken = (t) => (t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY));
export class ApiError extends Error { constructor(code, message, status) { super(message); this.code = code; this.status = status; } }
export async function api(path, { method = 'GET', body, params } = {}) {
  let url = '/api' + path;
  if (params) {
    const q = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') q.set(k, v); });
    const s = q.toString(); if (s) url += (url.includes('?') ? '&' : '?') + s;
  }
  const headers = { 'Content-Type': 'application/json' };
  const t = getToken(); if (t) headers.Authorization = 'Bearer ' + t;
  let res;
  try { res = await fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined }); }
  catch { throw new ApiError('network', 'Network issue. Check your connection.', 0); }
  let data = null; try { data = await res.json(); } catch {}
  if (!res.ok) {
    const e = data?.error || {};
    if (res.status === 401 && t && !path.startsWith('/auth/')) { setToken(null); try { window.dispatchEvent(new CustomEvent('chalo:expired')); } catch {} }
    let msg = friendlyMsg(e.code, res.status, e.message || 'Something went wrong', path, method);
    if (e.code === 'PRIORITY_WINDOW' && e.details?.priority_until) { try { const w = new Date(e.details.priority_until).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }); msg = `The host opened this plan to last time's crowd first. It opens to everyone on ${w}.`; } catch {} }
    else if (res.status === 429 && !CODE_KEY[e.code]) msg = e.code === 'REQUEST_LIMIT' || e.code === 'UPLOAD_LIMIT' || e.code?.startsWith('OTP') ? msg : 'Too many requests. Take a breath and try again in a minute.';
    const ae = new ApiError(e.code || 'error', msg, res.status); ae.details = e.details; throw ae;
  }
  return data;
}
export const get = (p, params) => api(p, { params });
export const post = (p, body) => api(p, { method: 'POST', body: body || {} });
export const patch = (p, body) => api(p, { method: 'PATCH', body });
export const del = (p) => api(p, { method: 'DELETE' });
export const arr = (d, k) => (Array.isArray(d) ? d : d?.[k] || d?.items || d?.data || []);

/** Raw-body upload with progress (XHR). Resolves with parsed JSON; rejects with ApiError. */
export function upload(path, blob, onProgress) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', '/api' + path);
    x.setRequestHeader('Content-Type', blob.type || 'image/jpeg');
    const t = getToken(); if (t) x.setRequestHeader('Authorization', 'Bearer ' + t);
    x.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
    x.onerror = () => reject(new ApiError('network', 'No internet. We will retry when you are back online.', 0));
    x.ontimeout = x.onerror; x.timeout = 60000;
    x.onload = () => {
      let d = null; try { d = JSON.parse(x.responseText); } catch {}
      if (x.status >= 200 && x.status < 300) resolve(d);
      else reject(new ApiError(d?.error?.code || 'error', friendlyMsg(d?.error?.code, x.status, d?.error?.message || 'Upload failed'), x.status));
    };
    x.send(blob);
  });
}

/** Authenticated download (e.g. CSV) saved as a file. */
export async function download(path, filename) {
  const h = {}; const t = getToken(); if (t) h.Authorization = 'Bearer ' + t;
  let res; try { res = await fetch('/api' + path, { headers: h }); } catch { throw new ApiError('network', 'No internet.', 0); }
  if (!res.ok) { let d = null; try { d = await res.json(); } catch {} throw new ApiError(d?.error?.code || 'error', d?.error?.message || 'Download failed', res.status); }
  const b = await res.blob(); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Stale-while-revalidate GET: calls onData(cached) immediately if present, then onData(fresh). Returns promise of fresh. */
export async function swr(path, params, key, onData, { skipCache } = {}) {
  const ck = 'chalo_c_' + key;
  if (!skipCache) { try { const c = JSON.parse(localStorage.getItem(ck) || 'null'); if (c) onData(c, true); } catch {} }
  const d = await get(path, params);
  try { localStorage.setItem(ck, JSON.stringify(d)); } catch {}
  onData(d, false);
  return d;
}
