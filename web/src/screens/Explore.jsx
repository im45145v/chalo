import logoUrl from '../assets/logo.svg';
import logoDark from '../assets/logo-dark.svg';
import { useEffect, useState, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApp } from '../ctx.jsx';
import { get, arr, post } from '../api.js';
import { I } from '../icons.jsx';
import { EventCard, Skeleton, Sheet, Empty, Rings, Cover, Progress, Pills } from '../components.jsx';
import { CATS, VIBES, CITIES, haversine, setTitle, fmtWhen, price } from '../util.js';

const WHEN = [['', 'Any day'], ['today', 'Aaj'], ['tomorrow', 'Kal'], ['weekend', 'Weekend'], ['next', 'Next week']];
const RADII = [2, 5, 10, 25, 50];

function NearSheet({ onClose }) {
  const { loc, setLoc, city, showToast, user, patchMe } = useApp();
  const [r, setR] = useState(loc.radius || 10);
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState(!loc.lat);
  const useGeo = () => {
    if (!navigator.geolocation) { setPick(true); return showToast('Location not available. Pick your area.', true); }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (p) => { setBusy(false); setLoc({ lat: +p.coords.latitude.toFixed(2), lng: +p.coords.longitude.toFixed(2), areaName: 'Your location', near: true }); setPick(false); },
      () => { setBusy(false); setPick(true); showToast('No location access. Pick your area instead.', true); },
      { timeout: 8000, maximumAge: 600000 });
  };
  const done = () => { setLoc({ radius: r, near: !!loc.lat }); if (user && loc.lat) patchMe({ home_lat: loc.lat, home_lng: loc.lng, notify_radius_km: user.notify_radius_km }).catch(() => {}); onClose(); };
  return (
    <Sheet title="Plans near me" onClose={onClose}>
      <p className="small muted">Your location stays on your device. We round it to about 1 km and never show it to anyone.</p>
      <Rings radius={r || 50} />
      <div className="chips" role="group" aria-label="Radius">
        {RADII.map((k) => <button key={k} className={'chip' + (r === k ? ' on' : '')} onClick={() => setR(k)}>{k} km</button>)}
        <button className={'chip' + (r === 0 ? ' on' : '')} onClick={() => setR(0)}>Anywhere in city</button>
      </div>
      <input type="range" min="1" max="50" value={r || 50} onChange={(e) => setR(+e.target.value)} aria-label="Radius in km" />
      <div className="small" style={{ margin: '8px 0' }}>{loc.lat ? <>Centre: <b>{loc.areaName}</b> <button className="chip" style={{ minHeight: 44, marginLeft: 6 }} onClick={() => setPick(true)}>Change</button></> : 'Set a centre point'}</div>
      {pick && (
        <div className="stack-s">
          <button className="btn teal block" onClick={useGeo} disabled={busy}><I.nav size={18} />{busy ? 'Finding you…' : 'Use my location'}</button>
          <div className="small muted">Or pick an area in {city.name}</div>
          <div className="chips" style={{ flexWrap: 'wrap' }}>{city.areas.map(([n, la, ln]) => <button key={n} className="chip" onClick={() => { setLoc({ lat: la, lng: ln, areaName: n }); setPick(false); }}>{n}</button>)}</div>
        </div>
      )}
      <button className="btn primary block" style={{ marginTop: 12 }} onClick={done}>{r === 0 ? 'Show whole city' : `Show plans within ${r} km`}</button>
    </Sheet>
  );
}

