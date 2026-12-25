import { button, el, text } from "../menu-parts";
import {
  type MessageRow,
  type OfficeView,
  officeOf,
  usesOf,
  type WayView,
  type WeekRow,
} from "./office-model";
import type { Hands, PageMaker } from "./page";
import { box, figures, heading, label, line, meter } from "./parts";
import { type RaceRow, type RaceView, raceList } from "./race-model";

/** How many messages the office has room for. */
const MESSAGES = 3;

/**
 * The office: the week on a sheet of paper with the way on under it, and beside it the race on the slate,
 * the messages and the season so far.
 */
export const officePage: PageMaker<"office"> = (hands) => {
  const element = el("div", "career-office hud-scrolls career-fades", "career-office");
  const goOn = button("hud-action career-go", "career-go-on", "", () => hands.goOn());
  const draw = (): void => {
    const view = officeOf(hands.source());
    element.replaceChildren(
      box(
        "career-office-week",
        weekSheet(hands, view),
        onward(hands, view, goOn),
        view.way === null ? "" : wayTo(view.way),
      ),
      box(
        "career-office-side",
        view.race === null ? "" : slate(hands, view.race),
        box("career-office-low", inbox(hands, view), seasonSoFar(view)),
      ),
    );
  };
  return {
    element,
    title: "The office",
    draw,
    first: () => goOn,
  };
};

function weekSheet(hands: Hands, view: OfficeView): HTMLElement {
  const sheet = el("section", "hud-cardstock career-sheet", "career-week");
  const top = el("div", "career-sheet-top");
  top.append(heading("This week"), text(el("span", "career-sheet-date"), view.dates));
  const list = el("ol", "career-slots");
  list.append(...view.rows.map((row) => slotRow(hands, row)));
  const { freshness } = view;
  const fresh = el("div", "career-fresh", "career-freshness");
  fresh.append(
    text(el("span", "career-fresh-name"), "Freshness"),
    meter(freshness.value, freshness.tone, "Freshness"),
    text(el("span", "career-fresh-value"), String(freshness.value)),
    text(el("span", "career-fresh-text"), freshness.text),
  );
  sheet.append(
    top,
    list,
    ...(view.hint === null ? [] : [line(view.hint, "career-quiet career-hint", "career-hint")]),
    fresh,
  );
  return sheet;
}

/** From the pub to the tour, with the step the player is on. */
function wayTo({ steps, text: words }: WayView): HTMLElement {
  const list = el("ol", "career-steps");
  for (const { name, now } of steps) {
    const step = text(el("li"), name);
    if (now) step.setAttribute("aria-current", "step");
    list.append(step);
  }
  const way = el("section", "career-way-on", "career-way-on");
  way.append(list, line(words));
  return way;
}

const MARKS: Readonly<Record<WeekRow["kind"], string>> = {
  train: "Train",
  work: "Work",
  rest: "Rest",
  event: "Play",
};

function slotRow(hands: Hands, row: WeekRow): HTMLElement {
  const item = el("li");
  item.style.setProperty("--span", String(row.span));
  const inside = [
    text(el("span", "career-slot-kind"), row.done ? "Done" : MARKS[row.kind]),
    text(el("span", "career-slot-what"), row.what),
    text(
      el("span", "career-slot-detail"),
      row.kind === "event" || row.drill === "waits" ? row.detail : "",
    ),
  ];
  const { event, slot } = row;
  const testId = `career-slot-${slot}`;
  if (event !== null) {
    const b = button("career-slot", testId, "", () => hands.go({ kind: "calendar", event }));
    b.append(...inside);
    item.append(b);
  } else if (row.free) {
    const b = button("career-slot", testId, "", () => askSlot(hands, slot, "week"));
    b.append(...inside);
    b.dataset.free = "true";
    item.append(b);
  } else {
    const done = el("div", "career-slot", testId);
    done.append(...inside);
    item.append(done);
  }
  if (row.drill !== null && hands.board) {
    const label = row.drill === "waits" ? "Go on" : "Play it";
    item.append(
      button("career-link career-slot-play", `career-slot-play-${slot}`, label, () =>
        hands.go({ kind: "drill", slot }),
      ),
    );
  }
  const mark = item.firstElementChild as HTMLElement;
  mark.dataset.kind = row.kind;
  mark.dataset.done = String(row.done);
  return item;
}

