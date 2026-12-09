import { describe, expect, it } from "vitest";
import { checkDate, findGame, parseMessage } from "../src/games";
import * as s from "./samples";

const TODAY = "2026-12-08";

function one(text: string) {
  const outs = parseMessage(text);
  expect(outs.map((o) => o.game.key)).toHaveLength(1);
  return outs[0];
}
const ok = (text: string) => {
  const o = one(text);
  expect(o.error).toBeUndefined();
  return o.result!;
};
const rejected = (text: string) => {
  const o = one(text);
  expect(o.result, "should have been rejected").toBeUndefined();
  return o.error!;
};

describe("real samples", () => {
  it.each([
    [s.WORDLE, "wordle", 6, "6/6"],
    [s.WORLDLE, "worldle", 1, "1/6"],
    [s.GLOBLE, "globle", 5, "5 guesses"],
    [s.MINUTE_CRYPTIC, "minute_cryptic", 9, "9 hints (+7 vs par)"],
    [s.FERMI, "fermi", 2.06, "2.06×"],
    [s.KRILLION, "krillion", 600, "600 pts"],
    [s.PERCEPTLE, "perceptle", 62, "62 (C)"],
    [s.POOPLE, "poople", 5, "5/5"],
  ])("parses %#", (text, game, score, display) => {
    const r = ok(text);
    expect([r.game, r.score, r.display]).toEqual([game, score, display]);
    expect(r.puzzleDate).toBe(TODAY);
    checkDate(r, TODAY);
  });

  it("finds all eight in one message", () => {
    const outs = parseMessage(s.ALL.join("\n\n"));
    expect(outs.map((o) => o.game.key)).toEqual([
      "wordle", "worldle", "globle", "minute_cryptic", "fermi", "krillion", "perceptle", "poople"]);
    expect(outs.map((o) => o.error).filter(Boolean)).toEqual([]);
  });

  it("ignores ordinary chat", () => {
    expect(parseMessage("lol that wordle was brutal today")).toEqual([]);
  });
});

describe("tampering is caught", () => {
  it("wordle: edited score", () => {
    expect(rejected(s.WORDLE.replace("6/6", "3/6"))).toContain("grid has 6 rows");
  });
  it("wordle: grid required", () => {
    expect(rejected("Wordle 1,998 3/6")).toContain("grid");
  });
  it("wordle: fail and hard mode", () => {
    const r = ok("Wordle 1,998 X/6*\n\n" + Array(6).fill("⬛⬛⬛⬛⬛").join("\n"));
    expect([r.score, r.solved, r.display]).toEqual([7, false, "X/6*"]);
  });
  it("wordle: X/6 with a solved row", () => {
    expect(rejected(s.WORDLE.replace("6/6", "X/6"))).toContain("solved row");
  });
  it("worldle: grid doesn't match", () => {
    const fake = s.WORLDLE.replace("🟩🟩🟩🟩🟩🎉", "🟩🟨⬜⬜⬜➡️\n🟩🟩🟩🟩🟩🎉");
    expect(rejected(fake)).toContain("grid has 2 rows");
  });
  it("globle: edited score", () => {
    expect(rejected(s.GLOBLE.replace("= 5", "= 3"))).toContain("grid shows 5");
  });
  it("minute cryptic: no hints, under par", () => {
    const r = ok(s.MINUTE_CRYPTIC.replace("9 hints – 7 over", "No hints – 2 under"));
    expect([r.score, r.display]).toEqual([0, "0 hints (-2 vs par)"]);
  });
  it("fermi: edited score", () => {
    expect(rejected(s.FERMI.replace("2.06× score", "1.20× score"))).toContain("work out to 2.05×");
  });
  it("fermi: a fully consistent fake can't be detected (honour system)", () => {
    const fake = s.FERMI.replace("3.66×", "1.10×").replace("2.06×", "1.37×");
    expect(ok(fake).score).toBe(1.37);
  });
  it("krillion: impossible scores", () => {
    expect(rejected(s.KRILLION.replace("600", "900"))).toContain("maximum");
    expect(rejected(s.KRILLION.replace("600", "603"))).toContain("fives");
  });
  it("krillion: half-point scores ending in 5 are fine", () => {
    expect(ok(s.KRILLION.replace("600", "605")).score).toBe(605);
  });
  it("perceptle: edited score", () => {
    expect(rejected(s.PERCEPTLE.replace("C (62)", "A (92)"))).toContain("average");
  });
  it("perceptle: edited score and sub-scores, but not the link", () => {
    const fake = s.PERCEPTLE.replace("C (62)", "B (72)").replace("🥁 5", "🥁 55");
    expect(rejected(fake)).toContain("share link");
  });
  it("poople: edited steps", () => {
    expect(rejected(s.POOPLE.replace("5/5", "4/5"))).toContain("ladder has 5");
  });
});

describe("dates", () => {
  it("rejects old puzzles", () => {
    const r = ok(s.WORDLE.replace("1,998", "1,990"));
    expect(() => checkDate(r, TODAY)).toThrow("only today's");
  });
  it("allows yesterday's puzzle after midnight", () => {
    checkDate(ok(s.WORDLE.replace("1,998", "1,997")), TODAY);
  });
});

it("finds games by name", () => {
  expect(findGame("wordle")?.key).toBe("wordle");
  expect(findGame("Minute Cryptic")?.key).toBe("minute_cryptic");
  expect(findGame("mc")).toBeNull();
  expect(findGame("perc")?.key).toBe("perceptle");
});
