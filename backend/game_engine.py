from __future__ import annotations

import json
import random
from pathlib import Path
from typing import Any, Literal

StatKey = Literal["strength", "intellect", "speed", "magic"]
Side = Literal["avengers", "doom"]

STAT_KEYS: tuple[StatKey, ...] = ("strength", "intellect", "speed", "magic")

DRAFT_SMART_PROBABILITY = 0.65
BATTLE_SMART_PROBABILITY = 0.70

DOOM_TAUNTS = [
    "I'll take that, thank you.",
    "You left me the good one.",
    "Noted. Weak choice.",
    "Predictable.",
    "Your move, if you must.",
]

AVENGERS_TAUNTS = [
    "Good pick. Not good enough.",
    "We'll take it from here.",
    "Thanks for the gift.",
    "Nice try.",
    "Still your turn.",
]


def load_characters(path: Path | None = None) -> list[dict[str, Any]]:
    target = path or Path(__file__).resolve().with_name("characters.json")
    return json.loads(target.read_text(encoding="utf-8"))


def deal_match(
    characters: list[dict[str, Any]],
    rng: random.Random | None = None,
) -> tuple[list[tuple[dict[str, Any], dict[str, Any]]], list[StatKey]]:
    if len(characters) < 8:
        raise ValueError("Dataset must contain at least 8 characters.")
    gen = rng or random.Random()
    pool = list(characters)
    gen.shuffle(pool)
    selected = pool[:8]
    pairs = [
        (selected[0], selected[1]),
        (selected[2], selected[3]),
        (selected[4], selected[5]),
        (selected[6], selected[7]),
    ]
    stat_order: list[StatKey] = list(STAT_KEYS)
    gen.shuffle(stat_order)
    return pairs, stat_order


def score_card_for_draft(card: dict[str, Any]) -> int:
    values = [int(card[k]) for k in STAT_KEYS]
    return 2 * max(values) + sum(values)


def pick_bot_draft_card(
    pair: tuple[dict[str, Any], dict[str, Any]],
    rng: random.Random | None = None,
) -> dict[str, Any]:
    gen = rng or random.Random()
    left, right = pair
    if gen.random() < DRAFT_SMART_PROBABILITY:
        ls = score_card_for_draft(left)
        rs = score_card_for_draft(right)
        if ls > rs:
            return left
        if rs > ls:
            return right
    return left if gen.random() < 0.5 else right


def pick_bot_battle_card(
    unused_cards: list[dict[str, Any]],
    stat: StatKey,
    rng: random.Random | None = None,
) -> dict[str, Any]:
    if not unused_cards:
        raise ValueError("No unused cards remaining.")
    if len(unused_cards) == 1:
        return unused_cards[0]
    gen = rng or random.Random()
    if gen.random() < BATTLE_SMART_PROBABILITY:
        max_val = max(int(c[stat]) for c in unused_cards)
        best = [c for c in unused_cards if int(c[stat]) == max_val]
        return gen.choice(best)
    return gen.choice(unused_cards)


def pick_rival_taunt(
    rival_side: Side,
    previous: str | None = None,
    rng: random.Random | None = None,
) -> str:
    gen = rng or random.Random()
    pool = DOOM_TAUNTS if rival_side == "doom" else AVENGERS_TAUNTS
    candidates = [line for line in pool if line != previous] if previous else list(pool)
    return gen.choice(candidates)


def card_total_stats(card: dict[str, Any]) -> int:
    return sum(int(card[k]) for k in STAT_KEYS)


def resolve_round_for_player(
    round_index: int,
    stat: StatKey,
    player_card: dict[str, Any],
    rival_card: dict[str, Any],
) -> dict[str, Any]:
    """Computes RoundResult shape matching frontend `RoundResult`."""
    p_val = int(player_card[stat])
    r_val = int(rival_card[stat])

    if p_val > r_val:
        outcome = "player"
        reason = "stat"
    elif r_val > p_val:
        outcome = "bot"
        reason = "stat"
    else:
        p_tot = card_total_stats(player_card)
        r_tot = card_total_stats(rival_card)
        if p_tot > r_tot:
            outcome = "player"
            reason = "total"
        elif r_tot > p_tot:
            outcome = "bot"
            reason = "total"
        else:
            outcome = "draw"
            reason = "draw"

    return {
        "roundIndex": round_index,
        "stat": stat,
        "playerCard": player_card,
        "botCard": rival_card,
        "outcome": outcome,
        "reason": reason,
        "playerStatValue": p_val,
        "botStatValue": r_val,
    }


def resolve_match_for_player(rounds: list[dict[str, Any]]) -> dict[str, Any]:
    """Computes MatchResult shape matching frontend `resolveMatch` (equal rounds = draw)."""
    p_wins = sum(1 for r in rounds if r["outcome"] == "player")
    r_wins = sum(1 for r in rounds if r["outcome"] == "bot")
    draws = sum(1 for r in rounds if r["outcome"] == "draw")
    p_sum = sum(int(r["playerStatValue"]) for r in rounds if r["outcome"] == "player")
    r_sum = sum(int(r["botStatValue"]) for r in rounds if r["outcome"] == "bot")

    if p_wins > r_wins:
        outcome = "win"
        title = "Clean sweep." if (p_wins == 4 and r_wins == 0) else "Comfortable."
    elif r_wins > p_wins:
        outcome = "loss"
        title = "Rough draft." if (p_wins == 0 and r_wins == 4) else "You'll live."
    else:
        outcome = "draw"
        title = "Nobody blinked."

    return {
        "outcome": outcome,
        "playerRoundsWon": p_wins,
        "botRoundsWon": r_wins,
        "draws": draws,
        "playerWonStatSum": p_sum,
        "botWonStatSum": r_sum,
        "decidedByTiebreak": False,
        "title": title,
    }


def mask_card_for_blind_draft(card: dict[str, Any]) -> dict[str, str]:
    """Returns ONLY id and clue hint before selection so players cannot inspect stats/names."""
    return {
        "id": str(card["id"]),
        "hint": str(card["hint"]),
    }
