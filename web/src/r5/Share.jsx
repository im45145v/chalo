import './r5.css';
import { useEffect, useState } from 'react';
import { useApp } from '../ctx.jsx';
import { post } from '../api.js';
import { Sheet } from '../components.jsx';
import { I } from '../icons.jsx';
import { fmtWhen } from '../util.js';
const inTxt = (t, sure, min) => (min > 0 && sure < min ? t('progress_in', { sure, min }) : t('progress_in_full', { sure }));
import { safeGet, renderCard, shareImage, waLink, copyText, saveBlob } from './lib.js';

const evUrl = (e) => location.origin + '/e/' + (e.slug || e.id);

function Preview({ img, busy, alt }) {
  return <div className="r5-prev">{img ? <img src={img} alt={alt} width="1080" height="1080" /> : <div className="sk" style={{ aspectRatio: '1/1' }} aria-busy="true" />}{busy && null}</div>;
}

/** "Pakka!" ticket sticker: rendered client-side, shareable as PNG, with link fallback. */
export function TicketSheet({ e, onClose }) {
  const { t, showToast } = useApp();
  const p = e.progress || {}; const sure = p.sure || 0; const min = p.min || e.min_seats || 0;
  const [r, setR] = useState(null);
  const text = t('ticket_share_text', { title: e.title });
  const url = evUrl(e);
  useEffect(() => { let off = false; renderCard({ event: e, title: e.title, when: fmtWhen(e.starts_at), area: e.area, sure, min, kind: 'ticket', headline: inTxt(t, sure, min), sub: t('ticket_sub') }).then((x) => !off && setR(x)); return () => { off = true; }; }, [e.id, sure]);
  const share = async () => { const s = await shareImage(r?.blob, text, url); if (s === 'link') { window.open(waLink(text, url), '_blank', 'noreferrer'); } };
  const copy = async () => showToast((await copyText(url)) ? t('link_copied') : url);
  return (
    <Sheet title={t('your_ticket')} onClose={onClose}>
      <Preview img={r?.url} alt={t('ticket_alt', { title: e.title, x: sure, y: min || sure })} />
      <p className="small" style={{ margin: '8px 0' }}><b>{inTxt(t, sure, min)}</b> · {t('ticket_note')}</p>
      <div className="stack-s">
        <button className="btn primary block" disabled={!r} onClick={share}><I.share size={18} />{t('share_ticket')}</button>
        <div className="row"><button className="btn grow" disabled={!r} onClick={() => saveBlob(r.blob, 'chalo-ticket.png')}><I.download size={18} />{t('save_image')}</button><button className="btn grow" onClick={copy}>{t('copy_link')}</button></div>
      </div>
    </Sheet>
  );
}

/** WhatsApp invite card ("N more needed") + Bring-one link for Sure members. */
export function InviteSheet({ e, canBring, onClose }) {
  const { t, showToast } = useApp();
  const [card, setCard] = useState(undefined); const [r, setR] = useState(null);
  const [bring, setBring] = useState(null); const [bErr, setBErr] = useState(''); const [busy, setBusy] = useState(false);
  const p = e.progress || {};
  useEffect(() => { let off = false; safeGet(`/events/${e.slug || e.id}/card`).then((c) => !off && setCard(c)).catch(() => !off && setCard(null)); return () => { off = true; }; }, [e.id]);
  const sure = card?.sure ?? p.sure ?? 0; const min = card?.min ?? p.min ?? e.min_seats ?? 0; const needed = card?.needed ?? Math.max(0, min - sure);
  const head = needed > 0 ? (card?.needed_text || t('n_more_needed', { n: needed })) : t('plan_is_on');
  const url = card?.url || evUrl(e);
  useEffect(() => {
    if (card === undefined) return; let off = false;
    renderCard({ event: e, title: card?.title || e.title, when: card?.when_text || fmtWhen(e.starts_at), area: card?.area || e.area, sure, min, kind: 'invite', headline: head, sub: [card?.price_text, card?.host_name && t('hosted_by', { name: card.host_name })].filter(Boolean).join(' · ') }).then((x) => !off && setR(x));
    return () => { off = true; };
  }, [card, e.id]);
  const text = needed > 0 ? t('invite_text_need', { title: e.title, n: needed }) : t('invite_text', { title: e.title });
  const share = async () => { const s = await shareImage(r?.blob, text, url); if (s === 'link') window.open(waLink(text, url), '_blank', 'noreferrer'); };
  const getBring = async () => {
    setBusy(true); setBErr('');
    try { const d = await post(`/events/${e.id}/invite-friend`); setBring(d); }
    catch (x) { setBErr(x.code === 'INVITE_LIMIT' ? t('bring_limit') : x.code === 'GUEST_CANNOT_INVITE' ? t('bring_guest') : x.code === 'NOT_SURE' ? t('bring_not_sure') : x.status === 404 ? t('bring_unavailable') : x.message); }
    setBusy(false);
  };
  const bText = t('bring_text', { title: e.title });
  return (
    <Sheet title={t('invite_title')} onClose={onClose}>
      <Preview img={r?.url} alt={t('invite_alt', { title: e.title, n: needed })} />
      <p className="small" style={{ margin: '8px 0' }}><b>{head}</b></p>
      <div className="stack-s">
        <button className="btn primary block" disabled={!r} onClick={share}><I.share size={18} />{t('share_whatsapp')}</button>
        <div className="row"><button className="btn grow" disabled={!r} onClick={() => saveBlob(r.blob, 'chalo-invite.png')}><I.download size={18} />{t('save_image')}</button><button className="btn grow" onClick={async () => showToast((await copyText(url)) ? t('link_copied') : url)}>{t('copy_link')}</button></div>
      </div>
      {canBring && <section className="r5-bring" aria-label={t('bring_one')}>
        <h3>{t('bring_one')}</h3><p className="small muted" style={{ margin: '2px 0 8px' }}>{t('bring_one_note')}</p>
        {bring ? <div className="stack-s"><div className="banner ok small" role="status">{bring.invite?.redeemed ? t('bring_used') : t('bring_ready')}</div>
          <input readOnly value={bring.url} aria-label={t('bring_link')} onFocus={(x) => x.target.select()} />
          <div className="row"><a className="btn teal grow" href={waLink(bText, bring.url)} target="_blank" rel="noreferrer">{t('send_on_whatsapp')}</a><button className="btn grow" onClick={async () => showToast((await copyText(bring.url)) ? t('link_copied') : bring.url)}>{t('copy_link')}</button></div></div>
          : <button className={'btn block' + (busy ? ' busy' : '')} disabled={busy} onClick={getBring}>{t('bring_get')}</button>}
        {bErr && <div className="banner warn small" role="alert" style={{ marginTop: 8 }}>{bErr}</div>}
      </section>}
    </Sheet>
  );
}
