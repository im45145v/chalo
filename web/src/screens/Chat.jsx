import { useEffect, useRef, useState, useCallback } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useApp } from '../ctx.jsx';
import { get, post, arr } from '../api.js';
import { I } from '../icons.jsx';
import { Sheet, Avatars, Toggle } from '../components.jsx';
import { ReportSheet } from './EventDetail.jsx';
import { fmtTime, fmtWhen, setTitle } from '../util.js';

function Poll({ m, onVote }) {
  const poll = m.poll || m; const opts = poll.options || [];
  const total = poll.total_votes || opts.reduce((a, o) => a + (o.votes || 0), 0) || 0;
  return <div className="poll"><b>📊 {poll.question}</b>{opts.map((o) => { const v = o.votes || 0; return <button key={o.id} className="opt" onClick={() => onVote(poll.id, o.id)}><i style={{ width: total ? `${(v / total) * 100}%` : 0 }} /><span>{o.label}{poll.my_vote === o.id ? ' ✓' : ''} · {v}</span></button>; })}</div>;
}

export default function Chat() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user, showToast } = useApp();
  const [room, setRoom] = useState(null);
  const [live, setRoomLive] = useState(null);
  const [asAnn, setAsAnn] = useState(false);
  const [msgs, setMsgs] = useState([]);
  const [text, setText] = useState('');
  const [sheet, setSheet] = useState('');
  const [menu, setMenu] = useState(false);
  const [pq, setPq] = useState(''); const [po, setPo] = useState(['', '']);
  const last = useRef(null); const endRef = useRef(null); const stick = useRef(true); const box = useRef(null);
  const loadRoom = useCallback(() => get('/rooms/' + id).then((r) => { setRoom(r); setTitle(r.title || 'Chat'); }).catch((e) => showToast(e.message, true)), [id]);
  const poll = useCallback(async () => {
    try { const d = await get(`/rooms/${id}/messages`, { after: last.current || undefined }); const l = arr(d, 'messages'); if (d.last_seq) last.current = d.last_seq; if (d.room) setRoomLive(d.room); if (l.length) { setMsgs((o) => { const seen = new Set(o.map((x) => x.id)); return [...o, ...l.filter((x) => !seen.has(x.id))]; }); } } catch {}
  }, [id]);
  useEffect(() => { last.current = null; setMsgs([]); loadRoom(); poll(); const h = setInterval(() => { poll(); }, 3000); return () => clearInterval(h); }, [id]);
  useEffect(() => { if (live) loadRoom(); }, [live?.mode, live?.archived]);
  useEffect(() => { if (stick.current) endRef.current?.scrollIntoView({ block: 'end' }); }, [msgs.length]);
  const isHost = room?.role === 'host' || room?.role === 'cohost';
  const annOnly = (live?.mode || room?.mode) === 'announcement_only';
  const archived = live?.archived ?? room?.archived;
  const can = room?.can_post ?? (!archived && (!annOnly || isHost));
  const send = async () => { const b = text.trim(); if (!b) return; setText(''); try { await post(`/rooms/${id}/messages`, { body: b, client_msg_id: crypto.randomUUID?.() || String(Date.now()) + Math.random(), type: asAnn && isHost ? 'announcement' : 'text' }); stick.current = true; await poll(); } catch (e) { showToast(e.message, true); setText(b); } };
  const vote = async (pid, oid) => { try { const d = await post(`/polls/${pid}/vote`, { option_id: oid }); setMsgs((o) => o.map((m) => (m.poll?.id === pid ? { ...m, poll: d.poll } : m))); } catch (e) { showToast(e.message, true); } };
  const mkPoll = async () => { const o = po.map((x) => x.trim()).filter(Boolean); if (!pq.trim() || o.length < 2) return showToast('Add a question and 2 options', true); try { await post(`/rooms/${id}/polls`, { question: pq, options: o }); setSheet(''); setPq(''); setPo(['', '']); await poll(); } catch (e) { showToast(e.message, true); } };
  const cancelSpot = async () => { if (!confirm('Cancel your spot in this plan?')) return; try { await post(`/events/${room.event_id}/cancel`); nav('/plans'); } catch (e) { showToast(e.message, true); } };
  const pin = async (mid) => { try { await post(`/rooms/${id}/pin/${mid}`); loadRoom(); showToast('Pinned'); } catch (e) { showToast(e.message, true); } };
  const mute = async () => { try { await post(`/rooms/${id}/mute`); showToast('Mute toggled'); } catch (e) { showToast(e.message, true); } setMenu(false); };
  const leave = async () => { if (!confirm('Leave this chat? Your seat stays unless you cancel the plan.')) return; try { await post(`/rooms/${id}/leave`); nav('/inbox'); } catch (e) { showToast(e.message, true); } };
  const pinned = room?.pinned || null;
  const members = room?.members || [];
  const ev = room?.meeting_card;
  return (
    <div className="chat">
      <header className="topbar">
        <Link to="/inbox" className="back" aria-label="Back"><I.back /></Link>
        <button className="grow" style={{ background: 'none', border: 0, textAlign: 'left', minHeight: 44 }} onClick={() => setSheet('roster')}><h1 style={{ fontSize: 17, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{room?.title || 'Group chat'}</h1><div className="tiny muted">{room?.member_count || members.length || ''} members · tap for roster</div></button>
        <a className="sos sm" href="tel:112" aria-label="Emergency: call 112">SOS</a>
        <button className="back" style={{ marginLeft: 0 }} onClick={() => setMenu(!menu)} aria-label="More"><I.more /></button>
      </header>
      {menu && <div className="card" style={{ position: 'absolute', right: 12, top: 56, zIndex: 30, minWidth: 190 }}>{[['Roster', () => { setSheet('roster'); setMenu(false); }], isHost && ['Create poll', () => { setSheet('poll'); setMenu(false); }], ['Mute chat', mute], ['Report', () => { setSheet('report'); setMenu(false); }], ['Leave chat', leave], ['Cancel my spot', cancelSpot]].filter(Boolean).map(([l, f]) => <button key={l} className="btn ghost block" style={{ justifyContent: 'flex-start', borderRadius: 0, border: 0, borderBottom: '1px solid var(--ink)' }} onClick={f}>{l}</button>)}</div>}
      {(live?.banner ?? room?.banner) && <div className="banner warn" style={{ borderRadius: 0 }}>{live?.banner ?? room?.banner}</div>}
      {pinned && <div className="pin">📌 <b>Pinned:</b> {pinned.body}</div>}
      {ev?.meeting_point && <div className="pin" style={{ background: 'var(--chip)', color: 'var(--text)' }}>📍 <b>{ev.meeting_point}</b> · {fmtWhen(ev.starts_at)}{ev.maps_link && <> · <a href={ev.maps_link} target="_blank" rel="noreferrer">Maps</a></>}</div>}
      <div className="msgs" ref={box} onScroll={() => { const b = box.current; stick.current = b.scrollHeight - b.scrollTop - b.clientHeight < 80; }}>
        <div className="msg sys">Phone numbers and UPI IDs are masked automatically.</div>
        {msgs.map((m) => {
          const mine = m.user?.id === user?.id;
          if (m.type === 'system') return <div key={m.id} className="msg sys">{m.body}</div>;
          if (m.type === 'poll' || m.poll) return <div key={m.id} className="msg" style={{ alignSelf: 'stretch', maxWidth: '100%' }}><Poll m={m} onVote={vote} /></div>;
          const ann = m.type === 'announcement';
          return <div key={m.id} className={'msg' + (mine ? ' me' : '') + (ann ? ' ann' : '')}>{!mine && <div className="who">{m.user?.first_name}{m.user?.role === 'host' ? ' · Host' : ''}</div>}{ann && <div className="who">📣 Announcement</div>}{m.body}{m.masked && <div className="tiny muted">Number hidden for safety</div>}<div className="tiny muted" style={{ textAlign: 'right' }}>{fmtTime(m.created_at)}{isHost && !ann && <button className="chip" style={{ minHeight: 44, border: 0, background: 'none', padding: '0 6px', fontSize: 12 }} onClick={() => pin(m.id)}>Pin</button>}</div></div>;
        })}
        <div ref={endRef} />
      </div>
      {isHost && can && <div style={{ padding: '0 14px', background: 'var(--bg)' }}><Toggle checked={asAnn} onChange={setAsAnn} label="Post as announcement"><span className="small">Post as announcement (pinned style)</span></Toggle></div>}
      {can ? <div className="composer">
        <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} placeholder="Message the group" aria-label="Message" />
        <button className="btn primary" style={{ padding: 0, width: 50 }} onClick={send} disabled={!text.trim()} aria-label="Send"><I.send /></button>
      </div> : <div className="readonly" role="status"><b>{archived ? 'Chat archived. Read-only.' : 'Announcements only.'}</b> {archived ? 'You can still scroll through the old messages.' : 'Only the host can post here. You can read everything.'}</div>}
      {sheet === 'roster' && <Sheet title="Who's in" onClose={() => setSheet('')}><Avatars roster={members} /><p className="tiny muted">Everyone here is a confirmed member. No DMs. Report anyone from the menu.</p></Sheet>}
      {sheet === 'report' && <ReportSheet type="event" id={room?.event_id} onClose={() => setSheet('')} />}
      {sheet === 'poll' && <Sheet title="New poll" onClose={() => setSheet('')}><div className="field"><input placeholder="Question" value={pq} onChange={(e) => setPq(e.target.value)} /></div>{po.map((o, i) => <div className="field" key={i}><input placeholder={`Option ${i + 1}`} value={o} onChange={(e) => setPo(po.map((x, j) => (j === i ? e.target.value : x)))} /></div>)}<div className="row"><button className="btn sm" onClick={() => setPo([...po, ''])}>Add option</button><button className="btn primary grow" onClick={mkPoll}>Post poll</button></div></Sheet>}
    </div>
  );
}
