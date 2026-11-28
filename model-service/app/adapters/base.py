"""What a model has to offer to be served.

An adapter is the only code that knows a family of models. The rest of the
service knows the contract and nothing else, so a new family is one more file
here and one more entry in `models.json`.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from app.catalog import Entry
from app.contract import Forecast, Request


class Adapter:
    # What the low and the high value of this model mean, in words a screen can show.
    range_text: str = ""
    # Whether the model reads companion series: known up to the origin, and known ahead.
    takes_past: bool = False
    takes_known: bool = False

    def __init__(self, entry: Entry, weights: Path) -> None:
        self.entry = entry
        self.weights = weights

    def load(self) -> None:
        """Read the weights. Slow, done once, off the path of a request."""
        raise NotImplementedError

    def version(self) -> str:
        """Which model answers, exactly: kept with every forecast it makes."""
        raise NotImplementedError

    def forecast(self, request: Request) -> list[Forecast]:
        """One forecast per series of the request, in the order they were sent."""
        raise NotImplementedError

    def facts(self) -> dict[str, Any]:
        """What a person who imports this model is told about it."""
        return {
            "name": self.entry.name,
            "label": self.entry.label,
            "source": self.entry.repo,
            "revision": self.entry.revision,
            "licence": self.entry.licence,
            "range": self.range_text,
            "takes": {"past": self.takes_past, "known": self.takes_known},
        }
