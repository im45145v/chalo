import { useEffect, useState, useCallback, lazy, Suspense } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApp } from '../ctx.jsx';
import { get, post, arr } from '../api.js';
import { I } from '../icons.jsx';
import { Skeleton, Empty, Cover, Money } from '../components.jsx';
import { fmtWhen, fmtDL, setTitle, lsGet, lsSet, plural, hasDeposit } from '../util.js';

const Memories = lazy(() => import('../r5/Boards.jsx').then((m) => ({ default: m.Memories })));
const CrewsSection = lazy(() => import('../r5/Boards.jsx').then((m) => ({ default: m.CrewsSection })));
const evLink = (e, extra = '') => `/e/${e.slug || e.id}${extra}`;
const DONE_KEY = 'chalo_prompts_done';

function banner(e, reg, t) {
  const p = e.progress || {}; const st = reg?.state || e.myRegistration?.state;
  const need = Math.max(0, (p.min || 0) - (p.sure || 0));
  const by = p.decision_deadline ? ` ${t('by')} ${fmtDL(p.decision_deadline)}` : '';
  if (e.status === 'cancelled') return ['bad', t('cancelled_banner')];
  if (st === 'attended') return ['ok', t('attended_banner')];
  if (st === 'refunded') return ['info', t('refunded_banner')];
  if (e.status === 'completed') return null;
  if (st === 'sure') return e.status === 'confirmed' || need === 0 ? ['ok', t('confirmed_banner')] : ['warn', t('in_need_more', { need: plural(need, 'more', 'more') }) + by];
  if (st === 'maybe') return need > 0 ? ['warn', t('need_more_by', { n: need, by })] : null;
  if (st === 'waitlist') return ['info', t('waitlist_banner')];
  if (st === 'pending_approval') return ['info', t('pending_banner')];
  return null;
}

/** Prominent "Decide by" card for maybes at the threshold. */
export function DecideCard({ deadline, to, event, needed, compact }) {
  const { t } = useApp();
  return (
    <div className="decide" role="group" aria-label={t('decide_by', { time: fmtDL(deadline) })}>
      <div className="decide-h"><I.clock size={20} aria-hidden="true" /><span>{t('decide_by_label')}</span></div>
      <div className="decide-t">{fmtDL(deadline)}</div>
      {needed > 0 && <div className="small">{t('needs_n_more', { n: needed })}</div>}
      {event && !compact && <div className="small"><Money e={event} /></div>}
      {to && <Link className="btn primary block" style={{ marginTop: 8 }} to={to}>{t('confirm_now')}</Link>}
    </div>
  );
}

/** Safety prompts coming from arrived_safe / reached_home notifications. */
export function SafetyPrompts() {
  const { notifs, showToast, refreshNotifs, t } = useApp();
  const [done, setDone] = useState(() => lsGet(DONE_KEY, []));
  const cut = Date.now() - 24 * 3600e3;
  const list = (notifs.list || []).filter((n) => (n.type === 'arrived_safe' || n.type === 'reached_home') && n.event_id && !done.includes(n.id) && new Date(n.created_at).getTime() > cut).slice(0, 2);
  if (!list.length) return null;
  const mark = (id) => { const n = [...done, id].slice(-50); setDone(n); lsSet(DONE_KEY, n); };
  const go = async (n) => { try { await post(`/events/${n.event_id}/arrived-safe`, { status: n.type === 'arrived_safe' ? 'arrived' : 'home' }); showToast(t('safe_sent')); mark(n.id); refreshNotifs(); } catch (e) { showToast(e.message, true); } };
  return <section aria-label={t('safety_checkin')} className="stack-s" style={{ marginBottom: 12 }}>{list.map((n) => (
    <div key={n.id} className="card pad safe-card"><div className="row" style={{ alignItems: 'flex-start' }}><span className="safe-ic" aria-hidden="true"><I.shield size={22} /></span><div className="grow"><b>{n.title}</b><div className="small muted">{n.body}</div></div></div>
      <div className="row wrap" style={{ marginTop: 8 }}><button className="btn teal sm grow" onClick={() => go(n)}>{n.type === 'arrived_safe' ? t('arrived_safe_btn') : t('reached_home_btn')}</button><button className="btn sm" onClick={() => mark(n.id)}>{t('not_now')}</button></div></div>))}</section>;
}

