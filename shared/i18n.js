// Locale-aware strings for server-side notification copy. Pure ES module: usable from web/ as well.
// Placeholders use {name}. Missing keys fall back to English (per key), so a locale can be added gradually.
export const LOCALES = [
  { code: 'en', name: 'English', native_name: 'English', needs_native_review: false },
  { code: 'hi-Latn', name: 'Hinglish', native_name: 'Hinglish', needs_native_review: false },
  { code: 'te', name: 'Telugu', native_name: 'తెలుగు', needs_native_review: true },
  { code: 'kn', name: 'Kannada', native_name: 'ಕನ್ನಡ', needs_native_review: true },
];
export const DEFAULT_LOCALE = 'en';
const ALIASES = { hinglish: 'hi-Latn', hi: 'hi-Latn', 'hi-latn': 'hi-Latn', english: 'en', telugu: 'te', kannada: 'kn' };
export function normalizeLocale(l) {
  if (!l) return DEFAULT_LOCALE;
  const k = String(l);
  if (LOCALES.some((x) => x.code === k)) return k;
  return ALIASES[k.toLowerCase()] || DEFAULT_LOCALE;
}
export const isSupportedLocale = (l) => !!l && (LOCALES.some((x) => x.code === l) || !!ALIASES[String(l).toLowerCase()]);

