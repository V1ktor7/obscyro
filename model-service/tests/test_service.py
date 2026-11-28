"""The service, with a model that is not one: what it answers, and what it refuses."""

from __future__ import annotations

import re
from pathlib import Path

from fastapi.testclient import TestClient

from app.contract import Forecast
from app.main import Registry, create_app
from tests.helpers import ENTRY, FakeAdapter, request_body

ROOT = Path(__file__).resolve().parent.parent


def client_with(adapter: FakeAdapter, load: bool = True) -> TestClient:
    registry = Registry([adapter])
    app = create_app(registry, load_in_background=False)
    if not load:
        # As the service stands while the weights are still being read.
        registry.load_all = lambda: None  # type: ignore[method-assign]
    return TestClient(app)


def test_a_forecast_comes_back_as_the_contract_writes_it():
    adapter = FakeAdapter()
    with client_with(adapter) as client:
        res = client.post("/v1/forecast", json={"model": "chronos-2", "request": request_body()})
    assert res.status_code == 200
    assert res.json() == {
        "contract": 1,
        "model": {"name": "chronos-2", "version": "fake 1"},
        "series": [
            {"id": "s1", "low": [94.0, 94.0], "likely": [95.0, 95.0], "high": [96.0, 96.0]},
            {"id": "s2", "low": [11.0, 11.0], "likely": [12.0, 12.0], "high": [13.0, 13.0]},
        ],
    }
    # The model was handed the request, and nothing about where it came from.
    assert [s.id for s in adapter.asked[0].series] == ["s1", "s2"]


def test_the_service_says_which_models_it_serves():
    with client_with(FakeAdapter()) as client:
        res = client.get("/v1/models")
    assert res.status_code == 200
    assert res.json() == {
        "contract": 1,
        "models": [
            {
                "name": "chronos-2",
                "label": "Chronos-2",
                "source": "amazon/chronos-2",
                "revision": "29ec3766d36d6f73f0696f85560a422f50e8498c",
                "licence": "Apache-2.0",
                "range": "made up for a test",
                "takes": {"past": False, "known": False},
                "state": "ready",
            }
        ],
    }


def test_a_model_it_does_not_serve_is_refused_with_the_names_it_does():
    with client_with(FakeAdapter()) as client:
        res = client.post("/v1/forecast", json={"model": "timesfm", "request": request_body()})
    assert res.status_code == 404
    assert res.json() == {"detail": "This service does not serve a model called “timesfm”. It serves: chronos-2."}


def test_a_request_off_the_contract_is_refused_before_any_model_is_asked():
    adapter = FakeAdapter()
    with client_with(adapter) as client:
        res = client.post("/v1/forecast", json={"model": "chronos-2", "request": request_body(horizon=0)})
        assert (res.status_code, res.json()) == (400, {"detail": "A horizon is 1 to 336 steps."})
        res = client.post("/v1/forecast", json={"model": "chronos-2", "request": request_body(), "project": "p1"})
        assert (res.status_code, res.json()) == (
            400,
            {"detail": "The request holds “project”: this service takes a model's name and a request of the contract, nothing else."},
        )
        res = client.post("/v1/forecast", content=b"not json", headers={"Content-Type": "application/json"})
        assert (res.status_code, res.json()) == (400, {"detail": "The request is not JSON."})
        res = client.post("/v1/forecast", json={"request": request_body()})
        assert (res.status_code, res.json()) == (400, {"detail": "The request does not name a model."})
    assert adapter.asked == []


def test_it_is_not_healthy_until_every_model_can_answer():
    with client_with(FakeAdapter(), load=False) as client:
        res = client.get("/health")
        assert (res.status_code, res.json()) == (503, {"status": "not ready", "contract": 1, "models": {"chronos-2": "loading"}})
        res = client.post("/v1/forecast", json={"model": "chronos-2", "request": request_body()})
        assert (res.status_code, res.json()) == (503, {"detail": "“chronos-2” is still loading: try again in a moment."})
        # The list is already there: a screen can say the model is on its way.
        assert client.get("/v1/models").json()["models"][0]["state"] == "loading"
    with client_with(FakeAdapter()) as client:
        res = client.get("/health")
        assert (res.status_code, res.json()) == (200, {"status": "ok", "contract": 1, "models": {"chronos-2": "ready"}})


def test_a_model_that_cannot_be_loaded_says_why_and_the_service_stays_up():
    with client_with(FakeAdapter(fail_load="The weights of “chronos-2” are incomplete: model.safetensors is missing.")) as client:
        assert client.get("/health").status_code == 503
        listed = client.get("/v1/models").json()["models"][0]
        assert (listed["state"], listed["why"]) == ("failed", "RuntimeError: The weights of “chronos-2” are incomplete: model.safetensors is missing.")
        res = client.post("/v1/forecast", json={"model": "chronos-2", "request": request_body()})
        assert res.status_code == 503
        assert res.json()["detail"].startswith("“chronos-2” could not be loaded on this server: RuntimeError: The weights")


def test_an_answer_off_the_contract_is_not_passed_on():
    out_of_order = [
        Forecast(id="s1", low=[5.0, 5.0], likely=[4.0, 4.0], high=[6.0, 6.0]),
        Forecast(id="s2", low=[1.0, 1.0], likely=[2.0, 2.0], high=[3.0, 3.0]),
    ]
    with client_with(FakeAdapter(answer=out_of_order)) as client:
        res = client.post("/v1/forecast", json={"model": "chronos-2", "request": request_body()})
    assert res.status_code == 502
    assert res.json() == {
        "detail": "“chronos-2” gave an answer that does not keep the contract: Series “s1”, step 1: the range is out of order (low 5.0, likely 4.0, high 6.0)."
    }


def test_a_model_that_breaks_says_so_and_the_next_request_is_answered():
    def answer(request):
        if request.horizon == 3:
            raise ZeroDivisionError("division by zero")
        return [Forecast(id=s.id, low=[1.0] * request.horizon, likely=[2.0] * request.horizon, high=[3.0] * request.horizon) for s in request.series]

    with client_with(FakeAdapter(answer=answer)) as client:
        res = client.post("/v1/forecast", json={"model": "chronos-2", "request": request_body(horizon=3)})
        assert (res.status_code, res.json()) == (500, {"detail": "“chronos-2” failed on this request: ZeroDivisionError: division by zero"})
        assert client.post("/v1/forecast", json={"model": "chronos-2", "request": request_body()}).status_code == 200


def test_the_service_has_no_way_to_reach_a_database():
    # No driver is installed, and no code asks for an address of one.
    drivers = re.compile(r"psycopg|asyncpg|sqlalchemy|pymysql|sqlite3|redis|pymongo|DATABASE_URL", re.IGNORECASE)
    installed = (ROOT / "requirements.txt").read_text(encoding="utf-8")
    assert not drivers.search(installed)
    for folder in ("app", "scripts"):
        for source in (ROOT / folder).rglob("*.py"):
            code = "\n".join(line for line in source.read_text(encoding="utf-8").splitlines() if re.match(r"\s*(import|from)\s", line) or "environ" in line)
            assert not drivers.search(code), source.name


def test_the_catalog_and_the_served_models_are_one_list():
    assert [e.name for e in [ENTRY]] == Registry([FakeAdapter()]).names()
