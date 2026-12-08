from datetime import date

import pytest

from gamebot.games import ShareError, check_date, find_game, parse_message

from . import samples as s

TODAY = date(2026, 12, 8)


def one(text):
    outs = parse_message(text)
    assert len(outs) == 1, [o.game.key for o in outs]
    return outs[0]


def ok(text):
    o = one(text)
    assert o.error is None, o.error
    return o.result


def rejected(text):
    o = one(text)
    assert o.result is None, f"should have been rejected: {o.result}"
    return o.error


# ---- every real sample parses, with the right score and today's date

@pytest.mark.parametrize("text, game, score, display", [
    (s.WORDLE, "wordle", 6, "6/6"),
    (s.WORLDLE, "worldle", 1, "1/6"),
    (s.GLOBLE, "globle", 5, "5 guesses"),
    (s.MINUTE_CRYPTIC, "minute_cryptic", 9, "9 hints (+7 vs par)"),
    (s.FERMI, "fermi", 2.06, "2.06×"),
    (s.KRILLION, "krillion", 600, "600 pts"),
    (s.PERCEPTLE, "perceptle", 62, "62 (C)"),
    (s.POOPLE, "poople", 5, "5/5"),
])
def test_real_samples(text, game, score, display):
    r = ok(text)
    assert (r.game, r.score, r.display) == (game, score, display)
    assert r.puzzle_date == TODAY
    check_date(r, TODAY)


def test_all_eight_in_one_message():
    outs = parse_message("\n\n".join(s.ALL))
    assert [o.game.key for o in outs] == [
        "wordle", "worldle", "globle", "minute_cryptic",
        "fermi", "krillion", "perceptle", "poople"]
    assert all(o.error is None for o in outs), [o.error for o in outs]


def test_ordinary_chat_is_ignored():
    assert parse_message("lol that wordle was brutal today") == []


# ---- tampering gets caught

def test_wordle_edited_score():
    assert "grid has 6 rows" in rejected(s.WORDLE.replace("6/6", "3/6"))


def test_wordle_needs_grid():
    assert "grid" in rejected("Wordle 1,998 3/6")


def test_wordle_fail_and_hard_mode():
    fail = "Wordle 1,998 X/6*\n\n" + "\n".join(["⬛⬛⬛⬛⬛"] * 6)
    r = ok(fail)
    assert (r.score, r.solved, r.display) == (7, False, "X/6*")


def test_wordle_fail_with_green_last_row():
    fake = s.WORDLE.replace("6/6", "X/6")
    assert "solved row" in rejected(fake)


def test_worldle_edited_score():
    fake = s.WORLDLE.replace("1/6", "1/6").replace(
        "🟩🟩🟩🟩🟩🎉", "🟩🟨⬜⬜⬜➡️\n🟩🟩🟩🟩🟩🎉")
    assert "grid has 2 rows" in rejected(fake)


def test_globle_edited_score():
    assert "grid shows 5" in rejected(s.GLOBLE.replace("= 5", "= 3"))


def test_minute_cryptic_no_hints():
    r = ok(s.MINUTE_CRYPTIC.replace("9 hints – 7 over", "No hints – 2 under"))
    assert (r.score, r.display) == (0, "0 hints (-2 vs par)")


def test_fermi_edited_score():
    assert "work out to 2.05×" in rejected(s.FERMI.replace("2.06× score", "1.20× score"))


def test_fermi_edited_round_and_score_together_still_passes():
    # Editing everything consistently can't be detected: that's the honour system.
    fake = s.FERMI.replace("3.66×", "1.10×").replace("2.06×", "1.37×")
    assert ok(fake).score == 1.37


def test_krillion_impossible_score():
    assert "maximum" in rejected(s.KRILLION.replace("600", "900"))
    assert "tens" in rejected(s.KRILLION.replace("600", "605"))


def test_perceptle_edited_score():
    err = rejected(s.PERCEPTLE.replace("C (62)", "A (92)"))
    assert "average" in err


def test_perceptle_edited_score_and_subscores():
    fake = s.PERCEPTLE.replace("C (62)", "B (72)").replace("🥁 5", "🥁 55")
    assert "share link" in rejected(fake)


def test_poople_edited_steps():
    assert "ladder has 5" in rejected(s.POOPLE.replace("5/5", "4/5"))


# ---- old puzzles

def test_old_puzzle_rejected():
    r = ok(s.WORDLE.replace("1,998", "1,990"))
    with pytest.raises(ShareError, match="only today's"):
        check_date(r, TODAY)


def test_yesterdays_puzzle_allowed_after_midnight():
    r = ok(s.WORDLE.replace("1,998", "1,997"))
    check_date(r, TODAY)


def test_find_game():
    assert find_game("wordle").key == "wordle"
    assert find_game("Minute Cryptic").key == "minute_cryptic"
    assert find_game("mc") is None
    assert find_game("perc").key == "perceptle"