function Shortlist({ events }) {
  const [i, setI] = useState(0);
  const [saved, setSaved] = useState(() => JSON.parse(localStorage.getItem('chalo_short') || '[]'));
  const e = events[i];
  const save = () => { const n = [...new Set([...saved, e.id])]; setSaved(n); localStorage.setItem('chalo_short', JSON.stringify(n)); setI(i + 1); };
  if (!e) return <Empty emoji="📌" text={`All caught up. ${saved.length} saved.`}><p className="muted small">Saving is free and never pays. Open Plans to decide later.</p><button className="btn" onClick={() => setI(0)}>Start again</button></Empty>;
  return (
    <div className="stack">
      <div className="small muted">Saved-for-later mode · {i + 1} of {events.length}. Saving never costs anything.</div>
      <div className="shortcard"><Cover event={e} big /><div className="cbody"><h2>{e.title}</h2><div className="small muted">{fmtWhen(e.starts_at)} · {e.area} · {price(e)}</div><Progress p={e.progress} compact /><Link className="small" to={`/e/${e.slug || e.id}`}>See full details</Link></div></div>
      <div className="row"><button className="btn grow" onClick={() => setI(i + 1)}>Skip</button><button className="btn primary grow" onClick={save}>Save for later</button></div>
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
  const [err, setErr] = useState('');
  const [nearOpen, setNearOpen] = useState(false);
  const [citySheet, setCitySheet] = useState(false);
  const [short, setShort] = useState(false);
  const nav = useNavigate();
  useEffect(() => setTitle('Explore plans'), []);
  const load = useCallback(() => {
    setErr('');
    const params = { when, category: cat, vibe, q, city: loc.city };
    if (loc.lat) Object.assign(params, { lat: loc.lat, lng: loc.lng });
    if (loc.near && loc.lat) Object.assign(params, { radius_km: loc.radius || undefined, sort: 'distance' });
    get('/events', params).then((d) => {
      let l = arr(d, 'events');
      l = l.map((e) => (e.distance_km == null && loc.lat && e.lat != null ? { ...e, distance_km: haversine(loc, e) } : e));
      if (loc.near && loc.radius) l = l.filter((e) => e.distance_km == null || e.distance_km <= loc.radius);
      setItems(l);
    }).catch((e) => { setErr(e.message); setItems([]); });
  }, [when, cat, vibe, q, loc]);
  useEffect(() => { setItems(null); const h = setTimeout(load, q ? 250 : 0); return () => clearTimeout(h); }, [load]);
  const nearOn = loc.near && loc.lat;
  const activeN = [when, cat, vibe, q, nearOn].filter(Boolean).length;
  const clearAll = () => { setCat(''); setVibe(''); setWhen(''); setQ(''); setLoc({ near: false }); };
  return (
    <>
      <header className="topbar">
        <img src={theme === 'dark' ? logoDark : logoUrl} alt="Chalo" height="34" style={{ height: 34 }} />
        <button className="citybtn" onClick={() => setCitySheet(true)} aria-label="Change city">{city.name}<I.caret size={16} /></button>
        <span className="grow" />
        <button className="bell" onClick={() => nav('/inbox')} aria-label={`Notifications${notifs?.unread ? `, ${notifs.unread} unread` : ''}`}><I.bell size={24} />{notifs?.unread > 0 && <span className="badge">{notifs.unread}</span>}</button>
        <button className="chip" onClick={() => setShort(!short)} aria-pressed={short} aria-label={short ? 'Back to list' : 'Saved plans'} style={{ gap: 6, padding: '0 12px' }}>{short ? <I.list size={18} /> : <I.bookmark size={18} />}<span className="hide-xs">{short ? 'List' : 'Saved'}</span></button>
      </header>
      <main className="page">
        <p className="small muted" style={{ margin: '2px 0 6px' }}>Group activities only. No dating, no DMs from strangers.</p>
        <div className="fademask"><div className="chips" role="group" aria-label="When">{WHEN.map(([v, l]) => <button key={v} className={'chip' + (when === v ? ' on' : '')} aria-pressed={when === v} onClick={() => setWhen(v)}>{l}</button>)}</div></div>
        <div className="fademask"><div className="chips" role="group" aria-label="Filters">
          <button className={'chip' + (nearOn ? ' on' : '')} onClick={() => setNearOpen(true)}><I.nav size={16} />{nearOn ? `Within ${loc.radius} km` : t('nearme')}</button>
          {Object.entries(CATS).map(([k, c]) => <button key={k} className={'chip' + (cat === k ? ' on' : '')} onClick={() => setCat(cat === k ? '' : k)}><span aria-hidden="true">{c.e}</span>{c.label}</button>)}
          {VIBES.map((v) => <button key={v} className={'chip' + (vibe === v ? ' on' : '')} onClick={() => setVibe(vibe === v ? '' : v)}>{v}</button>)}
        </div></div>
        {activeN > 0 && <div className="row between small" style={{ margin: '0 2px 6px' }}><span><b>{activeN}</b> filter{activeN > 1 ? 's' : ''} on{items ? ` · ${items.length} plans` : ''}</span><button className="lnk" style={{ border: 0, background: 'none', font: 'inherit', fontWeight: 600 }} onClick={clearAll}>Clear all</button></div>}
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search treks, pottery, board games…" aria-label="Search" style={{ marginBottom: 12 }} />
        {err && <div className="banner bad" role="alert" style={{ marginBottom: 10 }}>{err} <button className="chip" onClick={load}>Retry</button></div>}
        {items === null ? <Skeleton /> : items.length === 0 ? (
          <Empty text={t('empty')}><div className="row" style={{ justifyContent: 'center' }}><Link className="btn primary" to="/host/new">Host a plan</Link>{(cat || vibe || when || q || nearOn) && <button className="btn" onClick={clearAll}>Clear filters</button>}</div></Empty>
        ) : short ? <Shortlist events={items} /> : <div className="stack">{items.map((e) => <EventCard key={e.id} e={e} />)}</div>}
      </main>
      {nearOpen && <NearSheet onClose={() => setNearOpen(false)} />}
      {citySheet && <Sheet title="Choose city" onClose={() => setCitySheet(false)}><div className="stack-s">{Object.values(CITIES).map((c) => <button key={c.id} className={'btn block' + (loc.city === c.id ? ' primary' : '')} onClick={() => { setLoc({ city: c.id, near: false, lat: null, lng: null, areaName: null }); setCitySheet(false); }}>{c.name}</button>)}</div></Sheet>}
    </>
  );
}
