# Pocket Plate

A private meal log for people who track protein. Type what you ate in plain words; Gemini Nano reads it **on your device** through Firebase AI Logic hybrid inference, so everyday meal notes never leave the browser. When the on-device model is missing (other browsers, phones without Nano, model not downloaded yet) the same call falls back to Gemini in the cloud. The weekly review — seven days of meals, reasoning across days — always runs in the cloud, and only item names and numbers are sent.

## How it uses hybrid inference

| Task | Mode | Why |
| --- | --- | --- |
| Read one meal → items, protein, kcal, tip (structured JSON) | `InferenceMode.PREFER_ON_DEVICE` | short, private, frequent; works offline once the model is downloaded |
| Weekly review | `InferenceMode.ONLY_IN_CLOUD` | longer context, cross-day reasoning |

Every answer shows a badge from `response.inferenceSource` (on-device / cloud) and the latency, and the footer counts how many meals were read on-device.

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
