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

## Round 4 (security)
Contract changes from the independent security review. Frontend: please adapt to the items marked **BREAKING**.

### H1 Deposit safety (no-show / forfeiture)
- **BREAKING** `POST /host/events/:id/complete` -> 409 `TOO_EARLY` until `ends_at` (was: `starts_at`).
- Completing an event where >=1 person was `sure` but **nobody was checked in** is treated as "host did not run check-in": every sure registration becomes `refunded` with a full refund, host `reliability_score` -10, audit `event.no_checkin_refund_all`. No deposit is forfeited.
- If >=1 check-in happened: not-checked-in people become `no_show` and their deposit stays **held** until the dispute window closes (`ends_at + 24h`, simulated-clock aware); the sweeper then forfeits it to the host. `no_show_rule:'refund'` still refunds immediately.
- `regView` for `no_show` registrations adds `dispute:{window_ends_at, can_claim, claim_status:null|'open'|'accepted'|'rejected'}`; `deposit_held_paise` is non-zero during the window. Notification `no_show` now says the deposit is held for 24h.
- New `POST /events/:id/attended-claim {note?}` (auth, own `no_show` registration, inside window) -> 201 `{claim:{id,status:'open'}}`; 409 `DISPUTE_WINDOW_CLOSED`, 409 `NOT_NO_SHOW`, 409 `DUPLICATE_CLAIM`. Notifies all admins; the deposit is not forfeited while a claim is open.
- New admin endpoints: `GET /admin/attendance-claims?status=open` -> `{claims:[{id,event_id,event_title,user:{id,first_name},note,status,created_at}]}`; `POST /admin/attendance-claims/:id/resolve {action:'accept'|'reject'}`. accept = full deposit refund and registration becomes `attended`; reject = stays `no_show` (forfeits at window end).

### H2/H3/L6 Production startup + payments
- `NODE_ENV=production` now **refuses to start** (exit 1, message on stderr) if: `OTP_CODE` is set; `SEED_DEMO=1`; mock payments are on (`MOCK_PAYMENTS!=0`) and `MOCK_WEBHOOK_SECRET` is unset; or `PUBLIC_URL` is not an https URL. In production demo seeding is off by default (`SEED_DEMO` must not be 1) and any pre-existing demo admin is demoted. Admins bootstrap only via `ADMIN_PHONES=9876543210,...` (comma separated, applied at start and at login/signup).
- `POST /payments/:orderId/mock-pay` -> 404 `NOT_FOUND` unless the active provider is mock AND not production AND `MOCK_PAYMENTS!=0`. `/webhooks/mock` is also disabled by `MOCK_PAYMENTS=0`.
- Links (share url, og meta, canonical) are built from `PUBLIC_URL` only. Without it (dev/tests) they use `http://localhost:<server port>`; the `Host` header is never trusted.

### M1/M2/M3 Auth
- Rate limiter resolves the session first: valid token -> bucket per user, missing/invalid token -> per IP (set `TRUST_PROXY`). Memory is bounded.
- OTP verify failures are counted per (phone, IP): 5 -> 429 `OTP_LOCKED`. In addition a per-phone global soft cap: after 10 failures in 10 minutes verify answers 429 `OTP_DELAYED` with `Retry-After` (exponential backoff, max 5 min) instead of locking. OTP sends are also limited per IP.
- **BREAKING** `POST /auth/otp` -> `{sent:true, dev_otp?}`; `is_new_user` is **removed** (identical for new/existing). Whether a profile is needed is only revealed by `POST /auth/verify` (`new_user:true, needs_profile:true`).
- Sessions expire after 30 days of inactivity (sliding) -> 401 `AUTH_REQUIRED`. New `POST /auth/logout-all` -> `{ok:true, revoked:n}` ends every session of the user.

### M3/M4 Co-hosts (invite + accept)
- **BREAKING** `POST /host/events/:id/cohosts {phone}` (and `cohost_phones[]` on create/patch) no longer adds anyone directly and no longer errors for unknown numbers: it always answers `{ok:true, invited:true}` (identical whether or not the phone has an account). An invite is stored for 7 days; an existing user gets a `cohost_invite` notification (`data:{invite_id, event_id}`), a new user sees it right after signing up.
- `GET /me/cohost-invites` -> `{invites:[{id, event:{id,title,starts_at,area}, host_name, expires_at}]}` (pending, unexpired only). `POST /cohost-invites/:id/accept` -> `{ok:true, event_id}` (only then does the person gain host tools, roster, chat). `POST /cohost-invites/:id/decline`. 404 `INVITE_NOT_FOUND`, 410 `INVITE_EXPIRED`.
- Owner: `GET /host/events/:id/cohost-invites` -> `{invites:[{id, phone_masked, status:'pending'|'accepted'|'declined'|'expired', expires_at}]}`; `DELETE /host/events/:id/cohost-invites/:inviteId` revokes (and removes an accepted co-host).

