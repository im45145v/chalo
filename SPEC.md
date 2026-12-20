# Chalo — prototype build spec (v0.1)

Working name: **Chalo** (single constant `APP_NAME` in `shared/brand.json`; a bus app of the same name exists in Bengaluru — trademark check needed; backup: Weekendi). Tagline: "Chalo, kuch karte hain."

Goal: clickable, working end-to-end prototype of an India-first (Bangalore) activity app. Hosts post group events; people join; when enough people *commit* the event is confirmed and a group chat opens. NOT dating. Payments are MOCKED behind a `PaymentProvider` interface.

## Stack (prototype)
- Backend: Node 22, Express, built-in `node:sqlite` (DatabaseSync). Schema mirrors the Postgres design (money in paise, UUID ids, enums as TEXT+CHECK). Serves `/api/*` and the built frontend from `web/dist`.
- Frontend: Vite + React + react-router, plain CSS (tokens below), mobile-first PWA (manifest + simple service worker), max ~150KB JS/route target, no heavy UI kit.
- Realtime chat: polling every 3s (prototype) via `GET /api/rooms/:id/messages?after=`.
- Auth: phone OTP, fake OTP `123456`, session token in localStorage (Bearer).
- Time: all times stored UTC ISO, shown Asia/Kolkata. A **simulated clock** (`/api/dev/clock`) lets the debug panel jump time forward.

## Roles
- `user` (any logged-in), `host` (user with host profile; capability not type), `cohost` (per event), `admin` (platform; can verify hosts, handle reports).
- Per-registration **member state** (the "sure / in doubt / admin" model the founder asked for):
  - `sure` = committed (and deposit paid if the event requires one) — counts toward the minimum
  - `maybe` = in doubt — interested, no payment, does NOT count toward minimum, gets nudges and a decide-by deadline
  - `waitlist` — event full; auto-promote when a seat frees (2h claim window)
  - `pending_approval` — host-approval events only
  - `cancelled`, `no_show`, `attended`, `rejected`, `refunded` (terminal-ish)
  - host/cohost are chat roles, not registration states.

## Event model (host-configurable settings)
title, description, itinerary[] (time+text), category (trek|craft|food|workshop|games|music|sports), kind (group_threshold|recurring_series|one_to_one|open_dropin|multi_day), photos[], area/venue_name/meeting_point (+maps link; exact meeting point revealed to confirmed members only), starts_at, ends_at, duration, difficulty, what_to_bring, rain_plan, vibe_tags[] (beginner-friendly, introvert-friendly, no-icebreakers, women-only, 18+), inclusions/exclusions, price_paise (total), min_seats, max_seats, join_mode (auto|approval), visibility (public|unlisted w/ share_token), decision_deadline (default starts_at − 48h, min 24h), min_policy (auto_cancel_refund|extend|run_anyway), extension cap 2, deposit config {mode: none|fixed|percent, amount, cap}, refund tiers [{hours_before, refund_pct}] (default 100% until 24h before, then 0%), no_show rule (forfeit|refund), gender_rule (any|women_only), age_min, cohosts[], chat_mode (open|announcement_only) and chat_opens_at (on_confirm), recurring rule (weekly clone), safety fields (emergency_contact for treks, waiver_required).

