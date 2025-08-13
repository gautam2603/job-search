# AI Occupation Finder — STATATHON PS-5 (Static Web App)

Multimodal semantic occupation search with NCO code mapping. Client-only, deployable to Netlify (no build step).

## Features
- Text + Voice (Web Speech API) + Image OCR (Tesseract.js via CDN)
- Hybrid semantic + fuzzy search (TF-IDF + Levenshtein)
- English/Hindi UI with small Hindi→English lexicon expansion
- Offline-first (PWA): service worker caches core assets
- Feedback learning stored locally (boosts relevant results)
- Demo NCO dataset: `data/nco-demo.json` (replace with full dataset when available)

## Deploy on Netlify
1. Download the ZIP from ChatGPT.
2. Unzip locally — folder should contain `index.html`.
3. Drag the folder onto Netlify's **Deploys → Deploy site**.
4. Done. (No build command or framework preset required.)

## Local Preview
Open `index.html` directly in a modern browser. For full PWA behavior use a local server (e.g. `python -m http.server`).

## Replace dataset
- Put your full JSON at `data/nco-full.json` and change `app.js -> loadData()` to fetch that file.
- JSON format: list of objects `{ code, title, alt[], hi[] }`.

## Notes
- Voice recognition availability varies by browser. Chrome desktop/Android recommended.
- OCR via CDN; network required for OCR worker load the first time; afterwards cached by SW.
