import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../ctx.jsx';
import { I } from '../icons.jsx';
import { Empty, Toggle } from '../components.jsx';
import { TrustedContacts } from './Safety.jsx';
import { uiCoverage } from '../i18n.js';
import { setTitle, looksBadName } from '../util.js';

const toKey = (c) => (c === 'hi-Latn' ? 'hi' : c);

function Languages() {
  const { lang, setLang, locales, loadLocales, t } = useApp();
  useEffect(() => { loadLocales(); }, []);
  const list = (locales && locales.length ? locales : [{ code: 'en', name: 'English', native_name: 'English', coverage: 100 }, { code: 'hi-Latn', name: 'Hinglish', native_name: 'Hinglish', coverage: 100 }, { code: 'te', name: 'Telugu', native_name: 'తెలుగు', coverage: 0, needs_native_review: true }, { code: 'kn', name: 'Kannada', native_name: 'ಕನ್ನಡ', coverage: 0, needs_native_review: true }]).map((l) => {
    const k = toKey(l.code); const cov = k === 'en' || k === 'hi' ? Math.min(l.coverage ?? 100, 100) : Math.min(l.coverage ?? 0, uiCoverage(k));
    return { ...l, k, cov, beta: !!l.needs_native_review || cov < 60 };
  });
  const main = list.filter((l) => !l.beta); const beta = list.filter((l) => l.beta);
  const cur = list.find((l) => l.k === lang);
  return <section className="card pad stack-s"><h3 id="lang-h">{t('language')}</h3>
    <div className="seg" role="radiogroup" aria-labelledby="lang-h" style={{ gridTemplateColumns: `repeat(${main.length},1fr)` }}>{main.map((l) => <button key={l.k} role="radio" aria-checked={lang === l.k} className={lang === l.k ? 'on' : ''} onClick={() => setLang(l.k)}>{lang === l.k && <I.tick size={14} />} {l.native_name}</button>)}</div>
    <p className="hint">{t('lang_rule')}</p>
    {beta.length > 0 && <details className="betalang"><summary>{t('more_languages')} <span className="tag warn">{t('beta')}</span></summary>
      <p className="small">{t('beta_help')}</p>
      <div className="stack-s">{beta.map((l) => <button key={l.k} className={'btn block' + (lang === l.k ? ' primary' : '')} aria-pressed={lang === l.k} onClick={() => setLang(l.k)} style={{ justifyContent: 'space-between' }}><span>{l.native_name} <span className="small">({l.name})</span></span><span className="tag warn">{t('beta')} · {l.cov}%</span></button>)}</div>
      <p className="hint">{t('coverage_note')}</p>
      <p className="small"><b>{t('help_translate')}</b>: {t('help_translate_note')}</p></details>}
    {cur?.beta && <div className="banner warn small" role="status"><b>{t('beta')}: {cur.name}.</b> {t('beta_active', { n: cur.cov })}</div>}
  </section>;
}

function NameEdit() {
  const { user, patchMe, showToast, t } = useApp();
  const [edit, setEdit] = useState(false); const [v, setV] = useState(user?.name || ''); const [err, setErr] = useState('');
  const save = async () => { setErr(''); if (!v.trim()) return setErr(t('name_req')); if (looksBadName(v)) return setErr(t('bad_name')); try { await patchMe({ name: v.trim() }); setEdit(false); showToast(t('saved')); } catch (e) { setErr(e.code === 'BAD_NAME' ? t('bad_name') : e.message); } };
  if (!edit) return <button className="chip" style={{ alignSelf: 'flex-start' }} onClick={() => { setV(user?.name || ''); setEdit(true); }}>{t('change')} {t('name').toLowerCase()}</button>;
  return <section className="card pad stack-s"><div className="field"><label className="f" htmlFor="pn">{t('first_name')}</label><input id="pn" value={v} maxLength={40} autoComplete="given-name" aria-invalid={!!err} aria-describedby="pne" onChange={(e) => setV(e.target.value)} autoFocus /><div className="hint">{t('name_hint')}</div>{err && <div id="pne" className="err-inline" role="alert">{err}</div>}</div><div className="row"><button className="btn grow" onClick={() => { setEdit(false); setErr(''); }}>{t('close')}</button><button className="btn primary grow" onClick={save}>{t('submit')}</button></div></section>;
}

