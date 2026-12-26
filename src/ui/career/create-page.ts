import { DIFFICULTY_TEXTS } from "../../core/career/options";
import type { NewCareer, PlayerLook } from "../../core/career/types";
import { createRng } from "../../core/rng";
import { button, el, text } from "../menu-parts";
import { COUNTRY_CHOICES, countryName } from "./countries";
import {
  AGES,
  anyName,
  LEVEL_IDS,
  NAME_LENGTH,
  type NameField,
  NICKNAME_LENGTH,
  problemsOf,
  SIZES,
  startingPlayer,
  tidy,
} from "./create-model";
import {
  anyFace,
  BEARDS,
  BROWS,
  BUILDS,
  EYES,
  type Face,
  faceFrom,
  faceText,
  GLASSES,
  HAIR_COLOURS,
  HAIRS,
  HEADS,
  lookOfPlayer,
  MOUTHS,
  NOSES,
  SHIRTS,
  SKINS,
} from "./face";
import { fullName } from "./format";
import type { PageView } from "./page";
import { box, face, heading, line, picker } from "./parts";

const PARTS: readonly (readonly [
  keyof Face,
  string,
  Readonly<Record<string, string | { name: string }>>,
])[] = [
  ["head", "Face", HEADS],
  ["build", "Build", BUILDS],
  ["skin", "Skin", SKINS],
  ["hair", "Hair", HAIRS],
  ["hairColour", "Hair colour", HAIR_COLOURS],
  ["brows", "Eyebrows", BROWS],
  ["eyes", "Eyes", EYES],
  ["nose", "Nose", NOSES],
  ["mouth", "Mouth", MOUTHS],
  ["beard", "Beard", BEARDS],
  ["glasses", "Glasses", GLASSES],
];

const COLOURS = Object.values(SHIRTS).map(({ name, colour }) => ({ id: colour as string, name }));

/**
 * Making a player: the form, and beside it the licence as it will be printed. Everything can be done
 * without typing, for the gamepad: a name and a face can be drawn, and every part is a list.
 */
