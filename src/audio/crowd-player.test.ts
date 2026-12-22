import { describe, expect, it, vi } from "vitest";
import { createRng } from "../core/rng";
import { HABITS } from "./chatter";
import type { BitId } from "./crowd";
import { createCrowdPlayer } from "./crowd-player";
import type { Engine } from "./engine";
import type { Job } from "./jobs";
import type { SoundMaker } from "./maker";

interface FakeBed {
  readonly bits: { layer: string; at: number; ended: () => void }[];
  stopped: number | null;
}

const sound = { rate: 8000, channels: [new Float32Array(8)] };

/** A mixer that notes what is started on it, with a clock and ends the test moves. */
function setup(bitOf?: (id: BitId) => Promise<typeof sound | null>) {
  const clock = { currentTime: 1 };
  const beds: FakeBed[] = [];
  const engine = {
    ctx: {
      get currentTime() {
        return clock.currentTime;
      },
      createBuffer: () => ({ copyToChannel: () => {} }),
    },
    bed: () => {
      const bed: FakeBed = { bits: [], stopped: null };
      beds.push(bed);
      return {
        bit: (layer: string, _b: unknown, _p: unknown, at: number, ended: () => void) => {
          bed.bits.push({ layer, at, ended });
        },
        stop: (at: number) => {
          bed.stopped = at;
        },
      };
    },
  } as unknown as Engine;
  const jobs: Job[] = [];
  const maker = {
    make: async (job: Job) => {
      jobs.push(job);
      return { murmur: sound, lively: sound, room: sound };
    },
    dispose: () => {},
  } as unknown as SoundMaker;
  const player = createCrowdPlayer(
    engine,
    maker,
    bitOf ?? (() => Promise.resolve(sound)),
    createRng("crowd-player"),
  );
  return { player, clock, beds, jobs };
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

describe("the crowd player", () => {
  it("starts one sound of each habit ahead, and the next as each has rung out", async () => {
    const s = setup();
    s.player.play("harbour-bar");
    s.player.play("harbour-bar");
    const habits = HABITS["harbour-bar"];
    await vi.waitFor(() => expect(s.beds[0]?.bits).toHaveLength(habits.length));
    await settled();
    expect(s.jobs).toHaveLength(1);
    expect(s.player.venue).toBe("harbour-bar");
    const bits = s.beds[0]?.bits ?? [];
    expect(bits.map((b) => b.layer)).toEqual(habits.map((h) => h.layer));

    const starts = bits.slice(0, 1).map((b) => b.at);
    for (let i = 0; i < 20; i++) {
      const last = i === 0 ? bits[0] : bits.at(-1);
      s.clock.currentTime = (last?.at ?? 0) + 2;
      last?.ended();
      starts.push(bits.at(-1)?.at ?? 0);
    }
    expect(bits).toHaveLength(habits.length + 20);
    const waits = starts.slice(1).map((at, i) => at - (starts[i] ?? 0));
    const [least, most] = habits[0]?.every ?? [0, 0];
    for (const wait of waits) {
      expect(wait).toBeGreaterThanOrEqual(least - 1e-9);
      expect(wait).toBeLessThanOrEqual(most + 1e-9);
    }
    expect(new Set(waits.map((w) => w.toFixed(3))).size).toBe(20);
  });

  it("goes on with the other takes when one can't be made", async () => {
    const habits = HABITS["harbour-bar"];
    const missing = habits[0]?.takes[0];
    const s = setup((id) => Promise.resolve(id === missing ? null : sound));
    s.player.play("harbour-bar");
    await vi.waitFor(() => expect(s.beds[0]?.bits).toHaveLength(habits.length));
    const bits = s.beds[0]?.bits ?? [];
    for (let i = 0; i < 40; i++) {
      const last = i === 0 ? bits[0] : bits.at(-1);
      s.clock.currentTime = (last?.at ?? 0) + 2;
      last?.ended();
    }
    expect(bits).toHaveLength(habits.length + 40);
  });

  it("leaves with the venue, and starts nothing more there", async () => {
    const s = setup();
    s.player.play("back-room");
    await vi.waitFor(() => expect(s.beds[0]?.bits).toHaveLength(HABITS["back-room"].length));
    s.clock.currentTime = 9;
    s.player.play("ski-lodge");
    expect(s.beds[0]?.stopped).toBe(9);
    const [bit] = s.beds[0]?.bits ?? [];
    bit?.ended();
    expect(s.beds[0]?.bits).toHaveLength(HABITS["back-room"].length);
    await vi.waitFor(() => expect(s.player.venue).toBe("ski-lodge"));
    s.player.stop();
    expect(s.beds[1]?.stopped).toBe(9);
    expect(s.player.venue).toBeNull();
  });

  it("still murmurs when the single sounds couldn't be made", async () => {
    const s = setup(() => Promise.resolve(null));
    s.player.play("back-room");
    await vi.waitFor(() => expect(s.player.venue).toBe("back-room"));
    await settled();
    expect(s.beds[0]?.bits).toEqual([]);
  });
});
