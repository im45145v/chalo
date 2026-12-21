// Round 7 (usability fixes). English + Hinglish are complete for these keys. Telugu/Kannada: short labels only,
// everything still flagged needs_native_review via NEEDS_NATIVE_REVIEW in i18n.js.
export const EN_R7 = {
  progress_in: '{sure} in · min {min}', progress_in_full: '{sure} in', progress_max: 'max {max}', progress_aria2: '{sure} confirmed, minimum {min}, {maybe} maybe', tag_full: 'Full',
  pakka_wait: 'You are in. Plan is on once {n} more confirm.', pakka_on: 'You are in. The plan is on!',
  wz_e_min: 'Minimum seats must be at least 2.', wz_e_max: 'Maximum seats cannot be lower than the minimum.',
  block_btn: 'Block', refund_tiers_short: 'Refunds:',
  rq_explore_h: 'Plan requests', rq_explore_sub: 'Ask for a plan, or +1 what others want.',
  nl_understood: 'We understood ({n})', shelf_n_plan: '{n} plan', n_plans_1: '{n} plan', free: 'Free',
  checkin_opens_at: 'Check-in opens 2 hours before the start ({when}).', checkin_opens_short: 'Opens 2h before',
  cat_trek: 'Trek', cat_craft: 'Craft', cat_food: 'Food', cat_workshop: 'Workshop', cat_games: 'Games', cat_music: 'Music', cat_sports: 'Sports',
  search_vibe_ph: 'Try: quiet, beginner, near {area}, under 500',
};
export const HI_R7 = {
  progress_in: '{sure} pakka · min {min}', progress_in_full: '{sure} pakka', progress_max: 'max {max}', tag_full: 'Full',
  pakka_wait: 'Aap in ho. Plan tab on hoga jab {n} aur pakka karenge.', pakka_on: 'Aap in ho. Plan pakka hai!',
  wz_e_min: 'Minimum seats kam se kam 2 honi chahiye.', wz_e_max: 'Maximum seats minimum se kam nahi ho sakti.',
  block_btn: 'Block', refund_tiers_short: 'Refund:',
  rq_explore_h: 'Plan requests', rq_explore_sub: 'Plan maango, ya doosron ke +1 karo.',
  nl_understood: 'Hum samjhe ({n})', shelf_n_plan: '{n} plan', n_plans_1: '{n} plan', free: 'Free',
  checkin_opens_at: 'Check-in start se 2 ghante pehle khulta hai ({when}).', checkin_opens_short: '2h pehle khulta hai',
  search_vibe_ph: 'Try karo: quiet, beginner, {area} ke paas, 500 se kam',
  // filters
  filters: 'Filters', filter_on: 'filter on', filters_on: 'filters on', clear_all: 'Sab hatao', clear_filters: 'Filters hatao', n_plans: '{n} plans', applied_filters: 'Lage hue filters',
  // pay boxes (labels only; amounts and refund rules stay plain)
  pay_now: 'Abhi pay karo', pay_venue: 'Venue pe pay karo', money_free: 'Free · kuch pay nahi karna', deposit_back: 'Refundable deposit, check-in pe wapas', nothing_online: 'Online kuch pay nahi karna',
  pay_upi: 'UPI se pay karo', deposit_back_checkin: 'Check-in pe wapas mil jaata hai.', pay_with: '{app} se pay karo', pay_only_chalo: 'Payment sirf Chalo se. Kisi ka personal UPI kabhi use mat karo.', pay_failed: 'Payment fail ho gaya. Paisa nahi kata. Dobara try karo.',
  // roster
  whos_in: 'Kaun kaun in hai', whos_going: 'Kaun aa raha hai', open_roster: 'Roster kholo', tap_roster: 'roster ke liye tap karo', no_public_roster: 'Is plan ka public roster nahi hai.',
  roster_note: 'Sirf first names. Dashed = maybe. Members ke beech DM nahi.', roster_chat_note: 'Yahan sab pakka members hain. DM nahi. Kisi ko bhi uski row se report ya block karo.',
  grp_sure: 'Pakka (minimum mein gine jaate hain)', grp_maybe: 'Maybe (abhi pay nahi kiya)', grp_waitlist: 'Waitlist', grp_pending: 'Approval chahiye',
  // tip + CTA: Pakka everywhere
  im_in: 'Pakka, main in', im_in_pay: 'Pakka · Abhi pay {amt}', explain: 'Maybe = bas interest, payment nahi. Pakka = confirmed, minimum mein count hota hai.', maybe_vs_sure: 'Maybe ya Pakka.',
  confirm_now: 'Abhi pakka karo', confirm_seat: 'Seat pakka karo', next_action_confirm_by: 'Seat pakka karo', n_sure: '{n} pakka', tab_confirmed: 'Pakka', st_confirmed: 'Pakka', sl_confirmed: 'Pakka', pakka: 'Pakka!', plan_on: 'Plan on hai',
  bring_not_sure: 'Dost ko bulane ke liye pehle apni seat pakka karo.',
  // plan requests + ask sheet
  rq_board: 'Plan requests', rq_ask: 'Plan maango', rq_ask_short: 'Maango', rq_ask_note: 'Hosts ko batao aap kya karna chahte ho. Doosre +1 kar sakte hain. Aapka naam kabhi nahi dikhta.',
  rq_what: 'Aapko kaisa plan chahiye?', rq_what_ph: 'Beginners ke liye Sunday pottery', rq_title_short: 'Thode aur words likho taaki hosts samjhein.', rq_area: 'Area', rq_any_area: '{city} mein kahin bhi',
  rq_when: 'Kab', rq_weekend: 'Weekends', rq_weekday_eve: 'Weekday shaam', rq_weekday: 'Weekdays', rq_any: 'Kabhi bhi', rq_budget: 'Budget per person (₹)', rq_budget_hint: 'Zyada se zyada kitna de sakte ho.',
  rq_note: 'Aur kuch? (optional)', rq_post: 'Request post karo', rq_sent: 'Request post ho gayi.', rq_limit: 'Is hafte aapki 3 requests open hain. Ek wapas lo ya wait karo.', rq_unavailable: 'Plan requests abhi available nahi hain.',
  rq_yours: 'Aapki', rq_upto: '₹{amt} tak', rq_wants: '{n} log yeh chahte hain', rq_want_this: 'chahte hain', rq_me_too: '+1 mujhe bhi', rq_withdraw: 'Request wapas lo', rq_withdraw_plus: 'Mera +1 wapas lo',
  rq_now_plan: 'Ab plan ban gaya: {title}', rq_open_until: '{date} tak open', rq_report: 'Is request ko report karo', rq_r_spam: 'Spam', rq_r_bad: 'Theek nahi hai', rq_r_contact: 'Contact details hain',
  rq_board_note: '{city} ke log kya karna chahte hain. Hosts yeh dekhte hain aur plans bana sakte hain.', rq_nothing_ask: 'Kuch nahi mila? Plan maango', rq_fulfil: 'Yeh plan banao', rq_get_verified: 'Verified ho jao',
  rq_verified_only: 'Sirf verified hosts requests poori kar sakte hain',
};
export const TE_R7 = {
  progress_in: '{sure} చేరారు · కనీసం {min}', progress_in_full: '{sure} చేరారు', progress_max: 'గరిష్టం {max}', tag_full: 'నిండింది',
  free: 'ఉచితం', n_plans_1: '{n} ప్లాన్', shelf_n_plan: '{n} ప్లాన్', block_btn: 'బ్లాక్ చేయి',
  cat_trek: 'ట్రెక్', cat_craft: 'క్రాఫ్ట్', cat_food: 'ఫుడ్', cat_workshop: 'వర్క్‌షాప్', cat_games: 'ఆటలు', cat_music: 'సంగీతం', cat_sports: 'క్రీడలు',
  search_vibe_ph: 'ఇలా రాయండి: ప్రశాంతంగా, మొదటివారికి, {area} దగ్గర, 500 లోపు',
};
export const KN_R7 = {
  progress_in: '{sure} ಸೇರಿದ್ದಾರೆ · ಕನಿಷ್ಠ {min}', progress_in_full: '{sure} ಸೇರಿದ್ದಾರೆ', progress_max: 'ಗರಿಷ್ಠ {max}', tag_full: 'ತುಂಬಿದೆ',
  free: 'ಉಚಿತ', n_plans_1: '{n} ಯೋಜನೆ', shelf_n_plan: '{n} ಯೋಜನೆ', block_btn: 'ಬ್ಲಾಕ್ ಮಾಡಿ',
  cat_trek: 'ಟ್ರೆಕ್', cat_craft: 'ಕ್ರಾಫ್ಟ್', cat_food: 'ಆಹಾರ', cat_workshop: 'ವರ್ಕ್‌ಶಾಪ್', cat_games: 'ಆಟಗಳು', cat_music: 'ಸಂಗೀತ', cat_sports: 'ಕ್ರೀಡೆ',
  search_vibe_ph: 'ಹೀಗೆ ಬರೆಯಿರಿ: ಶಾಂತ, ಆರಂಭಿಕರಿಗೆ, {area} ಹತ್ತಿರ, 500 ಒಳಗೆ',
};
