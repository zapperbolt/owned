"""Turns stats into Telegram messages (HTML parse mode)."""

from __future__ import annotations

from datetime import date, timedelta
from html import escape

from . import stats
from .db import Record
from .games import GAMES, Game

NO_DATA = "No results yet. Paste a game's share text to get started."


def _n(names: dict[int, str], u: int) -> str:
    return escape(names.get(u, str(u)))


def _record_line(names, t: dict[int, stats.Tally]) -> str:
    ranked = sorted(t.items(), key=lambda kv: (-kv[1].wins, kv[1].losses))
    return " · ".join(
        f"{_n(names, u)} <b>{x.wins}</b>W {x.losses}L {x.ties}T" for u, x in ranked
    )


def leaderboard(records: list[Record], title: str = "🏆 Overall") -> str:
    if not records:
        return NO_DATA
    names = stats.names(records)
    ms = stats.matchups(records)
    t = stats.tally(ms)
    if not t:
        return f"<b>{title}</b>\nNo head-to-heads yet: you both need to post the same puzzle."
    days, tied_days = stats.day_wins(ms)
    lines = [f"<b>{title}</b>", "", "<b>Games won</b>", _record_line(names, t)]
    leader = max(t, key=lambda u: t[u].wins)
    if sum(1 for x in t.values() if x.wins == t[leader].wins) == 1:
        lines.append(f"👑 {_n(names, leader)} is ahead")
    lines += ["", "<b>Days won</b> (most games won that day)"]
    lines.append(" · ".join(
        f"{_n(names, u)} <b>{days.get(u, 0)}</b>" for u in sorted(t, key=lambda u: -days.get(u, 0))
    ) + (f" · tied {tied_days}" if tied_days else ""))
    lines += ["", "<b>By game</b>"]
    for key, gt in stats.tally_by_game(ms).items():
        if not gt:
            continue
        top = max(gt.values(), key=lambda x: x.wins).wins
        leaders = [u for u, x in gt.items() if x.wins == top]
        score = "–".join(str(gt[u].wins) for u in sorted(gt, key=lambda u: -gt[u].wins))
        who = _n(names, leaders[0]) if len(leaders) == 1 else "tied"
        lines.append(f"{GAMES[key].name}: {who} ({score})")
    return "\n".join(lines)


def week(records: list[Record], today: date) -> str:
    start = today - timedelta(days=6)
    recent = [r for r in records if start <= r.puzzle_date <= today]
    if not recent:
        return "No results in the last 7 days."
    return leaderboard(recent, f"📅 This week ({start:%d %b} – {today:%d %b})")


def today_board(records: list[Record], today: date) -> str:
    names = stats.names(records)
    todays = [r for r in records if r.puzzle_date == today]
    if not todays:
        return f"Nothing posted for {today:%a %d %b} yet."
    ms = {m.game: m for m in stats.matchups(todays)}
    lines = [f"<b>📆 {today:%a %d %b}</b>", ""]
    for key, game in GAMES.items():
        m = ms.get(key)
        if not m:
            continue
        parts = []
        for u, r in m.entries.items():
            crown = " 👑" if u in m.winners else ""
            parts.append(f"{_n(names, u)} {escape(r.display)}{crown}")
        lines.append(f"<b>{game.name}</b>: " + " vs ".join(parts) + (" (tie)" if m.tie else ""))
    players = set(names)
    missing = []
    for u in players:
        todo = [g.name for k, g in GAMES.items() if not (k in ms and u in ms[k].entries)]
        if todo:
            missing.append(f"{_n(names, u)}: {', '.join(todo)}")
    if missing:
        lines += ["", "<b>Still to post</b>"] + missing
    won = stats.tally(list(ms.values()))
    if won:
        lines += ["", "Today: " + _record_line(names, won)]
    return "\n".join(lines)


