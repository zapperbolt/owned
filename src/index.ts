/**
 * Cloudflare Worker entry point.
 *  - POST /telegram : Telegram webhook (checked against WEBHOOK_SECRET)
 *  - cron (hourly)  : 9pm nudge for missing results; weekly summary on Sunday 21:00
 */

import { handleUpdate, type Deps, type TgUpdate } from "./bot";
import { parseHours, runHourly } from "./cron";
import { localNow } from "./dates";
import { Store } from "./db";
import { objectSql, OwnedDb } from "./storage";

// The Durable Object class must be exported from the Worker's main module.
export { OwnedDb };

export interface Env {
  DB_OBJECT: DurableObjectNamespace<OwnedDb>;
  TELEGRAM_BOT_TOKEN: string;
  WEBHOOK_SECRET: string;
  TIMEZONE?: string;
  ALLOWED_CHAT_IDS?: string;
  WEEKLY_SUMMARY?: string;
  DAILY_NUDGE_HOURS?: string;
  TELEGRAM_API?: string; // override for local testing
}

function telegram(env: Env) {
  const base = `${env.TELEGRAM_API || "https://api.telegram.org"}/bot${env.TELEGRAM_BOT_TOKEN}`;
  return async (chatId: number, text: string, replyTo?: number) => {
    const res = await fetch(`${base}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "HTML",
        link_preview_options: { is_disabled: true },
        ...(replyTo ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {}),
      }),
    });
    if (!res.ok) console.error("sendMessage failed", res.status, await res.text());
  };
}

function allowedChats(env: Env): Set<number> {
  return new Set((env.ALLOWED_CHAT_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean)
    .map(Number));
}

const timeZone = (env: Env) => env.TIMEZONE || "UTC";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/telegram" && request.method === "POST") {
      if (!env.WEBHOOK_SECRET ||
          request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== env.WEBHOOK_SECRET) {
        return new Response("forbidden", { status: 403 });
      }
      const update = (await request.json()) as TgUpdate;
      const deps: Deps = {
        store: new Store(objectSql(env.DB_OBJECT)),
        reply: telegram(env),
        today: localNow(timeZone(env)).date,
        allowedChats: allowedChats(env),
      };
      try {
        await handleUpdate(update, deps);
      } catch (e) {
        // Answer 200 anyway, or Telegram keeps re-sending the same update.
        console.error("update failed", update.update_id, e);
      }
      return new Response("ok");
    }
    if (url.pathname === "/" && request.method === "GET") {
      return new Response("Owned is running. Talk to it on Telegram.");
    }
    return new Response("not found", { status: 404 });
  },

  async scheduled(_event: ScheduledController, env: Env): Promise<void> {
    await runHourly(localNow(timeZone(env)), new Store(objectSql(env.DB_OBJECT)), telegram(env), {
      nudgeHours: parseHours(env.DAILY_NUDGE_HOURS),
      weeklySummary: env.WEEKLY_SUMMARY !== "0",
      allowedChats: allowedChats(env),
    });
  },
} satisfies ExportedHandler<Env>;
