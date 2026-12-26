import type { Page } from "@playwright/test";
import { STANDARD_ORDER } from "../src/core/board/geometry";
import { bossRuleDetail, bossRuleStatus } from "../src/core/content/boss-rules";
import { CAST, characterOf } from "../src/core/content/cast";
import { GAME_CONTENT } from "../src/core/content/game";
import { PLACEHOLDER_LADDER } from "../src/core/content/ladder";
import {
  OLD_BUSINESS,
  oldBusinessDetail,
  quirkEffects,
  quirkNumbers,
} from "../src/core/content/old-business";
import { quirkDescription, quirkDetail, quirkStatus } from "../src/core/content/quirks";
import { twistStatus } from "../src/core/content/rule-twists";
import type { ContentDef } from "../src/core/content/schema";
import { twistDetail } from "../src/core/content/twists";
import { BULL_AIM } from "../src/core/play/conditions";
import type { Vec2 } from "../src/core/vec2";
import { TEXT_SIZES } from "../src/platform/settings";
import { NOTICES } from "../src/ui/hud-model";
import { bossReward } from "./content";
import {
  advance,
  drawFrame,
  expect,
  readState,
  scenarioUrl,
  stableScreenshot,
  test,
  waitForReady,
} from "./support";

/** Past the time a screen ignores a press once it is on show (300 ms), and clicks after it. */
const GUARD_MS = 400;

/** Windows of every shape: the four the cards are checked at, and those between them. */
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

/** What each habit and rule can be doing at its wordiest. */
const DOING: Readonly<Record<string, Parameters<typeof quirkStatus>[1]>> = {
  copycat: { last: BULL_AIM },
  "unlucky-number": { on: true },
  "shuts-number": { shut: [20, 19] },
  "same-old-double": { on: true },
  "quiet-please": { on: true },
  "ill-wind": { level: 4 },
  "seen-it-before": { mood: "steady" },
  "slow-starter": { visits: 0 },
  rattled: { on: true },
  closer: { on: true },
  "front-runner": { gained: 20 },
  "warms-up": { visits: 30 },
  "quiz-night": { asks: 20, answer: "right", waits: 0 },
  "snowed-under": {
    hits: [
      [17, 2],
      [16, 2],
      [15, 2],
    ],
    buried: [
      { number: 20, dug: [] },
      { number: 19, dug: [] },
      { number: 18, dug: [] },
    ],
    waits: 0,
  },
  seconded: { seconded: [20, 19, 18, 17], waits: 0 },
};
const EVERY_PIECE = { rounds: 8, taken: 7, fed: true };
const AT_THE_START = { inForce: null, state: null, numbers: {}, yours: true, remaining: 501 };

const detailOf = (def: ContentDef) => bossRuleDetail(def) ?? quirkDetail(def);

/** Every way to have met one boss a venue before the last. */
const MET = PLACEHOLDER_LADDER.legs
  .flatMap(({ waiting }) => (waiting ? [waiting] : []))
  .slice(0, -1)
  .reduce<readonly string[][]>(
    (all, waiting) => all.flatMap((met) => waiting.map((id) => [...met, id])),
    [[]],
  );

/** The last boss's rule for each of them, with all the words the HUD can have for the three it is. */
const BROUGHT_BACK = MET.map((met) => {
  const rule = GAME_CONTENT.get(OLD_BUSINESS);
  const numbers = quirkNumbers(OLD_BUSINESS, met, GAME_CONTENT);
  const { feedFrom = 0, clockFrom = 0 } = numbers[OLD_BUSINESS] ?? {};
  return {
    rule: true,
    label: "Habit",
    name: rule.name,
    about: quirkDescription(rule),
    detail: oldBusinessDetail(rule, met) ?? "",
    status: quirkEffects(OLD_BUSINESS, met).flatMap((id) => {
      const def = GAME_CONTENT.get(id);
      const played = { ...def, effect: { ...def.effect, numbers: numbers[id] ?? {} } };
      const doing = DOING[id] ?? { ...EVERY_PIECE, fed: feedFrom > 0 };
      return (
        bossRuleStatus(played, doing, doing, true) ??
        quirkStatus(played, doing, doing, {
          follows: true,
          lostMs: clockFrom > 0 ? 6900 : 0,
          headStart: 0,
        })
      );
    }),
  };
});

