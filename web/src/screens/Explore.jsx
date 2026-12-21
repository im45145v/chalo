import logoUrl from '../assets/logo.svg';
import logoDark from '../assets/logo-dark.svg';
import { useEffect, useState, useCallback, lazy, Suspense } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApp } from '../ctx.jsx';
import { get, arr, swr } from '../api.js';
import { I } from '../icons.jsx';
import { EventCard, Skeleton, Sheet, Empty, Rings, Cover, Progress } from '../components.jsx';
import { catL, progOf, CATS, VIBES, CITIES, haversine, setTitle, fmtWhen, price } from '../util.js';

const RADII = [2, 5, 10, 25, 50];
const Shelves = lazy(() => import('../r5/Small.jsx'));
const CommunityPicker = lazy(() => import('../r5/Boards.jsx').then((m) => ({ default: m.CommunityPicker })));
const AskSheet = lazy(() => import('../r5/Boards.jsx').then((m) => ({ default: m.AskSheet })));
const TOD = { work: { micro_plan: 1, after: '18:00', before: '21:00', weekday: 1 }, morning: { after: '05:00', before: '12:00' }, afternoon: { after: '12:00', before: '17:00' }, evening: { after: '17:00', before: '22:00' } };
const NL_KEY = { max_price: 'rq_upto' };

function NearSheet({ onClose }) {
  const { loc, setLoc, city, showToast, user, patchMe, t } = useApp();
  const [r, setR] = useState(loc.radius || 10);
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState(!loc.lat);
  const useGeo = () => {
    if (!navigator.geolocation) { setPick(true); return showToast(t('loc_unavailable'), true); }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (p) => { setBusy(false); setLoc({ lat: +p.coords.latitude.toFixed(2), lng: +p.coords.longitude.toFixed(2), areaName: t('your_location'), near: true }); setPick(false); },
      () => { setBusy(false); setPick(true); showToast(t('loc_denied'), true); },
      { timeout: 8000, maximumAge: 600000 });
  };
  const done = () => { setLoc({ radius: r, near: !!loc.lat }); if (user && loc.lat) patchMe({ home_lat: loc.lat, home_lng: loc.lng, notify_radius_km: user.notify_radius_km }).catch(() => {}); onClose(); };
  return (
    <Sheet title={t('plans_near_me')} onClose={onClose}>
      <p className="small muted">{t('loc_privacy')}</p>
      <Rings radius={r || 50} />
      <div className="chips" role="group" aria-label={t('radius')}>
        {RADII.map((k) => <button key={k} className={'chip' + (r === k ? ' on' : '')} aria-pressed={r === k} onClick={() => setR(k)}>{k} km</button>)}
        <button className={'chip' + (r === 0 ? ' on' : '')} aria-pressed={r === 0} onClick={() => setR(0)}>{t('anywhere')}</button>
      </div>
      <input type="range" min="1" max="50" value={r || 50} onChange={(e) => setR(+e.target.value)} aria-label={t('radius_km')} />
      <div className="small" style={{ margin: '8px 0' }}>{loc.lat ? <>{t('centre')}: <b>{loc.areaName}</b> <button className="chip" style={{ marginLeft: 6 }} onClick={() => setPick(true)}>{t('change')}</button></> : t('set_centre')}</div>
      {pick && (
        <div className="stack-s">
          <button className="btn teal block" onClick={useGeo} disabled={busy}><I.nav size={18} />{busy ? t('finding_you') : t('use_my_location')}</button>
          <div className="small muted">{t('or_pick_area', { city: city.name })}</div>
          <div className="chips wrapx">{city.areas.map(([n, la, ln]) => <button key={n} className="chip" onClick={() => { setLoc({ lat: la, lng: ln, areaName: n }); setPick(false); }}>{n}</button>)}</div>
        </div>
      )}
      <div className="sticky-cta"><button className="btn primary block" onClick={done}>{r === 0 ? t('show_whole_city') : t('show_within', { r })}</button></div>
    </Sheet>
  );
}