export function createPage(
  seed: string,
  { onStart }: { readonly onStart: (player: NewCareer) => void },
): PageView {
  const element = el("div", "career-create hud-scrolls career-fades", "career-create");
  const rng = createRng(`career:create:${seed}`);
  let player = startingPlayer(seed);
  let tried = false;

  const licence = el("div", "hud-cardstock career-licence", "career-licence");
  const inputs = new Map<NameField, { input: HTMLInputElement; note: HTMLElement }>();
  const field = (id: NameField, name: string, length: number): HTMLElement => {
    const row = el("label", "career-field");
    const input = el("input", "hud-menu-seed-input career-input", `career-${id}`);
    input.type = "text";
    input.maxLength = length;
    input.autocomplete = "off";
    input.spellcheck = false;
    input.addEventListener("input", () => set({ [id]: input.value }));
    const note = line("", "career-problem", `career-${id}-problem`);
    row.append(text(el("span", "career-field-name"), name), input);
    inputs.set(id, { input, note });
    return box("career-field-box", row, note);
  };

  const names = box(
    "career-create-names",
    field("first", "First name", NAME_LENGTH),
    field("last", "Last name", NAME_LENGTH),
    field("nickname", "Nickname", NICKNAME_LENGTH),
  );
  /** Who the difficulty is for. */
  const level = line("", "career-quiet", "career-level");
  const draw = (): void => {
    const problems = problemsOf(player);
    for (const [id, { input, note }] of inputs) {
      if (input.value !== player[id]) input.value = player[id];
      const says = tried ? (problems[id] ?? "") : "";
      note.textContent = says;
      note.hidden = says === "";
      input.setAttribute("aria-invalid", String(says !== ""));
    }
    const { first, last, nickname, country, age, look, options } = tidy(player);
    text(level, DIFFICULTY_TEXTS[options.difficulty].text);
    licence.replaceChildren(
      line("The Grand Circuit", "career-licence-head"),
      face("you", lookOfPlayer(look, country), "career-licence-face"),
      text(
        el("div", "career-licence-name", "career-licence-name"),
        fullName({ first, last }).trim() || "Nobody yet",
      ),
      line(nickname === "" ? "No nickname" : `“${nickname}”`, "career-nickname"),
      line(`${countryName(country)}, ${age}`),
      line(`Throws with the ${look.hand} hand`),
      line(DIFFICULTY_TEXTS[options.difficulty].name, "career-licence-level"),
    );
  };
  const set = (to: Partial<NewCareer>): void => {
    player = { ...player, ...to };
    draw();
  };
  const setLook = (to: Partial<PlayerLook>): void => set({ look: { ...player.look, ...to } });
  const setOptions = (to: Partial<NewCareer["options"]>): void =>
    set({ options: { ...player.options, ...to } });

  const parts = el("div", "career-create-face");
  const drawParts = (): void => {
    const now = faceFrom(player.look.face);
    parts.replaceChildren(
      ...PARTS.map(([part, name, choices]) => {
        const options = Object.entries(choices).map(([id, c]) => ({
          id,
          name: typeof c === "string" ? c : c.name,
        }));
        return picker(name, `career-part-${part}`, options, now[part], (id) =>
          setLook({ face: faceText({ ...faceFrom(player.look.face), [part]: id }) }),
        ).row;
      }),
      picker("Shirt", "career-shirt", COLOURS, player.look.shirt, (shirt) => setLook({ shirt }))
        .row,
    );
  };

  const start = button("hud-action career-start", "career-start", "Start the career", () => {
    tried = true;
    const [wrong] = Object.keys(problemsOf(player)) as NameField[];
    if (wrong !== undefined) {
      draw();
      inputs.get(wrong)?.input.focus();
      return;
    }
    // The whole tour is made with it, which takes a moment, and that is to be seen first.
    text(start, "One moment…");
    start.disabled = true;
    setTimeout(() => {
      if (element.isConnected) onStart(tidy(player));
    }, 40);
  });

  const levels = LEVEL_IDS.map((id) => ({ id, name: DIFFICULTY_TEXTS[id].name }));
  element.append(
    box(
      "career-create-form",
      box(
        "career-part-top",
        heading("Who are you?"),
        button("career-link", "career-any-name", "Another name", () => {
          set(anyName(player.country, rng));
        }),
      ),
      names,
      box(
        "career-create-facts",
        picker("Country", "career-country", COUNTRY_CHOICES, player.country, (country) =>
          set({ country }),
        ).row,
        picker(
          "Age",
          "career-age",
          Array.from({ length: AGES.to - AGES.from + 1 }, (_, i) => String(AGES.from + i)).map(
            (id) => ({ id, name: id }),
          ),
          String(player.age),
          (age) => set({ age: Number(age) }),
        ).row,
        picker(
          "Throwing hand",
          "career-hand",
          [
            { id: "right", name: "Right" },
            { id: "left", name: "Left" },
          ] as const,
          player.look.hand,
          (hand) => setLook({ hand }),
        ).row,
        picker("Walk-on colour", "career-walk-on", COLOURS, player.look.walkOn, (walkOn) =>
          setLook({ walkOn }),
        ).row,
      ),
      box(
        "career-part-top",
        heading("What do you look like?"),
        button("career-link", "career-any-face", "Another face", () => {
          setLook({ face: faceText(anyFace(rng, player.age)) });
          drawParts();
        }),
      ),
      parts,
      box("career-part-top", heading("How hard?")),
      box(
        "career-create-facts",
        picker("Difficulty", "career-difficulty", levels, player.options.difficulty, (difficulty) =>
          setOptions({ difficulty }),
        ).row,
        picker(
          "Length of matches",
          "career-create-size",
          (["short", "normal", "real"] as const).map((id) => ({ id, name: SIZES[id].name })),
          player.options.size,
          (size) => setOptions({ size }),
        ).row,
      ),
      box("career-create-hard", level, line("Both can be changed at any time.")),
    ),
    box("career-create-side", licence, start),
  );
  drawParts();
  return {
    element,
    title: "A new career",
    draw,
    first: () => inputs.get("first")?.input,
    /**
     * Up and down go through everything in its order. Left and right belong to the lists and fields, so
     * a grid would leave whatever isn't over or under something out of a gamepad's reach.
     */
    press(press) {
      if (press !== "up" && press !== "down") return false;
      const all = [...element.querySelectorAll<HTMLElement>("input, select, button")].filter(
        (e) => !e.hasAttribute("disabled"),
      );
      const at = all.indexOf(document.activeElement as HTMLElement);
      const next = at < 0 ? undefined : all[at + (press === "down" ? 1 : -1)];
      next?.focus();
      next?.scrollIntoView({ block: "nearest" });
      return next !== undefined;
    },
  };
}