### M5/M6/M8/L1/L7/L8 Events
- Unlisted events (`visibility:'unlisted'`) now require the share token `?t=` (or a body field `share_token` on POST interest) for **every** by-slug/id route (detail, share, interest, confirm, og, /e/:slug) unless you are staff or already registered -> 404 `EVENT_NOT_FOUND`. New slugs have a 96-bit random suffix.
- **BREAKING** `eventDetail.roster[]` entries are now `{first_name, avatar, verified, state, seats}`: no `id`, no `gender`. Non-members get `first_name` as an initial (`"R."`); sure/attended members and staff get the first name. Aggregate `gender_split` stays.
- **BREAKING** event card/detail `lat`/`lng` are rounded to 2 decimals (~1 km) for everyone except staff/admin, and for sure/attended members only when the pin is a preset area (custom pins are always rounded for non-staff). `distance_km` and radius filtering use the rounded value for custom pins. Exact place is `meeting_point` + `maps_link` for confirmed members.
- `maps_link` must be `https://` on google.com/maps, maps.google.com, maps.app.goo.gl, goo.gl/maps, openstreetmap.org, maps.apple.com -> else 400 `BAD_MAPS_LINK`.
- `cover.gradient` must be two `#RRGGBB` colours -> else 400 `VALIDATION`. Emoji is stripped of markup chars. (`web/src/assets/covers.js` and any place that puts `cover.gradient` into a `style`/SVG should treat values as untrusted; the server now guarantees hex for new writes and `seo.js` re-validates for legacy rows.)
- `photos[]` must be `/uploads/...` files uploaded by this host (external https URLs -> 400 `VALIDATION`).
- URLs are stripped from event titles (`warnings: URL_REMOVED`) and from notification text/variables.
- Masking now also covers `users.name` (signup + PATCH /me), `area`, `meeting_point`, `venue_name`, itinerary, inclusions/exclusions/vibe_tags/icebreakers, host names, `cancel_reason`, trusted-contact names. `emergency_contact` (staff only) is masked for links/UPI/email but phone numbers are kept (that is its purpose).
- Uploads: max 20 files and 40 MB per host (429 `UPLOAD_LIMIT`); unused uploads older than 24h are cleaned up.

### M6b Verified-gender women-only
- `users.gender_verified` (0/1). Admin: `POST /admin/users/:id/verify-gender {verified:true|false}` (mock verification) and `GET /admin/users/:id`; `/me` includes `gender_verified`.
- Event option `require_verified_gender:true` (only with `gender_rule:'women_only'`, locked after publish). Joining without verification -> 403 `GENDER_NOT_VERIFIED`. Event detail/card expose `require_verified_gender`.

### Round 4 additions: frontend requests
- Compression: responses of text-like types (JSON, JS, CSS, HTML, SVG) are brotli/gzip compressed (`Accept-Encoding`), `Vary: Accept-Encoding` always set; bodies under 1 KB and images are left alone. Static `/assets/*` get `Cache-Control: public, max-age=31536000, immutable`; html shell / `sw.js` / manifest are `no-cache`.
- `Permissions-Policy` is now `geolocation=(self), camera=(self), microphone=(), payment=(self)` (camera for QR check-in).
- Notifications: stored/rendered in English for `en` (and te/kn fallback) users; Hinglish titles only for `hi-Latn` users. Old rows written with Hinglish titles are mapped back to English at read time for non-Hinglish users.
- `eventDetail.roster[]` also has `initial` (last-name initial or `null`) and `disambiguator` (`'A'|'B'|...` only when two people share first name + initial, else `null`). Still no ids or gender.
- Event cards/details and `GET /host/events` items carry `status_label`: `Draft|Open|Confirmed|Full|Happening now|Completed|Cancelled`.
- Webhook (L9): 5 bad `X-Mock-Secret` attempts from an IP in 10 min -> 429 `WEBHOOK_THROTTLED` (Retry-After 600).
- Not done / notes: no "host evidence" mechanism for forfeitures (rule is: >=1 check-in, otherwise everyone is refunded); `emergency_contact` keeps phone numbers on purpose.