function Shortlist({ events }) {
  const { t } = useApp();
  const [i, setI] = useState(0);
  const [saved, setSaved] = useState(() => { try { return JSON.parse(localStorage.getItem('chalo_short') || '[]'); } catch { return []; } });
  const e = events[i];
  const save = () => { const n = [...new Set([...saved, e.id])]; setSaved(n); localStorage.setItem('chalo_short', JSON.stringify(n)); setI(i + 1); };
  if (!e) return <Empty emoji="📌" text={t('all_caught_up', { n: saved.length })}><p className="muted small">{t('saving_free')}</p><button className="btn" onClick={() => setI(0)}>{t('start_again')}</button></Empty>;
  return (
    <div className="stack">
      <div className="small muted">{t('saved_mode', { i: i + 1, n: events.length })}</div>
      <div className="shortcard"><Cover event={e} big /><div className="cbody"><h2>{e.title}</h2><div className="small muted">{fmtWhen(e.starts_at)} · {e.area} · {price(e, t)}</div><Progress p={progOf(e)} compact /><Link className="small lnk" to={`/e/${e.slug || e.id}`}>{t('see_details')}</Link></div></div>
      <div className="row"><button className="btn grow" onClick={() => setI(i + 1)}>{t('skip')}</button><button className="btn primary grow" onClick={save}>{t('save_later')}</button></div>
    </div>
  );
}

/** Suggestions shown when a search/filter has no results. */
function NoResults({ sug, women, clearAll, setVibe, setLoc, loc, setQ, setCat, setWhen, onAsk }) {
  const { t } = useApp();
  const [near, setNear] = useState(null);
  const ids = sug?.nearest_matches || [];
  useEffect(() => { let off = false; if (!ids.length) return; Promise.all(ids.slice(0, 3).map((id) => get('/events/' + id).then((d) => d.event || d).catch(() => null))).then((l) => !off && setNear(l.filter(Boolean))); return () => { off = true; }; }, [ids.join(',')]);
  return (
    <div className="stack">
      <Empty text={sug?.message || t('no_matches')}>
        <div className="row wrap" style={{ justifyContent: 'center' }}>
          <button className="btn teal" onClick={onAsk}>{t('rq_nothing_ask')}</button>
          {sug?.widen_radius_km && <button className="btn primary" onClick={() => setLoc({ radius: sug.widen_radius_km, near: true })}>{t('widen_to', { r: sug.widen_radius_km })}</button>}
          {sug?.dropped_filter && <button className="btn" onClick={() => { const f = sug.dropped_filter; if (f === 'vibe') setVibe(''); else if (f === 'category') setCat(''); else if (f === 'when') setWhen(''); else if (f === 'q') setQ(''); else clearAll(); }}>{t('drop_filter', { f: sug.dropped_filter })}</button>}
          {sug?.alternative_vibe && <button className="btn" onClick={() => setVibe(sug.alternative_vibe)}>{t('try_vibe', { v: sug.alternative_vibe })}</button>}
          <button className="btn" onClick={clearAll}>{t('clear_filters')}</button>
          <Link className="btn" to="/host/new">{t('host_a_plan')}</Link>
        </div>
      </Empty>
      {women?.count > 0 && <button className="banner women-ban" onClick={() => { setVibe('women-only'); if (women.nearest_km) setLoc({ radius: Math.min(50, Math.ceil(women.nearest_km)), near: true }); }}><b>{t('women_nearby', { n: women.count, km: women.nearest_km != null ? Math.ceil(women.nearest_km) : '?' })}</b><span className="small"> {t('tap_to_see')}</span></button>}
      {near?.length > 0 && <section><h2 style={{ marginBottom: 8 }}>{t('nearest_plans')}</h2><div className="stack">{near.map((e) => <EventCard key={e.id} e={e} />)}</div></section>}
    </div>
  );
}

