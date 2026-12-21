import { useEffect, useState, useCallback } from 'react';
import { useParams, Link, useSearchParams } from 'react-router-dom';
import { useApp } from '../ctx.jsx';
import { get, post, swr } from '../api.js';
import { I } from '../icons.jsx';
import { Cover, Gallery, Progress, Pills, GenderBar, Avatars, Sheet, Skeleton, DetailSkeleton, QrCode, Confetti, Chai, Toggle, Money, Reliability } from '../components.jsx';
import { TicketSheet, InviteSheet } from '../r5/Share.jsx';
import { ThanksRow } from '../r5/Boards.jsx';
import { Translate, FamiliarLine, HoldSpot } from '../r5/Small.jsx';
import { DecideCard } from './Plans.jsx';
import { SharePlanSheet, ReportSheet } from './Safety.jsx';
import { progOf, seatsOf, fmtFull, fmtWhen, fmtDL, price, rupees, depositPaise, setTitle, share, tierName, plural, tiersSummary, safeMapsLink, statusLabel } from '../util.js';

export { ReportSheet };

export function refundLines(e) {
  if (e.refund_summary_text) return [e.refund_summary_text];
  if (Array.isArray(e.refund_summary) && e.refund_summary.length) return e.refund_summary.map((l) => String(l).replace(/0% back if you cancel 0h( or more)?/i, 'No refund once the plan starts').replace(/\b0h\b/g, 'the start'));
  const s = tiersSummary(e.refund_tiers || [{ hours_before: 24, refund_pct: 100 }]);
  return s ? [s] : [];
}

export function PaySheet({ order, onClose, onDone, event }) {
  const { showToast, t } = useApp();
  const [busy, setBusy] = useState('');
  const amt = order.amount_paise ?? order.amount ?? 0;
  const pay = async (outcome, app) => {
    setBusy(app || outcome);
    try { await new Promise((r) => setTimeout(r, 700)); await post(`/payments/${order.order_id || order.id}/mock-pay`, { outcome }); if (outcome === 'success') { onDone(); } else { showToast(t('pay_failed'), true); } }
    catch (e) { showToast(e.message, true); }
    setBusy('');
  };
  return (
    <Sheet title={t('pay_upi')} onClose={onClose}>
      <div className="banner warn"><b>{t('mock_payment')}</b> · {t('mock_note')}</div>
      <div className="hero" style={{ marginTop: 12, textAlign: 'center' }}><div style={{ fontFamily: 'var(--fd)', fontSize: 38, fontWeight: 800 }}>{rupees(amt)}</div><div className="small"><b>{t('caution_deposit')}</b> {t('deposit_back_checkin')}</div></div>
      {event && <div style={{ margin: '10px 0' }}><Money e={{ ...event, deposit: { ...(event.deposit || {}), due_paise: amt } }} block /></div>}
      <div className="small" style={{ marginBottom: 10 }}><b>{t('refund_tiers_short')}</b> {tiersSummary(event?.refund_tiers) || t('full_refund_cancel')}</div>
      <div className="stack-s">
        {['GPay', 'PhonePe', 'Paytm'].map((a) => <button key={a} className="btn block" disabled={!!busy} onClick={() => pay('success', a)}>{busy === a ? t('confirming_bank') : t('pay_with', { app: a })}</button>)}
        <button className="btn ghost block" disabled={!!busy} onClick={() => pay('fail')}>{t('sim_fail')}</button>
      </div>
      <p className="tiny muted" style={{ marginTop: 10 }}>{t('pay_only_chalo')}</p>
    </Sheet>
  );
}

function RateSheet({ e, onClose, onDone }) {
  const { showToast, t } = useApp();
  const [stars, setStars] = useState(5); const [text, setText] = useState('');
  const go = async () => { try { await post(`/events/${e.id}/rate`, { rating: stars, text }); showToast(t('thanks_rating')); onDone && onDone(); onClose(); } catch (x) { showToast(x.message, true); } };
  return <Sheet title={t('how_was_it')} onClose={onClose}>
    <div className="row" role="radiogroup" aria-label={t('rating')} style={{ justifyContent: 'center', gap: 4 }}>{[1, 2, 3, 4, 5].map((n) => <button key={n} role="radio" aria-checked={n === stars} className="back" style={{ fontSize: 32, opacity: n <= stars ? 1 : 0.3, margin: 0 }} onClick={() => setStars(n)} aria-label={`${n} / 5`}>★</button>)}</div>
    <div className="field"><label className="f" htmlFor="rt">{t('anything_add')}</label><textarea id="rt" value={text} onChange={(x) => setText(x.target.value)} /></div>
    <button className="btn primary block" onClick={go}>{t('submit')}</button></Sheet>;
}

