import { NAMED_EVENTS } from "../../core/career/names/events";
import { inventedName, type Names, worldMark } from "../../core/career/names/names";
import type { World } from "../../core/career/world/types";

/** The longest names there can be: made of words, and of the widest letter without a break. */
export const LONG_NAMES = {
  words: {
    first: "Maximiliana-Jane",
    last: "Montgomery-Wimbles",
    nickname: "The Very Longest Example",
    event: "The Very Long Example Invitation",
  },
  wide: {
    first: "W".repeat(16),
    last: "W".repeat(18),
    nickname: "W".repeat(24),
    event: "W".repeat(32),
  },
} as const;

/** Names for everybody in a world but the player, and for every event and series. */
export function everybodyNamed(
  { seed, people, playerId }: World,
  { first, last, nickname, event }: (typeof LONG_NAMES)[keyof typeof LONG_NAMES],
): Names {
  return {
    events: new Map(NAMED_EVENTS.map(({ key }) => [key, event])),
    careers: [
      {
        world: worldMark({ seed }),
        people: people
          .filter(({ id }) => id !== playerId)
          .map((p) => {
            const { id, country } = p;
            return { id, was: inventedName(p), country, first, last, nickname };
          }),
      },
    ],
  };
}
