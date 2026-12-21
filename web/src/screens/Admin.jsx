import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { get, post, arr } from '../api.js';
import { I } from '../icons.jsx';
import { Skeleton, Empty, Sheet } from '../components.jsx';
import { safeGet } from '../r5/lib.js';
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
  const [ask, setAsk] = useState(null); const [note, setNote] = useState(''); const [busy, setBusy] = useState(false);
  const needNote = (title, go) => { setNote(''); setAsk({ title, go }); };
  const submitNote = async () => { setBusy(true); try { await ask.go(note.trim()); setAsk(null); } catch (e) { showToast(e.message, true); } setBusy(false); };
  const resolveAll = async (ids, action, nt) => { for (const id of ids) await post(`/admin/reports/${id}/resolve`, nt ? { action, note: nt } : { action }); showToast('Resolved'); load(); };
  const resolve = (ids, action, label) => (action === 'dismiss' ? resolveAll(ids, action).catch((e) => showToast(e.message, true)) : needNote(label, (nt) => resolveAll(ids, action, nt)));
  const groups = (() => { if (!reports) return null; const m = new Map(); reports.forEach((r) => { const k = r.target_type + ':' + r.target_id; if (!m.has(k)) m.set(k, { k, first: r, rs: [] }); m.get(k).rs.push(r); }); return [...m.values()]; })();
  const [vreqs, setVreqs] = useState([]);
  useEffect(() => { safeGet('/admin/verification-requests').then((x) => x && setVreqs(arr(x, 'requests').length ? arr(x, 'requests') : arr(x, 'hosts'))).catch(() => {}); }, []);
  const [flags, setFlags] = useState([]);
  useEffect(() => { get('/admin/flagged-events').then((x) => setFlags(arr(x, 'events').length ? arr(x, 'events') : arr(x, 'flagged'))).catch(() => {}); }, []);
  const dismiss = async (id) => { try { await post(`/admin/flagged-events/${id}/dismiss`); setFlags((f) => f.filter((x) => (x.event_id || x.id) !== id)); showToast('Dismissed'); } catch (e) { showToast(e.message, true); } };
  const verify = (h) => needNote(`Verify ${h.display_name}`, async (nt) => { await post(`/admin/hosts/${h.id}/verify`, { note: nt }); showToast('Host verified'); load(); setVreqs((l) => l.filter((x) => (x.host_id || x.id) !== h.id)); });
  return (
    <>
      <header className="topbar"><Link to="/me" className="back" aria-label="Back"><I.back /></Link><h1>Admin</h1></header>
      <main className="page stack">
        {err && <div className="banner bad">{err} (admin login needed)</div>}
        <h2>Reports queue{groups && groups.length > 0 && <span className="tag warn" style={{ marginLeft: 8 }}>{groups.length}</span>}</h2>
        {!groups ? <Skeleton n={2} h={80} /> : groups.length === 0 ? <Empty emoji="✅" text="Queue is clear." /> : groups.map(({ k, first: r, rs }) => { const t = r.target || {}; const lead = t.title || t.body || t.first_name || r.target_title || `Reported ${r.target_type}`; const typeLabel = { event: 'Plan', message: 'Chat message', user: 'Member', host: 'Host', room: 'Chat room' }[r.target_type] || r.target_type; const ids = rs.map((x) => x.id); return <div key={k} className="card pad"><div className="row between"><span className="tag warn">{typeLabel}</span>{rs.length > 1 && <span className="tag bad">{rs.length} reports</span>}<span className="tiny muted">{fmtWhen(r.created_at)}</span></div><h3 style={{ margin: '6px 0 2px' }}>{lead}</h3>{rs.map((x) => <p key={x.id} className="small" style={{ margin: 0 }}><b>Reason:</b> {x.reason}</p>)}<div className="row wrap" style={{ marginTop: 8 }}><button className="btn sm" onClick={() => resolve(ids, 'dismiss')}>Dismiss</button><button className="btn sm" onClick={() => resolve(ids, 'warn', `Warn: ${lead}`)}>Warn</button>{r.target_type === 'event' && <button className="btn sm danger" onClick={() => resolve(ids, 'cancel_event', `Cancel plan: ${lead}`)}>Cancel plan</button>}</div></div>; })}
        {flags.length > 0 && <><h2>Flagged events</h2>{flags.map((f) => { const id = f.event_id || f.id; const e = f.event || f; return <div key={id} className="card pad stack-s"><div className="row between"><b>{e.title || f.title}</b><span className="tag warn">Flagged</span></div><div className="small muted">{(f.reasons || f.flags || [f.reason]).filter(Boolean).map((r) => (typeof r === 'string' ? r : r.message || r.code)).join(' · ')}</div><div className="row"><Link className="btn sm" to={`/e/${e.slug || id}`}>View</Link><button className="btn sm" onClick={() => dismiss(id)}>Dismiss</button></div></div>; })}</>}
        <AdminLists />
        {vreqs.length > 0 && <><h2>Verification requests <span className="tag warn">{vreqs.length}</span></h2>{vreqs.map((v) => { const h = v.host || v; return <div key={h.id || v.id} className="listitem"><div className="grow"><b>{h.display_name}</b><div className="small muted">@{h.handle}{v.note || v.message ? ` · ${v.note || v.message}` : ''}</div></div><button className="btn sm teal" onClick={() => verify({ id: h.host_id || h.id, display_name: h.display_name })}>Verify</button></div>; })}</>}
        <h2>Verify hosts</h2>
        {hosts.length === 0 ? <p className="muted small">No hosts.</p> : hosts.map((h) => <div key={h.id} className="listitem"><div className="grow"><b>{h.display_name}</b><div className="small muted">@{h.handle} · {tierName(h.tier)}</div></div>{h.verified ? <span className="tag ok">Verified</span> : <button className="btn sm teal" onClick={() => verify(h)}>Verify</button>}</div>)}
      </main>
      {ask && <Sheet title={ask.title} onClose={() => setAsk(null)}><p className="small muted">A note is required. It is saved in the audit log.</p><div className="field"><label className="f" htmlFor="adm-note">Note (required)</label><textarea id="adm-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></div><div className="row"><button className="btn grow" onClick={() => setAsk(null)}>Back</button><button className={'btn primary grow' + (busy ? ' busy' : '')} disabled={busy || note.trim().length < 3} onClick={submitNote}>Confirm</button></div></Sheet>}
    </>
  );
}