export const STRINGS = {
  en: {
    confirm_window: { title: '{event} needs {n} more to go ahead', body: 'Decide by {time}. Confirm your seat now, or it may go to someone else.' },
    confirm_reminder: { title: '{hours}h left to confirm {event}', body: '{event} still needs {n} more. Decide by {time}.' },
    event_confirmed: { title: '{event} is going ahead', body: 'Enough people are in. Lock your seat before it fills up.' },
    event_unconfirmed: { title: '{event} slipped below its minimum', body: 'Someone dropped out, so {event} needs {n} more to stay on. Invite a friend?' },
    confirmed: { title: 'You are in!', body: 'You are confirmed for {event}, {time}.' },
    chat_open: { title: 'Squad is ready. Chat is open.', body: '{event}: the group chat is open. Say hi to your squad.' },
    event_cancelled: { title: 'This plan was cancelled. Full refund.', body: '{event} was cancelled. Any deposit you paid is refunded in full.' },
    waitlist_promoted: { title: 'A seat opened up. You are in!', body: 'A seat opened up in {event} and you are now confirmed.' },
    waitlist_claim: { title: 'A seat opened up. Confirm within 2 hours', body: 'A seat opened up in {event}. Confirm by {time} or it goes to the next person.' },
    refund: { title: 'Deposit refunded: {amount}', body: '{event}: {amount} is on its way back to your UPI account.' },
    postponed: { title: 'The plan time changed', body: '{event} moved to {time}. You can cancel for free for the next 24 hours.' },
    arrived_safe: { title: 'Reached {event}? Let your people know', body: 'Tap to tell your trusted contacts you arrived safe.' },
    reached_home: { title: 'Reached home safe?', body: 'Hope {event} was fun. Tap to let your trusted contacts know you are home.' },
  },
  'hi-Latn': {
    confirm_window: { title: 'Plan ban sakta hai: {event} ko {n} aur chahiye', body: '{time} tak decide karo. Abhi confirm karo, warna seat kisi aur ko mil sakti hai.' },
    confirm_reminder: { title: '{event}: confirm karne ko {hours} ghante bache', body: 'Plan ko abhi {n} aur chahiye. {time} tak decide karo.' },
    event_confirmed: { title: '{event} pakka ho gaya', body: 'Kaafi log aa gaye. Seat bharne se pehle lock kar lo.' },
    event_unconfirmed: { title: '{event} minimum se neeche aa gaya', body: 'Kisi ne naam wapas liya, ab {n} aur chahiye. Kisi dost ko bulao?' },
    confirmed: { title: 'Pakka! Aap in ho.', body: '{event} ke liye aap confirmed ho, {time}.' },
    chat_open: { title: 'Squad ready hai! Chat khul gayi.', body: '{event}: group chat khul gayi hai. Squad ko hi bolo.' },
    event_cancelled: { title: 'Sorry, yeh plan cancel ho gaya. Pura paisa wapas.', body: '{event} cancel ho gaya. Jo deposit diya tha, poora wapas milega.' },
    waitlist_promoted: { title: 'Seat mil gayi! Aap in ho.', body: '{event} mein seat khali hui aur ab aap confirmed ho.' },
    waitlist_claim: { title: 'Seat khali hui! 2 ghante mein confirm karo', body: '{event} mein seat khali hui. {time} tak confirm karo, warna agle ko mil jayegi.' },
    refund: { title: 'Deposit wapas: {amount}', body: '{event}: {amount} aapke UPI mein wapas aa raha hai.' },
    postponed: { title: 'Plan ka time badal gaya', body: '{event} ab {time} ko hai. Agle 24 ghante free cancel kar sakte ho.' },
    arrived_safe: { title: '{event} pahunch gaye? Apno ko bata do', body: 'Tap karke trusted contacts ko batao ki aap safe pahunch gaye.' },
    reached_home: { title: 'Ghar safe pahunch gaye?', body: 'Umeed hai {event} mast raha. Tap karke batao ki ghar pahunch gaye.' },
  },
  // STARTER translations. Machine-assisted, NOT reviewed by native speakers.
  te: {
    confirm_window: { title: '{event}: ప్లాన్ ముందుకు వెళ్లడానికి మరో {n} మంది కావాలి', body: '{time} లోపు నిర్ణయించండి. ఇప్పుడే మీ సీటు నిర్ధారించండి.' },
    confirm_reminder: { title: '{event}: నిర్ధారించడానికి {hours} గంటలు మిగిలాయి', body: 'ఇంకా {n} మంది కావాలి. {time} లోపు నిర్ణయించండి.' },
    event_confirmed: { title: '{event} ఖరారైంది', body: 'సరిపడా మంది చేరారు. సీటు నిండకముందే నిర్ధారించండి.' },
    confirmed: { title: 'మీరు చేరారు!', body: '{event} కోసం మీ సీటు నిర్ధారైంది, {time}.' },
    chat_open: { title: 'గ్రూప్ సిద్ధం. చాట్ తెరిచింది.', body: '{event}: గ్రూప్ చాట్ తెరిచింది. హాయ్ చెప్పండి.' },
    event_cancelled: { title: 'ఈ ప్లాన్ రద్దైంది. పూర్తి రీఫండ్.', body: '{event} రద్దైంది. మీరు చెల్లించిన డిపాజిట్ పూర్తిగా తిరిగి వస్తుంది.' },
    waitlist_promoted: { title: 'సీటు దొరికింది. మీరు చేరారు!', body: '{event}లో సీటు ఖాళీ అయింది, మీరు ఇప్పుడు నిర్ధారితులు.' },
    refund: { title: 'డిపాజిట్ తిరిగి వచ్చింది: {amount}', body: '{event}: {amount} మీ UPI ఖాతాకు వస్తోంది.' },
    reached_home: { title: 'ఇంటికి సురక్షితంగా చేరారా?', body: 'మీ నమ్మకమైన వారికి తెలియజేయండి.' },
  },
  kn: {
    confirm_window: { title: '{event}: ಯೋಜನೆ ಮುಂದುವರಿಯಲು ಇನ್ನೂ {n} ಜನ ಬೇಕು', body: '{time} ರೊಳಗೆ ನಿರ್ಧರಿಸಿ. ಈಗಲೇ ನಿಮ್ಮ ಸೀಟ್ ಖಚಿತಪಡಿಸಿ.' },
    confirm_reminder: { title: '{event}: ಖಚಿತಪಡಿಸಲು {hours} ಗಂಟೆ ಉಳಿದಿದೆ', body: 'ಇನ್ನೂ {n} ಜನ ಬೇಕು. {time} ರೊಳಗೆ ನಿರ್ಧರಿಸಿ.' },
    event_confirmed: { title: '{event} ಖಚಿತವಾಗಿದೆ', body: 'ಸಾಕಷ್ಟು ಜನ ಸೇರಿದ್ದಾರೆ. ಸೀಟ್ ತುಂಬುವ ಮುನ್ನ ಖಚಿತಪಡಿಸಿ.' },
    confirmed: { title: 'ನೀವು ಸೇರಿದ್ದೀರಿ!', body: '{event} ಗೆ ನಿಮ್ಮ ಸೀಟ್ ಖಚಿತವಾಗಿದೆ, {time}.' },
    chat_open: { title: 'ತಂಡ ಸಿದ್ಧ. ಚಾಟ್ ತೆರೆದಿದೆ.', body: '{event}: ಗ್ರೂಪ್ ಚಾಟ್ ತೆರೆದಿದೆ. ಹಾಯ್ ಹೇಳಿ.' },
    event_cancelled: { title: 'ಈ ಯೋಜನೆ ರದ್ದಾಗಿದೆ. ಪೂರ್ಣ ಮರುಪಾವತಿ.', body: '{event} ರದ್ದಾಗಿದೆ. ನೀವು ಕಟ್ಟಿದ ಡೆಪಾಸಿಟ್ ಪೂರ್ತಿ ಮರಳಿ ಬರುತ್ತದೆ.' },
    waitlist_promoted: { title: 'ಸೀಟ್ ಸಿಕ್ಕಿದೆ. ನೀವು ಸೇರಿದ್ದೀರಿ!', body: '{event} ನಲ್ಲಿ ಸೀಟ್ ಖಾಲಿಯಾಯಿತು, ನೀವು ಈಗ ಖಚಿತ.' },
    refund: { title: 'ಡೆಪಾಸಿಟ್ ಮರುಪಾವತಿ: {amount}', body: '{event}: {amount} ನಿಮ್ಮ UPI ಖಾತೆಗೆ ಬರುತ್ತಿದೆ.' },
    reached_home: { title: 'ಮನೆಗೆ ಸುರಕ್ಷಿತವಾಗಿ ತಲುಪಿದಿರಾ?', body: 'ನಿಮ್ಮ ನಂಬಿಕಸ್ಥರಿಗೆ ತಿಳಿಸಿ.' },
  },
};

