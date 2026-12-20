import { useState, useEffect, useMemo, lazy, Suspense } from 'react';
import { Routes, Route, NavLink, useLocation, Navigate } from 'react-router-dom';
import { useApp } from './ctx.jsx';
import { I } from './icons.jsx';
import { Sheet, Toggle } from './components.jsx';
import { post } from './api.js';
import { looksBadName } from './util.js';
import Explore from './screens/Explore.jsx';
import { Skeleton, DetailSkeleton } from './components.jsx';
const lz = (f) => lazy(f);
const EventDetail = lz(() => import('./screens/EventDetail.jsx'));
const Plans = lz(() => import('./screens/Plans.jsx').then((m) => ({ default: m.Plans })));
const Inbox = lz(() => import('./screens/Plans.jsx').then((m) => ({ default: m.Inbox })));
const Chat = lz(() => import('./screens/Chat.jsx'));
const Profile = lz(() => import('./screens/Profile.jsx'));
const HostDash = lz(() => import('./screens/Host.jsx').then((m) => ({ default: m.HostDash })));
const HostPage = lz(() => import('./screens/Host.jsx').then((m) => ({ default: m.HostPage })));
const HostRoster = lz(() => import('./screens/Host.jsx').then((m) => ({ default: m.HostRoster })));
const HostMetrics = lz(() => import('./screens/Host.jsx').then((m) => ({ default: m.HostMetrics })));
const HostPayouts = lz(() => import('./screens/Host.jsx').then((m) => ({ default: m.HostPayouts })));
const Wizard = lz(() => import('./screens/Wizard.jsx'));
const Admin = lz(() => import('./screens/Admin.jsx'));
const Share = lz(() => import('./screens/Share.jsx'));
const Requests = lz(() => import('./r5/Boards.jsx').then((m) => ({ default: m.Requests })));
const Communities = lz(() => import('./r5/Boards.jsx').then((m) => ({ default: m.Communities })));
const CommunityPage = lz(() => import('./r5/Boards.jsx').then((m) => ({ default: m.CommunityPage })));
const HostDemand = lz(() => import('./r5/HostTools.jsx').then((m) => ({ default: m.HostDemand })));
const Dev = lz(() => import('./screens/Dev.jsx'));
const SOSSheet = lz(() => import('./screens/Safety.jsx').then((m) => ({ default: m.SOSSheet })));

