# StonkBot

Paper-trading stock chat: a Gemini Live chat UI plus a local Kumo brain that
predicts whether a ticker goes up on the next trading day. No real money.

```
index.html          the app (open it in the browser, or serve the folder)
app.js              source for the chat bundle
bundle.js           built chat app - do NOT edit by hand (needs esbuild)
settings-ui.js      settings: AI providers (key, base URL, models, thinking levels)
kumo-ui.js          settings: Kumo Models panel + /predict /yoink chat commands
backend/server.py   local API: installs Kumo, keeps data, fetches prices, predicts
backend/kumo_runner.py  runs one Kumo prediction in its own process
```

## Run the app

Serve the folder (any static server works) and open `index.html`:

```
python3 -m http.server 8080
```

## Run the local backend

```
backend/start.sh              # or: ~/kumo-env/bin/python backend/server.py --port 8000
```

The backend needs no new packages - stdlib only, and it reuses the existing
`~/kumo-env` venv (torch CPU, structured-data-models, huggingface_hub).

## Settings -> Kumo Models

| Field | What it does |
|---|---|
| Local backend | URL of the local API (default `http://127.0.0.1:8000`), Test checks it |
| Storage folder | TradingData root; creates `prices/ news/ earnings/ predictions/ logs/` |
| App data folder | picks a real folder in this browser (Chromium) and saves a JSON snapshot of settings + chats |
| Variant / Task | Small / Medium / Large / Relational, classification (up/down) or regression (price) |
| Install folder | where the weights go; Install downloads from Hugging Face (public, no account) |
| Quick prediction | ticker -> fetch prices, run Kumo, save the result; Check scoreboard verifies old calls |

## Chat commands

- `/yoink RELIANCE.NS` - fetch a year of daily closes into `TradingData/prices/RELIANCE.NS/<date>.json`
- `/predict RELIANCE.NS` - run Kumo on that data and send the prediction

## Backend API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | python / torch / sdm / device / configured folders |
| GET | `/api/models` | which Kumo variants are installed locally |
| GET | `/api/models/available` | variant list + download size from Hugging Face |
| POST | `/api/download-model` | `{variant, task, folder}` - install weights (background job) |
| GET | `/api/jobs/<id>` | install progress |
| POST | `/api/storage/init` | `{folder}` - create the TradingData tree |
| GET | `/api/storage/tree` | the tree + file counts |
| POST | `/api/storage/write` | save a JSON record under `prices/ news/ earnings/ ...` |
| GET | `/api/prices/<ticker>` | daily closes (Yahoo, no key) |
| POST | `/api/yoink` | fetch prices and write them to storage |
| POST | `/api/predict` | run Kumo, save prediction to storage |
| GET | `/api/check` | compare predictions with the real next-day close, write `scoreboard.json` |
| GET | `/api/scoreboard` | stored prediction log |

Notes:

- Models install into the HF cache under the chosen folder, so the same weights
  are reused by `sdm` (no second download). Install uses revision `v1.0.1`,
  which is what `sdm` pins.
- Kumo Relational downloads and installs fine, but prediction still needs its
  PQL interface; use Small/Medium/Large for predictions until that lands.
- Data files are dated and never overwritten: a repeat write becomes
  `<date>-<time>.json`.
- Frontend can be hosted on GitHub Pages; the backend stays on this PC.