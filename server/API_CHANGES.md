# API changes / additions beyond SPEC.md (frontend: read this)

Errors are always `{error:{code,message}}`. Auth = `Authorization: Bearer <token>`. Money = paise. Times = UTC ISO.
Base: `http://localhost:3001/api` (PORT env). Dev OTP is `123456`.

## Auth
- `POST /auth/otp {phone}` -> `{sent:true, is_new_user, dev_otp?}` (dev_otp only when DEV_TOOLS on). 5 sends / 10 min / phone -> 429 `OTP_RATE_LIMITED`.
- `POST /auth/verify {phone, otp, name?, gender?, dob?, adult_confirmed?, city_id?}`:
  - existing user -> `{token, user}`
  - **new user without `name`** -> 200 `{new_user:true, needs_profile:true, token:null}`. Re-call with name + gender + (`dob` 18+ or `adult_confirmed:true`).
  - 5 wrong OTPs -> 429 `OTP_LOCKED`. Under-18 -> 403 `UNDERAGE`.
- `POST /auth/logout`.
- `GET /me` returns the user flat AND under `user` (both work). Fields: `phone_masked` (never full phone), `is_host`, `is_admin`, `city_id`, `home_set`, `notify_radius_km`, `prefs`.
- `PATCH /me {name,gender,dob,bio,language:'en'|'hinglish',city_id,prefs:{},home_lat,home_lng,notify_radius_km}`. `home_lat/lng` are rounded to 2 decimals (~1 km) and never returned/exposed; send `home_lat:null` to clear. `notify_radius_km` 1-100 or null.
- `GET /notifications` -> `{notifications:[{id,type,title,body,event_id,data,read,created_at}], unread}`; `POST /notifications/read`. Use for Inbox system notices. Types: confirm_window, confirmed, chat_open, refund, event_cancelled, postponed, waitlist_promoted, waitlist_claim, claim_expired, approval_request, approved, rejected, announcement, deadline_extended, run_anyway, payment_failed, no_show, rate_prompt, removed.

## Cities + radius discovery (ADDENDUM 1)
- `GET /cities` -> `{cities:[{id:'blr'|'hyd', name, lat, lng, areas:[{name,lat,lng}]}]}`.
- `GET /events` returns `{events:[card], count}` (NOT a bare array). Params: `when, city (id or name), area, category, maxPrice (RUPEES), vibe, q, lat, lng, radius_km (omit/'any' = anywhere), sort=soonest|distance`. `lat`+`lng` required if any of lat/lng/radius_km/sort=distance is given (400 otherwise). With lat/lng every card has `distance_km` (1 dp). Events carry `city_id, lat, lng` (coarse venue location; exact `meeting_point` still members-only).
- Card shape: `id, slug, title, category, kind, cover{emoji,gradient[2],category}, city_id, area, venue_name, lat, lng, starts_at, ends_at, price_paise, deposit{mode,amount,cap,due_paise}, status, vibe_tags, join_mode, gender_rule, difficulty, first_timer_buddy, progress{sure,maybe,waitlist,pending_approval,min,max,needed,spots_left,interested_total,confirm_window_open,decision_deadline,deadline_locked}, host{id,handle,display_name,verified,tier}, demo, my_state, distance_km?`.

