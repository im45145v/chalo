// Seasonal accent drawn on top of the generated cover (decorative, bottom-left, never carries information).
const S = {
  monsoon: <><path d="M6 20a8 8 0 0 1 15-3 6 6 0 0 1 1 12H9a6 6 0 0 1-3-9z" fill="#CFEFEC" /><path d="M12 33l-2 5M18 33l-2 5M24 33l-2 5" stroke="#0E8F8A" strokeWidth="2.5" strokeLinecap="round" /></>,
  winter: <><circle cx="19" cy="19" r="10" fill="#FFF4E0" /><path d="M19 8v22M9 19h20M12 12l14 14M26 12L12 26" stroke="#1E7BD8" strokeWidth="2" strokeLinecap="round" /></>,
  sankranti: <><path d="M19 4l11 14-11 14-11-14z" fill="#F2548B" /><path d="M19 4v28M8 18h22" stroke="#1F1A17" strokeWidth="1.5" /><path d="M19 32q-6 3 0 6t0 4" fill="none" stroke="#1F1A17" strokeWidth="2" /></>,
  ugadi: <><path d="M6 32q4-22 26-26" fill="none" stroke="#2F9E5B" strokeWidth="3" strokeLinecap="round" /><path d="M12 24q-6-2-6-8 7 0 8 7zM20 16q-4-6 0-11 6 4 1 11zM27 11q2-6 9-6 0 7-7 8z" fill="#7A8B3A" /></>,
  diwali: <><path d="M5 24q14 14 28 0z" fill="#FFC21A" stroke="#1F1A17" strokeWidth="2" /><path d="M19 22q-6-7 0-14 6 7 0 14z" fill="#FF5A1F" /></>,
  bonalu: <><path d="M10 14h18l3 16q-12 8-24 0z" fill="#FF5A1F" stroke="#1F1A17" strokeWidth="2" /><path d="M13 14q6-8 12 0" fill="none" stroke="#2F9E5B" strokeWidth="3" strokeLinecap="round" /></>,
};
export function SeasonOverlay({ season }) {
  const g = S[season]; if (!g) return null;
  return <svg className="season" viewBox="0 0 40 44" width="34" height="38" aria-hidden="true" focusable="false">{g}</svg>;
}
