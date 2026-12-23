import { describe, expect, it } from "vitest";
import { DEFAULTS, parseCommand, parseSkills } from "./args";

describe("the simulator's command line", () => {
  it("reads the task's own command", () => {
    expect(parseCommand(["--runs", "1000", "--skill", "1..5"])).toEqual({
      mode: "batch",
      args: {
        runs: 1000,
        skills: [1, 2, 3, 4, 5],
        seed: DEFAULTS.seed,
        probes: 0,
        profile: "full",
      },
      workers: null,
      out: DEFAULTS.out,
    });
  });

  it("takes every option, with = or a space", () => {
    expect(
      parseCommand([
        "--runs=10",
        "--skill",
        "3",
        "--seed",
        "abc",
        "--profile=new",
        "--probes=5",
        "--workers",
        "2",
        "--out",
        "r.json",
      ]),
    ).toEqual({
      mode: "batch",
      args: { runs: 10, skills: [3], seed: "abc", probes: 5, profile: "new" },
      workers: 2,
      out: "r.json",
    });
  });

  it("reads a replay of one run or one probe leg", () => {
    expect(parseCommand(["--replay", "oche/s3/7", "--skill", "3"])).toEqual({
      mode: "replay",
      seed: "oche/s3/7",
      skill: 3,
      profile: "full",
      probe: null,
      variant: null,
    });
    expect(
      parseCommand(["--replay", "x", "--skill", "2", "--probe", "top-shelf", "--variant", "none"]),
    ).toMatchObject({ mode: "replay", probe: "top-shelf", variant: "none" });
    expect(parseCommand(["--replay", "x", "--skill", "2", "--profile", "new"])).toMatchObject({
      mode: "replay",
      profile: "new",
    });
  });

  it("reads skills as one, a range or a list", () => {
    expect(parseSkills("4")).toEqual([4]);
    expect(parseSkills("2..4")).toEqual([2, 3, 4]);
    expect(parseSkills("1,3,5")).toEqual([1, 3, 5]);
  });

  it("refuses what it can't read", () => {
    for (const argv of [
      ["--runs"],
      ["--runs", "x"],
      ["--skill", "0..5"],
      ["--skill", "5..1"],
      ["--skill", "6"],
      ["--skill", "1,1"],
      ["--workers", "0"],
      ["--profile", "old"],
      ["--frobnicate", "1"],
      ["--runs", "1", "--runs", "2"],
      ["--replay", "x"],
      ["--replay", "x", "--skill", "1..2"],
      ["--replay", "x", "--skill", "1", "--runs", "3"],
      ["--replay", "x", "--skill", "1", "--probe", "top-shelf"],
      ["--probe", "top-shelf", "--variant", "none"],
    ]) {
      expect(() => parseCommand(argv), argv.join(" ")).toThrow(RangeError);
    }
    expect(parseCommand(["--help"])).toEqual({ mode: "help" });
  });
});
