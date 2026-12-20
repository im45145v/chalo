const KEY = 'chalo_token';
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
    throw new ApiError(e.code || 'error', e.message || 'Something went wrong', res.status);
  }
  return data;
}
export const get = (p, params) => api(p, { params });
export const post = (p, body) => api(p, { method: 'POST', body: body || {} });
export const patch = (p, body) => api(p, { method: 'PATCH', body });
export const del = (p) => api(p, { method: 'DELETE' });
export const arr = (d, k) => (Array.isArray(d) ? d : d?.[k] || d?.items || d?.data || []);
