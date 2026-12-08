"""Parsers for each game's share text, with consistency checks.

Each parser turns one game's share text into a ParsedResult, or raises
ShareError when the text is recognised but doesn't add up (e.g. the score
was edited but the emoji grid wasn't).
"""

from __future__ import annotations

import base64
import binascii
import json
import math
import re
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import Callable


class ShareError(ValueError):
    """Share text was recognised but failed a check."""


@dataclass
class ParsedResult:
    game: str
    puzzle_id: str
    puzzle_date: date
    score: float
    solved: bool
    display: str
    details: dict = field(default_factory=dict)


@dataclass(frozen=True)
class Game:
    key: str
    name: str
    lower_is_better: bool
    header: re.Pattern
    parse: Callable[[str], ParsedResult]
    scoring: str  # one-line description for /games


# ---------------------------------------------------------------- helpers

_VS = "️"  # emoji variation selector, appears inconsistently


def _clean(line: str) -> str:
    return line.replace(_VS, "").replace(" ", "").strip()


def _grid_rows(text: str, alphabet: str, width: int, trailing_ok: bool = False) -> list[str]:
    """Lines that start with `width` grid squares (and nothing else unless trailing_ok)."""
    rows = []
    for line in text.splitlines():
        s = _clean(line)
        if len(s) < width or not all(c in alphabet for c in s[:width]):
            continue
        if len(s) > width and not trailing_ok:
            continue
        rows.append(s[:width])
    return rows


def _from_number(n: int, ref_number: int, ref_date: date) -> date:
    """Date of puzzle n, for games numbered one puzzle per day."""
    return ref_date + timedelta(days=n - ref_number)


def _month_date(day: str, month: str, year: str) -> date:
    for fmt in ("%d %B %Y", "%d %b %Y"):
        try:
            return datetime.strptime(f"{int(day)} {month.rstrip('.')} {year}", fmt).date()
        except ValueError:
            continue
    raise ShareError(f"couldn't read the date '{day} {month} {year}'")


# Puzzle number -> date calibration for games that only show a number.
# Wordle's is the well-known epoch; the others are calibrated from shares
# posted on 2026-12-08. If a game skips or repeats a day, fix it here.
REF = {
    "wordle": (1998, date(2026, 12, 8)),
    "worldle": (1782, date(2026, 12, 8)),
    "fermi": (135, date(2026, 12, 8)),
    "krillion": (146, date(2026, 12, 8)),
    "perceptle": (144, date(2026, 12, 8)),
    "poople": (481, date(2026, 12, 8)),
}


# ---------------------------------------------------------------- Wordle

_WORDLE = re.compile(r"Wordle\s+(\d[\d,.   ]*?)\s+([1-6X])/6(\*?)")
_WORDLE_SQUARES = "🟩🟨⬛⬜🟧🟦"  # normal, dark, light and high-contrast modes
_WORDLE_HIT = "🟩🟧"


def parse_wordle(text: str) -> ParsedResult:
    m = _WORDLE.search(text)
    if not m:
        raise ShareError("couldn't find 'Wordle <number> <n>/6'")
    number = int(re.sub(r"\D", "", m.group(1)))
    solved = m.group(2) != "X"
    guesses = int(m.group(2)) if solved else 7
    rows = _grid_rows(text[m.end():], _WORDLE_SQUARES, 5)
    if not rows:
        raise ShareError("the share text needs its emoji grid")
    expected_rows = guesses if solved else 6
    if len(rows) != expected_rows:
        raise ShareError(f"says {m.group(2)}/6 but the grid has {len(rows)} rows")
    if solved and not all(c in _WORDLE_HIT for c in rows[-1]):
        raise ShareError("says solved but the last row isn't all green")
    checked = rows[:-1] if solved else rows
    if any(all(c in _WORDLE_HIT for c in r) for r in checked):
        raise ShareError("the grid has a solved row where it shouldn't")
    hard = bool(m.group(3))
    return ParsedResult(
        game="wordle",
        puzzle_id=str(number),
        puzzle_date=_from_number(number, *REF["wordle"]),
        score=guesses,
        solved=solved,
        display=f"{m.group(2)}/6" + ("*" if hard else ""),
        details={"hard_mode": hard},
    )


# ---------------------------------------------------------------- Worldle

_WORLDLE = re.compile(
    r"#?Worldle\s+#(\d+)\s*(?:\((\d{1,2})\.(\d{1,2})\.(\d{4})\))?\s*([1-6X])/6"
)
_WORLDLE_SQUARES = "🟩🟨⬜⬛"