function LoginSheet() {
  const { loginOpen, setLoginOpen, login, showToast, t } = useApp();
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
  const fail = (e) => setErr(e.code === 'BAD_NAME' ? t('bad_name') : e.code === 'OTP_LOCKED' ? t('otp_locked') : e.code === 'OTP_DELAYED' ? t('otp_delayed') : e.code === 'UNDERAGE' ? t('underage') : e.code === 'OTP_RATE_LIMITED' ? t('otp_rate') : e.message);
  const checkPhone = (v) => (v.length === 10 ? (/^[6-9]/.test(v) ? '' : t('phone_start')) : t('phone_len', { n: v.length }));
  const sendOtp = async () => {
    setErr(''); const pe = checkPhone(phone); setPhoneErr(pe); if (pe) return;
    setBusy(true); try { await post('/auth/otp', { phone }); setStep(2); setWait(30); } catch (e) { fail(e); } setBusy(false);
  };
  const verify = async () => {
    setErr('');
    if (otp.length < 6) return setErr(t('otp_len'));
    if (step === 3 && !name.trim()) return setErr(t('name_req'));
    if (step === 3 && looksBadName(name)) return setErr(t('bad_name'));
    if (step === 3 && !adult) return setErr(t('adult_req'));
    setBusy(true);
    try { const d = await post('/auth/verify', step === 3 ? { phone, otp, name, gender: gender || undefined, adult_confirmed: true } : { phone, otp }); if (d.needs_profile) { setStep(3); setBusy(false); return; } login(d.user, d.token); showToast(t('welcome')); close(true); }
    catch (e) { fail(e); if (e.code === 'BAD_NAME') document.getElementById('nm')?.focus(); }
    setBusy(false);
  };
  const resend = async () => { if (wait > 0) return; try { await post('/auth/otp', { phone }); setWait(30); showToast(t('otp_resent')); } catch (e) { fail(e); } };
  return (
    <Sheet title={t("login_title")} onClose={() => close(false)}>
      {loginOpen.expired && <div className="banner warn small" role="status">{t('session_expired')}</div>}
      <p className="small muted">{t('login_note')}</p>
      {step === 1 ? (
        <div className="stack">
          <div className="field"><label className="f" htmlFor="ph">{t("mobile")}</label>
            <div className="row"><span className="chip" style={{ minHeight: 46 }}>+91</span><input id="ph" inputMode="numeric" maxLength={10} value={phone} onChange={(e) => { const v = e.target.value.replace(/\D/g, ''); setPhone(v); if (phoneErr) setPhoneErr(checkPhone(v)); }} onBlur={() => phone && setPhoneErr(checkPhone(phone))} placeholder="98450 12345" aria-invalid={!!phoneErr} aria-describedby="pherr" autoFocus /></div>
            {phoneErr && <div id="pherr" className="err-inline" role="alert">{phoneErr}</div>}</div>
          {err && <div className="banner bad" role="alert">{err}</div>}
          <button className={'btn primary block' + (busy ? ' busy' : '')} onClick={sendOtp}>{busy ? t('sending') : t('send_otp')}</button>
        </div>
      ) : (
        <div className="stack">
          <div className="row between"><span className="small">{step === 3 ? <><I.tick size={14} style={{ verticalAlign: -2 }} /> <b>+91 {phone}</b> <span className="tag ok">{t('verified')}</span></> : <>{t('otp_sent_to')} <b>+91 {phone}</b></>}</span><button className="lnk" style={{ border: 0, background: 'none', font: 'inherit', fontWeight: 600 }} onClick={() => { setStep(1); setOtp(''); setErr(''); setName(''); }}>{t('change_number')}</button></div>
          {step !== 3 && <div className="field"><label className="f" htmlFor="otp">{t("otp_label")}</label><input id="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} autoFocus={step === 2} />
            <div className="hint"><span className="tag warn" style={{ fontSize: 11, padding: '0 6px' }}>DEMO</span> {t('demo_otp')}</div></div>}
          {step === 3 && <><p className="small"><b>{t('new_here')}</b></p>
          <div className="field"><label className="f" htmlFor="nm">{t("first_name")}</label><input id="nm" value={name} maxLength={40} autoComplete="given-name" onChange={(e) => setName(e.target.value)} autoFocus aria-describedby="nmh" /><div className="hint" id="nmh">{t('name_hint')}</div></div>
          <div className="field"><span className="f" id="gl" style={{ display: "block", fontWeight: 600, fontSize: 13, marginBottom: 4 }}>{t("gender")}</span>
            <div className="seg three" role="radiogroup" aria-labelledby="gl">{[['female', t('woman')], ['male', t('man')], ['other', t('other')]].map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={gender === v} className={gender === v ? 'on' : ''} onClick={() => setGender(v)}>{l}</button>)}</div>
            <div className="hint">{t('gender_note')}</div></div>
          <Toggle checked={adult} onChange={setAdult} label={t('adult_label')}>{t('adult_label')}</Toggle></>}
          {err && <div className="banner bad" role="alert">{err}</div>}
          <button className={'btn primary block' + (busy ? ' busy' : '')} onClick={verify}>{busy ? t('checking') : t('verify')}</button>
          {step !== 3 && <div className="small muted" style={{ textAlign: 'center' }}>{wait > 0 ? t('resend_in', { s: wait }) : <button className="lnk" style={{ border: 0, background: 'none', font: 'inherit', fontWeight: 600 }} onClick={resend}>{t('resend')}</button>}</div>}
        </div>
      )}
    </Sheet>
  );
}

