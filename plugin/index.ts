/* StonkBot server part: local Kumo brain behind OpenCode tools + commands.

   - Makes sure the local backend (Python, stdlib only, runs Kumo on CPU) is up,
     starting it on first load and stopping it on unload.
   - Registers the stonkbot_* tools the StonkBot agent uses for every
     prediction (the LLM never computes numbers itself).
   - Registers /predict, /yoink, /check, /scoreboard, /models commands.
*/
import { spawn } from "node:child_process"
import { existsSync, openSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { Plugin } from "@opencode/plugin"

const BACKEND_PORT = 8000
const BACKEND = `http://127.0.0.1:${BACKEND_PORT}`
const ROOT_FOLDER = path.join(homedir(), "StonkBot")
const LOG_FILE = "/tmp/opencode/stonkbot-backend.log"
const HEALTH_TIMEOUT_MS = 2500

let child: ReturnType<typeof spawn> | null = null
let ensurePromise: Promise<{ ok: boolean; error?: string }> | null = null

function pythonFor(dir: string) {
  const venv = path.join(homedir(), "kumo-env", "bin", "python")
  if (existsSync(venv)) return venv
  return process.execPath.endsWith("python") ? process.execPath : "python3"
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

async function waitHealthy(tries = 60) {
  for (let i = 0; i < tries; i++) {
    if (await healthy()) return true
    await new Promise((r) => setTimeout(r, 1000))
  }
  return false
}

async function ensureBackend(): Promise<{ ok: boolean; error?: string }> {
  if (ensurePromise) return ensurePromise
  ensurePromise = (async () => {
    if (await healthy()) return { ok: true }
    const dir = path.join(import.meta.dir, "backend")
    const server = path.join(dir, "server.py")
    if (!existsSync(server)) return { ok: false, error: `missing ${server}` }
    const logFd = openSync(LOG_FILE, "a")
    child = spawn(pythonFor(dir), [server, "--port", String(BACKEND_PORT)], {
      cwd: dir,
      env: { ...process.env, HF_HOME: path.join(ROOT_FOLDER, "models") },
      stdio: ["ignore", logFd, logFd],
      detached: false,
    })
    child.on("exit", () => {
      child = null
      ensurePromise = null
    })
    const ok = await waitHealthy(90)
    return ok ? { ok: true } : { ok: false, error: "backend did not become healthy" }
  })()
  return ensurePromise
}

/** Tools call this so a cold first use still works; cheap when healthy. */
async function ready(errLabel: string): Promise<string | null> {
  const state = await ensureBackend()
  if (!state.ok) return `${errLabel}: local backend unavailable (${state.error}). Start it with: ~/kumo-env/bin/python ~/.config/opencode/plugins/stonkbot/backend/server.py --port 8000`
  return null
}

/* ---------------- backend client ---------------- */

async function api(path: string, init?: RequestInit) {
  const res = await fetch(BACKEND + path, init)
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

async function predict(ticker: string): Promise<string> {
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
  })
  return (
    `Kumo ${res.variant} prediction for ${res.ticker} (for ${res.predict_for}): ` +
    `${res.prediction} — ${fmtProbabilities(res.probabilities)} ` +
    `(from ${res.context_days} trading days, last close ${res.last_close}, ` +
    `data up to ${res.last_data_day}; saved to ${ROOT_FOLDER}/predictions/${res.ticker}/). ` +
    `This is research and education, not financial advice.`
  )
}

async function yoink(ticker: string): Promise<string> {
  const res = await api("/api/yoink", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ticker: ticker.toUpperCase(), folder: ROOT_FOLDER }),
  })
  return (
    `Data for ${res.ticker}: fetched ${res.rows} daily rows ` +
    `(${res.first} → ${res.last} ${res.currency || ""}), saved to ${res.path}`
  )
}

