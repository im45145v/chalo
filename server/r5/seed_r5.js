// Round 5 demo seed (everything here is DEMO data and carries demo=1). Called at the end of seedAll.
import { uuid, DAY, HOUR } from '../util.js';
import * as E from '../events.js';
import * as L from '../lifecycle.js';
import * as INV from './invites.js';
import * as CREW from './crews.js';
import * as SER from './series.js';
import { createRequest } from './requests.js';
import './hooks.js';

const COMMUNITIES = [
  ['hitec-city-tech-parks', 'HITEC City tech parks', 'tech_park', 'hyd', 'HITEC City', 'Weekday after-work plans for the HITEC City and Madhapur tech corridor (demo community).'],
  ['gachibowli-tech-parks', 'Gachibowli tech parks', 'tech_park', 'hyd', 'Gachibowli', 'Financial District and Gachibowli office crowd: lunch-break and evening plans (demo community).'],
  ['whitefield-itpl', 'Whitefield / ITPL', 'tech_park', 'blr', 'Whitefield', 'ITPL and Whitefield offices: quick weekday plans and weekend treks (demo community).'],
  ['koramangala-cowork', 'Koramangala co-working crowd', 'coworking', 'blr', 'Koramangala', 'Freelancers and founders in Koramangala co-working spaces (demo community).'],
  ['campus-north-blr', 'Campus community: North Bangalore colleges', 'campus', 'blr', 'Malleshwaram', 'Students and recent grads around north Bangalore campuses (demo community).'],
  ['campus-hyd-central', 'Campus community: Hyderabad central campuses', 'campus', 'hyd', 'Banjara Hills', 'Students from central Hyderabad campuses (demo community).'],
  ['apartments-indiranagar', 'Indiranagar apartment communities', 'apartment', 'blr', 'Indiranagar', 'Neighbours from Indiranagar gated communities: walks, kids-free workshops, potlucks (demo community).'],
  ['apartments-kondapur', 'Kondapur apartment communities', 'apartment', 'hyd', 'Kondapur', 'Neighbours from Kondapur and Gachibowli apartment communities (demo community).'],
];

