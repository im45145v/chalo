const D = {
  explore: ['Explore', 'Explore'], plans: ['Plans', 'Plans'], inbox: ['Inbox', 'Inbox'], profile: ['Profile', 'Profile'],
  maybe: ["I'm interested (maybe)", 'Dekhna hai (maybe)'], sure: ["I'm sure", 'Pakka, main aa raha/rahi'],
  confirmpay: ['Confirm & pay', 'Confirm karo & pay'], waitlist: ['Join waitlist', 'Waitlist mein aao'],
  request: ['Request to join', 'Join request bhejo'], cancel: ['Cancel my spot', 'Meri seat cancel karo'],
  today: ['Aaj', 'Aaj'], tomorrow: ['Kal', 'Kal'], weekend: ['Weekend', 'Weekend'], next: ['Next week', 'Agle hafte'],
  empty: ['Yahan abhi kuch nahi… Host banoge?', 'Yahan abhi kuch nahi… Host banoge?'],
  safety: ['Group activities only. No dating, no DMs from strangers.', 'Sirf group activities. No dating, strangers ke DMs nahi.'],
  explain: ["Maybe = just interested, no payment. Sure = you're in; counts toward the minimum.", 'Maybe = bas interest, payment nahi. Sure = aap pakka in ho; minimum mein gina jaata hai.'],
  nearme: ['Near me', 'Mere paas'], anywhere: ['Anywhere in city', 'Poore shehar mein'],
  language: ['Language', 'Bhasha'], dark: ['Dark mode', 'Dark mode'],
};
export const tr = (lang, k) => (D[k] ? D[k][lang === 'hi' ? 1 : 0] : k);
