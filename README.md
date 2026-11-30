# Pocket Plate

Know how much protein you ate without logging anything. Snap (or paste) the receipt from the restaurant, café or convenience store — Pocket Plate reads the items and estimates protein and kcal. You type nothing.

Receipts are private: card digits, the shop, the time. So the photo is read by Gemini Nano **on your device** through Firebase AI Logic hybrid inference. Only when the on-device read is unsure does anything go to the cloud — and then it is just the item names, never the photo, shop or date. Each receipt line says exactly what left the device.

## How it uses hybrid inference

| Step | Mode | What leaves the device |
| --- | --- | --- |
| Read the receipt photo → shop, date, items, protein, kcal, confidence | `InferenceMode.PREFER_ON_DEVICE` (image + text in, JSON schema out) | nothing (on-device) · the photo, if this browser has no on-device model |
| Re-estimate when the device read is unsure (confidence < 0.6) | `InferenceMode.ONLY_IN_CLOUD` | item names and counts only |
| Weekly review | `InferenceMode.ONLY_IN_CLOUD` | a week of item names and numbers |

The decision is made in the app from the on-device answer (`needsCloud` in `logic.js`), not left to the default fallback. Every result shows where it ran (`response.inferenceSource`) and the latency.

## Bang for the Tip

"Bang for the buck", but for the tip: grams of protein you ate per $1 you tipped. Every receipt gets one line — *Bang for the Tip: 5.7 g of protein per $1 tipped ($6).* No tip printed? It assumes 18%. Paying in ₩ or ¥? *Off the charts — no tip here.* Then a rubber stamp: **APPROVED**, or **OVERTIPPED** when the printed tip is over 22% of the food (or you tipped for zero protein). Both are computed on the device from the prices on the receipt (`tipLine`, `verdict` in `logic.js`); prices and tips never leave the device.

## Run

1. Create a Firebase project, enable Firebase AI Logic (Gemini Developer API), add a Web app, and paste its config into `config.js`.
2. Serve the folder (`python -m http.server 8813`) and open `http://localhost:8813` in desktop Chrome 139+.
3. App Check: on localhost the app turns on the debug token; copy the token printed in the console into Firebase console › App Check › Manage debug tokens. For a deployed site, set `recaptchaKey` in the config (reCAPTCHA Enterprise).
4. On-device: enable `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input`, restart Chrome, then press **Download on-device model** in the app.

Without a config the app runs in demo mode (`?mock=1`) with canned answers.

Tests: `node --test logic.test.mjs`

## Built during the hackathon

All code here was written during the submission period with an AI coding assistant (Claude). No pre-existing code apart from the Firebase JS SDK loaded from the gstatic CDN.

License: MIT
