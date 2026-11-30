// Pure rules: prompts, parsing, totals, what leaves the device. No Firebase here, so node --test can run it.

export const MEAL_SCHEMA = {
  type: 'object',
  properties: {
    items: { type: 'array', items: { type: 'object', properties: {
      name: { type: 'string' }, qty: { type: 'number' }, protein_g: { type: 'number' }, kcal: { type: 'number' } },
      required: ['name', 'qty', 'protein_g', 'kcal'] } },
    tip: { type: 'string' },
  },
  required: ['items', 'tip'],
};

export function mealPrompt(text, goal, eatenSoFar) {
  return [
    'You are a nutrition logger. Split the meal below into food items.',
    'For each item give name, quantity (count), protein in grams and kcal, using typical values.',
    `The user's daily protein goal is ${goal} g and they have eaten ${Math.round(eatenSoFar)} g today before this meal.`,
    'Then give one short practical tip (max 20 words) about protein for the rest of the day.',
    'Answer only with JSON matching the schema.',
    `Meal: ${String(text).slice(0, 600)}`,
  ].join('\n');
}

export function parseMeal(raw) {
  const s = String(raw).replace(/^```(?:json)?\s*|\s*```$/g, '').trim();
  const j = JSON.parse(s);
  if (!Array.isArray(j.items)) throw new Error('no items');
  const num = (v) => (Number.isFinite(+v) && +v >= 0 ? Math.round(+v * 10) / 10 : 0);
  const items = j.items.filter((x) => x && x.name).slice(0, 20).map((x) => ({
    name: String(x.name).slice(0, 60), qty: num(x.qty) || 1, protein_g: num(x.protein_g), kcal: Math.round(num(x.kcal)) }));
  return { items, tip: String(j.tip || '').slice(0, 200) };
}

export const dayKey = (d = new Date()) => d.toISOString().slice(0, 10);

export function totals(entries) {
  let protein = 0, kcal = 0;
  for (const e of entries) for (const it of e.items) { protein += it.protein_g; kcal += it.kcal; }
  return { protein: Math.round(protein), kcal: Math.round(kcal) };
}

// Weekly review payload: only day, item names and numbers leave the device (no free text, no times).
export function weekPayload(entries, today = new Date()) {
  const from = new Date(today); from.setDate(from.getDate() - 6);
  const days = {};
  for (const e of entries) {
    if (e.day < dayKey(from) || e.day > dayKey(today)) continue;
    (days[e.day] ||= []).push(...e.items.map((i) => ({ name: i.name, qty: i.qty, protein_g: i.protein_g, kcal: i.kcal })));
  }
  return Object.keys(days).sort().map((day) => ({ day, items: days[day], ...totals([{ items: days[day] }]) }));
}

export function reviewPrompt(week, goal) {
  return [
    `Daily protein goal: ${goal} g. Here is one week of logged meals as JSON (day, items, totals).`,
    'Write a short weekly review in plain English: (1) how many days hit the goal, (2) the 2 foods that gave the most protein,',
    '(3) one pattern you notice across days, (4) two concrete swaps for next week. Max 120 words. No medical claims.',
    JSON.stringify(week),
  ].join('\n');
}

// ---- Receipts (11-30): a photo of a restaurant / store receipt is the whole input ----------------------------
// Receipts carry card digits, store, time — so the photo is read on the device. The cloud only sees item names
// when the device model is unsure (confidence below CONFIDENT), never the photo, store or date.
export const CONFIDENT = 0.6;

export const RECEIPT_SCHEMA = {
  type: 'object',
  properties: {
    store: { type: 'string' },
    date: { type: 'string' },
    currency: { type: 'string' },
    subtotal: { type: 'number' },
    tip: { type: 'number' },
    items: { type: 'array', items: { type: 'object', properties: {
      name: { type: 'string' }, qty: { type: 'number' }, price: { type: 'number' }, protein_g: { type: 'number' }, kcal: { type: 'number' } },
      required: ['name', 'qty', 'price', 'protein_g', 'kcal'] } },
    confidence: { type: 'number' },
  },
  required: ['store', 'items', 'confidence'],
};

