import { execFileSync } from "node:child_process";
import { createSocket } from "node:dgram";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { EFFECT_IDS } from "../../src/audio/effects";
import type { Job } from "../../src/audio/jobs";
import { PICTURE_WAIT_MS } from "../picture";
import { TEST_APP_ID } from "../steam/config";
import {
  APP_DIR,
  closeErrorBox,
  DESKTOP_DIR,
  type DesktopGame,
  drawnPerSecond,
  emptyFramesPerSecond,
  flickWithMouse,
  frameTimes,
  hasSteam,
  minimizeWindow,
  SHOTS_DIR,
  snapWindow,
  titleOf,
  withDesktop,
} from "./desktop-game";

/**
 * The packaged Windows game, as a player starts it: the production build, with no test hook and
 * the clock running.
 *
 * CI's Windows runner has two cores and no GPU. There a frame of the smallest window takes 0.5 to
 * 0.8 s, and up to 2.5 s as a leg starts. The clock takes at most 0.1 s from a frame, so a second
 * of the game lasts up to 8 s. A click takes about five frames. Each wait has room for a few times
 * the longest of these, and each test for about three times what it took there.
 */
const FRAME = { timeout: 60_000 };

/**
 * How long a click may take to come through without VSync. On CI's runner it takes 0.2 s. When
 * nothing limited the frames waiting for a slow GPU, it took 17 s.
 */
const CLICK_WITHOUT_VSYNC = { timeout: 5_000 };

/** The smallest window, so a software GPU has the least to draw. */
const WINDOWED = JSON.stringify({
  version: 1,
  mode: "windowed",
  windowed: { width: 960, height: 540 },
  vsync: true,
});

/**
 * How often the game is started while it runs. When a second start ended too early, 12 of 200 crashed
 * on CI with eight at a time, and 2 of 200 one by one. At that rate 64 miss it about once in 50 runs.
 */
const SECOND_STARTS = { rounds: 8, atOnce: 8 };

/** What the sound test hears of the game: the worker's sounds, and what is played of them. */
interface Heard {
  readonly workers: string[];
  readonly made: { readonly kind: Job["kind"]; readonly id: string; readonly seconds: number }[];
  readonly failed: string[];
  readonly played: { readonly loops: boolean; readonly seconds: number }[];
}

async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: join(SHOTS_DIR, `${name}.png`) });
}

/** The save's text, or "" while there is none. */
function savedRun(dir: string): string {
  const path = join(dir, "saves", "run.save");
  return existsSync(path) ? readFileSync(path, "utf8") : "";
}

/** The number of runs in the player's profile. */
function runsInProfile(dir: string): number {
  const text = readFileSync(join(dir, "saves", "profile.save"), "utf8");
  return JSON.parse(text).data.totals.runs;
}

/** The darts of the visit in the save, as a restart will find them. */
function dartsInSave(dir: string): number {
  const text = savedRun(dir);
  return text === "" ? 0 : (JSON.parse(text).data.leg.play.actions?.length ?? 0);
}

/**
 * Starts a run from the title with the style that is offered. The screen takes no pick in its first
 * moment, so the click is made again until it counts: a run that has begun has no cards to click.
 */
async function newRun(page: Page): Promise<void> {
  await page.getByTestId("new-run").click(FRAME);
  const card = page.locator('[data-testid="style-cards"] [data-first="true"]');
  await expect(card).toBeVisible(FRAME);
  await expect(async () => {
    if (await card.isVisible()) await card.click({ timeout: 10_000 });
    await expect(card).toBeHidden({ timeout: 10_000 });
  }).toPass(FRAME);
}

async function throwDart(page: Page, left: string): Promise<void> {
  const box = await page.locator("#app canvas").boundingBox();
  if (box === null) throw new Error("the game draws nothing");
  const at = [box.width / 2, box.height * 0.42] as const;
  await page.mouse.move(...at);
  await page.mouse.click(...at);
  await expect(page.getByTestId("darts-left")).toHaveAttribute("data-left", left, FRAME);
}

/** Quits from the pause menu and the title, and waits for the program to end. */
async function quit(game: DesktopGame): Promise<void> {
  const { page } = game;
  await page.keyboard.press("Escape");
  await page.getByTestId("quit-to-menu").click(FRAME);
  await expect(page.getByTestId("title")).toBeVisible(FRAME);
  await page.getByTestId("quit-game").click();
  expect(await game.closed()).toBe(0);
}

/**
 * Has the page try WebRTC with a STUN and a TURN server on this machine's own address, and counts
 * what reaches them. The page's other blocks don't cover WebRTC.
 */
