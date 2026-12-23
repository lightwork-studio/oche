import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { drawHazards, PLACEHOLDER_LADDER, venueOf } from "../content/ladder";
import { VENUE_HAZARD_CONTENT } from "../content/venue-hazards";
import { checksumOf } from "../save-file";
import { autoplayInput } from "./autoplay";
import { type RunState, startRun } from "./run";
import { decodeRunSave, encodeRunSave, SAVE_FORMAT, SAVE_VERSION } from "./save";
import { type RunSession, resumeRunSession } from "./session";

/**
 * The venues' own hazards came without a new save version: a save from before them goes on with the
 * hazards it had, and a leg with any of them saves and picks up at any point.
 */

const LADDER = PLACEHOLDER_LADDER;
const OPTIONS = { ladder: LADDER } as const;
const STEP = 1000 / 60;
/** Mid-leg on the spinning board, saved by the game before the venues had hazards of their own. */
const BEFORE = readFileSync(new URL("./fixtures/run-v10.save", import.meta.url), "utf8");
const OLD = ["spinning-board", "shrinking-bull", "power-cut", "sticky-floor", "shuffled-numbers"];

function playOn(session: RunSession, steps: number): void {
  for (let i = 0; i < steps; i++) session.step(autoplayInput(session), STEP);
}

/** A leg at the venue that has `hazard`, played with it. */
function legWith(hazard: string): RunSession {
  const leg = LADDER.legs.findIndex((_, i) => venueOf(LADDER, i).hazards?.pool.includes(hazard));
  const won = { won: true, darts: 15, scored: 501, bestVisit: 140, checkout: 40, tally: null };
  const run: RunState = {
    ...startRun(`saved-${hazard}`, LADDER),
    leg,
    results: Array.from({ length: leg }, () => won),
    hazards: [hazard],
    deal: null,
    choice: null,
  };
  return resumeRunSession({ run, leg: null }, OPTIONS);
}

/** `text` with its data changed, under a checksum that matches. */
function changed(text: string, change: (data: ReturnType<typeof JSON.parse>) => void): string {
  const { data } = JSON.parse(text);
  change(data);
  const checksum = checksumOf(SAVE_FORMAT, SAVE_VERSION, JSON.stringify(data));
  return JSON.stringify({ format: SAVE_FORMAT, version: SAVE_VERSION, checksum, data });
}

describe("a save from before the venues' own hazards", () => {
  it("is of the version the game still writes, and goes on with the hazards it had", () => {
    const raw = JSON.parse(BEFORE);
    expect(raw.version).toBe(SAVE_VERSION);
    const { hazards } = raw.data.run;
    expect(hazards.length).toBeGreaterThan(0);
    for (const id of hazards) expect([...OLD, "last-call"]).toContain(id);
    // Nothing is migrated. Its leg was dealt from other tables than today's, so it is no longer held
    // to a deal it can't repeat, and is otherwise loaded as it says.
    const save = decodeRunSave(BEFORE, LADDER);
    expect(save).toEqual({ ...raw.data, run: { ...raw.data.run, deal: null } });
    const session = resumeRunSession(save, OPTIONS);
    expect(session.config.hazards?.map((h) => h.id)).toEqual(hazards);
    expect(session.state.effects).toEqual(raw.data.leg.play.effects);
    for (let i = 0; i < 60_000 && !session.between; i++) {
      expect(session.config.hazards?.map((h) => h.id)).toEqual(hazards);
      playOn(session, 1);
    }
    // It is won, and the leg after it is dealt from today's pools.
    expect(session.run.results.at(-1)?.won).toBe(true);
    expect(session.run.hazards).toEqual(drawHazards(LADDER, session.run.seed, session.run.leg));
  });
});

describe("a leg with a venue's own hazard", { timeout: 60_000 }, () => {
  it.each(VENUE_HAZARD_CONTENT.map((d) => d.id).filter((id) => id !== "spotlight"))(
    "%s: saves mid-visit and plays on as if it hadn't been",
    (id) => {
      const session = legWith(id);
      let saves = 0;
      let deepest = 0;
      for (let i = 0; i < 40; i++) {
        playOn(session, 97);
        if (session.between) break;
        const text = encodeRunSave(session.save());
        const again = resumeRunSession(decodeRunSave(text, LADDER), OPTIONS);
        expect(again.state).toEqual(session.state);
        expect(encodeRunSave(again.save())).toBe(text);
        const state = session.state.effects[id] as { level: number };
        deepest = Math.max(deepest, state.level);
        saves++;
        if (i % 10 !== 5) continue;
        // The two go on alike, dart for dart.
        const twin = resumeRunSession(decodeRunSave(text, LADDER), OPTIONS);
        playOn(twin, 97);
        playOn(again, 97);
        expect(twin.state).toEqual(again.state);
      }
      expect(saves).toBeGreaterThan(10);
      expect(deepest).toBeGreaterThan(0);
    },
  );

  it("heavy swell: keeps how far the board had swung with each dart, within what a swell can do", () => {
    const session = legWith("heavy-swell");
    const swung = () => session.state.darts.some((d) => d.stuck && d.shift !== undefined);
    for (let i = 0; i < 20_000 && !swung(); i++) playOn(session, 1);
    const text = encodeRunSave(session.save());
    const load = (saved: string) => resumeRunSession(decodeRunSave(saved, LADDER), OPTIONS);
    expect(load(text).state.darts).toEqual(session.state.darts);
    const put = (shift: unknown) => changed(text, (d) => (d.leg.play.darts[0].shift = shift));
    expect(() => load(put({ x: 73, y: 0 }))).toThrow(/shift\.x/);
    // The board heaves up and down 0.3 of as far as it swings across.
    for (const y of [21.5, -21.5]) expect(() => load(put({ x: 72, y }))).not.toThrow();
    for (const y of [21.7, -21.7]) expect(() => load(put({ x: 0, y }))).toThrow(/shift\.y/);
    expect(() => load(put({ x: "far", y: 0 }))).toThrow(/shift/);
    // A dart without one is fine at any level.
    const plain = changed(text, (d) => delete d.leg.play.darts[0].shift);
    expect(() => load(plain)).not.toThrow();
  });

  it("refuses a dart from a swinging board while the swell hasn't built up", () => {
    const session = legWith("heavy-swell");
    const stuck = () => session.state.darts.some((d) => d.stuck);
    for (let i = 0; i < 20_000 && !stuck(); i++) playOn(session, 1);
    expect(session.state.inForce).toMatchObject({ "heavy-swell": { level: 0 } });
    const text = encodeRunSave(session.save());
    const load = (saved: string) => resumeRunSession(decodeRunSave(saved, LADDER), OPTIONS);
    expect(load(text).state.darts).toEqual(session.state.darts);
    const swung = changed(text, (d) => (d.leg.play.darts[0].shift = { x: 5, y: 1 }));
    expect(() => load(swung)).toThrow(/swell hasn't built up/);
  });

  it("refuses a dart from a swinging board in a leg without a swell", () => {
    const text = changed(BEFORE, (d) => {
      const { darts } = d.leg.play;
      expect(darts.length).toBeGreaterThan(0);
      darts[0].shift = { x: 5, y: 1 };
    });
    expect(() => resumeRunSession(decodeRunSave(text, LADDER), OPTIONS)).toThrow(/has no swell/);
  });
});
