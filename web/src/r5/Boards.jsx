import './r5.css';
import { useEffect, useState, useCallback } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { useApp } from '../ctx.jsx';
import { get, post, patch, del, upload, arr } from '../api.js';
import { I } from '../icons.jsx';
import { Skeleton, Empty, Sheet, EventCard, Cover, photoUrl } from '../components.jsx';
import { shrink, checkImageFile, MAX_PHOTO_MB } from '../screens/PhotoUploader.jsx';
import { ReportSheet } from '../screens/Safety.jsx';
import { catL, CATS, CITIES, fmtWhen, fmtDL, setTitle, plural } from '../util.js';
import { safeGet, waLink, copyText } from './lib.js';

const Back = ({ to = '/' }) => { const { t } = useApp(); return <Link to={to} className="back" aria-label={t('back')}><I.back /></Link>; };
export const whenText = (w, t) => { const k = w?.kind; if (k === 'weekend') return t('rq_weekend'); if (k === 'weekday_evening') return t('rq_weekday_eve'); if (k === 'weekday') return t('rq_weekday'); if (k === 'dates' && w.from) return `${fmtDL(w.from).split(',')[0]}${w.to ? ' – ' + fmtDL(w.to).split(',')[0] : ''}`; return t('rq_any'); };

/* ---------- Plan Requests ---------- */
export function AskSheet({ onClose, onDone, endpoint = '/requests', seed }) {
  const { t, city, loc, showToast, requireLogin } = useApp();
  const [f, setF] = useState({ title: seed?.title || '', category: seed?.category || '', area: '', kind: 'weekend', max: 500, note: '' });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const u = (k, v) => setF((o) => ({ ...o, [k]: v }));
  const go = async () => {
    setErr(''); if (f.title.trim().length < 4) return setErr(t('rq_title_short'));
    if (!(await requireLogin())) return; setBusy(true);
    const a = city.areas.find((x) => x[0] === f.area);
    try {
      const d = await post(endpoint, { title: f.title.trim(), category: f.category || undefined, city_id: loc.city, area: f.area || undefined, lat: a?.[1], lng: a?.[2], when_window: { kind: f.kind }, max_price: Math.max(0, +f.max || 0), note: f.note.trim() || undefined });
      showToast(t('rq_sent')); onDone && onDone(d.request || d); onClose();
    } catch (e) { setErr(e.code === 'REQUEST_LIMIT' ? t('rq_limit') : e.status === 404 ? t('rq_unavailable') : e.message); }
    setBusy(false);
  };
  return (
    <Sheet title={t('rq_ask')} onClose={onClose}>
      <p className="small muted">{t('rq_ask_note')}</p>
      <div className="field"><label className="f" htmlFor="rq-t">{t('rq_what')}</label><input id="rq-t" value={f.title} maxLength={80} placeholder={t('rq_what_ph')} onChange={(e) => u('title', e.target.value)} /></div>
      <div className="field"><span className="f" style={{ display: 'block', fontWeight: 600, fontSize: 13, marginBottom: 4 }}>{t('category')}</span>
        <div className="chips wrapx">{Object.entries(CATS).map(([k, c]) => <button key={k} type="button" className={'chip' + (f.category === k ? ' on' : '')} aria-pressed={f.category === k} onClick={() => u('category', f.category === k ? '' : k)}>{c.e} {catL(t, k)}</button>)}</div></div>
      <div className="field"><label className="f" htmlFor="rq-a">{t('rq_area')}</label><select id="rq-a" value={f.area} onChange={(e) => u('area', e.target.value)}><option value="">{t('rq_any_area', { city: city.name })}</option>{city.areas.map(([n]) => <option key={n}>{n}</option>)}</select></div>
      <div className="field"><span className="f" style={{ display: 'block', fontWeight: 600, fontSize: 13, marginBottom: 4 }}>{t('rq_when')}</span>
        <div className="chips wrapx" role="radiogroup" aria-label={t('rq_when')}>{[['weekend', t('rq_weekend')], ['weekday_evening', t('rq_weekday_eve')], ['weekday', t('rq_weekday')], ['any', t('rq_any')]].map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={f.kind === k} className={'chip' + (f.kind === k ? ' on' : '')} onClick={() => u('kind', k)}>{l}</button>)}</div></div>
      <div className="field"><label className="f" htmlFor="rq-p">{t('rq_budget')}</label><input id="rq-p" type="number" inputMode="numeric" min="0" value={f.max} onChange={(e) => u('max', e.target.value)} /><div className="hint">{t('rq_budget_hint')}</div></div>
      <div className="field"><label className="f" htmlFor="rq-n">{t('rq_note')}</label><textarea id="rq-n" maxLength={200} value={f.note} onChange={(e) => u('note', e.target.value)} /></div>
      {err && <div className="banner bad" role="alert" style={{ marginBottom: 8 }}>{err}</div>}
      <button className={'btn primary block' + (busy ? ' busy' : '')} disabled={busy} onClick={go}>{t('rq_post')}</button>
      <p className="tiny muted" style={{ marginTop: 8 }}>{t('rq_privacy')}</p>
    </Sheet>
  );
}

