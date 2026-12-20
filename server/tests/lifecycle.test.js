import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../lifecycle.js';
import { fresh, mkUser, mkHost, mkEvent, paid, H, ledgerBalanced } from './helpers.js';

test('transition tables reject illegal moves', () => {
  assert.ok(L.canEventTransition('draft', 'published'));
  assert.ok(L.canEventTransition('running', 'cancelled'));
  assert.ok(!L.canEventTransition('completed', 'cancelled'));
  assert.ok(!L.canEventTransition('cancelled', 'published'));
  assert.ok(!L.canEventTransition('draft', 'confirmed'));
  assert.ok(L.canRegTransition('maybe', 'sure') && !L.canRegTransition('attended', 'sure') && !L.canRegTransition('rejected', 'maybe'));
  const ctx = fresh(); const { host } = mkHost(ctx);
  const ev = mkEvent(ctx, host, { status: 'draft' });
  assert.throws(() => L.transitionEvent(ctx, ev.id, 'confirmed'), /cannot go draft -> confirmed/);
});

test('threshold -> confirmed -> chat created with only sure members + host', () => {
  const ctx = fresh(); const { host, user: hu } = mkHost(ctx);
  const ev = mkEvent(ctx, host, { min_seats: 3, max_seats: 6 });
  const [a, b, c, m] = [1, 2, 3, 4].map(() => mkUser(ctx));
  L.registerInterest(ctx, m, ev.id, { state: 'maybe' });
  L.registerInterest(ctx, a, ev.id, { state: 'sure' });
  L.registerInterest(ctx, b, ev.id, { state: 'sure' });
  assert.equal(L.getEvent(ctx, ev.id).status, 'published');
  assert.equal(ctx.get('SELECT COUNT(*) n FROM chat_rooms').n, 0);
  L.registerInterest(ctx, c, ev.id, { state: 'sure' });
  assert.equal(L.getEvent(ctx, ev.id).status, 'confirmed');
  const room = ctx.get('SELECT * FROM chat_rooms WHERE event_id=?', ev.id);
  assert.ok(room);
  const members = ctx.all('SELECT user_id, role FROM chat_memberships WHERE room_id=?', room.id).map((x) => x.user_id).sort();
  assert.deepEqual(members, [hu.id, a.id, b.id, c.id].sort());
  assert.ok(!members.includes(m.id), 'maybe not in chat');
  // maybe confirms later and is added
  L.registerInterest(ctx, m, ev.id, { state: 'sure' });
  assert.ok(ctx.get('SELECT 1 x FROM chat_memberships WHERE room_id=? AND user_id=? AND removed=0', room.id, m.id));
});

test('confirm window opens when sure+maybe >= min and sets payment_due_at', () => {
  const ctx = fresh(); const { host } = mkHost(ctx);
  const ev = mkEvent(ctx, host, { min_seats: 3 });
  const [a, b, c] = [1, 2, 3].map(() => mkUser(ctx));
  L.registerInterest(ctx, a, ev.id, { state: 'maybe' }); L.registerInterest(ctx, b, ev.id, { state: 'maybe' });
  assert.equal(ctx.get('SELECT payment_due_at p FROM registrations WHERE user_id=?', a.id).p, null);
  L.registerInterest(ctx, c, ev.id, { state: 'maybe' });
  assert.ok(ctx.get('SELECT payment_due_at p FROM registrations WHERE user_id=?', a.id).p);
  assert.ok(ctx.get(`SELECT COUNT(*) n FROM notifications WHERE type='confirm_window'`).n >= 3);
});

