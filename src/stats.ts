/** Pure stats over stored entries. No Telegram, no SQL: easy to test. */

import { addDays, daysBetween } from "./dates";
import { GAMES } from "./games";

/** One stored result. */
export interface Entry {
  userId: number;
  userName: string;
  game: string;
  puzzleId: string;
  puzzleDate: string;
  score: number;
  solved: boolean;
  display: string;
  postedAt: string; // ISO timestamp
  afterOpponent: boolean;
}

/** Everyone's result for one puzzle of one game. */
export interface Matchup {
  game: string;
  puzzleId: string;
  puzzleDate: string;
  entries: Map<number, Entry>;
  winners: Set<number>; // empty when tied or not complete
  /** Players who haven't posted this puzzle: they lose it until they do. */
  missing: Set<number>;
  complete: boolean;
  tie: boolean;
}

export interface Tally {
  wins: number;
  losses: number;
  ties: number;
}

export function bestScore(game: string, scores: number[]): number {
  return GAMES[game].lowerIsBetter ? Math.min(...scores) : Math.max(...scores);
}

/** Each player and the puzzle date of their first result. */
export type Roster = Map<number, string>;

export function roster(entries: Entry[]): Roster {
  const out: Roster = new Map();
  for (const e of entries) {
    const first = out.get(e.userId);
    if (!first || e.puzzleDate < first) out.set(e.userId, e.puzzleDate);
  }
  return out;
}

/**
 * Head-to-head per puzzle. A player who hasn't posted a puzzle (but had already
 * started playing by then) loses it to whoever did, until they post their own.
 */
export function matchups(entries: Entry[], players: Roster = roster(entries)): Matchup[] {
  const groups = new Map<string, Matchup>();
  for (const e of entries) {
    const key = `${e.game}\u0000${e.puzzleId}`;
    let m = groups.get(key);
    if (!m) {
      m = { game: e.game, puzzleId: e.puzzleId, puzzleDate: e.puzzleDate,
        entries: new Map(), winners: new Set(), missing: new Set(), complete: false, tie: false };
      groups.set(key, m);
    }
    m.entries.set(e.userId, e);
  }
  for (const m of groups.values()) {
    for (const [u, first] of players) {
      if (!m.entries.has(u) && first <= m.puzzleDate) m.missing.add(u);
    }
    m.complete = m.entries.size + m.missing.size >= 2;
    if (!m.complete) continue;
    const all = [...m.entries.values()];
    const best = bestScore(m.game, all.map((e) => e.score));
    const top = all.filter((e) => e.score === best).map((e) => e.userId);
    if (top.length < all.length || m.missing.size) m.winners = new Set(top);
    m.tie = m.winners.size === 0;
  }
  return [...groups.values()].sort(
    (a, b) => a.puzzleDate.localeCompare(b.puzzleDate) || a.game.localeCompare(b.game),
  );
}

/** Everyone in a matchup: those who posted, then those who didn't. */
export const participants = (m: Matchup) => [...m.entries.keys(), ...m.missing];

/** Latest display name for each player. */
export function names(entries: Entry[]): Map<number, string> {
  const out = new Map<number, string>();
  for (const e of [...entries].sort((a, b) => a.postedAt.localeCompare(b.postedAt))) {
    out.set(e.userId, e.userName);
  }
  return out;
}

export function tally(ms: Matchup[]): Map<number, Tally> {
  const out = new Map<number, Tally>();
  for (const m of ms) {
    if (!m.complete) continue;
    for (const u of participants(m)) {
      const t = out.get(u) ?? { wins: 0, losses: 0, ties: 0 };
      if (m.tie) t.ties++;
      else if (m.winners.has(u)) t.wins++;
      else t.losses++;
      out.set(u, t);
    }
  }
  return out;
}

export function tallyByGame(ms: Matchup[]): Map<string, Map<number, Tally>> {
  const byGame = new Map<string, Matchup[]>();
  for (const m of ms) byGame.set(m.game, [...(byGame.get(m.game) ?? []), m]);
  return new Map([...byGame].map(([g, list]) => [g, tally(list)]));
}

