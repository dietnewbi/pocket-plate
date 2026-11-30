import { firebaseConfig, CLOUD_MODEL } from './config.js';
import { MEAL_SCHEMA, mealPrompt, parseMeal, dayKey, totals, weekPayload, reviewPrompt } from './logic.js';

const SDK = 'https://www.gstatic.com/firebasejs/13.4.0';
const $ = (id) => document.getElementById(id);
const STORE = 'pocketplate.v1';
const load = () => { try { return JSON.parse(localStorage.getItem(STORE)) || []; } catch { return []; } };
const save = (e) => localStorage.setItem(STORE, JSON.stringify(e));
let entries = load();

// ---- AI engines -------------------------------------------------------------
// mealModel: PREFER_ON_DEVICE (short, private, structured) · reviewModel: ONLY_IN_CLOUD (long, multi-day)
let mealModel, reviewModel, mock = false;

async function initAI() {
  mock = !firebaseConfig || new URLSearchParams(location.search).has('mock');
  if (mock) { chip("Demo"); return; }
  const [{ initializeApp }, { initializeAppCheck, ReCaptchaEnterpriseProvider }, ai] = await Promise.all([
    import(`${SDK}/firebase-app.js`), import(`${SDK}/firebase-app-check.js`), import(`${SDK}/firebase-ai.js`)]);
  const app = initializeApp(firebaseConfig);
  // Local runs use an App Check debug token (printed in the console, registered in Firebase console).
  if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
  initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(firebaseConfig.recaptchaKey || 'debug'), isTokenAutoRefreshEnabled: true });
  const g = ai.getAI(app, { backend: new ai.GoogleAIBackend() });
  const S = ai.Schema; // cloud wants the SDK Schema; on-device takes plain JSON Schema (MEAL_SCHEMA)
  const cloudSchema = S.object({ properties: {
    items: S.array({ items: S.object({ properties: { name: S.string(), qty: S.number(), protein_g: S.number(), kcal: S.number() } }) }),
    tip: S.string() } });
  mealModel = ai.getGenerativeModel(g, {
    mode: ai.InferenceMode.PREFER_ON_DEVICE,
    inCloudParams: { model: CLOUD_MODEL, generationConfig: { responseMimeType: 'application/json', responseSchema: cloudSchema } },
    onDeviceParams: {
      createOptions: { expectedInputs: [{ type: 'text' }], expectedOutputs: [{ type: 'text' }] },
      promptOptions: { responseConstraint: MEAL_SCHEMA },
    },
  });
  reviewModel = ai.getGenerativeModel(g, { mode: ai.InferenceMode.ONLY_IN_CLOUD, inCloudParams: { model: CLOUD_MODEL } });
  await checkDevice();
}

async function checkDevice() {
  const LM = self.LanguageModel;
  const st = LM ? await LM.availability().catch(() => 'unavailable') : 'unavailable';
  if (st === 'available') chip("On-device", true);
  else if (st === 'downloadable' || st === 'downloading') {
    chip("Cloud");
    $('prepare').hidden = false;
  } else chip("Cloud");
  return st;
}

$('prepare').addEventListener('click', async () => {
  $('prepare').disabled = true;
  try {
    await mealModel.initializeDeviceModel((p) => { chip(`Downloading ${Math.round(p * 100)}%`); });
  } catch (e) { chip('Cloud'); }
  $('prepare').hidden = (await checkDevice()) === 'available';
  $('prepare').disabled = false;
});

async function run(model, prompt, mockAnswer) {
  if (mock) { await new Promise((r) => setTimeout(r, 300)); return { text: mockAnswer, source: 'MOCK' }; }
  const t0 = performance.now();
  const r = await model.generateContent(prompt);
  // SDK 13.4 InferenceSource values are 'on_device' / 'in_cloud'
  const src = String(r.response.inferenceSource || 'in_cloud').toUpperCase();
  return { text: r.response.text(), source: src, ms: Math.round(performance.now() - t0) };
}

