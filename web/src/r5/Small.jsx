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
  const list = (d?.shelves || []).filter((s) => (s.status === 'active' || (s.status === 'upcoming' && (s.weeks_away ?? 9) <= 6)) && ((s.events || []).length > 0 || current === s.slug));
  if (!list.length) return null;
  return (
    <section aria-label={t('shelves_h')} style={{ margin: '4px 0 10px' }}>
      <div className="fademask"><div className="shelves" role="group" aria-label={t('shelves_h')}>{list.map((s) => {
        const on = current === s.slug; const n = (s.events || []).length;
        return <button key={s.slug} className={'shelf' + (on ? ' on' : '')} aria-pressed={on} onClick={() => onPick(on ? '' : s.slug)}>
          <b>{s.name}</b>
          <span className="small">{s.status === 'upcoming' ? `${t('shelf_in_weeks', { n: s.weeks_away })} · ` : ''}{t(n === 1 ? 'shelf_n_plan' : 'shelf_n_plans', { n })}{s.approx ? ` · ${t('shelf_approx')}` : ''}</span>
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
    try { const d = await get(`/events/${e.id}/translate`, { lang: k }); const f = d.fields || {}; const tx = f.description; if (!tx) throw new Error(t('tr_fail')); onText({ description: tx, title: f.title }); setL(k); setDemo(!!d.demo_translation); }
    catch (x) { setErr(x.status === 404 || x.status === 400 ? t('tr_unavailable') : x.message); }
    setBusy(false);
  };
  return <div className="r5-tr"><div className="chips wrapx" role="group" aria-label={t('tr_h')}>{[['hi', 'हिन्दी'], ['te', 'తెలుగు'], ['kn', 'ಕನ್ನಡ']].map(([k, n]) => <button key={k} className={'chip' + (l === k ? ' on' : '')} aria-pressed={l === k} disabled={busy} onClick={() => pick(k)}>{t('tr_read_in', { lang: n })}</button>)}{l && <button className="chip" onClick={() => pick('')}>{t('tr_original')}</button>}</div>
    {l && <div className="tiny muted" role="status">{demo && <span className="tag warn" style={{ marginRight: 6 }}>{t('tr_demo_tag')}</span>}{demo ? t('tr_label_demo') : t('tr_label')} {t('tr_templates')}</div>}{err && <div className="tiny" role="alert" style={{ color: 'var(--error-text)' }}>{err}</div>}</div>;
}

export function FamiliarLine({ e }) {
  const { t, user } = useApp();
  if (!user || e.familiar_hidden) return null;
  // Round 5 security: exact counts are never sent. Only a coarse bucket ('a few' | 'several' | null) and first_timers_count (null below 3).
  const bucket = e.familiar_bucket === 'a few' ? t('fam_few') : e.familiar_bucket === 'several' ? t('fam_several') : null;
  const ft = typeof e.first_timers_count === 'number' && e.first_timers_count >= 3 ? e.first_timers_count : 0;
  if (!bucket && !ft) return null;
  return <p className="small r5-fam" style={{ margin: '6px 0 0' }}>{[bucket && t('fam_known_bucket', { b: bucket }), ft > 0 && t('fam_first', { n: ft })].filter(Boolean).join(' · ')}</p>;
}

/** "Hold my spot for next 4" on attended series plans. */
export function HoldSpot({ e }) {
  const { t, showToast, user } = useApp(); const [held, setHeld] = useState(null); const [busy, setBusy] = useState(false);
  const sid = e.series_id || e.series?.id;
  useEffect(() => { if (!sid || !user) return; safeGet('/me/holds').then((d) => { if (d) setHeld((d.holds || []).some((h) => h.series?.id === sid && h.holding !== false)); }).catch(() => {}); }, [sid, user?.id]);
  if (!sid || e.myRegistration?.state !== 'attended') return null;
  const go = async () => { setBusy(true); try { if (held) { await del(`/series/${sid}/hold`); setHeld(false); showToast(t('hold_released')); } else { await post(`/series/${sid}/hold`, { count: 4 }); setHeld(true); showToast(t('hold_done')); } } catch (x) { showToast(x.code === 'HOLD_LIMIT' ? t('hold_limit') : x.message, true); } setBusy(false); };
  return <section className="card pad"><h3>{t('hold_h')}</h3><p className="small muted" style={{ margin: '2px 0 8px' }}>{t('hold_note')}</p><button className={'btn block' + (held ? '' : ' primary') + (busy ? ' busy' : '')} disabled={busy} aria-pressed={!!held} onClick={go}>{held ? t('hold_release') : t('hold_btn')}</button></section>;
}

export function FollowPrefs({ handle }) {
  const { t, showToast, user } = useApp(); const lk = `chalo_fp_${user?.id}_${handle}`;
  const [p, setP] = useState(() => { try { return { broadcasts: true, first_look: true, ...JSON.parse(localStorage.getItem(lk) || '{}') }; } catch { return { broadcasts: true, first_look: true }; } });
  const [busy, setBusy] = useState(false);
  const save = async (k, v) => {
    const prev = p; setP({ ...p, [k]: v }); setBusy(true);
    try { const d = await post(`/hosts/${handle}/follow/preferences`, { [k]: v }); const n = { broadcasts: !!d.broadcasts, first_look: !!d.first_look }; setP(n); try { localStorage.setItem(lk, JSON.stringify(n)); } catch {} showToast(t('saved')); }
    catch (e) { setP(prev); showToast(e.status === 404 ? t('fp_follow_first') : e.message, true); }
    setBusy(false);
  };
  return <div className="stack-s" role="group" aria-label={t('fp_h')} style={{ marginTop: 10, background: 'var(--paper)', color: 'var(--text)', border: '2px solid var(--ink)', borderRadius: 12, padding: 10 }}>
    <label className="toggle"><span className="grow small">{t('fp_broadcast')}</span><input type="checkbox" role="switch" disabled={busy} checked={p.broadcasts} onChange={(e) => save('broadcasts', e.target.checked)} /><span className="sw" aria-hidden="true" /></label>
    <label className="toggle"><span className="grow small">{t('fp_first')}</span><input type="checkbox" role="switch" disabled={busy} checked={p.first_look} onChange={(e) => save('first_look', e.target.checked)} /><span className="sw" aria-hidden="true" /></label></div>;
}

/** Character counter that only appears near the limit (from 80%). Polite live region so screen readers hear the warning once. */
export function CharCount({ value = '', max, id }) {
  const { t } = useApp(); const n = String(value).length;
  if (n < max * 0.8) return null;
  const over = n > max; const left = max - n;
  return <div id={id} className={'cc' + (left <= max * 0.05 ? ' warn' : '')} role="status" aria-live="polite">{over ? t('chars_over', { n: -left }) : t('chars_left', { n: left })}</div>;
}
