import './r5.css';
import { useEffect, useState, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApp } from '../ctx.jsx';
import { get, post, del, arr } from '../api.js';
import { I } from '../icons.jsx';
import { Skeleton, Empty, Sheet, Toggle } from '../components.jsx';
import { RequestCard, ThanksSummary } from './Boards.jsx';
import { fmtWhen, setTitle, localInputToIso, isoToLocalInput, rupees, plural } from '../util.js';
import { safeGet } from './lib.js';
import { CharCount } from './Small.jsx';

/* ---------- Demand board for hosts ---------- */
export function HostDemand() {
  const { t, loc } = useApp(); const nav = useNavigate(); const { showToast } = useApp();
  const [items, setItems] = useState(null); const [sel, setSel] = useState(null); const [gone, setGone] = useState(false);
  const [unv, setUnv] = useState(false); const [gv, setGv] = useState(false);
  useEffect(() => setTitle(t('dm_title')), [t]);
  // Learn the host's tier from their own plans (any plan card carries host.tier). T0 = not verified yet.
  useEffect(() => { safeGet('/host/events').then((d) => { const h = arr(d || {}, 'events')[0]?.host; if (h && (h.tier === 'T0' || h.verified === false)) setUnv(true); }).catch(() => {}); }, []);
  const load = useCallback(() => safeGet('/host/requests', { city: loc.city }).then((d) => { if (!d) setGone(true); else setItems(arr(d, 'requests')); }).catch((e) => { showToast(e.message, true); setItems([]); }), [loc.city]);
  useEffect(() => { load(); }, [load]);
  return (
    <>
      <header className="topbar"><Link to="/host" className="back" aria-label={t('back')}><I.back /></Link><h1>{t('dm_title')}</h1></header>
      <main className="page stack">
        <p className="small muted" style={{ margin: 0 }}>{t('dm_note')}</p>
        {unv && <div className="banner warn small" role="status" style={{ display: 'block' }}><b>{t('rq_verified_only')}</b><div style={{ marginTop: 6 }}><button className="btn sm primary" onClick={() => setGv(true)}>{t('rq_get_verified')}</button></div></div>}
        {gone ? <Empty text={t('rq_unavailable')} /> : items === null ? <Skeleton n={3} h={110} /> : items.length === 0 ? <Empty text={t('dm_empty')} /> : items.map((r) => <RequestCard key={r.id} r={r} host={r.demand || { plus_count: r.plus_count }} onChanged={load} locked={unv} onFulfil={(x) => (unv ? setGv(true) : setSel(x))} />)}
      </main>
      {sel && <FulfilSheet r={sel} onClose={() => setSel(null)} onUnverified={() => { setSel(null); setUnv(true); setGv(true); }} onDone={(ev) => { try { localStorage.setItem('chalo_reqdraft_' + ev.id, JSON.stringify({ title: sel.title, plus: sel.plus_count })); } catch {} nav(`/host/edit/${ev.id}`, { state: { fromRequest: sel.title } }); }} />}
      {gv && <GetVerifiedSheet onClose={() => setGv(false)} />}
    </>
  );
}
export function GetVerifiedSheet({ onClose }) {
  const { t } = useApp();
  return <Sheet title={t('rq_gv_h')} onClose={onClose}><div className="stack-s"><p className="small" style={{ margin: 0 }}>{t('rq_gv_1')}</p><p className="small" style={{ margin: 0 }}>{t('rq_gv_2')}</p><p className="small muted" style={{ margin: 0 }}>{t('rq_gv_3')}</p><Link className="btn primary block" to="/host" onClick={onClose}>{t('rq_gv_cta')}</Link></div></Sheet>;
}
function FulfilSheet({ r, onClose, onDone, onUnverified }) {
  const { t, showToast } = useApp();
  const next = new Date(Date.now() + 8 * 864e5); next.setHours(10, 0, 0, 0);
  const [v, setV] = useState(isoToLocalInput(next.toISOString())); const [min, setMin] = useState(6); const [max, setMax] = useState(12); const [pr, setPr] = useState(Math.round((r.max_price_paise || 0) / 100)); const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try { const d = await post(`/host/requests/${r.id}/fulfil`, { starts_at: localInputToIso(v), min_seats: +min, max_seats: +max, price_paise: Math.round(+pr * 100) }); showToast(t('dm_draft_made')); onDone(d.event || d); }
    catch (e) { if (e.code === 'HOST_NOT_VERIFIED') return onUnverified(); showToast(e.code === 'REQUEST_NOT_OPEN' ? t('dm_not_open') : e.message, true); }
    setBusy(false);
  };
  return <Sheet title={t('rq_fulfil')} onClose={onClose}>
    <div className="banner info small"><b>{r.title}</b> · {t('dm_wants', { n: r.plus_count })}</div>
    <div className="field" style={{ marginTop: 10 }}><label className="f" htmlFor="fl-d">{t('new_start')}</label><input id="fl-d" type="datetime-local" value={v} onChange={(e) => setV(e.target.value)} /></div>
    <div className="row"><div className="field grow"><label className="f" htmlFor="fl-a">{t('min_seats')}</label><input id="fl-a" type="number" min="2" value={min} onChange={(e) => setMin(e.target.value)} /></div><div className="field grow"><label className="f" htmlFor="fl-b">{t('max_seats')}</label><input id="fl-b" type="number" min="2" value={max} onChange={(e) => setMax(e.target.value)} /></div></div>
    <div className="field"><label className="f" htmlFor="fl-p">{t('price_rs')}</label><input id="fl-p" type="number" min="0" value={pr} onChange={(e) => setPr(e.target.value)} /></div>
    <p className="tiny muted" style={{ marginBottom: 4 }}>{t('dm_fulfil_note')}</p><p className="tiny" style={{ margin: '0 0 8px' }}><b>{t('rq_reopen_note')}</b></p>
    <button className={'btn primary block' + (busy ? ' busy' : '')} disabled={busy} onClick={go}>{t('dm_make_draft')}</button>
  </Sheet>;
}

