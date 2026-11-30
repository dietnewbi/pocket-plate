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
    items: { type: 'array', items: { type: 'object', properties: {
      name: { type: 'string' }, qty: { type: 'number' }, protein_g: { type: 'number' }, kcal: { type: 'number' } },
      required: ['name', 'qty', 'protein_g', 'kcal'] } },
    confidence: { type: 'number' },
  },
  required: ['store', 'items', 'confidence'],
};

export function receiptPrompt() {
  return [
    'This is a photo of a food receipt (restaurant, cafe, convenience store or grocery), in any language.',
    'List only the food and drink items that were bought: name in English (short), quantity, and typical protein (g) and kcal for that portion.',
    'Skip prices, totals, tax, card numbers, discounts and non-food lines.',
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
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(j.date || '')) ? j.date : '';
  const c = +j.confidence;
  return { store: String(j.store || '').slice(0, 40), date, items, confidence: Number.isFinite(c) ? Math.max(0, Math.min(1, c)) : 0 };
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
