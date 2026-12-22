import { describe, expect, it, vi } from "vitest";
import { createSettingsStore, DEFAULT_SETTINGS } from "../platform/settings";
import { type AudioOut, type AudioPage, createAudio, SOUND_LOG_LIMIT } from "./audio";
import { REACTION_IDS } from "./crowd";
import type { SoundCue } from "./cues";
import type { Sound } from "./dsp";
import { EFFECT_IDS } from "./effects";
import { levelsOf, MAX_GAIN, MOODS } from "./engine";
import type { Job, Made } from "./jobs";
import type { SoundMaker } from "./maker";

const master = (volume: number, muted = false): number =>
  levelsOf({ ...DEFAULT_SETTINGS, volume, muted }).master;

/** An `AudioParam` that remembers what was asked of it. */
class FakeParam {
  value = 0;
  calls: string[] = [];
  cancelScheduledValues() {
    this.calls.push("cancel");
    return this;
  }
  setValueAtTime(v: number) {
    this.value = v;
    this.calls.push("set");
    return this;
  }
  linearRampToValueAtTime(v: number) {
    this.value = v;
    this.calls.push("linear");
    return this;
  }
  exponentialRampToValueAtTime(v: number) {
    if (!(v > 0)) throw new RangeError("exponential ramps need a positive target");
    this.value = v;
    this.calls.push("exponential");
    return this;
  }
  setTargetAtTime(v: number) {
    this.value = v;
    this.calls.push("target");
    return this;
  }
}

class FakeNode {
  readonly connections: unknown[] = [];
  started = 0;
  type = "";
  buffer: unknown = null;
  curve: Float32Array | null = null;
  loop = false;
  onended: (() => void) | null = null;
  readonly gain = new FakeParam();
  readonly pan = new FakeParam();
  readonly frequency = new FakeParam();
  readonly detune = new FakeParam();
  readonly Q = new FakeParam();
  readonly playbackRate = new FakeParam();
  readonly threshold = new FakeParam();
  readonly knee = new FakeParam();
  readonly ratio = new FakeParam();
  readonly attack = new FakeParam();
  readonly release = new FakeParam();
  constructor(readonly kind: string) {}
  connect<T>(node: T): T {
    this.connections.push(node);
    return node;
  }
  start() {
    this.started++;
  }
  stop() {}
  disconnect() {
    this.connections.length = 0;
  }
}

/** Just enough of an `AudioContext` for the sounds to build against. */
class FakeContext {
  state: "suspended" | "running" | "closed";
  readonly nodes: FakeNode[] = [];
  readonly destination = new FakeNode("destination");
  readonly sampleRate = 8000;
  currentTime = 1.5;
  resumes = 0;
  suspends = 0;
  closed = false;
  constructor(
    state: "suspended" | "running",
    private readonly resumeResult: "run" | "reject" | "stay" = "run",
  ) {
    this.state = state;
  }
  private node(kind: string) {
    const node = new FakeNode(kind);
    this.nodes.push(node);
    return node;
  }
  createGain = () => this.node("gain");
  createWaveShaper = () => this.node("ceiling");
  createBufferSource = () => this.node("buffer-source");
  createStereoPanner = () => this.node("panner");
  createBiquadFilter = () => this.node("filter");
  createDynamicsCompressor = () => this.node("compressor");
  createBuffer(_channels: number, length: number) {
    const data = new Float32Array(length);
    return { getChannelData: () => data, copyToChannel: (from: Float32Array) => data.set(from) };
  }
  private readonly stateListeners = new Set<() => void>();
  addEventListener(type: string, fn: () => void) {
    if (type === "statechange") this.stateListeners.add(fn);
  }
  removeEventListener(type: string, fn: () => void) {
    if (type === "statechange") this.stateListeners.delete(fn);
  }
  /** Moves to `state` and tells the listeners, as the browser does. */
  setState(state: "suspended" | "running" | "closed") {
    if (state === this.state) return;
    this.state = state;
    for (const fn of [...this.stateListeners]) fn();
  }
  get stateListenerCount() {
    return this.stateListeners.size;
  }
  resume() {
    this.resumes++;
    if (this.resumeResult === "reject") return Promise.reject(new Error("NotAllowedError"));
    if (this.resumeResult === "run") this.setState("running");
    return Promise.resolve();
  }
  suspend() {
    this.suspends++;
    this.setState("suspended");
    return Promise.resolve();
  }
  close() {
    this.closed = true;
    this.setState("closed");
    return Promise.resolve();
  }
  /** The gain every channel's volume ends at. */
  get master(): FakeNode {
    const awake = this.nodes.find((n) => n.connections.some((to) => kindOf(to) === "compressor"));
    const node = this.nodes.find((n) => awake !== undefined && n.connections.includes(awake));
    if (node === undefined) throw new Error("no master gain");
    return node;
  }
  /** Sounds started since the last call. */
  takeStarted(): number {
    const n = this.nodes.reduce((sum, node) => sum + node.started, 0);
    for (const node of this.nodes) node.started = 0;
    return n;
  }
}

