import { useEffect, useRef, useState, useCallback } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useApp } from '../ctx.jsx';
import { get, post, arr } from '../api.js';
import { I } from '../icons.jsx';
import { Sheet, Toggle } from '../components.jsx';
import { ReportSheet, PersonSheet } from './Safety.jsx';
import { Catchup } from '../r5/Small.jsx';
import { fmtTime, fmtWhen, setTitle, uniqueNames, initial, avColor, lsGet, lsSet } from '../util.js';

function Poll({ m, onVote }) {
  const { t } = useApp();
  const poll = m.poll || m; const opts = poll.options || [];
  const total = poll.total_votes || opts.reduce((a, o) => a + (o.votes || 0), 0) || 0;
  return <div className="poll"><b><span aria-hidden="true">📊 </span>{poll.question}</b>{opts.map((o) => { const v = o.votes || 0; return <button key={o.id} className="opt" aria-pressed={poll.my_vote === o.id} onClick={() => onVote(poll.id, o.id)}><i style={{ width: total ? `${(v / total) * 100}%` : 0 }} /><span>{o.label}{poll.my_vote === o.id ? ` ✓ ${t('your_vote')}` : ''} · {v}</span></button>; })}</div>;
}

export default function Chat() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user, showToast, openSOS, t, lang } = useApp();
  const [room, setRoom] = useState(null);
  const [live, setRoomLive] = useState(null);
  const [asAnn, setAsAnn] = useState(false);
  const [msgs, setMsgs] = useState([]);
  const [text, setText] = useState('');
  const [sheet, setSheet] = useState('');
  const [person, setPerson] = useState(null);
  const [blocked, setBlocked] = useState(() => lsGet('chalo_blocked', []));
  const [menu, setMenu] = useState(false);
  const [pq, setPq] = useState(''); const [po, setPo] = useState(['', '']);
  const last = useRef(null); const endRef = useRef(null); const stick = useRef(true); const box = useRef(null);
  const loadRoom = useCallback(() => get('/rooms/' + id).then((r) => { setRoom(r); setTitle(r.title || t('group_chat')); }).catch((e) => showToast(e.message, true)), [id]);
  const poll = useCallback(async () => {
    try { const d = await get(`/rooms/${id}/messages`, { after: last.current || undefined }); const l = arr(d, 'messages'); if (d.last_seq) last.current = d.last_seq; if (d.room) setRoomLive(d.room); if (l.length) { setMsgs((o) => { const seen = new Set(o.map((x) => x.id)); return [...o, ...l.filter((x) => !seen.has(x.id))]; }); } } catch {}
  }, [id]);
  useEffect(() => { last.current = null; setMsgs([]); loadRoom(); poll(); const h = setInterval(() => { if (!document.hidden) poll(); }, 3000); return () => clearInterval(h); }, [id]);
  useEffect(() => { if (live) loadRoom(); }, [live?.mode, live?.archived]);
  useEffect(() => { if (stick.current) endRef.current?.scrollIntoView({ block: 'end' }); }, [msgs.length]);
  const isHost = room?.role === 'host' || room?.role === 'cohost';
  const annOnly = (live?.mode || room?.mode) === 'announcement_only';
  const archived = live?.archived ?? room?.archived;
  const can = room?.can_post ?? (!archived && (!annOnly || isHost));
  const send = async () => { const b = text.trim(); if (!b) return; setText(''); try { await post(`/rooms/${id}/messages`, { body: b, client_msg_id: crypto.randomUUID?.() || String(Date.now()) + Math.random(), type: asAnn && isHost ? 'announcement' : 'text' }); stick.current = true; await poll(); } catch (e) { showToast(e.message, true); setText(b); } };
  const vote = async (pid, oid) => { try { const d = await post(`/polls/${pid}/vote`, { option_id: oid }); setMsgs((o) => o.map((m) => (m.poll?.id === pid ? { ...m, poll: d.poll } : m))); } catch (e) { showToast(e.message, true); } };
  const mkPoll = async () => { const o = po.map((x) => x.trim()).filter(Boolean); if (!pq.trim() || o.length < 2) return showToast(t('poll_need'), true); try { await post(`/rooms/${id}/polls`, { question: pq, options: o }); setSheet(''); setPq(''); setPo(['', '']); await poll(); } catch (e) { showToast(e.message, true); } };
  const cancelSpot = async () => { if (!confirm(t('cancel_spot_q'))) return; try { await post(`/events/${room.event_id}/cancel`); nav('/plans'); } catch (e) { showToast(e.message, true); } };
  const pin = async (mid) => { try { await post(`/rooms/${id}/pin/${mid}`); loadRoom(); showToast(t('pinned')); } catch (e) { showToast(e.message, true); } };
  const mute = async () => { try { await post(`/rooms/${id}/mute`); showToast(t('mute_toggled')); } catch (e) { showToast(e.message, true); } setMenu(false); };
  const leave = async () => { if (!confirm(t('leave_chat_q'))) return; try { await post(`/rooms/${id}/leave`); nav('/inbox'); } catch (e) { showToast(e.message, true); } };
  const blockNow = async (m) => { try { await post('/blocks', { user_id: m.id }); onBlocked(m.id); showToast(t('blocked_toast', { name: m.first_name })); } catch (e) { showToast(e.message, true); } };
  const onBlocked = (uid) => { const n = [...new Set([...blocked, uid])]; setBlocked(n); lsSet('chalo_blocked', n); };
  const pinned = room?.pinned || null;
  const members = (room?.members || []).filter((m) => !blocked.includes(m.id));
  const names = uniqueNames(members);
  const ev = room?.meeting_card;
  const crew = room?.kind === 'crew' || (room && !room.event_id && room.crew_id);
  return (
    <div className="chat">
      <header className="topbar">
        <Link to="/inbox" className="back" aria-label={t('back')}><I.back /></Link>
        <button className="grow" style={{ background: 'none', border: 0, textAlign: 'left', minHeight: 44 }} onClick={() => setSheet('roster')} title={t('open_roster')}><h1 style={{ fontSize: 17, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{room?.title || t('group_chat')}</h1><div className="tiny muted">{room?.member_count || members.length || ''} {t('members')} · {t('tap_roster')}</div></button>
        <button className="sos sm" onClick={() => openSOS(room?.event_id || null)} aria-label={t('sos_aria')}>SOS</button>
        <button className="back" style={{ marginLeft: 0 }} onClick={() => setMenu(!menu)} aria-label={t('more')} aria-expanded={menu} aria-haspopup="menu"><I.more /></button>
      </header>
      {menu && <div className="card" role="menu" style={{ position: 'absolute', right: 12, top: 56, zIndex: 30, minWidth: 190 }}>{[[t('roster'), () => { setSheet('roster'); setMenu(false); }], isHost && [t('create_poll'), () => { setSheet('poll'); setMenu(false); }], [t('mute_chat'), mute], [crew ? t('report_room') : t('report'), () => { setSheet('report'); setMenu(false); }], [t('leave_chat'), leave], !crew && [t('cancel_my_spot'), cancelSpot]].filter(Boolean).map(([l, f]) => <button key={l} role="menuitem" className="btn ghost block" style={{ justifyContent: 'flex-start', borderRadius: 0, border: 0, borderBottom: '1px solid var(--ink)' }} onClick={f}>{l}</button>)}</div>}
      {(live?.banner ?? room?.banner) && <div className="banner warn" style={{ borderRadius: 0 }}>{live?.banner ?? room?.banner}</div>}
      {pinned && <div className="pin"><span aria-hidden="true">📌 </span><b>{t('pinned_label')}:</b> {pinned.body}</div>}
      {ev?.meeting_point && <div className="pin" style={{ background: 'var(--chip)', color: 'var(--text)' }}><span aria-hidden="true">📍 </span><b>{ev.meeting_point}</b> · {fmtWhen(ev.starts_at)}{ev.maps_link && <> · <a href={ev.maps_link} target="_blank" rel="noreferrer">Maps</a></>}</div>}
      <div className="msgs" ref={box} role="log" aria-label={t('messages')} onScroll={() => { const b = box.current; stick.current = b.scrollHeight - b.scrollTop - b.clientHeight < 80; }}>
        {room && !crew && <Catchup roomId={id} />}
        {crew && <div className="msg sys">{t('crew_chat_note')}</div>}
        <div className="msg sys">{t('masked_note')}</div>
        {msgs.filter((m) => !blocked.includes(m.user?.id)).map((m) => {
          const mine = m.user?.id === user?.id;
          if (m.type === 'system') return <div key={m.id} className="msg sys">{lang !== 'hi' && /Squad ready hai/.test(m.body) ? t('chat_ready') : m.body}</div>;
          if (m.type === 'poll' || m.poll) return <div key={m.id} className="msg" style={{ alignSelf: 'stretch', maxWidth: '100%' }}><Poll m={m} onVote={vote} /></div>;
          const ann = m.type === 'announcement';
          const badge = m.user?.role_badge || (m.user?.role === 'host' ? 'Host' : m.user?.role === 'cohost' ? 'Co-host' : null);
          return <div key={m.id} className={'msg' + (mine ? ' me' : '') + (ann ? ' ann' : '')}>
            {!mine && <div className="who">{m.user?.first_name}{badge && <span className="rb"> {badge}</span>}</div>}{ann && <div className="who"><span aria-hidden="true">📣 </span>{t('announcement')}</div>}{m.body}{m.masked && <div className="tiny muted">{t('number_hidden')}</div>}
            <div className="tiny muted msgmeta"><span>{fmtTime(m.created_at)}</span>{isHost && !ann && <button className="mini" onClick={() => pin(m.id)}>{t('pin')}</button>}{!mine && m.user?.id && <button className="mini" onClick={() => setPerson({ p: m.user, mid: m.id })} aria-label={t('report_or_block', { name: m.user.first_name })}><I.flag size={14} /><span className="mt">{t('report')}</span></button>}</div></div>;
        })}
        <div ref={endRef} />
      </div>
      {isHost && can && <div style={{ padding: '0 14px', background: 'var(--bg)' }}><Toggle checked={asAnn} onChange={setAsAnn} label={t('post_as_ann')}><span className="small">{t('post_as_ann_long')}</span></Toggle></div>}
      {can ? <div className="composer">
        <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} placeholder={t('msg_group')} aria-label={t('message')} />
        <button className="btn primary" style={{ padding: 0, width: 50 }} onClick={send} disabled={!text.trim()} aria-label={t('send')}><I.send /></button>
      </div> : <div className="readonly" role="status"><b>{archived ? t('chat_archived') : t('ann_only')}</b> {archived ? t('archived_note') : t('ann_only_note')}</div>}
      {sheet === 'roster' && <Sheet title={t('whos_in')} onClose={() => setSheet('')}>
        <div className="stack-s">{members.map((m, i) => <div key={m.id} className="listrow row">
          <span className="ic sm" style={{ background: (m.avatar?.color || avColor(m.first_name)), borderRadius: '50%' }} aria-hidden="true">{m.avatar?.emoji || initial(m.first_name)}</span>
          <div className="grow"><b>{names[i]}</b>{m.id === user?.id && <span className="muted small"> ({t('you')})</span>} {(m.role_badge) && <span className="tag haldi">{m.role_badge}</span>} {m.verified && <span className="tag ok"><I.tick size={11} />{t('verified')}</span>}</div>
          {m.id !== user?.id && <div className="row" style={{ gap: 6, flexShrink: 0 }}><button className="btn sm" onClick={() => { setSheet(''); setPerson({ p: m }); }} aria-label={t('report_name', { name: names[i] })}><I.flag size={16} />{t('report')}</button><button className="btn sm" onClick={() => blockNow(m)} aria-label={t('block_name', { name: names[i] })}>{t('block_btn')}</button></div>}</div>)}</div>
        <p className="tiny muted">{t('roster_chat_note')}</p></Sheet>}
      {person && <PersonSheet person={person.p} messageId={person.mid} onClose={() => setPerson(null)} onBlocked={onBlocked} />}
      {sheet === 'report' && <ReportSheet type={crew ? 'room' : 'event'} id={crew ? room?.id || id : room?.event_id} onClose={() => setSheet('')} />}
      {sheet === 'poll' && <Sheet title={t('new_poll')} onClose={() => setSheet('')}><div className="field"><input placeholder={t('question')} aria-label={t('question')} value={pq} onChange={(e) => setPq(e.target.value)} /></div>{po.map((o, i) => <div className="field" key={i}><input placeholder={`${t('option')} ${i + 1}`} aria-label={`${t('option')} ${i + 1}`} value={o} onChange={(e) => setPo(po.map((x, j) => (j === i ? e.target.value : x)))} /></div>)}<div className="row"><button className="btn sm" onClick={() => setPo([...po, ''])}>{t('add_option')}</button><button className="btn primary grow" onClick={mkPoll}>{t('post_poll')}</button></div></Sheet>}
    </div>
  );
}