def parse_worldle(text: str) -> ParsedResult:
    m = _WORLDLE.search(text)
    if not m:
        raise ShareError("couldn't find '#Worldle #<number> ... <n>/6'")
    number = int(m.group(1))
    if m.group(4):
        d = date(int(m.group(4)), int(m.group(3)), int(m.group(2)))
    else:
        d = _from_number(number, *REF["worldle"])
    solved = m.group(5) != "X"
    guesses = int(m.group(5)) if solved else 7
    rows = _grid_rows(text[m.end():], _WORLDLE_SQUARES, 5, trailing_ok=True)
    if not rows:
        raise ShareError("the share text needs its emoji grid")
    expected_rows = guesses if solved else 6
    if len(rows) != expected_rows:
        raise ShareError(f"says {m.group(5)}/6 but the grid has {len(rows)} rows")
    if solved and rows[-1] != "🟩" * 5:
        raise ShareError("says solved but the last row isn't all green")
    return ParsedResult(
        game="worldle",
        puzzle_id=str(number),
        puzzle_date=d,
        score=guesses,
        solved=solved,
        display=f"{m.group(5)}/6",
    )


# ---------------------------------------------------------------- Globle

_GLOBLE = re.compile(r"🌎\s*([A-Za-z]{3,9}\.?)\s+(\d{1,2}),?\s+(\d{4})\s*🌍")
_GLOBLE_SQUARES = "🟥🟧🟨🟩⬜🟫🟦"


def parse_globle(text: str) -> ParsedResult:
    m = _GLOBLE.search(text)
    if not m:
        raise ShareError("couldn't find the '🌎 <date> 🌍' line")
    d = _month_date(m.group(2), m.group(1), m.group(3))
    body = text[m.end():]
    s = re.search(r"=\s*(\d+)", body)
    if not s:
        raise ShareError("couldn't find '= <guesses>'")
    guesses = int(s.group(1))
    squares = [c for c in body[: s.start()] if c in _GLOBLE_SQUARES]
    # Long games may get shortened in the share, so fewer squares is allowed;
    # more squares than the claimed score is not.
    if len(squares) > guesses:
        raise ShareError(f"says {guesses} guesses but the grid shows {len(squares)}")
    if squares and squares[-1] != "🟩":
        raise ShareError("the grid doesn't end on 🟩 (not solved)")
    return ParsedResult(
        game="globle",
        puzzle_id=d.isoformat(),
        puzzle_date=d,
        score=guesses,
        solved=True,
        display=f"{guesses} guesses",
    )


# ---------------------------------------------------------------- Minute Cryptic

_MC = re.compile(
    r"Minute Cryptic\s*[-–—]\s*(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+\.?),?\s+(\d{4})"
)


def parse_minute_cryptic(text: str) -> ParsedResult:
    m = _MC.search(text)
    if not m:
        raise ShareError("couldn't find 'Minute Cryptic - <date>'")
    d = _month_date(m.group(1), m.group(2), m.group(3))
    body = text[m.end():]
    h = re.search(r"(\d+)\s+hints?\b", body, re.I)
    if h:
        hints = int(h.group(1))
    elif re.search(r"\bno hints?\b", body, re.I):
        hints = 0
    else:
        raise ShareError("couldn't find how many hints were used")
    par = None
    p = re.search(r"(\d+)\s+(over|under)\s+(?:the\s+)?community par", body, re.I)
    if p:
        par = int(p.group(1)) * (1 if p.group(2).lower() == "over" else -1)
    elif re.search(r"\b(?:at|on|equal to)\s+(?:the\s+)?community par", body, re.I):
        par = 0
    display = f"{hints} hint" + ("" if hints == 1 else "s")
    if par is not None:
        display += f" ({par:+d} vs par)" if par else " (par)"
    return ParsedResult(
        game="minute_cryptic",
        puzzle_id=d.isoformat(),
        puzzle_date=d,
        score=hints,
        solved=True,
        display=display,
        details={"vs_par": par},
    )


# ---------------------------------------------------------------- Fermi

_FERMI = re.compile(r"Fermi\s*·\s*No\.\s*(\d+)")
_FERMI_ROUND = re.compile(r"^\s*(\d{1,2})\s+\S+\s+(\d+(?:\.\d+)?)×\s*$", re.M)
_FERMI_SCORE = re.compile(r"(\d+(?:\.\d+)?)×\s*score")


