#!/usr/bin/env python3
"""StonkBot local backend - Kumo installs, data storage, price fetch, predictions.

Run it with the existing venv (no extra packages needed, stdlib only):

    ~/kumo-env/bin/python backend/server.py --port 8000

The OpenCode StonkBot plugin talks to this over http://127.0.0.1:8000.
Endpoints (all JSON, CORS open so a hosted frontend can call them):

    GET  /api/health             -> runtime + configured folders
    GET  /api/models[?folder=]  -> scan a local model cache for installed Kumo variants
    GET  /api/models/available   -> variant list + download size (hits Hugging Face)
    POST /api/download-model     -> {variant, task, folder} installs weights from HF
    GET  /api/jobs/<id>          -> progress of a running install
    POST /api/storage/init       -> {folder} creates the StonkBot/ tree (models/, data/, predictions/, logs/)
    GET  /api/storage/tree       -> {folder} lists the tree
    GET  /api/prices/<ticker>    -> {ticker, folder} fetches daily closes (Yahoo)
    POST /api/predict            -> {ticker, folder, models_dir, variant} runs Kumo, saves result
    GET  /api/scoreboard         -> {folder} prediction log
"""

import argparse
import json
import os
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HOME = Path.home()
CONFIG_PATH = HOME / ".stonkbot" / "config.json"
DEFAULT_ROOT = str(HOME / "StonkBot")
DEFAULT_STORAGE_DIR = DEFAULT_ROOT
DEFAULT_MODELS_DIR = str(HOME / "StonkBot" / "models")
DATA_TYPES = ("prices", "news", "earnings", "predictions", "logs")


def models_dir(root):
    return Path(root) / "models"


def data_dir(root, kind):
    """Prices/news/earnings live under data/, with a legacy fallback at the root."""
    new = Path(root) / "data" / kind
    if new.exists():
        return new
    legacy = Path(root) / kind
    return legacy if legacy.exists() else new


def pred_dir(root):
    return Path(root) / "predictions"


def log_dir(root):
    return Path(root) / "logs"

VARIANTS = {
    "small": {
        "repo": "nvidia/Kumo-Tabular", "prefix": "small/",
        "label": "Kumo Tabular Small", "params": "~27M params", "size_mb": 110,
    },
    "medium": {
        "repo": "nvidia/Kumo-Tabular", "prefix": "medium/",
        "label": "Kumo Tabular Medium", "params": "~61M params", "size_mb": 246,
    },
    "large": {
        "repo": "nvidia/Kumo-Tabular", "prefix": "large/",
        "label": "Kumo Tabular Large", "params": "~214M params", "size_mb": 855,
    },
    "relational": {
        "repo": "nvidia/Kumo-Relational", "prefix": "",
        "label": "Kumo Relational", "params": "~31M params", "size_mb": 120,
    },
}

JOBS = {}
JOB_LOCK = threading.Lock()

# sdm pins this revision when it loads Kumo weights - install the same one so
# the file is shared instead of downloaded twice.
MODEL_REVISION = "v1.0.1"


# --------------------------------------------------------------------------- config

def load_config():
    cfg = {"root_dir": DEFAULT_ROOT}
    try:
        if CONFIG_PATH.exists():
            cfg.update(json.loads(CONFIG_PATH.read_text()))
    except Exception:
        pass
    if not cfg.get("root_dir"):
        cfg["root_dir"] = DEFAULT_ROOT
    return cfg


def save_config(cfg):
    CONFIG_PATH.parent.mkdir(parents=True, exist_ok=True)
    CONFIG_PATH.write_text(json.dumps(cfg, indent=2))


def expand(path, fallback):
    raw = str(path or fallback).strip() or fallback
    return Path(os.path.expanduser(raw)).resolve()


def models_dir_from_root(root):
    return Path(root) / "models"


# --------------------------------------------------------------------------- helpers

def dir_size(path):
    """Real disk usage: skip symlinks so HF cache snapshots are not double counted."""
    total = 0
    p = Path(path)
    if not p.exists():
        return 0
    for f in p.rglob("*"):
        try:
            if f.is_symlink():
                continue
            if f.is_file():
                total += f.stat().st_size
        except OSError:
            pass
    return total