## Events
- `GET /events/:idOrSlug` returns flat event AND `{event}`. Extra fields: `roster[{id,first_name,avatar,verified,gender,state:'sure'|'maybe',seats}]`, `gender_split{female,male,other}`, `host_summary`, `myRegistration` (incl. `qr_token` for sure members, `cancel_preview{refund_pct,refund_paise,forfeit_paise}`, `waitlist_position`, `claim_expires_at`, `deposit_due_paise`), `room_id` (members/host only), `meeting_point` + `maps_link` ONLY for sure/attended members and host staff, `meeting_point_locked`, `approx_location`, `refund_summary[]` (human lines), `deposit`, `sessions[]` (multi-day), `max_pct_men`, `icebreakers`, `first_timer_buddy`, `is_host`. Unlisted events 404 unless `?t=<share_token>` (or you are staff/registered).
- `GET /events/:slug/share` -> `{slug, og:{title,description,image_descriptor,type}, price_paise, deposit_due_paise, path, url, whatsapp_text}` for link previews / WhatsApp share.
- `POST /events/:id/interest {state:'maybe'|'sure', seats?(1-4), answers?, buddy_opt_in?}` -> `{registration, event_status, paymentOrder?, waitlisted?, progress}`. `sure` on a deposit event leaves the registration as `maybe` until payment succeeds. Approval events return `pending_approval` (host approves -> becomes `maybe`; user then taps Confirm).
- Error codes of interest: `WOMEN_ONLY, HOST_CANNOT_JOIN, AGE_RESTRICTED, EVENT_NOT_OPEN, EVENT_STARTED, AWAITING_APPROVAL, GENDER_RATIO_FULL, CANNOT_REJOIN, ILLEGAL_*_TRANSITION`.
- `POST /events/:id/confirm` -> same shape; `waitlisted:true` when full or when waitlisted without a claim.
- `POST /payments/:orderId/mock-pay {outcome}` -> `{outcome:'confirmed'|'waitlisted'|'refunded'|'fail'|'duplicate'|'ignored', payment, registration, event_status, room_id}`. If the event filled before payment completed, the deposit is auto-refunded and user is waitlisted.
- `POST /webhooks/mock {idempotency_key, order_id, outcome}` provider-style webhook (idempotent).
- `POST /events/:id/cancel` -> `{registration, refunded_paise, forfeited_paise, refund_pct, message}`.
- `GET /me/plans?tab=` items: `{registration, event(card), banner:{type:'need_more',needed,by}|null, room_id, can_rate}`.
- `POST /events/:id/rate {rating 1-5, text?}` attended only, event completed. `GET /events/:id/would-meet-again` -> `{matches, my_picks, attendees}`; `POST` same path `{user_ids}` -> `{matches}` (mutual only).

## Chat additions
- `GET /rooms/:id` -> `{room,...flat}`: `members[{id,first_name,avatar,verified,gender,role}]`, `pinned`, `meeting_card`, `can_post`, `mode`, `banner`, `archived`, `icebreakers`.
- `GET /rooms/:id/messages?after=<seq>&limit=` -> `{messages[{id,seq,type:'text'|'system'|'announcement'|'poll',body,masked,user{...,role},poll?}], last_seq, room{mode,archived,pinned_message_id,banner}}`. Phone numbers / UPI ids / emails in `body` are replaced with `[number hidden]` / `[UPI/email hidden]` (`masked:true`).
- `POST /rooms/:id/messages {body, client_msg_id, type?:'text'|'announcement'(host)}` (idempotent on client_msg_id).
- `PATCH /rooms/:id {mode:'open'|'announcement_only'}` (host), `POST /rooms/:id/leave`, `POST /rooms/:id/pin/:msgId` toggles pin.
- Removing a member refunds them fully, frees the seat and promotes the waitlist.

## Host
- `POST /host/profile {handle, display_name, bio?, city_id?}` creates/updates; `GET /hosts/:handle` -> `{host, upcoming[], past_events_count, reviews[], following}`.
- `POST|DELETE /hosts/:handle/follow` -> `{following, followers}`; `GET /me/following`.
- `POST /host/events` body accepts flat or nested `deposit:{mode:'none'|'fixed'|'percent', amount, cap}` (fixed: paise; percent: 1-100 with `cap` paise). Also `city_id, lat, lng, max_pct_men (10-100), first_timer_buddy, icebreakers[<=5], cohost_phones[]`. Returns `{event, warnings[]}`; warning `MIN_SEATS_LOW` when min_seats < 4 (not blocking).
- `PATCH /host/events/:id` (owner). After publish these are locked (409 FIELD_LOCKED): price, min_seats, deposit*, join_mode, times, gender_rule, refund_tiers, no_show_rule, visibility, max_pct_men. max_seats can only grow. Use `postpone` for time changes.
- `POST /host/events/:id/publish|cancel|postpone{starts_at,ends_at?}|clone{starts_at?}|complete|cohosts{phone}`.
- `GET /host/events/:id/roster` -> `{progress, sure[], maybe[], waitlist[], pending_approval[], others[]}` (first names only, never phones).
- `POST /host/events/:id/announce {body, pin?}` posts to chat if the room exists (auto-pinned), otherwise sends notifications.
- `GET /host/metrics` -> `{events_completed, events_cancelled, attended_total, fill_rate, show_up_rate, repeat_attendee_rate, unique_attendees, followers, avg_rating}`; counts attended only; ratios are null until data exists.