async function webRtcTraffic(page: Page): Promise<{ udp: number; tcp: number }> {
  const host = Object.values(networkInterfaces())
    .flat()
    .find((address) => address?.family === "IPv4" && !address.internal)?.address;
  if (host === undefined) throw new Error("this machine has no network address");
  let udp = 0;
  let tcp = 0;
  const stun = createSocket("udp4").on("message", () => udp++);
  await new Promise<void>((resolve) => stun.bind(0, host, resolve));
  const turn = createServer((socket) => {
    tcp++;
    socket.destroy();
  });
  await new Promise<void>((resolve) => turn.listen(0, host, resolve));
  const { port } = turn.address() as { port: number };
  try {
    await page.evaluate(
      async (iceServers) => {
        const peer = new RTCPeerConnection({ iceServers });
        peer.createDataChannel("x");
        await peer.setLocalDescription(await peer.createOffer());
        await new Promise((resolve) => setTimeout(resolve, 3000));
        peer.close();
      },
      [
        { urls: `stun:${host}:${stun.address().port}` },
        { urls: `turn:${host}:${port}?transport=tcp`, username: "x", credential: "x" },
      ],
    );
    return { udp, tcp };
  } finally {
    stun.close();
    turn.close();
  }
}

test("the package holds the game, its licences, Electron's and the Steam library", () => {
  const zips = readdirSync(DESKTOP_DIR).filter((file) => file.endsWith(".zip"));
  expect(zips).toEqual([expect.stringMatching(/^Oche-.+-win-x64\.zip$/)]);
  const tar = join(process.env.SystemRoot ?? "C:/Windows", "System32", "tar.exe");
  const zip = join(DESKTOP_DIR, zips[0] ?? "");
  const listed = execFileSync(tar, ["-tf", zip], { encoding: "utf8", windowsHide: true });
  const files = listed.split(/\r?\n/);
  for (const file of [
    "Oche.exe",
    "resources/app.asar",
    "LICENSE.electron.txt",
    "LICENSES.chromium.html",
    "licenses/three.txt",
    "licenses/steamworks.js.txt",
    "licenses/steamworks.js-rust.txt",
    ...readdirSync("public/licenses/fonts").map((name) => `licenses/fonts/${name}`),
  ]) {
    expect(files, file).toContain(file);
  }
  for (const licence of ["three.txt", "steamworks.js.txt", "steamworks.js-rust.txt"]) {
    expect(readFileSync(join(APP_DIR, "licenses", licence), "utf8")).toContain("MIT");
  }
  // Real files beside the archive, since Windows can't load a library out of it. All script is inside.
  const steam = files.filter((file) => file.includes("steam") && !file.endsWith("/"));
  expect(steam.sort()).toEqual([
    "licenses/steamworks.js-rust.txt",
    "licenses/steamworks.js.txt",
    "resources/steam/steam_api64.dll",
    "resources/steam/steamworksjs.win32-x64-msvc.node",
  ]);
});

