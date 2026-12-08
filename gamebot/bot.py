"""Telegram bot: reads share texts in the group and answers stats commands.

Run with:  python -m gamebot.bot
"""

from __future__ import annotations

import logging
import os
from dataclasses import dataclass
from datetime import date, datetime, time
from html import escape
from zoneinfo import ZoneInfo

from dotenv import load_dotenv
from telegram import Update
from telegram.constants import ParseMode
from telegram.ext import (Application, CommandHandler, ContextTypes, MessageHandler,
                          filters)

from . import report
from .db import Duplicate, Store
from .games import GAMES, ShareError, check_date, find_game, parse_message
from .stats import matchups

log = logging.getLogger("gamebot")


@dataclass
class Config:
    token: str
    db_path: str
    tz: ZoneInfo
    allowed_chats: set[int]
    weekly_summary: bool

    @classmethod
    def from_env(cls) -> "Config":
        chats = os.environ.get("ALLOWED_CHAT_IDS", "")
        return cls(
            token=os.environ["TELEGRAM_BOT_TOKEN"],
            db_path=os.environ.get("DB_PATH", "gamebot.db"),
            tz=ZoneInfo(os.environ.get("TIMEZONE", "UTC")),
            allowed_chats={int(c) for c in chats.split(",") if c.strip()},
            weekly_summary=os.environ.get("WEEKLY_SUMMARY", "1") != "0",
        )


def _cfg(ctx: ContextTypes.DEFAULT_TYPE) -> Config:
    return ctx.bot_data["cfg"]


def _store(ctx: ContextTypes.DEFAULT_TYPE) -> Store:
    return ctx.bot_data["store"]


def _today(ctx: ContextTypes.DEFAULT_TYPE) -> date:
    return datetime.now(_cfg(ctx).tz).date()


def _allowed(update: Update, ctx: ContextTypes.DEFAULT_TYPE) -> bool:
    allowed = _cfg(ctx).allowed_chats
    return not allowed or (update.effective_chat and update.effective_chat.id in allowed)


async def _reply(update: Update, text: str) -> None:
    await update.effective_message.reply_text(
        text, parse_mode=ParseMode.HTML, disable_web_page_preview=True
    )


# ---------------------------------------------------------------- shares

async def on_text(update: Update, ctx: ContextTypes.DEFAULT_TYPE) -> None:
    msg, user = update.effective_message, update.effective_user
    if not _allowed(update, ctx) or not msg or not user or not msg.text:
        return
    outcomes = parse_message(msg.text)
    if not outcomes:
        return  # ordinary chat, stay quiet
    store, today, chat_id = _store(ctx), _today(ctx), update.effective_chat.id
    name = user.first_name or user.username or str(user.id)
    lines = []
    for o in outcomes:
        g = o.game.name
        if o.error:
            lines.append(f"⚠️ {g} not counted: {escape(o.error)}")
            continue
        r = o.result
        try:
            check_date(r, today)
            rec = store.add(chat_id, user.id, name, r, msg.text, msg.message_id,
                            msg.date or None)
        except ShareError as e:
            lines.append(f"⚠️ {g} not counted: {escape(str(e))}")
            continue
        except Duplicate as d:
            lines.append(f"🔒 {g} #{escape(r.puzzle_id)}: you already posted "
                         f"{escape(d.existing.display)}; your first result stands")
            continue
        line = f"✅ {g}: {escape(rec.display)}"
        m = next(m for m in matchups(store.records(chat_id))
                 if m.game == r.game and m.puzzle_id == r.puzzle_id)
        if m.complete:
            vs = " vs ".join(f"{escape(e.user_name)} {escape(e.display)}"
                             for e in m.entries.values())
            if m.tie:
                result = "tie"
            else:
                result = " & ".join(escape(m.entries[u].user_name) for u in m.winners) + " wins"
            line += f"\n   ⚔️ {vs} → <b>{result}</b>"
            if rec.after_opponent:
                line += "\n   👀 posted after seeing the other result"
        lines.append(line)
    await _reply(update, "\n".join(lines))


