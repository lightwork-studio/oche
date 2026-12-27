import { ATTRIBUTE_TEXTS } from "../../core/career/player/attributes";
import type {
  Belongings,
  Career,
  Contract,
  MoneyKind,
  Purchase,
  PurchasePreview,
} from "../../core/career/types";
import { travelCosts } from "../../core/career/week/shop";
import { theLeague } from "./cuts";
import { inSeason, money, ordinal, plural, signedMoney, weekDates } from "./format";
import { gainsText } from "./office-model";
import { type CareerSource, calledIn, planIn } from "./source";

/** The money page: what is there, where it came from, who pays, and what can be had for it. */
export interface MoneyView {
  readonly balance: string;
  /** What is owed, or null. */
  readonly debt: string | null;
  /** What the season came to so far. */
  readonly line: string;
  /** This season by what it was for, the largest first. */
  readonly season: readonly MoneyRow[];
  /** The last movements, the newest first. */
  readonly ledger: readonly (MoneyRow & { readonly when: string })[];
  readonly offers: readonly OfferRow[];
  readonly contracts: readonly ContractRow[];
}

export interface MoneyRow {
  readonly what: string;
  readonly amount: string;
  readonly tone: "in" | "out";
}

export interface OfferRow {
  readonly purchase: Purchase;
  readonly name: string;
  readonly text: string;
  readonly price: string;
  readonly button: string;
  /** The same for whoever only hears it: "Hire: A coach with a van, for Rhythm". */
  readonly label: string;
  readonly can: boolean;
  readonly owned: boolean;
  /** Why not, or "". */
  readonly why: string;
}

export interface ContractRow {
  readonly sponsor: string;
  readonly pays: string;
  readonly goal: string;
  readonly left: string;
}

const KINDS: Readonly<Record<MoneyKind, string>> = {
  prize: "Prize money",
  tax: "Tax",
  work: "Work",
  sponsor: "Sponsors",
  bonus: "Bonus",
  living: "Rent and food",
  event: "Travel and entries",
  refund: "Money back",
  gear: "Darts",
  coach: "Coach",
  room: "Practice room",
  physio: "Physio",
  debt: "What you owed",
};

/** How many movements the page lists. */
const LINES = 40;

export function moneyOf(source: CareerSource): MoneyView {
  const { career, api } = source;
  const kinds = Object.entries(career.money.season) as [MoneyKind, number][];
  const sum = kinds.reduce((all, [, amount]) => all + amount, 0);
  return {
    balance: money(career.money.account),
    debt:
      career.money.debt === 0
        ? null
        : `You owe ${money(career.money.debt)}. It comes off whatever comes in next.`,
    line:
      kinds.length === 0
        ? "Nothing has come in, and nothing has gone out."
        : `${signedMoney(sum)} this season.`,
    season: kinds
      .filter(([, amount]) => Math.round(amount) !== 0)
      .sort(([, a], [, b]) => b - a)
      .map(([kind, amount]) => row(KINDS[kind], amount)),
    ledger: career.money.lines
      .slice(-LINES)
      .reverse()
      .map((l) => ({
        ...row(
          l.event === undefined
            ? KINDS[l.kind]
            : `${KINDS[l.kind]}, ${planIn(source, l.event)?.name ?? "an event"}`,
          l.amount,
        ),
        when: inSeason(weekDates(l.week), l.season, career.world.season),
      })),
    offers: api
      .shop(career)
      .flatMap(withPhysio(career))
      .map((purchase) => ({
        purchase,
        ...offerOf(offered(source, purchase), purchase, career.belongings),
      })),
    contracts: career.contracts.map(contractOf),
  };
}

/**
 * The shop only has the other way to have it with a physio. While one works for the player, or comes or goes
 * with the next week, both ways are there, always in the same places.
 */
const withPhysio =
  ({ belongings }: Career) =>
  (purchase: Purchase): readonly Purchase[] =>
    purchase.type === "physio" && (belongings.physio || !purchase.physio)
      ? [
          { type: "physio", physio: true },
          { type: "physio", physio: false },
        ]
      : [purchase];

