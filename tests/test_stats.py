from datetime import date, datetime, timedelta, timezone

import pytest

from gamebot import report, stats
from gamebot.db import Duplicate, Store
from gamebot.games import GAMES, parse_message

from . import samples as s

TODAY = date(2026, 12, 8)
CHAT, ME, YOU = 1, 10, 20


def parsed(text):
    (o,) = parse_message(text)
    assert o.error is None, o.error
    return o.result


def wordle(n, guesses):
    grid = ["⬛⬛⬛⬛⬛"] * (guesses - 1) + ["🟩🟩🟩🟩🟩"]
    return parsed(f"Wordle {n} {guesses}/6\n\n" + "\n".join(grid))


@pytest.fixture
def store():
    return Store(":memory:")


def at(minutes):
    return datetime(2026, 12, 8, 12, tzinfo=timezone.utc) + timedelta(minutes=minutes)


def test_first_post_is_final(store):
    store.add(CHAT, ME, "Me", wordle(1998, 4), "x", posted_at=at(0))
    with pytest.raises(Duplicate) as e:
        store.add(CHAT, ME, "Me", wordle(1998, 2), "x", posted_at=at(1))
    assert e.value.existing.display == "4/6"
    assert len(store.records(CHAT)) == 1


def test_posting_second_is_flagged(store):
    assert not store.add(CHAT, ME, "Me", wordle(1998, 4), "x").after_opponent
    assert store.add(CHAT, YOU, "You", wordle(1998, 3), "x").after_opponent


def test_chats_are_separate(store):
    store.add(CHAT, ME, "Me", wordle(1998, 4), "x")
    store.add(2, ME, "Me", wordle(1998, 4), "x")
    assert len(store.records(CHAT)) == 1


def test_matchups_respect_direction(store):
    store.add(CHAT, ME, "Me", wordle(1998, 4), "x", posted_at=at(0))
    store.add(CHAT, YOU, "You", wordle(1998, 3), "x", posted_at=at(1))
    store.add(CHAT, ME, "Me", parsed(s.KRILLION), "x", posted_at=at(2))
    store.add(CHAT, YOU, "You", parsed(s.KRILLION.replace("600", "500")), "x", posted_at=at(3))
    store.add(CHAT, ME, "Me", parsed(s.GLOBLE), "x", posted_at=at(4))
    store.add(CHAT, YOU, "You", parsed(s.GLOBLE), "x", posted_at=at(5))
    ms = {m.game: m for m in stats.matchups(store.records(CHAT))}
    assert ms["wordle"].winners == {YOU}  # fewer guesses wins
    assert ms["krillion"].winners == {ME}  # more points wins
    assert ms["globle"].tie
    t = stats.tally(list(ms.values()))
    assert (t[ME].wins, t[ME].losses, t[ME].ties) == (1, 1, 1)


def test_unplayed_matchup_counts_for_nobody(store):
    store.add(CHAT, ME, "Me", wordle(1998, 4), "x")
    assert stats.tally(stats.matchups(store.records(CHAT))) == {}


def test_day_wins_and_streaks(store):
    # three days of Wordle; I win days 1 and 2, you win day 3
    for i, (mine, yours) in enumerate([(3, 4), (2, 5), (5, 4)]):
        n = 1996 + i
        store.add(CHAT, ME, "Me", wordle(n, mine), "x", posted_at=at(i * 10))
        store.add(CHAT, YOU, "You", wordle(n, yours), "x", posted_at=at(i * 10 + 1))
    recs = store.records(CHAT)
    ms = stats.matchups(recs)
    days, tied = stats.day_wins(ms)
    assert days == {ME: 2, YOU: 1} and tied == 0
    assert stats.win_streaks(ms, "wordle") == {ME: (0, 2), YOU: (1, 1)}
    assert stats.play_streaks(recs, TODAY)[ME] == (3, 3)
    # tomorrow, before anyone has played, the streak is still alive
    assert stats.play_streaks(recs, TODAY + timedelta(days=1))[ME] == (3, 3)
    assert stats.play_streaks(recs, TODAY + timedelta(days=2))[ME] == (0, 3)


def test_all_reports_render(store):
    for i, text in enumerate(s.ALL):
        store.add(CHAT, ME, "Me <3", parsed(text), text, posted_at=at(i))
    store.add(CHAT, YOU, "You", wordle(1998, 3), "x", posted_at=at(20))
    recs = store.records(CHAT)
    lb = report.leaderboard(recs)
    assert "You <b>1</b>W" in lb and "Me &lt;3" in lb
    today = report.today_board(recs, TODAY)
    assert "3/6 👑" in today and "Still to post" in today
    for g in GAMES.values():
        report.game_report(recs, g)
    report.h2h(recs)
    report.streaks(recs, TODAY)
    report.bests(recs)
    report.week(recs, TODAY)
    assert report.leaderboard([]) == report.NO_DATA
