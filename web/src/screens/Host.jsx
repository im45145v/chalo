import { useEffect, useState, useCallback, useRef } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useApp } from '../ctx.jsx';
import { get, post, del, arr, download } from '../api.js';
import { I } from '../icons.jsx';
import { Skeleton, Empty, Sheet, Progress, Reliability } from '../components.jsx';
import { HostCards, SeriesConfirm, RunAgainSheet, SaveTemplateSheet, TemplatesSheet, SameAgainSheet } from '../r5/HostTools.jsx';
import { FollowPrefs } from '../r5/Small.jsx';
import { progOf, seatsOf, fmtWhen, rupees, setTitle, initial, localInputToIso, isoToLocalInput, tierName, uniqueNames, plural, avColor, statusLabel } from '../util.js';

const Back = ({ to = '/host' }) => { const { t } = useApp(); return <Link to={to} className="back" aria-label={t('back')}><I.back /></Link>; };

export function HostDash() {
  const { user, requireLogin, t, showToast, loc, refreshMe } = useApp();
  const [menu, setMenu] = useState(null); const [sheet, setSheet] = useState(null); const [items, setItems] = useState(null); const [noHost, setNoHost] = useState(false); const [h, setH] = useState({ display_name: '', handle: '', bio: '' });
  const sorted = (l) => [...l].sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));
  const load = () => get('/host/events').then((d) => { setNoHost(false); setItems(sorted(arr(d, 'events'))); }).catch((e) => { if (e.status === 403 || e.status === 404 || /host/i.test(e.message)) setNoHost(true); setItems([]); });
  useEffect(() => { setTitle(t('host_dash')); if (!user) return; if (user.is_host === false) { setNoHost(true); setItems([]); } else load(); }, [user?.id, user?.is_host, t]);
  const mkHost = async () => { try { await post('/host/profile', { ...h, city_id: loc.city }); showToast(t('host_created')); await refreshMe(); load(); } catch (e) { showToast(e.message, true); } };
  const act = async (id, a, body) => { try { await post(`/host/events/${id}/${a}`, body); load(); showToast(a === 'cancel' ? t('plan_cancelled_toast') : t('done')); } catch (e) { showToast(e.code === 'TOO_EARLY' ? t('too_early') : e.message, true); } };
  const approveAll = async (e) => { try { const r = await post(`/host/events/${e.id}/approve-all`); load(); if (r.skipped?.length) setSheet({ kind: 'skipped', e, r }); else showToast(t('approved_n', { n: r.approved?.length || 0 })); } catch (x) { showToast(x.message, true); } };
  const remove = async (e) => { if (!confirm(t('delete_q'))) return; try { await del(`/host/events/${e.id}`); showToast(t('deleted')); load(); } catch (x) { showToast(x.message, true); } };
  if (!user) return <div className="page"><Empty text={t('login_host')}><button className="btn primary" onClick={requireLogin}>{t('log_in')}</button></Empty></div>;
  return (
    <>
      <header className="topbar"><Back to="/me" /><h1>{t('host_dash')}</h1>{!noHost && user?.is_host !== false && <Link to="/host/metrics" className="chip">{t('metrics')}</Link>}</header>
      <main className="page stack">
        {noHost ? <div className="card pad stack-s"><h2>{t('become_host')}</h2><p className="small muted">{t('become_host_note')}</p>{[['display_name', t('host_name')], ['handle', t('host_handle')], ['bio', t('short_bio')]].map(([k, l]) => <div className="field" key={k}><label className="f" htmlFor={'h_' + k}>{l}</label><input id={'h_' + k} value={h[k]} onChange={(e) => setH({ ...h, [k]: k === 'handle' ? e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') : e.target.value })} /></div>)}<button className="btn primary block" disabled={!h.display_name || h.handle.length < 3} onClick={mkHost}>{t('create_host')}</button></div> : <>
        <Link to="/host/new" className="btn primary block"><I.plus size={20} />{t('create_plan')}</Link>
        <button className="btn block" onClick={() => setSheet({ kind: 'templates' })}>{t('tpl_start')}</button>
        {items === null ? <Skeleton cards n={2} /> : items.length === 0 ? <Empty text={t('empty_host')} /> :
          items.map((e) => (
            <div key={e.id} className="card" style={{ overflow: 'visible' }}><div className="cbody stack-s">
              <div className="row between"><h3>{e.title}</h3><span className="tag">{statusLabel(e, t)}</span></div>
              <div className="small muted">{fmtWhen(e.starts_at)} · {e.area}</div>
              <Progress p={progOf(e)} />
              <div className="small">{[e.sure != null && t('n_sure', { n: e.sure }), e.maybe != null && t('n_maybe', { n: e.maybe }), e.waitlist > 0 && t('n_waitlist', { n: e.waitlist })].filter(Boolean).join(' · ')}</div>
              <SeriesConfirm e={e} onDone={load} />
              {e.pending_approvals > 0 && <div className="banner warn row between wrap" role="status"><b>{t('n_need_approval', { n: e.pending_approvals })}</b><button className="btn sm primary" onClick={() => approveAll(e)}>{t('approve_all')}</button></div>}
              <div className="row" style={{ position: 'relative' }}>
                <Link className="btn primary sm grow" to={`/host/roster/${e.id}`}><I.people size={18} />{t('roster')}{e.pending_approvals > 0 && <span className="tag bad" style={{ marginLeft: 4 }}>{e.pending_approvals}</span>}</Link>
                {e.status === 'draft' && <button className="btn sm" onClick={() => act(e.id, 'publish')}>{t('publish')}</button>}
                <button className="btn sm" aria-haspopup="menu" aria-expanded={menu === e.id} aria-label={t('more_actions')} onClick={() => setMenu(menu === e.id ? null : e.id)}><I.more /></button>
                {menu === e.id && <div className="card menu" role="menu">
                  <Link role="menuitem" className="mi" to={`/e/${e.slug || e.id}`}>{t('view_plan')}</Link>
                  {!['completed', 'cancelled'].includes(e.status) && <Link role="menuitem" className="mi" to={`/host/edit/${e.id}`}>{t('edit_plan')}</Link>}
                  {e.status !== 'draft' && <Link role="menuitem" className="mi" to={`/host/payouts/${e.id}`}>{t('payouts')}</Link>}
                  {['confirmed', 'running'].includes(e.status) && <button role="menuitem" onClick={() => { setMenu(null); act(e.id, 'complete'); }}>{t('mark_complete')}</button>}
                  {['published', 'confirmed', 'full'].includes(e.status) && <button role="menuitem" onClick={() => { setMenu(null); setSheet({ kind: 'postpone', e }); }}>{t('postpone')}</button>}
                  <button role="menuitem" onClick={() => { setMenu(null); act(e.id, 'clone'); }}>{t('clone')}</button>
                  {e.status === 'completed' && <button role="menuitem" onClick={() => { setMenu(null); setSheet({ kind: 'again', e }); }}>{t('ra_h')}</button>}
                  {['completed', 'confirmed', 'published'].includes(e.status) && <button role="menuitem" onClick={() => { setMenu(null); setSheet({ kind: 'same', e }); }}>{t('sa_h')}</button>}
                  {e.status !== 'draft' && <button role="menuitem" onClick={() => { setMenu(null); setSheet({ kind: 'tpl', e }); }}>{t('tpl_save')}</button>}
                  {['draft', 'cancelled'].includes(e.status) && <button role="menuitem" style={{ color: 'var(--error-text)' }} onClick={() => { setMenu(null); remove(e); }}>{t('delete')}</button>}
                  {!['completed', 'cancelled', 'draft'].includes(e.status) && <button role="menuitem" style={{ color: 'var(--error-text)' }} onClick={() => { setMenu(null); setSheet({ kind: 'cancel', e }); }}>{t('cancel_plan_dots')}</button>}
                </div>}
              </div>
              </div></div>))}<HostCards rk={(items || []).map((e) => e.id + e.status).join()} /></>}
      </main>
      {sheet?.kind === 'cancel' && <Sheet title={t('cancel_plan_q')} onClose={() => setSheet(null)}><p>{t('cancel_plan_note')}</p><p className="small muted">{sheet.e.title}</p><div className="stack-s"><button className="btn danger block" onClick={() => { const id = sheet.e.id; setSheet(null); act(id, 'cancel'); }}>{t('yes_cancel_plan')}</button><button className="btn block" onClick={() => setSheet(null)}>{t('keep_plan')}</button></div></Sheet>}
      {sheet?.kind === 'postpone' && <PostponeSheet e={sheet.e} onClose={() => setSheet(null)} onGo={(iso) => { const id = sheet.e.id; setSheet(null); act(id, 'postpone', { starts_at: iso }); }} />}
      {sheet?.kind === 'again' && <RunAgainSheet e={sheet.e} onClose={() => setSheet(null)} onDone={load} />}
      {sheet?.kind === 'same' && <SameAgainSheet e={sheet.e} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'tpl' && <SaveTemplateSheet e={sheet.e} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'templates' && <TemplatesSheet onClose={() => setSheet(null)} />}
      {sheet?.kind === 'skipped' && <SkippedSheet r={sheet.r} onClose={() => setSheet(null)} />}
    </>
  );
}

function SkippedSheet({ r, onClose }) {
  const { t } = useApp();
  return <Sheet title={t('approve_result')} onClose={onClose}>
    <div className="banner ok"><b>{t('approved_n', { n: r.approved?.length || 0 })}</b></div>
    <h3 style={{ margin: '12px 0 6px' }}>{t('skipped_n', { n: r.skipped.length })}</h3>
    <div className="stack-s">{r.skipped.map((s) => <div key={s.registration_id} className="listrow"><b>{s.first_name}</b><div className="small muted">{s.reason || s.code}</div></div>)}</div>
    <p className="tiny muted">{t('skipped_note')}</p><button className="btn block" style={{ marginTop: 10 }} onClick={onClose}>{t('ok')}</button></Sheet>;
}

function PostponeSheet({ e, onClose, onGo }) {
  const { t } = useApp();
  const [v, setV] = useState(isoToLocalInput(e.starts_at));
  return <Sheet title={t('postpone_title')} onClose={onClose}><p className="small muted">{t('postpone_note')}</p><div className="field"><label className="f" htmlFor="pp">{t('new_start')}</label><input id="pp" type="datetime-local" value={v} onChange={(x) => setV(x.target.value)} /></div><button className="btn primary block" onClick={() => onGo(localInputToIso(v))}>{t('postpone')}</button></Sheet>;
}

function Spark({ pts, label }) {
  const W = 300, H = 70, P = 8;
  const max = Math.max(1, ...pts.map((p) => p.v));
  const xy = pts.map((p, i) => [P + (i * (W - 2 * P)) / Math.max(1, pts.length - 1), H - P - (p.v / max) * (H - 2 * P)]);
  return <svg viewBox={`0 0 ${W} ${H}`} className="spark" role="img" aria-label={label}><path d={xy.map(([x, y], i) => (i ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1)).join(' ')} fill="none" stroke="var(--teal)" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />{xy.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={i === xy.length - 1 ? 4.5 : 3} fill={i === xy.length - 1 ? 'var(--orange)' : 'var(--paper)'} stroke="var(--ink)" strokeWidth="2" />)}</svg>;
}

export function HostMetrics() {
  const { t } = useApp();
  const [m, setM] = useState(null); const [err, setErr] = useState('');
  useEffect(() => { setTitle(t('your_metrics')); get('/host/metrics').then(setM).catch((e) => setErr(e.message)); }, [t]);
  const pct = (v) => (v == null ? '–' : `${Math.round(v <= 1 ? v * 100 : v)}%`);
  const rev = m?.revenue || {}; const weeks = m?.trend_by_week || []; const per = m?.per_event || [];
  const pts = weeks.map((w) => ({ v: w.attended || 0, w }));
  return (
    <>
      <header className="topbar"><Back /><h1>{t('your_metrics')}</h1></header>
      <main className="page stack">
        {err ? <div className="banner bad" role="alert">{err}</div> : !m ? <Skeleton n={2} h={120} /> : <>
          <div className="grid3"><div className="stat"><b>{pct(m.fill_rate)}</b><span className="tiny">{t('fill_rate')}</span></div><div className="stat"><b>{pct(m.show_up_rate)}</b><span className="tiny">{t('show_up')}</span></div><div className="stat"><b>{pct(m.repeat_attendee_rate ?? m.repeat_rate)}</b><span className="tiny">{t('repeat')}</span></div></div>
          <section className="card pad stack-s"><h2>{t('deposits')}</h2>
            <div className="grid2"><div className="stat"><b>{rupees(rev.deposits_collected_paise)}</b><span className="tiny">{t('collected')}</span></div><div className="stat"><b>{rupees(rev.refunded_paise)}</b><span className="tiny">{t('refunded')}</span></div><div className="stat"><b>{rupees(rev.forfeited_paise)}</b><span className="tiny">{t('forfeited')}</span></div><div className="stat"><b>{rupees(rev.held_paise)}</b><span className="tiny">{t('held')}</span></div></div>
            <div className="small">{t('net_you_keep')}: <b>{rupees(rev.net_paise)}</b> <span className="muted">({t('forfeited_only')})</span></div></section>
          <section className="card pad stack-s"><h2>{t('weekly_trend')}</h2>
            {pts.length === 0 ? <p className="small muted">{t('no_trend')}</p> : <><Spark pts={pts} label={t('trend_aria', { n: pts.length, last: pts[pts.length - 1].v })} />
              <div className="row between tiny muted"><span>{fmtWhen(weeks[0].week_start).split(',').slice(0, 2).join(',')}</span><span>{t('attended_per_week')}</span><span>{fmtWhen(weeks[weeks.length - 1].week_start).split(',').slice(0, 2).join(',')}</span></div>
              <details><summary className="small lnk">{t('show_table')}</summary><table className="tbl"><thead><tr><th>{t('week_of')}</th><th>{t('plans')}</th><th>{t('attended')}</th></tr></thead><tbody>{weeks.map((w) => <tr key={w.week_start}><td>{fmtWhen(w.week_start).split(',').slice(0, 2).join(',')}</td><td>{w.events}</td><td>{w.attended}</td></tr>)}</tbody></table></details></>}</section>
          <section className="stack-s"><h2>{t('per_plan')}</h2>
            {per.length === 0 ? <p className="small muted">{t('no_plans_yet')}</p> : per.map((p) => <div key={p.event_id} className="card pad stack-s"><div className="row between"><b>{p.title}</b><span className="tag">{p.status}</span></div><div className="tiny muted">{fmtWhen(p.starts_at)}</div>
              <Bar label={t('fill')} v={p.fill_pct} note={`${p.sure}/${p.max_seats}`} /><Bar label={t('show_up')} v={p.show_up_pct} note={`${p.attended}/${p.sure}`} /></div>)}</section>
          <p className="small muted">{t('metrics_note')}</p></>}
      </main>
    </>
  );
}
const Bar = ({ label, v, note }) => <div><div className="row between tiny"><span>{label}</span><b>{v == null ? '–' : Math.round(v) + '%'}{note ? <span className="muted"> · {note}</span> : null}</b></div><div className="hbar" role="img" aria-label={`${label} ${v == null ? 'n/a' : Math.round(v) + '%'}`}><i style={{ width: `${Math.min(100, v || 0)}%` }} /></div></div>;

export function HostPayouts() {
  const { id } = useParams(); const { t, showToast } = useApp();
  const [d, setD] = useState(null); const [err, setErr] = useState('');
  useEffect(() => { setTitle(t('payouts')); get(`/host/events/${id}/payouts-summary`).then(setD).catch((e) => setErr(e.message)); }, [id, t]);
  const csv = async () => { try { await download(`/host/events/${id}/payouts-summary?format=csv`, `chalo-payouts-${id.slice(0, 8)}.csv`); } catch (e) { showToast(e.message, true); } };
  return <>
    <header className="topbar"><Back /><h1>{t('payouts')}</h1></header>
    <main className="page stack">
      {err ? <div className="banner bad" role="alert">{err}</div> : !d ? <Skeleton n={2} h={100} /> : <>
        <div className="banner warn small"><b>{t('mock_payment')}</b> · {t('payouts_mock')}</div>
        <div className="grid2"><div className="stat"><b>{rupees(d.collected_paise)}</b><span className="tiny">{t('collected')}</span></div><div className="stat"><b>{rupees(d.refunded_paise)}</b><span className="tiny">{t('refunded')}</span></div><div className="stat"><b>{rupees(d.forfeited_paise)}</b><span className="tiny">{t('forfeited')}</span></div><div className="stat"><b>{rupees(d.held_paise)}</b><span className="tiny">{t('held')}</span></div></div>
        <div className="card pad"><div className="row between"><b>{t('net_you_keep')}</b><b style={{ fontFamily: 'var(--fd)', fontSize: 22 }}>{rupees(d.net_paise)}</b></div><div className="tiny muted">{t('platform_fee_zero')}</div></div>
        <button className="btn block" onClick={csv}><I.download size={18} />{t('download_csv')}</button>
        <div className="tblwrap"><table className="tbl stackrows"><caption className="sr">{t('payout_lines')}</caption><thead><tr><th scope="col">{t('name')}</th><th scope="col">{t('state')}</th><th scope="col">{t('collected')}</th><th scope="col">{t('refunded')}</th><th scope="col">{t('forfeited')}</th><th scope="col">{t('held')}</th></tr></thead><tbody>{(d.lines || []).map((l) => <tr key={l.registration_id}><td data-l={t('name')}>{l.first_name}</td><td data-l={t('state')}>{l.state}</td><td data-l={t('collected')}>{rupees(l.collected_paise)}</td><td data-l={t('refunded')}>{rupees(l.refunded_paise)}</td><td data-l={t('forfeited')}>{rupees(l.forfeited_paise)}</td><td data-l={t('held')}>{rupees(l.held_paise)}</td></tr>)}{(d.lines || []).length === 0 && <tr><td colSpan="6" className="muted">{t('no_payments')}</td></tr>}</tbody></table></div></>}
    </main></>;
}

/** Camera QR scanner (BarcodeDetector + getUserMedia). Falls back to typed code. */
function ScanSheet({ onCode, onClose }) {
  const { t } = useApp();
  const vref = useRef(null); const [state, setState] = useState('start'); const [tok, setTok] = useState('');
  const supported = typeof window !== 'undefined' && 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;
  useEffect(() => {
    if (!supported) { setState('unsupported'); return; }
    let stream, timer, off = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (off) return stream.getTracks().forEach((x) => x.stop());
        const v = vref.current; v.srcObject = stream; await v.play(); setState('scanning');
        const det = new window.BarcodeDetector({ formats: ['qr_code'] });
        timer = setInterval(async () => { try { const r = await det.detect(v); if (r[0]?.rawValue) { clearInterval(timer); onCode(r[0].rawValue); } } catch {} }, 300);
      } catch (e) { setState(e?.name === 'NotAllowedError' ? 'denied' : 'error'); }
    })();
    return () => { off = true; clearInterval(timer); stream?.getTracks().forEach((x) => x.stop()); };
  }, []);
  return <Sheet title={t('scan_title')} onClose={onClose}>
    {state !== 'unsupported' && state !== 'denied' && state !== 'error' && <div className="scanbox"><video ref={vref} muted playsInline aria-label={t('camera_view')} />{state === 'start' && <div className="scan-msg">{t('starting_camera')}</div>}<div className="scan-frame" aria-hidden="true" /></div>}
    {state === 'scanning' && <p className="small muted" role="status">{t('scan_hint')}</p>}
    {state === 'unsupported' && <div className="banner warn">{t('scan_unsupported')}</div>}
    {state === 'denied' && <div className="banner warn" role="alert">{t('scan_denied')}</div>}
    {state === 'error' && <div className="banner warn" role="alert">{t('scan_error')}</div>}
    <div className="field" style={{ marginTop: 12 }}><label className="f" htmlFor="qtok">{t('type_code')}</label><input id="qtok" value={tok} onChange={(e) => setTok(e.target.value)} placeholder={t('pass_code')} autoComplete="off" /></div>
    <button className="btn primary block" disabled={!tok.trim()} onClick={() => onCode(tok.trim())}>{t('check_in')}</button>
  </Sheet>;
}

