# Oche: plan

Oche (working title) is a first-person darts roguelike for desktop. You play 501 legs against a
ladder of opponents on a travelling late-night bar league. Between legs you spend the gold your
darts earned on upgrades, while hazards and rule twists pile up against you.

Oche is a darts roguelike. It shares mechanics with other games in the genre, but everything
players see is our own: name, setting, cast, art, UI, and the names and copy of all content. There
are no parodies of real darts players.

## Decisions

|          | Decision                                                                                                                                  | Date       |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Platform | Desktop first (Windows, then Steam Deck and Linux). The browser build runs the automated tests, and playtests use `pnpm play` locally.    | 2026-12-21 |
| Tech     | TypeScript and Three.js                                                                                                                   | 2026-12-21 |
| Setting  | A travelling late-night bar league with an original cast. Bar owners, mascots and regulars are the bosses, and every venue has a gimmick. | 2026-12-21 |
| Scope    | Genre mechanics only. No extra signature twist.                                                                                           | 2026-12-21 |
| Repo     | Source available, all rights reserved                                                                                                     | 2026-12-22 |

## The game

### Core loop

1. **Throw.** The aim reticle sways. You move the mouse to aim and click to release, timing the
   throw as the reticle drifts over the target. **Breathe** (hold a key) damps the sway for a
   short, limited window. A visit timer adds pressure.
2. **Play 501.** Three darts make a visit. You must finish on a double or the bull, and a bust
   resets the visit. A run is 12–15 single legs across 4 venues, each venue ending with a boss.
   Losing a leg ends the run, unless the night it is played on has a spare leg left.
3. **Earn.** Each hit pays gold by ring (singles pay little, trebles and the bull pay the most).
   Bonuses for 180s and checkouts are scaled by the crowd meter.
4. **Shop.** It shows a few random offers by rarity, plus a few staples that never sell out.
   You can reroll and sell, and you have a fixed number of upgrade slots.
5. **Choose the next opponent.** From the second venue on, you pick from two cards: a riskier
   rival who pays more, or a gentler one.
6. **Survive.** Hazards stack up over a run, capped per venue. Some legs carry a rule twist.

### Throw controls

- **Classic:** aim with the mouse and click to release.
- **Flick:** a setting. Hold the button, push the mouse up and let go. A slow push drops, a crooked
  one goes wide, and a clean one goes where the reticle is.
- **Gamepad:** aim with the left stick and throw with the right trigger, or flick the right stick up.

How the three work is under [Controls](#architecture).

### Content for v1 (our own)

The categories below are the genre's. The names and effects are ours and only show the flavour.
Final lists will be kept as data in `src/core/content/`.

- **Upgrades (40, and 2 staples), in common, uncommon, rare and legendary tiers.** They work on the
  player's side only: the opponent throws at the house's board. Most commons and uncommons have three levels, and each
  belongs to one or two of five set traits that give bonuses at two and four upgrades.
  - Ring and board: _Fat Wire_ (treble ring wider), _Wide Lane_ (double ring wider), _Bullseye
    Lens_ (bull bigger).
  - Hand and sway: _Chalked Fingers_ (less sway), _Deep Lungs_ (a longer breathe each visit),
    _Ice in the Veins_ (much less sway when one dart can win).
  - Dart count and value: _Spare Flight_ (a fourth dart once per leg), _Cannonballs_ (the bulls
    score ×1.3), _Top Shelf Only_ (with more than 170 left, trebles score ×1.4 and singles less).
  - Economy: _Tab Runner_ (gold for a scoring streak), _Golden Arrows_ (double gold for every dart),
    _Tip Jar_ (interest on gold you hold).
  - Sets: the Treble Club, the Double Act, the Bull Pen, the Cool Heads and the Kitty.
  - Rule benders: _Lucky Bounce_ (a bust doesn't count, once a leg or more), _Wild Double_ (with 10 or less
    left, any bed can finish).
- **Hazards (12):** _Power Cut_ (the lights flicker), _Sticky Floor_ (the reticle lags),
  _Merry-Go-Round_ (the board turns), _Worn-Down Bull_ (the bull shrinks), _Wrong Numbers_ (the
  numbers swap places) and _Last Call_ (the timer is shorter) can turn up in several venues. The
  other six are at home in one: _Jukebox_ (the sway keeps time with the record) and _Smoke Break_
  (smoke drifts over the board) in the Back Room, _Heavy Swell_ (the board swings with the waves) at
  the Harbour Bar, _Black Ice_ (the trebles and doubles ice over) and _Thin Air_ (the breath runs
  short) at the Ski Lodge, and _Spotlight_ (the board is dark outside one pool of light) at the
  League Final.
- **Rule twists (10):** _Happy Hour_ (double gold for your first visits), _Side Bet_ (one segment
  pays extra), _Short Leg_ (301), _Long Night_ (701), _Closing Time_ (nine seconds a visit), _Head
  Start_ (the rival starts 40 ahead, and the win pays more), _Winner Stays On_ (a visit of 100 or
  more throws again, the rival's too), _Quiet Night_ (no hazards, narrower trebles and
  doubles), _Any Way Home_ (any bed can finish), _Rowdy House_ (the louder the crowd, the more darts pay
  and the hand sways).
- **Starting styles (4):** the set of darts a run is started with. _House Darts_ (plain, open from the
  start), _The Old Pair_ (two darts a visit, a steady hand and rings twice as wide), _The Handful_ (four
  darts a visit, a shakier hand and narrower rings) and _The All-Weathers_ (hazards hardly
  touch you, every ring is a little wider, and one upgrade fewer fits in the case).
- **Venues (4 for v1):** the Back Room, the Harbour Bar (the board sways with the waves), the Ski
  Lodge (the board ices over), and the League Final hall. Each has one or two signature hazards.
- **Opponents (about 20, plus 4 bosses):** each has banter lines and a portrait, and plays at the
  scoring and finishing of the leg they turn up on. Some have a habit: _Same Old Double_ (holds out
  for one double, and is put off when you hit that number, but not twice running), _Shuts Up Shop_ (a number you hit twice
  scores nothing in your next visit), _Unlucky Number_ (goes to pieces when you hit it) and _Copycat_
  (every other visit, when playing for score, throws at whatever number your last dart hit; a visit
  that goes for a finish throughout copies nothing and doesn't count as one).
- **Bosses' house rules (4):** _Last Orders_ (trebles move your visit's clock, the landlady's down and
  yours up), _Closed for Inspection_ (a quarter of the board is shut, and moves on every round),
  _Second Helpings_ (two darts in one number feed the lodge keeper, who then throws far better) and
  _Any Other Business_ (the chair brings back all three, one after another).

### Scoring

**Points** add up at the oche: those of each dart, times a streak, times the crowd, plus effect bonuses.
At the end of the run they are multiplied once, for the night it was played on and for playing without the
hints, and that is the **run score**. The game calls the two numbers by these names everywhere.
How somebody throws makes no difference, since no way of throwing is known to be stronger. The
[daily run](#the-daily-run) keeps a local best score. A global leaderboard may come later (see the
roadmap).

### The daily run

One run a day that is the same for everybody (`src/core/run/daily.ts`).

- **The day** is the one on the button, or in the question before the run: the date on the player's own clock
  as they were drawn. The run keeps it. A run played past midnight, or through a change of the clock or the
  time zone, stays that day's.
- **The same for everybody.** The day gives the seed and one of the starting styles. The night is always
  Thursday, which plays the ladder as it is written, with the hints on, and every upgrade can turn up.
  Nothing from the player's profile makes it easier or harder. It doesn't change the style, the night
  and the hints that the player's next run is offered with.
- **The score** is the legs won, then the run score. A run that was won beats every one that wasn't. Of
  two that are even, one without the sway assist is better. All accessibility options work, and only
  that one is marked on the score, since only it makes the throw easier.
- **Any number of tries.** The day's best counts, and the tries are counted as they begin. Legs count as
  they end, so a run the player leaves keeps the score it got to.
- **An update in between.** The run keeps the content version it was started with (`contentVersion`, made
  from the rules and numbers and no texts). A score of another version is shown and never compared. The
  legs after the update are played with its new numbers, though. So a score under the old version may be
  partly the new one's, and takes the place of a lower one that was played under the old version alone.
  The game doesn't say so.
- **Everything else counts** as in any run: stats, unlocks and achievements. Their conditions are about what
  the player does at the board, so the fixed set-up earns nothing by itself.
- **Only on this PC.** Nothing is sent anywhere, and the clock is taken at its word.

What the player sees of it (`src/ui/daily-model.ts` has the words, `daily-panel.ts` draws them):

- **On the title** it is one quiet button under New run, with the date, the legs of the day's best and the leg
  an unfinished try is on. With another run saved, a line under it says that this run waits. The title asks the
  clock with every frame, so it shows the new day at midnight, and the press plays the day that was on the
  button. The lesson has to be left first. It starts at once, so it ignores a press just after the title came
  up from a run or another screen, which was the second of a double click. So does "Try again" on the summary.
- **It asks only about an unfinished daily run,** since a new one takes its place: go on with it, or start the
  day's. A question left open past midnight still starts the day it names.
- **One that no longer counts** says so in one line in the question, the pause menu and the summary: either it
  now only counts for the day's best (two PCs' saves were joined), or for nothing (a reset came after it).