async def on_edit(update: Update, ctx: ContextTypes.DEFAULT_TYPE) -> None:
    msg = update.edited_message
    if not _allowed(update, ctx) or not msg:
        return
    if _store(ctx).message_has_results(msg.chat_id, msg.message_id):
        await msg.reply_text("✏️ Edits don't change recorded results; the original stands.")


# ---------------------------------------------------------------- commands

def _command(build):
    async def handler(update: Update, ctx: ContextTypes.DEFAULT_TYPE) -> None:
        if not _allowed(update, ctx):
            return
        records = _store(ctx).records(update.effective_chat.id)
        await _reply(update, build(records, ctx))
    return handler


async def cmd_stats(update: Update, ctx: ContextTypes.DEFAULT_TYPE) -> None:
    if not _allowed(update, ctx):
        return
    game = find_game(" ".join(ctx.args)) if ctx.args else None
    if not game:
        keys = ", ".join(g.key for g in GAMES.values())
        await _reply(update, f"Which game? e.g. /stats wordle\nGames: {keys}")
        return
    records = _store(ctx).records(update.effective_chat.id)
    await _reply(update, report.game_report(records, game))


async def cmd_chatid(update: Update, ctx: ContextTypes.DEFAULT_TYPE) -> None:
    await update.effective_message.reply_text(f"This chat's id: {update.effective_chat.id}")


async def weekly_summary(ctx: ContextTypes.DEFAULT_TYPE) -> None:
    store, today = _store(ctx), _today(ctx)
    for chat_id in store.chat_ids():
        allowed = _cfg(ctx).allowed_chats
        if allowed and chat_id not in allowed:
            continue
        text = report.week(store.records(chat_id), today)
        await ctx.bot.send_message(chat_id, text, parse_mode=ParseMode.HTML)


def build_app(cfg: Config) -> Application:
    app = Application.builder().token(cfg.token).build()
    app.bot_data["cfg"] = cfg
    app.bot_data["store"] = Store(cfg.db_path)

    def today(ctx):
        return _today(ctx)

    app.add_handler(CommandHandler(["start", "help"], _command(lambda r, c: report.HELP)))
    app.add_handler(CommandHandler(["leaderboard", "lb"],
                                   _command(lambda r, c: report.leaderboard(r))))
    app.add_handler(CommandHandler("today", _command(lambda r, c: report.today_board(r, today(c)))))
    app.add_handler(CommandHandler("week", _command(lambda r, c: report.week(r, today(c)))))
    app.add_handler(CommandHandler("h2h", _command(lambda r, c: report.h2h(r))))
    app.add_handler(CommandHandler("streaks", _command(lambda r, c: report.streaks(r, today(c)))))
    app.add_handler(CommandHandler("best", _command(lambda r, c: report.bests(r))))
    app.add_handler(CommandHandler("games", _command(lambda r, c: report.games_list())))
    app.add_handler(CommandHandler("stats", cmd_stats))
    app.add_handler(CommandHandler("chatid", cmd_chatid))
    app.add_handler(MessageHandler(
        filters.UpdateType.EDITED_MESSAGE & filters.TEXT, on_edit))
    app.add_handler(MessageHandler(
        filters.UpdateType.MESSAGE & filters.TEXT & ~filters.COMMAND, on_text))

    if cfg.weekly_summary and app.job_queue:
        # Sunday 21:00 local time (python-telegram-bot counts 0 = Sunday).
        app.job_queue.run_daily(weekly_summary, time(21, 0, tzinfo=cfg.tz), days=(0,))
    return app


def main() -> None:
    load_dotenv()
    logging.basicConfig(format="%(asctime)s %(levelname)s %(name)s: %(message)s",
                        level=logging.INFO)
    logging.getLogger("httpx").setLevel(logging.WARNING)
    app = build_app(Config.from_env())
    log.info("bot starting")
    app.run_polling(allowed_updates=Update.ALL_TYPES)


if __name__ == "__main__":
    main()
