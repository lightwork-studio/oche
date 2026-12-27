import { encodeNames } from "../../core/career/names/file";
import type { World } from "../../core/career/world/types";
import { memorySaveStorage, type SaveStorage } from "../../platform/save-slot";
import type { SceneFactory } from "../../render/view";
import { createCareerScene } from "../../ui/career/career-scene";
import { NAMES_SLOT, nameBook } from "../../ui/career/name-book";
import type { Page } from "../../ui/career/page";
import { boardAt } from "./board";
import { everybodyNamed, LONG_NAMES } from "./names";
import { type SampleName, sampleSource } from "./sample";
import { walkOn } from "./walk-on";

/**
 * A career in which the player has given everybody and everything the longest name there can be. The seed says
 * which, where, and with which page open: `wide_match_draw_3:floor-07` for a career of `sample.ts`, or
 * `words_board`, `words_sets` and `words_walk-on` for the board.
 */
export function renamed(): SceneFactory {
  return (ctx) => {
    const [writing, where = "tour", kind = "office", ...rest] = ctx.seed.split("_");
    const long = writing === "wide" ? LONG_NAMES.wide : LONG_NAMES.words;
    const fileOf = (world: World): SaveStorage =>
      memorySaveStorage({ [NAMES_SLOT]: encodeNames(everybodyNamed(world, long)) });
    if (where === "walk-on") return walkOn(fileOf)(ctx);
    if (where === "board") return boardAt({ legs: 2, on: 21_000, files: fileOf })(ctx);
    if (where === "sets") {
      const setup = { length: { legs: 2, sets: 2 }, startScore: 40 };
      return boardAt({ setup, legs: 1, files: fileOf })(ctx);
    }
    const source = sampleSource(where as SampleName);
    const about = rest.join("_");
    const page = { kind, ...(kind === "player" ? { person: Number(about) } : { event: about }) };
    return createCareerScene({
      ...source,
      names: nameBook(fileOf(source.career.world)),
      page: (about === "" ? { kind } : page) as Page,
    })(ctx);
  };
}