export function RequestCard({ r, onChanged, host, onFulfil, locked }) {
  const { t, showToast, requireLogin } = useApp();
  const [busy, setBusy] = useState(false); const [rep, setRep] = useState(false);
  const toggle = async () => { if (!(await requireLogin())) return; setBusy(true); try { r.i_plusone ? await del(`/requests/${r.id}/plusone`) : await post(`/requests/${r.id}/plusone`); await onChanged(); } catch (e) { showToast(e.message, true); } setBusy(false); };
  const n = host?.plus_count ?? r.plus_count;
  return (
    <div className="card pad r5-req">
      <div className="row between" style={{ alignItems: 'flex-start' }}><h3 className="grow">{r.title}</h3>{r.mine && <span className="tag haldi">{t('rq_yours')}</span>}</div>
      <div className="small muted">{[r.category && `${CATS[r.category]?.e || ''} ${catL(t, r.category)}`, r.area, whenText(r.when_window, t), r.max_price_paise != null && t('rq_upto', { amt: Math.round(r.max_price_paise / 100) })].filter(Boolean).join(' · ')}</div>
      {r.note && <p className="small" style={{ margin: '6px 0 0' }}>{r.note}</p>}
      <div className="row between wrap" style={{ marginTop: 8 }}>
        <span className="rq-count" aria-label={t('rq_wants', { n })}><b>+{n}</b> <span className="small">{t('rq_want_this')}</span></span>
        {r.demo && <span className="tag warn">DEMO</span>}
      </div>
      {r.status === 'fulfilled' && r.fulfilled_event ? <Link className="btn teal block" style={{ marginTop: 8 }} to={`/e/${r.fulfilled_event.slug}`}>{t('rq_now_plan', { title: r.fulfilled_event.title })}</Link>
        : r.status === 'fulfilled' ? <div className="banner info small" role="status" style={{ marginTop: 8 }}>{t('rq_in_progress')}</div>
        : host ? <button className={'btn block' + (locked ? '' : ' primary')} style={{ marginTop: 8 }} onClick={() => onFulfil(r)}>{locked ? <><I.shield size={16} /> {t('rq_get_verified')}</> : t('rq_fulfil')}</button>
        : <div className="row" style={{ marginTop: 8 }}><button className={'btn grow' + (r.i_plusone ? '' : ' primary')} aria-pressed={!!r.i_plusone} disabled={busy} onClick={toggle}>{r.i_plusone ? (r.mine ? t('rq_withdraw') : t('rq_withdraw_plus')) : t('rq_me_too')}</button>{!r.mine && <button className="btn sm" onClick={() => setRep(true)} aria-label={t('report_plan')}><I.flag size={16} /></button>}</div>}
      {r.expires_at && r.status === 'open' && <div className="tiny muted" style={{ marginTop: 6 }}>{t('rq_open_until', { date: fmtDL(r.expires_at).split(',')[0] })}</div>}
      {rep && <RequestReport id={r.id} onClose={() => setRep(false)} />}
    </div>
  );
}
function RequestReport({ id, onClose }) {
  const { t, showToast } = useApp(); const [why, setWhy] = useState('spam');
  const go = async () => { try { await post(`/requests/${id}/report`, { reason: why }); showToast(t('reported_thanks')); onClose(); } catch (e) { showToast(e.message, true); } };
  return <Sheet title={t('rq_report')} onClose={onClose}><div className="stack-s">{[['spam', t('rq_r_spam')], ['inappropriate', t('rq_r_bad')], ['contact', t('rq_r_contact')]].map(([k, l]) => <button key={k} className={'btn block' + (why === k ? ' primary' : '')} aria-pressed={why === k} onClick={() => setWhy(k)}>{l}</button>)}<button className="btn primary block" onClick={go}>{t('submit')}</button></div></Sheet>;
}

