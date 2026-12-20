import { useEffect, useState, useCallback } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { useApp } from '../ctx.jsx';
import { get, post, del, arr } from '../api.js';
import { I } from '../icons.jsx';
import { Skeleton, Empty, Sheet, Cover, Progress, Pills } from '../components.jsx';
import { fmtWhen, rupees, setTitle, initial, localInputToIso, isoToLocalInput, tierName } from '../util.js';

const Back = ({ to = '/host' }) => <Link to={to} className="back" aria-label="Back"><I.back /></Link>;

export function HostDash() {
  const { user, requireLogin } = useApp();
  const [menu, setMenu] = useState(null); const [sheet, setSheet] = useState(null); const [items, setItems] = useState(null); const [noHost, setNoHost] = useState(false); const [h, setH] = useState({ display_name: '', handle: '', bio: '' }); const { showToast, loc } = useApp();
  const load = () => get('/host/events').then((d) => { setNoHost(false); setItems(arr(d, 'events')); }).catch((e) => { if (e.status === 403 || e.status === 404 || /host/i.test(e.message)) setNoHost(true); setItems([]); });
  useEffect(() => { setTitle('Host dashboard'); if (user) load(); }, [user?.id]);
  const mkHost = async () => { try { await post('/host/profile', { ...h, city_id: loc.city }); showToast('Host profile created'); load(); } catch (e) { showToast(e.message, true); } };
  const act = async (id, a, body) => { try { await post(`/host/events/${id}/${a}`, body); setItems(arr(await get('/host/events'), 'events')); showToast(a === 'cancel' ? 'Plan cancelled. Everyone is refunded.' : 'Done'); } catch (e) { showToast(e.message, true); } };
  if (!user) return <div className="page"><Empty text="Log in to host"><button className="btn primary" onClick={requireLogin}>Log in</button></Empty></div>;
  return (
    <>
      <header className="topbar"><Back to="/me" /><h1>Host dashboard</h1><Link to="/host/metrics" className="chip">Metrics</Link></header>
      <main className="page stack">
        {noHost ? <div className="card pad stack-s"><h2>Become a host</h2><p className="small muted">Run your own plans: treks, workshops, dine-outs. Tier T0 until the team verifies you.</p>{[['display_name', 'Host or group name'], ['handle', 'Handle (a-z, 0-9, _)'], ['bio', 'Short bio']].map(([k, l]) => <div className="field" key={k}><label className="f">{l}</label><input value={h[k]} onChange={(e) => setH({ ...h, [k]: k === 'handle' ? e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') : e.target.value })} /></div>)}<button className="btn primary block" disabled={!h.display_name || h.handle.length < 3} onClick={mkHost}>Create host profile</button></div> : <>
        <Link to="/host/new" className="btn primary block"><I.plus size={20} />Create a plan</Link>
        {items === null ? <Skeleton n={2} h={150} /> : items.length === 0 ? <Empty text="Yahan abhi kuch nahi… Host banoge? Create your first plan." /> :
          items.map((e) => (
            <div key={e.id} className="card" style={{ overflow: 'visible' }}><div className="cbody stack-s">
              <div className="row between"><h3>{e.title}</h3><span className="tag">{e.status}</span></div>
              <div className="small muted">{fmtWhen(e.starts_at)} · {e.area}</div>
              <Progress p={e.progress} />
              <div className="row" style={{ position: 'relative' }}>
                <Link className="btn primary sm grow" to={`/host/roster/${e.id}`}><I.people size={18} />Roster</Link>
                {e.status === 'draft' && <button className="btn sm" onClick={() => act(e.id, 'publish')}>Publish</button>}
                <button className="btn sm" aria-haspopup="menu" aria-expanded={menu === e.id} aria-label="More actions" onClick={() => setMenu(menu === e.id ? null : e.id)}><I.more /></button>
                {menu === e.id && <div className="card menu" role="menu">
                  <Link role="menuitem" className="btn ghost" style={{ justifyContent: 'flex-start', border: 0, boxShadow: 'none', borderRadius: 8, fontSize: 15 }} to={`/e/${e.slug || e.id}`}>View plan page</Link>
                  {['confirmed', 'running'].includes(e.status) && <button role="menuitem" onClick={() => { setMenu(null); act(e.id, 'complete'); }}>Mark complete</button>}
                  {['published', 'confirmed', 'full'].includes(e.status) && <button role="menuitem" onClick={() => { setMenu(null); setSheet({ kind: 'postpone', e }); }}>Postpone</button>}
                  <button role="menuitem" onClick={() => { setMenu(null); act(e.id, 'clone'); }}>Clone this plan</button>
                  {!['completed', 'cancelled'].includes(e.status) && <button role="menuitem" style={{ color: 'var(--error-text)' }} onClick={() => { setMenu(null); setSheet({ kind: 'cancel', e }); }}>Cancel plan…</button>}
                </div>}
              </div>
              </div></div>))}</>}
      </main>
      {sheet?.kind === 'cancel' && <Sheet title="Cancel this plan?" onClose={() => setSheet(null)}><p>Everyone who joined gets a full refund, including deposits. This cannot be undone.</p><p className="small muted">{sheet.e.title}</p><div className="stack-s"><button className="btn danger block" onClick={() => { const id = sheet.e.id; setSheet(null); act(id, 'cancel'); }}>Yes, cancel the plan</button><button className="btn block" onClick={() => setSheet(null)}>Keep the plan</button></div></Sheet>}
      {sheet?.kind === 'postpone' && <PostponeSheet e={sheet.e} onClose={() => setSheet(null)} onGo={(iso) => { const id = sheet.e.id; setSheet(null); act(id, 'postpone', { starts_at: iso }); }} />}
    </>
  );
}

function PostponeSheet({ e, onClose, onGo }) {
  const [v, setV] = useState(isoToLocalInput(e.starts_at));
  return <Sheet title="Postpone plan" onClose={onClose}><p className="small muted">Pick the new start time. Members get a free-cancel window.</p><div className="field"><label className="f" htmlFor="pp">New start</label><input id="pp" type="datetime-local" value={v} onChange={(x) => setV(x.target.value)} /></div><button className="btn primary block" onClick={() => onGo(localInputToIso(v))}>Postpone</button></Sheet>;
}

export function HostMetrics() {
  const [m, setM] = useState(null); const [err, setErr] = useState('');
  useEffect(() => { setTitle('Host metrics'); get('/host/metrics').then(setM).catch((e) => setErr(e.message)); }, []);
  const pct = (v) => (v == null ? '–' : `${Math.round(v <= 1 ? v * 100 : v)}%`);
  return (
    <>
      <header className="topbar"><Back /><h1>Your metrics</h1></header>
      <main className="page stack">
        {err ? <div className="banner bad">{err}</div> : !m ? <Skeleton n={1} h={140} /> : <>
          <div className="grid3"><div className="stat"><b>{pct(m.fill_rate)}</b><span className="tiny">Fill rate</span></div><div className="stat"><b>{pct(m.show_up_rate)}</b><span className="tiny">Show-up rate</span></div><div className="stat"><b>{pct(m.repeat_attendee_rate ?? m.repeat_rate)}</b><span className="tiny">Repeat attendees</span></div></div>
          <p className="small muted">Counted from confirmed and checked-in people only. Demo data.</p></>}
      </main>
    </>
  );
}

export function HostRoster() {
  const { id } = useParams();
  const { showToast } = useApp();
  const [d, setD] = useState(null); const [ev, setEv] = useState(null); const [sheet, setSheet] = useState(''); const [msg, setMsg] = useState(''); const [tok, setTok] = useState('');
  const load = useCallback(() => { get(`/host/events/${id}/roster`).then(setD).catch((e) => showToast(e.message, true)); get('/events/' + id).then(setEv).catch(() => {}); }, [id]);
  useEffect(() => { load(); }, [load]);
  const act = async (path, body, ok) => { try { await post(path, body); if (ok) showToast(ok); load(); } catch (e) { showToast(e.message, true); } };
  const checkIn = async (body) => { try { const r = await post(`/host/events/${id}/checkin`, body); const d = r.deposit_refunded_paise ?? r.refunded_paise ?? 0; showToast(d > 0 ? `Checked in. ${rupees(d)} deposit refunded.` : 'Checked in. No deposit on this plan.'); load(); } catch (e) { showToast(e.message, true); } };
  const announce = async () => { if (!msg.trim()) return; try { const r = await post(`/host/events/${id}/announce`, { body: msg }); setSheet(''); setMsg(''); showToast(r.delivered_via === 'chat' ? 'Posted and pinned in the group chat' : `Sent as a notification to ${r.notified} people (chat opens when confirmed)`); } catch (e) { showToast(e.message, true); } };
  const Sect = ({ list, label, children }) => !list?.length ? null : <section><h2>{label} ({list.length})</h2><div className="stack-s">{list.map((r) => (
    <div key={r.registration_id} className="listitem"><div className="ic" style={{ background: (r.avatar?.color || '#FFC21A') + 'cc', borderRadius: '50%' }}>{r.avatar?.emoji || initial(r.first_name)}</div><div className="grow"><b>{r.first_name}</b> {r.verified && <span className="tag ok">Verified</span>}<div className="tiny muted">{r.gender}{r.seats > 1 ? ` · ${r.seats} seats` : ''}{r.deposit_held_paise ? ` · deposit ${rupees(r.deposit_held_paise)} held` : ''}{r.checked_in_at ? ' · checked in' : ''}</div></div>{children(r)}</div>))}</div></section>;
  const total = d ? d.sure.length + d.maybe.length + d.waitlist.length + d.pending_approval.length : 0;
  return (
    <>
      <header className="topbar"><Back /><h1>{ev?.title || 'Roster'}</h1></header>
      <main className="page stack">
        {!d ? <Skeleton n={3} h={64} /> : <>
          <div className="card pad"><Progress p={d.progress} /><div className="tiny muted">Status: {d.status}</div></div>
          {d.warnings?.map((w) => <div key={w.code} className="banner warn">{w.message}</div>)}
          <div className="row wrap"><button className="btn primary sm" onClick={() => setSheet('ann')}>📣 Announce</button><button className="btn sm" onClick={() => setSheet('code')}>Check in by code</button></div>
          <Sect list={d.pending_approval} label="Needs approval">{(r) => <div className="row"><button className="btn sm primary" onClick={() => act(`/host/registrations/${r.registration_id}/approve`, {}, 'Approved')}>Approve</button><button className="btn sm" onClick={() => act(`/host/registrations/${r.registration_id}/reject`, {}, 'Rejected')}>Reject</button></div>}</Sect>
          <Sect list={d.sure} label="Confirmed (counts toward minimum)">{(r) => r.checked_in_at || r.state === 'attended' ? <span className="tag ok">In</span> : <button className="btn sm teal" onClick={() => checkIn({ registration_id: r.registration_id })}>Check in</button>}</Sect>
          <Sect list={d.maybe} label="Interested (maybe)">{() => <span className="tag warn">Not paid yet</span>}</Sect>
          <Sect list={d.waitlist} label="Waitlist">{() => null}</Sect>
          {total === 0 && <Empty text="No one yet. Share the link on WhatsApp." />}
        </>}
      </main>
      {sheet === 'ann' && <Sheet title="Announce to group" onClose={() => setSheet('')}><textarea value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Meeting point change, what to bring…" /><button className="btn primary block" style={{ marginTop: 10 }} onClick={announce}>Post & pin</button></Sheet>}
      {sheet === 'code' && <Sheet title="Check in by code" onClose={() => setSheet('')}><p className="small muted">Members show a QR pass in their plan. Type or scan its code here, or tick them manually in the list.</p><input value={tok} onChange={(e) => setTok(e.target.value)} placeholder="Pass code" /><button className="btn primary block" style={{ marginTop: 10 }} disabled={!tok} onClick={() => { checkIn({ qr_token: tok.trim() }); setSheet(''); setTok(''); }}>Check in</button></Sheet>}
    </>
  );
}

export function HostPage() {
  const { handle } = useParams();
  const { requireLogin, showToast } = useApp();
  const [d, setD] = useState(null); const [err, setErr] = useState('');
  const load = () => get('/hosts/' + handle).then((x) => { setD(x); setTitle(x.host?.display_name || handle); }).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, [handle]);
  const host = d?.host || d; const events = d?.upcoming || [];
  const follow = async () => { if (!(await requireLogin())) return; try { d.following ? await del(`/hosts/${handle}/follow`) : await post(`/hosts/${handle}/follow`); load(); } catch (e) { showToast(e.message, true); } };
  if (err) return <div className="page"><Back to="/" /><div className="banner bad">{err}</div></div>;
  if (!d) return <div className="page"><Skeleton n={2} h={120} /></div>;
  return (
    <>
      <header className="topbar"><Back to="/" /><h1>{host.display_name}</h1></header>
      <main className="page stack">
        <div className="hero"><h1>{host.display_name} {host.verified && <span className="tag ok"><I.tick size={12} />Verified</span>}</h1><p className="small" style={{ margin: '6px 0' }}>{host.bio}</p><div className="small">@{host.handle}{host.tier ? ` · ${tierName(host.tier)}` : ''}{host.followers != null ? ` · ${host.followers} followers` : ''}</div><button className={'btn sm ' + (d.following ? '' : 'primary')} style={{ marginTop: 10 }} onClick={follow}>{d.following ? 'Following' : 'Follow host'}</button></div>
        <div className="banner warn small">{host.demo ? 'Demo host. ' : ''}All data on this prototype is made up.</div>{host.avg_rating && <div className="small">★ {host.avg_rating} from {host.rating_count} reviews · {host.events_hosted} plans hosted</div>}
        <h2>Upcoming plans</h2>
        {events.length === 0 ? <Empty text="No upcoming plans yet." /> : events.map((e) => <Link key={e.id} to={`/e/${e.slug || e.id}`} className="listitem"><div className="ic" style={{ background: 'var(--haldi)' }}>{e.cover?.emoji}</div><div className="grow"><b>{e.title}</b><div className="small muted">{fmtWhen(e.starts_at)}</div></div></Link>)}
      </main>
    </>
  );
}