async function check(): Promise<string> {
  const res = await api(`/api/check?folder=${encodeURIComponent(ROOT_FOLDER)}`)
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

async function scoreboard(): Promise<string> {
  const res = await api(`/api/scoreboard?folder=${encodeURIComponent(ROOT_FOLDER)}`)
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

async function models(): Promise<string> {
  const res = await api("/api/models")
  if (!res.models.length) {
    return `No Kumo model installed. I can install one with stonkbot_install_model (variant: large, medium, small, relational).`
  }
  const lines = res.models.map((m: any) => `${m.label} — ${m.size_mb} MB (${m.path})`)
  return `Installed Kumo models:\n${lines.join("\n")}`
}

async function installModel(variant: string, task: string): Promise<string> {
  const res = await api("/api/download-model", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      variant,
      task,
      folder: path.join(ROOT_FOLDER, "models"),
    }),
  })
  const jobId = res.job.id
  for (let i = 0; i < 600; i++) {
    const jobRes = await api(`/api/jobs/${jobId}`)
    const job = jobRes.job
    if (job.state === "done") {
      return `Installed ${job.result?.files?.join(", ") || variant} into ${ROOT_FOLDER}/models (${job.result?.size_mb ?? "?"} MB).`
    }
    if (job.state === "error") throw new Error(job.message || "install failed")
    await new Promise((r) => setTimeout(r, 1500))
  }
  throw new Error("install timed out")
}

/* ---------------- plugin ---------------- */

export default Plugin.define({
  id: "stonkbot",
  async setup(ctx) {
    await ctx.tool.transform((editor) => {
      editor.namespace({
        name: "stonkbot",
        description: "Local Kumo stock prediction brain (paper trading only)",
      })
      editor.add({
        name: "predict",
        description:
          "Run the local Kumo model to predict whether a ticker goes up on the next trading day. The only allowed source of prediction numbers.",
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
          const fail = await ready("Prediction")
          if (fail) return { content: fail }
          try {
            return { content: await predict(ticker) }
          } catch (err: any) {
            return { content: `Prediction failed for ${ticker}: ${err.message}` }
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
        execute: async (input: any) => {
          const ticker = String(input.ticker || "").trim() || "RELIANCE.NS"
          const fail = await ready("Data fetch")
          if (fail) return { content: fail }
          try {
            return { content: await yoink(ticker) }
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
        execute: async () => {
          const fail = await ready("Check")
          if (fail) return { content: fail }
          try {
            return { content: await check() }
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
        execute: async () => {
          const fail = await ready("Scoreboard")
          if (fail) return { content: fail }
          try {
            return { content: await scoreboard() }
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
        execute: async () => {
          const fail = await ready("Model list")
          if (fail) return { content: fail }
          try {
            return { content: await models() }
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
          const fail = await ready("Install")
          if (fail) return { content: fail }
          try {
            return { content: await installModel(variant, task) }
          } catch (err: any) {
            return { content: `Install failed: ${err.message}` }
          }
        },
      })
    })

    await ctx.command.transform((editor) => {
      const defs: Array<{ name: string; description: string; make: (ticker?: string) => string }> = [
        {
          name: "predict",
          description: "Run a Kumo prediction for a ticker (default RELIANCE.NS)",
          make: (t) => `Run a Kumo prediction for ${(t || "RELIANCE.NS").toUpperCase()} using the stonkbot_predict tool and report it in the StonkBot answer format.`,
        },
        {
          name: "yoink",
          description: "Fetch and store daily prices for a ticker (default RELIANCE.NS)",
          make: (t) => `Fetch daily prices for ${(t || "RELIANCE.NS").toUpperCase()} with the stonkbot_yoink tool and confirm what was stored.`,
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
            const text = (prompt && prompt.text) || ""
            const ticker = text.trim().split(/\s+/)[0]
            await ctx.session.prompt({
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
    void ensureBackend().then((state) => {
      if (!state.ok) {
        console.error(`stonkbot: backend unavailable (${state.error}) — tools will report it until it starts`)
      }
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