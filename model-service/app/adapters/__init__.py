"""One adapter per family of models: the code that turns a request of the contract into what a model takes, and back."""

from __future__ import annotations

from pathlib import Path

from app.adapters.base import Adapter
from app.catalog import Entry


def adapter_for(entry: Entry, weights: Path) -> Adapter:
    """The adapter an entry of the catalog names. Imported here, so that listing models loads no model."""
    if entry.adapter == "chronos2":
        from app.adapters.chronos2 import Chronos2Adapter

        return Chronos2Adapter(entry, weights)
    raise ValueError(f"No adapter is called “{entry.adapter}”.")
