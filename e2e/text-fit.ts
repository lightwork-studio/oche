import type { Page } from "@playwright/test";
import { TEXT_SIZES } from "../src/platform/settings";
import { NOTICES } from "../src/ui/hud-model";

/** The windows that the career's screens have to fit in. */
export const WINDOWS = [
  [800, 600],
  [1024, 768],
  [1280, 720],
  [1280, 800],
  [1920, 1080],
  [3440, 1440],
  [1280, 1024],
  [900, 900],
  [600, 900],
] as const;

/**
 * How much larger the letters of the wide cut are, in percent. The game brings its fonts along, but Linux rounds
 * each letter's width to a whole pixel, and a line that is full on one system takes a second line on another.
 * Measured on lines of the game in letters of 9 to 40 pixels, that makes a line up to 5.1 % wider. So every
 * screen has to have room for a little more than that. The wide cut itself isn't rounded, so it is the same
 * everywhere, and a page that is too full fails on every system.
 */
const WIDE = 108;

/** How far out the board goes, its numbers included, in its millimetres. */
const BOARD_MM = 225;

/**
 * What is wrong with the HUD's writing as it stands on the page, in every text size, each in the game's fonts
 * as they are (`own`) and a little larger in lines of the same height (`wide`).
 *
 * It is all done in one go in the page, since the test's trace makes every trip there expensive. It sets the
 * size as the setting does (`options.spec.ts` changes it there), without a trip through the settings.
 *
 * With `clear`, what that selector finds also has to keep off the board and its numbers.
 */
export async function textFaults(page: Page, clear: string | null = null): Promise<string[]> {
  return page.evaluate(faultsOnPage, { sizes: TEXT_SIZES, wide: WIDE, clear, board: BOARD_MM });
}

/** The longest there is to say about the save. */
export const longestNotice = (): string =>
  Object.values(NOTICES).reduce((a, b) => (b.length > a.length ? b : a));

/** Puts a notice about the save on the page as it stands, or takes it away. */
export async function showNotice(page: Page, words: string | null): Promise<void> {
  await page.evaluate((words) => {
    const get = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    const [box, text] = [get("save-notice"), get("save-notice-text")];
    if (box === null || text === null) throw new Error("no place for a notice on the page");
    box.hidden = words === null;
    text.textContent = words;
  }, words);
}

