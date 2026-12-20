import { useState, useEffect } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useApp } from '../ctx.jsx';
import { get, post, patch } from '../api.js';
import { I } from '../icons.jsx';
import { Cover } from '../components.jsx';
import { CATS, VIBES, CITIES, localInputToIso, isoToLocalInput, rupees, setTitle } from '../util.js';

const STEPS = ['Basics', 'Look', 'Logistics', 'Price', 'Seats & rules', 'Review'];
const GRADS = ['linear-gradient(135deg,#FF5A1F,#FFC21A)', 'linear-gradient(135deg,#0E8F8A,#8FD6D2)', 'linear-gradient(135deg,#F2548B,#FFC21A)', 'linear-gradient(135deg,#2F9E5B,#FFE08A)', 'linear-gradient(135deg,#8B5CF6,#F2548B)', 'linear-gradient(135deg,#1E7BD8,#8FD6D2)'];
const EMOJI = ['⛰️', '🏺', '🍛', '🛠️', '🎲', '🎤', '🏃', '🌅', '☕', '🎨', '🚴', '🧘'];
const addH = (iso, h) => new Date(new Date(iso).getTime() + h * 3600e3).toISOString();

export default function Wizard() {
  const nav = useNavigate(); const { id } = useParams();
  const { user, requireLogin, showToast, loc } = useApp();
  const [s, setS] = useState(0); const [busy, setBusy] = useState(false);
  const cityId = loc.city;
  const [f, setF] = useState({
    title: '', category: 'trek', description: '', vibe_tags: [], emoji: '⛰️', gradient: GRADS[0],
    area: CITIES[cityId].areas[0][0], venue_name: '', meeting_point: '', starts: '', ends: '', itinerary: [{ time: '', text: '' }], difficulty: 'easy', what_to_bring: '', rain_plan: '',
    price: 0, inclusions: '', exclusions: '', dep_mode: 'none', dep_amount: 200, dep_cap: 500,
    min_seats: 6, max_seats: 12, join_mode: 'auto', deadline: '', min_policy: 'auto_cancel_refund', refund_hours: 24, refund_pct: 100, no_show: 'forfeit',
    gender_rule: 'any', gender_cap: '', age_min: 18, buddy: false, icebreaker: false, chat_mode: 'open',
  });
  const u = (k, v) => setF((o) => ({ ...o, [k]: v }));
  useEffect(() => setTitle('Create plan'), []);
  useEffect(() => { if (!id) return; get('/events/' + id).then((e) => { setF((o) => ({ ...o, title: e.title, description: e.description || '', category: e.category, area: e.area, starts: e.starts_at ? isoToLocalInput(e.starts_at) : '', ends: e.ends_at ? isoToLocalInput(e.ends_at) : '', price: (e.price_paise || 0) / 100, min_seats: e.min_seats, max_seats: e.max_seats })); }).catch(() => {}); }, [id]);
  const area = CITIES[cityId].areas.find((a) => a[0] === f.area) || CITIES[cityId].areas[0];
  const toggleVibe = (v) => u('vibe_tags', f.vibe_tags.includes(v) ? f.vibe_tags.filter((x) => x !== v) : [...f.vibe_tags, v]);
  const valid = [f.title.trim().length > 3, true, !!f.starts && !!f.venue_name, f.price >= 0, f.min_seats >= 2 && f.max_seats >= f.min_seats, true][s];
  const payload = () => {
    const starts = localInputToIso(f.starts); const ends = f.ends ? localInputToIso(f.ends) : addH(starts, 3);
    const tags = [...f.vibe_tags]; if (f.gender_rule === 'women_only' && !tags.includes('women-only')) tags.push('women-only');
    return { title: f.title, description: f.description, category: f.category, kind: 'group_threshold', city_id: cityId, area: f.area, lat: area[1], lng: area[2], venue_name: f.venue_name, meeting_point: f.meeting_point,
      starts_at: starts, ends_at: ends, itinerary: f.itinerary.filter((i) => i.text), difficulty: f.difficulty, what_to_bring: f.what_to_bring, rain_plan: f.rain_plan, vibe_tags: tags,
      price_paise: Math.round(f.price * 100), inclusions: f.inclusions.split(',').map((x) => x.trim()).filter(Boolean), exclusions: f.exclusions.split(',').map((x) => x.trim()).filter(Boolean),
      deposit: f.dep_mode === 'none' ? { mode: 'none' } : { mode: f.dep_mode, amount: f.dep_mode === 'percent' ? +f.dep_amount : Math.round(f.dep_amount * 100), cap: f.dep_mode === 'percent' ? Math.round(f.dep_cap * 100) : 0 },
      min_seats: +f.min_seats, max_seats: +f.max_seats, join_mode: f.join_mode, decision_deadline: f.deadline ? localInputToIso(f.deadline) : addH(starts, -48), min_policy: f.min_policy,
      refund_tiers: [{ hours_before: +f.refund_hours, refund_pct: +f.refund_pct }, { hours_before: 0, refund_pct: 0 }], no_show_rule: f.no_show, gender_rule: f.gender_rule, max_pct_men: f.gender_cap ? +f.gender_cap : null, age_min: +f.age_min,
      first_timer_buddy: f.buddy, icebreakers: f.icebreaker && !f.vibe_tags.includes('no-icebreakers') ? ['What brought you here today?', 'Best plan you have done in this city?'] : [], chat_mode: f.chat_mode, cover: { emoji: f.emoji, gradient: f.gradient, category: f.category } };
  };
  const submit = async (pub) => {
    if (!(await requireLogin())) return; setBusy(true);
    try { const body = payload(); const d = id ? await patch('/host/events/' + id, body) : await post('/host/events', body); const e = d.event || d; if (pub) await post(`/host/events/${e.id}/publish`); showToast(pub ? 'Published! Share it on WhatsApp.' : 'Saved as draft'); nav(pub ? `/e/${e.slug || e.id}` : '/host'); }
    catch (e) { showToast(e.message, true); } setBusy(false);
  };
  const Fld = ({ l, children, hint }) => <div className="field"><label className="f">{l}</label>{children}{hint && <div className="hint">{hint}</div>}</div>;
  const preview = { title: f.title, cover: { emoji: f.emoji, gradient: f.gradient, category: f.category } };
  return (
    <>
      <header className="topbar"><button className="back" onClick={() => (s ? setS(s - 1) : nav('/host'))} aria-label="Back"><I.back /></button><h1>{STEPS[s]}</h1><span className="small muted">{s + 1}/6</span></header>
      <main className="page">
        <div className="stepdots">{STEPS.map((_, i) => <i key={i} className={i <= s ? 'on' : ''} />)}</div>
        {s === 0 && <>
          <Fld l="Title"><input value={f.title} onChange={(e) => u('title', e.target.value)} placeholder="Nandi Hills sunrise trek" /></Fld>
          <Fld l="Category"><div className="chips" style={{ flexWrap: 'wrap' }}>{Object.entries(CATS).map(([k, c]) => <button key={k} type="button" className={'chip' + (f.category === k ? ' on' : '')} onClick={() => { u('category', k); u('emoji', c.e); }}>{c.e} {c.label}</button>)}</div></Fld>
          <Fld l="What are you planning, and how?"><textarea value={f.description} onChange={(e) => u('description', e.target.value)} /></Fld>
          <Fld l="Vibe"><div className="chips" style={{ flexWrap: 'wrap' }}>{VIBES.filter((v) => v !== 'women-only').map((v) => <button key={v} type="button" className={'chip' + (f.vibe_tags.includes(v) ? ' on' : '')} onClick={() => toggleVibe(v)}>{v}</button>)}</div></Fld>
        </>}
        {s === 1 && <>
          <p className="small muted">Plans use illustrated covers, not stock photos. Pick an emoji and colours.</p>
          <div style={{ marginBottom: 12 }}><div className="card"><Cover event={preview} /></div></div>
          <Fld l="Emoji"><div className="chips" style={{ flexWrap: 'wrap' }}>{EMOJI.map((m) => <button key={m} type="button" className={'chip' + (f.emoji === m ? ' on' : '')} onClick={() => u('emoji', m)} aria-label={'emoji ' + m}>{m}</button>)}</div></Fld>
          <Fld l="Colours"><div className="row wrap">{GRADS.map((g) => <button key={g} type="button" aria-label="gradient" onClick={() => u('gradient', g)} style={{ width: 48, height: 48, borderRadius: 12, background: g, border: f.gradient === g ? '4px solid var(--ink)' : '2px solid var(--ink)' }} />)}</div></Fld>
        </>}
        {s === 2 && <>
          <Fld l="Area"><select value={f.area} onChange={(e) => u('area', e.target.value)}>{CITIES[cityId].areas.map((a) => <option key={a[0]}>{a[0]}</option>)}</select></Fld>
          <Fld l="Venue name"><input value={f.venue_name} onChange={(e) => u('venue_name', e.target.value)} /></Fld>
          <Fld l="Exact meeting point" hint="Only confirmed (sure) members see this. Choose a public place."><input value={f.meeting_point} onChange={(e) => u('meeting_point', e.target.value)} /></Fld>
          <Fld l="Starts (IST)"><input type="datetime-local" value={f.starts} onChange={(e) => u('starts', e.target.value)} /></Fld>
          <Fld l="Ends (IST)"><input type="datetime-local" value={f.ends} onChange={(e) => u('ends', e.target.value)} /></Fld>
          <Fld l="Itinerary">{f.itinerary.map((it, i) => <div className="row" key={i} style={{ marginBottom: 6 }}><input style={{ width: 90 }} placeholder="5:30" value={it.time} onChange={(e) => u('itinerary', f.itinerary.map((x, j) => (j === i ? { ...x, time: e.target.value } : x)))} /><input placeholder="What happens" value={it.text} onChange={(e) => u('itinerary', f.itinerary.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} /></div>)}<button type="button" className="btn sm" onClick={() => u('itinerary', [...f.itinerary, { time: '', text: '' }])}>Add step</button></Fld>
          <Fld l="Difficulty"><select value={f.difficulty} onChange={(e) => u('difficulty', e.target.value)}><option value="easy">Easy</option><option value="moderate">Moderate</option><option value="hard">Hard</option></select></Fld>
          <Fld l="What to bring"><input value={f.what_to_bring} onChange={(e) => u('what_to_bring', e.target.value)} /></Fld>
          <Fld l="Rain plan"><input value={f.rain_plan} onChange={(e) => u('rain_plan', e.target.value)} /></Fld>
        </>}
        {s === 3 && <>
          <Fld l="All-in price per person (₹)" hint="This is exactly what people pay. No convenience fee is added on top."><input type="number" min="0" value={f.price} onChange={(e) => u('price', +e.target.value)} /></Fld>
          <Fld l="Included"><input value={f.inclusions} onChange={(e) => u('inclusions', e.target.value)} placeholder="Guide, breakfast" /></Fld>
          <Fld l="Not included"><input value={f.exclusions} onChange={(e) => u('exclusions', e.target.value)} placeholder="Transport" /></Fld>
          <Fld l="Caution deposit" hint="Refunded on check-in. Forfeited on no-show (per your rule). Recommended for paid or outdoor plans.">
            <div className="seg">{[['none', 'None'], ['fixed', 'Fixed ₹'], ['percent', 'Percent']].map(([k, l]) => <button key={k} type="button" className={f.dep_mode === k ? 'on' : ''} onClick={() => u('dep_mode', k)}>{l}</button>)}</div></Fld>
          {f.dep_mode !== 'none' && <div className="row"><Fld l={f.dep_mode === 'percent' ? 'Percent of price' : 'Amount ₹'}><input type="number" min="0" value={f.dep_amount} onChange={(e) => u('dep_amount', +e.target.value)} /></Fld>{f.dep_mode === 'percent' && <Fld l="Cap ₹"><input type="number" value={f.dep_cap} onChange={(e) => u('dep_cap', +e.target.value)} /></Fld>}</div>}
        </>}
        {s === 4 && <>
          <div className="row"><Fld l="Minimum seats"><input type="number" min="2" value={f.min_seats} onChange={(e) => u('min_seats', +e.target.value)} /></Fld><Fld l="Maximum seats"><input type="number" min="2" value={f.max_seats} onChange={(e) => u('max_seats', +e.target.value)} /></Fld></div>
          {f.min_seats < 4 && <div className="banner warn" style={{ marginBottom: 12 }}>Groups under 4 can feel awkward and are easier to cancel. We recommend a minimum of 4 or more.</div>}
          <Fld l="Joining"><div className="seg">{[['auto', 'Instant'], ['approval', 'I approve each person']].map(([k, l]) => <button key={k} type="button" className={f.join_mode === k ? 'on' : ''} onClick={() => u('join_mode', k)}>{l}</button>)}</div></Fld>
          <Fld l="Decision deadline (IST)" hint="Blank = 48 hours before start. At least 24h."><input type="datetime-local" value={f.deadline} onChange={(e) => u('deadline', e.target.value)} /></Fld>
          <Fld l="If minimum isn't met by the deadline"><select value={f.min_policy} onChange={(e) => u('min_policy', e.target.value)}><option value="auto_cancel_refund">Cancel and refund everyone</option><option value="extend">Extend 24h (max 2 times)</option><option value="run_anyway">Run anyway</option></select></Fld>
          <Fld l="Refund tier"><div className="row"><span className="small">100% back until</span><input style={{ width: 80 }} type="number" value={f.refund_hours} onChange={(e) => u('refund_hours', +e.target.value)} /><span className="small">hours before</span></div></Fld>
          <Fld l="No-show deposit"><div className="seg">{[['forfeit', 'Forfeit'], ['refund', 'Refund']].map(([k, l]) => <button key={k} type="button" className={f.no_show === k ? 'on' : ''} onClick={() => u('no_show', k)}>{l}</button>)}</div></Fld>
          <label className="check"><input type="checkbox" checked={f.gender_rule === 'women_only'} onChange={(e) => u('gender_rule', e.target.checked ? 'women_only' : 'any')} /><span>Women-only plan</span></label>
          <Fld l="Max share of men (%, optional)" hint="e.g. 60 keeps groups balanced."><input type="number" min="50" max="100" value={f.gender_cap} onChange={(e) => u('gender_cap', e.target.value)} /></Fld>
          <Fld l="Minimum age"><select value={f.age_min} onChange={(e) => u('age_min', e.target.value)}><option value="18">18+</option><option value="21">21+</option></select></Fld>
          <label className="check"><input type="checkbox" checked={f.buddy} onChange={(e) => u('buddy', e.target.checked)} /><span>Pair first-timers with a buddy</span></label>
          <label className="check"><input type="checkbox" checked={f.icebreaker} onChange={(e) => u('icebreaker', e.target.checked)} /><span>Suggest icebreaker prompts in chat (off by default)</span></label>
          <Fld l="Chat"><div className="seg">{[['open', 'Everyone chats'], ['announcement_only', 'Host announces only']].map(([k, l]) => <button key={k} type="button" className={f.chat_mode === k ? 'on' : ''} onClick={() => u('chat_mode', k)}>{l}</button>)}</div></Fld>
        </>}
        {s === 5 && <div className="stack">
          <div className="card"><Cover event={preview} /><div className="cbody"><h3>{f.title}</h3><p className="small muted">{f.area} · {f.starts && new Date(f.starts).toLocaleString('en-IN')}</p></div></div>
          <div className="card pad small stack-s">
            <div><b>Price:</b> {rupees(f.price * 100)} all-in{f.dep_mode !== 'none' && ` · deposit ${f.dep_mode === 'percent' ? f.dep_amount + '%' : rupees(f.dep_amount * 100)}`}</div>
            <div><b>Seats:</b> {f.min_seats} to {f.max_seats} · {f.join_mode === 'approval' ? 'host approves' : 'instant join'}</div>
            <div><b>If min not met:</b> {f.min_policy.replace(/_/g, ' ')} · <b>Refund:</b> 100% until {f.refund_hours}h before</div>
            <div><b>Rules:</b> {f.gender_rule === 'women_only' ? 'women only, ' : ''}{f.age_min}+{f.gender_cap ? `, max ${f.gender_cap}% men` : ''}</div>
          </div>
          <button className="btn primary block" disabled={busy} onClick={() => submit(true)}>Publish plan</button>
          <button className="btn block" disabled={busy} onClick={() => submit(false)}>Save as draft</button>
        </div>}
        {s < 5 && <button className="btn primary block" style={{ marginTop: 14 }} disabled={!valid} onClick={() => setS(s + 1)}>Next</button>}
        {s < 5 && !valid && <div className="hint">{['Add a title (4+ characters)', '', 'Venue and start time are required', '', 'Min 2 seats, max at least min'][s]}</div>}
      </main>
    </>
  );
}
