import './r5.css';
import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { get, post, arr } from '../api.js';
import { Skeleton } from '../components.jsx';
import { photoUrl } from '../components.jsx';
import { fmtWhen } from '../util.js';
import { useApp } from '../ctx.jsx';

/** Lazy-loaded collapsible moderation list. `load` returns rows; `row` renders one; reloads after an action. */
function Section({ title, load, row }) {
  const { t } = useApp(); const [open, setOpen] = useState(false); const [rows, setRows] = useState(null); const [err, setErr] = useState('');
  const fetchRows = useCallback(() => load().then(setRows).catch((e) => { setErr(e.message); setRows([]); }), [load]);
  useEffect(() => { fetchRows(); }, []);
  return <details className="card pad adm-sec" onToggle={(e) => setOpen(e.currentTarget.open)}><summary><h2 style={{ display: 'inline', fontSize: 18 }}>{title}</h2>{rows && <span className="tag" style={{ marginLeft: 8 }}>{rows.length}</span>}</summary>
    <div className="stack-s" style={{ marginTop: 10 }}>{err && <div className="banner bad small" role="alert">{err}</div>}{rows === null ? <Skeleton n={2} h={60} /> : rows.length === 0 ? <p className="small muted">{t('ad_none')}</p> : rows.map((r) => row(r, fetchRows))}</div></details>;
}
function Act({ label, danger, onDo }) {
  const { showToast } = useApp(); const [busy, setBusy] = useState(false);
  return <button className={'btn sm' + (danger ? ' danger' : '')} disabled={busy} onClick={async () => { setBusy(true); try { await onDo(); } catch (e) { showToast(e.message, true); } setBusy(false); }}>{label}</button>;
}
const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);

export default function AdminLists() {
  const { t, showToast } = useApp();
  return <>
    <Section title={t('ad_crews')} load={() => get('/admin/crews').then((d) => arr(d, 'crews'))} row={(c, reload) => <div key={c.id} className="listitem" style={{ alignItems: 'flex-start' }}><div className="grow"><b>{c.name || 'Unnamed crew'}</b> <span className={'tag' + (c.status === 'active' ? ' ok' : '')}>{c.status}</span>
      <div className="small muted">{(c.members || []).map((m) => `${m.first_name}${m.state !== 'member' ? ` (${m.state})` : ''}`).join(', ')}</div><div className="tiny muted">{fmtWhen(c.created_at)}</div></div>
      {(c.actions || (c.status === 'dissolved' ? [] : ['dissolve'])).includes('dissolve') && <Act danger label="Dissolve" onDo={async () => { if (!confirm('Dissolve this crew and archive its chat?')) return; await post(`/admin/crews/${c.id}/dissolve`); showToast('Crew dissolved'); reload(); }} />}</div>} />
    <Section title={t('ad_album')} load={() => get('/admin/album-reports').then((d) => arr(d, 'photos'))} row={(p, reload) => <div key={p.id} className="listitem" style={{ alignItems: 'flex-start' }}>{p.url && !p.hidden ? <img src={photoUrl(p.url)} alt="Reported album photo" width={56} height={56} style={{ borderRadius: 8, objectFit: 'cover' }} /> : <div className="alb-ph" style={{ width: 56, aspectRatio: '1' }} aria-hidden="true" />}
      <div className="grow"><b>{p.reports || 0} report{p.reports === 1 ? '' : 's'}</b> {!!p.hidden && <span className="tag warn">Hidden</span>} {!!p.appealed && <span className="tag haldi">Appealed</span>}<div className="tiny muted">{fmtWhen(p.created_at)}</div>
        <div className="row wrap" style={{ marginTop: 6 }}>{(p.actions || [p.hidden ? 'restore' : 'hide']).map((a) => <Act key={a} danger={a === 'hide'} label={cap(a)} onDo={async () => { await post(`/admin/album-photos/${p.id}/${a}`); showToast(a === 'hide' ? 'Photo hidden' : 'Photo restored'); reload(); }} />)}</div></div></div>} />
    <RequestsSection />
  </>;
}
function RequestsSection() {
  const { t, showToast } = useApp(); const [st, setSt] = useState('reported'); const [n, setN] = useState(null);
  useEffect(() => { get('/admin/requests', { status: 'reported' }).then((d) => setN(arr(d, 'requests').length)).catch(() => {}); }, [st]);
  return <details className="card pad adm-sec"><summary><h2 style={{ display: 'inline', fontSize: 18 }}>{t('ad_requests')}</h2>{n != null && <span className="tag" style={{ marginLeft: 8 }}>{n}</span>}</summary>
    <div className="seg three" role="radiogroup" aria-label="Request filter" style={{ margin: '10px 0' }}>{['reported', 'open', 'hidden'].map((k) => <button key={k} role="radio" aria-checked={st === k} className={st === k ? 'on' : ''} onClick={() => setSt(k)}>{cap(k)}</button>)}</div>
    <ReqList key={st} st={st} showToast={showToast} t={t} /></details>;
}
function ReqList({ st, showToast, t }) {
  const [rows, setRows] = useState(null); const [err, setErr] = useState('');
  const load = useCallback(() => get('/admin/requests', { status: st }).then((d) => setRows(arr(d, 'requests'))).catch((e) => { setErr(e.message); setRows([]); }), [st]);
  useEffect(() => { load(); }, [load]);
  if (rows === null) return <Skeleton n={2} h={60} />;
  return <div className="stack-s">{err && <div className="banner bad small" role="alert">{err}</div>}{rows.length === 0 ? <p className="small muted">{t('ad_none')}</p> : rows.map((r) => <div key={r.id} className="listitem" style={{ alignItems: 'flex-start' }}><div className="grow"><b>{r.title}</b> {!!r.hidden && <span className="tag warn">Hidden</span>}<div className="small muted">{[r.area, `+${r.plus_count ?? 0}`, r.status].filter(Boolean).join(' · ')}</div>
    {(r.reports || []).length > 0 && <div className="tiny">{r.reports.length} report{r.reports.length === 1 ? '' : 's'}: {r.reports.map((x) => x.reason).join('; ').slice(0, 120)}</div>}
    <div className="row wrap" style={{ marginTop: 6 }}>{(r.actions || [r.hidden ? 'restore' : 'hide']).map((a) => <Act key={a} danger={a === 'hide'} label={cap(a)} onDo={async () => { await post(`/admin/requests/${r.id}/${a}`); showToast(a === 'hide' ? 'Request hidden' : 'Request restored'); load(); }} />)}</div></div></div>)}</div>;
}
