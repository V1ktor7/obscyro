"""The Chronos-2 adapter, against a pipeline that is not the model.

What is held here is what the adapter does on each side of the model: what it
hands it, and what it makes of what comes back. The real model is only loaded
by `scripts/try_model.py`, run by hand.
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import numpy as np
import pytest

from app.adapters.chronos2 import Chronos2Adapter, threads_wanted
from app.contract import Refused, check_forecast, read_request
from tests.helpers import ENTRY, request_body


class FakePipeline:
    """Records what it is asked, and answers what the test tells it to."""

    def __init__(self, answer=None):
        self.calls: list[dict] = []
        self.answer = answer

    def predict_quantiles(self, inputs, prediction_length=None, quantile_levels=None, **kwargs):
        self.calls.append({"inputs": inputs, "prediction_length": prediction_length, "quantile_levels": quantile_levels, "kwargs": kwargs})
        if self.answer is not None:
            return self.answer(inputs, prediction_length), None
        out = []
        for item in inputs:
            last = float(np.nanmax(item["target"]))
            out.append(np.tile(np.array([last - 2, last, last + 2]), (1, prediction_length, 1)))
        return out, None


def adapter_with(pipeline: FakePipeline) -> Chronos2Adapter:
    adapter = Chronos2Adapter(ENTRY, Path("nowhere"), pipeline_factory=lambda _weights: pipeline)
    adapter.load()
    return adapter


def test_a_gap_is_handed_to_the_model_as_a_gap_never_as_a_zero():
    pipeline = FakePipeline()
    adapter_with(pipeline).forecast(read_request(request_body()))
    (call,) = pipeline.calls
    first = call["inputs"][0]["target"]
    assert first.dtype == np.float32
    assert np.isnan(first[1]) and first[0] == 80 and first[2] == 90
    # Nothing but the history: no companion was sent, none is made up.
    assert set(call["inputs"][0]) == {"target"}
    assert call["prediction_length"] == 2
    assert call["quantile_levels"] == [0.1, 0.5, 0.9]
    # The model is not asked to share what it sees between the series of a request.
    assert call["kwargs"] == {}


def test_a_companion_known_ahead_is_cut_at_the_origin():
    body = request_body()
    for s in body["series"]:
        s["past"] = {"present": [30, None, 32, 33]}
        s["known"] = {"hour": [2, 3, 4, 5, 6, 7]}
    pipeline = FakePipeline()
    adapter_with(pipeline).forecast(read_request(body))
    item = pipeline.calls[0]["inputs"][0]
    assert sorted(item["past_covariates"]) == ["hour", "present"]
    assert item["past_covariates"]["hour"].tolist() == [2, 3, 4, 5]
    assert item["future_covariates"]["hour"].tolist() == [6, 7]
    # A companion of the past has nothing over the horizon: the model is given none.
    assert list(item["future_covariates"]) == ["hour"]
    assert np.isnan(item["past_covariates"]["present"][1])


def test_series_that_carry_different_companions_are_asked_apart_and_come_back_in_order():
    body = request_body()
    body["series"].append({"id": "s3", "target": [50, 51, 52, 53]})
    body["series"][1]["past"] = {"present": [1, 2, 3, 4]}
    pipeline = FakePipeline()
    forecasts = adapter_with(pipeline).forecast(read_request(body))
    # Two shapes of input, two calls: s1 and s3 together, s2 alone.
    assert [len(c["inputs"]) for c in pipeline.calls] == [2, 1]
    assert [f.id for f in forecasts] == ["s1", "s2", "s3"]
    assert [f.likely[0] for f in forecasts] == [95.0, 12.0, 53.0]


def test_the_range_is_the_10th_and_90th_percentiles_around_the_median():
    request = read_request(request_body())
    forecasts = adapter_with(FakePipeline()).forecast(request)
    assert (forecasts[0].low, forecasts[0].likely, forecasts[0].high) == ([93.0, 93.0], [95.0, 95.0], [97.0, 97.0])
    check_forecast(request, forecasts)
    assert Chronos2Adapter.range_text == "10th to 90th percentile"


def test_percentiles_that_cross_are_put_back_in_order():
    crossed = lambda inputs, h: [np.tile(np.array([50.2, 50.1, 50.3]), (1, h, 1)) for _ in inputs]  # noqa: E731
    request = read_request(request_body())
    forecasts = adapter_with(FakePipeline(crossed)).forecast(request)
    assert (forecasts[0].low[0], forecasts[0].likely[0], forecasts[0].high[0]) == (50.1, 50.2, 50.3)
    check_forecast(request, forecasts)


def test_a_value_the_measure_cannot_take_is_brought_back_inside_its_bounds():
    below = lambda inputs, h: [np.tile(np.array([-3.0, 1.5, 4.0]), (1, h, 1)) for _ in inputs]  # noqa: E731
    request = read_request(request_body(bounds={"min": 0, "max": None}))
    forecasts = adapter_with(FakePipeline(below)).forecast(request)
    assert (forecasts[0].low[0], forecasts[0].likely[0], forecasts[0].high[0]) == (0.0, 1.5, 4.0)
    check_forecast(request, forecasts)
    # With no bound stated, nothing is touched.
    free = read_request({k: v for k, v in request_body().items() if k != "bounds"})
    assert adapter_with(FakePipeline(below)).forecast(free)[0].low[0] == -3.0


def test_a_model_that_gives_no_value_is_refused_not_passed_on():
    empty = lambda inputs, h: [np.full((1, h, 3), np.nan) for _ in inputs]  # noqa: E731
    with pytest.raises(Refused) as e:
        adapter_with(FakePipeline(empty)).forecast(read_request(request_body()))
    assert str(e.value) == "Series “s1”: the model gave no value for 2 of 2 steps."
    short = lambda inputs, h: [np.zeros((1, h + 1, 3)) for _ in inputs]  # noqa: E731
    with pytest.raises(Refused) as e:
        adapter_with(FakePipeline(short)).forecast(read_request(request_body()))
    assert str(e.value) == "Series “s1”: the model answered in a shape this service does not read (1×3×3)."


def test_a_forecast_says_which_model_made_it():
    adapter = adapter_with(FakePipeline())
    assert adapter.version() == "amazon/chronos-2@29ec3766"
    adapter._package = "2.3.2"
    assert adapter.version() == "chronos-forecasting 2.3.2, amazon/chronos-2@29ec3766"
    assert adapter.facts() == {
        "name": "chronos-2",
        "label": "Chronos-2",
        "source": "amazon/chronos-2",
        "revision": "29ec3766d36d6f73f0696f85560a422f50e8498c",
        "licence": "Apache-2.0",
        "range": "10th to 90th percentile",
        "takes": {"past": True, "known": True},
    }


def test_the_real_model_refuses_to_load_weights_that_are_not_the_catalogs(tmp_path):
    adapter = Chronos2Adapter(ENTRY, tmp_path / "chronos-2")
    with pytest.raises(RuntimeError) as e:
        adapter.load()
    assert str(e.value) == "The weights of “chronos-2” are not on this server: they are fetched when the image is built."


def test_threads_are_few_unless_an_administrator_says_otherwise():
    assert threads_wanted({"MODEL_THREADS": "2"}) == 2
    assert 1 <= threads_wanted({}) <= 4
    assert 1 <= threads_wanted({"MODEL_THREADS": "many"}) <= 4
    assert 1 <= threads_wanted({"MODEL_THREADS": "0"}) <= 4


def test_reading_the_adapter_loads_no_model():
    # Listing the models and running these tests must not need half a gigabyte of weights, nor torch.
    code = "import sys; import app.main, app.adapters.chronos2; print(sorted(m for m in ('torch', 'chronos', 'transformers') if m in sys.modules))"
    root = Path(__file__).resolve().parent.parent
    out = subprocess.run([sys.executable, "-c", code], cwd=root, capture_output=True, text=True, check=True)
    assert out.stdout.strip() == "[]"
