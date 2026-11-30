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
  if (mock) { $('status').textContent = 'Demo mode — add your Firebase config to use real AI'; return; }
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
  if (st === 'available') $('status').textContent = 'On-device Gemini Nano ready — meals stay on this device';
  else if (st === 'downloadable' || st === 'downloading') {
    $('status').textContent = 'On-device model not downloaded yet — using cloud until it is';
    $('prepare').hidden = false;
  } else $('status').textContent = 'No on-device model in this browser — using cloud';
  return st;
}

$('prepare').addEventListener('click', async () => {
  $('prepare').disabled = true;
  try {
    await mealModel.initializeDeviceModel((p) => { $('status').textContent = `Downloading on-device model… ${Math.round(p * 100)}%`; });
  } catch (e) { $('status').textContent = 'Download failed: ' + e.message; }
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
const badge = (src, ms) => `<span class="badge ${src}">${label[src] || src}</span>${ms ? ms + ' ms' : ''}`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---- UI -----------------------------------------------------------------------
function render() {
  const goal = +$('goal').value || 120;
  const today = entries.filter((e) => e.day === dayKey());
  const t = totals(today);
  const pct = Math.min(100, Math.round((t.protein / goal) * 100));
  $('today').innerHTML = `<b>${t.protein} g</b> protein of ${goal} g · ${t.kcal} kcal<div class="bar"><i style="width:${pct}%"></i></div>`;
  $('log').innerHTML = today.slice().reverse().map((e) =>
    `<li>${badge(e.source)} ${e.items.map((i) => `${esc(i.name)} ×${i.qty} (${i.protein_g} g)`).join(', ')}</li>`).join('');
  const n = (s) => entries.filter((e) => e.source === s).length;
  $('where').textContent = `${n('ON_DEVICE')} meals read on-device · ${n('IN_CLOUD')} in cloud`;
}

const MOCK_MEAL = JSON.stringify({ items: [
  { name: 'boiled egg', qty: 2, protein_g: 12.6, kcal: 155 }, { name: 'banana', qty: 1, protein_g: 1.3, kcal: 105 }],
  tip: 'Add a chicken breast or tofu at dinner to close the gap.' });

$('mealForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const text = $('meal').value.trim();
  if (!text) return;
  const btn = ev.submitter; btn.disabled = true;
  const out = $('mealOut'); out.hidden = false; out.textContent = 'Reading…';
  try {
    const goal = +$('goal').value || 120;
    const eaten = totals(entries.filter((e) => e.day === dayKey())).protein;
    const r = await run(mealModel, mealPrompt(text, goal, eaten), MOCK_MEAL);
    const m = parseMeal(r.text);
    entries.push({ day: dayKey(), items: m.items, source: r.source });
    save(entries);
    out.innerHTML = `${badge(r.source, r.ms)}<br>${m.items.map((i) => `${esc(i.name)} ×${i.qty}: ${i.protein_g} g protein, ${i.kcal} kcal`).join('<br>')}<br><i>${esc(m.tip)}</i>`;
    $('meal').value = '';
    render();
  } catch (e) { out.textContent = 'Could not read that meal: ' + e.message; }
  btn.disabled = false;
});

$('review').addEventListener('click', async () => {
  const out = $('reviewOut'); out.hidden = false;
  const week = weekPayload(entries);
  if (!week.length) { out.textContent = 'Log a few meals first.'; return; }
  $('review').disabled = true; out.textContent = 'Asking the cloud…';
  try {
    const r = await run(reviewModel, reviewPrompt(week, +$('goal').value || 120),
      `Demo review: ${week.length} day(s) logged. Eggs gave the most protein. Try Greek yogurt at breakfast.`);
    out.innerHTML = `${badge(r.source, r.ms)}<br>${esc(r.text)}`;
  } catch (e) { out.textContent = 'Review failed: ' + e.message; }
  $('review').disabled = false;
});

$('goal').addEventListener('change', render);
render();
initAI().catch((e) => { $('status').textContent = 'AI setup failed: ' + e.message; });
