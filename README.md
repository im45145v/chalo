# Chalo — plans, not profiles

India-first (Bangalore + Hyderabad) app where hosts post group activities (treks, pottery, dine-outs, workshops, board games). People say **Maybe** (just interested) or **Sure** (committed; pays a small refundable caution deposit if the host asks). When enough people are **Sure**, the event is confirmed and a group chat opens. Not dating: no DMs, phone numbers never shown.

> **PROTOTYPE · demo data.** Payments are mocked. All hosts, users and events are fake. Working name "Chalo" has an unresolved trademark/clash check (a bus app of the same name exists in Bengaluru); backup name: Weekendi. Name lives in `shared/brand.json`.

## Run it

Requires Node 22+.

```bash
npm install
npm run build      # builds web/ into web/dist (installs web deps)
npm start          # http://localhost:3001 (API + PWA)
npm test           # backend tests (node:test)
```

Dev: `npm run dev` (server, auto-restart) and `cd web && npm run dev` (Vite, proxies /api).

Demo login: any phone, OTP `123456` (demo only). See `server/API_CHANGES.md` for seeded demo users. Add `?dev=1` to the URL for the **DEV simulator panel** (advance clock, add confirms, run deadline, complete event, reset).

### Production-mode gating
With `NODE_ENV=production` the dev routes are off and you must set `OTP_PROVIDER=console` or `OTP_CODE`, and `MOCK_WEBHOOK_SECRET`; set `SEED_DEMO=0` to skip demo data. There is no real SMS/WhatsApp/payment provider yet.

## What's in the box
- `server/` — Express + `node:sqlite`; lifecycle state machine (`lifecycle.js`), mock payments + double-entry ledger, chat, host tools, safety, notifications outbox, i18n. See `server/README.md` and `server/API_CHANGES.md`.
- `web/` — Vite + React PWA, mobile-first.
- `design/` — visual kit (logo, icons, procedural covers, patterns) and `DESIGN.md`.
- `shared/` — brand, contact masking (`mask.js`), i18n.
- `SPEC.md` — the build spec; `docs/LESSONS.md` — what similar apps got wrong.

## Core rules baked in
1. Interest first, money last: nothing is charged until the minimum is reached.
2. Chat opens when enough people are **Sure**; only Sure members + host are in it.
3. Missed minimum at the decision deadline → host policy: auto-cancel + full refund / extend (max 2) / run anyway.
4. Host-configurable caution deposit, refund tiers, approval, women-only, gender-ratio cap, waitlist with claim window.
5. Deposit refunded on check-in; forfeited on no-show per host rule.
6. Safety: verified-host tiers, masked contacts, report/block, SOS, share-plan link, women-only events.

## Known gaps (honest list)
No real payments/OTP/WhatsApp; payments hold nothing (see `docs/LESSONS.md` and the compliance notes in `SPEC.md` — use a licensed aggregator's marketplace product, get a CA/lawyer to review RBI/GST/DPDP points); SQLite single-process (production needs Postgres row locks); Telugu/Kannada copy is machine-written and needs native review; WhatsApp ignores SVG `og:image` (needs PNG rasteriser); uploads on local disk; persona/expert feedback so far is **simulated** — validate with real users.
