# Owned 😤

**Owned** is a Telegram bot for a group chat. Paste the share text from your daily games and it
records them, settles who won each puzzle, and keeps the stats.

Games: Wordle, Worldle, Globle, Minute Cryptic, Fermi, Krillion, Perceptle, Poople.

It runs on **Cloudflare Workers** with a **D1** database. For a couple of friends that's
free, always on, and there's no server to look after.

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

### 4. Log in to Cloudflare and create the database
```bash
npx wrangler login
```
```bash
npx wrangler d1 create owned-db
```
Copy the `database_id` it prints into `wrangler.jsonc` (replace `REPLACE_WITH_YOUR_DATABASE_ID`).
While you're in there, set `TIMEZONE` to yours (e.g. `Asia/Kolkata`): it decides what "today" is.

Then create the table:
```bash
npm run db:init
```

### 5. Upload the secrets to Cloudflare
Each command asks you to paste the value from `.dev.vars`:
```bash
npx wrangler secret put TELEGRAM_BOT_TOKEN
```
```bash
npx wrangler secret put WEBHOOK_SECRET
```

### 6. Deploy
```bash
npm run deploy
```
It prints your Worker's address, like `https://owned.<your-subdomain>.workers.dev`.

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

## Costs

Cloudflare's free plan covers 100,000 requests a day and 5 GB of D1 storage. Two people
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
- `src/db.ts`: D1 storage. `migrations/` holds the table definition.
- `src/index.ts`: the Worker: the webhook endpoint and the hourly cron for the weekly summary.

To see errors from the live bot: `npx wrangler tail`.

Games that show only a puzzle number (Fermi, Krillion, Perceptle, Poople) are mapped to dates
from one known puzzle per game, set in `REF` in `src/games.ts`. If a game ever skips a day and
today's results start getting rejected as "not today's puzzle", update its line there and redeploy.
