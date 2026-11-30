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