export function seedRound5(ctx, S) {
  const { NOW, at, nextDow, iso, host, hostUser, blr, hyd, mkEvent, join, pastEv, p1, e5 } = S;
  // women-hosted (self-declared female host + T2 tier)
  for (const handle of ['cubbon-run-club', 'banjara-clay']) ctx.run(`UPDATE hosts SET tier='T2' WHERE id=?`, host[handle].id);

  // communities
  for (const [slug, name, kind, city, area, desc] of COMMUNITIES) {
    const id = uuid();
    ctx.run('INSERT INTO communities(id,slug,name,kind,city_id,area,description,demo,created_at) VALUES (?,?,?,?,?,?,?,1,?)', id, slug, name, kind, city, area, desc, ctx.nowISO());
    const pool = city === 'blr' ? blr : hyd;
    pool.slice(0, 6 + (slug.length % 7)).forEach((u) => ctx.run('INSERT OR IGNORE INTO community_members(community_id,user_id,joined_at) VALUES (?,?,?)', id, u.id, ctx.nowISO()));
  }
  const tag = (title, col, comm) => ctx.run('UPDATE events SET collection=COALESCE(?,collection), community_ids=COALESCE(?,community_ids) WHERE title=?', col ? JSON.stringify(col) : null, comm ? JSON.stringify(comm) : null, title);
  tag('Nandi Hills Sunrise Trek', ['winter-sunrise-treks'], ['whitefield-itpl']);
  tag('Skandagiri Night Trek', ['winter-sunrise-treks'], null);
  tag('Board Games Night (Drop-in)', null, ['koramangala-cowork']);
  tag('Beginner Badminton Doubles', null, ['koramangala-cowork']);
  tag('Gokarna Beach Weekend (3 days)', ['long-weekends'], null);
  tag('Warangal Heritage Weekend (2 days)', ['long-weekends'], ['campus-hyd-central']);
  tag('Indiranagar Sunday Sketch Club', null, ['apartments-indiranagar']);
  tag('Malleshwaram Dosa & Filter Coffee Crawl', null, ['campus-north-blr']);

  // festival / seasonal events (demo dates are simply "soon"; the shelf logic is driven by calendar.json)
  const fest = (handle, f, col, comm) => { const e = mkEvent(handle, f); ctx.run('UPDATE events SET collection=?, community_ids=? WHERE id=?', JSON.stringify(col), comm ? JSON.stringify(comm) : null, e.id); return e; };
  fest('hyd-heritage-walks', { title: 'Old City Irani Chai & Iftar-style Evening Walk', category: 'food', emoji: '🫖', gradient: ['#FFC21A', '#FF5A1F'], starts: nextDow(5, 17, 30, 3), hours: 2.5, area: 'Charminar', coord: { lat: 17.3616, lng: 78.4747 },
    venue: 'Charminar lanes', meeting: 'Outside Charminar Bus Stop, near the flower sellers', description: 'Irani chai, haleem-season snacks and stories of the Old City. Vegetarian options on request.', vibes: ['beginner-friendly', 'introvert-friendly'], price: 400, min: 5, max: 12 }, ['ramzan-chai-walks'], null);
  fest('banjara-clay', { title: 'Sankranti Kite & Til-Gud Meetup', category: 'craft', emoji: '🪁', gradient: ['#FFC21A', '#2F9E5B'], starts: nextDow(0, 16, 0, 4), hours: 2, area: 'Jubilee Hills', venue: 'Rooftop near Road 36', meeting: 'Rooftop terrace, Road 36 Jubilee Hills, ring the second bell',
    description: 'Decorate and fly kites, til-gud and chikki on the rooftop. Kites provided.', vibes: ['beginner-friendly'], price: 300, min: 6, max: 16 }, ['sankranti'], null);
  fest('clay-and-co', { title: 'Ugadi Pachadi & Rangoli Workshop', category: 'workshop', emoji: '🌿', gradient: ['#2F9E5B', '#FFC21A'], starts: nextDow(6, 11, 0, 4), hours: 2.5, area: 'Jayanagar', venue: 'Clay & Co Studio', meeting: 'Clay & Co Studio, 2nd floor above the bookshop, 4th Block Jayanagar',
    description: 'Make ugadi pachadi (six tastes) and a rangoli. Vegetarian.', vibes: ['beginner-friendly', 'no-icebreakers'], price: 450, min: 6, max: 14 }, ['ugadi'], ['apartments-indiranagar']);
  fest('ananthagiri-treks', { title: 'Ananthagiri Winter Sunrise Trek', category: 'trek', emoji: '🌅', gradient: ['#FFC21A', '#0E8F8A'], starts: nextDow(6, 4, 30, 3), hours: 4, area: 'Gachibowli', coord: { lat: 17.3, lng: 77.8 }, dlat: 0, venue: 'Ananthagiri Hills', meeting: 'Ananthagiri forest gate, 2 km before the viewpoint',
    description: 'Cold-morning trail to a misty viewpoint. 1 guide per 8 people, first-aid kit carried.', difficulty: 'easy', vibes: ['beginner-friendly'], price: 650, min: 6, max: 14, set: { emergency_contact: 'Host (shared in chat after confirmation)' } }, ['winter-sunrise-treks'], null);

  // weekday micro-plans (<= 120 min), office-zone tagged
  const MICRO = [
    ['hitec-city-tech-parks', 'ananthagiri-treks', 'Lunch-break Walk & Chai at Durgam Cheruvu', 'food', '🚶', 1, 13, 0.75, 'HITEC City', 'HITEC City tech park', 0, 'Durgam Cheruvu lake entrance, near the cable bridge view point'],
    ['hitec-city-tech-parks', 'banjara-clay', 'After-office Doodling Hour', 'craft', '✏️', 2, 18, 1.25, 'HITEC City', 'HITEC City tech park', 150, 'Cafe on the ground floor of the Mindspace tower road, seats by the window'],
    ['gachibowli-tech-parks', 'hyd-heritage-walks', 'Evening Board Games at the Financial District', 'games', '🎲', 3, 18, 1.5, 'Gachibowli', 'Gachibowli Financial District', 100, 'Game cafe opposite the Financial District food court'],
    ['whitefield-itpl', 'rohan-trails', '45-min Sunset Walk near ITPL', 'sports', '🌇', 4, 18, 0.75, 'Whitefield', 'Whitefield ITPL', 0, 'Gate 2 of the park behind the ITPL main road'],
    ['koramangala-cowork', 'game-night-kora', 'Co-working Break: Speed Chess & Chai', 'games', '♟️', 2, 17, 1, 'Koramangala', 'Koramangala co-working', 100, 'Cafe next to the 5th Block co-working space, corner table'],
    ['koramangala-cowork', 'cubbon-run-club', 'After-work 5k Easy Run', 'sports', '🏃', 3, 18, 1, 'Koramangala', 'Koramangala co-working', 0, 'Jogging track gate, Koramangala indoor stadium road'],
  ];
  for (const [comm, handle, title, cat, emoji, dow, hr, hours, area, zone, price, meeting] of MICRO) {
    const e = mkEvent(handle, { title, category: cat, emoji, gradient: ['#0E8F8A', '#FFC21A'], starts: nextDow(dow, hr, 0, 1), hours, area, venue: area, meeting, description: 'A short weekday plan that fits around work. Come straight from the office. (demo)', vibes: ['beginner-friendly', 'introvert-friendly'], price, min: 4, max: 10 });
    ctx.run('UPDATE events SET micro_plan=1, duration_min=?, office_zone=?, community_ids=? WHERE id=?', Math.round(hours * 60), zone, JSON.stringify([comm]), e.id);
    join(e, e.city_id === 'blr' ? blr : hyd, 3, 'maybe', 14);
  }

  // more completed events so one host (clay-and-co) crosses the reliability sample threshold; the rest stay "New host"
  pastEv('Candle Making Evening', 21, 'clay-and-co', blr.slice(10, 17), []);
  pastEv('Block Printing Basics', 28, 'clay-and-co', blr.slice(12, 20), blr.slice(30, 31));
  pastEv('Terrarium Workshop', 35, 'clay-and-co', blr.slice(14, 22), []);
  for (const u of blr.slice(20, 25)) ctx.run('INSERT OR IGNORE INTO host_follows(host_id,user_id,created_at) VALUES (?,?,?)', host['clay-and-co'].id, u.id, ctx.nowISO());

  // crew: three people from the sunrise-yoga event mutually picked each other
  ctx.run('INSERT OR IGNORE INTO would_meet_again VALUES (?,?,?,?)', p1.id, blr[22].id, blr[20].id, ctx.nowISO());
  ctx.run('INSERT OR IGNORE INTO would_meet_again VALUES (?,?,?,?)', p1.id, blr[21].id, blr[22].id, ctx.nowISO());
  ctx.run('INSERT OR IGNORE INTO would_meet_again VALUES (?,?,?,?)', p1.id, blr[22].id, blr[21].id, ctx.nowISO());
  const crews = CREW.offerCrews(ctx, L.getEvent(ctx, p1.id));
  if (crews[0]) { CREW.acceptCrew(ctx, blr[20], crews[0], 'Sunrise Yoga crew'); CREW.acceptCrew(ctx, blr[21], crews[0]); }

  // bring-one: one redeemed invite, one open invite on the food walk
  const base = 'http://localhost:3001';
  const inv = INV.createInvite(ctx, blr[18], L.getEvent(ctx, e5.id), base);
  const guest = blr[39], out = L.registerInterest(ctx, guest, e5.id, { state: 'maybe', bypassVisibility: true });
  INV.applyInvite(ctx, guest, L.getEvent(ctx, e5.id), inv.token);
  INV.createInvite(ctx, blr[19], L.getEvent(ctx, e5.id), base);

  // series: 4 weekly Saturday runs, first two published; plus mark the existing sketch-club rows as a real series
  const sk = ctx.get(`SELECT series_id FROM events WHERE title='Indiranagar Sunday Sketch Club' LIMIT 1`);
  if (sk?.series_id) {
    ctx.run('INSERT OR IGNORE INTO event_series(id,host_id,title,freq,count,auto_confirm,created_at) VALUES (?,?,?,?,?,0,?)', sk.series_id, host['clay-and-co'].id, 'Indiranagar Sunday Sketch Club', 'weekly', 3, ctx.nowISO());
    ctx.all('SELECT id FROM events WHERE series_id=? ORDER BY starts_at', sk.series_id).forEach((e, i) => ctx.run(`UPDATE events SET series_index=?, series_state='published' WHERE id=?`, i + 1, e.id));
  }
  const s0 = nextDow(6, 6, 30, 9);
  const made = SER.createSeries(ctx, host['cubbon-run-club'], hostUser['cubbon-run-club'], { freq: 'weekly', count: 4, title: 'Saturday Easy Run & Chai (series)', category: 'sports', city_id: 'blr', area: 'Cubbon Park', meeting_point: 'Cubbon Park, Bandstand entrance',
    starts_at: s0.toISOString(), duration_min: 90, min_seats: 4, max_seats: 12, price_paise: 0, vibe_tags: ['beginner-friendly', 'introvert-friendly'], description: 'Easy-pace run followed by chai. Weekly; hold your spot for the next four. (demo)', difficulty: 'easy' });
  made.events.forEach((e) => ctx.run('UPDATE events SET demo=1 WHERE id=?', e.id));
  for (const e of made.events.slice(0, 2)) E.publishEvent(ctx, L.getEvent(ctx, e.id), hostUser['cubbon-run-club'].id);
  SER.holdSpots(ctx, blr[3], made.series.id, 2);

  // thanks (private) after the yoga event
  ctx.run('INSERT OR IGNORE INTO thanks(id,event_id,from_user,to_key,to_user,sticker,reveal,created_at) VALUES (?,?,?,?,?,?,0,?)', uuid(), p1.id, blr[21].id, blr[20].id, blr[20].id, 'chai', ctx.nowISO());
  ctx.run('INSERT OR IGNORE INTO thanks(id,event_id,from_user,to_key,to_host,sticker,reveal,created_at) VALUES (?,?,?,?,?,?,1,?)', uuid(), p1.id, blr[22].id, 'host:' + host['clay-and-co'].id, host['clay-and-co'].id, 'haldi', ctx.nowISO());

  // plan requests: 8 per city, from different people, with +1s
  const REQS = {
    blr: [['Sunrise yoga on a terrace', 'sports', 'Indiranagar', 'weekend', 400], ['Pottery for beginners after work', 'craft', 'Koramangala', 'weekday_evening', 1000], ['Quiet board games, no mingling games', 'games', 'HSR Layout', 'weekend', 300],
      ['Night sky stargazing trip', 'trek', 'Whitefield', 'weekend', 1200], ['Filter coffee and sketch walk', 'workshop', 'Jayanagar', 'any', 300], ['Street food crawl in Shivajinagar', 'food', null, 'weekend', 600],
      ['Beginner badminton for women', 'sports', 'Koramangala', 'weekday_evening', 250], ['Open mic for first timers', 'music', 'Indiranagar', 'weekend', 200]],
    hyd: [['Irani chai and Old City walk', 'food', 'Charminar', 'weekend', 400], ['Sunday cycling around Gandipet', 'sports', 'Gachibowli', 'weekend', 300], ['Pottery date-free, just clay', 'craft', 'Banjara Hills', 'any', 1200],
      ['Pickleball for beginners', 'sports', 'Madhapur', 'weekday_evening', 300], ['Weekend trek near Ananthagiri', 'trek', null, 'weekend', 700], ['Chess and chai evenings', 'games', 'Kondapur', 'weekday_evening', 150],
      ['Calligraphy workshop', 'workshop', 'Jubilee Hills', 'weekend', 800], ['Lunch-break yoga in HITEC City', 'sports', 'HITEC City', 'weekday', 200]],
  };
  for (const city of ['blr', 'hyd']) {
    const pool = city === 'blr' ? blr : hyd;
    REQS[city].forEach(([title, category, area, kind, price], i) => {
      const u = pool[(i * 3 + 2) % pool.length];
      const rq = createRequest(ctx, u, { title, category, city_id: city, area: area || undefined, when_window: { kind }, max_price: price }, { demo: true });
      for (let k = 0; k < (i * 2 + 1) % 7; k++) ctx.run('INSERT OR IGNORE INTO plan_request_plusones(request_id,user_id,created_at) VALUES (?,?,?)', rq.id, pool[(i * 5 + k * 4 + 7) % pool.length].id, ctx.nowISO());
    });
  }
}
