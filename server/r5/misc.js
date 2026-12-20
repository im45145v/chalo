// Catch me up, translations (mock), invite-card payload.
import crypto from 'node:crypto';
import { err, jparse, istWhen, firstName } from '../util.js';
import * as L from '../lifecycle.js';
import * as E from '../events.js';
import * as C from '../chat.js';
import { safetyLines, LOCALES } from '../../shared/i18n.js';

// ---------- 13. Catch me up: deterministic bullets from that room's own data
export function catchUp(ctx, room, user, afterSeq = 0) {
  const bullets = [];
  const ev = room.crew_id ? null : L.getEvent(ctx, room.event_id);
  if (ev) {
    bullets.push({ kind: 'when', text: `${istWhen(ev.starts_at)}${ev.ends_at ? ' to ' + new Date(ev.ends_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }) : ''}` });
    if (ev.meeting_point) bullets.push({ kind: 'where', text: `Meeting point: ${ev.meeting_point}${ev.area ? ' (' + ev.area + ')' : ''}` });
    if (ev.what_to_bring) bullets.push({ kind: 'bring', text: `Bring: ${ev.what_to_bring}` });
    if (ev.rain_plan) bullets.push({ kind: 'rain', text: `Rain plan: ${ev.rain_plan}` });
    if (ev.status === 'cancelled') bullets.push({ kind: 'status', text: 'This plan was cancelled.' });
  }
  const polls = ctx.all('SELECT * FROM polls WHERE room_id=? ORDER BY created_at DESC LIMIT 3', room.id);
  for (const p of polls) {
    const opts = ctx.all('SELECT o.label, (SELECT COUNT(*) FROM poll_votes v WHERE v.option_id=o.id) n FROM poll_options o WHERE o.poll_id=? ORDER BY o.pos', p.id);
    const mine = ctx.get('SELECT 1 x FROM poll_votes WHERE poll_id=? AND user_id=?', p.id, user.id);
    bullets.push({ kind: 'poll', text: `Poll: ${p.question} (${opts.map((o) => `${o.label}: ${o.n}`).join(', ')})${mine ? ' - you voted' : ' - you have not voted'}` });
  }
  const pinned = room.pinned_message_id ? ctx.get('SELECT * FROM messages WHERE id=? AND room_id=?', room.pinned_message_id, room.id) : null;
  if (pinned) bullets.push({ kind: 'pinned', text: `Pinned: ${pinned.body}`, at: pinned.created_at });
  const anns = ctx.all(`SELECT * FROM messages WHERE room_id=? AND type='announcement' ORDER BY seq DESC LIMIT 3`, room.id);
  for (const a of anns) if (!pinned || a.id !== pinned.id) bullets.push({ kind: 'announcement', text: `Host said: ${a.body}`, at: a.created_at });
  const hid = C.hiddenFor(ctx, room, user.id);
  const unread = ctx.all(`SELECT user_id, created_at FROM messages WHERE room_id=? AND seq>? AND type IN ('text','announcement','poll')`, room.id, afterSeq).filter((m) => !hid(m)).length;
  return { bullets, new_messages: unread, generated: 'rule-based', note: 'Built only from this chat and plan. No AI is used.' };
}

// ---------- 18. Translations (mock provider; real one plugs into TranslationProvider)
/** interface TranslationProvider { name: string; translate(text: string, lang: 'hi'|'te'|'kn'): Promise<string|{text:string}> } */
const DEMO_LABEL = { hi: '[Hindi demo] ', te: '[Telugu demo] ', kn: '[Kannada demo] ' };
export const MockTranslationProvider = { name: 'mock', demo: true, async translate(text, lang) { return (DEMO_LABEL[lang] || '[Demo] ') + text; } };
let provider = MockTranslationProvider;
export const setTranslationProvider = (p) => { provider = p || MockTranslationProvider; };
export const TRANSLATE_LANGS = { hi: 'hi-Latn', te: 'te', kn: 'kn' };
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

