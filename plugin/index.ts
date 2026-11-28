/* StonkBot server part: local Kumo brain behind OpenCode tools + commands.

   - Makes sure the local backend (Python, stdlib only, runs Kumo on CPU) is up,
     starting it on first load and stopping it on unload.
   - Registers the stonkbot_* tools the StonkBot agent uses for every
     prediction (the LLM never computes numbers itself).
   - Registers /predict, /yoink, /check, /scoreboard, /models commands.
*/
import { spawn } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, openSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import path from "node:path"
import { Plugin } from "@opencode/plugin"

const BACKEND_PORT = 8000
const BACKEND = `http://127.0.0.1:${BACKEND_PORT}`
const ROOT_FOLDER = path.join(homedir(), "StonkBot")
const LOG_DIR = path.join(tmpdir(), "stonkbot")
const LOG_FILE = path.join(LOG_DIR, "backend.log")
const HEALTH_TIMEOUT_MS = 2500

let child: ReturnType<typeof spawn> | null = null
let ensurePromise: Promise<{ ok: boolean; error?: string }> | null = null
let lastSpawnAt = 0

/** Interpreter that has torch + structured_data_models (the venv made for Kumo). */
function pythonFor(options: any) {
  const expand = (p: string) => (p.startsWith("~") ? path.join(homedir(), p.slice(1)) : p)
  const candidates = [options && options.python ? expand(String(options.python)) : "", path.join(homedir(), "kumo-env", "bin", "python")]
  for (const c of candidates) {
    if (c && existsSync(c)) return c
  }
  return ""
}

async function healthy() {
  try {
    const res = await fetch(`${BACKEND}/api/health`, {
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
    })
    if (!res.ok) return false
    const data = await res.json()
    return data && data.ok === true
  } catch {
    return false
  }
}

/** Bounded wait so a tool call never hangs for minutes; tools retry on next use. */
async function waitHealthy(tries = 20, signal?: AbortSignal) {
  for (let i = 0; i < tries; i++) {
    if (signal?.aborted) return false
    if (await healthy()) return true
    await new Promise((r) => setTimeout(r, 1000))
  }
  return false
}

async function ensureBackend(options: any): Promise<{ ok: boolean; error?: string }> {
  if (ensurePromise) return ensurePromise
  const run = (async () => {
    try {
      if (await healthy()) return { ok: true }
      const dir = path.join(import.meta.dirname, "backend")
      const server = path.join(dir, "server.py")
      if (!existsSync(server)) return { ok: false, error: `missing ${server}` }
      const python = pythonFor(options)
      if (!python) {
        return {
          ok: false,
          error: `no python interpreter with Kumo found — install one at ~/kumo-env or set the plugin option "python"`,
        }
      }
      mkdirSync(LOG_DIR, { recursive: true })
      // Don't double-spawn: a booting backend (torch import takes seconds)
      // may not be healthy yet when another load calls in.
      if (child && Date.now() - lastSpawnAt < 120_000) {
        const ok = await waitHealthy(15)
        if (ok) return { ok: true }
        return { ok: false, error: `backend is still starting (log: ${LOG_FILE})` }
      }
      lastSpawnAt = Date.now()
      const logFd = openSync(LOG_FILE, "a")
      child = spawn(python, [server, "--port", String(BACKEND_PORT)], {
        cwd: dir,
        env: { ...process.env, HF_HOME: path.join(ROOT_FOLDER, "models") },
        stdio: ["ignore", logFd, logFd],
        detached: false,
      })
      child.on("error", (err) => {
        child = null
        ensurePromise = null
        console.error(`stonkbot: backend spawn failed: ${err?.message || err}`)
      })
      child.on("exit", (code) => {
        child = null
        ensurePromise = null
        if (code && code !== 0) {
          console.error(`stonkbot: backend exited with code ${code} (see ${LOG_FILE})`)
        }
      })
      const ok = await waitHealthy(20)
      if (ok) return { ok: true }
      // The backend may just be slow (torch import). Keep the child running;
      // the next tool call retries the health check.
      return { ok: false, error: `backend is still starting (log: ${LOG_FILE})` }
    } catch (err: any) {
      ensurePromise = null
      return { ok: false, error: err?.message || String(err) }
    }
  })()
  ensurePromise = run
  const result = await run
  // Never cache a failure: the next call re-probes (slow cold start, crash, …)
  if (!result.ok) ensurePromise = null
  return result
}