test('seat counting: max reached -> full, extra joiners waitlisted, cancel promotes', () => {
  const ctx = fresh(); const { host } = mkHost(ctx);
  const ev = mkEvent(ctx, host, { min_seats: 2, max_seats: 3 });
  const us = [1, 2, 3, 4, 5].map(() => mkUser(ctx));
  for (const u of us) L.registerInterest(ctx, u, ev.id, { state: 'sure' });
  assert.equal(L.getEvent(ctx, ev.id).status, 'full');
  assert.equal(L.counts(ctx, ev.id).sure, 3);
  assert.equal(ctx.get(`SELECT state s FROM registrations WHERE user_id=?`, us[3].id).s, 'waitlist');
  L.cancelRegistration(ctx, us[0], ev.id);
  // no deposit => auto-promoted immediately, FIFO
  assert.equal(ctx.get(`SELECT state s FROM registrations WHERE user_id=?`, us[3].id).s, 'sure');
  assert.equal(ctx.get(`SELECT state s FROM registrations WHERE user_id=?`, us[4].id).s, 'waitlist');
  assert.equal(L.getEvent(ctx, ev.id).status, 'full');
});

test('waitlist promotion with deposit uses 2h claim window, then expires to next', () => {
  const ctx = fresh(); const { host } = mkHost(ctx);
  const ev = mkEvent(ctx, host, { min_seats: 1, max_seats: 1, deposit_mode: 'fixed', deposit_amount: 20000 });
  const [a, b, c] = [1, 2, 3].map(() => mkUser(ctx));
  paid(ctx, L.registerInterest(ctx, a, ev.id, { state: 'sure' }));
  L.registerInterest(ctx, b, ev.id, { state: 'sure' }); L.registerInterest(ctx, c, ev.id, { state: 'sure' });
  assert.equal(ctx.get('SELECT state s FROM registrations WHERE user_id=?', b.id).s, 'waitlist');
  L.cancelRegistration(ctx, a, ev.id);
  const rb = ctx.get('SELECT * FROM registrations WHERE user_id=?', b.id);
  assert.ok(rb.claim_expires_at, 'b has a claim');
  assert.equal(L.availableSeats(ctx, L.getEvent(ctx, ev.id)), 0, 'seat is held for b');
  // c cannot jump the queue
  const oc = L.confirmRegistration(ctx, c, ev.id); assert.ok(oc.waitlisted);
  ctx.advance(2.5); L.sweep(ctx);
  assert.equal(ctx.get('SELECT state s FROM registrations WHERE user_id=?', b.id).s, 'cancelled');
  assert.ok(ctx.get('SELECT claim_expires_at c FROM registrations WHERE user_id=?', c.id).c, 'c now has a claim');
  const oc2 = L.confirmRegistration(ctx, c, ev.id); assert.ok(oc2.paymentOrder);
  paid(ctx, oc2);
  assert.equal(ctx.get('SELECT state s FROM registrations WHERE user_id=?', c.id).s, 'sure');
});

test('duplicate webhook does not double-confirm or double-ledger', () => {
  const ctx = fresh(); const { host } = mkHost(ctx);
  const ev = mkEvent(ctx, host, { min_seats: 1, deposit_mode: 'fixed', deposit_amount: 10000 });
  const u = mkUser(ctx);
  const out = L.registerInterest(ctx, u, ev.id, { state: 'sure' });
  assert.ok(out.paymentOrder);
  const payload = { idempotency_key: 'same-key', order_id: out.paymentOrder.order_id, outcome: 'success' };
  const r1 = L.handleWebhook(ctx, payload), r2 = L.handleWebhook(ctx, payload);
  assert.ok(!r1.duplicate && r2.duplicate);
  // different key, same order: ignored since already captured
  const r3 = L.handleWebhook(ctx, { ...payload, idempotency_key: 'other-key' });
  assert.ok(r3.ignored);
  assert.equal(ctx.get(`SELECT COUNT(*) n FROM ledger_entries WHERE memo='deposit captured'`).n, 2);
  assert.equal(ctx.get(`SELECT SUM(seats) s FROM registrations WHERE state='sure'`).s, 1);
  assert.equal(L.counts(ctx, ev.id).sure, 1);
  assert.ok(ledgerBalanced(ctx));
});

