import { describe, expect, it } from "vitest";
import { createSettingsStore } from "../platform/settings";
import { type AudioOut, createAudio, MAX_GAIN, masterGain, SOUND_LOG_LIMIT } from "./audio";
import type { SoundCue } from "./synth";

/** An `AudioParam` that remembers what was asked of it. */
class FakeParam {
  value = 0;
  calls: string[] = [];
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
  readonly gain = new FakeParam();
  readonly frequency = new FakeParam();
  readonly detune = new FakeParam();
  readonly Q = new FakeParam();
  constructor(readonly kind: string) {}
  connect<T>(node: T): T {
    this.connections.push(node);
    return node;
  }
  start() {
    this.started++;
  }
  stop() {}
}

/** Just enough of an `AudioContext` for the sounds to build against. */
class FakeContext {
  state: "suspended" | "running" | "closed";
  readonly nodes: FakeNode[] = [];
  readonly destination = new FakeNode("destination");
  readonly sampleRate = 8000;
  currentTime = 1.5;
  resumes = 0;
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
  createOscillator = () => this.node("oscillator");
  createBufferSource = () => this.node("buffer-source");
  createBiquadFilter = () => this.node("filter");
  createDynamicsCompressor = () => this.node("compressor");
  createBuffer(_channels: number, length: number) {
    const data = new Float32Array(length);
    return { getChannelData: () => data };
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
  close() {
    this.closed = true;
    this.setState("closed");
    return Promise.resolve();
  }
  /** Oscillators and noise sources started since the last call. */
  takeStarted(): number {
    const n = this.nodes.reduce((sum, node) => sum + node.started, 0);
    for (const node of this.nodes) node.started = 0;
    return n;
  }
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

function setup(make: () => FakeContext | null, storage = null) {
  const settings = createSettingsStore({ storage });
  const target = gestureTarget();
  let made: FakeContext | null = null;
  let calls = 0;
  const audio: AudioOut = createAudio({
    settings,
    target,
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

  it("starts on the first gesture, plays through one master gain, then stops listening", () => {
    const a = setup(() => new FakeContext("running"));
    a.target.fire("keydown");
    expect(a.calls).toBe(1);
    expect(a.audio.status()).toBe("running");
    expect(a.target.count()).toBe(0);
    const ctx = a.ctx as FakeContext;
    const [master, limiter] = ctx.nodes;
    expect(master?.kind).toBe("gain");
    expect(master?.gain.value).toBeCloseTo(masterGain({ volume: 70, muted: false }), 9);
    expect(master?.connections).toEqual([limiter]);
    expect(limiter?.connections).toEqual([ctx.destination]);

    for (const cue of ALL) {
      a.audio.play(cue, 0);
      expect(ctx.takeStarted(), cue.name).toBeGreaterThan(0);
    }
    // Every sound ends at the master gain: no node connects straight to the speakers.
    const direct = ctx.nodes.filter(
      (n) => n !== limiter && n.connections.includes(ctx.destination),
    );
    expect(direct).toEqual([]);
  });

  it("follows the volume and mute settings", () => {
    expect(masterGain({ volume: 100, muted: false })).toBe(MAX_GAIN);
    expect(masterGain({ volume: 0, muted: false })).toBe(0);
    expect(masterGain({ volume: 50, muted: false })).toBeCloseTo(MAX_GAIN / 4, 9);
    expect(masterGain({ volume: 80, muted: true })).toBe(0);

    const a = setup(() => new FakeContext("running"));
    a.target.fire("pointerdown");
    const ctx = a.ctx as FakeContext;
    const master = ctx.nodes[0];
    a.settings.update({ volume: 30 });
    expect(master?.gain.value).toBeCloseTo(masterGain({ volume: 30, muted: false }), 9);
    a.settings.update({ muted: true });
    expect(master?.gain.value).toBe(0);
    ctx.takeStarted();
    a.audio.play(THUNK, 0);
    expect(ctx.takeStarted()).toBe(0);
    expect(a.audio.sounds()).toHaveLength(1);
    a.settings.update({ muted: false });
    expect(master?.gain.value).toBeCloseTo(masterGain({ volume: 30, muted: false }), 9);
  });

  it("asks a suspended context to resume, and plays once it runs", async () => {
    const a = setup(() => new FakeContext("suspended"));
    a.target.fire("pointerdown");
    const ctx = a.ctx as FakeContext;
    expect(ctx.resumes).toBe(1);
    await flush();
    expect(a.audio.status()).toBe("running");
    expect(a.target.count()).toBe(0);
    ctx.takeStarted();
    a.audio.play(THUNK, 0);
    expect(ctx.takeStarted()).toBeGreaterThan(0);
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

  it("never throws without Web Audio, or when the context fails", () => {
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
      let made = 0;
      ctx.createOscillator = () => {
        if (++made > 0) throw new Error("InvalidStateError");
        return new FakeNode("oscillator");
      };
      return ctx;
    });
    broken.target.fire("pointerdown");
    expect(() => broken.audio.play(THUNK, 0)).not.toThrow();
    expect(broken.audio.status()).toBe("running");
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
    expect(() => after.settings.update({ volume: 5 })).not.toThrow();
    expect(() => after.audio.play(THUNK, 0)).not.toThrow();
  });
});