def storage_tree(root):
    root = Path(root)
    tree = {"root": str(root), "exists": root.exists(), "folders": {}, "counts": {}}
    for kind in ("prices", "news", "earnings"):
        d = data_dir(root, kind)
        tickers = []
        if d.exists():
            for child in sorted(d.iterdir()):
                if child.is_dir():
                    files = sorted(p.name for p in child.glob("*.json"))
                    tickers.append({"ticker": child.name, "files": len(files),
                                    "latest": files[-1] if files else None})
        tree["folders"]["data/" + kind] = tickers
        tree["counts"]["data/" + kind] = sum(t["files"] for t in tickers)
    for kind, d in (("predictions", pred_dir(root)), ("logs", log_dir(root))):
        tickers = []
        if kind == "predictions" and d.exists():
            for child in sorted(d.iterdir()):
                if child.is_dir():
                    files = sorted(p.name for p in child.glob("*.json"))
                    tickers.append({"ticker": child.name, "files": len(files),
                                    "latest": files[-1] if files else None})
        tree["folders"][kind] = tickers
        tree["counts"][kind] = sum(t["files"] for t in tickers) if tickers else (
            len(list(d.glob("*.txt"))) if d.exists() else 0)
    tree["models_mb"] = round(dir_size(models_dir(root)) / 1e6, 1)
    return tree


def scan_folders():
    """Look for folders on this PC that could be the StonkBot data folder."""
    candidates = []
    seen = set()
    names = [HOME / "StonkBot", HOME / "TradingData"]
    for extra in ("TradingData", "StonkBot"):
        for p in sorted(HOME.glob(extra + "*")) + sorted(HOME.glob(extra.lower() + "*")):
            if p not in names:
                names.append(p)
    for p in names:
        rp = p.resolve()
        if rp in seen or rp == HOME:
            continue
        seen.add(rp)
        exists = rp.exists()
        try:
            size = dir_size(rp)
        except OSError:
            size = 0
        counts = {}
        for kind in ("prices", "news", "earnings"):
            d = data_dir(rp, kind)
            counts[kind] = len(list(d.glob("*/*.json"))) if d.exists() else 0
        candidates.append({
            "path": str(rp),
            "exists": exists,
            "size_mb": round(size / 1e6, 1),
            "prices": counts["prices"], "news": counts["news"], "earnings": counts["earnings"],
            "predictions": len(list(pred_dir(rp).glob("*/*.json"))) if pred_dir(rp).exists() else 0,
            "models_mb": round(dir_size(models_dir(rp)) / 1e6, 1),
            "is_current": str(rp) == load_config()["root_dir"],
        })
    return candidates


def resolve_models_home(path):
    """Resolve a model-cache, hub, repository, or snapshot path to its HF_HOME."""
    source = expand(path, DEFAULT_MODELS_DIR)
    if source.name == "hub":
        return source.parent
    for candidate in (source, *source.parents):
        if candidate.name.startswith("models--nvidia--Kumo-"):
            hub = candidate.parent
            return hub.parent if hub.name == "hub" else hub
    return source


def installed_models(models_dir):
    """Find downloaded Kumo checkpoints in a Hugging Face cache directory."""
    home = resolve_models_home(models_dir)
    hub = home / "hub"
    merged = {}
    for repo_dir in sorted(hub.glob("models--nvidia--Kumo-*")):
        repo_name = repo_dir.name.replace("models--nvidia--", "")
        snapshots = repo_dir / "snapshots"
        if not snapshots.exists():
            continue
        for snap in sorted(snapshots.iterdir()):
            files = []
            for f in sorted(snap.rglob("*.pt")):
                files.append({
                    "file": str(f.relative_to(snap)),
                    "mb": round(f.stat().st_size / 1e6, 1),
                })
            if not files:
                continue
            for variant, meta in VARIANTS.items():
                if meta["repo"].split("/")[-1] != repo_name:
                    continue
                want_prefix = meta["prefix"]
                matched = [f for f in files if want_prefix in f["file"]] if want_prefix else files
                if not matched:
                    continue
                entry = merged.setdefault(variant, {
                    "variant": variant, "label": meta["label"], "repo": meta["repo"],
                    "files": {}, "size_mb": 0.0, "paths": set(),
                })
                for f in matched:
                    entry["files"][f["file"]] = f["mb"]
                    entry["paths"].add(str(snap))
    out = []
    for variant, entry in merged.items():
        out.append({
            "variant": variant,
            "label": entry["label"],
            "repo": entry["repo"],
            "size_mb": round(sum(entry["files"].values()), 1),
            "files": sorted(entry["files"].keys()),
            "path": sorted(entry["paths"])[0],
            "models_dir": str(home),
        })
    return out