test("throws a dart, saves it in the user data folder, and goes on after a restart and a crash", async () => {
  test.setTimeout(300_000);
  await withDesktop(async (desktop) => {
    desktop.put("settings/display.json", WINDOWED);
    let game = await desktop.start();
    let { page } = game;
    await expect(page.getByTestId("title-name")).toHaveText("Oche", FRAME);
    await expect(page.getByTestId("continue-run")).toBeHidden();
    await shot(page, "title");
    await newRun(page);
    await expect(page.getByTestId("title")).toBeHidden(FRAME);
    await expect(page.getByTestId("darts-left")).toHaveAttribute("data-left", "3");
    // Clicks are held off for the first half second of a leg.
    await expect(page.getByTestId("timer-seconds")).toHaveText(/^1[0-4]s$/, FRAME);
    const { median, longest } = await frameTimes(page, 10);
    console.log(`a frame takes ${median} ms here, and up to ${longest} ms`);
    await throwDart(page, "2");
    // The dart lands, and the game saves it.
    await expect.poll(() => dartsInSave(desktop.dir), FRAME).toBeGreaterThan(0);
    await shot(page, "leg");
    const seed = JSON.parse(savedRun(desktop.dir)).data.run.seed;
    await quit(game);
    expect(game.errors).toEqual([]);
    const kept = savedRun(desktop.dir);
    // The run with its backup, and the player's profile, which nothing has changed since it started.
    expect(readdirSync(join(desktop.dir, "saves")).sort()).toEqual([
      "profile.save",
      "run.backup.save",
      "run.save",
    ]);
    expect(runsInProfile(desktop.dir)).toBe(1);

    // A restart offers the run, with the dart thrown.
    game = await desktop.start();
    page = game.page;
    await expect(page.getByTestId("continue-run")).toBeVisible(FRAME);
    expect(savedRun(desktop.dir)).toBe(kept);
    // Going on with a run doesn't count it again.
    expect(runsInProfile(desktop.dir)).toBe(1);
    expect(await page.evaluate(() => localStorage.length)).toBe(0);
    await page.getByTestId("continue-run").click();
    await expect(page.getByTestId("title")).toBeHidden(FRAME);
    await expect(page.getByTestId("darts-left")).toHaveAttribute("data-left", "2", FRAME);
    // Clicks are held off after Continue too: let the save move on first.
    await expect.poll(() => savedRun(desktop.dir) !== kept, FRAME).toBe(true);
    const darts = dartsInSave(desktop.dir);
    await throwDart(page, "1");
    await expect.poll(() => dartsInSave(desktop.dir), FRAME).toBeGreaterThan(darts);

    // The game crashes. Before it starts again, another program holds both files of the run, as a
    // virus scanner does. The title doesn't take that for no saved run.
    await game.kill();
    const crashed = savedRun(desktop.dir);
    const files = ["run.save", "run.backup.save"].map((name) => join(desktop.dir, "saves", name));
    const held = await desktop.hold(files, "all");
    game = await desktop.start();
    page = game.page;
    await expect(page.getByTestId("save-notice-text")).toContainText("can't be read", FRAME);
    await expect(page.getByTestId("continue-run")).toBeHidden();
    await shot(page, "save-held");
    await held.release();

    // Let go of, the run is still there, with both darts.
    await expect(page.getByTestId("continue-run")).toBeVisible(FRAME);
    await expect(page.getByTestId("save-notice")).toBeHidden();
    expect(savedRun(desktop.dir)).toBe(crashed);
    await page.getByTestId("continue-run").click();
    await expect(page.getByTestId("title")).toBeHidden(FRAME);
    await expect(page.getByTestId("darts-left")).toHaveAttribute("data-left", "1", FRAME);
    expect(JSON.parse(savedRun(desktop.dir)).data.run.seed).toBe(seed);

    // A program that only keeps the save from being replaced holds up the saving, not the run.
    const reading = await desktop.hold(files.slice(0, 1), "writes");
    const before = savedRun(desktop.dir);
    await page.waitForTimeout(2000);
    expect(savedRun(desktop.dir)).toBe(before);
    await reading.release();
    await expect.poll(() => savedRun(desktop.dir) !== before, FRAME).toBe(true);
    expect(game.errors).toEqual([]);
  });
});

test("plays on without Steam", async () => {
  test.setTimeout(120_000);
  // Only CI asks for the test app: it has no Steam, and nobody's account can get a game out of it.
  // Everywhere else the game is started as without an app ID, so it can't reach the player's Steam.
  if (process.env.CI) expect(hasSteam()).toBe(false);
  const steamAppId = process.env.CI ? TEST_APP_ID : undefined;
  await withDesktop(async (desktop) => {
    desktop.put("settings/display.json", WINDOWED);
    const game = await desktop.start(steamAppId);
    await newRun(game.page);
    await expect(game.page.getByTestId("title")).toBeHidden(FRAME);
    await expect.poll(() => savedRun(desktop.dir), FRAME).not.toBe("");
    await quit(game);
    expect(game.errors).toEqual([]);
    expect(existsSync(join(desktop.dir, "steam"))).toBe(false);
    const said = game.output().match(/oche: Steam: .*/g) ?? [];
    // The packaged library was found and loaded, and it is Steam itself that isn't there.
    expect(said).toEqual(
      steamAppId === undefined ? [] : [expect.stringContaining("Steam didn't let the game in")],
    );
  });
});

test("starts the page again after a crash, and ends with a message after another", async () => {
  test.setTimeout(240_000);
  await withDesktop(async (desktop) => {
    desktop.put("settings/display.json", WINDOWED);
    const game = await desktop.start();
    await newRun(game.page);
    await expect.poll(() => savedRun(desktop.dir), FRAME).not.toBe("");
    await game.crash(game.page);
    const page = await game.nextPage();
    await expect(page.getByTestId("continue-run")).toBeVisible(FRAME);
    await game.crash(page);
    const text = closeErrorBox(game.pid);
    expect(text).toContain("Oche has stopped");
    expect(text).toContain("go on from your last save");
    expect(await game.closed()).toBe(1);
  });
});

test("says why it can't start when the user data folder can't be written", async () => {
  // Room for the box or the end to take all of its 60 s, and to say so.
  test.setTimeout(180_000);
  await withDesktop(async (desktop) => {
    // A file where a folder should be, so nothing can be made in it.
    writeFileSync(join(desktop.dir, "Oche"), "not a folder");
    const game = desktop.launch("Oche");
    const text = closeErrorBox(game.pid);
    expect(text).toContain("Oche can't start");
    expect(text).toContain(join(desktop.dir, "Oche"));
    expect(text).toContain("EEXIST");
    expect(await game.closed()).toBe(1);
  });
});

