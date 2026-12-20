import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApp } from '../ctx.jsx';
import { get, post, arr } from '../api.js';
import { Skeleton, Empty, Cover } from '../components.jsx';
import { fmtWhen, setTitle, CATS } from '../util.js';

function banner(e, reg) {
  const p = e.progress || {}; const st = reg?.state || e.myRegistration?.state;
  const need = Math.max(0, (p.min || 0) - (p.sure || 0));
  const by = p.decision_deadline ? ` by ${fmtWhen(p.decision_deadline)}` : '';
  if (e.status === 'cancelled') return ['bad', 'Sorry, yeh plan cancel ho gaya. Pura paisa wapas.'];
  if (st === 'attended') return ['ok', 'You were there. Rate the plan.'];
  if (st === 'refunded') return ['info', 'Deposit wapas: refunded to your UPI.'];
  if (e.status === 'completed') return null;
  if (st === 'sure') return e.status === 'confirmed' || need === 0 ? ['ok', 'Pakka! Aap in ho. Squad ready hai.'] : ['warn', `You are in. Need ${need} more${by}.`];
  if (st === 'maybe') return e.status === 'published' && p.confirm_window_open ? ['ok', `Confirm karne ka time hai${p.decision_deadline ? ` (till ${fmtWhen(p.decision_deadline)})` : ''}.`] : need > 0 ? ['warn', `Need ${need} more${by}.`] : null;
  if (st === 'waitlist') return ['info', "You're on the waitlist. We tell you when a seat opens."];
  if (st === 'pending_approval') return ['info', 'Waiting for host approval.'];
  return null;
}

