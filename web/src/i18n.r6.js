// Round 5 security + final polish strings (English; Telugu/Kannada fall back to English until reviewed).
export const EN_R6 = {
  // familiar faces
  fam_known_bucket: 'You may know {b} people here', fam_first_bucket: 'Some first-timers too', fam_few: 'a few', fam_several: 'several',
  fp_h: 'Follow settings', fp_follow_first: 'Follow this host first to change these.',
  // errors
  err_too_large: 'That is too long. Please shorten the text and try again.', err_too_long_field: 'This is too long. Please keep it under {max} characters.',
  err_bad_image: 'We could not read that photo. Please pick a different JPEG, PNG or WebP image.',
  err_img_big: 'That photo is {mb} MB. Please pick one under {max} MB.',
  err_img_type: 'Only JPEG, PNG or WebP photos work. HEIC and other formats are not supported yet.',
  err_img_not_image: 'That file is not a photo.',
  err_prefs: 'We could not save that setting. Please refresh and try again.',
  err_host_unverified: 'Only verified hosts can fulfil requests.',
  err_req_locked: 'The title, category, city and communities are locked until you publish this plan, because people asked for exactly this.',
  err_run_again_exists: 'You already made a repeat of this plan. Find it in your drafts or upcoming plans.',
  err_draft_limit: 'You have 20 unpublished plans in this series. Publish or delete a few first.',
  err_crew_invite_limit: 'This crew can suggest up to 2 plans a week. Try again next week.',
  err_thanks_limit: 'You have sent a lot of thank-yous today. Try again tomorrow.',
  err_not_hidden: 'This photo is not hidden, so there is nothing to appeal.',
  err_dup_report: 'You already reported this in the last 24 hours. Our team is looking at it.',
  err_not_in_room: 'Only people in this chat can report it.',
  err_invite_expired: 'This invite has expired.',
  err_blocked: 'That did not work. You may not be able to do this with this person.',
  sa_limit_r6: 'You can send one same-again message per day. Try again tomorrow.',
  // char counters
  chars_left: '{n} characters left', chars_over: '{n} too many', chars_of: '{n}/{max}',
  sp_too_long: 'That is too long. Smart paste reads up to {max} characters. Paste the key lines only.',
  // album
  album_hidden_h: 'Hidden after reports', album_hidden_note: 'Your photo was hidden after reports from other people. Only you can see this notice. If you think it was a mistake, ask us to take another look.',
  album_appeal: 'Ask for a review', album_appealed: 'Review requested. We will take another look.', album_appeal_done: 'Review requested.',
  album_bad_type: 'Only JPEG, PNG or WebP photos can be added.',
  album_formats: 'JPEG, PNG or WebP, up to {mb} MB. Hidden photos still count toward your 3.',
  album_hidden_aria: 'Photo hidden after reports',
  // inviter / friend landing
  inv_expired: 'This invite link has expired. You can still join the plan normally.',
  // requests
  rq_verified_only: 'Only verified hosts can fulfil requests',
  rq_get_verified: 'Get verified',
  rq_gv_h: 'How to get verified',
  rq_gv_1: 'Verified hosts have a confirmed phone number and a clean track record on Chalo, so people can trust the plan.',
  rq_gv_2: 'Host a plan or two, keep your word, and ask the Chalo team to verify you. Verified hosts (tier T1 and above) can fulfil requests.',
  rq_gv_3: 'Until then, you can still publish your own plans and ask people to follow you.',
  rq_gv_cta: 'Back to Host mode',
  rq_in_progress: 'A host has taken this on. It will show up as a plan once they publish it.',
  rq_reopen_note: 'Publish within 7 days or the request reopens for other hosts.',
  rq_draft_prefill: 'Made from a request. The title, category, city and communities are locked until you publish.',
  rq_locked: 'Locked until published',
  // series
  series_reconfirm_h: 'Still coming?',
  series_reconfirm_cta: 'Lock my seat',
  // priority banner
  prio_note2: 'The host opened this plan to last time\'s crowd first. It opens to everyone on {when}.',
  // translation
  tr_label_demo: 'Demo translation: a placeholder translator labels the text, it is not a real translation.',
  tr_demo_tag: '[demo translation]', tr_demo_visible: 'This is a demo translation, not a real one.',
  // reports
  report_room: 'Report this chat', report_room_note: 'Tell us what is wrong with this group chat. Only our team sees this.',
  // profile
  accept_thanks: 'Allow thank-yous', accept_thanks_note: 'Let people who joined your plans send you private thank-you stickers. Turn off to stop receiving them.',
  thx_prefs_h: 'Thank-yous',
  // admin
  ad_crews: 'Crews', ad_album: 'Album reports', ad_requests: 'Plan requests', ad_none: 'Nothing to review.',
};
