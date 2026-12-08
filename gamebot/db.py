"""SQLite storage. One row per (chat, game, puzzle, player); the first post wins."""

from __future__ import annotations

import json
import sqlite3
from dataclasses import dataclass
from datetime import date, datetime, timezone

from .games import ParsedResult

SCHEMA = """
CREATE TABLE IF NOT EXISTS results (
    id             INTEGER PRIMARY KEY,
    chat_id        INTEGER NOT NULL,
    user_id        INTEGER NOT NULL,
    user_name      TEXT    NOT NULL,
    game           TEXT    NOT NULL,
    puzzle_id      TEXT    NOT NULL,
    puzzle_date    TEXT    NOT NULL,
    score          REAL    NOT NULL,
    solved         INTEGER NOT NULL,
    display        TEXT    NOT NULL,
    details        TEXT    NOT NULL,
    raw_text       TEXT    NOT NULL,
    message_id     INTEGER,
    posted_at      TEXT    NOT NULL,
    after_opponent INTEGER NOT NULL DEFAULT 0,
    UNIQUE (chat_id, game, puzzle_id, user_id)
);
CREATE INDEX IF NOT EXISTS results_chat ON results (chat_id, puzzle_date);
"""


@dataclass
class Record:
    user_id: int
    user_name: str
    game: str
    puzzle_id: str
    puzzle_date: date
    score: float
    solved: bool
    display: str
    posted_at: datetime
    after_opponent: bool = False


class Duplicate(Exception):
    def __init__(self, existing: Record):
        super().__init__(existing.display)
        self.existing = existing


_COLS = ("user_id, user_name, game, puzzle_id, puzzle_date, score, solved, "
         "display, posted_at, after_opponent")


def _record(row: tuple) -> Record:
    return Record(
        user_id=row[0], user_name=row[1], game=row[2], puzzle_id=row[3],
        puzzle_date=date.fromisoformat(row[4]), score=row[5], solved=bool(row[6]),
        display=row[7], posted_at=datetime.fromisoformat(row[8]),
        after_opponent=bool(row[9]),
    )


class Store:
    def __init__(self, path: str):
        self.conn = sqlite3.connect(path)
        self.conn.executescript(SCHEMA)

    def add(self, chat_id: int, user_id: int, user_name: str, result: ParsedResult,
            raw_text: str, message_id: int | None = None,
            posted_at: datetime | None = None) -> Record:
        """Save a result. Raises Duplicate if this player already posted this puzzle."""
        existing = self.conn.execute(
            f"SELECT {_COLS} FROM results WHERE chat_id=? AND game=? AND puzzle_id=? AND user_id=?",
            (chat_id, result.game, result.puzzle_id, user_id),
        ).fetchone()
        if existing:
            raise Duplicate(_record(existing))
        after = self.conn.execute(
            "SELECT 1 FROM results WHERE chat_id=? AND game=? AND puzzle_id=? AND user_id!=?",
            (chat_id, result.game, result.puzzle_id, user_id),
        ).fetchone() is not None
        posted_at = posted_at or datetime.now(timezone.utc)
        with self.conn:
            self.conn.execute(
                "INSERT INTO results (chat_id, user_id, user_name, game, puzzle_id, "
                "puzzle_date, score, solved, display, details, raw_text, message_id, "
                "posted_at, after_opponent) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (chat_id, user_id, user_name, result.game, result.puzzle_id,
                 result.puzzle_date.isoformat(), result.score, int(result.solved),
                 result.display, json.dumps(result.details), raw_text, message_id,
                 posted_at.isoformat(), int(after)),
            )
        return Record(user_id, user_name, result.game, result.puzzle_id,
                      result.puzzle_date, result.score, result.solved,
                      result.display, posted_at, after)

    def records(self, chat_id: int) -> list[Record]:
        rows = self.conn.execute(
            f"SELECT {_COLS} FROM results WHERE chat_id=? ORDER BY puzzle_date, posted_at",
            (chat_id,),
        ).fetchall()
        return [_record(r) for r in rows]

    def message_has_results(self, chat_id: int, message_id: int) -> bool:
        return self.conn.execute(
            "SELECT 1 FROM results WHERE chat_id=? AND message_id=?",
            (chat_id, message_id),
        ).fetchone() is not None

    def chat_ids(self) -> list[int]:
        return [r[0] for r in self.conn.execute("SELECT DISTINCT chat_id FROM results")]
