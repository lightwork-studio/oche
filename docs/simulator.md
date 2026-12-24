# The balance simulator

`pnpm sim` plays the game headless with a bot, to see how hard it is and what everything in it is
worth. The code is in `src/sim/`. It reports numbers and changes none.

| Command                                             | What it does                                                              |
| --------------------------------------------------- | ------------------------------------------------------------------------- |
| `pnpm sim --runs 1000`                              | Plays whole runs at every skill and reports how far they get              |
| `pnpm sim --outliers 130000`                        | Finds what is too strong or too weak ([below](#the-outlier-report))       |
| `pnpm sim --form 100000`                            | Shows how well and how fast each bot throws on its own                    |
| `pnpm sim --form 100000 --with last-call`           | The same with upgrades, twists or hazards in force, by their IDs          |
| `pnpm sim --outliers 40000 --hurry 1.33`            | Any of these with a bot that hurries more or less                         |
| `pnpm sim --form 1500 --skill 3 --throws log.jsonl` | Writes a bot's throws to a [throw log](#fitting-the-bot-to-a-real-person) |
| `pnpm sim --runs 1000 --skill 4 --style handful`    | Plays with another [starting style](#the-styles)                          |
| `pnpm sim --runs 1000 --skill 4 --tier tuesday`     | Plays on one of the [league nights](#the-nights)                          |
| `pnpm sim --fit log.jsonl`                          | Finds the bot that throws like whoever made a throw log                   |
| `pnpm sim --replay <seed> --skill 3`                | Plays one run again, for example one that threw an error                  |

`--profile new` plays the runs with a new player's upgrades. `--style` takes a starting style's ID,
whether or not that player would have it open, and goes with `--outliers` and `--replay` too. Without
it the bots play the first one, the plain _House Darts_. `--tier` takes a night's ID and goes with whole
runs and `--replay`. Without it the bots play the ladder as it is written and the first lost leg ends the
run, as every report before the nights did. The outlier report refuses it: it plays single legs
against a rival as strong as the bot, whatever the night. Every command gives the same numbers for the same `--seed`, however many
worker threads it uses.
`--bot quick` plays any of them but `--fit` with the older bot. `pnpm sim --help` lists every option.

## The two bots

Both see the reticle sway and click through the game's own throw model. They share a skill's target
choice, shopping and card picks (`policy.ts`).

- **The human bot** (`human.ts`, the default) throws at a person's pace. It looks at its bed, moves the
  mouse there, steers against the sway, holds its breath, waits for a good moment and clicks. It
  hurries when the clock runs down, and now and then loses a dart to it.
- **The quick bot** (`bot.ts`) points at its bed at once and throws after 0.3 to 1.5 seconds. It hardly
  notices the clock, a dragging aim or the lights. It is kept to compare old numbers with new ones.

**Habits and house rules.** The human bot has read the card and the HUD, and plays by them
(`answers.ts`): it leaves a copycat a poor number, throws a dart at the unlucky one or at the double
somebody holds out for, and spreads its darts when two in a number feed the rival. It knows nothing the
screen doesn't say. Neither bot aims for points at a number that is shut. The quick bot does nothing
else about them. `quirk-answers.test.ts` holds each answer to at least 5 more legs in 100 than the same
bot wins without it. _Last Orders_ needs none: it asks for trebles, and the bot feels its clock.

## The human bot's throw

The comment at the top of `human.ts` describes a dart step by step, and `HumanThrow` documents every
number. In short:

| Skill                             | 1     | 2        | 3        | 4       | 5       |
| --------------------------------- | ----- | -------- | -------- | ------- | ------- |
| Median look at a new bed (ms)     | 2010  | 1800     | 1520     | 1620    | 1640    |
| Spread of the look (log-normal)   | 0.42  | 0.38     | 0.34     | 0.30    | 0.26    |
| Aim error per axis (mm)           | 30.8  | 18.8     | 13.3     | 10.6    | 9.15    |
| Share of the drift it steers back | 0.25  | 0.35     | 0.45     | 0.50    | 0.55    |
| Least time watching the sway (ms) | 500   | 480      | 460      | 400     | 350     |
| Clicks within (mm)                | 11    | 8        | 6.5      | 5       | 4.5     |
| Reaction (ms)                     | 260   | 230      | 210      | 190     | 175     |
| Share of the reaction it foresees | 0     | 0.15     | 0.40     | 0.65    | 0.80    |
| Breath                            | early | watching | watching | sharing | sharing |
| Hurries below, for each dart (ms) | 4800  | 4400     | 4000     | 3600    | 3300    |
| Chance that its mind wanders      | 2%    | 1.5%     | 1%       | 0.6%    | 0.4%    |
| Share of a moving bed's lead      | 0.30  | 0.45     | 0.60     | 0.75    | 0.85    |
| Time to find a moved number (ms)  | 1100  | 900      | 750      | 600     | 500     |

### What it is set by

These are its results alone at a plain board, from 501, over 20,000 darts a skill (`--form 20000`):

| Skill | Three-dart average | Checkout rate | Seconds a dart | 8 darts in 10 take | Darts lost to the clock |
| ----- | ------------------ | ------------- | -------------- | ------------------ | ----------------------- |
| 1     | 26.8               | 5.8%          | 3.09           | 2.1–4.3 s          | 0.37%                   |
| 2     | 40.8               | 12.6%         | 2.79           | 1.9–3.8 s          | 0.20%                   |
| 3     | 54.2               | 19.6%         | 2.49           | 1.7–3.4 s          | 0.08%                   |
| 4     | 67.3               | 25.5%         | 2.35           | 1.7–3.1 s          | 0.04%                   |
| 5     | 75.9               | 31.3%         | 2.26           | 1.7–2.9 s          | 0.01%                   |

The average and the pace are targets the numbers were tuned to. The checkout rate wasn't tuned: it
follows from the rest. Compared with real darts:

- **Averages.** The targets are the quick bot's own averages, so that old and new reports can be
  compared. A [guide for players](https://dartsweb.pages.dev/articles/how-to-improve-your-darts-average)
  gives 30–45 for a beginner, 45–55 for a pub player, 55–70 for a league player and 70–85 for an
  advanced amateur. So skill 1 is a first-timer, 2 a beginner, 3 a pub player, 4 a league player and 5
  an advanced amateur. The guide names no source for its ranges.
- **Checkout rates.** In a [study of 16 professionals](https://arxiv.org/abs/2302.10750), 40% of the
  darts at a double hit it, and 41% of those at the treble 20. Skill 5, well below a professional,
  finishes with 31% of its darts at a finish. We found no measured rate for amateurs.
- **Pace.** The target is a guess: about 2.5 seconds of aiming at skill 3. For scale, the slowest
  thrower of a Premier League season was [reported](https://www.pdc.tv/node/16853) to take just under
  10 seconds a visit, about 3.3 seconds a dart. We saw only a summary of that report. A real visit
  also includes taking up the next dart, which the game doesn't ask for.
- **Steering.** A person makes about two or three corrections a second when following a moving target
  ([study](https://elifesciences.org/articles/40145)), so the bot corrects every 380 ms.

**Everything else is a guess**: how the time splits into looking and watching, the breath habits, how
much a short clock hurries and worsens a throw, the wandering mind, and what the dark, smoke, a moving
board and moved numbers cost. A person's throws would settle most of these.

### Fitting the bot to a real person

A throw log is a text file with one line of JSON for each dart, after a line that names the format
(`throw-log.ts` documents the fields):

```json
{"format":"oche-throws","version":1}
{"leg":0,"visit":0,"dart":0,"left":501,"visitMs":15000,"clockMs":15000,"stillMs":1333,"aimMs":2249,"breathMs":583,"aim":{"x":7.75,"y":114.84},"reticle":{"x":3.34,"y":113.37},"landing":{"x":6.39,"y":110.79},"ring":"single","segment":20,"lost":false}
```

It holds nothing about the person. The game doesn't record one yet. When it does, it can feed the
`ThrowRecorder` the bots already use with each step of play.

`pnpm sim --fit <file>` takes the skill whose darts land most like the log's and then changes three of
its numbers until a simulated log reads the same: the look (from the time before the mouse moves), the
tolerance (from there to the click) and the aim error (from where the darts land). It needs at least
100 darts thrown with more than 180 left. From 1,500 darts of a made-up player it finds the look and
the aim error again to within about 10%.

**It can't always tell the tolerance.** A steady hand is inside a wide tolerance the first time it looks,
so a wider one changes nothing. At skills 4 and 5 that starts at 4 to 5 mm, about their own tolerance. So
the fit also finds the narrowest and the widest tolerance that match the log's pace, and prints them. When the
widest is more than twice the narrowest it says "THE LOG CAN'T TELL THE TOLERANCE" and takes the nearest
skill's own, or the nearest to it that matches. Otherwise it found 2, 3 and 5 mm again to within 20%, and
so with 9 mm at skills 1 to 3, where it can sometimes tell and sometimes not. `fit.test.ts` checks 2 and
5 mm at skill 3, and 3, 5 and 9 mm at skills 4 and 5. What works through the tolerance, like Sticky Floor,
is only as sure as this.

The other numbers stay the nearest skill's. So the tolerance stands for everything that makes someone
wait: a person who settles slowly comes out as a fussier one with the same pace.

**When it says "DON'T USE THIS FIT"**, a reading is still more than 6% off, or the mouse is never still,
so that the log can't tell looking from watching. The command then exits with 1. A short log is allowed a
little more for its pace, and so is one that can't tell the tolerance. A hand that trembles by
a millimetre or two does no harm: a mouse counts as moving once it is 6 mm away (`MOVED_MM` in
`throw-log.ts`).

## The styles

What the four starting styles (`src/core/content/styles.ts`) are worth to the human bot, with
everything unlocked and the seed `oche`:

| Style            | Runs won, skill 4 | Legs a run | Runs won, skill 5 | Legs a run | Runs won, skill 3 | Legs a run |
| ---------------- | ----------------- | ---------- | ----------------- | ---------- | ----------------- | ---------- |
| House Darts      | 5.6%              | 6.6        | 20.7%             | 8.6        | 0.0%              | 3.3        |
| The Old Pair     | 5.9%              | 6.2        | 20.0%             | 8.5        | 0.0%              | 3.1        |
| The Handful      | 4.2%              | 5.8        | 24.0%             | 8.9        | 0.7%              | 4.2        |
| The All-Weathers | 4.6%              | 6.4        | 15.7%             | 8.4        | 0.0%              | 3.7        |

1,000 runs a style at skill 4 and 300 at the others (`pnpm sim --runs 1000 --skill 4 --style <id>`).
"Legs a run" is the legs won. The standard error of a win rate is about 0.7 points at skill 4 and 2.3
at skill 5.

- **The target** is runs won within 10 points of each other at skill 4. So few runs are won there that
  this hardly tells the styles apart, so they were also set to win about as many legs.
- **They play differently.** At skill 4 the Handful loses 932 darts to the clock in its 1,000 runs, the
  House Darts 275, the All-Weathers 149 and the Old Pair 72. The Handful
  wins the most at skill 5, so its fourth dart seems worth most to a quick and sure hand. That the
  Old Pair suits a player who takes their time is a guess: nothing here measures it.
- **For the balance task (M4.T7):** two of the three styles a player has to unlock don't beat the one they
  start with. At skill 4 the Handful and the All-Weathers win fewer runs than the House Darts, and the
  Old Pair about as many. Different is enough for a style, but an unlock should feel like more than that.
- What the clock costs is a guess of the bot's ([below](#the-outlier-report)), so the Handful is the
  one to look at again once the bot is fitted to real throws.
- A balance pass that moves the ladder or an upgrade can move the styles apart: play this table again
  after one.

## The nights

What the three league nights (`src/core/content/tiers.ts`) are to the human bot, with the _House Darts_,
everything unlocked and the seed `oche`: 300 runs a skill on each (`pnpm sim --runs 300 --tier <id>`).

Runs won:

| Night    | Skill 1 | Skill 2 | Skill 3 | Skill 4 | Skill 5 |
| -------- | ------- | ------- | ------- | ------- | ------- |
| Tuesday  | 0.0%    | 0.0%    | 9.0%    | 58.0%   | 86.3%   |
| Thursday | 0.0%    | 0.0%    | 0.3%    | 16.3%   | 48.3%   |
| Saturday | 0.0%    | 0.0%    | 0.0%    | 2.0%    | 12.7%   |

Legs won a run:

| Night    | Skill 1 | Skill 2 | Skill 3 | Skill 4 | Skill 5 |
| -------- | ------- | ------- | ------- | ------- | ------- |
| Tuesday  | 1.5     | 4.1     | 8.3     | 11.7    | 12.7    |
| Thursday | 0.7     | 2.1     | 5.0     | 8.8     | 10.9    |
| Saturday | 0.3     | 0.9     | 2.6     | 5.3     | 7.1     |

Run score with the night's factor, on average:

| Night    | Skill 1 | Skill 2 | Skill 3 | Skill 4 | Skill 5 |
| -------- | ------- | ------- | ------- | ------- | ------- |
| Tuesday  | 2,074   | 5,202   | 10,468  | 14,891  | 16,278  |
| Thursday | 2,086   | 4,680   | 10,077  | 17,378  | 21,620  |
| Saturday | 2,466   | 4,625   | 9,907   | 18,666  | 24,700  |

Won runs that used a spare leg:

| Night    | Skill 1 | Skill 2 | Skill 3  | Skill 4    | Skill 5    |
| -------- | ------- | ------- | -------- | ---------- | ---------- |
| Tuesday  | 0 of 0  | 0 of 0  | 24 of 27 | 129 of 174 | 123 of 259 |
| Thursday | 0 of 0  | 0 of 0  | 1 of 1   | 34 of 49   | 83 of 145  |
| Saturday | 0 of 0  | 0 of 0  | 0 of 0   | 0 of 6     | 0 of 38    |

- **The spare legs do most of it.** On the Thursday the ladder is the one of the plain report, where the
  first loss is the last, and yet the win rate is about three times that of the _House Darts_
  [above](#the-styles) at skill 4, and more than twice at skill 5.
- **A harder night pays more from skill 4 on.** At skills 2 and 3 the gentler one does, since a run there
  gets so much further. At skill 1 a run is over so soon that it hardly matters. That is how the factors
  were picked: with ×2 the Saturday was worth less than the Thursday at every skill. They and the
  strengths are first values, and M4.T7 balances them.
- A bot at skill 1 wins fewer than half of its first legs even on the Tuesday.
- The standard error of a win rate is up to 2.9 points.
- **The hints change nothing here.** The bot always knows its checkouts, so what playing without them costs
  a person isn't known, and their ×1.25 is a guess.

## The outlier report

`pnpm sim --outliers <legs>` says what each upgrade, level, set, twist, habit, house rule and hazard is
worth in legs won, at each skill, and flags what stands out. It joins the usual report, in the summary and in the
JSON file.

**Dealt legs.** Runs answer this badly. An upgrade bought late shows up only in runs that got far, and
the bot buys good upgrades next to other good ones. So the report plays single legs with everything
drawn at random (`dealt.ts`): the leg of the ladder, the upgrades and their levels, the twist, the
hazards, the rival's habit or house rule, and whether set bonuses work. A house rule can be on any leg here,
but has no twist beside it. It deals from everything, whatever the `--profile`. Every leg is played with
the `--style` given, so a report for each says whether an upgrade or a hazard is out of line for one of
them only. Nobody has to survive to be
counted. The rival is as strong as the bot, so about half the legs are won and a difference has room to
show both ways.

**Lift.** One linear fit for each skill over all its legs (`regression.ts`) gives how many more legs in
100 are won with a thing than without it, everything else being equal, with a standard error that is
right for wins and losses. An upgrade is measured at level 1 against an empty slot, a further level
against the one below, and a set bonus against the same cards without it.

A habit or a house rule is measured with the bot's answer to it, against the same rival without one. So a
habit can win legs, and mostly does: it is there to be used against its owner.

A hazard troubles both players, so its lift is what it costs the bot less what it costs the rival. One
that hits the rival harder comes out as a gain, however much it spoils the bot's darts.

**The rule.** A thing is flagged when it is more than 4 legs in 100 **and** more than 4 standard errors
from the middle (the median) of its group: the upgrades of its rarity, the further levels, the small
sets, the full sets, the twists, the habits, the house rules or the hazards. An upgrade is then TOO
STRONG or TOO WEAK. Anything a leg is played under is meant to cost legs, so it is TOO MILD or TOO HARSH. It is also flagged by the same two limits
when it works the wrong way round: an upgrade that loses legs or a hazard that wins them. With about 90
things at 5 skills, 4 standard errors keep chance flags to well under one a report. The rule is
`FAR_POINTS` and `SURE` in `outliers.ts`.

**The check on itself.** Upgrades and twists that only pay gold can't change a dart, so their true lift
is 0. They stay out of the medians and are never flagged. The report shows how far they scatter, in
standard errors: about 1 means its uncertainty can be trusted. In a large report it comes out higher at
skill 5 (1.6), because the fit adds lifts up and cards that work together are worth more than their
sum. A card dealt from their trait that doesn't help them then looks a little worse than nothing: Same
Again and Crowd Pleaser, gold cards of the bull trait, show about −2. So take a lift as right to within
about 3 legs in 100, whatever its standard error. The rule's 4 leave room for that. It says how well the
lift of _this bot_ is known, not how well the bot stands for a person.

**What works on the clock is much less sure than that.** Last Call, Closing Time, a boss's clock and the Gold Watch
work through the bot's hurry, and its three numbers (when it starts to hurry, how much worse it aims
then, how wrong it is about the time left) are guesses. With a third less or more of all three
(`--hurry 0.67` and `--hurry 1.33`, 40,000 legs a skill, standard errors about 1), they come out as:

| Skills 1–5   | A third less                     | As it is set                        | A third more                          |
| ------------ | -------------------------------- | ----------------------------------- | ------------------------------------- |
| Last Call    | −9.6 / −7.9 / −1.8 / −3.3 / +0.3 | −18.1 / −14.6 / −6.9 / −3.6 / −1.1  | −19.7 / −20.4 / −14.4 / −7.9 / −3.7   |
| Closing Time | −7.2 / −2.3 / −3.4 / −3.2 / −3.5 | −16.1 / −13.8 / −10.6 / −5.0 / −3.8 | −17.9 / −18.6 / −17.6 / −12.8 / −10.2 |
| Gold Watch   | +2.0 / −0.5 / +1.7 / −0.4 / +0.5 | +3.2 / +1.5 / +2.3 / +0.3 / +0.1    | +11.1 / +6.2 / +5.3 / +0.7 / +1.0     |

**So don't tune these on the simulator alone before it is fitted to real throws.** The report marks them
with `~`.

**How many legs.** Nothing 4 legs in 100 out can hide once the standard error is 1 or less. The report
works out how many legs that takes for each kind, and marks every number that isn't there yet with
`?`. About 50,000 legs a skill settle habits and house rules, 60,000 twists and further levels, 75,000
small sets, 120,000 upgrades and 130,000 hazards. Full sets would need about 270,000. A report of 4,000 finds only the worst outliers.

**What it can't say.**

- A dealt leg has no shop, so a thing's price and what its gold buys later don't count. Upgrades that
  pay gold have to be judged by whole runs (`--runs`).
- The lift is against an even rival, the most a thing can matter. On a leg that is nearly won or
  lost anyway it matters less.
- It is an average over the cases a thing is dealt with. An upgrade that is only strong next to one
  other doesn't stand out.
- It is only as right as the bot. See what is guessed above.
- A hazard that no venue draws is not dealt. The report names it.
