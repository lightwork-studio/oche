import { asInvented } from "../../core/career/names/show";
import type { PersonId } from "../../core/career/world/types";
import type { Look } from "../../core/content/cast";
import { lookOfPlayer } from "./face";
import { lookOfPerson } from "./person-face";
import { type CareerSource, personIn } from "./source";

/**
 * How somebody looks: the player as they made themselves, everybody else from who they are. Their face stays
 * the same whatever the player calls them.
 */
export function lookIn(source: CareerSource, id: PersonId): Look {
  const person = personIn(source, id);
  const { look, world } = source.career;
  return id === world.playerId
    ? lookOfPlayer(look, person.country)
    : lookOfPerson(asInvented(person));
}