/** Co-host invites (owner only). The server answers identically whether or not the number has an account. */
function CohostPanel({ id }) {
  const { showToast, t } = useApp();
  const [inv, setInv] = useState(null); const [ph, setPh] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const load = useCallback(() => get(`/host/events/${id}/cohost-invites`).then((d) => setInv(d.invites || [])).catch((e) => setInv(e.status === 403 ? false : [])), [id]);
  useEffect(() => { load(); }, [load]);
  if (inv === false) return null;
  const send = async () => {
    setErr(''); if (!/^[6-9]\d{9}$/.test(ph)) return setErr(t('cohost_phone_len'));
    setBusy(true); try { await post(`/host/events/${id}/cohosts`, { phone: ph }); setPh(''); showToast(t('cohost_sent')); await load(); } catch (e) { setErr(e.message); } setBusy(false);
  };
  const revoke = async (iid) => { try { await del(`/host/events/${id}/cohost-invites/${iid}`); showToast(t('cohost_revoked')); load(); } catch (e) { showToast(e.message, true); } };
  return <section className="card pad stack-s" aria-label={t('cohosts')}><h2>{t('cohosts')}</h2><p className="small muted" style={{ margin: 0 }}>{t('cohost_help')}</p>
    {inv === null ? <Skeleton n={1} h={44} /> : inv.length === 0 ? <div className="tiny muted">{t('cohost_none')}</div> : <div className="stack-s">{inv.map((i) => <div key={i.id} className="listrow row"><div className="grow"><b>{i.phone_masked}</b><div className="tiny muted">{i.status === 'pending' && i.expires_at ? t('invite_expires', { time: fmtWhen(i.expires_at) }) : ''}</div></div><span className={'tag ' + (i.status === 'accepted' ? 'ok' : i.status === 'pending' ? 'warn' : '')}>{t('cohost_status_' + i.status)}</span>{['pending', 'accepted'].includes(i.status) && <button className="btn sm" onClick={() => revoke(i.id)} aria-label={`${t('cohost_revoke')} ${i.phone_masked}`}>{t('cohost_revoke')}</button>}</div>)}</div>}
    <div className="field"><label className="f" htmlFor="chp">{t('cohost_phone')}</label><div className="row"><span className="chip" style={{ minHeight: 46 }}>+91</span><input id="chp" inputMode="numeric" maxLength={10} value={ph} aria-invalid={!!err} onChange={(e) => { setPh(e.target.value.replace(/\D/g, '')); setErr(''); }} placeholder="98450 12345" /></div>{err && <div className="err-inline" role="alert">{err}</div>}</div>
    <button className={'btn primary block' + (busy ? ' busy' : '')} disabled={busy || !ph} onClick={send}>{t('cohost_invite')}</button></section>;
}