- **At the oche** the plate with the leg says Daily run where it names the night, and the pause menu names the
  day. Hints and the lesson's tips are the same as in any run.
- **At its end** the summary has the best of the day and the tries under the run score, and its button tries
  again, or plays the new day's. The seed isn't offered there or in the pause menu, since typed in it starts
  an ordinary run.
- **In the record book** a page has the last days played, each with its best and its tries. A score of another
  version is marked as such.
- **The sway assist** is said in two words after a score, wherever the score is.

## Tech

- **App:** Vite and TypeScript (strict). Three.js renders the scene: the board, darts, the
  first-person hand, the venue and the effects. A plain HTML/CSS overlay holds the HUD, shop and
  menus (Preact if it grows). Plain Web Audio
  plays the sound, which our own code makes (see [Sound](#sound)).
- **Desktop shell:** Electron with `steamworks.js` for Steam (achievements and cloud saves, see
  [steam.md](steam.md); no overlay so far). This is the best-trodden path for TypeScript games on
  Steam. Packaging uses electron-builder.
- **Tests:** Vitest for the core, Playwright for smoke tests of the web build, and a headless
  Monte Carlo simulator for balance.
- **Leaderboard (postponed):** a Cloudflare Worker with D1. Any infrastructure goes through our
  infrastructure code. The server validates daily runs by replaying the seed and inputs.
- **Ranked runs need a content version (M6.T1, M6.T2):** a run that crosses an update keeps the
  hazards, cards and leg numbers it was dealt before it, and takes the new ones after. The seed and
  the inputs alone can't replay such a run. So a ranked run needs a content version. The
  [daily run](#the-daily-run) keeps the one it was started with, and its score is never compared with
  those of another. A server couldn't replay one that crossed an update, and would have to refuse it.

### Architecture

```
src/
  core/        pure TS, no DOM, deterministic with a seeded RNG
    board/     geometry, polar hit-testing, ring and segment modifiers
    throw/     sway model, release to landing point, control schemes
    match/     501 state machine: visits, busts, double out, legs
    ai/        opponent aim and scatter, checkout-route solver
    run/       legs, venues, gold, shop, opponent choice, hazards
    meta/      the player's profile: lifetime stats, unlocks, achievements
    lesson/    the first lesson, played by the rules of all the others
    effects/   one hook pipeline for upgrades, hazards and rule twists
    content/   data: upgrades, hazards, twists, opponents, venues
    rng.ts
    save-file.ts  the envelope every save comes in: format, version, checksum
  sim/         headless bot player and balance CLI
  render/      Three.js scene, camera, VFX
  ui/          HUD, shop, menus, and the focus they share
  audio/       the sound: effects, music and crowd made in a worker, and the mixer
  platform/    input (mouse, flick, gamepad), the table of bindings, save files
electron/      desktop shell
  steam/       the Steam bridge: achievements and cloud saves
```

### Sound

Every sound is synthesized by the game itself, so there are no audio files and nothing to license.
`src/audio/` makes the effects, a tune per venue and the crowd in a worker before they are needed,
and the page only starts what is ready. A venue's tune is written out as phrases and arranged anew
each time it comes round, so it doesn't repeat note for note. The crowd's murmur is a loop, but its
laughs, glasses and creaks come at times of their own.

The mixer (`src/audio/engine.ts`) is plain Web Audio. We planned to use Howler.js, but it plays
files, and here there are none. It also has no channels to mix, no ducking and no way to start one
piece of music on the exact sample where the last one ends, and its graph can't be rendered offline
the way the tests measure ours. It would have been a dependency beside the mixer, not instead of
it.

To add a sound, give it a cue in `src/audio/cues.ts` and a recipe in `src/audio/effects.ts`, and
name it in [assets.md](assets.md). What the crowd does at a big moment is decided in one place,
`Cues.crowd` in `src/render/juice.ts`, for whatever draws the crowd as well as for the sound.

**Big moments.** `src/render/moments.ts` holds what the game shows at them: the camera's moves, the
drawn crowd's mood and what flies through the room. It only watches the game. A new big moment, such
as a beaten boss, gets a fanfare in `src/render/crowd/fanfare.ts` and starts it with
`Moments.celebrate`.

**Effect pipeline.** Upgrades, hazards and rule twists all implement one interface with explicit
priorities, so their interactions compose without special cases (`src/core/effects/`):

```ts
interface Effect<S extends EffectState> {
  id: string;
  priority: number; // lower runs first; ties run in ID order
  scope?: "player" | "everyone"; // whose darts the dart hooks apply to
  initialState: S; // plain JSON-safe data, carried and saved by the pipeline
  assertState?(state: EffectState, leg: LegSoFar): void; // refuses a slot the leg couldn't make
  scoreSteps?: number[]; // the scores left at which scoreHit changes, if it looks at them
  modifyBoard?(m: BoardModifiers, ctx): BoardModifiers; // ring widths, order, values, rotation
  modifySway?(p: ThrowParams, ctx): ThrowParams; // amplitude, frequency, breath budget, scatter
  modifyLanding?(p: Vec2, ctx): Vec2; // drift, pull, bounce, in front of the board (with the Rng)
  modifyConditions?(c: OcheConditions, ctx): OcheConditions; // visit time, spin, swell, smoke
  modifyMatch?(r: LegRules, ctx): LegRules; // the leg's start score and darts a visit, set once
  scoreHit?(s: ScoredHit, ctx): ScoredHit; // score, and may it finish, forgive a bust, add darts
  onDartLanded?(d: Dart, ctx): S; // the events return the effect's next state
  onVisitEnd?(v: Visit, ctx): S;
  onLegEnd?(r: LegResult, ctx): S;
  onRunStart?(ctx): S;
  onRunEnd?(ctx): S;
}
```

Hooks are pure: state in, state out, randomness only from the context's seeded `Rng`. An effect
that needs memory ("once per leg") keeps it in its state slot. Scores are rounded to whole numbers
after the scoring hooks, so a ×1.5 never leaves a leg nobody can finish, and the checkout solver
plans with the same scores. Rule bends reach the match as data on the throw action (`DartRules`),
so a match still replays from its actions. An effect that scores by what is left names the scores
where it changes (`scoreSteps`), and the checkout hint plans its route across them, dart by dart.
Content (`src/core/content/`) is data checked at load:
each entry names an effect factory and gives it its numbers.

The board follows the effects' states, mid-leg too, but only when the darts are pulled out, so
it never changes under the darts on show, and a finished leg keeps its board. Play resolves it
again then if the modifiers come out different, and the solver, the AI's tables and the
renderer's meshes are cached by the geometry's value, so an unchanged board costs nothing. The
conditions at the oche (`OcheConditions`) come from the same states and are read every step: how
long a visit may take, how fast the board turns and how far it swings, how far the reticle lags the
aim, how strongly the lights flicker, how thick the smoke, the dark and the ice are, and how much
wider the rival scatters. A save checks each effect's state slot with the effect's own
`assertState`.

**A board for each player.** Upgrades that change the board have the scope `player`, so play keeps
one resolved board per player (`PlayState.boards`) and `state.geometry` is the board of whoever
throws. Hazards have the scope `everyone` and change both. The thrower's board is what is hit-tested,
drawn, planned on by the checkout solver and aimed at by the AI. When the turn changes the rings
slide from one player's widths to the other's in about a third of a second, or change at once with
reduced motion (`src/render/board/changeover.ts`), and the HUD's turn panel says whose board is up.
The body, the numbers and the room fit the larger of the two, so nothing else moves.

**Upgrades, levels and sets.** The upgrades are data (`src/core/content/upgrades.ts`): an effect
factory, its numbers, a rarity, one or two set traits and, for a few, the numbers of the higher
levels. The shop sells the next level of an upgrade the player has like any other offer. It needs no
slot, each level costs half the first price more than the one before, and pawning pays half of
everything paid. The run keeps only the levels above the first (`RunState.levels`). The traits and
their bonuses are in `src/core/content/traits.ts`, and `src/core/run/sets.ts` works out which are in
force from the upgrades owned. A bonus is an effect in the same pipeline, in its place by priority,
but without a state slot, so no save holds it and changing one never breaks a leg in play. A bonus that
takes more upgrades than the run has slots shows as out of reach in the shop. An upgrade that pulls darts
onto a ring reaches a few millimetres from the ring's edge on the player's own board, so it still catches
some around a ring that a style or another upgrade has widened. Whatever is added, every upgrade has to
change something with every style and beside the others (`styles-upgrades.test.ts`). For the rings
that goes payment by payment: whatever else is in the case, buying or raising an upgrade widens every ring
its card names and narrows none, apart from the ring a trade gives up. Only the outer bull can get less
than its card says, once the bulls reach past 67 mm (`BULLS` in `src/core/board/geometry.ts`). That is
so for about 6% of raises and 2% of first purchases, nearly all with _The Old Pair_ and none with
_House Darts_. What
the counter can roll is decided in one place (`offerPool` in `src/core/run/shop.ts`), which is where
unlocks narrow it. A run stores the set of upgrades that were unlocked when it
started (`RunState.unlocked`) and rolls from that, so an unlock during a run changes nothing for it.

**Starting styles.** A style (`src/core/content/styles.ts`) is a name and a `Gear`: the darts of a
visit, the upgrade slots, and factors for the sway, each ring and the hazards. The player picks one as
a run starts, and the run keeps both the style's ID (`RunState.style`) and a copy of its gear
(`RunState.gear`). Everything goes by the copy, so a balance pass changes no run in play, and later
progression can raise the numbers of a run without a style of its own.

- **What it becomes.** The darts, the sway and the rings are effects without a state slot
  (`gearEffects` in `src/core/run/style.ts`), made from the run after its save is read, as the
  upgrades are. The slots are what the shop goes by, and the hazards' factor is the strength the
  leg's hazards are built with. Plain gear makes no effect at all, so a run with the _House Darts_
  plays, dart for dart, as it did before there were styles.
- **The opponent** always has three darts and never feels the player's style. The 15 seconds and the
  breath are for the visit, however many darts it has. Only the least time that effects leave for one
  goes by the darts: 5 seconds for three, and as much a dart for two or four (`leastVisitMs`).
- **Not every visit has three darts.** What goes by the player's own number: the visit on screen, the
  darts left, the hand, the checkout solver and the simulator's bots, an upgrade that adds a dart
  (_Spare Flight_), the effects that name the first or the last dart, and the base pay, since a style
  is no upgrade. What goes by what a visit scored stays as it is, so four darts get there more often
  and two less: _Winner Stays On_, the upgrades that ask for a high or a low visit, and the bonus gold
  for 180 or more. The checkout hint writes out three darts at most: with four in hand a
  score that takes all of them, such as 200, shows no route.
- **A 180 is three treble 20s.** The profile's tons, 180s and best visit count the first three darts
  of a visit (`src/core/run/tally.ts`), or four darts would make them ordinary. Two darts can't
  score one, which is part of the _Old Pair_'s price. The callout comes when a visit
  whose first three darts, or all of them, make exactly 180 is over. It says the visit's total, so four
  treble 20s are called as 240, and the camera goes for the dart that made the 180. A dart from
  _Spare Flight_ is called in the same way.
- **Choosing.** New run always asks, with the last style used already in focus, so somebody who
  just wants to play presses once more. A locked style shows what opens it and how far the player is.
  The question about a saved run comes first, and nothing is replaced before a style is picked.
  The night and the hints are on the same screen, set as they were last time, so they are
  no further question.

**League nights.** The difficulty is the night of the week a run is played on
(`src/core/content/tiers.ts`), one row of numbers each. All three are open from the start, and a new
player is offered the Tuesday first.

| Night    | Opponents' average | Their checkout rate | Hazards     | Spare legs | Run score | Wage |
| -------- | ------------------ | ------------------- | ----------- | ---------- | --------- | ---- |
| Tuesday  | ×0.76              | ×0.75               | 1 level off | 2          | ×1        | ×1   |
| Thursday | ×1                 | ×1                  | as they are | 1          | ×1.5      | ×1   |
| Saturday | ×1.04              | ×1.05               | 1 level on  | 0          | ×2.5      | ×1   |

- **What a night changes.** The strengths and the hazard caps of the ladder (`tierLadder`), and
  nothing else. The same seed meets the same people, cards, twists and hazards on every night. The
  wage factor is there for the permanent progression and does nothing yet. What the nights are worth to
  the simulator's bots is in the [balance report](balance/README.md).
- **A run's terms** (`src/core/run/terms.ts`, `RunState.terms`) are the night, whether the hints are
  on, and a copy of the numbers both gave it. They are fixed as the run starts, so a balance pass changes
  no run in play, and neither does the player.
- **The score.** The run adds up its points at plain values, and the factors apply once to the whole of
  them, in the summary and in the player's best (`finalScore`). Without hints it is another ×1.25. The
  points at the oche are the same on every night.
- **Hints** are what the game works out for the player: the checkout route, and the points of the aimed
  field beside the aim (`src/render/aim-points.ts`). Anything new of that kind belongs to the same switch.
- **A spare leg.** A leg lost while a spare is left is played again. The run goes back to what it had as
  the leg began: gold, score, upgrades and what the effects remember. There is no shop in between. The
  opponent, the card, the twist and the hazards stay, but the leg has a seed of its own, so the sway and
  the rival's darts are new. The lost leg pays nothing. Its darts count in the profile, and so does
  the loss, but the run isn't lost, and a run won with a spare leg used is a win like any other. How
  many are left follows from the run's results (`sparesLeft`), which hold a record of every attempt.
- **Older runs** go on as they were (`PLAIN_TERMS`): the ladder as it is written, no spare leg and the
  score as it is.

**What a save is checked against.** A save names content by ID and is checked against today's content
when it loads (`assertShopContent` in `src/core/run/shop.ts`, `resumeRunSession`, and each effect's
`assertState`). So some changes to the data make saves unreadable. Each of these needs a new save
version with a migration (`src/core/run/save.ts`):

- removing or renaming an upgrade, or removing one of its levels. Every run lists the upgrades it can
  draw from, so this touches every save, not only those of players who own it;
- fewer charges a leg (`perLeg`) than a saved leg has spent;
- fewer offers on the counter;
- making an upgrade a staple, or a staple an ordinary upgrade;
- building an upgrade with another factory that keeps a different state;
- removing or renaming a hazard, a twist, a habit, a house rule, a starting style or a night, or
  removing an opponent;
- adding, removing or renaming a number of the gear or the terms (`Gear`, `RunTerms`), since a run has to
  hold exactly those, or narrowing what one may be (`GEAR_LIMITS`, `TERM_LIMITS`) past what a saved run
  holds;
- building one of the first four with another factory, adding, removing or renaming one of its factory's
  numbers, or narrowing a number's range past one a saved leg can hold;
- whether a twist clears the hazards (`Effect.clearsHazards`), or any other change to which numbers a
  leg gets, since a saved leg must hold numbers for exactly what today's content has in play: its hazards, its
  twist, and its opponent's habit or house rule;
- another ladder ID or fewer legs. More legs need none: a run in play goes on up the longer ladder,
  and a run already won stays won, with the legs and venues of the ladder it was won on;
- a lower cap for the hot streak, or a lower maximum for the crowd.

These can change freely: ring widths, sway, breath, what darts and upgrades pay, prices, weights,
rarities, traits, set bonuses, names and texts, more charges, and new upgrades or levels. A leg in
play goes on with the new numbers. What a style or a night gives can change too, fewer slots and fewer
spare legs included, but a run in play keeps its own numbers: its gear, its terms, and the strengths and
caps of the leg it is at. The one exception is what a single 1 scores: a leg saved with a player on 1
is refused when nothing finishes 1 any more.

New content needs no new version, so an older copy of the game that lacks it takes the save for a
damaged one, not for a newer one. It keeps a copy (`run.corrupt.1`), but its next run is saved over it.
That is accepted.

Any change to the format raises the version, with one exception: a new optional field needs none if it
can't appear without content that older builds refuse anyway. Such a save was never one they could
read, and every other save looks as it did. The loader has to refuse the field without that content. How
far the board had swung when a dart stuck (`ThrownDart.shift`) came that way: it is only written while
a _Heavy Swell_ has built up, and refused at any other time.

What an effect keeps (`Effect.initialState`) is part of the format too. A value it never had before needs a
new version, even though nothing has to be rewritten: an older build would take the save for a damaged one
and start over, where a newer version makes it leave the file alone. Version 14 came that way, with the
visits in which _Copycat_ is wise to the player and _Same Old Double_ is braced. Its migration passes a
version 13 save on as it is and refuses the values that version 13 never wrote.

**Old saves in the tests.** `src/testing/saves/` checks saves the way players use them. Its tests run with
`pnpm test`:

- **Twins** (`twins.test.ts`): a leg that is saved and loaded after every step that saves goes dart for
  dart like the same leg played straight through. The legs are put together from the registries, so new
  upgrades, hazards, twists, habits and house rules are in it on their own. Anything else a leg or a run
  can be played with, such as the night, a spare leg or Flick, gets a line in `DIMENSIONS` (`legs.ts`).
- **Old saves** (`old-saves.test.ts`): `sets/` has real saves of every version from 6 on, written by the
  game's code of that version. They load, keep what they had, get for every newer field what their
  version played with, and play their leg to its end in `sets/ends.json`. What a loaded save has to hold
  is written by hand in `expected.ts`, apart from the migrations it checks. Some of them go on into
  the next legs (`further.test.ts`).
- **Damage** (`damage.test.ts`) and **the profile** (`profile.test.ts`), which counts the same runs to the
  same totals in any order, those with a leg lost and played again among them. A new profile version gets
  its tests there: what the version before it had, and that it counts on from there.

What to run, and when:

- `pnpm saves:add` in every change that raises the save version, once its format is final. It records a set
  with the new version's code, and a test fails until there is one. If a run can now start with something
  else, add it to `STARTS` in `record.ts` first. Write what older saves get for the new fields into
  `expected.ts`, by hand. Commit the set and `ends.json`. The script says which content no leg of the set is
  played with, and which short moments of a leg no save is from. It doesn't replace a set: until the version
  is released, `--replace` does, and from then on the set stands for the files players have. `ends.json`
  keeps the commit and Git's hash of the `src/core` that wrote each set.
- `pnpm saves:add <commit>` records a set with older code. The ends it writes are that code's. Where today's
  code plays a leg differently, as it does for some of versions 6 and 7, the tests fail until
  `pnpm saves:ends` has written down today's end and why.
- Nothing, when the ladder gets more legs. That needs no new version, and a run in play goes on up the
  longer ladder, which the tests expect.
- `pnpm saves:ends` when only the ends of old saves differ, and the change is meant to do that: a leg in
  play goes on with today's upgrades and set bonuses, and a leg that hasn't started takes today's numbers.
  It lists the saves that moved with their upgrades, hazards, twist and quirk, and changes nothing. They
  should all have what was changed. Then `pnpm saves:ends "<why>" [words of a name]...` writes today's end
  and the reason beside the end the save had when it was written, which stays for good. The reason takes
  the place of the one before, so it says all that moved the leg since then, and nothing that didn't: with
  only the changes it names, the leg ends as it does today, and with fewer changes it doesn't. That a save
  has a changed upgrade isn't enough, and undoing one change after the other can stop at more than it
  takes. Where several smallest sets give today's end, the reason names one of them. To correct a wrong
  reason, run it again with the right one and the names of the saves, which also works when their ends
  stay. A test that names a field is never a matter for this script, which does nothing until `expected.ts`
  and the game agree.
- `pnpm saves:long` for a review of anything a save holds. It plays far more legs, whole runs and damaged
  files than `pnpm test`, in about three minutes.

197 older saves end differently today, most of them by the balance pass (M4.T7), which changed the
numbers of most upgrades, three of the set bonuses and two habits. `ends.json` names for each save the
smallest set of the pass's changes that gives today's end, found by trying every smaller one. Before it 27
had moved. Version 8 moved 21 of those: seven by its set bonuses, four by its board for each player, six by
both, three by Top Shelf Only, whose trebles went from 1.5 to 1.8 times, and one by that and the boards.
The starting styles (#27) moved eight, two of which had moved before: seven by ring pulls that reach from
the edge of the ring, and one by a pull that follows a swinging board.
Rounding halves up exactly (M6.T4, `wholeScore`) moved 37, 22 of them for the first time: the same darts
and gold, and one point more of run score.

**Two tabs.** The browser can have the game open twice. So New run, the start of a daily run and Continue look
at the run's file once more: if another tab has written it, its run is the one the question asks about and
Continue goes on with. If that run is over and its summary wasn't seen in any tab, the summary comes up first.
Resume looks too, and so does closing the settings at the oche: if another tab has written the file, the title
comes up and offers what it holds. If the file can't be read then, or is damaged, the run at the oche goes on.
If it was written but can't be loaded yet, the title waits for it.
A tab in which nothing was played since it last tried to save never writes over what another tab has saved
since: not to give its run a number, and not to try a failed save again. So when a save fails and the player
goes on in another tab, the first one gives way, and what it couldn't save of a run in play is lost. If it
couldn't even read the file then, it can't tell when the other tab saved, and gives way too.
Two tabs that both play still save over each other, and the last save stays, but a run that is over never goes
over another tab's run, and always over the same run as it was before.

**The daily run's file.** A daily run is saved in a slot of its own (`daily`, beside `run`), so neither run
can overwrite the other, and each has its own backup and copies of what can't be read. Its format is its
own too (`src/core/run/daily-save.ts`): the day, the content version and whether the sway was eased, around a
whole run save. The run save knows nothing of it and refuses a daily run, and a new version of the run save
reads the run inside with its own migrations. `daily.test.ts` reads a file of version 1 that is kept in
`src/core/run/fixtures/daily/`. In the game each of the two runs is played by a game of its own
(`src/render/daily-game.ts`), and they share the profile.

**The career's file.** A career is saved in a slot of its own, too (`career`, `src/platform/career-save.ts`),
with its own format, version and migrations (`src/core/career/save/`), after every decision and every leg.
It is plain data and the world's seed: chance comes from the seed and the thing decided, so a career that
is loaded goes on exactly as it would have, and trying again from an old save changes nothing. A drill
takes its slot with the first dart, and a match at the board can only be kept further on than it was.
Reading checks every field and what ties the parts together. Reading an old career in full takes longer
than a frame, so a save only checks that the file is whole, and `prove` reads it back in a pause, at the
latest before it becomes the backup. Two windows share the file, so a save looks first and gives back what
the other window has written instead of writing over it, until it is told which of the two goes on. A match
at the board looks as well whenever the player comes back to it, so that nobody throws at one that is over
elsewhere. The file takes about 0.2 MB after ten seasons.

**The names of the player's own.** The game's people and events are invented, and the player can call each of
them something else. Those names are kept in a file of their own beside the career's (`career-names`,
`src/ui/career/name-book.ts`), and `src/core/career/names/show.ts` lays them over what the screens, the
messages and the board are told, never over what a career is made of. So the world, the results and the save
are the same with and without them, to the last letter, and whoever takes the file away has the invented
names back. These choices go with it:

- **What has a name.** Everybody but the player, who has made up their own, and every event and series. An
  event of a series goes by its series' name and its number until it has a name of its own, and a qualifier by
  that of what it leads to. The tour itself, its card, the rankings by prize money, the rounds and the
  sponsors keep theirs.
- **Who is meant.** An event has the same key in every career. A person is made from the career's seed, so an
  ID is somebody else in another one. A person's name therefore also says which world it is for (a checksum of
  the seed) and what the game calls them, and counts only where all three fit. IDs are never used twice, so a
  name stays with its person when they stop, and in old results.
- **Another career's names.** Its events are taken as they are. For its people the page says that they are
  others here, and hands their names out if the player wants that: within each country, the best to the best
  by the World Ranking of the day. People without a name of the player's come first. Among them a man's name
  goes to a man's face and a woman's to a woman's, by what the game called whoever had it, or else by the new
  first name. No first name in the game is both. One that says neither goes to who is left after that, and
  only then does a name go to the other kind. A name the player has given gives way when nobody without one is
  left in that country, and the page says how many do. What a country has nobody for is left over and counted.
  Whose name it was is kept with it (`from`), so the same names handed out again find the same people,
  wherever the ranking has taken them since, and find their own people again when they come home. The names of
  the last three careers are kept, and offered in the next one the same way, to those who have none yet: one
  career's at a time, the last one's first. When a fourth would go, the question that ends a career says so.
  So a career that ends, or makes room for another, leaves the names alone. One that was handed out and is put
  back isn't offered again. All original names back leaves the other career's names waiting, since the file it
  offers to save first only has this career's. A second answer deletes them, too, and says how many go and
  that the file doesn't have them.
- **Taking names in.** The page first says in numbers what a file would do. Where both have a name the
  file's counts, and all others stay. Before any are lost it asks, and offers to save them as a file. The
  game isn't told whether the player has gone through with that, so it says to look for the file. If another
  window has changed the names while a question was open, it is asked again.
- **Which name counts.** The names' own file says when each was last changed, and the later one counts. One that
  was put back stays in it as that, with its time, or an older name for it would come back. So there is one
  entry for each event and person, however often they are renamed. The time is the clock's in seconds, but always
  at least one more than any this window knows, so a clock that is wrong can't make the last change an old one.
  No clock is believed beyond the year 2106. That is less than half of what a time in the file may be, so that
  limit isn't reached.
- **Two windows and the file.** Whatever can be read of the file, or of its backup if it is damaged, is joined
  with what the window has: name by name, the later one. Where both are from the same second it goes by the
  alphabet. That needs nothing but the two (`joined` in `names.ts`), so it is the same whoever looks first. A
  window writes only if the file says something else than that, or is damaged. So the windows have the same names
  once each has looked, which one does whenever its names page or its career is opened and with every change. If
  a name that was changed here gives way to one this window didn't know of, the page says so.
- **How many careers.** The four that last got a name are kept, or that the player last came back to, which
  counts once each time. The ones before drop out, and stay out. Those where every name was put back take no
  place from these four, and the last four of them are kept beside them. A window that had names of a career that
  has dropped out says whose are gone, also if it is the one being played there: that takes four others in other
  windows. If a career has dropped out of one window while another one still goes on with it, only the names of
  that other window are left for it, even where this one had later ones.
- **When the file can't be read or written.** The game has one list of names for as long as it is open. What
  couldn't be saved stays in it and is tried again whenever the names' page or the career is opened, and with
  the next change. If the file turns out to be damaged or a newer game's, a change stops and the page says so
  first. A damaged one is copied, and gets the names this window and the backup still know. What only another
  window has comes back when that one looks. With the longest names for every event and for some 650 people in
  each of the four careers the file has 1 MB, which is the most the desktop game stores in one. What is beyond
  that can't be saved, and the page says so.
- **Questions about names** take no answer for the first 300 ms, those the player has asked for, too: in some
  windows an answer lies right under what was pressed for it, and some names would be gone for good. The time
  begins anew when the window has the focus again, since the system's window for a file can cover the question.
- **The file to hand on** (`src/core/career/names/file.ts`) is plain JSON that can be read and written by hand,
  with a version. It comes from anybody, so it may have 1 MB, 1,000 events, 8 careers and 2,000 people in
  each, and all of it is checked before any of it is used. One thing wrong refuses the whole file and says
  where, with no more than a line of the file's own words: a field the game doesn't know, something that is in it twice, or a name that can't be one. A newer
  game's file is told from a damaged one. Nothing goes over a network.
- **What a name may be.** 16 letters for a first name, 18 for a last name, 24 for a nickname and 32 for an
  event, which fit in every size of the writing and every window, if need be over two lines or smaller. It has
  a letter in it, doesn't begin with a mark that belongs on one, and has nothing in it that can't be seen. A wide
  space counts as a plain one. Names are only ever shown as text. Writing from right to left
  is refused, since the scoreboards and tables only go the other way. Letters that the game's fonts don't have
  come from the computer's own, and the page says so.

**The career's script.** The career's code and its people are a script of their own (`src/game.ts`), so
whoever plays a run doesn't wait for them. The title loads it once it stands and has said, from the save
alone, where the career is. A press that comes sooner waits for it (`src/ui/career/way-in.ts`), and if it
can't be had the title says so and offers to try again. The styles stay in the one stylesheet, which the
title needs anyway. What the title and the run use may import nothing of the career but the few files that
`e2e/career-loading.spec.ts` lists.

**Profile and unlocks.** What outlives a run is the player's profile (`src/core/meta/`): lifetime
stats, unlocks and achievements. It is a file of its own beside the run's, with its own format,
version and migrations, in a save slot of its own (`src/platform/profile-save.ts`), so it has a
backup, copies of what can't be read, and leaves a newer game's file alone, in the browser and in the
desktop build. A profile that can't be read, or is held by another program, never stops the player
from playing, and the game tells them.

- **Counting.** The profile never counts what it sees happen, only what the run holds: each finished
  leg keeps a tally (`src/core/run/tally.ts`), each run has an ID and a number, and the profile remembers
  how much it counted of each of the last eight runs, and a floor under them that a reset raises to the
  run in play. A run at or under the floor doesn't count any more: the ninth-last run, should its save
  come back, and the run a reset came in. It can be played on, and the title says so at Continue. A run
  is found by its ID, so a second run that got the same number, because the saved one couldn't be read as
  it started, isn't taken for the first and gets a number of its own. So nothing counts twice beyond the
  limits below, a run that comes back after a later one goes on counting, and a profile that is behind
  its run, because the game stopped between the two saves, catches up when the run loads, from the run
  and from its backup. A leg the player leaves for a new run counts its finished visits
  and the gold of all its darts, those of the visit in play too, as each is paid when it lands. The
  gold doesn't count while a spare leg is left, since the leg would pay nothing if it was lost. For
  the same reason that gold earns no unlock before the leg is won. A lost leg that is won after going
  back to an older save counts as won, and a won one stays won. A leg that is
  lost and played again with a spare leg counts each time it is played, so the profile remembers of a run
  how many legs it won and whom it lost to, and not only how many legs it played. When a lost leg
  is won after all, or one the player left is finished, the higher number of each kind of dart counts.
  A leg that was won first, or lost twice, keeps what was counted the first time. Tons, 180s and the
  best visit count at the board's plain values, before upgrades change what a dart is worth.
- **Which run it is** says its ID (`RunState.id`): 128 random bits that a run gets as it starts and keeps in
  its save, in the backup and in every window that opens it. Nothing else tells two runs apart for sure. Two
  have the same seed when the player types it in again, and all daily runs of a day do. A number may be a
  stand-in, and what was thrown is the same for two runs in which nothing was. A run from before the IDs
  (save version 14 and older) gets one that is made of its number and its seed, the same wherever it is
  read. The profile's runs from before its version 5 get theirs in the same way, so the two match.
- **Two files.** The run is saved first and the profile after it, and while the run that is played can't
  be stored the profile isn't either, so it never knows of a leg the player gets to play again. The other
  saved run holds nothing back: if its file can't be written, it may load behind the profile the next
  time, and what is played of it again counts only once it goes beyond that. A run started
  while the profile can't be read has a stand-in for its number, says so in its save
  (`RunState.provisional`), and gets its own once the profile is read. So does a run from a version 9
  save, which had none. A run the profile has counted already keeps the number it was counted under, also
  when another window or only its backup still has the stand-in. When the file isn't the one the game last
  read or wrote, because another tab wrote it, the game loads it and counts what it hasn't saved yet on top.
- **Two tabs, one run file.** A run in play is saved over what is there, once something was played in its tab.
  Otherwise, and always when it is over, it leaves another tab's run alone: the profile takes how it went, as
  soon as it can while the tab is open, and the other run stays. This is about runs the tab finds there when it
  saves. A saved run that the player agreed to replace is replaced, also when the new one couldn't be saved
  before it was over, unless another tab has saved since.
- **What can be lost.** What the profile hasn't taken of a run when the last tab that knows of it closes comes
  from the run's file and its backup the next time. Once another run has the file, everything newer than the
  backup is lost, and once that has the backup too, all of the run since the profile was last saved. That is the
  whole run if the profile was held since before it started. One tab alone has the same limit, when its next run
  takes the file while the profile is held. When the tab closes while the run's file is damaged and its backup
  can't be read, everything newer than the backup is lost too: the last darts, or how the run ended.
- **What can still count twice.**
  - A run with a stand-in, open in a window that sleeps or left in a backup, while eight or more later runs of
    its kind are counted elsewhere: it is off the profile's list by then, and gets a new number.
  - A run with a stand-in in one window, when another window counts it and then resets the progress. It counts
    on after the reset, as a new one. With its own number it doesn't.
  - A run from before the IDs that the version before had counted under a new number, when the file it is read
    from at the update doesn't have that number: the game stopped before saving it there, or the latest save is
    damaged and the backup is older. The file and the profile then give the run two IDs.
- **Random histories** (`src/testing/saves/windows.test.ts`) play one to three windows with held and damaged
  files and crashes. In each they compare, run by run, what was started and lost with what the profile says.
  They also watch every write to a run's file, for a window that goes over another one's run when it mustn't.
- **Daily runs** (`daily.ts`) have a list of the last eight runs and a floor of their own, so any number of
  tries leaves the other run counting. The numbers are shared, and a reset raises both floors. For
  each day and content version the profile keeps the tries and the best score, 30 of them at most, and
  the one played longest ago makes way. A daily run at or under the floor can still improve its day's best,
  but adds no try. One from before the last reset can't: the profile keeps that run's number too
  (`daily.since`). While the daily run's file may still hold a stand-in for its number, the profile isn't
  saved. Two tries of a day are two by their IDs, though they have one seed, and one try that is open in
  two windows is one. When the profiles of two PCs are joined, no daily run of either counts on, unless both
  had counted the same ([steam.md](steam.md)), so the tries and totals can be too low then. The best score
  stays. The IDs could make that exact: a joined profile that kept both PCs' lists of daily runs would
  know what it has counted of each. That is an idea and not built.
- **Unlocks** (`unlocks.ts`) and **achievements** (`achievements.ts`) are data: an ID, a text, and a
  goal for one of the stats (`stats.ts`). 24 of the 40 upgrades are open from the first run and 16 are
  earned, by lost runs too. So are three of the four starting styles. Everything that isn't in the list
  is open. A player who did enough before the game had an unlock has it as soon as the profile is read
  (`withMetUnlocks`), so nothing says it is new in a later run. It is kept as run 0's, which no run is,
  so no run's summary lists it. It is written with the profile's next change. A new kind of thing to unlock adds its kind and its entries. The IDs are stable, for the
  profile and for the names Steam has for them ([steam.md](steam.md)).
- **Styles.** The profile keeps the runs won and lost with each starting style, and the style of the
  last run, which is the next one offered. Runs finished before there were styles count as the _House
  Darts_', which they were played with. Of two joined profiles the one that stays says which style is
  offered.
- **Nights.** The profile keeps the runs won and lost on each night too, and the night and the hints
  of the last run, which are the next ones offered. Runs finished before there were nights count as
  Thursday's, whose ladder they were played on.
- **Two PCs.** Steam Cloud can bring together two profiles that were both played on.
  `src/core/meta/merge.ts` joins them. One stays as it is, and takes from the other what it earned, its
  better bests and each total where that is higher. Nothing is added up ([steam.md](steam.md)). Every
  new field has to be joined there too, and has to survive it:
  - something that only grows, such as a total, joins as the higher of the two;
  - something the player earns and spends, such as gold in a bank, has to be stored as **two counters
    that only grow, earned and spent**, never as a balance. The higher of two balances would bring back
    what was spent;
  - what was bought with it, such as a permanent rank, joins as the higher rank. Buying it and raising
    `spent` have to be in one save. Two PCs that each bought something keep both and pay for the
    dearer one, which errs on the player's side.
- **Changing them.** What a change does to the players who have a profile already:
  - adding or removing an unlock or an achievement needs no new version, since the profile keeps IDs
    the game doesn't know. Renaming one needs a migration, or whoever earned it loses it;
  - changing a condition needs no version. What was earned stays earned, and a condition a player
    already meets is earned the next time a run is counted;
  - locking an upgrade that was open takes it from every player who hasn't met its condition;
  - renaming an opponent splits their tally in two, unless a migration moves it;
  - a new stat or any other new field needs a new version with a migration, and so does changing what
    a stat means, since the old counts stay in it;
  - how many runs and entries a profile may hold (`COUNTED_RUNS`, `MAX_ENTRIES`) is part of the
    format, since the reader refuses more. Lowering one makes profiles that hold more unreadable,
    unless a migration cuts them down. Raising one needs a new version as well, though no old profile
    has to change: an older game would take a fuller file for a damaged one, set it aside and start
    again, where a newer version makes it leave the file alone.
- **What comes later.** A bank, permanent ranks and what they pay are new fields of the profile with
  a new version and a migration. The numbers they can start from are kept already: all gold ever
  earned, the base pay (`src/core/run/base-pay.ts`: what those legs would have paid without upgrades
  and set bonuses, which a wage has to go by, or gold upgrades would pay twice), the runs started,
  and each run's own number. Whatever can be spent needs a rule for joining two PCs' profiles, since
  both may have spent it.
- **Seeds and unlocks.** A seed decides the ladder's hazards, opponent cards and legs whatever is
  unlocked. What the shops offer follows from the seed and the run's set of unlocked upgrades. So two
  players with the same seed and the same set get the same run, and with different sets the same
  opponents and other shops. A run on a typed seed draws from what its player has unlocked. The
  [daily run](#the-daily-run) is compared, so it gives everyone all of them. A typed seed that reads like a
  daily run's (`daily-2026-12-24`) starts an ordinary run, which has no daily score.
- **The simulator** plays with everything unlocked, or with a new player's set (`--profile new`).

**A dealt leg keeps what it was dealt** (`src/core/run/deal.ts`). A leg's hazards, its opponent
cards or its one opponent, and their numbers are dealt from tables that change with every balance
pass: the venues' hazard pools and caps, their regulars, the legs' strengths and purses, who has which
habit, the card pools and rewards, the hazards', twists', habits' and house rules' numbers. So those
can change freely too, and saves outlive it:

- the run keeps the hazards it drew, its cards or its opponent (`run.foe`: who, how strong, with which
  habit or rule and for how much gold), a leg in play keeps the numbers its hazards, its twist and
  that habit or rule started with (`leg.numbers`), and the run names the tables that dealt it (`run.deal`, a checksum of
  them);
- a leg that hasn't started yet, in the shop or at its cards, keeps its hazards and cards, but takes
  today's caps and the numbers of today's hazards, twists, habits and rules when it starts. Only what a card rolled for itself,
  such as Side Bet's segment, stays;
- a save dealt from today's tables must hold exactly what its seed draws for the leg, hazards, cards
  and an opponent that are missing included, so nothing in it can have been changed;
- a save dealt from other tables can't be compared with a draw that is gone. It must hold only what
  the content allows: hazards, twists, opponents and habits that exist, each once, and numbers in their
  factories' ranges, which are what keeps a leg playable, together with a floor under a
  visit's time, five seconds for three darts (`leastVisitMs`). It goes on as it was, and the next leg is dealt from today's
  tables.

Naming other tables gives a tampered save the second, looser check. That is accepted: a save is a file
on the player's machine, its checksum is no secret, and whoever forges it can already give themselves
any gold and any upgrades. A change to the code that deals a leg, rather than to the tables, raises
`DRAW_EDITION`: the draws themselves, and the values of the numbers a leg starts with (`legNumbers`).
`deal.test.ts` pins them and fails until it is raised. Which numbers a leg has is another matter: that
needs a new save version, as listed above.

What the darts of a saved leg scored is checked as well: whole numbers from 0, as play counts them,
and never a player left on 1 in a leg where nothing finishes 1. So no save holds a leg that can't end.

**Hazards.** A hazard is an effect (`src/core/content/hazards.ts`) whose state counts the
player's visits in the leg and keeps a level, from 0 up to a cap, rising one level every few
visits and gone when the leg ends. Each venue lists its hazard pool, how many a leg draws and the
cap (`src/core/content/ladder.ts`). A leg's hazards are drawn from their own stream of the run's
seed when the run reaches it, and kept in the run so a saved leg goes on with the same ones. The
HUD lists them with an icon, a name and a level, and says what each does while it is still building,
at level 0, which is when the player meets it. The power cut's flicker is slow dips of light,
at most two in any second and never to black, and gentler with reduced motion (`src/render/flicker.ts`).

The six any venue may have are in `src/core/content/hazards.ts`, the venues' own in
`src/core/content/venue-hazards.ts`, and how they all build up in `hazard-build-up.ts`. The last leg
always has the _Spotlight_ (`LadderLeg.hazards`), and its other hazard is drawn.

- **A moving board is a transform, not a geometry.** Its pose (`src/core/play/board-motion.ts`) is a
  turn about its own centre (`spinDeg`) and a shift of that centre, which the swell works out from the
  leg's clock alone. The aim that leads it, the hit test, the darts stuck in it, the AI, the
  simulator's bot and the drawn board all go through that one pose, so what is drawn and what is
  scored agree however a board turns, swings, shrinks and shuffles at once.
  `src/core/content/hazard-combos.test.ts` plays a leg out with every pair of hazards.
- **What covers the board** is worked out in one place too (`src/core/play/cover.ts`), from the leg's
  clock. A pass of smoke hides a number for at most three seconds and then leaves it clear for longer
  than the shortest visit. The dark takes less than half the light, so every number still reads in it.
  Neither changes where a dart lands. With reduced motion the same points are covered at the same
  moments, so the leg is as hard, but the smoke doesn't churn, the light doesn't sweep the room and
  the jukebox glows without a beat.
- **A change waits for the darts.** A level that goes up as a visit ends takes hold when the darts are
  pulled out (`PlayState.inForce`): the board, the picture and the player's hand change together,
  while no reticle is on show to jump (`src/core/play/visit-end.test.ts`).
- **The rival feels them too.** The ice is on their board and the swell moves it for both. The AI has
  no eyes, breath or swaying hand, so the smoke, the dark, the thin air, the jukebox and the waves
  reach it as a wider scatter (`OcheConditions.rivalScatter`).
- **Strength.** Every hazard has one factor for its effect on the player (`EffectDef.strength`, 1 when
  left out, from 0 to 1): a player at half strength feels level 2 as level 1. The level, the pips and
  the save don't change, and the rival always feels all of it, so each board shows its own ice. How the board moves and the numbers
  printed on it follow the player's strength for both, since there is only one board. The run's gear
  sets it (`Gear.hazards`): the _All-Weathers_ feel a tenth.

**The ladder.** 13 legs over 4 venues (`src/core/content/ladder.ts`): three each, and four at the
League Final. The last leg of a venue is its boss's. Everybody else is drawn from the venue's regulars
by the run's seed (`drawPeople`), and nobody turns up twice in a run. A run saved on an older ladder can
have played anybody, so somebody it has met gives way to another of the venue's regulars (`peopleAt`).
The exception is a run begun on version 9 or older: it has no tally of its first legs, so the game
doesn't know who they were against, and one of them can turn up again.
**Strength belongs to the leg, not to the person:** the average and the
checkout rate rise from leg to leg whoever is drawn, so a venue can get more regulars without a balance
pass. A regular can be in the pools of two venues. A boss has no second card and no twist, since the
house rule is one, and pays a purse. Their leg waits at an announcement until the player steps up: who
they are, the rule and the purse. The throw changes hands every leg, and the player has it in the first.
The cards, the announcement and the leg's first visit say so.

**Habits and house rules.** What makes somebody more than an average is a quirk
(`src/core/content/quirks.ts`), an effect that is active in the leg they play. The cast names it
(`Character.quirk`).

- A **habit** is how somebody plays, and has an answer that wins legs.
  `src/sim/quirk-answers.test.ts` plays each with the simulator's human bot, once with its answer and once without,
  and holds the answer to at least 5 legs more in 100. Both habits and
  rules reach the rival's aim, scatter and finish, and the numbers that are shut, through
  `modifyConditions`.
- A **house rule** belongs to a boss. All of them come from one factory with three pieces: a shut
  quarter, a fed rival and a clock that trebles move. Each piece has the round it starts in, so a new
  rule is a new set of numbers.

A quirk takes hold when the darts are pulled out, and the HUD says all the time what it is and what it
is doing (`quirkDetail`, `quirkStatus`). None makes a leg impossible, whatever the upgrades, hazards and
twist beside it: a shut number opens again and the bull never shuts, the clock keeps
five seconds for three darts and as much a dart for any other number (`leastVisitMs`), and a rival can be put off or fed for a visit only. `quirks.test.ts` checks that.
A dart in a shut number counts as a miss, so nothing pays for it, _Spare Flight_ among them. Each treble
takes its full second off the clock while the leg's hazards leave room for all of them above
that, and an equal share of the room when they don't, so every treble still counts both
ways. The HUD says the time really lost.

A quirk passes, so a check on a saved leg can't go by what it is doing at the time: a player on 1 loads
if 1 can be finished with the effects as they are or as at the start of a leg (`restorePlay`).

**Opponent choice and rule twists.** From the second venue on, every leg but a boss's offers two
opponent cards before it starts (`src/core/run/choice.ts`), after the shop: a won leg goes to the shop,
then to the next leg's cards, then to the leg. Each card names an opponent with its average and
checkout rate, a rule twist and a gold reward paid on a win, before the next shop. The riskier
card has the leg's rival, who throws better, a harsher twist and the bigger
reward; the gentler card has the leg's own opponent, a gentler twist and a small reward. The ladder
holds the rivals, each tier's twist pool, the rewards, what a harsh twist pays on top and the ranges a
twist's numbers are rolled from (`src/core/content/ladder.ts`). A twist that cuts both ways can be in
both pools, and a leg's two cards never carry the same one. The cards are drawn from their own stream
of the run's seed when the run reaches the leg, kept in the run with the pick, and checked when a
save is read (see "What a save is checked against"), so a reload can't swap them. A save from before the choice (version 4 and earlier)
plays the leg it was at, in play, in the shop or between legs, against the leg's own opponent
with no twist, and the legs after it offer their cards. A twist is an effect (`src/core/content/twists.ts`)
that lives for its leg only. _Happy Hour_, _Side Bet_ and _Rowdy House_ change what darts pay through
`modifyReward`. _Short Leg_, _Long Night_, _Head Start_ and _Winner Stays On_ are rules of the match,
set through `modifyMatch`, which the leg resolves once before its first dart. _Closing Time_ caps the
visit timer, _Any Way Home_ lets every ring finish for both players, and _Quiet Night_ narrows the
trebles and doubles and keeps the leg's hazards out (`Effect.clearsHazards`). The checkout solver and the AI plan
from whatever score is left and whatever may finish, so a twist needs nothing of its own there. Under
_Any Way Home_ a dart may also leave 1, for the player and the rival, as long as one of their beds
scores exactly 1 and may finish (`finishesFromOne`): with singles that score nothing, 1 is still a
bust. If the 1 shuts while someone is on it, a dart that scores nothing is a miss and not a bust
(`staysOnOne`). _Closing Time_ shows the time the player really has, with their upgrades and the hazards. No
twist can make a leg impossible, alone or with any upgrades and hazards, and its card says so when
the finish is harder to hit (`src/core/content/twist-combos.test.ts`). The HUD shows the twist in
force, with its icon.

**Board.** It uses regulation geometry in millimetres from the centre:

- Inner bull: 6.35 radius.
- Outer bull: 15.9.
- Treble ring: 99 to 107.
- Double ring: 162 to 170.
- Segment order clockwise from the top: 20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11,
  14, 9, 12, 5.

Board effects never touch radii or angles. In priority order, each `modifyBoard` takes the
`BoardModifiers` (a width scale per ring, a rotation, the segment order and per-segment values)
and returns them changed. `createBoardGeometry` then resolves the result into ring radii and
segment angles (`src/core/board/geometry.ts` documents how widened rings grow and where they
stop). Hit-testing is a polar lookup against that _modified_ geometry, so "treble ring 20% wider"
only changes a number, and the renderer draws the same geometry. A ring can be empty
(`inner === outer`), and the renderer skips it.

**Scene.** One Three.js unit is one metre. The renderer builds the board in board millimetres
and scales it down (`src/render/board/`). The board centre hangs 1.73 m above the floor, its face
is the plane z = 0, and the camera stands at the oche, 2.37 m out, at eye height
(`src/render/board-scene.ts`). Its 24° vertical view keeps the board readable and the dart's
whole flight on screen, and widens in narrow windows so the board is never cropped
(`src/render/camera.ts`).

**Throw model.**

- The reticle position is the aim point plus sway. Sway is built from summed sines or simplex
  noise and scaled by stats and hazards. Breathe damps it.
- In code (`src/core/throw/`), `SwayParams` holds only the sway's amplitude and frequency, which
  `modifySway` changes. The sway's shape (its pattern) is drawn per visit and lives in the
  thrower's state. Breathe is a time budget per visit, so _Deep Lungs_ means more budget, not
  a second press.
- The landing point is the reticle at release, plus a small Gaussian scatter, plus the landing
  effects.
- A flick that wasn't clean adds a push to the landing point (`PlayInput.push`). The core only takes the
  millimetres and refuses more than `PUSH_LIMIT_MM`.

**Controls.** Everything between a hand and the game is in `src/platform/`, outside the core, which gets
an aim, a throw, a push and whether the breath is held.

- **One table.** `bindings.ts` says which keys and buttons do what. Whatever listens asks it, and every
  prompt is written from it, so remapping only changes the table.
- **Remapping** (`remap.ts`). The settings keep only what the player changed. A key or button that is taken
  swaps: the control that had it gets the other's. Escape, Enter and the arrows always work as well, so
  nobody can lose the way to pause, to confirm or to the settings. A key that the other's place can't take is refused
  with the reason. Keys are places on the keyboard (`code`), named by the player's own layout where the browser tells
  (`navigator.keyboard`).
- **The settings' file** (`settings.ts`) is a small one with a version. Settings of a newer version are left as
  they are, as a newer save is: the game plays with its defaults, keeps no change, and says so on the title
  and in the settings. A change goes on top of what the file holds by then, so two tabs don't undo each other's.
  What this version doesn't know in it stays, such as the hints and keys of a newer one.
  Two limits: a change that couldn't be stored goes over a later one of the same setting in another tab, once it
  can be. And with a newer version's settings nobody can note that a summary was seen, so the summaries of the
  last ordinary run and of the last daily run, if those are over, come up at every start, one after the other.
- **Sway assist.** A setting that draws the aim's sway at 60% or 25% of its size (`steadied` in
  `src/core/play/play.ts`). It comes in with each step, as the aim does, so a run can turn it on and off and no
  save knows of it. It costs no score, gold, unlock or achievement: a player who needs it plays the same game
  as everybody. Only the [daily run](#the-daily-run)'s score says that a dart was thrown with it, and loses
  nothing for it but a tie. A shared board of scores would have to say it too.
- **Flick** (`flick.ts`). As the button goes down the aim stays where it is and only sways, and the
  reticle closes. The push is read from the samples of the mouse: how far it leans from straight up, and how long its
  middle takes. Up to 10° and between 25 and 150 ms is clean and goes exactly where the reticle is as
  the player lets go. A slower push drops, a crooked one goes to its side, and the help line says
  what was off. Holding still at the top makes it softer, and drawing back lets the player think again.
  - **The pointer is held** from the press until the dart leaves (`pointer-hold.ts`, the browser's pointer
    lock), so no edge stops a push, and the pointer is back in its place for the next dart. Escape,
    or the window losing the focus, takes the push back and throws nothing. That Escape doesn't pause
    the game too. A click with the other controls never holds the pointer.
  - **Where the browser won't hold it,** the pointer moves with the push. On its way back the hand moves
    only the pointer and not the aim, so three darts in a row go where the first one went. A push the
    top of the screen cut short can look too fast, so there no push counts as hard, and one with no room left
    to push throws nothing and says so. What is left: after a push past the edge, nobody knows how far
    the hand really went, so when it comes all the way back it takes the aim down by the rest.
  - **Fair.** Only times and angles count, never lengths. Held, the whole push is seen, so the mouse's
    speed and the window's size change nothing, and the edges don't either. Times are the events' own, so
    the frame rate changes nothing, and how often the mouse reports a few millimetres at most.
  - **As strong as a click.** `flick-strength.test.ts` throws at the treble 20 with the same made-up hands
    both ways, and each push goes through a made-up mouse, the edges of the screen and the game's own
    reading. A steady hand scores 45.3 points a dart with a click and with a flick, a beginner's 44.6 and
    43.7, and a wild push 21.6. The steady hand stays within 5% of the click in windows from 800 × 600 to
    3840 × 2160 and from 800 to 6400 DPI, with the pointer held and without. `flick-leg.test.ts` plays
    whole legs both ways, and the darts land as close to where the player meant them, within a tenth. How
    real hands push still has to show. Flicking needs no factor on the score by this.
- **Gamepad** (`gamepad.ts`, `controls.ts`). It is polled once a frame through the browser's standard
  layout, in the desktop build too. A device without that layout, such as a throttle, pedals or an old
  joystick, isn't used, and a stick counts only once it has been seen in its middle. Pressing a button or
  moving a stick makes it the device in use, and pressing a key, clicking, or moving the mouse by 6 pixels
  within a quarter of a second gives that back. A nudge of the table doesn't, nor does the mouse while a
  stick is out of its dead zone. A stick has to go further to leave that zone (0.24) than to be back in it
  (0.18), so one at its edge doesn't switch to and fro. A click takes the aim in any case, and then the
  stick has to go back to its middle before it has it again, so one that is stuck leaves the mouse alone.
  The prompts follow, with the names of the kind of pad it is. Unplugging the one in use pauses the game. It
  is ignored while the window isn't in front.
- **The settings stop the game.** Opened at the oche, they pause the leg or the lesson until they close, with
  the board covered as under the pause menu, so nobody lines up a dart behind them. Then the game goes on with
  the guard on throws a resumed pause has, or with the pause menu when the window lost the focus meanwhile.
- **Focus** (`src/ui/focus.ts`, `focus-grid.ts`). One system moves the focus on every screen, for the arrow
  keys and the pad. It works out what is next from where the controls are, so a new page adds itself
  as a layer and says at most where the focus starts. When a control goes away or its page is drawn anew,
  the focus comes back to the same place, but only if a key or the pad brought it there: after a click
  with the mouse, Enter must not press what now stands where the click was.

**The lesson.** Eleven short steps teach somebody who never threw a dart (`src/core/lesson/lesson.ts`): the
ring, the throw, the sway, the breath, a visit from 501 against the clock, the treble, a bust on purpose,
a double from 40 left, the shop, and a hazard with its answer.

- **The real game.** Its legs are legs of `core/play` with nobody in the other seat, and its shop is the
  run's. Only the setting is fixed: what is left, what is on the counter, the gold and the hazard. The
  lesson watches for what a step asks and knows no rule itself.
- **Nobody gets stuck.** Each step waits for the player, a miss costs nothing, and the hand sways less after
  each. After the first look at the whole sway it is calmer than a run's, and the clock is 25 seconds. In the
  breath's own step, letting go of the key is enough for a new breath. The ring never jumps: the aim and the
  drift of the hand go on from one visit and one leg to the next.
- **No run.** `src/render/guide.ts` lays the lesson over the run's game, which stands at the title
  meanwhile and is told nothing. So the lesson counts for no stats, gold, unlocks or achievements.
- **Offered once.** It is the title's first button for somebody without a run or a profile. Once they left
  it, got to its last card, or began a run, it is the quiet "How to play".
- **First-time hints** (`src/render/first-times.ts`). The first shop, the first hazard that acts and the first
  bust each get a sentence or two, once ever, in the shop's heading or beside the board. A run without hints
  shows none, and they keep for one that has them. The bust's keeps for a leg that ends on a double only.
- **What was seen is in the settings** (`Settings.seen`), not in the profile. A new field there needs no
  migration, and losing it costs no more than reading a line again. It is stored at the next screen or pause,
  never while the player aims, and the settings don't complain if it can't be.
  In the same way they keep which finished run's summary was seen last, one of each kind (`src/render/summaries.ts`).
  A run that ended without it, because the game was closed or the player quit at the last result, opens on it once.
  It counts as seen once it has been up for about 300 ms, and "Main menu" ignores a press until then. Leaving it
  doesn't save the run again unless saving it had failed, and then never over another tab's run.
  A run is known by its ID there, so one whose stand-in number is replaced later doesn't show its summary again.
  The settings aren't in the cloud, so a run finished on one PC shows its summary once on the next one too. So does
  a run that was over before the update: at most one of each kind, once. With storage that keeps nothing new, it
  comes up at every start.
- **The words** are all in `src/ui/lesson-model.ts`, with placeholders for the controls, so a step names the
  player's own keys, buttons or flick, also when they change device in the middle of it. They have to be true:
  `lesson-truth.test.ts` plays the real lesson, well and clumsily, and holds every line against the leg.

**Opponent AI.** For each dart, the AI picks a target from a precomputed checkout table (a search
over all finishes of 3 or fewer darts that prefers stable routes). It then throws with Gaussian
scatter σ, calibrated so that the scoring and finishing stats match measured treble and double
hit rates. The simulator fits σ.

**The cast.** An opponent on the ladder is a character from the cast
(`src/core/content/cast.ts`) at the average and checkout rate of the leg. The character is data: a name, a role, a habit or none, the parts and colours of a
portrait, and lines for a good visit, a bust and the end of a leg. The UI draws the portrait as SVG
(`src/ui/portrait.ts`). The renderer picks the line (`src/render/banter.ts`) from the page's seed
with a generator of its own, so banter never moves a dart. The voices are described in
[art-direction.md](art-direction.md#writing-tone).

The ladder refers to a character by ID, which never changes, so names, drawings and habits can. In a
save, every leg stores who is on it, on its cards or as its one opponent. So people can move to other
venues, get another habit or lose one, and new ones can join, and a saved leg goes on against the
person it started with. **A new regular** is one entry in the cast and their ID in a venue's `regulars`.
**A new boss** is an entry with a house rule, and their ID on a leg. Removing one needs a new save
version and a migration (`src/core/run/save.ts`).

Saves up to version 10 were made on a ladder of nine legs. Version 11 has the opponent of a leg without
cards, and the migration gives such a leg the person the old ladder had there. A run in play goes on up
the longer ladder from the leg it is at. A run won or lost keeps the ladder it ended on for its summary.

## Milestones

The milestones and tasks, with acceptance criteria, are in [roadmap.md](roadmap.md).

## Risks

| Risk                                      | Mitigation                                                                               |
| ----------------------------------------- | ---------------------------------------------------------------------------------------- |
| Throwing feels random rather than skilful | Readable, smooth sway, with scatter small compared with sway. M1 tests exactly this.     |
| Effect interactions get buggy             | One pipeline with explicit priorities, plus property tests and sims over random builds   |
| Balance drift                             | The headless simulator from M2.T9 on, and a seeded replay for every bug report           |
| Reads as a clone                          | Our own setting, cast, art direction, UI language, and the names and copy of all content |
| Scope creep                               | Multiplayer, career and modding stay out of v1                                           |
