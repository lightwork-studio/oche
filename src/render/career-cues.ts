import type { CrowdReaction } from "../audio/cues";
import type { CareerEvent } from "../core/career/match/match";
import { PLAYER } from "../core/career/match/score";
import type { Visit } from "../core/match/match";
import type { PlayEvent } from "../core/play/play";
import { type Callout, type Cues, calledTotal } from "./juice";

/**
 * How a career's match is called and heard. The league calls out every treble. Here there is a caller, who
 * calls the visits: `NO SCORE`, `FORTY-FIVE`, `ONE HUNDRED AND FORTY`, and `GAME SHOT` with what it won. The
 * game stands still only for the big ones, and the house claps for a hundred and up as far as it is full.
 */
export function careerCues(
  cues: Cues,
  events: readonly PlayEvent[],
  match: readonly CareerEvent[],
  at: {
    /** How full the house is, from 0 to 1. */
    readonly crowd: number;
    /** Whether they throw at the bull for the start, which nobody calls. */
    readonly bull: boolean;
    /** How strongly a beat of the player's heart is felt that began in this step, or 0 for none. */
    readonly heart: number;
    /** Whether the house gets up for the player walking on in this step. */
    readonly entrance?: boolean;
  },
): Cues {
  const visit = at.bull ? null : visitOver(events);
  const own = cues.callout?.tone === "treble" || cues.callout?.tone === "bull" || at.bull;
  const callout = visit === null ? (own ? null : cues.callout) : callOf(visit, match);
  const heard = at.heart > 0 ? [{ name: "heartbeat", level: at.heart } as const] : [];
  return {
    ...cues,
    sounds: heard.length === 0 ? cues.sounds : [...cues.sounds, ...heard],
    callout,
    gold: null,
    hitStopMs: callout?.tone === "maximum" || callout?.tone === "checkout" ? cues.hitStopMs : 0,
    crowd: at.entrance
      ? { kind: "cheer", size: 0.55 + 0.35 * at.crowd }
      : at.bull
        ? null
        : crowdOf(cues.crowd, visit, at.crowd),
  };
}

/** From which level of the player's heart on it is seen and heard. Below it nothing would tell it from rest. */
export const HEART_FROM = 0.14;
const HEART_FULL = 0.5;

/**
 * How strongly the heart shows on the screen and in the ear, from 0 to 1. It rises quickly at first, so that
 * somebody with a good nerve, whose heart never goes far, still feels a match dart.
 */
export function heartShown(level: number): number {
  return Math.sqrt(Math.min(1, Math.max(0, (level - HEART_FROM) / (HEART_FULL - HEART_FROM))));
}

function visitOver(events: readonly PlayEvent[]): Visit | null {
  let visit: Visit | null = null;
  for (const e of events) {
    if (e.type !== "landed" && e.type !== "timedOut") continue;
    for (const m of e.match) if (m.type === "visitEnded") visit = m.visit;
  }
  return visit;
}

function callOf(visit: Visit, match: readonly CareerEvent[]): Callout {
  const you = visit.player === PLAYER;
  if (visit.checkout) {
    const what = match.some((e) => e.type === "matchWon")
      ? " AND THE MATCH"
      : match.some((e) => e.type === "setWon")
        ? " AND THE SET"
        : "";
    return { text: `GAME SHOT${what}`, tone: "checkout", you };
  }
  if (visit.bust !== null) return { text: "BUST", tone: "bust", you };
  if (visit.scored === 0) return { text: "NO SCORE", tone: "treble", you };
  const tone = visit.scored >= 180 ? "maximum" : "treble";
  return { text: calledTotal(visit.scored), tone, you };
}

/** An empty back room doesn't cheer, and a hall claps for less than a 180. */
function crowdOf(
  reaction: CrowdReaction | null,
  visit: Visit | null,
  crowd: number,
): CrowdReaction | null {
  const full = 0.35 + 0.65 * crowd;
  if (reaction !== null) return { ...reaction, size: reaction.size * full };
  if (visit === null || visit.scored < 100) return null;
  const size = (visit.scored >= 140 ? 0.5 : 0.3) * (visit.player === PLAYER ? 1 : 0.7) * full;
  return { kind: "applause", size };
}
