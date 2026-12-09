import { beforeEach, describe, expect, it } from "vitest";
import { parseHours, runHourly, type CronConfig } from "../src/cron";
import type { Store } from "../src/db";
import * as report from "../src/report";
import { memoryStore, parsed, wordle } from "./helpers";
import * as s from "./samples";

const TODAY = "2026-12-08"; // a Tuesday
const CHAT = 1, ME = 10, YOU = 20;
const at = (min: number) => new Date(Date.UTC(2026, 11, 8, 12, min)).toISOString();

let store: Store;
let sent: { chatId: number; text: string }[];
const send = async (chatId: number, text: string) => { sent.push({ chatId, text }); };
const cfg: CronConfig = { nudgeHours: [13, 17, 21], weeklySummary: true, allowedChats: new Set() };

beforeEach(() => { store = memoryStore(); sent = []; });

describe("nudge message", () => {
  it("lists only the games each person still owes, and mentions them", async () => {
    for (const [i, text] of s.ALL.entries()) {
      if (i < 6) await store.add(CHAT, ME, "Nitish", parsed(text), text, i, at(i));
    }
    await store.add(CHAT, YOU, "Friend", wordle(1997, 3), "x", 50, at(9)); // yesterday only
    const text = report.nudge(await store.entries(CHAT), TODAY)!;
    expect(text).toContain('<a href="tg://user?id=10">Nitish</a>: Perceptle, Poople');
    expect(text).toContain('<a href="tg://user?id=20">Friend</a>: nothing yet today');
  });

  it("stays quiet when everyone has posted everything", async () => {
    for (const [i, text] of s.ALL.entries()) {
      await store.add(CHAT, ME, "Nitish", parsed(text), text, i, at(i));
    }
    expect(report.nudge(await store.entries(CHAT), TODAY)).toBeNull();
  });

  it("forgets people who haven't played for two weeks", async () => {
    await store.add(CHAT, ME, "Nitish", wordle(1998, 3), "x", 1, at(0));
    await store.add(CHAT, YOU, "Friend", wordle(1980, 3), "x", 2, at(1)); // 18 days ago
    expect(report.nudge(await store.entries(CHAT), TODAY)).not.toContain("Friend");
  });

  it("escapes names", async () => {
    await store.add(CHAT, ME, "<b>x</b>", wordle(1998, 3), "x", 1, at(0));
    expect(report.nudge(await store.entries(CHAT), TODAY)).toContain("&lt;b&gt;x&lt;/b&gt;");
  });
});

describe("hourly cron", () => {
  beforeEach(async () => { await store.add(CHAT, ME, "Nitish", wordle(1998, 3), "x", 1, at(0)); });

  it("nudges at 9pm", async () => {
    await runHourly({ date: TODAY, weekday: "Tue", hour: 21 }, store, send, cfg);
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain("Still to post today");
  });

  it("does nothing at other hours", async () => {
    for (const hour of [0, 9, 20, 22, 23]) {
      await runHourly({ date: TODAY, weekday: "Tue", hour }, store, send, cfg);
    }
    expect(sent).toEqual([]);
  });

  it("on Sunday at 9pm sends the nudge and then the weekly summary", async () => {
    await runHourly({ date: "2026-12-13", weekday: "Sun", hour: 21 }, store, send, cfg);
    expect(sent.map((m) => m.text.split("\n")[0])).toEqual([
      "⏰ <b>Still to post today</b>", expect.stringContaining("This week")]);
  });

  it("respects turning things off and the allowed chats", async () => {
    const sunday = { date: "2026-12-13", weekday: "Sun", hour: 21 };
    await runHourly(sunday, store, send, { ...cfg, nudgeHours: [], weeklySummary: false });
    await runHourly(sunday, store, send, { ...cfg, allowedChats: new Set([999]) });
    expect(sent).toEqual([]);
  });

  it("nudges at 1pm, 5pm and 9pm", async () => {
    for (let hour = 0; hour < 24; hour++) {
      await runHourly({ date: TODAY, weekday: "Tue", hour }, store, send, cfg);
    }
    expect(sent.filter((m) => m.text.startsWith("⏰"))).toHaveLength(3);
  });

  it("reads the nudge hours setting", () => {
    expect(parseHours("13,17,21")).toEqual([13, 17, 21]);
    expect(parseHours(undefined)).toEqual([13, 17, 21]);
    expect(parseHours("21, 9")).toEqual([9, 21]);
    expect(parseHours("7")).toEqual([7]);
    expect(parseHours("off")).toEqual([]);
    expect(parseHours("")).toEqual([]);
    expect(parseHours("25,21")).toEqual([21]);
  });
});
