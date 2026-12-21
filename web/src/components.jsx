import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { useApp } from './ctx.jsx';
import { coverVariant, safeGradient } from './assets/covers.js';
import qrcode from 'qrcode-generator';
import { Link } from 'react-router-dom';
import { CatIcon, I } from './icons.jsx';
import { SeasonOverlay } from './seasons.jsx';
import { catL, progOf, CATS, initial, avColor, fmtWhen, price, rupees, hasDeposit, depositPaise, moneySplit, eventPhotos, uniqueNames, fmtKm, statusLabel } from './util.js';

export const photoUrl = (u) => (u && u.startsWith('/uploads/') ? '/api' + u : u);
const grad = (g, cat) => { const [a, b] = safeGradient(g, cat); return `linear-gradient(135deg,${a},${b})`; };

export function Cover({ cover, cat, big, children, event, noPhoto }) {
  const { dataSaver, t } = useApp();
  const c = cover || event?.cover || {};
  const category = c.category || cat || event?.category || 'trek';
  const slug = event?.slug || event?.id || event?.title || 'x';
  const title = event?.title || '';
  const [bad, setBad] = useState(false);
  const photo = !noPhoto && !dataSaver && !bad ? photoUrl(event?.cover_photo || eventPhotos(event)[event?.cover_photo_index || 0]) : null;
  const svg = useMemo(() => {
    if (dataSaver || photo) return '';
    const { svg: raw } = coverVariant({ gradient: c.gradient, category, slug, title });
    const vb = big ? '0 40 400 210' : '0 62 400 176';
    return raw.replace(/viewBox="[^"]*"/, `viewBox="${vb}"`).replace(/<svg /, '<svg style="width:100%;height:100%;display:block" ');
  }, [c.gradient && JSON.stringify(c.gradient), category, slug, title, big, dataSaver, !!photo]);
  const col = CATS[category]?.c || '#FF5A1F';
  return (
    <div className={'cover' + (big ? ' big' : '')} style={dataSaver ? { background: grad(c.gradient, category) } : undefined}>
      <span className="sr">{photo ? title || t('cover_photo') : `${CATS[category]?.label || 'Activity'} illustration`}</span>
      {photo ? <img className="cphoto" src={photo} alt="" loading="lazy" decoding="async" onError={() => setBad(true)} />
        : dataSaver ? <span className="em" aria-hidden="true">{c.emoji || CATS[category]?.e}</span>
        : <div style={{ position: 'absolute', inset: 0 }} dangerouslySetInnerHTML={{ __html: svg }} />}
      <span className="catpill"><span style={{ color: col, display: 'inline-flex' }}><CatIcon cat={category} /></span>{CATS[category] ? catL(t, category) : category}</span>
      {event?.season && event.season !== 'none' && !dataSaver && <SeasonOverlay season={event.season} />}
      {children}
    </div>
  );
}