const label = { ON_DEVICE: 'on-device', IN_CLOUD: 'cloud', MOCK: 'demo' };
const badge = (src, ms) => `<div class="src"><i class="dot ${src}"></i>${label[src] || src}${ms ? ' · ' + ms + ' ms' : ''}</div>`;
function chip(t, on) { const c = $('status'); c.textContent = t; c.classList.toggle('on', !!on); }
const g1 = (x) => Math.round(x * 10) / 10;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---- UI -----------------------------------------------------------------------
function render() {
  const goal = +$('goal').value || 120;
  const today = entries.filter((e) => e.day === dayKey());
  const t = totals(today);
  const pct = Math.min(100, Math.round((t.protein / goal) * 100));
  $('today').innerHTML = `<div class="big">${g1(t.protein)}<small> / ${goal} g protein</small></div><div class="bar"><i style="width:${pct}%"></i></div><div class="sub"><span>${t.kcal} kcal</span><span>${Math.max(0, g1(goal - t.protein))} g to go</span></div>`;
  $('log').innerHTML = today.slice().reverse().map((e) =>
    `<li><span><i class="dot ${e.source}"></i>${e.items.map((i) => esc(i.name)).join(', ')}</span><b>${g1(e.items.reduce((a, i) => a + (+i.protein_g || 0), 0))} g</b></li>`).join('');
  const n = (s) => entries.filter((e) => e.source === s).length;
  $('where').textContent = `${n('ON_DEVICE')} on-device · ${n('IN_CLOUD')} cloud`;
}

const MOCK_MEAL = JSON.stringify({ items: [
  { name: 'boiled egg', qty: 2, protein_g: 12.6, kcal: 155 }, { name: 'banana', qty: 1, protein_g: 1.3, kcal: 105 }],
  tip: 'Add a chicken breast or tofu at dinner to close the gap.' });

$('mealForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const text = $('meal').value.trim();
  if (!text) return;
  const btn = ev.submitter; btn.disabled = true;
  const out = $('mealOut'); out.hidden = false; out.textContent = '…';
  try {
    const goal = +$('goal').value || 120;
    const eaten = totals(entries.filter((e) => e.day === dayKey())).protein;
    const r = await run(mealModel, mealPrompt(text, goal, eaten), MOCK_MEAL);
    const m = parseMeal(r.text);
    entries.push({ day: dayKey(), items: m.items, source: r.source });
    save(entries);
    out.innerHTML = `${badge(r.source, r.ms)}<ul class="rows">${m.items.map((i) => `<li><span>${esc(i.name)}${i.qty > 1 ? ' ×' + i.qty : ''}</span><b>${g1(i.protein_g)} g</b></li>`).join('')}</ul><div class="tip">${esc(m.tip)}</div>`;
    $('meal').value = '';
    render();
  } catch (e) { console.error(e); out.textContent = "Couldn't reach the AI. Try again."; }
  btn.disabled = false;
});

$('review').addEventListener('click', async () => {
  const out = $('reviewOut'); out.hidden = false;
  const week = weekPayload(entries);
  if (!week.length) { out.textContent = 'Log a meal first.'; return; }
  $('review').disabled = true; out.textContent = '…';
  try {
    const r = await run(reviewModel, reviewPrompt(week, +$('goal').value || 120),
      `Demo review: ${week.length} day(s) logged. Eggs gave the most protein. Try Greek yogurt at breakfast.`);
    out.innerHTML = badge(r.source, r.ms) + esc(r.text).replace(/\*\*/g, '').split(/\n+/).filter((l) => l.trim()).map((l) => `<p>${l.replace(/^\s*[*-]\s+/, '')}</p>`).join('');
  } catch (e) { console.error(e); out.textContent = "Couldn't reach the AI. Try again."; }
  $('review').disabled = false;
});

$('goal').addEventListener('change', render);
render();
initAI().catch(() => chip('Offline'));
