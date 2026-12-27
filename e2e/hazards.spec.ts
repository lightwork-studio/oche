import type { Page } from "@playwright/test";
import { REGULATION } from "../src/core/board/geometry";
import { CAST } from "../src/core/content/cast";
import { GAME_CONTENT } from "../src/core/content/game";
import { PLACEHOLDER_LADDER } from "../src/core/content/ladder";
import { quirkDetail } from "../src/core/content/quirks";
import { TEXT_SIZES } from "../src/platform/settings";
import { clockPlace, viewHalf } from "../src/render/hazards/room-pieces";
import { NOTICES } from "../src/ui/hud-model";
import { readBoard } from "./board-pixels";
import { countGpuWork, gpuWork } from "./gpu-work";
import { advance, expect, readState, scenarioUrl, test, waitForReady } from "./support";

/** The venues' own hazards and the board on one nail, each with its room and how far it builds up there. */
const VENUE_HAZARDS = [
  { id: "jukebox", venue: "back-room", cap: 2, atMs: 1900 },
  { id: "smoke-bank", venue: "back-room", cap: 2, atMs: 4300 },
  { id: "heavy-swell", venue: "harbour-bar", cap: 3, atMs: 1700 },
  { id: "iced-rings", venue: "ski-lodge", cap: 4, atMs: 1900 },
  { id: "thin-air", venue: "ski-lodge", cap: 4, atMs: 1900 },
  { id: "spotlight", venue: "league-final", cap: 4, atMs: 2400 },
  { id: "one-nail", venue: "harbour-bar", cap: 3, atMs: 1900 },
  { id: "pub-sign", venue: "back-room", cap: 2, atMs: 1980 },
  { id: "high-tide", venue: "harbour-bar", cap: 3, atMs: 5300 },
  { id: "cuckoo-clock", venue: "ski-lodge", cap: 4, atMs: 5400 },
  { id: "boom-mic", venue: "league-final", cap: 4, atMs: 5200 },
] as const;

/** The two hazards with the most to say. */
const WORDIEST = GAME_CONTENT.ofKind("hazard")
  .map(({ name, description }) => ({ name, description }))
  .sort((a, b) => b.description.length - a.description.length)
  .slice(0, 2);

/** The longest line an opponent has to say, over their plate. */
const LONGEST_LINE = [...CAST.values()]
  .flatMap((c) => Object.values(c.banter).flat())
  .reduce((a, b) => (b.length > a.length ? b : a));

/** The most a habit or a strength has to say: what to do about it, and what it is doing. */
const HABIT = {
  detail: (["habit", "strength"] as const)
    .flatMap((kind) => GAME_CONTENT.ofKind(kind).map(quirkDetail))
    .reduce((a, b) => (b.length > a.length ? b : a)),
  status: "Blowing a gale: your aim sways",
};

/** The twist that calls a shove, so it stands over the habit and the notes whenever one is called. */
const ELBOW_ROOM = { name: "Elbow Room", detail: "Score 100: they go back up 20" };

/** The longest notice about a save. */
const LONGEST_NOTICE = Object.values(NOTICES).reduce((a, b) => (b.length > a.length ? b : a));

/** Windows of every shape, the squarest of which bring the board up to the right column. */
const SIZES = [
  [1280, 720],
  [1080, 720],
  [1200, 900],
  [1280, 1024],
  [1024, 768],
  [800, 600],
  [600, 900],
  [540, 960],
  [960, 1040],
  [800, 800],
  [768, 1024],
  [760, 740],
] as const;

/** Hides everything over the 3D scene: the HUD and the reticle. */
async function hideOverlays(page: Page): Promise<void> {
  await page.addStyleTag({
    content: `#app > :not(canvas[data-engine]), #app > :not(canvas[data-engine]) * {
      visibility: hidden !important;
    }`,
  });
}

