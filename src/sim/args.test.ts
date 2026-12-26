import { describe, expect, it } from "vitest";
import { dailyStyle } from "../core/run/daily";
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

  it("reads the tier for runs and a replay, and takes none for what has no run", () => {
    expect(parseCommand(["--runs", "5", "--tier", "saturday"])).toMatchObject({
      mode: "batch",
      args: { tier: "saturday" },
    });
    expect(parseCommand(["--replay", "x", "--skill", "2", "--tier=tuesday"])).toMatchObject({
      mode: "replay",
      tier: "tuesday",
    });
    const plain = parseCommand(["--runs", "5"]);
    expect(plain.mode === "batch" && plain.args.tier).toBeUndefined();
    expect(() => parseCommand(["--tier", "sunday"])).toThrow(/--tier takes tuesday, thursday, sat/);
    expect(() => parseCommand(["--tier", "tuesday", "--outliers", "50"])).toThrow(
      /whole runs only/,
    );
    expect(() => parseCommand(["--tier", "tuesday", "--probes", "5"])).toThrow(/whole runs only/);
  });

  it("reads the starting style for runs, dealt legs and a replay", () => {
    expect(parseCommand(["--runs", "5", "--style", "handful"])).toMatchObject({
      mode: "batch",
      args: { style: "handful" },
    });
    expect(parseCommand(["--outliers", "50", "--style=old-pair"])).toMatchObject({
      args: { outliers: 50, style: "old-pair" },
    });
    expect(
      parseCommand(["--replay", "x", "--skill", "2", "--style", "all-weathers"]),
    ).toMatchObject({ mode: "replay", style: "all-weathers" });
    expect(() => parseCommand(["--style", "borrowed"])).toThrow(/--style takes house-darts, /);
  });

  it("reads the day of a daily run, which has a style and a night of its own", () => {
    const night = { daily: "2026-12-24", style: dailyStyle("2026-12-24"), tier: "thursday" };
    expect(parseCommand(["--runs", "5", "--daily", "2026-12-24"])).toMatchObject({
      mode: "batch",
      args: { ...night, profile: "full" },
    });
    expect(parseCommand(["--replay", "x", "--skill", "2", "--daily=2026-12-24"])).toMatchObject({
      mode: "replay",
      ...night,
    });
    for (const [flag, value] of [
      ["--style", "handful"],
      ["--tier", "thursday"],
      ["--profile", "full"],
    ] as const) {
      expect(() => parseCommand(["--daily", "2026-12-24", flag, value])).toThrow(
        `${flag} doesn't go with --daily`,
      );
    }
  });

  it("reads a build to want, for runs and a replay of one", () => {
    const wants = ["all-on-red", "bullseye-lens"];
    expect(parseCommand(["--runs", "5", "--wants", wants.join(",")])).toMatchObject({
      mode: "batch",
      args: { wants },
    });
    expect(parseCommand(["--replay", "x", "--skill", "2", "--wants", "shanghai"])).toMatchObject({
      mode: "replay",
      wants: ["shanghai"],
    });
    expect(() => parseCommand(["--wants", "nothing"])).toThrow("nothing is no upgrade");
    expect(() => parseCommand(["--wants", "last-call"])).toThrow("last-call is no upgrade");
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

  it("reads an outlier report, which plays no runs unless asked", () => {
    expect(parseCommand(["--outliers", "5000", "--bot", "quick"])).toEqual({
      mode: "batch",
      args: {
        runs: 0,
        skills: [1, 2, 3, 4, 5],
        seed: DEFAULTS.seed,
        probes: 0,
        profile: "full",
        outliers: 5000,
        bot: "quick",
      },
      workers: null,
      out: DEFAULTS.out,
    });
    expect(parseCommand(["--outliers", "5", "--hurry", "0.67"])).toMatchObject({
      args: { hurry: 0.67 },
    });
    expect(parseCommand(["--outliers", "5", "--runs", "3"])).toMatchObject({ args: { runs: 3 } });
  });

  it("reads a bot's form and a fit", () => {
    expect(parseCommand(["--form", "900"])).toEqual({
      mode: "form",
      darts: 900,
      skills: [1, 2, 3, 4, 5],
      seed: DEFAULTS.seed,
      bot: "human",
      hurry: 1,
      with: [],
      throws: null,
    });
    expect(
      parseCommand(["--form=9", "--skill=2", "--with=last-call,gold-watch", "--throws=t.jsonl"]),
    ).toMatchObject({ skills: [2], with: ["last-call", "gold-watch"], throws: "t.jsonl" });
    expect(parseCommand(["--fit", "t.jsonl", "--seed", "x"])).toEqual({
      mode: "fit",
      file: "t.jsonl",
      seed: "x",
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
      ["--style", "borrowed"],
      ["--daily", "2026-02-30"],
      ["--daily", "today"],
      ["--daily", "2026-12-24", "--probes", "5"],
      ["--daily", "2026-12-24", "--outliers", "5"],
      ["--form", "9", "--daily", "2026-12-24"],
      ["--style", "handful", "--probes", "5"],
      ["--form", "9", "--style", "handful"],
      ["--frobnicate", "1"],
      ["--runs", "1", "--runs", "2"],
      ["--replay", "x"],
      ["--replay", "x", "--skill", "1..2"],
      ["--replay", "x", "--skill", "1", "--runs", "3"],
      ["--replay", "x", "--skill", "1", "--probe", "top-shelf"],
      ["--probe", "top-shelf", "--variant", "none"],
      ["--outliers", "0"],
      ["--form", "9", "--wants", "shanghai"],
      ["--replay", "x", "--skill", "1", "--wants", "shanghai", "--probe", "a", "--variant", "b"],
      ["--replay", "x", "--skill", "1", "--outliers", "3"],
      ["--bot", "slow"],
      ["--hurry", "-1"],
      ["--hurry", "9"],
      ["--fit", "t.jsonl", "--hurry", "1"],
      ["--form", "0"],
      ["--form", "9", "--runs", "3"],
      ["--form", "9", "--throws", "t.jsonl"],
      ["--throws", "t.jsonl"],
      ["--with", "last-call"],
      ["--fit", "t.jsonl", "--bot", "quick"],
      ["--fit", "t.jsonl", "--form", "9"],
    ]) {
      expect(() => parseCommand(argv), argv.join(" ")).toThrow(RangeError);
    }
    expect(parseCommand(["--help"])).toEqual({ mode: "help" });
  });
});
