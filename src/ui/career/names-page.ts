import { writeNamesFile } from "../../core/career/names/file";
import {
  countOf,
  leftOver,
  type Names,
  nameEvent,
  namePerson,
  takeIn,
  toShare,
  worldMark,
} from "../../core/career/names/names";
import { tidyName } from "../../core/career/names/text";
import { firstNameKind } from "../../core/career/world/names";
import { createRng, type Rng } from "../../core/rng";
import { type OpenedFile, openTextFile, saveTextFile } from "../../platform/text-file";
import { button, el, text } from "../menu-parts";
import { anyName } from "./create-model";
import { plural } from "./format";
import { createLongList } from "./long-list";
import type { NameBook } from "./name-book";
import {
  borrowedLetters,
  countText,
  FILE_BYTES,
  FILE_NAME,
  FILE_SENT,
  fileOf,
  isWithout,
  leftOverText,
  NAMES_TABS,
  type NamedId,
  type NamedView,
  type NameField,
  type NamesTab,
  namedOf,
  namesake,
  namesOf,
  personNameOf,
  problemsIn,
  resetOf,
  type Written,
} from "./names-model";
import type { Hands, PageMaker, Question } from "./page";
import { box, createTabs, face, label, line } from "./parts";
import { lookIn } from "./source-look";

type Say = (words: string | null) => void;

/**
 * What has been written and not been saved yet, by whom it is for. It is there again when the player comes back
 * to them, for as long as the game is open.
 */
type Drafts = Map<string, Written>;
const draftsOf = new WeakMap<NameBook, Drafts>();

/**
 * The player's own names for the people and the events: on the left everybody and everything, with a field to
 * search them, and on the right whoever the cursor is on, with their name to write over. For the gamepad a
 * name can be drawn, as in making a player.
 */