export function HostRoster() {
  const { id } = useParams();
  const { showToast, t } = useApp();
  const [d, setD] = useState(null); const [ev, setEv] = useState(null); const [sheet, setSheet] = useState(''); const [msg, setMsg] = useState(''); const [skipped, setSkipped] = useState(null);
  const [skew, setSkew] = useState(0);
  useEffect(() => { get('/health').then((h) => h?.now && setSkew(Date.parse(h.now) - Date.now())).catch(() => {}); }, []);
  const opensAt = ev?.starts_at ? Date.parse(ev.starts_at) - 2 * 3600e3 : 0;
  const early = !!opensAt && Date.now() + skew < opensAt;
  const load = useCallback(() => { get(`/host/events/${id}/roster`).then(setD).catch((e) => showToast(e.message, true)); get('/events/' + id).then(setEv).catch(() => {}); }, [id]);
  useEffect(() => { load(); }, [load]);
  const act = async (path, body, ok) => { try { await post(path, body); if (ok) showToast(ok); load(); } catch (e) { showToast(e.message, true); } };
  const checkIn = async (body) => { try { const r = await post(`/host/events/${id}/checkin`, body); const dd = r.deposit_refunded_paise ?? r.refunded_paise ?? 0; showToast((r.name ? r.name + ': ' : '') + (r.already ? t('already_in') : dd > 0 ? t('checked_in_refund', { amt: rupees(dd) }) : t('checked_in_nodep'))); load(); } catch (e) { showToast(e.message, true); } };
  const announce = async () => { if (!msg.trim()) return; try { const r = await post(`/host/events/${id}/announce`, { body: msg }); setSheet(''); setMsg(''); showToast(r.delivered_via === 'chat' ? t('posted_pinned') : t('sent_notif', { n: r.notified })); } catch (e) { showToast(e.message, true); } };
  const approveAll = async () => { try { const r = await post(`/host/events/${id}/approve-all`); load(); if (r.skipped?.length) setSkipped(r); else showToast(t('approved_n', { n: r.approved?.length || 0 })); } catch (e) { showToast(e.message, true); } };
  const ORDER = ['sure', 'maybe', 'waitlist', 'pending_approval'];
  const groups = d ? (d.groups ? [...d.groups].sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key)) : ORDER.map((k) => ({ key: k, label: k, count: (d[k] || []).length, members: d[k] || [] }))).filter((g) => g.members?.length) : [];
  const LBL = { sure: t('grp_sure'), maybe: t('grp_maybe'), waitlist: t('grp_waitlist'), pending_approval: t('grp_pending') };
  const total = groups.reduce((a, g) => a + g.members.length, 0);
  const pending = d?.pending_approval?.length || d?.counts?.pending_approval || 0;
  const row = (g, r, name) => (
    <div key={r.registration_id} className="listitem"><div className="ic" style={{ background: (r.avatar?.color || avColor(r.first_name)), borderRadius: '50%' }} aria-hidden="true">{r.avatar?.emoji || initial(r.first_name)}</div><div className="grow"><b>{name}</b> {r.verified && <span className="tag ok"><I.tick size={11} />{t('verified')}</span>}<div className="tiny muted">{r.attendee_reliability && <span className={'tag rel-' + r.attendee_reliability} style={{ marginRight: 4 }} title={t('rel_host_only')}>{t('rel_att_' + r.attendee_reliability)}</span>}{r.gender}{r.seats > 1 ? ` · ${plural(r.seats, 'seat')}` : ''}{r.deposit_held_paise ? ` · ${t('deposit_held', { amt: rupees(r.deposit_held_paise) })}` : ''}{g.key === 'waitlist' && r.waitlist_position ? ` · #${r.waitlist_position}` : ''}</div></div>
      {g.key === 'pending_approval' ? <div className="row"><button className="btn sm primary" onClick={() => act(`/host/registrations/${r.registration_id}/approve`, {}, t('approved'))}>{t('approve')}</button><button className="btn sm" onClick={() => act(`/host/registrations/${r.registration_id}/reject`, {}, t('rejected'))}>{t('reject')}</button></div>
        : g.key === 'sure' ? (r.checked_in_at || r.state === 'attended' ? <span className="tag ok"><I.tick size={11} />{t('checked_in_tag')}</span> : <button className="btn sm teal lock" disabled={early} aria-disabled={early} title={early ? t('checkin_opens_at', { when: fmtWhen(new Date(opensAt).toISOString()) }) : undefined} onClick={() => checkIn({ registration_id: r.registration_id })}>{early ? t('checkin_opens_short') : t('check_in')}</button>)
        : g.key === 'maybe' ? <span className="tag warn">{t('not_paid')}</span> : null}</div>);
  return (
    <>
      <header className="topbar"><Back /><h1>{ev?.title || t('roster')}</h1><Link to={`/host/payouts/${id}`} className="chip">{t('payouts')}</Link></header>
      <main className="page stack">
        {!d ? <Skeleton n={3} h={64} /> : <>
          <div className="card pad"><Progress p={progOf({ ...(ev || {}), ...d })} showMax /><div className="tiny muted">{t('status')}: {ev?.status_label ? statusLabel(ev, t) : d.status}</div></div>
          {early && <div className="banner info small" role="status">{t('checkin_opens_at', { when: fmtWhen(new Date(opensAt).toISOString()) })}</div>}
          {d.warnings?.map((w) => <div key={w.code} className="banner warn">{w.message}</div>)}
          <div className="row wrap"><button className="btn primary sm" onClick={() => setSheet('ann')}><span aria-hidden="true">📣</span> {t('announce')}</button><button className="btn sm" onClick={() => setSheet('scan')}><I.camera size={18} />{t('scan_qr')}</button>{pending > 0 && <button className="btn sm haldi" onClick={approveAll}>{t('approve_all_n', { n: pending })}</button>}</div>
          {pending > 0 && <div className="banner warn" role="status"><b>{t('n_need_approval', { n: pending })}</b></div>}
          {(() => { const all = groups.flatMap((g) => g.members); const names = uniqueNames(all); let i = 0; return groups.map((g) => <section key={g.key}><h2>{LBL[g.key] || g.label} ({g.members.length})</h2><div className="stack-s">{g.members.map((r) => row(g, r, names[i++]))}</div></section>); })()}
          {total === 0 && <Empty text={t('no_one_yet')} />}
          {!['completed', 'cancelled'].includes(ev?.status || d.status) && <CohostPanel id={id} />}
        </>}
      </main>
      {sheet === 'ann' && <Sheet title={t('announce_group')} onClose={() => setSheet('')}><textarea value={msg} onChange={(e) => setMsg(e.target.value)} placeholder={t('announce_ph')} aria-label={t('announce_group')} /><button className="btn primary block" style={{ marginTop: 10 }} onClick={announce}>{t('post_pin')}</button></Sheet>}
      {sheet === 'scan' && <ScanSheet onClose={() => setSheet('')} onCode={(c) => { setSheet(''); checkIn({ qr_token: c }); }} />}
      {skipped && <SkippedSheet r={skipped} onClose={() => setSkipped(null)} />}
    </>
  );
}

