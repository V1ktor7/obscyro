"""The list of served models: what may enter it, and what never does."""

from __future__ import annotations

import copy

import pytest

from app.catalog import REVISION_FILE, CatalogError, parse_catalog, read_catalog, weights_problem
from tests.helpers import ENTRY

GOOD = {
    "models": [
        {
            "name": "chronos-2",
            "label": "Chronos-2",
            "adapter": "chronos2",
            "repo": "amazon/chronos-2",
            "revision": "29ec3766d36d6f73f0696f85560a422f50e8498c",
            "licence": "Apache-2.0",
            "files": ["config.json", "model.safetensors"],
        }
    ]
}


def refusal(change) -> str:
    data = copy.deepcopy(GOOD)
    change(data["models"][0])
    with pytest.raises(CatalogError) as e:
        parse_catalog(data)
    return str(e.value)


def test_the_catalog_of_this_service_is_valid_and_serves_chronos_2():
    entries = read_catalog()
    assert [e.name for e in entries] == ["chronos-2"]
    assert entries[0] == ENTRY


def test_a_model_is_pinned_to_a_commit_never_to_a_branch():
    # "main" moves: a forecast could no longer say which model made it.
    assert refusal(lambda m: m.update(revision="main")) == "Model “chronos-2”: the revision is a full commit (40 hexadecimal characters), never a branch."
    assert "never a branch" in refusal(lambda m: m.update(revision="29ec3766"))


@pytest.mark.parametrize("name", ["pytorch_model.bin", "model.pkl", "model.pt", "weights.ckpt", "model.onnx"])
def test_a_pickle_is_never_fetched(name):
    assert refusal(lambda m: m.update(files=["config.json", name])) == (
        f"Model “chronos-2”: “{name}” is refused. A model is made of .json and .safetensors files only: a pickle can run code when it is opened."
    )


def test_a_file_cannot_point_outside_its_folder():
    assert refusal(lambda m: m.update(files=["../model.safetensors"])) == "Model “chronos-2”: “../model.safetensors” is not a plain file name."


def test_a_model_names_an_adapter_this_service_has():
    assert refusal(lambda m: m.update(adapter="timesfm")) == "Model “chronos-2”: no adapter is called “timesfm”. This service has: chronos2."


def test_a_model_without_weights_or_listed_twice_is_refused():
    assert refusal(lambda m: m.update(files=["config.json"])) == "Model “chronos-2” lists no weights (.safetensors)."
    twice = copy.deepcopy(GOOD)
    twice["models"].append(copy.deepcopy(GOOD["models"][0]))
    with pytest.raises(CatalogError) as e:
        parse_catalog(twice)
    assert str(e.value) == "Model “chronos-2” is listed twice."
    with pytest.raises(CatalogError) as e:
        parse_catalog({"models": []})
    assert str(e.value) == "The catalog lists no model."


def test_weights_are_served_only_when_they_are_the_revision_the_catalog_names(tmp_path):
    assert weights_problem(ENTRY, tmp_path) == "The weights of “chronos-2” are not on this server: they are fetched when the image is built."
    folder = tmp_path / "chronos-2"
    folder.mkdir()
    (folder / "config.json").write_text("{}", encoding="utf-8")
    assert weights_problem(ENTRY, tmp_path) == "The weights of “chronos-2” are incomplete: model.safetensors is missing."
    (folder / "model.safetensors").write_bytes(b"")
    assert weights_problem(ENTRY, tmp_path) == "The weights of “chronos-2” do not say which revision they are."
    (folder / REVISION_FILE).write_text("0" * 40 + "\n", encoding="utf-8")
    assert weights_problem(ENTRY, tmp_path) == "The weights of “chronos-2” are revision 00000000, where the catalog names 29ec3766."
    (folder / REVISION_FILE).write_text(ENTRY.revision + "\n", encoding="utf-8")
    assert weights_problem(ENTRY, tmp_path) is None
