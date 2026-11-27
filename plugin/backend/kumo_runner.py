#!/usr/bin/env python3
"""Kumo inference worker - runs one prediction and writes the result as JSON.

Called by server.py as a subprocess so the model loads in its own process
(which also lets us point HF_HOME at the user's chosen models folder):

    python kumo_runner.py --request req.json --result res.json \
        --variant small --task classification --models-dir ~/TradingData/models
"""

import argparse
import json
import os
import sys
from pathlib import Path


def normalise(record, target):
    """Pull the target's class probabilities out of whatever shape sdm returns."""
    value = record.get(target)
    if isinstance(value, dict):
        return {str(k): float(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return {"class_%d" % i: float(v) for i, v in enumerate(value)}
    # flat columns like went_up_next_day_no / _yes
    out = {}
    for key, val in record.items():
        if key.startswith(target + "_"):
            out[key[len(target) + 1:]] = float(val)
    if out:
        return out
    out = {}
    for key, val in record.items():
        try:
            out[str(key)] = float(val)
        except (TypeError, ValueError):
            continue
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--request", required=True)
    ap.add_argument("--result", required=True)
    ap.add_argument("--variant", default="small")
    ap.add_argument("--task", default="classification")
    ap.add_argument("--models-dir", default=None)
    args = ap.parse_args()

    if args.models_dir:
        os.environ["HF_HOME"] = os.path.expanduser(args.models_dir)

    result_path = Path(args.result)
    try:
        import pandas as pd
        import torch
        import sdm

        req = json.loads(Path(args.request).read_text())
        columns = req["columns"]
        target = req.get("target", "went_up_next_day")
        context_rows = req["context_rows"]
        predict_rows = req["predict_rows"]

        rows = context_rows + predict_rows
        df = pd.DataFrame(rows, columns=columns)
        num_context = len(context_rows)
        df.loc[num_context:, target] = None
        if "day_id" in df.columns:
            df = df.drop(columns=["day_id"])

        stypes = sdm.infer_stypes(df, overrides={target: "categorical"})
        tt = sdm.TableTensor.from_pandas(df, stypes=stypes)
        x_context = tt[:num_context]
        y_context = tt[:num_context][target]
        x_query = tt[num_context:]

        device = "cuda" if torch.cuda.is_available() else "cpu"
        if args.variant == "relational":
            raise RuntimeError(
                "Kumo Relational inference uses PQL queries and is not wired into the "
                "predict endpoint yet - use a Tabular variant (small/medium/large) for now."
            )

        model = sdm.models.KumoTabular(task=args.task, size=args.variant, device=device)
        generator = torch.Generator().manual_seed(42)
        out = model(
            x_context=x_context,
            y_context=y_context,
            x_query=x_query,
            num_estimators=8,
            generator=generator,
        )
        frame = out.to_pandas()
        records = frame.to_dict(orient="records")
        probs = normalise(records[0], target) if records else {}

        prediction = None
        confidence = None
        if probs:
            best = max(probs.items(), key=lambda kv: kv[1])
            prediction = best[0]
            confidence = round(best[1], 4)
            if prediction in ("yes", "no"):
                prediction = prediction.upper()

        payload = {
            "ok": True,
            "variant": args.variant,
            "task": args.task,
            "device": device,
            "probabilities": {k: round(v, 6) for k, v in probs.items()},
            "prediction": prediction,
            "confidence": confidence,
            "context_rows": num_context,
            "raw": records,
        }
    except Exception as exc:
        import traceback
        payload = {"ok": False, "error": "%s: %s" % (type(exc).__name__, exc),
                   "traceback": traceback.format_exc()[-2500:]}

    result_path.parent.mkdir(parents=True, exist_ok=True)
    result_path.write_text(json.dumps(payload, indent=2, default=str))
    print(json.dumps({k: v for k, v in payload.items() if k != "raw"}))
    return 0 if payload.get("ok") else 1


if __name__ == "__main__":
    sys.exit(main())
