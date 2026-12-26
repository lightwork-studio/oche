import { CAREER } from "../../core/career/game";
import { encodeSaveFile } from "../../core/save-file";
import { createGame } from "../../game";
import { careerSaves } from "../../platform/career-save";
import { memorySaveStorage, type SaveStorage } from "../../platform/save-slot";
import { createRunScene } from "../../render/run-scene";
import type { SceneFactory } from "../../render/view";
import { createCareerScene } from "../../ui/career/career-scene";
import { createCareerShell } from "../../ui/career/career-shell";
import { nameBook } from "../../ui/career/name-book";
import type { Page } from "../../ui/career/page";
import { createSavedCareer } from "../../ui/career/saved-career";
import { CAREER_PLAIN, careerLine } from "../../ui/career/title-line";
import { type SampleName, sampleCareer, sampleSource } from "./sample";

/** The career's screens with a made-up career behind them, each opened at one of its pages. */
export function careerAt(name: SampleName, page: Page = { kind: "office" }): SceneFactory {
  return createCareerScene({ ...sampleSource(name), page });
}

/** The names, with a file of them that is empty at first. */
export function careerNames(page: Page = { kind: "names" }): SceneFactory {
  const names = nameBook(memorySaveStorage());
  return createCareerScene({ ...sampleSource("tour"), names, page });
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

/** The game itself, the title with the career behind it, with saves of its own that are empty at first. */
export function careerFromTitle(): SceneFactory {
  return createGame(memorySaveStorage());
}

/**
 * The first weeks in the pub, saved in files that something is wrong with, as long as the page says so in
 * `data-files`: "locked", as it opens, "damaged", "newer" for a newer game's, or "full" for a disk without
 * room. "" for nothing. With
 * "other", another window goes on with the career that is saved, once, before the files are looked at next.
 */
export function careerInTrouble(): SceneFactory {
  const files = memorySaveStorage();
  careerSaves(files).save(sampleCareer("pub"), { over: true });
  // Looked up only once there is a page.
  const now = (): string | undefined => document.documentElement.dataset.files;
  const storage: SaveStorage = {
    ...files,
    read(file) {
      if (now() === "other") {
        document.documentElement.dataset.files = "";
        const other = careerSaves(files);
        const found = other.load();
        if (found.status !== "loaded") throw new Error("no career is saved");
        const { value } = found;
        if (value.match !== null) other.save(CAREER.giveUp(value));
        else if (CAREER.waiting(value).kind !== "match") other.save(CAREER.goOn(value));
        else other.save(CAREER.takeOn(value, "simulate"));
      }
      if ((now() ?? "locked") === "locked") throw new Error("the file is in use");
      if (now() === "newer") return encodeSaveFile({ format: "oche-career", version: 99 }, {});
      return now() === "damaged" ? "{ not a save" : files.read(file);
    },
    write(file, text) {
      if (now() === "full") throw new Error("the disk is full");
      files.write(file, text);
    },
  };
  return createCareerShell(
    (onCareer) =>
      createRunScene({
        ...{ storage: memorySaveStorage(), onCareer },
        careerTile: { plain: CAREER_PLAIN, read: () => careerLine(storage) },
      }),
    (onQuit) => createSavedCareer(storage, { onQuit }),
  );
}
