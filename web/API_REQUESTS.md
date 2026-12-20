# API requests from web
- Nice-to-have: GET /api/events/:slug/share is not used yet; page <title>/OG meta are set client-side only (SPA), so link unfurlers will not see them. Server should inject OG tags on /e/:slug (it has shareView).
- Host roster does not include each member's qr_token; host check-in is manual tick or typed code.
- PATCH /me language only allows en|hinglish; Telugu/Kannada (beta) are stored locally only.
- notify "within X km" is stored as notify_radius_km (null = off); no separate boolean needed.
- Round 2: frontend reads `rating_open` (event or myRegistration), `can_post` (room), `extensions_used`, `deposit_refunded_paise` (checkin response), `waitlist_position`, `claim_expires_at`. If `rating_open` is absent it falls back to completed+attended.
- Dev tools are now opt-in (DEV_TOOLS=1); the DEV tab shows only with ?dev=1 (or 5 taps on version text in Profile) and only if /dev/clock responds.
