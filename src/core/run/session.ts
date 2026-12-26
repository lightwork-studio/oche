import {
  allMarks,
  type BoardMarks,
  boardMarks,
  bossRuleStatus,
  NO_MARKS,
} from "../content/boss-rules";
import { GAME_CONTENT } from "../content/game";
import { spinningBoard } from "../content/hazards";
import { assertLadder, assertLadderContent, drawHazards, type Ladder } from "../content/ladder";
import { oneNail } from "../content/one-nail";
import { quirkStatus, shutDoubles, shutNumbers } from "../content/quirks";
import type { ContentRegistry } from "../content/registry";
import { twistShut, twistStatus } from "../content/rule-twists";
import type { ContentDef } from "../content/schema";
import { assertShopTable, SHOP, type ShopTable } from "../content/shop";
import { heavySwell } from "../content/venue-hazards";
import { createPipeline, type EffectPipeline, NO_EFFECTS } from "../effects/pipeline";
import { currentLeg } from "../match/match";
import { calmConditions } from "../play/conditions";
import {
  baseConditions,
  conditionsOf,
  DEFAULT_PLAY_TIMING,
  followsAim,
  hazardLevel,
  type PlayConfig,
  type PlayEvent,
  type PlayInput,
  type PlaySnapshot,
  type PlayState,
  type PlayStep,
  restorePlay,
  snapshotPlay,
  startPlay,
  stepPlay,
} from "../play/play";
import { createRngStream, type RngStream } from "../rng";
import { type DealtOpponent, facing, type OpponentCard, pickedCard, type Risk } from "./choice";
import { type LegNumbers, legNumbers, quirkIdsOf } from "./deal";
import {
  awaitsChoice,
  chooseOpponent,
  finishLeg,
  ladderOf,
  legConfig,
  legEffects,
  legOnlyIds,
  legSeed,
  type NewRun,
  opponentOf,
  PLAYER,
  type QuirkInfo,
  type RunState,
  startRun,
  type TwistInfo,
  twistInfo,
  withoutHazards,
} from "./run";
import {
  assertShopContent,
  closeShop,
  openShop,
  ownedEffects,
  type ShopAction,
  type ShopResult,
  shopAct,
} from "./shop";
import { gearEffects } from "./style";
import { type LegRecord, type LegWallet, recordLeg } from "./tally";
import { attemptAt } from "./terms";

/**
 * A run being played: the run's state, plus the leg at the oche with its config and its stream.
 *
 * The session steps the leg like `stepPlay`, and when the leg ends it records it in the run at
 * once (`finishLeg`). The finished leg stays at the oche, with its result, until the player moves
 * on to the next leg (`nextLeg`), or, once the run is over, to the summary.
 *
 * **The shop.** When a won leg leaves the run in play, the session opens the shop at once
 * (`shop.ts`), before the next leg. The player buys, sells and rerolls through `shop`, and
 * `leaveShop` or
 * `nextLeg` closes it. Each leg is played with the run's own effects (`pipeline`), those of the
 * style the run started with (`gearEffects`), an effect for each upgrade the run owns when the leg
 * starts, and their set bonuses (`ownedEffects`). The style is in the run and not in the options,
 * because a saved run says its own.
 *
 * **Opponent choice.** A leg with a rival waits for the player to pick one of its two opponent
 * cards (`choose`), once the shop has closed, before `nextLeg` can start it (`choice.ts`). The leg
 * is then played against the picked card's opponent, with its twist among the leg's effects and
 * its rules. So between two legs the order is: the shop, then the choice, then the next leg.
 *
 * **A spare leg.** A leg lost with a spare leg left leaves the run on that leg (`finishLeg`). There is no
 * shop and no choice then: `nextLeg` starts the leg again, against the same opponent.
 *
 * **A daily run** (`daily.ts`) is marked with the first dart the player throws with the sway eased.
 *
 * **Saving.** `save()` gives the run as plain data, any time: the run's state, plus the leg in play
 * as a `PlaySnapshot` and its stream's position. `resumeRunSession` picks it up again, so the next
 * steps are exactly the ones the session would have taken. A finished leg isn't saved: the run
 * already has its result, and a resumed run goes straight on to the next leg.
 */