export function Requests() {
  const { t, loc, city, user } = useApp();
  const [items, setItems] = useState(null); const [gone, setGone] = useState(false); const [ask, setAsk] = useState(false); const [cat, setCat] = useState('');
  useEffect(() => setTitle(t('rq_board')), [t]);
  const load = useCallback(() => safeGet('/requests', { city: loc.city, category: cat }).then((d) => { if (!d) setGone(true); else setItems(arr(d, 'requests')); }).catch(() => setItems([])), [loc.city, cat, user?.id]);
  useEffect(() => { load(); }, [load]);
  return (
    <>
      <header className="topbar"><Back /><h1>{t('rq_board')}</h1><button className="chip" onClick={() => setAsk(true)}><I.plus size={16} />{t('rq_ask_short')}</button></header>
      <main className="page stack">
        <p className="small muted" style={{ margin: 0 }}>{t('rq_board_note', { city: city.name })}</p>
        <div className="fademask"><div className="chips" role="group" aria-label={t('category')}><button className={'chip' + (!cat ? ' on' : '')} aria-pressed={!cat} onClick={() => setCat('')}>{t('all')}</button>{Object.entries(CATS).map(([k, c]) => <button key={k} className={'chip' + (cat === k ? ' on' : '')} aria-pressed={cat === k} onClick={() => setCat(cat === k ? '' : k)}>{c.e} {catL(t, k)}</button>)}</div></div>
        {gone ? <Empty text={t('rq_unavailable')}><Link className="btn" to="/">{t('explore_plans')}</Link></Empty>
          : items === null ? <Skeleton n={3} h={120} />
          : items.length === 0 ? <Empty text={t('rq_empty')}><button className="btn primary" onClick={() => setAsk(true)}>{t('rq_ask')}</button></Empty>
          : items.map((r) => <RequestCard key={r.id} r={r} onChanged={load} />)}
      </main>
      {ask && <AskSheet onClose={() => setAsk(false)} onDone={load} />}
    </>
  );
}