---------------------------------------------------------------------------------------------------
# Round 5 (growth & retention) — frontend: read this
All additive unless marked CHANGED. Errors still `{error:{code,message}}`. New code lives in `server/r5/*.js` and is mounted by `routes.js`. Everything demo-seeded is labelled `demo:true`. Core rules unchanged: no DMs, no public attendee ratings/leaderboards, no cash referrals/credits, no fake urgency, metrics count only attended/repeat-attended.

## 1. Bring-one link
- `POST /events/:id/invite-friend` (auth; caller must be `sure`, not themselves a guest) -> `{url, token, invite:{id, redeemed}}`. `url = <PUBLIC_URL>/e/<slug>?inv=<token>` (unlisted events also carry `&t=`). Cap 1 guest per member (re-calling returns the same unredeemed link; 409 `INVITE_LIMIT` once redeemed). 403 `GUEST_CANNOT_INVITE` if you came via someone's invite, 403 `NOT_SURE` otherwise.
- `GET /events/:idOrSlug?inv=<token>` (no login needed) adds `invite:{valid, inviter_first_name, can_join, reason}`. A valid token also lets the guest open an *unlisted* event.
- `POST /events/:id/interest` accepts `invite_token` (or `?inv=`): the new registration records `invited_by` + `pair_id`; response adds `invite:{applied, reason}`. Women-only gender rule still applies (403 `WOMEN_ONLY`). An invalid token never blocks joining.
- Event detail adds `came_with_friend_count` (aggregate only, no identities).
- `GET /host/events/:id/invite-stats` and `GET /host/growth-metrics` -> `{invites:{sent, joined_maybe, joined_sure, attended, sure_seats_from_invites_pct}}`. `GET /admin/growth-metrics` platform-wide.

## 2. Plan Requests (demand board)
- `POST /requests {title, category?, city_id, area?, lat?, lng?, radius_km?, when_window:{kind:'weekend'|'weekday_evening'|'weekday'|'any'|'dates', from?, to?}, max_price (rupees), note?}` -> 201 `{request}`. Title/area/note are masked. lat/lng are stored rounded to 2 dp. Limit 3 open per user per 7 days (429 `REQUEST_LIMIT`). The creator counts as the first +1.
- `GET /requests?city=&category=&area=` -> `{requests:[view], count}` sorted by `plus_count` desc. View: `{id,title,category,city_id,area,lat,lng,radius_km,when_window,max_price_paise,note,plus_count,i_plusone,mine,status:'open'|'fulfilled',expires_at,created_at,fulfilled_event:{slug,title}|null,demo}`. No requester identity or contact info is ever returned.
- `POST /requests/:id/plusone` / `DELETE /requests/:id/plusone` (one per user; withdraw anytime). `POST /requests/:id/report {reason}` (3 distinct reports auto-hide).
- Hosts (any host profile): `GET /host/requests?city=` (adds `demand:{plus_count}`), `POST /host/requests/:id/fulfil {starts_at, ends_at?, min_seats?, max_seats?, price_paise?}` -> `{event (draft, pre-filled), request}`; 409 `REQUEST_NOT_OPEN`. When that draft is **published** every +1 user gets a `request_fulfilled` notification (`data:{event_id, request_id}`); they are NOT auto-joined. They join with `POST /requests/:id/accept` -> registers a **Maybe** (same flow as `/interest`).
- Requests expire 30 days after creation (sim clock; sweeper). Admin: `GET /admin/requests?status=reported|hidden|open`, `POST /admin/requests/:id/hide {hidden:true|false}`.

