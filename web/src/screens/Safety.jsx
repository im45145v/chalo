import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../ctx.jsx';
import { get, post, del, arr } from '../api.js';
import { I } from '../icons.jsx';
import { Sheet, Skeleton } from '../components.jsx';

export function ReportSheet({ type, id, onClose, userId, name }) {
  const { showToast, requireLogin, t } = useApp();
  const [reason, setReason] = useState('unsafe'); const [note, setNote] = useState(''); const [alsoBlock, setAlsoBlock] = useState(false);
  const go = async () => {
    if (!(await requireLogin())) return;
    try {
      const why = reason + (note ? ': ' + note : '');
      if (type === 'album_photo') await post(`/album/photos/${id}/report`, { reason: why }); else await post('/reports', { target_type: type, target_id: id, reason: why });
      if (alsoBlock && userId) await post('/blocks', { user_id: userId });
      showToast(t('report_sent')); onClose(alsoBlock);
    } catch (e) { showToast(e.message, true); }
  };
  return <Sheet title={name ? t('report_name', { name }) : t('report')} onClose={() => onClose(false)}>
    <p className="small muted">{type === 'room' ? t('report_room_note') : t('report_anon')}</p>
    <fieldset className="stack-s" style={{ border: 0, padding: 0, margin: 0 }}><legend className="sr">{t('reason')}</legend>{[['unsafe', t('r_unsafe')], ['harassment', t('r_harass')], ['scam', t('r_scam')], ['fake', t('r_fake')], ['other', t('r_other')]].map(([v, l]) => <label className="check" key={v}><input type="radio" name="rr" checked={reason === v} onChange={() => setReason(v)} /><span>{l}</span></label>)}</fieldset>
    <textarea placeholder={t('details_optional')} aria-label={t('details_optional')} value={note} onChange={(x) => setNote(x.target.value)} />
    {userId && <label className="check"><input type="checkbox" checked={alsoBlock} onChange={(e) => setAlsoBlock(e.target.checked)} /><span>{t('also_block', { name: name || '' })}</span></label>}
    <button className="btn danger block" style={{ marginTop: 10 }} onClick={go}>{t('send_report')}</button></Sheet>;
}

/** Message / roster-row actions: report or block. */
export function PersonSheet({ person, messageId, onClose, onBlocked }) {
  const { showToast, requireLogin, t } = useApp();
  const [step, setStep] = useState('menu');
  if (step === 'report') return <ReportSheet type={messageId ? 'message' : 'user'} id={messageId || person.id} userId={person.id} name={person.first_name} onClose={(b) => { if (b) onBlocked?.(person.id); onClose(); }} />;
  const block = async () => { if (!(await requireLogin())) return; try { await post('/blocks', { user_id: person.id }); showToast(t('blocked_toast', { name: person.first_name })); onBlocked?.(person.id); onClose(); } catch (e) { showToast(e.message, true); } };
  return <Sheet title={person.first_name} onClose={onClose}>
    <p className="small muted">{t('person_help')}</p>
    <div className="stack-s"><button className="btn block" onClick={() => setStep('report')}><I.flag size={18} />{messageId ? t('report_message') : t('report_member')}</button><button className="btn block" onClick={block}>{t('block_name', { name: person.first_name })}</button></div></Sheet>;
}

export function SharePlanSheet({ eventId, onClose }) {
  const { showToast, t } = useApp();
  const [contacts, setContacts] = useState(null); const [res, setRes] = useState(null); const [busy, setBusy] = useState('');
  useEffect(() => { get('/me/trusted-contacts').then((d) => setContacts(arr(d, 'contacts'))).catch(() => setContacts([])); }, []);
  const go = async (cid) => {
    setBusy(cid || 'any');
    try { const d = await post(`/events/${eventId}/share-plan`, cid ? { contact_id: cid } : {}); setRes(d); window.open(d.wa_url, '_blank', 'noreferrer'); }
    catch (e) { showToast(e.message, true); } setBusy('');
  };
  const copy = async () => { try { await navigator.clipboard.writeText(res.share_url); showToast(t('link_copied')); } catch { showToast(res.share_url); } };
  return <Sheet title={t('share_my_plan')} onClose={onClose}>
    <p className="small muted">{t('share_plan_help')}</p>
    {contacts === null ? <Skeleton n={1} h={50} /> : <div className="stack-s">
      {contacts.map((c) => <button key={c.id} className="btn block" disabled={!!busy} onClick={() => go(c.id)}><I.share size={18} />{t('send_to', { name: c.name })}</button>)}
      <button className="btn block" disabled={!!busy} onClick={() => go(null)}><I.share size={18} />{t('share_whatsapp_any')}</button>
      {contacts.length === 0 && <Link className="btn ghost block" to="/me#contacts" onClick={onClose}>{t('add_trusted')}</Link>}
    </div>}
    {res && <div className="banner ok" style={{ marginTop: 12 }}><b>{t('link_ready')}</b><div className="small" style={{ wordBreak: 'break-all' }}>{res.share_url}</div><button className="btn sm" style={{ marginTop: 6 }} onClick={copy}>{t('copy_link')}</button><div className="tiny muted" style={{ marginTop: 4 }}>{t('link_expires')}</div></div>}
  </Sheet>;
}