/** What the shop says of it. The old hand comes from the league by the name it goes by. */
function offered(source: CareerSource, purchase: Purchase): PurchasePreview {
  const p = source.api.previewPurchase(source.career, purchase);
  if (purchase.type !== "coach") return p;
  return { ...p, name: p.name.replace("the league", () => theLeague(calledIn(source))) };
}

const row = (what: string, amount: number): MoneyRow => ({
  what,
  amount: signedMoney(amount),
  tone: amount < 0 ? "out" : "in",
});

function offerOf(
  p: PurchasePreview,
  purchase: Purchase,
  belongings: Belongings,
): Omit<OfferRow, "purchase"> {
  const price = [
    p.price > 0 ? money(p.price) : "",
    p.weekly > 0 ? `${money(p.weekly)} a week` : "",
  ].filter((t) => t !== "");
  const using = p.why === "same";
  const does = using
    ? isHere(purchase, belongings)
      ? "In use"
      : "From next week"
    : buttonOf(p, purchase);
  // A coach is there once for each attribute, under the same name.
  const whom =
    purchase.type === "coach" && purchase.coach !== null
      ? `, for ${ATTRIBUTE_TEXTS[purchase.coach.attribute].name}`
      : "";
  // Travelling well costs nothing by itself, but every trip costs more.
  const dearer = purchase.type === "travel" ? Math.round((travelCosts(purchase) - 1) * 100) : 0;
  return {
    name: p.name,
    text: [
      p.text,
      sentence(gainsText(p.brings)),
      dearer > 0 ? `Every trip costs ${dearer}% more.` : "",
      purchase.type === "travel" && dearer === 0 ? "Every trip at the plain price." : "",
      p.from === "next-week" && !using ? "From next week on." : "",
    ]
      .filter((t) => t !== "")
      .join(" "),
    price: using
      ? ""
      : dearer > 0
        ? `+${dearer}% a trip`
        : price.length === 0
          ? "Free"
          : price.join(", then "),
    button: does,
    label: `${does}: ${p.name}${whom}`,
    can: p.ok,
    owned: using || p.owned,
    why: p.why === "money" ? "More than you have." : p.why === "name" ? whoFor(purchase) : "",
  };
}

const sentence = (words: string): string => (words === "" ? "" : `${words}.`);

/** Whether it is there in this week already. The room, the coach and the physio change with the week. */
function isHere(purchase: Purchase, belongings: Belongings): boolean {
  if (purchase.type === "room") return belongings.room === purchase.room;
  if (purchase.type === "physio") return belongings.physio === purchase.physio;
  if (purchase.type !== "coach") return true;
  const [now, then] = [belongings.coach, purchase.coach];
  return now?.level === then?.level && now?.attribute === then?.attribute;
}

/** Whom a coach works for. */
function whoFor(purchase: Purchase): string {
  const best = purchase.type === "coach" && purchase.coach?.level === 3;
  return best ? "Only for the top 64 of the World Ranking." : "Only for holders of a Circuit Card.";
}

function buttonOf({ owned }: PurchasePreview, purchase: Purchase): string {
  if (owned) return "Use";
  switch (purchase.type) {
    case "gear":
      return "Buy";
    case "room":
    case "travel":
      return "Take it";
    case "coach":
      return purchase.coach === null ? "Say goodbye" : "Hire";
    case "physio":
      return purchase.physio ? "Hire" : "Say goodbye";
    case "job":
      return purchase.job ? "Go back" : "Give it up";
  }
}

function contractOf({
  sponsor,
  monthly,
  goal,
  bonus,
  progress,
  reached,
  ...c
}: Contract): ContractRow {
  const target =
    goal.kind === "matches-won"
      ? `Win ${plural(goal.target, "match", "matches")}: ${progress} so far`
      : goal.kind === "quarter-finals"
        ? `Reach ${plural(goal.target, "quarter-final")}: ${progress} so far`
        : `Get to ${ordinal(goal.target)} place${progress === 0 ? "" : `: ${ordinal(progress)} so far`}`;
  return {
    sponsor,
    pays: `${money(monthly)} every four weeks`,
    goal: reached ? "Goal reached, and the bonus paid" : `${target}. Bonus ${money(bonus)}`,
    left: `${plural(Math.max(0, c.runs - c.weeks), "week")} left`,
  };
}