/* ---------- Dashboard cards ---------- */
export function HostCards({ rk }) {
  const { t } = useApp(); const [n, setN] = useState(null); const [f, setF] = useState(null); const [g, setG] = useState(null);
  useEffect(() => { safeGet('/host/nudges').then(setN).catch(() => {}); safeGet('/host/followers-summary').then(setF).catch(() => {}); safeGet('/host/growth-metrics').then(setG).catch(() => {}); }, [rk]);
  const nudges = n?.nudges || []; const inv = g?.invites;
  return <>
    <Link to="/host/demand" className="listitem"><div className="ic" style={{ background: 'var(--haldi)' }} aria-hidden="true">+1</div><div className="grow"><b>{t('dm_title')}</b><div className="small muted">{t('dm_short')}</div></div><I.back style={{ transform: 'rotate(180deg)' }} /></Link>
    <ThanksSummary />
    {nudges.length > 0 && <section className="card pad stack-s" aria-label={t('nudges_h')}><h3>{t('nudges_h')}</h3>{nudges.slice(0, 3).map((x) => <div key={x.id} className="small">{x.text}{x.cta && <Link className="tag act" style={{ marginLeft: 6, minHeight: 36, padding: '0 12px' }} to={String(x.cta.path || '/host').replace('/host/requests', '/host/demand')}>{typeof x.cta === 'string' ? x.cta : x.cta.label}</Link>}</div>)}</section>}
    {f && (f.followers > 0 || f.regulars > 0) && <section className="card pad stack-s" aria-label={t('fol_h')}><h3>{t('fol_h')}</h3>
      <div className="grid3"><div className="stat"><b>{f.followers}</b><span className="tiny">{t('fol_followers')}</span></div><div className="stat"><b>{f.regulars}</b><span className="tiny">{t('fol_regulars')}</span></div><div className="stat"><b>{f.first_look_followers ?? 0}</b><span className="tiny">{t('fol_first_look')}</span></div></div>
      {(f.regular_first_names || []).length > 0 && <div className="small"><b>{t('fol_names')}:</b> {f.regular_first_names.map((r) => `${r.first_name} (${r.events_attended})`).join(', ')}</div>}
      {f.broadcast_opt_out > 0 && <div className="tiny muted">{t('fol_optout', { n: f.broadcast_opt_out })}</div>}</section>}
    {inv && inv.sent > 0 && <section className="card pad stack-s" aria-label={t('inv_h')}><h3>{t('inv_h')}</h3><div className="small">{t('inv_line', { sent: inv.sent, joined: (inv.joined_maybe || 0) + (inv.joined_sure || 0), att: inv.attended || 0 })}</div></section>}
  </>;
}