export interface RunSession {
  readonly ladder: Ladder;
  /** The content the run's hazards, twists and upgrades come from. */
  readonly content: ContentRegistry;
  readonly run: RunState;
  /** The ladder index of the leg at the oche: the leg in play, or the leg just finished. */
  readonly leg: number;
  /** The config of the leg at the oche. */
  readonly config: PlayConfig;
  /** The leg at the oche: in play, or finished with its result. */
  readonly state: PlayState;
  /**
   * Moves the leg on by one step. `checkpoint` is true when the step changed what a save holds in
   * a way worth keeping: a dart landed, a visit timed out or was cleared, or the leg ended. Doesn't
   * step a leg that is only on show (a run resumed after its end).
   */
  step(input: PlayInput, dtMs: number): PlayStep & { readonly checkpoint: boolean };
  /**
   * The twist of the leg at the oche, or null when it has none. Its detail line has the time the
   * player has for a visit now, with their upgrades and the hazards counted in.
   */
  readonly twist: TwistInfo | null;
  /** Where that twist stands in the visit on show, in a short line, or null (`twistStatus`). */
  readonly twistNow: string | null;
  /** Who the leg at the oche is against, as they were dealt. It stays with the finished leg. */
  readonly foe: DealtOpponent;
  /** The habit or house rule of the opponent at the oche, or null for one who has none. */
  readonly quirk: QuirkInfo | null;
  /** What that habit or rule is doing now, in short lines (`quirkStatus`). */
  readonly quirkNow: readonly string[];
  /** The numbers it or the twist has shut for whoever's visit is on show: they score nothing. */
  readonly shut: readonly number[];
  /** What it marks on the board for them besides (`boardMarks`). */
  readonly marks: BoardMarks;
  /** The numbers whose double doesn't finish the leg for whoever's visit is on show (`shutDoubles`). */
  readonly shutDoubles: readonly number[];
  /** The twist of an opponent card, with the time for a visit it would leave the player. */
  twistOf(card: OpponentCard): TwistInfo;
  /**
   * The opponent card picked for the leg at the oche, or null for a leg without one. It stays with
   * the finished leg, so its result can name the card's reward.
   */
  readonly card: OpponentCard | null;
  /**
   * Whether no leg is in play: the leg at the oche is finished, or only on show (a run resumed
   * between legs before its next opponent was picked, or after it was over).
   */
  readonly between: boolean;
  /**
   * After a won leg, closes the shop and starts the next leg, or after one lost with a spare leg left
   * starts that leg again, with the player's upgrades and the
   * player's clicks held off for `guardMs` so the click that asked for it doesn't also throw.
   * Throws unless the run is still being played and is between legs (the leg at the oche is
   * finished, or the run was resumed between legs or in the shop), and the next leg's opponent,
   * if it offers a choice, is picked.
   */
  nextLeg(guardMs?: number): void;
  /** Buys, sells or rerolls in the open shop (see `shopAct`), and says whether it did. */
  shop(action: ShopAction): ShopResult;
  /**
   * Closes the open shop without starting the next leg, for a leg whose opponent is still to be
   * picked. Throws if the shop isn't open.
   */
  leaveShop(): void;
  /**
   * Picks one of the next leg's opponent cards (`RunState.choice`). Throws if a leg is in play, the
   * run is over, the shop is still open, the leg offers no choice, or a card is already picked.
   */
  choose(risk: Risk): void;
  /**
   * The record of the leg in play so far, of its finished visits (`recordLeg`), or null between legs.
   * The run has the finished legs' (`RunState.results`).
   */
  record(): LegRecord | null;
  /**
   * Gives the run its own number (`RunState.number`) in place of a stand-in (`RunState.provisional`)
   * or of one that another run has, once the profile could be read.
   */
  renumber(number: number): void;
  /** Holds off the player's clicks for `ms`, as after a rematch. */
  guard(ms: number): void;
  /** The run as plain data, to save. */
  save(): RunSave;
}

