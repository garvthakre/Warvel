from __future__ import annotations

import asyncio
import logging
import random
import time
import uuid
from dataclasses import dataclass, field
from typing import Any

from fastapi import WebSocket
from starlette.websockets import WebSocketState

from game_engine import (
    Side,
    StatKey,
    deal_match,
    load_characters,
    mask_card_for_blind_draft,
    pick_bot_battle_card,
    pick_bot_draft_card,
    resolve_match_for_player,
    resolve_round_for_player,
)

logger = logging.getLogger("warvel.matchmaking")


@dataclass(frozen=True)
class MatchConfig:
    # Generous limits give new players time to read the board. A phase still
    # advances as soon as both live players confirm, so fast games stay fast.
    draft_pick_seconds: float = 25.0
    draft_reveal_seconds: float = 5.0
    recap_seconds: float = 15.0
    battle_pick_seconds: float = 30.0
    round_result_seconds: float = 7.0
    match_intro_seconds: float = 0.8
    bot_think_seconds: float = 0.7
    room_ttl_seconds: float = 180.0
    search_timeout_seconds: float = 15.0
    queue_ping_seconds: float = 4.0
    max_queue: int = 200
    max_rooms: int = 200


@dataclass
class PlayerSlot:
    slot_index: int
    side: Side
    ws: WebSocket | None
    is_bot: bool = False
    hand: list[dict[str, Any]] = field(default_factory=list)
    played_ids: set[str] = field(default_factory=set)
    round_results: list[dict[str, Any]] = field(default_factory=list)

    @property
    def is_connected(self) -> bool:
        return (
            not self.is_bot
            and self.ws is not None
            and self.ws.client_state == WebSocketState.CONNECTED
        )

    def unused_cards(self) -> list[dict[str, Any]]:
        return [c for c in self.hand if str(c["id"]) not in self.played_ids]