export const namesPage: PageMaker<"names"> = (hands, page) => {
  // Another window may have changed them since.
  hands.rename((names) => names);
  const world = () => hands.source().career.world;
  const rng = createRng(
    `career:names:${world().seed}:${countOf(hands.names.names, world()).people}`,
  );
  const drafts: Drafts = draftsOf.get(hands.names) ?? new Map();
  draftsOf.set(hands.names, drafts);
  const element = el("div", "career-split career-names", "career-names");
  let tab: NamesTab = page.event === undefined ? "people" : "events";
  let picked: NamedId | null =
    page.person !== undefined
      ? `p${page.person}`
      : page.event !== undefined
        ? `e:${page.event}`
        : null;
  /** Opened for one of them, the field with their name is what the player came for. */
  const direct = picked !== null;

  const search = el(
    "input",
    "hud-menu-seed-input career-input career-names-search",
    "career-names-search",
  );
  search.type = "text";
  search.maxLength = 40;
  search.autocomplete = "off";
  search.spellcheck = false;
  search.placeholder = "Search";
  search.setAttribute("aria-label", "Search the names");
  search.addEventListener("input", () => drawRows());
  const tabs = createTabs("Which names", "career-names-tab", NAMES_TABS, (id) => {
    tab = id;
    drawRows();
  });
  const news = line("", "career-note career-names-news", "career-names-news");
  news.setAttribute("role", "status");
  const say: Say = (words) => {
    news.textContent = words ?? "";
    news.hidden = words === null;
  };

  const side = el("aside", "career-side hud-scrolls career-fades", "career-named");
  let form: Form | null = null;
  const show = (id: NamedId | null): void => {
    picked = id;
    const view = id === null ? null : namedOf(hands.names.names, world(), id);
    const key = `${worldMark(world())}:${id}`;
    const draft: Draft = {
      get: () => drafts.get(key) ?? null,
      set(now) {
        if (now === null) drafts.delete(key);
        else drafts.set(key, now);
      },
    };
    form = view === null ? null : nameForm(hands, view, draft, rng, change, goTo);
    side.replaceChildren(...(form?.parts ?? []));
  };
  /** Puts the cursor on an event, whatever the list has been searched for. */
  const goTo = (id: NamedId): void => {
    [tab, picked, search.value] = ["events", id, ""];
    drawRows();
    form?.first()?.focus();
  };
  const rows = createLongList({
    testId: "career-names-list",
    label: "Names",
    kind: "career-names-rows",
    columns: ["Name", "From", "Original name"],
    onCursor: ({ id }) => show(id as NamedId),
    onOpen: () => form?.first()?.focus(),
  });
  const empty = line("", "career-empty", "career-names-empty");
  const count = line("", "career-quiet", "career-names-count");

  /** Changes the names, and says how that went. */
  function change(to: (names: Names) => Names, done: string): void {
    const wrong = hands.rename(to);
    draw();
    say(wrong ?? done);
  }
  /**
   * Changes the names as the player has said to, if they are still those that were `asked` about. If another
   * window has changed them since, it asks `again`, which the player hasn't asked for: a second quick press was
   * meant for the first question (`Question.unasked`).
   */
  function changeAsked(
    asked: Names,
    to: (names: Names) => Names,
    done: string,
    again: () => void,
  ): void {
    let others = false;
    change((names) => {
      others = names !== asked;
      return others ? names : to(names);
    }, done);
    if (!others) return;
    say(hands.names.trouble);
    again();
  }
  /** Looks what another window has done to the names, and gives them as they stand. */
  const current = (): Names => {
    hands.rename((names) => names);
    draw();
    return hands.names.names;
  };

  const saveFile = (): void => {
    const text = writeNamesFile(toShare(current(), world()));
    saveTextFile(document, FILE_NAME, text);
    say([hands.names.trouble, FILE_SENT].filter(Boolean).join(" "));
  };
  /**
   * An answer to a question after which names are lost: it hands them out as a file, and asks again. The
   * question then says to look for the file first, since nobody can tell whether it has been written.
   */
  const saveFirst = (again: () => void): Question["answers"][number] => ({
    id: "save-first",
    name: "Save your names as a file first",
    pick() {
      saveFile();
      again();
    },
  });
  const save = button("career-link", "career-names-save", "Save as a file", saveFile);
  const load = button("career-link", "career-names-load", "Load a file", () =>
    openTextFile(document, FILE_BYTES, (opened) => {
      if (element.isConnected) askAboutFile(opened);
    }),
  );
  const reset = button("career-link", "career-names-reset", "All original names back", () =>
    askReset(),
  );
  const askReset = (sent = false, unasked = sent): void => {
    const asked = current();
    if (!hands.names.open) return;
    const view = resetOf(asked, world());
    if (view === null) return;
    hands.ask({
      title: view.title,
      unasked,
      text: sent ? `${view.text} ${FILE_SENT}` : view.text,
      answers: [
        ...(view.loses ? [saveFirst(() => askReset(true))] : []),
        ...view.answers.map(({ names, done, ...answer }) => ({
          ...answer,
          pick: () =>
            changeAsked(
              asked,
              () => {
                if (view.loses) drafts.clear();
                return names;
              },
              done,
              () => askReset(false, true),
            ),
        })),
      ],
    });
  };
  const askOthers = (unasked = false): void => {
    const asked = current();
    const taking = leftOver(asked, world());
    if (taking === null || !hands.names.open) return;
    hands.ask({
      title: "Names from another career",
      unasked,
      text: leftOverText(taking),
      answers: [
        {
          id: "hand-out",
          name: "Hand them out here",
          pick: () =>
            changeAsked(
              asked,
              () => taking.names,
              `${plural(taking.people, "name")} handed out.`,
              () => askOthers(true),
            ),
        },
      ],
    });
  };
  const others = button("career-link", "career-names-others", "", () => askOthers());

  /** Says what a file would do, and asks. Nothing changes before the player has said so. */
  const askAboutFile = (opened: OpenedFile, sent = false): void => {
    const asked = current();
    if (!hands.names.open) return;
    const view = fileOf(opened, asked, world());
    if (!view.ok) {
      say(view.text);
      return;
    }
    const { file, foreign, both, loses } = view;
    const take = (withThem: boolean) => () =>
      changeAsked(
        asked,
        (names) => takeIn(names, world(), file, { withThem }).names,
        "The names are in.",
        () => askAboutFile(opened),
      );
    hands.ask({
      title: "Take these names?",
      // It comes up once the file has been read, and a press may still be meant for the window it was picked in.
      unasked: true,
      text: sent ? `${view.text} ${FILE_SENT}` : view.text,
      close: "Back",
      answers: [
        ...(loses ? [saveFirst(() => askAboutFile(opened, true))] : []),
        {
          id: "take",
          name: foreign ? "Take them, and hand the people's out" : "Take them",
          picked: !loses,
          pick: take(true),
        },
        ...(both ? [{ id: "events", name: "Only the events", pick: take(false) }] : []),
      ],
    });
  };

  const drawRows = (): void => {
    const view = namesOf(hands.names.names, world(), tab, search.value);
    tabs.show(tab);
    rows.element.dataset.tab = tab;
    empty.hidden = view.empty === null;
    empty.textContent = view.empty ?? "";
    rows.element.hidden = view.empty !== null;
    const at = view.rows.findIndex(({ id }) => id === picked);
    if (view.rows.length === 0) show(null);
    rows.show(
      view.rows.map(({ id, name, about, was, head, quiet }) => ({
        id,
        cells: [name, about, was],
        head,
        quiet,
      })),
      Math.max(0, at),
    );
  };
  const draw = (): void => {
    drawRows();
    const { names, open, trouble } = hands.names;
    const { events, people } = countOf(names, world());
    const left = open ? (leftOver(names, world())?.people ?? 0) : 0;
    const none = events + people === 0;
    text(count, countText(names, world()));
    save.disabled = none;
    load.disabled = !open;
    reset.disabled = resetOf(names, world()) === null || !open;
    others.hidden = left === 0;
    text(others, `${plural(left, "name")} from another career`);
    say(trouble);
  };
  element.append(
    box(
      "career-main career-plain",
      box("career-bar", tabs.element, search),
      rows.element,
      empty,
      news,
      box("career-names-foot", count, others, save, load, reset),
    ),
    side,
  );
  return {
    element,
    title: "Names",
    draw,
    pages: true,
    first: () =>
      direct && form !== null ? form.first() : rows.element.hidden ? search : rows.control,
    press(press) {
      if (document.activeElement === rows.control && rows.press(press)) return true;
      return tabs.turn(press);
    },
  };
};

