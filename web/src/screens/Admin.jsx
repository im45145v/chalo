import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { get, post, arr } from '../api.js';
import { I } from '../icons.jsx';
import { Skeleton, Empty } from '../components.jsx';
import { fmtWhen, setTitle, tierName } from '../util.js';
import { useApp } from '../ctx.jsx';
import AdminLists from '../r5/AdminLists.jsx';

export default function Admin() {
  const { showToast } = useApp();
  const [d, setD] = useState(null); const [err, setErr] = useState('');
  const [hosts, setHosts] = useState([]);
  const load = () => { get('/admin/reports').then(setD).catch((e) => { setErr(e.message); setD({}); }); get('/admin/hosts').then((x) => setHosts(x.hosts || [])).catch(() => {}); };
  useEffect(() => { setTitle('Admin'); load(); }, []);
  const reports = d ? arr(d, 'reports') : null;
  const resolve = async (id, action) => { try { await post(`/admin/reports/${id}/resolve`, { action }); showToast('Resolved'); load(); } catch (e) { showToast(e.message, true); } };
  const [flags, setFlags] = useState([]);
  useEffect(() => { get('/admin/flagged-events').then((x) => setFlags(arr(x, 'events').length ? arr(x, 'events') : arr(x, 'flagged'))).catch(() => {}); }, []);
  const dismiss = async (id) => { try { await post(`/admin/flagged-events/${id}/dismiss`); setFlags((f) => f.filter((x) => (x.event_id || x.id) !== id)); showToast('Dismissed'); } catch (e) { showToast(e.message, true); } };
  const verify = async (id) => { try { await post(`/admin/hosts/${id}/verify`); showToast('Host verified'); load(); } catch (e) { showToast(e.message, true); } };
  return (
    <>
      <header className="topbar"><Link to="/me" className="back" aria-label="Back"><I.back /></Link><h1>Admin</h1></header>
      <main className="page stack">
        {err && <div className="banner bad">{err} (admin login needed)</div>}
        <h2>Reports queue</h2>
        {!reports ? <Skeleton n={2} h={80} /> : reports.length === 0 ? <Empty emoji="✅" text="Queue is clear." /> : reports.map((r) => { const t = r.target || {}; const lead = t.title || t.body || t.first_name || r.target_title || `Reported ${r.target_type}`; const typeLabel = { event: 'Plan', message: 'Chat message', user: 'Member', host: 'Host' }[r.target_type] || r.target_type; return <div key={r.id} className="card pad"><div className="row between"><span className="tag warn">{typeLabel}</span><span className="tiny muted">{fmtWhen(r.created_at)}</span></div><h3 style={{ margin: '6px 0 2px' }}>{lead}</h3><p className="small" style={{ margin: 0 }}><b>Reason:</b> {r.reason}</p><div className="row wrap" style={{ marginTop: 8 }}><button className="btn sm" onClick={() => resolve(r.id, 'dismiss')}>Dismiss</button><button className="btn sm" onClick={() => resolve(r.id, 'warn')}>Warn</button>{r.target_type === 'event' && <button className="btn sm danger" onClick={() => resolve(r.id, 'cancel_event')}>Cancel plan</button>}</div></div>; })}
        {flags.length > 0 && <><h2>Flagged events</h2>{flags.map((f) => { const id = f.event_id || f.id; const e = f.event || f; return <div key={id} className="card pad stack-s"><div className="row between"><b>{e.title || f.title}</b><span className="tag warn">Flagged</span></div><div className="small muted">{(f.reasons || f.flags || [f.reason]).filter(Boolean).map((r) => (typeof r === 'string' ? r : r.message || r.code)).join(' · ')}</div><div className="row"><Link className="btn sm" to={`/e/${e.slug || id}`}>View</Link><button className="btn sm" onClick={() => dismiss(id)}>Dismiss</button></div></div>; })}</>}
        <AdminLists />
        <h2>Verify hosts</h2>
        {hosts.length === 0 ? <p className="muted small">No hosts.</p> : hosts.map((h) => <div key={h.id} className="listitem"><div className="grow"><b>{h.display_name}</b><div className="small muted">@{h.handle} · {tierName(h.tier)}</div></div>{h.verified ? <span className="tag ok">Verified</span> : <button className="btn sm teal" onClick={() => verify(h.id)}>Verify</button>}</div>)}
      </main>
    </>
  );
}
