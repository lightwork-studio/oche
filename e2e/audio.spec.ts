import { readdirSync } from "node:fs";
import type { Page } from "@playwright/test";
import type { SoundCue } from "../src/audio/cues";
import { CEILING, DUCKS } from "../src/audio/engine";
import type { VenueId } from "../src/render/venue";
import type { AudioMeasure, AudioRequest } from "../src/testing/audio-lab";
import { PRODUCTION_DIR } from "./paths";
import { PRODUCTION_PORT } from "./ports";
import {
  advance,
  expect,
  pickStyle,
  readState,
  scenarioUrl,
  sendInput,
  test,
  waitForReady,
} from "./support";

/**
 * The sound, measured: the first half renders the game's own mixer offline (`renderAudio`) and
 * looks at what would reach the speakers, the second plays it live in the page. Tests mute the
 * browser, so nobody hears any of it.
 */

const VENUES: readonly VenueId[] = ["back-room", "harbour-bar", "ski-lodge", "league-final"];
const FULL = { volume: 100, effects: 100, music: 100, crowd: 100 };
/** The audio lab's window, in seconds (`WINDOW_S`). */
const WINDOW_S = 0.05;

function render(page: Page, request: AudioRequest): Promise<AudioMeasure> {
  return page.evaluate((r) => {
    if (!window.__oche) throw new Error("no test hook on this page");
    return window.__oche.renderAudio(r);
  }, request);
}

function windows(values: readonly number[], from: number, to: number): readonly number[] {
  return values.slice(Math.round(from / WINDOW_S), Math.round(to / WINDOW_S));
}

/** The level between two times, in decibels under full scale. */
function level(sound: AudioMeasure, from: number, to: number): number {
  const part = windows(sound.rms, from, to);
  const mean = part.reduce((sum, x) => sum + x * x, 0) / part.length;
  return 10 * Math.log10(Math.max(mean, 1e-20));
}

/** The loudest moment between two times, in decibels under full scale. */
function loudest(sound: AudioMeasure, from: number, to: number): number {
  return 20 * Math.log10(Math.max(...windows(sound.rms, from, to), 1e-10));
}

function steepest(sound: AudioMeasure, from: number, to: number): number {
  return Math.max(...windows(sound.step, from, to));
}

const SILENT_DB = -90;
/** The page tells the audio where the player is as it draws, and a busy software GPU can stall. */
const FRAME_WAIT_MS = 30_000;