/* ---------- Communities ---------- */
export function Communities() {
  const { t, loc, city } = useApp(); const [items, setItems] = useState(null);
  useEffect(() => setTitle(t('comm_title')), [t]);
  useEffect(() => { safeGet('/communities', { city: loc.city }).then((d) => setItems(d ? arr(d, 'communities') : [])).catch(() => setItems([])); }, [loc.city]);
  return (
    <>
      <header className="topbar"><Back to="/me" /><h1>{t('comm_title')}</h1></header>
      <main className="page stack">
        <p className="small muted" style={{ margin: 0 }}>{t('comm_note', { city: city.name })}</p>
        {items === null ? <Skeleton n={3} h={90} /> : items.length === 0 ? <Empty text={t('comm_empty')} /> : items.map((c) => <CommunityRow key={c.slug} c={c} />)}
      </main>
    </>
  );
}
function CommunityRow({ c }) {
  const { t } = useApp();
  return <Link to={`/c/${c.slug}`} className="listitem"><div className="ic" style={{ background: 'var(--haldi)' }} aria-hidden="true">{(c.name || '?')[0]}</div><div className="grow"><b>{c.name}</b>{c.joined && <span className="tag ok" style={{ marginLeft: 6 }}>{t('comm_joined')}</span>}<div className="small muted">{t('comm_counts', { m: c.member_count || 0, u: c.upcoming_count || 0 })}{c.area ? ` · ${c.area}` : ''}</div></div><I.back style={{ transform: 'rotate(180deg)' }} /></Link>;
}
export function CommunityPicker({ onPick, current, onClose }) {
  const { t, loc } = useApp(); const [items, setItems] = useState(null);
  useEffect(() => { safeGet('/communities', { city: loc.city }).then((d) => setItems(d ? arr(d, 'communities') : [])).catch(() => setItems([])); }, [loc.city]);
  return <Sheet title={t('comm_title')} onClose={onClose}>{items === null ? <Skeleton n={2} h={56} /> : items.length === 0 ? <p className="small muted">{t('comm_empty')}</p> : <div className="stack-s">{items.map((c) => <button key={c.slug} className={'btn block' + (current === c.slug ? ' primary' : '')} aria-pressed={current === c.slug} style={{ flexDirection: 'column', alignItems: 'flex-start', textAlign: 'left', borderRadius: 18, gap: 2, padding: '10px 16px', height: 'auto' }} onClick={() => { onPick(c.slug === current ? '' : c); onClose(); }}><span>{c.name}</span><span className="small" style={{ fontWeight: 400 }}>{t('comm_counts', { m: c.member_count || 0, u: c.upcoming_count || 0 })}</span></button>)}</div>}<Link className="lnk small" to="/communities" style={{ display: 'inline-block', marginTop: 10 }} onClick={onClose}>{t('comm_all')}</Link></Sheet>;
}
export function CommunityPage() {
  const { slug } = useParams(); const { t, requireLogin, showToast } = useApp();
  const [d, setD] = useState(null); const [err, setErr] = useState('');
  const load = useCallback(() => get('/communities/' + slug).then((x) => { setD(x); setTitle(x.community?.name, x.share?.meta?.description); }).catch((e) => setErr(e.status === 404 ? t('comm_gone') : e.message)), [slug, t]);
  useEffect(() => { load(); }, [load]);
  if (err) return <div className="page"><Back to="/communities" /><div className="banner bad" role="alert">{err}</div></div>;
  if (!d) return <div className="page"><Skeleton n={2} h={120} /></div>;
  const c = d.community; const url = d.share?.url || location.href;
  const toggle = async () => { if (!(await requireLogin())) return; try { c.joined ? await del(`/communities/${slug}/join`) : await post(`/communities/${slug}/join`); showToast(c.joined ? t('comm_left') : t('comm_joined_toast')); load(); } catch (e) { showToast(e.message, true); } };
  return (
    <>
      <header className="topbar"><Back to="/communities" /><h1>{c.name}</h1></header>
      <main className="page stack">
        <div className="hero"><span className="sticker" style={{ position: 'static', display: 'inline-block', marginBottom: 8, transform: 'none' }}>{c.kind || t('comm_title')}</span><h2 style={{ fontSize: 24, overflowWrap: 'anywhere' }}>{c.name}</h2><p className="small" style={{ margin: '6px 0' }}>{c.description}</p><div className="small">{t('comm_counts', { m: c.member_count || 0, u: c.upcoming_count || 0 })}{c.area ? ` · ${c.area}` : ''}</div>
          <div className="row wrap" style={{ marginTop: 10 }}><button className={'btn sm ' + (c.joined ? '' : 'primary')} aria-pressed={!!c.joined} onClick={toggle}>{c.joined ? t('comm_leave') : t('comm_join')}</button><a className="btn sm teal" href={waLink(t('comm_share_text', { name: c.name }), url)} target="_blank" rel="noreferrer"><I.share size={16} />WhatsApp</a><button className="btn sm" onClick={async () => showToast((await copyText(url)) ? t('link_copied') : url)}>{t('copy_link')}</button></div></div>
        {c.demo && <div className="banner warn small">{t('demo_community')}</div>}
        <h2>{t('upcoming_plans')}</h2>
        {(d.events || []).length === 0 ? <Empty text={t('comm_no_events')} /> : <div className="stack">{d.events.map((e) => <EventCard key={e.id} e={e} />)}</div>}
      </main>
    </>
  );
}