class MatchRoom:
    def __init__(
        self,
        room_id: str,
        slots: tuple[PlayerSlot, PlayerSlot],
        characters: list[dict[str, Any]],
        config: MatchConfig,
        on_cleanup: Any,
        rng: random.Random | None = None,
    ) -> None:
        self.room_id = room_id
        self.slots = slots
        self.config = config
        self.on_cleanup = on_cleanup
        self.rng = rng or random.Random()
        self.lock = asyncio.Lock()

        self.pairs, self.stat_order = deal_match(characters, self.rng)
        self.phase: str = "INTRO"
        self.pair_index: int = 0
        self.round_index: int = 0
        self.ready_flags: set[int] = set()
        self.battle_picks: dict[int, dict[str, Any]] = {}
        self.phase_task: asyncio.Task[None] | None = None
        self.ttl_task: asyncio.Task[None] | None = None
        self.closed: bool = False

    def start(self) -> None:
        self.ttl_task = asyncio.create_task(self._ttl_watchdog())
        self.phase_task = asyncio.create_task(self._run_intro_and_start())

    async def _ttl_watchdog(self) -> None:
        try:
            await asyncio.sleep(self.config.room_ttl_seconds)
            await self.shutdown()
        except asyncio.CancelledError:
            pass

    def _cancel_phase_task(self) -> None:
        current = asyncio.current_task()
        if self.phase_task and self.phase_task is not current and not self.phase_task.done():
            self.phase_task.cancel()
        self.phase_task = None

    async def shutdown(self) -> None:
        if self.closed:
            return
        self.closed = True
        self._cancel_phase_task()
        current = asyncio.current_task()
        if self.ttl_task and self.ttl_task is not current and not self.ttl_task.done():
            self.ttl_task.cancel()
        self.ttl_task = None
        self.on_cleanup(self.room_id)

    async def _send(self, slot_index: int, payload: dict[str, Any]) -> None:
        slot = self.slots[slot_index]
        if not slot.is_connected or slot.ws is None:
            return
        try:
            await slot.ws.send_json(payload)
        except Exception:
            await self.handle_disconnect(slot_index)

    def _schedule_timer(self, delay: float, coro_factory: Any) -> None:
        self._cancel_phase_task()

        async def _runner() -> None:
            try:
                await asyncio.sleep(delay)
                await coro_factory()
            except asyncio.CancelledError:
                pass

        self.phase_task = asyncio.create_task(_runner())

    async def _run_intro_and_start(self) -> None:
        try:
            for idx in (0, 1):
                rival = self.slots[1 - idx]
                await self._send(
                    idx,
                    {
                        "type": "MATCH_FOUND",
                        "matchId": self.room_id,
                        "yourSide": self.slots[idx].side,
                        "rivalSide": rival.side,
                        "statOrder": self.stat_order,
                    },
                )
            if self.config.match_intro_seconds > 0:
                await asyncio.sleep(self.config.match_intro_seconds)
            async with self.lock:
                if not self.closed:
                    await self._start_draft_pair(0)
        except asyncio.CancelledError:
            pass

    def _draft_picker_index(self, pair_index: int) -> int:
        # Pair 0 & 2 -> slot 0; Pair 1 & 3 -> slot 1
        return 0 if pair_index % 2 == 0 else 1

    async def _start_draft_pair(self, pair_index: int) -> None:
        if self.closed:
            return
        self.phase = "DRAFT_PICK"
        self.pair_index = pair_index
        self.ready_flags.clear()
        picker_idx = self._draft_picker_index(pair_index)
        pair = self.pairs[pair_index]
        masked_pair = [mask_card_for_blind_draft(pair[0]), mask_card_for_blind_draft(pair[1])]

        for idx in (0, 1):
            await self._send(
                idx,
                {
                    "type": "DRAFT_PAIR",
                    "pairIndex": pair_index,
                    "picker": "you" if idx == picker_idx else "rival",
                    "timeoutMs": int(self.config.draft_pick_seconds * 1000),
                    "pair": masked_pair,
                },
            )

        picker_slot = self.slots[picker_idx]
        if picker_slot.is_bot:
            self._schedule_timer(
                self.config.bot_think_seconds,
                lambda: self._auto_pick_draft(pair_index),
            )
        else:
            self._schedule_timer(
                self.config.draft_pick_seconds,
                lambda: self._auto_pick_draft(pair_index),
            )

    async def _auto_pick_draft(self, expected_pair_index: int) -> None:
        async with self.lock:
            if (
                self.closed
                or self.phase != "DRAFT_PICK"
                or self.pair_index != expected_pair_index
            ):
                return
            pair = self.pairs[expected_pair_index]
            picker_idx = self._draft_picker_index(expected_pair_index)
            if self.slots[picker_idx].is_bot:
                chosen = pick_bot_draft_card(pair, self.rng)
            else:
                chosen = pair[0] if self.rng.random() < 0.5 else pair[1]
            await self._reveal_draft_pair(str(chosen["id"]))

    async def _reveal_draft_pair(self, chosen_id: str) -> None:
        self.phase = "DRAFT_REVEAL"
        self.ready_flags.clear()
        pair = self.pairs[self.pair_index]
        picker_idx = self._draft_picker_index(self.pair_index)
        other_idx = 1 - picker_idx

        chosen_card = pair[0] if str(pair[0]["id"]) == chosen_id else pair[1]
        leftover_card = pair[1] if chosen_card is pair[0] else pair[0]

        self.slots[picker_idx].hand.append(chosen_card)
        self.slots[other_idx].hand.append(leftover_card)

        for idx in (0, 1):
            if idx == picker_idx:
                your_card, rival_card = chosen_card, leftover_card
            else:
                your_card, rival_card = leftover_card, chosen_card
            await self._send(
                idx,
                {
                    "type": "DRAFT_REVEAL",
                    "pairIndex": self.pair_index,
                    "picker": "you" if idx == picker_idx else "rival",
                    "revealMs": int(self.config.draft_reveal_seconds * 1000),
                    "cards": [pair[0], pair[1]],
                    "pickedCardId": chosen_id,
                    "yourCard": your_card,
                    "rivalCard": rival_card,
                    "yourHand": self.slots[idx].hand,
                    "rivalHandCount": len(self.slots[1 - idx].hand),
                },
            )

        current_pair_idx = self.pair_index
        self._schedule_timer(
            self.config.draft_reveal_seconds,
            lambda: self._advance_after_draft_reveal(current_pair_idx),
        )

    async def _advance_after_draft_reveal(self, expected_pair_index: int) -> None:
        async with self.lock:
            if (
                self.closed
                or self.phase != "DRAFT_REVEAL"
                or self.pair_index != expected_pair_index
            ):
                return
            next_pair = self.pair_index + 1
            if next_pair < len(self.pairs):
                await self._start_draft_pair(next_pair)
            else:
                await self._start_recap()

    async def _start_recap(self) -> None:
        self.phase = "RECAP"
        self.ready_flags.clear()
        for idx in (0, 1):
            if self.slots[idx].is_bot or not self.slots[idx].is_connected:
                self.ready_flags.add(idx)
            await self._send(
                idx,
                {
                    "type": "RECAP",
                    "statOrder": self.stat_order,
                    "yourHand": self.slots[idx].hand,
                    "timeoutMs": int(self.config.recap_seconds * 1000),
                },
            )
        if len(self.ready_flags) >= 2:
            await self._start_battle_round(0)
            return
        self._schedule_timer(self.config.recap_seconds, self._start_battle_from_recap)

    async def _start_battle_from_recap(self) -> None:
        async with self.lock:
            if self.closed or self.phase != "RECAP":
                return
            await self._start_battle_round(0)

    async def _start_battle_round(self, round_index: int) -> None:
        self.phase = "BATTLE_PICK"
        self.round_index = round_index
        self.battle_picks.clear()
        self.ready_flags.clear()
        stat = self.stat_order[round_index]

        # If a slot is bot-controlled, choose immediately without waiting
        for idx in (0, 1):
            slot = self.slots[idx]
            if slot.is_bot or not slot.is_connected:
                unused = slot.unused_cards()
                if unused:
                    self.battle_picks[idx] = pick_bot_battle_card(unused, stat, self.rng)

        for idx in (0, 1):
            unused_self = self.slots[idx].unused_cards()
            unused_rival = self.slots[1 - idx].unused_cards()
            await self._send(
                idx,
                {
                    "type": "BATTLE_ROUND",
                    "roundIndex": round_index,
                    "stat": stat,
                    "timeoutMs": int(self.config.battle_pick_seconds * 1000),
                    "unusedRivalCount": len(unused_rival),
                    "yourUnusedIds": [str(c["id"]) for c in unused_self],
                },
            )

        if len(self.battle_picks) == 2:
            await self._resolve_current_round()
            return

        # Auto-resolve forced final round if both have 1 card? Keep player agency unless timer fires
        self._schedule_timer(
            self.config.battle_pick_seconds,
            lambda: self._auto_finish_battle_round(round_index),
        )

    async def _auto_finish_battle_round(self, expected_round_index: int) -> None:
        async with self.lock:
            if (
                self.closed
                or self.phase != "BATTLE_PICK"
                or self.round_index != expected_round_index
            ):
                return
            stat = self.stat_order[expected_round_index]
            for idx in (0, 1):
                if idx not in self.battle_picks:
                    unused = self.slots[idx].unused_cards()
                    if unused:
                        self.battle_picks[idx] = (
                            pick_bot_battle_card(unused, stat, self.rng)
                            if self.slots[idx].is_bot
                            else self.rng.choice(unused)
                        )
            await self._resolve_current_round()

    async def _resolve_current_round(self) -> None:
        self.phase = "ROUND_RESULT"
        self.ready_flags.clear()
        stat = self.stat_order[self.round_index]
        c0 = self.battle_picks[0]
        c1 = self.battle_picks[1]
        self.slots[0].played_ids.add(str(c0["id"]))
        self.slots[1].played_ids.add(str(c1["id"]))

        r0 = resolve_round_for_player(self.round_index, stat, c0, c1)
        r1 = resolve_round_for_player(self.round_index, stat, c1, c0)
        self.slots[0].round_results.append(r0)
        self.slots[1].round_results.append(r1)

        for idx, res in ((0, r0), (1, r1)):
            if self.slots[idx].is_bot or not self.slots[idx].is_connected:
                self.ready_flags.add(idx)
            await self._send(
                idx,
                {
                    "type": "ROUND_RESULT",
                    "roundIndex": self.round_index,
                    "result": res,
                    "nextTimeoutMs": int(self.config.round_result_seconds * 1000),
                },
            )

        current_round_idx = self.round_index
        self._schedule_timer(
            self.config.round_result_seconds,
            lambda: self._advance_after_round_result(current_round_idx),
        )

    async def _advance_after_round_result(self, expected_round_index: int) -> None:
        async with self.lock:
            if (
                self.closed
                or self.phase != "ROUND_RESULT"
                or self.round_index != expected_round_index
            ):
                return
            next_round = self.round_index + 1
            if next_round < len(self.stat_order):
                await self._start_battle_round(next_round)
            else:
                await self._finish_match()

    async def _finish_match(self) -> None:
        self.phase = "RESULT"
        for idx in (0, 1):
            match_res = resolve_match_for_player(self.slots[idx].round_results)
            await self._send(
                idx,
                {
                    "type": "MATCH_RESULT",
                    "matchResult": match_res,
                    "roundResults": self.slots[idx].round_results,
                },
            )
        await self.shutdown()

    async def handle_message(self, slot_index: int, message: dict[str, Any]) -> None:
        msg_type = str(message.get("type", ""))
        async with self.lock:
            if self.closed:
                return

            if msg_type == "DRAFT_PICK" and self.phase == "DRAFT_PICK":
                picker_idx = self._draft_picker_index(self.pair_index)
                if slot_index != picker_idx:
                    return
                if message.get("pairIndex") not in (None, self.pair_index):
                    return
                card_id = str(message.get("cardId", ""))
                pair = self.pairs[self.pair_index]
                if card_id not in (str(pair[0]["id"]), str(pair[1]["id"])):
                    return
                self._cancel_phase_task()
                await self._reveal_draft_pair(card_id)
                return

            if msg_type == "DRAFT_CONTINUE" and self.phase == "DRAFT_REVEAL":
                self.ready_flags.add(slot_index)
                for idx in (0, 1):
                    if self.slots[idx].is_bot or not self.slots[idx].is_connected:
                        self.ready_flags.add(idx)
                if len(self.ready_flags) >= 2:
                    self._cancel_phase_task()
                    next_pair = self.pair_index + 1
                    if next_pair < len(self.pairs):
                        await self._start_draft_pair(next_pair)
                    else:
                        await self._start_recap()
                return

            if msg_type == "START_BATTLE" and self.phase == "RECAP":
                self.ready_flags.add(slot_index)
                for idx in (0, 1):
                    if self.slots[idx].is_bot or not self.slots[idx].is_connected:
                        self.ready_flags.add(idx)
                if len(self.ready_flags) >= 2:
                    self._cancel_phase_task()
                    await self._start_battle_round(0)
                return

            if msg_type == "BATTLE_PICK" and self.phase == "BATTLE_PICK":
                if slot_index in self.battle_picks:
                    return
                if message.get("roundIndex") not in (None, self.round_index):
                    return
                card_id = str(message.get("cardId", ""))
                unused = self.slots[slot_index].unused_cards()
                chosen = next((c for c in unused if str(c["id"]) == card_id), None)
                if chosen is None:
                    return
                self.battle_picks[slot_index] = chosen
                if len(self.battle_picks) == 2:
                    self._cancel_phase_task()
                    await self._resolve_current_round()
                else:
                    # Notify rival that this player locked in
                    await self._send(1 - slot_index, {"type": "RIVAL_LOCKED_IN"})
                return

            if msg_type == "NEXT_ROUND" and self.phase == "ROUND_RESULT":
                self.ready_flags.add(slot_index)
                for idx in (0, 1):
                    if self.slots[idx].is_bot or not self.slots[idx].is_connected:
                        self.ready_flags.add(idx)
                if len(self.ready_flags) >= 2:
                    self._cancel_phase_task()
                    next_round = self.round_index + 1
                    if next_round < len(self.stat_order):
                        await self._start_battle_round(next_round)
                    else:
                        await self._finish_match()

    async def handle_disconnect(self, slot_index: int) -> None:
        async with self.lock:
            if self.closed:
                return
            slot = self.slots[slot_index]
            if slot.is_bot:
                return
            slot.is_bot = True
            slot.ws = None

            other = self.slots[1 - slot_index]
            if not other.is_connected:
                await self.shutdown()
                return

            await self._send(1 - slot_index, {"type": "RIVAL_BOT_TAKEOVER"})

            if self.phase == "DRAFT_PICK" and self._draft_picker_index(self.pair_index) == slot_index:
                expected = self.pair_index
                self._schedule_timer(
                    self.config.bot_think_seconds,
                    lambda: self._auto_pick_draft(expected),
                )
            elif self.phase == "DRAFT_REVEAL":
                self.ready_flags.add(slot_index)
                if len(self.ready_flags) >= 2:
                    self._cancel_phase_task()
                    next_pair = self.pair_index + 1
                    if next_pair < len(self.pairs):
                        await self._start_draft_pair(next_pair)
                    else:
                        await self._start_recap()
            elif self.phase == "RECAP":
                self.ready_flags.add(slot_index)
                if len(self.ready_flags) >= 2:
                    self._cancel_phase_task()
                    await self._start_battle_round(0)
            elif self.phase == "BATTLE_PICK" and slot_index not in self.battle_picks:
                unused = slot.unused_cards()
                if unused:
                    stat = self.stat_order[self.round_index]
                    self.battle_picks[slot_index] = pick_bot_battle_card(unused, stat, self.rng)
                    if len(self.battle_picks) == 2:
                        self._cancel_phase_task()
                        await self._resolve_current_round()
                    else:
                        await self._send(1 - slot_index, {"type": "RIVAL_LOCKED_IN"})
            elif self.phase == "ROUND_RESULT":
                self.ready_flags.add(slot_index)
                if len(self.ready_flags) >= 2:
                    self._cancel_phase_task()
                    next_round = self.round_index + 1
                    if next_round < len(self.stat_order):
                        await self._start_battle_round(next_round)
                    else:
                        await self._finish_match()


