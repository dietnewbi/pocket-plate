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
