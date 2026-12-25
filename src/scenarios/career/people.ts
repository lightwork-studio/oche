import type { CountryCode, Person, Style } from "../../core/career/world/types";
import type { Rng } from "../../core/rng";

/** Made-up people for the test scenarios of the career's screens. */

interface Names {
  readonly countries: readonly CountryCode[];
  readonly first: readonly string[];
  readonly start: readonly string[];
  readonly end: readonly string[];
}

/** The surnames are put together from two halves, so nobody has the name of a real player. */
const NAMES: readonly Names[] = [
  {
    countries: ["ENG", "ENG", "ENG", "SCO", "WAL", "NIR", "IRL", "AUS", "USA", "CAN", "NZL"],
    first: [
      "Alfie",
      "Bernard",
      "Cora",
      "Dexter",
      "Edwin",
      "Fergus",
      "Greta",
      "Howard",
      "Isla",
      "Jasper",
      "Kitty",
      "Leonard",
      "Mabel",
      "Noel",
      "Percy",
      "Rowan",
      "Stanley",
      "Tess",
      "Vernon",
      "Wilf",
    ],
    start: ["Hather", "Pen", "Quill", "Fenni", "Oak", "Thistle", "Marl", "Brack", "Kettle", "Nether"],
    end: ["wick", "stead", "croft", "gate", "combe", "worth", "shaw", "more", "ridge"],
  },
  {
    countries: ["NED", "NED", "BEL", "RSA"],
    first: ["Bram", "Femke", "Gijs", "Hidde", "Jorn", "Koen", "Lieke", "Mees", "Sjoerd", "Teun"],
    start: ["Water", "Ooster", "Veen", "Hoog", "Zand", "Molen", "Kerk", "Linden"],
    end: ["kamp", "dijk", "veld", "huis", "stra", "burg", "poort"],
  },
  {
    countries: ["GER", "GER", "AUT"],
    first: ["Anton", "Bruno", "Clara", "Dieter", "Emil", "Frieda", "Gustav", "Hanno", "Ida", "Kurt"],
    start: ["Eich", "Tannen", "Kalten", "Fels", "Birken", "Sonnen", "Dorn", "Hasel"],
    end: ["bach", "hofer", "brink", "auer", "mühl", "egger", "feld"],
  },
  {
    countries: ["POL", "CZE", "CRO", "HUN"],
    first: ["Adela", "Bogdan", "Dalibor", "Hynek", "Ivo", "Jolanta", "Kazimir", "Ladislav", "Zoltan"],
    start: ["Kovar", "Vrban", "Horal", "Lisov", "Zelin", "Dubov"],
    end: ["ek", "sky", "ec", "etz", "ic"],
  },
  {
    countries: ["SWE", "DEN", "FIN"],
    first: ["Asta", "Birger", "Einar", "Halvard", "Ingrid", "Lasse", "Oluf", "Signe", "Torben"],
    start: ["Sten", "Ek", "Dal", "Sjö", "Björk", "Lund"],
    end: ["qvist", "holt", "gren", "vik", "mark"],
  },
];

const NICKNAMES = [
  "The Kettle",
  "Quiet Please",
  "The Ferryman",
  "Sunday Best",
  "The Hinge",
  "Two Sugars",
  "The Cellar Door",
  "Fog",
  "The Understudy",
  "Nine to Five",
  "The Lodger",
  "Pocket Change",
];

const STYLES: readonly Style[] = ["steady", "streaky", "scorer", "finisher", "stage", "floor"];

/** Person `id`, as strong as `strength` from 0 (an amateur) to 1 (the best there is). */
export function somebody(rng: Rng, id: number, strength: number, season: number): Person {
  const one = <T>(from: readonly T[]): T => from[rng.int(0, from.length - 1)] as T;
  // Half of them come from the first group.
  const names = rng.next() < 0.5 ? (NAMES[0] as Names) : one(NAMES);
  const average = 74 + 27 * strength ** 1.4 + (rng.next() - 0.5) * 2;
  const card = id <= 129 ? { since: season - rng.int(0, 4), until: season + rng.int(0, 1) } : null;
  const past = card === null ? 0 : Math.min(6, season + 4 - card.since);
  return {
    id,
    first: one(names.first),
    last: one(names.start) + one(names.end),
    nickname: rng.next() < 0.6 ? one(NICKNAMES) : "",
    country: one(names.countries),
    age: rng.int(17, 52),
    average,
    finishing: 0.26 + 0.18 * strength + (rng.next() - 0.5) * 0.03,
    nerve: rng.int(15, 90),
    talent: average + rng.int(0, 5),
    form: Math.round((rng.next() * 8 - 4) * 10) / 10,
    style: one(STYLES),
    double: one([16, 20, 10, 8, 18, 12, 4]),
    card,
    retired: null,
    earned: Math.round((900_000 * strength ** 4) / 250) * 250 + rng.int(1, 60) * 250,
    seasons: Array.from({ length: past }, (_, i) => ({
      season: season - past + i,
      average: average - (past - i) * 0.6 + (rng.next() - 0.5),
      place: Math.max(1, id - 1 + rng.int(-6, 14)),
      earned: Math.round((180_000 * strength ** 3) / 250) * 250 + rng.int(1, 30) * 250,
      titles: strength > 0.8 ? rng.int(0, 3) : 0,
    })),
  };
}