/** The page's part of `textFaults`. It runs there, so it stands on its own. */
async function faultsOnPage({
  sizes,
  wide,
  clear,
  board,
}: {
  sizes: readonly string[];
  wide: number;
  clear: string | null;
  board: number;
}): Promise<string[]> {
  const root = document.querySelector<HTMLElement>("[data-text-size]");
  const hud = document.querySelector<HTMLElement>('[data-testid="hud"]');
  if (root === null || hud === null) throw new Error("no HUD on the page");
  const kinds = ["sign", "chalk", "ui"].map((kind) => `--kit-font-${kind}`);

  /** Declares the wide cut beside each of the game's fonts, and loads it. */
  const makeWide = async (): Promise<void> => {
    if (document.querySelector("#wide-fonts") !== null) return;
    const faces = [...document.styleSheets].flatMap((sheet) =>
      [...sheet.cssRules].filter((rule) => rule instanceof CSSFontFaceRule),
    );
    if (faces.length === 0) throw new Error("the page has no fonts of its own");
    const style = document.createElement("style");
    style.id = "wide-fonts";
    // Without the rounding, also on buttons, which don't take that over from what they are in.
    const exact = "[data-wide] * { text-rendering: geometricPrecision; }";
    style.textContent = faces
      .map(({ style: face, parentStyleSheet }) => {
        const url = /url\("?([^")]+)"?\)/.exec(face.getPropertyValue("src"))?.[1] ?? "";
        const file = new URL(url, parentStyleSheet?.href ?? location.href).href;
        const family = face.getPropertyValue("font-family").replace(/"/g, "");
        const weight = face.getPropertyValue("font-weight");
        return `@font-face { font-family: "${family} Wide"; src: url("${file}"); font-weight: ${weight}; size-adjust: ${wide}%; }`;
      })
      .concat(exact)
      .join("\n");
    document.head.append(style);
    const made = [...document.fonts].filter((f) => f.family.includes("Wide"));
    if (made.length !== faces.length) throw new Error("the wide cut lacks a font");
    await Promise.all(made.map((f) => f.load()));
  };
  const setCut = (cut: "own" | "wide"): void => {
    for (const kind of kinds) hud.style.removeProperty(kind);
    hud.toggleAttribute("data-wide", cut === "wide");
    if (cut === "own") return;
    for (const kind of kinds) {
      const own = getComputedStyle(hud).getPropertyValue(kind);
      hud.style.setProperty(kind, own.replace(/"(Oche \w+)"/, '"$1 Wide"'));
    }
  };

  /**
   * What is wrong with the writing now: writing that leaves the window, is cut off by what holds it, sticks
   * out of its panel, card or button, or lies over other writing, buttons and cards that stick out of what
   * they are on, and pieces of the HUD that lie over each other.
   */
  const look = (): string[] => {
    const faults: string[] = [];
    type Rect = { left: number; top: number; right: number; bottom: number };
    /** The most two things may reach into each other, in pixels: less than the space over a letter. */
    const SLACK = 1.5;
    const inside = (a: Rect, b: Rect): boolean =>
      a.left >= b.left - SLACK &&
      a.right <= b.right + SLACK &&
      a.top >= b.top - SLACK &&
      a.bottom <= b.bottom + SLACK;
    const meet = (a: Rect, b: Rect): boolean =>
      Math.min(a.right, b.right) - Math.max(a.left, b.left) > SLACK &&
      Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > SLACK;
    const nameOf = (e: Element): string =>
      (e as HTMLElement).dataset.testid ?? `.${e.className.toString().split(" ").at(-1)}`;
    const seen = (e: HTMLElement): boolean => {
      if (e.getClientRects().length === 0) return false;
      for (let at: HTMLElement | null = e; at !== null && at !== hud; at = at.parentElement) {
        const style = getComputedStyle(at);
        if (style.visibility === "hidden" || Number(style.opacity) < 0.05) return false;
      }
      return true;
    };

    // The screen on top hides what is under it, more or less, so only what is on it counts.
    const screens = [
      ...hud.querySelectorAll<HTMLElement>(".hud-screen, .hud-result, .hud-settings-panel"),
    ].filter(seen);
    const top = screens.at(-1);
    /** Whether `e` is what the player looks at now. */
    const onTop = (e: Element): boolean =>
      top === undefined || top.contains(e) || e.closest(".hud-notice, .hud-prompts") !== null;

    /** The parts that may scroll where they are too long. */
    const PAGES =
      ".hud-book-page, .hud-settings-page, .hud-scrolls, .hud-style-cards, .hud-shop-body";
    const scrolls = (e: Element): boolean => /auto|scroll/.test(getComputedStyle(e).overflowY);

    /**
     * What `e` scrolls with, if anything. What is placed out of the flow goes with what it is placed in: a
     * button in the corner of its row scrolls with the row, one placed over the page doesn't.
     */
    const pageOf = (e: Element): Element | null => {
      let at: Element | null = e;
      while (at !== null && at !== hud) {
        if (at.matches(PAGES) && scrolls(at)) return at;
        const { position } = getComputedStyle(at);
        if (position === "fixed") return null;
        at =
          position === "absolute" && at instanceof HTMLElement ? at.offsetParent : at.parentElement;
      }
      return null;
    };

    /** Every element with writing of its own, and the box round that writing. */
    const texts = [...hud.querySelectorAll<HTMLElement>("*")].flatMap((e) => {
      const own = [...e.childNodes].filter((n) => n.nodeType === 3 && n.textContent?.trim() !== "");
      if (own.length === 0 || e.tagName === "OPTION" || !onTop(e) || !seen(e)) return [];
      const lines = own.flatMap((n) => {
        const range = document.createRange();
        range.selectNodeContents(n);
        return [...range.getClientRects()].filter((r) => r.width > 0);
      });
      // A letter fills about two thirds of its line's box.
      const size = Number.parseFloat(getComputedStyle(e).fontSize);
      // What is scrolled out of sight isn't on show.
      const page = pageOf(e)?.getBoundingClientRect();
      const rects = lines
        .map((r) => {
          const spare = Math.max(0, (r.height - size * 0.75) / 2);
          return { left: r.left, right: r.right, top: r.top + spare, bottom: r.bottom - spare };
        })
        .filter((r) => page === undefined || (r.bottom < page.bottom && r.top > page.top));
      return rects.length === 0
        ? []
        : [{ e, rects, says: `${nameOf(e)} "${e.textContent?.trim().slice(0, 24)}"` }];
    });

    const BOXES =
      ".hud-panel, .hud-chalkboard, .hud-cardstock, button, .hud-owned, .hud-badge, .hud-slot, .hud-banter";
    /** Whether `a` keeps to `b`, up and down only where `b` doesn't scroll. Nothing scrolls sideways. */
    const keepsTo = (a: Rect, b: Rect, scrolled: boolean): boolean =>
      inside(scrolled ? { left: a.left, right: a.right, top: b.top, bottom: b.bottom } : a, b);
    for (const { e, rects, says } of texts) {
      let scrolled = false;
      let boxed = false;
      for (let at: HTMLElement | null = e; at !== null && at !== hud; at = at.parentElement) {
        const style = getComputedStyle(at);
        const r = at.getBoundingClientRect();
        if (scrolls(at)) scrolled = true;
        const clips = style.overflowX !== "visible" || style.overflowY !== "visible";
        if (clips && rects.some((t) => !keepsTo(t, r, scrolled))) {
          faults.push(`cut off by ${nameOf(at)}: ${says}`);
          break;
        }
        if (!boxed && !scrolled && at.matches(BOXES)) {
          boxed = true;
          if (rects.some((t) => !inside(t, r))) faults.push(`out of ${nameOf(at)}: ${says}`);
        }
      }
      const view = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
      if (rects.some((t) => !keepsTo(t, view, scrolled))) faults.push(`out of the window: ${says}`);
    }
    // The title scrolls only for the note that nothing is saved. With all else on it, it fits.
    const title = hud.querySelector<HTMLElement>(".hud-title-card");
    const note = hud.querySelector<HTMLElement>('[data-testid="title-note"]');
    if (title !== null && note?.hidden === true && onTop(title) && seen(title)) {
      const over = title.scrollHeight - title.clientHeight;
      if (over > 1) faults.push(`the title is ${over} px too long`);
    }
    // A button keeps to its card and a card to its panel, not just the writing to the button.
    for (const e of hud.querySelectorAll<HTMLElement>(BOXES)) {
      const holder = e.parentElement?.closest<HTMLElement>(BOXES);
      if (holder === null || holder === undefined || !onTop(e) || !seen(e)) continue;
      let scrolled = false;
      for (let at = e.parentElement; at !== null && !scrolled; at = at.parentElement) {
        scrolled = scrolls(at);
        if (at === holder) break;
      }
      if (!keepsTo(e.getBoundingClientRect(), holder.getBoundingClientRect(), scrolled)) {
        faults.push(`out of ${nameOf(holder)}: ${nameOf(e)}`);
      }
    }
    // A value that says one thing, such as "0 of 11", reads as one only on one line. What it is of may take
    // two, and so may a value with more to it, such as "5 legs, run score 12,158".
    for (const { e, rects, says } of texts) {
      if (/, |[·(]/.test(e.textContent ?? "")) continue;
      if (!e.matches(".hud-stats td:not(:first-child), .hud-goal-progress, .hud-book-count"))
        continue;
      if (Math.max(...rects.map((r) => r.top)) > Math.min(...rects.map((r) => r.bottom))) {
        faults.push(`on more than one line: ${says}`);
      }
    }
    // The way on from a screen is always on show, also where the rest of it scrolls.
    const WAYS_ON =
      ".hud-shop-foot button, .hud-screen-buttons button, .hud-result .hud-action, .hud-style-back, .hud-book-back";
    for (const e of hud.querySelectorAll<HTMLElement>(WAYS_ON)) {
      if (!onTop(e) || !seen(e)) continue;
      const { left, top, width, height } = e.getBoundingClientRect();
      // Neither cut off nor covered: the mouse finds it all over.
      const shown = [0.1, 0.9].every((x) =>
        [0.2, 0.8].every((y) =>
          e.contains(document.elementFromPoint(left + x * width, top + y * height)),
        ),
      );
      if (!shown) faults.push(`${nameOf(e)} is out of sight`);
    }
    texts.forEach((a, i) => {
      for (const b of texts.slice(i + 1)) {
        if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
        // These come up over the rest for a moment, and the gamepad's buttons are looked at below.
        const APART = ".hud-callout, .hud-gold-pop, .hud-prompts";
        if ((a.e.closest(APART) ?? null) !== (b.e.closest(APART) ?? null)) continue;
        if (a.rects.some((r) => b.rects.some((q) => meet(r, q)))) {
          faults.push(`${a.says} over ${b.says}`);
        }
      }
    });

    const pieces = [
      ...hud.querySelectorAll<HTMLElement>(
        ".hud-side > *, .hud-turn, .hud-right > *, .hud-rival, .hud-banter, .hud-notice, .hud-prompts, .hud-card, .hud-gear, .hud-help, .hud-lesson",
      ),
    ].filter((e) => seen(e) && (e.matches(".hud-gear") || onTop(e)));
    const boxOf = (e: HTMLElement): Rect => {
      if (!e.matches(".hud-help")) return e.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(e);
      return range.getBoundingClientRect();
    };
    pieces.forEach((a, i) => {
      const r = boxOf(a);
      if (
        r.left < -SLACK ||
        r.top < -SLACK ||
        r.right > innerWidth + SLACK ||
        r.bottom > innerHeight + SLACK
      ) {
        faults.push(`${nameOf(a)} leaves the window`);
      }
      for (const b of pieces.slice(i + 1)) {
        // The settings' button and the gamepad's stand in a corner of a wide card, where it has nothing.
        if (a.matches(".hud-card") && b.matches(".hud-gear, .hud-prompts")) continue;
        if (!a.contains(b) && !b.contains(a) && meet(r, boxOf(b))) {
          faults.push(`${nameOf(a)} over ${nameOf(b)}`);
        }
      }
    });
    const corners = [
      ["the settings' button", ".hud-gear"],
      ["the gamepad's buttons", ".hud-prompts"],
    ] as const;
    for (const [name, selector] of corners) {
      const corner = hud.querySelector<HTMLElement>(selector);
      if (corner === null || !seen(corner)) continue;
      if (selector === ".hud-gear" && top?.matches(".hud-settings-panel") === true) continue;
      const r = corner.getBoundingClientRect();
      for (const { e, rects, says } of texts) {
        if (corner.contains(e)) continue;
        // What scrolls comes out from under it, but it still has to end beside it or above it.
        let held = e.parentElement;
        while (held !== null && !(scrolls(held) && held.scrollHeight > held.clientHeight + 1)) {
          held = held.parentElement;
        }
        if (held !== null) {
          const page = held.getBoundingClientRect();
          const column = { left: page.left, top: page.top, right: page.right, bottom: page.bottom };
          if (meet(column, r)) faults.push(`${nameOf(held)} scrolls under ${name}`);
          continue;
        }
        const button = e.closest("button")?.getBoundingClientRect();
        if ((button === undefined ? rects : [button]).some((b) => meet(b, r))) {
          faults.push(`${says} under ${name}`);
        }
      }
    }
    if (clear !== null) {
      const hook = window.__oche;
      const kept = [...hud.querySelectorAll<HTMLElement>(clear)].filter(seen);
      if (hook === undefined || kept.length === 0) throw new Error(`no ${clear} on the page`);
      const middle = hook.boardToViewport({ x: 0, y: 0 });
      const across = hook.boardToViewport({ x: 100, y: 0 });
      const [x, y] = [middle.x * innerWidth, middle.y * innerHeight];
      for (const e of kept) {
        const { left, top, right, bottom } = e.getBoundingClientRect();
        const away = Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));
        const mm = (away * 100) / (across.x * innerWidth - x);
        if (mm <= board) faults.push(`${nameOf(e)} is ${Math.floor(mm)} mm from the bull`);
      }
    }
    return [...new Set(faults)];
  };

  await makeWide();
  const set = root.dataset.textSize;
  const found: string[] = [];
  for (const size of sizes) {
    root.dataset.textSize = size;
    for (const cut of ["own", "wide"] as const) {
      setCut(cut);
      found.push(...look().map((fault) => `${size}, ${cut}: ${fault}`));
    }
  }
  setCut("own");
  root.dataset.textSize = set;
  return found;
}