/** Photo carousel for event detail. Falls back to the generated cover when there are no photos. */
export function Gallery({ event, children }) {
  const { t, dataSaver } = useApp();
  const photos = eventPhotos(event).map(photoUrl);
  const [i, setI] = useState(0); const [failed, setFailed] = useState({}); const [saverOk, setSaverOk] = useState(false);
  const ref = useRef(null);
  const ok = photos.map((p, k) => (failed[k] ? null : p));
  const list = photos.map((p, k) => ({ p, k })).filter((x) => !failed[x.k]);
  const onScroll = useCallback(() => { const el = ref.current; if (el) setI(Math.round(el.scrollLeft / el.clientWidth)); }, []);
  if (!list.length || (dataSaver && !saverOk)) {
    return <Cover event={event} big noPhoto>{children}{photos.length > 0 && dataSaver && <button className="btn sm gal-load" onClick={() => setSaverOk(true)}>{t('load_photos', { n: photos.length })}</button>}</Cover>;
  }
  const go = (d) => { const el = ref.current; if (el) el.scrollTo({ left: (i + d) * el.clientWidth, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); };
  return (
    <div className="cover big gal" role="group" aria-roledescription="carousel" aria-label={t('photos_of', { title: event.title })}>
      <div className="gal-track" ref={ref} onScroll={onScroll}>
        {list.map(({ p, k }, n) => <img key={p} src={p} alt={t('photo_n', { n: n + 1, total: list.length })} loading={n === 0 ? 'eager' : 'lazy'} decoding="async" fetchpriority={n === 0 ? 'high' : 'low'} onError={() => setFailed((o) => ({ ...o, [k]: 1 }))} />)}
      </div>
      {list.length > 1 && <>
        <button className="gal-nav l" onClick={() => go(-1)} disabled={i <= 0} aria-label={t('prev_photo')}><I.back size={20} /></button>
        <button className="gal-nav r" onClick={() => go(1)} disabled={i >= list.length - 1} aria-label={t('next_photo')}><I.back size={20} style={{ transform: 'rotate(180deg)' }} /></button>
        <div className="gal-dots" aria-hidden="true">{list.map((_, n) => <i key={n} className={n === i ? 'on' : ''} />)}</div>
        <span className="gal-count" aria-live="polite">{i + 1}/{list.length}</span>
      </>}
      {children}
    </div>
  );
}

export function Progress({ p, compact, hero, stamp, noText, showMax }) {
  const { t } = useApp();
  if (!p) return null;
  const { sure = 0, maybe = 0, min = 0, max = 0 } = p;
  const full = min > 0 && sure >= min;
  let dots = full ? sure : Math.max(min, sure + (compact ? 0 : maybe), 1);
  if (max > 0) dots = Math.min(dots, max);
  const need = Math.max(0, min - sure);
  const full_ = max > 0 && sure >= max;
  return (
    <div className={hero ? 'meter hero-meter' : 'meter'}>
      <div className="prog" role="img" aria-label={t('progress_aria2', { sure, min, maybe })}>
        {Array.from({ length: Math.min(dots, 14) }).map((_, i) => <span key={i} className={'dot ' + (i < sure ? 'sure' : i < sure + maybe ? 'maybe' : '') + (stamp && i === sure - 1 ? ' stamp' : '')} />)}
      </div>
      {!noText && <div className="mtxt"><b>{full ? t('progress_in_full', { sure }) : t('progress_in', { sure, min })}</b>{showMax && max > 0 && <span className="muted"> · {t('progress_max', { max })}</span>}{maybe > 0 && <span className="muted"> · {t('n_maybe', { n: maybe })}</span>}{!full_ && full && <span className="tag ok" style={{ marginLeft: 6 }}>{t('plan_on')}</span>}</div>}
    </div>
  );
}

/** "Pay now ₹300 · Pay at venue ₹1,500", the one money line used everywhere. */
export function Money({ e, block }) {
  const { t } = useApp(); const m = moneySplit(e);
  if (m.free) return <span className="money-line">{t('money_free')}</span>;
  if (!block) return <span className="money-line">{t('pay_now')} <b>{rupees(m.now)}</b> · {t('pay_venue')} <b>{rupees(m.venue)}</b></span>;
  return (
    <div className="money" role="group" aria-label={t('pay_now') + ' ' + rupees(m.now) + ', ' + t('pay_venue') + ' ' + rupees(m.venue)}>
      <div><span className="tiny muted">{t('pay_now')}</span><b>{rupees(m.now)}</b><span className="tiny">{m.now > 0 ? t('deposit_back') : t('nothing_online')}</span></div>
      <div><span className="tiny muted">{t('pay_venue')}</span><b>{rupees(m.venue)}</b><span className="tiny">{t('ticket_to_host')}</span></div>
    </div>
  );
}

export const RoleBadge = ({ r }) => (r ? <span className="tag haldi">{r}</span> : null);

export function Pills({ e, skipWomen }) {
  const { t } = useApp();
  const women = e.gender_rule === 'women_only' || e.vibe_tags?.includes('women-only');
  return (
    <span className="row wrap" style={{ gap: 4 }}>
      {women && !skipWomen && <span className="tag women">{t('women_only')}</span>}
      {e.require_verified_gender && <span className="tag women"><I.tick size={11} />{t('verified_only_tag')}</span>}
      {e.status_label === 'Happening now' && <span className="tag ok">{statusLabel(e, t)}</span>}
      {e.join_mode === 'approval' && <span className="tag">{t('host_approves')}</span>}
      {hasDeposit(e) && <span className="tag warn">{t('deposit_tag', { amt: rupees(depositPaise(e)) })}</span>}
      {e.status === 'full' && <span className="tag">{t('full')}</span>}
      {e.status === 'cancelled' && <span className="tag bad">{t('cancelled')}</span>}
    </span>
  );
}

/** Host reliability: real data only. 'New host' below 5 events; never about attendees. */
export function Reliability({ r, verified, block }) {
  const { t } = useApp();
  if (!r) return null;
  if (r.is_new) return <span className="tag rel new">{t('rel_new')}</span>;
  const parts = [verified && t('verified'), t('rel_events', { n: r.events_run ?? 0 }), r.held_pct != null && t('rel_held', { n: Math.round(r.held_pct <= 1 ? r.held_pct * 100 : r.held_pct) })].filter(Boolean);
  return <span className={'tag rel' + (block ? ' block' : '')}><I.tick size={11} />{parts.join(' · ')}</span>;
}

export function EventCard({ e }) {
  const { t } = useApp();
  const women = e.gender_rule === 'women_only';
  return (
    <Link to={`/e/${e.slug || e.id}`} className="card feed">
      <Cover event={e}>{women && <span className="stk tag women">{t('women_only')}</span>}</Cover>
      <div className="cbody">
        <div className="row between" style={{ alignItems: 'flex-start' }}>
          <h3 className="grow">{e.title}</h3>
          <b className="pr">{price(e, t)}</b>
        </div>
        <div className="small muted row wrap" style={{ gap: 10 }}>
          <span>{fmtWhen(e.starts_at)}</span>
          <span className="row" style={{ gap: 2 }}><I.pin size={14} />{e.area}{e.distance_km != null && <b> · {fmtKm(e.distance_km)}</b>}</span>
        </div>
        <Progress p={progOf(e)} compact hero />
        {(e.host?.reliability || e.women_hosted || e.early_access_until || e.micro_plan) && <div className="row wrap" style={{ gap: 4, margin: '4px 0' }}>
          <Reliability r={e.host?.reliability} verified={e.host?.verified} />
          {e.women_hosted && <span className="tag women">{t('women_hosted')}</span>}
          {e.early_access_until && <span className="tag haldi">{t('early_look')}</span>}
          {e.micro_plan && <span className="tag">{t('after_work')}</span>}
        </div>}
        {(e.join_mode === 'approval' || e.require_verified_gender || e.status_label === 'Happening now' || hasDeposit(e) || e.status === 'full' || e.status === 'cancelled') && <div style={{ marginTop: 6 }}><Pills e={e} skipWomen /></div>}
      </div>
    </Link>
  );
}

export function Skeleton({ n = 3, h = 230, cards }) {
  const { t } = useApp();
  if (cards) return <div className="stack" aria-busy="true" aria-label={t('loading')}>{Array.from({ length: n }).map((_, i) => <div key={i} className="sk-card"><div className="sk" style={{ height: 110, borderRadius: 0, border: 0 }} /><div style={{ padding: 12 }}><div className="sk" style={{ height: 18, width: '70%', marginBottom: 8 }} /><div className="sk" style={{ height: 12, width: '45%', marginBottom: 10 }} /><div className="sk" style={{ height: 12, width: '85%' }} /></div></div>)}</div>;
  return <div className="stack" aria-busy="true" aria-label={t('loading')}>{Array.from({ length: n }).map((_, i) => <div key={i} className="sk" style={{ height: h }} />)}</div>;
}
export function DetailSkeleton() {
  const { t } = useApp();
  return <div aria-busy="true" aria-label={t('loading')}><div className="sk" style={{ height: 190, borderRadius: 0 }} /><div className="page notabs" style={{ paddingTop: 12 }}><div className="sk" style={{ height: 30, width: '80%', marginBottom: 10 }} /><div className="sk" style={{ height: 14, width: '55%', marginBottom: 16 }} /><div className="sk" style={{ height: 84, marginBottom: 12 }} /><div className="facts"><div className="sk" style={{ height: 58 }} /><div className="sk" style={{ height: 58 }} /><div className="sk" style={{ height: 58 }} /><div className="sk" style={{ height: 58 }} /></div></div></div>;
}

export function Sheet({ onClose, title, children }) {
  const { t } = useApp();
  const ref = useRef(null);
  useEffect(() => {
    const prev = document.activeElement; const el = ref.current;
    const first = el?.querySelector('input,textarea,select,button.btn,a[href]'); (first || el)?.focus?.({ preventScroll: true });
    const k = (e) => {
      if (e.key === 'Escape') return onClose();
      if (e.key !== 'Tab' || !el) return;
      const f = [...el.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])')].filter((x) => x.offsetParent !== null);
      if (!f.length) return; const a = f[0], z = f[f.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    window.addEventListener('keydown', k);
    return () => { window.removeEventListener('keydown', k); prev?.focus?.({ preventScroll: true }); };
  }, [onClose]);
  return (
    <>
      <div className="scrim" onClick={onClose} aria-hidden="true" />
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} ref={ref} tabIndex={-1}>
        <div className="grab" aria-hidden="true" />
        <div className="row between" style={{ marginBottom: 10 }}><h2>{title}</h2><button className="back" style={{ marginRight: -10 }} onClick={onClose} aria-label={t('close')}><I.x /></button></div>
        {children}
      </div>
    </>
  );
}

export function GenderBar({ roster, split }) {
  // Roster entries no longer carry gender: the bar comes only from the server's aggregate gender_split.
  const g = split ? { f: split.female || 0, m: split.male || 0, o: split.other || 0 } : { f: 0, m: 0, o: 0 };
  const tot = g.f + g.m + g.o; if (!tot) return null;
  return (
    <div>
      <div className="bar" role="img" aria-label={`${g.f} women, ${g.m} men, ${g.o} others`}>
        <i style={{ width: `${(g.f / tot) * 100}%`, background: 'var(--gulabi)' }} /><i style={{ width: `${(g.m / tot) * 100}%`, background: 'var(--teal)' }} /><i style={{ width: `${(g.o / tot) * 100}%`, background: 'var(--haldi)' }} />
      </div>
      <div className="tiny muted" style={{ marginTop: 3 }}>{g.f} women · {g.m} men{g.o ? ` · ${g.o} other` : ''}</div>
    </div>
  );
}

export function Avatars({ roster }) {
  const names = (roster || []).map((r) => (r.first_name || '?') + (r.initial ? ' ' + r.initial + '.' : '') + (r.disambiguator ? ' (' + r.disambiguator + ')' : ''));
  return (
    <div className="avs">
      {(roster || []).map((r, i) => (
        <div className="av" key={i} title={names[i] + (r.state === 'maybe' ? ' (maybe)' : '')}>
          <b className={r.state === 'maybe' ? 'maybe' : ''} style={{ background: r.avatar?.color ? r.avatar.color + 'cc' : avColor(r.first_name) }}>{r.avatar?.emoji || initial(r.first_name)}{r.verified && <span className="vt"><I.tick size={9} /></span>}</b>
          {names[i]}{r.state === 'maybe' && <span className="sr"> (maybe)</span>}
        </div>
      ))}
    </div>
  );
}

const EMP = import.meta.glob('./assets/empty-states/*.svg', { eager: true, query: '?url', import: 'default' });
export function Empty({ emoji = '🫖', text, art = 'empty', children }) {
  const src = EMP[`./assets/empty-states/${art}.svg`];
  return <div className="empty">{src ? <img src={src} alt="" width="160" height="120" style={{ maxWidth: '60%', height: 'auto' }} onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : <div className="big" aria-hidden="true">{emoji}</div>}<p style={{ fontFamily: 'var(--fd)', fontSize: 18, fontWeight: 600 }}>{text}</p>{children}</div>;
}

export function Rings({ radius = 10, events = [], max = 50 }) {
  const rs = [0.25, 0.5, 0.75, 1].map((k) => k * Math.max(radius, 5) * 1.25);
  const R = 90, scale = R / (Math.max(radius, 5) * 1.25);
  return (
    <svg className="rings" viewBox="-100 -100 200 200" role="img" aria-label={`Search radius ${radius} kilometres`}>
      {rs.map((r, i) => <circle key={i} r={r * scale} fill="none" stroke="var(--ink)" strokeWidth="1.5" strokeDasharray="3 4" opacity=".5" />)}
      <circle r={radius * scale} fill="var(--orange)" fillOpacity=".15" stroke="var(--orange)" strokeWidth="3" />
      {events.slice(0, 40).map((e, i) => { const d = Math.min(e.distance_km ?? 0, max) * scale, a = (i * 137.5 * Math.PI) / 180; const x = Math.cos(a) * d, y = Math.sin(a) * d; return <circle key={i} cx={x} cy={y} r="4.5" fill={CATS[e.category]?.c || '#333'} stroke="var(--ink)" strokeWidth="1.5" />; })}
      <circle r="6" fill="var(--teal)" stroke="var(--ink)" strokeWidth="2.5" />
      <text y={-radius * scale - 4} textAnchor="middle" fontSize="10" fontWeight="800" fill="var(--text)" style={{ fontFamily: 'var(--fd)' }}>{radius} km</text>
    </svg>
  );
}

export function Toggle({ checked, onChange, label, disabled, children }) {
  return (
    <label className={'toggle' + (disabled ? ' dis' : '')}>
      <span className="grow">{children || label}</span>
      <input type="checkbox" role="switch" checked={!!checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} aria-label={typeof label === 'string' ? label : undefined} />
      <span className="sw" aria-hidden="true" />
    </label>
  );
}

export function QrCode({ text, size = 176 }) {
  const d = useMemo(() => {
    const q = qrcode(0, 'M'); q.addData(String(text || 'x')); q.make();
    const n = q.getModuleCount(); let p = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) p += `M${c} ${r}h1v1h-1z`;
    return { n, p };
  }, [text]);
  return <svg className="qrsvg" width={size} height={size} viewBox={`-2 -2 ${d.n + 4} ${d.n + 4}`} role="img" aria-label="Check-in QR code" shapeRendering="crispEdges"><rect x="-2" y="-2" width={d.n + 4} height={d.n + 4} fill="#fff" /><path d={d.p} fill="#000" /></svg>;
}

