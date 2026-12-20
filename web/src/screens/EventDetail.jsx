import { useEffect, useState, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useApp } from '../ctx.jsx';
import { get, post } from '../api.js';
import { I } from '../icons.jsx';
import { Cover, Progress, Pills, GenderBar, Avatars, Sheet, Skeleton, QrCode, Confetti, Chai, Toggle } from '../components.jsx';
import { fmtFull, fmtWhen, price, rupees, depositPaise, hasDeposit, setTitle, share, tierName } from '../util.js';
import { shareCard } from '../shareCard.js';

export function PaySheet({ order, onClose, onDone }) {
  const { showToast } = useApp();
  const [busy, setBusy] = useState('');
  const amt = order.amount_paise ?? order.amount ?? 0;
  const pay = async (outcome, app) => {
    setBusy(app || outcome);
    try { await new Promise((r) => setTimeout(r, 700)); await post(`/payments/${order.order_id || order.id}/mock-pay`, { outcome }); if (outcome === 'success') { onDone(); } else { showToast('Payment failed. No money was taken. Try again.', true); } }
    catch (e) { showToast(e.message, true); }
    setBusy('');
  };
  return (
    <Sheet title="Pay with UPI" onClose={onClose}>
      <div className="banner warn"><b>MOCK PAYMENT</b> · demo only, no real money moves.</div>
      <div className="hero" style={{ marginTop: 12, textAlign: 'center' }}><div className="small">You pay now</div><div style={{ fontFamily: 'var(--fd)', fontSize: 38, fontWeight: 800 }}>{rupees(amt)}</div><div className="small"><b>Caution deposit.</b> Refunded when you check in.</div></div>
      <p className="small muted">Full refund if the plan gets cancelled. The ticket price is paid at the venue.</p>
      <div className="stack-s">
        {['GPay', 'PhonePe', 'Paytm'].map((a) => <button key={a} className="btn block" disabled={!!busy} onClick={() => pay('success', a)}>{busy === a ? 'Confirming with bank…' : `Pay with ${a}`}</button>)}
        <button className="btn ghost block" disabled={!!busy} onClick={() => pay('fail')}>Simulate a failed payment</button>
      </div>
      <p className="tiny muted" style={{ marginTop: 10 }}>Payments go through Chalo only. Never pay anyone's personal UPI.</p>
    </Sheet>
  );
}

function refundLine(e) {
  const tiers = e.refund_tiers || [{ hours_before: 24, refund_pct: 100 }];
  const t = [...tiers].sort((a, b) => b.hours_before - a.hours_before)[0];
  const d = depositPaise(e);
  return `Cancel free until ${t.hours_before}h before start${t.refund_pct < 100 ? ` (${t.refund_pct}% back)` : ''}.${d ? ` Deposit ${rupees(d)} is returned when you check in; forfeited on no-show.` : ''}`;
}

function RateSheet({ e, onClose, onDone }) {
  const { showToast } = useApp();
  const [stars, setStars] = useState(5); const [text, setText] = useState('');
  const go = async () => { try { await post(`/events/${e.id}/rate`, { rating: stars, text }); showToast('Thanks for rating!'); onDone && onDone(); onClose(); } catch (x) { showToast(x.message, true); } };
  return <Sheet title="How was it?" onClose={onClose}>
    <div className="row" style={{ justifyContent: 'center', gap: 4 }}>{[1, 2, 3, 4, 5].map((n) => <button key={n} className="back" style={{ fontSize: 32, opacity: n <= stars ? 1 : 0.3, margin: 0 }} onClick={() => setStars(n)} aria-label={`${n} stars`}>★</button>)}</div>
    <div className="field"><label className="f" htmlFor="rt">Anything to add?</label><textarea id="rt" value={text} onChange={(x) => setText(x.target.value)} /></div>
    <button className="btn primary block" onClick={go}>Submit</button></Sheet>;
}

