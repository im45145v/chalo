// Refund tier helpers. A tier {hours_before, refund_pct} means: cancelling >= hours_before before start refunds refund_pct%.
import { err, jparse } from './util.js';

export const DEFAULT_TIERS = [{ hours_before: 24, refund_pct: 100 }];
export const MAX_TIERS = 4;
const sortDesc = (t) => [...t].sort((a, b) => b.hours_before - a.hours_before);
export const tiersOf = (ev) => sortDesc(jparse(ev.refund_tiers, null) || DEFAULT_TIERS);

/** Validate + normalise user input. Throws 400 VALIDATION. */
export function validateTiers(input) {
  if (!Array.isArray(input) || input.length > MAX_TIERS) throw err(400, 'VALIDATION', `refund_tiers must be a list of at most ${MAX_TIERS} tiers`);
  const t = input.map((x) => {
    const h = Number(x?.hours_before), p = Number(x?.refund_pct);
    if (!Number.isInteger(h) || h < 0 || h > 24 * 60) throw err(400, 'VALIDATION', 'hours_before must be a whole number between 0 and 1440');
    if (!Number.isInteger(p) || p < 0 || p > 100) throw err(400, 'VALIDATION', 'refund_pct must be a whole number between 0 and 100');
    return { hours_before: h, refund_pct: p };
  });
  const s = sortDesc(t);
  for (let i = 1; i < s.length; i++) {
    if (s[i].hours_before === s[i - 1].hours_before) throw err(400, 'VALIDATION', 'refund_tiers cannot repeat the same hours_before');
    if (s[i].refund_pct > s[i - 1].refund_pct) throw err(400, 'VALIDATION', 'refund_tiers must not refund more for later cancellations (percentages must not increase as the start time gets closer)');
  }
  return s;
}

/** '100% back until 24h before, 50% until 6h, then 0%' */
export function summaryText(tiers) {
  const t = sortDesc(tiers || DEFAULT_TIERS);
  if (!t.length) return 'No refund if you cancel';
  const parts = t.map((x, i) => {
    if (x.hours_before === 0) return `${x.refund_pct}% ${i === 0 ? 'back ' : ''}until the plan starts`;
    return `${x.refund_pct}% ${i === 0 ? 'back ' : ''}until ${x.hours_before}h${i === 0 ? ' before' : ''}`;
  });
  if (t[t.length - 1].hours_before > 0) parts.push('then 0%');
  return parts.join(', ');
}
/** Human lines for the detail screen. */
export function summaryLines(tiers) {
  const t = sortDesc(tiers || DEFAULT_TIERS);
  if (!t.length) return ['Nothing back if you cancel'];
  const lines = t.map((x) => (x.hours_before === 0 ? `${x.refund_pct}% back if you cancel any time before the plan starts` : `${x.refund_pct}% back if you cancel ${x.hours_before}h or more before start`));
  const last = t[t.length - 1];
  if (last.hours_before > 0) lines.push(`Nothing back if you cancel later than ${last.hours_before}h before start`);
  return lines;
}