test.describe("the mixer, rendered offline", () => {
  // Making half a minute of music takes a slow machine a while.
  test.describe.configure({ timeout: 180_000 });

  test.beforeEach(async ({ page }) => {
    await page.goto(scenarioUrl("board-default", "1"));
    await waitForReady(page);
  });

  test("gives effects, music and crowd each their own volume, and mute silences them all", async ({
    page,
  }) => {
    const sources = {
      effects: { events: [{ at: 1, cue: { name: "thunk", ring: "treble", dart: 0 } }] },
      music: { music: { venue: "back-room", from: 1, count: 1 } },
      crowd: { bed: "back-room", crowd: 1, events: [{ at: 1, react: { kind: "cheer", size: 1 } }] },
    } as const satisfies Record<string, Partial<AudioRequest>>;
    for (const [channel, source] of Object.entries(sources)) {
      const heard = async (settings: Partial<Record<string, number | boolean>>) =>
        loudest(await render(page, { seconds: 4, ...source, settings }), 0, 4);
      const normal = await heard({});
      expect(normal, channel).toBeGreaterThan(-40);
      // Its own slider and the master turn it down, all the way to nothing.
      expect(await heard({ [channel]: 0 }), `${channel} at 0`).toBeLessThan(SILENT_DB);
      expect(await heard({ volume: 0 }), `${channel}, master at 0`).toBeLessThan(SILENT_DB);
      expect(await heard({ muted: true }), `${channel}, muted`).toBeLessThan(SILENT_DB);
      const half = { effects: 50, music: 35, crowd: 40 }[channel] ?? 0;
      expect(normal - (await heard({ [channel]: half })), `${channel} halved`).toBeGreaterThan(8);
      // The other two do nothing to it.
      const others = ["effects", "music", "crowd"].filter((c) => c !== channel);
      const alone = await heard(Object.fromEntries(others.map((c) => [c, 0])));
      expect(alone, `${channel} alone`).toBeCloseTo(normal, 1);
    }
  });

  test("never clips, not even with everything at once at full volume", async ({ page }) => {
    const cues: readonly SoundCue[] = [
      { name: "checkout" },
      { name: "maximum" },
      { name: "bust" },
      { name: "gold" },
      { name: "time-up" },
      { name: "thunk", ring: "single", dart: 0 },
      { name: "thunk", ring: "treble", dart: 0 },
      { name: "thunk", ring: "bull", dart: 0 },
      { name: "thunk", ring: "miss", dart: 0 },
    ];
    const pile = await render(page, {
      seconds: 5,
      settings: FULL,
      crowd: 1,
      bed: "league-final",
      music: { venue: "league-final", from: 1, count: 1 },
      events: [
        ...cues.flatMap((cue) => [1, 1, 1].map((at) => ({ at, cue }))),
        { at: 1, react: { kind: "cheer", size: 1 } },
        { at: 1, react: { kind: "groan", size: 1 } },
      ],
    });
    expect(pile.peak).toBeGreaterThan(0.5);
    expect(pile.peak).toBeLessThanOrEqual(CEILING + 1e-3);

    // The biggest moment there really is, at full volume, keeps well clear of the ceiling.
    const moment = await render(page, {
      seconds: 5,
      settings: FULL,
      crowd: 1,
      bed: "league-final",
      music: { venue: "league-final", from: 1, count: 1 },
      events: [
        { at: 1, cue: { name: "thunk", ring: "treble", dart: 2 } },
        { at: 1, cue: { name: "maximum" } },
        { at: 1, duck: DUCKS.maximum ?? { to: 1, hold: 0 } },
        { at: 1, cue: { name: "gold" } },
        { at: 1, react: { kind: "cheer", size: 1 } },
      ],
    });
    expect(moment.peak).toBeLessThan(0.92);
  });

  test("fades a cheer out when it is broken off, without a click, and no later one", async ({
    page,
  }) => {
    const cheer = { at: 1, react: { kind: "cheer", size: 1 } } as const;
    const again = { at: 3.5, react: { kind: "cheer", size: 1 } } as const;
    const whole = await render(page, { seconds: 5, events: [cheer, again] });
    const broken = await render(page, {
      seconds: 5,
      events: [cheer, { at: 1.6, hush: true }, again],
    });
    expect(level(broken, 1, 1.6)).toBeCloseTo(level(whole, 1, 1.6), 1);
    expect(level(whole, 2.2, 2.6)).toBeGreaterThan(-40);
    expect(level(broken, 2.2, 2.6)).toBeLessThan(level(whole, 2.2, 2.6) - 30);
    expect(level(broken, 2.8, 3.4)).toBeLessThan(SILENT_DB);
    expect(steepest(broken, 1.6, 3.4)).toBeLessThanOrEqual(steepest(whole, 1, 3.4) * 1.05);
    expect(level(broken, 3.7, 4.5)).toBeGreaterThan(-40);
  });

  test("loops every venue's music without a gap or a click, under the effects", async ({
    page,
  }) => {
    const thunk = await render(page, {
      seconds: 1,
      events: [{ at: 0.2, cue: { name: "thunk", ring: "single", dart: 0 } }],
    });
    for (const venue of VENUES) {
      const music = await render(page, {
        seconds: 40,
        // Counting on from the last part of the loop into the first of the next.
        music: {
          venue,
          from: { "back-room": 15, "harbour-bar": 15, "ski-lodge": 13, "league-final": 11 }[venue],
          count: 2,
        },
      });
      const seam = music.parts[1] ?? 0;
      const end = seam * 2;
      expect(seam).toBeGreaterThan(10);
      expect(end).toBeLessThan(40);
      // No jump at the seam past what the music itself does, and no hole.
      expect(steepest(music, seam - 0.1, seam + 0.1), venue).toBeLessThanOrEqual(
        steepest(music, 1, end) + 1e-9,
      );
      for (let at = seam - 1; at < seam + 1; at += 0.2) {
        expect(level(music, at, at + 0.2), `${venue} at the seam`).toBeGreaterThan(-60);
      }
      // As loud on both sides of it, give or take the tune.
      const [before, after] = [level(music, 1, seam), level(music, seam, end)];
      expect(Math.abs(before - after), venue).toBeLessThan(8);
      expect(loudest(thunk, 0, 1) - before, `a thunk over the ${venue} music`).toBeGreaterThan(8);
    }
  });

  test("ducks the music for a big moment and lets it back", async ({ page }) => {
    const music = { venue: "league-final", from: 1, count: 1 } as const;
    const plain = await render(page, { seconds: 12, music });
    for (const cue of ["checkout", "maximum", "bust", "time-up"] as const) {
      const duck = DUCKS[cue];
      if (duck === undefined) throw new Error(`${cue} doesn't duck the music`);
      const ducked = await render(page, { seconds: 12, music, events: [{ at: 3, duck }] });
      const change = (from: number, to: number) => level(ducked, from, to) - level(plain, from, to);
      expect(change(0, 3), `${cue}, before`).toBeCloseTo(0, 1);
      const under = change(3.2, 3 + duck.hold);
      expect(under, `${cue}, during`).toBeLessThan(-5);
      expect(under, `${cue}, during`).toBeCloseTo(20 * Math.log10(duck.to), -1);
      expect(change(10, 12), `${cue}, after`).toBeCloseTo(0, 0);
    }
  });

  test("steps back in the menus and further in a pause, and changes without a click", async ({
    page,
  }) => {
    const base = {
      seconds: 12,
      music: { venue: "harbour-bar", from: 1, count: 1 },
      bed: "harbour-bar",
      crowd: 1,
    } as const;
    const play = await render(page, base);
    const calm = await render(page, { ...base, mood: "calm" });
    const paused = await render(page, { ...base, mood: "paused" });
    expect(level(play, 1, 11) - level(calm, 1, 11)).toBeGreaterThan(3);
    expect(level(calm, 1, 11) - level(paused, 1, 11)).toBeGreaterThan(5);
    expect(level(paused, 1, 11)).toBeGreaterThan(SILENT_DB);

    const moved = await render(page, {
      ...base,
      events: [
        { at: 2, mood: "calm" },
        { at: 4, mood: "play" },
        { at: 6, mood: "paused" },
        { at: 8, mood: "play" },
        { at: 9, settings: { music: 10, crowd: 100 } },
        { at: 9.5, settings: { music: 70, crowd: 80 } },
        { at: 10, crowd: 0 },
      ],
    });
    expect(steepest(moved, 1, 11)).toBeLessThan(steepest(play, 1, 11) * 1.5);
  });

  test("fills the room with the crowd meter, and hears its cheers over a full house", async ({
    page,
  }) => {
    for (const venue of VENUES) {
      const [empty, half, full] = await Promise.all(
        [0, 0.5, 1].map((crowd) => render(page, { seconds: 6, bed: venue, crowd })),
      );
      if (!empty || !half || !full) throw new Error("not rendered");
      expect(level(empty, 2, 6), venue).toBeGreaterThan(-55);
      expect(level(half, 2, 6) - level(empty, 2, 6), venue).toBeGreaterThan(1);
      expect(level(full, 2, 6) - level(half, 2, 6), venue).toBeGreaterThan(1);
      const cheered = await render(page, {
        seconds: 6,
        bed: venue,
        crowd: 1,
        events: [{ at: 2, react: { kind: "cheer", size: 1 } }],
      });
      expect(loudest(cheered, 2, 5) - loudest(full, 2, 5), venue).toBeGreaterThan(5);
    }
  });

  test("records a request as a WAV file that holds what the mixer measured", async ({ page }) => {
    const request: AudioRequest = {
      seconds: 2,
      events: [{ at: 1, cue: { name: "thunk", ring: "treble", dart: 0 } }],
    };
    const wav = Buffer.from(
      await page.evaluate((r) => window.__oche?.recordAudio(r) ?? "", request),
      "base64",
    );
    expect(wav.toString("latin1", 0, 4)).toBe("RIFF");
    expect(wav.toString("latin1", 8, 16)).toBe("WAVEfmt ");
    expect([wav.readUInt16LE(22), wav.readUInt32LE(24), wav.readUInt16LE(34)]).toEqual([
      2, 48_000, 16,
    ]);
    expect(wav.length).toBe(44 + 2 * 48_000 * 4);
    const peak = (fromS: number, toS: number): number => {
      let top = 0;
      for (let at = 44 + fromS * 48_000 * 4; at < 44 + toS * 48_000 * 4; at += 2) {
        top = Math.max(top, Math.abs(wav.readInt16LE(at)) / 0x7fff);
      }
      return top;
    };
    expect(peak(0, 0.9)).toBeLessThan(0.001);
    expect(peak(1, 2)).toBeCloseTo((await render(page, request)).peak, 3);
  });
});