export function Confetti({ onDone }) {
  const parts = useMemo(() => Array.from({ length: 18 }).map((_, i) => ({ i, x: (i / 18) * 100 + (Math.random() * 6 - 3), d: 0.9 + Math.random() * 0.9, dl: Math.random() * 0.25, c: ['#FF5A1F', '#FFC21A', '#0E8F8A', '#F2548B', '#2F9E5B'][i % 5], r: Math.floor(Math.random() * 360) })), []);
  useEffect(() => { const h = setTimeout(() => onDone && onDone(), 2000); return () => clearTimeout(h); }, []);
  return <div className="confetti" aria-hidden="true">{parts.map((p) => <i key={p.i} style={{ left: p.x + '%', background: p.c, animationDuration: p.d + 's', animationDelay: p.dl + 's', transform: `rotate(${p.r}deg)` }} />)}</div>;
}

export function Chai({ fill = 0 }) {
  return (
    <svg className="chai" viewBox="0 0 64 64" width="72" height="72" aria-hidden="true">
      <defs><clipPath id="cupclip"><path d="M10 22h40v8q0 20-20 20T10 30z" /></clipPath></defs>
      <g clipPath="url(#cupclip)"><rect className="chaifill" x="8" y="22" width="44" height="30" fill="#FF5A1F" style={{ transform: `translateY(${(1 - fill) * 30}px)` }} /></g>
      <path d="M10 22h40v8q0 20-20 20T10 30z" fill="none" stroke="#1F1A17" strokeWidth="3" strokeLinejoin="round" />
      <path d="M50 26h4q6 0 6 7t-6 7h-5" fill="none" stroke="#1F1A17" strokeWidth="3" strokeLinecap="round" />
      <path d="M20 14q-4-5 0-10M32 14q-4-5 0-10" fill="none" stroke="#1F1A17" strokeWidth="2.5" strokeLinecap="round" opacity=".6" />
    </svg>
  );
}
