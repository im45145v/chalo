// "What should I do next?" for a registration, shown on the My Plans screen.
import { HOUR, inr } from './util.js';
import { depositDue } from './lifecycle.js';

const LIVE = ['published', 'confirmed', 'full', 'running'];
export function nextAction(ctx, reg, ev, { rated = false } = {}) {
  const now = ctx.nowISO(), none = (label = '') => ({ next_action: 'none', next_action_deadline: null, next_action_label: label });
  const mk = (a, d, label) => ({ next_action: a, next_action_deadline: d || null, next_action_label: label });
  if (reg.state === 'pending_approval' && LIVE.includes(ev.status)) return mk('wait_for_host', null, 'Waiting for the host to approve you');
  if (reg.state === 'waitlist' && LIVE.includes(ev.status)) {
    if (reg.claim_expires_at && reg.claim_expires_at > now) return mk('claim_seat', reg.claim_expires_at, 'A seat opened up. Claim it before time runs out');
    return none('You are on the waitlist. We will tell you if a seat opens');
  }
  if (reg.state === 'maybe' && LIVE.includes(ev.status)) {
    const dep = depositDue(ev, reg.seats);
    if (ctx.get(`SELECT 1 x FROM payments WHERE registration_id=? AND status='created'`, reg.id)) return mk('pay_deposit', reg.payment_due_at || ev.decision_deadline, `Finish paying the ${inr(dep)} deposit to lock your seat`);
    if (reg.payment_due_at) return mk('confirm_by', reg.payment_due_at, dep > 0 ? `Confirm and pay the ${inr(dep)} deposit to lock your seat` : 'Confirm to lock your seat');
    return mk('none', ev.decision_deadline, 'Waiting for more people to join');
  }
  if (reg.state === 'sure' && ['confirmed', 'full', 'running'].includes(ev.status) && Date.parse(ev.starts_at) - ctx.nowMs() <= 2 * HOUR && ev.ends_at > now)
    return mk('check_in', ev.starts_at, 'Show your QR at the meeting point');
  if (reg.state === 'attended' && ev.status === 'completed' && !rated) return mk('rate', null, 'Rate this plan');
  return none();
}