function MeetAgainSheet({ e, onClose }) {
  const { showToast, t } = useApp();
  const [d, setD] = useState(null);
  const [picks, setPicks] = useState([]);
  const [matches, setMatches] = useState(null);
  useEffect(() => { get(`/events/${e.id}/would-meet-again`).then((x) => { setD(x); setPicks(x.my_picks || []); setMatches(x.matches || []); }).catch((x) => { showToast(x.message, true); onClose(); }); }, []);
  const toggle = (id, on) => setPicks((p) => (on ? [...new Set([...p, id])] : p.filter((x) => x !== id)));
  const save = async () => { try { const r = await post(`/events/${e.id}/would-meet-again`, { user_ids: picks }); setMatches(r.matches || []); showToast(r.matches?.length ? t('meet_match') : t('meet_saved')); } catch (x) { showToast(x.message, true); } };
  return (
    <Sheet title={t('meet_again_q')} onClose={onClose}>
      <p className="small muted">{t('meet_help')}</p>
      {!d ? <Skeleton n={2} h={56} /> : (
        <div className="stack-s">
          {matches?.length > 0 && <div className="banner ok"><b>{t('mutual')}:</b> {matches.map((m) => m.first_name).join(', ')}. {t('mutual_note')}</div>}
          {(d.attendees || []).length === 0 && <p className="small muted">{t('no_attendees')}</p>}
          {(d.attendees || []).map((a) => <Toggle key={a.id} checked={picks.includes(a.id)} onChange={(on) => toggle(a.id, on)} label={a.first_name}><b>{a.first_name}</b></Toggle>)}
          <button className="btn primary block" onClick={save}>{t('save_picks')}</button>
        </div>
      )}
    </Sheet>
  );
}

function Countdown({ to }) {
  const { t } = useApp();
  const [n, setN] = useState(Date.now());
  useEffect(() => { const h = setInterval(() => setN(Date.now()), 30000); return () => clearInterval(h); }, []);
  const ms = new Date(to).getTime() - n; if (ms <= 0) return <b>{t('expired')}</b>;
  const h = Math.floor(ms / 3600e3), m = Math.floor((ms % 3600e3) / 60e3);
  return <b>{h > 0 ? `${h}h ${m}m` : `${m} min`}</b>;
}

/** Confirm flow opened from notifications / Plans deep links. */
function ConfirmSheet({ e, dep, deadline, need, busy, onSure, onClose }) {
  const { t } = useApp();
  return (
    <Sheet title={t('confirm_seat')} onClose={onClose}>
      {deadline && <DecideCard deadline={deadline} needed={need} compact />}
      <div style={{ margin: '12px 0' }}><Money e={e} block /></div>
      <div className="banner"><b>{t('refunds')}</b><ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{refundLines(e).map((l, i) => <li key={i}>{l}</li>)}</ul></div>
      <div className="stack-s" style={{ marginTop: 12 }}>
        <button className="btn primary block" disabled={busy} onClick={onSure}>{dep ? t('im_in_pay', { amt: rupees(dep) }) : t('im_in')}</button>
        <button className="btn block" onClick={onClose}>{t('decide_later')}</button>
      </div>
    </Sheet>
  );
}

const dismissedKey = 'chalo_explain_x';
const cancelReason = (r, t) => { const k = 'cr_' + String(r).toLowerCase().replace(/[^a-z_]/g, ''); const v = t(k); return v === k ? String(r).replace(/_/g, ' ') : v; };