## Admin
- `GET /admin/reports?status=open`, `POST /admin/reports/:id/resolve {action:'dismiss'|'warn'|'cancel_event', note?}`, `GET /admin/hosts`, `POST /admin/hosts/:id/verify {verified?, tier?}`.

## Dev (DEV_TOOLS=1, default on unless NODE_ENV=production)
`GET /dev/clock`, `POST /dev/clock {advance_hours}` (also runs the sweeper), `POST /dev/sweep`, `POST /dev/event/:id/{add-confirms{n}|run-deadline|complete}`, `POST /dev/reset`, `GET /dev/demo-accounts` (demo phones/roles), `POST /dev/login-as {phone}` -> `{token,user}` (no OTP).
Demo logins: admin 9000000001; hosts 9000000011-16 (Bangalore), 9000000021-23 (Hyderabad); users 9000001001-9000001040 (BLR), 9000002001-9000002015 (HYD). OTP 123456.

## Behaviour notes
- Online money is only the caution deposit (per seat). Ticket price is shown and paid at the venue/host (prototype). Deposit refunded on check-in; forfeited to host on no-show if `no_show_rule=forfeit`.
- Gender ratio cap `max_pct_men`: male `sure` seats <= floor(max_seats * pct/100); beyond that `GENDER_RATIO_FULL` (maybe is still allowed).
- Sweeper runs every 30s + on every clock advance. Waitlist: no-deposit events auto-promote; deposit events give a 2h `claim_expires_at`.

---------------------------------------------------------------------------------------------------
# Round 2 (backend security / privacy / money fixes) — frontend: read this
All errors still `{error:{code,message}}`. New/changed contracts:

## Identity / security
- **Gender is locked once set.** `PATCH /me {gender}` -> 409 `GENDER_LOCKED` if gender is already set to a different value (same value = no-op, null -> value is allowed). Support/admin: `PATCH /admin/users/:id {gender}`. Women-only is re-checked at confirm time too (`WOMEN_ONLY` 403 from `POST /events/:id/confirm`, `/interest`, and host approve).
- **`GET /events/:id/would-meet-again`** -> 403 `NOT_ATTENDED` unless the caller has an `attended` registration for that event. `attendees` lists only people who also attended. (POST unchanged: attended + event completed.)
- **`POST /webhooks/mock`** now needs header `X-Mock-Secret: <secret>` (env `MOCK_WEBHOOK_SECRET`, else random at boot) -> else 401 `BAD_WEBHOOK_SECRET`. The browser never calls this; the UI uses `POST /payments/:orderId/mock-pay` (owner only) which is unchanged. Dev: `GET /dev/webhook-secret`.
- **Dev tools**: `/dev/*` exists ONLY when DEV_TOOLS=1 and NODE_ENV != production and HOST (if set) is local (`localhost`, `127.0.0.1`, `::1`, `0.0.0.0`). `GET /health` -> `dev_tools:boolean` — hide the Dev panel when false. `npm start` / `npm run dev` set DEV_TOOLS=1 for local runs. `dev_otp` in `/auth/otp` follows the same flag.
- **Chat-removed members cannot rejoin**: host removal marks the registration `rejected` (so `interest` -> 409 `CANNOT_REJOIN`). Host can undo with `POST /host/events/:id/readmit {user_id}` -> `{registration}` (state -> `cancelled`, user may join again, gets an `approved`-type notice). Also works for approval-rejected users.
- **Masking** (`shared/mask.js`, also usable from web): phone numbers (digits, spelled english/hindi words, devanagari/arabic-indic/fullwidth digits, keycap emoji, `double nine`, separators, STD/+91), UPI ids/emails (incl. short `x@ybl`, `name at paytm`), wa.me / t.me / chat.whatsapp.com / upi:// links. Exports `maskSensitive(text) -> {text, masked, kinds[]}`.
- Masking is applied at write time to: chat messages (as before), poll question/options, review text, user `bio`, host `bio`/`display_name`, event `title`, `description`, `itinerary[].text`, `venue_name`, `what_to_bring`, `rain_plan`. Write responses carry `warnings:[{code:'CONTACT_MASKED', field, message}]` (events: existing `warnings`; `PATCH /me` -> `warnings`; `POST /host/profile` -> `warnings`). Text stored/returned already masked (`[number hidden]`, `[UPI/email hidden]`, `[link hidden]`). `meeting_point`/`maps_link`/`emergency_contact` are NOT masked (members-only).

