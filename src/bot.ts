/** Handles one Telegram update: records share texts and answers commands. */

import { short } from "./dates";
import { Duplicate, type Store } from "./db";
import { checkDate, findGame, GAME_LIST, parseMessage, ShareError } from "./games";
import * as report from "./report";
import { escape } from "./report";
import { matchups, type Entry } from "./stats";

/** The parts of a Telegram update we use. */
export interface TgMessage {
  message_id: number;
  date: number; // unix seconds
  text?: string;
  chat: { id: number };
  from?: { id: number; first_name?: string; username?: string; is_bot?: boolean };
}

export interface TgUpdate {
  update_id: number;
  message?: TgMessage;
  edited_message?: TgMessage;
}

export interface Reply {
  (chatId: number, text: string, replyTo?: number): Promise<void>;
}

export interface Deps {
  store: Store;
  reply: Reply;
  today: string; // YYYY-MM-DD in the configured timezone
  allowedChats: Set<number>; // empty = any chat
}

export async function handleUpdate(update: TgUpdate, deps: Deps): Promise<void> {
  const edited = update.edited_message;
  if (edited) {
    if (!allowed(edited, deps)) return;
    if (await deps.store.messageHasResults(edited.chat.id, edited.message_id)) {
      await deps.reply(edited.chat.id,
        "✏️ Edits don't change recorded results; the original stands.", edited.message_id);
    }
    return;
  }
  const msg = update.message;
  if (!msg?.text || !msg.from || msg.from.is_bot) return;
  if (msg.text.startsWith("/")) return handleCommand(msg, deps);
  if (!allowed(msg, deps)) return;
  const text = await recordShares(msg, deps);
  if (text) await deps.reply(msg.chat.id, text, msg.message_id);
}

function allowed(msg: TgMessage, deps: Deps): boolean {
  return deps.allowedChats.size === 0 || deps.allowedChats.has(msg.chat.id);
}

async function recordShares(msg: TgMessage, deps: Deps): Promise<string | null> {
  const outcomes = parseMessage(msg.text!);
  if (!outcomes.length) return null; // ordinary chat, stay quiet
  const user = msg.from!;
  const name = user.first_name || user.username || String(user.id);
  const chatId = msg.chat.id;
  const postedAt = new Date(msg.date * 1000).toISOString();
  const lines: string[] = [];
  let all: Entry[] | null = null;
  for (const o of outcomes) {
    const g = o.game.name;
    if (o.error || !o.result) {
      lines.push(`⚠️ ${g} not counted: ${escape(o.error ?? "unreadable")}`);
      continue;
    }
    const r = o.result;
    let rec: Entry;
    try {
      checkDate(r, deps.today);
      rec = await deps.store.add(chatId, user.id, name, r, msg.text!, msg.message_id, postedAt);
    } catch (e) {
      if (e instanceof ShareError) {
        lines.push(`⚠️ ${g} not counted: ${escape(e.message)}`);
        continue;
      }
      if (e instanceof Duplicate) {
        const when = r.puzzleDate === deps.today ? "today's puzzle"
          : `the ${short(r.puzzleDate)} puzzle, not today's`;
        lines.push(`🔒 ${g} #${escape(r.puzzleId)} is ${when}: you already posted ` +
          `${escape(e.existing.display)} for it; your first result stands`);
        continue;
      }
      throw e;
    }
    let line = `✅ ${g}: ${escape(rec.display)}`;
    if (rec.afterOpponent) {
      all ??= await deps.store.entries(chatId);
      const m = matchups(all.filter((e) => e.game === r.game && e.puzzleId === r.puzzleId))[0];
      if (m && m.entries.size >= 2) {
        const vs = [...m.entries.values()]
          .map((e) => `${escape(e.userName)} ${escape(e.display)}`).join(" vs ");
        const result = m.tie ? "tie"
          : [...m.winners].map((u) => escape(m.entries.get(u)!.userName)).join(" & ") + " wins";
        line += `\n   ⚔️ ${vs} → <b>${result}</b>`;
        line += "\n   👀 posted after seeing the other result";
      }
    }
    lines.push(line);
  }
  return lines.join("\n");
}

async function handleCommand(msg: TgMessage, deps: Deps): Promise<void> {
  const [head, ...args] = msg.text!.trim().split(/\s+/);
  const command = head.slice(1).split("@")[0].toLowerCase();
  const chatId = msg.chat.id;
  if (command === "chatid") {
    // works everywhere, so you can find the id to put in ALLOWED_CHAT_IDS
    return deps.reply(chatId, `This chat's id: <code>${chatId}</code>`);
  }
  if (!allowed(msg, deps)) return;
  const entries = () => deps.store.entries(chatId);
  let text: string;
  switch (command) {
    case "start":
    case "help": text = report.HELP; break;
    case "leaderboard":
    case "lb": text = report.leaderboard(await entries()); break;
    case "today": text = report.todayBoard(await entries(), deps.today); break;
    case "week": text = report.week(await entries(), deps.today); break;
    case "h2h": text = report.h2h(await entries()); break;
    case "streaks": text = report.streaks(await entries(), deps.today); break;
    case "best": text = report.bests(await entries()); break;
    case "games": text = report.gamesList(); break;
    case "stats": {
      const game = args.length ? findGame(args.join(" ")) : null;
      text = game
        ? report.gameReport(await entries(), game)
        : `Which game? e.g. /stats wordle\nGames: ${GAME_LIST.map((g) => g.key).join(", ")}`;
      break;
    }
    default: return; // not ours (other bots' commands in a group)
  }
  await deps.reply(chatId, text);
}
