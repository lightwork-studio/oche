import { findCharacter } from "./cast";
import type { ContentRegistry } from "./registry";
import type { ContentDef } from "./schema";

/**
 * Any Other Business, the last boss's rule: she brings back the rules of the bosses the run has met, one
 * after another. The rules `houseRule` has a piece for (`quirks.ts`) are pieces of hers, each with the
 * round it starts in. The others play beside it, each as the effect it is, from the round it starts in.
 *
 * The round goes by the venue, so there is one of each. A run whose record doesn't say whom it met, such
 * as one from an old save, gets the rules her content names: those of the three bosses there were then.
 */
export const OLD_BUSINESS = "any-other-business";

type Numbers = Readonly<Record<string, number>>;

/** The round each rule comes back in, and the piece of `houseRule` that is it, if one is. */
const COMES_BACK: Readonly<Record<string, { readonly from: number; readonly piece?: string }>> = {
  "closed-for-inspection": { from: 1, piece: "shutFrom" },
  "tide-table": { from: 1 },
  "second-helpings": { from: 2, piece: "feedFrom" },
  "snowed-under": { from: 2 },
  "last-orders": { from: 3, piece: "clockFrom" },
  "quiz-night": { from: 3 },
};

const ROUNDS = [1, 2, 3];
const PIECES = Object.values(COMES_BACK).flatMap(({ piece }) => piece ?? []);

/** The rules that come back for a run that `met` those people, in their order, or null for her content's own. */
function broughtBack(met: readonly string[]): readonly string[] | null {
  const rules = met
    .map((id) => findCharacter(id)?.quirk ?? "")
    .filter((id) => Object.hasOwn(COMES_BACK, id));
  const inOrder = ROUNDS.flatMap(
    (round) => rules.find((id) => COMES_BACK[id]?.from === round) ?? [],
  );
  return inOrder.length === ROUNDS.length ? inOrder : null;
}

/**
 * The content IDs of the effects that `quirk` is in a leg of a run that `met` those people before: itself,
 * and for the last boss's also the rules that play beside it.
 */
export function quirkEffects(quirk: string | null, met: readonly string[]): readonly string[] {
  if (quirk === null) return [];
  if (quirk !== OLD_BUSINESS) return [quirk];
  const beside = (broughtBack(met) ?? []).filter((id) => COMES_BACK[id]?.piece === undefined);
  return [quirk, ...beside];
}

/** The numbers each of `quirkEffects` starts the leg with, by content ID. */
export function quirkNumbers(
  quirk: string | null,
  met: readonly string[],
  content: Pick<ContentRegistry, "get">,
): Readonly<Record<string, Numbers>> {
  const rules = quirk === OLD_BUSINESS ? broughtBack(met) : null;
  return Object.fromEntries(
    quirkEffects(quirk, met).map((id) => {
      const { numbers } = content.get(id).effect;
      if (rules === null) return [id, { ...numbers }];
      if (id === quirk) {
        const off = Object.fromEntries(PIECES.map((piece) => [piece, 0]));
        const on = rules.flatMap((rule) => {
          const { from = 0, piece } = COMES_BACK[rule] ?? {};
          return piece === undefined ? [] : [[piece, from] as const];
        });
        return [id, { ...numbers, ...off, ...Object.fromEntries(on) }];
      }
      // What a rule makes of the boss whose it is stays with them: she only has it read out.
      const own = Object.hasOwn(numbers, "rival") ? { rival: 1 } : {};
      const from = Object.hasOwn(numbers, "from") ? { from: COMES_BACK[id]?.from ?? 1 } : {};
      return [id, { ...numbers, ...own, ...from }];
    }),
  );
}

/** What each of them does, for the card of the leg that brings it back. */
const IN_SHORT: Readonly<Record<string, string>> = {
  "closed-for-inspection": "a quarter of the board shuts",
  "tide-table": "the tide turns the rings",
  "second-helpings": "two darts in a number feed your rival",
  "snowed-under": "three hits bury a number",
  "last-orders": "trebles move your clock",
  "quiz-night": "the board asks for a number",
};

/**
 * What is coming, in its order, in a leg of a run that `met` those people, or null for any other quirk. The
 * HUD shows no round, so none is named.
 */
export function oldBusinessDetail({ id }: ContentDef, met: readonly string[]): string | null {
  if (id !== OLD_BUSINESS) return null;
  const rules = broughtBack(met);
  return rules === null ? null : `First ${rules.map((r) => IN_SHORT[r]).join(", then ")}`;
}