test("saves the run while a virus scanner opens every new file for a moment", async () => {
  test.setTimeout(240_000);
  await withDesktop(async (desktop) => {
    desktop.put("settings/display.json", WINDOWED);
    let game = await desktop.start();
    let { page } = game;
    /**
     * Pauses while the save stays held, so the save on pausing waits in vain. Gives what the save held then:
     * once it is let go of, the game may save again before the test can look.
     */
    const pauseInVain = async (): Promise<string> => {
      const held = await desktop.hold([join(desktop.dir, "saves", "run.save")], "writes");
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("pause-note")).toContainText("can't write its saves", FRAME);
      const kept = savedRun(desktop.dir);
      await held.release();
      return kept;
    };
    await newRun(page);
    await expect(page.getByTestId("timer-seconds")).toHaveText(/^1[0-4]s$/, FRAME);
    const scanner = await desktop.scan("saves", 60);

    // Played on a little and left at once: the save as the page goes still waits for the scanner.
    await pauseInVain();
    await page.getByTestId("resume").click();
    await expect(page.getByTestId("pause")).toBeHidden(FRAME);
    // Not what `pauseInVain` gives: a save made since then would pass for the one on quitting.
    const resumed = savedRun(desktop.dir);
    // A frame later, so there is something to save on quitting even if the game has only just saved.
    await page.evaluate(() => {
      requestAnimationFrame(() => window.ocheDesktop?.quit());
    });
    expect(await game.closed()).toBe(0);
    expect(savedRun(desktop.dir)).not.toBe(resumed);

    // Left paused, the game saves by itself once it has the patience to wait again.
    game = await desktop.start();
    page = game.page;
    await page.getByTestId("continue-run").click(FRAME);
    await expect(page.getByTestId("title")).toBeHidden(FRAME);
    await page.waitForTimeout(1500);
    const before = await pauseInVain();
    await expect.poll(() => savedRun(desktop.dir) !== before, FRAME).toBe(true);
    await expect(page.getByTestId("pause-note")).toBeHidden();
    await scanner.release();
    expect(game.errors).toEqual([]);
  });
});

test("ends with a message when the picture is lost for good, and goes on when it comes back", async () => {
  test.setTimeout(120_000);
  await withDesktop(async (desktop) => {
    desktop.put("settings/display.json", WINDOWED);
    const game = await desktop.start();
    const { page } = game;
    await expect(page.getByTestId("title-name")).toHaveText("Oche", FRAME);
    const lose = (backAfterMs: number | null) =>
      page.evaluate((ms) => {
        const gl = document.querySelector("canvas")?.getContext("webgl2");
        const context = gl?.getExtension("WEBGL_lose_context");
        if (!context) throw new Error("the game has no WebGL context");
        context.loseContext();
        if (ms !== null) setTimeout(() => context.restoreContext(), ms);
      }, backAfterMs);
    await lose(1000);
    // Longer than the game waits for its picture.
    await page.waitForTimeout(PICTURE_WAIT_MS + 3000);
    expect(await drawnPerSecond(page, 500, 2)).toBeGreaterThan(0);

    await lose(null);
    const text = closeErrorBox(game.pid);
    expect(text).toContain("Oche has stopped");
    expect(text).toContain("graphics driver crashed");
    expect(await game.closed()).toBe(1);
  });
});

