import { createRng } from "../../rng";
import { livingById } from "../world/find";
import type { Person, PersonId, PubLeague, PubTeam, World } from "../world/types";
import { PUB_AUTUMN, PUB_SPRING } from "./calendar";
import { shuffled, winnerOf } from "./draws";
import type { EventDraw, EventPlan } from "./types";

/**
 * The pub league: eight teams of the area, four a side, everybody against everybody at home and
 * away. A night is four singles for each pair of teams.
 */

export const TEAMS = 8;
export const SIDE = 4;
const NIGHTS = [...PUB_AUTUMN, ...PUB_SPRING];
/** Who plays in the pub: around this average, and never much better. */
const LEVEL = 41;
const TOO_GOOD = 58;

const TEAM_NAMES = [
  "The Anchor",
  "The Barley Mow",
  "The Black Cat",
  "The Blue Boar",
  "The Bricklayers",
  "The Coach House",
  "The Copper Kettle",
  "The Crossed Keys",
  "The Dog & Ladder",
  "The Fiddler",
  "The Three Herons",
  "The Lamplighter",
  "The Old Mill",
  "The Quarryman",
  "The Railway",
  "The Tin Whistle",
];

const isPubPlayer = (p: Person): boolean => p.card === null && p.average < TOO_GOOD;

/**
 * Free players for a team, those nearest to the pub's level first. Should there ever be too few of
 * them, the others come after them, those without a card first: a team always finds its players.
 */
function locals(
  world: Pick<World, "people" | "playerId">,
  taken: ReadonlySet<PersonId>,
): PersonId[] {
  const last = (p: Person): number => (isPubPlayer(p) ? 0 : p.card === null ? 1 : 2);
  return [...livingById(world.people).values()]
    .filter((p) => p.id !== world.playerId && !taken.has(p.id))
    .sort(
      (a, b) =>
        last(a) - last(b) ||
        Math.abs(a.average - LEVEL) - Math.abs(b.average - LEVEL) ||
        a.id - b.id,
    )
    .map((p) => p.id);
}

/** A new league. The player, if there is one without a card, is in the first team. */
export function newLeague(
  world: Pick<World, "people" | "playerId" | "seed">,
  season: number,
  home?: string,
): PubLeague {
  const rng = createRng(`${world.seed}|pub|${season}`);
  const names = shuffled(
    TEAM_NAMES.filter((name) => name !== home),
    rng,
  );
  const player = world.people.find((p) => p.id === world.playerId && p.card === null);
  const people = shuffled(locals(world, new Set()).slice(0, TEAMS * SIDE), rng);
  const teams = Array.from({ length: TEAMS }, (_, i): PubTeam => {
    const members = people.slice(i * SIDE, (i + 1) * SIDE);
    const name = (i === 0 ? home : undefined) ?? (names[i] as string);
    return {
      name,
      members: i === 0 && player !== undefined ? [player.id, ...members] : members,
      played: 0,
      won: 0,
      drawn: 0,
      for: 0,
      against: 0,
    };
  });
  return { season, teams, champions: null };
}

/** The player joins the first team. */
export function joinLeague(pub: PubLeague, player: PersonId): PubLeague {
  const teams = pub.teams.map((team, i) =>
    i === 0 ? { ...team, members: [player, ...team.members.filter((id) => id !== player)] } : team,
  );
  return { ...pub, teams };
}

/** Which teams meet on a night, home side first: everybody meets once, then the other way round. */
export function fixtures(night: number): readonly (readonly [home: number, away: number])[] {
  const rounds = TEAMS - 1;
  const round = night % rounds;
  // The first team stays, the others go round it.
  const at = (place: number): number => (place === 0 ? 0 : 1 + ((place - 1 + round) % rounds));
  return Array.from({ length: TEAMS / 2 }, (_, i) => {
    const pair = [at(i), at(TEAMS - 1 - i)] as const;
    const swap = (i === 0 && round % 2 === 1) !== night >= rounds;
    return swap ? [pair[1], pair[0]] : pair;
  });
}

const nightOf = (plan: EventPlan): number => NIGHTS.indexOf(plan.week);

/** The singles of a night, two and two: four for each pair of teams. */
export function nightField(
  world: World,
  plan: EventPlan,
  isFree: (id: PersonId) => boolean,
): PersonId[] {
  const rng = createRng(`${world.seed}|${plan.id}|line-up`);
  const { teams } = world.pub;
  const spare = locals(world, new Set(teams.flatMap((t) => t.members))).filter(isFree);
  const lineUps = teams.map(({ members }) => {
    const side = members.filter(isFree).slice(0, SIDE);
    side.push(...spare.splice(0, SIDE - side.length));
    return shuffled(side, rng);
  });
  return fixtures(nightOf(plan)).flatMap(([home, away]) =>
    Array.from({ length: SIDE }, (_, i) => [
      lineUps[home]?.[i] as PersonId,
      lineUps[away]?.[i] as PersonId,
    ]).flat(),
  );
}

/** The league after a night. */
export function afterNight(pub: PubLeague, plan: EventPlan, draw: EventDraw): PubLeague {
  const teams = pub.teams.map((t) => ({ ...t }));
  const matches = draw.rounds[0]?.matches ?? [];
  fixtures(nightOf(plan)).forEach(([home, away], f) => {
    const singles = matches.slice(f * SIDE, (f + 1) * SIDE);
    const homeWins = singles.filter((m) => winnerOf(m) === m.a).length;
    const count = (index: number, wins: number): void => {
      const team = teams[index];
      if (team === undefined) return;
      const lost = SIDE - wins;
      teams[index] = {
        ...team,
        played: team.played + 1,
        won: team.won + (wins > lost ? 1 : 0),
        drawn: team.drawn + (wins === lost ? 1 : 0),
        for: team.for + wins,
        against: team.against + lost,
      };
    };
    count(home, homeWins);
    count(away, SIDE - homeWins);
  });
  const isLast = nightOf(plan) === NIGHTS.length - 1;
  const after = { ...pub, teams };
  return isLast ? { ...after, champions: leagueTable(after)[0]?.name ?? null } : after;
}

/** The teams by points, two for a win and one for a draw, then by singles. */
export function leagueTable(pub: PubLeague): readonly PubTeam[] {
  const points = (t: PubTeam): number => 2 * t.won + t.drawn;
  return [...pub.teams].sort(
    (a, b) => points(b) - points(a) || b.for - b.against - (a.for - a.against) || b.for - a.for,
  );
}
