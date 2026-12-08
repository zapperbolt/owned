import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { Store, type Sql } from "../src/db";
import { parseMessage, type ParsedResult } from "../src/games";

/** A Store on an in-memory SQLite database, with the real migration applied. */
export function memoryStore(): Store {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync("migrations/0001_init.sql", "utf8")); // vitest runs from the repo root
  const sql: Sql = {
    async all<T>(q: string, ...params: unknown[]) {
      return db.prepare(q).all(...(params as never[])) as T[];
    },
    async run(q: string, ...params: unknown[]) {
      return Number(db.prepare(q).run(...(params as never[])).changes);
    },
  };
  return new Store(sql);
}

export function parsed(text: string): ParsedResult {
  const outs = parseMessage(text);
  if (outs.length !== 1 || !outs[0].result) throw new Error(`bad sample: ${outs[0]?.error}`);
  return outs[0].result;
}

export function wordle(n: number, guesses: number): ParsedResult {
  const grid = [...Array(guesses - 1).fill("⬛⬛⬛⬛⬛"), "🟩🟩🟩🟩🟩"];
  return parsed(`Wordle ${n} ${guesses}/6\n\n${grid.join("\n")}`);
}