/* ---------- Crews ---------- */
export function CrewsSection() {
  const { t, showToast, refreshNotifs } = useApp();
  const [d, setD] = useState(undefined); const [sheet, setSheet] = useState(null);
  const load = useCallback(() => safeGet('/me/crews').then(setD).catch(() => setD(null)), []);
  useEffect(() => { load(); }, [load]);
  if (!d || !(d.crews || []).length) return null;
  const crews = d.crews.filter((c) => !['dissolved', 'left'].includes(c.my_state));
  if (!crews.length) return null;
  return (
    <section style={{ marginBottom: 16 }} aria-label={t('crews')}>
      <h2 style={{ marginBottom: 6 }}>{t('crews')}</h2>
      <div className="stack-s">{crews.map((c) => c.my_state === 'invited' ? <CrewInvite key={c.id} c={c} onDone={() => { load(); refreshNotifs(); }} /> : <CrewCard key={c.id} c={c} onChanged={load} onPropose={() => setSheet(c)} />)}</div>
      {sheet && <AskSheet endpoint={`/crews/${sheet.id}/propose-plan`} onClose={() => setSheet(null)} />}
    </section>
  );
}
const names = (c) => (c.members || []).filter((m) => !m.is_me).map((m) => m.first_name + (m.initial ? ' ' + m.initial + '.' : '')).join(', ');
export function CrewInvite({ c, onDone }) {
  const { t, showToast } = useApp(); const [name, setName] = useState(c.name || ''); const [busy, setBusy] = useState(false);
  const act = async (what) => { setBusy(true); try { await post(`/crews/${c.id}/${what}`, what === 'accept' ? { name: name.trim() || undefined } : {}); showToast(what === 'accept' ? t('crew_joined') : t('crew_declined')); onDone(); } catch (e) { showToast(e.code === 'CREW_LIMIT' ? t('crew_limit') : e.message, true); } setBusy(false); };
  return (
    <div className="card pad crew-offer" role="group" aria-label={t('crew_invite_h')}>
      <span className="sticker" style={{ alignSelf: 'flex-start' }}>{t('crew_new')}</span>
      <h3 style={{ marginTop: 8 }}>{t('crew_invite_h')}</h3>
      <p className="small" style={{ margin: '2px 0 8px' }}>{t('crew_invite_body', { title: c.origin?.event_title || '' })}</p>
      <div className="small muted" style={{ marginBottom: 8 }}>{names(c)}</div>
      <div className="field"><label className="f" htmlFor={'cn' + c.id}>{t('crew_name')}</label><input id={'cn' + c.id} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder={t('crew_name_ph')} /></div>
      <div className="row"><button className="btn primary grow" disabled={busy} onClick={() => act('accept')}>{t('crew_join')}</button><button className="btn grow" disabled={busy} onClick={() => act('decline')}>{t('not_now')}</button></div>
      <p className="tiny muted" style={{ marginTop: 8 }}>{t('crew_privacy')}</p>
    </div>
  );
}
function CrewCard({ c, onChanged, onPropose }) {
  const { t, showToast } = useApp(); const [edit, setEdit] = useState(false); const [name, setName] = useState(c.name || '');
  const rename = async () => { try { await patch(`/crews/${c.id}`, { name }); setEdit(false); onChanged(); } catch (e) { showToast(e.message, true); } };
  const leave = async () => { if (!confirm(t('crew_leave_q'))) return; try { await post(`/crews/${c.id}/leave`); showToast(t('crew_left')); onChanged(); } catch (e) { showToast(e.message, true); } };
  return (
    <div className="card pad">
      <div className="row between"><h3>{c.name || t('crew_unnamed')}</h3><span className="tag">{t('n_members', { n: (c.members || []).length })}</span></div>
      <div className="small muted">{names(c)}</div>
      {c.origin?.event_title && <div className="tiny muted">{t('crew_met_at', { title: c.origin.event_title })}</div>}
      {edit ? <div className="row" style={{ marginTop: 8 }}><input value={name} maxLength={40} aria-label={t('crew_name')} onChange={(e) => setName(e.target.value)} /><button className="btn sm primary" onClick={rename}>{t('save')}</button></div>
        : <div className="row wrap" style={{ marginTop: 8 }}>{c.room_id ? <Link className="btn teal sm grow" style={{ whiteSpace: 'nowrap' }} to={`/chat/${c.room_id}`}><I.chat size={16} />{t('open_chat')}</Link> : <span className="tag">{t('crew_no_chat')}</span>}<button className="btn sm" onClick={onPropose}>{t('crew_propose')}</button><button className="btn sm" onClick={() => setEdit(true)} aria-label={t('crew_rename')}><I.edit size={16} /></button><button className="btn sm" onClick={leave}>{t('crew_leave')}</button></div>}
    </div>
  );
}