test("has its effects, music and crowd ready after the first click", async () => {
  test.setTimeout(240_000);
  await withDesktop(async (desktop) => {
    desktop.put("settings/display.json", WINDOWED);
    const game = await desktop.start();
    const { page } = game;
    await expect(page.getByTestId("title-name")).toHaveText("Oche", FRAME);
    // The packaged game has no test hook, so this listens in on its worker and on what it plays.
    await page.addInitScript(() => {
      const heard: Heard = { workers: [], made: [], failed: [], played: [] };
      Object.assign(window, { heard });
      const jobs = new Map<number, Job>();
      window.Worker = class extends Worker {
        constructor(url: string | URL, options?: WorkerOptions) {
          super(url, options);
          heard.workers.push(String(url));
          this.addEventListener("error", () => heard.failed.push("the worker"));
          this.addEventListener("message", ({ data }) => {
            const job = jobs.get(data.id);
            if (job === undefined) return;
            if (!("made" in data)) heard.failed.push(job.kind);
            else if (job.kind === "effect") {
              const seconds = data.made.channels[0].length / data.made.rate;
              heard.made.push({ kind: job.kind, id: job.id, seconds });
            } else heard.made.push({ kind: job.kind, id: "", seconds: 0 });
          });
        }
        override postMessage(message: { id: number; job: Job }): void {
          jobs.set(message.id, message.job);
          super.postMessage(message);
        }
      };
      const { start } = AudioBufferSourceNode.prototype;
      AudioBufferSourceNode.prototype.start = function (...args) {
        heard.played.push({ loops: this.loop, seconds: this.buffer?.duration ?? 0 });
        start.apply(this, args);
      };
    });
    await page.reload();
    const heard = () => page.evaluate(() => (window as unknown as { heard: Heard }).heard);
    await expect(page.getByTestId("title-settings")).toBeVisible(FRAME);
    expect((await heard()).played).toEqual([]);
    await page.getByTestId("title-settings").click(FRAME);

    // The worker's script loads under the page's security policy, and makes everything.
    const READY = { timeout: 120_000 };
    const { workers } = await heard();
    expect(workers).toEqual([expect.stringMatching(/^oche:\/\/game\/assets\/worker-.+\.js$/)]);
    const playing = async () => {
      const { played } = await heard();
      return {
        // The crowd is three loops, and the music is parts far longer than any effect.
        crowd: played.filter(({ loops }) => loops).length,
        music: played.some(({ loops, seconds }) => !loops && seconds > 8),
      };
    };
    await expect.poll(playing, READY).toEqual({ crowd: 3, music: true });
    const effects = async () =>
      (await heard()).made.filter(({ kind }) => kind === "effect").map(({ id }) => id);
    await expect.poll(async () => (await effects()).sort(), READY).toEqual([...EFFECT_IDS].sort());

    // The next press on a button is heard.
    const press = (await heard()).made.find(({ id }) => id === "press")?.seconds ?? 0;
    expect(press).toBeGreaterThan(0);
    const presses = async () =>
      (await heard()).played.filter(({ seconds }) => Math.abs(seconds - press) < 0.001).length;
    const before = await presses();
    await page.getByTestId("settings-button").click(FRAME);
    await expect.poll(presses).toBeGreaterThan(before);
    expect((await heard()).failed).toEqual([]);
    expect(game.errors).toEqual([]);
  });
});

test("holds the mouse for a flick, and has it back where it was", async () => {
  test.setTimeout(240_000);
  await withDesktop(async (desktop) => {
    desktop.put("settings/display.json", WINDOWED);
    const { page, pid } = await desktop.start();
    await newRun(page);
    await page.getByTestId("settings-button").click(FRAME);
    await page.getByTestId("settings-tab-game").click(FRAME);
    await page.getByTestId("flick").click(FRAME);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("settings-panel")).toBeHidden(FRAME);
    await page.evaluate(() => {
      const held: boolean[] = [];
      Object.assign(window, { held });
      document.addEventListener("pointerlockchange", () =>
        held.push(document.pointerLockElement !== null),
      );
    });
    for (const left of ["2", "1"]) {
      // Far enough to leave the window, and the screen too.
      const { before, after } = flickWithMouse(pid, { x: 480, y: 200 }, 900);
      expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(3);
      await expect(page.getByTestId("darts-left")).toHaveAttribute("data-left", left, FRAME);
    }
    expect(await page.evaluate(() => (window as unknown as { held: boolean[] }).held)).toEqual([
      ...[true, false],
      ...[true, false],
    ]);
  });
});

test("pauses when the window loses the focus, and stays paused when it comes back", async () => {
  test.setTimeout(120_000);
  await withDesktop(async (desktop) => {
    desktop.put("settings/display.json", WINDOWED);
    const { page, pid } = await desktop.start();
    // Playwright tells pages they always have the focus. This page has to feel the real one.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: false });
    await newRun(page);
    await expect(page.getByTestId("timer-seconds")).toHaveText(/^1[0-4]s$/, FRAME);
    await expect(page.getByTestId("pause")).toBeHidden();
    minimizeWindow(pid, true);
    await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(false);
    minimizeWindow(pid, false);
    await expect(page.getByTestId("pause")).toBeVisible(FRAME);
    const left = await page.getByTestId("timer-seconds").textContent();
    await page.waitForTimeout(2500);
    await expect(page.getByTestId("timer-seconds")).toHaveText(left ?? "");
    await expect(page.getByTestId("pause")).toBeVisible();
  });
});