/** Every habit, strength and house rule, with all the words the HUD can have for it. */
const EACH_QUIRK = (["habit", "strength", "rule"] as const)
  .flatMap((kind) => GAME_CONTENT.ofKind(kind))
  .map((def) => {
    const doing = DOING[def.id] ?? EVERY_PIECE;
    return {
      rule: def.kind === "rule",
      label: def.kind === "strength" ? "Form" : "Habit",
      name: def.name,
      about: quirkDescription(def),
      detail: detailOf(def),
      status:
        bossRuleStatus(def, doing, doing) ??
        quirkStatus(def, doing, doing, { follows: true, lostMs: 6900, headStart: 0 }),
    };
  });
const QUIRKS = [...EACH_QUIRK, ...BROUGHT_BACK];

/** The longest things a twist can say of the visit on show, in place of what it is. */
const TWISTS_NOW = [
  twistStatus("knock-first", { ...AT_THE_START, numbers: { startScore: 301 }, remaining: 301 }),
  twistStatus("hot-potato", {
    ...AT_THE_START,
    inForce: { own: 1, rival: 1 },
    numbers: { segment: 20 },
  }),
].map((line) => line ?? "");

/** The bosses in the order they wait, both of every venue, with their rule. */
const BOSSES = PLACEHOLDER_LADDER.legs.flatMap(({ waiting, purse }) =>
  (waiting ?? []).flatMap((id) => {
    const { name, role, about, quirk } = characterOf(id);
    const rule = GAME_CONTENT.get(quirk ?? "");
    const details = rule.id === OLD_BUSINESS ? BROUGHT_BACK.map((b) => b.detail) : [detailOf(rule)];
    return details.map((detail) => ({
      name,
      role,
      about,
      ruleName: rule.name,
      ruleAbout: quirkDescription(rule),
      detail,
      purse: `+${purse} gold for the win`,
    }));
  }),
);

const wordiest = (texts: readonly string[]): string =>
  texts.reduce((a, b) => (b.length > a.length ? b : a));

async function open(page: Page, scenario: string): Promise<void> {
  await page.goto(scenarioUrl(scenario, "1"));
  await waitForReady(page);
}

/** Moves to the board point `at` with the real mouse and throws. */
async function throwAt(page: Page, at: Vec2): Promise<void> {
  const p = await page.evaluate((point) => {
    const hook = window.__oche;
    if (!hook) throw new Error("no test hook on this page");
    const to = hook.boardToViewport(point);
    return { x: to.x * innerWidth, y: to.y * innerHeight };
  }, at);
  await page.mouse.move(p.x, p.y);
  await advance(page, 300);
  await page.mouse.down();
  await page.mouse.up();
  await advance(page, 400);
}

/** The middle of `segment` at `radius`, in its outer single bed by default, on a board turned by `spinDeg`. */
function singleOf(segment: number, spinDeg = 0, radius = 134): Vec2 {
  const angle = ((STANDARD_ORDER.indexOf(segment) * 18 + spinDeg) * Math.PI) / 180;
  return { x: radius * Math.sin(angle), y: radius * Math.cos(angle) };
}

type Colour = readonly [red: number, green: number, blue: number];

/** The colour the board has on screen at each of `points`, each part from 0 to 255. */
async function coloursAt(page: Page, points: readonly Vec2[]): Promise<Colour[]> {
  const png = await stableScreenshot(page);
  return page.evaluate(
    async ({ base64, points }) => {
      const hook = window.__oche;
      if (!hook) throw new Error("no test hook on this page");
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("no 2D context");
      ctx.drawImage(image, 0, 0);
      return points.map((point) => {
        const at = hook.boardToViewport(point);
        const [r = 0, g = 0, b = 0] = ctx.getImageData(
          Math.round(at.x * image.width),
          Math.round(at.y * image.height),
          1,
          1,
        ).data;
        return [r, g, b] as const;
      });
    },
    { base64: png.toString("base64"), points },
  );
}

/** How bright the board is on screen at each of `points`, from 0 to 255. */
async function brightness(page: Page, points: readonly Vec2[]): Promise<number[]> {
  return (await coloursAt(page, points)).map(([r, g, b]) => (r + g + b) / 3);
}

