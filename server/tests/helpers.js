import { createCtx } from '../ctx.js';
import { createApp } from '../app.js';
import { seedCities } from '../cities.js';
import { insertEventRaw } from '../events.js';
import { uuid } from '../util.js';
import * as L from '../lifecycle.js';

export function fresh() { const ctx = createCtx({ dbPath: ':memory:', devTools: true }); seedCities(ctx); return ctx; }
let n = 0;
export function mkUser(ctx, name = 'User', gender = 'female', extra = {}) {
  n++; const id = uuid(); const phone = '+9190' + String(70000000 + n);
  ctx.run('INSERT INTO users(id,phone,name,gender,dob,demo,is_admin,created_at) VALUES (?,?,?,?,?,1,?,?)', id, phone, `${name}${n} Z`, gender, '1995-05-05', extra.admin ? 1 : 0, new Date(ctx.nowMs() - (extra.ageDays || 0) * 86400000).toISOString());
  return ctx.get('SELECT * FROM users WHERE id=?', id);
}
export function mkHost(ctx, handle = 'h' + (++n)) {
  const u = mkUser(ctx, 'Host', 'male'); const id = uuid();
  ctx.run('INSERT INTO hosts(id,user_id,handle,display_name,city_id,created_at) VALUES (?,?,?,?,?,?)', id, u.id, handle, 'Host ' + handle, 'blr', ctx.nowISO());
  return { host: ctx.get('SELECT * FROM hosts WHERE id=?', id), user: u };
}
export const H = 3600000;
export function mkEvent(ctx, host, o = {}) {
  const starts = new Date(ctx.nowMs() + (o.startsInH ?? 100) * H);
  const { startsInH, ...rest } = o;
  return insertEventRaw(ctx, { status: 'published', host_id: host.id, city_id: 'blr', title: 'Test Plan', category: 'craft', area: 'Indiranagar', meeting_point: 'SECRET GATE 7 near the banyan tree',
    maps_link: 'https://maps.example/secret', lat: 12.97, lng: 77.64, starts_at: starts.toISOString(), ends_at: new Date(starts.getTime() + 3 * H).toISOString(),
    decision_deadline: new Date(starts.getTime() - 48 * H).toISOString(), min_seats: 4, max_seats: 8, price_paise: 50000, ...rest });
}
export function paid(ctx, out, outcome = 'success') {
  return L.handleWebhook(ctx, { idempotency_key: 'k:' + out.paymentOrder.order_id + outcome, order_id: out.paymentOrder.order_id, outcome });
}
export async function server(ctx, opts = { rateLimit: false }) {
  const app = createApp(ctx, opts); const srv = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://localhost:${srv.address().port}/api`;
  const api = async (method, path, body, token, headers = {}) => {
    const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  return { api, close: () => srv.close(), base };
}
export async function login(api, phone10, extra = {}) {
  const r = await api('POST', '/auth/verify', { phone: phone10, otp: '123456', name: 'Login Person', gender: 'female', adult_confirmed: true, ...extra });
  return r.body;
}
export const ledgerBalanced = (ctx) => ctx.all('SELECT txn_id, SUM(debit_paise) d, SUM(credit_paise) c FROM ledger_entries GROUP BY txn_id').every((t) => t.d === t.c);