/** Tools call this so a cold first use still works; cheap when healthy. */
async function ready(errLabel: string, options: any, signal?: AbortSignal): Promise<string | null> {
  // Fast path: a healthy backend needs no spawn state at all.
  if (await healthy()) return null
  const state = await ensureBackend(options)
  if (state.ok) return null
  if (!state.ok) {
    return `${errLabel}: local backend unavailable (${state.error}). Start it with: ~/kumo-env/bin/python ~/.config/opencode/plugins/stonkbot/backend/server.py --port 8000`
  }
  if (signal?.aborted) return `${errLabel}: cancelled.`
  return null
}

/* ---------------- backend client ---------------- */

async function api(path: string, init?: RequestInit) {
  const timeout = AbortSignal.timeout(180_000)
  const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout
  const res = await fetch(BACKEND + path, { ...init, signal })
  let data: any = {}
  try {
    data = await res.json()
  } catch {
    data = {}
  }
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `backend returned ${res.status}`)
  }
  return data
}

function installedVariants(models: any[]): string[] {
  return (models || []).map((m) => m.variant)
}

async function pickVariant(): Promise<string> {
  const models = await api("/api/models")
  const have = installedVariants(models.models)
  if (have.includes("large")) return "large"
  if (have.length) return have[0]
  return "large"
}

function fmtProbabilities(probs: Record<string, number>) {
  return Object.entries(probs || {})
    .map(([k, v]) => `${k.toUpperCase()} ${(v * 100).toFixed(1)}%`)
    .join(" / ")
}

async function predict(ticker: string, signal?: AbortSignal): Promise<string> {
  const variant = await pickVariant()
  const res = await api("/api/predict", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ticker: ticker.toUpperCase(),
      folder: ROOT_FOLDER,
      models_dir: path.join(ROOT_FOLDER, "models"),
      variant,
      task: "classification",
    }),
    signal,
  })
  return (
    `Kumo ${res.variant} prediction for ${res.ticker} (for ${res.predict_for}): ` +
    `${res.prediction} — ${fmtProbabilities(res.probabilities)} ` +
    `(from ${res.context_days} trading days, last close ${res.last_close}, ` +
    `data up to ${res.last_data_day}; saved to ${ROOT_FOLDER}/predictions/${res.ticker}/). ` +
    `This is research and education, not financial advice.`
  )
}

async function yoink(ticker: string, signal?: AbortSignal): Promise<string> {
  const res = await api("/api/yoink", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ticker: ticker.toUpperCase(), folder: ROOT_FOLDER }),
    signal,
  })
  return (
    `Data for ${res.ticker}: fetched ${res.rows} daily rows ` +
    `(${res.first} → ${res.last} ${res.currency || ""}), saved to ${res.path}`
  )
}

async function check(signal?: AbortSignal): Promise<string> {
  const res = await api(`/api/check?folder=${encodeURIComponent(ROOT_FOLDER)}`, { signal })
  const lines = (res.results || [])
    .slice()
    .reverse()
    .slice(0, 12)
    .map(
      (r: any) =>
        `${r.made_at} | ${r.ticker} | ${r.prediction || "?"} → ${r.outcome || "pending"}` +
        (r.actual_close ? ` (actual ${r.actual_close})` : ""),
    )
  return [
    `Scoreboard: record ${res.record} (${res.wins} wins, ${res.losses} losses, ${res.pending} pending)`,
    ...lines,
  ].join("\n")
}

async function scoreboard(signal?: AbortSignal): Promise<string> {
  const res = await api(`/api/scoreboard?folder=${encodeURIComponent(ROOT_FOLDER)}`, { signal })
  const list = (res.predictions || []).slice().reverse().slice(0, 20)
  if (!list.length) return "No predictions saved yet. Ask for a prediction first."
  return list
    .map(
      (p: any) =>
        `${p.made_at} | ${p.ticker} | ${p.prediction} (${fmtProbabilities(p.probabilities)}) → ` +
        `${p.outcome || "pending"}`,
    )
    .join("\n")
}

