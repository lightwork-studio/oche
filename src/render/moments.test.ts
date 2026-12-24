import { describe, expect, it } from "vitest";
import { REACTION_SOUND_MS } from "../audio/cues";
import { checkoutSolver } from "../core/ai/checkout";
import { createBoardGeometry, NO_MODIFIERS } from "../core/board/geometry";
import type { Hit } from "../core/board/hit-test";
import { GAME_CONTENT } from "../core/content/game";
import { createPipeline } from "../core/effects/pipeline";
import {
  DEFAULT_PLAY_TIMING,
  HUMAN_SEAT,
  type PlayConfig,
  type PlayEvent,
  type PlayState,
  startPlay,
  stepPlay,
} from "../core/play/play";
import { createRng } from "../core/rng";
import { DEFAULT_THROW_PARAMS } from "../core/throw/thrower";
import type { Vec2 } from "../core/vec2";
import { boardOnShow } from "./board/changeover";
import { REACTION_MS } from "./crowd/crowd-motion";
import { FANFARES } from "./crowd/fanfare";
import {
  BOSS_BEATEN_REACTION,
  CROWD_REACTIONS,
  cuesFor,
  NO_CUES,
  RUN_WON_REACTION,
  withBossBeaten,
  withRunWon,
} from "./juice";
import { createMoments, type Moments, PUNCHES } from "./moments";

const STEP = 1000 / 60;
const BEDS = checkoutSolver(createBoardGeometry()).targets;

function bed(label: string): { aim: Vec2; hit: Hit } {
  const target = BEDS.find((t) => t.label === label);
  if (target === undefined) throw new Error(`no bed ${label}`);
  return target;
}

/** Four visits each: the player on 40, the other on 261, and the player to throw. */
const ON_40: readonly Hit[] = ["T20 T20 T20", "T20 T20 S20", "T20 S20 S1", "S20 S20 S20"].flatMap(
  (visit) => `${visit} S20 S20 S20`.split(" ").map((code) => bed(code).hit),
);

/** A leg whose two players never miss, with its moments. Both are played by the test. */
class Game {
  state: PlayState;
  readonly moments: Moments = createMoments();
  readonly config: PlayConfig;
  readonly rng = createRng("moments");
  events: PlayEvent[] = [];

  constructor(
    darts: readonly Hit[] = [],
    you = 0,
    upgrades: readonly string[] = [],
    match: PlayConfig["match"] = {},
  ) {
    this.config = {
      effects: createPipeline(upgrades.map((id) => GAME_CONTENT.createEffect(id))),
      board: NO_MODIFIERS,
      throw: {
        ...DEFAULT_THROW_PARAMS,
        sway: { ...DEFAULT_THROW_PARAMS.sway, amplitudeMm: 0 },
        scatterMm: 0,
      },
      seats: [HUMAN_SEAT, HUMAN_SEAT],
      match,
      ...DEFAULT_PLAY_TIMING,
      visitTimeMs: 1e9,
    };
    this.you = you;
    this.state = startPlay(this.config, this.rng, darts);
  }

  /** The seat of the player whose crowd it is. */
  readonly you: number;

  step(aim: Vec2 | null = null, thrown = false, playsOn = thrown): void {
    this.moments.step(STEP, playsOn);
    const step = stepPlay(
      this.state,
      this.config,
      { aim, breathe: false, throw: thrown, rematch: false },
      STEP,
      this.rng,
    );
    this.state = step.state;
    this.events.push(...step.events);
    // The events name the seats. The one that isn't the player's is an opponent to the juice.
    const seats = this.config.seats.map((seat, i) =>
      i === this.you
        ? seat
        : { kind: "ai" as const, name: "Them", profile: { average: 60, checkoutRate: 0.3 } },
    );
    const over = step.events.some((e) => e.type === "legOver");
    const cues = cuesFor(step.events, seats);
    this.moments.watch({
      state: this.state,
      config: this.config,
      events: step.events,
      cues: over && this.wins ? withRunWon(cues) : over && this.boss ? withBossBeaten(cues) : cues,
      yours: this.state.turn === this.you,
      runWon: over && this.wins,
      bossBeaten: over && this.boss,
      aspect: this.aspect,
    });
  }

  /** The window's shape. */
  aspect = 16 / 9;

  /** Whether the leg wins its winner the run. */
  wins = false;

  /** Whether it is a boss's leg, and the winner's run goes on. */
  boss = false;

