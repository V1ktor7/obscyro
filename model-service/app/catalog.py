"""Which models this service serves, and where their weights come from.

The service is not named after a model: it serves every model listed in
`models.json`, each under its own name. An imported model of the Studio names
one of them ("chronos-2"), and the API sends that name with each request.

A model enters the list with four facts that are never left to chance:

  the repository it comes from, and the exact revision. A commit, never a
      branch: "main" moves, and a forecast has to say which model made it.
  the files it is made of. Weights are `.safetensors`, which hold numbers and
      nothing else. A pickle can run code when it is opened: no such file is
      ever fetched, so none can be loaded.
  the adapter that speaks to it: the one file of code that turns a request of
      the contract into what this family of models takes, and back.
  its licence, shown to whoever imports it.

No heavy import here: this file is read at build time, before the weights are
fetched, and by tests that never load a model.
"""

from __future__ import annotations

import json
import os
import re
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CATALOG_FILE = ROOT / "models.json"

# The only kinds of file a model may be made of.
SAFE_SUFFIXES = (".json", ".safetensors")
# The adapters this service has code for. One per family of models.
ADAPTERS = ("chronos2",)

NAME = re.compile(r"^[a-z0-9][a-z0-9._-]{0,63}$")
COMMIT = re.compile(r"^[0-9a-f]{40}$")
REPO = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*/[A-Za-z0-9][A-Za-z0-9._-]*$")
FILE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")


class CatalogError(ValueError):
    """The list of models is wrong, and the reason."""


@dataclass(frozen=True)
class Entry:
    name: str
    label: str
    adapter: str
    repo: str
    revision: str
    licence: str
    files: tuple[str, ...]


def _text(raw: dict, key: str, where: str) -> str:
    value = raw.get(key)
    if not isinstance(value, str) or not value.strip():
        raise CatalogError(f"{where}: “{key}” is missing.")
    return value.strip()


def parse_catalog(data: object) -> list[Entry]:
    """The list of models, checked. The first thing wrong is said."""
    if not isinstance(data, dict) or not isinstance(data.get("models"), list):
        raise CatalogError("The catalog has no list of models.")
    entries: list[Entry] = []
    seen: set[str] = set()
    for i, raw in enumerate(data["models"]):
        where = f"Model {i + 1}"
        if not isinstance(raw, dict):
            raise CatalogError(f"{where} is not an object.")
        name = _text(raw, "name", where)
        where = f"Model “{name}”"
        if not NAME.match(name):
            raise CatalogError(f"{where}: a name is lower case letters, digits, dots, dashes and underscores.")
        if name in seen:
            raise CatalogError(f"{where} is listed twice.")
        seen.add(name)
        adapter = _text(raw, "adapter", where)
        if adapter not in ADAPTERS:
            raise CatalogError(f"{where}: no adapter is called “{adapter}”. This service has: {', '.join(ADAPTERS)}.")
        repo = _text(raw, "repo", where)
        if not REPO.match(repo):
            raise CatalogError(f"{where}: “{repo}” is not a repository (owner/name).")
        revision = _text(raw, "revision", where)
        if not COMMIT.match(revision):
            raise CatalogError(f"{where}: the revision is a full commit (40 hexadecimal characters), never a branch.")
        files = raw.get("files")
        if not isinstance(files, list) or not files or not all(isinstance(f, str) for f in files):
            raise CatalogError(f"{where}: “files” lists the files the model is made of.")
        for f in files:
            if not FILE.match(f):
                raise CatalogError(f"{where}: “{f}” is not a plain file name.")
            if not f.endswith(SAFE_SUFFIXES):
                raise CatalogError(f"{where}: “{f}” is refused. A model is made of {' and '.join(SAFE_SUFFIXES)} files only: a pickle can run code when it is opened.")
        if not any(f.endswith(".safetensors") for f in files):
            raise CatalogError(f"{where} lists no weights (.safetensors).")
        entries.append(
            Entry(
                name=name,
                label=_text(raw, "label", where),
                adapter=adapter,
                repo=repo,
                revision=revision,
                licence=_text(raw, "licence", where),
                files=tuple(files),
            )
        )
    if not entries:
        raise CatalogError("The catalog lists no model.")
    return entries


def read_catalog(path: Path = CATALOG_FILE) -> list[Entry]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError as e:
        raise CatalogError(f"There is no catalog at {path.name}.") from e
    except json.JSONDecodeError as e:
        raise CatalogError(f"{path.name} is not JSON: {e.msg} (line {e.lineno}).") from e
    return parse_catalog(data)


def model_dir() -> Path:
    """Where the weights are kept. Baked into the image at /models; `weights/` beside the code otherwise."""
    return Path(os.environ.get("MODEL_DIR") or ROOT / "weights")


def weights_of(entry: Entry, base: Path | None = None) -> Path:
    return (base or model_dir()) / entry.name


# Written beside the weights when they are fetched: which revision they are.
REVISION_FILE = "REVISION"


def weights_problem(entry: Entry, base: Path | None = None) -> str | None:
    """Why the weights on disk cannot be served, or None when they are the ones the catalog names."""
    folder = weights_of(entry, base)
    if not folder.is_dir():
        return f"The weights of “{entry.name}” are not on this server: they are fetched when the image is built."
    for f in entry.files:
        if not (folder / f).is_file():
            return f"The weights of “{entry.name}” are incomplete: {f} is missing."
    try:
        kept = (folder / REVISION_FILE).read_text(encoding="utf-8").strip()
    except FileNotFoundError:
        return f"The weights of “{entry.name}” do not say which revision they are."
    if kept != entry.revision:
        return f"The weights of “{entry.name}” are revision {kept[:8]}, where the catalog names {entry.revision[:8]}."
    return None