@dataclass
class QueueTicket:
    ticket_id: str
    side: Side
    ws: WebSocket
    enqueued_at: float
    last_seen: float = field(default_factory=time.monotonic)
    timeout_task: asyncio.Task[None] | None = None
    ping_task: asyncio.Task[None] | None = None

    def cancel_tasks(self) -> None:
        current = asyncio.current_task()
        for task in (self.timeout_task, self.ping_task):
            if task and task is not current and not task.done():
                task.cancel()
        self.timeout_task = None
        self.ping_task = None


class MatchmakingManager:
    def __init__(
        self,
        characters: list[dict[str, Any]] | None = None,
        config: MatchConfig | None = None,
    ) -> None:
        self.characters = characters if characters is not None else load_characters()
        self.config = config or MatchConfig()
        self.queue: list[QueueTicket] = []
        self.rooms: dict[str, MatchRoom] = {}
        self.ws_to_room: dict[int, tuple[MatchRoom, int]] = {}
        self.queue_lock = asyncio.Lock()

    def queue_depth(self) -> int:
        return len(self.queue)

    def active_room_count(self) -> int:
        return len(self.rooms)

    def _cleanup_room(self, room_id: str) -> None:
        room = self.rooms.pop(room_id, None)
        if not room:
            return
        for key, (mapped_room, _) in list(self.ws_to_room.items()):
            if mapped_room.room_id == room_id:
                self.ws_to_room.pop(key, None)

    def _prune_dead_tickets_locked(self) -> None:
        now = time.monotonic()
        stale_limit = max(self.config.queue_ping_seconds * 3.5, 10.0)
        alive: list[QueueTicket] = []
        for ticket in self.queue:
            is_connected = ticket.ws.client_state == WebSocketState.CONNECTED
            is_stale = (now - ticket.last_seen) > stale_limit
            if is_connected and not is_stale:
                alive.append(ticket)
            else:
                ticket.cancel_tasks()
        self.queue = alive

    async def _expire_ticket(self, ticket: QueueTicket) -> None:
        try:
            await asyncio.sleep(self.config.search_timeout_seconds)
        except asyncio.CancelledError:
            return

        removed = False
        async with self.queue_lock:
            remaining: list[QueueTicket] = []
            for item in self.queue:
                if item.ws is ticket.ws:
                    removed = True
                    item.cancel_tasks()
                else:
                    remaining.append(item)
            self.queue = remaining

        if removed and ticket.ws.client_state == WebSocketState.CONNECTED:
            try:
                await ticket.ws.send_json(
                    {
                        "type": "BOT_FALLBACK",
                        "reason": "queue_timeout",
                    }
                )
                await ticket.ws.close(code=1000)
            except Exception:
                pass

    async def _ping_ticket_loop(self, ticket: QueueTicket) -> None:
        try:
            while True:
                await asyncio.sleep(self.config.queue_ping_seconds)
                async with self.queue_lock:
                    still_queued = any(item.ws is ticket.ws for item in self.queue)
                    depth = len(self.queue)
                if not still_queued or ticket.ws.client_state != WebSocketState.CONNECTED:
                    return
                try:
                    await ticket.ws.send_json({"type": "PING", "queueDepth": depth})
                except Exception:
                    await self.remove_ticket(ticket.ws)
                    return
        except asyncio.CancelledError:
            pass

    def _start_ticket_tasks(self, ticket: QueueTicket) -> None:
        if self.config.search_timeout_seconds > 0:
            ticket.timeout_task = asyncio.create_task(self._expire_ticket(ticket))
        if self.config.queue_ping_seconds > 0:
            ticket.ping_task = asyncio.create_task(self._ping_ticket_loop(ticket))

    async def enqueue_or_match(
        self, ws: WebSocket, side: Side
    ) -> tuple[QueueTicket | None, MatchRoom | None]:
        async with self.queue_lock:
            self._prune_dead_tickets_locked()
            if len(self.rooms) >= self.config.max_rooms or len(self.queue) >= self.config.max_queue:
                return None, None

            # Pop first live waiting player regardless of side (instant FIFO match)
            while self.queue:
                peer = self.queue.pop(0)
                peer.cancel_tasks()
                if peer.ws.client_state != WebSocketState.CONNECTED:
                    continue

                room_id = uuid.uuid4().hex[:12]
                slot0 = PlayerSlot(slot_index=0, side=peer.side, ws=peer.ws)
                slot1 = PlayerSlot(slot_index=1, side=side, ws=ws)
                room = MatchRoom(
                    room_id=room_id,
                    slots=(slot0, slot1),
                    characters=self.characters,
                    config=self.config,
                    on_cleanup=self._cleanup_room,
                )
                self.rooms[room_id] = room
                self.ws_to_room[id(peer.ws)] = (room, 0)
                self.ws_to_room[id(ws)] = (room, 1)
                room.start()
                return None, room

            ticket = QueueTicket(
                ticket_id=uuid.uuid4().hex[:10],
                side=side,
                ws=ws,
                enqueued_at=time.monotonic(),
            )
            self.queue.append(ticket)
            self._start_ticket_tasks(ticket)
            return ticket, None

    async def touch_ticket(self, ws: WebSocket) -> None:
        async with self.queue_lock:
            for item in self.queue:
                if item.ws is ws:
                    item.last_seen = time.monotonic()

    async def remove_ticket(self, ws: WebSocket) -> None:
        async with self.queue_lock:
            remaining: list[QueueTicket] = []
            for ticket in self.queue:
                if ticket.ws is ws:
                    ticket.cancel_tasks()
                else:
                    remaining.append(ticket)
            self.queue = remaining

    def get_room_for_ws(self, ws: WebSocket) -> tuple[MatchRoom, int] | None:
        return self.ws_to_room.get(id(ws))
