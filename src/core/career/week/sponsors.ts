import { createRng } from "../../rng";
import type { Career, Contract } from "../types";

/**
 * Sponsors: contracts that pay every fourth week and want something for it. Who asks, and what for,
 * goes by the player's place, so a pub player hears from the chip shop and a champion from a bank.
 */

/** Made up, every one of them. */
const NAMES: Readonly<Record<Tier["name"], readonly string[]>> = {
  local: ["Dunnock's Pies", "Lowgate Carpets", "Fennick & Sons Skips", "The Copper Kettle Café"],
  series: ["Northquay Tyres", "Gannet Cabs", "Oldfold Windows", "Tamsin's Tool Hire"],
  tour: ["Marrowby Mattresses", "Kestrel Lane Kitchens", "Brindle Boots", "Halfpenny Paints"],
  stage: ["Saltmarsh Insurance", "Ferncastle Coaches", "Tollbridge Savings", "Larkhill Lager"],
};

interface Tier {
  readonly name: "local" | "series" | "tour" | "stage";
  /** The worst place in the World Ranking it takes, or null for players without a card. */
  readonly place: number | null;
  readonly monthly: number;
  readonly wins: number;
}

const TIERS: readonly Tier[] = [
  { name: "stage", place: 4, monthly: 16_000, wins: 26 },
  { name: "stage", place: 16, monthly: 6_000, wins: 22 },
  { name: "tour", place: 32, monthly: 2_500, wins: 18 },
  { name: "tour", place: 64, monthly: 1_100, wins: 14 },
  { name: "series", place: 1000, monthly: 450, wins: 8 },
  { name: "local", place: null, monthly: 60, wins: 12 },
];

/** Weeks a contract runs, and how often a sponsor may write at all. */
const RUNS = 26;
const EVERY = 6;
/** More than this many shirts nobody can wear. */
export const MOST_CONTRACTS = 2;
/** How often a contract pays, in weeks. */
export const MONTH = 4;

/** The offer that arrives this week, or null. The same career gets the same one every time. */
export function offerFor(career: Career, place: number | null, id: number): Contract | null {
  const { world, contracts, season } = career;
  if (contracts.length >= MOST_CONTRACTS || world.week % EVERY !== 0) return null;
  // Somebody has to have seen the player win first.
  if (season.won < 3) return null;
  const rng = createRng(`${world.seed}/sponsor/${world.season}/${world.week}`);
  if (rng.next() < 0.4) return null;
  const tier = TIERS.find((t) =>
    place === null ? t.place === null : t.place !== null && place <= t.place,
  );
  if (tier === undefined) return null;
  const free = NAMES[tier.name].filter((n) => contracts.every((c) => c.sponsor !== n));
  const sponsor = free[rng.int(0, free.length - 1)] ?? "Dunnock's Pies";
  const monthly = Math.round((tier.monthly * (0.85 + 0.3 * rng.next())) / 10) * 10;
  const kinds: Contract["goal"][] = [
    { kind: "matches-won", target: tier.wins },
    { kind: "quarter-finals", target: 3 },
    ...(place !== null && place > 8
      ? [{ kind: "ranking-place", target: Math.max(4, Math.floor(place * 0.75)) } as const]
      : []),
  ];
  const goal = kinds[rng.int(0, kinds.length - 1)] ?? { kind: "matches-won", target: tier.wins };
  return {
    id,
    sponsor,
    monthly,
    goal,
    bonus: monthly * 3,
    progress: 0,
    reached: false,
    paid: false,
    weeks: 0,
    runs: RUNS,
  };
}

/** What a contract wants, in a few words. */
export function goalText({ kind, target }: Contract["goal"]): string {
  switch (kind) {
    case "matches-won":
      return `win ${target} matches`;
    case "quarter-finals":
      return `reach ${target} quarter-finals`;
    case "ranking-place":
      return `get into the top ${target}`;
  }
}

/** A contract with `amount` more of `kind` done, or at `place`. */
export function progressed(
  contract: Contract,
  change: {
    readonly won?: number;
    readonly quarterFinals?: number;
    readonly place?: number | null;
  },
): Contract {
  if (contract.reached) return contract;
  const { kind, target } = contract.goal;
  if (kind === "ranking-place") {
    const { place } = change;
    if (place === undefined || place === null) return contract;
    const progress = contract.progress === 0 ? place : Math.min(contract.progress, place);
    return { ...contract, progress, reached: progress <= target };
  }
  const more = (kind === "matches-won" ? change.won : change.quarterFinals) ?? 0;
  const progress = Math.min(target, contract.progress + more);
  return { ...contract, progress, reached: progress >= target };
}