export function receiptPrompt() {
  return [
    'This is a photo of a food receipt (restaurant, cafe, convenience store or grocery), in any language.',
    'List only the food and drink items that were bought: name in English (short), quantity, and typical protein (g) and kcal for that portion.',
    'price = the line price as printed (number only, for that line). currency = the currency symbol or code printed (e.g. ₩, $, €), "" if none.',
    'subtotal = food subtotal before tax and tip (number, 0 if not printed). tip = tip or gratuity amount if printed or handwritten (number), else 0.',
    'Skip totals, tax, card numbers, discounts and non-food lines.',
    'store = shop name as printed. date = purchase date as YYYY-MM-DD if printed, else "".',
    'confidence = 0..1, how sure you are about the items AND their portions together.',
    'Answer only with JSON matching the schema.',
  ].join('\n');
}

export function parseReceipt(raw) {
  const s = String(raw).replace(/^```(?:json)?\s*|\s*```$/g, '').trim();
  const j = JSON.parse(s);
  if (!Array.isArray(j.items)) throw new Error('no items');
  const { items } = parseMeal(JSON.stringify({ items: j.items, tip: '' }));
  j.items.filter((x) => x && x.name).slice(0, 20).forEach((x, k) => { const p = +x.price; items[k].price = Number.isFinite(p) && p > 0 ? p : 0; });
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(j.date || '')) ? j.date : '';
  const c = +j.confidence;
  const pos = (v) => (Number.isFinite(+v) && +v > 0 ? +v : 0);
  return { store: String(j.store || '').slice(0, 40), date, currency: String(j.currency || '').slice(0, 4), subtotal: pos(j.subtotal), tip: pos(j.tip), items, confidence: Number.isFinite(c) ? Math.max(0, Math.min(1, c)) : 0 };
}

// The only thing that may leave the device when the on-device read is unsure: item names and counts.
export const namesOnly = (items) => items.map((i) => ({ name: i.name, qty: i.qty }));
export const needsCloud = (r, source) => source === 'ON_DEVICE' && r.confidence < CONFIDENT && r.items.length > 0;

export function estimatePrompt(names) {
  return [
    'Estimate typical protein (g) and kcal for each food item below (restaurant portions).',
    'Keep the same names and quantities. Answer only with JSON matching the schema.',
    JSON.stringify(names),
  ].join('\n');
}

// What left the device for this receipt, in plain words for the receipt line.
export function leftLabel(source, escalated, n) {
  if (source === 'MOCK') return 'demo';
  if (source !== 'ON_DEVICE') return 'photo read in the cloud (no on-device model)';
  return escalated ? `${n} item name${n === 1 ? '' : 's'} sent to the cloud` : 'nothing left this device';
}

// ---- The kick: tip vs protein (11-30) — abroad, the tip is the part that stings. Prices never leave the device.
export const DEFAULT_TIP = 0.18;              // a common US restaurant default, used only when no tip is printed
const NO_TIP = /^(₩|KRW|원|¥|JPY|円)$/i;        // currencies where tipping is not a thing

export function money(v, cur) {
  if (!Number.isFinite(v)) return '';
  const n = v >= 100 ? Math.round(v).toLocaleString('en') : (Math.round(v * 100) / 100).toFixed(2).replace(/.00$/, '');
  return (cur || '') + n;
}

// One line, a little cheeky. Deterministic — no model call, no tokens.
export function tipLine(rec) {
  const g = Math.round(rec.items.reduce((a, i) => a + (+i.protein_g || 0), 0));
  const cur = rec.currency || '';
  if (NO_TIP.test(cur)) return `No tip here. ${g} g of protein, ${cur}0 in tips.`;
  if (!g) return rec.tip > 0 ? `${money(rec.tip, cur)} tip for 0 g of protein.` : '';
  if (rec.tip > 0) return `Tip ${money(rec.tip, cur)} = ${money(rec.tip / g, cur)} per gram of protein (${g} g).`;
  const base = rec.subtotal || rec.items.reduce((a, i) => a + (+i.price || 0), 0);
  if (!base) return '';
  const t = base * DEFAULT_TIP;
  return `An ${Math.round(DEFAULT_TIP * 100)}% tip would be ${money(t, cur)}, ${money(t / g, cur)} for every gram of protein.`;
}
