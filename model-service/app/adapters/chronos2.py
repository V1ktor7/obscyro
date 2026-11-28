"""Chronos-2, used as it is.

Chronos-2 (Amazon, Apache-2.0) forecasts a series it has never seen, from the
history it is shown at that moment. Nothing is trained here and nothing is
kept between two requests: the same request gives the same answer.

What this file does, and nothing more:

  a gap stays a gap     a missing value is sent as "not a number", which the
                        model masks. It is never a zero and never filled in.
  companions            a series known up to the origin is given as a past
                        covariate. A series known ahead is cut at the origin:
                        its history is a past covariate, its horizon a future
                        one. That is how the model takes them.
  one series at a time  each series is forecast from its own history and its
                        own companions. The model is not asked to share what
                        it sees between the series of a request, so a unit's
                        forecast does not depend on which other units were
                        sent with it.
  the range             low and high are the model's 10th and 90th
                        percentiles, likely is its median. Eight values in ten
                        are expected to fall inside.
  what the measure      the three values are put in order, and brought back
  can be                inside the bounds the request states: a percentile of
                        a count that cannot go below zero is zero at the
                        lowest. The API, for its part, repairs nothing: it
                        refuses an answer out of bounds.

The heavy imports (torch, the chronos package) happen in `load`, not when this
file is read: listing the models and running the tests load nothing.
"""

from __future__ import annotations

import os
import threading
from importlib import metadata
from pathlib import Path
from typing import Any, Callable

import numpy as np

from app.adapters.base import Adapter
from app.catalog import Entry, weights_problem
from app.contract import Forecast, Refused, Request, Series

# The model was trained on these levels among others: no interpolation is needed.
LOW, LIKELY, HIGH = 0.1, 0.5, 0.9
# Decimals kept in an answer. A forecast of an occupancy to a ten-thousandth of a point says nothing more.
DECIMALS = 4
# Threads the model computes with when MODEL_THREADS does not say. A container
# sees every processor of its host but is given a few: left alone, the model
# starts one thread per processor it sees and spends its time waiting for them.
DEFAULT_THREADS = 4


def threads_wanted(env: dict[str, str] | None = None) -> int:
    raw = (env if env is not None else os.environ).get("MODEL_THREADS", "").strip()
    if raw.isdigit() and 1 <= int(raw) <= 64:
        return int(raw)
    return max(1, min(DEFAULT_THREADS, os.cpu_count() or 1))


def _array(values: list[float | None]) -> np.ndarray:
    return np.array([np.nan if v is None else v for v in values], dtype=np.float32)


def _input_of(series: Series, history: int) -> dict[str, Any]:
    """One series as the model takes it."""
    item: dict[str, Any] = {"target": _array(series.target)}
    past = {name: _array(values) for name, values in series.past.items()}
    future = {}
    for name, values in series.known.items():
        past[name] = _array(values[:history])
        future[name] = _array(values[history:])
    if past:
        item["past_covariates"] = past
    if future:
        item["future_covariates"] = future
    return item


class Chronos2Adapter(Adapter):
    range_text = "10th to 90th percentile"
    takes_past = True
    takes_known = True

    def __init__(self, entry: Entry, weights: Path, pipeline_factory: Callable[[Path], Any] | None = None) -> None:
        super().__init__(entry, weights)
        self._factory = pipeline_factory
        self._pipeline: Any = None
        self._package: str | None = None
        # One forecast at a time: two at once would only fight over the same processors.
        self._busy = threading.Lock()

    def load(self) -> None:
        if self._factory is not None:
            self._pipeline = self._factory(self.weights)
            return
        problem = weights_problem(self.entry, self.weights.parent)
        if problem:
            raise RuntimeError(problem)
        import torch
        from chronos import Chronos2Pipeline

        torch.set_num_threads(threads_wanted())
        # A folder on this disk, holding a configuration and safetensors weights: nothing is fetched here.
        pipeline = Chronos2Pipeline.from_pretrained(str(self.weights))
        pipeline.model.eval()
        self._package = metadata.version("chronos-forecasting")
        self._pipeline = pipeline

    def version(self) -> str:
        package = f"chronos-forecasting {self._package}, " if self._package else ""
        return f"{package}{self.entry.repo}@{self.entry.revision[:8]}"

    def facts(self) -> dict[str, Any]:
        facts = super().facts()
        if self._pipeline is not None and self._factory is None:
            # What the model itself says it can read and forecast in one pass.
            facts["limits"] = {"history": int(self._pipeline.model_context_length), "horizon": int(self._pipeline.model_prediction_length)}
        return facts

    def forecast(self, request: Request) -> list[Forecast]:
        if self._pipeline is None:
            raise RuntimeError(f"“{self.entry.name}” is not loaded.")
        # The model takes one shape of input per call: series that carry the same companions go together.
        groups: dict[tuple[tuple[str, ...], tuple[str, ...]], list[int]] = {}
        for i, s in enumerate(request.series):
            groups.setdefault((tuple(sorted(s.past)), tuple(sorted(s.known))), []).append(i)

        out: list[Forecast | None] = [None] * len(request.series)
        with self._busy:
            for indices in groups.values():
                inputs = [_input_of(request.series[i], request.history) for i in indices]
                quantiles, _ = self._pipeline.predict_quantiles(inputs, prediction_length=request.horizon, quantile_levels=[LOW, LIKELY, HIGH])
                if len(quantiles) != len(indices):
                    raise Refused(f"The model answered for {len(quantiles)} series, where {len(indices)} were sent.")
                for i, q in zip(indices, quantiles):
                    out[i] = self._forecast_of(request, request.series[i].id, q)
        return [f for f in out if f is not None]

    def _forecast_of(self, request: Request, sid: str, raw: Any) -> Forecast:
        # One target per series: (1, horizon, 3 levels).
        q = np.asarray(raw, dtype=np.float64)
        if q.shape != (1, request.horizon, 3):
            raise Refused(f"Series “{sid}”: the model answered in a shape this service does not read ({'×'.join(str(n) for n in q.shape)}).")
        q = q[0]
        if not np.isfinite(q).all():
            raise Refused(f"Series “{sid}”: the model gave no value for {int((~np.isfinite(q).all(axis=1)).sum())} of {request.horizon} steps.")
        # Three percentiles estimated apart can cross by a hair: they are put back in order.
        q = np.sort(q, axis=1)
        if request.bounds.min is not None or request.bounds.max is not None:
            q = np.clip(q, request.bounds.min, request.bounds.max)
        q = np.round(q, DECIMALS) + 0.0  # no "-0.0" in an answer
        return Forecast(id=sid, low=q[:, 0].tolist(), likely=q[:, 1].tolist(), high=q[:, 2].tolist())