test('failed payment leaves user as maybe, retry works', () => {
  const ctx = fresh(); const { host } = mkHost(ctx);
  const ev = mkEvent(ctx, host, { deposit_mode: 'fixed', deposit_amount: 10000 });
  const u = mkUser(ctx);
  const out = L.registerInterest(ctx, u, ev.id, { state: 'sure' });
  paid(ctx, out, 'fail');
  assert.equal(ctx.get('SELECT state s FROM registrations WHERE user_id=?', u.id).s, 'maybe');
  const o2 = L.confirmRegistration(ctx, u, ev.id); assert.notEqual(o2.paymentOrder.order_id, out.paymentOrder.order_id);
  paid(ctx, o2);
  assert.equal(ctx.get('SELECT state s FROM registrations WHERE user_id=?', u.id).s, 'sure');
});

test('deadline with min not met: auto_cancel_refund refunds everyone and cancels', () => {
  const ctx = fresh(); const { host } = mkHost(ctx);
  const ev = mkEvent(ctx, host, { min_seats: 5, deposit_mode: 'fixed', deposit_amount: 25000, startsInH: 100 });
  const us = [1, 2, 3].map(() => mkUser(ctx)); const may = mkUser(ctx);
  for (const u of us) paid(ctx, L.registerInterest(ctx, u, ev.id, { state: 'sure' }));
  L.registerInterest(ctx, may, ev.id, { state: 'maybe' });
  ctx.advance(53); // past starts-48h
  const s = L.sweep(ctx);
  assert.equal(s.deadlines[0].result, 'cancelled');
  assert.equal(L.getEvent(ctx, ev.id).status, 'cancelled');
  assert.equal(ctx.get(`SELECT SUM(refunded_paise) r FROM payments`).r, 75000);
  assert.equal(ctx.get(`SELECT COUNT(*) n FROM payments WHERE status='refunded'`).n, 3);
  assert.equal(ctx.get(`SELECT COUNT(*) n FROM registrations WHERE state='refunded'`).n, 3);
  assert.equal(ctx.get(`SELECT state s FROM registrations WHERE user_id=?`, may.id).s, 'cancelled');
  assert.ok(ctx.get(`SELECT COUNT(*) n FROM notifications WHERE type='event_cancelled'`).n === 4);
  assert.ok(ledgerBalanced(ctx));
  const bal = ctx.get(`SELECT COALESCE(SUM(credit_paise-debit_paise),0) b FROM ledger_entries WHERE account='user_liability'`).b;
  assert.equal(bal, 0, 'no user money left held');
});

test('deadline with min met locks; extend policy adds 24h up to 2 times then cancels; run_anyway confirms', () => {
  const ctx = fresh(); const { host } = mkHost(ctx);
  const locked = mkEvent(ctx, host, { min_seats: 1, decision_deadline: new Date(ctx.nowMs() + 24 * H).toISOString() });
  L.registerInterest(ctx, mkUser(ctx), locked.id, { state: 'sure' });
  const ext = mkEvent(ctx, host, { min_seats: 5, min_policy: 'extend', startsInH: 200, decision_deadline: new Date(ctx.nowMs() + 24 * H).toISOString() });
  const run = mkEvent(ctx, host, { min_seats: 5, min_policy: 'run_anyway', decision_deadline: new Date(ctx.nowMs() + 24 * H).toISOString() });
  L.registerInterest(ctx, mkUser(ctx), run.id, { state: 'sure' }); L.registerInterest(ctx, mkUser(ctx), run.id, { state: 'sure' });
  ctx.advance(25); let s = L.sweep(ctx);
  assert.equal(L.getEvent(ctx, locked.id).deadline_locked, 1);
  assert.equal(L.getEvent(ctx, ext.id).extensions_used, 1);
  assert.equal(L.getEvent(ctx, run.id).status, 'confirmed');
  assert.ok(ctx.get('SELECT 1 x FROM chat_rooms WHERE event_id=?', run.id));
  ctx.advance(24); L.sweep(ctx); assert.equal(L.getEvent(ctx, ext.id).extensions_used, 2);
  ctx.advance(24); L.sweep(ctx); assert.equal(L.getEvent(ctx, ext.id).extensions_used, 2);
  assert.equal(L.getEvent(ctx, ext.id).status, 'cancelled');
});