def hf_available():
    """Ask Hugging Face what a variant would cost to download."""
    try:
        from huggingface_hub import HfApi
    except Exception as exc:
        return {"ok": False, "error": "huggingface_hub not installed in this python: %s" % exc}
    api = HfApi()
    out = []
    for variant, meta in VARIANTS.items():
        try:
            info = api.model_info(meta["repo"], files_metadata=True)
            files = []
            total = 0
            for s in info.siblings:
                size = s.size or 0
                if s.rfilename.endswith(".pt") and meta["prefix"] in s.rfilename:
                    files.append({"file": s.rfilename, "mb": round(size / 1e6, 1)})
                    total += size
            out.append({
                "variant": variant, "label": meta["label"], "repo": meta["repo"],
                "params": meta["params"], "files": files, "total_mb": round(total / 1e6, 1),
                "installed": False,
            })
        except Exception as exc:
            out.append({"variant": variant, "label": meta["label"], "repo": meta["repo"], "error": str(exc)})
    return {"ok": True, "variants": out}


# --------------------------------------------------------------------------- install

def start_install(variant, task, folder):
    meta = VARIANTS.get(variant)
    if not meta:
        return {"error": "unknown variant %r" % variant}
    models_dir = resolve_models_home(folder)
    job_id = "job-%d" % int(time.time() * 1000)
    job = {"id": job_id, "state": "running", "progress": 0.0, "message": "Starting download...",
           "variant": variant, "task": task, "folder": str(models_dir), "result": None}
    with JOB_LOCK:
        JOBS[job_id] = job

    def run():
        try:
            from huggingface_hub import snapshot_download
            patterns = ["config.json"]
            if task == "regression":
                patterns.append(meta["prefix"] + "regressor.pt")
            else:
                patterns.append(meta["prefix"] + "classifier.pt")
            cache_dir = str(models_dir / "hub")
            job["message"] = "Downloading %s from %s" % (", ".join(patterns), meta["repo"])
            # Same revision sdm pins, so the weights are reused at load time
            # instead of being downloaded a second time.
            path = snapshot_download(repo_id=meta["repo"], revision=MODEL_REVISION,
                                     cache_dir=cache_dir, allow_patterns=patterns)
            job["progress"] = 1.0
            job["state"] = "done"
            job["message"] = "Installed %s (%s)" % (meta["label"], task)
            job["result"] = {"path": path, "files": patterns, "size_mb": round(dir_size(models_dir) / 1e6, 1)}
        except Exception as exc:
            job["state"] = "error"
            job["message"] = "Install failed: %s" % exc
            job["result"] = {"error": str(exc)}

    threading.Thread(target=run, daemon=True).start()
    return job


# --------------------------------------------------------------------------- prices

def fetch_prices(ticker, range_="1y"):
    symbol = ticker.strip().upper()
    if not symbol:
        raise ValueError("ticker required")
    url = ("https://query1.finance.yahoo.com/v8/finance/chart/%s?range=%s&interval=1d"
           % (urllib.parse.quote(symbol), range_))
    req = urllib.request.Request(url, headers={
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) StonkBot/1.0",
        "Accept": "application/json",
    })
    with urllib.request.urlopen(req, timeout=20) as resp:
        data = json.load(resp)
    result = (data.get("chart") or {}).get("result")
    if not result:
        raise ValueError("no data for %s" % symbol)
    res = result[0]
    stamps = res.get("timestamp") or []
    quote = ((res.get("indicators") or {}).get("quote") or [{}])[0]
    closes = quote.get("close") or []
    volumes = quote.get("volume") or []
    rows = []
    for i, ts in enumerate(stamps):
        close = closes[i] if i < len(closes) else None
        if close is None:
            continue
        day = datetime.utcfromtimestamp(ts).strftime("%Y-%m-%d")
        rows.append({"day_id": day, "close": round(float(close), 2),
                     "volume": int(volumes[i] or 0) if i < len(volumes) else 0})
    meta = res.get("meta") or {}
    return {"ticker": symbol, "currency": meta.get("currency"), "exchange": meta.get("exchangeName"),
            "rows": rows, "source": "yahoo-chart"}


