"""Fetch the weights of every model of the catalog. Run when the image is built.

    python -m scripts.fetch_weights

For each model of `models.json`, the files it lists are fetched from its
repository at the exact revision the catalog names, into MODEL_DIR/<name>/.
Nothing else is fetched: a file that is not listed never reaches the disk, and
the catalog refuses anything but `.json` and `.safetensors`.

The service then starts with no network: the weights are in the image.
"""

from __future__ import annotations

import sys

from app.catalog import REVISION_FILE, CatalogError, read_catalog, weights_of, weights_problem


def main() -> int:
    try:
        entries = read_catalog()
    except CatalogError as e:
        print(f"catalog refused: {e}", file=sys.stderr)
        return 1
    from huggingface_hub import hf_hub_download

    for entry in entries:
        folder = weights_of(entry)
        if weights_problem(entry) is None:
            print(f"{entry.name}: already here ({entry.repo}@{entry.revision[:8]})")
            continue
        folder.mkdir(parents=True, exist_ok=True)
        for name in entry.files:
            print(f"{entry.name}: fetching {name} from {entry.repo}@{entry.revision[:8]}", flush=True)
            hf_hub_download(repo_id=entry.repo, filename=name, revision=entry.revision, local_dir=str(folder))
        (folder / REVISION_FILE).write_text(entry.revision + "\n", encoding="utf-8")
        problem = weights_problem(entry)
        if problem:
            print(f"{entry.name}: {problem}", file=sys.stderr)
            return 1
        size = sum((folder / f).stat().st_size for f in entry.files)
        print(f"{entry.name}: {size / 1_000_000:.0f} MB in {folder}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
