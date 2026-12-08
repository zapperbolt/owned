/** Storage. One row per (chat, game, puzzle, player); the first post wins. */

import type { ParsedResult } from "./games";
import type { Entry } from "./stats";

/** The small slice of SQL we need, so tests can run on node:sqlite and prod on D1. */
export interface Sql {
  all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]>;
  /** Returns the number of rows changed. */
  run(sql: string, ...params: unknown[]): Promise<number>;
}

export function d1(db: D1Database): Sql {
  return {
    async all<T>(sql: string, ...params: unknown[]) {
      return (await db.prepare(sql).bind(...params).all<T>()).results;
    },
    async run(sql: string, ...params: unknown[]) {
      return (await db.prepare(sql).bind(...params).run()).meta.changes;
    },
  };
}

export class Duplicate extends Error {
  constructor(public existing: Entry) {
    super(existing.display);
  }
}

interface Row {
  user_id: number;
  user_name: string;
  game: string;
  puzzle_id: string;
  puzzle_date: string;
  score: number;
  solved: number;
  display: string;
  posted_at: string;
  after_opponent: number;
}

const COLS = "user_id, user_name, game, puzzle_id, puzzle_date, score, solved, display, " +
  "posted_at, after_opponent";

const toEntry = (r: Row): Entry => ({
  userId: Number(r.user_id),
  userName: r.user_name,
  game: r.game,
  puzzleId: r.puzzle_id,
  puzzleDate: r.puzzle_date,
  score: Number(r.score),
  solved: Boolean(r.solved),
  display: r.display,
  postedAt: r.posted_at,
  afterOpponent: Boolean(r.after_opponent),
});

export class Store {
  constructor(private sql: Sql) {}

  /** Save a result. Throws Duplicate if this player already posted this puzzle. */
  async add(chatId: number, userId: number, userName: string, r: ParsedResult,
    rawText: string, messageId: number | null, postedAt = new Date().toISOString()): Promise<Entry> {
    const existing = async () => {
      const rows = await this.sql.all<Row>(
        `SELECT ${COLS} FROM results WHERE chat_id=? AND game=? AND puzzle_id=? AND user_id=?`,
        chatId, r.game, r.puzzleId, userId);
      return rows[0] ? toEntry(rows[0]) : null;
    };
    const before = await existing();
    if (before) throw new Duplicate(before);
    const others = await this.sql.all(
      "SELECT 1 FROM results WHERE chat_id=? AND game=? AND puzzle_id=? AND user_id!=?",
      chatId, r.game, r.puzzleId, userId);
    const after = others.length > 0;
    const changed = await this.sql.run(
      "INSERT OR IGNORE INTO results (chat_id, user_id, user_name, game, puzzle_id, " +
        "puzzle_date, score, solved, display, details, raw_text, message_id, posted_at, " +
        "after_opponent) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      chatId, userId, userName, r.game, r.puzzleId, r.puzzleDate, r.score, r.solved ? 1 : 0,
      r.display, JSON.stringify(r.details ?? {}), rawText, messageId, postedAt, after ? 1 : 0);
    if (!changed) {
      // lost a race with a simultaneous post of the same puzzle
      const winner = await existing();
      if (winner) throw new Duplicate(winner);
    }
    return { userId, userName, game: r.game, puzzleId: r.puzzleId, puzzleDate: r.puzzleDate,
      score: r.score, solved: r.solved, display: r.display, postedAt, afterOpponent: after };
  }

  async entries(chatId: number): Promise<Entry[]> {
    const rows = await this.sql.all<Row>(
      `SELECT ${COLS} FROM results WHERE chat_id=? ORDER BY puzzle_date, posted_at`, chatId);
    return rows.map(toEntry);
  }

  async messageHasResults(chatId: number, messageId: number): Promise<boolean> {
    return (await this.sql.all(
      "SELECT 1 FROM results WHERE chat_id=? AND message_id=? LIMIT 1", chatId, messageId,
    )).length > 0;
  }

  async chatIds(): Promise<number[]> {
    const rows = await this.sql.all<{ chat_id: number }>("SELECT DISTINCT chat_id FROM results");
    return rows.map((r) => Number(r.chat_id));
  }
}
