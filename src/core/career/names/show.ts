import type { CareerApi } from "../api";
import type { TourApi } from "../tour/api";
import type { EventKind, EventPlan } from "../tour/types";
import type { Person, World } from "../world/types";
import { calledBy, eventCalled, namedEvent, seriesOf } from "./events";
import { type NamedPerson, type Names, NO_NAMES, peopleIn } from "./names";

/**
 * Lays the player's names over what the screens are told. It wraps only the functions that look something up.
 * Those that change a career are the game's own and never see a name, so a career goes on the same with and
 * without them.
 */
export interface Called {
  person(person: Person, world: World): Person;
  event(plan: EventPlan): EventPlan;
  /** A series without the number of the night: "The Thursday Eight". */
  series(kind: EventKind): string;
  /** The Card School, as somebody who writes from there. */
  readonly school: string;
  /** The same in the middle of a sentence, where everybody knows which one is meant: "the School". */
  readonly theSchool: string;
}

/** Who somebody is to the game, for what goes by the name it gave them. */
const inventedOf = new WeakMap<Person, Person>();

/** Somebody as the game knows them, whatever they are called on the screen. Their face comes from that. */
export function asInvented(person: Person): Person {
  return inventedOf.get(person) ?? person;
}

export function calledWith(names: Names): Called {
  /** Nobody and nothing in them changes, only the lists they are in, so each is made once. */
  const worlds = new WeakMap<World["people"], ReadonlyMap<number, NamedPerson>>();
  const people = new WeakMap<Person, Person>();
  const events = new WeakMap<EventPlan, EventPlan>();
  const series = (kind: EventKind): string => {
    const event = namedEvent(seriesOf(kind) ?? kind);
    return event === null ? "" : calledBy(event, names.events);
  };
  const school = names.events.get("school");
  return {
    person(person, world) {
      let given = worlds.get(world.people);
      if (given === undefined) {
        given = peopleIn(names, world);
        worlds.set(world.people, given);
      }
      const name = given.get(person.id);
      if (name === undefined || inventedOf.has(person)) return person;
      let shown = people.get(person);
      if (shown === undefined) {
        const { first, last, nickname } = name;
        shown = { ...person, first, last, nickname };
        inventedOf.set(shown, person);
        people.set(person, shown);
      }
      return shown;
    },
    event(plan) {
      if (names.events.size === 0) return plan;
      let shown = events.get(plan);
      if (shown === undefined) {
        const name = eventCalled(plan, names.events);
        shown = name === plan.name ? plan : { ...plan, name };
        events.set(plan, shown);
      }
      return shown;
    },
    series,
    school: school ?? `The ${series("school-first")}`,
    theSchool: school === undefined ? "the School" : `the ${school.replace(/^The /, "")}`,
  };
}

/** Everybody and everything as the game calls them. */
export const INVENTED: Called = calledWith(NO_NAMES);

type Shown = Pick<TourApi, "calendar" | "drawOf" | "personOf" | "ranking" | "defended">;

/** What the screens ask the tour, with the names over it. */
export function namedTour(tour: Shown, called: Called): Shown {
  const seasons = new WeakMap<readonly EventPlan[], readonly EventPlan[]>();
  return {
    drawOf: tour.drawOf,
    ranking: tour.ranking,
    defended: tour.defended,
    personOf: (world, id) => called.person(tour.personOf(world, id), world),
    calendar(season) {
      const plans = tour.calendar(season);
      let shown = seasons.get(plans);
      if (shown === undefined) {
        shown = plans.map(called.event);
        seasons.set(plans, shown);
      }
      return shown;
    },
  };
}

/** What the screens call, with the names over all that it says. */
export function namedApi(api: CareerApi, called: Called): CareerApi {
  return {
    ...api,
    previewEvent(career, event) {
      const preview = api.previewEvent(career, event);
      return { ...preview, plan: called.event(preview.plan) };
    },
    openTip(career) {
      const tip = api.openTip(career);
      if (tip === null) return null;
      return { ...tip, event: { ...tip.event, plan: called.event(tip.event.plan) } };
    },
    emptyBreak(career) {
      const rests = api.emptyBreak(career);
      if (rests === null) return null;
      const { back, tooDear } = rests;
      return {
        back: called.event(back),
        tooDear: tooDear === null ? null : { ...tooDear, plan: called.event(tooDear.plan) },
      };
    },
    due(career) {
      const due = api.due(career);
      if (due === null) return null;
      return {
        ...due,
        event: called.event(due.event),
        opponent: called.person(due.opponent, career.world),
      };
    },
    viewMessage: (career, message) => api.viewMessage(career, message, called),
  };
}