/** Gender verification (mock: there is no user-side verification endpoint yet; an admin approves it). */
function GenderVerify() {
  const { user, showToast, t } = useApp();
  const [asked, setAsked] = useState(() => localStorage.getItem('chalo_gv_req_' + user?.id) === '1');
  const ok = !!user?.gender_verified;
  const ask = () => { localStorage.setItem('chalo_gv_req_' + user.id, '1'); setAsked(true); showToast(t('verify_gender_sent')); };
  return <>
    <div className="row between"><span>{t('gender')}</span>{ok ? <span className="tag ok"><I.tick size={11} />{t('gender_verified')}</span> : <span className="tag warn">{t('gender_unverified')}</span>}</div>
    {!ok && <div className="banner info small" style={{ display: 'block' }}><b style={{ display: 'block' }}>{t('verify_gender_h')}</b><p style={{ margin: '4px 0 8px' }}>{t('verify_gender_note')}</p>
      {asked ? <span role="status"><b>{t('verify_gender_pending')}</b></span> : <button className="btn sm primary" onClick={ask}>{t('verify_gender_btn')}</button>}</div>}
  </>;
}

function FamiliarPrefs() {
  const { user, patchMe, showToast, t } = useApp(); const pr = user?.prefs || {};
  // Send only the one changed key (the server whitelists known pref keys and merges); never echo stored prefs back.
  const set = async (k, v) => { try { await patchMe({ prefs: { [k]: v } }); showToast(t('saved')); } catch (e) { showToast(e.message, true); } };
  return <section className="card pad stack-s"><h3>{t('fam_prefs_h')}</h3>
    <Toggle checked={!!pr.hide_familiar} onChange={(v) => set('hide_familiar', v)} label={t('fam_hide')}><span><b>{t('fam_hide')}</b><span className="hint" style={{ display: 'block' }}>{t('fam_hide_note')}</span></span></Toggle>
    <Toggle checked={!!pr.show_familiar_women_only} onChange={(v) => set('show_familiar_women_only', v)} label={t('fam_women')}><span><b>{t('fam_women')}</b><span className="hint" style={{ display: 'block' }}>{t('fam_women_note')}</span></span></Toggle></section>;
}
function ThanksPref() {
  const { user, patchMe, showToast, t } = useApp(); const pr = user?.prefs || {};
  const set = async (v) => { try { await patchMe({ prefs: { accept_thanks: v } }); showToast(t('saved')); } catch (e) { showToast(e.message, true); } };
  return <section className="card pad stack-s"><h3>{t('thx_prefs_h')}</h3><Toggle checked={pr.accept_thanks !== false} onChange={set} label={t('accept_thanks')}><span><b>{t('accept_thanks')}</b><span className="hint" style={{ display: 'block' }}>{t('accept_thanks_note')}</span></span></Toggle></section>;
}