const kindOf = (node: unknown): string => (node instanceof FakeNode ? node.kind : "");

/** Makes a moment of silence for every job, at once, and remembers the jobs. */
function fakeMaker() {
  const jobs: Job[] = [];
  let disposed = 0;
  const sound = (): Sound => ({ rate: 8000, channels: [new Float32Array(80)] });
  const answer = (job: Job): Made => {
    switch (job.kind) {
      case "bed":
        return { room: sound(), murmur: sound(), lively: sound() };
      case "music": {
        const { venue, index } = job;
        return { venue, index, seconds: 30, layers: { base: sound(), full: sound() } };
      }
      default:
        return sound();
    }
  };
  const maker = {
    make: (job: Job) => {
      jobs.push(job);
      return Promise.resolve(answer(job));
    },
    dispose: () => {
      disposed++;
    },
  } as SoundMaker;
  return { maker, jobs, disposals: () => disposed };
}

/** A page that can be hidden. */
function fakePage() {
  const events = new EventTarget();
  let hidden = false;
  const page: AudioPage = { events, hidden: () => hidden };
  return {
    page,
    hide(on: boolean) {
      hidden = on;
      events.dispatchEvent(new Event("visibilitychange"));
    },
  };
}

/** A window that counts its gesture listeners and can fire a gesture at them. */
function gestureTarget() {
  const listeners = new Map<string, Set<(e: Event) => void>>();
  return {
    addEventListener(type: string, fn: (e: Event) => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)?.add(fn);
    },
    removeEventListener(type: string, fn: (e: Event) => void) {
      listeners.get(type)?.delete(fn);
    },
    fire(type: string, isTrusted = true) {
      for (const fn of [...(listeners.get(type) ?? [])]) fn({ type, isTrusted } as Event);
    },
    count: () => [...listeners.values()].reduce((n, s) => n + s.size, 0),
  };
}

function setup(make: () => FakeContext | null, page?: AudioPage) {
  const settings = createSettingsStore({ storage: null });
  const making = fakeMaker();
  const target = gestureTarget();
  let made: FakeContext | null = null;
  let calls = 0;
  const audio: AudioOut = createAudio({
    settings,
    target,
    maker: making.maker,
    ...(page === undefined ? {} : { page }),
    createContext: () => {
      calls++;
      made = make();
      return made as unknown as AudioContext | null;
    },
  });
  return {
    audio,
    settings,
    target,
    making,
    /** Resolves once every effect is in the context. */
    loaded: () =>
      vi.waitFor(() => expect(audio.summary().ready).toBe(EFFECT_IDS.length + REACTION_IDS.length)),
    get ctx() {
      return made;
    },
    get calls() {
      return calls;
    },
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));
const THUNK: SoundCue = { name: "thunk", ring: "treble", dart: 1 };
const ALL: SoundCue[] = [
  ...(["miss", "single", "double", "treble", "outer-bull", "bull"] as const).flatMap((ring) =>
    [0, 1, 2].map((dart) => ({ name: "thunk", ring, dart }) as const),
  ),
  { name: "bust" },
  { name: "checkout" },
  { name: "maximum" },
  { name: "hazard", hazard: "spinning-board", level: 1, order: 0 },
  { name: "tick", seconds: 3 },
  { name: "no-money" },
];

