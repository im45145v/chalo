import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS cities(id TEXT PRIMARY KEY, name TEXT NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL, areas TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users(
  id TEXT PRIMARY KEY, phone TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  gender TEXT CHECK(gender IN ('female','male','other')), dob TEXT, avatar TEXT, bio TEXT,
  language TEXT DEFAULT 'en', is_admin INTEGER DEFAULT 0, verified INTEGER DEFAULT 0, demo INTEGER DEFAULT 0,
  city_id TEXT, home_lat REAL, home_lng REAL, notify_radius_km INTEGER, prefs TEXT, gender_verified INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, last_used_at TEXT);
CREATE TABLE IF NOT EXISTS hosts(
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), handle TEXT UNIQUE NOT NULL,
  display_name TEXT NOT NULL, bio TEXT, city_id TEXT, verified INTEGER DEFAULT 0,
  tier TEXT DEFAULT 'T0' CHECK(tier IN ('T0','T1','T2')), reliability_score INTEGER DEFAULT 100,
  cover TEXT, demo INTEGER DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS host_members(host_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT DEFAULT 'cohost', PRIMARY KEY(host_id,user_id));
CREATE TABLE IF NOT EXISTS host_follows(host_id TEXT NOT NULL, user_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(host_id,user_id));
CREATE TABLE IF NOT EXISTS events(
  id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, host_id TEXT NOT NULL REFERENCES hosts(id),
  title TEXT NOT NULL, description TEXT, itinerary TEXT, category TEXT NOT NULL
    CHECK(category IN ('trek','craft','food','workshop','games','music','sports')),
  kind TEXT NOT NULL DEFAULT 'group_threshold'
    CHECK(kind IN ('group_threshold','recurring_series','one_to_one','open_dropin','multi_day')),
  cover TEXT, photos TEXT, city_id TEXT, area TEXT, venue_name TEXT, meeting_point TEXT, maps_link TEXT, lat REAL, lng REAL,
  starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, difficulty TEXT, what_to_bring TEXT, rain_plan TEXT,
  vibe_tags TEXT, inclusions TEXT, exclusions TEXT,
  price_paise INTEGER NOT NULL DEFAULT 0, min_seats INTEGER NOT NULL, max_seats INTEGER NOT NULL,
  join_mode TEXT NOT NULL DEFAULT 'auto' CHECK(join_mode IN ('auto','approval')),
  visibility TEXT NOT NULL DEFAULT 'public' CHECK(visibility IN ('public','unlisted')), share_token TEXT,
  decision_deadline TEXT NOT NULL, min_policy TEXT NOT NULL DEFAULT 'auto_cancel_refund'
    CHECK(min_policy IN ('auto_cancel_refund','extend','run_anyway')), extensions_used INTEGER NOT NULL DEFAULT 0,
  deposit_mode TEXT NOT NULL DEFAULT 'none' CHECK(deposit_mode IN ('none','fixed','percent')),
  deposit_amount INTEGER NOT NULL DEFAULT 0, deposit_cap INTEGER NOT NULL DEFAULT 0,
  refund_tiers TEXT, no_show_rule TEXT NOT NULL DEFAULT 'forfeit' CHECK(no_show_rule IN ('forfeit','refund')),
  gender_rule TEXT NOT NULL DEFAULT 'any' CHECK(gender_rule IN ('any','women_only')), require_verified_gender INTEGER NOT NULL DEFAULT 0,
  max_pct_men INTEGER, age_min INTEGER NOT NULL DEFAULT 18,
  chat_mode TEXT NOT NULL DEFAULT 'open' CHECK(chat_mode IN ('open','announcement_only')),
  first_timer_buddy INTEGER NOT NULL DEFAULT 0, icebreakers TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','confirmed','full','running','completed','cancelled')),
  recurring_rule TEXT, emergency_contact TEXT, waiver_required INTEGER NOT NULL DEFAULT 0,
  confirm_window_opened_at TEXT, deadline_locked INTEGER NOT NULL DEFAULT 0, force_confirmed INTEGER NOT NULL DEFAULT 0,
  cover_photo_index INTEGER, location_source TEXT, postponed_free_cancel_until TEXT, cancel_reason TEXT, deadline_extended_at TEXT, series_id TEXT, demo INTEGER DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, published_at TEXT);
CREATE INDEX IF NOT EXISTS ix_events_status ON events(status, starts_at);
CREATE TABLE IF NOT EXISTS event_sessions(id TEXT PRIMARY KEY, event_id TEXT NOT NULL, label TEXT, starts_at TEXT NOT NULL, ends_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS event_cohosts(event_id TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY(event_id,user_id));
CREATE TABLE IF NOT EXISTS registrations(
  id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES events(id), user_id TEXT NOT NULL REFERENCES users(id),
  state TEXT NOT NULL CHECK(state IN ('maybe','sure','waitlist','pending_approval','cancelled','no_show','attended','rejected','refunded')),
  seats INTEGER NOT NULL DEFAULT 1, answers TEXT, qr_token TEXT UNIQUE NOT NULL,
  payment_due_at TEXT, waitlist_at TEXT, claim_expires_at TEXT, checked_in_at TEXT, buddy_opt_in INTEGER DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(event_id,user_id));
CREATE INDEX IF NOT EXISTS ix_reg_event ON registrations(event_id, state);
CREATE TABLE IF NOT EXISTS payments(
  id TEXT PRIMARY KEY, registration_id TEXT NOT NULL, user_id TEXT NOT NULL, event_id TEXT NOT NULL,
  order_id TEXT UNIQUE NOT NULL, amount_paise INTEGER NOT NULL, kind TEXT NOT NULL DEFAULT 'deposit',
  status TEXT NOT NULL CHECK(status IN ('created','captured','failed','refunded','forfeited')),
  refunded_paise INTEGER NOT NULL DEFAULT 0, forfeited_paise INTEGER NOT NULL DEFAULT 0,
  idempotency_key TEXT UNIQUE NOT NULL, provider TEXT NOT NULL DEFAULT 'mock', created_at TEXT NOT NULL, captured_at TEXT);
CREATE TABLE IF NOT EXISTS webhook_events(id TEXT PRIMARY KEY, idempotency_key TEXT UNIQUE NOT NULL, payload TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ledger_entries(
  id INTEGER PRIMARY KEY AUTOINCREMENT, txn_id TEXT NOT NULL, account TEXT NOT NULL,
  debit_paise INTEGER NOT NULL DEFAULT 0, credit_paise INTEGER NOT NULL DEFAULT 0,
  event_id TEXT, user_id TEXT, memo TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS refunds(id TEXT PRIMARY KEY, payment_id TEXT NOT NULL, amount_paise INTEGER NOT NULL, reason TEXT, status TEXT NOT NULL, provider_refund_id TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS payouts(id TEXT PRIMARY KEY, host_id TEXT NOT NULL, event_id TEXT, amount_paise INTEGER NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS chat_rooms(id TEXT PRIMARY KEY, event_id TEXT UNIQUE NOT NULL, mode TEXT NOT NULL DEFAULT 'open',
  pinned_message_id TEXT, banner TEXT, archive_at TEXT, archived INTEGER NOT NULL DEFAULT 0, members_can_poll INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS chat_memberships(room_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'member',
  muted INTEGER NOT NULL DEFAULT 0, removed INTEGER NOT NULL DEFAULT 0, joined_at TEXT NOT NULL, PRIMARY KEY(room_id,user_id));
CREATE TABLE IF NOT EXISTS messages(
  seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, room_id TEXT NOT NULL, user_id TEXT,
  type TEXT NOT NULL DEFAULT 'text' CHECK(type IN ('text','system','announcement','poll')),
  body TEXT, client_msg_id TEXT, masked INTEGER NOT NULL DEFAULT 0, poll_id TEXT, created_at TEXT NOT NULL,
  UNIQUE(room_id,user_id,client_msg_id));
CREATE INDEX IF NOT EXISTS ix_msg_room ON messages(room_id, seq);
CREATE TABLE IF NOT EXISTS polls(id TEXT PRIMARY KEY, room_id TEXT NOT NULL, question TEXT NOT NULL, created_by TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS poll_options(id TEXT PRIMARY KEY, poll_id TEXT NOT NULL, label TEXT NOT NULL, pos INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS poll_votes(poll_id TEXT NOT NULL, user_id TEXT NOT NULL, option_id TEXT NOT NULL, PRIMARY KEY(poll_id,user_id));
CREATE TABLE IF NOT EXISTS reviews(id TEXT PRIMARY KEY, event_id TEXT NOT NULL, user_id TEXT NOT NULL, rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5), text TEXT, created_at TEXT NOT NULL, UNIQUE(event_id,user_id));
CREATE TABLE IF NOT EXISTS reports(id TEXT PRIMARY KEY, reporter_id TEXT NOT NULL, target_type TEXT NOT NULL,
  target_id TEXT NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', resolution TEXT, created_at TEXT NOT NULL, resolved_at TEXT);
CREATE TABLE IF NOT EXISTS blocks(blocker_id TEXT NOT NULL, blocked_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(blocker_id,blocked_id));
CREATE TABLE IF NOT EXISTS media(id TEXT PRIMARY KEY, owner_id TEXT, event_id TEXT, url TEXT, kind TEXT, bytes INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS notifications(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, type TEXT NOT NULL, title TEXT, body TEXT, event_id TEXT, data TEXT, read_at TEXT, created_at TEXT NOT NULL, template TEXT, vars TEXT, channels TEXT);
CREATE INDEX IF NOT EXISTS ix_notif_user ON notifications(user_id, created_at);
CREATE TABLE IF NOT EXISTS would_meet_again(event_id TEXT NOT NULL, from_user TEXT NOT NULL, to_user TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(event_id,from_user,to_user));
CREATE TABLE IF NOT EXISTS audit_log(id INTEGER PRIMARY KEY AUTOINCREMENT, actor TEXT, action TEXT NOT NULL, target_type TEXT, target_id TEXT, meta TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS outbound_messages(id TEXT PRIMARY KEY, user_id TEXT, notification_id TEXT, channel TEXT NOT NULL, template_id TEXT NOT NULL, vars TEXT, to_phone TEXT,
  status TEXT NOT NULL DEFAULT 'queued', created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_outbox_user ON outbound_messages(user_id, created_at);
CREATE TABLE IF NOT EXISTS event_nudges(event_id TEXT NOT NULL, kind TEXT NOT NULL, sent_at TEXT NOT NULL, PRIMARY KEY(event_id, kind));
CREATE TABLE IF NOT EXISTS trusted_contacts(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS share_links(token TEXT PRIMARY KEY, event_id TEXT NOT NULL, user_id TEXT NOT NULL, arrived_at TEXT, home_at TEXT, created_at TEXT NOT NULL, UNIQUE(event_id, user_id));
CREATE TABLE IF NOT EXISTS cohost_invites(id TEXT PRIMARY KEY, event_id TEXT NOT NULL, phone TEXT NOT NULL, user_id TEXT, invited_by TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','declined','revoked')), created_at TEXT NOT NULL, expires_at TEXT NOT NULL, UNIQUE(event_id, phone));
CREATE TABLE IF NOT EXISTS attendance_claims(id TEXT PRIMARY KEY, event_id TEXT NOT NULL, registration_id TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL, note TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','accepted','rejected')), resolved_by TEXT, created_at TEXT NOT NULL, resolved_at TEXT);
CREATE TABLE IF NOT EXISTS invites(id TEXT PRIMARY KEY, event_id TEXT NOT NULL, inviter_id TEXT NOT NULL, token TEXT UNIQUE NOT NULL, guest_user_id TEXT, redeemed_at TEXT, created_at TEXT NOT NULL, UNIQUE(event_id, inviter_id));
CREATE TABLE IF NOT EXISTS plan_requests(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, title TEXT NOT NULL, category TEXT, city_id TEXT NOT NULL, area TEXT, lat REAL, lng REAL, radius_km REAL,
  when_window TEXT, max_price_paise INTEGER, note TEXT, status TEXT NOT NULL DEFAULT 'open', crew_id TEXT, fulfilled_event_id TEXT, fulfilled_by_host TEXT, hidden INTEGER NOT NULL DEFAULT 0, demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_req_city ON plan_requests(city_id, status);
CREATE TABLE IF NOT EXISTS plan_request_plusones(request_id TEXT NOT NULL, user_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(request_id,user_id));
CREATE TABLE IF NOT EXISTS plan_request_reports(id TEXT PRIMARY KEY, request_id TEXT NOT NULL, reporter_id TEXT NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(request_id, reporter_id));
CREATE TABLE IF NOT EXISTS event_series(id TEXT PRIMARY KEY, host_id TEXT NOT NULL, title TEXT NOT NULL, freq TEXT NOT NULL, count INTEGER NOT NULL, auto_confirm INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS series_holds(series_id TEXT NOT NULL, user_id TEXT NOT NULL, holds INTEGER NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(series_id,user_id));
CREATE TABLE IF NOT EXISTS event_priority(event_id TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY(event_id,user_id));
CREATE TABLE IF NOT EXISTS event_templates(id TEXT PRIMARY KEY, host_id TEXT NOT NULL, name TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS crews(id TEXT PRIMARY KEY, name TEXT NOT NULL, source_event_id TEXT, status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS crew_members(crew_id TEXT NOT NULL, user_id TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'invited' CHECK(state IN ('invited','member','declined','left')), invited_at TEXT NOT NULL, joined_at TEXT, PRIMARY KEY(crew_id,user_id));
CREATE TABLE IF NOT EXISTS communities(id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, city_id TEXT NOT NULL, area TEXT, description TEXT, demo INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS community_members(community_id TEXT NOT NULL, user_id TEXT NOT NULL, joined_at TEXT NOT NULL, PRIMARY KEY(community_id,user_id));
CREATE TABLE IF NOT EXISTS thanks(id TEXT PRIMARY KEY, event_id TEXT NOT NULL, from_user TEXT NOT NULL, to_key TEXT NOT NULL, to_user TEXT, to_host TEXT, sticker TEXT NOT NULL, reveal INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, UNIQUE(event_id, from_user, to_key));
CREATE TABLE IF NOT EXISTS album_photos(id TEXT PRIMARY KEY, event_id TEXT NOT NULL, user_id TEXT NOT NULL, url TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, appealed INTEGER NOT NULL DEFAULT 0, restored_at TEXT);
CREATE TABLE IF NOT EXISTS album_reports(photo_id TEXT NOT NULL, reporter_id TEXT NOT NULL, reason TEXT, created_at TEXT NOT NULL, PRIMARY KEY(photo_id, reporter_id));
CREATE TABLE IF NOT EXISTS translations(source_hash TEXT NOT NULL, lang TEXT NOT NULL, text TEXT NOT NULL, provider TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(source_hash, lang));
CREATE TABLE IF NOT EXISTS verification_requests(id TEXT PRIMARY KEY, host_id TEXT NOT NULL, note TEXT, status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
  tier TEXT, decision_note TEXT, decided_by TEXT, created_at TEXT NOT NULL, decided_at TEXT);
CREATE INDEX IF NOT EXISTS ix_vreq ON verification_requests(status, created_at);
CREATE TABLE IF NOT EXISTS sim_clock(id INTEGER PRIMARY KEY CHECK(id=1), offset_ms INTEGER NOT NULL DEFAULT 0);
INSERT OR IGNORE INTO sim_clock(id, offset_ms) VALUES (1, 0);
`;

const TABLES = ['cities','users','sessions','hosts','host_members','host_follows','events','event_sessions','event_cohosts','registrations','payments','webhook_events','ledger_entries','refunds','payouts','chat_rooms','chat_memberships','messages','polls','poll_options','poll_votes','reviews','reports','blocks','media','notifications','would_meet_again','audit_log','outbound_messages','event_nudges','trusted_contacts','share_links','cohost_invites','attendance_claims','invites','plan_requests','plan_request_plusones','plan_request_reports','event_series','series_holds','event_priority','event_templates','crews','crew_members','communities','community_members','thanks','album_photos','album_reports','translations','verification_requests','sim_clock'];

function migrate(db) {
  // lightweight migrations for DB files created by older versions
  const addCol = (t, c, def) => { if (!db.prepare(`PRAGMA table_info(${t})`).all().some((x) => x.name === c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`); };
  addCol('chat_rooms', 'members_can_poll', 'INTEGER NOT NULL DEFAULT 0');
  addCol('events', 'deadline_extended_at', 'TEXT');
  addCol('events', 'cover_photo_index', 'INTEGER');
  addCol('events', 'location_source', 'TEXT');
  addCol('notifications', 'template', 'TEXT');
  addCol('notifications', 'vars', 'TEXT');
  addCol('notifications', 'channels', 'TEXT');
  addCol('sessions', 'last_used_at', 'TEXT');
  addCol('users', 'gender_verified', 'INTEGER NOT NULL DEFAULT 0');
  addCol('events', 'require_verified_gender', 'INTEGER NOT NULL DEFAULT 0');
  addCol('media', 'bytes', 'INTEGER NOT NULL DEFAULT 0');
  for (const [c, d] of [['duration_min', 'INTEGER'], ['micro_plan', 'INTEGER NOT NULL DEFAULT 0'], ['office_zone', 'TEXT'], ['collection', 'TEXT'], ['community_ids', 'TEXT'], ['early_access_until', 'TEXT'],
    ['priority_until', 'TEXT'], ['priority_from_event_id', 'TEXT'], ['series_index', 'INTEGER'], ['auto_publish_at', 'TEXT'], ['series_state', 'TEXT'], ['source_request_id', 'TEXT'], ['risk_flags', 'TEXT'], ['risk_dismissed', 'INTEGER NOT NULL DEFAULT 0']]) addCol('events', c, d);
  addCol('registrations', 'pass_code', 'TEXT');
  addCol('registrations', 'invited_by', 'TEXT'); addCol('registrations', 'pair_id', 'TEXT');
  addCol('host_follows', 'broadcasts', 'INTEGER NOT NULL DEFAULT 1'); addCol('host_follows', 'first_look', 'INTEGER NOT NULL DEFAULT 1');
  addCol('chat_rooms', 'crew_id', 'TEXT');
  addCol('album_photos', 'appealed', 'INTEGER NOT NULL DEFAULT 0'); addCol('album_photos', 'restored_at', 'TEXT');
  addCol('plan_requests', 'fulfilled_at', 'TEXT');
  const rsql = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='reports'").get()?.sql || '';
  if (/CHECK\s*\(\s*target_type/i.test(rsql)) { // older DB files: drop the CHECK so 'room' reports are allowed
    db.exec('PRAGMA foreign_keys=OFF; BEGIN; ALTER TABLE reports RENAME TO reports_old; CREATE TABLE reports(id TEXT PRIMARY KEY, reporter_id TEXT NOT NULL, target_type TEXT NOT NULL, target_id TEXT NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT \'open\', resolution TEXT, created_at TEXT NOT NULL, resolved_at TEXT); INSERT INTO reports SELECT id,reporter_id,target_type,target_id,reason,status,resolution,created_at,resolved_at FROM reports_old; DROP TABLE reports_old; COMMIT; PRAGMA foreign_keys=ON;');
  }
}

export function openDb(file = ':memory:') {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  if (file !== ':memory:') db.exec('PRAGMA journal_mode=WAL;');
  db.exec(SCHEMA);
  migrate(db);
  return db;
}
export function wipeDb(db) {
  db.exec('PRAGMA foreign_keys=OFF;');
  for (const t of TABLES) db.exec(`DROP TABLE IF EXISTS ${t};`);
  db.exec('DROP TABLE IF EXISTS sqlite_sequence;'.replace('DROP TABLE IF EXISTS sqlite_sequence;', ''));
  db.exec(SCHEMA);
  migrate(db);
  db.exec('PRAGMA foreign_keys=ON;');
}
