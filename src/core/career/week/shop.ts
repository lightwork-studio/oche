import { CareerError } from "../api";
import {
  ATTRIBUTE_TEXTS,
  ATTRIBUTES,
  type Attribute,
  type Attributes,
  attributesOf,
} from "../player/attributes";
import {
  type Belongings,
  type Career,
  type Coach,
  type Gains,
  GEAR_PARTS,
  type GearId,
  type GearPart,
  type Purchase,
  type PurchasePreview,
  ROOMS,
  type Staff,
  TRAVEL,
} from "../types";
import { canPay } from "./money";

/** What money can buy: a first, small stock of everything. */

export interface Gear {
  readonly id: GearId;
  readonly part: GearPart;
  readonly name: string;
  readonly text: string;
  readonly price: number;
  /** Points at the board. Each is a trade: what one gives, another takes. */
  readonly brings: Gains;
}

export const GEAR: readonly Gear[] = Object.freeze([
  gear("weight-22", "weight", "22 grams", "What everybody starts with.", 0, {}),
  gear("weight-19", "weight", "19 grams", "Quick out of the hand, and easily put off.", 45, {
    rhythm: 3,
    steadiness: -0.9,
  }),
  gear("weight-26", "weight", "26 grams", "Sits calm in the hand. Forgives nothing.", 45, {
    steadiness: 1.2,
    grouping: -2.1,
  }),
  gear(
    "grip-ringed",
    "grip",
    "Ringed grip",
    "Plain rings. You know where your fingers are.",
    0,
    {},
  ),
  gear("grip-smooth", "grip", "Smooth grip", "Leaves the hand cleanly, when the hand is dry.", 35, {
    grouping: 2,
    nerve: -4,
  }),
  gear("grip-shark", "grip", "Coarse grip", "Never slips. Never quite lets go either.", 35, {
    nerve: 4,
    grouping: -2,
  }),
  gear("length-medium", "length", "Medium stems", "Neither here nor there.", 0, {}),
  gear("length-short", "length", "Short stems", "Tight at the double, fussy everywhere else.", 15, {
    finishing: 4,
    steadiness: -1.1,
  }),
  gear("length-long", "length", "Long stems", "Fly by themselves until it matters.", 15, {
    steadiness: 1.1,
    finishing: -4,
  }),
  gear("flight-standard", "flight", "Standard flights", "They come in packs of a hundred.", 0, {}),
  gear("flight-slim", "flight", "Slim flights", "Less in the way of the next dart.", 10, {
    grouping: 1.5,
    breath: -2,
  }),
  gear("flight-wide", "flight", "Wide flights", "Slow and patient. Take up half the board.", 10, {
    breath: 2,
    grouping: -1.5,
  }),
]);

function gear(
  id: GearId,
  part: GearPart,
  name: string,
  text: string,
  price: number,
  brings: Gains,
): Gear {
  return { id, part, name, text, price, brings };
}

export const FIRST_BELONGINGS: Belongings = Object.freeze({
  job: true,
  gear: {
    weight: "weight-22",
    grip: "grip-ringed",
    length: "length-medium",
    flight: "flight-standard",
  },
  owned: [],
  room: "pub",
  travel: "cheap",
  coach: null,
  physio: false,
  next: null,
});

const ROOM_TABLE = Object.freeze({
  pub: { name: "The back room", text: "Free, if you buy a drink.", price: 0, weekly: 0 },
  home: { name: "A board at home", text: "No queue. The neighbours know.", price: 400, weekly: 0 },
  own: { name: "A room of your own", text: "Proper light, proper floor.", price: 1500, weekly: 60 },
});

const TRAVEL_TABLE = Object.freeze({
  cheap: { name: "The night bus", text: "Gets you there.", costs: 1 },
  comfortable: { name: "Trains and quiet hotels", text: "Gets you there awake.", costs: 1.6 },
});

/** What travelling this way costs, against the night bus. */
export function travelCosts({ travel }: Pick<Belongings, "travel">): number {
  return TRAVEL_TABLE[travel].costs;
}

const COACH_TABLE = Object.freeze({
  1: { name: "An old hand from the league", weekly: 60, place: null, card: false },
  2: { name: "A coach with a van", weekly: 200, place: null, card: true },
  3: { name: "A coach people have heard of", weekly: 650, place: 64, card: true },
});

const COACH_LEVELS: readonly Coach["level"][] = [1, 2, 3];

const PHYSIO_WEEKLY = 90;