/** What to do with a slot, of this week or of every week. */
export function askSlot(hands: Hands, slot: number, which: "week" | "standing"): void {
  const { career } = hands.source();
  const now = (which === "week" ? career.plan.thisWeek : null) ?? career.plan.standing;
  const activity = now[slot];
  const picked = activity?.do === "train" ? activity.drill : activity?.do;
  hands.ask({
    title: which === "week" ? "What instead?" : "And every week?",
    text:
      which === "week"
        ? "Only for this week. What every week begins with is on the training page."
        : "Every new week begins with it. Tournaments take their days from the end.",
    answers: usesOf(hands.source(), which === "week" ? slot : undefined).map((use) => ({
      id: use.id,
      name: use.name,
      text: use.text,
      also: use.also,
      off: !use.ok,
      picked: use.id === picked,
      pick: () => hands.change((c) => hands.source().api.setSlot(c, slot, use.activity, which)),
    })),
  });
}

function onward(hands: Hands, view: OfficeView, goOn: HTMLButtonElement): HTMLElement {
  const area = el("div", "career-onward");
  const cap = text(el("kbd", "hud-key"), "Enter");
  cap.dataset.control = "onward";
  goOn.replaceChildren(text(el("span"), view.goOn.label), cap);
  area.append(goOn, line(view.goOn.detail, "career-go-detail", "career-go-detail"));
  if (view.skip !== null && view.goOn.to === "week") {
    const skip = button("career-link", "career-skip", "Play on to the next tournament", () =>
      hands.skip(),
    );
    area.append(box("career-skip", skip, line(view.skip)));
  }
  return area;
}

function slate(hands: Hands, race: RaceView): HTMLElement {
  const board = el("section", "hud-chalkboard career-slate", "career-race");
  const top = el("div", "career-slate-top");
  top.append(heading(race.title));
  if (race.gap !== null) {
    const gap = line(race.gap.text, "career-gap", "career-race-gap");
    gap.dataset.tone = race.gap.tone;
    top.append(gap);
  }
  if (race.about !== null) top.append(line(race.about, "career-race-about", "career-race-about"));
  const list = el("ol", "career-race-rows");
  for (const row of race.rows) list.append(...raceRow(row));
  const foot = el("div", "career-slate-foot");
  foot.append(line(race.text));
  const { list: name } = race;
  if (name !== null) {
    foot.append(
      button("career-link", "career-race-open", raceList(race), () =>
        hands.go({ kind: "rankings", list: name }),
      ),
    );
  }
  board.append(top, list, foot);
  return board;
}

function raceRow(row: RaceRow): readonly HTMLElement[] {
  const item = el("li", "career-race-row");
  item.dataset.you = String(row.you);
  item.dataset.skipped = String(row.skipped);
  item.append(
    text(el("span", "career-race-place"), String(row.place)),
    text(el("span", "career-race-name"), row.name),
    text(el("span", "career-race-money"), row.value),
    text(el("span", "career-race-drops"), row.drops ?? ""),
  );
  if (row.line === null) return [item];
  const cut = el("li", "career-cut");
  cut.append(text(el("span"), row.line));
  return [item, cut];
}

function inbox(hands: Hands, view: OfficeView): HTMLElement {
  const part = el("section", "career-part", "career-inbox");
  const top = el("div", "career-part-top");
  top.append(label("Messages"));
  if (view.unread > 0) {
    top.append(
      text(el("span", "hud-badge hud-badge-brass", "career-unread"), `${view.unread} new`),
    );
  }
  part.append(top);
  if (view.messages.length === 0) part.append(line("Nobody has written. Enjoy it."));
  for (const message of view.messages.slice(0, MESSAGES)) part.append(messageRow(hands, message));
  if (view.messages.length > MESSAGES) {
    part.append(
      button("career-link", "career-all-messages", "All messages", () =>
        hands.go({ kind: "messages" }),
      ),
    );
  }
  return part;
}

function messageRow(hands: Hands, message: MessageRow): HTMLElement {
  const b = button("career-message", `career-message-${message.id}`, "", () =>
    hands.go({ kind: "messages", message: message.id }),
  );
  b.dataset.read = String(message.read && !message.asks);
  b.append(
    text(el("span", "career-message-title"), message.title),
    text(el("span", "career-message-from"), message.asks ? "Wants an answer" : message.from),
  );
  return b;
}

function seasonSoFar(view: OfficeView): HTMLElement {
  const part = el("section", "career-part", "career-season");
  part.append(label(view.week), figures(view.figures, "career-season-figures"), line(view.best));
  return part;
}
