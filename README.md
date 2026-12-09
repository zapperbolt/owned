# Owned 😤

**Owned** is a Telegram bot for a group chat. Paste the share text from your daily games and it
records them, settles who won each puzzle, and keeps the stats.

Games: Wordle, Worldle, Globle, Minute Cryptic, Fermi, Krillion, Perceptle, Poople.

It runs on **Cloudflare Workers**, storing results in a Durable Object's built-in SQLite
database. For a couple of friends that's free, always on, and there's no server to look after.
(It doesn't use D1, so it doesn't count toward the free plan's 10-database limit.)

## Setup (about 15 minutes, one time)

You need [Node.js](https://nodejs.org) 22.5 or newer and a free
[Cloudflare account](https://dash.cloudflare.com/sign-up).

### 1. Get the code
```bash
git clone https://github.com/zapperbolt/owned.git && cd owned && npm install
```

### 2. Create the Telegram bot
In Telegram, message **@BotFather**:
1. `/newbot` → name it `Owned` → pick a username ending in `bot` (e.g. `owned_scores_bot`).
   Copy the **token** it gives you.
2. `/setprivacy` → pick your bot → **Disable**. Without this the bot can't see pasted
   results in a group, only commands.

### 3. Put your secrets in `.dev.vars`
```bash
cp .dev.vars.example .dev.vars
```
Open `.dev.vars`, paste the bot token, and set `WEBHOOK_SECRET` to a random string:
```bash
openssl rand -hex 32
```
`.dev.vars` is never committed.

### 4. Log in to Cloudflare and set your timezone
```bash
npx wrangler login
```
In `wrangler.jsonc`, set `TIMEZONE` to yours (e.g. `Asia/Singapore`): it decides what "today" is.

### 5. Deploy
```bash
npm run deploy
```
It prints your Worker's address, like `https://owned.<your-subdomain>.workers.dev`.

### 6. Upload the secrets to Cloudflare
```bash
npx wrangler secret bulk .dev.vars
```

### 7. Connect Telegram to it
```bash
npm run setup -- https://owned.<your-subdomain>.workers.dev
```
This tells Telegram where to send messages and sets up the `/` command menu.
You should see `✅ @your_bot now sends updates to …`.

### 8. Play
Add the bot to the group with your friend, send `/help`, and paste today's results.

Optional: send `/chatid` in the group, put that number in `ALLOWED_CHAT_IDS` in
`wrangler.jsonc`, and `npm run deploy` again. Then the bot ignores every other chat.

## Using it

Paste share texts into the chat, one per message or several at once. The bot replies with ✅
for each one it records, and once you've both posted the same puzzle it says who won.

Every day at **1pm, 5pm and 9pm** it tags anyone who still has games to post ("⏰ Still to
post today"). It stays quiet if you've both posted everything. Change the hours with
`DAILY_NUDGE_HOURS` in `wrangler.jsonc` (comma-separated, e.g. `"13,17,21"`, or `off`), then
`npm run deploy`.

| Command | Shows |
|---|---|
| `/today` | Today's scores, who won each game, who still has to post |
| `/leaderboard` | Total games won, days won, leader in each game |
| `/week` | The same, for the last 7 days (also posted automatically on Sundays at 21:00) |
| `/h2h` | Win/loss/tie record for every game |
| `/stats wordle` | Averages, best scores, win streaks, guess spread for one game |
| `/streaks` | Days in a row playing, and current win streaks |
| `/best` | Best score ever in each game, and who got it |
| `/games` | How each game is scored |

### How winners are decided

Each game/puzzle is a head-to-head: the better score wins it and an equal score is a tie.
If only one of you has posted a puzzle, they win it until the other posts theirs; then the
scores decide. A puzzle nobody else posts in time stays a win.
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
  - Krillion: at most 700 points, in fives, 7 answer emojis
  - Poople: ladder rows must equal steps + 1, ending on POOP
- **👀** marks a result posted after the other person's was already in.

What it can't catch: someone carefully faking a whole share text so that it's all consistent.
That's the honour system.

## Costs

Cloudflare's free plan covers 100,000 requests a day and 5 GB of Durable Object storage. Two people
posting results and checking stats use a tiny fraction of that.

## Development

```bash
npm test            # parsers, stats, storage and message handling
npm run typecheck
npm run dev         # local Worker with a local database
```

- `src/games.ts`: one parser per game, plus the cheat checks. To add a game, write a
  `parseX` function and add it to the list at the bottom.
- `src/stats.ts`: head-to-heads, tallies and streaks (plain functions).
- `src/report.ts`: message text for each command.
- `src/bot.ts`: handles one Telegram update.
- `src/db.ts`: storage queries. `src/schema.ts` holds the table definition.
- `src/storage.ts`: the Durable Object that holds the SQLite database.
- `src/cron.ts`: what the hourly cron does: the 9pm nudge and the Sunday summary.
- `src/index.ts`: the Worker: the webhook endpoint and the hourly cron.

To see errors from the live bot: `npx wrangler tail`.

Games that show only a puzzle number (Fermi, Krillion, Perceptle, Poople) are mapped to dates
from one known puzzle per game, set in `REF` in `src/games.ts`. If a game ever skips a day and
today's results start getting rejected as "not today's puzzle", update its line there and redeploy.