const CHIP_CLS = { confirm_by: 'warn', pay_deposit: 'warn', claim_seat: 'warn', wait_for_host: '', check_in: 'ok', rate: 'ok' };

export function Plans() {
  const { user, requireLogin, t } = useApp();
  const [tab, setTab] = useState(null);
  const [data, setData] = useState(null);
  const [counts, setCounts] = useState(null);
  const [err, setErr] = useState(''); const [hasMem, setHasMem] = useState(false);
  useEffect(() => setTitle(t('plans')), [t]);
  const load = useCallback((tb) => {
    setData(null); setErr('');
    get('/me/plans', tb ? { tab: tb } : undefined).then(async (d) => {
      if (!tb && d.default_tab && d.tab && d.tab !== d.default_tab) { setTab(d.default_tab); return; }
      if (!tb && d.default_tab) setTab(d.default_tab);
      setCounts(d.tab_counts || null); setData(arr(d, 'plans'));
    }).catch((e) => { setErr(e.message); setData([]); });
  }, []);
  useEffect(() => { if (!user) { setData([]); return; } load(tab); }, [tab, user?.id]);
  const TABS = [['interested', t('tab_interested')], ['confirmed', t('tab_confirmed')], ['past', t('tab_past')]];
  const cur = tab || 'interested';
  return (
    <>
      <header className="topbar"><h1>{t('plans')}</h1></header>
      <main className="page">
        {user && <SafetyPrompts />}
        <div className="seg three" role="tablist" aria-label={t('plans')} style={{ marginBottom: 12 }}>{TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={cur === k} className={cur === k ? 'on' : ''} onClick={() => setTab(k)}>{l}{counts && counts[k] > 0 ? <span className="tcount"> {counts[k]}</span> : null}</button>)}</div>
        {err && <div className="banner bad" role="alert" style={{ marginBottom: 10 }}>{err}</div>}
        {user && cur === 'past' && <Suspense fallback={null}><Memories onState={setHasMem} /></Suspense>}
        {!user ? <Empty emoji="🎟️" text={t('login_see_plans')}><button className="btn primary" onClick={requireLogin}>{t('log_in')}</button></Empty>
          : data === null ? <Skeleton cards n={2} />
          : cur === 'past' && hasMem && data.filter((it) => it.registration?.state !== 'attended').length === 0 ? null
          : data.length === 0 ? <Empty text={cur === 'past' ? t('empty_past') : cur === 'confirmed' ? t('empty_confirmed') : t('empty_interested')}><Link className="btn primary" to="/">{t('explore_plans')}</Link></Empty>
          : <div className="stack">{(cur === 'past' && hasMem ? data.filter((it) => it.registration?.state !== 'attended') : data).map((it, i) => <PlanCard key={it.registration?.id || i} it={it} />)}</div>}
      </main>
    </>
  );
}