/** No-show with a held deposit: show the dispute window and the "I attended" claim. */
function DisputeCard({ e, reg, onChanged }) {
  const { showToast, t } = useApp();
  const [busy, setBusy] = useState(false); const [note, setNote] = useState(''); const [open, setOpen] = useState(false);
  const d = reg.dispute || {}; const until = d.window_ends_at ? fmtDL(d.window_ends_at) : '';
  const held = reg.deposit_held_paise || 0;
  const send = async () => { setBusy(true); try { await post(`/events/${e.id}/attended-claim`, note.trim() ? { note: note.trim() } : {}); showToast(t('dispute_sent')); setOpen(false); await onChanged(); } catch (x) { showToast(x.code === 'DISPUTE_WINDOW_CLOSED' ? t('dispute_closed') : x.message, true); await onChanged(); } setBusy(false); };
  const cs = d.claim_status;
  return (
    <div className="banner warn" role="region" aria-label={t('dispute_h')}>
      <b style={{ display: 'block' }}>{t('dispute_h')}</b>
      {held > 0 && cs !== 'accepted' && <p style={{ margin: '4px 0' }}>{t('dispute_body', { amt: rupees(held), time: until })}</p>}
      {cs === 'open' && <p role="status" style={{ margin: '4px 0' }}><b>{t('dispute_status_open')}</b></p>}
      {cs === 'accepted' && <p role="status" style={{ margin: '4px 0' }}><b>{t('dispute_status_accepted')}</b></p>}
      {cs === 'rejected' && <p role="status" style={{ margin: '4px 0' }}><b>{t('dispute_status_rejected')}</b></p>}
      {!cs && d.can_claim && <><p className="small" style={{ margin: '4px 0 8px' }}><b>{t('dispute_open_until', { time: until })}</b></p><button className="btn primary sm" onClick={() => setOpen(true)}>{t('dispute_btn')}</button></>}
      {!cs && !d.can_claim && <p className="small" style={{ margin: '4px 0' }}>{t('dispute_closed')}</p>}
      {open && <Sheet title={t('dispute_btn')} onClose={() => setOpen(false)}><p className="small">{t('dispute_open_until', { time: until })}</p><div className="field"><textarea value={note} maxLength={300} onChange={(x) => setNote(x.target.value)} placeholder={t('dispute_note_ph')} aria-label={t('dispute_note_ph')} /></div><button className={'btn primary block' + (busy ? ' busy' : '')} disabled={busy} onClick={send}>{t('dispute_btn')}</button></Sheet>}
    </div>
  );
}