## Money validation
- `deposit` must be <= ticket price when price > 0 (fixed amount; percent mode cap), absolute max 200000 paise (Rs 2,000); a free (price 0) event may have a deposit up to Rs 500 (50000 paise). Otherwise 400 `DEPOSIT_TOO_HIGH` with plain message.

## Waitlist / cancelled
- `POST /events/:id/interest|confirm` on a FULL event (any state: maybe or sure) -> 200 with `waitlisted:true`, `registration.state:'waitlist'`, `registration.waitlist_position` (1-based). `myRegistration.waitlist_position` + `waitlist_size` in event detail. Promotion: no-deposit events -> auto `sure` + `waitlist_promoted` notice; deposit events -> `claim_expires_at` (2h) + `waitlist_claim` notice; user then calls confirm -> pays -> sure. Claim missed -> `claim_expired`, next in line.
- **Cancelled event**: chat room is archived (read-only, `can_post:false`) immediately, members get `event_cancelled` notice; `interest`/`confirm` -> 409 `EVENT_CANCELLED` ("This plan was cancelled").
- `GET /me/plans` items add `rating_open` (event completed and I attended) and `rated`; `can_rate = rating_open && !rated`. Event detail adds `rating_open` (for the viewer) and `rated`.

## Notifications
- `GET /notifications` (alias `GET /me/notifications`) -> `{notifications:[{id,type,title,body,event_id,data,read,read_at,created_at}], unread}`. `title` short (light Hinglish), `body` plain-English detail with money/time. `POST /notifications/read-all` (and legacy `/notifications/read`) -> `{ok:true, unread:0}`. `/me` now has `unread_notifications`.
- Types: confirm_window, confirmed, chat_open, event_confirmed, refund, checkin_refund (new: deposit refunded at check-in), event_cancelled, postponed, event_updated (new: venue/meeting point edited), waitlist_promoted, waitlist_claim, claim_expired, approval_request, approved, rejected, readmitted (new), announcement, deadline_extended, run_anyway, payment_failed, no_show, rate_prompt, removed.

## Validation (400 `VALIDATION` unless noted)
- Event start in the past -> "Start date must be in the future". Empty-string / non-numeric / out-of-range `lat`,`lng` (create, patch, `/events` query, `PATCH /me` home) -> 400.
- `seats` on interest: integer 1-4 else 400 (no more silent clamping).
- Check-in only from 2h before start: 409 `CHECKIN_NOT_OPEN` (`details.opens_at`). Response now `{registration, already?, refunded_paise, deposit_refunded_paise, name}` (`deposit_refunded_paise` 0 when no deposit).
- Chat: rooms list + detail expose `can_post`; detail also `members_can_poll`, `can_poll`. `PATCH /rooms/:id {mode?, members_can_poll?}`. Polls: only host/cohost unless `members_can_poll` -> 403 `POLL_HOST_ONLY`.
- Reports: cannot report yourself (400 `SELF_REPORT`), duplicate same reporter+target within 24h -> 409 `DUPLICATE_REPORT`, message reports require room membership (403 `NOT_IN_ROOM`). Admin resolve of an already-resolved report -> 409 `ALREADY_RESOLVED`.
- `qr_token` is only in `myRegistration` for `sure`/`attended` (unchanged, now tested).
- Event detail: `deadline_extended_at` (ISO|null), `extensions_used`, `extensions_left` (max 2) — show an "extended" banner when `deadline_extended_at` set.

