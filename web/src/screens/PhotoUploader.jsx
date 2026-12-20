import { useEffect, useRef, useState } from 'react';
import { useApp } from '../ctx.jsx';
import { upload } from '../api.js';
import { I } from '../icons.jsx';
import { photoUrl } from '../components.jsx';

const MAX = 8;
let seq = 0;

/** Client-side resize to <=1600px, WebP (fallback JPEG) at q0.8. */
export async function shrink(file) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch {
    bmp = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = URL.createObjectURL(file); });
  }
  const w0 = bmp.width, h0 = bmp.height; const k = Math.min(1, 1600 / Math.max(w0, h0));
  const c = document.createElement('canvas'); c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
  let blob = await new Promise((r) => c.toBlob(r, 'image/webp', 0.8));
  if (!blob || blob.type !== 'image/webp') blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8));
  if (!blob) throw new Error('Could not process this image');
  if (blob.size > 3 * 1048576) { const e = new Error('too big'); e.code = 'TOO_BIG_AFTER'; e.mb = Math.round(blob.size / 104857.6) / 10; throw e; }
  return blob;
}

export const MAX_PHOTO_MB = 3; const RAW_MAX_MB = 25;
/** Client-side checks before any work or upload: returns a translated error string or ''. */
export function checkImageFile(f, t) {
  const ty = (f.type || '').toLowerCase(); const mb = f.size / 1048576;
  if (!ty.startsWith('image/')) return t('err_img_not_image');
  if (/heic|heif|tiff|bmp|svg|gif/.test(ty)) return t('err_img_type');
  if (mb > RAW_MAX_MB) return t('err_img_big', { mb: Math.round(mb), max: RAW_MAX_MB });
  return '';
}
export const initPhotos = (urls) => (urls || []).map((u) => ({ key: 'p' + ++seq, status: 'done', url: u, preview: photoUrl(u), progress: 1 }));

/** Controlled by parent: `items` + `setItems`, `cover` + `setCover`. */
export default function PhotoUploader({ items, setItems, cover, setCover }) {
  const { t, showToast } = useApp();
  const [online, setOnline] = useState(navigator.onLine !== false);
  const busy = useRef(false); const fileRef = useRef(null);
  const upd = (key, p) => setItems((l) => l.map((x) => (x.key === key ? { ...x, ...p } : x)));
  useEffect(() => { const on = () => { setOnline(true); setItems((l) => l.map((x) => (x.status === 'failed' && x.offline ? { ...x, status: 'queued', offline: false } : x))); }; const off = () => setOnline(false); window.addEventListener('online', on); window.addEventListener('offline', off); return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); }; }, []);
  useEffect(() => {
    if (busy.current || !online) return;
    const it = items.find((x) => x.status === 'queued'); if (!it) return;
    busy.current = true;
    (async () => {
      try {
        let blob = it.blob;
        if (!blob) { upd(it.key, { status: 'resizing' }); blob = await shrink(it.file); upd(it.key, { blob, bytes: blob.size }); }
        upd(it.key, { status: 'uploading', progress: 0 });
        const d = await upload('/host/uploads', blob, (p) => upd(it.key, { progress: p }));
        upd(it.key, { status: 'done', url: d.url, progress: 1, blob: null, file: null });
      } catch (e) {
        upd(it.key, { status: 'failed', err: e.status === 403 ? t('photo_need_host') : e.status === 0 ? t('photo_offline') : e.code === 'TOO_BIG_AFTER' ? t('err_img_big', { mb: e.mb, max: MAX_PHOTO_MB }) : e.status ? e.message : t('err_bad_image'), offline: e.status === 0 });
      }
      busy.current = false; setItems((l) => [...l]);
    })();
  }, [items, online]);
  const add = (files) => {
    const room = MAX - items.length; const all = [...files]; const bad = all.map((f) => checkImageFile(f, t)).find(Boolean);
    const picked = all.filter((f) => !checkImageFile(f, t)).slice(0, Math.max(0, room));
    if (bad) showToast(bad, true); else if (files.length > room) showToast(t('photo_max', { n: MAX }), true);
    setItems((l) => [...l, ...picked.map((file) => ({ key: 'p' + ++seq, status: 'queued', file, preview: URL.createObjectURL(file), progress: 0 }))]);
  };
  const move = (i, d) => { const j = i + d; if (j < 0 || j >= items.length) return; const l = [...items]; [l[i], l[j]] = [l[j], l[i]]; setItems(l); if (cover === i) setCover(j); else if (cover === j) setCover(i); };
  const remove = (i) => { const l = items.filter((_, k) => k !== i); setItems(l); if (cover === i) setCover(0); else if (cover > i) setCover(cover - 1); };
  const retry = (key) => upd(key, { status: 'queued', err: null });
  return (
    <div>
      {!online && <div className="banner warn small" role="status" style={{ marginBottom: 8 }}>{t('photo_offline')}</div>}
      <div className="phgrid">
        {items.map((it, i) => (
          <div key={it.key} className={'ph' + (cover === i ? ' cov' : '')}>
            <img src={it.preview} alt={t('photo_n', { n: i + 1, total: items.length })} />
            {(it.status === 'uploading' || it.status === 'resizing' || it.status === 'queued') && <div className="ph-st" role="status"><span>{it.status === 'queued' ? (online ? t('photo_queued') : t('photo_waiting')) : it.status === 'resizing' ? t('photo_resizing') : `${Math.round((it.progress || 0) * 100)}%`}</span>{it.status === 'uploading' && <div className="ph-bar"><i style={{ width: `${(it.progress || 0) * 100}%` }} /></div>}</div>}
            {it.status === 'failed' && <div className="ph-st bad" role="alert"><span>{it.err || t('photo_failed')}</span><button className="btn sm" onClick={() => retry(it.key)}>{t('retry')}</button></div>}
            {it.status === 'done' && <span className="ph-ok" aria-label={t('photo_uploaded')}><I.tick size={14} /></span>}
            <div className="ph-act">
              <button onClick={() => move(i, -1)} disabled={i === 0} aria-label={t('move_earlier', { n: i + 1 })}><I.back size={16} /></button>
              <button onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label={t('move_later', { n: i + 1 })}><I.arrow size={16} /></button>
              <button onClick={() => remove(i)} aria-label={t('remove_photo', { n: i + 1 })}><I.trash size={16} /></button>
            </div>
            <label className="ph-cov"><input type="radio" name="cover" checked={cover === i} onChange={() => setCover(i)} />{cover === i ? t('cover') : t('make_cover')}</label>
          </div>))}
        {items.length < MAX && <button type="button" className="ph add" onClick={() => fileRef.current?.click()}><I.image size={26} /><span>{items.length ? t('add_more') : t('add_photos')}</span><span className="tiny muted">{items.length}/{MAX}</span></button>}
      </div>
      <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} aria-label={t('add_photos')} />
      <p className="hint">{t('photo_hint')}</p>
    </div>
  );
}
