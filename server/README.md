# Chalo API (prototype backend)

Node 22 + Express 5 + built-in `node:sqlite`. No native deps.

```
npm install
npm start            # http://localhost:3001 , seeds demo data on first run (server/data/chalo.sqlite)
npm test             # node:test, in-memory DB
npm run seed         # wipe + reseed
DB_PATH=:memory: npm start    # throwaway DB
```
Env: `UPLOAD_DIR` (photos; default server/uploads), `TRUST_PROXY`, `SEED_DEMO=0`, `OTP_PROVIDER=console` (prod pilot; random OTP printed to stdout), `REQUEST_LOG=1`, `PORT` (3001), `DB_PATH`, `DEV_TOOLS=1` (opt-in; forced off when NODE_ENV=production or HOST is non-local; `npm start`/`npm run dev` set it locally), `OTP_CODE` (123456), `MOCK_PAYMENTS=0` disables the mock webhook route, `MOCK_WEBHOOK_SECRET` (else random at boot; header `X-Mock-Secret`), `PUBLIC_URL` (base for og:image/canonical).

Layout: `lifecycle.js` (ALL state transitions, seat counting, refunds, sweeper), `payments.js` (MockPaymentProvider + double-entry ledger), `events.js` (validation/publish/clone), `chat.js`, `serializers.js` (privacy boundary), `routes.js`, `seed.js`, `db.js` (schema).

Full endpoint list and shapes: see `API_CHANGES.md` (additions) and `/SPEC.md` (base contract).

Quick tour:
```
curl -s localhost:3001/api/events?city=hyd\&lat=17.44\&lng=78.37\&radius_km=10\&sort=distance
curl -s -XPOST localhost:3001/api/dev/login-as -H 'content-type: application/json' -d '{"phone":"9000001001"}'
```
Known gaps: single process (sync SQLite serialises writes; in Postgres use `SELECT ... FOR UPDATE` on the event row), mock payments only, polling chat, photo uploads are stored on local disk (move to S3/R2 before scale), WhatsApp/SMS are queued to `outbound_messages` only, no real SMS.
