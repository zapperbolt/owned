/**
 * Parsers for each game's share text, with consistency checks.
 *
 * Each parser turns one game's share text into a ParsedResult, or throws
 * ShareError when the text is recognised but doesn't add up (e.g. the score
 * was edited but the emoji grid wasn't).
 */

import { addDays } from "./dates";

export class ShareError extends Error {}

export interface ParsedResult {
  game: string;
  puzzleId: string;
  puzzleDate: string; // YYYY-MM-DD
  score: number;
  solved: boolean;
  display: string;
  details?: Record<string, unknown>;
}

export interface Game {
  key: string;
  name: string;
  lowerIsBetter: boolean;
  header: RegExp; // must have the g flag
  parse: (text: string) => ParsedResult;
  scoring: string; // one-line description for /games
}

// ---------------------------------------------------------------- helpers

/** Strip emoji variation selectors and spaces. */
const clean = (line: string) => line.replace(/️/g, "").replace(/ /g, "").trim();

/** Lines that start with `width` grid squares (and nothing else unless trailingOk). */
function gridRows(text: string, alphabet: string, width: number, trailingOk = false): string[] {
  const allowed = new Set(Array.from(alphabet));
  const rows: string[] = [];
  for (const line of text.split("\n")) {
    const chars = Array.from(clean(line));
    if (chars.length < width || !chars.slice(0, width).every((c) => allowed.has(c))) continue;
    if (chars.length > width && !trailingOk) continue;
    rows.push(chars.slice(0, width).join(""));
  }
  return rows;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const FULL_MONTHS = ["january", "february", "march", "april", "may", "june", "july",
  "august", "september", "october", "november", "december"];

function monthDate(day: string, month: string, year: string): string {
  const m = month.replace(/\.$/, "").toLowerCase();
  let idx = FULL_MONTHS.indexOf(m);
  if (idx < 0) idx = MONTHS.indexOf(m === "sept" ? "sep" : m);
  const d = Number(day);
  if (idx >= 0 && d >= 1 && d <= 31) {
    const iso = new Date(Date.UTC(Number(year), idx, d)).toISOString().slice(0, 10);
    if (Number(iso.slice(8, 10)) === d) return iso;
  }
  throw new ShareError(`couldn't read the date '${day} ${month} ${year}'`);
}

/**
 * Puzzle number -> date calibration for games that only show a number.
 * Wordle's is the well-known epoch; the others are calibrated from shares
 * posted on 2026-12-08. If a game skips or repeats a day, fix it here.
 */
export const REF: Record<string, [number, string]> = {
  wordle: [1998, "2026-12-08"],
  worldle: [1782, "2026-12-08"],
  fermi: [135, "2026-12-08"],
  krillion: [146, "2026-12-08"],
  perceptle: [144, "2026-12-08"],
  poople: [481, "2026-12-08"],
};

function fromNumber(game: string, n: number): string {
  const [refN, refDate] = REF[game];
  return addDays(refDate, n - refN);
}

// ---------------------------------------------------------------- Wordle

const WORDLE = /Wordle\s+(\d[\d,.   ]*?)\s+([1-6X])\/6(\*?)/u;
const WORDLE_SQUARES = "🟩🟨⬛⬜🟧🟦"; // normal, dark, light and high-contrast modes
const WORDLE_HIT = new Set(["🟩", "🟧"]);
const allHit = (row: string) => Array.from(row).every((c) => WORDLE_HIT.has(c));

function parseWordle(text: string): ParsedResult {
  const m = WORDLE.exec(text);
  if (!m) throw new ShareError("couldn't find 'Wordle <number> <n>/6'");
  const number = Number(m[1].replace(/\D/g, ""));
  const solved = m[2] !== "X";
  const guesses = solved ? Number(m[2]) : 7;
  const rows = gridRows(text.slice(m.index + m[0].length), WORDLE_SQUARES, 5);
  if (!rows.length) throw new ShareError("the share text needs its emoji grid");
  const expected = solved ? guesses : 6;
  if (rows.length !== expected) {
    throw new ShareError(`says ${m[2]}/6 but the grid has ${rows.length} rows`);
  }
  if (solved && !allHit(rows[rows.length - 1])) {
    throw new ShareError("says solved but the last row isn't all green");
  }
  const checked = solved ? rows.slice(0, -1) : rows;
  if (checked.some(allHit)) throw new ShareError("the grid has a solved row where it shouldn't");
  const hard = m[3] === "*";
  return {
    game: "wordle",
    puzzleId: String(number),
    puzzleDate: fromNumber("wordle", number),
    score: guesses,
    solved,
    display: `${m[2]}/6${hard ? "*" : ""}`,
    details: { hardMode: hard },
  };
}

// ---------------------------------------------------------------- Worldle

const WORLDLE = /#?Worldle\s+#(\d+)\s*(?:\((\d{1,2})\.(\d{1,2})\.(\d{4})\))?\s*([1-6X])\/6/u;

function parseWorldle(text: string): ParsedResult {
  const m = WORLDLE.exec(text);
  if (!m) throw new ShareError("couldn't find '#Worldle #<number> ... <n>/6'");
  const number = Number(m[1]);
  const date = m[4]
    ? `${m[4]}-${m[3].padStart(2, "0")}-${m[2].padStart(2, "0")}`
    : fromNumber("worldle", number);
  const solved = m[5] !== "X";
  const guesses = solved ? Number(m[5]) : 7;
  const rows = gridRows(text.slice(m.index + m[0].length), "🟩🟨⬜⬛", 5, true);
  if (!rows.length) throw new ShareError("the share text needs its emoji grid");
  const expected = solved ? guesses : 6;
  if (rows.length !== expected) {
    throw new ShareError(`says ${m[5]}/6 but the grid has ${rows.length} rows`);
  }
  if (solved && rows[rows.length - 1] !== "🟩".repeat(5)) {
    throw new ShareError("says solved but the last row isn't all green");
  }
  return {
    game: "worldle",
    puzzleId: String(number),
    puzzleDate: date,
    score: guesses,
    solved,
    display: `${m[5]}/6`,
  };
}

// ---------------------------------------------------------------- Globle

const GLOBLE = /🌎\s*([A-Za-z]{3,9}\.?)\s+(\d{1,2}),?\s+(\d{4})\s*🌍/gu;
const GLOBLE_SQUARES = new Set(Array.from("🟥🟧🟨🟩⬜🟫🟦"));

function parseGloble(text: string): ParsedResult {
  const m = new RegExp(GLOBLE.source, "u").exec(text);
  if (!m) throw new ShareError("couldn't find the '🌎 <date> 🌍' line");
  const date = monthDate(m[2], m[1], m[3]);
  const body = text.slice(m.index + m[0].length);
  const s = /=\s*(\d+)/.exec(body);
  if (!s) throw new ShareError("couldn't find '= <guesses>'");
  const guesses = Number(s[1]);
  const squares = Array.from(body.slice(0, s.index)).filter((c) => GLOBLE_SQUARES.has(c));
  // Long games may get shortened in the share, so fewer squares is allowed;
  // more squares than the claimed score is not.
  if (squares.length > guesses) {
    throw new ShareError(`says ${guesses} guesses but the grid shows ${squares.length}`);
  }
  if (squares.length && squares[squares.length - 1] !== "🟩") {
    throw new ShareError("the grid doesn't end on 🟩 (not solved)");
  }
  return {
    game: "globle",
    puzzleId: date,
    puzzleDate: date,
    score: guesses,
    solved: true,
    display: `${guesses} guesses`,
  };
}

// ---------------------------------------------------------------- Minute Cryptic

const MC = /Minute Cryptic\s*[-–—]\s*(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+\.?),?\s+(\d{4})/u;

function parseMinuteCryptic(text: string): ParsedResult {
  const m = MC.exec(text);
  if (!m) throw new ShareError("couldn't find 'Minute Cryptic - <date>'");
  const date = monthDate(m[1], m[2], m[3]);
  const body = text.slice(m.index + m[0].length);
  const h = /(\d+)\s+hints?\b/i.exec(body);
  let hints: number;
  if (h) hints = Number(h[1]);
  else if (/\bno hints?\b/i.test(body)) hints = 0;
  else throw new ShareError("couldn't find how many hints were used");
  let par: number | null = null;
  const p = /(\d+)\s+(over|under)\s+(?:the\s+)?community par/i.exec(body);
  if (p) par = Number(p[1]) * (p[2].toLowerCase() === "over" ? 1 : -1);
  else if (/\b(?:at|on|equal to)\s+(?:the\s+)?community par/i.test(body)) par = 0;
  let display = `${hints} hint${hints === 1 ? "" : "s"}`;
  if (par !== null) display += par ? ` (${par > 0 ? "+" : ""}${par} vs par)` : " (par)";
  return {
    game: "minute_cryptic",
    puzzleId: date,
    puzzleDate: date,
    score: hints,
    solved: true,
    display,
    details: { vsPar: par },
  };
}

// ---------------------------------------------------------------- Fermi

const FERMI = /Fermi\s*·\s*No\.\s*(\d+)/gu;
const FERMI_ROUND = /^\s*(\d{1,2})\s+\S+\s+(\d+(?:\.\d+)?)×\s*$/gmu;
const FERMI_SCORE = /(\d+(?:\.\d+)?)×\s*score/u;

function parseFermi(text: string): ParsedResult {
  const m = new RegExp(FERMI.source, "u").exec(text);
  if (!m) throw new ShareError("couldn't find 'Fermi · No. <number>'");
  const number = Number(m[1]);
  const body = text.slice(m.index + m[0].length);
  const s = FERMI_SCORE.exec(body);
  if (!s) throw new ShareError("couldn't find the '<n>× score' line");
  const score = Number(s[1]);
  if (score < 1) throw new ShareError("a Fermi score can't be below 1.00×");
  const rounds = [...body.slice(0, s.index).matchAll(FERMI_ROUND)].map(
    (r) => [Number(r[1]), Number(r[2])] as const,
  );
  // The overall score is the geometric mean of the per-question factors.
  // Only check when every round was readable.
  if (rounds.length && rounds.length === Math.max(...rounds.map(([i]) => i))) {
    const g = Math.exp(rounds.reduce((a, [, x]) => a + Math.log(x), 0) / rounds.length);
    if (Math.abs(g - score) / score > 0.03) {
      throw new ShareError(
        `the rounds work out to ${g.toFixed(2)}× but the score says ${score.toFixed(2)}×`,
      );
    }
  }
  const top = /top\s+(\d+)%/.exec(body);
  return {
    game: "fermi",
    puzzleId: String(number),
    puzzleDate: fromNumber("fermi", number),
    score,
    solved: true,
    display: `${score.toFixed(2)}×`,
    details: { topPercent: top ? Number(top[1]) : null },
  };
}

// ---------------------------------------------------------------- Krillion

const KRILLION = /Krillion\s+#(\d+)[^\n]*\n\s*([\d,]+)\s*$/mu;
const KRILLION_MAX = 700; // 7 prompts, up to 100 points each

function parseKrillion(text: string): ParsedResult {
  const m = KRILLION.exec(text);
  if (!m) throw new ShareError("couldn't find 'Krillion #<number>' followed by the score");
  const number = Number(m[1]);
  const points = Number(m[2].replace(/,/g, ""));
  if (points > KRILLION_MAX) throw new ShareError(`${points} is more than the ${KRILLION_MAX} maximum`);
  if (points % 5) throw new ShareError("Krillion points always come in fives");
  // One emoji per prompt; there are always 7.
  for (const line of text.slice(m.index + m[0].length).split("\n")) {
    const s = clean(line);
    if (s && !/[\p{L}\p{N}]/u.test(s)) {
      const n = Array.from(s).length;
      if (n !== 7) throw new ShareError(`expected 7 answer emojis, found ${n}`);
      break;
    }
  }
  return {
    game: "krillion",
    puzzleId: String(number),
    puzzleDate: fromNumber("krillion", number),
    score: points,
    solved: true,
    display: `${points} pts`,
  };
}

// ---------------------------------------------------------------- Perceptle

const PERCEPTLE = /Perceptle\s+#(\d+)\s*[-–]\s*([A-F][+-]?)\s*\((\d+)\)/u;
const PERCEPTLE_SUBS = /^\s*(?:[^\w\s]+\s*\d+\s*){3,}$/mu;
const PERCEPTLE_LINK = /perceptle\.io\/c\/([A-Za-z0-9_-]+)/;

function perceptlePayload(text: string): Record<string, unknown> | null {
  const m = PERCEPTLE_LINK.exec(text);
  if (!m) return null;
  try {
    const b64 = m[1].replace(/-/g, "+").replace(/_/g, "/");
    const data = JSON.parse(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4)));
    return data && typeof data === "object" && !Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

function parsePerceptle(text: string): ParsedResult {
  const m = PERCEPTLE.exec(text);
  if (!m) throw new ShareError("couldn't find 'Perceptle #<number> - <grade> (<score>)'");
  const number = Number(m[1]);
  const grade = m[2];
  const score = Number(m[3]);
  if (score > 100) throw new ShareError("score can't be over 100");
  const subsLine = PERCEPTLE_SUBS.exec(text.slice(m.index + m[0].length));
  const subs = subsLine ? (subsLine[0].match(/\d+/g) ?? []).map(Number) : [];
  if (subs.length) {
    const avg = subs.reduce((a, b) => a + b, 0) / subs.length;
    if (Math.abs(avg - score) > 1) {
      throw new ShareError(`the 5 sub-scores average ${Math.round(avg)}, not ${score}`);
    }
  }
  let date = fromNumber("perceptle", number);
  // The duel link carries the real result; it must agree with the text.
  const payload = perceptlePayload(text);
  if (payload) {
    if ("s" in payload && payload.s !== score) {
      throw new ShareError("the score doesn't match the one in the share link");
    }
    if (subs.length && "sc" in payload && JSON.stringify(payload.sc) !== JSON.stringify(subs)) {
      throw new ShareError("the sub-scores don't match the share link");
    }
    if ("p" in payload && payload.p !== number) {
      throw new ShareError("the puzzle number doesn't match the share link");
    }
    if (typeof payload.sd === "string" && !payload.sd.startsWith("daily")) {
      throw new ShareError("that's not the daily puzzle");
    }
    if (typeof payload.dt === "string" && /^\d{4}-\d{2}-\d{2}$/.test(payload.dt)) {
      date = payload.dt;
    }
  }
  return {
    game: "perceptle",
    puzzleId: String(number),
    puzzleDate: date,
    score,
    solved: true,
    display: `${score} (${grade})`,
    details: { grade, subs },
  };
}

// ---------------------------------------------------------------- Poople

const POOPLE = /Poople\s+#(\d+)\s+(\d+|X)\/(\d+)/u;

function parsePoople(text: string): ParsedResult {
  const m = POOPLE.exec(text);
  if (!m) throw new ShareError("couldn't find 'Poople #<number> <steps>/<par>'");
  const number = Number(m[1]);
  const par = Number(m[3]);
  const solved = m[2] !== "X";
  const rows = gridRows(text.slice(m.index + m[0].length), "⬜🟫⬛🟩🟨", 4);
  let score: number;
  if (solved) {
    const steps = Number(m[2]);
    // One row for the starting word, then one per step.
    if (rows.length && rows.length !== steps + 1) {
      throw new ShareError(`says ${steps} steps but the ladder has ${rows.length - 1}`);
    }
    if (rows.length && rows[rows.length - 1] !== "🟫".repeat(4)) {
      throw new ShareError("says solved but the last row isn't POOP");
    }
    score = steps;
  } else {
    score = Math.max(par * 2, rows.length) + 1; // a fail ranks below any finish
  }
  return {
    game: "poople",
    puzzleId: String(number),
    puzzleDate: fromNumber("poople", number),
    score,
    solved,
    display: `${m[2]}/${par}`,
    details: { par },
  };
}

// ---------------------------------------------------------------- registry

const LIST: Game[] = [
  { key: "wordle", name: "Wordle", lowerIsBetter: true, header: /Wordle\s+\d/gu,
    parse: parseWordle, scoring: "guesses (X = 7), fewer is better" },
  { key: "worldle", name: "Worldle", lowerIsBetter: true, header: /#?Worldle\s+#\d/gu,
    parse: parseWorldle, scoring: "guesses (X = 7), fewer is better" },
  { key: "globle", name: "Globle", lowerIsBetter: true, header: GLOBLE,
    parse: parseGloble, scoring: "guesses, fewer is better" },
  { key: "minute_cryptic", name: "Minute Cryptic", lowerIsBetter: true,
    header: /Minute Cryptic\s*[-–—]/gu, parse: parseMinuteCryptic,
    scoring: "hints used, fewer is better" },
  { key: "fermi", name: "Fermi", lowerIsBetter: true, header: FERMI,
    parse: parseFermi, scoring: "how far off (×), closer to 1.00× is better" },
  { key: "krillion", name: "Krillion", lowerIsBetter: false, header: /Krillion\s+#\d/gu,
    parse: parseKrillion, scoring: "points out of 700, more is better" },
  { key: "perceptle", name: "Perceptle", lowerIsBetter: false, header: /Perceptle\s+#\d/gu,
    parse: parsePerceptle, scoring: "score out of 100, more is better" },
  { key: "poople", name: "Poople", lowerIsBetter: true, header: /Poople\s+#\d/gu,
    parse: parsePoople, scoring: "ladder steps, fewer is better" },
];

export const GAMES: Record<string, Game> = Object.fromEntries(LIST.map((g) => [g.key, g]));
export const GAME_LIST = LIST;

export function findGame(query: string): Game | null {
  const q = query.toLowerCase().replace(/[\s_-]/g, "");
  if (!q) return null;
  for (const g of LIST) {
    if (q === g.key.replace(/_/g, "") || q === g.name.toLowerCase().replace(/ /g, "")) return g;
  }
  const matches = LIST.filter((g) => g.key.replace(/_/g, "").startsWith(q));
  return matches.length === 1 ? matches[0] : null;
}

export interface Outcome {
  game: Game;
  result?: ParsedResult;
  error?: string;
}

/** Find every share in a message (people often paste several at once). */
export function parseMessage(text: string): Outcome[] {
  const starts: [number, Game][] = [];
  for (const g of LIST) {
    for (const m of text.matchAll(g.header)) starts.push([m.index!, g]);
  }
  starts.sort((a, b) => a[0] - b[0]);
  return starts.map(([pos, game], i) => {
    const end = i + 1 < starts.length ? starts[i + 1][0] : text.length;
    try {
      return { game, result: game.parse(text.slice(pos, end)) };
    } catch (e) {
      if (e instanceof ShareError) return { game, error: e.message };
      throw e;
    }
  });
}

/** Only today's puzzle counts (yesterday's too, for late-night posts). */
export function checkDate(result: ParsedResult, today: string): void {
  if (result.puzzleDate > addDays(today, 1)) {
    throw new ShareError(`that puzzle is dated ${result.puzzleDate}, which is in the future`);
  }
  if (result.puzzleDate < addDays(today, -1)) {
    throw new ShareError(
      `that's the puzzle from ${result.puzzleDate}; only today's (or yesterday's) puzzle counts`,
    );
  }
}