def parse_fermi(text: str) -> ParsedResult:
    m = _FERMI.search(text)
    if not m:
        raise ShareError("couldn't find 'Fermi · No. <number>'")
    number = int(m.group(1))
    body = text[m.end():]
    s = _FERMI_SCORE.search(body)
    if not s:
        raise ShareError("couldn't find the '<n>× score' line")
    score = float(s.group(1))
    if score < 1:
        raise ShareError("a Fermi score can't be below 1.00×")
    rounds = [(int(i), float(x)) for i, x in _FERMI_ROUND.findall(body[: s.start()])]
    # The overall score is the geometric mean of the per-question factors.
    # Only check when every round was readable.
    if rounds and len(rounds) == max(i for i, _ in rounds):
        g = math.exp(sum(math.log(x) for _, x in rounds) / len(rounds))
        if abs(g - score) / score > 0.03:
            raise ShareError(
                f"the rounds work out to {g:.2f}× but the score says {score:.2f}×"
            )
    top = re.search(r"top\s+(\d+)%", body)
    return ParsedResult(
        game="fermi",
        puzzle_id=str(number),
        puzzle_date=_from_number(number, *REF["fermi"]),
        score=score,
        solved=True,
        display=f"{score:.2f}×",
        details={"top_percent": int(top.group(1)) if top else None},
    )


# ---------------------------------------------------------------- Krillion

_KRILLION = re.compile(r"Krillion\s+#(\d+)[^\n]*\n\s*([\d,]+)\s*$", re.M)
_KRILLION_MAX = 700  # 7 prompts, up to 100 points each


def parse_krillion(text: str) -> ParsedResult:
    m = _KRILLION.search(text)
    if not m:
        raise ShareError("couldn't find 'Krillion #<number>' followed by the score")
    number = int(m.group(1))
    points = int(m.group(2).replace(",", ""))
    if points > _KRILLION_MAX:
        raise ShareError(f"{points} is more than the {_KRILLION_MAX} maximum")
    if points % 10:
        raise ShareError("Krillion points always come in tens")
    # One emoji per prompt; there are always 7.
    for line in text[m.end():].splitlines():
        s = _clean(line)
        if s and not any(ch.isalnum() for ch in s):
            if len(s) != 7:
                raise ShareError(f"expected 7 answer emojis, found {len(s)}")
            break
    return ParsedResult(
        game="krillion",
        puzzle_id=str(number),
        puzzle_date=_from_number(number, *REF["krillion"]),
        score=points,
        solved=True,
        display=f"{points} pts",
    )


# ---------------------------------------------------------------- Perceptle

_PERCEPTLE = re.compile(r"Perceptle\s+#(\d+)\s*[-–]\s*([A-F][+-]?)\s*\((\d+)\)")
_PERCEPTLE_SUBS = re.compile(r"^\s*(?:[^\w\s]+\s*\d+\s*){3,}$", re.M)
_PERCEPTLE_LINK = re.compile(r"perceptle\.io/c/([A-Za-z0-9_-]+)")


def _perceptle_payload(text: str) -> dict | None:
    m = _PERCEPTLE_LINK.search(text)
    if not m:
        return None
    raw = m.group(1)
    try:
        data = json.loads(base64.urlsafe_b64decode(raw + "=" * (-len(raw) % 4)))
    except (binascii.Error, ValueError):
        return None
    return data if isinstance(data, dict) else None


def parse_perceptle(text: str) -> ParsedResult:
    m = _PERCEPTLE.search(text)
    if not m:
        raise ShareError("couldn't find 'Perceptle #<number> - <grade> (<score>)'")
    number, grade, score = int(m.group(1)), m.group(2), int(m.group(3))
    if score > 100:
        raise ShareError("score can't be over 100")
    subs_line = _PERCEPTLE_SUBS.search(text, m.end())
    subs = [int(x) for x in re.findall(r"\d+", subs_line.group(0))] if subs_line else []
    if subs and abs(sum(subs) / len(subs) - score) > 1:
        raise ShareError(
            f"the 5 sub-scores average {sum(subs) / len(subs):.0f}, not {score}"
        )
    d = _from_number(number, *REF["perceptle"])
    # The duel link carries the real result; it must agree with the text.
    payload = _perceptle_payload(text)
    if payload:
        if "s" in payload and payload["s"] != score:
            raise ShareError("the score doesn't match the one in the share link")
        if subs and "sc" in payload and payload["sc"] != subs:
            raise ShareError("the sub-scores don't match the share link")
        if "p" in payload and payload["p"] != number:
            raise ShareError("the puzzle number doesn't match the share link")
        sd = payload.get("sd")
        if isinstance(sd, str) and not sd.startswith("daily"):
            raise ShareError("that's not the daily puzzle")
        if isinstance(payload.get("dt"), str):
            try:
                d = date.fromisoformat(payload["dt"])
            except ValueError:
                pass
    return ParsedResult(
        game="perceptle",
        puzzle_id=str(number),
        puzzle_date=d,
        score=score,
        solved=True,
        display=f"{score} ({grade})",
        details={"grade": grade, "subs": subs},
    )


