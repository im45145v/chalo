# API requests from web
- Nice-to-have: GET /api/events/:slug/share is not used yet; page <title>/OG meta are set client-side only (SPA), so link unfurlers will not see them. Server should inject OG tags on /e/:slug (it has shareView).
- Host roster does not include each member's qr_token; host check-in is manual tick or typed code.
- PATCH /me language only allows en|hinglish; Telugu/Kannada (beta) are stored locally only.
- notify "within X km" is stored as notify_radius_km (null = off); no separate boolean needed.
- Round 2: frontend reads `rating_open` (event or myRegistration), `can_post` (room), `extensions_used`, `deposit_refunded_paise` (checkin response), `waitlist_position`, `claim_expires_at`. If `rating_open` is absent it falls back to completed+attended.
- Dev tools are now opt-in (DEV_TOOLS=1); the DEV tab shows only with ?dev=1 (or 5 taps on version text in Profile) and only if /dev/clock responds.

## Round 3 frontend requests
1. Compression: server serves JS/CSS/JSON uncompressed (index js 290KB raw). Add `compression` (gzip/brotli) for static and /api. On Slow 3G this is the dominant cold-load cost (about 4.7s of 7s).
2. Permissions-Policy is `camera=()`; QR check-in via getUserMedia needs `camera=(self)`. Typed-code fallback works meanwhile.
3. Roster/members lack a last initial; frontend disambiguates duplicates with A/B letters. Please expose `last_initial`.
4. No per-notification mark-read endpoint; arrived-safe/reached-home prompts are dismissed locally only.
5. Notification titles/bodies are Hinglish ("Host ne approve kiya!") even for English users; please localise by user `lang`.
6. `missing_for_publish` returns raw field keys; frontend maps known keys, human-readable labels would be better.
7. Host event `status` is a raw enum ("published"); a display label would help.

## Round 4 frontend requests / findings
1. Chat system message in the room welcome is Hinglish for everyone ("Squad ready hai! Chat khul gayi." in server/lifecycle.js sysMsg). The web client maps it to English for non-Hinglish users as a stop-gap; please localise server-side (or send a `code` the client can translate).
2. Gender verification has no user-facing request endpoint (only admin POST /admin/users/:id/verify-gender). Profile shows a mock "Request verification" button that is stored locally only. Suggested: POST /me/gender-verification-request -> admin queue.
3. `cancel_reason` is a raw code (e.g. `min_not_met`, `host_cancel`); client maps known codes. A `cancel_reason_label` would be better.
4. POST /host/events with `cover_photo_index: 0` and no photos now returns 400 "cover_photo_index needs photos"; client now sends null when there are no photos.
5. Telugu/Kannada: first ~246 strings are in web/src/i18n.te.js / i18n.kn.js (needs_native_review). PATCH /me language still only accepts en|hinglish.
6. Registration after host-skipped check-in is just `refunded`; client infers the "host did not run check-in" message (completed + refunded + rule!=refund + not checked in). A `refund_reason` on regView would make this exact.

## Round 5 frontend notes
- NL search chip removal: no way to drop one nl-derived filter; client freezes applied_filters into explicit params. A `nl_drop=key` param would be cleaner.
- GET /events/:id/translate response shape not documented; client reads description/title (or translated.*).
- Report target types 'room' (crew chat) and 'album_photo' are assumed by the client; please confirm accepted.
- Crew chat room: client detects `room.kind==='crew'`.

## QA round 5 (frontend QA)
1. Report target types: POST /reports only accepts message|user|event. The client used 'room' (crew chat) and 'album_photo'. Album photos now use POST /album/photos/:id/report (exists). Crew chat has no room-level report: client hides it and relies on per-message/per-member report. Repro: POST /reports {target_type:'room',target_id:<crew room id>,reason:'x'} -> 400 "target_type message|user|event". Suggest adding 'room' (or 'crew').
2. Smart paste title: POST /host/events/import-text with a single-paragraph WhatsApp text returns draft.title = first ~120 chars of the whole text (includes price, phone placeholder). Title field is 90 max. Client now keeps the first sentence (<=70 chars). Better: server should extract a short title.
3. Series events: GET /host/events and GET /events cards expose `series:{id,index,count}` (1-based index) but not series_id/series_index. Client now reads series.id/series.index (the older fields never existed, so "Hold my spot" never appeared).
4. GET /me/holds returns {holds:[{series,holding,remaining,held_sessions[]}]}; client matches on holds[].series.id.
5. Translate: GET /events/:id/translate returns {fields:{title,description,...}, itinerary[], safety_lines[], demo_translation}. Mock provider echoes English, so the UI shows the original text (labelled as demo). Client does not render safety_lines (it keeps the app's own templated refund/safety copy).
6. Priority window: event detail exposes priority_until, but there is no flag telling the viewer whether they are in the priority crowd, so an eligible attendee also sees "priority window for last time's crowd" banner. Suggest `in_priority:true|false`.
7. Admin UI has no surface for /admin/crews, /admin/album-reports, /admin/requests (endpoints exist); not built.
8. Dev servers: nothing server-side; note the demo seed uses random slug suffixes per boot.

## Round 5 security follow-ups (frontend asks)
- Expose current follow prefs (`broadcasts`, `first_look`) on GET /hosts/:handle when following, so the toggles do not need a client cache.
- Expose `source_request_id` (or `request_locked`) on host draft detail so the wizard can lock fields without local state.
- Expose host `tier`/`verified` on GET /me (or GET /host/profile) so the demand board knows before a fulfil attempt.