function PlanCard({ it }) {
  const { t } = useApp();
  const e = it.event; const reg = it.registration;
  const na = it.next_action; const nl = it.next_action_label; const nd = it.next_action_deadline;
  const b = it.banner?.type === 'need_more' && it.banner.needed > 0 ? ['warn', t('need_more_by', { n: it.banner.needed, by: it.banner.by ? ` ${t('by')} ${fmtDL(it.banner.by)}` : '' }) + ', ' + t('else_refund')] : banner(e, reg, t);
  const decide = na === 'confirm_by' && nd;
  const stateLbl = { sure: t('st_confirmed'), maybe: t('st_interested'), waitlist: t('st_waitlist'), pending_approval: t('st_awaiting'), attended: t('st_attended'), cancelled: t('st_cancelled'), refunded: t('st_refunded'), no_show: t('no_show_noted').replace(/^You were marked a /, '').replace(/\.$/, '').replace(/^./, (c) => c.toUpperCase()) }[reg?.state] || (reg?.state || '').replace(/_/g, ' ');
  return (
    <div className="card plan">
      <Link to={evLink(e)} className="plan-main">
        <div className="thumb"><Cover event={e} /></div>
        <div className="cbody grow"><h3>{e.title}</h3><div className="small muted">{fmtWhen(e.starts_at)} · {e.area}</div>
          <div className="row wrap" style={{ gap: 4, marginTop: 4 }}>{stateLbl && <span className="tag">{stateLbl}</span>}{it.room_id && <span className="tag ok">{t('chat_open_tag')}</span>}</div></div>
      </Link>
      {!['past'].includes(it.tab) && ['maybe', 'waitlist'].includes(reg?.state) && e.status !== 'cancelled' && (hasDeposit(e) || e.price_paise > 0) && <div className="plan-money small"><Money e={e} /></div>}
      {decide && <div style={{ padding: '0 12px 12px' }}><DecideCard deadline={nd} needed={it.banner?.needed} to={evLink(e, '?confirm=1')} event={e} compact /></div>}
      {b && !decide && <div className={'banner ' + b[0]} style={{ margin: '0 12px 12px' }}>{b[1]}</div>}
      {na && na !== 'none' && !decide && <div style={{ padding: '0 12px 12px' }}><Link to={evLink(e, na === 'pay_deposit' || na === 'claim_seat' ? '?confirm=1' : '')} className={'tag act ' + (CHIP_CLS[na] || '')}>{na === 'check_in' ? <I.qr size={14} /> : <I.arrow size={14} />}{nl || t('next_action_' + na)}{nd && ['pay_deposit', 'claim_seat'].includes(na) ? ` · ${fmtDL(nd)}` : ''}</Link></div>}
      {(it.can_rate && na !== 'rate') && <div style={{ padding: '0 12px 12px' }}><Link to={evLink(e)} className="tag act ok">{t('rate_plan')}</Link></div>}
    </div>
  );
}

const NT = { cohost_invite: ['🤝', 'info'], cohost_accepted: ['🤝', 'ok'], no_show_final: ['⚠️', 'bad'], attendance_claim_accepted: ['✅', 'ok'], attendance_claim_rejected: ['ℹ️', 'info'], attendance_claim: ['📝', 'info'], waitlist_claim: ['🎟️', 'warn'], waitlist_promoted: ['🎉', 'ok'], refund: ['↩️', 'info'], checkin_refund: ['↩️', 'info'], approved: ['✅', 'ok'], readmitted: ['✅', 'ok'], rejected: ['🚫', 'bad'], deadline_extended: ['⏳', 'info'], confirmed: ['🎉', 'ok'], event_cancelled: ['😔', 'bad'], chat_open: ['💬', 'ok'], announcement: ['📣', 'warn'], approval_request: ['🙋', 'info'], payment_failed: ['⚠️', 'bad'], no_show: ['⚠️', 'bad'], rate_prompt: ['⭐', 'info'], removed: ['🚫', 'bad'], postponed: ['🗓️', 'warn'], confirm_window: ['⏰', 'warn'], confirm_reminder: ['⏰', 'warn'], event_confirmed: ['🎉', 'ok'], event_unconfirmed: ['📉', 'warn'], claim_expired: ['⌛', 'info'], run_anyway: ['👍', 'info'], event_updated: ['📝', 'info'], arrived_safe: ['🛡️', 'ok'], reached_home: ['🏠', 'ok'], crew_offer: ['🫖', 'info'], crew_event_invite: ['🫖', 'info'], request_fulfilled: ['🙌', 'ok'], series_confirm: ['📅', 'warn'], series_reconfirm: ['📅', 'info'], run_again: ['🔁', 'ok'] };
const DECIDE_TYPES = ['confirm_window', 'confirm_reminder', 'event_confirmed', 'series_reconfirm'];

function Left({ to }) {
  const { t } = useApp();
  const ms = new Date(to).getTime() - Date.now(); if (!(ms > 0)) return <b>{t('expired')}</b>;
  const h = Math.floor(ms / 3600e3), m = Math.floor((ms % 3600e3) / 60e3); return <b>{h > 0 ? `${h}h ${m}m` : `${m} min`} {t('left')}</b>;
}

