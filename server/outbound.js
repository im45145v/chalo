// Notification delivery planning. In-app is real; WhatsApp / SMS are MOCKED: rows land in
// `outbound_messages` (status 'queued') so a real provider worker can drain them later.
import { uuid, jparse } from './util.js';
import { renderNotification, normalizeLocale } from '../shared/i18n.js';

// Types that also go to WhatsApp (templates must be pre-approved by the provider, hence a fixed list)
export const WHATSAPP_TYPES = new Set(['confirm_window', 'confirm_reminder', 'confirmed', 'event_confirmed', 'event_unconfirmed', 'event_cancelled',
  'refund', 'checkin_refund', 'waitlist_claim', 'waitlist_promoted', 'postponed', 'arrived_safe', 'reached_home', 'approved']);
// Time-critical types that also get an SMS fallback
export const SMS_TYPES = new Set(['waitlist_claim', 'confirm_reminder', 'event_cancelled', 'postponed']);
export const templateId = (type, channel) => `chalo_${type}_v1${channel === 'sms' ? '_sms' : ''}`;

export function plannedChannels(user, type) {
  const prefs = jparse(user?.prefs, {}).channels || {};
  const out = [{ channel: 'in_app', status: 'delivered' }];
  if (WHATSAPP_TYPES.has(type) && prefs.whatsapp !== false) out.push({ channel: 'whatsapp', status: 'queued', template_id: templateId(type, 'whatsapp') });
  if (SMS_TYPES.has(type) && prefs.sms !== false) out.push({ channel: 'sms', status: 'queued', template_id: templateId(type, 'sms') });
  return out;
}

/** Writes the outbound_messages rows for a notification and returns the channels array to store on it. */
export function queueOutbound(ctx, user, notificationId, type, vars) {
  const channels = plannedChannels(user, type);
  for (const c of channels) {
    if (c.channel === 'in_app') continue;
    ctx.run('INSERT INTO outbound_messages(id,user_id,notification_id,channel,template_id,vars,to_phone,status,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      uuid(), user?.id || null, notificationId, c.channel, c.template_id, vars ? JSON.stringify(vars) : null, user?.phone || null, 'queued', ctx.nowISO());
  }
  return channels;
}

// Plain notifications (no template) are stored in English. Hinglish is shown to hi-Latn users only; rows stored before this change are mapped back to English for everyone else.
const HINGLISH_TITLE = { payment_failed: 'Payment fail ho gaya', claim_expired: 'Claim window khatam', deadline_extended: 'Host ne deadline 24 ghante badha di', event_updated: 'Plan ki jagah update hui',
  run_anyway: 'Plan chalega, chhota group ke saath', approved: 'Host ne approve kiya! Ab confirm karo.', rate_prompt: 'Event ho gaya! Rate karo.', rejected: 'Is plan mein jagah nahi mili', announcement: 'Host ka announcement',
  removed: 'Host ne aapko plan se hata diya', readmitted: 'Host ne dobara jagah di', event_confirmed: 'Plan pakka ho gaya!' };
const ENGLISH_TITLE = { payment_failed: 'Payment failed', claim_expired: 'Claim window ended', deadline_extended: 'Host extended the deadline by 24 hours', event_updated: 'Plan location updated',
  run_anyway: 'Plan is on, with a smaller group', approved: 'Host approved you! Now confirm.', rate_prompt: 'Event done! Rate it.', rejected: 'No spot in this plan', announcement: 'Host announcement',
  removed: 'The host removed you from the plan', readmitted: 'The host gave you another chance', event_confirmed: 'Plan confirmed!' };
const LEGACY_TITLES = new Set(Object.values(HINGLISH_TITLE));

/** Render a stored notification row for its reader's locale. */
export function renderRow(n, user) {
  const vars = jparse(n.vars, null);
  let title = n.title, body = n.body, locale = 'en';
  const loc = normalizeLocale(user?.language);
  if (n.template && vars && loc !== 'en') {
    const r = renderNotification(n.template, loc, vars);
    if (r && !r.fallback) { title = r.title; body = r.body; locale = r.locale; }
  }
  if (!n.template) {
    if (loc === 'hi-Latn' && HINGLISH_TITLE[n.type] && title === ENGLISH_TITLE[n.type]) { title = HINGLISH_TITLE[n.type]; locale = 'hi-Latn'; }
    else if (loc !== 'hi-Latn' && LEGACY_TITLES.has(title) && ENGLISH_TITLE[n.type]) title = ENGLISH_TITLE[n.type];
    if (loc !== 'hi-Latn' && /^Deposit wapas/.test(title)) title = title.replace(/^Deposit wapas: (.+) aapke UPI mein\.$/, 'Deposit refunded: $1 to your UPI account.');
  }
  return { title, body, locale };
}
