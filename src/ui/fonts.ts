/**
 * The UI kit's fonts (`kit.css`), as CSS font shorthands: one per face the kit declares. They
 * ship with the game in `src/ui/fonts/`, so nothing loads from the network.
 */
export const UI_FONTS: readonly string[] = [
  '400 16px "Oche Sign"',
  '400 16px "Oche Chalk"',
  '500 16px "Oche UI"',
  '600 16px "Oche UI"',
  '700 16px "Oche UI"',
];

/**
 * How long the game waits for its fonts before it starts without them, in milliseconds. It is as
 * long as `font-display: block` hides text that waits for a font, so by then the browser shows
 * that text in the fallback font.
 */
export const FONT_LIMIT_MS = 3000;

/**
 * Loads every face in `UI_FONTS`, before the game starts. A browser only fetches a font once some
 * text on show uses it, so a screen first shown later (the shop, the cards) would otherwise draw a
 * frame in the fallback font, and the HUD would lay out twice.
 *
 * Resolves once all are in, or after `limitMs` at the latest, and never rejects: a face that fails
 * to load, or whose request never answers, leaves its fallback in place rather than stopping the
 * game. A face that arrives late still replaces its fallback. With a `limitMs` of null it waits
 * for as long as the fonts take.
 */
export async function loadUiFonts(
  fonts: Pick<FontFaceSet, "load">,
  limitMs: number | null = FONT_LIMIT_MS,
): Promise<void> {
  const loaded = Promise.all(UI_FONTS.map((font) => fonts.load(font).catch(() => [])));
  if (limitMs === null) {
    await loaded;
    return;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, limitMs);
  });
  await Promise.race([loaded, limit]);
  clearTimeout(timer);
}
