import { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useApp } from '../ctx.jsx';
import { post, get, arr } from '../api.js';

export default function Dev() {
  const { devOn, devShow, setDevShow, showToast, setUser, logout } = useApp();
  const loc = useLocation();
  const { login, refreshMe } = useApp();
  const [accts, setAccts] = useState([]);
  const [open, setOpen] = useState(false); const [evs, setEvs] = useState([]); const [sel, setSel] = useState(''); const [n, setN] = useState(3);
  useEffect(() => { if (open) { get('/dev/demo-accounts').then((d) => setAccts(d.accounts || [])).catch(() => {}); } if (open) get('/events').then((d) => { const l = arr(d, 'events'); setEvs(l); if (!sel && l[0]) setSel(l[0].id); }).catch(() => {}); }, [open]);
  if (!devOn || !devShow) return null;
  const hide = /^\/(e|chat|host\/new|host\/edit)/.test(loc.pathname);
  if (hide) return null;
  const run = async (label, fn) => { try { await fn(); showToast('DEV: ' + label + ' done'); } catch (e) { showToast(e.message, true); } };
  return (
    <>
      <div className="devwrap"><button className="devfab" onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Developer simulator">DEV</button></div>
      {open && <div className="card pad stack-s devpanel">
        <div className="row between"><b>Simulator · DEMO ONLY</b><button className="chip" style={{ minHeight: 32 }} onClick={() => { setDevShow(false); setOpen(false); }}>Hide</button></div>
        <select value={sel} onChange={(e) => setSel(e.target.value)} aria-label="Event">{evs.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}</select>
        <div className="row wrap">{[24, 48].map((h) => <button key={h} className="btn sm" onClick={() => run(`+${h}h`, () => post('/dev/clock', { advance_hours: h }))}>+{h}h</button>)}</div>
        <div className="row"><input type="number" min="1" value={n} onChange={(e) => setN(+e.target.value)} style={{ width: 70 }} /><button className="btn sm grow" onClick={() => run('confirms added', () => post(`/dev/event/${sel}/add-confirms`, { n }))}>Add confirms</button></div>
        <div className="row wrap"><button className="btn sm" onClick={() => run('deadline run', () => post(`/dev/event/${sel}/run-deadline`))}>Run deadline</button><button className="btn sm" onClick={() => run('completed', () => post(`/dev/event/${sel}/complete`))}>Complete</button></div>
        <select aria-label="Log in as demo user" defaultValue="" onChange={(e) => e.target.value && run('logged in', async () => { const d = await post('/dev/login-as', { phone: e.target.value }); login(d.user, d.token); })}><option value="">Log in as…</option>{accts.map((a) => <option key={a.phone} value={a.phone}>{a.name} ({a.role})</option>)}</select>
        <button className="btn sm danger" onClick={() => confirm('Reset all demo data?') && run('reset', async () => { await post('/dev/reset'); logout(); location.reload(); })}>Reset data</button>
      </div>}
    </>
  );
}
