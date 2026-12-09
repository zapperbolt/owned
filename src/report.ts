/** Turns stats into Telegram messages (HTML parse mode). */

import { addDays, long, short } from "./dates";
import { GAME_LIST, GAMES, type Game } from "./games";
import * as stats from "./stats";
import type { Entry, Tally } from "./stats";

export const NO_DATA = "No results yet. Paste a game's share text to get started.";

export const escape = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const nameOf = (names: Map<number, string>, u: number) => escape(names.get(u) ?? String(u));

function recordLine(names: Map<number, string>, t: Map<number, Tally>): string {
  return [...t]
    .sort(([, a], [, b]) => b.wins - a.wins || a.losses - b.losses)
    .map(([u, x]) => `${nameOf(names, u)} <b>${x.wins}</b>W ${x.losses}L ${x.ties}T`)
    .join(" · ");
}

export function leaderboard(entries: Entry[], title = "🏆 Overall",
  players = stats.roster(entries)): string {
  if (!entries.length) return NO_DATA;
  const names = stats.names(entries);
  const ms = stats.matchups(entries, players);
  const t = stats.tally(ms);
  if (!t.size) {
    return `<b>${title}</b>\nNo head-to-heads yet: you both need to post the same puzzle.`;
  }
  const { won, tied } = stats.dayWins(ms);
  const lines = [`<b>${title}</b>`, "", "<b>Games won</b>", recordLine(names, t)];
  const topWins = Math.max(...[...t.values()].map((x) => x.wins));
  const leaders = [...t].filter(([, x]) => x.wins === topWins);
  if (leaders.length === 1) lines.push(`👑 ${nameOf(names, leaders[0][0])} is ahead`);
  lines.push("", "<b>Days won</b> (most games won that day)");
  lines.push(
    [...t.keys()]
      .sort((a, b) => (won.get(b) ?? 0) - (won.get(a) ?? 0))
      .map((u) => `${nameOf(names, u)} <b>${won.get(u) ?? 0}</b>`)
      .join(" · ") + (tied ? ` · tied ${tied}` : ""),
  );
  lines.push("", "<b>By game</b>");
  const byGame = stats.tallyByGame(ms);
  for (const g of GAME_LIST) {
    const gt = byGame.get(g.key);
    if (!gt?.size) continue;
    const ranked = [...gt].sort(([, a], [, b]) => b.wins - a.wins);
    const top = ranked[0][1].wins;
    const lead = ranked.filter(([, x]) => x.wins === top);
    const who = lead.length === 1 ? nameOf(names, lead[0][0]) : "tied";
    lines.push(`${g.name}: ${who} (${ranked.map(([, x]) => x.wins).join("–")})`);
  }
  return lines.join("\n");
}

export function week(entries: Entry[], today: string): string {
  const start = addDays(today, -6);
  const recent = entries.filter((e) => e.puzzleDate >= start && e.puzzleDate <= today);
  if (!recent.length) return "No results in the last 7 days.";
  return leaderboard(recent, `📅 This week (${short(start)} – ${short(today)})`,
    stats.roster(entries));
}

export function todayBoard(entries: Entry[], today: string): string {
  const names = stats.names(entries);
  const todays = entries.filter((e) => e.puzzleDate === today);
  if (!todays.length) return `Nothing posted for ${long(today)} yet.`;
  const ms = new Map(stats.matchups(todays, stats.roster(entries)).map((m) => [m.game, m]));
  const lines = [`<b>📆 ${long(today)}</b>`, ""];
  for (const g of GAME_LIST) {
    const m = ms.get(g.key);
    if (!m) continue;
    const parts = [...m.entries].map(([u, e]) =>
      `${nameOf(names, u)} ${escape(e.display)}${m.winners.has(u) ? " 👑" : ""}`);
    const waiting = [...m.missing].map((u) => nameOf(names, u)).join(", ");
    lines.push(`<b>${g.name}</b>: ${parts.join(" vs ")}${m.tie ? " (tie)" : ""}` +
      (waiting ? ` <i>(${waiting} yet to post)</i>` : ""));
  }
  const missing: string[] = [];
  for (const u of names.keys()) {
    const todo = GAME_LIST.filter((g) => !ms.get(g.key)?.entries.has(u)).map((g) => g.name);
    if (todo.length) missing.push(`${nameOf(names, u)}: ${todo.join(", ")}`);
  }
  if (missing.length) lines.push("", "<b>Still to post</b>", ...missing);
  const won = stats.tally([...ms.values()]);
  if (won.size) lines.push("", `Today: ${recordLine(names, won)}`);
  return lines.join("\n");
}

export function gameReport(entries: Entry[], game: Game): string {
  const es = entries.filter((e) => e.game === game.key);
  if (!es.length) return `No ${game.name} results yet.`;
  const names = stats.names(entries);
  const ms = stats.matchups(es, stats.roster(entries));
  const lines = [`<b>📊 ${game.name}</b> (${escape(game.scoring)})`, ""];
  const t = stats.tally(ms);
  if (t.size) lines.push(`Head-to-head: ${recordLine(names, t)}`, "");
  const streaks = stats.winStreaks(ms);
  for (const [u, line] of stats.gameLines(es, game.key)) {
    lines.push(`<b>${nameOf(names, u)}</b>`);
    lines.push(`  played ${line.played}, solved ${line.solved}`);
    lines.push(`  average ${(line.total / line.played).toFixed(2)}, best ` +
      `${escape(line.best.display)} (${short(line.best.puzzleDate)})`);
    const s = streaks.get(u);
    if (s) lines.push(`  win streak ${s[0]} (longest ${s[1]})`);
    if (["wordle", "worldle", "poople"].includes(game.key)) {
      lines.push("  " + [...line.dist].sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => `${k}: ${v}`).join("  "));
    }
  }
  return lines.join("\n");
}

