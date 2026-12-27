import { emptyWorld } from "../../core/career/world/create";
import { CARDS } from "../../core/career/world/people";
import type { SceneFactory } from "../../render/view";
import { face } from "../../ui/career/parts";
import { lookOfPerson, type Somebody } from "../../ui/career/person-face";
import "../../ui/kit.css";
import "../../ui/hud.css";
import "../../ui/career/career.css";

/** A sheet of faces on the kit's wood, `columns` in a row and `size` wide. There is no game behind it. */
function sheet(people: readonly Somebody[], columns: number, size: number): SceneFactory {
  return ({ root }) => {
    const page = document.createElement("div");
    page.className = "hud hud-panel";
    page.dataset.testid = "faces";
    page.style.cssText = `display:grid;grid-template-columns:repeat(${columns},calc(${size} * var(--u)));place-content:center;gap:calc(8 * var(--u))`;
    for (const person of people) {
      const frame = face(`${person.id}-${person.age}`, lookOfPerson(person));
      frame.style.cssText = `width:calc(${size} * var(--u));height:calc(${size} * var(--u))`;
      page.append(frame);
    }
    root.append(page);
    return {
      update() {},
      render: () => true,
      resize() {},
      dispose: () => page.remove(),
    };
  };
}

/** Everybody with a card in a new world, best first: as many as the largest draw has. */
export function cardHolders(seed: string): readonly Somebody[] {
  return [...emptyWorld(seed).people].sort((a, b) => b.average - a.average).slice(0, CARDS);
}

/** The field of a floor event: 128 people, and no two alike. */
export function field(): SceneFactory {
  return sheet(cardHolders("faces"), 16, 70);
}

/** Five of them at 18, 28 and so on: each row is one person's life. */
export function ageing(): SceneFactory {
  const lives = cardHolders("faces").slice(8, 13);
  const ages = [18, 26, 34, 42, 50, 58, 66, 74];
  return sheet(
    lives.flatMap((person) => ages.map((age) => ({ ...person, age }))),
    ages.length,
    124,
  );
}
