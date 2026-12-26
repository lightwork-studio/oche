/**
 * What somebody says when their quirk acts, whoever they are. A line goes with something the HUD says of
 * the quirk (`quirkStatus`), so it comes up when that does, and never says what the screen doesn't.
 */
export interface QuirkRemark {
  /** The quirk's content ID. */
  readonly quirk: string;
  /** How the HUD's line starts. */
  readonly when: string;
  /** What they say then, each once at most while the game is open. */
  readonly lines: readonly string[];
}

const remark = (quirk: string, when: string, ...lines: string[]): QuirkRemark =>
  Object.freeze({ quirk, when, lines: Object.freeze(lines) });

export const QUIRK_REMARKS: readonly QuirkRemark[] = Object.freeze([
  remark(
    "copycat",
    "Their first two",
    "Oh, are we doing that one now?",
    "Good idea. I'll have it.",
  ),
  remark("copycat", "Wise to you", "Hang on. That was a rotten idea."),
  remark("unlucky-number", "Rattled", "Not that one. Anything but that one.", "Did you have to?"),
  remark("shuts-number", "The ", "That one's shut. You've had enough of it."),
  remark("same-old-double", "Put off", "That's my double you're standing in.", "Do you mind?"),
  remark(
    "quiet-please",
    "Put off",
    "Some of us are trying to concentrate.",
    "Must they cheer like that?",
    "I'll wait until everyone has quite finished.",
  ),
  remark("ill-wind", "A breeze", "Bit of fresh air. Does you good."),
  remark("ill-wind", "Blowing a gale", "Is that window bothering you?", "Mind your hat."),
  remark("ill-wind", "Shut from", "It'll be stuffy in here by ten."),
  remark("seen-it-before", "Seen that", "Seen it.", "That again. Very restful."),
  remark(
    "seen-it-before",
    "Thrown",
    "Now what was that supposed to be?",
    "Pick one and stay on it!",
  ),
  remark(
    "rattled",
    "Rattled",
    "That's put me right off, that has.",
    "Nobody said you could do that.",
  ),
  remark("slow-starter", "Found the range", "There we are. Now I'm awake."),
  remark("closer", "Can smell", "This is the bit I like."),
  remark("front-runner", "Behind", "I don't care for the view from back here."),
  remark("warms-up", "Warm as toast", "Now I'm warm. Shame for you."),
]);

/** The remark that goes with what the HUD says of the quirk `id` now and didn't `before`, or null. */
export function remarkOn(
  id: string,
  before: readonly string[],
  now: readonly string[],
): QuirkRemark | null {
  const says = (status: readonly string[], when: string) => status.some((s) => s.startsWith(when));
  return (
    QUIRK_REMARKS.find((r) => r.quirk === id && says(now, r.when) && !says(before, r.when)) ?? null
  );
}