export async function translateEvent(ctx, ev, lang) {
  if (!TRANSLATE_LANGS[lang]) throw err(400, 'VALIDATION', 'lang must be hi, te or kn');
  const e = E.parseEvent(ev);
  const items = [['title', e.title], ['description', e.description], ['what_to_bring', e.what_to_bring], ['rain_plan', e.rain_plan]];
  (e.itinerary || []).forEach((i, n) => items.push([`itinerary.${n}`, i.text]));
  (e.inclusions || []).forEach((t, n) => items.push([`inclusions.${n}`, t]));
  (e.exclusions || []).forEach((t, n) => items.push([`exclusions.${n}`, t]));
  const fields = {}; let cached = 0, total = 0;
  for (const [k, text] of items) {
    if (!text) continue;
    total++;
    const h = sha(String(text)), row = ctx.get('SELECT text FROM translations WHERE source_hash=? AND lang=?', h, lang);
    if (row) { fields[k] = row.text; cached++; continue; }
    const out = await provider.translate(String(text), lang);
    const t = typeof out === 'string' ? out : out?.text ?? String(text);
    ctx.run('INSERT OR REPLACE INTO translations(source_hash,lang,text,provider,created_at) VALUES (?,?,?,?,?)', h, lang, t, provider.name, ctx.nowISO());
    fields[k] = t;
  }
  const out = { lang, original_lang: 'en', provider: provider.name, demo_translation: !!provider.demo, demo_label: provider.demo ? (DEMO_LABEL[lang] || '[Demo] ').trim() : null, cached: total > 0 && cached === total, cached_fields: cached, fields,
    itinerary: (e.itinerary || []).map((i, n) => ({ time: i.time, text: fields[`itinerary.${n}`] ?? i.text })),
    safety_lines: safetyLines(TRANSLATE_LANGS[lang]), safety_lines_source: 'approved_templates', needs_native_review: !!LOCALES.find((l) => l.code === TRANSLATE_LANGS[lang])?.needs_native_review,
    note: 'Money, refund and safety lines are never machine-translated: they come from reviewed templates. Titles and descriptions use the translation provider.' };
  return out;
}

// ---------- 12. Invite-card payload
export function inviteCard(ctx, ev, viewer, base) {
  const e = E.parseEvent(ev), host = ctx.get('SELECT display_name FROM hosts WHERE id=?', ev.host_id);
  const sure = ctx.get(`SELECT COALESCE(SUM(seats),0) n FROM registrations WHERE event_id=? AND state IN ('sure','attended')`, ev.id).n;
  const needed = Math.max(0, ev.min_seats - sure);
  const ref = viewer ? crypto.createHash('sha256').update(viewer.id + '|' + ev.id).digest('hex').slice(0, 8) : 'card';
  // the share token is only ever handed to staff; everyone else shares an unlisted plan through a bring-one invite link
  const staff = !!viewer && (!!viewer.is_admin || L.isStaff(ctx, ev, viewer.id));
  const url = `${base}/e/${ev.slug}?ref=${ref}` + (ev.visibility === 'unlisted' && staff ? `&t=${ev.share_token}` : '');
  const price = ev.price_paise ? `₹${Math.round(ev.price_paise / 100).toLocaleString('en-IN')}` : 'Free';
  return { title: e.title, starts_at: ev.starts_at, when_text: istWhen(ev.starts_at), area: ev.area, sure, min: ev.min_seats, max: ev.max_seats, needed,
    needed_text: needed > 0 ? `${needed} more needed` : 'Plan is confirmed', price_text: price, host_name: host?.display_name || null, cover: e.cover, category: ev.category, url, ref,
    status: ev.status, demo: !!ev.demo, png: { available: false, note: 'No PNG rasteriser yet. Render this payload client-side (canvas). WhatsApp ignores SVG og:image; a PNG pipeline is a later step.' } };
}