function Tabs() {
  const { t, unread, notifs } = useApp();
  const tab = (to, label, Ic, badge) => <NavLink to={to} end={to === '/'} className={({ isActive }) => (isActive ? 'active' : '')} ><Ic size={24} /><span>{label}</span>{badge > 0 && <span className="badge">{badge}<span className="sr"> {t('n_unread', { n: badge })}</span></span>}</NavLink>;
  return <nav className="tabs" aria-label={t('main_nav')}>{tab('/', t('explore'), I.compass)}{tab('/plans', t('plans'), I.ticket)}{tab('/inbox', t('inbox'), I.chat, unread + (notifs?.unread || 0))}{tab('/me', t('profile'), I.user)}</nav>;
}

function SidePanel() {
  const { t } = useApp();
  const cells = useMemo(() => { const out = []; let h = 7; for (let i = 0; i < 625; i++) { h = (h * 1103515245 + 12345) & 0x7fffffff; out.push((h >> 8) % 3 !== 0); } return out; }, []);
  const fin = (x, y) => (x < 7 && y < 7) || (x > 17 && y < 7) || (x < 7 && y > 17);
  return (
    <aside className="sidepanel" aria-label={t('side_title')}>
      <h2>{t('side_title')}</h2>
      <p className="small muted">{t('side_note')}</p>
      <svg className="qrdemo" viewBox="0 0 25 25" role="img" aria-label="Demo QR pattern, not a real link" shapeRendering="crispEdges">
        {cells.map((k, i) => { const x = i % 25, y = (i / 25) | 0; if (fin(x, y)) return null; return k ? <rect key={i} x={x} y={y} width="1" height="1" fill="#1F1A17" /> : null; })}
        {[[0, 0], [18, 0], [0, 18]].map(([x, y]) => <g key={x + '-' + y}><rect x={x} y={y} width="7" height="7" fill="#1F1A17" /><rect x={x + 1} y={y + 1} width="5" height="5" fill="#fff" /><rect x={x + 2} y={y + 2} width="3" height="3" fill="#1F1A17" /></g>)}
      </svg>
      <div className="tiny muted">{t('side_demo')}</div>
    </aside>
  );
}

const Fallback = ({ detail }) => (detail ? <DetailSkeleton /> : <div className="page"><Skeleton cards n={2} /></div>);

export default function App() {
  const { toast, t, sos, setSos, devShow } = useApp();
  const loc = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  // warm the most likely next chunks once the first screen is up
  useEffect(() => { const h = setTimeout(() => { import('./screens/EventDetail.jsx'); import('./screens/Plans.jsx'); }, 2500); return () => clearTimeout(h); }, []);
  const hideTabs = /^\/(chat|e\/|s\/|host\/new|host\/edit)/.test(loc.pathname);
  return (
    <>
      <a className="skip" href="#main-content" onClick={(e) => { e.preventDefault(); const m = document.querySelector('main'); m?.setAttribute('tabindex', '-1'); m?.focus(); }}>{t('skip_to_content')}</a>
      <div className="proto">{t('proto_banner')}</div>
      <SidePanel />
      <Suspense fallback={<Fallback detail={/^\/e\//.test(loc.pathname)} />}>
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
          <Route path="/host/payouts/:id" element={<HostPayouts />} />
          <Route path="/h/:handle" element={<HostPage />} />
          <Route path="/s/:token" element={<Share />} />
          <Route path="/requests" element={<Requests />} />
          <Route path="/communities" element={<Communities />} />
          <Route path="/c/:slug" element={<CommunityPage />} />
          <Route path="/host/demand" element={<HostDemand />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </Suspense>
      {!hideTabs && <Tabs />}
      <LoginSheet />
      <Suspense fallback={null}>{devShow && <Dev />}{sos && <SOSSheet eventId={sos.eventId} onClose={() => setSos(null)} />}</Suspense>
      {toast && <div className={'toast' + (toast.err ? ' err' : '')} role="status">{toast.msg}</div>}
    </>
  );
}