test("switches between a window and fullscreen, changes the resolution, and keeps the options", async () => {
  test.setTimeout(240_000);
  await withDesktop(async (desktop) => {
    desktop.put("settings/display.json", WINDOWED);
    let game = await desktop.start();
    let { page } = game;
    const size = () => page.getByTestId("resolution");
    const fullscreen = () => page.getByTestId("fullscreen");
    /** The page's size in the screen's pixels, and the 3D picture's height. */
    const measure = () =>
      page.evaluate(() => ({
        window: `${Math.round(innerWidth * devicePixelRatio)} × ${Math.round(innerHeight * devicePixelRatio)}`,
        lines: document.querySelector("canvas")?.height ?? 0,
        covers: innerWidth === screen.width && innerHeight === screen.height,
      }));
    const options = () => size().locator("option").allTextContents();
    const chosen = () => size().evaluate((el: HTMLSelectElement) => el.selectedOptions[0]?.text);

    await page.getByTestId("title-settings").click(FRAME);
    await page.getByTestId("settings-tab-picture").click(FRAME);
    await expect(fullscreen()).not.toBeChecked();
    await expect(page.getByTestId("vsync")).toBeChecked();
    await expect(page.getByTestId("vsync-note")).toHaveText(
      "Changing VSync takes a restart of the game.",
    );
    await shot(page, "options-windowed");

    // VSync is on as the drawing process starts.
    expect(await game.gpuCommandLine()).not.toContain("--disable-gpu-vsync");

    // Windowed: the resolution is the size of the picture in the window.
    for (const option of (await options()).slice(0, 2)) {
      await size().selectOption(option);
      await expect.poll(async () => (await measure()).window, FRAME).toBe(option);
    }
    const windowed = await chosen();
    // Windows moves the window to a corner at another size. It stays there, at its own size.
    const place = () => page.evaluate(() => [screenX, screenY].join());
    const centered = await place();
    snapWindow(game.pid, 700, 620);
    await expect.poll(place, FRAME).not.toBe(centered);
    await expect.poll(async () => (await measure()).window, FRAME).toBe(windowed);
    expect(await place()).not.toBe(centered);

    // Fullscreen: the window covers the screen, and the resolution is how finely the scene draws.
    await fullscreen().check();
    await expect.poll(async () => (await measure()).covers, FRAME).toBe(true);
    const native = (await options()).at(-1);
    expect(await chosen()).toBe(native);
    const smallest = (await options())[0] ?? "";
    await size().selectOption(smallest);
    await expect
      .poll(async () => (await measure()).lines, FRAME)
      .toBe(Number(smallest.split(" × ")[1]));
    expect((await measure()).covers).toBe(true);

    // VSync waits for a restart, and says so.
    await page.getByTestId("vsync").uncheck();
    await expect(page.getByTestId("vsync-note")).toHaveText("Restart the game to turn VSync off.");
    await shot(page, "options-fullscreen");
    await page.getByTestId("settings-tab-sound").click(FRAME);
    await page.getByTestId("volume").fill("35");

    // F11 goes back to the window, at the size it had.
    await page.keyboard.press("Escape");
    await page.keyboard.press("F11");
    await expect.poll(async () => (await measure()).window, FRAME).toBe(windowed);
    // The volume moves once more in the moment the game is quit, before it would be stored.
    await page.evaluate(() => {
      const find = <T extends HTMLElement>(id: string) =>
        document.querySelector<T>(`[data-testid="${id}"]`);
      const volume = find<HTMLInputElement>("volume");
      if (volume === null) throw new Error("there is no volume slider");
      volume.value = "36";
      volume.dispatchEvent(new Event("input", { bubbles: true }));
      find("quit-game")?.click();
    });
    expect(await game.closed()).toBe(0);
    expect(game.errors).toEqual([]);

    // Everything is kept.
    game = await desktop.start();
    page = game.page;
    // Without VSync nothing holds the page back. The click still has to come through in time, also
    // on a GPU far slower than the page, once a few frames had the time to pile up.
    await expect(page.getByTestId("title-settings")).toBeVisible(FRAME);
    await page.waitForTimeout(3000);
    const clicked = Date.now();
    await page.getByTestId("title-settings").click(CLICK_WITHOUT_VSYNC);
    await expect(page.getByTestId("volume")).toBeVisible(CLICK_WITHOUT_VSYNC);
    console.log(`without VSync a click took ${Date.now() - clicked} ms`);
    await expect(page.getByTestId("volume")).toHaveValue("36");
    expect((await measure()).window).toBe(windowed);
    await page.getByTestId("settings-tab-picture").click(CLICK_WITHOUT_VSYNC);
    expect(await chosen()).toBe(windowed);
    await expect(page.getByTestId("vsync")).not.toBeChecked();
    // VSync is off now where it counts: in the process that draws.
    const drawing = await game.gpuCommandLine();
    expect(drawing).toContain("--type=gpu-process");
    expect(drawing).toContain("--disable-gpu-vsync");
    await expect(page.getByTestId("vsync-note")).toHaveText(
      "Changing VSync takes a restart of the game.",
    );
  });
});

