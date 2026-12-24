import { type Browser, chromium, type Page } from "@playwright/test";
import { within } from "../testing/within";

/** How long a connection may go without a page of the game before another one is tried. */
const CONNECTION_MS = 5_000;
/** How long a page may take to answer. A frame on CI takes up to 2.5 s, and the page answers after it. */
const ANSWER_MS = 10_000;
/** How long to wait before looking again. */
const LOOK_AGAIN_MS = 50;

export interface PageSearch {
  readonly limitMs: number;
  /** Fails once the game has ended, and the search with it. */
  readonly ended?: Promise<never>;
}

/**
 * Finds the page with the address `url` as the game starts, once it answers. `seen` is told of the pages at
 * once, before they answer.
 *
 * It keeps to the one connection, and a crash ends it: the game starts its page over by itself, and a
 * search that took the new page would call that a good start.
 */
export async function startedPage(
  browser: Browser,
  url: string,
  search: PageSearch & { readonly seen?: (page: Page) => void },
): Promise<Page> {
  const known = new Set<Page>();
  let crashed = (): void => {};
  const crash = new Promise<never>((_resolve, reject) => {
    crashed = () => reject(new Error("the page crashed as the game started"));
  });
  return searchFor("after its start", search, crash, async (look) => {
    for (const page of pagesOf(browser, look)) {
      if (!known.has(page)) {
        known.add(page);
        page.on("crash", crashed);
        search.seen?.(page);
      }
      const loaded = page.url() === url ? await answer(page, look) : null;
      if (loaded === null) continue;
      // It crashed before this connection could hear of it.
      if (loaded !== "reload") return page;
      crashed();
    }
    return null;
  });
}

/**
 * Finds the page with the address `url` that takes a crashed one's place, behind Chromium's debugging port at
 * `endpoint`, once it answers.
 *
 * It looks again and again, and connects anew when a connection shows nothing. While the game replaces the
 * page, a new connection can have no page at all, or one with an empty address, and it may never hear of the
 * one that comes. Waiting for that connection's next page then takes for ever (#24).
 */
export async function pageAfterCrash(
  endpoint: string,
  url: string,
  search: PageSearch,
): Promise<Page> {
  let browser: Browser | null = null;
  let until = 0;
  return searchFor("after the crash", search, null, async (look) => {
    if (browser !== null && Date.now() > until) {
      // Only disconnects: the game goes on.
      await browser.close().catch(() => {});
      browser = null;
    }
    if (browser === null) {
      browser = await chromium.connectOverCDP(endpoint, { timeout: search.limitMs });
      look.connections++;
      until = Date.now() + CONNECTION_MS;
    }
    for (const page of pagesOf(browser, look)) {
      if (page.url() === url && (await answer(page, look)) !== null) return page;
    }
    return null;
  });
}

/** What a search has seen, for its error. */
interface Look {
  connections: number;
  last: string;
}

/** Looks until there is a page, until `crash` or the game's end stops it, or until the time is over. */
async function searchFor(
  when: string,
  { limitMs, ended }: PageSearch,
  crash: Promise<never> | null,
  find: (look: Look) => Promise<Page | null>,
): Promise<Page> {
  const look: Look = { connections: 0, last: "nothing" };
  let over = false;
  const looking = async (): Promise<Page> => {
    while (!over) {
      try {
        const page = await find(look);
        if (page !== null) return page;
      } catch (error) {
        look.last = error instanceof Error ? (error.message.split("\n")[0] ?? "") : String(error);
      }
      await new Promise((resolve) => setTimeout(resolve, LOOK_AGAIN_MS));
    }
    throw new Error("the search is over");
  };
  const stops = [crash, ended].filter((stop) => stop != null);
  try {
    // Those that stop it go first: a page that crashed before it was found isn't the game's.
    return await within(
      limitMs,
      () => `the game showed no page ${when} (${told(look)})`,
      Promise.race([...stops, looking()]),
    );
  } finally {
    over = true;
  }
}

function told({ connections, last }: Look): string {
  return connections === 0
    ? `at last: ${last}`
    : `connected ${connections} times, at last: ${last}`;
}

function pagesOf(browser: Browser, look: Look): Page[] {
  const pages = browser.contexts().flatMap((context) => context.pages());
  look.last = pages.length === 0 ? "no page" : `a page at "${pages.map((p) => p.url()).join()}"`;
  return pages;
}

/** How the page was loaded, "navigate" or "reload", once its script runs. One that crashed never says. */
async function answer(page: Page, look: Look): Promise<string | null> {
  const said = page.evaluate(() => {
    if (document.readyState === "loading") return null;
    const [entry] = performance.getEntriesByType("navigation");
    return entry instanceof PerformanceNavigationTiming ? entry.type : "navigate";
  });
  // Noted first, since the search can run out of time meanwhile.
  const { last } = look;
  look.last = `${last} that hasn't answered yet`;
  try {
    const loaded = await within(ANSWER_MS, "the page didn't answer", said);
    look.last = last;
    return loaded;
  } catch {
    return null;
  }
}
