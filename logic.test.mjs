import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMeal, totals, weekPayload, mealPrompt, reviewPrompt } from './logic.js';

test('parses fenced JSON and clamps bad numbers', () => {
  const m = parseMeal('```json\n{"items":[{"name":"egg","qty":2,"protein_g":12.6,"kcal":155},{"name":"x","qty":-1,"protein_g":"a","kcal":3}],"tip":"ok"}\n```');
  assert.equal(m.items.length, 2);
  assert.deepEqual(m.items[1], { name: 'x', qty: 1, protein_g: 0, kcal: 3 });
  assert.equal(m.tip, 'ok');
});

test('rejects answers without items', () => { assert.throws(() => parseMeal('{"tip":"x"}')); });

test('totals add up', () => {
  assert.deepEqual(totals([{ items: [{ protein_g: 10.4, kcal: 100 }, { protein_g: 20, kcal: 50 }] }]), { protein: 30, kcal: 150 });
});

test('weekly payload keeps 7 days and drops free text', () => {
  const today = new Date('2026-11-27T12:00:00Z');
  const entries = [
    { day: '2026-11-27', text: 'secret note', at: '12:00', items: [{ name: 'egg', qty: 2, protein_g: 12, kcal: 150 }] },
    { day: '2026-11-21', text: 'x', items: [{ name: 'tofu', qty: 1, protein_g: 20, kcal: 180 }] },
    { day: '2026-11-20', text: 'old', items: [{ name: 'old', qty: 1, protein_g: 1, kcal: 1 }] },
  ];
  const w = weekPayload(entries, today);
  assert.deepEqual(w.map((d) => d.day), ['2026-11-21', '2026-11-27']);
  const s = JSON.stringify(w);
  assert.ok(!s.includes('secret') && !s.includes('12:00') && !s.includes('old'));
});

test('prompts carry goal and stay short', () => {
  assert.match(mealPrompt('x'.repeat(5000), 120, 30), /120 g/);
  assert.ok(mealPrompt('x'.repeat(5000), 120, 30).length < 1200);
  assert.match(reviewPrompt([], 100), /100 g/);
});

import { parseReceipt, needsCloud, namesOnly, leftLabel, CONFIDENT } from './logic.js';
test('receipt: parse, confidence clamp, bad date dropped', () => {
  const r = parseReceipt('```json\n{"store":"Kimbap Cafe","date":"2026-11-30","items":[{"name":"tuna kimbap","qty":2,"protein_g":18.4,"kcal":640}],"confidence":1.7}\n```');
  assert.equal(r.store, 'Kimbap Cafe'); assert.equal(r.date, '2026-11-30'); assert.equal(r.confidence, 1); assert.equal(r.items[0].protein_g, 18.4);
  assert.equal(parseReceipt('{"store":"x","date":"30/11","items":[],"confidence":0.2}').date, '');
});
test('receipt: only unsure on-device reads go to the cloud, and only names leave', () => {
  const r = { confidence: CONFIDENT - 0.1, items: [{ name: 'bibimbap', qty: 1, protein_g: 20, kcal: 600 }] };
  assert.equal(needsCloud(r, 'ON_DEVICE'), true);
  assert.equal(needsCloud({ ...r, confidence: 0.9 }, 'ON_DEVICE'), false);
  assert.equal(needsCloud(r, 'IN_CLOUD'), false);
  assert.deepEqual(namesOnly(r.items), [{ name: 'bibimbap', qty: 1 }]);
  assert.equal(leftLabel('ON_DEVICE', false, 1), 'nothing left this device');
  assert.equal(leftLabel('ON_DEVICE', true, 2), '2 item names sent to the cloud');
  assert.match(leftLabel('IN_CLOUD', false, 1), /photo read in the cloud/);
});

import { tipLine, money } from './logic.js';
test('kick: tip vs protein — printed tip, missing tip (18%), no-tip currency', () => {
  const items = [{ name: 'cheeseburger', protein_g: 30, price: 16 }, { name: 'fries', protein_g: 4, price: 6 }, { name: 'soda', protein_g: 0, price: 4 }];
  assert.equal(tipLine({ items, currency: '$', tip: 6, subtotal: 26 }), 'Tip $6 = $0.18 per gram of protein (34 g).');
  assert.equal(tipLine({ items, currency: '$', tip: 0, subtotal: 0 }), 'An 18% tip would be $4.68, $0.14 for every gram of protein.');
  assert.equal(tipLine({ items, currency: '₩', tip: 0 }), 'No tip here. 34 g of protein, ₩0 in tips.');
  assert.equal(tipLine({ items: [{ name: 'soda', protein_g: 0, price: 4 }], currency: '$', tip: 2 }), '$2 tip for 0 g of protein.');
  assert.equal(money(1234.4, '$'), '$1,234');
});
test('receipt: tip, subtotal and currency are kept', () => {
  const r = parseReceipt('{"store":"s","currency":"$","subtotal":26,"tip":6,"items":[{"name":"soda","qty":1,"price":4,"protein_g":0,"kcal":140}],"confidence":0.9}');
  assert.equal(r.currency, '$'); assert.equal(r.tip, 6); assert.equal(r.subtotal, 26); assert.equal(r.items[0].price, 4);
});
