from __future__ import annotations

import hashlib
import logging
import os
import time
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from matchmaking import MatchConfig, MatchmakingManager
from redis_client import RedisBackend, create_redis_client

logger = logging.getLogger("warvel.poll")

POLL_AVENGERS_KEY = "poll:avengers"
POLL_DOOM_KEY = "poll:doom"
RATE_LIMIT_MAX_PER_MIN = 3


def load_local_env(env_path: Path | None = None) -> None:
    """Loads `backend/.env` into `os.environ` (setdefault) when running uvicorn directly."""
    target = env_path or Path(__file__).resolve().with_name(".env")
    if not target.is_file():
        return
    for raw_line in target.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, val = line.partition("=")
        key = key.strip()
        val = val.strip().strip('"').strip("'").strip()
        if key:
            os.environ.setdefault(key, val)


load_local_env()


class VoteRequest(BaseModel):
    side: Literal["avengers", "doom"]


def get_allowed_origins() -> list[str]:
    raw = os.getenv("ALLOWED_ORIGINS", "*").strip()
    if raw == "*":
        return ["*"]
    return [origin.strip() for origin in raw.split(",") if origin.strip()]


def hash_client_ip(ip: str, salt: str) -> str:
    digest = hashlib.sha256(f"{salt}:{ip}".encode("utf-8")).hexdigest()
    return digest[:32]


def extract_client_ip(request: Request) -> str:
    forwarded_for = request.headers.get("x-forwarded-for", "")
    if forwarded_for:
        first = forwarded_for.split(",")[0].strip()
        if first:
            return first
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def create_app(
    redis_override: RedisBackend | None = None,
    match_config_override: MatchConfig | None = None,
) -> FastAPI:
    app = FastAPI(title="Warvel Poll API", docs_url=None, redoc_url=None)
    matchmaker = MatchmakingManager(config=match_config_override)
    app.state.matchmaker = matchmaker

    allowed_origins = get_allowed_origins()
    app.add_middleware(
        CORSMiddleware,
        allow_origins=allowed_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Content-Type"],
    )

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(
        _request: Request, _exc: RequestValidationError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=400,
            content={"error": "side must be 'avengers' or 'doom'"},
        )

    def get_redis() -> RedisBackend | None:
        if redis_override is not None:
            return redis_override
        return create_redis_client()

    @app.get("/health")
    async def health() -> JSONResponse:
        redis = get_redis()
        diag = {
            "wsEnabled": True,
            "workerPid": os.getpid(),
            "queueDepth": matchmaker.queue_depth(),
            "activeRooms": matchmaker.active_room_count(),
        }
        if redis is None:
            return JSONResponse(
                status_code=503,
                content={"ok": False, "redisConfigured": False, **diag},
            )
        return JSONResponse(
            status_code=200,
            content={"ok": True, "redisConfigured": True, **diag},
        )

    @app.get("/api/poll")
    async def get_poll(response: Response) -> JSONResponse:
        redis = get_redis()
        if redis is None:
            return JSONResponse(
                status_code=503,
                content={"error": "Poll storage unavailable"},
            )

        try:
            avengers_raw, doom_raw = await redis.pipeline(
                [["GET", POLL_AVENGERS_KEY], ["GET", POLL_DOOM_KEY]]
            )
        except Exception:
            logger.exception("Failed to read poll counts from Upstash Redis")
            return JSONResponse(
                status_code=503,
                content={"error": "Poll storage unavailable"},
            )

        avengers = int(avengers_raw or 0)
        doom = int(doom_raw or 0)
        return JSONResponse(
            status_code=200,
            content={
                "avengers": avengers,
                "doom": doom,
                "updatedAt": int(time.time() * 1000),
            },
            headers={
                "Cache-Control": "public, s-maxage=5, stale-while-revalidate=10"
            },
        )

    @app.post("/api/vote")
    async def post_vote(request: Request, body: VoteRequest) -> JSONResponse:
        redis = get_redis()
        if redis is None:
            return JSONResponse(
                status_code=503,
                content={"error": "Poll storage unavailable"},
            )

        salt = os.getenv("RATE_LIMIT_SALT", "warvel-default-salt")
        hashed_ip = hash_client_ip(extract_client_ip(request), salt)
        minute_bucket = int(time.time() // 60)
        rate_key = f"rate:vote:{hashed_ip}:{minute_bucket}"

        try:
            req_count, _ = await redis.pipeline(
                [["INCR", rate_key], ["EXPIRE", rate_key, 65]]
            )
            if int(req_count) > RATE_LIMIT_MAX_PER_MIN:
                return JSONResponse(
                    status_code=429,
                    content={"error": "Too many vote requests. Try again shortly."},
                )

            target_key = (
                POLL_AVENGERS_KEY if body.side == "avengers" else POLL_DOOM_KEY
            )
            other_key = (
                POLL_DOOM_KEY if body.side == "avengers" else POLL_AVENGERS_KEY
            )
            new_target, other_val = await redis.pipeline(
                [["INCR", target_key], ["GET", other_key]]
            )
        except Exception:
            logger.exception("Failed to record vote in Upstash Redis")
            return JSONResponse(
                status_code=503,
                content={"error": "Poll storage unavailable"},
            )

        avengers = (
            int(new_target or 0)
            if body.side == "avengers"
            else int(other_val or 0)
        )
        doom = (
            int(new_target or 0)
            if body.side == "doom"
            else int(other_val or 0)
        )

        return JSONResponse(
            status_code=200,
            content={
                "avengers": avengers,
                "doom": doom,
                "updatedAt": int(time.time() * 1000),
            },
        )

    @app.websocket("/ws/match")
    async def ws_match(websocket: WebSocket, side: str = "avengers") -> None:
        clean_side = side.strip().lower()
        if clean_side not in ("avengers", "doom"):
            await websocket.close(code=4000)
            return

        await websocket.accept()
        ticket, room = await matchmaker.enqueue_or_match(
            websocket, clean_side  # type: ignore[arg-type]
        )
        if ticket is None and room is None:
            await websocket.send_json({"type": "QUEUE_FULL"})
            await websocket.close(code=4008)
            return

        if ticket is not None:
            await websocket.send_json(
                {
                    "type": "SEARCHING",
                    "ticketId": ticket.ticket_id,
                    "queueTimeoutMs": int(matchmaker.config.search_timeout_seconds * 1000),
                    "queueDepth": matchmaker.queue_depth(),
                    "workerPid": os.getpid(),
                }
            )

        try:
            while True:
                data = await websocket.receive_json()
                if not isinstance(data, dict):
                    continue
                msg_type = data.get("type")
                if msg_type == "PING":
                    await matchmaker.touch_ticket(websocket)
                    await websocket.send_json(
                        {"type": "PONG", "queueDepth": matchmaker.queue_depth()}
                    )
                    continue
                if msg_type == "PONG":
                    await matchmaker.touch_ticket(websocket)
                    continue
                if msg_type == "CANCEL_SEARCH":
                    await matchmaker.remove_ticket(websocket)
                    await websocket.close(code=1000)
                    return

                active = matchmaker.get_room_for_ws(websocket)
                if active is not None:
                    active_room, slot_idx = active
                    await active_room.handle_message(slot_idx, data)
        except WebSocketDisconnect:
            pass
        except Exception:
            logger.exception("WebSocket match error")
        finally:
            await matchmaker.remove_ticket(websocket)
            active = matchmaker.get_room_for_ws(websocket)
            if active is not None:
                active_room, slot_idx = active
                await active_room.handle_disconnect(slot_idx)

    return app


app = create_app()