export default function EventDetail({ previewEvent }) {
  const { slug } = useParams();
  const [sp] = useSearchParams();
  const { user, requireLogin, showToast, refreshNotifs, openSOS, t, lang } = useApp();
  const preview = !!previewEvent;
  const [e, setE] = useState(previewEvent || null);
  const [err, setErr] = useState('');
  const [pay, setPay] = useState(null);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState('');
  const [yay, setYay] = useState(false);
  const [rated, setRated] = useState(false);
  const [explainX, setExplainX] = useState(() => { try { return localStorage.getItem(dismissedKey) === '1'; } catch { return false; } });
  const token = sp.get('t'); const inv = sp.get('inv'); const [trans, setTrans] = useState(null);
  const load = useCallback(() => { if (preview) return Promise.resolve(); return swr('/events/' + slug, token || inv ? { t: token, inv } : undefined, `ev_${slug}_${user?.id || 'anon'}${inv ? '_i' : ''}`, (d) => { const ev = d.event || d; setE(ev); setTitle(ev.title, ev.description); }).catch((x) => { setErr((o) => o || (x.status === 404 ? '__404' : x.message)); }); }, [slug, user?.id, preview, token, inv]);
  useEffect(() => { if (preview) { setE(previewEvent); return; } setE(null); setErr(''); load(); }, [load, preview, previewEvent]);
  const deepConfirm = sp.get('confirm') === '1';
  useEffect(() => { if (deepConfirm && e && e.myRegistration && ['maybe', 'waitlist'].includes(e.myRegistration.state) && ['published', 'confirmed'].includes(e.status)) setSheet('confirm'); }, [deepConfirm, e?.id, e?.myRegistration?.state]);
  if (err === '__404' && !e) return <div className="page notabs"><Link to="/" className="back" aria-label={t('back')}><I.back /></Link><div className="card pad" role="status" style={{ textAlign: 'center', marginTop: 24 }}><div style={{ fontSize: 40 }} aria-hidden="true">🫖</div><h1 style={{ fontSize: 22 }}>{t('ev_nf_h')}</h1><p className="small muted">{t('ev_nf_note')}</p><Link className="btn primary block" to="/">{t('ev_nf_cta')}</Link></div></div>;
  if (err && !e) return <div className="page notabs"><Link to="/" className="back" aria-label={t('back')}><I.back /></Link><div className="banner bad" role="alert">{err}</div></div>;
  if (!e) return <DetailSkeleton />;

  const reg = e.myRegistration; const st = reg?.state;
  const status = e.status;
  const p = e.progress || { sure: 0, maybe: 0, min: e.min_seats, max: e.max_seats };
  const dep = depositPaise(e);
  const need = Math.max(0, (p.min || 0) - (p.sure || 0));
  const windowOpen = status === 'published' && !!p.confirm_window_open;
  const deadline = p.decision_deadline || e.decision_deadline;
  const extended = status === 'published' && (e.extensions_used > 0 || p.deadline_extended || e.deadline_extended_at);
  const roomId = e.room_id;
  const women = e.gender_rule === 'women_only';
  const blockedWomen = women && user && user.gender && user.gender !== 'female';
  const needVerify = women && !!e.require_verified_gender && !!user && !user.gender_verified && !blockedWomen && !e.is_host;
  const full = status === 'full' || (p.max && p.sure >= p.max && status !== 'confirmed') || (status === 'confirmed' && p.spots_left === 0);
  const joinable = ['published', 'confirmed'].includes(status) && !full;
  const over = ['completed', 'cancelled'].includes(status);
  const checkedIn = !!reg?.checked_in_at || st === 'attended';
  const ratingOpen = !rated && (e.rating_open ?? reg?.rating_open ?? (status === 'completed' && st === 'attended'));
  const claimLive = st === 'waitlist' && reg?.claim_expires_at && new Date(reg.claim_expires_at) > new Date();
  const isHost = !!e.is_host;
  const showDecide = !preview && st === 'maybe' && status === 'published' && windowOpen && deadline;

  const act = async (fn) => {
    if (preview) return;
    if (!(await requireLogin())) return;
    setBusy(true);
    try {
      const d = await fn(); const o = d?.paymentOrder || d?.payment_order;
      if (o) { setSheet(''); setPay(o); }
      else if (d?.registration?.state === 'sure') { setSheet(''); setYay(true); }
      else if (d?.waitlisted || d?.registration?.state === 'waitlist') { setSheet(''); await load(); const pos = d?.registration?.waitlist_position; showToast(pos ? t('waitlist_pos', { n: pos }) : t('on_waitlist')); }
      else showToast(d?.registration?.state === 'pending_approval' ? t('request_sent') : t('saved'));
      refreshNotifs(); await load();
    } catch (x) { showToast(x.code === 'GENDER_NOT_VERIFIED' ? t('gender_not_verified') : x.message, true); }
    setBusy(false);
  };
  const maybe = () => act(() => post(`/events/${e.id}/interest`, { state: 'maybe', ...(inv ? { invite_token: inv } : {}) }));
  const sure = () => act(() => (st === 'maybe' || st === 'waitlist' ? post(`/events/${e.id}/confirm`) : post(`/events/${e.id}/interest`, { state: 'sure', ...(inv ? { invite_token: inv } : {}) })));
  const joinWaitlist = () => act(async () => { if (!st) await post(`/events/${e.id}/interest`, { state: 'maybe' }); return post(`/events/${e.id}/confirm`); });
  const cancel = async (msg) => { if (preview) return; if (!confirm(msg || t('cancel_spot_q'))) return; setBusy(true); try { const d = await post(`/events/${e.id}/cancel`); showToast(d.message || t('cancelled_toast')); await load(); } catch (x) { showToast(x.message, true); } setBusy(false); };
  const afterPay = async () => { setPay(null); setYay(true); refreshNotifs(); await load(); };
  const dismissExplain = () => { setExplainX(true); try { localStorage.setItem(dismissedKey, '1'); } catch {} };
  const sureLabel = dep ? t('im_in_pay', { amt: rupees(dep) }) : t('im_in');

  const chaiOnUs = /chai|tea|coffee/i.test([].concat(e.inclusions || []).join(' '));
  const sticker = status === 'cancelled' ? t('cancelled') : women ? t('women_only') : status === 'full' || full ? t('full') : (status === 'published' && need === 1) ? t('stk_one_more') : status === 'confirmed' && chaiOnUs ? t('stk_chai') : status === 'confirmed' ? t('stk_pakka') : dep > 0 ? t('deposit') : chaiOnUs ? t('stk_chai') : null;

  let banner = null;
  if (status === 'cancelled') banner = ['bad', <><b>{t('cancelled_head')}</b> {t('cancelled_refund')}{e.cancel_reason ? <> {t('reason')}: {cancelReason(e.cancel_reason, t)}</> : null}</>];
  else if (status === 'completed') banner = ['info', t('plan_done')];
  else if (status === 'running') banner = ['info', t('plan_running')];
  else if (status === 'confirmed') banner = ['ok', <><b>{t('plan_confirmed')}</b> {p.spots_left != null ? t('seats_left', { n: p.spots_left, s: plural(p.spots_left, 'seat') }) : ''}</>];
  else if (full) banner = ['info', t('plan_full')];
  else if (windowOpen && st !== 'sure' && st !== 'maybe') banner = ['ok', <><b>{t('plan_can_happen')}</b> {deadline ? t('confirm_till', { time: fmtDL(deadline) }) : ''}</>];
  const noCheckinRefund = st === 'refunded' && status === 'completed' && e.no_show_rule !== 'refund' && !checkedIn;
  const extBanner = extended ? <div className="banner info" style={{ marginTop: 8 }}><b>{t('host_extended')}</b>{deadline ? ` ${t('new_deadline', { time: fmtDL(deadline) })}` : ''}</div> : null;

  let cta; let info = null;
  const moneyInfo = <Money e={e} />;
  if (preview) { info = moneyInfo; cta = <button className="btn primary cta-wide" disabled>{e.join_mode === 'approval' ? t('request_join') : t('im_in')}</button>; }
  else if (status === 'cancelled') cta = <Link className="btn primary cta-wide" to="/">{t('see_other_plans')}</Link>;
  else if (status === 'completed' || st === 'attended' && over) {
    cta = st === 'attended' ? <>{ratingOpen && <button className="btn primary cta-wide" onClick={() => setSheet('rate')}>{t('rate_plan')}</button>}<button className="btn cta-wide" onClick={() => setSheet('meet')}>{t('meet_again')}</button></> : <Link className="btn cta-wide" to="/">{t('plan_over_find')}</Link>;
  } else if (isHost) { info = t('you_host'); cta = <Link className="btn primary cta-wide" to={`/host/roster/${e.id}`}>{t('manage_plan')}</Link>; }
  else if (st === 'sure') {
    info = checkedIn ? t('checked_in_enjoy') : t('pakka_in');
    cta = <>{roomId && <Link className="btn teal cta-wide" to={`/chat/${roomId}`}>{t('open_chat')}</Link>}{!checkedIn && <button className="btn" disabled={busy} onClick={() => cancel()}>{t('cancel_spot')}</button>}</>;
  } else if (st === 'waitlist') {
    info = claimLive ? null : t('waitlist_info', { n: reg.waitlist_position || '?' });
    cta = <>{claimLive ? <button className="btn primary cta-wide" disabled={busy} onClick={sure}>{t('claim_seat')}{dep ? ` · ${t('pay_now')} ${rupees(dep)}` : ''}</button> : null}<button className="btn" onClick={() => cancel(t('leave_waitlist_q'))}>{t('leave_waitlist')}</button></>;
  } else if (st === 'pending_approval') { info = t('request_pending'); cta = <button className="btn cta-wide" onClick={() => cancel(t('withdraw_q'))}>{t('withdraw')}</button>; }
  else if (blockedWomen) { info = t('women_only_plan'); cta = <Link className="btn cta-wide" to="/">{t('see_other_plans')}</Link>; }
  else if (needVerify && joinable) { info = t('gender_not_verified'); cta = <Link className="btn primary cta-wide" to="/me">{t('verify_gender_h')}</Link>; }
  else if (status === 'running' || (!joinable && !full)) { info = t('joining_closed'); cta = <Link className="btn cta-wide" to="/">{t('see_other_plans')}</Link>; }
  else if (full) { info = <>{t('full')}. {moneyInfo}</>; cta = <button className="btn primary cta-wide" disabled={busy} onClick={joinWaitlist}>{t('join_waitlist')}</button>; }
  else if (st === 'maybe') { info = moneyInfo; cta = <><button className="btn" disabled={busy} onClick={() => cancel(t('remove_me_q'))}>{t('remove_me')}</button><button className="btn primary cta-wide" disabled={busy} onClick={sure}>{sureLabel}</button></>; }
  else if (e.join_mode === 'approval') { info = moneyInfo; cta = <button className="btn primary cta-wide" disabled={busy} onClick={sure}>{t('request_join')}</button>; }
  else { info = moneyInfo; cta = <><button className="btn" disabled={busy} onClick={maybe}>{t('maybe')}</button><button className="btn primary cta-wide" disabled={busy} onClick={sure}>{sureLabel}</button></>; }

  const showExplain = !preview && !st && !explainX && joinable && !blockedWomen && !needVerify && !isHost && e.join_mode !== 'approval';
  const guest = e.invite; const invOk = guest?.valid && guest?.can_join !== false && !st;
  const hs = e.host_summary;
  const ctaBar = <div className={preview ? 'cta-static' : 'cta solo'}><div className="info small">{info}</div>{cta && <div className="crow">{cta}</div>}</div>;

  return (
    <>
      <Gallery event={e}>
        {!preview && <Link to="/" className="back back-float" aria-label={t('back')}><I.back /></Link>}
        {sticker && <span className="sticker" style={{ position: 'absolute', right: 10, bottom: 10 }}>{sticker}</span>}
      </Gallery>
      <main className={'page notabs' + (preview ? '' : ' has-cta')} style={{ paddingTop: 12 }}>
        <div className="stack">
          <div>
            <h1>{e.title}</h1>
            <div className="small" style={{ margin: '2px 0 0' }}><b>{fmtWhen(e.starts_at)}</b> · {e.venue_name || e.area}, {e.area}</div>
            <div className="row wrap" style={{ margin: '6px 0 0', gap: 6 }}><Pills e={e} skipWomen />{women && <span className="tag women">{t('women_only')}</span>}{(e.vibe_tags || []).filter((v) => v !== 'women-only' && v !== '18+').slice(0, 3).map((v) => <span className="tag" key={v}>{v}</span>)}{e.age_min >= 18 && <span className="tag">{e.age_min}+</span>}{e.status_label && !['Cancelled', 'Full'].includes(e.status_label) && <span className="tag" aria-label={t('status_label_aria')}>{statusLabel(e, t)}</span>}</div>
          </div>
          {invOk && <div className="banner ok" role="status"><b>{t('inv_landing', { name: guest.inviter_first_name || t('a_friend') })}</b> {t('inv_landing_note')}</div>}
          {guest && !guest.valid && inv && !st && <div className="banner info small" role="status">{guest.reason === 'INVITE_EXPIRED' ? t('inv_expired') : t('inv_invalid')}</div>}
          {e.early_access_until && !over && <div className="banner info small" role="status"><span className="tag haldi" style={{ marginRight: 6 }}>{t('early_look')}</span>{t('early_look_note')}</div>}
          {e.priority_until && !e.in_priority && !isHost && new Date(e.priority_until) > new Date() && !over && <div className="banner info small" role="status">{t('prio_note', { when: fmtWhen(e.priority_until) })}</div>}
          {showDecide && <DecideCard deadline={deadline} needed={need} to={null} />}
          {showDecide && <button className="btn primary block" onClick={() => setSheet('confirm')}>{t('confirm_now')}</button>}
          <div className="card pad">
            <Progress p={{ ...p, max: p.max ?? e.max_seats }} hero showMax />
            {e.came_with_friend_count > 0 && <p className="small" style={{ margin: '2px 0 0' }}>{t('came_with_friend', { n: e.came_with_friend_count })}</p>}
            {status === 'published' && need > 0 && <p className="small" style={{ margin: '4px 0 0' }}>{t('need_n_dost', { sure: p.sure, need })} {!preview && <button className="lnk" style={{ border: 0, background: 'none', font: 'inherit', fontWeight: 600, minHeight: 44 }} onClick={() => setSheet('invite')}>{t('invite_friend')}</button>}</p>}
            {status === 'published' && need > 0 && deadline && !windowOpen && <p className="small muted" style={{ margin: '2px 0 0' }}>{t('need_more_by', { n: need, by: ` ${t('by')} ${fmtDL(deadline)}` })}, {t('else_refund')}</p>}
            {banner && <div className={'banner ' + banner[0]} style={{ marginTop: 8 }}>{banner[1]}</div>}
            {extBanner}
            {st === 'no_show' && reg && <div style={{ marginTop: 8 }}><DisputeCard e={e} reg={reg} onChanged={load} /></div>}
            {noCheckinRefund && <div className="banner info" role="status" style={{ marginTop: 8 }}>{t('no_checkin_refund')}</div>}
            {claimLive && <div className="banner warn" style={{ marginTop: 8 }}><b>{t('seat_opened')}</b> {t('claim_within')} <Countdown to={reg.claim_expires_at} />, {t('claim_else')}</div>}
          </div>
          {showExplain && <div className="banner info small dismissable"><b>{t('maybe_vs_sure')}</b> {t('explain')}<button className="x" onClick={dismissExplain} aria-label={t('dismiss')}><I.x size={18} /></button></div>}
          {!over && <section aria-label={t('money')}><Money e={e} block /></section>}
          <div className="facts">
            <div className="fact"><b>{t('when')}</b>{fmtFull(e.starts_at)}</div>
            <div className="fact"><b>{t('where')}</b>{e.venue_name || e.area}<br />{e.area}</div>
            <div className="fact"><b>{t('group_size')}</b>{p.min}{p.max ? `–${p.max}` : '+'} {t('people')}</div>
            {e.difficulty && <div className="fact"><b>{t('difficulty')}</b>{e.difficulty}</div>}
            {deadline && !over && <div className="fact"><b>{t('decide_by_label')}</b>{fmtDL(deadline)}</div>}
          </div>
          <div className="fact"><b>{t('meeting_point')}</b>{e.meeting_point && !e.meeting_point_locked ? <>{e.meeting_point} {safeMapsLink(e.maps_link) && <a className="lnk" href={safeMapsLink(e.maps_link)} target="_blank" rel="noopener noreferrer">{t('open_maps')}</a>}</> : <span className="muted">{t('meeting_locked', { area: e.area })}</span>}{!(e.meeting_point && !e.meeting_point_locked) && <div className="tiny muted" style={{ marginTop: 2 }}>{t('approx_loc')}</div>}</div>
          {e.sessions?.length > 1 && <section><h2>{t('sessions')}</h2><div className="stack-s">{e.sessions.map((s, i) => <div key={i} className="fact"><b>{s.label || `${t('session')} ${i + 1}`}</b>{fmtFull(s.starts_at)}</div>)}</div></section>}
          {e.description && <section><h2>{t('about')}</h2><p style={{ whiteSpace: 'pre-line' }}>{trans?.description || e.description}</p>{!preview && <Translate e={e} onText={setTrans} />}</section>}
          {e.itinerary?.length > 0 && <section><h2>{t('plan_for_day')}</h2><div className="tl">{e.itinerary.map((s, i) => <div key={i}><b>{s.time}</b> <span>{s.text}</span></div>)}</div></section>}
          {([].concat(e.inclusions || [], e.exclusions || [], e.what_to_bring || [], e.rain_plan || []).length > 0) && <section className="stack-s"><h2>{t('good_to_know')}</h2>
            {e.inclusions?.length > 0 && <p className="small"><b>{t('included')}:</b> {[].concat(e.inclusions).join(', ')}</p>}
            {e.exclusions?.length > 0 && <p className="small"><b>{t('not_included')}:</b> {[].concat(e.exclusions).join(', ')}</p>}
            {e.what_to_bring?.length > 0 && <p className="small"><b>{t('bring')}:</b> {[].concat(e.what_to_bring).join(', ')}</p>}
            {e.rain_plan && <p className="small"><b>{t('if_rains')}:</b> {e.rain_plan}</p>}</section>}
          <section><h2>{t('whos_going')}</h2>
            <GenderBar split={e.gender_split} roster={e.roster} />
            <div style={{ marginTop: 10 }}>{e.roster?.length ? <Avatars roster={e.roster} /> : status === 'cancelled' ? null : over ? <p className="muted small">{t('no_public_roster')}</p> : <p className="muted small">{t('be_first')}</p>}</div>
            {e.roster?.length > 0 && <p className="tiny muted">{t('roster_note')}</p>}<FamiliarLine e={e} /></section>
          {hs && (preview ? <div className="listitem"><HostRow hs={hs} women={women} t={t} /></div> : <Link to={`/h/${hs.handle}`} className="listitem"><HostRow hs={hs} women={women} t={t} /><I.back style={{ transform: 'rotate(180deg)' }} /></Link>)}
          {!preview && <HoldSpot e={e} />}
          {!preview && <ThanksRow e={e} />}
          {reg?.qr_token && st === 'sure' && !checkedIn && !over && <div className="card pad" style={{ textAlign: 'center' }}><h3>{t('checkin_pass')}</h3><div style={{ margin: '8px 0' }}><QrCode text={reg.qr_token} /></div><div className="small muted">{t('pass_note')} <code>{reg.qr_token}</code></div></div>}
          {checkedIn && st !== 'attended' && <div className="banner ok">{t('checked_in')}{reg?.deposit_refunded_paise ? `. ${t('deposit_refunded', { amt: rupees(reg.deposit_refunded_paise) })}` : '.'}</div>}
          {!over && <div className="banner"><b>{t('refunds')}</b><ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{refundLines(e).map((l, i) => <li key={i}>{l}</li>)}</ul>{dep > 0 && <p className="small" style={{ margin: '6px 0 0' }}>{t('deposit_rule', { amt: rupees(dep) })}</p>}{reg?.cancel_preview && (reg.cancel_preview.refund_paise > 0 || dep > 0) && <p className="small" style={{ margin: '6px 0 0' }}><b>{t('if_cancel_now', { amt: rupees(reg.cancel_preview.refund_paise) })}</b></p>}</div>}
          {!over && !preview && <div className="row wrap" style={{ gap: 8 }}>
            <button className="btn sm" onClick={() => setSheet('invite')}><I.share size={18} />WhatsApp</button>
            {joinable && st === 'sure' && <button className="btn sm" onClick={() => setSheet('invite')}>{t('bring_one')}</button>}
            {st === 'sure' && <button className="btn sm" onClick={() => setSheet('ticket')}>{t('your_ticket')}</button>}
            {(st === 'sure' || st === 'attended' || isHost) && <button className="btn sm teal" onClick={() => setSheet('shareplan')}><I.shield size={18} />{t('share_my_plan')}</button>}
          </div>}
          {!preview && <div className="row wrap between" style={{ gap: 8 }}>
            <button className="chip" onClick={() => setSheet('report')}><I.flag size={16} />{t('report_plan')}</button>
            <button className="sos" onClick={() => openSOS(e.id)} aria-label={t('sos_aria')}>SOS</button>
          </div>}
          <p className="tiny muted" style={{ margin: 0 }}>{t('safety')}</p>
        </div>
      </main>
      {ctaBar}
      {pay && <PaySheet order={pay} event={e} onClose={() => setPay(null)} onDone={afterPay} />}
      {sheet === 'confirm' && <ConfirmSheet e={e} dep={dep} deadline={deadline} need={need} busy={busy} onSure={sure} onClose={() => setSheet('')} />}
      {sheet === 'rate' && <RateSheet e={e} onClose={() => setSheet('')} onDone={() => setRated(true)} />}
      {sheet === 'meet' && <MeetAgainSheet e={e} onClose={() => setSheet('')} />}
      {sheet === 'report' && <ReportSheet type="event" id={e.id} onClose={() => setSheet('')} />}
      {sheet === 'shareplan' && <SharePlanSheet eventId={e.id} onClose={() => setSheet('')} />}
      {sheet === 'invite' && <InviteSheet e={e} canBring={st === 'sure' && joinable && !isHost} onClose={() => setSheet('')} />}
      {sheet === 'ticket' && <TicketSheet e={e} onClose={() => setSheet('')} />}
      {yay && <PakkaOverlay e={e} onDone={() => setYay(false)} onTicket={() => { setYay(false); setSheet('ticket'); }} />}
    </>
  );
}

