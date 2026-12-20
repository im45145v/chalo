import { useEffect, useMemo } from 'react';
import { coverVariant } from './assets/covers.js';
import qrcode from 'qrcode-generator';
import { Link } from 'react-router-dom';
import { CatIcon, I } from './icons.jsx';
import { CATS, initial, avColor, fmtWhen, price, rupees, hasDeposit, depositPaise } from './util.js';

export function Cover({ cover, cat, big, compact, children, event }) {
  const c = cover || event?.cover || {};
  const category = c.category || cat || event?.category || 'trek';
  const slug = event?.slug || event?.id || event?.title || 'x';
  const title = event?.title || '';
  const svg = useMemo(() => {
    const { svg: raw } = coverVariant({ gradient: c.gradient, category, slug, title });
    const vb = big ? '0 40 400 210' : '0 62 400 176';
    return raw.replace(/viewBox="[^"]*"/, `viewBox="${vb}"`).replace(/<svg /, '<svg style="width:100%;height:100%;display:block" ');
  }, [c.gradient && JSON.stringify(c.gradient), category, slug, title, big]);
  const col = CATS[category]?.c || '#FF5A1F';
  return (
    <div className={'cover' + (big ? ' big' : '')} role="img" aria-label={`${CATS[category]?.label || 'Activity'} illustration`}>
      <div style={{ position: 'absolute', inset: 0 }} dangerouslySetInnerHTML={{ __html: svg }} />
      <span className="catpill"><span style={{ color: col, display: 'inline-flex' }}><CatIcon cat={category} /></span>{CATS[category]?.label || category}</span>
      {children}
    </div>
  );
}

export function Progress({ p, compact, hero }) {
  if (!p) return null;
  const { sure = 0, maybe = 0, min = 0 } = p;
  const dots = Math.max(min, sure + (compact ? 0 : maybe), 1);
  const need = Math.max(0, min - sure);
  return (
    <div className={hero ? 'meter hero-meter' : 'meter'}>
      <div className="prog" role="img" aria-label={`${sure} of minimum ${min} confirmed${maybe ? `, ${maybe} maybe` : ''}`}>
        {Array.from({ length: Math.min(dots, 14) }).map((_, i) => <span key={i} className={'dot ' + (i < sure ? 'sure' : i < sure + maybe ? 'maybe' : '')} />)}
      </div>
      <div className="mtxt"><b>{sure} of {min} confirmed</b>{maybe > 0 && <span className="muted"> · {maybe} maybe</span>}{need === 0 && min > 0 && <span className="tag ok" style={{ marginLeft: 6 }}>Plan is on</span>}</div>
    </div>
  );
}

export function Pills({ e, skipWomen }) {
  const women = e.gender_rule === 'women_only' || e.vibe_tags?.includes('women-only');
  return (
    <span className="row wrap" style={{ gap: 4 }}>
      {women && !skipWomen && <span className="tag women">Women only</span>}
      {e.join_mode === 'approval' && <span className="tag">Host approves</span>}
      {hasDeposit(e) && <span className="tag warn">Deposit {rupees(depositPaise(e))}</span>}
      {e.status === 'full' && <span className="tag">Full</span>}
      {e.status === 'cancelled' && <span className="tag bad">Cancelled</span>}
    </span>
  );
}

export function EventCard({ e }) {
  const women = e.gender_rule === 'women_only';
  return (
    <Link to={`/e/${e.slug || e.id}`} className="card feed" aria-label={e.title}>
      <Cover event={e}>{women && <span className="stk tag women">Women only</span>}</Cover>
      <div className="cbody">
        <div className="row between" style={{ alignItems: 'flex-start' }}>
          <h3 className="grow">{e.title}</h3>
          <b className="pr">{price(e)}</b>
        </div>
        <div className="small muted row wrap" style={{ gap: 10 }}>
          <span>{fmtWhen(e.starts_at)}</span>
          <span className="row" style={{ gap: 2 }}><I.pin size={14} />{e.area}{e.distance_km != null && <b> · {Number(e.distance_km).toFixed(1)} km</b>}</span>
        </div>
        <Progress p={e.progress} compact hero />
        {(e.join_mode === 'approval' || hasDeposit(e) || e.status === 'full' || e.status === 'cancelled') && <div style={{ marginTop: 6 }}><Pills e={e} skipWomen /></div>}
      </div>
    </Link>
  );
}

export function Skeleton({ n = 3, h = 230 }) {
  return <div className="stack" aria-busy="true" aria-label="Loading">{Array.from({ length: n }).map((_, i) => <div key={i} className="sk" style={{ height: h }} />)}</div>;
}

export function Sheet({ onClose, title, children }) {
  useEffect(() => { const k = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="grab" />
        <div className="row between" style={{ marginBottom: 10 }}><h2>{title}</h2><button className="back" style={{ marginRight: -10 }} onClick={onClose} aria-label="Close"><I.x /></button></div>
        {children}
      </div>
    </>
  );
}

export function GenderBar({ roster, split }) {
  const g = split ? { f: split.female || 0, m: split.male || 0, o: split.other || 0 } : { f: 0, m: 0, o: 0 };
  if (!split) (roster || []).forEach((r) => { const x = (r.gender || '').toLowerCase(); if (x.startsWith('f') || x === 'woman') g.f++; else if (x.startsWith('m')) g.m++; else g.o++; });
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
  return (
    <div className="avs">
      {(roster || []).map((r, i) => (
        <div className="av" key={i} title={r.first_name}>
          <b className={r.state === 'maybe' ? 'maybe' : ''} style={{ background: r.avatar?.color ? r.avatar.color + 'cc' : avColor(r.first_name) }}>{r.avatar?.emoji || initial(r.first_name)}{r.verified && <span className="vt"><I.tick size={9} /></span>}</b>
          {r.first_name}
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