def write_price_file(folder, ticker, payload):
    root = data_dir(folder, "prices") / ticker.upper()
    root.mkdir(parents=True, exist_ok=True)
    path = root / (date.today().isoformat() + ".json")
    path.write_text(json.dumps(payload, indent=2))
    return str(path)


# --------------------------------------------------------------------------- predict

def next_business_day(day_str):
    d = datetime.strptime(day_str, "%Y-%m-%d")
    d = d + timedelta(days=1)
    while d.weekday() >= 5:
        d = d + timedelta(days=1)
    return d.strftime("%Y-%m-%d")


def run_predict(ticker, folder, variant, task, models_dir):
    folder = expand(folder, DEFAULT_ROOT)
    selected_models_dir = models_dir or str(folder / "models")
    models = resolve_models_home(selected_models_dir)
    storage = folder
    prices = fetch_prices(ticker)
    rows = prices["rows"]
    if len(rows) < 6:
        return {"error": "need at least 6 daily rows, got %d" % len(rows)}
    write_price_file(storage, prices["ticker"], {
        "ticker": prices["ticker"], "currency": prices.get("currency"),
        "exchange": prices.get("exchange"), "source": prices.get("source"),
        "fetched_at": date.today().isoformat(), "rows": rows,
    })

    columns = ["day_id", "close", "volume", "went_up_next_day"]
    context_rows = []
    for i in range(len(rows) - 1):
        r = rows[i]
        target = "yes" if rows[i + 1]["close"] > r["close"] else "no"
        context_rows.append([r["day_id"], r["close"], r["volume"], target])
    last = rows[-1]
    predict_rows = [[last["day_id"], last["close"], last["volume"], None]]

    request = {"columns": columns, "context_rows": context_rows, "predict_rows": predict_rows,
               "target": "went_up_next_day", "ticker": prices["ticker"],
               "variant": variant, "task": task}
    tmp_dir = storage / ".tmp"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    req_path = tmp_dir / "predict-request.json"
    res_path = tmp_dir / "predict-result.json"
    req_path.write_text(json.dumps(request))

    runner = Path(__file__).with_name("kumo_runner.py")
    env = dict(os.environ)
    env["HF_HOME"] = str(models)
    env.setdefault("PYTHONUNBUFFERED", "1")
    proc = subprocess.run(
        [sys.executable, str(runner), "--request", str(req_path), "--result", str(res_path),
         "--variant", variant, "--task", task, "--models-dir", str(models)],
        capture_output=True, text=True, env=env, timeout=1800,
    )
    if not res_path.exists():
        return {"error": "runner produced no result", "stdout": proc.stdout[-2000:], "stderr": proc.stderr[-2000:]}
    result = json.loads(res_path.read_text())
    if result.get("error"):
        return result

    out_dir = pred_dir(storage) / prices["ticker"]
    out_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y-%m-%d")
    target_day = next_business_day(last["day_id"])
    record = {"ticker": prices["ticker"], "made_at": stamp, "variant": variant, "task": task,
              "predict_for": target_day, "last_data_day": last["day_id"], "context_days": len(context_rows),
              "last_close": last["close"], "probabilities": result.get("probabilities"),
              "prediction": result.get("prediction"), "confidence": result.get("confidence"),
              "outcome": None, "source": "yahoo-chart + Kumo"}
    (out_dir / (stamp + ".json")).write_text(json.dumps(record, indent=2))
    log = log_dir(storage) / "log.txt"
    log.parent.mkdir(parents=True, exist_ok=True)
    with log.open("a") as fh:
        fh.write("%s | %s | %s %s | %s | close %.2f\n" % (
            stamp, prices["ticker"], variant, task, result.get("prediction"), last["close"]))
    for junk in (req_path, res_path):
        try:
            junk.unlink()
        except OSError:
            pass
    return record


def scoreboard(folder):
    storage = expand(folder, DEFAULT_ROOT)
    pdir = pred_dir(storage)
    rows = []
    if pdir.exists():
        for ticker_dir in sorted(pdir.iterdir()):
            if not ticker_dir.is_dir():
                continue
            for f in sorted(ticker_dir.glob("*.json")):
                try:
                    rows.append(json.loads(f.read_text()))
                except Exception:
                    continue
    return {"predictions": rows, "count": len(rows)}


