import { memorySaveStorage } from "../../platform/save-slot";
import { createRunScene } from "../../render/run-scene";
import type { SceneFactory } from "../../render/view";
import { createCareerScene } from "../../ui/career/career-scene";
import { createCareerShell } from "../../ui/career/career-shell";
import type { Page } from "../../ui/career/page";
import { createSavedCareer } from "../../ui/career/saved-career";
import { type SampleName, sampleSource } from "./sample";

/** The career's screens with a made-up career behind them, each opened at one of its pages. */
export function careerAt(name: SampleName, page: Page = { kind: "office" }): SceneFactory {
  return createCareerScene({ ...sampleSource(name), page });
}

/** Making a player, and then the first weeks in the pub. */
export function newCareer(): SceneFactory {
  return createCareerScene({ ...sampleSource("pub"), career: null });
}

/** The page of the opponent in the player's last match. */
export function opponentsPage(): SceneFactory {
  const source = sampleSource("after");
  const person = source.career.matches.at(-1)?.opponent ?? 0;
  return createCareerScene({ ...source, page: { kind: "player", person } });
}

/** The title with the career behind it, as the game will have it: with a save of its own, empty at first. */
export function careerFromTitle(): SceneFactory {
  const storage = memorySaveStorage();
  return createCareerShell(
    (onCareer) => createRunScene({ storage, onCareer }),
    (onQuit) => createSavedCareer(storage, { onQuit }),
  );
}
