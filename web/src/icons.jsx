const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' };
const S = ({ children, size = 24, ...r }) => <svg width={size} height={size} viewBox="0 0 24 24" {...P} aria-hidden="true" {...r}>{children}</svg>;
export const I = {
  compass: (p) => <S {...p}><circle cx="12" cy="12" r="9" /><path d="M15.5 8.5 13.5 13.5 8.5 15.5 10.5 10.5z" /></S>,
  ticket: (p) => <S {...p}><path d="M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4z" /><path d="M14 7v10" strokeDasharray="2 3" /></S>,
  chat: (p) => <S {...p}><path d="M4 5h16v11H9l-5 4z" /><path d="M8 9.5h8M8 12.5h5" /></S>,
  user: (p) => <S {...p}><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4 4-6 8-6s7 2 8 6" /></S>,
  back: (p) => <S {...p}><path d="M15 5l-7 7 7 7" /></S>,
  pin: (p) => <S {...p}><path d="M12 21s7-6.2 7-11a7 7 0 0 0-14 0c0 4.8 7 11 7 11z" /><circle cx="12" cy="10" r="2.5" /></S>,
  clock: (p) => <S {...p}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></S>,
  tick: (p) => <S {...p}><path d="M5 12l5 5 9-10" /></S>,
  shield: (p) => <S {...p}><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" /><path d="M8.5 12l2.5 2.5 4.5-5" /></S>,
  share: (p) => <S {...p}><circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="6" r="2.5" /><circle cx="18" cy="18" r="2.5" /><path d="M8.2 11 15.8 7M8.2 13l7.6 4" /></S>,
  plus: (p) => <S {...p}><path d="M12 5v14M5 12h14" /></S>,
  send: (p) => <S {...p}><path d="M4 12 20 4l-4 16-4-6z" /><path d="M12 14l8-10" /></S>,
  more: (p) => <S {...p}><circle cx="5" cy="12" r="1.3" /><circle cx="12" cy="12" r="1.3" /><circle cx="19" cy="12" r="1.3" /></S>,
  people: (p) => <S {...p}><circle cx="9" cy="8" r="3.2" /><circle cx="17" cy="9" r="2.5" /><path d="M3 20c.7-3.5 3-5 6-5s5.3 1.5 6 5M16 14.5c2.5 0 4.2 1.4 5 4.5" /></S>,
  swipe: (p) => <S {...p}><rect x="5" y="3" width="14" height="18" rx="3" /><path d="M9 12h6M13 9l3 3-3 3" /></S>,
  list: (p) => <S {...p}><path d="M8 6h12M8 12h12M8 18h12" /><circle cx="4" cy="6" r="1" /><circle cx="4" cy="12" r="1" /><circle cx="4" cy="18" r="1" /></S>,
  x: (p) => <S {...p}><path d="M6 6l12 12M18 6 6 18" /></S>,
  caret: (p) => <S {...p}><path d="M7 10l5 5 5-5" /></S>,
  flag: (p) => <S {...p}><path d="M5 21V4M5 5h12l-2 4 2 4H5" /></S>,
  bell: (p) => <S {...p}><path d="M6 17V11a6 6 0 0 1 12 0v6l2 2H4z" /><path d="M10 21h4" /></S>,
  bookmark: (p) => <S {...p}><path d="M6 3h12v18l-6-4.5L6 21z" /></S>,
  arrow: (p) => <S {...p}><path d="M5 12h14M13 6l6 6-6 6" /></S>,
  qr: (p) => <S {...p}><rect x="4" y="4" width="6" height="6" /><rect x="14" y="4" width="6" height="6" /><rect x="4" y="14" width="6" height="6" /><path d="M14 14h2v2h-2zM18 14h2v6h-4M14 18v2" /></S>,
  camera: (p) => <S {...p}><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></S>,
  download: (p) => <S {...p}><path d="M12 4v11M7 11l5 5 5-5M5 20h14" /></S>,
  phone: (p) => <S {...p}><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A15 15 0 0 1 3 6a2 2 0 0 1 2-2z" /></S>,
  up: (p) => <S {...p}><path d="M6 15l6-6 6 6" /></S>,
  down: (p) => <S {...p}><path d="M6 9l6 6 6-6" /></S>,
  trash: (p) => <S {...p}><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></S>,
  image: (p) => <S {...p}><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="9" cy="10" r="1.8" /><path d="M4 18l5-5 4 4 3-3 4 4" /></S>,
  edit: (p) => <S {...p}><path d="M4 20l1-4L16 5l3 3L8 19z" /></S>,
  nav: (p) => <S {...p}><path d="M12 3 19 20 12 16 5 20z" /></S>,
};
export const CatIcon = ({ cat, size = 16 }) => {
  const p = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
  switch (cat) {
    case 'trek': return <svg {...p}><path d="M2 20 9 7l4 7 3-4 6 10z" /></svg>;
    case 'craft': return <svg {...p}><path d="M8 3h8l-1 5c3 1 4 4 4 7 0 3-3 6-7 6s-7-3-7-6c0-3 1-6 4-7z" /></svg>;
    case 'food': return <svg {...p}><path d="M4 11h16a8 8 0 0 1-16 0zM9 7c0-2 2-2 2-4M14 7c0-2 2-2 2-4" /></svg>;
    case 'workshop': return <svg {...p}><path d="M14 4l6 6-3 3-6-6zM12 9 4 17l3 3 8-8" /></svg>;
    case 'games': return <svg {...p}><rect x="4" y="4" width="16" height="16" rx="4" /><circle cx="9" cy="9" r="1" /><circle cx="15" cy="15" r="1" /><circle cx="15" cy="9" r="1" /><circle cx="9" cy="15" r="1" /></svg>;
    case 'music': return <svg {...p}><path d="M9 18V6l10-2v12" /><circle cx="6.5" cy="18" r="2.5" /><circle cx="16.5" cy="16" r="2.5" /></svg>;
    case 'sports': return <svg {...p}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" /></svg>;
    default: return <svg {...p}><circle cx="12" cy="12" r="8" /></svg>;
  }
};