/** A run as saved. */
export interface RunSave {
  readonly run: RunState;
  /** The leg in play, or null when there is none (between legs, or once the run is over). */
  readonly leg: {
    /** Numbers the leg's stream has drawn. */
    readonly draws: number;
    /**
     * The numbers the leg's hazards, twist and quirk started with, by effect ID. The leg goes on with
     * them, whatever numbers the content gives them by now.
     */
    readonly numbers: LegNumbers;
    readonly play: PlaySnapshot;
  } | null;
}

export interface RunSessionOptions {
  readonly ladder: Ladder;
  /** The run's own effects, active in every leg. None when left out. */
  readonly pipeline?: EffectPipeline;
  /**
   * The content the ladder's hazards, the cards' twists and the shop's upgrades come from. The
   * game's (`GAME_CONTENT`) when left out.
   */
  readonly content?: ContentRegistry;
  /** The shop's numbers. The game's (`SHOP`) when left out. */
  readonly shop?: ShopTable;
}

/**
 * Starts a new run with `seed`, on its first leg. `start` is what it takes from the player's profile:
 * its number, and the upgrades its shops may offer, every one of them when left out.
 */
export function startRunSession(
  seed: string,
  options: RunSessionOptions,
  start: NewRun = {},
): RunSession {
  assertLadder(options.ladder);
  assertLadderContent(options.ladder, options.content ?? GAME_CONTENT);
  assertShopTable(options.shop ?? SHOP, options.content ?? GAME_CONTENT);
  const run = startRun(seed, options.ladder, options.pipeline, options.content, start);
  return createSession(run, null, options);
}

/**
 * Picks a saved run up where it was saved: in the leg in play, in the shop, or between legs. Throws
 * if the save doesn't fit the ladder or the content (`assertShopContent`), if the run or its leg
 * keeps state for an effect it doesn't have or state an effect can't hold, or if its leg can't be
 * restored (see `restorePlay`).
 */
export function resumeRunSession(save: RunSave, options: RunSessionOptions): RunSession {
  assertLadder(options.ladder);
  const content = options.content ?? GAME_CONTENT;
  const table = options.shop ?? SHOP;
  assertLadderContent(options.ladder, content);
  assertShopTable(table, content);
  assertShopContent(save.run, content, table);
  if (save.run.ladder !== options.ladder.id) {
    throw new RangeError(`the run is on the ladder ${save.run.ladder}, not ${options.ladder.id}`);
  }
  if (save.leg !== null && save.run.status !== "playing") {
    throw new RangeError("a run that is over has no leg in play");
  }
  if (save.leg !== null && save.run.shop !== null) {
    throw new RangeError("a run in the shop has no leg in play");
  }
  if (save.leg !== null && awaitsChoice(save.run)) {
    throw new RangeError("a leg can't be in play before its opponent is picked");
  }
  assertRunSlots(save.run, options.pipeline ?? NO_EFFECTS, content);
  // A version 1 save between legs has no hazards for the next leg: it draws them now. A save from
  // before the choice (version 4 and earlier) has no cards for the leg it was at, in play, in the
  // shop or between legs, and draws none: the run was already on its way to one opponent
  // (`v10ToV11`), and goes on there with no twist. The legs after it draw their cards as they come.
  const run =
    save.leg === null && save.run.status === "playing" && save.run.hazards.length === 0
      ? { ...save.run, hazards: drawHazards(options.ladder, save.run.seed, save.run.leg) }
      : save.run;
  return createSession(run, save.leg, options);
}

