"""The model service: open forecasting models, served behind one contract.

Three addresses, and nothing else:

  GET  /health        whether every model of the catalog is ready to answer
  GET  /v1/models     which models are served, and what each says of itself
  POST /v1/forecast   {"model": <name>, "request": <a request of the contract>}

The service holds no data. It has no database and no address of one; what it
knows of the network is what a request carries, and a request carries counts
and rates under opaque labels. It answers with a forecast and forgets.

It is not part of the simulation service: a model that needs half a gigabyte of
weights must not be able to take the simulation engine down with it.
"""

from __future__ import annotations

import logging
import threading
import time
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from app.adapters import adapter_for
from app.adapters.base import Adapter
from app.catalog import read_catalog, weights_of
from app.contract import CONTRACT_VERSION, Refused, answer_of, check_forecast, read_request

log = logging.getLogger("model-service")

LOADING, READY, FAILED = "loading", "ready", "failed"


@dataclass
class Served:
    adapter: Adapter
    state: str = LOADING
    # Why it failed to load. None otherwise.
    why: str | None = None


class Registry:
    """The models this process serves, and where each stands."""

    def __init__(self, adapters: list[Adapter]) -> None:
        self.models: dict[str, Served] = {a.entry.name: Served(adapter=a) for a in adapters}

    @classmethod
    def from_catalog(cls) -> "Registry":
        return cls([adapter_for(entry, weights_of(entry)) for entry in read_catalog()])

    def load_all(self) -> None:
        """Read every model's weights, one after the other. A model that fails says why and leaves the others be."""
        for name, served in self.models.items():
            started = time.perf_counter()
            try:
                served.adapter.load()
                served.state = READY
                log.info("model %s ready in %.1f s (%s)", name, time.perf_counter() - started, served.adapter.version())
            except Exception as e:  # noqa: BLE001 - whatever stops a model from loading is the reason shown
                served.state, served.why = FAILED, f"{type(e).__name__}: {e}"[:400]
                log.error("model %s failed to load: %s", name, served.why)

    def names(self) -> list[str]:
        return list(self.models)

    def all_ready(self) -> bool:
        return bool(self.models) and all(s.state == READY for s in self.models.values())

    def describe(self) -> list[dict[str, Any]]:
        out = []
        for served in self.models.values():
            facts = served.adapter.facts()
            facts["state"] = served.state
            if served.why:
                facts["why"] = served.why
            out.append(facts)
        return out


def _no(status: int, why: str) -> JSONResponse:
    return JSONResponse(status_code=status, content={"detail": why})


def create_app(registry: Registry | None = None, load_in_background: bool = True) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        reg: Registry = app.state.registry if registry is not None else Registry.from_catalog()
        app.state.registry = reg
        if load_in_background:
            # Off the path of a request: the service answers /health while the weights are read.
            threading.Thread(target=reg.load_all, name="load-models", daemon=True).start()
        else:
            reg.load_all()
        yield

    app = FastAPI(title="Obscyro model service", version="1", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.registry = registry

    @app.get("/health")
    async def health() -> JSONResponse:
        reg: Registry = app.state.registry
        states = {name: s.state for name, s in reg.models.items()}
        # Not healthy until every model can answer: a deploy that cannot forecast does not replace one that can.
        ready = reg.all_ready()
        return JSONResponse(status_code=200 if ready else 503, content={"status": "ok" if ready else "not ready", "contract": CONTRACT_VERSION, "models": states})

    @app.get("/v1/models")
    async def models() -> dict[str, Any]:
        reg: Registry = app.state.registry
        return {"contract": CONTRACT_VERSION, "models": reg.describe()}

    @app.post("/v1/forecast")
    async def forecast(http: Request) -> JSONResponse:
        reg: Registry = app.state.registry
        try:
            body = await http.json()
        except Exception:  # noqa: BLE001 - anything that is not JSON
            return _no(400, "The request is not JSON.")
        if not isinstance(body, dict):
            return _no(400, "The request is not an object.")
        extra = [k for k in body if k not in ("model", "request")]
        if extra:
            return _no(400, f"The request holds “{extra[0]}”: this service takes a model's name and a request of the contract, nothing else.")
        name = body.get("model")
        if not isinstance(name, str) or not name:
            return _no(400, "The request does not name a model.")
        served = reg.models.get(name)
        if served is None:
            return _no(404, f"This service does not serve a model called “{name[:64]}”. It serves: {', '.join(reg.names()) or 'none'}.")
        try:
            request = read_request(body.get("request"))
        except Refused as e:
            return _no(400, str(e))
        if served.state == LOADING:
            return _no(503, f"“{name}” is still loading: try again in a moment.")
        if served.state == FAILED:
            return _no(503, f"“{name}” could not be loaded on this server: {served.why}")

        started = time.perf_counter()
        try:
            forecasts = await run_in_threadpool(served.adapter.forecast, request)
            check_forecast(request, forecasts)
        except Refused as e:
            log.warning("model %s: answer refused: %s", name, e)
            return _no(502, f"“{name}” gave an answer that does not keep the contract: {e}")
        except Exception as e:  # noqa: BLE001 - a model that breaks says so, and the service stays up
            log.exception("model %s failed", name)
            return _no(500, f"“{name}” failed on this request: {type(e).__name__}: {e}"[:400])
        # What is written down of a request: its size and its time. Never a value.
        log.info(
            "model %s: %d series, %d steps of history, %d ahead, %.1f s",
            name,
            len(request.series),
            request.history,
            request.horizon,
            time.perf_counter() - started,
        )
        return JSONResponse(content=answer_of(name, served.adapter.version(), forecasts))

    return app


logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
app = create_app()