function NotifItem({ n }) {
  const { showToast, refreshNotifs, t } = useApp();
  const [sent, setSent] = useState(false);
  const decide = DECIDE_TYPES.includes(n.type);
  const by = n.data?.confirm_by;
  const claim = n.type === 'waitlist_claim' ? (n.data?.claim_by || n.data?.claim_expires_at) : null;
  const safe = n.type === 'arrived_safe' || n.type === 'reached_home';
  const evId = n.event_id || n.data?.event_id;
  const to = n.type === 'crew_offer' ? '/inbox' : n.type === 'series_confirm' ? '/host' : evId ? `/e/${evId}${decide || n.type === 'waitlist_claim' || n.type === 'waitlist_promoted' ? '?confirm=1' : ''}` : null;
  const invId = n.type === 'cohost_invite' ? n.data?.invite_id : null;
  const [inv, setInv] = useState(null); // null | 'accepted' | 'declined' | 'gone'
  const nav = useNavigate();
  const respond = async (what) => { try { const r = await post(`/cohost-invites/${invId}/${what}`); setInv(what === 'accept' ? 'accepted' : 'declined'); showToast(t(what === 'accept' ? 'cohost_accepted_toast' : 'cohost_declined_toast')); refreshNotifs(); if (what === 'accept' && r?.event_id) nav(`/host/roster/${r.event_id}`); } catch (e) { if (['INVITE_EXPIRED', 'INVITE_NOT_FOUND'].includes(e.code)) setInv('gone'); showToast(e.code === 'INVITE_EXPIRED' ? t('invite_expired') : e.code === 'INVITE_NOT_FOUND' ? t('invite_gone') : e.message, true); } };
  const tell = async () => { try { await post(`/events/${n.event_id}/arrived-safe`, { status: n.type === 'arrived_safe' ? 'arrived' : 'home' }); setSent(true); showToast(t('safe_sent')); refreshNotifs(); } catch (e) { showToast(e.message, true); } };
  const icon = (NT[n.type] || ['🔔'])[0];
  return (
    <div className={'notif' + (n.read ? '' : ' unread') + (decide ? ' decide-n' : '')}>
      <div className="row" style={{ alignItems: 'flex-start', gap: 10 }}>
        <span aria-hidden="true" style={{ fontSize: 22 }}>{icon}</span>
        <div className="grow">
          {to ? <Link to={to} className="nt">{n.title}</Link> : <div className="nt">{n.title}</div>}
          {n.body && <div className="small muted">{n.body}</div>}
          {decide && by && <div className="decide-inline"><I.clock size={16} aria-hidden="true" /> {t('decide_by', { time: fmtDL(by) })}{n.data?.needed > 0 ? ` · ${t('needs_n_more', { n: n.data.needed })}` : ''}</div>}
          {claim && <div className="small" style={{ marginTop: 2 }}>{t('claim_within')} <Left to={claim} /></div>}
          <div className="tiny muted">{!n.read && <span className="sr">{t('unread')}. </span>}{fmtWhen(n.created_at)}</div>
          {decide && to && <Link to={to} className="btn primary sm" style={{ marginTop: 6 }}>{n.type === 'event_confirmed' || n.type === 'series_reconfirm' ? t('lock_seat') : t('confirm_now')}</Link>}
          {invId && <div className="invite-card" role="group" aria-label={t('cohost_invite_title')}>
            {inv === 'accepted' ? <b role="status">{t('cohost_accepted_toast')}</b> : inv === 'declined' ? <span role="status" className="muted">{t('cohost_declined_toast')}</span> : inv === 'gone' ? <span className="muted" role="status">{t('invite_gone')}</span>
              : <div className="row" style={{ marginTop: 6 }}><button className="btn primary sm grow" onClick={() => respond('accept')}>{t('accept')}</button><button className="btn sm grow" onClick={() => respond('decline')}>{t('decline')}</button></div>}</div>}
          {safe && n.event_id && <button className="btn teal sm" style={{ marginTop: 6 }} disabled={sent} onClick={tell}>{sent ? t('sent') : n.type === 'arrived_safe' ? t('arrived_safe_btn') : t('reached_home_btn')}</button>}
        </div>
      </div>
      {!n.read && <span className="dotu" aria-hidden="true" />}
    </div>
  );
}

