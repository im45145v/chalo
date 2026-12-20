import test from 'node:test';
import assert from 'node:assert/strict';
import { maskSensitive } from '../../shared/mask.js';

const HIDDEN = [
  'call 9876543210', '+91 98765 43210', '+91-9876543210', '98765-43210', '98765.43210', '9_8_7_6_5_4_3_2_1_0', '9.8.7.6.5.4.3.2.1.0', '9 8 7 6 5 4 3 2 1 0',
  'nine eight seven six five four three two one zero', 'Nine Eight Seven Six Five Four Three Two One Zero',
  '९८७६५४३२१०', '٩٨٧٦٥٤٣٢١٠', '９８７６５４３２１０', '9️⃣8️⃣7️⃣6️⃣5️⃣4️⃣3️⃣2️⃣1️⃣0️⃣',
  'whatsapp me on 98765 four three 2 1 0', 'nau aath saat chhe paanch char teen do ek shunya', 'नौ आठ सात छह पांच चार तीन दो एक शून्य',
  'double nine 8765 4321 0', '098765 43210', '080 4123 4567', '080-41234567', '(080) 4123 4567', '98 76 54 32 10', '987 654 3210',
  'pay x@ybl', 'upi: rahul99@okhdfcbank', 'rahul at paytm', 'rahul (at) oksbi', 'name @ ybl', 'me@example.com', 'upi://pay?pa=x@ybl&pn=Foo',
  'wa.me/919876543210', 'https://wa.me/919876543210?text=hi', 'http://t.me/foo_bar', 'chat.whatsapp.com/AbCdEf123', 'api.whatsapp.com/send?phone=919876543210',
];
const SAFE = ['₹1,500', 'Price ₹1,500 only', '₹12,50,000 budget', '7:30 am', '7:30-9:00 pm', '10:00 to 12:30', '12/05/2026', '12-05-2026', '12.05.2026', '2026-05-12', 'min 4 seats',
  'Sat 12 Jan 2026 5 PM', 'meet @ 7pm', 'Rs. 12345678', '6-8 pm', 'Batch of 20 people', 'do not do that, sat down', 'trek 2024', 'Open for ages 18-45', 'Back by 6.30 pm, 2 breaks of 15 min', 'Max 12 seats, 3 hrs', 'see you at the café!'];

for (const t of HIDDEN) test(`mask hides: ${t}`, () => { const r = maskSensitive(t); assert.ok(r.masked, t); assert.match(r.text, /hidden/); assert.ok(!/9876543210|98765|rahul99|x@ybl|919876543210/.test(r.text), r.text); });
for (const t of SAFE) test(`mask keeps: ${t}`, () => { const r = maskSensitive(t); assert.equal(r.masked, false, r.text); assert.equal(r.text, t); });

test('mask replaces only the contact, keeps the rest', () => {
  assert.equal(maskSensitive('whatsapp me on 98765 four three 2 1 0 after 6pm').text, 'whatsapp me on [number hidden] after 6pm');
  assert.equal(maskSensitive('Cost ₹1,500, call 9876543210 or mail a@b.in').text, 'Cost ₹1,500, call [number hidden] or mail [UPI/email hidden]');
  assert.deepEqual(maskSensitive('wa.me/91999 and 98765 43210').kinds.sort(), ['link', 'phone']);
});
