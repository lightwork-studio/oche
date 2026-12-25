import { argv } from "node:process";
import { ranking } from "../core/career/ranking/ranking";
import { planOf } from "../core/career/tour/calendar";
import { playWeek } from "../core/career/tour/play";
import type { EventDraw } from "../core/career/tour/types";
import { createWorld } from "../core/career/world/create";
import { livingById, personOf } from "../core/career/world/find";
import { packWorld } from "../core/career/world/save";
import type { PersonId, World } from "../core/career/world/types";

/**
 * Prints what the career's tour comes to, for a seed: the World Ranking after three seasons, a draw,
 * and ten seasons of somebody young. To look at, not to test.
 *
 *     pnpm exec vite build --ssr src/sim/career-tour.ts --outDir dist-sim --logLevel warn
 *     node dist-sim/career-tour.js <seed>
 */

const SEASONS = 10;
const pounds = (n: number): string => `£${n.toLocaleString("en-GB")}`;

function nameOf(world: World, id: PersonId | null): string {
  if (id === null) return "(bye)";
  const p = personOf(world, id);
  return `${p.first} ${p.last}`;
}

function printRanking(world: World): void {
  console.log(`World Ranking at the start of season ${world.season}\n`);
  for (const { place, person, money } of ranking(world, "world").slice(0, 20)) {
    const p = personOf(world, person);
    const cells = [
      String(place).padStart(2),
      nameOf(world, person).padEnd(24),
      p.country,
      String(p.age).padStart(3),
      p.average.toFixed(1).padStart(6),
      `${(100 * p.finishing).toFixed(0)}%`,
      pounds(money).padStart(12),
    ];
    console.log(cells.join("  "));
  }
}

function printDraw(world: World, draw: EventDraw): void {
  const plan = planOf(draw.id);
  console.log(`\n${plan.name}, season ${plan.season}`);
  for (const [i, round] of draw.rounds.entries()) {
    console.log(`\n${plan.rounds[i]?.name}`);
    for (const { a, b, result } of round.matches) {
      if (result === null) continue;
      const [x, y] = result.averages.map((n) => n.toFixed(1));
      const score = `${result.score[0]}–${result.score[1]}`;
      console.log(
        `  ${nameOf(world, a).padStart(24)} ${score.padStart(6)}  ${nameOf(world, b).padEnd(24)} ${x} / ${y}`,
      );
    }
  }
}

function printCareer(world: World, id: PersonId, seasons: readonly string[]): void {
  const p = personOf(world, id);
  console.log(`\n${p.first} "${p.nickname}" ${p.last} (${p.country}), talent ${p.talent}\n`);
  for (const line of seasons) console.log(line);
}

const seed = argv[2] ?? "grand circuit";
let world = createWorld(seed);
// Somebody of 16 to 18 without a card, and with the talent for one.
const [young] = [...livingById(world.people).values()]
  .filter((p) => p.age <= 18 && p.card === null && p.talent > 94)
  .sort((a, b) => b.talent - a.talent);
const lines: string[] = [];

for (let season = 1; season <= SEASONS; season++) {
  let seaside: EventDraw | undefined;
  for (let week = 1; week <= 52; week++) {
    world = playWeek(world);
    seaside ??= world.draws.find((d) => d.id === `${season}:seaside`);
  }
  if (season === 3) {
    printRanking(world);
    if (seaside !== undefined) printDraw(world, seaside);
  }
  if (young === undefined) continue;
  const p = personOf(world, young.id);
  const line = p.seasons.at(-1);
  const had = line?.season === season ? line : null;
  const place = had?.place == null ? "no card" : `place ${had.place}`;
  const card = p.card === null ? "none" : `until season ${p.card.until}`;
  const retired = p.retired === null ? "" : ", has stopped";
  const titles = had === null ? "" : `, ${had.titles} titles`;
  lines.push(
    `Season ${String(season).padStart(2)}: age ${p.age - 1}, average ${(had?.average ?? p.average).toFixed(1)}, ${place}, ` +
      `${pounds(had?.earned ?? 0)}${titles}, earned so far ${pounds(p.earned)}, card ${card}${retired}`,
  );
}
if (young !== undefined) printCareer(world, young.id, lines);
const size = JSON.stringify(packWorld(world)).length;
console.log(`\nSaved after ${SEASONS} seasons: ${(size / 1000).toFixed(0)} KB`);
