# Round 5 frontend status (QA round 5, final)
Legend: V = driven end-to-end in a real browser against a live instance (390x844 and 360x640 at 2x, screenshots looked at). B = backend gap (see API_REQUESTS.md "QA round 5").
1 Pakka moment (stamp, confetti, ticket) V (also confirm+pay -> pakka modal -> chat regression walk)
2 Invite card, N more needed, Bring-one V; friend-landing banner V (logged-out and logged-in; bad token shows no banner and still joins)
3 Requests board/ask/+1/report V; host Demand + Fulfil V
4 Series: wizard option V (Weekly x4 created as drafts), per-occurrence Confirm/Skip banner V (clock advanced, sweeper nudge), Hold my spot / release V (needed fix), Run again with same crowd V (PRIORITY_WINDOW friendly error V), templates save/list/create V
5 Crews invite/list/chat V (masking works); propose-plan, leave C; room-level report removed (B: no 'room' report type)
6 Follow prefs C, Same again broadcast V (409 BROADCAST_LIMIT toast V), early-look badge V, follower-only early access V (non-follower and anonymous get a friendly "not available" card, not a crash), followers summary V
7 Familiar faces line V, hide_familiar toggle V (line disappears)
8 Communities list/page/join V, Explore community picker V, 404 state V
9 Shelves V, host nudges V
10 After work / time-of-day chips V
11 Reliability: "New host" chip V; host-only attendee hint V on approval-required events (host sees New tags; attendee page contains no reliability words)
12 Smart paste V (title clamped client-side, see API_REQUESTS)
13 Catch me up V (event chats only; hidden in crew chat by design)
14 Lint nudges V (OFF_APP_CONTACT shown in review step, non-blocking); admin flagged events V (DATING_TONE event flagged, listed, View/Dismiss)
15 Search by vibe + removable chips V
16 Thanks V; memories V; album upload V (PNG uploaded, "Photo added"); album photo report now uses POST /album/photos/:id/report
17 Translate toggle V (reads fields.description/title; mock echoes English and says so; refund/safety stay templated)
18 Women-hosted chip + filter V
Telugu + Kannada: all 273 Round 5 strings added (i18n.te.r5.js / i18n.kn.r5.js), placeholders checked, needs_native_review, Beta kept; Hinglish only for emotion strings (17, unchanged).
Errors: PRIORITY_WINDOW 403 -> "opens to everyone on <time>" (+ banner on the event page), 404 early access -> friendly card, 429 -> generic "too many requests" (REQUEST_LIMIT/OTP keep server text), CONTACT_MASKED on plan save -> toast.
Accessibility: axe-core serious/critical = 0 on all new screens and sheets at 390 and 360 (fixed: chat header label mismatch, admin back link name).
360x640: no horizontal overflow on any new screen; community picker rows re-laid out (was cramped).
Perf (slow 3G 500kbps/400ms RTT, 4x CPU, cold, cache off): first card at about 4.2 s, 160 KB transferred; warm repeat 0.5 s. Bundle: index JS 314.7 KB raw / 104.7 KB gzip, CSS 28.9 KB, dist total about 620 KB; Telugu/Kannada load lazily.
Regression walk V: browse -> OTP login (resumes Maybe) -> threshold reached -> confirm + pay (mock UPI) -> Pakka -> chat (number masked); host create -> publish -> approve -> confirm -> check-in.


## Round 5 security + final polish (frontend adaptation)
V = driven in a real browser against own instance (390x844 and 360x640 at 2x, screenshots looked at, axe-core serious/critical = 0 on every touched screen).
1 Familiar faces: uses familiar_bucket ('a few'/'several') + first_timers_count >= 3; line hidden when null V (API mocked, real data needs attended history)
2 Invites: friend landing works with only ?inv= V (logged out); INVITE_EXPIRED copy; no t= token read/shown for non-staff (share url comes from /card) V
3 PATCH /me sends only the changed pref key V; 400 -> friendly toast V; accept_thanks toggle in Profile V
4 Album: my_hidden tiles, "Hidden after reports" + appeal button, "Review requested" state V (API mocked)
5 Uploads: client checks (type, 25 MB raw, 3 MB after resize), 415/413 friendly copy V
6 413: smart paste counter (6000), wizard description counter (4000) + inline error and jump to step 1, lint fields truncated to 5000 V
7 Requests: unverified host banner + "Get verified" explainer sheet V; fulfil -> draft prefilled, title/category locked notice + "Publish within 7 days or the request reopens" V; fulfilled-not-visible card shows "A host has taken this on"
8 Caps: BROADCAST_LIMIT/RUN_AGAIN_EXISTS/DRAFT_LIMIT/CREW_INVITE_LIMIT/THANKS_LIMIT/NOT_HIDDEN/DUPLICATE_REPORT mapped in api.js to friendly copy (not individually driven)
9 Polish: in_priority banner (non-eligible only), series_id, report type 'room' for crew chat V (report sent), concise smart-paste title V, "[demo translation]" tag shown with translations
10 Admin: collapsible Crews (dissolve), Album reports (hide/restore), Plan requests (reported/open/hidden, hide/restore) V (lists load; actions not clicked)
Old C items now V: crew propose-plan (201) and leave (200), follow-prefs toggles persist across reload, request->draft prefill, series_reconfirm shows "Lock my seat" with deadline.
Regression V: attendee Maybe -> I'm in -> Pakka; host wizard -> review -> publish -> event page; smart paste -> fields.
Blocked / notes: Telugu/Kannada new strings fall back to English (i18n.r6.js); follow prefs are cached client-side (no GET for current values); host tier is read from /host/events cards (not on /me); locked-field state of a request draft is tracked in localStorage (event JSON does not expose source_request_id).