test("draws far more frames with VSync off than with it on", async () => {
  test.setTimeout(240_000);
  await withDesktop(async (desktop) => {
    const measure = async (vsync: boolean) => {
      desktop.put("settings/display.json", JSON.stringify({ ...JSON.parse(WINDOWED), vsync }));
      const game = await desktop.start();
      await expect(game.page.getByTestId("title-name")).toHaveText("Oche", FRAME);
      // The first frames are slow, and the queue takes a moment to learn how fast the GPU is.
      await drawnPerSecond(game.page, 1000, 5);
      const drawn = await drawnPerSecond(game.page, 3000, 5);
      const empty = await emptyFramesPerSecond(game.page, 3000);
      await game.kill();
      console.log(
        `VSync ${vsync ? "on" : "off"}: ${drawn.toFixed(1)} frames/s in the game, ${empty.toFixed(0)} on an empty page`,
      );
      return { drawn, empty };
    };
    const on = await measure(true);
    const off = await measure(false);
    expect(off.empty).toBeGreaterThan(3 * on.empty);
    // Software drawing is far slower than any screen, so there VSync can't change the game's rate.
    // `src/render/frame-queue.test.ts` covers the queue on every speed.
    if (!process.env.CI) expect(off.drawn).toBeGreaterThan(3 * on.drawn);
  });
});

test("leaves the game to one that runs, and says so when another program holds its files", async () => {
  test.setTimeout(180_000);
  await withDesktop(async (desktop) => {
    // A backup holds the display options as the game starts, so it doesn't know them.
    desktop.put("settings/display.json", WINDOWED);
    const options = join(desktop.dir, "settings", "display.json");
    const held = await desktop.hold([options], "all");
    const game = await desktop.start();
    const { page } = game;
    await page.getByTestId("title-settings").click(FRAME);
    await page.getByTestId("settings-tab-picture").click(FRAME);
    await expect(page.getByTestId("fullscreen")).toBeChecked();
    await page.getByTestId("vsync").uncheck();
    await expect(page.getByTestId("settings-not-kept")).toBeVisible(FRAME);
    await held.release();
    // The change after that finds the player's window, and keeps the change made meanwhile.
    await expect(() => expect(readFileSync(options, "utf8")).toBe(WINDOWED)).toPass(FRAME);
    await page.getByTestId("vsync").check();
    await expect(page.getByTestId("fullscreen")).not.toBeChecked(FRAME);
    await expect(page.getByTestId("settings-not-kept")).toBeHidden();
    expect(JSON.parse(readFileSync(options, "utf8"))).toEqual({
      ...JSON.parse(WINDOWED),
      fullscreen: null,
    });
    // The window says which build it is.
    expect(titleOf(game.pid)).toMatch(/^Oche \d+\.\d+\.\d+ \([0-9a-f]{7}\+?\)$/);

    // A second start ends without a word, and the first goes on. Ending too early crashes only some
    // starts, so there are many (`electron/leave.ts`).
    const codes: (number | null)[] = [];
    for (let round = 0; round < SECOND_STARTS.rounds; round++) {
      const starts = Array.from({ length: SECOND_STARTS.atOnce }, () => desktop.launch("."));
      codes.push(...(await Promise.all(starts.map((start) => start.closed()))));
    }
    expect(codes).toEqual(codes.map(() => 0));
    await expect(page.getByTestId("fullscreen")).toBeVisible();
    await game.kill();

    // The same lock, but no game.
    writeFileSync(join(desktop.dir, "lockfile"), "");
    const locked = await desktop.hold([join(desktop.dir, "lockfile")], "all");
    const second = desktop.launch(".");
    const text = closeErrorBox(second.pid);
    expect(text).toContain("Oche can't start");
    expect(text).toContain("Another program is using a file");
    expect(await second.closed()).toBe(1);
    await locked.release();
  });
});

