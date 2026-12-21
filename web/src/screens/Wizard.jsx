import { useState, useEffect, useId, useMemo, useRef } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { useApp } from '../ctx.jsx';
import { get, post, patch } from '../api.js';
import { I } from '../icons.jsx';
import { Cover, Money, photoUrl } from '../components.jsx';
import EventDetail from './EventDetail.jsx';
import PhotoUploader, { initPhotos } from './PhotoUploader.jsx';
import { SmartPaste, LintNudges, SeriesOptions } from '../r5/HostTools.jsx';
import { CharCount } from '../r5/Small.jsx';
import { catL, seatsOf, CATS, VIBES, CITIES, localInputToIso, isoToLocalInput, rupees, setTitle, fmtWhen, fmtDL, plural, tiersSummary, tiersProblem, haversine, lsGet, lsSet } from '../util.js';

const hexPair = (g) => { const m = String(g).match(/#[0-9a-fA-F]{6}(?![0-9a-fA-F])/g) || []; return m.length >= 2 ? [m[0], m[1]] : ['#FF5A1F', '#FFC21A']; };
const GRADS = ['linear-gradient(135deg,#FF5A1F,#FFC21A)', 'linear-gradient(135deg,#0E8F8A,#8FD6D2)', 'linear-gradient(135deg,#F2548B,#FFC21A)', 'linear-gradient(135deg,#2F9E5B,#FFE08A)', 'linear-gradient(135deg,#8B5CF6,#F2548B)', 'linear-gradient(135deg,#1E7BD8,#8FD6D2)'];
const EMOJI = ['⛰️', '🏺', '🍛', '🛠️', '🎲', '🎤', '🏃', '🌅', '☕', '🎨', '🚴', '🧘'];
const addH = (iso, h) => new Date(new Date(iso).getTime() + h * 3600e3).toISOString();
const DRAFT = 'chalo_wiz_draft'; const DESC_MAX = 4000;
const BOX = { blr: { min_lat: 12.7, max_lat: 13.25, min_lng: 77.35, max_lng: 77.85 }, hyd: { min_lat: 17.2, max_lat: 17.65, min_lng: 78.2, max_lng: 78.75 } };

function Fld({ l, children, hint, err, hl, cc }) {
  const id = useId();
  const kid = children && children.type && (children.type === 'input' || children.type === 'select' || children.type === 'textarea') ? { ...children, props: { ...children.props, id, 'aria-describedby': hint || err ? id + 'h' : undefined, 'aria-invalid': err ? true : undefined } } : children;
  return <div className={'field' + (hl ? ' hl' : '')}><label className="f" htmlFor={id}>{l}{hl && <span className="hl-tag"> · pasted</span>}</label>{kid}{cc}{err ? <div id={id + 'h'} className="err-inline" role="alert">{err}</div> : hint && <div id={id + 'h'} className="hint">{hint}</div>}</div>;
}

const MISS = { meeting_point: 'Exact meeting point', venue_name: 'Venue name', description: 'Description', title: 'Title', starts_at: 'Start time', photos: 'At least one photo', lat: 'Location', coordinates: 'Location', decision_deadline: 'Decision deadline' };
function blank(cityId) {
  return {
    title: '', category: 'trek', description: '', vibe_tags: [], emoji: '⛰️', gradient: GRADS[0],
    loc_mode: 'area', area: CITIES[cityId].areas[0][0], pin_area: '', lat: '', lng: '', venue_name: '', meeting_point: '', starts: '', ends: '', itinerary: [{ time: '', text: '' }], difficulty: 'easy', what_to_bring: '', rain_plan: '',
    price: 0, inclusions: '', exclusions: '', dep_mode: 'none', dep_amount: 200, dep_cap: 500,
    min_seats: 6, max_seats: 12, join_mode: 'auto', deadline: '', min_policy: 'auto_cancel_refund', tiers: [{ hours_before: 24, refund_pct: 100 }], no_show: 'forfeit',
    gender_rule: 'any', verified_only: false, gender_cap: '', age_min: 18, buddy: false, icebreaker: false, chat_mode: 'open',
  };
}

function nextTier(tiers) {
  const used = new Set(tiers.map((x) => +x.hours_before)); const lo = Math.min(...tiers.map((x) => +x.hours_before || 0));
  const h = [72, 48, 24, 12, 6, 2, 1, 0].find((x) => !used.has(x) && x < lo) ?? [72, 48, 24, 12, 6, 2, 1, 0].find((x) => !used.has(x)) ?? 0;
  const lastPct = Math.min(...tiers.map((x) => +x.refund_pct || 0));
  return { hours_before: h, refund_pct: Math.max(0, Math.min(50, lastPct - 25 < 0 ? 0 : lastPct - 25 || 50)) };
}
function TierEditor({ tiers, setTiers, t }) {
  const prob = tiersProblem(tiers);
  const set = (i, k, v) => setTiers(tiers.map((x, j) => (j === i ? { ...x, [k]: v === '' ? '' : +v } : x)));
  const sum = tiersSummary(tiers.map((x) => ({ hours_before: +x.hours_before || 0, refund_pct: +x.refund_pct || 0 })));
  return (
    <fieldset className="tiers"><legend className="f">{t('refund_tiers')}</legend>
      <p className="hint" style={{ marginTop: 0 }}>{t('refund_tiers_help')}</p>
      {tiers.map((x, i) => <div className="row tier" key={i}>
        <div className="grow"><label className="tiny" htmlFor={'th' + i}>{t('hours_before')}</label><input id={'th' + i} type="number" min="0" inputMode="numeric" value={x.hours_before} onChange={(e) => set(i, 'hours_before', e.target.value)} /></div>
        <div className="grow"><label className="tiny" htmlFor={'tp' + i}>{t('refund_pct')}</label><input id={'tp' + i} type="number" min="0" max="100" inputMode="numeric" value={x.refund_pct} onChange={(e) => set(i, 'refund_pct', e.target.value)} /></div>
        <button type="button" className="btn sm" onClick={() => setTiers(tiers.filter((_, j) => j !== i))} disabled={tiers.length <= 1} aria-label={t('remove_tier', { n: i + 1 })}><I.trash size={16} /></button></div>)}
      {tiers.length < 4 && <button type="button" className="btn sm" onClick={() => setTiers([...tiers, nextTier(tiers)])}><I.plus size={16} />{t('add_tier')} ({tiers.length}/4)</button>}
      {prob ? <div className="err-inline" role="alert">{prob}</div> : <div className="banner info small" role="status" style={{ marginTop: 8 }}><b>{t('attendees_see')}</b> {sum}.</div>}
    </fieldset>
  );
}

export default function Wizard() {
  const nav = useNavigate(); const { id } = useParams();
  const { requireLogin, showToast, loc, t } = useApp();
  const cityId = loc.city; const city = CITIES[cityId];
  const [hl, setHl] = useState(() => new Set()); const [tooLong, setTooLong] = useState(false); const [series, setSeries] = useState({ freq: 'none', count: 4, auto: false });
  const [s, setS] = useState(0); const [busy, setBusy] = useState(false);
  const reqDraft = !!id && (() => { try { return !!localStorage.getItem('chalo_reqdraft_' + id); } catch { return false; } })();
  const [f, setF] = useState(() => blank(cityId));
  const [photos, setPhotos] = useState([]); const [cover, setCover] = useState(0);
  const [bbox, setBbox] = useState(BOX[cityId] || BOX.blr);
  const [savedId, setSavedId] = useState(id || null); const [prev, setPrev] = useState(null); const [prevErr, setPrevErr] = useState('');
  const [restored, setRestored] = useState(false); const [noHost, setNoHost] = useState(false); const [geoBusy, setGeoBusy] = useState(false);
  const u = (k, v) => setF((o) => ({ ...o, [k]: v }));
  const STEPS = [t('wz_basics'), t('wz_photos'), t('wz_where'), t('wz_price'), t('wz_rules'), t('wz_review'), t('wz_preview')];
  useEffect(() => setTitle(t('create_plan')), [t]);
  useEffect(() => { get('/cities').then((d) => { const c = (d.cities || []).find((x) => x.id === cityId); if (c?.bbox) setBbox(c.bbox); }).catch(() => {}); get('/host/events').catch((e) => { if (e.status === 403 || e.status === 404) setNoHost(true); }); }, [cityId]);
  // draft restore (new plans only)
  useEffect(() => { if (id) return; const d = lsGet(DRAFT, null); if (d?.f && d.city === cityId) { setF({ ...blank(cityId), ...d.f }); if (d.photos?.length) { setPhotos(initPhotos(d.photos)); setCover(d.cover || 0); } setRestored(true); } }, []);
  useEffect(() => { if (id) return; const h = setTimeout(() => lsSet(DRAFT, { f, city: cityId, photos: photos.filter((p) => p.status === 'done').map((p) => p.url), cover }), 400); return () => clearTimeout(h); }, [f, photos, cover]);
  useEffect(() => {
    if (!id) return;
    get('/events/' + id).then((e) => {
      const dep = e.deposit || {}; const tiers = (e.refund_tiers || []).map((x) => ({ hours_before: x.hours_before, refund_pct: x.refund_pct }));
      setF((o) => ({ ...o, title: e.title, description: e.description || '', category: e.category, vibe_tags: (e.vibe_tags || []).filter((v) => v !== 'women-only'), area: e.area, loc_mode: e.location_source === 'custom' ? 'pin' : 'area', pin_area: e.location_source === 'custom' ? e.area : '', lat: e.location_source === 'custom' ? String(e.lat ?? '') : '', lng: e.location_source === 'custom' ? String(e.lng ?? '') : '',
        venue_name: e.venue_name || '', meeting_point: e.meeting_point || '', starts: e.starts_at ? isoToLocalInput(e.starts_at) : '', ends: e.ends_at ? isoToLocalInput(e.ends_at) : '', itinerary: e.itinerary?.length ? e.itinerary : o.itinerary, difficulty: e.difficulty || 'easy',
        what_to_bring: [].concat(e.what_to_bring || []).join(', '), rain_plan: e.rain_plan || '', price: (e.price_paise || 0) / 100, inclusions: [].concat(e.inclusions || []).join(', '), exclusions: [].concat(e.exclusions || []).join(', '),
        dep_mode: dep.mode || 'none', dep_amount: dep.mode === 'percent' ? dep.amount : (dep.amount || 0) / 100, dep_cap: (dep.cap || 0) / 100, min_seats: seatsOf(e).min || o.min_seats, max_seats: seatsOf(e).max || o.max_seats, join_mode: e.join_mode || 'auto', deadline: (e.decision_deadline || e.progress?.decision_deadline) ? isoToLocalInput(e.decision_deadline || e.progress.decision_deadline) : '', min_policy: e.min_policy || o.min_policy,
        tiers: tiers.length ? tiers : o.tiers, no_show: e.no_show_rule || 'forfeit', gender_rule: e.gender_rule || 'any', verified_only: !!e.require_verified_gender, gender_cap: e.max_pct_men || '', age_min: e.age_min || 18, chat_mode: e.chat_mode || 'open', emoji: e.cover?.emoji || o.emoji, gradient: Array.isArray(e.cover?.gradient) ? `linear-gradient(135deg,${e.cover.gradient[0]},${e.cover.gradient[1]})` : o.gradient }));
      if (e.photos?.length) { setPhotos(initPhotos(e.photos)); setCover(e.cover_photo_index || 0); }
    }).catch(() => {});
  }, [id]);

  const preset = city.areas.find((a) => a[0] === f.area) || city.areas[0];
  const lat = parseFloat(f.lat), lng = parseFloat(f.lng);
  const pinFilled = f.lat !== '' || f.lng !== '';
  const pinErr = f.loc_mode !== 'pin' ? '' : !pinFilled ? '' : !(isFinite(lat) && isFinite(lng)) ? t('pin_invalid') : (lat < bbox.min_lat || lat > bbox.max_lat || lng < bbox.min_lng || lng > bbox.max_lng) ? t('pin_outside', { city: city.name }) : '';
  const pinOk = f.loc_mode === 'pin' && pinFilled && !pinErr && f.pin_area.trim().length > 1;
  const locOk = f.loc_mode === 'area' || pinOk;
  const startsIso = f.starts ? localInputToIso(f.starts) : null;
  const startsPast = startsIso && new Date(startsIso) <= new Date();
  const dl = useMemo(() => {
    if (!startsIso) return { iso: null };
    const now = Date.now(), st = new Date(startsIso).getTime();
    if (f.deadline) { const d = new Date(localInputToIso(f.deadline)).getTime(); return { iso: new Date(d).toISOString(), manual: true, past: d <= now, late: d >= st, tight: st - d < 24 * 3600e3 }; }
    let d = st - 48 * 3600e3, note = '';
    if (d < now + 1800e3) { d = st - 24 * 3600e3; note = '24h'; }
    if (d < now + 1800e3) { d = now + (st - now) / 2; note = 'mid'; }
    return { iso: new Date(d).toISOString(), auto: true, note, past: d <= now };
  }, [f.deadline, f.starts]);
  const tierBad = tiersProblem(f.tiers.map((x) => ({ hours_before: +x.hours_before, refund_pct: +x.refund_pct })));
  const uploading = photos.some((p) => ['queued', 'resizing', 'uploading'].includes(p.status));
  const valid = [f.title.trim().length > 3, !uploading, !!f.starts && !startsPast && !!f.venue_name.trim() && !!f.meeting_point.trim() && locOk, f.price >= 0 && (f.dep_mode === 'none' || +f.dep_amount > 0), f.min_seats >= 2 && f.max_seats >= f.min_seats && !tierBad && !(dl.past || dl.late), true, true][s];
  const hints = [t('wz_h_title'), uploading ? t('wz_h_uploading') : '', startsPast ? t('wz_h_past') : !f.pin_area.trim() && f.loc_mode === 'pin' ? t('wz_h_pinarea') : t('wz_h_where'), t('wz_h_dep'), tierBad || (dl.past ? t('wz_h_dl_past') : dl.late ? t('wz_h_dl_late') : t('wz_h_seats'))];

  const donePhotos = photos.filter((p) => p.status === 'done');
  const payload = () => {
    const starts = localInputToIso(f.starts); const ends = f.ends ? localInputToIso(f.ends) : addH(starts, 3);
    const tags = [...f.vibe_tags]; if (f.gender_rule === 'women_only' && !tags.includes('women-only')) tags.push('women-only');
    const custom = f.loc_mode === 'pin';
    const body = { title: f.title, description: f.description, category: f.category, kind: 'group_threshold', city_id: cityId, area: custom ? f.pin_area.trim() : f.area, lat: custom ? +lat.toFixed(5) : preset[1], lng: custom ? +lng.toFixed(5) : preset[2], venue_name: f.venue_name, meeting_point: f.meeting_point,
      starts_at: starts, ends_at: ends, itinerary: f.itinerary.filter((i) => i.text), difficulty: f.difficulty, what_to_bring: f.what_to_bring, rain_plan: f.rain_plan, vibe_tags: tags,
      price_paise: Math.round(f.price * 100), inclusions: f.inclusions.split(',').map((x) => x.trim()).filter(Boolean), exclusions: f.exclusions.split(',').map((x) => x.trim()).filter(Boolean),
      deposit: f.dep_mode === 'none' ? { mode: 'none' } : { mode: f.dep_mode, amount: f.dep_mode === 'percent' ? +f.dep_amount : Math.round(f.dep_amount * 100), cap: f.dep_mode === 'percent' ? Math.round(f.dep_cap * 100) : 0 },
      min_seats: +f.min_seats, max_seats: +f.max_seats, join_mode: f.join_mode, decision_deadline: dl.iso, min_policy: f.min_policy,
      refund_tiers: f.tiers.map((x) => ({ hours_before: +x.hours_before, refund_pct: +x.refund_pct })), no_show_rule: f.no_show, gender_rule: f.gender_rule, require_verified_gender: f.gender_rule === 'women_only' && !!f.verified_only, max_pct_men: f.gender_cap ? +f.gender_cap : null, age_min: +f.age_min,
      first_timer_buddy: f.buddy, icebreakers: f.icebreaker && !f.vibe_tags.includes('no-icebreakers') ? ['What brought you here today?', 'Best plan you have done in this city?'] : [], chat_mode: f.chat_mode, cover: { emoji: f.emoji, gradient: hexPair(f.gradient), category: f.category },
      photos: donePhotos.map((p) => p.url), cover_photo_index: donePhotos.length ? Math.min(cover, donePhotos.length - 1) : null };
    return body;
  };
  const save = async () => {
    if (!(await requireLogin())) return null; setBusy(true);
    try { const body = payload(); const d = savedId ? await patch('/host/events/' + savedId, body) : await post('/host/events', body); const e = d.event || d; setSavedId(e.id); setBusy(false); const mw = (d.warnings || []).find((w) => w.code === 'CONTACT_MASKED'); if (mw) showToast(t('contact_masked_warn')); return e; }
    catch (e) { if (e.status === 413) { setTooLong(true); setS(0); } showToast(e.code === 'LOCATION_OUT_OF_CITY' ? t('pin_outside', { city: city.name }) : e.message, true); setBusy(false); return null; }
  };
  const toPreview = async () => {
    const e = await save(); if (!e) return; setPrev(null); setPrevErr(''); setS(6);
    get(`/host/events/${e.id}/attendee-preview`).then(setPrev).catch((x) => setPrevErr(x.message));
  };
  const publish = async (pub) => {
    const e = savedId ? { id: savedId } : await save(); if (!e) return; setBusy(true);
    try { if (pub) await post(`/host/events/${e.id}/publish`); localStorage.removeItem(DRAFT); try { localStorage.removeItem('chalo_reqdraft_' + e.id); } catch {} showToast(pub ? t('published_toast') : t('draft_saved')); const slug = prev?.event?.slug; nav(pub ? `/e/${slug || e.id}` : '/host'); }
    catch (x) { if (x.status === 413) setTooLong(true); showToast(x.message, true); } setBusy(false);
  };
  const saveDraft = async () => { const e = await save(); if (!e) return; localStorage.removeItem(DRAFT); showToast(t('draft_saved')); nav('/host'); };
  const useGeo = () => {
    if (!navigator.geolocation) return showToast(t('loc_unavailable'), true);
    setGeoBusy(true);
    navigator.geolocation.getCurrentPosition((p) => { setGeoBusy(false); setF((o) => ({ ...o, lat: p.coords.latitude.toFixed(5), lng: p.coords.longitude.toFixed(5) })); }, () => { setGeoBusy(false); showToast(t('loc_denied'), true); }, { timeout: 10000, maximumAge: 60000, enableHighAccuracy: true });
  };
  const applyPaste = (r) => {
    const d = r.draft || {}; const h = new Set(); const o = {}; const set = (k, v) => { if (v !== undefined && v !== null && v !== '') { o[k] = v; h.add(k); } };
    set('title', String(d.title || '').trim().slice(0, 90)); set('description', typeof d.description === 'string' ? d.description.slice(0, DESC_MAX) : d.description); if (CATS[d.category]) set('category', d.category);
    if (d.area && city.areas.some((a) => a[0] === d.area)) set('area', d.area);
    set('venue_name', d.venue_name); set('meeting_point', d.meeting_point);
    if (d.starts_at) set('starts', isoToLocalInput(d.starts_at)); if (d.ends_at) set('ends', isoToLocalInput(d.ends_at));
    if (d.price_paise != null) set('price', d.price_paise / 100); if (d.min_seats) set('min_seats', d.min_seats); if (d.max_seats) set('max_seats', d.max_seats);
    setF((x) => ({ ...x, ...o })); setHl(h);
  };
  const createSeries = async () => {
    if (!(await requireLogin())) return; setBusy(true);
    try { const body = payload(); const d = await post('/host/series', { ...body, freq: series.freq, count: series.count, auto_confirm: series.auto }); localStorage.removeItem(DRAFT); showToast(t('series_created', { n: (d.events || []).length || series.count })); nav('/host'); }
    catch (x) { if (x.status === 413) setTooLong(true); showToast(x.message, true); } setBusy(false);
  };
  const toggleVibe = (v) => u('vibe_tags', f.vibe_tags.includes(v) ? f.vibe_tags.filter((x) => x !== v) : [...f.vibe_tags, v]);
  const preview = { title: f.title, cover: { emoji: f.emoji, gradient: hexPair(f.gradient), category: f.category }, cover_photo: donePhotos[cover]?.url };
  const refundSum = tiersSummary(f.tiers.map((x) => ({ hours_before: +x.hours_before || 0, refund_pct: +x.refund_pct || 0 })));
  const moneyEv = { price_paise: Math.round(f.price * 100), deposit: f.dep_mode === 'none' ? { mode: 'none' } : { mode: f.dep_mode, amount: f.dep_mode === 'percent' ? +f.dep_amount : Math.round(f.dep_amount * 100), cap: Math.round(f.dep_cap * 100) } };
  const distC = pinOk ? haversine({ lat, lng }, { lat: city.lat, lng: city.lng }) : null;

  if (s === 6) {
    return (<>
      <header className="topbar"><button className="back" onClick={() => setS(5)} aria-label={t('back')}><I.back /></button><h1>{t('wz_preview')}</h1><span className="small muted">7/7</span></header>
      <div className="banner info small" style={{ margin: 12 }} role="status"><b>{t('preview_banner')}</b> {t('preview_note')}</div>
      {prevErr && <div className="banner bad" style={{ margin: 12 }} role="alert">{prevErr}</div>}
      {!prev && !prevErr && <div className="page"><div className="sk" style={{ height: 240 }} /></div>}
      {prev && <div className="preview-frame"><EventDetail previewEvent={prev.event} /></div>}
      {prev && <div className="page" style={{ paddingTop: 0 }}>
        {prev.missing_for_publish?.length > 0 && <div className="banner warn" role="alert" style={{ marginBottom: 10 }}><b>{t('missing_publish')}</b><ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{prev.missing_for_publish.map((m, i) => <li key={i}>{MISS[typeof m === 'string' ? m : m.field || m.message] || (typeof m === 'string' ? m : m.message || m.field)}</li>)}</ul></div>}
        <div className="stack-s"><button className="btn primary block" disabled={busy || prev.publishable === false} onClick={() => publish(true)}>{t('publish_plan')}</button><button className="btn block" onClick={() => setS(5)}>{t('keep_editing')}</button><button className="btn ghost block" disabled={busy} onClick={() => publish(false)}>{t('save_draft')}</button></div></div>}
    </>);
  }

  return (
    <>
      <header className="topbar"><button className="back" onClick={() => (s ? setS(s - 1) : nav('/host'))} aria-label={t('back')}><I.back /></button><h1>{STEPS[s]}</h1><span className="small muted">{s + 1}/7</span></header>
      <main className="page">
        <div className="stepdots" role="progressbar" aria-valuemin="1" aria-valuemax="7" aria-valuenow={s + 1} aria-label={t('wz_progress', { n: s + 1 })}>{STEPS.map((_, i) => <i key={i} className={i <= s ? 'on' : ''} />)}</div>
        {noHost && <div className="banner warn" role="alert" style={{ marginBottom: 12 }}>{t('need_host_profile')} <Link className="lnk" to="/host">{t('host_dash')}</Link></div>}
        {restored && s === 0 && !id && <div className="banner info small dismissable" style={{ marginBottom: 12 }}>{t('draft_restored')} <button className="lnk" style={{ border: 0, background: 'none', font: 'inherit', fontWeight: 600 }} onClick={() => { localStorage.removeItem(DRAFT); setF(blank(cityId)); setPhotos([]); setCover(0); setRestored(false); }}>{t('start_over')}</button></div>}
        {s === 0 && <>
          {!id && <SmartPaste onApply={applyPaste} />}
          {reqDraft && <div className="banner info small" role="status" style={{ display: 'block' }}><b>{t('rq_draft_prefill')}</b><div style={{ marginTop: 4 }}>{t('rq_reopen_note')}</div></div>}
          <Fld hl={hl.has('title')} l={t('f_title')} hint={reqDraft ? t('rq_locked') : undefined}><input value={f.title} onChange={(e) => u('title', e.target.value)} placeholder="Nandi Hills sunrise trek" maxLength={90} readOnly={reqDraft} /></Fld>
          <div className="field"><span className="f" id="catl" style={{ display: 'block', fontWeight: 600, fontSize: 13, marginBottom: 4 }}>{t('f_category')}</span><div className="chips wrapx" role="group" aria-labelledby="catl">{Object.entries(CATS).map(([k, c]) => <button key={k} type="button" className={'chip' + (f.category === k ? ' on' : '')} disabled={reqDraft && f.category !== k} aria-pressed={f.category === k} onClick={() => { u('category', k); u('emoji', c.e); }}><span aria-hidden="true">{c.e}</span> {catL(t, k)}</button>)}</div></div>
          <Fld hl={hl.has('description')} l={t('f_desc')} hint={t('f_desc_hint')} err={tooLong ? t('err_too_long_field', { max: DESC_MAX }) : undefined} cc={<CharCount value={f.description} max={DESC_MAX} />}><textarea value={f.description} maxLength={DESC_MAX} onChange={(e) => { setTooLong(false); u('description', e.target.value); }} style={{ minHeight: 130 }} /></Fld>
          <div className="field"><span id="vibel" style={{ display: 'block', fontWeight: 600, fontSize: 13, marginBottom: 4 }}>{t('f_vibe')}</span><div className="chips wrapx" role="group" aria-labelledby="vibel">{VIBES.filter((v) => v !== 'women-only').map((v) => <button key={v} type="button" className={'chip' + (f.vibe_tags.includes(v) ? ' on' : '')} aria-pressed={f.vibe_tags.includes(v)} onClick={() => toggleVibe(v)}>{v}</button>)}</div></div>
        </>}
        {s === 1 && <>
          <p className="small muted">{t('photos_intro')}</p>
          <PhotoUploader items={photos} setItems={setPhotos} cover={cover} setCover={setCover} />
          {photos.length === 0 && <>
            <h3 style={{ margin: '14px 0 6px' }}>{t('no_photos_cover')}</h3>
            <div style={{ marginBottom: 12 }}><div className="card"><Cover event={preview} noPhoto /></div></div>
            <Fld l={t('f_emoji')}><div className="chips wrapx">{EMOJI.map((m) => <button key={m} type="button" className={'chip' + (f.emoji === m ? ' on' : '')} aria-pressed={f.emoji === m} onClick={() => u('emoji', m)} aria-label={t('emoji') + ' ' + m}>{m}</button>)}</div></Fld>
            <Fld l={t('f_colours')}><div className="row wrap">{GRADS.map((g, i) => <button key={g} type="button" aria-label={`${t('colour')} ${i + 1}`} aria-pressed={f.gradient === g} onClick={() => u('gradient', g)} style={{ width: 48, height: 48, borderRadius: 12, background: g, border: f.gradient === g ? '4px solid var(--ink)' : '2px solid var(--ink)' }} />)}</div></Fld></>}
        </>}
        {s === 2 && <>
          <div className="field"><span id="locl" style={{ display: 'block', fontWeight: 600, fontSize: 13, marginBottom: 4 }}>{t('f_location')}</span>
            <div className="seg" role="radiogroup" aria-labelledby="locl">{[['area', t('loc_area')], ['pin', t('loc_pin')]].map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={f.loc_mode === k} className={f.loc_mode === k ? 'on' : ''} onClick={() => u('loc_mode', k)}>{l}</button>)}</div></div>
          {f.loc_mode === 'area' ? <Fld hl={hl.has('area')} l={t('f_area')}><select value={f.area} onChange={(e) => u('area', e.target.value)}>{city.areas.map((a) => <option key={a[0]}>{a[0]}</option>)}</select></Fld> : <div className="card pad stack-s" style={{ marginBottom: 12 }}>
            <p className="small muted" style={{ margin: 0 }}>{t('pin_help', { city: city.name })}</p>
            <button type="button" className="btn teal block" onClick={useGeo} disabled={geoBusy}><I.nav size={18} />{geoBusy ? t('finding_you') : t('use_my_location')}</button>
            <div className="row"><Fld l={t('f_lat')} err={pinErr && f.lat && !isFinite(lat) ? t('pin_invalid') : ''}><input inputMode="decimal" value={f.lat} onChange={(e) => u('lat', e.target.value.replace(/[^\d.\-]/g, ''))} placeholder="12.97160" /></Fld><Fld l={t('f_lng')}><input inputMode="decimal" value={f.lng} onChange={(e) => u('lng', e.target.value.replace(/[^\d.\-]/g, ''))} placeholder="77.59460" /></Fld></div>
            {pinErr && <div className="err-inline" role="alert">{pinErr}</div>}
            <Fld l={t('f_pin_area')} hint={t('f_pin_area_hint')}><input value={f.pin_area} onChange={(e) => u('pin_area', e.target.value)} placeholder="Near Lalbagh West Gate" maxLength={60} /></Fld>
            {pinOk && <div className="tiny muted">{t('approx_pin_note')}</div>}
            {pinOk && <div className="banner ok small" role="status"><I.pin size={14} /> {t('pin_ok', { km: distC.toFixed(1), city: city.name })} <a className="lnk" href={`https://www.google.com/maps?q=${lat},${lng}`} target="_blank" rel="noreferrer">{t('check_maps')}</a></div>}
          </div>}
          <Fld hl={hl.has('venue_name')} l={t('f_venue')}><input value={f.venue_name} onChange={(e) => u('venue_name', e.target.value)} /></Fld>
          <Fld hl={hl.has('meeting_point')} l={t('f_meeting')} hint={t('f_meeting_hint')}><input value={f.meeting_point} onChange={(e) => u('meeting_point', e.target.value)} /></Fld>
          <Fld hl={hl.has('starts')} l={t('f_starts')} err={startsPast ? t('wz_h_past') : ''}><input type="datetime-local" value={f.starts} onChange={(e) => u('starts', e.target.value)} /></Fld>
          <Fld l={t('f_ends')}><input type="datetime-local" value={f.ends} onChange={(e) => u('ends', e.target.value)} /></Fld>
          <div className="field"><span className="f" style={{ display: 'block', fontWeight: 600, fontSize: 13, marginBottom: 4 }}>{t('f_itinerary')}</span>{f.itinerary.map((it, i) => <div className="row" key={i} style={{ marginBottom: 6 }}><input style={{ width: 90 }} placeholder="5:30" aria-label={`${t('time')} ${i + 1}`} value={it.time} onChange={(e) => u('itinerary', f.itinerary.map((x, j) => (j === i ? { ...x, time: e.target.value } : x)))} /><input placeholder={t('what_happens')} aria-label={`${t('step')} ${i + 1}`} value={it.text} onChange={(e) => u('itinerary', f.itinerary.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} /></div>)}<button type="button" className="btn sm" onClick={() => u('itinerary', [...f.itinerary, { time: '', text: '' }])}>{t('add_step')}</button></div>
          <Fld l={t('f_difficulty')}><select value={f.difficulty} onChange={(e) => u('difficulty', e.target.value)}><option value="easy">{t('easy')}</option><option value="moderate">{t('moderate')}</option><option value="hard">{t('hard')}</option></select></Fld>
          <Fld l={t('f_bring')}><input value={f.what_to_bring} onChange={(e) => u('what_to_bring', e.target.value)} /></Fld>
          <Fld l={t('f_rain')}><input value={f.rain_plan} onChange={(e) => u('rain_plan', e.target.value)} /></Fld>
        </>}
        {s === 3 && <>
          <Fld hl={hl.has('price')} l={t('f_price')} hint={t('f_price_hint')}><input type="number" min="0" value={f.price} onChange={(e) => u('price', +e.target.value)} /></Fld>
          <Fld l={t('f_included')}><input value={f.inclusions} onChange={(e) => u('inclusions', e.target.value)} placeholder="Guide, breakfast" /></Fld>
          <Fld l={t('f_not_included')}><input value={f.exclusions} onChange={(e) => u('exclusions', e.target.value)} placeholder="Transport" /></Fld>
          <div className="field"><span id="depl" style={{ display: 'block', fontWeight: 600, fontSize: 13, marginBottom: 4 }}>{t('f_deposit')}</span>
            <div className="seg" role="radiogroup" aria-labelledby="depl">{[['none', t('dep_none')], ['fixed', t('dep_fixed')], ['percent', t('dep_percent')]].map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={f.dep_mode === k} className={f.dep_mode === k ? 'on' : ''} onClick={() => u('dep_mode', k)}>{l}</button>)}</div><div className="hint">{t('f_deposit_hint')}</div></div>
          {f.dep_mode !== 'none' && <div className="row"><Fld l={f.dep_mode === 'percent' ? t('f_dep_pct') : t('f_dep_amt')}><input type="number" min="0" value={f.dep_amount} onChange={(e) => u('dep_amount', +e.target.value)} /></Fld>{f.dep_mode === 'percent' && <Fld l={t('f_dep_cap')}><input type="number" value={f.dep_cap} onChange={(e) => u('dep_cap', +e.target.value)} /></Fld>}</div>}
          <div className="card pad"><div className="tiny muted">{t('attendees_see')}</div><div style={{ marginTop: 4 }}><Money e={moneyEv} block /></div></div>
        </>}
        {s === 4 && <>
          <div className="row"><Fld l={t('f_min_seats')} err={+f.min_seats < 2 ? t('wz_e_min') : ''}><input type="number" min="2" value={f.min_seats} onChange={(e) => u('min_seats', +e.target.value)} /></Fld><Fld l={t('f_max_seats')} err={+f.max_seats < +f.min_seats ? t('wz_e_max') : ''}><input type="number" min="2" value={f.max_seats} onChange={(e) => u('max_seats', +e.target.value)} /></Fld></div>
          {f.min_seats < 4 && <div className="banner warn" style={{ marginBottom: 12 }}>{t('min_seats_warn')}</div>}
          <div className="field"><span id="joinl" style={{ display: 'block', fontWeight: 600, fontSize: 13, marginBottom: 4 }}>{t('f_joining')}</span><div className="seg" role="radiogroup" aria-labelledby="joinl">{[['auto', t('join_instant')], ['approval', t('join_approval')]].map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={f.join_mode === k} className={f.join_mode === k ? 'on' : ''} onClick={() => u('join_mode', k)}>{l}</button>)}</div></div>
          <Fld l={t('f_deadline')} hint={f.deadline ? '' : t('f_deadline_hint', { when: dl.iso ? fmtDL(dl.iso) : '–' })} err={dl.past ? t('wz_h_dl_past') : dl.late ? t('wz_h_dl_late') : ''}><input type="datetime-local" value={f.deadline} onChange={(e) => u('deadline', e.target.value)} /></Fld>
          {dl.manual && dl.tight && !dl.past && !dl.late && <div className="banner warn small" style={{ marginBottom: 12 }}>{t('dl_tight')}</div>}
          <Fld l={t('f_min_policy')}><select value={f.min_policy} onChange={(e) => u('min_policy', e.target.value)}><option value="auto_cancel_refund">{t('pol_cancel')}</option><option value="extend">{t('pol_extend')}</option><option value="run_anyway">{t('pol_run')}</option></select></Fld>
          <TierEditor tiers={f.tiers} setTiers={(x) => u('tiers', x)} t={t} />
          <div className="field" style={{ marginTop: 12 }}><span id="nsl" style={{ display: 'block', fontWeight: 600, fontSize: 13, marginBottom: 4 }}>{t('f_noshow')}</span><div className="seg" role="radiogroup" aria-labelledby="nsl">{[['forfeit', t('forfeit')], ['refund', t('refund')]].map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={f.no_show === k} className={f.no_show === k ? 'on' : ''} onClick={() => u('no_show', k)}>{l}</button>)}</div></div>
          {f.no_show === 'forfeit' && <div className="hint" style={{ margin: '4px 0 10px' }}>{t('dispute_host_note')}</div>}
          <label className="check"><input type="checkbox" checked={f.gender_rule === 'women_only'} onChange={(e) => u('gender_rule', e.target.checked ? 'women_only' : 'any')} /><span>{t('women_only_plan_cb')}</span></label>
          {f.gender_rule === 'women_only' && <><label className="check"><input type="checkbox" checked={!!f.verified_only} onChange={(e) => u('verified_only', e.target.checked)} /><span>{t('f_verified_gender')}</span></label><div className="hint" style={{ marginTop: -4 }}>{t('f_verified_gender_help')}</div></>}
          <Fld l={t('f_max_men')} hint={t('f_max_men_hint')}><input type="number" min="50" max="100" value={f.gender_cap} onChange={(e) => u('gender_cap', e.target.value)} /></Fld>
          <Fld l={t('f_min_age')}><select value={f.age_min} onChange={(e) => u('age_min', e.target.value)}><option value="18">18+</option><option value="21">21+</option></select></Fld>
          <label className="check"><input type="checkbox" checked={f.buddy} onChange={(e) => u('buddy', e.target.checked)} /><span>{t('f_buddy')}</span></label>
          <label className="check"><input type="checkbox" checked={f.icebreaker} onChange={(e) => u('icebreaker', e.target.checked)} /><span>{t('f_icebreaker')}</span></label>
          <div className="field"><span id="chl" style={{ display: 'block', fontWeight: 600, fontSize: 13, marginBottom: 4 }}>{t('f_chat')}</span><div className="seg" role="radiogroup" aria-labelledby="chl">{[['open', t('chat_everyone')], ['announcement_only', t('chat_host_only')]].map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={f.chat_mode === k} className={f.chat_mode === k ? 'on' : ''} onClick={() => u('chat_mode', k)}>{l}</button>)}</div></div>
        </>}
        {s === 5 && <div className="stack">
          <div className="card"><Cover event={preview} /><div className="cbody"><h3>{f.title}</h3><p className="small muted" style={{ margin: 0 }}>{f.loc_mode === 'pin' ? f.pin_area : f.area} · {f.starts && fmtWhen(localInputToIso(f.starts))}</p></div></div>
          {photos.length > 0 && <div className="card pad"><b className="small">{plural(donePhotos.length, 'photo')}</b><div className="thumbs">{donePhotos.map((p, i) => <img key={p.key} src={p.preview || photoUrl(p.url)} alt={i === cover ? t('cover_photo') : t('photo_n', { n: i + 1, total: donePhotos.length })} className={i === cover ? 'cov' : ''} />)}</div></div>}
          <div className="card pad small stack-s">
            <div><b>{t('f_desc')}:</b><p style={{ whiteSpace: 'pre-line', margin: '2px 0 0' }}>{f.description || <span className="muted">{t('no_desc')}</span>}</p></div>
            <div><b>{t('rv_where')}:</b> {f.loc_mode === 'pin' ? `${f.pin_area} (${t('custom_pin')}: ${(+f.lat).toFixed(4)}, ${(+f.lng).toFixed(4)})` : f.area}{f.venue_name ? `, ${f.venue_name}` : ''}</div>
            <div><b>{t('rv_when')}:</b> {fmtWhen(localInputToIso(f.starts))}{f.ends ? ` ${t('to')} ${fmtWhen(localInputToIso(f.ends))}` : ''}</div>
            <div><b>{t('rv_deadline')}:</b> {dl.iso ? fmtDL(dl.iso) : '–'}{dl.auto ? ` (${t('auto')})` : ''}</div>
            <div><b>{t('rv_seats')}:</b> {t('rv_seats_val', { min: f.min_seats, max: f.max_seats })} · {f.join_mode === 'approval' ? t('join_approval') : t('join_instant')}</div>
            <div><b>{t('rv_money')}:</b> <Money e={moneyEv} /></div>
            <div><b>{t('rv_deposit')}:</b> {f.dep_mode === 'none' ? t('dep_none') : f.dep_mode === 'percent' ? t('dep_pct_val', { p: f.dep_amount, cap: rupees(f.dep_cap * 100) }) : rupees(f.dep_amount * 100)}{f.dep_mode !== 'none' ? ` · ${f.no_show === 'forfeit' ? t('no_show_forfeit') : t('no_show_refund')}` : ''}</div>
            <div><b>{t('rv_refund')}:</b> {refundSum}.</div>
            <div><b>{t('rv_if_min')}:</b> {({ auto_cancel_refund: t('pol_cancel'), extend: t('pol_extend'), run_anyway: t('pol_run') })[f.min_policy]}</div>
            <div><b>{t('rv_rules')}:</b> {f.gender_rule === 'women_only' ? `${t('women_only')}${f.verified_only ? ' (' + t('verified_only_tag').toLowerCase() + ')' : ''}, ` : ''}{f.age_min}+{f.gender_cap ? `, ${t('max_men', { p: f.gender_cap })}` : ''}</div>
          </div>
          <LintNudges draft={{ title: f.title, description: f.description, price_paise: Math.round(f.price * 100), starts_at: startsIso, category: f.category, min_seats: +f.min_seats, max_seats: +f.max_seats }} />
          {!id && !savedId && <SeriesOptions value={series} onChange={setSeries} />}
          {series.freq !== 'none' && !id && !savedId && <button className="btn primary block" disabled={busy} onClick={createSeries}>{busy ? t('saving') : t('series_create', { n: series.count })}</button>}
          {(series.freq === 'none' || id || savedId) && <button className="btn primary block" disabled={busy} onClick={toPreview}>{busy ? t('saving') : t('see_as_attendee')}</button>}
          <button className="btn block" disabled={busy} onClick={saveDraft}>{t('save_draft')}</button>
        </div>}
        {s < 5 && <button className="btn primary block" style={{ marginTop: 14 }} disabled={!valid} onClick={() => setS(s + 1)}>{t('next')}</button>}
        {s < 5 && !valid && hints[s] && <div className="hint" role="status">{hints[s]}</div>}
      </main>
    </>
  );
}