async function models(signal?: AbortSignal): Promise<string> {
  const res = await api("/api/models", { signal })
  if (!res.models.length) {
    return `No Kumo model installed. I can install one with stonkbot_install_model (variant: large, medium, small, relational).`
  }
  const lines = res.models.map((m: any) => `${m.label} — ${m.size_mb} MB (${m.path})`)
  return `Installed Kumo models:\n${lines.join("\n")}`
}

async function installModel(variant: string, task: string, signal?: AbortSignal): Promise<string> {
  const res = await api("/api/download-model", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      variant,
      task,
      folder: path.join(ROOT_FOLDER, "models"),
    }),
    signal,
  })
  const jobId = res.job.id
  for (let i = 0; i < 600; i++) {
    if (signal?.aborted) throw new Error("cancelled")
    const jobRes = await api(`/api/jobs/${jobId}`, { signal })
    const job = jobRes.job
    if (job.state === "done") {
      return `Installed ${job.result?.files?.join(", ") || variant} into ${ROOT_FOLDER}/models (${job.result?.size_mb ?? "?"} MB).`
    }
    if (job.state === "error") throw new Error(job.message || "install failed")
    await new Promise((r) => setTimeout(r, 1500))
  }
  throw new Error("install timed out")
}

/* ---------------- agent self-install ----------------
     The agent registers from ~/.config/opencode/agents/StonkBot.md; a fresh
     machine needs that file, so the plugin installs its own copy (never
     overwriting a user-edited version). */
function ensureAgentFile() {
  const dir = path.join(import.meta.dirname, "agents")
  const src = path.join(dir, "StonkBot.md")
  const agentsDir = path.join(homedir(), ".config", "opencode", "agents")
  const dst = path.join(agentsDir, "StonkBot.md")
  if (!existsSync(src)) return
  try {
    if (!existsSync(dst)) {
      mkdirSync(agentsDir, { recursive: true })
      copyFileSync(src, dst)
      console.error("stonkbot: installed the StonkBot agent file")
    }
  } catch (err: any) {
    console.error(`stonkbot: could not install the agent file: ${err?.message || err}`)
  }
}

/* ---------------- calculator (the Calculator Rule) ----------------
     The agent may never do arithmetic in its head; this is the tool it uses.
     Only digits and math operators are accepted — no code execution. */
const CALC_CHARS = /^[0-9+\-*/%().,\s]+$/
function calcExpression(expr: string): number {
  const src = String(expr || "").replace(/[, ]+/g, "").replace(/(\d)\s*%\s*/g, "($1/100)")
  if (!src || !CALC_CHARS.test(src)) throw new Error("only numbers and + - * / % ( ) are allowed")
  // Recursive descent parser: expr -> term (('+'|'-') term)*
  let i = 0
  function peek() { return src[i] }
  function eat() { return src[i++] }
  function parseExpr(): number {
    let v = parseTerm()
    while (peek() === "+" || peek() === "-") {
      const op = eat()
      const r = parseTerm()
      v = op === "+" ? v + r : v - r
    }
    return v
  }
  function parseTerm(): number {
    let v = parseUnary()
    while (peek() === "*" || peek() === "/") {
      const op = eat()
      const r = parseUnary()
      if (op === "*") v *= r
      else {
        if (r === 0) throw new Error("division by zero")
        v /= r
      }
    }
    return v
  }
  function parseUnary(): number {
    if (peek() === "-") { eat(); return -parseUnary() }
    if (peek() === "+") { eat(); return parseUnary() }
    return parseAtom()
  }
  function parseAtom(): number {
    if (peek() === "(") {
      eat()
      const v = parseExpr()
      if (peek() !== ")") throw new Error("missing )")
      eat()
      return v
    }
    const start = i
    while (peek() >= "0" && peek() <= "9") eat()
    if (peek() === ".") { eat(); while (peek() >= "0" && peek() <= "9") eat() }
    if (i === start) throw new Error(`unexpected '${peek() ?? "end"}'`)
    return parseFloat(src.slice(start, i))
  }
  const v = parseExpr()
  if (i !== src.length) throw new Error(`unexpected '${src[i]}'`)
  return v
}