function HostRow({ hs, women, t }) {
  return <>
    <div className="ic" style={{ background: 'var(--haldi)', color: '#1F1A17', fontFamily: 'var(--fd)', fontWeight: 800 }} aria-hidden="true">{(hs.display_name || '?')[0]}</div>
    <div className="grow"><b>{hs.display_name}</b> {hs.verified && <span className="tag ok"><I.tick size={12} />{t('verified')}</span>} {women && <span className="tag women">{t('women_only_host')}</span>}<div className="small muted">{t('host')}{hs.tier ? ` · ${tierName(hs.tier)}` : ''}{hs.events_hosted != null ? ` · ${plural(hs.events_hosted, 'plan')} ${t('hosted')}` : ''}{hs.avg_rating ? ` · ★ ${hs.avg_rating}` : ''}</div><div style={{ marginTop: 4 }}><Reliability r={hs.reliability} verified={hs.verified} /></div></div></>;
}

function PakkaOverlay({ e, onDone, onTicket }) {
  const { t } = useApp();
  const [fill, setFill] = useState(0);
  const p = e?.progress || {}; const sure = p.sure || 0; const min = p.min || e?.min_seats || 0;
  useEffect(() => { const a = setTimeout(() => setFill(1), 60); return () => clearTimeout(a); }, []);
  return (
    <>
      <Confetti />
      <div className="scrim" style={{ background: 'rgba(31,26,23,.35)' }} onClick={onDone} aria-hidden="true" />
      <div className="card pad pakka pakka-big" role="dialog" aria-label={t('pakka')} style={{ position: 'fixed', left: '50%', top: '40%', transform: 'translate(-50%,-50%)', zIndex: 96, padding: '16px 22px' }}>
        <div className="row"><Chai fill={fill} /><div><div style={{ fontFamily: 'var(--fd)', fontSize: 30, fontWeight: 800, lineHeight: 1 }}>{t('pakka')}</div><div className="small">{min > 0 && sure < min ? t('pakka_wait', { n: min - sure }) : min > 0 ? t('pakka_on') : t('aap_in')}</div></div></div>
        {min > 0 && <div style={{ width: '100%' }}><Progress p={{ ...progOf(e), maybe: 0 }} compact stamp noText /><div className="small"><b>{sure >= min ? t('progress_in_full', { sure }) : t('progress_in', { sure, min })}</b></div></div>}
        <div className="row" style={{ width: '100%' }}><button className="btn primary grow nowrap" onClick={onTicket}>{t('share_ticket')}</button><button className="btn grow nowrap" onClick={onDone}>{t('done')}</button></div>
      </div>
    </>
  );
}