def game_report(records: list[Record], game: Game) -> str:
    rs = [r for r in records if r.game == game.key]
    if not rs:
        return f"No {game.name} results yet."
    names = stats.names(records)
    ms = stats.matchups(rs)
    lines = [f"<b>📊 {game.name}</b> ({escape(game.scoring)})", ""]
    t = stats.tally(ms)
    if t:
        lines += ["Head-to-head: " + _record_line(names, t), ""]
    streaks = stats.win_streaks(ms)
    for u, line in stats.game_lines(rs, game.key).items():
        lines.append(f"<b>{_n(names, u)}</b>")
        lines.append(f"  played {line.played}, solved {line.solved}")
        lines.append(f"  average {line.average:.2f}, best {escape(line.best.display)}"
                     f" ({line.best.puzzle_date:%d %b})")
        if u in streaks:
            cur, longest = streaks[u]
            lines.append(f"  win streak {cur} (longest {longest})")
        if game.key in ("wordle", "worldle", "poople"):
            dist = sorted(line.dist.items())
            lines.append("  " + "  ".join(f"{k}: {v}" for k, v in dist))
    return "\n".join(lines)


def h2h(records: list[Record]) -> str:
    if not records:
        return NO_DATA
    names = stats.names(records)
    ms = stats.matchups(records)
    by_game = stats.tally_by_game(ms)
    lines = ["<b>⚔️ Head-to-head by game</b>", ""]
    for key, game in GAMES.items():
        t = by_game.get(key)
        if t:
            lines.append(f"<b>{game.name}</b>: {_record_line(names, t)}")
    total = stats.tally(ms)
    if total:
        lines += ["", "<b>Total</b>: " + _record_line(names, total)]
    return "\n".join(lines) if len(lines) > 2 else "No head-to-heads yet."


def streaks(records: list[Record], today: date) -> str:
    if not records:
        return NO_DATA
    names = stats.names(records)
    ms = stats.matchups(records)
    lines = ["<b>🔥 Streaks</b>", "", "<b>Days in a row playing</b>"]
    for u, (cur, longest) in stats.play_streaks(records, today).items():
        lines.append(f"{_n(names, u)}: {cur} (longest {longest})")
    lines += ["", "<b>Head-to-head wins in a row</b>"]
    for key, game in GAMES.items():
        ws = stats.win_streaks(ms, key)
        hot = [(u, c) for u, (c, _) in ws.items() if c >= 2]
        if hot:
            u, c = max(hot, key=lambda x: x[1])
            longest = max(ws.values(), key=lambda x: x[1])[1]
            lines.append(f"{game.name}: {_n(names, u)} has won {c} straight (record {longest})")
    if lines[-1].startswith("<b>Head"):
        lines.append("No one is on a 2+ win streak right now.")
    return "\n".join(lines)


def bests(records: list[Record]) -> str:
    if not records:
        return NO_DATA
    names = stats.names(records)
    lines = ["<b>🥇 Best scores ever</b>", ""]
    best = stats.all_time_best(records)
    for key, game in GAMES.items():
        if key not in best:
            continue
        rs = best[key]
        who = ", ".join(dict.fromkeys(_n(names, r.user_id) for r in rs))
        times = f" ×{len(rs)}" if len(rs) > 1 else f" ({rs[0].puzzle_date:%d %b})"
        lines.append(f"<b>{game.name}</b>: {escape(rs[0].display)} by {who}{times}")
    return "\n".join(lines)


def games_list() -> str:
    lines = ["<b>🎮 Tracked games</b>", ""]
    for g in GAMES.values():
        lines.append(f"<b>{g.name}</b> (<code>{g.key}</code>): {escape(g.scoring)}")
    return "\n".join(lines)


HELP = """<b>😤 Owned</b>: daily puzzle scoreboard
Paste the share text from any tracked game (several at once is fine) and I'll record it.

/today: today's scores and who still has to post
/leaderboard: overall wins, days won, leader per game
/week: the last 7 days
/h2h: head-to-head record for every game
/stats &lt;game&gt;: averages, bests, streaks (e.g. /stats wordle)
/streaks: playing streaks and win streaks
/best: best score ever in each game
/games: tracked games and how they're scored

Rules: only today's (or yesterday's) puzzle counts, your first post for a puzzle is final, and edits don't change it. The share text is checked against its own grid, so edited scores get rejected."""