## 3. Series / recurring
- `POST /host/series {freq:'weekly'|'fortnightly', count:2..8, auto_confirm?:bool, ...event fields (starts_at = first occurrence)}` -> 201 `{series, events[]}` (each a real draft event with `series_id`, `series_index`, `auto_publish_at = starts_at - 7d`). `GET /host/series`, `GET /series/:id` (public: published occurrences + `holds_available`).
- At `auto_publish_at` the sweeper notifies the host (`series_confirm`, `data:{event_id}`); event `series_state:'awaiting_confirm'`. Host one-tap `POST /host/events/:id/series-confirm` publishes it (or `series-skip` cancels the draft). With `auto_confirm:true` the sweeper publishes directly.
- `POST /series/:id/hold {count?:1..4}` ("Hold my spot for next 4") creates **Maybes** for the next published occurrences (and for later ones as they publish); max 4 held future occurrences per user (409 `HOLD_LIMIT`). `DELETE /series/:id/hold` releases. `GET /me/holds`. 48h before each held occurrence the user gets `series_reconfirm` (still a Maybe: pay/confirm as usual, deposit logic unchanged).
- `POST /host/events/:id/run-again {starts_at, publish?:bool}` (completed events): clones; on publish the last attendees get a 24h **priority window** (`priority_until` on card/detail; others get 403 `PRIORITY_WINDOW` until then) and a `run_again` notification.
- Templates: `POST /host/events/:id/save-template {name}`, `GET /host/templates`, `POST /host/templates/:id/create-event {starts_at, ends_at?}` -> draft, `DELETE /host/templates/:id`.

## 4. Crews
- After `POST /events/:id/would-meet-again`, when 3-8 attendees of that completed event all mutually picked each other (greedy clique; blocked pairs excluded; people already at 3 crews skipped) each gets a `crew_offer` notification (`data:{crew_id}`).
- `GET /me/crews` -> `{crews:[{id,name,my_state:'invited'|'member',members:[{first_name,initial,avatar,state}],room_id|null,origin:{event_title}}], invites_count}`. `POST /crews/:id/accept {name?}` (editable name, masked), `POST /crews/:id/decline`, `POST /crews/:id/leave`, `PATCH /crews/:id {name}`. Max 3 crews per user (409 `CREW_LIMIT`).
- Crew chat: one persistent room per crew (`GET /rooms` lists it; `kind:'crew'`, `event_id:null`, never archived, no host). Same endpoints: messages, mute, leave, report, block, masking. `POST /crews/:id/propose-plan {title,city_id,...request fields}` creates a plan request and posts a system line in the crew chat. `POST /crews/:id/invite-to-event {event_id}` notifies the other members (`crew_event_invite`).
- Admin: `GET /admin/crews`, `POST /admin/crews/:id/dissolve`.

