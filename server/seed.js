// Demo seed: Bangalore + Hyderabad. Everything here is DEMO data: fake people, fake phones (90000xxxxx), no photos.
import { wipeDb } from './db.js';
import { seedCities, CITIES } from './cities.js';
import { insertEventRaw, defaultCover } from './events.js';
import * as L from './lifecycle.js';
import * as CH from './chat.js';
import { avatarFor } from './serializers.js';
import { uuid, istMidnight, istDow, DAY, HOUR } from './util.js';
import { seedRound5 } from './r5/seed_r5.js';

const FEMALE = ['Ananya S', 'Priya R', 'Meera N', 'Kavya H', 'Divya M', 'Sneha P', 'Ishita B', 'Neha K', 'Aishwarya V', 'Pooja T', 'Shreya G', 'Lakshmi D', 'Tanvi J', 'Nandini A', 'Riya C', 'Swati L', 'Deepa W', 'Harini Q', 'Sana F', 'Fatima Z', 'Gayathri O', 'Mansi Y', 'Bhavna E', 'Rekha U', 'Tara I', 'Zoya X', 'Anjali B'];
const MALE = ['Rohan M', 'Arjun K', 'Karthik S', 'Vikram R', 'Aditya N', 'Rahul P', 'Siddharth V', 'Nikhil G', 'Varun T', 'Manish D', 'Sandeep J', 'Abhishek A', 'Harsh C', 'Pranav L', 'Akash W', 'Imran Q', 'Faisal H', 'Naveen F', 'Suresh O', 'Gautam Z', 'Yash Y', 'Dev E', 'Kabir U', 'Tejas I', 'Mohit X', 'Ravi B', 'Sameer K', 'Ajay M'];

