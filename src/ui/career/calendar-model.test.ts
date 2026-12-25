import { describe, expect, it } from "vitest";
import type { EventKind } from "../../core/career/tour/types";
import type { Career } from "../../core/career/types";
import { sampleSource } from "../../scenarios/career/sample";
import { automaticOf, calendarOf, eventOf } from "./calendar-model";
import { type CareerSource, calendarIn, drawIn } from "./source";

const pub = sampleSource("pub");
const tour = sampleSource("tour");
const at = (source: CareerSource, career: Career): CareerSource => ({ ...source, career });

/** The next event of a kind from this week on. */
function nextOf(source: CareerSource, kind: EventKind) {
  const { week } = source.career.world;
  const plan = calendarIn(source).find((p) => p.kind === kind && p.week >= week);
  if (plan === undefined) throw new Error(`no ${kind} is left this season`);
  return plan;
}

describe("what is entered by itself", () => {
  it("is on show for everything the player could play, and can be switched off and on", () => {
    const before = automaticOf(pub);
    const nights = before.find((r) => r.id === "pub");
    expect(nights?.on).toBe(true);
    expect(before.map((r) => r.id)).toContain("challenge");
    // Nobody without a card is asked about the tour's own events.
    for (const id of ["floor", "world", "thursday"])
      expect(before.map((r) => r.id)).not.toContain(id);

    const off = pub.api.setPlan(pub.career, { enter: nights?.next ?? [] });
    const after = automaticOf(at(pub, off));
    expect(after.filter((r) => r.on !== before.find(({ id }) => id === r.id)?.on)).toMatchObject([
      { id: "pub", on: false },
    ]);
    const on = pub.api.setPlan(off, { enter: after.find((r) => r.id === "pub")?.next ?? [] });
    expect([...on.plan.enter].sort()).toEqual([...pub.career.plan.enter].sort());
  });

  it("is said of an event before it happens", () => {
    const { rows } = calendarOf(pub, "all");
    const soon = rows.filter((r) => r.says === "By itself");
    expect(soon.length).toBeGreaterThan(0);
    for (const { event } of soon) expect(eventOf(pub, event)?.text).toContain("by itself");
    const off = pub.api.setPlan(pub.career, { enter: [] });
    expect(calendarOf(at(pub, off), "all").rows.some((r) => r.says === "By itself")).toBe(false);
  });
});

describe("withdrawing", () => {
  it("is offered for exactly as long as the career allows it, in the event's own week too", () => {
    let offered = 0;
    for (const source of [pub, tour]) {
      for (const event of source.career.world.entries) {
        const view = eventOf(source, event);
        if (view === null) continue;
        const allowed = source.api.previewLeave(source.career, event).ok;
        expect(view.action === "leave", view.name).toBe(allowed);
        const plan = calendarIn(source).find((p) => p.id === event);
        if (allowed && plan?.week === source.career.world.week) offered++;
      }
    }
    expect(offered).toBeGreaterThan(0);
  });
});

describe("what can't be left any more", () => {
  it("says why instead of offering it", () => {
    const night = pub.career.world.entries.find((id) => eventOf(pub, id)?.action === "leave") ?? "";
    for (const [why, words] of [
      ["started", "too late"],
      ["whole-season", "to the end"],
    ] as const) {
      const api = { ...pub.api, previewLeave: () => ({ ok: false, refund: 0, why }) };
      const view = eventOf({ ...pub, api }, night);
      expect(view).toMatchObject({ action: null, button: null });
      expect(view?.text).toContain(words);
      expect(view?.cost).not.toContain("withdraw");
    }
  });
});

describe("an event the player has left", () => {
  it("stays left, and says so, whatever is entered by itself", () => {
    const night = pub.career.world.entries.find((id) => eventOf(pub, id)?.action === "leave") ?? "";
    expect(eventOf(pub, night)?.action).toBe("leave");
    const left = pub.api.leave(pub.career, night);
    const view = eventOf(at(pub, left), night);
    expect(view).toMatchObject({ state: "open", action: "enter" });
    expect(view?.text).not.toContain("by itself");
    const next = pub.api.goOn(left);
    expect(next.world.entries).not.toContain(night);
  });
});

describe("the lists of the calendar", () => {
  it("only have events of the player's own among those being played", () => {
    const mine = sampleSource("match");
    const { world } = mine.career;
    const you = world.playerId ?? -1;
    const played = calendarOf(mine, "all").rows.filter((r) => r.state === "now");
    expect(played.length).toBeGreaterThan(0);
    const listed = (source: CareerSource) =>
      (["entered", "mine"] as const).map((f) => calendarOf(source, f).rows.map((r) => r.event));
    for (const list of listed(mine)) for (const { event } of played) expect(list).toContain(event);

    // The same week for somebody who isn't in any of it.
    const running = world.running.map((d) => ({
      ...d,
      field: d.field.map((id) => (id === you ? -1 : id)),
    }));
    const without = at(mine, { ...mine.career, world: { ...world, running, entries: [] } });
    expect(drawIn(without, played[0]?.event ?? "")?.field).not.toContain(you);
    for (const list of listed(without)) {
      for (const { event } of played) expect(list).not.toContain(event);
    }
  });
});

describe("an event for others only, on the days of one the player is in", () => {
  it("isn't listed as one for the player, and says whom it is for", () => {
    const floors = calendarIn(pub).filter((p) => p.kind === "floor");
    const clash = floors.filter(({ id }) => {
      const { entry } = pub.api.previewEvent(pub.career, id);
      return !entry.ok && entry.why === "same-days";
    });
    expect(clash.length).toBeGreaterThan(0);
    const listed = calendarOf(pub, "mine").rows.map((r) => r.event);
    for (const { id } of clash) {
      expect(listed).not.toContain(id);
      expect(eventOf(pub, id)?.text).toContain("Circuit Card");
    }
  });
});

describe("what an event takes", () => {
  it("is what was paid once it is entered, whatever a trip costs by now", () => {
    const { id } = nextOf(pub, "challenge");
    const rich = { ...pub.career, money: { ...pub.career.money, account: 5000 } };
    const entered = pub.api.enter(rich, id);
    const paid = entered.week.booked.find((b) => b.event === id)?.paid ?? 0;
    expect(paid).toBeGreaterThan(0);
    const dearer = pub.api.buy(entered, { type: "travel", travel: "comfortable" });
    expect(dearer.week.booked).toEqual(entered.week.booked);
    expect(eventOf(at(pub, dearer), id)?.cost).toContain(`£${paid} paid, and back`);
  });

  it("says how tired it makes, before and after entering", () => {
    const { id } = nextOf(pub, "challenge");
    const rich = { ...pub.career, money: { ...pub.career.money, account: 5000 } };
    expect(eventOf(at(pub, rich), id)?.cost).toMatch(/about \d+ freshness/);
    expect(eventOf(at(pub, pub.api.enter(rich, id)), id)?.cost).toMatch(/about \d+ freshness/);
  });

  it("says that the School is entered with all its days", () => {
    const day = pub.tour.calendar(2).find((p) => p.kind === "school-first");
    const view = eventOf(pub, day?.id ?? "");
    expect(view?.text).toContain("all its days");
    // It is next season's, which is what the letter about it leads to.
    expect(view).toMatchObject({ state: "open" });
  });
});