/**
 * Throws a `RangeError` when the run keeps a state slot that is neither one of its own effects'
 * (`pipeline`) nor one of the upgrades' it owns (a further copy's as `<id>#2`), or a slot holds a
 * state its effect can't hold. A sold upgrade's slot leaves with it (`withoutUpgrade`), and an
 * upgrade bought in the shop gets its slot when the next leg starts, so the run keeps a slot for
 * no upgrade it doesn't own, but may lack one for an upgrade it has just bought.
 */
function assertRunSlots(run: RunState, pipeline: EffectPipeline, content: ContentRegistry): void {
  const own = createPipeline([...pipeline.effects, ...ownedEffects(run, content)]);
  const ids = new Set(slotIds(own));
  for (const id of Object.keys(run.effects)) {
    if (!ids.has(id)) {
      throw new RangeError(`the run keeps state for ${id}, which is none of its effects`);
    }
  }
  own.initialStates(run.effects);
}

/** The effects of `pipeline` that have a state slot: all but the slotless. */
function slotIds(pipeline: EffectPipeline): string[] {
  return pipeline.effects.filter((e) => e.slotless !== true).map((e) => e.id);
}

/** What the player holds in the leg that `state` plays, and its base pay. */
function walletAt({ economy, basePay }: PlayState): LegWallet {
  return { gold: economy.gold, score: economy.score, basePay: basePay.gold };
}

interface Oche {
  readonly index: number;
  readonly config: PlayConfig;
  readonly twist: TwistInfo | null;
  readonly foe: DealtOpponent;
  readonly quirk: QuirkInfo | null;
  /** The effects that quirk is, by their IDs (`quirkEffects`). */
  readonly quirkIds: readonly string[];
  readonly card: OpponentCard | null;
  readonly numbers: LegNumbers;
  readonly rng: RngStream;
  state: PlayState;
  /**
   * False for a leg only on show: set up for a run that was over when it was resumed, or for the
   * next leg of a run resumed in the shop or before its opponent was picked, which starts afresh
   * once the shop has closed and the opponent is picked.
   */
  readonly live: boolean;
}