/** What this week costs, by what is paid first. */
export function weeklyCosts(
  b: Staff,
): readonly { readonly what: "room" | "coach" | "physio"; readonly amount: number }[] {
  return [
    { what: "room" as const, amount: ROOM_TABLE[b.room].weekly },
    { what: "coach" as const, amount: b.coach === null ? 0 : COACH_TABLE[b.coach.level].weekly },
    { what: "physio" as const, amount: b.physio ? PHYSIO_WEEKLY : 0 },
  ].filter(({ amount }) => amount > 0);
}

const staffOf = ({ room, coach, physio }: Staff): Staff => ({ room, coach, physio });

/** What there is from next week on. */
export function comingStaff(b: Belongings): Staff {
  return b.next ?? staffOf(b);
}

/** Whether next week has the same room, coach or physio as this one. */
export function stays(b: Belongings, what: keyof Staff): boolean {
  const then = comingStaff(b);
  if (what !== "coach") return then[what] === b[what];
  return then.coach?.level === b.coach?.level && then.coach?.attribute === b.coach?.attribute;
}

/** The belongings with another room, coach or physio from next week on. */
function changeStaff(b: Belongings, change: Partial<Staff>): Belongings {
  const next = { ...comingStaff(b), ...change };
  const changed = { ...b, next };
  const same = (["room", "coach", "physio"] as const).every((what) => stays(changed, what));
  return same ? { ...b, next: null } : changed;
}

/** `belongings` as the next week has them. */
export function nextStaff(b: Belongings): Belongings {
  return { ...b, ...comingStaff(b), next: null };
}

/** `belongings` that lose next week what can't be paid any more, unless something else comes then. */
export function giveUp(b: Belongings, what: keyof Staff): Belongings {
  if (!stays(b, what)) return b;
  if (what === "room") {
    return changeStaff(b, { room: b.owned.includes(roomKey("home")) ? "home" : "pub" });
  }
  return changeStaff(b, what === "coach" ? { coach: null } : { physio: false });
}

export function gearOf(id: GearId): Gear | undefined {
  return GEAR.find((g) => g.id === id);
}

/** Trained attributes with what the darts in hand add and take. */
export function withGear(
  attributes: Attributes,
  { gear: worn }: Pick<Belongings, "gear">,
): Attributes {
  const parts = GEAR_PARTS.map((part) => gearOf(worn[part])?.brings ?? {});
  return attributesOf((a) => parts.reduce((sum, p) => sum + (p[a] ?? 0), attributes[a]));
}

/** What rooms of the past are kept as in `owned`, so they are only paid for once. */
const roomKey = (room: Belongings["room"]): string => `room-${room}`;

/** What `purchase` costs and brings. `place` is the player's in the World Ranking. */
export function previewOf(
  career: Career,
  purchase: Purchase,
  place: number | null,
): PurchasePreview {
  if (!isKnown(purchase)) throw new CareerError("there is no such thing to buy");
  const { belongings: b } = career;
  const coming = comingStaff(b);
  const card = place !== null;
  const offer = ((): Omit<PurchasePreview, "ok" | "why" | "from"> & {
    same: boolean;
    known: boolean;
  } => {
    switch (purchase.type) {
      case "gear": {
        const found = gearOf(purchase.gear);
        if (found === undefined) throw new CareerError(`there is no gear ${purchase.gear}`);
        const { name, text, brings, id, part } = found;
        const owned = found.price === 0 || b.owned.includes(id);
        const price = owned ? 0 : found.price;
        return {
          name,
          text,
          brings,
          owned,
          price,
          weekly: 0,
          same: b.gear[part] === id,
          known: true,
        };
      }
      case "room": {
        const { name, text, price, weekly } = ROOM_TABLE[purchase.room];
        const owned = price === 0 || b.owned.includes(roomKey(purchase.room));
        const same = coming.room === purchase.room;
        return {
          name,
          text,
          brings: {},
          owned,
          price: owned ? 0 : price,
          weekly,
          same,
          known: true,
        };
      }
      case "travel": {
        const { name, text } = TRAVEL_TABLE[purchase.travel];
        const same = b.travel === purchase.travel;
        return { name, text, brings: {}, owned: same, price: 0, weekly: 0, same, known: true };
      }
      case "coach": {
        const { coach } = purchase;
        const same =
          coach?.level === coming.coach?.level && coach?.attribute === coming.coach?.attribute;
        if (coach === null) {
          const text = "Nobody tells you what you already know.";
          return { ...FREE, name: "No coach", text, owned: same, same };
        }
        const { name, weekly, place: needs, card: needsCard } = COACH_TABLE[coach.level];
        const text = `${ATTRIBUTE_TEXTS[coach.attribute].name} comes quicker with somebody watching.`;
        const known =
          (!needsCard || card) && (needs === null || (place !== null && place <= needs));
        return { ...FREE, name, text, weekly, owned: same, same, known };
      }
      case "physio": {
        const same = coming.physio === purchase.physio;
        return purchase.physio
          ? {
              ...FREE,
              name: "A physio",
              text: "Hands like a vice. You sleep better.",
              weekly: PHYSIO_WEEKLY,
              owned: same,
              same,
            }
          : { ...FREE, name: "No physio", text: "A hot bath will do.", owned: same, same };
      }
      case "job": {
        const same = b.job === purchase.job;
        return purchase.job
          ? { ...FREE, name: "The day job", text: "They have kept your mug.", owned: same, same }
          : {
              ...FREE,
              name: "Give up the job",
              text: "No more early shifts. No more wages.",
              owned: same,
              same,
            };
      }
    }
  })();
  const { same, known, ...shown } = offer;
  // The first week has to be there too, or it would be gone again by its Sunday.
  const affordable = canPay(career, shown.price + shown.weekly);
  const why = same ? "same" : !known ? "name" : !affordable ? "money" : null;
  const from = isStaff(purchase) ? "next-week" : "now";
  return { ...shown, from, ok: why === null, why };
}