/* ---------- Per-event host actions ---------- */
export function SeriesConfirm({ e, onDone }) {
  const { t, showToast } = useApp();
  if (e.series_state !== 'awaiting_confirm') return null;
  const go = async (a) => { try { await post(`/host/events/${e.id}/series-${a}`); showToast(a === 'confirm' ? t('series_confirmed') : t('series_skipped')); onDone(); } catch (x) { showToast(x.message, true); } };
  return <div className="banner warn row between wrap" role="status"><span><b>{t('series_awaiting')}</b>{e.series?.index != null ? ` · ${t('series_n', { n: e.series.index })}${e.series.count ? '/' + e.series.count : ''}` : ''}</span><span className="row"><button className="btn sm primary" onClick={() => go('confirm')}>{t('series_go')}</button><button className="btn sm" onClick={() => go('skip')}>{t('series_skip')}</button></span></div>;
}
export function RunAgainSheet({ e, onClose, onDone }) {
  const { t, showToast } = useApp(); const nx = new Date(Date.now() + 14 * 864e5); nx.setHours(new Date(e.starts_at).getHours(), 0, 0, 0);
  const [v, setV] = useState(isoToLocalInput(nx.toISOString())); const [pub, setPub] = useState(true); const [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); try { const d = await post(`/host/events/${e.id}/run-again`, { starts_at: localInputToIso(v), publish: pub }); showToast(pub ? t('ra_done_pub') : t('ra_done')); onDone(d); onClose(); } catch (x) { showToast(x.message, true); } setBusy(false); };
  return <Sheet title={t('ra_h')} onClose={onClose}><p className="small muted">{t('ra_note')}</p>
    <div className="field"><label className="f" htmlFor="ra-d">{t('new_start')}</label><input id="ra-d" type="datetime-local" value={v} onChange={(x) => setV(x.target.value)} /></div>
    <Toggle checked={pub} onChange={setPub} label={t('ra_publish')}>{t('ra_publish')}</Toggle><p className="tiny muted">{t('ra_priority')}</p>
    <button className={'btn primary block' + (busy ? ' busy' : '')} disabled={busy} onClick={go}>{t('ra_h')}</button></Sheet>;
}
export function SaveTemplateSheet({ e, onClose }) {
  const { t, showToast } = useApp(); const [n, setN] = useState(e.title); const [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); try { await post(`/host/events/${e.id}/save-template`, { name: n.trim() }); showToast(t('tpl_saved')); onClose(); } catch (x) { showToast(x.message, true); } setBusy(false); };
  return <Sheet title={t('tpl_save')} onClose={onClose}><div className="field"><label className="f" htmlFor="tp-n">{t('tpl_name')}</label><input id="tp-n" value={n} maxLength={60} onChange={(x) => setN(x.target.value)} /></div><button className="btn primary block" disabled={busy || !n.trim()} onClick={go}>{t('tpl_save')}</button></Sheet>;
}
export function TemplatesSheet({ onClose }) {
  const { t, showToast } = useApp(); const nav = useNavigate(); const [items, setItems] = useState(null); const [pick, setPick] = useState(null); const [v, setV] = useState(() => { const x = new Date(Date.now() + 8 * 864e5); x.setHours(10, 0, 0, 0); return isoToLocalInput(x.toISOString()); });
  const load = () => safeGet('/host/templates').then((d) => setItems(d ? arr(d, 'templates') : [])).catch(() => setItems([]));
  useEffect(() => { load(); }, []);
  const make = async () => { try { const d = await post(`/host/templates/${pick.id}/create-event`, { starts_at: localInputToIso(v) }); onClose(); nav(`/host/edit/${(d.event || d).id}`); } catch (x) { showToast(x.message, true); } };
  const rm = async (tp) => { if (!confirm(t('tpl_delete_q'))) return; try { await del(`/host/templates/${tp.id}`); load(); } catch (x) { showToast(x.message, true); } };
  return <Sheet title={t('tpl_start')} onClose={onClose}>
    {items === null ? <Skeleton n={2} h={50} /> : items.length === 0 ? <p className="small muted">{t('tpl_none')}</p> : pick ? <div className="stack-s"><b>{pick.name}</b><div className="field"><label className="f" htmlFor="tp-d">{t('new_start')}</label><input id="tp-d" type="datetime-local" value={v} onChange={(x) => setV(x.target.value)} /></div><button className="btn primary block" onClick={make}>{t('tpl_create')}</button><button className="btn block" onClick={() => setPick(null)}>{t('back')}</button></div>
      : <div className="stack-s">{items.map((tp) => <div key={tp.id} className="row"><button className="btn grow" style={{ justifyContent: 'flex-start' }} onClick={() => setPick(tp)}>{tp.name}</button><button className="btn sm" onClick={() => rm(tp)} aria-label={t('delete')}><I.trash size={16} /></button></div>)}</div>}
  </Sheet>;
}
export function SameAgainSheet({ e, onClose }) {
  const { t, showToast } = useApp(); const [early, setEarly] = useState(false); const [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); try { const d = await post(`/host/events/${e.id}/same-again`, { early_access: early }); showToast(t('sa_sent', { n: d.notified ?? 0 })); onClose(); } catch (x) { showToast(x.status === 429 ? t('sa_limit_r6') : x.code === 'BROADCAST_LIMIT' ? t('sa_limit') : x.message, true); } setBusy(false); };
  return <Sheet title={t('sa_h')} onClose={onClose}><p className="small muted">{t('sa_note')}</p><Toggle checked={early} onChange={setEarly} label={t('sa_early')}><span><b>{t('sa_early')}</b><span className="hint" style={{ display: 'block' }}>{t('sa_early_note')}</span></span></Toggle><button className={'btn primary block' + (busy ? ' busy' : '')} style={{ marginTop: 12 }} disabled={busy} onClick={go}>{t('sa_send')}</button><p className="tiny muted" style={{ marginTop: 8 }}>{t('sa_once')}</p></Sheet>;
}

