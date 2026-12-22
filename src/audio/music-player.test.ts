import { describe, expect, it, vi } from "vitest";
import type { VenueId } from "../render/venue";
import type { Engine } from "./engine";
import type { Job } from "./jobs";
import type { SoundMaker } from "./maker";
import { createMusicPlayer, PARTS_AHEAD } from "./music-player";

const SECONDS = 20;

/** A mixer that notes what is started on it, with a clock and part ends the test moves. */
function setup() {
  const clock = { currentTime: 1 };
  const decks: { starts: number[]; stopped: number | null; ends: (() => void)[] }[] = [];
  const engine = {
    ctx: {
      get currentTime() {
        return clock.currentTime;
      },
      createBuffer: () => ({ copyToChannel: () => {} }),
    },
    deck: () => {
      const deck: (typeof decks)[number] = { starts: [], stopped: null, ends: [] };
      decks.push(deck);
      return {
        play: (_part: unknown, at: number, ended?: () => void) => {
          deck.starts.push(at);
          if (ended !== undefined) deck.ends.push(ended);
        },
        stop: (at: number) => {
          deck.stopped = at;
        },
      };
    },
  } as unknown as Engine;
  const jobs: { venue: VenueId; index: number }[] = [];
  /** Set to hold every answer back until it is called. */
  let hold: Promise<void> | null = null;
  const maker = {
    make: async (job: Job) => {
      if (job.kind !== "music") throw new Error(`not music: ${job.kind}`);
      jobs.push({ venue: job.venue, index: job.index });
      if (hold !== null) await hold;
      const sound = { rate: 8000, channels: [new Float32Array(8)] };
      return { ...job, seconds: SECONDS, layers: { base: sound, full: sound } };
    },
    dispose: () => {},
  } as unknown as SoundMaker;
  return {
    player: createMusicPlayer(engine, maker),
    clock,
    decks,
    jobs,
    holdBack() {
      let release = (): void => {};
      hold = new Promise((resolve) => {
        release = resolve;
      });
      return () => {
        hold = null;
        release();
      };
    },
    /** Rings out the oldest part of `deck`. */
    end(deck: number) {
      decks[deck]?.ends.shift()?.();
    },
  };
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

describe("the music player", () => {
  it("starts each part on the very moment the one before it ends, a few ahead", async () => {
    const s = setup();
    s.player.play("back-room");
    await vi.waitFor(() => expect(s.decks[0]?.starts).toHaveLength(PARTS_AHEAD + 1));
    await settled();
    // No more than it needs until one has rung out.
    expect(s.jobs).toHaveLength(PARTS_AHEAD + 1);
    for (let i = 0; i < 12; i++) {
      s.clock.currentTime += SECONDS;
      s.end(0);
      await vi.waitFor(() => expect(s.decks[0]?.starts).toHaveLength(PARTS_AHEAD + 2 + i));
    }
    const starts = s.decks[0]?.starts ?? [];
    expect(starts[0]).toBeGreaterThan(1);
    starts.forEach((at, i) => {
      expect(at).toBeCloseTo((starts[0] ?? 0) + i * SECONDS, 9);
    });
    expect(s.jobs.map((j) => j.index)).toEqual(starts.map((_, i) => i));
    expect(s.player.status?.venue).toBe("back-room");
    expect(s.player.status?.parts.at(-1)).toEqual({ at: starts.at(-1), seconds: SECONDS });
  });

  it("plays on when told the same venue, and fades over to another's own first part", async () => {
    const s = setup();
    s.player.play("back-room");
    s.player.play("back-room");
    await vi.waitFor(() => expect(s.decks[0]?.starts).toHaveLength(3));
    expect(s.decks).toHaveLength(1);
    s.clock.currentTime = 33;
    s.player.play("ski-lodge");
    expect(s.decks[0]?.stopped).toBe(33);
    await vi.waitFor(() => expect(s.decks[1]?.starts).toHaveLength(3));
    expect(s.jobs.slice(3)).toEqual([0, 1, 2].map((index) => ({ venue: "ski-lodge", index })));
    // The old venue's parts ringing out ask for nothing more.
    s.end(0);
    await settled();
    expect(s.jobs).toHaveLength(6);
  });

  it("drops a part that was being made for a venue already left", async () => {
    const s = setup();
    const release = s.holdBack();
    s.player.play("back-room");
    await settled();
    s.player.play("harbour-bar");
    release();
    await vi.waitFor(() => expect(s.decks[1]?.starts).toHaveLength(3));
    expect(s.decks[0]?.starts).toEqual([]);
  });

  it("comes back with the next part when a slow machine ran out of them", async () => {
    const s = setup();
    s.player.play("back-room");
    await vi.waitFor(() => expect(s.decks[0]?.starts).toHaveLength(3));
    // Long past the end of the last one.
    s.clock.currentTime = 200;
    s.end(0);
    await vi.waitFor(() => expect(s.decks[0]?.starts).toHaveLength(4));
    const [last, next] = s.decks[0]?.starts.slice(-2) ?? [];
    expect(last).toBeLessThan(200);
    expect(next).toBeGreaterThan(200);
    expect(next).toBeLessThan(201);
  });

  it("stops", async () => {
    const s = setup();
    expect(s.player.status).toBeNull();
    s.player.play("league-final");
    await vi.waitFor(() => expect(s.decks[0]?.starts).toHaveLength(3));
    s.player.stop();
    expect(s.player.status).toBeNull();
    expect(s.decks[0]?.stopped).toBe(1);
    s.end(0);
    await settled();
    expect(s.jobs).toHaveLength(3);
  });
});
