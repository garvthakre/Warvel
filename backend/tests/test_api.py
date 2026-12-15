from __future__ import annotations

import sys
from pathlib import Path

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from main import create_app


class FakeRedis:
    def __init__(self, initial: dict[str, int] | None = None) -> None:
        self.store: dict[str, int] = dict(initial or {})

    async def pipeline(self, commands: list[list[str | int]]):
        results = []
        for cmd in commands:
            op = str(cmd[0]).upper()
            key = str(cmd[1])
            if op == "GET":
                val = self.store.get(key)
                results.append(str(val) if val is not None else None)
            elif op == "INCR":
                self.store[key] = self.store.get(key, 0) + 1
                results.append(self.store[key])
            elif op == "EXPIRE":
                results.append(1)
            else:
                raise ValueError(f"Unsupported command: {op}")
        return results


def test_get_poll_returns_counts_and_cache_header():
    fake = FakeRedis({"poll:avengers": 12, "poll:doom": 8})
    client = TestClient(create_app(redis_override=fake))

    res = client.get("/api/poll")
    assert res.status_code == 200
    body = res.json()
    assert body["avengers"] == 12
    assert body["doom"] == 8
    assert isinstance(body["updatedAt"], int)
    assert "s-maxage=5" in res.headers["cache-control"]
    assert "stale-while-revalidate" in res.headers["cache-control"]


def test_post_vote_valid_and_invalid_side():
    fake = FakeRedis({"poll:avengers": 5, "poll:doom": 3})
    client = TestClient(create_app(redis_override=fake))

    ok = client.post("/api/vote", json={"side": "avengers"})
    assert ok.status_code == 200
    assert ok.json()["avengers"] == 6
    assert ok.json()["doom"] == 3

    bad = client.post("/api/vote", json={"side": "hydra"})
    assert bad.status_code == 400

    empty = client.post("/api/vote", json={})
    assert empty.status_code == 400


def test_rate_limit_three_per_minute_and_no_raw_ip_stored():
    fake = FakeRedis()
    client = TestClient(create_app(redis_override=fake))
    headers = {"x-forwarded-for": "203.0.113.42"}

    for _ in range(3):
        res = client.post("/api/vote", json={"side": "doom"}, headers=headers)
        assert res.status_code == 200

    blocked = client.post("/api/vote", json={"side": "doom"}, headers=headers)
    assert blocked.status_code == 429

    # Ensure raw IP is never stored as a Redis key
    for key in fake.store:
        assert "203.0.113.42" not in key