def check_outcomes(folder):
    """Compare stored predictions against the actual next-day close."""
    storage = expand(folder, DEFAULT_ROOT)
    pdir = pred_dir(storage)
    results = []
    if not pdir.exists():
        return {"results": results, "wins": 0, "losses": 0, "pending": 0}

    for ticker_dir in sorted(pdir.iterdir()):
        if not ticker_dir.is_dir():
            continue
        ticker = ticker_dir.name
        closes = {}
        price_dir = data_dir(storage, "prices") / ticker
        if price_dir.exists():
            for pf in sorted(price_dir.glob("*.json")):
                try:
                    data = json.loads(pf.read_text())
                except Exception:
                    continue
                for row in data.get("rows", []):
                    closes[row.get("day_id")] = row.get("close")
        for f in sorted(ticker_dir.glob("*.json")):
            try:
                rec = json.loads(f.read_text())
            except Exception:
                continue
            actual = closes.get(rec.get("predict_for"))
            if actual is not None and rec.get("last_close") is not None:
                went_up = actual > rec["last_close"]
                predicted_up = str(rec.get("prediction", "")).upper() == "YES"
                rec["actual_close"] = actual
                rec["outcome"] = "CORRECT" if went_up == predicted_up else "WRONG"
                f.write_text(json.dumps(rec, indent=2))
            results.append(rec)

    wins = sum(1 for r in results if r.get("outcome") == "CORRECT")
    losses = sum(1 for r in results if r.get("outcome") == "WRONG")
    pending = len(results) - wins - losses
    board = {"updated": datetime.now().isoformat(timespec="seconds"), "wins": wins, "losses": losses,
             "pending": pending, "record": "%d-%d" % (wins, losses), "results": results}
    (storage / "scoreboard.json").write_text(json.dumps(board, indent=2))
    return board


# --------------------------------------------------------------------------- http