export function fill(str, vars = {}) {
  return String(str).replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined || vars[k] === null ? '' : String(vars[k])));
}
export function hasKey(key, locale = DEFAULT_LOCALE) { return !!STRINGS[normalizeLocale(locale)]?.[key]; }
/** Translate a key; falls back to English per key. Returns null if the key is unknown everywhere. */
export function renderNotification(key, locale, vars = {}) {
  const loc = normalizeLocale(locale);
  const hit = STRINGS[loc]?.[key], base = STRINGS.en[key];
  const s = hit || base;
  if (!s) return null;
  return { title: fill(s.title, vars), body: fill(s.body, vars), locale: hit ? loc : 'en', fallback: !hit };
}
export const t = (locale, key, vars) => renderNotification(key, locale, vars);

export function coverage(locale) {
  const keys = Object.keys(STRINGS.en), loc = normalizeLocale(locale);
  const n = keys.filter((k) => STRINGS[loc]?.[k]).length;
  return Math.round((n / keys.length) * 100);
}
export function availableLocales() {
  return LOCALES.map((l) => ({ ...l, coverage: coverage(l.code) }));
}

/** Approved, human-reviewed lines for money and safety. These are NEVER machine-translated: the translate endpoint returns them from here.
 *  te / kn are flagged needs_native_review (see LOCALES); until reviewed, the English line is shown next to them. */
