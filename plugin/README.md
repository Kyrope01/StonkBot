# StonkBot — an OpenCode plugin

Turns OpenCode into a stock-research assistant with a local Kumo brain. Adds a
**StonkBot agent** next to build/plan, tools that run real Kumo predictions on
this PC, a desktop theme, and slash commands. Paper trading only — no real
money, no broker, no lookahead.

## Install on another PC

```sh
opencode plugin add 'github:Kyrope01/StonkBot#main::path:plugin'
```

The plugin installs its own agent file (`~/.config/opencode/agents/StonkBot.md`)
on first load — no copy step. Then switch to the StonkBot agent and talk.

Two things the other PC needs:

1. **A Python with Kumo.** The backend runs on a venv that has
   `torch`, `structured-data-models`, and `huggingface_hub`. Create it as
   `~/kumo-env` (the default the plugin looks for), or point the plugin at any
   interpreter with an options entry in the global `opencode.json(c)`:
   `{ "package": "github:Kyrope01/StonkBot#main::path:plugin", "options": { "python": "/abs/path/to/python" } }`
2. **Kumo weights** (~110 MB for Small) download on first prediction via the
   `stonkbot_install_model` tool — the agent handles it automatically.

Pick the **StonkBot** theme in Settings → Appearance → Theme for the green on
near-black skin.

## What you get

| Piece | Where it lives | What it does |
|---|---|---|
| StonkBot agent | `~/.config/opencode/agents/StonkBot.md` (self-installed on first load) | Switch with `/agents`, `Ctrl+X A`, or `Shift+Tab`. Carries the full StonkBot system prompt. May write files only inside `~/StonkBot/` and `~/stonkbot-workspace/`; shell is disabled. |
| Tools | this plugin (`index.ts`) | `stonkbot_predict`, `stonkbot_yoink`, `stonkbot_check`, `stonkbot_scoreboard`, `stonkbot_models`, `stonkbot_install_model`, `stonkbot_calc` (the agent's calculator - it never does arithmetic in its head) |
| Commands | this plugin | `/predict <ticker>`, `/yoink <ticker>`, `/check`, `/scoreboard`, `/models` |
| Desktop theme | `gui/src/gui.tsx` | Settings → Appearance → Theme → **StonkBot** (green on near-black). Pick it once; the plugin keeps it listed. |
| Side panel | `gui/src/gui.tsx` | "StonkBot" tab: scoreboard, last prediction, buttons to predict/check. |
| Local backend | `backend/` | Python stdlib server on `127.0.0.1:8000`. Starts automatically when the plugin loads; stopped when OpenCode exits. |
| Kumo weights | `~/StonkBot/models/` | Hugging Face cache. Kumo Tabular Small is installed; the agent can install Large/Medium via the tool. |
| Data | `~/StonkBot/` | `models/`, `data/prices|news|earnings/<TICKER>/<date>.json`, `predictions/<TICKER>/`, `logs/`. |

## Using it

1. Switch to the StonkBot agent (`/agents` or `Shift+Tab`).
2. Just talk: *"will RELIANCE go up tomorrow?"*, *"yoink AAPL"*, *"was I right?"*.
   Every prediction comes from the local Kumo model through `stonkbot_predict` —
   the LLM never invents numbers.
3. Optional: pick the StonkBot theme in Settings → Appearance → Theme.

## Commands

```
/predict RELIANCE.NS     run Kumo for a ticker (default RELIANCE.NS)
/yoink RELIANCE.NS       fetch + store a year of daily prices
/check                   compare past predictions with real closes
/scoreboard              show the prediction log
/models                  list installed Kumo models
```

## Rules baked into the agent

- **Kumo does the math.** The LLM translates; it never computes probabilities.
- **No lookahead.** Predictions only use data up to the last close.
- **Never invent numbers.** Unknown = "I don't know", with a source request.
- **Paper trading only** + the "research, not advice" disclaimer on every answer.
- Casual language ("yoink", "hecking", "lol") is interpreted, never judged.

## Development

```
index.ts       server part (tools, commands, backend autostart) — loaded directly by Bun, no build
gui/           build workspace for the desktop part (its own package.json + node_modules)
  bun install
  bun run build                            # -> gui/dist/gui-experimental.cjs
  cp gui/dist/gui-experimental.cjs dist/   # point the plugin at the new build
agents/        packaging copy of the agent markdown. The agent registers from
               ~/.config/opencode/agents/StonkBot.md — this copy is for versioning.
backend/       the local Python backend (stdlib only; runs on ~/kumo-env)
dist/          built desktop bundle
```

Notes:

- The plugin root has **no** `node_modules` on purpose: the OpenCode runtime provides `@opencode/plugin` to `index.ts`, and the GUI bundle keeps it external. The Vite build lives in the nested `gui/` workspace.
- Rebuilding the GUI bundle reloads the desktop part in every window; `index.ts` edits reload the server part (the service watches it). If a change seems stuck, run `opencode service restart`.
- Interpreter: the backend runs on `~/kumo-env/bin/python` by default (the venv that has torch + structured_data_models) and reports a clear error if none is found. To point it elsewhere, add an explicit plugins entry with options in the global `opencode.json(c)`:
  `{ "package": "/home/user/.config/opencode/plugins/stonkbot", "options": { "python": "/absolute/path/to/python" } }`
  (absolute path — `~` is expanded for you). The plugin is currently loaded by directory auto-discovery, so options are empty until such an entry exists; don't add one unless you need it, since a directory listed in both places can load twice.
- The backend is started by the plugin and killed when it unloads. If the OpenCode server is killed hard, an orphaned backend on port 8000 can survive; the next load adopts it instead of double-starting.