function createSession(
  start: RunState,
  saved: RunSave["leg"],
  options: RunSessionOptions,
): RunSession {
  const { ladder } = options;
  const pipeline = options.pipeline ?? NO_EFFECTS;
  const content = options.content ?? GAME_CONTENT;
  const table = options.shop ?? SHOP;
  let run = start;
  /** The run's own effects, its style's and those of the upgrades it owns now: every leg's, but hazards. */
  const ownOf = (): EffectPipeline => {
    const more = [...gearEffects(run.gear), ...ownedEffects(run, content)];
    return more.length === 0 ? pipeline : createPipeline([...pipeline.effects, ...more]);
  };
  /**
   * How the run's leg in play, `index`, plays, against whom and with which twist: with the run's own
   * effects, the leg's hazards, the picked card's twist and the opponent's quirk, with these numbers.
   * Until a card is picked, the leg on show is against the safer one's opponent.
   */
  const setupOf = (
    index: number,
    numbers: LegNumbers,
  ): Pick<Oche, "config" | "twist" | "foe" | "quirk" | "quirkIds" | "card"> => {
    const { pipeline, hazards, twist, quirk } = legEffects(run, ladder, ownOf(), content, numbers);
    const foe = facing(run) ?? run.choice?.safer;
    if (foe === undefined) throw new Error(`leg ${index + 1} has no opponent`);
    const states = withoutHazards(run.effects, legOnlyIds(run));
    const config = legConfig(index, { opponent: opponentOf(foe), states }, pipeline, hazards);
    const card = pickedCard(run.choice);
    return { config, twist, foe, quirk, quirkIds: quirkIdsOf(run), card };
  };

  const begin = (index: number, live: boolean): Oche => {
    const numbers = legNumbers(run, ladderOf(run, ladder), content);
    const setup = setupOf(index, numbers);
    const rng = createRngStream(legSeed(run, index, attemptAt(run, index)));
    const effects = withoutHazards(run.effects, legOnlyIds(run));
    const state = startPlay(setup.config, rng, [], effects, run);
    return { index, ...setup, numbers, rng, state, live };
  };

  let oche: Oche;
  if (saved !== null) {
    const { numbers } = saved;
    const setup = setupOf(run.leg, numbers);
    const { config, card } = setup;
    // `restorePlay` replays the match with the snapshot's starter, so it must be the leg's own.
    if (saved.play.firstStarter !== (config.match.firstStarter ?? 0)) {
      throw new RangeError(
        `leg ${run.leg + 1} is started by player ${config.match.firstStarter ?? 0}, not the saved ${saved.play.firstStarter}`,
      );
    }
    // Only a spinning board turns the board, and the darts with it. One that hangs on a nail only turns
    // the darts.
    const turns = config.hazards?.some(
      ({ id }) => content.get(id).effect.type === spinningBoard.type,
    );
    const tips = config.hazards?.some(({ id }) => content.get(id).effect.type === oneNail.type);
    if (
      turns !== true &&
      (saved.play.spinDeg !== 0 || (tips !== true && saved.play.darts.some((d) => d.turnDeg !== 0)))
    ) {
      throw new RangeError(`leg ${run.leg + 1} has no spinning board, but its board has turned`);
    }
    // And only a swell swings it, once it has built up: the darts on show were all thrown under the
    // states in force. That a dart has no shift is never wrong: the board may have hung straight.
    if (saved.play.darts.some((d) => d.shift !== undefined)) {
      const swell = config.hazards?.find(
        ({ id }) => content.get(id).effect.type === heavySwell.type,
      );
      if (swell === undefined) {
        throw new RangeError(`leg ${run.leg + 1} has no swell, but its board has swung`);
      }
      if (hazardLevel(saved.play.inForce[swell.id]) === 0) {
        throw new RangeError(`leg ${run.leg + 1}'s swell hasn't built up, but its board has swung`);
      }
    }
    // The leg was played with the picked card's twist, or with none when it had no card (a leg a
    // version 4 save had in play, or one without a rival). The two cards never have the
    // same twist (`drawChoice`), so the twist slots tell which card, and so which opponent and
    // rules, the saved darts were thrown under.
    const want = card === null ? [] : [card.twist.id];
    for (const slots of [saved.play.effects, saved.play.inForce]) {
      const twists = Object.keys(slots).filter(
        (id) => content.has(id) && content.get(id).kind === "twist",
      );
      if (twists.sort().join() !== want.join()) {
        throw new RangeError(
          `leg ${run.leg + 1} was played with the twist ${twists.join(", ") || "none"}, but its card has ${want[0] ?? "none"}`,
        );
      }
    }
    // Every effect of the leg gets its state slot when the leg starts and keeps it to the leg's
    // end, so the slots name exactly the leg's effects: the run's own, one for each upgrade it owns
    // (a further copy as `<id>#2`), the hazards, the twist and the quirk. Another slot, or an effect without
    // one, means the darts weren't thrown with the upgrades the run has. The set bonuses have no
    // slot: they follow from the upgrades, so a leg goes on with those the game gives now.
    const ids = slotIds(config.effects ?? NO_EFFECTS);
    for (const [name, slots] of [
      ["states", saved.play.effects],
      ["states in force", saved.play.inForce],
    ] as const) {
      const extra = Object.keys(slots).find((id) => !ids.includes(id));
      if (extra !== undefined) {
        throw new RangeError(
          `leg ${run.leg + 1}'s ${name} hold ${extra}, which it isn't played with`,
        );
      }
      const missing = ids.find((id) => !Object.hasOwn(slots, id));
      if (missing !== undefined) {
        throw new RangeError(`leg ${run.leg + 1}: ${missing} has no state in the leg's ${name}`);
      }
    }
    oche = {
      index: run.leg,
      ...setup,
      numbers,
      rng: createRngStream(legSeed(run, run.leg, attemptAt(run, run.leg)), saved.draws),
      state: restorePlay(config, saved.play),
      live: true,
    };
    if (oche.state.phase === "leg-over") {
      throw new RangeError("a saved leg in play can't be over");
    }
  } else {
    oche = begin(run.leg, run.status === "playing" && run.shop === null && !awaitsChoice(run));
  }

  /** The quirk's content with the numbers this leg is played with, which can be others than it says. */
  const asPlayed = (id: string): ContentDef => {
    const def = content.get(id);
    const numbers = oche.numbers[id] ?? def.effect.numbers;
    return { ...def, effect: { ...def.effect, numbers } };
  };

  return {
    ladder,
    content,
    get run() {
      return run;
    },
    get leg() {
      return oche.index;
    },
    get config() {
      return oche.config;
    },
    get state() {
      return oche.state;
    },
    get twist() {
      if (oche.twist === null) return null;
      const { id } = oche.twist;
      const { visitTimeMs } = conditionsOf(oche.state, oche.config);
      return twistInfo({ id, numbers: oche.numbers[id] ?? {} }, content, visitTimeMs);
    },
    get foe() {
      return oche.foe;
    },
    get quirk() {
      return oche.quirk;
    },
    get quirkNow() {
      const { config, state, quirkIds } = oche;
      // The dart that wins the leg ends what the effects were doing.
      if (state.match.winner !== null) return [];
      const { inForce, effects } = state;
      const { visitTimeMs, headStart } = conditionsOf(state, config);
      return quirkIds.flatMap((id) => {
        const def = asPlayed(id);
        const slots = [inForce[id] ?? null, effects[id] ?? null] as const;
        return (
          bossRuleStatus(def, ...slots, quirkIds.length > 1) ??
          quirkStatus(def, ...slots, {
            follows: followsAim(state, config),
            lostMs: visitTimeWithout(id, state, config) - visitTimeMs,
            headStart,
          })
        );
      });
    },
    get twistNow() {
      const { twist, state, numbers } = oche;
      if (twist === null || state.phase === "leg-over") return null;
      const { id } = twist;
      return twistStatus(content.get(id).effect.type, {
        inForce: state.inForce[id] ?? null,
        state: state.effects[id] ?? null,
        numbers: numbers[id] ?? {},
        yours: state.turn === PLAYER,
        remaining: currentLeg(state.match).scores[state.turn] ?? 0,
      });
    },
    get shut() {
      const { twist, state, numbers, quirkIds } = oche;
      if (state.phase === "leg-over") return [];
      const { inForce, turn } = state;
      const yours = turn === PLAYER;
      const byQuirk = quirkIds.flatMap((id) =>
        shutNumbers(asPlayed(id), inForce[id] ?? null, yours),
      );
      if (twist === null) return byQuirk;
      const { id } = twist;
      const byTwist = twistShut(content.get(id).effect.type, {
        inForce: inForce[id] ?? null,
        numbers: numbers[id] ?? {},
        yours,
      });
      return byTwist.length === 0 ? byQuirk : [...new Set([...byQuirk, ...byTwist])];
    },
    get marks() {
      const { effects, turn, phase } = oche.state;
      if (phase === "leg-over") return NO_MARKS;
      return allMarks(
        oche.quirkIds.map((id) => boardMarks(asPlayed(id), effects[id] ?? null, turn === PLAYER)),
      );
    },
    get shutDoubles() {
      const id = oche.quirk?.id;
      if (id === undefined || oche.state.phase === "leg-over") return [];
      return shutDoubles(content.get(id), oche.numbers[id], oche.state.turn === PLAYER);
    },
    twistOf({ twist }) {
      // The clock as the leg would start with it: the hazards haven't built up yet.
      const effect = content.createEffect(twist.id, twist.id, twist.numbers);
      const effects = createPipeline([...ownOf().effects, effect]);
      const { visitTimeMs } = effects.conditions(
        calmConditions(DEFAULT_PLAY_TIMING.visitTimeMs, run.gear.darts),
        effects.initialStates(),
      );
      return twistInfo(twist, content, visitTimeMs);
    },
    get card() {
      return oche.card;
    },
    get between() {
      return !oche.live || oche.state.phase === "leg-over";
    },
    step(input, dtMs) {
      if (!oche.live || run.shop !== null) {
        return { state: oche.state, events: [], checkpoint: false };
      }
      const step = stepPlay(oche.state, oche.config, { ...input, rematch: false }, dtMs, oche.rng);
      oche.state = step.state;
      const threw = step.events.some((e) => e.type === "released" && e.player === PLAYER);
      if (threw && (input.swayLeft ?? 1) < 1 && run.daily?.eased === false) {
        run = { ...run, daily: { ...run.daily, eased: true } };
      }
      if (step.events.some((e) => e.type === "legOver")) {
        const { match, effects } = step.state;
        // The shop is shut during a leg, so the upgrades are the ones the leg was played with.
        run = finishLeg(run, match, effects, ladder, ownOf(), walletAt(step.state), content);
        const won = run.leg > oche.index;
        if (run.status === "playing" && won) run = openShop(run, content, table);
      }
      return { ...step, checkpoint: step.events.some(isCheckpoint) };
    },
    nextLeg(guardMs = 0) {
      const finished = oche.state.phase === "leg-over";
      const waiting = !oche.live && oche.index === run.leg;
      if (run.status !== "playing" || !(finished || waiting)) {
        throw new Error("there is no next leg to start");
      }
      if (awaitsChoice(run)) throw new Error("the next leg's opponent isn't picked yet");
      run = closeShop(run);
      oche = begin(run.leg, true);
      oche.state = { ...oche.state, guardMs };
    },
    shop(action) {
      const result = shopAct(run, action, content, table);
      if (result.ok) run = result.run;
      return result;
    },
    leaveShop() {
      if (run.shop === null) throw new Error("the shop isn't open");
      run = closeShop(run);
    },
    choose(risk) {
      if (oche.live && oche.index === run.leg && oche.state.phase !== "leg-over") {
        throw new Error("the leg in play already has its opponent");
      }
      run = chooseOpponent(run, risk);
    },
    record() {
      if (!oche.live || oche.state.phase === "leg-over" || run.status !== "playing") return null;
      return recordLeg(run, oche.state.match, PLAYER, ladder, walletAt(oche.state));
    },
    renumber(number) {
      run = { ...run, number, provisional: false };
    },
    guard(ms) {
      oche.state = { ...oche.state, guardMs: Math.max(oche.state.guardMs, ms) };
    },
    save() {
      const inPlay =
        oche.live &&
        run.status === "playing" &&
        oche.index === run.leg &&
        oche.state.phase !== "leg-over";
      return {
        run,
        leg: inPlay
          ? { draws: oche.rng.draws, numbers: oche.numbers, play: snapshotPlay(oche.state) }
          : null,
      };
    },
  };
}

function isCheckpoint(event: PlayEvent): boolean {
  return (
    event.type === "landed" ||
    event.type === "timedOut" ||
    event.type === "cleared" ||
    event.type === "legOver"
  );
}

/** The time the player would have for a visit if the effect `id` were as at the start of a leg. */
function visitTimeWithout(id: string, { inForce }: PlayState, config: PlayConfig): number {
  const effects = config.effects ?? NO_EFFECTS;
  const states = { ...inForce, [id]: effects.initialStates()[id] ?? null };
  return effects.conditions(baseConditions(config), states).visitTimeMs;
}