## 5. Host follow & regulars
- `POST /hosts/:handle/follow/preferences {broadcasts?:bool, first_look?:bool}` (unsubscribe respected).
- `GET /host/followers-summary` -> `{followers, regulars, broadcast_opt_out, first_look_followers, regular_first_names:[{first_name, events_attended}]}` (first names only for regulars who attended this host's events).
- `POST /host/events/:id/same-again {early_access?:bool}` -> `{notified}`: notifies followers who attended >=1 of this host's events (and have broadcasts on). Max 1 broadcast per event (409 `BROADCAST_LIMIT`). With `early_access:true` the event is visible/joinable by followers only for 24h (`early_access_until`); everyone else gets 404 until then.

## 6. Familiar faces
- `GET /events/:id` for a logged-in non-staff viewer adds `familiar_count` (people on the roster you've attended another event with; blocks excluded; `null` when hidden), `familiar_hidden:bool`, `first_timers_count`. `PATCH /me {prefs:{hide_familiar:true}}` hides it; for women-only events it is opt-in via `prefs.show_familiar_women_only:true`.

## 7. Communities
- `GET /communities?city=` -> `{communities:[{slug,name,kind,city_id,area,description,member_count,upcoming_count,joined,demo}]}`; `GET /communities/:slug` -> `{community, events[cards], share:{url, meta:{title,description,url,image}}}`; `POST|DELETE /communities/:slug/join`. Events accept `community_ids:[slug]` (create/patch); cards show `communities:[{slug,name}]`. SPA route `/c/:slug` has og meta.

## 8. Festival / seasonal shelves
- `server/data/calendar.json` (dates for 2026 + 2027; lunar ones flagged `approx`). `GET /shelves?city=&include_empty=1` -> `{season, shelves:[{slug,name,kind,status:'active'|'upcoming',starts_on,ends_on,weeks_away,description,approx,events[]}]}`. Events carry `collection:[slug]` (create/patch).
- `GET /host/nudges` -> `{nudges:[{id,kind,text,cta}]}` (rule based, real data only).

## 9. Weekday micro-plans
- Events: `duration_min` (<=120 with `micro_plan:true`; `ends_at` may be omitted when `duration_min` is sent), `office_zone` (string tag). `GET /events` filters: `micro_plan=1`, `after=18:00&before=21:00` (IST start time), `weekday=1` (Mon-Fri only; `weekday=mon,tue` for named days), `office_zone=`, `community=<slug>`, `collection=<slug>`, `women_hosted=1`.

## 10. Reliability
- `host_summary.reliability` and `card.host.reliability`: `{is_new, label:'New host'|'Reliable'|..., events_run, held_pct|null, show_up_pct|null, sample}`; real data only, `is_new:true` below 5 events. Host roster members add `attendee_reliability:'reliable'|'new'|'flaky'|null` ONLY on approval-required events (never to attendees).

## 11. Smart paste
- `POST /host/events/import-text {text}` -> `{parser:'rule-based-demo', draft, missing[], confidence:{field:0..1}, masked, candidates}`. Price/min seats are never guessed (in `missing`). `LLM_PROVIDER` env interface stub in `server/r5/llm_provider.js` (off).

## 12. Invite card
- `GET /events/:slug/card` -> `{title, starts_at, when_text, area, sure, min, needed, needed_text, price_text, host_name, cover, url, ref, png:{available:false}}`. No PNG rasteriser (WhatsApp ignores SVG og:image; mocked).

## 13-20 Addendum
- 13 `GET /rooms/:id/catchup` -> `{bullets:[{kind,text}], new_messages, generated:'rule-based'}` (members only; only that room's data).
- 14 `POST /host/events/lint {draft}` -> `{warnings:[{code,severity:'nudge',field,message}], blocked:false}`; server also flags events (`GET /admin/flagged-events`, `POST /admin/flagged-events/:id/dismiss`).
- 15 `GET /events?nl=quiet+beginner+near+Indiranagar+under+500` -> adds `applied_filters:[{key,value,label}]`, `nl:{query, unmatched[]}`; explicit params override.
- 16 `POST /events/:id/thanks {to_user_id|host:true, sticker:'chai'|'haldi'|'rangoli', reveal?:bool}` (attended only, 409 `ALREADY_THANKED`); `GET /me/thanks` private counts (sender only shown if `reveal`). No public counts.
- 17 `GET /me/memories`; album: `POST /events/:id/album` (raw image body, attended only, max 3/user/event), `GET /events/:id/album` (attendees only), `DELETE /album/photos/:id`, `POST /album/photos/:id/report`.
- 18 `GET /events/:id/translate?lang=hi|te|kn` -> mock provider (`demo_translation:true`, cached in `translations`); refund/safety lines come from approved templates, never machine-translated.
- 19 cards/detail add `season` ('monsoon'|'winter'|'sankranti'|'ugadi'|'diwali'|'bonalu'|'none', from sim clock) and `event_season`.
- 20 cards add `women_hosted:true|false` + `women_hosted_basis:'self_declared'`; filter `?women_hosted=1`. Needs host tier T2 + host self-declared female.

(Skipped / caveats are listed at the end of this section by the backend engineer.)

## Round 5: caveats and skipped
- Early access: events inside `early_access_until` return 404 to non-followers (list and detail); detail exposes `early_access_until` (null once past). Publish response now returns the refreshed event.
- Series re-confirm nudge (`series_reconfirm`) is sent 24h before the decision deadline (about 72h before start), not at 48h, because the sweeper cancels under-min events at the deadline.
- Crew chat rooms appear in `GET /rooms` with `event_id:null`, `kind:'crew'`, `crew_id`. Crew leave below 3 members dissolves the crew and archives the room.
- 403 `PRIORITY_WINDOW` on `/interest` for run-again events during the 24h window (except last attendees).
- `GET /events` seed count is now 48 (demo-labelled). Cards add `season`, `event_season`, `women_hosted`, `micro_plan`, `communities`, `collection`, `series`.
- Skipped / mocked: no PNG rasteriser for invite cards (payload only); translation is a mock provider (echo, labelled `demo_translation`); LLM import provider is an env-gated stub (off); calendar lunar-festival dates are approximate; festival seed events are demo-only; album files are served from unguessable public `/uploads` URLs; no admin UI beyond endpoints; `nl` search is rule-based and ignores unknown words (reported in `nl.unmatched`).

## Round 5 security
Frontend-visible contract changes (backend hardening round):
- **Familiar faces**: `familiar_count` is now always `null`; use `familiar_bucket` (`'a few'` for 3-5, `'several'` for 6+, `null` below 3 or when hidden). Only Sure/attended co-attendees count, Maybes never, people with `hide_familiar` and blocked pairs are excluded. `first_timers_count` is `null` below 3.
- **Invite links**: `POST /events/:id/invite-friend` returns a url with `?inv=<token>` only (no `&t=` share token). An unredeemed, unexpired (14 days, before start) `inv` token alone opens that one event. Landing info `reason` can now be `INVITE_EXPIRED`. `GET /events/:id/card` returns the `t=` share token in `url` for staff only; everyone else gets `?ref=` only.
- **`PATCH /me` prefs** accepts only: booleans `hide_familiar, show_familiar_women_only, accept_thanks, notify_whatsapp, notify_sms, notify_email, notify_push, quiet_hours, weekly_digest, marketing`; enums `locale` (en|hinglish|hi|hi-Latn|te|kn), `theme` (light|dark|system); ints `notify_radius`/`notify_radius_km` (1-100 or null); `channels` `{whatsapp,sms,email,push: bool}`. Unknown keys / wrong types: 400; over 2KB: 413. Send only changed keys or the full known set; do not echo unknown server keys back.
- **Size caps (413 `TOO_LARGE`)**: any JSON string over 10,000 chars, more than 2,000 fields, or over 40,000 chars of text in total; `/requests`, `/crews`, `/host/series`, `/host/templates`, `/host/requests`, `/host/events/lint|import-text`, thanks, album and `/me` are capped at 20,000 total. Lint: 5,000 per field, 20,000 total. Nested deeper than 8: 400. JSON request body max is 256KB.
- **Uploads**: every image (host + album) is re-written server-side: EXIF/GPS/XMP/IPTC/ICC/comments/trailing bytes are stripped; malformed images get `415 BAD_IMAGE`. `/uploads/*` is `Cache-Control: public, max-age=3600` + `nosniff` (not immutable). Hidden or deleted photo urls 404 immediately. Hidden photos still count toward the 3 per plan limit and storage quota.
- **Album moderation**: auto-hide needs reports from >=2 distinct attendees whose accounts are >=24h old. `GET /events/:id/album` adds `my_hidden: [{id, hidden, appealed}]` (own hidden photos, no url) and `my_count` includes them. New `POST /album/photos/:id/appeal` (owner, 409 `NOT_HIDDEN` if visible) and admin `POST /admin/album-photos/:id/restore`. Admin list shows `appealed`.
- **Requests**: `POST /host/requests/:id/fulfil` needs a verified host (T1+): `403 HOST_NOT_VERIFIED`. The fulfilment draft's `title`, `category`, `city_id`, `community_ids` are locked until published (`409 REQUEST_LOCKED`). A fulfilment still a draft after 7 days (sim clock) reopens the request (status back to `open`, draft unlinked). `fulfilled_event.title` and the `request_fulfilled` notification use the request's title; `fulfilled_event` is `null` if the viewer cannot see the event. Request reports hide only after 3 distinct reporters with accounts >=24h old.
- **Caps**: same-again `429 BROADCAST_LIMIT` (1 per host per day; 409 for a repeat on the same event); run-again `409 RUN_AGAIN_EXISTS` (1 per source event); `POST /host/series` `429 DRAFT_LIMIT` (max 20 unpublished series sessions); crew `invite-to-event` `429 CREW_INVITE_LIMIT` (2 per crew per week); thanks `429 THANKS_LIMIT` (10 per sender per day). Non-transactional notifications (same_again, run_again, request_fulfilled/expired, crew_offer, crew_event_invite, thanks, invite_joined) are capped at 5 per recipient per 24h and silently dropped beyond that; transactional ones are never capped.
- **Thanks**: recipients can set pref `accept_thanks:false`; senders still get `201` (opt-out is not revealed) but nothing is stored or sent. Blocked pairs (either direction, including host) get `403 BLOCKED`; thanks from blocked senders are excluded from totals.
- **Visibility**: `/hosts/:handle` upcoming, `/series/:id` (404 when the viewer can see none of its plans), communities (counts too), shelves, request `fulfilled_event`, SEO meta counts all use the shared `canView`.
- **Crews + blocks**: crew rooms hide messages from users I blocked, and messages from someone who blocked me written after the block; the crew member list hides blocked pairs both ways; crew room `last_message` respects this.
- **Validation**: wrong-typed bodies on POST /requests, /host/series, fulfil, run-again, templates, thanks, crews, `PATCH /me` and event drafts return 400, never 500.

## Final polish
- `POST /reports` accepts `target_type:'room'` (chat room id, event or crew). Reporter must be an active member of the room (403 `NOT_IN_ROOM`), 24h dedupe (409 `DUPLICATE_REPORT`). Admin list shows `target:{room_id, event_id, crew_id, kind}`.
- `POST /host/events/import-text`: `draft.title` is a concise title (first sentence/line, emojis/hashtags stripped, at most 80 chars); the remainder of that line is kept at the start of `draft.description`.
- Event cards/detail add `series_id` (null when not in a series) next to `series:{id,index,count}`.
- Event cards/detail add `in_priority` (true when the viewer is in the run-again priority crowd, or staff; false otherwise, including logged out) and `priority_until` (already present, null once the window passes). Show the priority banner only when `priority_until && !in_priority`.
- `GET /events/:id/translate?lang=hi|te|kn`: mock provider now returns visibly labelled text (`'[Telugu demo] ' + original`, `[Hindi demo]`, `[Kannada demo]`) and `demo_translation:true`, plus `demo_label`. Safety lines unchanged.
- Admin: `GET /admin/crews`, `GET /admin/album-reports`, `GET /admin/requests?status=open|hidden|reported` now exist with actions: `POST /admin/crews/:id/dissolve`, `POST /admin/album-photos/:id/hide|restore`, `POST /admin/requests/:id/hide|restore`. Lists carry an `actions` array per row.

---------------------------------------------------------------------------------------------------
# Final persona round — frontend: read this
Errors still `{error:{code,message,details?}}`. All additions are backwards compatible except the two noted CHANGED items.

## Host event objects (`GET /events/:id` as host/cohost/admin, `GET /host/events` items)
- NEW `min_seats`, `max_seats`, `decision_deadline` (ISO) on the staff view of `GET /events/:id` (also `{event}` wrapper) and on every item of `GET /host/events`. Strangers/attendees do NOT get `min_seats`/`max_seats` flat fields (they use `progress.min/max`). `progress` is unchanged.
- NEW `can_broadcast: boolean` (same two places). False when the plan is not published/confirmed (so completed, cancelled, draft, full, running), already started, already broadcast, or the host already broadcast in the last 24h. Staff detail also has `broadcast_blocked_reason: string|null` (human sentence to show under a disabled button).
- `POST /host/events/:id/same-again` errors are now clear: 409 `EVENT_NOT_OPEN` ("This plan is completed, so "Same again?" cannot be sent. Run it again as a new plan..."), 409 `EVENT_STARTED`, 409 `BROADCAST_LIMIT` (once per plan), 429 `BROADCAST_LIMIT` (once per day). `error.details.can_broadcast=false`.

## GET /me
- `is_host: boolean` (true for the owner of a host profile OR a cohost member). Already present; confirmed and tested. Skip `/host/*` calls when false.

## Metrics (CHANGED semantics) — `GET /host/metrics`
Everything is in seats, completed events only for the headline.
- confirmed = seats that were `sure` when the plan ran (= attended + no_show).
- `fill_rate` = confirmed / max_seats (0-1, CHANGED: was attended/max). `show_up_rate` = attended / confirmed (0-1).
- NEW `fill_rate_pct`, `show_up_rate_pct` (integer 0-100 or null), `confirmed_total`, `capacity_total`, `attended_total` (seats), `definitions{confirmed,fill_rate,show_up_rate}`.
- `per_event[]` uses the same formulas: NEW `capacity`, `confirmed`, `attended`, `no_show`; `max_seats` kept; `sure` kept (= confirmed); `fill_pct = round(confirmed/capacity*100)`; `show_up_pct = round(attended/confirmed*100)` (null until completed). Example: 5 confirmed, 3 attended, 8 max -> fill 63%, show-up 60% in both headline and row.

## Women-only trust
- `GET /host/events/:id/roster`: for events with `gender_rule:'women_only'` each member (in `sure/maybe/waitlist/pending_approval/others/groups[].members/members[]`) has `unverified_gender: boolean` (true = gender is self-declared, not verified by admin). Field is absent on non-women-only events.
- Staff `GET /events/:id` `roster[]` also carries `unverified_gender` (staff only, women-only events only). Attendees never see it. No new PII.
- `POST /events/:id/interest` and `/confirm` responses on a women-only plan include `gender_verified: boolean` and, when false, `gender_hint: string`. Absent on other plans. `require_verified_gender` behaviour unchanged (403 `GENDER_NOT_VERIFIED`).

## Host verification requests
- `POST /host/verification-request {note?<=500 chars}` (host) -> 201 `{request:{id,status:'pending',note,created_at,...}}`. Errors: 403 `HOST_REQUIRED`, 409 `REQUEST_OPEN` (one pending at a time), 409 `ALREADY_VERIFIED`, 429 `VERIFICATION_RATE_LIMITED` (max 3 per 30 days), 400 `NOTE_TOO_LONG`. Contact details in the note are masked. Audit-logged (`host.verification_request`).
- `GET /host/verification-request` -> `{request|null (latest), verified, tier}`.
- `GET /admin/verification-requests?status=pending|approved|rejected` (default: all, pending first) -> `{requests:[{id,status,note,tier,decision_note,created_at,decided_at,host:{id,handle,display_name,verified,tier,city_id},events_hosted,completion_rate(0-1|null),report_count}], pending, count}`. `completion_rate` = completed / (completed + cancelled-after-publish). `report_count` = all reports on the host's events or the host user.
- `POST /admin/verification-requests/:id/decide {action:'approve'|'reject', note (required), tier?:'T0'|'T1'|'T2' (default T1)}` -> `{request, host}`. Approve sets `hosts.verified=1` + tier (same tiers as `/admin/hosts/:id/verify`), notifies the host. 409 `ALREADY_DECIDED`. Audit actions `host.verify` / `host.verification_rejected`.

## Admin reports + notes
- `GET /admin/reports` unchanged (flat). NEW `GET /admin/reports/grouped?status=open` -> `{groups:[{target_type,target_id,status,report_count,reporter_count,reasons:[{reason,count}] (most common first),report_ids[],first_reported_at,last_reported_at,event_id (link-able event id for event/message/room targets, else null),target{...}}],count}` sorted by reporter_count desc.
- NEW `POST /admin/reports/group-resolve {target_type,target_id,action:'dismiss'|'warn'|'cancel_event',note}` resolves all open reports of that target -> `{ok,resolved:n}`; 404 if none open.
- CHANGED: `note` is REQUIRED (trimmed, 1-300 chars) for `POST /admin/reports/:id/resolve` with `warn` or `cancel_event`, for `group-resolve` with those actions, and for `POST /admin/hosts/:id/verify`. Missing/blank -> 400 `NOTE_REQUIRED`; over 300 -> 400 `NOTE_TOO_LONG`. `dismiss` keeps note optional. Notes are stored in `audit_log.meta.note` (and in `reports.resolution`).
- NEW `GET /admin/audit-log?target_type&target_id&action&limit<=200` -> `{entries:[{id,actor,actor_name,action,target_type,target_id,meta,created_at}]}` newest first. Admin only.

## Smart paste — `POST /host/events/import-text`
- Description no longer contains date/time/price/phone/link/"call to book" lines or sentences.
- NEW `cover_hint:{emoji,gradient[2],category}|null` (category-correct default cover for the detected category; null when no category found).
- NEW `needs_area: boolean`. When the area/venue cannot be matched, `draft.area` is `null`, `needs_area:true` and `missing` includes `area` (no default neighbourhood is ever assumed; `city_id` may still be set).

## Check-in pass code
- Registration objects (`myRegistration`, `/me/plans[].registration`, interest/confirm responses) for `sure`/`attended` state now include `pass_code`: 6 chars, uppercase, alphabet `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (no 0/O/1/I/L), unique per event. `qr_token` is unchanged.
- `POST /host/events/:id/checkin` accepts `{pass_code}` (case-insensitive, spaces/hyphens ignored) in addition to `{qr_token}` / `{registration_id}`. A short value sent as `qr_token` (<= 8 chars) is also tried as a pass code. Unknown -> 404 `NOT_FOUND`. Old tokens keep working.

## Not changed (checked)
- Refund tiers: the server never adds default tiers on update and rejects duplicate `hours_before` (400), so duplicate "default" rows after "Add tier" are a UI state bug.
- Admin album card "0": `GET /admin/album-reports` returns `reports` as a plain number (0 is a legitimate count); the stray "0" is a UI `{n && <.../>}` render. Use `reports > 0 && ...` or `reports ? ... : null`.
