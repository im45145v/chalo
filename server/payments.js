// Mock PaymentProvider + ledger. No personal UPI ids anywhere; all money flows via provider.
import { uuid, token, err } from './util.js';

export class MockPaymentProvider {
  name = 'mock';
  createOrder() { return { order_id: 'order_' + token(8), provider: 'mock' }; }
  // Normalises a provider webhook into {idempotency_key, order_id, outcome}
  parseWebhook(payload) {
    if (!payload || !payload.order_id || !['success', 'fail'].includes(payload.outcome)) throw err(400, 'BAD_WEBHOOK', 'Invalid webhook payload');
    return { idempotency_key: payload.idempotency_key || `mock:${payload.order_id}:${payload.outcome}`, order_id: payload.order_id, outcome: payload.outcome };
  }
  refund() { return { refund_id: 'rfnd_' + token(8), status: 'processed' }; }
}
export const provider = new MockPaymentProvider();

export function postLedger(ctx, { memo, event_id = null, user_id = null, lines }) {
  const d = lines.reduce((a, l) => a + (l.debit || 0), 0), c = lines.reduce((a, l) => a + (l.credit || 0), 0);
  if (d !== c) throw new Error('Unbalanced ledger transaction');
  const txn = uuid();
  for (const l of lines) ctx.run('INSERT INTO ledger_entries(txn_id,account,debit_paise,credit_paise,event_id,user_id,memo,created_at) VALUES (?,?,?,?,?,?,?,?)',
    txn, l.account, l.debit || 0, l.credit || 0, event_id, user_id, memo, ctx.nowISO());
  return txn;
}

export const held = (p) => p.status === 'captured' ? p.amount_paise - p.refunded_paise - p.forfeited_paise : 0;

export function heldForReg(ctx, regId) {
  return ctx.all(`SELECT * FROM payments WHERE registration_id=? AND status='captured'`, regId).reduce((a, p) => a + held(p), 0);
}

export function getOrCreateOrder(ctx, reg, amount) {
  const open = ctx.get(`SELECT * FROM payments WHERE registration_id=? AND status='created' ORDER BY created_at DESC`, reg.id);
  if (open && open.amount_paise === amount) return open;
  if (open) ctx.run(`UPDATE payments SET status='failed' WHERE id=?`, open.id);
  const o = provider.createOrder();
  const id = uuid();
  ctx.run('INSERT INTO payments(id,registration_id,user_id,event_id,order_id,amount_paise,kind,status,idempotency_key,provider,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    id, reg.id, reg.user_id, reg.event_id, o.order_id, amount, 'deposit', 'created', 'order:' + o.order_id, o.provider, ctx.nowISO());
  return ctx.get('SELECT * FROM payments WHERE id=?', id);
}

export function orderView(p) {
  return { order_id: p.order_id, payment_id: p.id, amount_paise: p.amount_paise, currency: 'INR', provider: p.provider,
    registration_id: p.registration_id, event_id: p.event_id, status: p.status, upi_apps: ['gpay', 'phonepe', 'paytm'] };
}

export function capture(ctx, p) {
  ctx.run(`UPDATE payments SET status='captured', captured_at=? WHERE id=?`, ctx.nowISO(), p.id);
  postLedger(ctx, { memo: 'deposit captured', event_id: p.event_id, user_id: p.user_id,
    lines: [{ account: 'psp_cash', debit: p.amount_paise }, { account: 'user_liability', credit: p.amount_paise }] });
}

// Refund `amount` of a captured payment's held balance.
export function refundPayment(ctx, p, amount, reason) {
  amount = Math.min(amount, held(p));
  if (amount <= 0) return 0;
  const r = provider.refund({ order_id: p.order_id, amount_paise: amount });
  ctx.run('INSERT INTO refunds(id,payment_id,amount_paise,reason,status,provider_refund_id,created_at) VALUES (?,?,?,?,?,?,?)', uuid(), p.id, amount, reason, r.status, r.refund_id, ctx.nowISO());
  ctx.run('UPDATE payments SET refunded_paise = refunded_paise + ? WHERE id=?', amount, p.id);
  postLedger(ctx, { memo: 'refund: ' + reason, event_id: p.event_id, user_id: p.user_id,
    lines: [{ account: 'user_liability', debit: amount }, { account: 'refunds', credit: amount }] });
  settleStatus(ctx, p.id);
  return amount;
}
export function forfeitPayment(ctx, p, amount, reason) {
  amount = Math.min(amount, held(ctx.get('SELECT * FROM payments WHERE id=?', p.id)));
  if (amount <= 0) return 0;
  ctx.run('UPDATE payments SET forfeited_paise = forfeited_paise + ? WHERE id=?', amount, p.id);
  // platform fee = 0 in prototype, everything goes to host_payable
  postLedger(ctx, { memo: 'forfeit: ' + reason, event_id: p.event_id, user_id: p.user_id,
    lines: [{ account: 'user_liability', debit: amount }, { account: 'host_payable', credit: amount }] });
  settleStatus(ctx, p.id);
  return amount;
}
function settleStatus(ctx, id) {
  const p = ctx.get('SELECT * FROM payments WHERE id=?', id);
  if (p.status === 'captured' && p.amount_paise - p.refunded_paise - p.forfeited_paise <= 0)
    ctx.run('UPDATE payments SET status=? WHERE id=?', p.refunded_paise > 0 ? 'refunded' : 'forfeited', id);
}

// Settle all held deposit of a registration: refundPct% back, rest forfeited to host.
export function settleDeposit(ctx, regId, refundPct, reason) {
  let refunded = 0, forfeited = 0;
  for (const p of ctx.all(`SELECT * FROM payments WHERE registration_id=? AND status='captured'`, regId)) {
    const h = held(p), r = Math.round(h * refundPct / 100);
    refunded += refundPayment(ctx, p, r, reason);
    forfeited += forfeitPayment(ctx, p, h - r, reason);
  }
  return { refunded_paise: refunded, forfeited_paise: forfeited };
}
