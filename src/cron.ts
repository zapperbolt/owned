/** What the hourly cron does: the 9pm nudge every day, and the weekly summary on Sundays. */

import type { Store } from "./db";
import * as report from "./report";

export interface CronConfig {
  nudgeHour: number | null; // local hour for the daily nudge; null = off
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
  const nudge = cfg.nudgeHour !== null && now.hour === cfg.nudgeHour;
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

/** "21" -> 21; "" / "off" / anything else -> null (off). */
export function parseHour(value: string | undefined): number | null {
  if (value === undefined) return 21;
  const n = Number(value);
  return value.trim() !== "" && Number.isInteger(n) && n >= 0 && n <= 23 ? n : null;
}