export const SAFETY_LINES = {
  en: {
    refund_if_not_run: 'If the plan does not reach its minimum or the host cancels: full refund, automatically.',
    deposit_back_on_checkin: 'Your deposit is refunded when you check in.',
    deposit_forfeit_on_no_show: 'The deposit is forfeited if you do not show up.',
    deposit_refund_even_no_show: 'The deposit is refunded even if you do not show up.',
    exact_location_after_sure: 'The exact meeting point is shown once your seat is confirmed.',
    women_only_notice: 'This plan is for women only.',
    no_personal_contacts: 'Keep chat and payments inside Chalo. Never share phone numbers or UPI ids.',
  },
  'hi-Latn': {
    refund_if_not_run: 'Agar plan minimum tak nahi pahunchta ya host cancel karta hai: poora refund, apne aap.',
    deposit_back_on_checkin: 'Check-in karte hi aapka deposit wapas ho jaata hai.',
    deposit_forfeit_on_no_show: 'Agar aap nahi aaye to deposit nahi milega.',
    deposit_refund_even_no_show: 'Na aane par bhi deposit wapas milega.',
    exact_location_after_sure: 'Seat confirm hone ke baad hi exact meeting point dikhega.',
    women_only_notice: 'Yeh plan sirf mahilaon ke liye hai.',
    no_personal_contacts: 'Chat aur payment Chalo ke andar hi rakhein. Phone number ya UPI id share na karein.',
  },
  te: {
    refund_if_not_run: 'ప్లాన్ కనీస సంఖ్యకు చేరకపోయినా లేదా హోస్ట్ రద్దు చేసినా: పూర్తి రీఫండ్, ఆటోమేటిక్‌గా.',
    deposit_back_on_checkin: 'మీరు చెక్-ఇన్ చేసినప్పుడు మీ డిపాజిట్ తిరిగి వస్తుంది.',
    deposit_forfeit_on_no_show: 'మీరు రాకపోతే డిపాజిట్ తిరిగి రాదు.',
    deposit_refund_even_no_show: 'మీరు రాకపోయినా డిపాజిట్ తిరిగి వస్తుంది.',
    exact_location_after_sure: 'మీ సీటు ఖరారైన తర్వాత ఖచ్చితమైన కలిసే చోటు కనిపిస్తుంది.',
    women_only_notice: 'ఈ ప్లాన్ మహిళలకు మాత్రమే.',
    no_personal_contacts: 'చాట్, చెల్లింపులు Chalo లోపలే ఉంచండి. ఫోన్ నంబర్లు, UPI ఐడీలు పంచుకోవద్దు.',
  },
  kn: {
    refund_if_not_run: 'ಯೋಜನೆ ಕನಿಷ್ಠ ಸಂಖ್ಯೆ ತಲುಪದಿದ್ದರೆ ಅಥವಾ ಹೋಸ್ಟ್ ರದ್ದುಗೊಳಿಸಿದರೆ: ಪೂರ್ಣ ಮರುಪಾವತಿ, ತಾನಾಗಿಯೇ.',
    deposit_back_on_checkin: 'ನೀವು ಚೆಕ್-ಇನ್ ಮಾಡಿದಾಗ ನಿಮ್ಮ ಡೆಪಾಸಿಟ್ ಮರಳಿ ಬರುತ್ತದೆ.',
    deposit_forfeit_on_no_show: 'ನೀವು ಬಾರದಿದ್ದರೆ ಡೆಪಾಸಿಟ್ ಮರಳಿ ಸಿಗುವುದಿಲ್ಲ.',
    deposit_refund_even_no_show: 'ನೀವು ಬಾರದಿದ್ದರೂ ಡೆಪಾಸಿಟ್ ಮರುಪಾವತಿಯಾಗುತ್ತದೆ.',
    exact_location_after_sure: 'ನಿಮ್ಮ ಸೀಟು ಖಚಿತವಾದ ಮೇಲೆ ನಿಖರವಾದ ಭೇಟಿ ಸ್ಥಳ ಕಾಣಿಸುತ್ತದೆ.',
    women_only_notice: 'ಈ ಯೋಜನೆ ಮಹಿಳೆಯರಿಗೆ ಮಾತ್ರ.',
    no_personal_contacts: 'ಚಾಟ್ ಮತ್ತು ಪಾವತಿಗಳನ್ನು Chalo ಒಳಗೇ ಇಡಿ. ಫೋನ್ ಸಂಖ್ಯೆ ಅಥವಾ UPI ಐಡಿ ಹಂಚಿಕೊಳ್ಳಬೇಡಿ.',
  },
};
export const safetyLines = (locale) => ({ ...SAFETY_LINES.en, ...(SAFETY_LINES[normalizeLocale(locale)] || {}) });
