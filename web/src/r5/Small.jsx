import './r5.css';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../ctx.jsx';
import { get, post, del } from '../api.js';
import { I } from '../icons.jsx';
import { safeGet } from './lib.js';
import { lsGet, lsSet } from '../util.js';

/** Festival / seasonal shelves at the top of Explore. */
export default function Shelves({ city, current, onPick }) {
  const { t } = useApp(); const [d, setD] = useState(null);
  useEffect(() => { let off = false; safeGet('/shelves', { city, include_empty: 1 }).then((x) => !off && setD(x)).catch(() => {}); return () => { off = true; }; }, [city]);
  const list = (d?.shelves || []).filter((s) => s.status === 'active' || (s.status === 'upcoming' && (s.weeks_away ?? 9) <= 6));
  if (!list.length) return null;
  return (
    <section aria-label={t('shelves_h')} style={{ margin: '4px 0 10px' }}>
      <div className="fademask"><div className="shelves" role="group" aria-label={t('shelves_h')}>{list.map((s) => {
        const on = current === s.slug; const n = (s.events || []).length;
        return <button key={s.slug} className={'shelf' + (on ? ' on' : '')} aria-pressed={on} onClick={() => onPick(on ? '' : s.slug)}>
          <b>{s.name}</b>
          <span className="small">{s.status === 'upcoming' ? t('shelf_in_weeks', { n: s.weeks_away }) : t('shelf_n_plans', { n })}{s.approx ? ` · ${t('shelf_approx')}` : ''}</span>
        </button>; })}</div></div>
    </section>
  );
}

/** "Catch me up" for late joiners at the top of a chat. */
export function Catchup({ roomId }) {
  const { t } = useApp(); const [d, setD] = useState(null); const key = 'chalo_cu_' + roomId; const [hide, setHide] = useState(() => lsGet(key, false));
  useEffect(() => { if (hide) return; let off = false; safeGet(`/rooms/${roomId}/catchup`).then((x) => !off && setD(x)).catch(() => {}); return () => { off = true; }; }, [roomId, hide]);
  if (hide || !d || !(d.bullets || []).length) return null;
  return <section className="catchup card pad" aria-label={t('cu_h')}>
    <div className="row between"><b>{t('cu_h')}</b><button className="back" style={{ margin: -8 }} onClick={() => { lsSet(key, true); setHide(true); }} aria-label={t('dismiss')}><I.x size={18} /></button></div>
    <ul>{d.bullets.map((b, i) => <li key={i}>{b.text}</li>)}</ul>
    <div className="tiny muted">{t('cu_note')}{d.new_messages > 0 ? ` · ${t('cu_new', { n: d.new_messages })}` : ''}</div>
  </section>;
}

/** Read-in-another-language toggle for the plan description (machine translated, labelled). */
export function Translate({ e, onText }) {
  const { t, lang } = useApp(); const [l, setL] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [demo, setDemo] = useState(false);
  const pick = async (k) => {
    setErr(''); if (!k || k === l) { setL(''); onText(null); return; }
    setBusy(true);
    try { const d = await get(`/events/${e.id}/translate`, { lang: k }); const tx = d.description ?? d.translated?.description ?? d.text ?? d.translation; if (!tx) throw new Error(t('tr_fail')); onText({ description: tx, title: d.title ?? d.translated?.title }); setL(k); setDemo(d.demo_translation !== false); }
    catch (x) { setErr(x.status === 404 ? t('tr_unavailable') : x.message); }
    setBusy(false);
  };
  return <div className="r5-tr"><div className="chips" role="group" aria-label={t('tr_h')}>{[['hi', 'हिन्दी'], ['te', 'తెలుగు'], ['kn', 'ಕನ್ನಡ']].map(([k, n]) => <button key={k} className={'chip' + (l === k ? ' on' : '')} aria-pressed={l === k} disabled={busy} onClick={() => pick(k)}>{t('tr_read_in', { lang: n })}</button>)}{l && <button className="chip" onClick={() => pick('')}>{t('tr_original')}</button>}</div>
    {l && <div className="tiny muted" role="status">{demo ? t('tr_label_demo') : t('tr_label')} {t('tr_templates')}</div>}{err && <div className="tiny" role="alert" style={{ color: 'var(--error-text)' }}>{err}</div>}</div>;
}

export function FamiliarLine({ e }) {
  const { t, user } = useApp();
  if (!user || e.familiar_hidden || e.familiar_count == null) return null;
  const a = e.familiar_count || 0; const b = e.first_timers_count || 0;
  if (!a && !b) return null;
  return <p className="small r5-fam" style={{ margin: '6px 0 0' }}>{[a > 0 && t('fam_known', { n: a }), b > 0 && t('fam_first', { n: b })].filter(Boolean).join(' · ')}</p>;
}

/** "Hold my spot for next 4" on attended series plans. */
export function HoldSpot({ e }) {
  const { t, showToast, user } = useApp(); const [held, setHeld] = useState(null); const [busy, setBusy] = useState(false);
  const sid = e.series_id;
  useEffect(() => { if (!sid || !user) return; safeGet('/me/holds').then((d) => { if (d) setHeld((d.holds || d.series || []).some((h) => (h.series_id || h.id) === sid)); }).catch(() => {}); }, [sid, user?.id]);
  if (!sid || e.myRegistration?.state !== 'attended') return null;
  const go = async () => { setBusy(true); try { if (held) { await del(`/series/${sid}/hold`); setHeld(false); showToast(t('hold_released')); } else { await post(`/series/${sid}/hold`, { count: 4 }); setHeld(true); showToast(t('hold_done')); } } catch (x) { showToast(x.code === 'HOLD_LIMIT' ? t('hold_limit') : x.message, true); } setBusy(false); };
  return <section className="card pad"><h3>{t('hold_h')}</h3><p className="small muted" style={{ margin: '2px 0 8px' }}>{t('hold_note')}</p><button className={'btn block' + (held ? '' : ' primary') + (busy ? ' busy' : '')} disabled={busy} aria-pressed={!!held} onClick={go}>{held ? t('hold_release') : t('hold_btn')}</button></section>;
}

export function FollowPrefs({ handle }) {
  const { t, showToast } = useApp(); const [p, setP] = useState({ broadcasts: true, first_look: true });
  const save = async (k, v) => { const n = { ...p, [k]: v }; setP(n); try { await post(`/hosts/${handle}/follow/preferences`, n); } catch (e) { if (e.status !== 404) showToast(e.message, true); } };
  return <div className="stack-s" style={{ marginTop: 10, background: 'var(--paper)', color: 'var(--text)', border: '2px solid var(--ink)', borderRadius: 12, padding: 10 }}>
    <label className="toggle"><span className="grow small">{t('fp_broadcast')}</span><input type="checkbox" role="switch" checked={p.broadcasts} onChange={(e) => save('broadcasts', e.target.checked)} /><span className="sw" aria-hidden="true" /></label>
    <label className="toggle"><span className="grow small">{t('fp_first')}</span><input type="checkbox" role="switch" checked={p.first_look} onChange={(e) => save('first_look', e.target.checked)} /><span className="sw" aria-hidden="true" /></label></div>;
}