test.describe("a boss", () => {
  // Page loads, which can take a while on CI's software WebGL, and a leg's AI fitted.
  test.describe.configure({ timeout: 120_000 });

  for (const by of ["mouse", "keyboard"] as const) {
    test(`is announced with their house rule, and the leg waits until the player steps up by ${by}`, async ({
      page,
    }) => {
      await open(page, "boss-back-room");
      const before = await readState(page);
      expect(before.run).toMatchObject({ leg: 2, screen: "boss", opponent: "Peg" });
      await expect(page.getByTestId("screen-title")).toHaveText("Peg is waiting");
      await expect(page.getByTestId("screen-line")).toHaveText(
        "Leg 3 of 13, and the boss of The Back Room.",
      );
      await expect(page.getByTestId("screen-first")).toHaveText(
        "You have the first throw. It changes hands every leg.",
      );
      await expect(page.getByTestId("boss-portrait").locator("svg")).toHaveAttribute(
        "data-portrait",
        "landlady",
      );
      await expect(page.getByTestId("boss-rule-name")).toHaveText("Last Orders");
      await expect(page.getByTestId("boss-rule-about")).toHaveText(
        "Every treble the landlady hits takes time off your visits. Every treble of yours wins some back.",
      );
      await expect(page.getByTestId("boss-reward")).toHaveText(bossReward(2));

      // A press as it comes up was meant for the screen before, and the clock stands still.
      await page.keyboard.press("Enter");
      await advance(page, 50);
      expect((await readState(page)).run?.screen).toBe("boss");
      await advance(page, 5000);
      expect((await readState(page)).game).toEqual(before.game);

      if (by === "mouse") await page.getByTestId("step-up").click();
      else await page.keyboard.press("Enter");
      await advance(page, 50);
      const { run, game } = await readState(page);
      expect(run).toMatchObject({ leg: 2, screen: null });
      // The press that stepped up threw nothing.
      expect(game).toMatchObject({ phase: "aiming", turn: 0, darts: [] });
      await expect(page.getByTestId("run-screen")).toBeHidden();
      // The rule stays in sight for the leg, and so does who throws first.
      await expect(page.getByTestId("quirk")).toBeVisible();
      await expect(page.getByTestId("quirk")).toHaveAttribute("data-rule", "true");
      await expect(page.getByTestId("quirk-label")).toHaveText("House rule");
      await expect(page.getByTestId("quirk-name")).toHaveText("Last Orders");
      await expect(page.getByTestId("quirk-detail")).toHaveText(
        quirkDetail(GAME_CONTENT.get("last-orders")),
      );
      await expect(page.getByTestId("player-0")).toContainText("Starts");
      await expect(page.getByTestId("player-1")).not.toContainText("Starts");
    });
  }

  test("shuts a quarter of the board: it shows, and a dart in it scores nothing", async ({
    page,
  }) => {
    await open(page, "rule-closed-for-inspection");
    await expect(page.getByTestId("quirk-name")).toHaveText("Closed for Inspection");
    const status = await page.getByTestId("quirk-status").innerText();
    const shut = [...status.matchAll(/\d+/g)].map(([n]) => Number(n));
    expect(shut).toHaveLength(5);

    // Its light beds are far darker than those across the board, which are painted the same. In the
    // dark ones there is little to see.
    const spin = (await readState(page)).game?.spinDeg ?? 0;
    let light = 0;
    for (const number of shut) {
      const across = STANDARD_ORDER[(STANDARD_ORDER.indexOf(number) + 10) % 20] ?? 0;
      const [here = 0, there = 0] = await brightness(page, [
        singleOf(number, spin),
        singleOf(across, spin),
      ]);
      if (there < 90) continue;
      light++;
      expect(here, `the ${number} against the ${across}`).toBeLessThan(there * 0.6);
    }
    expect(light).toBeGreaterThanOrEqual(2);

    const before = (await readState(page)).game;
    await throwAt(page, singleOf(shut[2] ?? 0, spin));
    const after = (await readState(page)).game;
    expect(after?.darts).toHaveLength((before?.darts.length ?? 0) + 1);
    expect(after?.darts.at(-1)?.stuck).toBe(true);
    expect(after?.scores[0]).toBe(before?.scores[0]);
    expect(after?.visitTotal).toBe(before?.visitTotal);
  });

  test("asks for a number: the board lights it, and a dart in it is the answer", async ({
    page,
  }) => {
    await open(page, "rule-quiz-night");
    await expect(page.getByTestId("quirk-name")).toHaveText("Quiz Night");
    const asked = (await readState(page)).run?.marks.asked ?? 0;
    expect(asked).toBeGreaterThan(0);
    await expect(page.getByTestId("quirk-status")).toHaveText(`The question: ${asked}`);

    // The band outside its double is lit, and the edge of the board is dark everywhere else.
    const spin = (await readState(page)).game?.spinDeg ?? 0;
    const across = STANDARD_ORDER[(STANDARD_ORDER.indexOf(asked) + 10) % 20] ?? 0;
    const edge = [singleOf(asked, spin, 176), singleOf(across, spin, 176)];
    const [lit = 0, dark = 0] = await brightness(page, edge);
    expect(lit, `the ${asked} against the ${across}`).toBeGreaterThan(dark + 80);

    await throwAt(page, singleOf(asked, spin));
    const { run, game } = await readState(page);
    expect(game?.darts.at(-1)?.stuck).toBe(true);
    await expect(page.getByTestId("quirk-status")).toHaveText(/^Right/);
    expect(run?.marks.asked).toBeNull();
    const [after = 255] = await brightness(page, edge);
    expect(after, "with its answer").toBeLessThan(lit - 80);
  });

  test("turns the tide: the narrow trebles are thin red and green beds, not bare wire", async ({
    page,
  }) => {
    await open(page, "rule-tide-table");
    await expect(page.getByTestId("quirk-status")).toHaveText(
      "Low water: wide doubles, thin trebles",
    );
    for (const [width, height] of [
      [1280, 720],
      [800, 600],
    ] as const) {
      await page.setViewportSize({ width, height });
      await drawFrame(page);
      // Across the ring, which is about a pixel wide, in the middle of every bed but the 20's, where darts
      // are. Red and green are apart by far more than in the black, the cream and the wire.
      const across = [102, 102.5, 103, 103.5, 104];
      const beds = STANDARD_ORDER.slice(1);
      const seen = await coloursAt(
        page,
        beds.flatMap((n) => across.map((r) => singleOf(n, 0, r))),
      );
      const tints = seen.map(([r, g]) => r - g);
      beds.forEach((n, i) => {
        const here = tints.slice(i * across.length, (i + 1) * across.length);
        // The colours take turns round the board, and the 20's is red.
        const strongest = i % 2 === 0 ? -Math.min(...here) : Math.max(...here);
        expect.soft(strongest, `the ${n}'s at ${width}×${height}`).toBeGreaterThan(25);
      });
    }
  });

  test("buries numbers: they lie under snow, and a dart in one scores nothing", async ({
    page,
  }) => {
    await open(page, "rule-snowed-under");
    await expect(page.getByTestId("quirk-name")).toHaveText("Snowed Under");
    const before = await readState(page);
    // The leg's shuffled board has these two in each other's place, so both beds are under the snow.
    expect(before.run?.marks.buried).toEqual([20, 4]);
    const [snow = 0, open18 = 0] = await brightness(page, [singleOf(4), singleOf(18)]);
    expect(snow).toBeGreaterThan(open18 * 1.1);

    await throwAt(page, singleOf(4));
    const after = await readState(page);
    expect(after.game?.darts).toHaveLength((before.game?.darts.length ?? 0) + 1);
    expect(after.game?.scores[0]).toBe(before.game?.scores[0]);
  });

  test("is beaten with a fanfare and a sound of their own", async ({ page }) => {
    await open(page, "moment-boss-beaten");
    expect((await readState(page)).run).toMatchObject({ screen: null, opponent: "Peg" });
    await expect
      .poll(
        async () => {
          await advance(page, 200);
          return (await readState(page)).moments?.fanfares;
        },
        { timeout: 60_000 },
      )
      .toContain("boss");
    const { run, sounds } = await readState(page);
    expect(run?.status).toBe("playing");
    expect(sounds.filter((s) => s.name === "boss-beaten")).toHaveLength(1);
    await expect(page.getByTestId("result-title")).toHaveText("Peg beaten", { timeout: 30_000 });
  });

  test("and their rule fit the announcement in every window", async ({ page }) => {
    await open(page, "boss-back-room");
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      await drawFrame(page);
      // Time is frozen, so the HUD doesn't draw over what is set here before it is measured.
      const found = await page.evaluate((bosses) => {
        const found: string[] = [];
        const get = (id: string): HTMLElement => {
          const e = document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
          if (e === null) throw new Error(`the page has no ${id}`);
          return e;
        };
        for (const boss of bosses) {
          get("boss-name").textContent = boss.name;
          get("boss-role").textContent = boss.role;
          get("boss-about").textContent = boss.about;
          get("boss-rule-name").textContent = boss.ruleName;
          get("boss-rule-about").textContent = boss.ruleAbout;
          get("boss-rule-detail").textContent = boss.detail;
          get("boss-reward").textContent = boss.purse;
          const card = document.querySelector(".hud-screen-card");
          if (card === null) throw new Error("the announcement isn't on show");
          const box = card.getBoundingClientRect();
          if (box.top < 0 || box.left < 0 || box.bottom > innerHeight || box.right > innerWidth) {
            found.push(`${boss.name} leaves the window`);
          }
          for (const part of [card, ...card.querySelectorAll("*")]) {
            if (part.scrollWidth - part.clientWidth > 1 && part.clientWidth > 0) {
              found.push(`${boss.name}: ${part.className} is cut off`);
            }
          }
          const plate = get("run-bar").getBoundingClientRect();
          const w = Math.min(box.right, plate.right) - Math.max(box.left, plate.left);
          const h = Math.min(box.bottom, plate.bottom) - Math.max(box.top, plate.top);
          if (w > 0 && h > 0) found.push(`${boss.name} covers the league plate`);
        }
        return found;
      }, BOSSES);
      expect.soft(found, `at ${width}×${height}`).toEqual([]);
    }
  });
});

