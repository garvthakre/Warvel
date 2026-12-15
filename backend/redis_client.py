from __future__ import annotations

import os
from typing import Any, Protocol
import httpx


def _clean_env(name: str) -> str:
    return os.getenv(name, "").strip().strip('"').strip("'").strip()


class RedisBackend(Protocol):
    async def pipeline(self, commands: list[list[str | int]]) -> list[Any]:
        ...


class UpstashRestClient:
    """Minimal async client for Upstash Redis REST API (/pipeline)."""

    def __init__(self, rest_url: str, rest_token: str) -> None:
        self.rest_url = rest_url.rstrip("/")
        self.rest_token = rest_token

    async def pipeline(self, commands: list[list[str | int]]) -> list[Any]:
        async with httpx.AsyncClient(timeout=5.0) as client:
            response = await client.post(
                f"{self.rest_url}/pipeline",
                headers={
                    "Authorization": f"Bearer {self.rest_token}",
                    "Content-Type": "application/json",
                },
                json=commands,
            )
            response.raise_for_status()
            payload = response.json()
            return [entry.get("result") for entry in payload]


def create_redis_client() -> RedisBackend | None:
    url = _clean_env("UPSTASH_REDIS_REST_URL")
    token = _clean_env("UPSTASH_REDIS_REST_TOKEN")
    if not url or not token:
        return None
    return UpstashRestClient(url, token)