/** Throws a dart at a board point, and waits until it has landed. */
async function throwAt(page: Page, point: { x: number; y: number }): Promise<void> {
  const at = await page.evaluate((p) => {
    if (!window.__oche) throw new Error("no test hook on this page");
    return window.__oche.boardToViewport(p);
  }, point);
  const before = (await readState(page)).game?.darts.length ?? 0;
  await sendInput(page, { type: "pointer-move", ...at });
  await advance(page, 400);
  await sendInput(page, { type: "pointer-down", ...at });
  await sendInput(page, { type: "pointer-up", ...at });
  await advance(page, 1000 / 60);
  for (let i = 0; i < 60; i++) {
    const { game } = await readState(page);
    if (game?.darts.length === before + 1 && game.phase !== "flight") return;
    await advance(page, 1000 / 60);
  }
  throw new Error("the dart didn't land");
}

/** Waits until the music and the crowd of `venue` play. */
async function playing(page: Page, venue: VenueId): Promise<void> {
  await expect
    .poll(
      async () => {
        const { audio } = await readState(page);
        return [
          audio.status,
          audio.music?.venue,
          audio.crowd,
          (audio.music?.parts.length ?? 0) > 1,
        ];
      },
      { timeout: 90_000 },
    )
    .toEqual(["running", venue, venue, true]);
}

