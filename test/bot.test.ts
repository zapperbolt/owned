import { beforeEach, expect, it } from "vitest";
import { handleUpdate, type Deps, type TgUpdate } from "../src/bot";
import { memoryStore } from "./helpers";
import * as s from "./samples";

let sent: { chatId: number; text: string; replyTo?: number }[];
let deps: Deps;
let nextId = 0;

beforeEach(() => {
  sent = [];
  deps = {
    store: memoryStore(),
    reply: async (chatId, text, replyTo) => { sent.push({ chatId, text, replyTo }); },
    today: "2026-12-08",
    allowedChats: new Set(),
  };
});

function msg(userId: number, name: string, text: string, chatId = 1): TgUpdate {
  nextId++;
  return { update_id: nextId, message: { message_id: nextId, date: 1_796_000_000 + nextId,
    text, chat: { id: chatId }, from: { id: userId, first_name: name } } };
}

async function say(userId: number, name: string, text: string, chatId = 1) {
  sent = [];
  await handleUpdate(msg(userId, name, text, chatId), deps);
  return sent.map((m) => m.text).join("\n");
}

it("records shares, settles head-to-heads, rejects cheats", async () => {
  const first = await say(1, "Nitish", s.ALL.join("\n\n"));
  expect(first.split("\n").filter((l) => l.startsWith("✅"))).toHaveLength(8);

  const friendWordle = s.WORDLE.replace("6/6", "4/6").replace("🟩⬛⬛⬛🟨\n🟩🟨⬛⬛⬛\n", "");
  const second = await say(2, "Friend", friendWordle);
  expect(second).toContain("⚔️ Nitish 6/6 vs Friend 4/6 → <b>Friend wins</b>");
  expect(second).toContain("👀");

  expect(await say(2, "Friend", s.GLOBLE.replace("= 5", "= 2")))
    .toContain("⚠️ Globle not counted: says 2 guesses but the grid shows 5");
  expect(await say(1, "Nitish", s.WORDLE)).toContain("🔒 Wordle #1998 is today's puzzle");
  deps.today = "2026-12-09"; // next day, reposting yesterday's share
  expect(await say(1, "Nitish", s.POOPLE))
    .toContain("🔒 Poople #481 is the 08 Dec puzzle, not today's");
  expect(await say(2, "Friend", "gg")).toBe(""); // ordinary chat: silent
});

it("answers commands, including /cmd@botname", async () => {
  await say(1, "Nitish", s.WORDLE);
  expect(await say(1, "Nitish", "/today@owned_scores_bot")).toContain("Wordle</b>: Nitish 6/6");
  expect(await say(1, "Nitish", "/stats wordle")).toContain("📊 Wordle");
  expect(await say(1, "Nitish", "/stats")).toContain("Which game?");
  expect(await say(1, "Nitish", "/help")).toContain("Owned");
  expect(await say(1, "Nitish", "/somethingelse")).toBe("");
});

it("tells you edits don't count", async () => {
  const update = msg(1, "Nitish", s.WORDLE);
  await handleUpdate(update, deps);
  sent = [];
  await handleUpdate({ update_id: 999, edited_message: { ...update.message!, text: "Wordle 1,998 2/6" } }, deps);
  expect(sent[0].text).toContain("Edits don't change");
});

it("ignores chats that aren't allowed, but /chatid still works", async () => {
  deps.allowedChats = new Set([1]);
  expect(await say(1, "Nitish", s.WORDLE, 2)).toBe("");
  expect(await say(1, "Nitish", "/today", 2)).toBe("");
  expect(await say(1, "Nitish", "/chatid", 2)).toContain("<code>2</code>");
});