/* ---------- Thank-you stickers (private) ---------- */
const STK = { chai: ['🫖', 'th_chai'], haldi: ['🟡', 'th_haldi'], rangoli: ['🪔', 'th_rangoli'] };
export function ThanksRow({ e }) {
  const { t, showToast } = useApp(); const [sent, setSent] = useState(() => localStorage.getItem('chalo_thx_' + e.id)); const [reveal, setReveal] = useState(false); const [off, setOff] = useState(false);
  if (off || !['completed'].includes(e.status) || e.myRegistration?.state !== 'attended' || e.is_host) return null;
  const go = async (k) => { try { await post(`/events/${e.id}/thanks`, { host: true, sticker: k, reveal }); localStorage.setItem('chalo_thx_' + e.id, k); setSent(k); showToast(t('thx_sent')); } catch (x) { if (x.code === 'ALREADY_THANKED') { localStorage.setItem('chalo_thx_' + e.id, 'x'); setSent('x'); } else if (x.status === 404) setOff(true); else showToast(x.message, true); } };
  return (
    <section className="card pad" aria-label={t('thx_h')}>
      <h3>{t('thx_h')}</h3><p className="small muted" style={{ margin: '2px 0 8px' }}>{t('thx_note')}</p>
      {sent ? <div className="banner ok small" role="status">{t('thx_done')}</div> : <>
        <div className="row wrap">{Object.entries(STK).map(([k, [em, lk]]) => <button key={k} className="btn grow" onClick={() => go(k)}><span aria-hidden="true">{em}</span> {t(lk)}</button>)}</div>
        <label className="row small" style={{ marginTop: 8, minHeight: 44 }}><input type="checkbox" checked={reveal} onChange={(x) => setReveal(x.target.checked)} style={{ width: 22, height: 22 }} /><span>{t('thx_reveal')}</span></label></>}
    </section>
  );
}
export function ThanksSummary() {
  const { t } = useApp(); const [d, setD] = useState(null);
  useEffect(() => { safeGet('/me/thanks').then(setD).catch(() => {}); }, []);
  if (!d) return null;
  const c = d.by_sticker || d.counts || d.received || d; const tot = (c.chai || 0) + (c.haldi || 0) + (c.rangoli || 0);
  if (!tot) return null;
  return <div className="banner ok small" role="status"><b>{t('thx_got')}</b> {Object.entries(STK).filter(([k]) => c[k]).map(([k, [em]]) => `${em} ${c[k]}`).join('  ')} <span className="muted">· {t('thx_private')}</span></div>;
}

