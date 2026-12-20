import { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { get, post, patch, setToken, getToken } from './api.js';
import { tr } from './i18n.js';
import { CITIES } from './util.js';
const C = createContext(null);
export const useApp = () => useContext(C);
const ls = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };
export function AppProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [lang, setLangS] = useState(() => localStorage.getItem('chalo_lang') || 'en');
  const [theme, setThemeS] = useState(() => localStorage.getItem('chalo_theme') || 'light');
  const [loc, setLocS] = useState(() => ls('chalo_loc2', { city: 'blr', near: false, radius: 10, lat: null, lng: null, areaName: null }));
  const [toast, setToast] = useState(null);
  const [loginOpen, setLoginOpen] = useState(null);
  const [devOn, setDevOn] = useState(false);
  const [unread, setUnread] = useState(0);
  const [notifs, setNotifs] = useState({ list: [], unread: 0 });
  const [devShow, setDevShowS] = useState(() => { try { if (new URLSearchParams(location.search).get('dev') === '1') localStorage.setItem('chalo_dev', '1'); if (new URLSearchParams(location.search).get('dev') === '0') localStorage.removeItem('chalo_dev'); return localStorage.getItem('chalo_dev') === '1'; } catch { return false; } });
  const setDevShow = (v) => { try { v ? localStorage.setItem('chalo_dev', '1') : localStorage.removeItem('chalo_dev'); } catch {} setDevShowS(v); };
  useEffect(() => { document.documentElement.setAttribute('data-theme', theme); document.documentElement.lang = lang === 'hi' ? 'hi-Latn' : 'en'; }, [theme, lang]);
  useEffect(() => { if ((lang === 'te' || lang === 'kn') && !document.getElementById('nf')) { const l = document.createElement('link'); l.id = 'nf'; l.rel = 'stylesheet'; l.href = 'https://fonts.googleapis.com/css2?family=Noto+Sans+Telugu&family=Noto+Sans+Kannada&display=swap'; document.head.appendChild(l); } }, [lang]);
  const setLang = (l) => { localStorage.setItem('chalo_lang', l); setLangS(l); };
  const setTheme = (t) => { localStorage.setItem('chalo_theme', t); setThemeS(t); };
  const setLoc = (p) => setLocS((o) => { const n = { ...o, ...p }; localStorage.setItem('chalo_loc2', JSON.stringify(n)); return n; });
  const showToast = useCallback((msg, err) => { setToast({ msg, err }); setTimeout(() => setToast(null), 3200); }, []);
  const refreshMe = useCallback(async () => {
    if (!getToken()) { setUser(null); return null; }
    try { const d = await get('/me'); const u = d.user || d; setUser(u); return u; } catch (e) { if (e.status === 401) { setToken(null); setUser(null); } return null; }
  }, []);
  useEffect(() => { refreshMe().finally(() => setReady(true)); }, [refreshMe]);
  useEffect(() => { post('/dev/clock', { advance_hours: 0 }).then(() => setDevOn(true)).catch(() => setDevOn(false)); }, []);
  const refreshNotifs = useCallback(async () => {
    if (!getToken()) { setNotifs({ list: [], unread: 0 }); return; }
    try { const d = await get('/notifications'); setNotifs({ list: d.notifications || [], unread: d.unread ?? (d.notifications || []).filter((n) => !n.read).length }); } catch {}
  }, []);
  useEffect(() => { refreshNotifs(); if (!user) return; const h = setInterval(refreshNotifs, 20000); return () => clearInterval(h); }, [user?.id, refreshNotifs]);
  const login = (u, token) => { setToken(token); setUser(u); };
  const logout = () => { setToken(null); setUser(null); };
  const requireLogin = useCallback(() => (getToken() ? Promise.resolve(true) : new Promise((res) => setLoginOpen({ res }))), []);
  const t = useCallback((k) => tr(lang, k), [lang]);
  const city = CITIES[loc.city] || CITIES.blr;
  const v = useMemo(() => ({ user, setUser, ready, lang, setLang, theme, setTheme, loc, setLoc, city, toast, showToast, loginOpen, setLoginOpen, requireLogin, login, logout, refreshMe, devOn, t, unread, setUnread, notifs, refreshNotifs, devShow, setDevShow, patchMe: async (b) => { const d = await patch('/me', b); setUser(d.user || d); } }), [user, ready, lang, theme, loc, toast, loginOpen, devOn, t, unread, notifs, devShow]);
  return <C.Provider value={v}>{children}</C.Provider>;
}