# ---------------------------------------------------------------- Poople

_POOPLE = re.compile(r"Poople\s+#(\d+)\s+(\d+|X)/(\d+)")
_POOPLE_SQUARES = "⬜🟫⬛🟩🟨"


def parse_poople(text: str) -> ParsedResult:
    m = _POOPLE.search(text)
    if not m:
        raise ShareError("couldn't find 'Poople #<number> <steps>/<par>'")
    number = int(m.group(1))
    par = int(m.group(3))
    solved = m.group(2) != "X"
    rows = _grid_rows(text[m.end():], _POOPLE_SQUARES, 4)
    if solved:
        steps = int(m.group(2))
        # One row for the starting word, then one per step.
        if rows and len(rows) != steps + 1:
            raise ShareError(f"says {steps} steps but the ladder has {len(rows) - 1}")
        if rows and rows[-1] != "🟫" * 4:
            raise ShareError("says solved but the last row isn't POOP")
        score = steps
    else:
        score = max(par * 2, len(rows)) + 1  # a fail ranks below any finish
    return ParsedResult(
        game="poople",
        puzzle_id=str(number),
        puzzle_date=_from_number(number, *REF["poople"]),
        score=score,
        solved=solved,
        display=f"{m.group(2)}/{par}",
        details={"par": par},
    )


# ---------------------------------------------------------------- registry

GAMES: dict[str, Game] = {
    g.key: g
    for g in [
        Game("wordle", "Wordle", True, re.compile(r"Wordle\s+\d"), parse_wordle,
             "guesses (X = 7), fewer is better"),
        Game("worldle", "Worldle", True, re.compile(r"#?Worldle\s+#\d"), parse_worldle,
             "guesses (X = 7), fewer is better"),
        Game("globle", "Globle", True, _GLOBLE, parse_globle,
             "guesses, fewer is better"),
        Game("minute_cryptic", "Minute Cryptic", True, re.compile(r"Minute Cryptic\s*[-–—]"),
             parse_minute_cryptic, "hints used, fewer is better"),
        Game("fermi", "Fermi", True, _FERMI, parse_fermi,
             "how far off (×), closer to 1.00× is better"),
        Game("krillion", "Krillion", False, re.compile(r"Krillion\s+#\d"), parse_krillion,
             "points out of 700, more is better"),
        Game("perceptle", "Perceptle", False, re.compile(r"Perceptle\s+#\d"), parse_perceptle,
             "score out of 100, more is better"),
        Game("poople", "Poople", True, re.compile(r"Poople\s+#\d"), parse_poople,
             "ladder steps, fewer is better"),
    ]
}


def find_game(query: str) -> Game | None:
    q = re.sub(r"[\s_-]", "", query.lower())
    for g in GAMES.values():
        if q in (g.key.replace("_", ""), g.name.lower().replace(" ", "")):
            return g
    matches = [g for g in GAMES.values() if g.key.replace("_", "").startswith(q)]
    return matches[0] if len(matches) == 1 else None


@dataclass
class Outcome:
    game: Game
    result: ParsedResult | None = None
    error: str | None = None


def parse_message(text: str) -> list[Outcome]:
    """Find every share in a message (people often paste several at once)."""
    starts = sorted(
        (m.start(), g) for g in GAMES.values() for m in g.header.finditer(text)
    )
    outcomes = []
    for i, (pos, game) in enumerate(starts):
        end = starts[i + 1][0] if i + 1 < len(starts) else len(text)
        try:
            outcomes.append(Outcome(game, result=game.parse(text[pos:end])))
        except ShareError as e:
            outcomes.append(Outcome(game, error=str(e)))
    return outcomes


def check_date(result: ParsedResult, today: date) -> None:
    """Only today's puzzle counts (yesterday's too, for late-night posts)."""
    if result.puzzle_date > today + timedelta(days=1):
        raise ShareError(f"that puzzle is dated {result.puzzle_date}, which is in the future")
    if result.puzzle_date < today - timedelta(days=1):
        raise ShareError(
            f"that's the puzzle from {result.puzzle_date:%d %b}; only today's "
            "(or yesterday's) puzzle counts"
        )