export function Plans() {
  const { user, requireLogin, t } = useApp();
  const [tab, setTab] = useState('interested');
  const [items, setItems] = useState(null);
  useEffect(() => setTitle('My plans'), []);
  useEffect(() => { if (!user) { setItems([]); return; } setItems(null); get('/me/plans', { tab }).then((d) => setItems(arr(d, 'plans'))).catch(() => setItems([])); }, [tab, user?.id]);
  return (
    <>
      <header className="topbar"><h1>Plans</h1></header>
      <main className="page">
        <div className="seg three" role="tablist" style={{ marginBottom: 12 }}>{[['interested', 'Interested'], ['confirmed', 'Confirmed'], ['past', 'Past']].map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
        {!user ? <Empty emoji="🎟️" text="Log in to see your plans"><button className="btn primary" onClick={requireLogin}>Log in</button></Empty>
          : items === null ? <Skeleton n={2} h={200} />
          : items.length === 0 ? <Empty text={t('empty')}><Link className="btn primary" to="/">Explore plans</Link></Empty>
          : <div className="stack">{items.map((it, i) => { const e = it.event; const reg = it.registration; const b = it.banner?.type === 'need_more' && it.banner.needed > 0 ? ['warn', `Need ${it.banner.needed} more${it.banner.by ? ' by ' + fmtWhen(it.banner.by) : ''}, else full refund.`] : banner(e, reg); return (
            <Link key={i} to={`/e/${e.slug || e.id}`} className="card"><div style={{ display: 'flex' }}><div className="thumb" style={{ width: 96 }}><Cover event={e} /></div><div className="cbody grow"><h3>{e.title}</h3><div className="small muted">{fmtWhen(e.starts_at)} · {e.area}</div>{reg?.state && <span className="tag" style={{ marginTop: 4 }}>{({ sure: 'Confirmed', maybe: 'Interested', waitlist: 'Waitlist', pending_approval: 'Awaiting host', attended: 'Attended', cancelled: 'Cancelled', refunded: 'Refunded' })[reg.state] || reg.state}</span>}</div></div>{b && <div className={'banner ' + b[0]} style={{ margin: '0 12px 12px' }}>{b[1]}</div>}{(it.room_id || it.can_rate) && <div className="row" style={{ padding: '0 12px 12px' }}>{it.room_id && <span className="tag ok">Chat open</span>}{it.can_rate && <span className="tag warn">Rate this plan</span>}</div>}</Link>); })}</div>}
      </main>
    </>
  );
}

const NT = { waitlist_claim: ['🎟️', 'warn'], waitlist_promoted: ['🎉', 'ok'], refund: ['↩️', 'info'], approved: ['✅', 'ok'], rejected: ['🚫', 'bad'], deadline_extended: ['⏳', 'info'], confirmed: ['🎉', 'ok'], event_cancelled: ['😔', 'bad'], chat_open: ['💬', 'ok'], announcement: ['📣', 'warn'], approval_request: ['🙋', 'info'], payment_failed: ['⚠️', 'bad'], no_show: ['⚠️', 'bad'], rate_prompt: ['⭐', 'info'], removed: ['🚫', 'bad'], postponed: ['🗓️', 'warn'], confirm_window: ['⏰', 'ok'], claim_expired: ['⌛', 'info'], run_anyway: ['👍', 'info'] };

function Left({ to }) {
  const ms = new Date(to).getTime() - Date.now(); if (!(ms > 0)) return <b>expired</b>;
  const h = Math.floor(ms / 3600e3), m = Math.floor((ms % 3600e3) / 60e3); return <b>{h > 0 ? `${h}h ${m}m` : `${m} min`} left</b>;
}

function Notifications() {
  const { notifs, refreshNotifs, showToast } = useApp();
  const [open, setOpen] = useState(true);
  useEffect(() => { refreshNotifs(); }, []);
  const list = notifs.list || [];
  const markAll = async () => { try { await post('/notifications/read'); await refreshNotifs(); } catch (e) { showToast(e.message, true); } };
  if (!list.length) return <div className="banner small" style={{ marginBottom: 12 }}>No notifications yet. Updates about your plans show up here.</div>;
  const shown = open ? list.slice(0, 20) : list.slice(0, 2);
  return (
    <section style={{ marginBottom: 16 }} aria-label="Notifications">
      <div className="row between" style={{ marginBottom: 6 }}><h2>Updates{notifs.unread > 0 && <span className="tag bad" style={{ marginLeft: 8 }}>{notifs.unread} new</span>}</h2>{notifs.unread > 0 && <button className="chip" onClick={markAll}>Mark all read</button>}</div>
      <div className="stack-s">{shown.map((n) => {
        const claim = n.type === 'waitlist_claim' ? (n.data?.claim_by || n.data?.claim_expires_at) : null;
        const inner = <><div className="row" style={{ alignItems: 'flex-start', gap: 10 }}><span aria-hidden="true" style={{ fontSize: 22 }}>{(NT[n.type] || ['🔔'])[0]}</span><div className="grow"><div className="nt">{n.title}</div>{n.body && <div className="small muted">{n.body}</div>}{claim && <div className="small" style={{ marginTop: 2 }}>Claim karne ke liye <Left to={claim} /></div>}<div className="tiny muted">{fmtWhen(n.created_at)}</div></div></div>{!n.read && <span className="dotu" aria-label="Unread" />}</>;
        return n.event_id ? <Link key={n.id} to={`/e/${n.event_id}`} className={'notif' + (n.read ? '' : ' unread')}>{inner}</Link> : <div key={n.id} className={'notif' + (n.read ? '' : ' unread')}>{inner}</div>;
      })}</div>
      {list.length > 2 && <button className="lnk" style={{ border: 0, background: 'none', font: 'inherit', fontWeight: 600 }} onClick={() => setOpen(!open)}>{open ? 'Show fewer' : `Show all ${list.length}`}</button>}
    </section>
  );
}

export function Inbox() {
  const { user, requireLogin, setUnread } = useApp();
  const [rooms, setRooms] = useState(null);
  useEffect(() => setTitle('Inbox'), []);
  useEffect(() => { if (!user) { setRooms([]); return; } get('/rooms').then((d) => { const r = arr(d, 'rooms'); setRooms(r); setUnread(r.reduce((a, x) => a + (x.unread || 0), 0)); }).catch(() => setRooms([])); }, [user?.id]);
  return (
    <>
      <header className="topbar"><h1>Inbox</h1></header>
      <main className="page">
        {user && <Notifications />}
        <h2 style={{ marginBottom: 6 }}>Group chats</h2>
        <div className="banner info small" style={{ marginBottom: 12 }}>Group chats open when a plan is confirmed. No DMs. Phone numbers and UPI IDs are masked automatically.</div>
        {!user ? <Empty emoji="💬" text="Log in to see your group chats"><button className="btn primary" onClick={requireLogin}>Log in</button></Empty>
          : rooms === null ? <Skeleton n={3} h={70} />
          : rooms.length === 0 ? <Empty emoji="💬" text="Yahan abhi kuch nahi… Confirm a plan and the squad chat opens."><Link className="btn primary" to="/">Find a plan</Link></Empty>
          : <div className="stack-s">{rooms.map((r) => <Link key={r.id} className="listitem" to={`/chat/${r.id}`}><div className="ic" style={{ background: 'var(--haldi)' }}>{r.cover?.emoji || '💬'}</div><div className="grow"><b>{r.title}</b><div className="small muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.archived ? 'Archived · read-only. ' : ''}{r.last_message?.body || 'Squad ready hai! Chat khul gayi.'}</div></div>{r.unread > 0 && <span className="tag bad">{r.unread}</span>}</Link>)}</div>}
      </main>
    </>
  );
}
