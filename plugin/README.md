# StonkBot — an OpenCode plugin

Turns OpenCode into a stock-research assistant with a local Kumo brain. Adds a
**StonkBot agent** next to build/plan, tools that run real Kumo predictions on
this PC, a desktop theme, and slash commands. Paper trading only — no real
money, no broker, no lookahead.

## What you get

| Piece | Where it lives | What it does |
|---|---|---|
| StonkBot agent | `~/.config/opencode/agents/StonkBot.md` | Switch with `/agents`, `Ctrl+X A`, or `Shift+Tab`. Carries the full StonkBot system prompt. |
| Tools | this plugin (`index.ts`) | `stonkbot_predict`, `stonkbot_yoink`, `stonkbot_check`, `stonkbot_scoreboard`, `stonkbot_models`, `stonkbot_install_model` |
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
gui/           build workspace for the desktop part (vite + @opencode/plugin/gui)
  bun install
  bun run build     # -> ../dist/gui-experimental.cjs
agents/        the agent markdown (also installed to ~/.config/opencode/agents/)
backend/       the local Python backend (stdlib only; runs on ~/kumo-env)
```

Rebuilding the GUI output reloads the plugin's desktop part in every window.
Editing `index.ts` reloads the server part (the service watches it).