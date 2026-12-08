# Owned 😤

**Owned** is a Telegram bot for a group chat. Paste the share text from your daily games and it
records them, settles who won each puzzle, and keeps the stats.

Games: Wordle, Worldle, Globle, Minute Cryptic, Fermi, Krillion, Perceptle, Poople.

## Setup (about 10 minutes)

1. **Create the bot.** In Telegram, message **@BotFather** → `/newbot` → pick a name.
   Copy the token it gives you.
2. **Let it read the group.** Still in BotFather: `/setprivacy` → pick your bot → **Disable**.
   (Without this, bots in groups only see commands, not your pasted results.)
3. **Install and configure:**
   ```bash
   python3 -m venv .venv
   .venv/bin/pip install -r requirements.txt
   cp .env.example .env      # then paste your token and set TIMEZONE
   ```
4. **Run it:**
   ```bash
   .venv/bin/python -m gamebot.bot
   ```
5. **Add the bot to your group chat** with your friend and send `/help`.
6. Optional: send `/chatid` in the group and put that number in `ALLOWED_CHAT_IDS`
   so the bot ignores every other chat.

7. Optional but nice: in BotFather send `/setcommands`, pick your bot, and paste this so the
   commands show up in Telegram's `/` menu:
   ```
   today - Today's scores and who still has to post
   leaderboard - Overall wins and leader per game
   week - The last 7 days
   h2h - Head-to-head record for every game
   stats - Stats for one game, e.g. /stats wordle
   streaks - Playing and win streaks
   best - Best score ever in each game
   games - Tracked games and how they're scored
   help - How it works
   ```

The bot only runs while that command is running. To keep it up 24/7, run it on an
always-on machine or a small host (Railway, Fly.io, a $5 VPS). It uses long polling,
so you don't need a public URL. Keep `gamebot.db` on persistent storage.

## Using it

Paste share texts into the chat, one per message or all at once. The bot replies
with ✅ for each one it recorded, and once you've both posted the same puzzle it
says who won.

| Command | Shows |
|---|---|
| `/today` | Today's scores, who won each game, who still has to post |
| `/leaderboard` | Total games won, days won, leader in each game |
| `/week` | The same, for the last 7 days (also posted automatically on Sundays) |
| `/h2h` | Win/loss/tie record for every game |
| `/stats wordle` | Averages, best scores, win streaks, guess spread for one game |
| `/streaks` | Days in a row playing, and current win streaks |
| `/best` | Best score ever in each game, and who got it |
| `/games` | How each game is scored |

### How winners are decided

Each game/puzzle is a head-to-head: the better score wins it and an equal score is a tie.
The **day's winner** is whoever won more games that day. Scores from different games are
never added together.

| Game | Score | Better is |
|---|---|---|
| Wordle, Worldle | guesses (fail = 7) | fewer |
| Globle | guesses | fewer |
| Minute Cryptic | hints used | fewer |
| Fermi | how far off, e.g. 2.06× | closer to 1.00× |
| Krillion | points out of 700 | more |
| Perceptle | score out of 100 | more |
| Poople | ladder steps | fewer |

### Anti-cheat rules

- **Only today's puzzle counts** (or yesterday's, for after-midnight posts). The puzzle
  number or date in the share text is checked.
- **First post is final.** Posting the same puzzle again is refused, and editing the message
  changes nothing.
- **The share text has to add up.** If someone changes just the number, the grid gives it away:
  - Wordle/Worldle: grid rows must match the guesses, and the last row must be all green
  - Globle: squares can't outnumber the guesses
  - Fermi: the score must equal the average (geometric mean) of the rounds
  - Perceptle: the score must match the 5 sub-scores *and* the data inside the share link
  - Krillion: at most 700 points, in tens, 7 answer emojis
  - Poople: ladder rows must equal steps + 1, ending on POOP
- **👀** marks a result posted after the other person's was already in.

What it can't catch: someone carefully faking a whole share text so that it's all consistent.
That's the honour system.

## Development

```bash
.venv/bin/python -m pytest -q
```

- `gamebot/games.py`: one parser per game, plus the cheat checks. To add a game, write a
  `parse_x` function and add a `Game(...)` entry to `GAMES`.
- `gamebot/stats.py`: head-to-heads, tallies and streaks (plain functions, no Telegram).
- `gamebot/report.py`: message text for each command.
- `gamebot/db.py`: SQLite storage.
- `gamebot/bot.py`: Telegram handlers.

Games that show only a puzzle number (Fermi, Krillion, Perceptle, Poople) are mapped to dates
from one known puzzle per game, set in `REF` in `games.py`. If a game ever skips a day and
today's results start getting rejected as "not today's puzzle", update its line there.
