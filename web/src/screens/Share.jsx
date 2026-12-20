import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useApp } from '../ctx.jsx';
import { get } from '../api.js';
import { I } from '../icons.jsx';
import { Skeleton } from '../components.jsx';
import { fmtWhen, setTitle } from '../util.js';

/** Public page behind a "Share my plan" link: where someone is going, and whether they arrived. */
export default function Share() {
  const { token } = useParams(); const { t } = useApp();
  const [d, setD] = useState(null); const [err, setErr] = useState('');
  useEffect(() => { setTitle(t('shared_plan')); get('/share/' + token).then(setD).catch((e) => setErr(e.status === 410 ? t('share_expired') : e.message)); }, [token]);
  return <>
    <header className="topbar"><Link to="/" className="back" aria-label={t('back')}><I.back /></Link><h1>{t('shared_plan')}</h1></header>
    <main className="page stack">
      {err ? <div className="banner warn" role="alert">{err}</div> : !d ? <Skeleton n={2} h={100} /> : <>
        <div className="hero"><div className="small">{t('sharer_going', { name: d.sharer_first_name })}</div><h2 style={{ fontSize: 26 }}>{d.event.title}</h2><div className="small">{fmtWhen(d.event.starts_at)} · {d.event.area}</div></div>
        <div className="card pad stack-s"><div><b>{t('meeting_point')}:</b> {d.event.meeting_point || d.event.area}</div><div><b>{t('host')}:</b> {d.host_first_name}</div>
          <div className={'banner ' + (d.arrived?.arrived_at ? 'ok' : '')} role="status">{d.arrived?.arrived_at ? <><I.tick size={14} /> {t('arrived_at', { time: fmtWhen(d.arrived.arrived_at) })}</> : t('not_arrived')}</div>
          {d.arrived?.home_at && <div className="banner ok" role="status"><I.tick size={14} /> {t('home_at', { time: fmtWhen(d.arrived.home_at) })}</div>}</div>
        <a className="btn danger block" href="tel:112"><I.phone size={18} />{t('call_112')}</a>
        <p className="tiny muted">{t('share_view_note')}</p></>}
    </main></>;
}