test.describe("the sound in the game", () => {
  test("starts with the first click, plays the venue's music part on part, and follows the player", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await page.goto("/?seed=audio-e2e");
    await waitForReady(page);
    expect((await readState(page)).audio).toMatchObject({
      status: "waiting",
      scene: { venue: "back-room", mood: "calm" },
      music: null,
      crowd: null,
    });
    await page.getByTestId("new-run").click();
    await pickStyle(page);
    await playing(page, "back-room");
    await advance(page, 100);
    const mood = async () => (await readState(page)).audio.scene?.mood;
    await expect.poll(mood, { timeout: FRAME_WAIT_MS }).toBe("play");
    const { audio, sounds } = await readState(page);
    expect(audio.ready).toBeGreaterThan(30);
    // Each part starts exactly where the one before it ends.
    const parts = audio.music?.parts ?? [];
    parts.slice(1).forEach((part, i) => {
      const last = parts[i];
      expect(part.at).toBeCloseTo((last?.at ?? 0) + (last?.seconds ?? 0), 6);
    });
    // The button was heard as the pointer reached it and as it was pressed.
    expect(sounds.map((s) => s.name).slice(0, 2)).toEqual(["hover", "press"]);

    await page.keyboard.press("Escape");
    await advance(page, 100);
    await expect.poll(mood, { timeout: FRAME_WAIT_MS }).toBe("paused");
  });

  test("falls silent while the page is hidden, and comes back with it", async ({ page }) => {
    test.setTimeout(150_000);
    await page.goto(scenarioUrl("run-start", "hidden"));
    await waitForReady(page);
    await page.mouse.click(640, 250);
    await playing(page, "back-room");
    const status = async () => (await readState(page)).audio.status;
    const hide = (hidden: boolean) =>
      page.evaluate((h) => {
        Object.defineProperty(document, "visibilityState", {
          configurable: true,
          get: () => (h ? "hidden" : "visible"),
        });
        document.dispatchEvent(new Event("visibilitychange"));
      }, hidden);
    await hide(true);
    await expect.poll(status, { timeout: FRAME_WAIT_MS }).toBe("suspended");
    await hide(false);
    await expect.poll(status, { timeout: FRAME_WAIT_MS }).toBe("running");
  });

  test("plays every board sound once per dart, a miss as what it hit in that venue", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const SINGLE_6 = { x: 57, y: 0 };
    const darts = {
      // The brick over the cabinet, and its oak.
      "back-room": [SINGLE_6, "stone", { x: 0, y: 320 }, "wood", { x: 260, y: -60 }],
      // The board's own number ring, and the enamel with the bulbs.
      "league-final": [SINGLE_6, "metal", { x: -60, y: 196 }, "metal", { x: 290, y: 0 }],
    } as const;
    for (const [venue, [single, first, one, second, two]] of Object.entries(darts)) {
      await page.goto(scenarioUrl(`venue-${venue}`, "1"));
      await waitForReady(page);
      await advance(page, 600);
      for (const at of [single, one, two]) await throwAt(page, at);
      const { game, sounds } = await readState(page);
      expect(
        game?.darts.map((d) => d.ring),
        venue,
      ).toEqual(["single", "miss", "miss"]);
      const board = sounds.filter((s) => s.name === "throw" || s.name === "thunk");
      expect(
        board.map((s) => [s.name, s.surface ?? s.ring ?? null]),
        venue,
      ).toEqual([
        ["throw", null],
        ["thunk", "single"],
        ["throw", null],
        ["thunk", first],
        ["throw", null],
        ["thunk", second],
      ]);
    }

    // On through the opponent's visits and the player's lost ones: still one of each for a dart.
    for (let i = 0; i < 60; i++) await advance(page, 1000);
    const { sounds } = await readState(page);
    const count = (name: string) => sounds.filter((s) => s.name === name).length;
    expect(count("throw")).toBeGreaterThan(6);
    expect(Math.abs(count("throw") - count("thunk"))).toBeLessThanOrEqual(1);
    const moments = sounds.map((s) => `${s.name} ${s.hazard ?? ""} at ${s.atMs}`);
    expect(moments.filter((m, i) => moments.indexOf(m) !== i)).toEqual([]);
  });

  test("a new run started right after a dart repeats no sound and loses none", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto(scenarioUrl("run-start", "hand"));
    await waitForReady(page);
    await advance(page, 600);
    // A sound of the leg: not the menus' and not the crowd's.
    const heard = async () =>
      (await readState(page)).sounds
        .filter((s) => s.name !== "hover" && s.name !== "press")
        .map((s) => s.name);
    // Quit while the bull's callout and hit-stop are still on.
    await throwAt(page, { x: 0, y: 0 });
    const before = await heard();
    expect(before).toEqual(["throw", "thunk", "gold"]);
    await page.keyboard.press("Escape");
    await advance(page, 20);
    for (const button of ["quit-to-menu", "new-run", "confirm-new-run"]) {
      await page.getByTestId(button).click({ timeout: FRAME_WAIT_MS });
      await advance(page, 310);
    }
    await pickStyle(page);
    await advance(page, 310);
    expect((await readState(page)).run).toMatchObject({ screen: null, leg: 0 });
    await advance(page, 600);
    expect(await heard()).toEqual(before);
    await throwAt(page, { x: 57, y: 0 });
    expect(await heard()).toEqual([...before, "throw", "thunk", "gold"]);
  });

  test("answers what is bought, sold and rerolled in the shop, and what can't be", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.goto(scenarioUrl("run-shop", "1"));
    await waitForReady(page);
    expect((await readState(page)).audio.scene?.mood).toBe("calm");
    const names = async () => (await readState(page)).sounds.map((s) => s.name);

    // The too-dear item's button is off, and a press on it is still answered.
    const dear = page.locator('[data-testid^="shop-buy"]:disabled').last();
    const box = await dear.boundingBox();
    if (!box) throw new Error("the button isn't on screen");
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    expect(await names()).toEqual(["no-money"]);

    // The shop holds presses off for a moment after it opens.
    await advance(page, 600);
    await page.getByTestId("shop-reroll").click();
    expect((await names()).slice(1)).toEqual(["hover", "reroll"]);
    await advance(page, 600);
    // Pawning asks first, which clicks like any button.
    const pawn = page.locator('[data-testid^="shop-sell"]').first();
    await pawn.click();
    expect((await names()).slice(3)).toEqual(["hover", "press"]);
    await page.waitForTimeout(600);
    await pawn.click();
    expect((await names()).slice(5)).toEqual(["sell"]);
  });

  test("the production build makes its sounds in a worker of its own, and ships no recordings", async ({
    page,
  }) => {
    const files = readdirSync(PRODUCTION_DIR, { recursive: true, encoding: "utf8" });
    expect(files.length).toBeGreaterThan(5);
    // docs/assets.md says so. One that is added needs its row there.
    expect(files.filter((f) => /\.(wav|mp3|ogg|oga|opus|flac|m4a|aac|webm|mid)$/i.test(f))).toEqual(
      [],
    );
    const started = page.waitForEvent("worker");
    await page.goto(`http://localhost:${PRODUCTION_PORT}/`);
    const worker = await started;
    const url = new URL(worker.url());
    expect(url.origin).toBe(`http://localhost:${PRODUCTION_PORT}`);
    expect(url.pathname).toMatch(/^\/assets\/worker-.+\.js$/);
  });
});