function stonkbotCalc(expr: string): string {
  const value = calcExpression(expr)
  const rounded = Math.round(value * 1e10) / 1e10
  return `${String(expr).trim()} = ${rounded}`
}

/* ---------------- plugin ---------------- */

export default Plugin.define({
  id: "stonkbot",
  async setup(ctx) {
    ensureAgentFile()
    await ctx.tool.transform((editor) => {
      editor.namespace({
        name: "stonkbot",
        description: "Local Kumo stock prediction brain (paper trading only)",
      })
      editor.add({
        name: "predict",
        description:
          "Run the local Kumo model to predict whether a ticker goes up on the next trading day. The only allowed source of prediction numbers. If the result starts with 'Prediction failed', tell the user what went wrong — do not call it again in a loop.",
        input: {
          type: "object",
          properties: {
            ticker: { type: "string", description: "Ticker symbol, e.g. RELIANCE.NS or AAPL" },
          },
          required: ["ticker"],
          additionalProperties: false,
        },
        options: { namespace: "stonkbot" },
        execute: async (input: any, context: any) => {
          await context.progress({ status: "running Kumo on CPU" })
          const ticker = String(input.ticker || "").trim() || "RELIANCE.NS"
          const fail = await ready("Prediction", ctx.options, context.signal)
          if (fail) return { content: fail }
          try {
            return { content: await predict(ticker, context.signal) }
          } catch (err: any) {
            return { content: `Prediction failed for ${ticker}: ${err.message}` }
          }
        },
      })
      editor.add({
        name: "calc",
        description:
          "Calculator for ANY arithmetic (percent change, averages, P/E, close_change, vol_change...). The agent must never do math in its head. Show its result, never your own. Input: the expression, e.g. (105 - 100) / 100 * 100.",
        input: {
          type: "object",
          properties: {
            expression: { type: "string", description: "Math expression with numbers and + - * / % ( )" },
          },
          required: ["expression"],
          additionalProperties: false,
        },
        options: { namespace: "stonkbot" },
        execute: async (input: any) => {
          try {
            return { content: stonkbotCalc(String(input.expression || "")) }
          } catch (err: any) {
            return { content: `calc failed: ${err.message}` }
          }
        },
      })
      editor.add({
        name: "yoink",
        description: "Fetch a year of daily prices for a ticker and store them locally.",
        input: {
          type: "object",
          properties: { ticker: { type: "string" } },
          required: ["ticker"],
          additionalProperties: false,
        },
        options: { namespace: "stonkbot" },
        execute: async (input: any, context: any) => {
          const ticker = String(input.ticker || "").trim() || "RELIANCE.NS"
          const fail = await ready("Data fetch", ctx.options, context.signal)
          if (fail) return { content: fail }
          try {
            return { content: await yoink(ticker, context.signal) }
          } catch (err: any) {
            return { content: `Data fetch failed for ${ticker}: ${err.message}` }
          }
        },
      })
      editor.add({
        name: "check",
        description: "Compare past predictions with the real next-day close and update the scoreboard.",
        input: { type: "object", properties: {}, additionalProperties: false },
        options: { namespace: "stonkbot" },
        execute: async (_input: any, context: any) => {
          const fail = await ready("Check", ctx.options, context.signal)
          if (fail) return { content: fail }
          try {
            return { content: await check(context.signal) }
          } catch (err: any) {
            return { content: `Check failed: ${err.message}` }
          }
        },
      })
      editor.add({
        name: "scoreboard",
        description: "Show the stored prediction log with outcomes.",
        input: { type: "object", properties: {}, additionalProperties: false },
        options: { namespace: "stonkbot" },
        execute: async (_input: any, context: any) => {
          const fail = await ready("Scoreboard", ctx.options, context.signal)
          if (fail) return { content: fail }
          try {
            return { content: await scoreboard(context.signal) }
          } catch (err: any) {
            return { content: `Scoreboard failed: ${err.message}` }
          }
        },
      })
      editor.add({
        name: "models",
        description: "List the Kumo models installed on this PC.",
        input: { type: "object", properties: {}, additionalProperties: false },
        options: { namespace: "stonkbot" },
        execute: async (_input: any, context: any) => {
          const fail = await ready("Model list", ctx.options, context.signal)
          if (fail) return { content: fail }
          try {
            return { content: await models(context.signal) }
          } catch (err: any) {
            return { content: `Model list failed: ${err.message}` }
          }
        },
      })
      editor.add({
        name: "install_model",
        description:
          "Download Kumo model weights from Hugging Face (public, no account). Use when no model is installed.",
        input: {
          type: "object",
          properties: {
            variant: {
              type: "string",
              enum: ["large", "medium", "small", "relational"],
              description: "Kumo variant (default large)",
            },
            task: {
              type: "string",
              enum: ["classification", "regression"],
              description: "classification predicts up/down (default)",
            },
          },
          additionalProperties: false,
        },
        options: { namespace: "stonkbot" },
        execute: async (input: any, context: any) => {
          const variant = String(input.variant || "large")
          const task = String(input.task || "classification")
          await context.progress({ status: `downloading Kumo ${variant}` })
          const fail = await ready("Install", ctx.options, context.signal)
          if (fail) return { content: fail }
          try {
            return { content: await installModel(variant, task, context.signal) }
          } catch (err: any) {
            return { content: `Install failed: ${err.message}` }
          }
        },
      })
    })

    await ctx.command.transform((editor) => {
      const defs: Array<{ name: string; description: string; needsTicker?: boolean; make: (ticker?: string) => string }> = [
        {
          name: "predict",
          description: "Run a Kumo prediction for a ticker, e.g. /predict RELIANCE.NS",
          needsTicker: true,
          make: (t) => `Run a Kumo prediction for ${String(t || "RELIANCE.NS").toUpperCase()} using the stonkbot_predict tool and report it in the StonkBot answer format.`,
        },
        {
          name: "yoink",
          description: "Fetch and store daily prices for a ticker, e.g. /yoink RELIANCE.NS",
          needsTicker: true,
          make: (t) => `Fetch daily prices for ${String(t || "RELIANCE.NS").toUpperCase()} with the stonkbot_yoink tool and confirm what was stored.`,
        },
        {
          name: "check",
          description: "Check past predictions against real closes and update the scoreboard",
          make: () => `Use the stonkbot_check tool to compare past predictions with the real next-day close, then summarize the record.`,
        },
        {
          name: "scoreboard",
          description: "Show the StonkBot prediction log",
          make: () => `Use the stonkbot_scoreboard tool and show the prediction log.`,
        },
        {
          name: "models",
          description: "List installed Kumo models",
          make: () => `Use the stonkbot_models tool and report which Kumo models are installed on this PC.`,
        },
      ]
      defs.forEach((def) => {
        editor.add({
          name: def.name,
          description: def.description,
          execute: async ({ sessionID, prompt, delivery }: any) => {
            const raw = String((prompt && prompt.text) || "").trim()
            const ticker = raw.split(/\s+/)[0] || ""
            if (!ticker && def.needsTicker) {
              await ctx.session.prompt({
                ...prompt,
                sessionID,
                text: `The /${def.name} command needs a ticker — try /${def.name} RELIANCE.NS`,
                delivery,
              })
              return
            }
            await ctx.session.prompt({
              ...prompt,
              sessionID,
              text: def.make(ticker),
              delivery,
            })
          },
        })
      })
    })

    // Start the backend in the background so plugin load never blocks on it;
    // every tool calls ready() before hitting the API.
    void ensureBackend(ctx.options)
      .then((state) => {
        if (!state.ok) {
          console.error(`stonkbot: backend unavailable (${state.error}) — tools will report it until it starts`)
        }
      })
      .catch((err) => {
        console.error(`stonkbot: backend start failed: ${err?.message || err}`)
      })

    return () => {
      if (child) {
        try {
          child.kill()
        } catch {}
        child = null
      }
      ensurePromise = null
    }
  },
})