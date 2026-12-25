import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../core/content/game";
import { PLACEHOLDER_LADDER } from "../core/content/ladder";
import type { ContentRegistry } from "../core/content/registry";
import { createRng, type Rng } from "../core/rng";
import type { SimArgs } from "./batch";
import { type DealtLeg, dealtSeed, playDealt } from "./dealt";
import { FAR_POINTS, FINE_POINTS, type OutlierReport, outlierReport, SURE } from "./outliers";
import { buildReport, formatReport } from "./report";

const UPGRADES = GAME_CONTENT.ofKind("upgrade").map((d) => d.id);
const TWISTS = GAME_CONTENT.ofKind("twist").map((d) => d.id);
/** The hazards some venue has, so that legs are dealt them. */
const HAZARDS = [...new Set(PLACEHOLDER_LADDER.venues.flatMap((v) => v.hazards?.pool ?? []))];
const QUIRKS = (["habit", "strength", "rule"] as const)
  .flatMap((kind) => GAME_CONTENT.ofKind(kind))
  .map((d) => d.id);
const pick = (from: readonly string[], rng: Rng): string => from[rng.int(0, from.length - 1)] ?? "";

/** Made-up legs, won by a chance in 100 that starts at `50` and moves by the `worth` of all it holds. */
function madeUp(count: number, worth: Readonly<Record<string, number>>): DealtLeg[] {
  const rng = createRng("made-up");
  return Array.from({ length: count }, () => {
    const upgrades = [...new Set([pick(UPGRADES, rng), pick(UPGRADES, rng), pick(UPGRADES, rng)])];
    const levels = Object.fromEntries(
      upgrades
        .filter((id) => (GAME_CONTENT.get(id).levels?.length ?? 0) > 0 && rng.next() < 0.5)
        .map((id) => [id, 2]),
    );
    const leg = rng.int(0, PLACEHOLDER_LADDER.legs.length - 1);
    const twist = rng.next() < 0.5 ? pick(TWISTS, rng) : null;
    const hazards = rng.next() < 0.5 ? [pick(HAZARDS, rng)] : [];
    const quirk = rng.next() < 0.5 ? pick(QUIRKS, rng) : null;
    const held = [...upgrades, ...Object.keys(levels).map((id) => `${id}:up`), ...hazards];
    const chance = [...held, twist ?? [], quirk ?? []].flat().reduce(
      (c, id) => c + (worth[id] ?? 0),
      // Later legs are harder, which must not end up in what they hold.
      54 - leg,
    );
    const won = rng.next() * 100 < chance;
    const played = { theme: null, sets: [], bonuses: false, twist, quirk, hazards };
    return { won, leg, upgrades, levels, ...played };
  });
}

function reportOf(legs: readonly DealtLeg[], content: ContentRegistry = GAME_CONTENT) {
  return outlierReport([3], legs.length, () => legs, PLACEHOLDER_LADDER, content);
}

const row = (report: OutlierReport, id: string) => {
  const found = report.skills[0]?.items.find((i) => i.id === id);
  if (found === undefined) throw new Error(`no row for ${id}`);
  return found;
};