function MeetAgainSheet({ e, onClose }) {
  const { showToast } = useApp();
  const [d, setD] = useState(null);
  const [picks, setPicks] = useState([]);
  const [matches, setMatches] = useState(null);
  useEffect(() => { get(`/events/${e.id}/would-meet-again`).then((x) => { setD(x); setPicks(x.my_picks || []); setMatches(x.matches || []); }).catch((x) => { showToast(x.message, true); onClose(); }); }, []);
  const toggle = (id, on) => setPicks((p) => (on ? [...new Set([...p, id])] : p.filter((x) => x !== id)));
  const save = async () => { try { const r = await post(`/events/${e.id}/would-meet-again`, { user_ids: picks }); setMatches(r.matches || []); showToast(r.matches?.length ? 'Match! Aap dono phir milna chahte ho.' : 'Saved. We tell you only if it is mutual.'); } catch (x) { showToast(x.message, true); } };
  return (
    <Sheet title="Would you meet again?" onClose={onClose}>
      <p className="small muted">Pick people you enjoyed. They never see who you picked. We reveal a name only if the pick is mutual. Group plans only, no DMs.</p>
      {!d ? <Skeleton n={2} h={56} /> : (
        <div className="stack-s">
          {matches?.length > 0 && <div className="banner ok"><b>Mutual:</b> {matches.map((m) => m.first_name).join(', ')}. Dono ne ek doosre ko pick kiya. You can plan the next one together.</div>}
          {(d.attendees || []).length === 0 && <p className="small muted">No other attendees to pick from.</p>}
          {(d.attendees || []).map((a) => <Toggle key={a.id} checked={picks.includes(a.id)} onChange={(on) => toggle(a.id, on)} label={a.first_name}><b>{a.first_name}</b></Toggle>)}
          <button className="btn primary block" onClick={save}>Save my picks</button>
        </div>
      )}
    </Sheet>
  );
}

export function ReportSheet({ type, id, onClose }) {
  const { showToast, requireLogin } = useApp();
  const [reason, setReason] = useState('unsafe'); const [note, setNote] = useState('');
  const go = async () => { if (!(await requireLogin())) return; try { await post('/reports', { target_type: type, target_id: id, reason: reason + (note ? ': ' + note : '') }); showToast('Report sent anonymously. Thank you.'); onClose(); } catch (e) { showToast(e.message, true); } };
  return <Sheet title="Report" onClose={onClose}>
    <p className="small muted">Reports are anonymous. Our team reviews every one.</p>
    <div className="stack-s">{[['unsafe', 'Felt unsafe'], ['harassment', 'Harassment or dating pressure'], ['scam', 'Asked for money outside the app'], ['fake', 'Fake or misleading'], ['other', 'Something else']].map(([v, l]) => <label className="check" key={v}><input type="radio" name="rr" checked={reason === v} onChange={() => setReason(v)} /><span>{l}</span></label>)}</div>
    <textarea placeholder="Details (optional)" value={note} onChange={(x) => setNote(x.target.value)} />
    <button className="btn danger block" style={{ marginTop: 10 }} onClick={go}>Send report</button></Sheet>;
}

function Countdown({ to }) {
  const [n, setN] = useState(Date.now());
  useEffect(() => { const h = setInterval(() => setN(Date.now()), 30000); return () => clearInterval(h); }, []);
  const ms = new Date(to).getTime() - n; if (ms <= 0) return <b>expired</b>;
  const h = Math.floor(ms / 3600e3), m = Math.floor((ms % 3600e3) / 60e3);
  return <b>{h > 0 ? `${h}h ${m}m` : `${m} min`}</b>;
}

const dismissedKey = 'chalo_explain_x';

