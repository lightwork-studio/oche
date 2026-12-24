/**
 * What is wrong with the HUD's writing as it stands on the page: writing that leaves the window, is cut off
 * by what holds it, sticks out of its panel, card or button, or lies over other writing, and pieces of the
 * HUD that lie over each other. Runs in the page, so it stands on its own.
 */
export function textFaults(): string[] {
  const faults: string[] = [];
  const hud = document.querySelector<HTMLElement>('[data-testid="hud"]');
  if (hud === null) throw new Error("no HUD on the page");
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

  const scrolls = (e: Element): boolean => /auto|scroll/.test(getComputedStyle(e).overflowY);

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
    const pages = e.closest(".hud-book-page, .hud-settings-page, .hud-scrolls");
    const page = pages !== null && scrolls(pages) ? pages.getBoundingClientRect() : undefined;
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
  for (const { e, rects, says } of texts) {
    let scrolled = false;
    let boxed = false;
    for (let at: HTMLElement | null = e; at !== null && at !== hud; at = at.parentElement) {
      const style = getComputedStyle(at);
      const r = at.getBoundingClientRect();
      if (scrolls(at)) scrolled = true;
      const clips = style.overflowX !== "visible" || style.overflowY !== "visible";
      if (clips && !scrolled && rects.some((t) => !inside(t, r))) {
        faults.push(`cut off by ${nameOf(at)}: ${says}`);
        break;
      }
      if (!boxed && !scrolled && at.matches(BOXES)) {
        boxed = true;
        if (rects.some((t) => !inside(t, r))) faults.push(`out of ${nameOf(at)}: ${says}`);
      }
    }
    const view = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
    if (!scrolled && rects.some((t) => !inside(t, view))) faults.push(`out of the window: ${says}`);
  }
  texts.forEach((a, i) => {
    for (const b of texts.slice(i + 1)) {
      if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
      if (
        a.e.closest(".hud-callout, .hud-gold-pop") ||
        b.e.closest(".hud-callout, .hud-gold-pop")
      ) {
        continue;
      }
      if (a.rects.some((r) => b.rects.some((q) => meet(r, q)))) {
        faults.push(`${a.says} over ${b.says}`);
      }
    }
  });

  const pieces = [
    ...hud.querySelectorAll<HTMLElement>(
      ".hud-side > *, .hud-turn, .hud-right > *, .hud-rival, .hud-notice, .hud-prompts, .hud-card, .hud-gear, .hud-help, .hud-lesson",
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
      // The settings' button stands in a corner of a wide card, where the card has nothing.
      if (a.matches(".hud-card") && b.matches(".hud-gear")) continue;
      if (!a.contains(b) && !b.contains(a) && meet(r, boxOf(b))) {
        faults.push(`${nameOf(a)} over ${nameOf(b)}`);
      }
    }
  });
  const gear = hud.querySelector(".hud-gear")?.getBoundingClientRect();
  if (gear !== undefined && top?.matches(".hud-settings-panel") !== true) {
    for (const { e, rects, says } of texts) {
      const button = e.closest("button")?.getBoundingClientRect();
      if ((button === undefined ? rects : [button]).some((r) => meet(r, gear))) {
        faults.push(`${says} under the settings' button`);
      }
    }
  }
  return [...new Set(faults)];
}