/** Who won the most games each day: days won per player, and tied days. */
export function dayWins(ms: Matchup[]): { won: Map<number, number>; tied: number } {
  const perDay = new Map<string, Map<number, number>>();
  for (const m of ms) {
    if (!m.complete) continue;
    const day = perDay.get(m.puzzleDate) ?? new Map<number, number>();
    for (const u of participants(m)) day.set(u, (day.get(u) ?? 0) + (m.winners.has(u) ? 1 : 0));
    perDay.set(m.puzzleDate, day);
  }
  const won = new Map<number, number>();
  let tied = 0;
  for (const day of perDay.values()) {
    const top = Math.max(...day.values());
    const leaders = [...day].filter(([, c]) => c === top).map(([u]) => u);
    if (leaders.length === 1) won.set(leaders[0], (won.get(leaders[0]) ?? 0) + 1);
    else tied++;
  }
  return { won, tied };
}

export interface GameLine {
  played: number;
  solved: number;
  total: number;
  best: Entry;
  dist: Map<string, number>;
}

export function gameLines(entries: Entry[], game: string): Map<number, GameLine> {
  const lower = GAMES[game].lowerIsBetter;
  const out = new Map<number, GameLine>();
  for (const e of entries) {
    if (e.game !== game) continue;
    const line = out.get(e.userId) ?? { played: 0, solved: 0, total: 0, best: e, dist: new Map() };
    line.played++;
    line.solved += e.solved ? 1 : 0;
    line.total += e.score;
    const bucket = e.display.split(" ")[0];
    line.dist.set(bucket, (line.dist.get(bucket) ?? 0) + 1);
    if (lower ? e.score < line.best.score : e.score > line.best.score) line.best = e;
    out.set(e.userId, line);
  }
  return out;
}

/** [current run of true at the end, longest run of true] */
function runs(flags: boolean[]): [number, number] {
  let cur = 0;
  let longest = 0;
  for (const f of flags) {
    cur = f ? cur + 1 : 0;
    longest = Math.max(longest, cur);
  }
  return [cur, longest];
}

/** Consecutive days with at least one result: [current, longest]. */
export function playStreaks(entries: Entry[], today: string): Map<number, [number, number]> {
  const days = new Map<number, Set<string>>();
  for (const e of entries) days.set(e.userId, (days.get(e.userId) ?? new Set()).add(e.puzzleDate));
  const out = new Map<number, [number, number]>();
  for (const [u, ds] of days) {
    const sorted = [...ds].sort();
    const start = sorted[0];
    const end = sorted[sorted.length - 1] > today ? sorted[sorted.length - 1] : today;
    const flags = Array.from({ length: daysBetween(start, end) + 1 }, (_, i) =>
      ds.has(addDays(start, i)));
    let [cur, longest] = runs(flags);
    if (cur === 0 && !ds.has(today) && ds.has(addDays(today, -1))) {
      // today isn't over yet: a streak through yesterday still counts
      [cur] = runs(flags.slice(0, -1));
    }
    out.set(u, [cur, longest]);
  }
  return out;
}

/** Consecutive head-to-head wins: [current, longest]. A tie or loss ends it. */
export function winStreaks(ms: Matchup[], game?: string): Map<number, [number, number]> {
  const flags = new Map<number, boolean[]>();
  for (const m of ms) {
    if (!m.complete || (game && m.game !== game)) continue;
    for (const u of participants(m)) flags.set(u, [...(flags.get(u) ?? []), m.winners.has(u)]);
  }
  return new Map([...flags].map(([u, f]) => [u, runs(f)]));
}

/** Per game, every entry that equals the best score ever (earliest first). */
export function allTimeBest(entries: Entry[]): Map<string, Entry[]> {
  const byGame = new Map<string, Entry[]>();
  for (const e of entries) byGame.set(e.game, [...(byGame.get(e.game) ?? []), e]);
  const out = new Map<string, Entry[]>();
  for (const [g, list] of byGame) {
    const best = bestScore(g, list.map((e) => e.score));
    out.set(g, list.filter((e) => e.score === best)
      .sort((a, b) => a.postedAt.localeCompare(b.postedAt)));
  }
  return out;
}