test('cancel refund tiers, postpone free-cancel, host cancel refunds all and hits reliability', () => {
  const ctx = fresh(); const { host } = mkHost(ctx);
  const ev = mkEvent(ctx, host, { min_seats: 1, deposit_mode: 'fixed', deposit_amount: 20000, startsInH: 30,
    refund_tiers: JSON.stringify([{ hours_before: 24, refund_pct: 100 }, { hours_before: 6, refund_pct: 50 }]) });
  const [a, b, c] = [1, 2, 3].map(() => mkUser(ctx));
  for (const u of [a, b, c]) paid(ctx, L.registerInterest(ctx, u, ev.id, { state: 'sure' }));
  let r = L.cancelRegistration(ctx, a, ev.id); assert.equal(r.refunded_paise, 20000);
  ctx.advance(10); // 20h before
  r = L.cancelRegistration(ctx, b, ev.id); assert.equal(r.refunded_paise, 10000); assert.equal(r.forfeited_paise, 10000);
  assert.equal(ctx.get(`SELECT SUM(credit_paise) s FROM ledger_entries WHERE account='host_payable'`).s, 10000);
  const before = host.reliability_score;
  const out = L.cancelEvent(ctx, ev.id, {}); assert.equal(out.refunded_paise, 20000);
  assert.equal(ctx.get('SELECT reliability_score r FROM hosts WHERE id=?', host.id).r, before - 10);
  assert.ok(ledgerBalanced(ctx));
  assert.throws(() => L.cancelEvent(ctx, ev.id, {}), /Cannot cancel/);
});

test('postpone gives 24h free cancel', () => {
  const ctx = fresh(); const { host } = mkHost(ctx);
  const ev = mkEvent(ctx, host, { min_seats: 1, deposit_mode: 'fixed', deposit_amount: 20000, startsInH: 30 });
  const u = mkUser(ctx); paid(ctx, L.registerInterest(ctx, u, ev.id, { state: 'sure' }));
  ctx.advance(10); // inside the 24h no-refund tier? 20h before => 0%
  L.postponeEvent(ctx, ev.id, new Date(ctx.nowMs() + 22 * H).toISOString());
  const r = L.cancelRegistration(ctx, u, ev.id); assert.equal(r.refunded_paise, 20000);
});

test('deposit refunded on check-in; no-show forfeits; completion marks states', () => {
  const ctx = fresh(); const { host, user: hu } = mkHost(ctx);
  const ev = mkEvent(ctx, host, { min_seats: 2, deposit_mode: 'fixed', deposit_amount: 30000, startsInH: 100 });
  const [a, b] = [1, 2].map(() => mkUser(ctx));
  paid(ctx, L.registerInterest(ctx, a, ev.id, { state: 'sure' })); paid(ctx, L.registerInterest(ctx, b, ev.id, { state: 'sure' }));
  assert.equal(L.getEvent(ctx, ev.id).status, 'confirmed');
  const qr = ctx.get('SELECT qr_token q FROM registrations WHERE user_id=?', a.id).q;
  assert.throws(() => L.checkIn(ctx, hu, ev.id, { qr_token: qr }), /2 hours before/); // too early
  ctx.advance(99);
  const ci = L.checkIn(ctx, hu, ev.id, { qr_token: qr });
  assert.equal(ci.refunded_paise, 30000);
  assert.equal(ctx.get('SELECT state s FROM registrations WHERE user_id=?', a.id).s, 'attended');
  assert.equal(L.checkIn(ctx, hu, ev.id, { qr_token: qr }).already, true);
  assert.throws(() => L.checkIn(ctx, a, ev.id, { qr_token: qr }), /Host only/);
  ctx.advance(1); L.sweep(ctx); // start
  assert.equal(L.getEvent(ctx, ev.id).status, 'running');
  ctx.advance(6); const s = L.sweep(ctx); assert.equal(ctx.get('SELECT COUNT(*) n FROM payments WHERE forfeited_paise>0').n, 0); ctx.advance(25); L.sweep(ctx); // held until dispute window ends
  assert.equal(L.getEvent(ctx, ev.id).status, 'completed'); assert.equal(s.completed.length, 1);
  assert.equal(ctx.get('SELECT state s FROM registrations WHERE user_id=?', b.id).s, 'no_show');
  assert.equal(ctx.get(`SELECT SUM(forfeited_paise) f FROM payments`).f, 30000);
  assert.equal(ctx.get(`SELECT SUM(credit_paise) s FROM ledger_entries WHERE account='host_payable'`).s, 30000);
  assert.ok(ledgerBalanced(ctx));
  // chat archives later
  ctx.advance(30); L.sweep(ctx);
  assert.equal(ctx.get('SELECT archived a FROM chat_rooms WHERE event_id=?', ev.id).a, 1);
});