/* ---------- Wizard extras ---------- */
const FIELD_LABEL = { title: 'wz_f_title', description: 'wz_f_desc', starts_at: 'wz_f_when', price_paise: 'wz_f_price', min_seats: 'wz_f_min', max_seats: 'wz_f_max', venue_name: 'wz_f_venue', meeting_point: 'wz_f_meet', area: 'wz_f_area', category: 'wz_f_cat', ends_at: 'wz_f_end' };
export const labelOf = (k, t) => { const key = FIELD_LABEL[k]; return key ? t(key) : k; };

/** Smart paste: rule-based parse of a WhatsApp invite into draft fields. */
const SP_MAX = 6000;
export function SmartPaste({ onApply }) {
  const { t, showToast } = useApp(); const [open, setOpen] = useState(false); const [txt, setTxt] = useState(''); const [busy, setBusy] = useState(false); const [res, setRes] = useState(null);
  const [err, setErr] = useState('');
  const go = async () => { setBusy(true); setErr(''); try { const d = await post('/host/events/import-text', { text: txt }); setRes(d); onApply(d); } catch (e) { const m = e.status === 404 ? t('sp_unavailable') : e.status === 413 ? t('sp_too_long', { max: SP_MAX }) : e.message; setErr(m); } setBusy(false); };
  if (!open) return <button type="button" className="btn block" onClick={() => setOpen(true)}><I.edit size={18} />{t('sp_btn')}</button>;
  return <section className="card pad stack-s" style={{ marginBottom: 14 }} aria-label={t('sp_btn')}>
    <div className="row between"><h3>{t('sp_btn')}</h3><span className="tag warn">{t('sp_demo')}</span></div>
    <p className="small muted" style={{ margin: 0 }}>{t('sp_note')}</p>
    <textarea value={txt} rows={5} onChange={(e) => { setTxt(e.target.value); setErr(''); }} placeholder={t('sp_ph')} aria-label={t('sp_btn')} aria-invalid={txt.length > SP_MAX || !!err} />
    <CharCount value={txt} max={SP_MAX} />{(txt.length > SP_MAX || err) && <div className="err-inline" role="alert">{err || t('sp_too_long', { max: SP_MAX })}</div>}
    <button type="button" className={'btn primary block' + (busy ? ' busy' : '')} disabled={busy || txt.trim().length < 10 || txt.length > SP_MAX} onClick={go}>{t('sp_go')}</button>
    {res && <div className="banner ok small" role="status"><b>{t('sp_filled')}</b> {t('sp_check')}{res.missing?.length > 0 && <><div style={{ marginTop: 6 }}><b>{t('sp_missing')}</b></div><ul style={{ margin: '2px 0 0', paddingLeft: 18 }}>{res.missing.map((m) => <li key={m}>{labelOf(m, t)}</li>)}</ul></>}</div>}
  </section>;
}

