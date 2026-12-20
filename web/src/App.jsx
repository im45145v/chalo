import { useState, useEffect, useMemo } from 'react';
import { Routes, Route, NavLink, useLocation, Navigate } from 'react-router-dom';
import { useApp } from './ctx.jsx';
import { I } from './icons.jsx';
import { Sheet, Toggle } from './components.jsx';
import { post } from './api.js';
import Explore from './screens/Explore.jsx';
import EventDetail from './screens/EventDetail.jsx';
import { Plans, Inbox } from './screens/Plans.jsx';
import Chat from './screens/Chat.jsx';
import Profile from './screens/Profile.jsx';
import { HostDash, HostPage, HostRoster, HostMetrics } from './screens/Host.jsx';
import Wizard from './screens/Wizard.jsx';
import Admin from './screens/Admin.jsx';
import Dev from './screens/Dev.jsx';

function LoginSheet() {
  const { loginOpen, setLoginOpen, login, showToast } = useApp();
  const [step, setStep] = useState(1);
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [name, setName] = useState('');
  const [gender, setGender] = useState('');
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [phoneErr, setPhoneErr] = useState('');
  const [wait, setWait] = useState(0);
  useEffect(() => { if (wait <= 0) return; const h = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(h); }, [wait]);
  if (!loginOpen) return null;
  const close = (ok) => { loginOpen.res(!!ok); setLoginOpen(null); setStep(1); setOtp(''); setErr(''); setPhoneErr(''); setWait(0); };
  const checkPhone = (v) => (v.length === 10 ? (/^[6-9]/.test(v) ? '' : 'Number 6, 7, 8 ya 9 se shuru hona chahiye.') : `10 digit ka number daalo. Abhi ${v.length} digit hain.`);
  const sendOtp = async () => {
    setErr(''); const pe = checkPhone(phone); setPhoneErr(pe); if (pe) return;
    setBusy(true); try { await post('/auth/otp', { phone }); setStep(2); setWait(30); } catch (e) { setErr(e.message); } setBusy(false);
  };
  const verify = async () => {
    setErr('');
    if (otp.length < 6) return setErr('6 digit ka OTP daalo.');
    if (step === 3 && !name.trim()) return setErr('Apna first name daalo.');
    if (step === 3 && !adult) return setErr('18+ confirm karna zaroori hai.');
    setBusy(true);
    try { const d = await post('/auth/verify', step === 3 ? { phone, otp, name, gender: gender || undefined, adult_confirmed: true } : { phone, otp }); if (d.needs_profile) { setStep(3); setBusy(false); return; } login(d.user, d.token); showToast('Swagat hai!'); close(true); }
    catch (e) { setErr(e.message); }
    setBusy(false);
  };
  const resend = async () => { if (wait > 0) return; try { await post('/auth/otp', { phone }); setWait(30); showToast('OTP phir se bheja.'); } catch (e) { setErr(e.message); } };
  return (
    <Sheet title="Log in to join" onClose={() => close(false)}>
      <p className="small muted">Browsing is open to all. You only need an account to join. No dating, no DMs from strangers.</p>
      {step === 1 ? (
        <div className="stack">
          <div className="field"><label className="f" htmlFor="ph">Mobile number</label>
            <div className="row"><span className="chip" style={{ minHeight: 46 }}>+91</span><input id="ph" inputMode="numeric" maxLength={10} value={phone} onChange={(e) => { const v = e.target.value.replace(/\D/g, ''); setPhone(v); if (phoneErr) setPhoneErr(checkPhone(v)); }} onBlur={() => phone && setPhoneErr(checkPhone(phone))} placeholder="98450 12345" aria-invalid={!!phoneErr} aria-describedby="pherr" autoFocus /></div>
            {phoneErr && <div id="pherr" className="err-inline" role="alert">{phoneErr}</div>}</div>
          {err && <div className="banner bad" role="alert">{err}</div>}
          <button className={'btn primary block' + (busy ? ' busy' : '')} onClick={sendOtp}>{busy ? 'Bhej rahe hain…' : 'Send OTP'}</button>
        </div>
      ) : (
        <div className="stack">
          <div className="row between"><span className="small">OTP sent to <b>+91 {phone}</b></span><button className="lnk" style={{ border: 0, background: 'none', font: 'inherit', fontWeight: 600 }} onClick={() => { setStep(1); setOtp(''); setErr(''); }}>Change number</button></div>
          <div className="field"><label className="f" htmlFor="otp">6-digit OTP</label><input id="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} autoFocus={step === 2} />
            <div className="hint"><span className="tag warn" style={{ fontSize: 11, padding: '0 6px' }}>DEMO</span> No SMS is sent. Use 123456.</div></div>
          {step === 3 && <><p className="small"><b>Naye ho? Do quick cheezein.</b></p>
          <div className="field"><label className="f" htmlFor="nm">First name</label><input id="nm" value={name} onChange={(e) => setName(e.target.value)} autoFocus /></div>
          <div className="field"><label className="f">Gender</label>
            <div className="seg three">{[['female', 'Woman'], ['male', 'Man'], ['other', 'Other']].map(([v, l]) => <button key={v} type="button" className={gender === v ? 'on' : ''} onClick={() => setGender(v)}>{l}</button>)}</div>
            <div className="hint">Used for women-only events and group balance. Shown only as a count.</div></div>
          <Toggle checked={adult} onChange={setAdult} label="I am 18 or older and agree to the community rules.">I am 18 or older and agree to the community rules.</Toggle></>}
          {err && <div className="banner bad" role="alert">{err}</div>}
          <button className={'btn primary block' + (busy ? ' busy' : '')} onClick={verify}>{busy ? 'Check kar rahe hain…' : 'Verify & continue'}</button>
          <div className="small muted" style={{ textAlign: 'center' }}>{wait > 0 ? `Resend OTP in ${wait}s` : <button className="lnk" style={{ border: 0, background: 'none', font: 'inherit', fontWeight: 600 }} onClick={resend}>Resend OTP</button>}</div>
        </div>
      )}
    </Sheet>
  );
}