describe("the outlier report", { timeout: 60_000 }, () => {
  it("finds what was put in, and flags what stands out and nothing else", () => {
    const worth: Record<string, number> = {
      ...Object.fromEntries(HAZARDS.map((id) => [id, -5])),
      "fat-wire": 20,
      "deep-lungs": -15,
      "last-call": -20,
      "sticky-floor": 15,
      copycat: 26,
      "last-orders": -14,
    };
    const report = reportOf(madeUp(60_000, worth));
    for (const [id, lift] of Object.entries(worth)) {
      const { lift: found, standardError } = row(report, id);
      expect(Math.abs((found ?? 0) - lift), id).toBeLessThan(4 * (standardError ?? 0));
    }
    const flags = report.skills[0]?.items.filter((i) => i.flag !== null) ?? [];
    expect(Object.fromEntries(flags.map((i) => [i.id, i.flag]))).toEqual({
      "fat-wire": "high",
      "deep-lungs": "wrong-way",
      "last-call": "low",
      "sticky-floor": "wrong-way",
      copycat: "high",
      "last-orders": "low",
    });
    expect(report.skills[0]?.controlSpread).toBeLessThan(1.8);
  });

  it("flags nothing when a report is too small to tell, and says how many legs would do", () => {
    const small = reportOf(madeUp(1500, { "fat-wire": 8 }));
    expect(small.skills[0]?.items.filter((i) => i.flag !== null)).toEqual([]);
    const { standardError } = row(small, "fat-wire");
    expect(standardError).toBeGreaterThan(FINE_POINTS);
    const large = reportOf(madeUp(48_000, { "fat-wire": 8 }));
    // The legs needed don't depend much on the size of the report that estimates them.
    const [few, many] = [small.legsNeeded.upgrade ?? 0, large.legsNeeded.upgrade ?? 0];
    expect(few).toBeGreaterThan(1500);
    expect(few / many).toBeGreaterThan(0.6);
    expect(few / many).toBeLessThan(1.7);
    // No set came up at all, so no number of legs can be told.
    expect(large.legsNeeded.set).toBeNull();
  });

  it("marks what works on the clock, and names a hazard no venue has", () => {
    const report = reportOf(madeUp(500, {}));
    const clock = report.skills[0]?.items.filter((i) => i.clock).map((i) => i.id);
    expect(clock?.sort()).toEqual([
      "any-other-business",
      "closing-time",
      "gold-watch",
      "last-call",
      "last-orders",
    ]);
    const missing = GAME_CONTENT.ofKind("hazard").filter((d) => !HAZARDS.includes(d.id));
    expect(report.notDealt).toEqual(missing.map((d) => d.name));
    for (const { id } of missing) expect(() => row(report, id)).toThrow();
  });

  it("calls a hazard, a habit and a house rule too mild or too harsh, and lists every one", () => {
    const log = madeUp(30_000, {
      ...Object.fromEntries(HAZARDS.map((id) => [id, -12])),
      copycat: 26,
      "last-orders": -16,
      "sticky-floor": 0,
      "last-call": -30,
    });
    const args: SimArgs = {
      runs: 0,
      skills: [3],
      seed: "x",
      probes: 0,
      profile: "full",
      outliers: log.length,
    };
    const task = { kind: "dealt", skill: 3, index: 0, legs: log.length } as const;
    const results = [{ kind: "dealt", task, ok: true, log }] as const;
    const text = formatReport(buildReport(args, results, PLACEHOLDER_LADDER, GAME_CONTENT));
    expect(text).toMatch(/- Sticky Floor: skill 3 TOO MILD/);
    expect(text).toMatch(/- Last Call: skill 3 TOO HARSH/);
    expect(text).toMatch(/last-call .*~-\d/);
    expect(text).toMatch(/- Copycat: skill 3 TOO MILD/);
    expect(text).toMatch(/- Last Orders: skill 3 TOO HARSH/);
    for (const id of QUIRKS) expect(text).toMatch(new RegExp(`^${id} .*[+-]\\d`, "m"));
  });

  it("takes what only pays gold as a control, out of the middle and never flagged", () => {
    const controls = reportOf(madeUp(3000, {})).skills[0]?.items.filter((i) => i.control) ?? [];
    expect(controls.length).toBeGreaterThan(2);
    // Not one of them is a hazard, and none is an upgrade that touches the darts.
    const ids = controls.map((i) => i.id);
    for (const id of [...HAZARDS, "fat-wire", "deep-lungs", "last-call"]) {
      expect(ids).not.toContain(id);
    }
    const id = controls.find((i) => i.kind === "upgrade")?.id ?? "";
    expect(row(reportOf(madeUp(30_000, { [id]: 30 })), id).flag).toBeNull();
  });

  it("flags an upgrade that is made too strong in the game itself", () => {
    const FEW = ["fresh-flights", ...UPGRADES.filter((id) => id !== "fresh-flights").slice(0, 5)];
    // Fresh Flights that add 60 points to every dart until a finish is near.
    const content: ContentRegistry = {
      ...GAME_CONTENT,
      // Few enough upgrades that a small report can tell them apart.
      ofKind: (kind) =>
        GAME_CONTENT.ofKind(kind).filter((d) => kind !== "upgrade" || FEW.includes(d.id)),
      createEffect: (id, instanceId, numbers) =>
        id === "fresh-flights"
          ? {
              id: instanceId ?? id,
              priority: 0,
              initialState: null,
              scoreSteps: [180],
              scoreHit: (scored, { dart: { remaining } }) =>
                remaining > 180
                  ? { ...scored, hit: { ...scored.hit, score: scored.hit.score + 60 } }
                  : scored,
            }
          : GAME_CONTENT.createEffect(id, instanceId, numbers),
    };
    const legs = Array.from({ length: 500 }, (_, i) =>
      playDealt(dealtSeed("strong", 2, i), 2, { bot: "quick", content }),
    );
    const found = row(reportOf(legs, content), "fresh-flights");
    expect(found.lift).toBeGreaterThan(SURE * (found.standardError ?? 0));
    expect(found.lift).toBeGreaterThan(FAR_POINTS);
    expect(found.flag).toBe("high");
  });

  it("prints in the report, with its rule, its outliers and the legs it needs", () => {
    const log = madeUp(20_000, { "fat-wire": 25 });
    const args: SimArgs = {
      runs: 0,
      skills: [3],
      seed: "x",
      probes: 0,
      profile: "full",
      outliers: log.length,
    };
    const task = { kind: "dealt", skill: 3, index: 0, legs: log.length } as const;
    const results = [{ kind: "dealt", task, ok: true, log }] as const;
    const text = formatReport(buildReport(args, results, PLACEHOLDER_LADDER, GAME_CONTENT));
    expect(text).toContain(`more than ${FAR_POINTS} legs in 100 and more than ${SURE} standard`);
    expect(text).toMatch(/Outliers \(1\):\n- Fat Wire: skill 3 TOO STRONG/);
    expect(text).toContain("Legs a skill for a standard error of 1");
    expect(text).toContain(`This report had ${log.length}`);
    expect(text).not.toContain("== Skill 3");
  });
});
