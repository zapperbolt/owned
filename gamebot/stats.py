"""Pure stats over stored records. No Telegram, no SQL: easy to test."""

from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import date, timedelta

from .db import Record
from .games import GAMES


@dataclass
class Matchup:
    """Everyone's result for one puzzle of one game."""
    game: str
    puzzle_id: str
    puzzle_date: date
    entries: dict[int, Record]
    winners: set[int] = field(default_factory=set)  # empty when tied

    @property
    def complete(self) -> bool:
        return len(self.entries) >= 2

    @property
    def tie(self) -> bool:
        return self.complete and not self.winners


@dataclass
class Tally:
    wins: int = 0
    losses: int = 0
    ties: int = 0

    @property
    def played(self) -> int:
        return self.wins + self.losses + self.ties


def best_score(game: str, scores) -> float:
    return min(scores) if GAMES[game].lower_is_better else max(scores)


def matchups(records: list[Record]) -> list[Matchup]:
    groups: dict[tuple[str, str], Matchup] = {}
    for r in records:
        key = (r.game, r.puzzle_id)
        if key not in groups:
            groups[key] = Matchup(r.game, r.puzzle_id, r.puzzle_date, {})
        groups[key].entries[r.user_id] = r
    for m in groups.values():
        if m.complete:
            best = best_score(m.game, [r.score for r in m.entries.values()])
            top = {u for u, r in m.entries.items() if r.score == best}
            m.winners = top if len(top) < len(m.entries) else set()
    return sorted(groups.values(), key=lambda m: (m.puzzle_date, m.game))


def names(records: list[Record]) -> dict[int, str]:
    out: dict[int, str] = {}
    for r in sorted(records, key=lambda r: r.posted_at):
        out[r.user_id] = r.user_name
    return out


def tally(ms: list[Matchup]) -> dict[int, Tally]:
    out: dict[int, Tally] = defaultdict(Tally)
    for m in ms:
        if not m.complete:
            continue
        for u in m.entries:
            if m.tie:
                out[u].ties += 1
            elif u in m.winners:
                out[u].wins += 1
            else:
                out[u].losses += 1
    return dict(out)


def tally_by_game(ms: list[Matchup]) -> dict[str, dict[int, Tally]]:
    by_game: dict[str, list[Matchup]] = defaultdict(list)
    for m in ms:
        by_game[m.game].append(m)
    return {g: tally(lst) for g, lst in by_game.items()}


def day_wins(ms: list[Matchup]) -> tuple[dict[int, int], int]:
    """Who won the most games each day. Returns (days won per player, tied days)."""
    per_day: dict[date, Counter] = defaultdict(Counter)
    played: dict[date, set[int]] = defaultdict(set)
    for m in ms:
        if not m.complete:
            continue
        played[m.puzzle_date].update(m.entries)
        for u in m.winners:
            per_day[m.puzzle_date][u] += 1
    won: dict[int, int] = defaultdict(int)
    tied = 0
    for d, players in played.items():
        counts = [(per_day[d][u], u) for u in players]
        top = max(c for c, _ in counts)
        leaders = [u for c, u in counts if c == top]
        if len(leaders) == 1:
            won[leaders[0]] += 1
        else:
            tied += 1
    return dict(won), tied


@dataclass
class GameLine:
    played: int = 0
    solved: int = 0
    total: float = 0.0
    best: Record | None = None
    dist: Counter = field(default_factory=Counter)

    @property
    def average(self) -> float:
        return self.total / self.played if self.played else 0.0


def game_lines(records: list[Record], game: str) -> dict[int, GameLine]:
    lower = GAMES[game].lower_is_better
    out: dict[int, GameLine] = defaultdict(GameLine)
    for r in records:
        if r.game != game:
            continue
        line = out[r.user_id]
        line.played += 1
        line.solved += r.solved
        line.total += r.score
        line.dist[r.display.split(" ")[0]] += 1
        if line.best is None or (r.score < line.best.score if lower else r.score > line.best.score):
            line.best = r
    return dict(out)


def _runs(sorted_flags: list[bool]) -> tuple[int, int]:
    """(current run of True at the end, longest run of True)."""
    longest = cur = 0
    for f in sorted_flags:
        cur = cur + 1 if f else 0
        longest = max(longest, cur)
    return cur, longest


def play_streaks(records: list[Record], today: date) -> dict[int, tuple[int, int]]:
    """Consecutive days with at least one result: (current, longest)."""
    days: dict[int, set[date]] = defaultdict(set)
    for r in records:
        days[r.user_id].add(r.puzzle_date)
    out = {}
    for u, ds in days.items():
        start, end = min(ds), max(max(ds), today)
        flags = [start + timedelta(days=i) in ds for i in range((end - start).days + 1)]
        cur, longest = _runs(flags)
        if cur == 0 and today not in ds and today - timedelta(days=1) in ds:
            # today isn't over yet: a streak through yesterday still counts
            cur, _ = _runs(flags[:-1])
        out[u] = (cur, longest)
    return out


def win_streaks(ms: list[Matchup], game: str | None = None) -> dict[int, tuple[int, int]]:
    """Consecutive head-to-head wins: (current, longest). A tie or loss ends it."""
    flags: dict[int, list[bool]] = defaultdict(list)
    for m in ms:
        if m.complete and (game is None or m.game == game):
            for u in m.entries:
                flags[u].append(u in m.winners)
    return {u: _runs(f) for u, f in flags.items()}


def all_time_best(records: list[Record]) -> dict[str, list[Record]]:
    """Per game, every record that equals the best score ever (earliest first)."""
    out = {}
    by_game: dict[str, list[Record]] = defaultdict(list)
    for r in records:
        by_game[r.game].append(r)
    for g, rs in by_game.items():
        best = best_score(g, [r.score for r in rs])
        out[g] = sorted((r for r in rs if r.score == best), key=lambda r: r.posted_at)
    return out