function Tabs() {
  const { t, unread, notifs } = useApp();
  const tab = (to, label, Ic, badge) => <NavLink to={to} className={({ isActive }) => (isActive ? 'active' : '')}><Ic size={24} />{label}{badge > 0 && <span className="badge">{badge}</span>}</NavLink>;
  return <nav className="tabs" aria-label="Main">{tab('/', t('explore'), I.compass)}{tab('/plans', t('plans'), I.ticket)}{tab('/inbox', t('inbox'), I.chat, unread + (notifs?.unread || 0))}{tab('/me', t('profile'), I.user)}</nav>;
}

function SidePanel() {
  const cells = useMemo(() => { const out = []; let h = 7; for (let i = 0; i < 625; i++) { h = (h * 1103515245 + 12345) & 0x7fffffff; out.push((h >> 8) % 3 !== 0); } return out; }, []);
  const fin = (x, y) => (x < 7 && y < 7) || (x > 17 && y < 7) || (x < 7 && y > 17);
  return (
    <aside className="sidepanel" aria-label="Open on your phone">
      <h2>Best on your phone</h2>
      <p className="small muted">Scan to open Chalo. This is a phone-first prototype.</p>
      <svg className="qrdemo" viewBox="0 0 25 25" role="img" aria-label="Demo QR pattern, not a real link" shapeRendering="crispEdges">
        {cells.map((k, i) => { const x = i % 25, y = (i / 25) | 0; if (fin(x, y)) return null; return k ? <rect key={i} x={x} y={y} width="1" height="1" fill="#1F1A17" /> : null; })}
        {[[0, 0], [18, 0], [0, 18]].map(([x, y]) => <g key={x + '-' + y}><rect x={x} y={y} width="7" height="7" fill="#1F1A17" /><rect x={x + 1} y={y + 1} width="5" height="5" fill="#fff" /><rect x={x + 2} y={y + 2} width="3" height="3" fill="#1F1A17" /></g>)}
      </svg>
      <div className="tiny muted">Demo pattern only. Open this page on your phone to try it.</div>
    </aside>
  );
}

export default function App() {
  const { toast, ready } = useApp();
  const loc = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  const hideTabs = /^\/(chat|e\/|host\/new|host\/edit)/.test(loc.pathname);
  return (
    <>
      <div className="proto">Prototype · demo data</div>
      <SidePanel />
      {!ready ? <div className="page"><div className="sk" style={{ height: 200 }} /></div> : (
        <Routes>
          <Route path="/" element={<Explore />} />
          <Route path="/e/:slug" element={<EventDetail />} />
          <Route path="/plans" element={<Plans />} />
          <Route path="/inbox" element={<Inbox />} />
          <Route path="/chat/:id" element={<Chat />} />
          <Route path="/me" element={<Profile />} />
          <Route path="/host" element={<HostDash />} />
          <Route path="/host/new" element={<Wizard />} />
          <Route path="/host/edit/:id" element={<Wizard />} />
          <Route path="/host/metrics" element={<HostMetrics />} />
          <Route path="/host/roster/:id" element={<HostRoster />} />
          <Route path="/h/:handle" element={<HostPage />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      )}
      {!hideTabs && <Tabs />}
      <LoginSheet />
      <Dev />
      {toast && <div className={'toast' + (toast.err ? ' err' : '')} role="status">{toast.msg}</div>}
    </>
  );
}