export function SOSSheet({ eventId, onClose }) {
  const { showToast, user, t } = useApp();
  const [contacts, setContacts] = useState(null); const [busy, setBusy] = useState('');
  useEffect(() => { if (!user) { setContacts([]); return; } get('/me/trusted-contacts').then((d) => setContacts(arr(d, 'contacts'))).catch(() => setContacts([])); }, [user?.id]);
  const msg = async (cid) => {
    setBusy(cid || 'any');
    try {
      if (eventId) { const d = await post(`/events/${eventId}/share-plan`, cid ? { contact_id: cid } : {}); window.open(d.wa_url + (d.wa_url.includes('?text=') ? encodeURIComponent('\nSOS: I need help. ') : ''), '_blank', 'noreferrer'); }
      else window.open('https://wa.me/?text=' + encodeURIComponent('SOS: I need help. Please call me.'), '_blank', 'noreferrer');
    } catch (e) { showToast(e.message, true); } setBusy('');
  };
  return <Sheet title={t('sos_title')} onClose={onClose}>
    <p style={{ fontWeight: 700 }}>{t('sos_danger')}</p>
    <a className="btn danger block" style={{ minHeight: 56, fontSize: 20 }} href="tel:112"><I.phone size={22} />{t('call_112')}</a>
    <h3 style={{ margin: '16px 0 6px' }}>{t('msg_contacts')}</h3>
    {contacts === null ? <Skeleton n={1} h={50} /> : <div className="stack-s">
      {contacts.map((c) => <button key={c.id} className="btn block" disabled={!!busy} onClick={() => msg(c.id)}>{t('message_name', { name: c.name })}</button>)}
      {contacts.length === 0 && <p className="small muted">{t('no_contacts_yet')}</p>}
      <button className="btn block" disabled={!!busy} onClick={() => msg(null)}>{t('share_whatsapp_any')}</button>
      {user && contacts.length < 3 && <Link className="btn ghost block" to="/me#contacts" onClick={onClose}>{t('add_trusted')}</Link>}
    </div>}
    {eventId && <p className="tiny muted" style={{ marginTop: 10 }}>{t('sos_link_note')}</p>}
  </Sheet>;
}

export function TrustedContacts() {
  const { showToast, t } = useApp();
  const [list, setList] = useState(null); const [name, setName] = useState(''); const [phone, setPhone] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const load = () => get('/me/trusted-contacts').then((d) => setList(arr(d, 'contacts'))).catch(() => setList([]));
  useEffect(() => { load(); }, []);
  const add = async () => {
    setErr(''); if (!name.trim()) return setErr(t('tc_name_req')); if (!/^[6-9]\d{9}$/.test(phone)) return setErr(t('tc_phone_bad'));
    setBusy(true); try { await post('/me/trusted-contacts', { name: name.trim(), phone }); setName(''); setPhone(''); showToast(t('tc_added')); load(); } catch (e) { setErr(e.message); } setBusy(false);
  };
  const rm = async (c) => { try { await del('/me/trusted-contacts/' + c.id); showToast(t('tc_removed')); load(); } catch (e) { showToast(e.message, true); } };
  return <section className="card pad stack-s" id="contacts" aria-label={t('trusted_contacts')}><h3>{t('trusted_contacts')}</h3>
    <p className="small muted">{t('tc_help')}</p>
    {list === null ? <Skeleton n={1} h={46} /> : list.map((c) => <div key={c.id} className="row between listrow"><span><b>{c.name}</b> <span className="muted small">{c.phone_masked}</span></span><button className="btn sm" onClick={() => rm(c)} aria-label={t('remove_name', { name: c.name })}><I.trash size={16} />{t('remove')}</button></div>)}
    {list && list.length < 3 ? <div className="stack-s">
      <div className="field" style={{ margin: 0 }}><label className="f" htmlFor="tcn">{t('tc_name')}</label><input id="tcn" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" /></div>
      <div className="field" style={{ margin: 0 }}><label className="f" htmlFor="tcp">{t('tc_phone')}</label><input id="tcp" inputMode="numeric" maxLength={10} value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))} placeholder="98450 12345" /></div>
      {err && <div className="err-inline" role="alert">{err}</div>}
      <button className="btn primary block" disabled={busy} onClick={add}>{t('tc_add')} ({list.length}/3)</button></div>
      : list && <div className="hint">{t('tc_max')}</div>}
    <div className="tiny muted">{t('tc_privacy')}</div></section>;
}
