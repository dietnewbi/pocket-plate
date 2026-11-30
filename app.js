import { firebaseConfig, CLOUD_MODEL } from './config.js';
import { RECEIPT_SCHEMA, receiptPrompt, parseReceipt, needsCloud, namesOnly, estimatePrompt, parseMeal,
  leftLabel, tipLine, verdict, money, dayKey, totals, weekPayload, reviewPrompt } from './logic.js';

const SDK = 'https://www.gstatic.com/firebasejs/13.4.0';
const $ = (id) => document.getElementById(id);
const STORE = 'pocketplate.v1';
const load = () => { try { return JSON.parse(localStorage.getItem(STORE)) || []; } catch { return []; } };
const save = (e) => localStorage.setItem(STORE, JSON.stringify(e));
let entries = load();

// ---- AI engines -------------------------------------------------------------
// readModel   PREFER_ON_DEVICE · image in: the receipt photo is read on the device (card digits, store and time stay here)
// estModel    ONLY_IN_CLOUD    · text in: only item names + counts, and only when the device read was unsure
// reviewModel ONLY_IN_CLOUD    · a week of item names and numbers
let readModel, estModel, reviewModel, mock = false;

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
  const S = ai.Schema; // cloud wants the SDK Schema; on-device takes plain JSON Schema (RECEIPT_SCHEMA)
  const item = S.object({ properties: { name: S.string(), qty: S.number(), protein_g: S.number(), kcal: S.number() } });
  const pricedItem = S.object({ properties: { name: S.string(), qty: S.number(), price: S.number(), protein_g: S.number(), kcal: S.number() } });
  const receiptCloud = S.object({ properties: { store: S.string(), date: S.string(), currency: S.string(), subtotal: S.number(), tip: S.number(), items: S.array({ items: pricedItem }), confidence: S.number() } });
  const mealCloud = S.object({ properties: { items: S.array({ items: item }), tip: S.string() } });
  readModel = ai.getGenerativeModel(g, {
    mode: ai.InferenceMode.PREFER_ON_DEVICE,
    inCloudParams: { model: CLOUD_MODEL, generationConfig: { responseMimeType: 'application/json', responseSchema: receiptCloud } },
    onDeviceParams: {
      createOptions: { expectedInputs: [{ type: 'text' }, { type: 'image' }], expectedOutputs: [{ type: 'text' }] },
      promptOptions: { responseConstraint: RECEIPT_SCHEMA },
    },
  });
  estModel = ai.getGenerativeModel(g, { mode: ai.InferenceMode.ONLY_IN_CLOUD,
    inCloudParams: { model: CLOUD_MODEL, generationConfig: { responseMimeType: 'application/json', responseSchema: mealCloud } } });
  reviewModel = ai.getGenerativeModel(g, { mode: ai.InferenceMode.ONLY_IN_CLOUD, inCloudParams: { model: CLOUD_MODEL } });
  await checkDevice();
}

async function checkDevice() {
  const LM = self.LanguageModel;
  const st = LM ? await LM.availability({ expectedInputs: [{ type: 'image' }] }).catch(() => 'unavailable') : 'unavailable';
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
    await readModel.initializeDeviceModel((p) => { chip(`Downloading ${Math.round(p * 100)}%`); });
  } catch (e) { chip('Cloud'); }
  $('prepare').hidden = (await checkDevice()) === 'available';
  $('prepare').disabled = false;
});

async function run(model, request, mockAnswer) {
  if (mock) { await new Promise((r) => setTimeout(r, 400)); return { text: mockAnswer, source: 'MOCK' }; }
  const t0 = performance.now();
  const r = await model.generateContent(request);
  // SDK 13.4 InferenceSource values are 'on_device' / 'in_cloud'
  const src = String(r.response.inferenceSource || 'in_cloud').toUpperCase();
  return { text: r.response.text(), source: src, ms: Math.round(performance.now() - t0) };
}

const label = { ON_DEVICE: 'on-device', IN_CLOUD: 'cloud', MOCK: 'demo' };
const badge = (src, ms) => `<div class="src"><i class="dot ${src}"></i>${label[src] || src}${ms ? ' · ' + ms + ' ms' : ''}</div>`;
function chip(t, on) { const c = $('status'); c.textContent = t; c.classList.toggle('on', !!on); }
const g1 = (x) => Math.round(x * 10) / 10;
const sum = (items, k) => items.reduce((a, i) => a + (+i[k] || 0), 0);
const shortDay = (d) => (d === dayKey() ? 'Today' : new Date(d + 'T12:00:00').toLocaleDateString('en', { month: 'short', day: 'numeric' }));
const tipTag = (e) => (e.verdict === 'OVERTIPPED' ? '<i class="mini">OVERTIPPED</i>' : '') + (e.tip > 0 ? 'tip ' + money(e.tip, e.currency) + ' · ' : '');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---- UI -----------------------------------------------------------------------
function render() {
  const goal = +$('goal').value || 120;
  const today = entries.filter((e) => e.day === dayKey());
  const t = totals(today);
  const pct = Math.min(100, Math.round((t.protein / goal) * 100));
  $('today').innerHTML = `<div class="big">${g1(t.protein)}<small> / ${goal} g protein</small></div><div class="bar"><i style="width:${pct}%"></i></div><div class="sub"><span>${t.kcal} kcal</span><span>${Math.max(0, g1(goal - t.protein))} g to go</span></div>`;
  const recent = entries.slice().sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 12);
  $('log').innerHTML = recent.map((e) =>
    `<li><span><i class="dot ${e.source}"></i>${esc(e.store || 'Meal')}<em>${esc(e.items.map((i) => i.name).join(', '))}</em></span><b>${g1(sum(e.items, 'protein_g'))} g<small>${tipTag(e)}${shortDay(e.day)}</small></b></li>`).join('');
  const n = (s) => entries.filter((e) => e.source === s).length;
  $('where').textContent = `${n('ON_DEVICE')} on-device · ${n('IN_CLOUD')} cloud`;
}