test('dropping below min returns event to published with chat banner', () => {
  const ctx = fresh(); const { host } = mkHost(ctx);
  const ev = mkEvent(ctx, host, { min_seats: 2 });
  const [a, b] = [1, 2].map(() => mkUser(ctx));
  L.registerInterest(ctx, a, ev.id, { state: 'sure' }); L.registerInterest(ctx, b, ev.id, { state: 'sure' });
  L.cancelRegistration(ctx, a, ev.id);
  assert.equal(L.getEvent(ctx, ev.id).status, 'published');
  assert.match(ctx.get('SELECT banner b FROM chat_rooms WHERE event_id=?', ev.id).b, /Waiting for 1 more/);
});

test('women-only, host-can-not-join, approval flow, gender ratio cap', () => {
  const ctx = fresh(); const { host, user: hu } = mkHost(ctx);
  const wo = mkEvent(ctx, host, { gender_rule: 'women_only' });
  assert.throws(() => L.registerInterest(ctx, mkUser(ctx, 'M', 'male'), wo.id, { state: 'maybe' }), /women only/);
  L.registerInterest(ctx, mkUser(ctx, 'F', 'female'), wo.id, { state: 'maybe' });
  assert.throws(() => L.registerInterest(ctx, hu, wo.id, { state: 'maybe' }), /own event/);
  const ap = mkEvent(ctx, host, { join_mode: 'approval', min_seats: 1 });
  const u = mkUser(ctx);
  assert.equal(L.registerInterest(ctx, u, ap.id, { state: 'sure' }).registration.state, 'pending_approval');
  assert.equal(L.counts(ctx, ap.id).sure, 0);
  const reg = ctx.get('SELECT * FROM registrations WHERE user_id=?', u.id);
  assert.throws(() => L.approveRegistration(ctx, u, reg.id, true), /Host only/);
  L.approveRegistration(ctx, hu, reg.id, true);
  assert.equal(L.confirmRegistration(ctx, u, ap.id).registration.state, 'sure');
  const cap = mkEvent(ctx, host, { max_seats: 5, max_pct_men: 40, min_seats: 2 }); // max 2 men
  const men = [1, 2, 3].map(() => mkUser(ctx, 'M', 'male'));
  L.registerInterest(ctx, men[0], cap.id, { state: 'sure' }); L.registerInterest(ctx, men[1], cap.id, { state: 'sure' });
  assert.throws(() => L.registerInterest(ctx, men[2], cap.id, { state: 'sure' }), /balanced/);
  L.registerInterest(ctx, mkUser(ctx, 'F', 'female'), cap.id, { state: 'sure' });
});

test('state machine blocks rejoin after no_show / illegal reg transitions', () => {
  const ctx = fresh(); const { host } = mkHost(ctx);
  const ev = mkEvent(ctx, host); const u = mkUser(ctx);
  L.registerInterest(ctx, u, ev.id, { state: 'maybe' });
  const reg = ctx.get('SELECT * FROM registrations WHERE user_id=?', u.id);
  assert.throws(() => L.transitionReg(ctx, reg, 'attended'), /cannot go maybe -> attended/);
  L.cancelRegistration(ctx, u, ev.id);
  assert.equal(L.registerInterest(ctx, u, ev.id, { state: 'maybe' }).registration.state, 'maybe'); // can rejoin after cancel
});
