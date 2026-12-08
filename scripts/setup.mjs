// Points Telegram at your deployed Worker and registers the command menu.
// Usage: npm run setup -- https://owned.<your-subdomain>.workers.dev
// Reads TELEGRAM_BOT_TOKEN and WEBHOOK_SECRET from .dev.vars (or the environment).

import { readFileSync, existsSync } from "node:fs";

const vars = { ...process.env };
if (existsSync(".dev.vars")) {
  for (const line of readFileSync(".dev.vars", "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*"?([^"\n]*)"?\s*$/);
    if (m) vars[m[1]] ??= m[2];
  }
}

const workerUrl = process.argv[2]?.replace(/\/+$/, "");
const { TELEGRAM_BOT_TOKEN: token, WEBHOOK_SECRET: secret } = vars;
if (!workerUrl?.startsWith("https://")) {
  console.error("Usage: npm run setup -- https://owned.<your-subdomain>.workers.dev");
  process.exit(1);
}
if (!token || !secret) {
  console.error("Put TELEGRAM_BOT_TOKEN and WEBHOOK_SECRET in .dev.vars first (see README).");
  process.exit(1);
}

async function call(method, body) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!data.ok) throw new Error(`${method}: ${data.description}`);
  return data.result;
}

const me = await call("getMe", {});

// A brand-new workers.dev address can take a few minutes to reach Telegram's DNS.
for (let attempt = 1; ; attempt++) {
  try {
    await call("setWebhook", {
      url: `${workerUrl}/telegram`,
      secret_token: secret,
      allowed_updates: ["message", "edited_message"],
      drop_pending_updates: true,
    });
    break;
  } catch (e) {
    if (!/resolve host/i.test(e.message) || attempt === 10) throw e;
    console.log(`Telegram can't see ${workerUrl} yet (new address). Retrying in 30s (${attempt}/10)...`);
    await new Promise((r) => setTimeout(r, 30_000));
  }
}
await call("setMyCommands", {
  commands: [
    ["today", "Today's scores and who still has to post"],
    ["leaderboard", "Overall wins and leader per game"],
    ["week", "The last 7 days"],
    ["h2h", "Head-to-head record for every game"],
    ["stats", "Stats for one game, e.g. /stats wordle"],
    ["streaks", "Playing and win streaks"],
    ["best", "Best score ever in each game"],
    ["games", "Tracked games and how they're scored"],
    ["help", "How it works"],
  ].map(([command, description]) => ({ command, description })),
});
const info = await call("getWebhookInfo", {});
console.log(`✅ @${me.username} now sends updates to ${info.url}`);
if (me.can_read_all_group_messages === false) {
  console.log("⚠️  Group privacy is still ON: in @BotFather send /setprivacy, pick the bot, choose Disable.");
}