const MOCK_RECEIPT = JSON.stringify({ store: "Rosie's Diner", date: dayKey(), currency: '$', subtotal: 26, tip: 6, confidence: 0.82, items: [
  { name: 'cheeseburger', qty: 1, price: 16, protein_g: 30, kcal: 780 }, { name: 'fries', qty: 1, price: 6, protein_g: 4, kcal: 365 },
  { name: 'soda', qty: 1, price: 4, protein_g: 0, kcal: 150 }] });

const toPart = (file) => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok({ inlineData: { data: String(r.result).split(',')[1], mimeType: file.type || 'image/jpeg' } });
  r.onerror = () => no(r.error); r.readAsDataURL(file);
});

// One or more receipt photos (pick, paste or drop): read one after another, one result card each.
async function addReceipts(files) {
  const imgs = [...(files || [])].filter((f) => f && /^image\//.test(f.type));
  if (!imgs.length) return;
  const out = $('mealOut'); out.hidden = false; out.innerHTML = '';
  $('pick').classList.add('busy');
  try { for (const f of imgs) await addReceipt(f, out); }
  finally { $('pick').classList.remove('busy'); $('file').value = ''; }
}

// A receipt photo is the whole input: read on the device; if unsure, only item names go to the cloud.
async function addReceipt(file, list) {
  const out = document.createElement('div'); out.className = 'card'; out.innerHTML = '<div class="src">Reading receipt…</div>';
  list.appendChild(out);
  try {
    const r = await run(readModel, [receiptPrompt(), await toPart(file)], MOCK_RECEIPT);
    let rec = parseReceipt(r.text), escalated = false, ms = r.ms || 0;
    if (!rec.items.length) { out.textContent = 'No food on that receipt.'; return; }
    if (needsCloud(rec, r.source)) {
      const e = await run(estModel, estimatePrompt(namesOnly(rec.items)), '');
      const est = parseMeal(e.text).items;   // prices stay from the device read — they never left
      rec = { ...rec, items: est.map((i, k) => ({ ...i, price: (rec.items[k] || {}).price || 0 })) }; escalated = true; ms += e.ms || 0;
    }
    const left = leftLabel(r.source, escalated, rec.items.length);
    const day = rec.date && rec.date <= dayKey() ? rec.date : dayKey();
    entries.push({ day, at: Date.now(), store: rec.store, currency: rec.currency, tip: rec.tip, items: rec.items, source: r.source, left });
    const kick = tipLine(rec), stamp = verdict(rec);
    entries[entries.length - 1].verdict = stamp; save(entries);
    out.innerHTML = `<div class="src"><i class="dot ${r.source}"></i>${esc(rec.store || 'Receipt')}${ms ? ' · ' + ms + ' ms' : ''}</div>`
      + `<ul class="rows">${rec.items.map((i) => `<li><span>${esc(i.name)}${i.qty > 1 ? ' ×' + i.qty : ''}</span><b>${g1(i.protein_g)} g</b></li>`).join('')}</ul>`
      + (stamp ? `<div class="stamp ${stamp}">${stamp}</div>` : '')
      + (kick ? `<div class="kick">${esc(kick)}</div>` : '')
      + `<div class="tip">${esc(left)}</div>`;
    render();
  } catch (e) { console.error(e); out.textContent = "Couldn't read that receipt. Try again."; }
}

$('file').addEventListener('change', (ev) => addReceipts(ev.target.files));
document.addEventListener('paste', (ev) => {   // screenshots of card or delivery receipts
  const fs = [...(ev.clipboardData?.files || [])].filter((x) => /^image\//.test(x.type));
  if (fs.length) { ev.preventDefault(); addReceipts(fs); }
});
document.addEventListener('dragover', (ev) => ev.preventDefault());
document.addEventListener('drop', (ev) => { ev.preventDefault(); addReceipts(ev.dataTransfer.files); });

$('review').addEventListener('click', async () => {
  const out = $('reviewOut'); out.hidden = false;
  const week = weekPayload(entries);
  if (!week.length) { out.textContent = 'Add a receipt first.'; return; }
  $('review').disabled = true; out.textContent = '…';
  try {
    const r = await run(reviewModel, reviewPrompt(week, +$('goal').value || 120),
      `Demo review: ${week.length} day(s) logged. Kimbap and ramyeon gave most of your protein. Add eggs or tofu at lunch.`);
    out.innerHTML = badge(r.source, r.ms) + esc(r.text).replace(/\*\*/g, '').split(/\n+/).filter((l) => l.trim()).map((l) => `<p>${l.replace(/^\s*[*-]\s+/, '')}</p>`).join('');
  } catch (e) { console.error(e); out.textContent = "Couldn't reach the AI. Try again."; }
  $('review').disabled = false;
});

$('goal').addEventListener('change', render);
render();
initAI().catch(() => chip('Offline'));