export function seedAll(ctx, { reset = false } = {}) {
  if (reset) { wipeDb(ctx.db); ctx.clearStmts(); }
  if (ctx.get('SELECT COUNT(*) n FROM users').n > 0) return { skipped: true };
  const NOW = ctx.nowMs(), T0 = istMidnight(NOW);
  const at = (off, hr, min = 0) => new Date(T0 + off * DAY + hr * HOUR + min * 60000);
  const nextDow = (dow, hr, min = 0, minOff = 2) => { let off = (dow - istDow(NOW) + 7) % 7; if (off < minOff) off += 7; return at(off, hr, min); };
  const iso = (d) => d.toISOString();
  const endAfter = (d, h) => new Date(d.getTime() + h * HOUR);
  const dl = (start) => iso(new Date(Math.max(start.getTime() - 48 * HOUR, NOW + 3 * HOUR) > start.getTime() - 2 * HOUR ? start.getTime() - 2 * HOUR : Math.max(start.getTime() - 48 * HOUR, NOW + 3 * HOUR)));

  seedCities(ctx);
  const mkUser = (phone, name, gender, extra = {}) => {
    const id = uuid();
    ctx.run('INSERT INTO users(id,phone,name,gender,dob,avatar,bio,language,is_admin,verified,demo,city_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
      id, '+91' + phone, name, gender, extra.dob || `199${(phone % 9)}-0${1 + (phone % 9)}-1${phone % 9}`, JSON.stringify(avatarFor(name)), extra.bio || null, 'en', extra.admin ? 1 : 0, extra.verified ? 1 : 0, 1, extra.city || 'blr', ctx.nowISO());
    return ctx.get('SELECT * FROM users WHERE id=?', id);
  };
  mkUser('9000000001', 'Admin Demo', 'other', { admin: true, verified: true });

  const HOSTS = [
    ['9000000011', 'Rohan Gowda', 'male', 'rohan-trails', 'Trail Tribe BLR (demo)', 'T2', 1, 'blr', 'Weekend treks around Bangalore. Small groups, proper safety briefing.', 98],
    ['9000000012', 'Meera Nair', 'female', 'clay-and-co', 'Clay & Co (demo)', 'T1', 1, 'blr', 'Pottery and craft studio sessions in Jayanagar.', 100],
    ['9000000013', 'Arjun Kamath', 'male', 'food-walks-blr', 'Arjun\'s Food Walks (demo)', 'T1', 1, 'blr', 'Eat your way through old Bangalore.', 96],
    ['9000000014', 'Sid Verma', 'male', 'game-night-kora', 'Koramangala Game Night (demo)', 'T0', 0, 'blr', 'Board games, no pressure.', 100],
    ['9000000015', 'Kabir Rao', 'male', 'indie-open-mic', 'Indie Open Mic Collective (demo)', 'T1', 1, 'blr', 'Monthly open mic for first-timers and regulars.', 94],
    ['9000000016', 'Divya Menon', 'female', 'cubbon-run-club', 'Cubbon Run Club (demo)', 'T1', 1, 'blr', 'Run, walk, chai. All paces welcome.', 100],
    ['9000000021', 'Srikanth Reddy', 'male', 'ananthagiri-treks', 'Ananthagiri Treks HYD (demo)', 'T2', 1, 'hyd', 'Sunrise treks near Hyderabad.', 97],
    ['9000000022', 'Farah Khan', 'female', 'banjara-clay', 'Banjara Clay Studio (demo)', 'T1', 1, 'hyd', 'Pottery in Banjara Hills.', 100],
    ['9000000023', 'Imtiaz Ali', 'male', 'hyd-heritage-walks', 'Hyderabad Heritage Walks (demo)', 'T1', 1, 'hyd', 'Old City stories, Irani chai, no rush.', 99],
  ];
  const host = {}, hostUser = {};
  for (const [ph, name, g, handle, dn, tier, ver, city, bio, rel] of HOSTS) {
    const u = mkUser(ph, name, g, { verified: !!ver, city });
    const id = uuid();
    ctx.run('INSERT INTO hosts(id,user_id,handle,display_name,bio,city_id,verified,tier,reliability_score,demo,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', id, u.id, handle, dn, bio, city, ver, tier, rel, 1, ctx.nowISO());
    host[handle] = ctx.get('SELECT * FROM hosts WHERE id=?', id); hostUser[handle] = u;
  }
  // Demo users: 40 Bangalore + 15 Hyderabad, alternating gender
  const users = [];
  for (let i = 0; i < 55; i++) {
    const g = i % 2 === 0 ? 'female' : 'male';
    const name = (g === 'female' ? FEMALE : MALE)[Math.floor(i / 2) % 27];
    const city = i < 40 ? 'blr' : 'hyd';
    users.push(mkUser(String(city === 'blr' ? 9000001001 + i : 9000002001 + (i - 40)), name, i % 17 === 16 ? 'other' : g, { city, verified: i % 3 === 0 }));
  }
  const blr = users.slice(0, 40), hyd = users.slice(40);
  const females = (pool) => pool.filter((u) => u.gender === 'female'), males = (pool) => pool.filter((u) => u.gender === 'male');

  const COORD = (city, area) => CITIES.find((c) => c.id === city).areas.find((a) => a.name.startsWith(area));
  const mkEvent = (handle, f) => {
    const c = f.coord || COORD(host[handle].city_id, f.area);
    const starts = f.starts, ends = f.ends || endAfter(starts, f.hours || 3);
    const ev = insertEventRaw(ctx, {
      status: 'published', demo: 1, host_id: host[handle].id, city_id: host[handle].city_id, lat: c.lat + (f.dlat || 0), lng: c.lng + (f.dlng || 0),
      ...f.set, title: f.title, description: f.description, category: f.category, kind: f.kind || 'group_threshold', itinerary: f.itinerary || [],
      cover: defaultCover(f.category, f.emoji, f.gradient), area: f.area, venue_name: f.venue, meeting_point: f.meeting, maps_link: f.maps || null,
      starts_at: iso(starts), ends_at: iso(ends), difficulty: f.difficulty || null, what_to_bring: f.bring || null, rain_plan: f.rain || null, vibe_tags: f.vibes || [],
      inclusions: f.incl || [], exclusions: f.excl || [], price_paise: f.price * 100, min_seats: f.min, max_seats: f.max,
      decision_deadline: f.deadline || dl(starts), published_at: ctx.nowISO(),
    });
    return ev;
  };
  const join = (ev, pool, n, state, skip = 0) => {
    let done = 0;
    for (const u of pool.slice(skip)) {
      if (done >= n) break;
      const out = L.registerInterest(ctx, u, ev.id, { state, bypassVisibility: true });
      if (out.paymentOrder) L.handleWebhook(ctx, { idempotency_key: 'seed:' + out.paymentOrder.order_id, order_id: out.paymentOrder.order_id, outcome: 'success' });
      done++;
    }
  };
  const ago = (min) => new Date(NOW - min * 60000).toISOString();
  const say = (ev, lines) => {
    const room = ctx.get('SELECT * FROM chat_rooms WHERE event_id=?', ev.id);
    for (const [uid, body, mins, type = 'text', pin] of lines) {
      const mid = uuid();
      ctx.run('INSERT INTO messages(id,room_id,user_id,type,body,client_msg_id,created_at) VALUES (?,?,?,?,?,?,?)', mid, room.id, uid, type, body, 'seed-' + mid.slice(0, 8), ago(mins));
      if (pin) ctx.run('UPDATE chat_rooms SET pinned_message_id=? WHERE id=?', mid, room.id);
    }
    return room;
  };
  const hu = (h) => hostUser[h].id;

  // ===== Bangalore =====
  const e1 = mkEvent('rohan-trails', { title: 'Nandi Hills Sunrise Trek', category: 'trek', emoji: '🌄', gradient: ['#FFC21A', '#F2548B'], starts: nextDow(6, 4, 0), hours: 5, area: 'Whitefield', coord: { lat: 13.3702, lng: 77.6835 },
    venue: 'Nandi Hills, Chikkaballapur', meeting: 'Nandi Hills main gate parking, near the ticket counter', maps: 'https://maps.google.com/?q=Nandi+Hills+gate',
    description: 'Start in the dark, reach the top for sunrise, chai and maggi at the viewpoint. Easy paved climb, good for first-timers. We carpool from Hebbal.',
    itinerary: [{ time: '3:30 AM', text: 'Meet at Hebbal flyover, carpool' }, { time: '5:00 AM', text: 'Start the climb' }, { time: '6:15 AM', text: 'Sunrise + chai' }, { time: '8:30 AM', text: 'Back down, breakfast' }],
    difficulty: 'easy', bring: 'Torch, light jacket, 1L water, comfortable shoes', rain: 'Rescheduled to next weekend if heavy rain', vibes: ['beginner-friendly', 'introvert-friendly'],
    incl: ['Guide', 'First-aid kit'], excl: ['Breakfast', 'Fuel share'], price: 799, min: 6, max: 15, set: { emergency_contact: 'Rohan (host): shared in chat after confirmation', waiver_required: 1, min_policy: 'extend' } });
  join(e1, blr, 2, 'sure', 0); join(e1, blr, 1, 'maybe', 2);

  const e2 = mkEvent('rohan-trails', { title: 'Skandagiri Night Trek', category: 'trek', emoji: '🌙', gradient: ['#1F1A17', '#0E8F8A'], starts: nextDow(5, 23, 0), hours: 8, area: 'Whitefield', coord: { lat: 13.4146, lng: 77.6811 },
    venue: 'Skandagiri / Kalavara Durga', meeting: 'Skandagiri base camp gate, Papagni Mutt road', maps: 'https://maps.google.com/?q=Skandagiri+base',
    description: 'Moderate night climb to catch the sea of clouds. Host approval required so we can check fitness and experience. Headlamp mandatory. Strictly no alcohol.',
    itinerary: [{ time: '10:30 PM', text: 'Meet at Hebbal, carpool' }, { time: '1:00 AM', text: 'Start climb' }, { time: '5:30 AM', text: 'Summit + sunrise' }, { time: '9:00 AM', text: 'Back down, breakfast' }],
    difficulty: 'moderate', bring: 'Headlamp, 2L water, trekking shoes, warm layer, ID', rain: 'Cancelled with full refund if forecast is bad', vibes: ['18+'], incl: ['Guide', 'Permits', 'First-aid'], excl: ['Food'],
    price: 1499, min: 8, max: 12, set: { join_mode: 'approval', emergency_contact: 'Rohan: emergency number shared with confirmed members', waiver_required: 1, age_min: 18, min_policy: 'auto_cancel_refund', difficulty: 'moderate' } });
  for (const u of blr.slice(4, 7)) {
    L.registerInterest(ctx, u, e2.id, { state: 'sure', bypassVisibility: true });
    const reg = ctx.get('SELECT * FROM registrations WHERE event_id=? AND user_id=?', e2.id, u.id);
    L.approveRegistration(ctx, hostUser['rohan-trails'], reg.id, true); L.registerInterest(ctx, u, e2.id, { state: 'sure', bypassVisibility: true });
  }
  L.registerInterest(ctx, blr[8], e2.id, { state: 'maybe', bypassVisibility: true }); L.approveRegistration(ctx, hostUser['rohan-trails'], ctx.get('SELECT id FROM registrations WHERE event_id=? AND user_id=?', e2.id, blr[8].id).id, true);
  L.registerInterest(ctx, blr[9], e2.id, { state: 'sure', bypassVisibility: true }); L.registerInterest(ctx, blr[10], e2.id, { state: 'maybe', bypassVisibility: true }); // pending approval

  const e3 = mkEvent('clay-and-co', { title: 'Pottery Wheel for Beginners', category: 'craft', emoji: '🏺', gradient: ['#FF5A1F', '#FFC21A'], starts: at(4, 11), hours: 3, area: 'Jayanagar',
    venue: 'Clay & Co Studio, 4th Block', meeting: 'Clay & Co Studio, 2nd floor above the bookshop, 4th Block Jayanagar', maps: 'https://maps.google.com/?q=Jayanagar+4th+Block',
    description: 'Learn to centre clay and pull up a small bowl on the wheel. Everything you make is fired and ready for pickup in 2 weeks. Apron and tea provided.',
    itinerary: [{ time: '11:00', text: 'Intro + wedging' }, { time: '11:30', text: 'Wheel practice' }, { time: '13:00', text: 'Glazing + chai' }], difficulty: 'easy', bring: 'Clothes you do not mind getting muddy; short nails help',
    vibes: ['beginner-friendly', 'no-icebreakers'], incl: ['Clay', 'Firing', 'Apron', 'Tea'], price: 1200, min: 5, max: 8, set: { deadline_locked: 0 } });
  join(e3, blr, 5, 'sure', 10); join(e3, blr, 2, 'maybe', 15);
  const r3 = say(e3, [
    [hu('clay-and-co'), 'Welcome everyone! Studio is on the 2nd floor, look for the clay-coloured door. Parking is on the side lane.', 180, 'announcement', true],
    [blr[10].id, 'Can I bring a friend next time? Super excited', 150], [hu('clay-and-co'), 'Yes, next batch we open plus-ones. Wear old clothes today!', 140],
    [blr[11].id, 'Should I bring anything?', 90], [blr[12].id, 'Apron is provided I think', 85]]);
  CH.postMessage(ctx, r3.id, blr[13], { body: 'DM me on 98450 12345 or pay at rahul@okaxis for the carpool', client_msg_id: 'seed-mask-1' });

  const e4 = mkEvent('clay-and-co', { title: 'Glass Bending Evening', category: 'craft', emoji: '🔥', gradient: ['#F2548B', '#FFC21A'], starts: at(5, 16), hours: 2.5, area: 'Indiranagar',
    venue: 'Studio Lumen, 12th Main', meeting: 'Studio Lumen, 12th Main Indiranagar, ring the bell for the glass lab', description: 'Bend neon-style glass tubes into your own word or shape. Refundable caution deposit holds your seat; you get it back when you check in.',
    difficulty: 'easy', bring: 'Closed shoes, tie your hair back', vibes: ['beginner-friendly'], incl: ['Materials', 'Safety gear'], price: 1800, min: 4, max: 8,
    set: { deposit_mode: 'fixed', deposit_amount: 30000, no_show_rule: 'forfeit', refund_tiers: JSON.stringify([{ hours_before: 24, refund_pct: 100 }, { hours_before: 6, refund_pct: 50 }]) } });
  join(e4, blr, 2, 'sure', 14); join(e4, blr, 2, 'maybe', 17);

  const e5 = mkEvent('food-walks-blr', { title: 'Malleshwaram Dosa & Filter Coffee Crawl', category: 'food', emoji: '🥞', gradient: ['#FFC21A', '#FF5A1F'], starts: nextDow(0, 8, 30), hours: 3, area: 'Malleshwaram',
    venue: 'Starts at 8th Cross', meeting: 'Outside Malleshwaram Sampige Road metro station, Gate 1', description: 'Five iconic stops, tiny portions, big stories. Pay at each stop directly (about 400 total). Vegetarian-friendly.',
    vibes: ['introvert-friendly', 'beginner-friendly'], price: 600, min: 6, max: 8, incl: ['Guide', 'Two tastings'], excl: ['Other food'], set: { first_timer_buddy: 1 } });
  join(e5, blr, 8, 'sure', 18); join(e5, blr, 3, 'sure', 28);
  say(e5, [[hu('food-walks-blr'), 'Full house! Please arrive 5 min early, we start sharp at 8:30.', 200, 'announcement', true], [blr[18].id, 'Cant wait, first time doing a food crawl', 120]]);

  const e6 = mkEvent('game-night-kora', { title: 'Board Games Night (Drop-in)', category: 'games', emoji: '🎲', gradient: ['#0E8F8A', '#2F9E5B'], kind: 'open_dropin', starts: new Date(NOW + 5 * HOUR), hours: 3, area: 'Koramangala',
    venue: 'Meeple Cafe, 5th Block', meeting: 'Meeple Cafe, 5th Block Koramangala, we have the corner table', description: 'Catan, Codenames, Carcassonne and more. Casual, we teach everything. Order your own food.', vibes: ['beginner-friendly', 'introvert-friendly'],
    price: 200, min: 4, max: 10, deadline: iso(new Date(NOW + 3 * HOUR)), set: { min_policy: 'run_anyway' } });
  join(e6, blr, 2, 'sure', 20); join(e6, blr, 2, 'maybe', 25);

  const e7 = mkEvent('indie-open-mic', { title: 'Open Mic Night: First Timers Welcome', category: 'music', emoji: '🎤', gradient: ['#F2548B', '#7A3FF2'], kind: 'open_dropin', starts: at(2, 19, 30), hours: 3, area: 'Indiranagar',
    venue: 'The Humming Tree annex', meeting: 'Annex stage entrance, behind the main bar, 12th Main Indiranagar', description: 'Sing, strum, recite or just listen. 5-minute slots. Sign up in the chat after you confirm.', vibes: ['introvert-friendly', 'beginner-friendly'],
    price: 150, min: 2, max: 40, set: { chat_mode: 'announcement_only' } });
  join(e7, blr, 12, 'sure', 12);
  const r7 = say(e7, [[hu('indie-open-mic'), 'Slot list opens Thursday. Reply to the poll to pick your slot time. Chat is host-only to keep it clean.', 300, 'announcement', true]]);
  const spam = ctx.get('SELECT id FROM messages WHERE room_id=? ORDER BY seq DESC LIMIT 1', r7.id);

  const e8 = mkEvent('cubbon-run-club', { title: "Women's Sunday Run & Chai at Cubbon Park", category: 'sports', emoji: '🏃‍♀️', gradient: ['#F2548B', '#0E8F8A'], kind: 'recurring_series', starts: nextDow(0, 6, 30), hours: 2, area: 'Cubbon Park',
    venue: 'Cubbon Park, Bandstand', meeting: 'Cubbon Park Bandstand, near the Sampangi Rama Nagar side gate', description: 'A women-only easy 5K at everyone\'s pace, then chai. Walkers welcome. Led by a certified coach.',
    difficulty: 'easy', vibes: ['women-only', 'beginner-friendly'], price: 0, min: 6, max: 15, set: { gender_rule: 'women_only', recurring_rule: JSON.stringify({ freq: 'weekly', count: 8 }) } });
  join(e8, females(blr), 4, 'sure', 0); join(e8, females(blr), 2, 'maybe', 4);

  // past events with reviews
  const pastEv = (title, daysAgo, handle, attendees, noShow) => {
    const s = new Date(NOW - daysAgo * DAY);
    const ev = insertEventRaw(ctx, { status: 'completed', demo: 1, host_id: host[handle].id, city_id: 'blr', lat: 12.93, lng: 77.58, title, description: 'A past demo event.', category: 'craft', cover: defaultCover('craft', '🧘', ['#2F9E5B', '#FFC21A']), area: 'Jayanagar',
      venue_name: 'Rooftop studio', meeting_point: 'Rooftop studio, Jayanagar 4th Block', starts_at: s.toISOString(), ends_at: endAfter(s, 2).toISOString(), price_paise: 50000, min_seats: 5, max_seats: 12, decision_deadline: new Date(s - 2 * DAY).toISOString(), published_at: new Date(s - 9 * DAY).toISOString() });
    const now = ctx.nowISO();
    for (const u of attendees) ctx.run(`INSERT INTO registrations(id,event_id,user_id,state,seats,qr_token,checked_in_at,created_at,updated_at) VALUES (?,?,?,'attended',1,?,?,?,?)`, uuid(), ev.id, u.id, uuid().slice(0, 16), s.toISOString(), now, now);
    for (const u of noShow) ctx.run(`INSERT INTO registrations(id,event_id,user_id,state,seats,qr_token,created_at,updated_at) VALUES (?,?,?,'no_show',1,?,?,?)`, uuid(), ev.id, u.id, uuid().slice(0, 16), now, now);
    const room = L.ensureRoom(ctx, ev);
    ctx.run('UPDATE chat_rooms SET archived=1, archive_at=? WHERE id=?', new Date(s.getTime() + DAY).toISOString(), room.id);
    return ev;
  };
  const p1 = pastEv('Sunrise Yoga on a Rooftop', 6, 'clay-and-co', blr.slice(20, 28), blr.slice(28, 29));
  pastEv('Hand-building 101 (Clay)', 14, 'clay-and-co', blr.slice(24, 31), []);
  const REV = ['Loved it, very well organised', 'Great vibe, would come again', 'Host was lovely and punctual', 'Perfect for beginners', 'A bit crowded but fun', 'Met some great people'];
  blr.slice(20, 26).forEach((u, i) => ctx.run('INSERT INTO reviews(id,event_id,user_id,rating,text,created_at) VALUES (?,?,?,?,?,?)', uuid(), p1.id, u.id, i === 4 ? 3 : 5 - (i % 2), REV[i], ctx.nowISO()));
  for (const [a, b] of [[20, 21], [22, 23], [20, 22]]) { ctx.run('INSERT INTO would_meet_again VALUES (?,?,?,?)', p1.id, blr[a].id, blr[b].id, ctx.nowISO()); if (a !== 20 || b !== 22) ctx.run('INSERT INTO would_meet_again VALUES (?,?,?,?)', p1.id, blr[b].id, blr[a].id, ctx.nowISO()); }

  const e10 = mkEvent('cubbon-run-club', { title: 'Lalbagh Sketching Walk', category: 'workshop', emoji: '🌳', gradient: ['#2F9E5B', '#FFC21A'], starts: at(6, 7), hours: 2.5, area: 'Jayanagar', coord: { lat: 12.9507, lng: 77.5848 },
    venue: 'Lalbagh Botanical Garden', meeting: 'Lalbagh West Gate, near the flower clock', description: 'Slow walk and pencil sketching. Bring any notebook. No skill needed.', vibes: ['introvert-friendly', 'no-icebreakers', 'beginner-friendly'], price: 0, min: 5, max: 12 });
  join(e10, blr, 1, 'sure', 30);

  const e11 = mkEvent('rohan-trails', { title: 'Gokarna Beach Weekend (3 days)', category: 'trek', emoji: '🏖️', gradient: ['#0E8F8A', '#FFC21A'], kind: 'multi_day', starts: at(20, 18), ends: at(23, 10), area: 'Whitefield', coord: { lat: 14.55, lng: 74.32 },
    venue: 'Gokarna, Uttara Kannada', meeting: 'KSRTC Bus Stand Majestic, Platform 12 (night bus)', description: 'Beach hopping from Om Beach to Paradise Beach. Night bus there and back. Stay in a shared beach hostel.', difficulty: 'moderate',
    vibes: ['18+'], incl: ['Bus', 'Hostel', 'Guide'], excl: ['Food', 'Activities'], price: 6500, min: 8, max: 14, deadline: iso(at(17, 18)), set: { deposit_mode: 'percent', deposit_amount: 20, deposit_cap: 150000, min_policy: 'extend' } });
  ctx.run('INSERT INTO event_sessions VALUES (?,?,?,?,?)', uuid(), e11.id, 'Day 1: Night bus', iso(at(20, 18)), iso(at(21, 6)));
  ctx.run('INSERT INTO event_sessions VALUES (?,?,?,?,?)', uuid(), e11.id, 'Day 2: Beach hopping', iso(at(21, 8)), iso(at(21, 20)));
  ctx.run('INSERT INTO event_sessions VALUES (?,?,?,?,?)', uuid(), e11.id, 'Day 3: Sunrise + bus back', iso(at(22, 5)), iso(at(23, 10)));
  join(e11, blr, 3, 'sure', 32); join(e11, blr, 4, 'maybe', 35);

  mkEvent('clay-and-co', { title: 'Sourdough 1:1 with Meera', category: 'workshop', emoji: '🍞', gradient: ['#FFC21A', '#7A8B3A'], kind: 'one_to_one', starts: at(9, 10), hours: 2.5, area: 'Jayanagar', venue: 'Meera\'s home kitchen',
    meeting: 'Address shared after booking: Jayanagar 3rd Block', description: 'A private lesson: starter, shaping, baking. Take home a loaf and your own starter.', vibes: ['beginner-friendly'], price: 800, min: 1, max: 1 });
  const e13 = mkEvent('food-walks-blr', { title: 'Founders\' Filter Coffee Hour (invite link)', category: 'food', emoji: '☕', gradient: ['#7A8B3A', '#FF5A1F'], starts: at(8, 8, 30), hours: 1.5, area: 'Indiranagar', venue: 'Third Wave style cafe',
    meeting: 'Corner table at Brew Room, 100ft Road', description: 'Unlisted gathering, share the link with people you trust. Early-stage builders, no pitching.', vibes: ['introvert-friendly'], price: 0, min: 4, max: 8, set: { visibility: 'unlisted' } });
  join(e13, blr, 1, 'sure', 36);
  const e14 = mkEvent('game-night-kora', { title: 'Beginner Badminton Doubles', category: 'sports', emoji: '🏸', gradient: ['#0E8F8A', '#FFC21A'], kind: 'recurring_series', starts: at(3, 20), hours: 2, area: 'Koramangala',
    venue: 'Indoor courts, 80ft Road', meeting: 'Reception of the indoor court complex, 80ft Road Koramangala', description: 'Friendly rotating doubles, rackets available. We balance the group so everyone gets games. First-timer buddy available.',
    vibes: ['beginner-friendly'], price: 250, min: 4, max: 8, set: { first_timer_buddy: 1, max_pct_men: 60, icebreakers: JSON.stringify(['Whats your best shot?', 'Which sport did you play in school?']) } });
  join(e14, males(blr), 3, 'sure', 5); join(e14, females(blr), 2, 'sure', 6);

  // ===== Hyderabad =====
  const h1 = mkEvent('ananthagiri-treks', { title: 'Ananthagiri Hills Sunrise Trek', category: 'trek', emoji: '⛰️', gradient: ['#2F9E5B', '#FFC21A'], starts: nextDow(6, 4, 30), hours: 5, area: 'Gachibowli', coord: { lat: 17.3039, lng: 77.8808 },
    venue: 'Ananthagiri Hills, Vikarabad', meeting: 'Vikarabad Ananthagiri Temple parking', description: 'Forest trail to the viewpoint with a sea of mist in winter. Easy-moderate, 6 km round trip.', difficulty: 'easy', vibes: ['beginner-friendly'], price: 899, min: 6, max: 14, set: { waiver_required: 1 } });
  join(h1, hyd, 3, 'sure', 0); join(h1, hyd, 2, 'maybe', 3);
  const h2 = mkEvent('banjara-clay', { title: 'Banjara Hills Pottery Evening', category: 'craft', emoji: '🏺', gradient: ['#FF5A1F', '#F2548B'], starts: at(4, 17), hours: 2.5, area: 'Banjara Hills', venue: 'Banjara Clay Studio, Road 12',
    meeting: 'Banjara Clay Studio, Road No. 12, ground floor garden entrance', description: 'Hand-building and wheel basics. Refundable deposit.', vibes: ['beginner-friendly'], price: 1500, min: 4, max: 8,
    set: { deposit_mode: 'fixed', deposit_amount: 20000 } });
  join(h2, hyd, 1, 'sure', 4); join(h2, hyd, 3, 'maybe', 5);
  const h3 = mkEvent('banjara-clay', { title: 'Gachibowli Board Game Night', category: 'games', emoji: '♟️', gradient: ['#0E8F8A', '#2F9E5B'], starts: at(2, 19), hours: 3, area: 'Gachibowli', venue: 'Dice & Dosa cafe',
    meeting: 'Dice & Dosa cafe, DLF Road, Gachibowli', description: 'Strategy and party games, snacks at your own cost.', vibes: ['beginner-friendly', 'introvert-friendly'], price: 100, min: 4, max: 10 });
  join(h3, hyd, 4, 'sure', 6); say(h3, [[hu('banjara-clay'), 'Squad ready! Cafe has parking behind the building.', 60, 'announcement', true], [hyd[6].id, 'I will bring Catan', 40]]);
  mkEvent('hyd-heritage-walks', { title: 'Old City Heritage Walk + Irani Chai', category: 'food', emoji: '🕌', gradient: ['#FFC21A', '#F2548B'], starts: nextDow(0, 7, 0), hours: 3, area: 'Charminar', venue: 'Charminar',
    meeting: 'Charminar, east side steps near the Laad Bazaar entrance', description: 'Walk from Charminar through Laad Bazaar to Irani cafes, with stories and history.', vibes: ['beginner-friendly'], price: 500, min: 5, max: 12 });
  join(ctx.get(`SELECT * FROM events WHERE title LIKE 'Old City%'`), hyd, 2, 'sure', 8); join(ctx.get(`SELECT * FROM events WHERE title LIKE 'Old City%'`), hyd, 2, 'maybe', 10);
  const h5 = mkEvent('ananthagiri-treks', { title: 'Hussain Sagar Sunset Cycling', category: 'sports', emoji: '🚲', gradient: ['#F2548B', '#FFC21A'], starts: at(3, 17, 30), hours: 2, area: 'Secunderabad', venue: 'Necklace Road', meeting: 'Necklace Road, Jal Vihar end, bicycle stand',
    description: 'Easy loop around Hussain Sagar. Bring your own cycle or rent one at the stand.', vibes: ['beginner-friendly'], price: 0, min: 6, max: 12 });
  join(h5, hyd, 2, 'sure', 11); join(h5, hyd, 1, 'maybe', 13);
  const h6 = mkEvent('hyd-heritage-walks', { title: 'Jubilee Hills Open Mic', category: 'music', emoji: '🎸', gradient: ['#7A3FF2', '#F2548B'], starts: at(5, 19), hours: 3, area: 'Jubilee Hills', venue: 'The Loft, Road 36',
    meeting: 'The Loft, Road No. 36 Jubilee Hills, second floor', description: 'Acoustic open mic for first timers.', vibes: ['introvert-friendly'], price: 200, min: 4, max: 30 });
  join(h6, hyd, 1, 'sure', 0);
  const h7 = mkEvent('banjara-clay', { title: 'Kondapur Dine-Out: Biryani Showdown', category: 'food', emoji: '🍛', gradient: ['#FFC21A', '#FF5A1F'], starts: at(6, 20), hours: 2, area: 'Kondapur', venue: 'Restaurant TBA in chat',
    meeting: 'Paradise-style biryani place near Kondapur Botanical Garden road, table under "Chalo"', description: 'We compare three biryanis and vote. Pay your own bill.', vibes: ['introvert-friendly'], price: 0, min: 6, max: 8 });
  join(h7, hyd, 3, 'sure', 3); join(h7, hyd, 3, 'maybe', 6);
  const h8 = mkEvent('hyd-heritage-walks', { title: "Women's Sunday Brunch (Madhapur)", category: 'food', emoji: '🥂', gradient: ['#F2548B', '#FFC21A'], starts: nextDow(0, 11), hours: 2.5, area: 'Madhapur', venue: 'Brunch cafe, Madhapur',
    meeting: 'Cafe Aroma, Image Gardens Road Madhapur', description: 'Women-only brunch to meet new people over good food. Refundable deposit.', vibes: ['women-only', 'introvert-friendly'], price: 700, min: 6, max: 10,
    set: { gender_rule: 'women_only', deposit_mode: 'fixed', deposit_amount: 25000 } });
  join(h8, females(hyd), 3, 'sure', 0); join(h8, females(hyd), 2, 'maybe', 3);

  // ===== Round 3 additions: women-friendly pottery, introvert-friendly Hyderabad, multi-day, recurring series =====
  const wp = mkEvent('clay-and-co', { title: "Women's Pottery Circle: Indiranagar", category: 'craft', emoji: '🏺', gradient: ['#F2548B', '#FF5A1F'], starts: at(3, 11, 30), hours: 2.5, area: 'Indiranagar',
    venue: 'Clay & Co Indiranagar corner studio', meeting: 'Clay & Co pop-up studio, 2nd floor, 12th Main Indiranagar (look for the blue door)',
    description: 'A calm women-only pottery morning. Hand-building and a little wheel time, chai on the terrace. No icebreaker games: just clay, music and company if you want it.',
    difficulty: 'easy', bring: 'Old clothes, hair tie', vibes: ['women-only', 'introvert-friendly', 'no-icebreakers', 'beginner-friendly'], incl: ['Clay', 'Firing', 'Apron', 'Chai'], price: 1400, min: 4, max: 8,
    set: { gender_rule: 'women_only' } });
  join(wp, females(blr), 3, 'sure', 6); join(wp, females(blr), 1, 'maybe', 14);
  const wp2 = mkEvent('banjara-clay', { title: 'Slow Sunday Pottery (women-friendly)', category: 'craft', emoji: '🪴', gradient: ['#FFC21A', '#F2548B'], starts: nextDow(0, 16, 0, 3), hours: 2.5, area: 'Jubilee Hills',
    venue: 'Banjara Clay, Jubilee Hills garden studio', meeting: 'Banjara Clay garden studio, Road No. 36 Jubilee Hills, green gate',
    description: 'Small batch (max 8), mostly women, relaxed pace. Great for first-timers and anyone who wants to make something without small talk.',
    difficulty: 'easy', vibes: ['women-friendly', 'introvert-friendly', 'no-icebreakers', 'beginner-friendly'], incl: ['Clay', 'Firing', 'Tea'], price: 1300, min: 4, max: 8 });
  join(wp2, females(hyd), 2, 'sure', 2); join(wp2, hyd, 1, 'maybe', 9);
  const iq1 = mkEvent('hyd-heritage-walks', { title: 'Quiet Sketch & Chai Evening', category: 'workshop', emoji: '✏️', gradient: ['#0E8F8A', '#FFC21A'], starts: at(2, 17, 30), hours: 2, area: 'Madhapur',
    venue: 'Chai Bar, Image Gardens Road', meeting: 'Chai Bar, Image Gardens Road Madhapur, back garden tables', description: 'Sketch what you see, share only if you want to. Pencils and paper provided.',
    vibes: ['introvert-friendly', 'no-icebreakers', 'beginner-friendly'], incl: ['Paper', 'Pencils', 'Chai'], price: 250, min: 4, max: 10 });
  join(iq1, hyd, 3, 'sure', 7); join(iq1, hyd, 2, 'maybe', 10);
  const iq2 = mkEvent('banjara-clay', { title: 'Jigsaw & Filter Coffee Meetup', category: 'games', emoji: '🧩', gradient: ['#7A8B3A', '#FFC21A'], starts: at(4, 11), hours: 2.5, area: 'Banjara Hills',
    venue: 'Cafe Lumiere, Road 1', meeting: 'Cafe Lumiere, Road No. 1 Banjara Hills, long table by the window', description: 'A shared 1000-piece jigsaw and good coffee. Talk or do not, both are fine.',
    vibes: ['introvert-friendly', 'no-icebreakers'], price: 0, min: 4, max: 8 });
  join(iq2, hyd, 2, 'sure', 12); join(iq2, hyd, 1, 'maybe', 14);
  const md = mkEvent('hyd-heritage-walks', { title: 'Warangal Heritage Weekend (2 days)', category: 'trek', emoji: '🛕', gradient: ['#FF5A1F', '#7A8B3A'], kind: 'multi_day', starts: at(14, 6), ends: at(15, 20), area: 'Secunderabad', coord: { lat: 17.9689, lng: 79.5941 },
    venue: 'Warangal Fort + Ramappa Temple', meeting: 'Secunderabad Railway Station, main entrance (morning train)', description: 'Two days of forts, stepwells and Ramappa temple. Train out, shared stay in a heritage guesthouse, train back.',
    difficulty: 'easy', vibes: ['18+', 'introvert-friendly'], incl: ['Train tickets', 'Guesthouse', 'Guide'], excl: ['Meals'], price: 4200, min: 6, max: 12, deadline: iso(at(10, 18)),
    set: { deposit_mode: 'percent', deposit_amount: 20, deposit_cap: 100000, min_policy: 'extend' } });
  ctx.run('INSERT INTO event_sessions VALUES (?,?,?,?,?)', uuid(), md.id, 'Day 1: Train + Fort', iso(at(14, 6)), iso(at(14, 21)));
  ctx.run('INSERT INTO event_sessions VALUES (?,?,?,?,?)', uuid(), md.id, 'Day 2: Ramappa + return', iso(at(15, 7)), iso(at(15, 20)));
  join(md, hyd, 3, 'sure', 14); join(md, hyd, 2, 'maybe', 18);
  const seriesId = uuid(), sk1 = nextDow(0, 10, 0, 2);
  [0, 7, 14].forEach((add, i) => {
    const se = mkEvent('clay-and-co', { title: 'Indiranagar Sunday Sketch Club', category: 'workshop', emoji: '🎨', gradient: ['#F2548B', '#0E8F8A'], kind: 'recurring_series', starts: new Date(sk1.getTime() + add * DAY), hours: 2, area: 'Indiranagar',
      venue: 'Brew Room garden', meeting: 'Brew Room, 100ft Road Indiranagar, garden tables', description: `Weekly sketch club, session ${i + 1} of 3. Come to one or all three. No pressure to share your work.`,
      vibes: ['introvert-friendly', 'no-icebreakers', 'beginner-friendly'], price: 200, min: 4, max: 10, set: { series_id: seriesId, recurring_rule: JSON.stringify({ freq: 'weekly', count: 3 }) } });
    if (i === 0) { join(se, blr, 3, 'sure', 24); join(se, blr, 1, 'maybe', 27); } else if (i === 1) join(se, blr, 2, 'maybe', 30);
  });

  // follows + one open report
  for (const u of blr.slice(0, 6)) ctx.run('INSERT OR IGNORE INTO host_follows(host_id,user_id,created_at) VALUES (?,?,?)', host['clay-and-co'].id, u.id, ctx.nowISO());
  for (const u of blr.slice(6, 10)) ctx.run('INSERT OR IGNORE INTO host_follows(host_id,user_id,created_at) VALUES (?,?,?)', host['rohan-trails'].id, u.id, ctx.nowISO());
  ctx.run('INSERT INTO reports(id,reporter_id,target_type,target_id,reason,created_at) VALUES (?,?,?,?,?,?)', uuid(), blr[2].id, 'message', spam.id, 'Looks like a promo/spam message', ctx.nowISO());
  ctx.run('INSERT INTO reports(id,reporter_id,target_type,target_id,reason,created_at) VALUES (?,?,?,?,?,?)', uuid(), blr[3].id, 'event', e6.id, 'Venue address unclear', ctx.nowISO());
  seedRound5(ctx, { NOW, at, nextDow, iso, host, hostUser, blr, hyd, mkEvent, join, pastEv, p1, e5 });
  // Make seeded transitions bring statuses in sync (e.g. confirmed events)
  L.sweep(ctx);
  return { seeded: true, events: ctx.get('SELECT COUNT(*) n FROM events').n, users: ctx.get('SELECT COUNT(*) n FROM users').n };
}