test("opens in fullscreen, and keeps the page in its sandbox, off the network and in the game", async () => {
  test.setTimeout(90_000);
  await withDesktop(async (desktop) => {
    const { page } = await desktop.start();
    await expect(page.getByTestId("title-name")).toHaveText("Oche", FRAME);
    // With no options kept yet, the game opens in fullscreen.
    await expect
      .poll(
        () =>
          page.evaluate(
            () => [innerWidth, innerHeight].join() === [screen.width, screen.height].join(),
          ),
        FRAME,
      )
      .toBe(true);
    expect(page.url()).toBe("oche://game/");
    const found = await page.evaluate(async () => {
      const reach = (url: string): Promise<string> =>
        fetch(url).then(
          (r) => String(r.status),
          () => "blocked",
        );
      const script = document.createElement("script");
      script.textContent = "window.injected = true";
      document.body.append(script);
      const opened = window.open("https://example.invalid/");
      const page = window as unknown as Record<string, unknown>;
      const bad = (use: () => unknown): string => {
        try {
          use();
          return "allowed";
        } catch {
          return "refused";
        }
      };
      return {
        node: [typeof page.require, typeof page.process, typeof page.module],
        bridge: Object.keys(window.ocheDesktop ?? {}).sort(),
        network: await reach("https://example.invalid/"),
        disk: await reach("file:///C:/Windows/win.ini"),
        outside: await reach("oche://game/..%5C..%5Cpackage.json"),
        shell: await reach("oche://game/../dist-electron/main.js"),
        injected: page.injected ?? null,
        opened: opened === null,
        escape: bad(() => window.ocheDesktop?.storage.write("saves", "../run", "x")),
      };
    });
    expect(found).toEqual({
      node: ["undefined", "undefined", "undefined"],
      bridge: ["display", "quit", "storage"],
      network: "blocked",
      disk: "blocked",
      outside: "404",
      shell: "404",
      injected: null,
      opened: true,
      escape: "refused",
    });
    expect(await webRtcTraffic(page)).toEqual({ udp: 0, tcp: 0 });
    await page.evaluate(() => {
      location.href = "https://example.invalid/";
    });
    await page.waitForTimeout(500);
    // Playwright waits for a navigation that was called off, so this asks the page itself.
    expect(
      await page.evaluate(() => [
        location.href,
        document.querySelector('[data-testid="title-name"]')?.textContent,
      ]),
    ).toEqual(["oche://game/", "Oche"]);
  });
});

test("keeps the player's own names beside the career, and takes a file of them", async () => {
  test.setTimeout(240_000);
  const SAMPLE = new URL("../../src/scenarios/career/saved/pub.txt", import.meta.url);
  await withDesktop(async (desktop) => {
    desktop.put("settings/display.json", WINDOWED);
    desktop.put("saves/career.save", readFileSync(SAMPLE, "utf8"));
    const kept = (): string => {
      const path = join(desktop.dir, "saves", "career-names.save");
      return existsSync(path) ? readFileSync(path, "utf8") : "";
    };
    const { page } = await desktop.start();
    await page.getByTestId("open-career").click(FRAME);
    await page.getByTestId("career-nav-history").click(FRAME);
    await page.getByTestId("career-to-names").click(FRAME);
    await expect(page.getByTestId("career-names-list")).toBeVisible(FRAME);
    await page.getByTestId("career-names-list").getByRole("option").first().click(FRAME);
    await page.getByTestId("career-name-last").fill("Example");
    await page.getByTestId("career-name-keep").click(FRAME);
    await expect(page.getByTestId("career-names-count")).toHaveText("1 person renamed.", FRAME);
    expect(kept()).toContain('"last":"Example"');

    const chooser = page.waitForEvent("filechooser");
    await page.getByTestId("career-names-load").click(FRAME);
    const events = [{ event: "seaside", name: "Example Cup" }];
    const file = { format: "oche-names", version: 1, events, careers: [] };
    const buffer = Buffer.from(JSON.stringify(file), "utf8");
    await (await chooser).setFiles({ name: "x.json", mimeType: "application/json", buffer });
    // A question that comes up by itself takes no press for a moment.
    await expect(page.getByTestId("career-question")).toBeVisible(FRAME);
    await expect(page.getByTestId("hud")).toHaveAttribute("data-unread", "false", FRAME);
    await page.getByTestId("career-answer-take").click(FRAME);
    const both = "1 event and 1 person renamed.";
    await expect(page.getByTestId("career-names-count")).toHaveText(both, FRAME);
    expect(kept()).toContain("Example Cup");
    await shot(page, "career-names");
  });
});

test("says on the title when the saves folder can't be written, and plays on", async () => {
  test.setTimeout(90_000);
  await withDesktop(async (desktop) => {
    desktop.put("settings/display.json", WINDOWED);
    // A file where the folder should be, so every write fails.
    writeFileSync(join(desktop.dir, "saves"), "not a folder");
    // And a folder where the settings' file should be.
    mkdirSync(join(desktop.dir, "settings", "settings.json"));
    const { page } = await desktop.start();
    await newRun(page);
    await expect(page.getByTestId("title")).toBeHidden(FRAME);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("pause-note")).toHaveText(
      "Oche can't write its saves here, so the runs you play aren't kept.",
      FRAME,
    );
    await page.getByTestId("pause-settings").click(FRAME);
    await expect(page.getByTestId("settings-not-kept")).toBeHidden();
    await page.getByTestId("mute").check();
    await expect(page.getByTestId("settings-not-kept")).toHaveText(
      "Oche can't save your settings here, so they only last until you close it.",
    );
    await shot(page, "settings-not-kept");
  });
});