function isStaff({ type }: Purchase): boolean {
  return type === "room" || type === "coach" || type === "physio";
}

/** Whether there is such a thing, whatever the caller's types say. */
function isKnown(purchase: Purchase): boolean {
  switch (purchase.type) {
    case "gear":
      return gearOf(purchase.gear) !== undefined;
    case "room":
      return ROOMS.includes(purchase.room);
    case "travel":
      return TRAVEL.includes(purchase.travel);
    case "coach": {
      const { coach } = purchase;
      return (
        coach === null ||
        (COACH_LEVELS.includes(coach.level) && ATTRIBUTES.includes(coach.attribute))
      );
    }
    case "physio":
      return typeof purchase.physio === "boolean";
    case "job":
      return typeof purchase.job === "boolean";
    default:
      return false;
  }
}

const FREE = { brings: {}, price: 0, weekly: 0, known: true } as const;

/** The belongings once `purchase` is made. */
export function withPurchase(b: Belongings, purchase: Purchase): Belongings {
  const keep = (id: string): readonly string[] =>
    b.owned.includes(id) ? b.owned : [...b.owned, id];
  switch (purchase.type) {
    case "gear": {
      const found = gearOf(purchase.gear);
      if (found === undefined) throw new CareerError(`there is no gear ${purchase.gear}`);
      return {
        ...b,
        gear: { ...b.gear, [found.part]: found.id },
        owned: found.price === 0 ? b.owned : keep(found.id),
      };
    }
    case "room":
      return {
        ...changeStaff(b, { room: purchase.room }),
        owned: purchase.room === "pub" ? b.owned : keep(roomKey(purchase.room)),
      };
    case "travel":
      return { ...b, travel: purchase.travel };
    case "coach":
      return changeStaff(b, { coach: purchase.coach });
    case "physio":
      return changeStaff(b, { physio: purchase.physio });
    case "job":
      return { ...b, job: purchase.job };
  }
}

/** What the money kinds call a purchase. */
export function kindOf({ type }: Purchase): "gear" | "room" | "coach" | "physio" {
  return type === "room" || type === "coach" || type === "physio" ? type : "gear";
}

/** Everything there is, with a coach for `attribute` or for each of them. */
export function stock({ belongings: b }: Career): readonly Purchase[] {
  return [
    ...GEAR.map((g): Purchase => ({ type: "gear", gear: g.id })),
    ...ROOMS.map((room): Purchase => ({ type: "room", room })),
    ...TRAVEL.map((travel): Purchase => ({ type: "travel", travel })),
    ...COACH_LEVELS.flatMap((level) =>
      ATTRIBUTES.map(
        (attribute: Attribute): Purchase => ({ type: "coach", coach: { level, attribute } }),
      ),
    ),
    ...(comingStaff(b).coach === null ? [] : [{ type: "coach", coach: null } as const]),
    { type: "physio", physio: !comingStaff(b).physio },
    { type: "job", job: !b.job },
  ];
}
