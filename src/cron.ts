/** What the hourly cron does: the nudges every day (1pm, 5pm, 9pm), and the weekly summary on Sundays. */

import type { Store } from "./db";
import * as report from "./report";

export interface CronConfig {
  nudgeHours: number[]; // local hours for the daily nudges; empty = off
  weeklySummary: boolean;
  allowedChats: Set<number>;
}

export const SUMMARY_HOUR = 21; // Sunday, local time

export async function runHourly(
  now: { date: string; weekday: string; hour: number },
  store: Store,
  send: (chatId: number, text: string) => Promise<void>,
  cfg: CronConfig,
): Promise<void> {
  const nudge = cfg.nudgeHours.includes(now.hour);
  const summary = cfg.weeklySummary && now.weekday === "Sun" && now.hour === SUMMARY_HOUR;
  if (!nudge && !summary) return;
  for (const chatId of await store.chatIds()) {
    if (cfg.allowedChats.size && !cfg.allowedChats.has(chatId)) continue;
    const entries = await store.entries(chatId);
    if (nudge) {
      const text = report.nudge(entries, now.date);
      if (text) await send(chatId, text);
    }
    if (summary) await send(chatId, report.week(entries, now.date));
  }
}

export const DEFAULT_NUDGE_HOURS = [13, 17, 21];

/** "13,17,21" -> [13, 17, 21]; "" / "off" -> [] (off). Hours that aren't 0-23 are dropped. */
export function parseHours(value: string | undefined): number[] {
  if (value === undefined) return DEFAULT_NUDGE_HOURS;
  const hours = value.split(/[\s,]+/).filter(Boolean).map(Number)
    .filter((n) => Number.isInteger(n) && n >= 0 && n <= 23);
  return [...new Set(hours)].sort((a, b) => a - b);
}
