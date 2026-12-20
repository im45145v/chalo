import { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { get, post, patch, setToken, getToken } from './api.js';
import { tr, loadLang } from './i18n.js';
import { CITIES, lsGet } from './util.js';
const C = createContext(null);
export const useApp = () => useContext(C);
const normLang = (l) => (l === 'hinglish' || l === 'hi-Latn' || l === 'hi' ? 'hi' : ['te', 'kn'].includes(l) ? l : 'en');
const toServerLang = (l) => (l === 'hi' ? 'hi-Latn' : l);
export function AppProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [lang, setLangS] = useState(() => normLang(localStorage.getItem('chalo_lang') || 'en'));
  const [theme, setThemeS] = useState(() => localStorage.getItem('chalo_theme') || 'light');
  const [dataSaver, setDS] = useState(() => localStorage.getItem('chalo_ds') === '1');
  const [loc, setLocS] = useState(() => lsGet('chalo_loc2', { city: 'blr', near: false, radius: 10, lat: null, lng: null, areaName: null }));
  const [dictTick, setDictTick] = useState(0);
  const [toast, setToast] = useState(null);
  const [loginOpen, setLoginOpen] = useState(null);
  const [sos, setSos] = useState(null);
  const [devOn, setDevOn] = useState(false);
  const [unread, setUnread] = useState(0);
  const [notifs, setNotifs] = useState({ list: [], unread: 0 });
  const [locales, setLocales] = useState(null);
  const [devShow, setDevShowS] = useState(() => { try { if (new URLSearchParams(location.search).get('dev') === '1') localStorage.setItem('chalo_dev', '1'); if (new URLSearchParams(location.search).get('dev') === '0') localStorage.removeItem('chalo_dev'); return localStorage.getItem('chalo_dev') === '1'; } catch { return false; } });
  const setDevShow = (v) => { try { v ? localStorage.setItem('chalo_dev', '1') : localStorage.removeItem('chalo_dev'); } catch {} setDevShowS(v); };
  useEffect(() => {
    const h = document.documentElement;
    h.setAttribute('data-theme', theme); h.lang = lang === 'hi' ? 'hi-Latn' : lang; h.toggleAttribute('data-saver', dataSaver);
  }, [theme, lang, dataSaver]);
  useEffect(() => { let off = false; loadLang(lang).then(() => { if (!off) setDictTick((n) => n + 1); }).catch(() => {}); return () => { off = true; }; }, [lang]);
  useEffect(() => { if ((lang === 'te' || lang === 'kn') && !document.getElementById('nf')) { const l = document.createElement('link'); l.id = 'nf'; l.rel = 'stylesheet'; l.href = 'https://fonts.googleapis.com/css2?family=Noto+Sans+Telugu&family=Noto+Sans+Kannada&display=swap'; document.head.appendChild(l); } }, [lang]);
  const setLang = (l) => { localStorage.setItem('chalo_lang', l); setLangS(l); if (getToken()) patch('/me', { language: toServerLang(l) }).catch(() => {}); };
  const setTheme = (x) => { localStorage.setItem('chalo_theme', x); setThemeS(x); };
  const setDataSaver = (v) => { localStorage.setItem('chalo_ds', v ? '1' : '0'); setDS(v); };
  const setLoc = (p) => setLocS((o) => { const n = { ...o, ...p }; localStorage.setItem('chalo_loc2', JSON.stringify(n)); return n; });
  const showToast = useCallback((msg, err) => { setToast({ msg, err }); setTimeout(() => setToast(null), 3200); }, []);
  const refreshMe = useCallback(async () => {
    if (!getToken()) { setUser(null); return null; }
    try { const d = await get('/me'); const u = d.user || d; setUser(u); if (u.available_locales) setLocales(u.available_locales); return u; } catch (e) { if (e.status === 401) { setToken(null); setUser(null); } return null; }
  }, []);
  useEffect(() => { refreshMe().finally(() => setReady(true)); }, [refreshMe]);
  useEffect(() => { if (user?.language && !localStorage.getItem('chalo_lang')) setLangS(normLang(user.language)); }, [user?.id]);
  useEffect(() => { if (!devShow && !new URLSearchParams(location.search).has('dev')) return; get('/health').then((d) => setDevOn(!!d.dev_tools)).catch(() => setDevOn(false)); }, [devShow]);
  const loadLocales = useCallback(() => { if (locales) return; get('/locales').then((d) => setLocales(d.locales || [])).catch(() => setLocales([])); }, [locales]);
  const refreshNotifs = useCallback(async () => {
    if (!getToken()) { setNotifs({ list: [], unread: 0 }); return; }
    try { const d = await get('/notifications'); setNotifs({ list: d.notifications || [], unread: d.unread ?? (d.notifications || []).filter((n) => !n.read).length }); } catch {}
  }, []);
  useEffect(() => { refreshNotifs(); if (!user) return; const h = setInterval(() => { if (!document.hidden) refreshNotifs(); }, 20000); return () => clearInterval(h); }, [user?.id, refreshNotifs]);
  const userRef = useRef(null); userRef.current = user;
  useEffect(() => {
    const h = () => { if (!userRef.current) return; setUser(null); setLoginOpen((o) => o || { res: () => {}, expired: true }); };
    window.addEventListener('chalo:expired', h); return () => window.removeEventListener('chalo:expired', h);
  }, [lang]);
  const login = (u, token) => { setToken(token); setUser(u); };
  const logout = () => { setToken(null); setUser(null); };
  const requireLogin = useCallback(() => (getToken() ? Promise.resolve(true) : new Promise((res) => setLoginOpen({ res }))), []);
  const t = useCallback((k, vars) => tr(lang, k, vars), [lang, dictTick]);
  const openSOS = useCallback((eventId) => setSos({ eventId }), []);
  const city = CITIES[loc.city] || CITIES.blr;
  const v = useMemo(() => ({ user, setUser, ready, lang, setLang, theme, setTheme, dataSaver, setDataSaver, loc, setLoc, city, toast, showToast, loginOpen, setLoginOpen, requireLogin, login, logout, refreshMe, devOn, t, unread, setUnread, notifs, refreshNotifs, devShow, setDevShow, locales, loadLocales, sos, setSos, openSOS, patchMe: async (b) => { const d = await patch('/me', b); setUser(d.user || d); } }), [user, ready, lang, theme, dataSaver, loc, toast, loginOpen, devOn, t, unread, notifs, devShow, locales, sos]);
  return <C.Provider value={v}>{children}</C.Provider>;
}
