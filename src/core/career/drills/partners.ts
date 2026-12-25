import type { CareerOpponent } from "../match/setup";
import type { Career } from "../types";
import { idOf, strengthNow } from "../week/self";
import { opponentProfile } from "../world/strength";
import type { Person } from "../world/types";

/**
 * Who comes to the back room for a practice match: somebody the player should beat, somebody as good as
 * they are, and somebody to learn from. They are people of the career's own world.
 */
export const PARTNER_KINDS = ["weaker", "even", "stronger"] as const;
export type PartnerKind = (typeof PARTNER_KINDS)[number];

const AGAINST: Readonly<Record<PartnerKind, number>> = { weaker: 0.85, even: 1, stronger: 1.15 };

export interface Partner {
  readonly kind: PartnerKind;
  readonly person: Person;
}

/** The three, by who throws nearest to what is wanted. The same career always asks the same three. */
export function partnersFor(career: Career): readonly Partner[] {
  const { average } = strengthNow(career);
  const player = idOf(career.world);
  const taken = new Set([player]);
  return PARTNER_KINDS.map((kind) => {
    const wanted = average * AGAINST[kind];
    let person: Person | null = null;
    for (const p of career.world.people) {
      if (p.retired !== null || taken.has(p.id)) continue;
      const nearer = person === null || off(p, wanted) < off(person, wanted);
      if (nearer) person = p;
    }
    if (person === null) throw new RangeError("there is nobody to practise with");
    taken.add(person.id);
    return { kind, person };
  });
}

/** A partner as a match takes them. Nobody is nervous in a back room. */
export function partnerAtBoard(person: Person): CareerOpponent {
  const { average, checkoutRate } = opponentProfile(person);
  return {
    name: `${person.first} ${person.last}`,
    profile: { average: Math.round(average), checkoutRate },
    nerve: person.nerve,
  };
}

function off({ average }: Person, wanted: number): number {
  return Math.abs(average - wanted);
}
