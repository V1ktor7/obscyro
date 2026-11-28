"""What the tests share: a request of the contract, and a model that is not one."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from app.adapters.base import Adapter
from app.catalog import Entry
from app.contract import Forecast, Request

ENTRY = Entry(
    name="chronos-2",
    label="Chronos-2",
    adapter="chronos2",
    repo="amazon/chronos-2",
    revision="29ec3766d36d6f73f0696f85560a422f50e8498c",
    licence="Apache-2.0",
    files=("config.json", "model.safetensors"),
)


def request_body(history: int = 4, horizon: int = 2, **over: Any) -> dict[str, Any]:
    """A small request that keeps the contract: two series, four hours of history, two ahead."""
    body: dict[str, Any] = {
        "contract": 1,
        "step": "hour",
        "historyStart": "2026-11-28T02:00:00.000Z",
        "origin": "2026-11-28T06:00:00.000Z",
        "history": history,
        "horizon": horizon,
        "bounds": {"min": 0, "max": None},
        "series": [
            {"id": "s1", "target": [80, None, 90, 95]},
            {"id": "s2", "target": [10.5, 11, None, 12]},
        ],
    }
    body.update(over)
    return body


class FakeAdapter(Adapter):
    """Stands in for a model: answers the last value it was shown, with a range of one around it."""

    range_text = "made up for a test"

    def __init__(self, entry: Entry = ENTRY, fail_load: str | None = None, answer: Any = None) -> None:
        super().__init__(entry, Path("nowhere"))
        self.fail_load = fail_load
        self.answer = answer
        self.loaded = False
        self.asked: list[Request] = []

    def load(self) -> None:
        if self.fail_load:
            raise RuntimeError(self.fail_load)
        self.loaded = True

    def version(self) -> str:
        return "fake 1"

    def forecast(self, request: Request) -> list[Forecast]:
        self.asked.append(request)
        if self.answer is not None:
            return self.answer(request) if callable(self.answer) else self.answer
        out = []
        for s in request.series:
            last = next(v for v in reversed(s.target) if v is not None)
            out.append(Forecast(id=s.id, low=[last - 1] * request.horizon, likely=[last] * request.horizon, high=[last + 1] * request.horizon))
        return out
