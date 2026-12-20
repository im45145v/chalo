# Lessons from similar products (research digest)

Evidence quality: searches were shallow and mostly Western; India-specific evidence is thin. "Verified" = seen in a source during research. Treat everything as hypotheses to test.

## Post-mortems / signals
- **IRL** (verified): shut down 2023 after a board probe found ~95% of reported users were bots; SEC fraud charges against the founder (2024). Lesson: count only confirmed attendance and repeat attendance; never buy installs; label seed data.
- **Meetup** (partly verified): organiser-fee backlash (2019 RSVP-fee test), later sale after WeWork. In Bangalore, trek hosts use listing platforms only to push users to WhatsApp (verified from host pages). Lesson: don't toll hosts; value must live inside the loop (trust, commitment, payments). India-specific decline: unverified.
- **Bumble BFF/Geneva** (verified): pivot to groups; Geneva had no revenue as of mid-2025. Lesson: choose a revenue model early.
- **Timeleft** (operating): recurring complaints of no-shows and paying when the event doesn't happen. Lesson: price commitment; refund when min not met.
- **Partiful** (success signal): no-app, link-based RSVP; text reminders. Hosts complain about "many maybes" when location is hidden until RSVP. Lesson: link-first distribution; our sure/maybe split handles the maybes explicitly.
- **StrollUp** (verified founder post-mortem): thin supply of distinct things to do, chicken-and-egg with venues, ~50% booking cancellation. Lesson: supply is the constraint; high cancellation kills commission models.
- Unverified / not used as failures: Pie, Hobbi, Sociall, Huddle, Townscript (secondary source only).

## Attendee/host pain (recurring)
No-shows; paying for events that don't happen; slow/absent refunds on cancellation (Eventbrite, BookMyShow); fake profiles; safety (esp. women, trek operators subcontracting groups); advance payments to personal UPI on Instagram (fraud pattern); convenience-fee anger; host fee anger; friends moving to private chats (retention leak).

## Decisions applied to the prototype
1. Host-configurable caution deposit, refunded on check-in, forfeited on no-show; default on for paid/outdoor.
2. Interest first, money last; auto-refund if min not met or host cancels.
3. All payments in-app (mock); never display a personal UPI ID.
4. Verified-host tiers; host history; ratings only from checked-in attendees.
5. Women-only filter, optional gender-ratio cap, public meeting points, share-plan, SOS.
6. Exact location only for confirmed (sure) members.
7. No-login browse; shareable event/host links with rich preview; WhatsApp share.
8. Minimum group size >= 4 recommended (warn host below 4); auto-cancel policy visible.
9. All-in price shown upfront; no convenience fee; platform fee = 0 in prototype.
10. Host toolkit: optional first-timer buddy, optional icebreaker prompts (off by default; "introvert-friendly / no icebreakers" tag respected), post-event "would meet again" + host-series follow.
11. Metrics: only attended / repeat-attended; demo data labelled.