  wait(ms: number): void {
    for (let t = 0; t < ms - 1e-9; t += STEP) this.step();
  }

  /** Throws at `label`, or at `aim` instead, and stops on the step the dart lands. */
  throwAt(label: string, aim: Vec2 = bed(label).aim): void {
    while (this.state.phase !== "aiming") this.step();
    this.step(aim);
    const landed = (): number => this.events.filter((e) => e.type === "landed").length;
    const before = landed();
    this.step(null, true);
    while (landed() === before) this.step();
  }

  /** The crowd's latest reaction. */
  get newest() {
    return this.moments.crowd.mood.reactions.at(-1);
  }

  get camera() {
    return this.moments.summary(false).camera;
  }
}

const maximum = (you = 0): Game => {
  const game = new Game([], you);
  for (let i = 0; i < 3; i++) game.throwAt("T20");
  return game;
};

describe("the big moments", () => {
  it("does nothing special for a dart like any other, but the crowd is there", () => {
    const game = new Game();
    game.throwAt("S5");
    game.wait(500);
    expect(game.moments.summary(false)).toMatchObject({
      camera: null,
      crowd: { reaction: null },
      fanfares: [],
    });
    expect(game.moments.summary(false).crowd.energy).toBeGreaterThan(0);
  });

  it("punches in on the third treble of a 180, with the cheer the sound plays and a fanfare", () => {
    const game = maximum();
    expect(game.newest).toEqual({ ...CROWD_REACTIONS.maximum.you, ageMs: 0, endingMs: null });
    expect(game.moments.crowd.fanfares).toEqual([{ kind: "maximum", ageMs: 0 }]);
    game.wait(200);
    expect(game.camera?.kind).toBe("punch");
    expect(game.camera?.by).toBeCloseTo(PUNCHES.maximum.you.by, 6);
    const { landing } = game.state.darts[2] ?? {};
    expect(game.camera?.about.x).toBeCloseTo(landing?.x ?? Number.NaN, 6);
    expect(game.camera?.about.y).toBeCloseTo(landing?.y ?? Number.NaN, 6);
    // It is over before anybody aims again, and the rest after its own time.
    while (game.state.phase === "visit-over") {
      expect(game.state.phaseMs).toBeLessThanOrEqual(DEFAULT_PLAY_TIMING.visitPauseMs);
      game.step();
    }
    expect(game.camera).toBeNull();
    game.wait(Math.max(REACTION_MS.cheer, FANFARES.maximum.ms));
    expect(game.moments.summary(false)).toMatchObject({ crowd: { reaction: null }, fanfares: [] });
  });

  it("punches in on the dart that made the 180, wherever the darts after it went", () => {
    for (const fourth of ["MISS", "S3", "T20"]) {
      const game = new Game([], 0, [], { visitDarts: [4, 3] });
      for (let i = 0; i < 3; i++) game.throwAt("T20");
      // Nothing yet, or the player would aim the fourth through a punch-in.
      expect(game.camera, fourth).toBeNull();
      if (fourth === "MISS") game.throwAt("D20", { x: 0, y: 230 });
      else game.throwAt(fourth);
      game.wait(200);
      expect(game.camera?.kind, fourth).toBe("punch");
      const { landing } = game.state.darts[2] ?? {};
      expect(game.camera?.about.x, fourth).toBeCloseTo(landing?.x ?? Number.NaN, 6);
      expect(game.camera?.about.y, fourth).toBeCloseTo(landing?.y ?? Number.NaN, 6);
    }
  });

  it("makes less of the opponent's 180: a smaller punch-in, applause, and nothing in the air", () => {
    const game = maximum(1);
    expect(game.newest?.kind).toBe("applause");
    expect(game.moments.crowd.fanfares).toEqual([]);
    game.wait(250);
    expect(game.camera?.by).toBeGreaterThan(1.05);
    expect(game.camera?.by).toBeLessThan((PUNCHES.maximum.you.by + 1) / 2);
  });

  it("pushes in slowly on the double once two darts are left for it, and lets go when it's gone", () => {
    const game = new Game(ON_40);
    // 40 takes one dart, but there are three for it.
    game.wait(1000);
    expect(game.camera).toBeNull();
    expect(game.moments.summary(false).crowd.lean).toBeGreaterThan(0.85);
    game.throwAt("S20");
    game.wait(2500);
    const { camera } = game;
    expect(camera?.kind).toBe("push");
    expect(camera?.by).toBeGreaterThan(1.03);
    expect(camera?.by).toBeLessThan(1.06);
    expect(camera?.about.x).toBeCloseTo(bed("D10").aim.x, 6);
    // Halving it moves the finish, and the camera with it.
    game.throwAt("S10");
    game.wait(6000);
    expect(game.camera?.about.x).toBeCloseTo(bed("D5").aim.x, 6);
    // The last dart leaves no more to come: out, softly.
    game.throwAt("S5");
    expect(game.camera?.by).toBeGreaterThan(1.05);
    game.wait(500);
    expect(game.camera).toBeNull();
  });

  it("leaves the camera where it is on a double in a window as narrow as 4:3", () => {
    const game = new Game(ON_40);
    game.aspect = 4 / 3;
    game.throwAt("S20");
    game.wait(3000);
    expect(game.camera).toBeNull();
    // The crowd still holds its breath.
    expect(game.moments.summary(false).crowd.lean).toBeCloseTo(1, 1);
  });

  it("is at rest while the board changes to the other player's rings and back", () => {
    // The player's own board has wider doubles than the opponent's.
    const game = new Game(ON_40, 0, ["wide-lane"]);
    let changing = 0;
    const kinds = new Set<string>();
    const wait = (ms: number): void => {
      for (let t = 0; t < ms; t += STEP) {
        game.step();
        if (game.camera !== null) kinds.add(game.camera.kind);
        if (boardOnShow(game.state, false).share === 1) continue;
        changing++;
        expect(game.camera).toBeNull();
      }
    };
    // The push-in is all the way in for the last dart, which misses. Then the opponent's 180.
    for (const label of ["S20", "S10", "S5", "T20", "T20", "T20"]) {
      game.throwAt(label);
      wait(label === "S20" || label === "S10" ? 6000 : 2000);
    }
    expect(kinds).toEqual(new Set(["push", "home", "punch"]));
    expect(game.state.turn).toBe(0);
    // Both ways, a third of a second each.
    expect(changing).toBeGreaterThan(30);
  });

  it("holds the push-in while the dart flies, and punches in from there when it goes in", () => {
    const game = new Game(ON_40);
    game.throwAt("S20");
    game.wait(5500);
    const before = game.camera?.by ?? 0;
    game.step(bed("D10").aim);
    game.step(null, true);
    expect(game.state.phase).toBe("flight");
    game.wait(100);
    expect(game.camera?.by).toBeCloseTo(before, 3);
    while (game.state.phase === "flight") game.step();
    expect(game.camera).toMatchObject({ kind: "punch" });
    expect(game.camera?.by).toBeCloseTo(before, 3);
    expect(game.moments.crowd.fanfares.map((f) => f.kind)).toEqual(["checkout"]);
    expect(game.newest?.kind).toBe("cheer");
    game.wait(300);
    expect(game.camera?.by).toBeCloseTo(PUNCHES.checkout.you.by, 6);
  });

  it("doesn't push in for the opponent's finish, but the crowd leans in", () => {
    const game = new Game(ON_40, 1);
    game.throwAt("S20");
    game.wait(3000);
    expect(game.camera).toBeNull();
    expect(game.moments.summary(false).crowd.lean).toBeCloseTo(1, 1);
  });

  it("groans at a bust, with no camera move and nothing in the air", () => {
    const game = new Game(ON_40);
    game.throwAt("T20");
    expect(game.newest).toEqual({ ...CROWD_REACTIONS.bust.you, ageMs: 0, endingMs: null });
    game.wait(100);
    expect(game.moments.summary(false)).toMatchObject({ camera: null, fanfares: [] });
  });

  it("cheers again and fills the air when the leg wins the run, on top of the checkout's", () => {
    for (const wins of [true, false]) {
      const game = new Game(ON_40);
      game.wins = wins;
      game.throwAt("D20");
      while (!game.events.some((e) => e.type === "legOver")) game.step();
      expect(game.moments.crowd.fanfares.map((f) => f.kind)).toEqual(
        wins ? ["checkout", "run"] : ["checkout"],
      );
      if (wins) {
        expect(game.newest).toEqual({ ...RUN_WON_REACTION, ageMs: 0, endingMs: null });
      } else {
        expect(game.newest?.ageMs).toBeGreaterThan(1000);
      }
      // The camera is home before the result card is up.
      expect(game.camera).toBeNull();
    }
    expect(withRunWon(NO_CUES)).toEqual({ ...NO_CUES, crowd: RUN_WON_REACTION });
  });

  it("goes home at once when the player clicks on through a punch-in", () => {
    const game = maximum();
    game.wait(200);
    game.step(null, false, true);
    game.wait(170);
    expect(game.camera).toBeNull();
    // The crowd goes on cheering.
    expect(game.newest?.kind).toBe("cheer");
  });

  it("keeps the camera still with reduced motion, whatever happens", () => {
    const game = maximum();
    for (let i = 0; i < 60; i++) {
      expect(game.moments.zoom(true)).toBeNull();
      expect(game.moments.summary(true).camera).toBeNull();
      game.step();
    }
    expect(game.moments.summary(true).crowd.reaction).toBe("cheer");
  });

  it("lets a finish go behind a screen, and starts a new leg with nothing left over", () => {
    const game = new Game(ON_40);
    game.throwAt("S20");
    game.wait(3000);
    for (let i = 0; i < 120; i++) {
      game.moments.step(STEP, false);
      game.moments.wait();
    }
    expect(game.camera).toBeNull();
    expect(game.moments.summary(false).crowd.lean).toBeLessThan(0.05);

    const won = maximum();
    won.wait(100);
    won.moments.reset();
    expect(won.moments.summary(false)).toMatchObject({ camera: null, fanfares: [] });
  });

  it("breaks the crowd's reaction off once when it is hushed, and says so", () => {
    const game = maximum();
    game.wait(300);
    expect(game.moments.hush()).toBe(true);
    expect(game.moments.summary(false).crowd.reaction).toBeNull();
    expect(game.moments.hush()).toBe(false);
    // They let go of it rather than drop it.
    expect(game.moments.crowd.mood.reactions).toHaveLength(1);
    game.wait(1000);
    expect(game.moments.crowd.mood.reactions).toEqual([]);
    expect(createMoments().hush()).toBe(false);
  });

  it("hushes a reaction for as long as it is heard, also when it is no longer seen", () => {
    for (const you of [0, 1]) {
      const kind = you === 0 ? "cheer" : "applause";
      const heard = REACTION_SOUND_MS[kind];
      expect(REACTION_MS[kind]).toBeLessThan(heard);
      const game = maximum(you);
      expect(game.newest?.kind).toBe(kind);
      game.wait(REACTION_MS[kind] + 2 * STEP);
      expect(game.moments.summary(false).crowd.reaction).toBeNull();
      expect(game.moments.hush()).toBe(true);
      expect(game.moments.hush()).toBe(false);
      // Once the sound is over too, there is nothing to stop.
      const over = maximum(you);
      over.wait(heard + 2 * STEP);
      expect(over.moments.hush()).toBe(false);
    }
  });

  it("lets a fanfare finish when another of its kind starts, and plays the next one after it", () => {
    const moments = createMoments();
    const wait = (ms: number): void => {
      for (let t = 0; t < ms; t += STEP) moments.step(STEP, false);
    };
    moments.celebrate("run");
    wait(2000);
    const before = moments.crowd.fanfares;
    expect(before[0]?.ageMs).toBeGreaterThan(1900);
    moments.celebrate("run");
    expect(moments.crowd.fanfares).toEqual(before);
    // Another kind still starts at once.
    moments.celebrate("maximum");
    expect(moments.crowd.fanfares).toEqual([...before, { kind: "maximum", ageMs: 0 }]);
    wait(FANFARES.run.ms - 2000);
    expect(moments.crowd.fanfares).toEqual([]);
    moments.celebrate("run");
    expect(moments.crowd.fanfares).toEqual([{ kind: "run", ageMs: 0 }]);
  });

  it("celebrates a beaten boss bigger than any other leg, and smaller than a won run", () => {
    const game = new Game(ON_40);
    game.boss = true;
    game.throwAt("D20");
    while (!game.events.some((e) => e.type === "legOver")) game.step();
    expect(game.moments.crowd.fanfares.map((f) => f.kind)).toEqual(["checkout", "boss"]);
    expect(game.newest).toEqual({ ...BOSS_BEATEN_REACTION, ageMs: 0, endingMs: null });
    expect(withBossBeaten(NO_CUES)).toEqual({
      ...NO_CUES,
      sounds: [{ name: "boss-beaten" }],
      crowd: BOSS_BEATEN_REACTION,
    });
    const { checkout, boss, run } = FANFARES;
    for (const size of ["pieces", "ms", "light"] as const) {
      expect(boss[size]).toBeGreaterThan(checkout[size]);
      expect(boss[size]).toBeLessThan(run[size]);
    }
  });
});