## Lifecycle (server-enforced in one place: `server/lifecycle.js`)
Event status: `draft → published → confirmed → full → running → completed`; `cancelled` reachable from any pre-completed state. (`threshold-pending` = published with confirmed<min.)
Join flow (two-stage, interest first, money last):
1. **Interested/maybe**: free, no login-to-browse; login only on tapping. Roster + "X of min Y" visible. No seat held.
2. When `sure_count + maybe_count >= min` (and event published), the "confirm window" opens: maybes get a notification "Plan ban sakta hai — confirm by <time>" with a payment window (default 12h, capped by deadline). Users tap **Confirm (I'm sure)** → pay deposit (mock UPI) → state `sure`. If event has no deposit, Confirm is a single tap.
3. Event → `confirmed` when `sure_count >= min`. **Group chat room is created at that moment** with only `sure` members + host (+cohosts). Later `sure` joins are added on confirm. Maybes are NOT in chat.
4. `sure_count == max` → `full`; new joiners go to `waitlist`. Cancellation frees a seat → promote next waitlisted (2h claim window).
5. If sure drops below min before deadline after cancellations: event returns to published ("waiting for X more"); chat stays but shows banner.
6. **Decision deadline**: if min met → locked (no free cancel after the refund tiers). If not met → apply host `min_policy`: auto_cancel_refund (cancel + refund all deposits instantly), extend (+24h, max 2), run_anyway (confirm with notice).
7. Host cancel → full refund, host reliability score hit. Host postpone → members get a 24h free-cancel window.
8. Check-in (QR token or host tick) → `attended`; deposit refunded on check-in (or credited toward price). No-show without free-cancel → deposit forfeited per rule (to host minus platform fee later).
9. Completed at ends_at+2h (or host action). Chat archives 24–48h later (read-only). Then: ratings (only attended), photo album, private "would meet again?" opt-in (mutual match only).
Every transition is a function with explicit allowed-transition table + tests; payment webhooks idempotent via `idempotency_key` UNIQUE; seat counting inside a transaction (SQLite `BEGIN IMMEDIATE`).

## Safety (MVP in prototype)
Verified-host tick (admin sets), host tiers shown (T0–T2 label), women-only events, attendee roster shows first name + avatar + verified tick + gender split count, no DMs anywhere, phone numbers never returned by API, one-tap anonymous report (message/user/event) → admin queue, block, SOS button (tel:112 + share-plan link via wa.me), "share my plan" WhatsApp link, 18+ declaration at signup, chat auto-flag of phone numbers/UPI ids (masked), host-only remove member. Deferred: ID verification vendors, live location, insurance.

## Payments (mock)
`PaymentProvider` interface {createOrder, capture(webhook), refund}. Mock provider: "Pay with UPI" screen that simulates GPay/PhonePe/Paytm success/failure; webhook simulated server-side. Ledger table (double entry, append-only): user_liability, host_payable, platform_fee, refunds. Platform fee = 0 in prototype. Always show "You get ₹X back" lines. UPI-only.

## Data model (SQLite tables; names as Postgres design)
users, hosts, host_members, events, event_sessions, registrations (state, seats, answers, qr_token, payment_due_at, waitlist_at, checked_in_at), payments, webhook_events, ledger_entries, refunds, payouts, chat_rooms, chat_memberships, messages (client_msg_id unique), polls/poll_options/poll_votes, reviews, reports, blocks, media, notifications (outbox), would_meet_again, audit_log, sim_clock.

## API contract (JSON, Bearer auth). Errors: `{error:{code,message}}`
Auth: POST /api/auth/otp {phone} · POST /api/auth/verify {phone,otp,name?,gender?,dob?} → {token,user}
Me: GET /api/me · PATCH /api/me
Events (public browse): GET /api/events?when=today|tomorrow|weekend|next&area=&category=&maxPrice=&vibe=&q= · GET /api/events/:idOrSlug (includes progress {sure,maybe,min,max}, roster[first_name,avatar,verified,gender], hostSummary, myRegistration, meeting_point only if sure)
Registration: POST /api/events/:id/interest {state:"maybe"|"sure"} (sure triggers payment if required → {registration, paymentOrder?}) · POST /api/events/:id/confirm → {paymentOrder?} · POST /api/payments/:orderId/mock-pay {outcome:"success"|"fail"} · POST /api/events/:id/cancel · GET /api/me/plans?tab=interested|confirmed|past
Chat: GET /api/rooms · GET /api/rooms/:id (members summary, pinned, mode) · GET /api/rooms/:id/messages?after= · POST /api/rooms/:id/messages {body, client_msg_id, type?} · POST /api/rooms/:id/polls {question, options[]} · POST /api/polls/:id/vote · POST /api/rooms/:id/pin/:msgId · POST /api/rooms/:id/members/:userId/remove · POST /api/rooms/:id/mute
Host: POST /api/host/profile · GET /api/hosts/:handle (public page) · POST /api/host/events · PATCH /api/host/events/:id · POST /api/host/events/:id/publish|cancel|postpone|clone · GET /api/host/events · GET /api/host/events/:id/roster · POST /api/host/events/:id/announce · POST /api/host/events/:id/checkin {qr_token|registration_id} · POST /api/host/registrations/:id/approve|reject
Safety: POST /api/reports {target_type,target_id,reason} · POST /api/blocks {user_id} · POST /api/events/:id/rate · POST /api/events/:id/would-meet-again {user_ids[]}
Admin: GET /api/admin/reports · POST /api/admin/hosts/:id/verify
Dev/Simulator (guarded by `DEV_TOOLS=1`): POST /api/dev/clock {advance_hours} · POST /api/dev/event/:id/add-confirms {n} · POST /api/dev/event/:id/run-deadline · POST /api/dev/event/:id/complete · POST /api/dev/reset

## Seed data
~14 Bangalore events (realistic; trek: Nandi Hills sunrise, Skandagiri night trek; craft: pottery in Jayanagar, glass bending; food: Sunday dine-out; games: board games Koramangala; music: open mic Indiranagar; sports: Cubbon Park run), 6 fake hosts (marked clearly as demo), ~40 fake users, varied states: some at 3/6, some confirmed with seeded chat, one full with waitlist, one past with reviews, one women-only, one approval-required trek, one with caution deposit. Photos: generated SVG/gradient+emoji illustrations (no stock photos, no real people). Label the app "PROTOTYPE · demo data".

## Design system (from brand review)
Cream #FFF4E0 bg, paper #FFFBF2, ink #1F1A17, orange #FF5A1F (CTA), haldi #FFC21A, teal #0E8F8A, gulabi #F2548B, leaf #2F9E5B, mehendi #7A8B3A, error #D7263D. Dark: bg #14110F card #1E1A17 text #F5EBDD accent #FF7A3D. Fonts: Baloo 2 (display) + Noto Sans (body), weights 400/600/800, font-display swap (Google Fonts link ok; fallback system). Cards radius 16, 2px ink border, hard sticker shadow 3px 3px 0 ink, pill buttons, one tilted sticker per screen, category color+doodle icon. Motion: transform/opacity only, ≤250ms, respect reduced-motion. English with light Hinglish microcopy; critical info (time/place/money) in plain English. NEVER: swipe card stack as primary UI, hearts/“match” words, fake urgency/countdowns, stock photos.

Microcopy anchors: confirmed "Pakka! Aap in ho."; progress "3 aa gaye, 3 aur chahiye. Dost ko bulao?"; chat open "Squad ready hai! Chat khul gayi."; refund "Deposit wapas: ₹200 aapke UPI mein."; cancelled "Sorry, yeh plan cancel ho gaya. Pura paisa wapas."; empty "Yahan abhi kuch nahi… Host banoge?"; safety "Group activities only. No dating, no DMs from strangers."

## Screens (bottom tabs: Explore, Plans, Inbox, Profile; Host mode toggle in Profile)
Explore (list default; date chips Aaj/Kal/Weekend/Next week; area/category/vibe filters; optional "Shortlist" swipe-to-save mode that never pays) · Event detail (carousel, facts, itinerary, host block, who's going w/ gender-split bar, 'maybe'/'sure' CTAs, WhatsApp share, bring-a-friend, cancel rule line, sticky CTA with state-aware label) · Login sheet (phone+OTP, name, gender, 18+) · Confirm/pay sheet (mock UPI) · Plans (Interested/Confirmed/Past, banners "Need 3 more by Fri 6 PM") · Inbox (group chats + system notices, no DMs) · Group chat (pinned announcement, polls, roster sheet, meeting card, report/leave/mute, announcement-only mode) · Profile (verification, notifications, language EN/Hinglish, dark mode) · Host: dashboard (my events, fill progress), create-event wizard (basics, photos, logistics, price & inclusions, seats/deadline/policies/deposit, review), roster (sure/maybe/waitlist, approve, check-in), announce, public host page (/h/:handle) · Admin: reports queue, verify hosts · Dev panel (floating, DEV_TOOLS): advance clock, add confirms, run deadline, complete event, reset.

## Definition of done for prototype
Run `npm run dev` or `npm start` from /home/user/chalo; walk-through: browse → open event → login (123456) → maybe → threshold hits → confirm+mock pay → event confirmed → chat opens → host announces → complete → rate. Also host creates event with deposit + approval, deadline miss auto-cancels and refunds. Automated tests for lifecycle (including concurrency: N parallel joins never exceed max; duplicate webhook no double-confirm).

## ADDENDUM 1 — Multi-city + radius discovery (founder request)
- Cities: **Bangalore** and **Hyderabad** (cities table: id, name, center lat/lng, areas[] with lat/lng). Hyderabad areas: Banjara Hills, Jubilee Hills, Gachibowli, HITEC City, Madhapur, Kondapur, Secunderabad, Charminar/Old City. Bangalore areas: Indiranagar, Koramangala, HSR, Whitefield, Jayanagar, Cubbon Park.
- Events carry `city_id`, `lat`, `lng` (venue/meeting point; coarse lat/lng public, exact meeting point only for sure members).
- Discovery by radius (like dating-app distance circle, but for events): `GET /api/events?lat=&lng=&radius_km=` (haversine, returns `distance_km` per event, sorted by distance or soonest via `sort=`). Radius presets 2/5/10/25/50 km + "Anywhere in city". Also `city=` filter.
- User location: browser geolocation (ask politely, only when tapping "Near me"); fallback = pick an area/city manually; remembered in localStorage; saved on profile (`home_lat/lng` rounded to ~1km — privacy, never shown to others). Never show other users' locations.
- UI: city switcher in header; "Near me" chip with radius slider/chips; distance on each card ("4.2 km"); optional map-less "circle" visual (simple concentric-ring graphic showing the chosen radius and event dots — playful but no heavy map library); "Notify me about plans within X km" toggle on profile (stored; notifications mocked).
- Seed: ~8 Hyderabad events (e.g., Ananthagiri hills sunrise trek, Banjara Hills pottery, Gachibowli board games, Old City heritage + Irani chai walk, Hussain Sagar sunset cycling, Jubilee Hills open mic, Kondapur dine-out, women-only Sunday brunch) + 3 demo hosts + ~15 demo users. Hyderabad hosts/events labelled demo as well.