export default function Profile() {
  const { user, requireLogin, logout, theme, setTheme, dataSaver, setDataSaver, patchMe, showToast, loc, t, devOn, devShow, setDevShow, openSOS } = useApp();
  const [taps, setTaps] = useState(0);
  const tapVer = () => { const n = taps + 1; setTaps(n); if (n >= 5) { setTaps(0); if (devOn) { setDevShow(!devShow); showToast(devShow ? 'Dev tools hidden' : 'Dev tools on'); } } };
  useEffect(() => setTitle(t('profile')), [t]);
  useEffect(() => { if (location.hash === '#contacts') setTimeout(() => document.getElementById('contacts')?.scrollIntoView(), 400); }, [user?.id]);
  const nearby = user?.notify_radius_km != null; const rad = user?.notify_radius_km || 10;
  const setNearby = async (on) => { try { await patchMe({ notify_radius_km: on ? rad : null, ...(on && loc.lat ? { home_lat: loc.lat, home_lng: loc.lng } : {}) }); showToast(on ? t('nearby_on', { r: rad }) : t('nearby_off')); } catch (e) { showToast(e.message, true); } };
  return (
    <>
      <header className="topbar"><h1>{t('profile')}</h1></header>
      <main className="page stack">
        {!user ? <Empty emoji="🙋" text={t('login_join')}><button className="btn primary" onClick={requireLogin}>{t('log_in')}</button></Empty> : (
          <div className="hero"><div className="row"><div className="ic" style={{ background: 'var(--paper)', fontFamily: 'var(--fd)', fontWeight: 800 }} aria-hidden="true">{(user.name || '?')[0]}</div><div className="grow"><h2>{user.name || t('friend')}</h2><div className="small">{t('phone_verified')} <I.tick size={13} style={{ verticalAlign: -2 }} /> · {t('adult_declared')}</div></div></div><span className="sticker" style={{ position: 'absolute', right: 12, top: -10 }}>{user.is_admin ? 'Admin' : t('member')}</span></div>
        )}
        {user && <NameEdit />}
        <section className="card pad stack-s"><h3>{t('verification')}</h3>
          <div className="row between"><span>{t('phone_number')}</span><span className="tag ok">{t('verified')}</span></div>
          {user && <GenderVerify />}
          <div className="row between"><span>{t('govt_id')}</span><span className="tag">{t('coming_later')}</span></div>
          <div className="tiny muted">{t('phone_private')}</div></section>
        {user && <TrustedContacts />}
        <section className="card pad stack-s"><h3>{t('emergency')}</h3><p className="small muted">{t('sos_help')}</p><button className="btn danger block" onClick={() => openSOS(null)}>{t('open_sos')}</button></section>
        {user && <FamiliarPrefs />}
        {user && <ThanksPref />}
        <section className="card pad stack-s"><h3>{t('r5_explore_h')}</h3><Link className="btn block" to="/requests">{t('rq_board')}</Link><Link className="btn block" to="/communities">{t('comm_title')}</Link></section>
        <Languages />
        <section className="card pad stack-s"><h3 id="theme-h">{t('theme')}</h3>
          <div className="seg" role="radiogroup" aria-labelledby="theme-h">{[['light', t('light')], ['dark', t('dark')]].map(([k, l]) => <button key={k} role="radio" aria-checked={theme === k} className={theme === k ? 'on' : ''} onClick={() => setTheme(k)}>{l}</button>)}</div>
          <Toggle checked={dataSaver} onChange={setDataSaver} label={t('data_saver')}><span><b>{t('data_saver')}</b><span className="hint" style={{ display: 'block' }}>{t('data_saver_note')}</span></span></Toggle></section>
        <section className="card pad stack-s"><h3>{t('notifications')}</h3>
          <Toggle checked={nearby} disabled={!user} onChange={setNearby} label={t('notify_nearby')}>{t('notify_within', { r: rad })} {loc.areaName ? `${t('of')} ${loc.areaName}` : ''}</Toggle>
          {nearby && <input type="range" min="2" max="50" value={rad} onChange={(e) => patchMe({ notify_radius_km: +e.target.value })} aria-label={t('notify_radius')} />}
          {!loc.lat && <div className="hint">{t('pick_centre')}</div>}
          <div className="hint">{t('alerts_mock')}</div></section>
        {user && <section className="card pad stack-s"><h3>{t('host_mode')}</h3>
          <p className="small muted">{t('host_mode_note')}</p><Link className="btn primary block" to="/host">{t('open_host')}</Link>
          {user.is_admin && <Link className="btn haldi block" to="/admin">{t('admin_link')}</Link>}</section>}
        <section className="banner info small"><b>{t('safety_h')}</b> {t('safety')} {t('emergency_call')} <a className="lnk" href="tel:112">112</a>.</section>
        {user && <button className="btn block" onClick={() => { logout(); showToast(t('logged_out')); }}>{t('log_out')}</button>}
        <p className="tiny muted" style={{ textAlign: 'center' }}><button onClick={tapVer} style={{ border: 0, background: 'none', font: 'inherit', color: 'inherit', minHeight: 44 }}>Chalo v0.3 · PROTOTYPE</button><br />{t('demo_note')}</p>
      </main>
    </>
  );
}