export default function Explore() {
  const { loc, setLoc, city, t, theme, notifs } = useApp();
  const [when, setWhen] = useState('');
  const [cat, setCat] = useState('');
  const [vibe, setVibe] = useState('');
  const [q, setQ] = useState('');
  const [items, setItems] = useState(null);
  const [extra, setExtra] = useState({});
  const [stale, setStale] = useState(false);
  const [err, setErr] = useState('');
  const [nearOpen, setNearOpen] = useState(false);
  const [citySheet, setCitySheet] = useState(false);
  const [short, setShort] = useState(false);
  const [tod, setTod] = useState(''); const [wh, setWh] = useState(false); const [comm, setComm] = useState(null); const [shelf, setShelf] = useState('');
  const [nlOpen, setNlOpen] = useState(false); const [commOpen, setCommOpen] = useState(false); const [askOpen, setAskOpen] = useState(false); const [nlx, setNlx] = useState({ applied: [], unmatched: [] }); const [fz, setFz] = useState(null);
  const nav = useNavigate();
  const WHEN = [['', t('any_day')], ['today', t('today')], ['tomorrow', t('tomorrow')], ['weekend', t('weekend')], ['next', t('next_week')]];
  useEffect(() => setTitle(t('explore_title')), [t]);
  const load = useCallback(() => {
    setErr('');
    const params = { when, category: cat, vibe, city: loc.city, ...(TOD[tod] || {}), ...(wh ? { women_hosted: 1 } : {}), ...(comm ? { community: comm.slug } : {}), ...(shelf ? { collection: shelf } : {}) };
    if (fz) { fz.applied.forEach((a) => { if (a.key !== 'vibe_hint') params[a.key] = a.value; }); if (fz.q) params.q = fz.q; } else if (q) params.nl = q;
    if (loc.lat) Object.assign(params, { lat: loc.lat, lng: loc.lng });
    if (loc.near && loc.lat) Object.assign(params, { radius_km: loc.radius || undefined, sort: 'distance' });
    const plain = !when && !cat && !vibe && !q && !loc.lat && !tod && !wh && !comm && !shelf;
    const key = 'ex_' + JSON.stringify(params);
    const apply = (d, cached) => {
      let l = arr(d, 'events');
      l = l.map((e) => (e.distance_km == null && loc.lat && e.lat != null ? { ...e, distance_km: haversine(loc, e) } : e));
      if (loc.near && loc.radius) l = l.filter((e) => e.distance_km == null || e.distance_km <= loc.radius);
      setItems(l); setStale(!!cached); setExtra({ suggestions: d.suggestions, women: d.women_only_nearby });
      if (!cached) setNlx((o) => (JSON.stringify(o.applied) === JSON.stringify(d.applied_filters || []) ? o : { ...o, applied: d.applied_filters || [], unmatched: d.nl?.unmatched || [] }));
    };
    // first paint: use the request the HTML shell already started, then keep SWR cache fresh
    const pre = plain && window.__pre && window.__pre.city === loc.city ? window.__pre : null;
    if (pre) { window.__pre = null; try { const c = JSON.parse(localStorage.getItem('chalo_c_' + key) || 'null'); if (c) apply(c, true); } catch {} pre.p.then((d) => { if (!d) throw 0; try { localStorage.setItem('chalo_c_' + key, JSON.stringify(d)); } catch {} apply(d, false); }).catch(() => swr('/events', params, key, apply, { skipCache: true }).catch((e) => { setErr(e.message); setItems((o) => o || []); })); return; }
    swr('/events', params, key, apply).catch((e) => { setErr(e.status === 0 ? t('offline_msg') : e.message); setItems((o) => o || []); });
  }, [when, cat, vibe, q, loc, t, tod, wh, comm, shelf, fz]);
  useEffect(() => { const h = setTimeout(load, q ? 250 : 0); return () => clearTimeout(h); }, [load]);
  const nearOn = loc.near && loc.lat; const shelfName = shelf ? shelf.replace(/-/g, ' ') : '';
  const nlApplied = (fz ? fz.applied : nlx.applied).filter((a) => a.key !== 'city');
  const activeN = [when, cat, vibe, nearOn, tod, wh, comm, shelf].filter(Boolean).length + (q ? Math.max(1, nlApplied.length + ((fz ? (fz.q ? 1 : 0) : (nlx.unmatched || []).length ? 1 : 0))) : 0);
  const clearAll = () => { setCat(''); setVibe(''); setWhen(''); setQ(''); setLoc({ near: false }); setTod(''); setWh(false); setComm(null); setShelf(''); setNlx({ applied: [], unmatched: [] }); setFz(null); };
  return (
    <>
      <header className="topbar">
        <img src={theme === 'dark' ? logoDark : logoUrl} alt="Chalo" height="34" width="96" style={{ height: 34 }} />
        <button className="citybtn" onClick={() => setCitySheet(true)} aria-label={city.name + ', ' + t('change_city')}>{city.name}<I.caret size={16} /></button>
        <span className="grow" />
        <button className="bell" onClick={() => nav('/inbox')} aria-label={t('notifications') + (notifs?.unread ? ', ' + t('n_unread', { n: notifs.unread }) : '')}><I.bell size={24} />{notifs?.unread > 0 && <span className="badge" aria-hidden="true">{notifs.unread}</span>}</button>
        <button className="chip" onClick={() => setShort(!short)} aria-pressed={short} aria-label={short ? t('back_to_list') : t('saved_plans')} style={{ gap: 6, padding: '0 12px' }}>{short ? <I.list size={18} /> : <I.bookmark size={18} />}<span className="hide-xs">{short ? t('list') : t('saved')}</span></button>
      </header>
      <main className="page">
        <p className="small muted" style={{ margin: '2px 0 6px' }}>{t('safety')}</p>
        <Link to="/requests" className="reqchip"><span aria-hidden="true">🙋</span><span className="grow"><b>{t('rq_explore_h')}</b> <span className="small">{t('rq_explore_sub')}</span></span><I.caret size={14} style={{ transform: 'rotate(-90deg)' }} /></Link>
        <div className="fademask"><div className="chips" role="group" aria-label={t('when')}>{WHEN.map(([v, l]) => <button key={v} className={'chip' + (when === v ? ' on' : '')} aria-pressed={when === v} onClick={() => setWhen(v)}>{l}</button>)}{[['work', t('after_work')], ['morning', t('tod_morning')], ['afternoon', t('tod_afternoon')], ['evening', t('tod_evening')]].map(([k, l]) => <button key={k} className={'chip' + (tod === k ? ' on' : '')} aria-pressed={tod === k} onClick={() => setTod(tod === k ? '' : k)}>{l}</button>)}</div></div>
        <div className="fademask"><div className="chips" role="group" aria-label={t('filters')}>
          <button className={'chip' + (nearOn ? ' on' : '')} aria-pressed={!!nearOn} onClick={() => setNearOpen(true)}><I.nav size={16} />{nearOn ? t('within_km', { r: loc.radius }) : t('nearme')}</button>
          <button className={'chip women' + (vibe === 'women-only' ? ' on' : '')} aria-pressed={vibe === 'women-only'} onClick={() => setVibe(vibe === 'women-only' ? '' : 'women-only')}>{vibe === 'women-only' && <I.tick size={14} />}{t('women_only')}</button>
          <button className={'chip' + (wh ? ' on' : '')} aria-pressed={wh} onClick={() => setWh(!wh)} title={t('women_hosted_note')}>{wh && <I.tick size={14} />}{t('women_hosted')}</button>
          <button className={'chip' + (comm ? ' on' : '')} aria-pressed={!!comm} onClick={() => setCommOpen(true)}>{comm ? comm.name : t('comm_title')}</button>
          {Object.entries(CATS).map(([k, c]) => <button key={k} className={'chip' + (cat === k ? ' on' : '')} aria-pressed={cat === k} onClick={() => setCat(cat === k ? '' : k)}><span aria-hidden="true">{c.e}</span>{catL(t, k)}</button>)}
          {VIBES.filter((v) => v !== 'women-only').map((v) => <button key={v} className={'chip' + (vibe === v ? ' on' : '')} aria-pressed={vibe === v} onClick={() => setVibe(vibe === v ? '' : v)}>{v}</button>)}
        </div></div>
        {wh && <div className="tiny muted" style={{ margin: '0 2px 6px' }}>{t('women_hosted_note')}</div>}
        {!short && <Suspense fallback={null}><Shelves city={loc.city} current={shelf} onPick={setShelf} /></Suspense>}
        {activeN > 0 && <div className="row between small" style={{ margin: '0 2px 6px' }}><span><b>{activeN}</b> {t(activeN > 1 ? 'filters_on' : 'filter_on')}{items ? ` · ${t(items.length === 1 ? 'n_plans_1' : 'n_plans', { n: items.length })}` : ''}</span><button className="lnk" style={{ border: 0, background: 'none', font: 'inherit', fontWeight: 600 }} onClick={clearAll}>{t('clear_all')}</button></div>}
        <input type="search" value={q} onChange={(e) => { setQ(e.target.value); setFz(null); }} placeholder={t('search_vibe_ph', { area: city.areas[0][0] })} aria-label={t('search')} style={{ marginBottom: 8 }} />
        {q && nlApplied.length > 0 && <button className="nlsum" aria-expanded={nlOpen} onClick={() => setNlOpen(!nlOpen)}><b>{t('nl_understood', { n: nlApplied.length })}</b> <span>{nlApplied.map((a) => a.label).join(' · ')}</span><I.caret size={14} /></button>}
        {q && nlOpen && nlApplied.length > 0 && <div className="chips wrapx" role="group" aria-label={t('applied_filters')} style={{ marginBottom: 8 }}>{nlApplied.map((a) => <button key={a.key + a.value} className="chip on" onClick={() => setFz({ applied: (fz ? fz.applied : nlx.applied).filter((x) => x !== a), q: (nlx.unmatched || []).join(' ') })} aria-label={t('remove_filter', { f: a.label })}>{a.label}<I.x size={14} /></button>)}</div>}
        {err && <div className="banner bad" role="alert" style={{ marginBottom: 10 }}>{err} <button className="chip" onClick={load}>{t('retry')}</button></div>}
        {stale && items && !err && <div className="tiny muted" style={{ marginBottom: 6 }} role="status">{t('updating')}</div>}
        {items === null ? <Skeleton cards n={3} /> : items.length === 0 ? (
          (cat || vibe || when || q || nearOn || tod || wh || comm || shelf)
            ? <NoResults onAsk={() => setAskOpen(true)}  sug={extra.suggestions} women={extra.women} clearAll={clearAll} setVibe={setVibe} setLoc={setLoc} loc={loc} setQ={setQ} setCat={setCat} setWhen={setWhen} />
            : <Empty text={t('empty')}><Link className="btn primary" to="/host/new">{t('host_a_plan')}</Link><button className="btn" onClick={() => setAskOpen(true)}>{t('rq_nothing_ask')}</button></Empty>
        ) : short ? <Shortlist events={items} /> : <div className="stack">{items.map((e) => <EventCard key={e.id} e={e} />)}</div>}
      </main>
      {commOpen && <Suspense fallback={null}><CommunityPicker current={comm?.slug} onPick={(c) => setComm(c || null)} onClose={() => setCommOpen(false)} /></Suspense>}
      {askOpen && <Suspense fallback={null}><AskSheet seed={{ title: q || shelfName || (cat ? catL(t, cat) : '') || '' }} onClose={() => setAskOpen(false)} /></Suspense>}
      {nearOpen && <NearSheet onClose={() => setNearOpen(false)} />}
      {citySheet && <Sheet title={t('choose_city')} onClose={() => setCitySheet(false)}><div className="stack-s">{Object.values(CITIES).map((c) => <button key={c.id} className={'btn block' + (loc.city === c.id ? ' primary' : '')} aria-pressed={loc.city === c.id} onClick={() => { setLoc({ city: c.id, near: false, lat: null, lng: null, areaName: null }); setCitySheet(false); }}>{c.name}</button>)}</div></Sheet>}
    </>
  );
}