## Host event edit — `PATCH /host/events/:id` (owner only)
Editable any time before completion/cancel/running: title, description, itinerary, cover, photos, area, venue_name, meeting_point, maps_link, lat/lng, city_id, difficulty, vibe_tags, inclusions, exclusions, what_to_bring, rain_plan, icebreakers, emergency_contact, first_timer_buddy, waiver_required, chat_mode, age_min, min_policy, cohost_phones, `decision_deadline` (must be future, before start, and not once `deadline_locked`), `max_seats` (increase only).
Draft: everything editable. After publish -> 409 `FIELD_LOCKED` when changed: price_paise, min_seats, deposit_*, join_mode, starts_at/ends_at (use postpone), gender_rule, refund_tiers, no_show_rule, visibility, max_pct_men, kind. `max_seats` lower -> `FIELD_LOCKED`. Running/completed/cancelled -> 409 `EVENT_CLOSED`. Response `{event, warnings, ignored_fields[]}` (unknown keys listed, not an error). Changing venue/meeting_point/maps_link on a published event notifies registrants (`event_updated`).

## Link previews
- Server injects `<title>`, `og:title`, `og:description`, `og:image`, `twitter:*`, canonical into the SPA html for `/e/:slug` and `/h/:handle`. `GET /og/:slug.svg` -> cover-art SVG card (1200x630). Note: WhatsApp ignores SVG og:images; a PNG rasteriser is a later step.

---------------------------------------------------------------------------------------------------
# Round 3 (persona usability fixes) — frontend: read this
Errors still `{error:{code,message}}`. Everything below is additive unless marked CHANGED.

## 1. Nudges + channels
- When `sure+maybe` first reaches `min_seats` (confirm window opens) every **maybe** gets `confirm_window`: title `"<Plan> needs N more to go ahead"`, body `"Decide by <IST time>..."`, `data:{confirm_by, needed}` (CHANGED copy: plain English; Hinglish only in `hi-Latn` locale).
- Reminders (sweeper / sim clock) to **maybes only** at `decision_deadline - 12h` and `- 3h`: type `confirm_reminder`, `data:{hours_left, confirm_by}`. Missed windows fire only the latest due reminder. Re-armed if the deadline is extended.
- Event becomes confirmed/full: sure members `chat_open`, host `event_confirmed` (as before) + **maybes and waitlisted get `event_confirmed`** ("X is going ahead — lock your seat"). Drops back below min: sure + maybe get `event_unconfirmed`.
- New types: `confirm_reminder`, `event_unconfirmed`, `arrived_safe`, `reached_home`.
- Every notification now has `channels: [{channel:'in_app', status:'delivered'}, {channel:'whatsapp'|'sms', status:'queued', template_id}]`, plus `template` and `vars`. WhatsApp/SMS are mocked: a row per message goes into table `outbound_messages` (status `queued`, template ids like `chalo_confirm_window_v1`). User can opt out: `PATCH /me {prefs:{channels:{whatsapp:false}}}`.
- `GET /dev/outbox?limit=&user_id=&template_id=` (dev tools only) -> `{messages:[{id,channel,template_id,status,vars,to_masked,notification_id,created_at}], count}`.

## 2. Host photo upload
- `POST /host/uploads` raw body, `Content-Type: image/jpeg|image/png|image/webp`, max 3 MB, magic bytes verified (mismatch 415 `BAD_IMAGE`; too big 413 `TOO_LARGE`; other type 415 `UNSUPPORTED_TYPE`). Needs a host profile. -> `201 {id, url:'/uploads/<random>.jpg', bytes, content_type}`. Max 60 uploads per host (429 `UPLOAD_LIMIT`).
- Files are served from `/uploads/<name>` (also `/api/uploads/<name>`) with `Cache-Control: public, max-age=31536000, immutable`.
- Events (create/patch) accept `photos: [url...]` (max 8; each must be one of YOUR uploaded `/uploads/..` urls, else 403 `PHOTO_NOT_OWNED`; plain `https://` urls are also allowed) and `cover_photo_index` (0..photos.length-1, else 400). Card + detail return `photos[]`, `cover_photo_index`, `cover_photo` (url|null). The generated `cover{emoji,gradient}` stays as the fallback when there is no photo.
- `DELETE /host/events/:id` (owner; draft or cancelled only, else 409 `CANNOT_DELETE`) removes the event and deletes its uploaded files (a cancelled event that already has registrations/payments is kept for the money history: response `{deleted:false, archived:true}` and only its photos are deleted; otherwise `{deleted:true}`). Photos dropped from `photos` on PATCH are deleted too when unreferenced.