interface Form {
  readonly parts: readonly HTMLElement[];
  first(): HTMLElement | null;
}

/** What has been written over a name and not been saved, or null. */
interface Draft {
  get(): Written | null;
  set(now: Written | null): void;
}

/** The card of whoever the cursor is on: who they are to the game, and the fields to write over it. */
function nameForm(
  hands: Hands,
  view: NamedView,
  draft: Draft,
  rng: Rng,
  change: (to: (names: Names) => Names, done: string) => void,
  goTo: (id: NamedId) => void,
): Form {
  const source = hands.source();
  const { world } = source.career;
  const { names, open } = hands.names;
  const { series } = view;
  const person = view.id.startsWith("p") ? Number(view.id.slice(1)) : null;
  const key = view.id.slice(2);
  const inputs = new Map<NameField, { input: HTMLInputElement; note: HTMLElement }>();
  const hint = line("", "career-quiet", "career-named-hint");
  hint.setAttribute("role", "status");
  const written = (): Written =>
    Object.fromEntries([...inputs].map(([id, { input }]) => [id, input.value]));

  /** Whether what is written is only what they are called already. */
  const isOld = (now: Written): boolean =>
    view.fields.every(({ id, value }) => tidyName(now[id] ?? value) === value);
  if (isOld(draft.get() ?? {})) draft.set(null);
  const found = draft.get();

  /** Says what is wrong with what is written, and gives the first field that is. */
  const check = (tried: boolean): HTMLInputElement | null => {
    const now = written();
    draft.set(isOld(now) ? null : now);
    const problems = problemsIn(now);
    let wrong: HTMLInputElement | null = null;
    for (const [id, { input, note }] of inputs) {
      const problem = problems[id] ?? "";
      if (problem !== "") wrong ??= input;
      // One that is empty only is a mistake once somebody wants to keep it.
      const says = tried || tidyName(input.value) !== "" ? problem : "";
      note.textContent = says;
      note.hidden = says === "";
      input.setAttribute("aria-invalid", String(says !== ""));
    }
    const says =
      wrong !== null
        ? null
        : namesake(names, world, view.id, now)
          ? "Somebody else goes by that name. It works, but who is who?"
          : (borrowedLetters(now) ??
            // Only for what was there again. Whoever is writing knows.
            (found !== null &&
            Object.entries(found).every(([id, was]) => now[id as NameField] === was)
              ? "This isn't saved yet."
              : null));
    hint.textContent = says ?? "";
    hint.hidden = says === null;
    return wrong;
  };
  const keep = (): void => {
    const wrong = check(true);
    if (wrong !== null) {
      wrong.focus();
      return;
    }
    const now = written();
    const name = tidyName(now.event ?? "");
    if (isWithout(view, now)) putBack();
    else {
      change(
        (all) =>
          person !== null
            ? namePerson(all, world, person, personNameOf(now))
            : nameEvent(all, key, name),
        "Renamed. The new name shows everywhere.",
      );
    }
  };
  const putBack = (): void => {
    draft.set(null);
    change(
      (all) => (person !== null ? namePerson(all, world, person, null) : nameEvent(all, key, null)),
      view.renamed ? "The original name is back." : "That is the name already.",
    );
  };
  const fields = view.fields.map(({ id, label: name, value }) => {
    const row = el("label", "career-field");
    const input = el("input", "hud-menu-seed-input career-input", `career-name-${id}`);
    input.type = "text";
    // One that is too long is told so, not cut off in the middle of what was pasted.
    input.maxLength = 100;
    input.autocomplete = "off";
    input.spellcheck = false;
    input.value = found?.[id] ?? value;
    input.disabled = !open;
    input.addEventListener("input", () => check(false));
    input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.repeat || e.isComposing) return;
      e.preventDefault();
      keep();
    });
    const note = line("", "career-problem", `career-name-${id}-problem`);
    row.append(text(el("span", "career-field-name"), name), input);
    inputs.set(id, { input, note });
    return box("career-field-box", row, note);
  });

  const keepIt = button("hud-action", "career-name-keep", "Save name", keep);
  const back = button(
    "hud-action hud-action-quiet",
    "career-name-back",
    "Original name back",
    putBack,
  );
  const any = button("career-link", "career-name-any", "Random name", () => {
    const who = world.people.find(({ id }) => id === person);
    if (who === undefined) return;
    // Their face goes by the name the game gave them.
    const kind = firstNameKind(who.first) ?? undefined;
    for (const [id, value] of Object.entries(anyName(who.country, rng, kind))) {
      const field = inputs.get(id as NameField);
      if (field !== undefined) field.input.value = value;
    }
    check(false);
  });
  for (const b of [keepIt, back, any]) b.disabled = !open;
  check(false);
  const about = [
    label("Original name"),
    text(el("h2", "career-who-name", "career-named-was"), view.invented),
    line(view.about),
  ];
  return {
    parts: [
      person === null
        ? box("career-named-event", ...about)
        : box(
            "career-who",
            face(String(person), lookIn(source, person)),
            box("career-who-text", ...about),
          ),
      box("career-named-fields", ...fields, hint),
      box(
        "career-actions",
        keepIt,
        ...(view.renamed ? [back] : []),
        ...(person === null ? [] : [any]),
        ...(series === null
          ? []
          : [button("career-link", "career-name-series", "The whole series", () => goTo(series))]),
      ),
    ],
    first: () => (open ? ([...inputs.values()][0]?.input ?? null) : null),
  };
}