test.describe("hazards", () => {
  test("the HUD lists the leg's hazards with an icon, a name and a level", async ({ page }) => {
    await page.goto(scenarioUrl("hazards-board", "1"));
    await waitForReady(page);
    await advance(page, 2600);
    const { game, hud } = await readState(page);
    if (game === null || hud === null) throw new Error("the page shows no game");
    // The board has turned under the darts, and play says how far each hazard has built up.
    expect(game.spinDeg).toBeGreaterThan(0);
    expect(game.hazards).toEqual([
      { id: "spinning-board", name: "Merry-Go-Round", level: 3, cap: 3 },
      { id: "shuffled-numbers", name: "Wrong Numbers", level: 3, cap: 3 },
      { id: "shrinking-bull", name: "Worn-Down Bull", level: 2, cap: 3 },
    ]);
    const panel = page.getByTestId("hazards");
    await expect(panel).toBeVisible();
    await expect(page.getByTestId("hazard-list").locator("li")).toHaveCount(3);
    for (const hazard of game.hazards) {
      const item = page.getByTestId(`hazard-${hazard.id}`);
      await expect(item).toBeVisible();
      await expect(item).toContainText(hazard.name);
      await expect(item).toHaveAttribute("data-level", String(hazard.level));
      await expect(item).toHaveAttribute("data-active", "true");
      await expect(item.locator("svg")).toHaveCount(1);
      await expect(item.locator('[data-full="true"]')).toHaveCount(hazard.level);
      await expect(item.locator(".hud-hazard-pip")).toHaveCount(hazard.cap);
    }
  });

  test("a run's first leg has its venue's hazard, building from nothing", async ({ page }) => {
    await page.goto(scenarioUrl("run-start", "hazards-e2e"));
    await waitForReady(page);
    const { game, run } = await readState(page);
    if (game === null || run === null) throw new Error("the page shows no run");
    expect(run.leg).toBe(0);
    expect(game.hazards).toHaveLength(1);
    const [hazard] = game.hazards;
    if (hazard === undefined) throw new Error("no hazard");
    expect(PLACEHOLDER_LADDER.venues[0]?.hazards?.pool).toContain(hazard.id);
    expect(hazard).toMatchObject({ level: 0, cap: 2 });
    const item = page.getByTestId(`hazard-${hazard.id}`);
    await expect(item).toBeVisible();
    await expect(item).toContainText(hazard.name);
    await expect(item).toHaveAttribute("data-active", "false");
    // Here the player meets it, so the HUD says what it does.
    const { description } = GAME_CONTENT.get(hazard.id);
    await expect(item).toHaveAttribute("title", `Building. ${description}`);
    const about = page.getByTestId(`hazard-about-${hazard.id}`);
    await expect(about).toHaveText(`${hazard.name}${description}`);
    await expect(about).toBeVisible();
  });

  test("what the hazards do fits beside the board and the HUD in every window", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    // A leg with a twist and two hazards, all still building: as much as the right column holds.
    await page.goto(scenarioUrl("twist-head-start", "1"));
    await waitForReady(page);
    await expect(page.locator(".hud-hazard-about")).toHaveCount(2);
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      for (const notice of [null, LONGEST_NOTICE]) {
        const clash = await page.evaluate(
          async ({ wordiest, line, notice }) => {
            const hook = window.__oche;
            if (!hook) throw new Error("no test hook on this page");
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            const get = (id: string): DOMRect => {
              const e = document.querySelector(`[data-testid="${id}"]`);
              if (e === null) throw new Error(`the HUD has no ${id}`);
              return e.getBoundingClientRect();
            };
            document.querySelectorAll(".hud-hazard-about").forEach((note, i) => {
              const [name, about] = note.children;
              if (name === undefined || about === undefined) throw new Error("the note is empty");
              name.textContent = wordiest[i]?.name ?? "";
              about.textContent = wordiest[i]?.description ?? "";
            });
            const banter = document.querySelector<HTMLElement>('[data-testid="banter"]');
            if (banter === null) throw new Error("the HUD has no banter");
            banter.hidden = false;
            banter.textContent = line;
            // A notice about the save. Time is frozen, so the HUD leaves it there.
            const word = document.querySelector<HTMLElement>('[data-testid="save-notice"]');
            const text = word?.querySelector('[data-testid="save-notice-text"]');
            if (!word || !text) throw new Error("the HUD has no notice");
            word.hidden = notice === null;
            text.textContent = notice ?? "";
            const box = get("hazard-notes");
            const found: string[] = [];
            if (box.width === 0 || box.height === 0) found.push("isn't there");
            if (box.left < 0 || box.right > innerWidth || box.bottom > innerHeight) {
              found.push("leaves the window");
            }
            for (let i = 0; i < 72; i++) {
              const a = (i / 72) * 2 * Math.PI;
              const p = hook.boardToViewport({ x: 225 * Math.cos(a), y: 225 * Math.sin(a) });
              const [x, y] = [p.x * innerWidth, p.y * innerHeight];
              if (x > box.left && x < box.right && y > box.top && y < box.bottom) {
                found.push("lies over the board");
                break;
              }
            }
            for (const id of [
              "run-bar",
              "twist",
              "hazards",
              "turn",
              "scoreboard",
              "visit",
              "economy",
              "rival",
              "banter",
              "settings-button",
              "save-notice",
            ]) {
              // The opponent makes way for a notice.
              const shown = document.querySelector(`[data-testid="${id}"]`);
              if (shown !== null && getComputedStyle(shown).visibility === "hidden") continue;
              const o = get(id);
              if (
                box.left < o.right &&
                box.right > o.left &&
                box.top < o.bottom &&
                box.bottom > o.top
              )
                found.push(`lies over ${id}`);
            }
            return found;
          },
          { wordiest: WORDIEST, line: LONGEST_LINE, notice },
        );
        expect
          .soft(clash, `at ${width}×${height}${notice === null ? "" : " with a notice"}`)
          .toEqual([]);
      }
    }
  });

  test("the cuckoo is in view beside the fullest HUD in every window", async ({ page }) => {
    test.setTimeout(150_000);
    // The HUD of a leg with a twist, a habit and two hazards, with a finish of three darts to go for. Where the
    // clock hangs goes by the window alone.
    await page.goto(scenarioUrl("twist-head-start", "1"));
    await waitForReady(page);
    const more = [
      [1280, 800],
      [1920, 1080],
      [3440, 1440],
      [600, 1000],
      [900, 560],
      // Either side of where the clock changes places, and where the left column stops growing.
      [920, 985],
      [940, 1000],
      [1055, 1000],
      [1150, 1000],
    ] as const;
    for (const [width, height] of [...SIZES, ...more]) {
      await page.setViewportSize({ width, height });
      const place = clockPlace(viewHalf(width / height, 2.37));
      for (const textSize of ["normal", "largest"]) {
        const covered = await page.evaluate(
          async ({ place, line, textSize, wordiest, habit }) => {
            const hook = window.__oche;
            const root = document.querySelector<HTMLElement>("[data-text-size]");
            const get = (id: string) =>
              document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
            const [banter, hint, gold] = [get("banter"), get("checkout-hint"), get("economy")];
            if (!hook || !root || !banter || !hint || !gold) throw new Error("the page has no HUD");
            root.dataset.textSize = textSize;
            banter.hidden = false;
            banter.textContent = line;
            // Somebody whose habit says as much as any does.
            const [detail, doing] = [get("quirk-detail"), get("quirk-status")];
            if (!detail || !doing) throw new Error("nobody has a habit");
            detail.textContent = habit.detail;
            doing.hidden = false;
            doing.textContent = habit.status;
            document.querySelectorAll(".hud-hazard-about").forEach((note, i) => {
              const about = note.lastElementChild;
              if (about !== null) about.textContent = wordiest[i]?.description ?? "";
            });
            // Time is frozen, so the HUD leaves the hint there. It pushes the gold panel down.
            hint.hidden = true;
            const { bottom: without } = gold.getBoundingClientRect();
            hint.hidden = false;
            hint.replaceChildren(
              ...["OUT", "T20", "T20", "Bull"].map((label, i) => {
                const e = document.createElement("span");
                e.className = i > 0 ? "hud-route" : "hud-checkout-tag hud-badge hud-badge-brass";
                e.textContent = label;
                return e;
              }),
            );
            const pushed = gold.getBoundingClientRect().bottom - without;
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            // The little door with the bird in it, as it is built (`room-pieces.ts`).
            const at = (x: number, y: number) =>
              hook.boardToViewport({ x: place.x + x * place.size, y: place.y + y * place.size });
            const [a, b] = [at(-24, 84), at(24, 28)];
            const [left, right] = [a.x * innerWidth, b.x * innerWidth];
            const [top, bottom] = [a.y * innerHeight, b.y * innerHeight];
            const found: string[] = [];
            if (pushed < 15) found.push(`the hint takes only ${pushed} pixels`);
            if (left < 0 || top < 0 || right > innerWidth || bottom > innerHeight) {
              found.push("out of the window");
            }
            for (const e of document.querySelectorAll<HTMLElement>(
              [
                "run-bar",
                "twist",
                "quirk",
                "hazards",
                "hazard-notes",
                "turn",
                "scoreboard",
                "visit",
              ]
                .concat(["economy", "rival", "banter", "settings-button"])
                .map((id) => `[data-testid="${id}"]`)
                .join(),
            )) {
              const o = e.getBoundingClientRect();
              if (left < o.right && right > o.left && top < o.bottom && bottom > o.top) {
                found.push(`under ${e.dataset.testid}`);
              }
            }
            return found;
          },
          { place, line: LONGEST_LINE, textSize, wordiest: WORDIEST, habit: HABIT },
        );
        expect.soft(covered, `at ${width}×${height}, ${textSize} text`).toEqual([]);
      }
    }
  });

  test("what the hazards do makes way for a callout that would reach it", async ({ page }) => {
    test.setTimeout(150_000);
    await page.goto(scenarioUrl("twist-head-start", "1"));
    await waitForReady(page);
    await expect(page.locator(".hud-hazard-about")).toHaveCount(2);
    const more = [
      [500, 1000],
      [583, 1000],
      [1090, 900],
      // Either side of the shapes up to which any callout hides them, in normal and in the largest text, and of the
      // one up to which a shove does in normal text.
      [1120, 900],
      [1121, 900],
      [1201, 900],
      [1300, 900],
      [1350, 900],
      [1351, 900],
      [1530, 900],
      [1531, 900],
      [1920, 1080],
    ] as const;
    const windows = [...SIZES, ...more].flatMap(([width, height]) =>
      TEXT_SIZES.map((textSize) => ({ width, height, textSize })),
    );
    for (const { width, height, textSize } of windows) {
      const where = `at ${width}×${height}, ${textSize} text`;
      await page.setViewportSize({ width, height });
      const { clash, gone } = await page.evaluate(
        async ({ wordiest, textSize, twist, habit }) => {
          const root = document.querySelector<HTMLElement>("[data-text-size]");
          if (root === null) throw new Error("the page has no HUD");
          root.dataset.textSize = textSize;
          const get = (id: string): HTMLElement => {
            const e = document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
            if (e === null) throw new Error(`the HUD has no ${id}`);
            return e;
          };
          const [callout, words, notes] = [
            get("callout"),
            get("callout-text"),
            get("hazard-notes"),
          ];
          // The column as full as it gets: the twist, the habit and what it is doing, and two notes.
          get("twist-name").textContent = twist.name;
          get("twist-detail").textContent = twist.detail;
          get("quirk-detail").textContent = habit.detail;
          get("quirk-status").hidden = false;
          get("quirk-status").textContent = habit.status;
          notes.querySelectorAll(".hud-hazard-about").forEach((note, i) => {
            const about = note.lastElementChild;
            if (about !== null) about.textContent = wordiest[i]?.description ?? "";
          });
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          const away = (): boolean => getComputedStyle(notes).visibility === "hidden";
          const clash: string[] = [];
          if (away()) clash.push("away without a callout");
          const gone: string[] = [];
          for (const [tone, text] of [
            ["maximum", "ONE HUNDRED AND EIGHTY"],
            ["checkout", "CHECKOUT 170"],
            ["shove", "THEY GO BACK UP 20"],
            ["treble", "TREBLE 20"],
            ["bull", "BULLSEYE"],
            ["bust", "BUST"],
          ] as const) {
            // Time is frozen, so the HUD leaves it there.
            callout.hidden = false;
            callout.dataset.tone = tone;
            notes.dataset.called = tone;
            words.textContent = text;
            callout.style.setProperty("--enter", "1");
            if (away()) gone.push(tone);
            // It pops in from larger than it stays. Before this it can hardly be seen.
            for (const pop of ["0.4", "0.7", "1"]) {
              callout.style.setProperty("--pop", pop);
              const [a, b] = [callout.getBoundingClientRect(), notes.getBoundingClientRect()];
              const over =
                a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
              if (over && !away()) clash.push(`under "${text}" at ${pop}`);
            }
          }
          callout.hidden = true;
          delete notes.dataset.called;
          if (away()) clash.push("still away after the visit");
          return { clash, gone };
        },
        { wordiest: WORDIEST, textSize, twist: ELBOW_ROOM, habit: HABIT },
      );
      expect.soft(clash, where).toEqual([]);
      // Where a callout is clear of them, they stay: they don't come and go with every treble.
      const ratio = width / height;
      const anyUpTo = { normal: 56 / 45, large: 0, largest: 3 / 2 }[textSize];
      if (ratio > anyUpTo) expect.soft(gone, where).not.toContain("treble");
      if (textSize === "normal" && ratio > 17 / 10) {
        expect.soft(gone, where).not.toContain("shove");
      }
    }
  });

  for (const [what, scenario, tone, end] of [
    ["a 180", "hazards-build-up", "maximum", "aiming"],
    ["a checkout", "hazard-checked-out", "checkout", "leg-over"],
  ] as const) {
    test(`what the hazards do doesn't come back after ${what} in the visit that ends it`, async ({
      page,
    }) => {
      test.setTimeout(150_000);
      await page.goto(scenarioUrl(scenario, "1"));
      await waitForReady(page);
      await expect(page.getByTestId("hazard-notes")).toBeVisible();
      const played = await page.evaluate(
        async ([tone, end]) => {
          const hook = window.__oche;
          const notes = document.querySelector<HTMLElement>('[data-testid="hazard-notes"]');
          if (!hook || notes === null) throw new Error("the page shows no hazards");
          const step = (): ReturnType<typeof hook.state> => {
            hook.advance(1000 / 60);
            return hook.state();
          };
          const shown = async (): Promise<boolean> => {
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            return !notes.hidden && getComputedStyle(notes).visibility !== "hidden";
          };
          hook.advance(1600);
          let state = step();
          for (let i = 0; i < 60 && state.juice?.callout?.tone !== tone; i++) state = step();
          if (state.juice?.callout?.tone !== tone) throw new Error(`no ${tone} was called`);
          const during = await shown();
          while (state.juice?.callout) state = step();
          // The darts are still in the board, with the callout gone. Then the visit is over.
          const { phase } = state.game ?? {};
          const after = [await shown()];
          let steps = 0;
          for (; steps < 60 && state.game?.phase !== end; steps++) {
            state = step();
            if (steps % 4 === 3) after.push(await shown());
          }
          after.push(await shown());
          return { during, phase, after, steps, end: state.game?.phase };
        },
        [tone, end] as const,
      );
      expect(played).toMatchObject({ during: false, phase: "visit-over", end });
      // There is a gap to come back in.
      expect(played.steps).toBeGreaterThan(5);
      expect(played.after).toEqual(played.after.map(() => false));
    });
  }

  for (const { id, venue, cap, atMs } of VENUE_HAZARDS) {
    test(`${id} is on show at its cap in its venue, within the drawing budget`, async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await countGpuWork(page);
      await page.goto(scenarioUrl(`hazard-${id}`, "1"));
      await waitForReady(page);
      await advance(page, atMs - 200);
      const work = await gpuWork(page, 200);
      const { game, venue: room } = await readState(page);
      if (game === null) throw new Error("the page shows no game");
      expect(room).toBe(venue);
      const { name } = GAME_CONTENT.get(id);
      expect(game.hazards).toEqual([{ id, name, level: cap, cap }]);
      const item = page.getByTestId(`hazard-${id}`);
      await expect(item).toContainText(name);
      await expect(item.locator("svg")).toHaveCount(1);
      await expect(item.locator('[data-full="true"]')).toHaveCount(cap);
      // Its lines are for when the player meets it.
      await expect(page.getByTestId(`hazard-about-${id}`)).toHaveCount(0);
      expect(work.draws).toBeGreaterThan(20);
      expect(work.draws).toBeLessThan(300);
      expect(work.triangles).toBeLessThan(500_000);
    });
  }

  for (const [scenario, room] of [
    ["hazards-build-up", "ski-lodge"],
    ["hazards-build-up-moved", "league-final"],
  ] as const) {
    test(`${scenario}: no hazard makes the GPU compile or load anything as it sets in`, async ({
      page,
    }) => {
      test.setTimeout(180_000);
      await countGpuWork(page);
      await page.goto(scenarioUrl(scenario, "1"));
      await waitForReady(page);
      await advance(page, 400);
      // The first frame in a room can take a software GPU a while.
      await expect.poll(async () => (await readState(page)).venue, { timeout: 30_000 }).toBe(room);
      const levels = async (): Promise<readonly number[]> =>
        ((await readState(page)).game?.hazards ?? []).map((h) => h.level);
      const count = GAME_CONTENT.ofKind("hazard").length;
      expect(count).toBe(17);
      // Two darts in, with nothing built up yet.
      const before = await gpuWork(page, 1000);
      expect(await levels()).toEqual(Array(count).fill(0));
      // The third dart, the change of turn as they all set in, the rival's visit and the next one.
      const seen = new Set<string>();
      for (const ms of [1600, 250, 100, 100, 1200, 2000, 2500, 1200]) {
        const { programs, textures } = await gpuWork(page, ms);
        const { game, clock } = await readState(page);
        if (game === null) throw new Error("the page shows no game");
        seen.add(`${game.turn} ${(await levels()).join("")}`);
        expect({ programs, textures }, `after ${clock.timeMs} ms`).toEqual({
          programs: before.programs,
          textures: before.textures,
        });
      }
      // Both players have thrown with every hazard at its first level.
      expect([...seen]).toEqual(
        expect.arrayContaining([`0 ${"1".repeat(count)}`, `1 ${"1".repeat(count)}`]),
      );
    });
  }

  test("heavy swell draws the board where play has it, darts and all", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto(scenarioUrl("hazard-heavy-swell", "1"));
    await waitForReady(page);
    await hideOverlays(page);
    let furthest = 0;
    let now = 0;
    for (const moment of [1700, 4700]) {
      await advance(page, moment - now);
      now = moment;
      const { game } = await readState(page);
      if (game === null) throw new Error("the page shows no game");
      furthest = Math.max(furthest, Math.abs(game.boardShift.x));
      const { treble, double } = await readBoard(page, game.boardShift);
      // The segments the two darts stick in are left out.
      for (const [rings, inner, outer] of [
        [treble, REGULATION.trebleInner, REGULATION.trebleOuter],
        [double, REGULATION.doubleInner, REGULATION.doubleOuter],
      ] as const) {
        for (const ring of rings) {
          if ([0, 18, 126, 144, 162].includes(ring.deg)) continue;
          const where = `the ring at ${ring.deg}° after ${moment} ms`;
          expect(Math.abs(ring.inner - inner), where).toBeLessThan(2.5);
          expect(Math.abs(ring.outer - outer), where).toBeLessThan(2.5);
        }
      }
    }
    // Far enough that a board drawn at rest would fail above.
    expect(furthest).toBeGreaterThan(10);
  });

  for (const reducedMotion of ["no-preference", "reduce"] as const) {
    test(`spotlight leaves every number readable in the dark (${reducedMotion})`, async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await page.emulateMedia({ reducedMotion });
      await page.goto(scenarioUrl("hazard-spotlight", "1"));
      await waitForReady(page);
      await hideOverlays(page);
      let now = 0;
      for (const moment of [2400, 5500, 8500, 11_500, 14_000]) {
        await advance(page, moment - now);
        now = moment;
        for (const { deg, contrast } of (await readBoard(page)).numbers) {
          expect(contrast, `the number at ${deg}° after ${moment} ms`).toBeGreaterThanOrEqual(3);
        }
      }
    });

    test(`the smoke leaves every number readable for most of a visit (${reducedMotion})`, async ({
      page,
    }) => {
      // A dozen screenshots, on a software GPU that draws about a frame a second.
      test.setTimeout(150_000);
      await page.emulateMedia({ reducedMotion });
      await page.goto(scenarioUrl("hazard-smoke-bank", "1"));
      await waitForReady(page);
      await hideOverlays(page);
      const hidden = new Map<number, number>();
      let worst = 0;
      await advance(page, 1000);
      for (let second = 2; second <= 14; second++) {
        await advance(page, 1000);
        let covered = 0;
        for (const { deg, contrast } of (await readBoard(page)).numbers) {
          if (contrast >= 3) {
            hidden.set(deg, 0);
            continue;
          }
          covered++;
          const seconds = (hidden.get(deg) ?? 0) + 1;
          hidden.set(deg, seconds);
          expect(seconds, `seconds the number at ${deg}° is hidden`).toBeLessThanOrEqual(3);
        }
        worst = Math.max(worst, covered);
      }
      // It does hide some on its way across, and never the whole board.
      expect(worst).toBeGreaterThan(0);
      expect(worst).toBeLessThan(12);
    });
  }
});
