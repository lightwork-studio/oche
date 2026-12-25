import type { SceneFactory } from "../../render/view";
import { createCareerScene } from "../../ui/career/career-scene";
import type { Page } from "../../ui/career/page";
import { type SampleName, sampleSource } from "./sample";

/** The career's screens with a made-up career behind them, each opened at one of its pages. */
export function careerAt(name: SampleName, page: Page = { kind: "office" }): SceneFactory {
  return createCareerScene({ ...sampleSource(name), page });
}

/** Making a player, and then the first weeks in the pub. */
export function newCareer(): SceneFactory {
  return createCareerScene({ ...sampleSource("pub"), career: null });
}