class Handler(BaseHTTPRequestHandler):
    server_version = "StonkBot/1.0"

    def log_message(self, fmt, *args):
        if self.server.verbose:
            sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))

    # -- plumbing
    def _send(self, code, payload):
        body = json.dumps(payload, indent=2).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.end_headers()
        self.wfile.write(body)

    def _body(self):
        length = int(self.headers.get("Content-Length") or 0)
        if not length:
            return {}
        try:
            return json.loads(self.rfile.read(length).decode())
        except Exception:
            return {}

    def _query(self):
        from urllib.parse import urlparse, parse_qs
        return {k: v[0] for k, v in parse_qs(urlparse(self.path).query).items()}

    def do_OPTIONS(self):
        # Preflight for POST/PUT: must be 200 with an empty body (a 204 with a
        # body breaks the preflight and the browser reports "Failed to fetch").
        self.send_response(200)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Max-Age", "600")
        self.send_header("Content-Length", "0")
        self.end_headers()

    # -- routes
    def do_GET(self):
        cfg = load_config()
        path = self.path.split("?")[0].rstrip("/") or "/"
        try:
            if path == "/api/health":
                return self._send(200, self._health(cfg))
            if path == "/api/models":
                requested = self._query().get("folder") or str(models_dir(cfg["root_dir"]))
                selected_models_dir = resolve_models_home(requested)
                return self._send(200, {"ok": True, "models_dir": str(selected_models_dir),
                                        "root_dir": cfg["root_dir"],
                                        "models": installed_models(str(selected_models_dir))})
            if path == "/api/models/available":
                return self._send(200, hf_available())
            if path == "/api/storage/tree":
                folder = self._query().get("folder") or cfg["root_dir"]
                return self._send(200, {"ok": True, "root_dir": str(expand(folder, DEFAULT_ROOT)),
                                        "tree": storage_tree(expand(folder, DEFAULT_ROOT))})
            if path == "/api/scoreboard":
                folder = self._query().get("folder") or cfg["root_dir"]
                return self._send(200, {"ok": True, **scoreboard(expand(folder, DEFAULT_ROOT))})
            if path == "/api/check":
                folder = self._query().get("folder") or cfg["root_dir"]
                return self._send(200, {"ok": True, **check_outcomes(expand(folder, DEFAULT_ROOT))})
            if path == "/api/folders/scan":
                return self._send(200, {"ok": True, "current": cfg["root_dir"], "folders": scan_folders()})
            if path.startswith("/api/prices/"):
                ticker = path.split("/api/prices/", 1)[1]
                return self._send(200, {"ok": True, **fetch_prices(ticker)})
            if path.startswith("/api/jobs/"):
                job_id = path.split("/api/jobs/", 1)[1]
                with JOB_LOCK:
                    job = JOBS.get(job_id)
                if not job:
                    return self._send(404, {"ok": False, "error": "unknown job"})
                return self._send(200, {"ok": True, "job": job})
            return self._send(404, {"ok": False, "error": "not found: %s" % path})
        except Exception as exc:
            return self._send(500, {"ok": False, "error": "%s: %s" % (type(exc).__name__, exc)})

    def do_POST(self):
        cfg = load_config()
        path = self.path.split("?")[0].rstrip("/") or "/"
        body = self._body()
        try:
            if path == "/api/download-model":
                variant = body.get("variant") or "small"
                task = body.get("task") or "classification"
                folder = body.get("folder") or str(models_dir(cfg["root_dir"]))
                job = start_install(variant, task, folder)
                return self._send(202, {"ok": True, "job": job})
            if path == "/api/storage/init":
                root = expand(body.get("folder") or cfg["root_dir"], DEFAULT_ROOT)
                root.mkdir(parents=True, exist_ok=True)
                models_dir(root).mkdir(parents=True, exist_ok=True)
                for kind in ("prices", "news", "earnings"):
                    (root / "data" / kind).mkdir(parents=True, exist_ok=True)
                pred_dir(root).mkdir(parents=True, exist_ok=True)
                log_dir(root).mkdir(parents=True, exist_ok=True)
                # tidy up: move an old flat prices/ news/ earnings/ layout into data/
                for kind in ("prices", "news", "earnings"):
                    legacy = root / kind
                    target = root / "data" / kind
                    if legacy.is_dir() and not legacy.is_symlink() and legacy != target:
                        for child in list(legacy.iterdir()):
                            dest = target / child.name
                            if dest.exists():
                                continue
                            child.rename(dest)
                        try:
                            legacy.rmdir()
                        except OSError:
                            pass
                log = log_dir(root) / "log.txt"
                if not log.exists():
                    log.write_text("")
                cfg["root_dir"] = str(root)
                save_config(cfg)
                return self._send(200, {"ok": True, "root_dir": str(root), "tree": storage_tree(root)})
            if path == "/api/storage/rename":
                src = expand(body.get("from"), cfg["root_dir"])
                dst = expand(body.get("to"), DEFAULT_ROOT)
                if not src.exists():
                    return self._send(404, {"ok": False, "error": "%s does not exist" % src})
                if dst.exists():
                    if any(dst.iterdir()):
                        return self._send(409, {"ok": False, "error": "%s is not empty" % dst})
                    shutil.rmtree(dst)
                src.rename(dst)
                cfg["root_dir"] = str(dst)
                save_config(cfg)
                models_dir(dst).mkdir(parents=True, exist_ok=True)
                return self._send(200, {"ok": True, "root_dir": str(dst), "tree": storage_tree(dst)})
            if path == "/api/storage/write":
                folder = body.get("folder") or cfg["root_dir"]
                kind = body.get("kind") or "prices"
                ticker = str(body.get("ticker") or "UNKNOWN").upper()
                stem = body.get("date") or date.today().isoformat()
                payload = body.get("data")
                if kind not in DATA_TYPES:
                    return self._send(400, {"ok": False, "error": "bad kind %r" % kind})
                target = data_dir(expand(folder, DEFAULT_ROOT), kind) / ticker / (stem + ".json")
                target.parent.mkdir(parents=True, exist_ok=True)
                if target.exists() and not body.get("overwrite"):
                    stem = stem + "-" + datetime.now().strftime("%H%M%S")
                    target = target.with_name(stem + ".json")
                target.write_text(json.dumps(payload, indent=2))
                return self._send(200, {"ok": True, "path": str(target)})
            if path == "/api/proxy":
                # Browser CORS blocks direct calls to provider APIs - the
                # backend forwards them from this PC instead.
                target = body.get("url") or ""
                if not target.startswith("http://") and not target.startswith("https://"):
                    return self._send(400, {"ok": False, "error": "bad url"})
                method = (body.get("method") or "POST").upper()
                headers = body.get("headers") or {}
                payload = body.get("body")
                data = None
                if payload is not None:
                    if isinstance(payload, str):
                        data = payload.encode("utf-8")
                    else:
                        data = json.dumps(payload).encode("utf-8")
                    if method == "GET":
                        data = None
                req = urllib.request.Request(target, data=data, method=method)
                for name, value in headers.items():
                    if str(name).lower() in ("host", "content-length", "connection"):
                        continue
                    req.add_header(str(name), str(value))
                if data is not None and "Content-Type" not in headers:
                    req.add_header("Content-Type", "application/json")
                try:
                    with urllib.request.urlopen(req, timeout=180) as resp:
                        raw = resp.read()
                        out_headers = {}
                        for name in ("Content-Type", "Cache-Control"):
                            val = resp.headers.get(name)
                            if val:
                                out_headers[name] = val
                        return self._send(200, {
                            "ok": True, "status": resp.status,
                            "headers": out_headers, "text": raw.decode("utf-8", "replace")
                        })
                except urllib.error.HTTPError as e:
                    detail = e.read().decode("utf-8", "replace")
                    return self._send(200, {
                        "ok": True, "status": e.code,
                        "headers": {"Content-Type": e.headers.get("Content-Type", "text/plain")},
                        "text": detail
                    })
                except Exception as e:
                    return self._send(200, {"ok": False, "error": str(e)})
            if path == "/api/yoink":
                ticker = body.get("ticker") or "RELIANCE.NS"
                folder = body.get("folder") or cfg.get("storage_dir") or cfg["root_dir"]
                root = expand(folder, DEFAULT_STORAGE_DIR)
                prices = fetch_prices(ticker, body.get("range") or "1y")
                path = write_price_file(root, prices["ticker"], {
                    "ticker": prices["ticker"], "currency": prices.get("currency"),
                    "exchange": prices.get("exchange"), "source": prices.get("source"),
                    "fetched_at": date.today().isoformat(), "rows": prices["rows"],
                })
                closes = [r["close"] for r in prices["rows"]]
                return self._send(200, {"ok": True, "ticker": prices["ticker"], "path": path,
                                        "rows": len(prices["rows"]), "first": closes[0] if closes else None,
                                        "last": closes[-1] if closes else None,
                                        "currency": prices.get("currency")})
            if path == "/api/predict":
                result = run_predict(body.get("ticker") or "RELIANCE.NS", body.get("folder") or cfg["root_dir"],
                                     body.get("variant") or "large", body.get("task") or "classification",
                                     body.get("models_dir") or str(models_dir(cfg["root_dir"])))
                if result.get("error"):
                    return self._send(400, {"ok": False, **result})
                return self._send(200, {"ok": True, **result})
            return self._send(404, {"ok": False, "error": "not found: %s" % path})
        except Exception as exc:
            return self._send(500, {"ok": False, "error": "%s: %s" % (type(exc).__name__, exc)})

    def _health(self, cfg):
        info = {"ok": True, "python": sys.version.split()[0], "exe": sys.executable,
                "root_dir": cfg["root_dir"], "models_dir": str(models_dir(cfg["root_dir"]))}
        try:
            import torch
            info["torch"] = torch.__version__
            info["cuda"] = bool(torch.cuda.is_available())
            info["device"] = "cuda" if torch.cuda.is_available() else "cpu"
        except Exception:
            info["torch"] = None
            info["device"] = "unknown"
        try:
            import sdm
            info["sdm"] = getattr(sdm, "__version__", "installed")
        except Exception:
            info["sdm"] = None
        try:
            import huggingface_hub
            info["huggingface_hub"] = huggingface_hub.__version__
        except Exception:
            info["huggingface_hub"] = None
        info["models_installed"] = installed_models(str(models_dir(cfg["root_dir"])))
        return info


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--storage", default=None, help="StonkBot root")
    ap.add_argument("--models", default=None, help="folder for Kumo weights")
    ap.add_argument("--verbose", action="store_true")
    args = ap.parse_args()

    cfg = load_config()
    if args.storage:
        cfg["root_dir"] = str(expand(args.storage, DEFAULT_ROOT))
    if args.models:
        cfg.setdefault("models_dir_legacy", args.models)
    save_config(cfg)

    server = ThreadingHTTPServer((args.host, args.port), Handler)
    server.verbose = args.verbose
    print("StonkBot backend on http://%s:%d" % (args.host, args.port))
    print("  folder : %s  (models, data/, predictions/, logs/)" % cfg["root_dir"])
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nbye")
        server.shutdown()


if __name__ == "__main__":
    main()
