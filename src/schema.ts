/** Table definition. Safe to run on every start: it only creates what's missing. */
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS results (
    id             INTEGER PRIMARY KEY,
    chat_id        INTEGER NOT NULL,
    user_id        INTEGER NOT NULL,
    user_name      TEXT    NOT NULL,
    game           TEXT    NOT NULL,
    puzzle_id      TEXT    NOT NULL,
    puzzle_date    TEXT    NOT NULL,
    score          REAL    NOT NULL,
    solved         INTEGER NOT NULL,
    display        TEXT    NOT NULL,
    details        TEXT    NOT NULL,
    raw_text       TEXT    NOT NULL,
    message_id     INTEGER,
    posted_at      TEXT    NOT NULL,
    after_opponent INTEGER NOT NULL DEFAULT 0,
    UNIQUE (chat_id, game, puzzle_id, user_id)
);
CREATE INDEX IF NOT EXISTS results_chat ON results (chat_id, puzzle_date);
`;
