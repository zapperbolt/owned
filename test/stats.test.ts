import { beforeEach, describe, expect, it } from "vitest";
import { addDays, localNow } from "../src/dates";
import { Duplicate, type Store } from "../src/db";
import { GAME_LIST } from "../src/games";
import * as report from "../src/report";
import * as stats from "../src/stats";
import { memoryStore, parsed, wordle } from "./helpers";
import * as s from "./samples";

const TODAY = "2026-12-08";
const CHAT = 1, ME = 10, YOU = 20;
const at = (min: number) => new Date(Date.UTC(2026, 11, 8, 12, min)).toISOString();

let store: Store;
beforeEach(() => { store = memoryStore(); });

describe("store", () => {
  it("first post is final", async () => {
    await store.add(CHAT, ME, "Me", wordle(1998, 4), "x", 1, at(0));
    const err = await store.add(CHAT, ME, "Me", wordle(1998, 2), "x", 2, at(1)).catch((e) => e);
    expect(err).toBeInstanceOf(Duplicate);
    expect(err.existing.display).toBe("4/6");
    expect(await store.entries(CHAT)).toHaveLength(1);
  });

  it("flags posting after the opponent", async () => {
    expect((await store.add(CHAT, ME, "Me", wordle(1998, 4), "x", 1)).afterOpponent).toBe(false);
    expect((await store.add(CHAT, YOU, "You", wordle(1998, 3), "x", 2)).afterOpponent).toBe(true);
  });

  it("keeps chats separate", async () => {
    await store.add(CHAT, ME, "Me", wordle(1998, 4), "x", 1);
    await store.add(2, ME, "Me", wordle(1998, 4), "x", 1);
    expect(await store.entries(CHAT)).toHaveLength(1);
    expect(await store.messageHasResults(CHAT, 1)).toBe(true);
    expect(await store.messageHasResults(CHAT, 99)).toBe(false);
  });
});

describe("stats", () => {
  it("respects each game's direction", async () => {
    await store.add(CHAT, ME, "Me", wordle(1998, 4), "x", 1, at(0));
    await store.add(CHAT, YOU, "You", wordle(1998, 3), "x", 2, at(1));
    await store.add(CHAT, ME, "Me", parsed(s.KRILLION), "x", 3, at(2));
    await store.add(CHAT, YOU, "You", parsed(s.KRILLION.replace("600", "500")), "x", 4, at(3));
    await store.add(CHAT, ME, "Me", parsed(s.GLOBLE), "x", 5, at(4));
    await store.add(CHAT, YOU, "You", parsed(s.GLOBLE), "x", 6, at(5));
    const ms = new Map(stats.matchups(await store.entries(CHAT)).map((m) => [m.game, m]));
    expect([...ms.get("wordle")!.winners]).toEqual([YOU]); // fewer guesses wins
    expect([...ms.get("krillion")!.winners]).toEqual([ME]); // more points wins
    expect(ms.get("globle")!.tie).toBe(true);
    expect(stats.tally([...ms.values()]).get(ME)).toEqual({ wins: 1, losses: 1, ties: 1 });
  });

  it("with nobody else in the chat, a solo result counts for nobody", async () => {
    await store.add(CHAT, ME, "Me", wordle(1998, 4), "x", 1);
    expect(stats.tally(stats.matchups(await store.entries(CHAT))).size).toBe(0);
  });

  it("whoever posted wins until the other posts, then it's a real head-to-head", async () => {
    await store.add(CHAT, ME, "Me", wordle(1997, 4), "x", 1, at(0));
    await store.add(CHAT, YOU, "You", wordle(1997, 4), "x", 2, at(1));
    await store.add(CHAT, ME, "Me", wordle(1998, 5), "x", 3, at(2));
    let es = await store.entries(CHAT);
    let m = stats.matchups(es).find((x) => x.puzzleId === "1998")!;
    expect([[...m.winners], [...m.missing]]).toEqual([[ME], [YOU]]);
    expect(stats.tally(stats.matchups(es)).get(YOU)).toEqual({ wins: 0, losses: 1, ties: 1 });
    expect(report.todayBoard(es, TODAY)).toContain("You yet to post");
    await store.add(CHAT, YOU, "You", wordle(1998, 3), "x", 4, at(3));
    es = await store.entries(CHAT);
    m = stats.matchups(es).find((x) => x.puzzleId === "1998")!;
    expect([[...m.winners], [...m.missing]]).toEqual([[YOU], []]);
    expect(report.todayBoard(es, TODAY)).not.toContain("yet to post");
  });

  it("puzzles from before a player joined don't count against them", async () => {
    await store.add(CHAT, ME, "Me", wordle(1990, 4), "x", 1, at(0));
    await store.add(CHAT, YOU, "You", wordle(1998, 4), "x", 2, at(1));
    const t = stats.tally(stats.matchups(await store.entries(CHAT)));
    expect(t.get(YOU)).toEqual({ wins: 1, losses: 0, ties: 0 }); // I skipped 1998
    expect(t.get(ME)).toEqual({ wins: 0, losses: 1, ties: 0 }); // 1990 was before you started
  });

  it("day wins and streaks", async () => {
    const days: [number, number][] = [[3, 4], [2, 5], [5, 4]]; // I win, I win, you win
    for (const [i, [mine, yours]] of days.entries()) {
      await store.add(CHAT, ME, "Me", wordle(1996 + i, mine), "x", 1, at(i * 10));
      await store.add(CHAT, YOU, "You", wordle(1996 + i, yours), "x", 2, at(i * 10 + 1));
    }
    const es = await store.entries(CHAT);
    const ms = stats.matchups(es);
    const { won, tied } = stats.dayWins(ms);
    expect([won.get(ME), won.get(YOU), tied]).toEqual([2, 1, 0]);
    expect(stats.winStreaks(ms, "wordle")).toEqual(new Map([[ME, [0, 2]], [YOU, [1, 1]]]));
    expect(stats.playStreaks(es, TODAY).get(ME)).toEqual([3, 3]);
    // tomorrow, before anyone has played, the streak is still alive
    expect(stats.playStreaks(es, addDays(TODAY, 1)).get(ME)).toEqual([3, 3]);
    expect(stats.playStreaks(es, addDays(TODAY, 2)).get(ME)).toEqual([0, 3]);
  });

  it("every report renders", async () => {
    for (const [i, text] of s.ALL.entries()) {
      await store.add(CHAT, ME, "Me <3", parsed(text), text, i, at(i));
    }
    await store.add(CHAT, YOU, "You", wordle(1998, 3), "x", 50, at(20));
    const es = await store.entries(CHAT);
    const lb = report.leaderboard(es);
    expect(lb).toContain("You <b>1</b>W");
    expect(lb).toContain("Me &lt;3");
    const today = report.todayBoard(es, TODAY);
    expect(today).toContain("3/6 👑");
    expect(today).toContain("Still to post");
    for (const g of GAME_LIST) report.gameReport(es, g);
    report.h2h(es);
    report.streaks(es, TODAY);
    report.bests(es);
    expect(report.week(es, TODAY)).toContain("This week");
    expect(report.leaderboard([])).toBe(report.NO_DATA);
  });
});

it("works out the local date and weekday", () => {
  const t = new Date(Date.UTC(2026, 11, 13, 20, 30)); // Sun 13 Dec 20:30 UTC
  expect(localNow("UTC", t)).toEqual({ date: "2026-12-13", weekday: "Sun", hour: 20 });
  expect(localNow("Asia/Kolkata", t)).toEqual({ date: "2026-12-14", weekday: "Mon", hour: 2 });
});
