/* StonkBot GUI part: desktop theme, side panel (scoreboard + quick predict),
   and a command-palette entry. Runs in every OpenCode Desktop window. */
import { For, createSignal, onCleanup, onMount } from "solid-js"
import { Command, MenuItem, Panel, Plugin, Style, Theme, type PanelTab } from "@opencode/plugin/gui"
import theme from "../stonkbot-theme.json"

const BACKEND = "http://127.0.0.1:8000"

const css = `
[data-plugin="stonkbot"] .sb-row { display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-radius: 8px; }
[data-plugin="stonkbot"] .sb-row:hover { background: color-mix(in oklab, var(--v2-primary, #22c55e) 10%, transparent); }
[data-plugin="stonkbot"] .sb-ok { color: #4ade80; }
[data-plugin="stonkbot"] .sb-bad { color: #f87171; }
[data-plugin="stonkbot"] .sb-pending { color: #a1a1aa; }
[data-plugin="stonkbot"] .sb-actions { display: flex; gap: 6px; flex-wrap: wrap; padding: 8px 10px; }
`

type Prediction = {
  ticker: string
  made_at: string
  predict_for: string
  prediction: string
  probabilities: Record<string, number>
  last_close: number
  outcome: string | null
}

type ApiOk<T> = T & { ok?: boolean; error?: string }

type PredictResult = {
  ticker: string
  predict_for: string
  prediction: string
  probabilities: Record<string, number>
  last_close: number
  context_days: number
}

async function jget<T>(path: string): Promise<T> {
  const res = await fetch(BACKEND + path)
  const data = (await res.json()) as ApiOk<T>
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `backend returned ${res.status}`)
  }
  return data
}

function StonkBotPanel() {
  const [rows, setRows] = createSignal<Prediction[]>([])
  const [status, setStatus] = createSignal("Loading scoreboard…")
  const [variant, setVariant] = createSignal("large")

  async function refresh() {
    try {
      const models = await jget<{ models: Array<{ variant: string }> }>("/api/models")
      const installed = models.models || []
      const preferred = installed.find((m) => m.variant === "large") || installed[0]
      if (preferred) setVariant(preferred.variant)
      const board = await jget<{ predictions: Prediction[] }>("/api/scoreboard")
      const list = (board.predictions || []).slice().reverse()
      setRows(list)
      const wins = list.filter((p) => p.outcome === "CORRECT").length
      const losses = list.filter((p) => p.outcome === "WRONG").length
      const pending = list.filter((p) => !p.outcome).length
      setStatus(
        installed.length
          ? `Kumo ${installed.map((m) => m.variant).join(", ")} installed · record ${wins}-${losses}, ${pending} pending`
          : "No Kumo model installed yet — the chat can install one.",
      )
    } catch (err: any) {
      setStatus("Backend offline — it starts automatically when you chat.")
    }
  }

  async function predict() {
    setStatus("Running Kumo on CPU…")
    try {
      const res = await fetch(BACKEND + "/api/predict", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ticker: "RELIANCE.NS",
          folder: "~/StonkBot",
          variant: variant(),
          task: "classification",
        }),
      }).then(async (r) => {
        const data = (await r.json()) as ApiOk<PredictResult>
        if (!r.ok || data.ok === false) throw new Error(data.error || `backend returned ${r.status}`)
        return data
      })
      const probs = Object.entries(res.probabilities || {})
        .map(([k, v]) => `${k.toUpperCase()} ${(Number(v) * 100).toFixed(1)}%`)
        .join(" / ")
      setStatus(
        `${res.ticker} for ${res.predict_for} → ${res.prediction} (${probs}), last close ${res.last_close}`,
      )
    } catch (err: any) {
      setStatus("Prediction failed: " + (err && err.message ? err.message : err))
    }
    refresh()
  }

  async function check() {
    try {
      const res = await jget<{ record: string }>("/api/check?folder=" + encodeURIComponent("~/StonkBot"))
      setStatus(`Scoreboard updated: record ${res.record}`)
    } catch (err: any) {
      setStatus("Check failed: " + (err && err.message ? err.message : err))
    }
    refresh()
  }

  onMount(() => {
    refresh()
    const timer = setInterval(refresh, 15_000)
    onCleanup(() => clearInterval(timer))
  })

  return (
    <div data-plugin="stonkbot" style={{ padding: "10px", "font-size": "13px", height: "100%", overflow: "auto" }}>
      <div style={{ "font-weight": 700, "margin-bottom": "2px" }}>StonkBot</div>
      <div style={{ opacity: 0.7, "margin-bottom": "10px" }}>Paper trading only · Kumo runs locally on this PC</div>
      <div style={{ "margin-bottom": "8px" }}>{status()}</div>
      <div class="sb-actions">
        <button onClick={() => predict()}>Predict RELIANCE.NS</button>
        <button onClick={() => check()}>Check scoreboard</button>
        <button onClick={() => refresh()}>Refresh</button>
      </div>
      <For each={rows()}>
        {(p) => (
          <div class="sb-row">
            <span style={{ flex: 1 }}>
              <b>{p.ticker}</b> · {p.made_at} → {p.predict_for}: {p.prediction || "?"}
              {p.last_close ? ` · close ${p.last_close}` : ""}
            </span>
            <span
              class={
                p.outcome === "CORRECT" ? "sb-ok" : p.outcome === "WRONG" ? "sb-bad" : "sb-pending"
              }
            >
              {p.outcome || "pending"}
            </span>
          </div>
        )}
      </For>
    </div>
  )
}

export default Plugin.define({
  i18n: {
    en: {
      title: "StonkBot",
      "cmd.predict": "StonkBot: run Kumo prediction…",
      "panel.title": "StonkBot",
    },
  },
  setup(ctx) {
    ctx.add(Theme, theme)
    ctx.add(Style, css)

    const mainTab: PanelTab = {
      id: "main",
      get title() {
        return ctx.t("panel.title")
      },
      closable: "compact",
      fallback: true,
    }

    ctx.add(Panel, {
      id: "main",
      region: "side",
      width: "narrow",
      list: (input) => (input.open.includes("main") ? [mainTab] : []),
      render: () => <StonkBotPanel />,
    })

    ctx.add(
      Command,
      (): Command => ({
        id: "predict",
        title: ctx.t("cmd.predict"),
        keywords: "stonkbot stock kumo predict",
        slash: { name: "stonkbot", arguments: true },
        run: (input) => {
          const session = ctx.sessions.current()
          if (!session) return
          ctx.layout.open(`${ctx.id}:main`, session)
          const ticker = String(input || "").trim().split(/\s+/)[0] || "RELIANCE.NS"
          void session.server.client.session.prompt({
            sessionID: session.id,
            text: `Run a Kumo prediction for ${ticker} using the stonkbot_predict tool and report it in the StonkBot answer format.`,
          }).catch(() => {})
        },
      }),
    )

    ctx.add(
      MenuItem,
      (): MenuItem => {
        const session = ctx.sessions.current()
        return {
          menu: "session.panel",
          id: "open",
          title: ctx.t("panel.title"),
          description: "scoreboard + quick prediction",
          icon: "server",
          keybind: `${ctx.id}.predict`,
          opened: !!session && ctx.layout.state(`${ctx.id}:main`, session) !== "closed",
          run: () => {
            const s = ctx.sessions.current()
            if (s) ctx.layout.open(`${ctx.id}:main`, s)
          },
        }
      },
    )
  },
})