import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../ctx.jsx';
import { post } from '../api.js';
import { I } from '../icons.jsx';
import { Empty, Toggle } from '../components.jsx';
import { setTitle } from '../util.js';

export default function Profile() {
  const { user, requireLogin, logout, lang, setLang, theme, setTheme, patchMe, showToast, loc, t, devOn, devShow, setDevShow } = useApp();
  const [taps, setTaps] = useState(0);
  const tapVer = () => { const n = taps + 1; setTaps(n); if (n >= 5) { setTaps(0); if (devOn) { setDevShow(!devShow); showToast(devShow ? 'Dev tools hidden' : 'Dev tools on'); } } };
  useEffect(() => setTitle('Profile'), []);
  const nearby = user?.notify_radius_km != null; const rad = user?.notify_radius_km || 10;
  const setNearby = async (on) => { try { await patchMe({ notify_radius_km: on ? rad : null, ...(on && loc.lat ? { home_lat: loc.lat, home_lng: loc.lng } : {}) }); showToast(on ? `We will ping you about plans within ${rad} km (mock).` : 'Nearby alerts off'); } catch (e) { showToast(e.message, true); } };
  return (
    <>
      <header className="topbar"><h1>Profile</h1></header>
      <main className="page stack">
        {!user ? <Empty emoji="🙋" text="Log in to join plans"><button className="btn primary" onClick={requireLogin}>Log in</button></Empty> : (
          <div className="hero"><div className="row"><div className="ic" style={{ background: 'var(--paper)', fontFamily: 'var(--fd)', fontWeight: 800 }}>{(user.name || '?')[0]}</div><div className="grow"><h2>{user.name || 'Friend'}</h2><div className="small">Phone verified <I.tick size={13} style={{ verticalAlign: -2 }} /> · 18+ declared</div></div></div><span className="sticker" style={{ position: 'absolute', right: 12, top: -10 }}>{user.is_admin ? 'Admin' : 'Member'}</span></div>
        )}
        <section className="card pad stack-s"><h3>Verification</h3>
          <div className="row between"><span>Phone number</span><span className="tag ok">Verified</span></div>
          <div className="row between"><span>Government ID</span><span className="tag">Coming later</span></div>
          <div className="tiny muted">Your phone number is never shown to anyone.</div></section>
        <section className="card pad stack-s"><h3>{t('language')}</h3>
          <div className="seg three" style={{ gridTemplateColumns: '1fr 1fr' }}>{[['en', 'English'], ['hi', 'Hinglish']].map(([k, l]) => <button key={k} className={lang === k ? 'on' : ''} onClick={() => setLang(k)}>{l}</button>)}</div>
          <div className="seg">{[['te', 'తెలుగు (beta)'], ['kn', 'ಕನ್ನಡ (beta)']].map(([k, l]) => <button key={k} className={lang === k ? 'on' : ''} onClick={() => setLang(k)}>{l}</button>)}</div>
          {(lang === 'te' || lang === 'kn') && <div className="hint" style={{ lineHeight: 1.7 }}>{lang === 'te' ? 'నమస్కారం! పదండి, ఏదైనా చేద్దాం.' : 'ನಮಸ್ಕಾರ! ಬನ್ನಿ, ಏನಾದರೂ ಮಾಡೋಣ.'} <br />Beta: translations need native review; most screens still show English.</div>}
          <h3 style={{ marginTop: 10 }}>Theme</h3>
          <div className="seg">{[['light', 'Light'], ['dark', 'Dark']].map(([k, l]) => <button key={k} className={theme === k ? 'on' : ''} onClick={() => setTheme(k)}>{l}</button>)}</div></section>
        <section className="card pad stack-s"><h3>Notifications</h3>
          <Toggle checked={nearby} disabled={!user} onChange={setNearby} label="Notify me about nearby plans">Notify me about plans within <b>{rad} km</b> {loc.areaName ? `of ${loc.areaName}` : ''}</Toggle>
          {nearby && <input type="range" min="2" max="50" value={rad} onChange={(e) => patchMe({ notify_radius_km: +e.target.value })} aria-label="Notify radius km" />}
          {!loc.lat && <div className="hint">Pick a centre via Explore, Near me first.</div>}
          <div className="hint">Alerts are mocked in this prototype. Your location is rounded to ~1 km and never shown to others.</div></section>
        {user && <section className="card pad stack-s"><h3>Host mode</h3>
          <p className="small muted">Run your own plans: treks, workshops, dine-outs.</p><Link className="btn primary block" to="/host">Open host dashboard</Link>
          {user.is_admin && <Link className="btn haldi block" to="/admin">Admin: reports & hosts</Link>}</section>}
        <section className="banner info small"><b>Safety.</b> Group activities only. No dating, no DMs from strangers. In an emergency call <a className="lnk" href="tel:112">112</a>.</section>
        {user && <button className="btn block" onClick={() => { logout(); showToast('Logged out'); }}>Log out</button>}
        <p className="tiny muted" style={{ textAlign: 'center' }}><button onClick={tapVer} style={{ border: 0, background: 'none', font: 'inherit', color: 'inherit', minHeight: 44 }}>Chalo v0.2 · PROTOTYPE</button><br />Demo data · payments are mocked</p>
      </main>
    </>
  );
}
