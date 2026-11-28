"""Ask a real model of the catalog for a forecast, by hand.

    python -m scripts.try_model
    python -m scripts.try_model --series 107 --history 336 --horizon 72 --companions
    python -m scripts.try_model --request a-request.json

This is the only place where a real model is loaded outside the running
service: the tests never load one. It needs the weights on this disk
(`python -m scripts.fetch_weights`).

Without `--request`, the series are made up here: a daily and a weekly rhythm,
some noise, a few gaps. They are there to see the model answer and to time it.
They are not data of any network, and what comes out is not a forecast of
anything.
"""

from __future__ import annotations

import argparse
import json
import math
import random
import sys
import time
from datetime import datetime, timedelta, timezone

from app.adapters import adapter_for
from app.catalog import read_catalog, weights_of
from app.contract import CONTRACT_VERSION, STEP_SECONDS, Refused, answer_of, check_forecast, read_request


def made_up_request(series: int, history: int, horizon: int, companions: bool, seed: int = 7) -> dict:
    rng = random.Random(seed)
    origin = datetime(2026, 11, 28, 6, 0, tzinfo=timezone.utc)
    start = origin - timedelta(hours=history)
    hours = [(start + timedelta(hours=i)) for i in range(history + horizon)]
    out = []
    for n in range(series):
        base, swing, weekly = rng.uniform(40, 130), rng.uniform(5, 25), rng.uniform(0, 10)
        target = []
        for at in hours[:history]:
            v = base + swing * math.sin((at.hour - 9) / 24 * 2 * math.pi) + weekly * (1 if at.weekday() < 5 else -1) + rng.gauss(0, 4)
            target.append(None if rng.random() < 0.03 else round(max(0.0, v), 1))
        item: dict = {"id": f"s{n + 1}", "target": target}
        if companions:
            item["past"] = {"present": [None if v is None else round(v * 0.4 + rng.gauss(0, 2), 1) for v in target]}
            item["known"] = {"hour": [at.hour for at in hours], "weekday": [at.weekday() for at in hours]}
        out.append(item)
    return {
        "contract": CONTRACT_VERSION,
        "step": "hour",
        "historyStart": start.isoformat().replace("+00:00", "Z"),
        "origin": origin.isoformat().replace("+00:00", "Z"),
        "history": history,
        "horizon": horizon,
        "bounds": {"min": 0, "max": None},
        "series": out,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Ask a real model of the catalog for a forecast.")
    parser.add_argument("--model", default=None, help="a name of models.json; the first one when left out")
    parser.add_argument("--request", default=None, help="a request of the contract, as a JSON file")
    parser.add_argument("--series", type=int, default=20)
    parser.add_argument("--history", type=int, default=336)
    parser.add_argument("--horizon", type=int, default=72)
    parser.add_argument("--companions", action="store_true", help="add a past companion and the calendar")
    parser.add_argument("--out", default=None, help="write the answer to this file")
    args = parser.parse_args()

    entries = read_catalog()
    entry = next((e for e in entries if e.name == (args.model or entries[0].name)), None)
    if entry is None:
        print(f"No model is called “{args.model}”. The catalog has: {', '.join(e.name for e in entries)}.", file=sys.stderr)
        return 1

    if args.request:
        with open(args.request, encoding="utf-8") as f:
            body = json.load(f)
        what = f"the request of {args.request}"
    else:
        body = made_up_request(args.series, args.history, args.horizon, args.companions)
        what = "made-up series (not data of any network)"
    try:
        request = read_request(body)
    except Refused as e:
        print(f"request refused: {e}", file=sys.stderr)
        return 1

    adapter = adapter_for(entry, weights_of(entry))
    started = time.perf_counter()
    adapter.load()
    loaded = time.perf_counter() - started
    print(f"{entry.label} loaded in {loaded:.1f} s  ({adapter.version()})")
    print(f"what it says of itself: {json.dumps(adapter.facts())}")

    started = time.perf_counter()
    try:
        forecasts = adapter.forecast(request)
        check_forecast(request, forecasts)
    except Refused as e:
        print(f"answer refused: {e}", file=sys.stderr)
        return 1
    took = time.perf_counter() - started
    step = STEP_SECONDS[request.step] // 3600
    print(f"{len(forecasts)} series, {request.history} steps of history, {request.horizon} ahead, on {what}: {took:.1f} s")
    first = forecasts[0]
    for h in sorted({0, min(5, request.horizon - 1), min(23, request.horizon - 1), request.horizon - 1}):
        print(f"  {first.id}  +{(h + 1) * step:>3} h   low {first.low[h]:8.2f}   likely {first.likely[h]:8.2f}   high {first.high[h]:8.2f}")
    if args.out:
        with open(args.out, "w", encoding="utf-8") as f:
            json.dump(answer_of(entry.name, adapter.version(), forecasts), f)
        print(f"answer written to {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
