import { DIFFICULTY_TEXTS } from "../../core/career/options";
import { TRAINING_SPEEDS } from "../../core/career/types";
import { button, el, text } from "../menu-parts";
import { LEVEL_IDS, SPEEDS } from "./create-model";
import { askSlot } from "./office-page";
import type { PageMaker } from "./page";
import { box, heading, label, line, meter, picker, table } from "./parts";
import { trainingOf } from "./training-model";

/** Training: the hand in six attributes, what every week begins with, and what each drill is good for. */
export const trainingPage: PageMaker<"training"> = (hands) => {
  const element = el("div", "career-training hud-scrolls career-fades", "career-training");
  return {
    element,
    title: "Training",
    draw() {
      const source = hands.source();
      const { api, career } = source;
      const view = trainingOf(source);
      const hand = el("div", "career-attributes", "career-attributes");
      for (const a of view.attributes) {
        const row = el("div", "career-attribute", `career-attribute-${a.id}`);
        row.append(
          text(el("span", "career-attribute-name"), a.name),
          text(el("span", "career-attribute-value"), String(a.value)),
          text(el("span", "career-attribute-gained"), a.gained ?? ""),
          meter(a.value, "good", a.name),
          text(el("span", "career-attribute-text"), a.text),
        );
        hand.append(row);
      }
      const plan = el("ol", "career-slots");
      for (const slot of view.standing) {
        const b = button("career-slot", `career-standing-${slot.slot}`, "", () =>
          askSlot(hands, slot.slot, "standing"),
        );
        b.append(
          text(el("span", "career-slot-kind"), slot.detail),
          text(el("span", "career-slot-what"), slot.what),
          el("span", "career-slot-detail"),
        );
        b.dataset.free = "true";
        const item = el("li");
        item.append(b);
        plan.append(item);
      }
      const speed = picker(
        "How fast training works",
        "career-speed",
        TRAINING_SPEEDS.map((id) => ({ id, name: SPEEDS[id].name })),
        career.options.training,
        (id) => hands.change((c) => api.setOptions(c, { training: id })),
      );
      const level = picker(
        "Difficulty",
        "career-level",
        LEVEL_IDS.map((id) => ({ id, name: DIFFICULTY_TEXTS[id].name })),
        career.options.difficulty,
        (id) => hands.change((c) => api.setOptions(c, { difficulty: id })),
      );
      element.replaceChildren(
        box(
          "career-training-hand",
          box(
            "career-part-top",
            heading("Your hand"),
            line(`${view.overall} overall`, "career-note", "career-overall"),
          ),
          hand,
        ),
        box(
          "career-training-plan",
          box("hud-cardstock career-sheet", heading("Every week"), plan),
          speed.row,
          level.row,
        ),
        box(
          "career-training-drills",
          label("The drills"),
          table(
            ["Drill", "What you do", "Brings", "Best"],
            view.drills.map((d) => ({ cells: [d.name, d.text, d.brings, d.best] })),
            "career-drills",
            "career-drills",
          ),
        ),
      );
    },
    first: () => element.querySelector<HTMLElement>(".career-slot"),
  };
};
