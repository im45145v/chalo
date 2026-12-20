# Chalo design system (v0.1)

Warm zine/sticker: cream paper, ink outlines, hard shadows, block-print dots, a chai-cup mascot. Friendly, never corporate, never dating-app glossy.

## Assets (design/kit)
`logo.svg`, `logo-dark.svg`, `logo-mark.svg`, `app-icon-512.svg`, `app-icon-maskable-512.svg` (wordmark is outlined; no font needed). `icons/*.svg` (35, 32px grid, 2px stroke `currentColor`, flat palette fills). `covers.js` (`coverSvg`). `empty-states/*.svg`. `patterns.css` (tokens + utilities). Fonts for preview only in `design/fonts`.

## Tokens
Cream #FFF4E0, paper #FFFBF2, ink #1F1A17, orange #FF5A1F, haldi #FFC21A, teal #0E8F8A, gulabi #F2548B, leaf #2F9E5B, mehendi #7A8B3A, error #D7263D. Dark: bg #14110F, card #1E1A17, text #F5EBDD, accent #FF7A3D.
Text-safe variants (AA): `--accent-text` #B33A0A, `--teal-text` #0A6B67, `--error-text` #B81F33, `--text-muted` #5E5249 (dark versions in CSS).

## Spacing, shape
4 / 8 / 12 / 16 / 24 / 32 / 48. Cards radius 16, 2px ink border, shadow 3px 3px 0 ink. Buttons and chips are pills. One tilted sticker per screen (-3deg or 2.5deg), nothing else rotated.

## Type scale (Baloo 2 display, Noto Sans body)
Display 32/1.1 800 · H2 24/1.15 800 · H3 20/1.2 800 · Body 16/1.55 400 · Small 14/1.5 400/600 · Caption 12 (not for time, place or money). Baloo 2 has Latin and Devanagari but no Kannada or Telugu, so the stack falls back to Noto Sans Kannada and Telugu (Hyderabad/Bangalore). Load the Telugu/Kannada files lazily only when language is set; Telugu and Kannada glyphs are tall, so keep line-height at 1.6 or more for those scripts.

## Rules
- Tap targets 44px minimum, 48px for primary buttons. Keyboard focus: 3px teal outline, offset 3px.
- Contrast: body 4.5:1, large 3:1. White on orange fails (3.1). Use ink on orange. Orange and teal are fills or icons; use the `-text` tokens for text. Contrast table in `preview.html` is computed.
- Never rely on colour alone: sure/maybe dots differ by fill pattern, women-only has a label.
- Motion: transform and opacity only, 250ms max, one orchestrated moment per screen (e.g. confetti on "Pakka"). Everything stops under `prefers-reduced-motion`. No looping animation except skeletons.
- Critical info (time, place, money, refund rule) is plain English, 16px or larger, never inside an illustration.
- Covers are decorative: always give the card a real text title; the SVG has `role="img"` and a category label.
- Icons carry meaning from category colour plus doodle; use one icon style per screen.

## Microcopy tone
Warm friend who plans well. Short, specific, active. Hinglish for feelings, English for facts.
1. Confirmed: "Pakka! Aap in ho."
2. Progress: "3 aa gaye, 3 aur chahiye. Dost ko bulao?"
3. Chat opens: "Squad ready hai! Chat khul gayi."
4. Refund: "Deposit wapas: ₹200 aapke UPI mein."
5. Cancelled: "Sorry, yeh plan cancel ho gaya. Pura paisa wapas."
6. Empty: "Yahan abhi kuch nahi. Host banoge?"
7. Maybe CTA: "Interested hoon, abhi pay nahi"
8. Sure CTA: "Pakka, I'm in. Pay ₹800"
9. Deadline: "Need 3 more by Fri 6 PM, else full refund."
10. Error: "Payment didn't go through. You were not charged. Try again."
11. Offline: "No internet. Your plans are saved; chat needs a connection."
12. Safety: "Group activities only. No dating, no DMs from strangers."

Greetings (NEEDS NATIVE REVIEW before use): Telugu "నమస్కారం! పదండి, ఏదైనా చేద్దాం." (Namaskaram! Padandi, edaina cheddam.) Kannada "ನಮಸ್ಕಾರ! ಬನ್ನಿ, ಏನಾದರೂ ಮಾಡೋಣ." (Namaskara! Banni, enadaru madona.) Telugu confirmed "ఖరారైంది! మీరు వచ్చేస్తున్నారు." Kannada confirmed "ಪಕ್ಕಾ! ನೀವು ಬರ್ತಾ ಇದ್ದೀರಿ."

## Never
Hearts or "match" words · swipe stack as primary UI · fake urgency, countdowns, "only 2 left" nudges · stock photos or real faces · white text on orange · text over busy covers · emoji as the only label · mixing Hinglish into prices, times, addresses or refund terms · more than one tilted sticker · neon gradients or glassmorphism · personal UPI IDs on screen · showing anyone's location.