function Notifications() {
  const { notifs, refreshNotifs, showToast, t } = useApp();
  const [open, setOpen] = useState(false);
  useEffect(() => { refreshNotifs(); }, []);
  const [invites, setInvites] = useState([]);
  useEffect(() => { get('/me/cohost-invites').then((d) => setInvites(d.invites || [])).catch(() => {}); }, [notifs.list?.length]);
  const have = new Set((notifs.list || []).map((n) => n.data?.invite_id).filter(Boolean));
  const synth = invites.filter((i) => !have.has(i.id)).map((i) => ({ id: 'inv_' + i.id, type: 'cohost_invite', title: t('cohost_invite_title'), body: t('cohost_invite_body', { host: i.host_name, title: i.event?.title }), event_id: i.event?.id, data: { invite_id: i.id }, read: false, created_at: new Date().toISOString() }));
  const list = [...synth, ...(notifs.list || [])];
  const markAll = async () => { try { await post('/notifications/read-all'); await refreshNotifs(); } catch (e) { showToast(e.message, true); } };
  if (!list.length) return <div className="banner small" style={{ marginBottom: 12 }}>{t('no_notifs')}</div>;
  const urgent = list.filter((n) => DECIDE_TYPES.includes(n.type) && !n.read).length;
  const shown = open ? list.slice(0, 30) : list.slice(0, 5);
  return (
    <section style={{ marginBottom: 16 }} aria-label={t('updates')}>
      <div className="row between" style={{ marginBottom: 6 }}><h2>{t('updates')}{notifs.unread > 0 && <span className="tag bad" style={{ marginLeft: 8 }}>{t('n_new', { n: notifs.unread })}</span>}</h2>{notifs.unread > 0 && <button className="chip" onClick={markAll}>{t('mark_all_read')}</button>}</div>
      {urgent > 0 && <div className="banner warn small" style={{ marginBottom: 6 }}><b>{t('needs_decision', { n: urgent })}</b></div>}
      <div className="stack-s">{shown.map((n) => <NotifItem key={n.id} n={n} />)}</div>
      {list.length > 5 && <button className="lnk" style={{ border: 0, background: 'none', font: 'inherit', fontWeight: 600 }} onClick={() => setOpen(!open)}>{open ? t('show_fewer') : t('show_all', { n: list.length })}</button>}
    </section>
  );
}

export function Inbox() {
  const { user, requireLogin, setUnread, t } = useApp();
  const [rooms, setRooms] = useState(null);
  useEffect(() => setTitle(t('inbox')), [t]);
  useEffect(() => { if (!user) { setRooms([]); return; } get('/rooms').then((d) => { const r = arr(d, 'rooms'); setRooms(r); setUnread(r.reduce((a, x) => a + (x.unread || 0), 0)); }).catch(() => setRooms([])); }, [user?.id]);
  return (
    <>
      <header className="topbar"><h1>{t('inbox')}</h1></header>
      <main className="page">
        {user && <SafetyPrompts />}
        {user && <Suspense fallback={null}><CrewsSection /></Suspense>}
        {user && <Notifications />}
        <h2 style={{ marginBottom: 6 }}>{t('group_chats')}</h2>
        <div className="banner info small" style={{ marginBottom: 12 }}>{t('chats_info')}</div>
        {!user ? <Empty emoji="💬" text={t('login_see_chats')}><button className="btn primary" onClick={requireLogin}>{t('log_in')}</button></Empty>
          : rooms === null ? <Skeleton n={3} h={70} />
          : rooms.length === 0 ? <Empty emoji="💬" text={t('empty_chats')}><Link className="btn primary" to="/">{t('find_plan')}</Link></Empty>
          : <div className="stack-s">{rooms.map((r) => <Link key={r.id} className="listitem" to={`/chat/${r.id}`}><div className="ic" style={{ background: 'var(--haldi)' }} aria-hidden="true">{r.cover?.emoji || '💬'}</div><div className="grow"><b>{r.title}</b><div className="small muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.archived ? t('archived') + ' ' : ''}{r.last_message?.body || t('chat_ready')}</div></div>{r.unread > 0 && <span className="tag bad">{r.unread}<span className="sr"> {t('unread')}</span></span>}</Link>)}</div>}
      </main>
    </>
  );
}