export function HostPage() {
  const { handle } = useParams();
  const { requireLogin, showToast, t } = useApp();
  const [d, setD] = useState(null); const [err, setErr] = useState('');
  const load = () => get('/hosts/' + handle).then((x) => { setD(x); setTitle(x.host?.display_name || handle); }).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, [handle]);
  const host = d?.host || d; const events = d?.upcoming || [];
  const follow = async () => { if (!(await requireLogin())) return; try { d.following ? await del(`/hosts/${handle}/follow`) : await post(`/hosts/${handle}/follow`); load(); } catch (e) { showToast(e.message, true); } };
  if (err) return <div className="page"><Back to="/" /><div className="banner bad" role="alert">{err}</div></div>;
  if (!d) return <div className="page"><Skeleton n={2} h={120} /></div>;
  return (
    <>
      <header className="topbar"><Back to="/" /><h1>{host.display_name}</h1></header>
      <main className="page stack">
        <div className="hero"><h2 style={{ fontSize: 24 }}>{host.display_name} {host.verified && <span className="tag ok"><I.tick size={12} />{t('verified')}</span>}</h2><p className="small" style={{ margin: '6px 0' }}>{host.bio}</p><div className="small">@{host.handle}{host.tier ? ` · ${tierName(host.tier)}` : ''}{host.followers != null ? ` · ${plural(host.followers, 'follower')}` : ''}</div><div style={{ marginTop: 6 }}><Reliability r={host.reliability} verified={host.verified} block />{host.women_hosted && <span className="tag women" style={{ marginLeft: 4 }}>{t('women_hosted')}</span>}</div><button className={'btn sm ' + (d.following ? '' : 'primary')} aria-pressed={!!d.following} style={{ marginTop: 10 }} onClick={follow}>{d.following ? t('following') : t('follow_host')}</button>{d.following && <FollowPrefs handle={handle} />}</div>
        <div className="banner warn small">{host.demo ? t('demo_host') + ' ' : ''}{t('all_made_up')}</div>{host.avg_rating && <div className="small">★ {host.avg_rating} · {plural(host.rating_count, 'review')} · {plural(host.events_hosted, 'plan')} {t('hosted')}</div>}
        <h2>{t('upcoming_plans')}</h2>
        {events.length === 0 ? <Empty text={t('no_upcoming')} /> : events.map((e) => <Link key={e.id} to={`/e/${e.slug || e.id}`} className="listitem"><div className="ic" style={{ background: 'var(--haldi)' }} aria-hidden="true">{e.cover?.emoji}</div><div className="grow"><b>{e.title}</b><div className="small muted">{fmtWhen(e.starts_at)}</div></div></Link>)}
      </main>
    </>
  );
}