test.describe("a habit", () => {
  test.describe.configure({ timeout: 120_000 });

  test("stands on the opponent's card, and beside the leg with what it is doing now", async ({
    page,
  }) => {
    await open(page, "run-choice");
    await expect(page.getByTestId("card-riskier-habit")).toHaveText(
      "Habit: Shuts Up Shop. Hit a number twice in one visit, and it scores nothing in your next.",
    );
    // Bram has no habit, but a form of their own.
    await expect(page.getByTestId("card-safer-habit")).toHaveText(
      "Form: Easily Rattled. Goes wide for a visit after you hit 100 or more without a bust, upgrades aside.",
    );
    await expect(page.getByTestId("screen-first")).toHaveText(
      "Your opponent has the first throw. It changes hands every leg.",
    );
    await advance(page, GUARD_MS);
    await page.getByTestId("card-riskier").click();
    await advance(page, 50);
    await expect(page.getByTestId("quirk-label")).toHaveText("Habit");
    await expect(page.getByTestId("quirk-name")).toHaveText("Shuts Up Shop");
    await expect(page.getByTestId("quirk-detail")).toHaveText(
      "Spread your darts, or switch numbers",
    );
    await expect(page.getByTestId("quirk-status")).toBeHidden();
    // The leg's first visit says why it is theirs.
    await expect(page.getByTestId("turn-first")).toHaveText(
      "First throw. It changes hands every leg.",
    );

    await open(page, "habit-shuts-up-shop");
    await expect(page.getByTestId("quirk-status")).toHaveText("The 20 is shut");
    const before = (await readState(page)).game;
    await throwAt(page, singleOf(20));
    const after = (await readState(page)).game;
    expect(after?.darts.at(-1)?.stuck).toBe(true);
    expect(after?.scores[0]).toBe(before?.scores[0]);
  });

  test("that was at work in a saved leg isn't spoken of as news", async ({ page }) => {
    // Loaded in the middle of a visit in which the 20 is shut already.
    await open(page, "habit-shuts-up-shop");
    await expect(page.getByTestId("quirk-status")).toHaveText("The 20 is shut");
    const mine = async () => {
      const { game } = await readState(page);
      return game?.phase === "aiming" && game.turn === 0;
    };
    for (let n = 0; n < 3 && (await mine()); n++) await throwAt(page, singleOf(1));
    // Whoever has something to say waits for the callout first (`BANTER_MS`).
    await advance(page, 600);
    const { banter, game } = await readState(page);
    expect(game?.phase).toBe("visit-over");
    await expect(page.getByTestId("quirk-status")).toHaveText("The 20 is shut");
    expect(banter).toBeNull();
  });

  test("that has nothing to report says what to do about it, in every window", async ({ page }) => {
    // As an open window's does while it is calm (`quirks.test.ts`).
    await open(page, "habit-double-booked");
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      await drawFrame(page);
      const at = `at ${width}×${height}`;
      await expect.soft(page.getByTestId("quirk-status"), at).toBeHidden();
      await expect.soft(page.getByTestId("quirk-detail"), at).toBeVisible();
    }
  });

  test("that books a double has it striped on the board, and the route goes round it", async ({
    page,
  }) => {
    await open(page, "habit-double-booked");
    await expect(page.getByTestId("quirk-name")).toHaveText("Double Booked");
    // Along the middle of the bed: dark stripes on the booked one, one colour on its neighbour's.
    const spin = (await readState(page)).game?.spinDeg ?? 0;
    const along = (segment: number): Vec2[] =>
      Array.from({ length: 13 }, (_, i) => {
        const deg = STANDARD_ORDER.indexOf(segment) * 18 + spin - 6 + i;
        const a = (deg * Math.PI) / 180;
        return { x: 166 * Math.sin(a), y: 166 * Math.cos(a) };
      });
    const spread = (levels: number[]): number => Math.max(...levels) / Math.min(...levels);
    const booked = spread(await brightness(page, along(20)));
    const open18 = spread(await brightness(page, along(18)));
    expect(booked).toBeGreaterThan(1.5);
    expect(booked).toBeGreaterThan(open18);
  });

  test("and every house rule fit beside the board and the HUD in every window", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    // A leg with a twist, a habit and two hazards with their notes: the most there ever is.
    await open(page, "habit-shuts-up-shop");
    await expect(page.locator(".hud-hazard-about")).toHaveCount(2);
    const words = {
      quirks: QUIRKS,
      first: "First throw. It changes hands every leg.",
      line: wordiest([...CAST.values()].flatMap((c) => Object.values(c.banter).flat())),
      // The wordiest twist a card can bring, or what one says of the visit, and the wordiest hazards.
      twist: wordiest([
        ...GAME_CONTENT.ofKind("twist").map((t) => twistDetail(t, {}, 13_600)),
        ...TWISTS_NOW,
      ]),
      hazards: GAME_CONTENT.ofKind("hazard")
        .map(({ name, description }) => ({ name, description }))
        .sort((a, b) => b.description.length - a.description.length)
        .slice(0, 2),
    };
    for (const [width, height, notice] of SIZES.flatMap(
      ([w, h]) =>
        [
          [w, h, null],
          [w, h, wordiest(Object.values(NOTICES))],
        ] as const,
    )) {
      await page.setViewportSize({ width, height });
      await drawFrame(page);
      const found = await page.evaluate(
        ({ quirks, first, line, twist, hazards, notice }) => {
          const hook = window.__oche;
          if (!hook) throw new Error("no test hook on this page");
          const get = (id: string): HTMLElement => {
            const e = document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
            if (e === null) throw new Error(`the HUD has no ${id}`);
            return e;
          };
          get("save-notice").hidden = notice === null;
          get("save-notice-text").textContent = notice;
          get("banter").hidden = false;
          get("banter").textContent = line;
          get("twist-detail").textContent = twist;
          // As in the leg's first visit, when the banner says who throws first.
          get("turn-first").hidden = false;
          get("turn-first").textContent = first;
          document.querySelectorAll(".hud-hazard-about").forEach((note, i) => {
            const [name, about] = note.children;
            if (name === undefined || about === undefined) throw new Error("the note is empty");
            name.textContent = hazards[i]?.name ?? "";
            about.textContent = hazards[i]?.description ?? "";
          });
          // The whole board, numbers and all. In a squarer window it reaches under the columns on both
          // sides, and there they stay clear of the trebles and what is inside them.
          const radius = innerWidth * 3 > innerHeight * 4 ? 225 : 107;
          const board = Array.from({ length: 72 }, (_, i) => {
            const a = (i / 72) * 2 * Math.PI;
            const p = hook.boardToViewport({ x: radius * Math.cos(a), y: radius * Math.sin(a) });
            return { x: p.x * innerWidth, y: p.y * innerHeight };
          });
          const parts = [
            "run-bar",
            "twist",
            "quirk",
            "hazards",
            "hazard-notes",
            "turn",
            "scoreboard",
            "visit",
            "economy",
            "rival",
            "banter",
            "settings-button",
            "save-notice",
          ];
          const found = new Set<string>();
          for (const quirk of quirks) {
            // A boss brings no twist.
            get("twist").hidden = quirk.rule;
            get("quirk").dataset.rule = String(quirk.rule);
            get("quirk-name").textContent = quirk.name;
            get("quirk-about").textContent = quirk.about;
            get("quirk-detail").textContent = quirk.detail;
            const status = get("quirk-status");
            status.hidden = false;
            status.replaceChildren(
              ...quirk.status.map((text) => {
                const e = document.createElement("div");
                e.textContent = text;
                return e;
              }),
            );
            for (const id of ["quirk", "hazards", "hazard-notes"]) {
              const b = get(id).getBoundingClientRect();
              const what = `${quirk.name}: ${id}`;
              if (b.width === 0 || b.height === 0) found.add(`${what} isn't there`);
              if (b.left < 0 || b.right > innerWidth || b.bottom > innerHeight) {
                found.add(`${what} leaves the window`);
              }
              if (
                board.some((p) => p.x > b.left && p.x < b.right && p.y > b.top && p.y < b.bottom)
              ) {
                found.add(`${what} lies over the board`);
              }
              for (const other of parts) {
                if (other === id || getComputedStyle(get(other)).visibility === "hidden") continue;
                const o = get(other).getBoundingClientRect();
                if (b.left < o.right && b.right > o.left && b.top < o.bottom && b.bottom > o.top) {
                  found.add(`${what} lies over ${other}`);
                }
              }
            }
          }
          return [...found];
        },
        { ...words, notice },
      );
      expect
        .soft(found, `at ${width}×${height}${notice === null ? "" : " with a notice"}`)
        .toEqual([]);
    }
  });

  for (const [width, height] of [
    [1280, 720],
    [1024, 768],
    [800, 600],
    [600, 900],
  ] as const) {
    test(`fits the opponent cards with every twist in every text size at ${width}×${height}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await open(page, "run-choice");
      const twists = GAME_CONTENT.ofKind("twist").map((def) => ({
        name: def.name,
        detail: twistDetail(def, def.id === "bounty-segment" ? { segment: 20 } : {}, 13_600),
        text: def.description,
      }));
      const found = await page.evaluate(
        ({ sizes, twists, habits, abouts }) => {
          const found: string[] = [];
          const root = document.querySelector<HTMLElement>("[data-text-size]");
          if (root === null) throw new Error("the page has no text size");
          const screen = document.querySelector(".hud-screen-card");
          const cards = [...document.querySelectorAll(".hud-opponent")];
          if (screen === null || cards.length !== 2) throw new Error("the cards aren't on show");
          const set = (card: Element, selector: string, words: string): void => {
            const e = card.querySelector<HTMLElement>(selector);
            if (e === null) throw new Error(`the card has no ${selector}`);
            e.hidden = false;
            e.textContent = words;
          };
          const all = sizes.flatMap((size) => twists.map((twist) => ({ size, twist })));
          for (const { size, twist } of all) {
            root.dataset.textSize = size;
            for (const habit of habits) {
              for (const card of cards) {
                set(card, ".hud-opponent-about", abouts);
                set(card, ".hud-habit", habit);
                set(card, ".hud-opponent-twist-name > :last-child", twist.name);
                set(card, ".hud-opponent-twist-detail", twist.detail);
                set(card, ".hud-opponent-twist-text", twist.text);
              }
              const what = `${size}, ${twist.name}, ${habit.slice(0, 22)}`;
              for (const card of cards) {
                const over = Math.max(
                  card.scrollHeight - card.clientHeight,
                  card.scrollWidth - card.clientWidth,
                );
                if (over > 1) found.push(`${what}: ${over} px cut off in its card`);
              }
              const box = screen.getBoundingClientRect();
              if (
                box.top < 0 ||
                box.left < 0 ||
                box.bottom > innerHeight ||
                box.right > innerWidth
              ) {
                found.push(`${what}: the cards leave the window`);
              }
            }
          }
          return found;
        },
        {
          sizes: TEXT_SIZES,
          twists,
          habits: QUIRKS.filter((q) => !q.rule).map((q) => `${q.label}: ${q.name}. ${q.about}`),
          abouts: wordiest([...CAST.values()].map((c) => c.about)),
        },
      );
      expect(found).toEqual([]);
    });
  }
});
