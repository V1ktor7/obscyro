"""The contract of a forecasting model, as this service keeps it.

It is the same contract the API writes in `backend/src/services/forecast-contract.ts`,
version 1, read from the other side:

  what arrives     for each target series, its history on a regular grid, gaps
                   included; companion series of the past; companion series
                   known ahead, given over the horizon too; the step; the
                   horizon; what the measure can be.
  what leaves      for each series and each step of the horizon, a low, a
                   likely and a high value. Nothing else.

A request names no place and no person: a series arrives under an opaque label
("s1"). This service has no way to know what it stands for, and no database to
look it up in.

Everything here is refused with its reason, never repaired: a request that
holds a field the contract does not know is not read at all, so that nothing
beyond the contract can ever be sent here unnoticed.

No model and no heavy import in this file.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

CONTRACT_VERSION = 1

STEP_SECONDS = {"hour": 3_600, "day": 86_400}

# The same ceilings as the API. A request past them is refused, not truncated.
HORIZON_MAX = 336
HISTORY_MAX = 2_160
SERIES_MAX = 300
COMPANIONS_MAX = 16
LABEL_MAX = 64

Cell = float | None


class Refused(Exception):
    """A request or an answer that does not keep the contract, and why."""


@dataclass(frozen=True)
class Bounds:
    """What the measure can be. None where there is no bound."""

    min: float | None = None
    max: float | None = None


@dataclass(frozen=True)
class Series:
    id: str
    target: list[Cell]
    # Known up to the origin: as long as the history.
    past: dict[str, list[Cell]] = field(default_factory=dict)
    # Known ahead: the history, then the horizon.
    known: dict[str, list[Cell]] = field(default_factory=dict)


@dataclass(frozen=True)
class Request:
    step: str
    history_start: str
    origin: str
    history: int
    horizon: int
    bounds: Bounds
    series: list[Series]


@dataclass(frozen=True)
class Forecast:
    id: str
    low: list[float]
    likely: list[float]
    high: list[float]


def _is_number(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def _only(raw: dict, allowed: tuple[str, ...], where: str) -> None:
    for key in raw:
        if key not in allowed:
            raise Refused(f"{where} holds “{key}”, which the contract does not know.")


def _count(raw: dict, key: str, most: int, what: str) -> int:
    value = raw.get(key)
    if not isinstance(value, int) or isinstance(value, bool) or value < 1 or value > most:
        raise Refused(f"{what} is 1 to {most} steps.")
    return value


def _instant(raw: dict, key: str) -> datetime:
    value = raw.get(key)
    if not isinstance(value, str):
        raise Refused(f"The request does not say its “{key}”.")
    try:
        at = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as e:
        raise Refused(f"“{key}” is not an instant: {value[:40]}.") from e
    if at.tzinfo is None:
        raise Refused(f"“{key}” does not say its time zone.")
    return at


def _cells(values: Any, length: int, why_short: str, where: str) -> list[Cell]:
    if not isinstance(values, list):
        raise Refused(f"{where} is not a list of values.")
    if len(values) != length:
        raise Refused(why_short.format(n=len(values)))
    out: list[Cell] = []
    for i, v in enumerate(values):
        if v is None:
            out.append(None)
        elif _is_number(v):
            out.append(float(v))
        else:
            raise Refused(f"{where}: value {i + 1} is neither a number nor a gap.")
    return out


def _companions(raw: Any, length: int, series_id: str, kind: str, covers: str) -> dict[str, list[Cell]]:
    if raw is None:
        return {}
    if not isinstance(raw, dict):
        raise Refused(f"Series “{series_id}”: “{kind}” is not a set of named series.")
    if len(raw) > COMPANIONS_MAX:
        raise Refused(f"Series “{series_id}” carries {len(raw)} companions known {covers}, where {COMPANIONS_MAX} is the most.")
    out: dict[str, list[Cell]] = {}
    for name, values in raw.items():
        if not isinstance(name, str) or not name or len(name) > LABEL_MAX:
            raise Refused(f"Series “{series_id}”: a companion has no usable name.")
        out[name] = _cells(
            values,
            length,
            f"Series “{series_id}”: the companion “{name}” does not cover {covers}.",
            f"Series “{series_id}”, companion “{name}”",
        )
    return out


def read_request(body: Any) -> Request:
    """A request held against the contract, or the reason it is refused."""
    if not isinstance(body, dict):
        raise Refused("The request is not an object.")
    _only(body, ("contract", "step", "historyStart", "origin", "history", "horizon", "bounds", "series"), "The request")
    if body.get("contract") != CONTRACT_VERSION or isinstance(body.get("contract"), bool):
        raise Refused(f"The request is in version {body.get('contract')!r} of the contract; this service speaks version {CONTRACT_VERSION}.")
    step = body.get("step")
    if step not in STEP_SECONDS:
        raise Refused(f"A step is {' or '.join(STEP_SECONDS)}.")
    horizon = _count(body, "horizon", HORIZON_MAX, "A horizon")
    history = _count(body, "history", HISTORY_MAX, "A history")
    start, origin = _instant(body, "historyStart"), _instant(body, "origin")
    if (origin - start).total_seconds() != history * STEP_SECONDS[step]:
        raise Refused(f"The history does not end at the origin: {history} steps of one {step} do not fit between “historyStart” and “origin”.")

    raw_bounds = body.get("bounds")
    bounds = Bounds()
    if raw_bounds is not None:
        if not isinstance(raw_bounds, dict):
            raise Refused("“bounds” is not an object.")
        _only(raw_bounds, ("min", "max"), "“bounds”")
        low, high = raw_bounds.get("min"), raw_bounds.get("max")
        for name, v in (("min", low), ("max", high)):
            if v is not None and not _is_number(v):
                raise Refused(f"“bounds.{name}” is neither a number nor absent.")
        if low is not None and high is not None and low > high:
            raise Refused("“bounds” are out of order.")
        bounds = Bounds(min=None if low is None else float(low), max=None if high is None else float(high))

    raw_series = body.get("series")
    if not isinstance(raw_series, list) or not raw_series:
        raise Refused("There is no series to forecast.")
    if len(raw_series) > SERIES_MAX:
        raise Refused(f"One request carries {SERIES_MAX} series at most.")
    series: list[Series] = []
    seen: set[str] = set()
    for i, raw in enumerate(raw_series):
        if not isinstance(raw, dict):
            raise Refused(f"Series {i + 1} is not an object.")
        sid = raw.get("id")
        if not isinstance(sid, str) or not sid or len(sid) > LABEL_MAX:
            raise Refused(f"Series {i + 1} has no label.")
        if sid in seen:
            raise Refused(f"The request holds the series “{sid}” twice.")
        seen.add(sid)
        _only(raw, ("id", "target", "past", "known"), f"Series “{sid}”")
        target = _cells(
            raw.get("target"),
            history,
            f"Series “{sid}” carries {{n}} values of history, where {history} were announced.",
            f"Series “{sid}”",
        )
        past = _companions(raw.get("past"), history, sid, "past", "the history")
        known = _companions(raw.get("known"), history + horizon, sid, "known", "the history and the horizon")
        twice = sorted(set(past) & set(known))
        if twice:
            raise Refused(f"Series “{sid}”: the companion “{twice[0]}” is given both as known up to the origin and as known ahead.")
        series.append(Series(id=sid, target=target, past=past, known=known))
    return Request(step=step, history_start=body["historyStart"], origin=body["origin"], history=history, horizon=horizon, bounds=bounds, series=series)


def check_forecast(request: Request, forecasts: list[Forecast]) -> None:
    """What a model answered, held against the request before it leaves this service.

    The API checks every answer again on its side. Checking here means a served
    model that goes wrong is caught with a reason that names it, and that this
    service never hands on an answer it knows to be off the contract.
    """
    asked = [s.id for s in request.series]
    got = [f.id for f in forecasts]
    if got != asked:
        missing = [i for i in asked if i not in set(got)]
        if missing:
            raise Refused(f"There is no forecast for the series “{missing[0]}”: {len(set(got) & set(asked))} of {len(asked)} came back.")
        raise Refused("The forecasts did not come back as the series were sent.")
    for f in forecasts:
        for band, values in (("low", f.low), ("likely", f.likely), ("high", f.high)):
            if len(values) != request.horizon:
                raise Refused(f"Series “{f.id}” has {len(values)} {band} values, where the horizon is {request.horizon} steps.")
            for h, v in enumerate(values):
                if not _is_number(v):
                    raise Refused(f"Series “{f.id}”: the {band} value of step {h + 1} is not a number.")
        for h in range(request.horizon):
            low, likely, high = f.low[h], f.likely[h], f.high[h]
            if low > likely or likely > high:
                raise Refused(f"Series “{f.id}”, step {h + 1}: the range is out of order (low {low}, likely {likely}, high {high}).")
            if request.bounds.min is not None and low < request.bounds.min:
                raise Refused(f"Series “{f.id}”, step {h + 1}: {low} is below {request.bounds.min}, which this measure cannot be.")
            if request.bounds.max is not None and high > request.bounds.max:
                raise Refused(f"Series “{f.id}”, step {h + 1}: {high} is above {request.bounds.max}, which this measure cannot be.")


def answer_of(name: str, version: str, forecasts: list[Forecast]) -> dict[str, Any]:
    """The answer of the contract: the forecasts, and which model made them. Nothing else."""
    return {
        "contract": CONTRACT_VERSION,
        "model": {"name": name, "version": version},
        "series": [{"id": f.id, "low": f.low, "likely": f.likely, "high": f.high} for f in forecasts],
    }