/** Friendly, non-blocking description lint. */
export function LintNudges({ draft }) {
  const { t } = useApp(); const [w, setW] = useState([]); const [off, setOff] = useState(false);
  useEffect(() => { if (off) return; const h = setTimeout(() => { post('/host/events/lint', { draft: { ...draft, title: String(draft.title || '').slice(0, 5000), description: String(draft.description || '').slice(0, 5000) } }).then((d) => setW(d.warnings || [])).catch((e) => { if (e.status === 404) setOff(true); }); }, 600); return () => clearTimeout(h); }, [draft.title, draft.description, draft.price_paise, off]);
  if (!w.length) return null;
  return <section className="banner info small" aria-label={t('lint_h')}><b>{t('lint_h')}</b><ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{w.map((x, i) => <li key={x.code + i}>{x.message}</li>)}</ul><div className="tiny muted" style={{ marginTop: 4 }}>{t('lint_note')}</div></section>;
}

/** Series options for new plans (weekly / fortnightly up to 8). */
export function SeriesOptions({ value, onChange }) {
  const { t } = useApp(); const v = value || { freq: 'none', count: 4, auto: false };
  const set = (k, x) => onChange({ ...v, [k]: x });
  return <section className="card pad stack-s" aria-label={t('series_h')}>
    <h3>{t('series_h')}</h3>
    <div className="seg three" role="radiogroup" aria-label={t('series_h')}>{[['none', t('series_once')], ['weekly', t('series_weekly')], ['fortnightly', t('series_fort')]].map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={v.freq === k} className={v.freq === k ? 'on' : ''} onClick={() => set('freq', k)}>{l}</button>)}</div>
    {v.freq !== 'none' && <>
      <div className="field" style={{ margin: 0 }}><label className="f" htmlFor="sr-c">{t('series_count')}: <b>{v.count}</b></label><input id="sr-c" type="range" min="2" max="8" value={v.count} onChange={(e) => set('count', +e.target.value)} /></div>
      <Toggle checked={v.auto} onChange={(x) => set('auto', x)} label={t('series_auto')}><span><b>{t('series_auto')}</b><span className="hint" style={{ display: 'block' }}>{t('series_auto_note')}</span></span></Toggle>
      <p className="tiny muted" style={{ margin: 0 }}>{t('series_confirm_note')}</p></>}
  </section>;
}