export function h2h(entries: Entry[]): string {
  if (!entries.length) return NO_DATA;
  const names = stats.names(entries);
  const ms = stats.matchups(entries);
  const byGame = stats.tallyByGame(ms);
  const lines = ["<b>⚔️ Head-to-head by game</b>", ""];
  for (const g of GAME_LIST) {
    const t = byGame.get(g.key);
    if (t?.size) lines.push(`<b>${g.name}</b>: ${recordLine(names, t)}`);
  }
  if (lines.length === 2) return "No head-to-heads yet.";
  lines.push("", `<b>Total</b>: ${recordLine(names, stats.tally(ms))}`);
  return lines.join("\n");
}

export function streaks(entries: Entry[], today: string): string {
  if (!entries.length) return NO_DATA;
  const names = stats.names(entries);
  const ms = stats.matchups(entries);
  const lines = ["<b>🔥 Streaks</b>", "", "<b>Days in a row playing</b>"];
  for (const [u, [cur, longest]] of stats.playStreaks(entries, today)) {
    lines.push(`${nameOf(names, u)}: ${cur} (longest ${longest})`);
  }
  lines.push("", "<b>Head-to-head wins in a row</b>");
  let any = false;
  for (const g of GAME_LIST) {
    const ws = stats.winStreaks(ms, g.key);
    const hot = [...ws].filter(([, [c]]) => c >= 2).sort(([, a], [, b]) => b[0] - a[0]);
    if (!hot.length) continue;
    any = true;
    const record = Math.max(...[...ws.values()].map(([, l]) => l));
    lines.push(`${g.name}: ${nameOf(names, hot[0][0])} has won ${hot[0][1][0]} straight (record ${record})`);
  }
  if (!any) lines.push("No one is on a 2+ win streak right now.");
  return lines.join("\n");
}

export function bests(entries: Entry[]): string {
  if (!entries.length) return NO_DATA;
  const names = stats.names(entries);
  const best = stats.allTimeBest(entries);
  const lines = ["<b>🥇 Best scores ever</b>", ""];
  for (const g of GAME_LIST) {
    const es = best.get(g.key);
    if (!es) continue;
    const who = [...new Set(es.map((e) => nameOf(names, e.userId)))].join(", ");
    const times = es.length > 1 ? ` ×${es.length}` : ` (${short(es[0].puzzleDate)})`;
    lines.push(`<b>${g.name}</b>: ${escape(es[0].display)} by ${who}${times}`);
  }
  return lines.join("\n");
}

export function gamesList(): string {
  return ["<b>🎮 Tracked games</b>", "",
    ...GAME_LIST.map((g) => `<b>${g.name}</b> (<code>${g.key}</code>): ${escape(g.scoring)}`),
  ].join("\n");
}

export const HELP = `<b>😤 Owned</b>: daily puzzle scoreboard
Paste the share text from any tracked game (several at once is fine) and I'll record it.

/today: today's scores and who still has to post
/leaderboard: overall wins, days won, leader per game
/week: the last 7 days
/h2h: head-to-head record for every game
/stats &lt;game&gt;: averages, bests, streaks (e.g. /stats wordle)
/streaks: playing streaks and win streaks
/best: best score ever in each game
/games: tracked games and how they're scored

Rules: only today's (or yesterday's) puzzle counts, your first post for a puzzle is final, and edits don't change it. The share text is checked against its own grid, so edited scores get rejected.`;

export { GAMES };

/** Players who've posted anything in the last two weeks count as active. */
const ACTIVE_DAYS = 14;

/**
 * Evening reminder: who still has games to post today. Null when everyone's done
 * (or nobody has played recently), so the bot stays quiet.
 */
export function nudge(entries: Entry[], today: string): string | null {
  const since = addDays(today, -ACTIVE_DAYS);
  const names = stats.names(entries.filter((e) => e.puzzleDate >= since));
  if (!names.size) return null;
  const done = new Set(entries.filter((e) => e.puzzleDate === today)
    .map((e) => `${e.userId}:${e.game}`));
  const lines: string[] = [];
  for (const [u, name] of names) {
    const todo = GAME_LIST.filter((g) => !done.has(`${u}:${g.key}`)).map((g) => g.name);
    if (!todo.length) continue;
    // A tg://user link mentions them, so Telegram notifies them.
    const who = `<a href="tg://user?id=${u}">${escape(name)}</a>`;
    lines.push(todo.length === GAME_LIST.length
      ? `${who}: nothing yet today`
      : `${who}: ${todo.join(", ")}`);
  }
  if (!lines.length) return null;
  return ["⏰ <b>Still to post today</b>", "", ...lines].join("\n");
}