/* ---------- Plan memories (Plans > Past) ---------- */
function Album({ id, onClose }) {
  const { t, showToast } = useApp(); const [d, setD] = useState(null); const [busy, setBusy] = useState(false); const [rep, setRep] = useState(null); const [msg, setMsg] = useState('');
  const load = useCallback(() => get(`/events/${id}/album`).then(setD).catch((e) => setD({ error: e.message, photos: [] })), [id]);
  useEffect(() => { load(); }, [load]);
  const photos = d?.photos || []; const hidden = d?.my_hidden || [];
  const mine = d?.my_count ?? (photos.filter((p) => p.mine).length + hidden.length);
  const add = async (ev) => {
    const f = ev.target.files?.[0]; ev.target.value = ''; if (!f) return;
    setMsg(''); const bad = checkImageFile(f, t); if (bad) return setMsg(bad);
    setBusy(true);
    try {
      let b; try { b = await shrink(f); } catch (x) { if (x.code === 'TOO_BIG_AFTER') throw Object.assign(new Error(t('err_img_big', { mb: x.mb, max: MAX_PHOTO_MB })), { local: true }); throw Object.assign(new Error(t('err_bad_image')), { local: true }); }
      await upload(`/events/${id}/album`, b.blob || b); showToast(t('album_added')); await load();
    } catch (e) { const m = e.code === 'ALBUM_LIMIT' || e.status === 429 || e.status === 409 ? t('album_limit') : e.message; setMsg(m); showToast(m, true); }
    setBusy(false);
  };
  const rm = async (p) => { try { await del(`/album/photos/${p.id}`); load(); } catch (e) { showToast(e.message, true); } };
  const appeal = async (p) => { try { await post(`/album/photos/${p.id}/appeal`); showToast(t('album_appeal_done')); load(); } catch (e) { showToast(e.message, true); if (e.code === 'NOT_HIDDEN') load(); } };
  return (
    <Sheet title={t('album_h')} onClose={onClose}>
      <p className="small muted">{t('album_note')}</p>
      {d?.error && <div className="banner warn small">{d.error}</div>}
      {msg && <div className="banner bad small" role="alert" style={{ marginBottom: 8 }}>{msg}</div>}
      {!d ? <Skeleton n={1} h={100} /> : photos.length === 0 && hidden.length === 0 ? <p className="small muted">{t('album_empty')}</p> : <div className="album">
        {photos.map((p) => <figure key={p.id}><img src={photoUrl(p.url)} alt={t('album_photo')} loading="lazy" />{p.mine ? <button className="btn sm" onClick={() => rm(p)}>{t('remove')}</button> : <button className="btn sm" onClick={() => setRep(p)} aria-label={t('report_plan')}><I.flag size={14} /></button>}</figure>)}
        {hidden.map((p) => <figure key={p.id} className="alb-hidden" aria-label={t('album_hidden_aria')}><div className="alb-ph" aria-hidden="true"><I.flag size={22} /></div><figcaption><b className="small">{t('album_hidden_h')}</b>{p.appealed ? <span className="tiny" role="status">{t('album_appealed')}</span> : <button className="btn sm" onClick={() => appeal(p)}>{t('album_appeal')}</button>}</figcaption></figure>)}
      </div>}
      {hidden.length > 0 && <p className="tiny muted" style={{ marginTop: 8 }}>{t('album_hidden_note')}</p>}
      <label className={'btn primary block' + (busy || mine >= 3 ? ' busy' : '')} style={{ marginTop: 12, opacity: mine >= 3 ? .5 : 1 }}>{busy ? t('uploading') : mine >= 3 ? t('album_full') : t('album_add')}<input type="file" accept="image/jpeg,image/png,image/webp,image/*" hidden disabled={busy || mine >= 3} onChange={add} /></label>
      <p className="tiny muted" style={{ marginTop: 6 }}>{t('album_formats', { mb: MAX_PHOTO_MB })}</p>
      {rep && <ReportSheet type="album_photo" id={rep.id} onClose={() => setRep(null)} />}
    </Sheet>
  );
}
export function Memories({ onState }) {
  const { t, user } = useApp(); const [d, setD] = useState(undefined); const [alb, setAlb] = useState(null);
  useEffect(() => { safeGet('/me/memories').then((x) => { const l = x ? arr(x, 'memories') : null; setD(l); onState && onState(!!l?.length); }).catch(() => setD(null)); }, [user?.id]);
  if (!d || !d.length) return null;
  return (
    <section aria-label={t('mem_h')} style={{ marginBottom: 16 }}>
      <h2 style={{ marginBottom: 6 }}>{t('mem_h')}</h2>
      <ol className="mem-tl">{d.map((m, i) => { const e = m.event || m; const n = m.attended_count ?? m.attendee_count ?? m.people_count ?? m.count; const host = m.host?.display_name || m.host_name || e.host_name || e.host?.display_name;
        return <li key={e.id || i} className="mem-li"><div className="card mem">
          <Link to={`/e/${e.slug || e.id}`} className="mem-cover"><Cover event={e} /></Link>
          <div className="cbody"><div className="small muted">{fmtWhen(e.starts_at)}</div><h3 style={{ margin: '2px 0' }}>{e.title}</h3>
            <div className="small">{n != null && <b>{t('mem_n_of_you', { n })}</b>}{host ? ` · ${t('hosted_by', { name: host })}` : ''}</div>
            <div className="row wrap" style={{ marginTop: 8 }}><button className="btn sm" onClick={() => setAlb(e.id)}><I.camera size={16} />{t('album_h')}{m.album_count ? ` (${m.album_count})` : ''}</button><Link className="btn sm" to={`/e/${e.slug || e.id}`}>{t('mem_recap')}</Link></div></div>
        </div></li>; })}</ol>
      {alb && <Album id={alb} onClose={() => setAlb(null)} />}
    </section>
  );
}
