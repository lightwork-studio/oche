import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Browser, chromium, expect, type Page, test } from "@playwright/test";
import { withDesktop } from "../electron/e2e/desktop-game";
import { pageAfterCrash, startedPage } from "../electron/e2e/game-page";

/**
 * How the desktop tests (`electron/e2e/`) find the game's page, tried on a browser without a window: a page
 * that crashes and is loaded again, as the desktop shell does it. And how they clean up. No game is started.
 */
const LIMIT_MS = 20_000;

// Room for a browser's start and more than one search on a busy PC.
test.describe.configure({ timeout: 90_000 });

interface Shell {
  /** Connects to the browser, as `startedPage` needs it. */
  connect(): Promise<Browser>;
  /** `pageAfterCrash` on this browser. */
  afterCrash(): Promise<Page>;
  /** The address of the page it opened. */
  readonly url: string;
  /** Fails once the browser has ended. */
  readonly ended: Promise<never>;
  /** Ends the browser. */
  end(): void;
}

/** Runs `use` with a browser of its own. With `slowly`, its page isn't loaded until it is loaded again. */
async function withShell(slowly: boolean, use: (shell: Shell) => Promise<void>): Promise<void> {
  let asked = 0;
  const server = createServer(({ url }, response) => {
    response.writeHead(url === "/" ? 200 : 404, { "Content-Type": "text/html" });
    const first = url === "/" && ++asked === 1;
    // More than Chromium waits for before it shows a page that is still coming.
    response.write(`<!doctype html><title>Oche</title>${" ".repeat(4096)}`);
    if (!(slowly && first)) response.end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  const dir = mkdtempSync(join(tmpdir(), "oche-desktop-page-"));
  const child = spawn(
    chromium.executablePath(),
    ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${dir}`, url],
    { stdio: ["ignore", "ignore", "pipe"], windowsHide: true },
  );
  const exit = new Promise<number | null>((resolve) => child.once("exit", resolve));
  const ended = exit.then((code) => {
    throw new Error(`the game closed with ${code}`);
  });
  ended.catch(() => {});
  const connections = new Set<Browser>();
  try {
    const listening = new Promise<string>((resolve) => {
      let output = "";
      child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
        output += chunk;
        const address = /DevTools listening on (ws:\S+)/.exec(output)?.[1];
        if (address !== undefined) resolve(address);
      });
    });
    const endpoint = await Promise.race([listening, ended]);
    await use({
      async connect() {
        const browser = await chromium.connectOverCDP(endpoint);
        connections.add(browser);
        return browser;
      },
      async afterCrash() {
        const page = await pageAfterCrash(endpoint, url, { limitMs: LIMIT_MS, ended });
        const browser = page.context().browser();
        if (browser !== null) connections.add(browser);
        return page;
      },
      url,
      ended,
      end: () => child.kill(),
    });
  } finally {
    child.kill();
    await exit;
    // The connections hear of it a little later. As a test ends, Playwright saves a trace of every one it
    // still takes for open, and the test fails when there is no browser behind it any more.
    await Promise.all([...connections].map(disconnected));
    server.closeAllConnections();
    server.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  }
}

async function disconnected(browser: Browser): Promise<void> {
  if (browser.isConnected()) {
    await new Promise<void>((resolve) => browser.once("disconnected", () => resolve()));
  }
}

/** Crashes `page`, waits until it has, and gives what loads it again. */
async function crash(page: Page): Promise<() => Promise<unknown>> {
  const cdp = await page.context().newCDPSession(page);
  const gone = page.waitForEvent("crash");
  // It never answers: the page is gone.
  void cdp.send("Page.crash").catch(() => {});
  await gone;
  return () => cdp.send("Page.reload");
}

test("finds the page that takes a crashed one's place, also when a connection never hears of it", async () => {
  await withShell(false, async ({ connect, afterCrash, url, ended }) => {
    const browser = await connect();
    const reload = await crash(await startedPage(browser, url, { limitMs: LIMIT_MS, ended }));
    const early = await connect();
    const pages = () => early.contexts().flatMap((context) => context.pages());
    expect(pages()).toEqual([]);
    const search = afterCrash();
    await new Promise((resolve) => setTimeout(resolve, 2000));
    await reload();
    expect(await (await search).title()).toBe("Oche");
    // The page is there, and the connection made before it still has none: it would wait for ever.
    expect(pages()).toEqual([]);
  });
});

test("fails at once when the page crashes as it starts, though it is loaded again", async () => {
  await withShell(true, async ({ connect, afterCrash, url, ended }) => {
    const browser = await connect();
    let again: Promise<unknown> | null = null;
    const search = startedPage(browser, url, {
      limitMs: LIMIT_MS,
      ended,
      seen(page) {
        again ??= crash(page).then((reload) => reload());
      },
    });
    await expect(search).rejects.toThrow("the page crashed as the game started");
    await again;
    // It is back, as in the desktop shell, which starts the page over once.
    await afterCrash();
  });
});

test("fails when the page crashed before there was a connection to hear of it", async () => {
  await withShell(false, async ({ connect, afterCrash, url, ended }) => {
    const browser = await connect();
    const reload = await crash(await startedPage(browser, url, { limitMs: LIMIT_MS, ended }));
    await reload();
    await afterCrash();
    const late = await connect();
    await expect(startedPage(late, url, { limitMs: LIMIT_MS, ended })).rejects.toThrow(
      "the page crashed as the game started",
    );
  });
});

test("fails with the exit code when the game ends as it starts", async () => {
  await withShell(true, async ({ connect, url, ended, end }) => {
    const browser = await connect();
    const search = startedPage(browser, url, { limitMs: LIMIT_MS, ended });
    end();
    await expect(search).rejects.toThrow("the game closed with");
  });
});

test("says that the page doesn't answer when it hangs", async () => {
  await withShell(false, async ({ connect, url, ended }) => {
    const browser = await connect();
    const page = await startedPage(browser, url, { limitMs: LIMIT_MS, ended });
    const busy = page.evaluate(() => {
      const until = Date.now() + 4000;
      while (Date.now() < until);
    });
    await expect(startedPage(browser, url, { limitMs: 1000, ended })).rejects.toThrow(
      `at last: a page at "${url}" that hasn't answered yet`,
    );
    await busy;
    await startedPage(browser, url, { limitMs: LIMIT_MS, ended });
  });
});

test("a test that fails with files held says why, and leaves no folder behind", async () => {
  let dir = "";
  const failed = withDesktop(async (desktop) => {
    dir = desktop.dir;
    desktop.put("saves/run.save", "a run");
    await desktop.hold([join(dir, "saves", "run.save")], "writes");
    throw new Error("the test's own");
  });
  await expect(failed).rejects.toThrow("the test's own");
  expect(existsSync(dir)).toBe(false);
});