## 3. Refund tiers + attendee preview
- `refund_tiers: [{hours_before, refund_pct}]`: max 4 tiers (400), `refund_pct` 0-100, must be monotonic (more hours before => refund_pct not lower), no duplicate `hours_before`. Normalised (sorted by hours desc) and snapshotted at publish; locked after publish (409 `FIELD_LOCKED`).
- Event detail adds `refund_summary_text` e.g. `"100% back until 24h before, 50% until 6h, then 0%"` and `refund_policy:{tiers, summary, applies_to:['deposit']}`. CHANGED: `refund_summary[]` lines no longer say "0% back if you cancel 0h or more": a 0h tier reads "until the plan starts". `myRegistration.cancel_preview` uses the tiers.
- `GET /host/events/:id/attendee-preview` (staff) -> `{preview:true, as:'attendee', event:{...exactly the anonymous attendee detail...}, missing_for_publish:[...], publishable:bool}` works for drafts.

## 4. Host dashboard
- `GET /host/events` now sorted by `starts_at` ASC; each item adds `pending_approvals, sure, maybe, waitlist` (top-level ints, seats for sure) next to the card.
- `POST /host/events/:id/approve-all` (staff) -> `{approved:[{registration_id,first_name}], skipped:[{registration_id,first_name,code,reason}], counts}`. Skip codes: `WOMEN_ONLY`, `GENDER_RATIO_FULL`, `EVENT_FULL`, `AGE_RESTRICTED`.
- `GET /host/events/:id/roster` adds `groups:[{key:'sure'|'maybe'|'waitlist'|'pending_approval', label, count, members[]}]` (sure first), `counts{sure,maybe,waitlist,pending_approval,others}`, and `members[]` flat list ordered confirmed first. Old keys (`sure, maybe, waitlist, pending_approval, others`) unchanged.
- `GET /host/events/:id/payouts-summary` (owner) -> `{event_id, currency:'INR', collected_paise, refunded_paise, forfeited_paise, held_paise, net_paise (= forfeited, platform fee 0), lines:[{registration_id, first_name, state, collected_paise, refunded_paise, forfeited_paise, held_paise, status, captured_at}], mock:true}`. `?format=csv` -> `text/csv` download.
- `GET /host/metrics` keeps old keys and adds `revenue:{deposits_collected_paise, refunded_paise, forfeited_paise, held_paise, net_paise}`, `per_event:[{event_id,title,starts_at,status,max_seats,sure,attended,fill_pct,show_up_pct}]`, `trend_by_week:[{week_start,events,attended,deposits_collected_paise,forfeited_paise}]` (IST weeks, Monday start, last 12).

## 5. Custom location
- Events accept `lat`+`lng` (both or neither) and free-text `area`. Must be inside the city's bounding box else 400 `LOCATION_OUT_OF_CITY`. If lat/lng are omitted and `area` matches a named preset, preset coords are used. Detail/card add `location_source:'preset'|'custom'|null`. `GET /cities` adds `bbox:{min_lat,max_lat,min_lng,max_lng}` per city. Publishing without coordinates works but returns warning `NO_COORDS` (it will not show in radius search).

