import { type Browser, chromium, type Page } from "@playwright/test";

/** How long a connection may go without a page of the game before another one is tried. */
const CONNECTION_MS = 5_000;
/** How long a page may take to answer. A frame on CI takes up to 2.5 s, and the page answers after it. */
const ANSWER_MS = 10_000;

export interface PageSearch {
  /** What has just happened, for the error: "after the crash". */
  readonly when: string;
  readonly limitMs: number;
  /** A connection that is there already, to look at first. It stays open. */
  readonly browser?: Browser;
  /** Told of every page as soon as it is seen, also of one that never becomes the game's. */
  readonly seen?: (page: Page) => void;
}

/**
 * Finds the page with the address `url` behind Chromium's debugging port at `endpoint`, once it answers.
 *
 * It looks again and again, and connects anew when a connection shows nothing. While the game replaces a
 * page that crashed, a new connection can have no page at all, or one with an empty address, and it may
 * never hear of the one that comes. Waiting for that connection's next page then takes for ever (#24).
 */
export async function findPage(endpoint: string, url: string, search: PageSearch): Promise<Page> {
  const deadline = Date.now() + search.limitMs;
  const left = (): number => Math.max(1, deadline - Date.now());
  const known = new Set<Page>();
  let connections = 0;
  let last = "no connection";
  let browser = search.browser;
  while (Date.now() < deadline) {
    try {
      browser ??= await chromium.connectOverCDP(endpoint, { timeout: left() });
      connections++;
      const until = Math.min(deadline, Date.now() + CONNECTION_MS);
      do {
        const pages = browser.contexts().flatMap((context) => context.pages());
        last = pages.length === 0 ? "no page" : `a page at "${pages.map((p) => p.url()).join()}"`;
        for (const page of pages) {
          if (!known.has(page)) search.seen?.(page);
          known.add(page);
          if (page.url() !== url) continue;
          if (await answers(page, Math.min(ANSWER_MS, left()))) return page;
          last += " that doesn't answer";
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      } while (Date.now() < until);
    } catch (error) {
      last = error instanceof Error ? (error.message.split("\n")[0] ?? "") : String(error);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    // Only disconnects: the game goes on.
    if (browser !== search.browser) await browser?.close().catch(() => {});
    browser = undefined;
  }
  throw new Error(
    `the game showed no page ${search.when} within ${search.limitMs / 1000} s: ` +
      `connected ${connections} times, and at last there was ${last}`,
  );
}

/** Whether the page's script runs. One that crashed never says. */
async function answers(page: Page, ms: number): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), ms);
  });
  const said = page.evaluate(() => document.readyState !== "loading").catch(() => false);
  try {
    return await Promise.race([said, late]);
  } finally {
    clearTimeout(timer);
  }
}
