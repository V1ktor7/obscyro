"""The contract, read from the side of a served model: accepted, or refused with its reason."""

from __future__ import annotations

import copy

import pytest

from app.contract import Bounds, Forecast, Refused, answer_of, check_forecast, read_request
from tests.helpers import request_body


def refusal(body) -> str:
    with pytest.raises(Refused) as e:
        read_request(body)
    return str(e.value)


def test_a_request_that_keeps_the_contract_is_read_as_it_was_sent():
    body = request_body()
    body["series"][0]["past"] = {"present": [30, 31, None, 33]}
    body["series"][0]["known"] = {"hour": [2, 3, 4, 5, 6, 7]}
    request = read_request(body)
    assert (request.step, request.history, request.horizon) == ("hour", 4, 2)
    assert request.bounds == Bounds(min=0.0, max=None)
    first = request.series[0]
    # A gap stays a gap: never a zero.
    assert first.target == [80.0, None, 90.0, 95.0]
    assert first.past == {"present": [30.0, 31.0, None, 33.0]}
    assert first.known == {"hour": [2.0, 3.0, 4.0, 5.0, 6.0, 7.0]}
    assert [s.id for s in request.series] == ["s1", "s2"]


def test_a_request_without_bounds_has_none():
    body = request_body()
    del body["bounds"]
    assert read_request(body).bounds == Bounds(min=None, max=None)


@pytest.mark.parametrize(
    "change, reason",
    [
        (lambda b: b.update(contract=2), "The request is in version 2 of the contract; this service speaks version 1."),
        (lambda b: b.update(step="minute"), "A step is hour or day."),
        (lambda b: b.update(horizon=0), "A horizon is 1 to 336 steps."),
        (lambda b: b.update(horizon=337), "A horizon is 1 to 336 steps."),
        (lambda b: b.update(history=2161), "A history is 1 to 2160 steps."),
        (lambda b: b.update(series=[]), "There is no series to forecast."),
        (lambda b: b.update(origin="2026-11-28T07:00:00.000Z"), "The history does not end at the origin: 4 steps of one hour do not fit between “historyStart” and “origin”."),
        (lambda b: b.update(origin="yesterday"), "“origin” is not an instant: yesterday."),
        (lambda b: b.update(bounds={"min": 5, "max": 1}), "“bounds” are out of order."),
        (lambda b: b["series"][0].update(target=[80, 90, 95]), "Series “s1” carries 3 values of history, where 4 were announced."),
        (lambda b: b["series"][0].update(target=[80, "90", 90, 95]), "Series “s1”: value 2 is neither a number nor a gap."),
        (lambda b: b["series"][0].update(target=[80, True, 90, 95]), "Series “s1”: value 2 is neither a number nor a gap."),
        (lambda b: b["series"][0].update(target=[80, float("nan"), 90, 95]), "Series “s1”: value 2 is neither a number nor a gap."),
        (lambda b: b["series"][1].update(id="s1"), "The request holds the series “s1” twice."),
        (lambda b: b["series"][0].update(past={"present": [1, 2, 3]}), "Series “s1”: the companion “present” does not cover the history."),
        (lambda b: b["series"][0].update(known={"hour": [1, 2, 3, 4]}), "Series “s1”: the companion “hour” does not cover the history and the horizon."),
        (
            lambda b: b["series"][0].update(past={"hour": [1, 2, 3, 4]}, known={"hour": [1, 2, 3, 4, 5, 6]}),
            "Series “s1”: the companion “hour” is given both as known up to the origin and as known ahead.",
        ),
    ],
)
def test_a_request_off_the_contract_is_refused_with_its_reason(change, reason):
    body = request_body()
    change(body)
    assert refusal(body) == reason


def test_nothing_beyond_the_contract_can_be_sent():
    # A name, a place, an identifier of the twin: none of them has a field to travel in.
    body = request_body(site="Hôpital du Sacré-Cœur")
    assert refusal(body) == "The request holds “site”, which the contract does not know."
    body = request_body()
    body["series"][0]["unitId"] = "9d1c"
    assert refusal(body) == "Series “s1” holds “unitId”, which the contract does not know."
    body = request_body(bounds={"min": 0, "unit": "percent"})
    assert refusal(body) == "“bounds” holds “unit”, which the contract does not know."


def test_a_request_carries_300_series_at_most():
    body = request_body()
    body["series"] = [{"id": f"s{i}", "target": [1, 2, 3, 4]} for i in range(301)]
    assert refusal(body) == "One request carries 300 series at most."


def forecasts_for(request, **over):
    out = [Forecast(id=s.id, low=[1.0] * request.horizon, likely=[2.0] * request.horizon, high=[3.0] * request.horizon) for s in request.series]
    if over:
        first = out[0]
        out[0] = Forecast(id=over.get("id", first.id), low=over.get("low", first.low), likely=over.get("likely", first.likely), high=over.get("high", first.high))
    return out


def test_an_answer_that_keeps_the_contract_leaves_as_the_contract_writes_it():
    request = read_request(request_body())
    forecasts = forecasts_for(request)
    check_forecast(request, forecasts)
    assert answer_of("chronos-2", "v1", forecasts) == {
        "contract": 1,
        "model": {"name": "chronos-2", "version": "v1"},
        "series": [
            {"id": "s1", "low": [1.0, 1.0], "likely": [2.0, 2.0], "high": [3.0, 3.0]},
            {"id": "s2", "low": [1.0, 1.0], "likely": [2.0, 2.0], "high": [3.0, 3.0]},
        ],
    }


@pytest.mark.parametrize(
    "over, reason",
    [
        ({"low": [1.0]}, "Series “s1” has 1 low values, where the horizon is 2 steps."),
        ({"likely": [2.0, float("nan")]}, "Series “s1”: the likely value of step 2 is not a number."),
        ({"low": [2.5, 1.0]}, "Series “s1”, step 1: the range is out of order (low 2.5, likely 2.0, high 3.0)."),
        ({"low": [-0.5, 1.0]}, "Series “s1”, step 1: -0.5 is below 0.0, which this measure cannot be."),
        ({"id": "s9"}, "There is no forecast for the series “s1”: 1 of 2 came back."),
    ],
)
def test_an_answer_off_the_contract_is_caught_before_it_leaves(over, reason):
    request = read_request(request_body())
    with pytest.raises(Refused) as e:
        check_forecast(request, forecasts_for(request, **over))
    assert str(e.value) == reason


def test_an_answer_is_held_against_the_bounds_the_request_states():
    body = request_body(bounds={"min": None, "max": 2.5})
    request = read_request(copy.deepcopy(body))
    with pytest.raises(Refused) as e:
        check_forecast(request, forecasts_for(request))
    assert str(e.value) == "Series “s1”, step 1: 3.0 is above 2.5, which this measure cannot be."