## 6. Plans payload + is_host
- `GET /me/plans` -> `{plans, tab, default_tab, tab_counts:{interested,confirmed,past}}`. `default_tab` = first of confirmed, interested, past that has items. Each plan adds `next_action` (`confirm_by|pay_deposit|claim_seat|wait_for_host|check_in|rate|none`), `next_action_deadline` (ISO|null), `next_action_label` (English text).
- Event detail `is_host` is now true only for host/cohost (CHANGED: admins no longer get `is_host`; they get `is_admin_view:true`). Use `is_host` to show "Manage" instead of "Request to join".

## 7. Safety
- `GET|POST /me/trusted-contacts {name, phone}`, `DELETE /me/trusted-contacts/:id`. Max 3 (409 `MAX_CONTACTS`). Responses return `{id,name,phone_masked}` only.
- `POST /events/:id/share-plan {contact_id?}` (sure/attended/host) -> `{text, wa_url, share_url:'<base>/s/<token>', token, expires_at}`. Text has plan, time, host name, meeting point and the live link. `wa_url` is `https://wa.me/<contact>?text=` when `contact_id` given, else `https://wa.me/?text=`.
- `GET /api/share/:token` (no auth) -> `{event:{title,starts_at,ends_at,area,meeting_point,status}, host_first_name, sharer_first_name, expires_at, arrived:{arrived_at|null, home_at|null}}`; 404 `SHARE_NOT_FOUND`, 410 `SHARE_EXPIRED` after event end + 6h. The SPA route `/s/:token` is served with `noindex`.
- `POST /events/:id/arrived-safe {status:'arrived'|'home'}` -> queues a mocked message to the user's trusted contacts and flags the share page.
- Sweeper nudges (sure/attended only): `arrived_safe` at start+30min, `reached_home` at end+1h.
- Chat roster (`GET /rooms/:id` members) and message `user` add `role_badge: 'Host'|'Co-host'|null`.

## 8. Language
- `shared/i18n.js` (`t`, `renderNotification`, `availableLocales`, `LOCALES`) usable by web. Locales: `en`, `hi-Latn` (Hinglish; `hinglish` accepted as alias), `te`, `kn` (both `needs_native_review:true`).
- `PATCH /me {language:'en'|'hinglish'|'hi-Latn'|'te'|'kn'}`. Notification `title/body` are rendered in the viewer's locale at read time (English fallback per key).
- `GET /locales` and `/me.available_locales` -> `[{code,name,native_name,coverage (0-100),needs_native_review}]`. Hide locales with `coverage < 60`.

## 9. Empty-search fallback
- `GET /events` with 0 results and at least one filter adds `suggestions:{message, widen_radius_km|null, dropped_filter|null, alternative_vibe|null, nearest_matches:[eventIds]}` and `women_only_nearby:{count, nearest_km}|null` (women-only plans just outside the radius).

## 10. Production safety
- `NODE_ENV=production`: OTP never falls back to 123456. Needs `OTP_PROVIDER=console` (random per-send code printed to server stdout, pilot only) or `OTP_CODE`; otherwise `POST /auth/otp` -> 503 `OTP_NOT_CONFIGURED` and a startup warning is printed. `MOCK_WEBHOOK_SECRET` required (else `/webhooks/mock` -> 503).
- Env: `UPLOAD_DIR` (default `server/uploads`), `TRUST_PROXY`, `SEED_DEMO=0` (skip demo seed on start), `REQUEST_LOG=1` (JSON request logs outside production), `OTP_PROVIDER`, `OTP_CODE`, `MOCK_WEBHOOK_SECRET`.
- `GET /healthz` and `/api/healthz` -> `{ok, uptime_s, db}`. Security headers (CSP, nosniff, Referrer-Policy, Permissions-Policy, X-Frame-Options, HSTS in prod). Structured JSON request logs with phone/token redaction. Write endpoints (POST/PATCH/PUT/DELETE) are rate limited -> 429 `RATE_LIMITED` + `Retry-After`. Production startup prints a go-live checklist.

## Seed refresh (`npm run seed`)
31 events: adds a women-only pottery circle (Indiranagar), a women-friendly pottery (Jubilee Hills), three introvert-friendly Hyderabad plans (`no-icebreakers`), a 2-day Warangal multi-day (`event_sessions`), and a 3-occurrence weekly series "Indiranagar Sunday Sketch Club" (shared `series_id`).
