from __future__ import annotations

import sys
from pathlib import Path

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from main import create_app
from matchmaking import MatchConfig


def fast_config() -> MatchConfig:
    return MatchConfig(
        draft_pick_seconds=0.35,
        draft_reveal_seconds=0.05,
        recap_seconds=0.05,
        battle_pick_seconds=0.35,
        round_result_seconds=0.05,
        match_intro_seconds=0.02,
        bot_think_seconds=0.03,
        room_ttl_seconds=10.0,
    )


def test_instant_fifo_match_even_same_side_and_blind_draft_concealment():
    app = create_app(match_config_override=fast_config())
    client = TestClient(app)

    with client.websocket_connect("/ws/match?side=avengers") as ws0:
        msg0 = ws0.receive_json()
        assert msg0["type"] == "SEARCHING"

        with client.websocket_connect("/ws/match?side=avengers") as ws1:
            found0 = ws0.receive_json()
            found1 = ws1.receive_json()
            assert found0["type"] == "MATCH_FOUND"
            assert found1["type"] == "MATCH_FOUND"
            assert found0["matchId"] == found1["matchId"]
            assert found0["yourSide"] == "avengers"
            assert found0["rivalSide"] == "avengers"

            # Pair 0 arrives with ONLY id & hint (no name, stats, or image leaked)
            p0 = ws0.receive_json()
            p1 = ws1.receive_json()
            assert p0["type"] == "DRAFT_PAIR"
            assert p0["picker"] == "you"
            assert p1["picker"] == "rival"
            for card in p0["pair"]:
                assert set(card.keys()) == {"id", "hint"}

            # Slot 0 picks card 0 -> both receive DRAFT_REVEAL with full card data
            ws0.send_json({"type": "DRAFT_PICK", "pairIndex": 0, "cardId": p0["pair"][0]["id"]})
            rev0 = ws0.receive_json()
            rev1 = ws1.receive_json()
            assert rev0["type"] == "DRAFT_REVEAL"
            assert rev1["type"] == "DRAFT_REVEAL"
            assert rev0["yourCard"]["id"] == p0["pair"][0]["id"]
            assert rev1["yourCard"]["id"] == p0["pair"][1]["id"]
            assert "name" in rev0["yourCard"]


def test_full_pvp_match_draft_to_result():
    app = create_app(match_config_override=fast_config())
    client = TestClient(app)

    with client.websocket_connect("/ws/match?side=avengers") as ws0:
        assert ws0.receive_json()["type"] == "SEARCHING"
        with client.websocket_connect("/ws/match?side=doom") as ws1:
            assert ws0.receive_json()["type"] == "MATCH_FOUND"
            assert ws1.receive_json()["type"] == "MATCH_FOUND"

            # 4 draft pairs alternating slot 0 and slot 1
            for idx in range(4):
                dp0 = ws0.receive_json()
                dp1 = ws1.receive_json()
                assert dp0["type"] == "DRAFT_PAIR"
                assert dp1["type"] == "DRAFT_PAIR"
                if dp0["picker"] == "you":
                    ws0.send_json({"type": "DRAFT_PICK", "pairIndex": idx, "cardId": dp0["pair"][0]["id"]})
                else:
                    ws1.send_json({"type": "DRAFT_PICK", "pairIndex": idx, "cardId": dp1["pair"][0]["id"]})
                assert ws0.receive_json()["type"] == "DRAFT_REVEAL"
                assert ws1.receive_json()["type"] == "DRAFT_REVEAL"
                ws0.send_json({"type": "DRAFT_CONTINUE"})
                ws1.send_json({"type": "DRAFT_CONTINUE"})

            recap0 = ws0.receive_json()
            recap1 = ws1.receive_json()
            assert recap0["type"] == "RECAP"
            assert recap1["type"] == "RECAP"
            assert len(recap0["yourHand"]) == 4
            assert len(recap1["yourHand"]) == 4

            ws0.send_json({"type": "START_BATTLE"})
            ws1.send_json({"type": "START_BATTLE"})

            # 4 battle rounds
            for r_idx in range(4):
                br0 = ws0.receive_json()
                br1 = ws1.receive_json()
                assert br0["type"] == "BATTLE_ROUND"
                assert br1["type"] == "BATTLE_ROUND"
                ws0.send_json({"type": "BATTLE_PICK", "roundIndex": r_idx, "cardId": br0["yourUnusedIds"][0]})
                # First submit sends RIVAL_LOCKED_IN to other player; read until ROUND_RESULT
                ws1.send_json({"type": "BATTLE_PICK", "roundIndex": r_idx, "cardId": br1["yourUnusedIds"][0]})

                m0 = ws0.receive_json()
                while m0["type"] == "RIVAL_LOCKED_IN":
                    m0 = ws0.receive_json()
                m1 = ws1.receive_json()
                while m1["type"] == "RIVAL_LOCKED_IN":
                    m1 = ws1.receive_json()

                assert m0["type"] == "ROUND_RESULT"
                assert m1["type"] == "ROUND_RESULT"
                ws0.send_json({"type": "NEXT_ROUND"})
                ws1.send_json({"type": "NEXT_ROUND"})

            res0 = ws0.receive_json()
            res1 = ws1.receive_json()
            assert res0["type"] == "MATCH_RESULT"
            assert res1["type"] == "MATCH_RESULT"
            assert res0["matchResult"]["outcome"] in ("win", "loss", "draw")


def test_cancel_search_removes_ghost_and_disconnect_triggers_bot_takeover():
    app = create_app(match_config_override=fast_config())
    client = TestClient(app)

    # Cancel removes waiting ticket so next player doesn't pair with ghost
    with client.websocket_connect("/ws/match?side=avengers") as ws_cancel:
        assert ws_cancel.receive_json()["type"] == "SEARCHING"
        ws_cancel.send_json({"type": "CANCEL_SEARCH"})

    with client.websocket_connect("/ws/match?side=avengers") as ws0:
        assert ws0.receive_json()["type"] == "SEARCHING"

        with client.websocket_connect("/ws/match?side=doom") as ws1:
            assert ws0.receive_json()["type"] == "MATCH_FOUND"
            assert ws1.receive_json()["type"] == "MATCH_FOUND"
            assert ws0.receive_json()["type"] == "DRAFT_PAIR"
            assert ws1.receive_json()["type"] == "DRAFT_PAIR"

        # ws1 closed! ws0 should receive RIVAL_BOT_TAKEOVER and continue seamlessly
        msg = ws0.receive_json()
        assert msg["type"] == "RIVAL_BOT_TAKEOVER"


def test_server_queue_timeout_emits_bot_fallback_and_ping_pong_and_health():
    cfg = MatchConfig(
        search_timeout_seconds=0.15,
        queue_ping_seconds=1.0,
    )
    app = create_app(match_config_override=cfg)
    client = TestClient(app)

    health_res = client.get("/health")
    assert health_res.json()["wsEnabled"] is True
    assert isinstance(health_res.json()["workerPid"], int)

    with client.websocket_connect("/ws/match?side=doom") as ws:
        searching = ws.receive_json()
        assert searching["type"] == "SEARCHING"
        assert searching["queueTimeoutMs"] == 150
        assert searching["queueDepth"] == 1
        assert isinstance(searching["workerPid"], int)

        ws.send_json({"type": "PING"})
        pong = ws.receive_json()
        assert pong["type"] == "PONG"

        fallback = ws.receive_json()
        assert fallback["type"] == "BOT_FALLBACK"
        assert fallback["reason"] == "queue_timeout"