export default function EventDetail() {
  const { slug } = useParams();
  const { user, requireLogin, showToast, refreshNotifs } = useApp();
  const [e, setE] = useState(null);
  const [err, setErr] = useState('');
  const [pay, setPay] = useState(null);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState('');
  const [yay, setYay] = useState(false);
  const [rated, setRated] = useState(false);
  const [explainX, setExplainX] = useState(() => { try { return localStorage.getItem(dismissedKey) === '1'; } catch { return false; } });
  const load = useCallback(() => get('/events/' + slug).then((d) => { const ev = d.event || d; setE(ev); setTitle(ev.title, ev.description); }).catch((x) => setErr(x.message)), [slug, user?.id]);
  useEffect(() => { load(); }, [load]);
  if (err) return <div className="page notabs"><Link to="/" className="back" aria-label="Back"><I.back /></Link><div className="banner bad">{err}</div></div>;
  if (!e) return <div className="page notabs"><Skeleton n={2} h={260} /></div>;

  const reg = e.myRegistration; const st = reg?.state;
  const status = e.status;
  const p = e.progress || { sure: 0, maybe: 0, min: e.min_seats, max: e.max_seats };
  const dep = depositPaise(e);
  const need = Math.max(0, (p.min || 0) - (p.sure || 0));
  const windowOpen = status === 'published' && !!p.confirm_window_open;
  const deadline = p.decision_deadline;
  const extended = status === 'published' && (e.extensions_used > 0 || p.deadline_extended);
  const roomId = e.room_id;
  const women = e.gender_rule === 'women_only';
  const blockedWomen = women && user && user.gender && user.gender !== 'female';
  const full = status === 'full' || (p.max && p.sure >= p.max && status !== 'confirmed') || (status === 'confirmed' && p.spots_left === 0);
  const joinable = ['published', 'confirmed'].includes(status) && !full;
  const over = ['completed', 'cancelled'].includes(status);
  const checkedIn = !!reg?.checked_in_at || st === 'attended';
  const ratingOpen = !rated && (e.rating_open ?? reg?.rating_open ?? (status === 'completed' && st === 'attended'));
  const claimLive = st === 'waitlist' && reg?.claim_expires_at && new Date(reg.claim_expires_at) > new Date();

  const act = async (fn) => {
    if (!(await requireLogin())) return;
    setBusy(true);
    try {
      const d = await fn(); const o = d?.paymentOrder || d?.payment_order;
      if (o) setPay(o);
      else if (d?.registration?.state === 'sure') { setYay(true); }
      else if (d?.waitlisted || d?.registration?.state === 'waitlist') { await load(); const pos = (await get('/events/' + slug)).myRegistration?.waitlist_position; showToast(pos ? `Waitlist mein ho. You're #${pos}.` : 'You are on the waitlist.'); }
      else showToast(d?.registration?.state === 'pending_approval' ? 'Request sent to host.' : 'Saved.');
      refreshNotifs(); await load();
    } catch (x) { showToast(x.message, true); }
    setBusy(false);
  };
  const maybe = () => act(() => post(`/events/${e.id}/interest`, { state: 'maybe' }));
  const sure = () => act(() => (st === 'maybe' || st === 'waitlist' ? post(`/events/${e.id}/confirm`) : post(`/events/${e.id}/interest`, { state: 'sure' })));
  const joinWaitlist = () => act(async () => { if (!st) await post(`/events/${e.id}/interest`, { state: 'maybe' }); return post(`/events/${e.id}/confirm`); });
  const cancel = async () => { if (!confirm('Cancel your spot?')) return; setBusy(true); try { const d = await post(`/events/${e.id}/cancel`); showToast(d.message || 'Cancelled.'); await load(); } catch (x) { showToast(x.message, true); } setBusy(false); };
  const afterPay = async () => { setPay(null); setYay(true); refreshNotifs(); await load(); };
  const dismissExplain = () => { setExplainX(true); try { localStorage.setItem(dismissedKey, '1'); } catch {} };
  const sureLabel = dep ? `I'm sure · pay ${rupees(dep)}` : "I'm sure";
  const planShare = `https://wa.me/?text=${encodeURIComponent(`I'm going to "${e.title}" on ${fmtWhen(e.starts_at)}${e.meeting_point ? ' at ' + e.meeting_point : ''}. Chalo link: ${location.origin}/e/${e.slug || e.id}`)}`;
  const moneyLine = dep > 0 ? `${price(e)} at venue · ${rupees(dep)} deposit now, back on check-in` : e.price_paise > 0 ? `${price(e)} · pay at venue` : 'Free plan';

  // sticker: one tilted per screen
  const chaiOnUs = /chai|tea|coffee/i.test([].concat(e.inclusions || []).join(' '));
  const sticker = status === 'cancelled' ? 'Cancelled' : women ? 'Women only' : status === 'full' || full ? 'Full' : (status === 'published' && need === 1) ? 'Bas 1 aur chahiye' : status === 'confirmed' && chaiOnUs ? 'Chai on us' : status === 'confirmed' ? 'Plan pakka' : dep > 0 ? 'Deposit' : chaiOnUs ? 'Chai on us' : null;

  // status banner
  let banner = null;
  if (status === 'cancelled') banner = ['bad', <><b>Sorry, yeh plan cancel ho gaya.</b> Pura paisa wapas.{e.cancel_reason ? <> Reason: {e.cancel_reason}</> : null}</>];
  else if (status === 'completed') banner = ['info', 'Yeh plan ho chuka hai.'];
  else if (status === 'running') banner = ['info', 'Plan chal raha hai.'];
  else if (status === 'confirmed') banner = ['ok', <><b>Plan pakka hai!</b> {p.spots_left != null ? `${p.spots_left} seats left.` : ''}</>];
  else if (full) banner = ['info', 'Plan full hai. Join the waitlist to get a seat if someone drops out.'];
  else if (windowOpen && st !== 'sure') banner = ['ok', <><b>Plan ban sakta hai!</b> Confirm karne ka time hai{deadline ? ` (till ${fmtWhen(deadline)})` : ''}.</>];
  const extBanner = extended ? <div className="banner info" style={{ marginTop: 8 }}><b>Host ne time badha diya.</b>{deadline ? ` Naya deadline: ${fmtWhen(deadline)}.` : ''}</div> : null;

  let cta; let info = null;
  if (status === 'cancelled') cta = <Link className="btn primary cta-wide" to="/">Dusre plans dekho</Link>;
  else if (status === 'completed' || st === 'attended' && over) {
    cta = st === 'attended' ? <>{ratingOpen && <button className="btn primary cta-wide" onClick={() => setSheet('rate')}>Rate this plan</button>}<button className="btn cta-wide" onClick={() => setSheet('meet')}>Meet again?</button></> : <Link className="btn cta-wide" to="/">This plan is over. Find another</Link>;
  } else if (e.is_host) cta = <Link className="btn primary cta-wide" to={`/host/roster/${e.id}`}>Manage this plan</Link>;
  else if (st === 'sure') {
    info = checkedIn ? 'Checked in. Enjoy the plan!' : 'Pakka! Aap in ho.';
    cta = <>{roomId && <Link className="btn teal cta-wide" to={`/chat/${roomId}`}>Open chat</Link>}{!checkedIn && <button className="btn" disabled={busy} onClick={cancel}>Cancel spot</button>}</>;
  } else if (st === 'waitlist') {
    info = claimLive ? null : `You're #${reg.waitlist_position || '?'} on the waitlist. We tell you if a seat opens.`;
    cta = <>{claimLive ? <button className="btn primary cta-wide" disabled={busy} onClick={sure}>Claim my seat{dep ? ` · pay ${rupees(dep)}` : ''}</button> : null}<button className="btn" onClick={cancel}>Leave waitlist</button></>;
  } else if (st === 'pending_approval') { info = 'Request sent. Host will review it.'; cta = <button className="btn cta-wide" onClick={cancel}>Withdraw request</button>; }
  else if (blockedWomen) { info = 'This plan is for women only.'; cta = <Link className="btn cta-wide" to="/">Dusre plans dekho</Link>; }
  else if (status === 'running' || (!joinable && !full)) { info = 'Joining is closed for this plan.'; cta = <Link className="btn cta-wide" to="/">Dusre plans dekho</Link>; }
  else if (full) { info = `Full. ${moneyLine}`; cta = <button className="btn primary cta-wide" disabled={busy} onClick={joinWaitlist}>Join waitlist</button>; }
  else if (st === 'maybe') { info = moneyLine; cta = <><button className="btn" disabled={busy} onClick={cancel}>Not now</button><button className="btn primary cta-wide" disabled={busy} onClick={sure}>{sureLabel}</button></>; }
  else if (e.join_mode === 'approval') { info = moneyLine; cta = <button className="btn primary cta-wide" disabled={busy} onClick={sure}>Request to join</button>; }
  else { info = moneyLine; cta = <><button className="btn" disabled={busy} onClick={maybe}>Maybe</button><button className="btn primary cta-wide" disabled={busy} onClick={sure}>{sureLabel}</button></>; }

  const showExplain = !st && !explainX && joinable && !blockedWomen && !e.is_host && e.join_mode !== 'approval';
  const doShareCard = async () => { const r = await shareCard(e, location.origin + '/e/' + (e.slug || e.id)); if (r === 'link') window.open(share(e), '_blank', 'noreferrer'); };

  return (
    <>
      <Cover event={e} big>
        <Link to="/" className="back" style={{ position: 'absolute', left: 6, top: 6, background: 'var(--paper)', borderRadius: '50%', border: '2px solid var(--ink)', color: 'var(--ink)', margin: 0, zIndex: 3 }} aria-label="Back"><I.back /></Link>
        {sticker && <span className="sticker" style={{ position: 'absolute', right: 10, bottom: 10 }}>{sticker}</span>}
      </Cover>
      <main className="page notabs has-cta" style={{ paddingTop: 12 }}>
        <div className="stack">
          <div>
            <h1>{e.title}</h1>
            <div className="small" style={{ margin: '2px 0 0' }}><b>{fmtWhen(e.starts_at)}</b> · {e.venue_name || e.area}, {e.area}</div>
            <div className="row wrap" style={{ margin: '6px 0 0', gap: 6 }}><Pills e={e} skipWomen />{women && <span className="tag women">Women only</span>}{(e.vibe_tags || []).filter((v) => v !== 'women-only').slice(0, 3).map((v) => <span className="tag" key={v}>{v}</span>)}{e.age_min >= 18 && <span className="tag">{e.age_min}+</span>}</div>
          </div>
          <div className="card pad">
            <Progress p={p} hero />
            {status === 'published' && need > 0 && <p className="small" style={{ margin: '4px 0 0' }}>{p.sure} aa gaye, {need} aur chahiye. <a className="lnk" href={share(e)} target="_blank" rel="noreferrer">Dost ko bulao?</a></p>}
            {status === 'published' && need > 0 && deadline && !windowOpen && <p className="small muted" style={{ margin: '2px 0 0' }}>Need {need} more by {fmtWhen(deadline)}, else full refund.</p>}
            {banner && <div className={'banner ' + banner[0]} style={{ marginTop: 8 }}>{banner[1]}</div>}
            {extBanner}
            {claimLive && <div className="banner warn" style={{ marginTop: 8 }}><b>Seat khali hui!</b> Confirm karo within <Countdown to={reg.claim_expires_at} />, warna agle ko mil jaayegi.</div>}
          </div>
          {showExplain && <div className="banner info small dismissable"><b>Maybe vs Sure.</b> Maybe = just interested, no payment. Sure = you're in and counted toward the minimum.<button className="x" onClick={dismissExplain} aria-label="Dismiss"><I.x size={18} /></button></div>}
          <div className="facts">
            <div className="fact"><b>When</b>{fmtFull(e.starts_at)}</div>
            <div className="fact"><b>Where</b>{e.venue_name || e.area}<br />{e.area}</div>
            <div className="fact"><b>Price (all-in)</b>{price(e)}{dep > 0 && <div className="tiny muted">pay at venue, plus {rupees(dep)} refundable deposit online</div>}</div>
            <div className="fact"><b>Group size</b>{p.min}{p.max ? `–${p.max}` : '+'} people</div>
            {e.difficulty && <div className="fact"><b>Difficulty</b>{e.difficulty}</div>}
            {deadline && !over && <div className="fact"><b>Decide by</b>{fmtWhen(deadline)}</div>}
          </div>
          <div className="fact"><b>Meeting point</b>{e.meeting_point && !e.meeting_point_locked ? <>{e.meeting_point} {e.maps_link && <a className="lnk" href={e.maps_link} target="_blank" rel="noreferrer">Open in Maps</a>}</> : <span className="muted">Exact spot is shared with confirmed (sure) members. Area: {e.area}.</span>}</div>
          {e.sessions?.length > 1 && <section><h2>Sessions</h2><div className="stack-s">{e.sessions.map((s, i) => <div key={i} className="fact"><b>{s.label || `Session ${i + 1}`}</b>{fmtFull(s.starts_at)}</div>)}</div></section>}
          {e.description && <section><h2>About</h2><p style={{ whiteSpace: 'pre-line' }}>{e.description}</p></section>}
          {e.itinerary?.length > 0 && <section><h2>Plan for the day</h2><div className="tl">{e.itinerary.map((s, i) => <div key={i}><b>{s.time}</b> <span>{s.text}</span></div>)}</div></section>}
          {([].concat(e.inclusions || [], e.exclusions || [], e.what_to_bring || [], e.rain_plan || []).length > 0) && <section className="stack-s"><h2>Good to know</h2>
            {e.inclusions?.length > 0 && <p className="small"><b>Included:</b> {[].concat(e.inclusions).join(', ')}</p>}
            {e.exclusions?.length > 0 && <p className="small"><b>Not included:</b> {[].concat(e.exclusions).join(', ')}</p>}
            {e.what_to_bring?.length > 0 && <p className="small"><b>Bring:</b> {[].concat(e.what_to_bring).join(', ')}</p>}
            {e.rain_plan && <p className="small"><b>If it rains:</b> {e.rain_plan}</p>}</section>}
          <section><h2>Who's going</h2>
            <GenderBar split={e.gender_split} roster={e.roster} />
            <div style={{ marginTop: 10 }}>{e.roster?.length ? <Avatars roster={e.roster} /> : status === 'cancelled' ? null : over ? <p className="muted small">No public roster for this plan.</p> : <p className="muted small">Be the first one in.</p>}</div>
            {e.roster?.length > 0 && <p className="tiny muted">First names only. Faded = maybe. No DMs between members.</p>}</section>
          {e.host_summary && <Link to={`/h/${e.host_summary.handle}`} className="listitem"><div className="ic" style={{ background: 'var(--haldi)', color: '#1F1A17', fontFamily: 'var(--fd)', fontWeight: 800 }}>{(e.host_summary.display_name || '?')[0]}</div><div className="grow"><b>{e.host_summary.display_name}</b> {e.host_summary.verified && <span className="tag ok"><I.tick size={12} />Verified</span>}<div className="small muted">Host{e.host_summary.tier ? ` · ${tierName(e.host_summary.tier)}` : ''}{e.host_summary.events_hosted != null ? ` · ${e.host_summary.events_hosted} plans hosted` : ''}{e.host_summary.avg_rating ? ` · ★ ${e.host_summary.avg_rating}` : ''}</div></div><I.back style={{ transform: 'rotate(180deg)' }} /></Link>}
          {reg?.qr_token && st === 'sure' && !checkedIn && !over && <div className="card pad" style={{ textAlign: 'center' }}><h3>Your check-in pass</h3><div style={{ margin: '8px 0' }}><QrCode text={reg.qr_token} /></div><div className="small muted">Show this to the host at the meeting point. Code: <code>{reg.qr_token}</code></div></div>}
          {checkedIn && st !== 'attended' && <div className="banner ok">Checked in{reg?.deposit_refunded_paise ? `. ${rupees(reg.deposit_refunded_paise)} deposit wapas.` : '.'}</div>}
          {!over && <div className="banner"><b>Refunds</b><ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{(e.refund_summary || [refundLine(e)]).map((l, i) => <li key={i}>{l}</li>)}</ul>{reg?.cancel_preview && (reg.cancel_preview.refund_paise > 0 || dep > 0) && <p className="small" style={{ margin: '6px 0 0' }}><b>If you cancel now: {rupees(reg.cancel_preview.refund_paise)} back.</b></p>}</div>}
          {!over && <div className="row wrap" style={{ gap: 8 }}>
            <button className="btn sm" onClick={doShareCard}><I.share size={18} />WhatsApp</button>
            {joinable && <a className="btn sm" href={share({ ...e, title: e.title + ' (bring a friend!)' })} target="_blank" rel="noreferrer">Bring a friend</a>}
            {st === 'sure' && <a className="btn sm" href={planShare} target="_blank" rel="noreferrer">Share my plan</a>}
          </div>}
          <div className="row wrap between" style={{ gap: 8 }}>
            <button className="chip" onClick={() => setSheet('report')}><I.flag size={16} />Report this plan</button>
            <a className="sos" href="tel:112" aria-label="Emergency: call 112">SOS · 112</a>
          </div>
          <p className="tiny muted" style={{ margin: 0 }}>Group activities only. No dating, no DMs from strangers.</p>
        </div>
      </main>
      <div className="cta solo"><div className="info small">{info}</div>{(cta) && <div className="crow">{cta}</div>}</div>
      {pay && <PaySheet order={pay} onClose={() => setPay(null)} onDone={afterPay} />}
      {sheet === 'rate' && <RateSheet e={e} onClose={() => setSheet('')} onDone={() => setRated(true)} />}
      {sheet === 'meet' && <MeetAgainSheet e={e} onClose={() => setSheet('')} />}
      {sheet === 'report' && <ReportSheet type="event" id={e.id} onClose={() => setSheet('')} />}
      {yay && <PakkaOverlay onDone={() => setYay(false)} />}
    </>
  );
}


function PakkaOverlay({ onDone }) {
  const [fill, setFill] = useState(0);
  useEffect(() => { const a = setTimeout(() => setFill(1), 60); const b = setTimeout(onDone, 2200); return () => { clearTimeout(a); clearTimeout(b); }; }, []);
  return (
    <>
      <Confetti />
      <div className="scrim" style={{ background: 'rgba(31,26,23,.35)' }} onClick={onDone} />
      <div className="card pad pakka" role="status" style={{ position: 'fixed', left: '50%', top: '38%', transform: 'translate(-50%,-50%)', zIndex: 96, padding: '16px 22px' }}>
        <Chai fill={fill} /><div><div style={{ fontFamily: 'var(--fd)', fontSize: 30, fontWeight: 800, lineHeight: 1 }}>Pakka!</div><div className="small">Aap in ho.</div></div>
      </div>
    </>
  );
}