describe("audio output", () => {
  it("makes no context before the player's first real gesture, but logs every sound", () => {
    const a = setup(() => new FakeContext("running"));
    a.audio.play(THUNK, 100);
    a.target.fire("pointerdown", false);
    a.audio.play({ name: "bust" }, 250.5);
    expect(a.calls).toBe(0);
    expect(a.audio.status()).toBe("waiting");
    expect(a.audio.sounds()).toEqual([
      { name: "thunk", atMs: 100, ring: "treble" },
      { name: "bust", atMs: 250.5 },
    ]);
  });

  it("starts on the first gesture, plays through one master gain, then stops listening", async () => {
    const a = setup(() => new FakeContext("running"));
    a.target.fire("keydown");
    expect(a.calls).toBe(1);
    expect(a.audio.status()).toBe("running");
    expect(a.target.count()).toBe(0);
    const ctx = a.ctx as FakeContext;
    expect(ctx.master.gain.value).toBeCloseTo(master(70), 9);

    await a.loaded();
    let atS = ctx.currentTime;
    ctx.takeStarted();
    for (const cue of ALL) {
      // The same effect twice at once would only be louder, so it plays once.
      ctx.currentTime = atS += 1;
      a.audio.play(cue, 0);
      expect(ctx.takeStarted(), cue.name).toBe(1);
      a.audio.play(cue, 0);
      expect(ctx.takeStarted(), cue.name).toBe(0);
    }
    a.audio.react({ kind: "cheer", size: 1 }, 0);
    expect(ctx.takeStarted()).toBe(1);

    // Every sound ends at the master gain: only the ceiling connects to the speakers, only the
    // limiter comes before it, and every source reaches the master.
    const into = (node: unknown): FakeNode[] =>
      ctx.nodes.filter((n) => n.connections.includes(node));
    expect(into(ctx.destination).map((n) => n.kind)).toEqual(["ceiling"]);
    const reaches = (from: FakeNode): boolean =>
      from === ctx.master || from.connections.some((to) => to instanceof FakeNode && reaches(to));
    const sources = ctx.nodes.filter((n) => n.kind === "buffer-source");
    expect(sources.length).toBeGreaterThan(ALL.length);
    expect(sources.filter((n) => !reaches(n))).toEqual([]);
  });

  it("follows the volume and mute settings", async () => {
    expect(master(100)).toBe(MAX_GAIN);
    expect(master(0)).toBe(0);
    expect(master(50)).toBeCloseTo(MAX_GAIN / 4, 9);
    expect(master(80, true)).toBe(0);
    const channels = { ...DEFAULT_SETTINGS, effects: 100, music: 50, crowd: 0 };
    expect(levelsOf(channels)).toMatchObject({ effects: 1, music: 0.25, crowd: 0 });

    const a = setup(() => new FakeContext("running"));
    a.target.fire("pointerdown");
    const ctx = a.ctx as FakeContext;
    await a.loaded();
    const { gain } = ctx.master;
    a.settings.update({ volume: 30 });
    expect(gain.value).toBeCloseTo(master(30), 9);
    a.settings.update({ muted: true });
    expect(gain.value).toBe(0);
    ctx.takeStarted();
    a.audio.play(THUNK, 0);
    a.audio.react({ kind: "groan", size: 1 }, 0);
    expect(ctx.takeStarted()).toBe(0);
    expect(a.audio.sounds()).toHaveLength(2);
    a.settings.update({ muted: false });
    expect(gain.value).toBeCloseTo(master(30), 9);
  });

  it("breaks off the crowd's reactions, and only those, and logs it", async () => {
    const a = setup(() => new FakeContext("running"));
    a.audio.hush(5);
    a.target.fire("pointerdown");
    await a.loaded();
    const ctx = a.ctx as FakeContext;
    ctx.takeStarted();
    a.audio.play(THUNK, 10);
    a.audio.react({ kind: "cheer", size: 1 }, 10);
    const levels = (): number[] =>
      ctx.nodes
        .filter((n) => n.kind === "buffer-source" && n.started > 0)
        .map((n) => (n.connections[0] as FakeNode).gain.value);
    const [thunk, cheer] = levels();
    expect(cheer).toBeGreaterThan(0);
    a.audio.hush(20);
    expect(levels()).toEqual([thunk, 0]);
    expect(a.audio.sounds().map((s) => [s.name, s.atMs])).toEqual([
      ["crowd-hush", 5],
      ["thunk", 10],
      ["crowd", 10],
      ["crowd-hush", 20],
    ]);
  });

  it("asks a suspended context to resume, and plays once it runs", async () => {
    const a = setup(() => new FakeContext("suspended"));
    a.target.fire("pointerdown");
    const ctx = a.ctx as FakeContext;
    expect(ctx.resumes).toBe(1);
    await flush();
    expect(a.audio.status()).toBe("running");
    expect(a.target.count()).toBe(0);
    await a.loaded();
    ctx.takeStarted();
    a.audio.play(THUNK, 0);
    expect(ctx.takeStarted()).toBeGreaterThan(0);
  });

  it("follows the player to a venue, with its music and its crowd", async () => {
    const a = setup(() => new FakeContext("running"));
    a.audio.setScene({ venue: "back-room", mood: "play", crowd: 0.5 });
    // Nothing is made for a venue before there is a context to play it on.
    expect(a.making.jobs.some((j) => j.kind === "bed" || j.kind === "music")).toBe(false);
    a.target.fire("pointerdown");
    await vi.waitFor(() => {
      expect(a.audio.summary().crowd).toBe("back-room");
      expect(a.audio.summary().music?.parts).toHaveLength(3);
    });
    expect(a.audio.summary()).toMatchObject({
      scene: { venue: "back-room", mood: "play", crowd: 0.5 },
      music: { venue: "back-room" },
    });

    const beds = () => a.making.jobs.filter((j) => j.kind === "bed").map((j) => j.venue);
    const ctx = a.ctx as FakeContext;
    ctx.takeStarted();
    a.audio.setScene({ venue: "back-room", mood: "calm", crowd: 0.5 });
    expect(ctx.takeStarted()).toBe(0);
    expect(ctx.nodes.some((n) => n.gain.value === MOODS.calm.music)).toBe(true);
    a.audio.setScene({ venue: "ski-lodge", mood: "play", crowd: 0.5 });
    await vi.waitFor(() => expect(a.audio.summary().crowd).toBe("ski-lodge"));
    expect(a.audio.summary().music?.venue).toBe("ski-lodge");
    expect(beds()).toEqual(["back-room", "ski-lodge"]);
  });

  it("suspends the context while the page is hidden, and goes on when it is back", async () => {
    const p = fakePage();
    const a = setup(() => new FakeContext("running"), p.page);
    // Hidden before there is any sound: nothing to do.
    p.hide(true);
    p.hide(false);
    a.target.fire("pointerdown");
    await a.loaded();
    const ctx = a.ctx as FakeContext;
    p.hide(true);
    await vi.waitFor(() => expect(a.audio.status()).toBe("suspended"));
    expect(ctx.suspends).toBe(1);
    ctx.takeStarted();
    a.audio.play(THUNK, 0);
    expect(ctx.takeStarted()).toBe(0);
    p.hide(false);
    await vi.waitFor(() => expect(a.audio.status()).toBe("running"));
    a.audio.play(THUNK, 0);
    expect(ctx.takeStarted()).toBe(1);

    // Back before the fade is over: it is never suspended.
    p.hide(true);
    p.hide(false);
    await new Promise((r) => setTimeout(r, 200));
    expect(ctx.suspends).toBe(1);
    expect(a.audio.status()).toBe("running");
  });

  it("listens for a press, a release (the first tap on a touch screen) and a key", () => {
    for (const type of ["pointerdown", "pointerup", "keydown"]) {
      const a = setup(() => new FakeContext("running"));
      a.target.fire(type);
      expect(a.audio.status(), type).toBe("running");
    }
  });

  it("resumes on the next gesture after the browser suspends a running context", async () => {
    const a = setup(() => new FakeContext("running"));
    a.target.fire("pointerdown");
    const ctx = a.ctx as FakeContext;
    expect(a.target.count()).toBe(0);
    await a.loaded();

    // Another tab takes the audio device, say.
    ctx.setState("suspended");
    expect(a.audio.status()).toBe("suspended");
    expect(a.target.count()).toBeGreaterThan(0);
    ctx.takeStarted();
    a.audio.play(THUNK, 0);
    expect(ctx.takeStarted()).toBe(0);

    a.target.fire("pointerup");
    await flush();
    expect(ctx.resumes).toBe(1);
    expect(a.audio.status()).toBe("running");
    expect(a.target.count()).toBe(0);
    a.audio.play(THUNK, 0);
    expect(ctx.takeStarted()).toBeGreaterThan(0);
    expect(a.calls).toBe(1);
  });

  it("makes a new context on the next gesture after the browser closes one", () => {
    const a = setup(() => new FakeContext("running"));
    a.target.fire("pointerdown");
    const first = a.ctx as FakeContext;
    first.setState("closed");
    expect(a.audio.status()).toBe("waiting");
    expect(() => a.audio.play(THUNK, 0)).not.toThrow();
    a.target.fire("keydown");
    expect(a.calls).toBe(2);
    expect(a.ctx).not.toBe(first);
    expect(a.audio.status()).toBe("running");
  });

  it("keeps quiet and keeps trying while the browser blocks the context", async () => {
    const a = setup(() => new FakeContext("suspended", "reject"));
    a.target.fire("pointerdown");
    await flush();
    const ctx = a.ctx as FakeContext;
    expect(a.audio.status()).toBe("suspended");
    a.audio.play(THUNK, 10);
    expect(ctx.takeStarted()).toBe(0);
    expect(a.audio.sounds()).toEqual([{ name: "thunk", atMs: 10, ring: "treble" }]);
    // The next gesture tries again, with the same context.
    a.target.fire("keydown");
    await flush();
    expect(ctx.resumes).toBe(2);
    expect(a.calls).toBe(1);
  });

  it("never throws without Web Audio, or when the context fails", async () => {
    const none = setup(() => null);
    none.target.fire("pointerdown");
    expect(none.audio.status()).toBe("unavailable");
    expect(none.target.count()).toBe(0);
    expect(() => none.audio.play(THUNK, 0)).not.toThrow();
    expect(none.audio.sounds()).toHaveLength(1);

    const throwing = setup(() => {
      throw new Error("NotSupportedError");
    });
    expect(() => throwing.target.fire("pointerdown")).not.toThrow();
    expect(throwing.audio.status()).toBe("unavailable");
    expect(() => throwing.audio.play({ name: "checkout" }, 0)).not.toThrow();

    // A context whose nodes fail to build: the sound is skipped.
    const broken = setup(() => {
      const ctx = new FakeContext("running");
      ctx.createBufferSource = () => {
        throw new Error("InvalidStateError");
      };
      return ctx;
    });
    broken.target.fire("pointerdown");
    await broken.loaded();
    expect(() => broken.audio.play(THUNK, 0)).not.toThrow();
    expect(broken.audio.status()).toBe("running");

    // A context the mixer can't be built on: it is closed again, and nothing plays.
    const bare = setup(() => {
      const ctx = new FakeContext("running");
      ctx.createWaveShaper = () => {
        throw new Error("NotSupportedError");
      };
      return ctx;
    });
    expect(() => bare.target.fire("pointerdown")).not.toThrow();
    expect(bare.audio.status()).toBe("unavailable");
    expect((bare.ctx as FakeContext).closed).toBe(true);
  });

  it("uses no Web Audio in Node by default", () => {
    expect("AudioContext" in globalThis).toBe(false);
    const target = gestureTarget();
    const audio = createAudio({ settings: createSettingsStore({ storage: null }), target });
    target.fire("pointerdown");
    expect(audio.status()).toBe("unavailable");
    expect(() => audio.play(THUNK, 0)).not.toThrow();
    audio.dispose();
  });

  it("keeps only the latest sounds in the log", () => {
    const a = setup(() => null);
    for (let i = 0; i < SOUND_LOG_LIMIT + 10; i++) a.audio.play({ name: "bust" }, i);
    const log = a.audio.sounds();
    expect(log).toHaveLength(SOUND_LOG_LIMIT);
    expect(log[0]?.atMs).toBe(10);
  });

  it("closes the context and lets go of its listeners when disposed", () => {
    const before = setup(() => new FakeContext("running"));
    before.audio.dispose();
    expect(before.target.count()).toBe(0);

    const after = setup(() => new FakeContext("running"));
    after.target.fire("pointerdown");
    after.audio.dispose();
    expect((after.ctx as FakeContext).closed).toBe(true);
    expect((after.ctx as FakeContext).stateListenerCount).toBe(0);
    expect(after.target.count()).toBe(0);
    expect(after.making.disposals()).toBe(1);
    expect(() => after.settings.update({ volume: 5 })).not.toThrow();
    expect(() => after.audio.play(THUNK, 0)).not.toThrow();
  });
});
