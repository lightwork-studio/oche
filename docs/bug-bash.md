# Bug hunt before 1.0

What the hunt for M6.T3 found, on 2026-12-24, in the game as it is with the daily run (`a6b4f37`). Three parts were played and probed separately: the **rules** (R),
the **game as it is played** in the browser (G), and **everything around it** (S): saves, settings, the desktop app, sound and the production build. No run got stuck in any of them,
none came out differently after a reload, and there is no P0 or P1. What the priorities mean is in [review-and-merge.md](review-and-merge.md). M6.T4 has to fix
the P0 to P2. The P3 are fixed on the same branch, and each fix marks its bug here with the number of its pull request.
There is no S13: it was G6, found a second time.

| Bug         | Priority | What is wrong                                                                                   | Fixed in |
| ----------- | -------- | ----------------------------------------------------------------------------------------------- | -------- |
| [R1](#r1)   | P2       | Paying for the next level of a bull upgrade can change nothing, or make the 25 narrower         | #47      |
| [R2](#r2)   | P3       | A miss is a bust when you have 1 left and the 1 is shut                                         | #52      |
| [R3](#r3)   | P3       | The game says "Wise to you for a visit" though the Copycat copied nothing                       | #52      |
| [R4](#r4)   | P3       | Some trebles score 1 point too few                                                              | #52      |
| [R5](#r5)   | P3       | Leaving a run in the middle of a visit counts darts and points of the unfinished visit          | #52      |
| [R6](#r6)   | P3       | "Score 4,000 points" unlocks on points that the next dart takes back                            | #52      |
| [G1](#g1)   | P2       | The visit clock runs on while the settings are open over a leg                                  | #46      |
| [G2](#g2)   | P2       | A finished run's summary is lost if the player reloads or quits at the last result card         | #50      |
| [G3](#g3)   | P3       | "Legs" on the scoreboard and the result card forgets the leg just lost                          | #51      |
| [G4](#g4)   | P3       | Enter does nothing on a leg's result card                                                       | #51      |
| [G5](#g5)   | P3       | The pause menu says "In the shop" over a result card                                            | #51      |
| [G6](#g6)   | P3       | Large numbers are written in two ways                                                           | #51      |
| [G7](#g7)   | P3       | Achievement names with a comma read as two in the summary                                       | #51      |
| [G8](#g8)   | P3       | In a squarer or tall window with larger text, the shop's Continue and Reroll are off the screen | open     |
| [G9](#g9)   | P3       | Values in the record book break over two or three lines with the largest text                   | open     |
| [G10](#g10) | P3       | Hazard notes cover the player's hand in a small window with the largest text                    | open     |
| [S1](#s1)   | P2       | A throttle, pedals or an old joystick moves the menus and the aim by itself                     | #49      |
| [S2](#s2)   | P2       | The desktop tests sometimes hang or fail (issue 24)                                             | #53      |
| [S3](#s3)   | P3       | One run can get two numbers, and counts twice (issue 43)                                        | #54      |
| [S4](#s4)   | P3       | One window alone can count a run twice                                                          | #54      |
| [S5](#s5)   | P3       | Settings from a newer version are lost without a word                                           | open     |
| [S6](#s6)   | P3       | Two tabs undo each other's settings                                                             | open     |
| [S7](#s7)   | P2       | A second tab starts a new run over the first tab's without asking                               | open     |
| [S8](#s8)   | P3       | Resume works while the picture is gone                                                          | open     |
| [S9](#s9)   | P3       | The page stays black until everything has loaded                                                | open     |
| [S10](#s10) | P3       | Without WebGL the player reads an error of the 3D library                                       | open     |
| [S11](#s11) | P3       | Two crashes end the game, however long it ran well in between                                   | open     |
| [S12](#s12) | P3       | The question before a reset doesn't fit most cases                                              | open     |
| [S14](#s14) | P3       | A double click on something "on tap" buys it twice                                              | open     |
| [S15](#s15) | P3       | A unit test leaves a folder behind at every run                                                 | #53      |

## The rules

Found without a browser, by comparing the game with a second model of the rules after every dart.

<a id="r1"></a>

### R1. Paying for the next level of a bull upgrade can change nothing, or make the 25 narrower

**How to reproduce.** Build the board from the style's gear and the upgrades owned, and measure the rings.

| Style            | Owned                           | Level bought         | Width of the 25, before and after | Expected from the text |
| ---------------- | ------------------------------- | -------------------- | --------------------------------- | ---------------------- |
| The Old Pair     | Bullseye Lens 1                 | Dinner Plate 2 to 3  | 40.3 mm, 40.3 mm                  | 46.4 mm                |
| The Old Pair     | Bullseye Lens 1, Old Faithful 1 | Dinner Plate 1 to 2  | 38.2 mm, 38.2 mm                  | 45.0 mm                |
| The Old Pair     | Dinner Plate 1, Old Faithful 3  | Bullseye Lens 1 to 2 | 36.5 mm, 33.0 mm                  | 41.1 mm                |
| House Darts      | Bullseye Lens 3, Old Faithful 2 | Dinner Plate 2 to 3  | 39.6 mm, 39.6 mm                  | 45.6 mm                |
| The All-Weathers | Bullseye Lens 2, Old Faithful 2 | Dinner Plate 2 to 3  | 39.5 mm, 39.5 mm                  | 45.4 mm                |

**What happens.** The bull and the 25 together stop at a radius of 57.45 mm. Once they are there, a higher Dinner Plate does
nothing at all, and level 3 costs 40 gold. A higher Bullseye Lens or Old Faithful widens the bull and takes that from the 25,
which gets narrower although both cards say it gets wider. Measured was every set of ring upgrades that fits the slots, at
every level, for all four styles (24,166 builds). The 25 falls short of its text in more than 2,700 level raises. Lodestone Tips is left out of the count. The Old Pair meets it
most, already with two upgrades.

**What should happen.** Dinner Plate 3: "your outer bull is 130% wider". Bullseye Lens 2: "your bull is 75% wider and your outer
bull 35%". `docs/plan.md:279`: "every upgrade has to change something with every style and beside the others".

**Cause.** `resolveRings` in `src/core/board/geometry.ts:211-222` caps both edges at `innerBedMiddle`. The test "on the widest
rings the other upgrades make" in `src/core/content/styles-upgrades.test.ts` adds a whole upgrade at its top level. The test
for single levels has no other upgrades beside it, so neither sees this.

**A first purchase can do it too.** With The Old Pair, Dinner Plate 1 and Bullseye Lens 2, buying Old Faithful 1 narrows the 25 from 37.4 mm
to 35.0 mm, though its card says that every ring gets 12% wider. That is so, or the 25 stays as it is, in 178 of 13,041 first purchases.

**Idea for the fix.** Give the bull and the 25 more room, or share the room between them so that neither a purchase nor a raise
ever narrows either one. Otherwise the shop should not sell an upgrade or a level that changes nothing. Test: for every style and
every set of ring upgrades that fits, each first purchase and each level raise makes no ring it names narrower and at least one
wider.

<a id="r2"></a>

### R2. A miss is a bust when you have 1 left and the 1 is shut

**How to reproduce.**

- Tuesday, twist Any Way Home, a rival with the habit Shuts Up Shop. With 3 left, hit single 1 twice, which leaves 1 and shuts
  the 1. In your next visit, throw past the board.
- Or: own Wild Double, play a leg under the house rule Closed for Inspection, get to 1 left, wait until the quarter with the 1
  is shut, and throw past the board.
- In the core: `scoreDart(1, miss, false, false)` returns a bust, `one-left`.

**What happens.** The dart scores 0 and the score stays at 1, but it counts as a bust. The visit is over after one dart, and the
crowd drops by 25 (100 to 75 in the first case) instead of by 10. The streak ends and a bust goes into the stats. A dart in any
shut number does the same. With the 1 open, the same miss is only a miss, and the visit goes on.

**What should happen.** A dart that scores nothing can't bust. The comment on `shutOut` (`src/core/content/quirks.ts:378-381`) says
so of a dart in a shut number: "It can't bust either".

**Cause.** `src/core/match/rules.ts:122` busts whenever 1 is left and `canLeaveOne` is false, even if the player was on 1 before the
dart. `canLeaveOne` turns false when the 1 shuts.

**Idea for the fix.** Bust with `one-left` only if the dart scored something. Test: on 1 with the 1 shut, a miss and a dart in a shut
number are both scored as 0, and the visit goes on.

<a id="r3"></a>

### R3. The game says "Wise to you for a visit" though the Copycat copied nothing

**How to reproduce.** Play a leg against a rival with the habit Copycat. Let them start a visit on a score they go out from, for
example 150, after your last dart hit the 16. They go for the finish and never aim at the 16. When their visit ends, the
HUD says "Wise to you for a visit", and they ignore your number in the next one.

**What happens.** The rival uses up the copying visit without copying. In a test of 1,980 rival legs, that was 161 of 864 visits with a
number to copy. In 360 whole runs it was 23 of 369.

**What should happen.** The card: "Every other visit, when playing for score, throws at whatever number your last dart hit." The code's
own description (`src/core/content/quirks.ts:68-80`): wise from the end of a visit "in which the rival copied them", and "once
they have, they are wise to it for the next one".

**Cause.** `copycat.onVisitEnd` (`src/core/content/quirks.ts:106-109`) turns wise after every rival visit in which there was a number
to copy. It doesn't check whether they followed it.

**Idea for the fix.** Turn wise only if the rival threw at the number because of the habit in that visit. Test: a rival who goes for a finish all visit is not
wise afterwards, and one who copied is.

<a id="r4"></a>

### R4. Some trebles score 1 point too few

**How to reproduce.** Level 1 upgrades unless a level is given.

| Owned                                               | Dart | Counts | Should count                    |
| --------------------------------------------------- | ---- | ------ | ------------------------------- |
| Brass Barrels, Fast Start, more than 300 left       | T19  | 85     | 57 × 1.2 × 1.25 = 85.5, so 86   |
| Brass Barrels 2, Top Shelf Only, more than 170 left | T6   | 31     | 18 × 1.25 × 1.4 = 31.5, so 32   |
| Needle Point, Top Shelf Only, more than 170 left    | T5   | 31     | 15 × 1.5 × 1.4 = 31.5, so 32    |
| Needle Point and the Treble Club bonus for four     | T20  | 103    | 60 × 1.5 × 1.15 = 103.5, so 104 |

**What happens.** A product that is exactly a half is sometimes rounded down, because the factors are multiplied as floating point
numbers and end up just under the half. The same slip is in the rewards. A T20 at streak 1 and crowd 38 adds 103 to the run's
score instead of 104. A checkout from 75 at crowd 82 pays 45 gold instead of 46.

It hit 153 darts in 3,840 runs. The run score was 1 short about 1,800 times. The hint, the HUD and the match all use the same
wrong number, so nothing contradicts itself on screen.

**What should happen.** `src/core/effects/pipeline.ts:47`: "to the nearest whole number, halves rounding up".

**Cause.** `wholeScore` in `src/core/effects/pipeline.ts:200` calls `Math.round` on the raw product. Lines 294, 446 and 447 use it.

**Idea for the fix.** Remove the floating point noise before rounding, for example by rounding to six decimals first. Test with the
exact fractions above. Several tests in `upgrade-combos.test.ts` work out what they expect with the same `Math.round` product,
so they can't see this.

<a id="r5"></a>

### R5. Leaving a run in the middle of a visit counts darts and points of the unfinished visit

**How to reproduce.** New profile, Tuesday, seed `left-1`. Hit T20 and S20, then start a new run before the third dart. Look at the
lifetime stats.

**What happens.** They show 2 darts, 80 points, an average of 120 and 0 trebles. So the darts and points of the open visit count, but
its treble doesn't. After a third dart, a T20, everything agrees: 3 darts, 140 points, 2 trebles, one ton. In three long
profiles, it happened in 25 of 93 runs left during a leg.

**What should happen.** 0 darts and 0 points. `docs/plan.md:474`: "A leg the player leaves for a new run counts its finished visits".

**Cause.** `recordLeg` (`src/core/run/tally.ts:143-144`) takes `darts` and `scored` from `legStats`, which counts the visit being thrown
(`src/core/match/stats.ts:23-25`). All the other numbers come from the finished visits.

**Idea for the fix.** Add up `darts` and `scored` from the finished visits as well. Test: a leg left after one or two darts adds nothing.

<a id="r6"></a>

### R6. "Score 4,000 points" unlocks on points that the next dart takes back

**How to reproduce.** Start with a profile of 3,501 lifetime points. In the first leg, get to 22 left (3,980 points in
all). Hit single 20, which leaves 2 and makes 4,000. Bust with the next dart.

**What happens.** Same Again unlocks on the single 20. The bust then puts the score back to 22 and the total back to 3,980, but the
unlock stays.

**What should happen.** The unlock comes when 4,000 points are really scored. The comment at `src/core/meta/profile.ts:457-460` says of what
is counted during a leg: "Nothing it counts for could be taken back". A bust does take it back.

**Cause and fix.** As in [R5](#r5). With points counted by finished visits, the unlock waits for the end of the visit. Test: the dart that reaches
4,000, followed by a bust, unlocks nothing.

## The game as it is played

"Largest" and "Large" are the text sizes in the settings. A scenario opens in the test build with `?scenario=<name>&seed=1`.

<a id="g1"></a>

### G1. The visit clock runs on while the settings are open over a leg

- **Reproduce:** Start any run. On your own visit, press the gear in the corner and leave the settings open for 15 seconds, for example on the Controls page.
- **Happens:** The clock runs down behind the panel. The visit ends as MISS, MISS, MISS, "Out of time", and the opponent throws. With the panel left open, the opponent went from 501 to 452 in 45 seconds while the player couldn't throw. The panel also covers the notes on the right.
- **Should:** Changing a setting shouldn't cost a visit. The same panel opened from the pause menu stops the game.
- **Plan:** It doesn't mention this. A comment at `src/ui/hud.ts:107` says the settings can be open "over a leg that goes on", so it may be on purpose. If so, this needs a decision.
- **Cause:** `src/render/throw-scene.ts:496` only shuts the oche to input while the settings are open. The game still steps.
- **Fix idea:** Pause the run when the gear opens the settings in a leg, and go on when they close. The lesson should do the same.
- **Test:** Open the gear on a visit, advance 16 seconds, and expect the same clock, darts and scores.

<a id="g2"></a>

### G2. A finished run's summary is lost if the player reloads or quits at the last result card

- **Reproduce:** Finish a run, won or lost. On the last result card ("Finish run" or "Run over"), reload the page. Or press Escape and choose Quit to menu.
- **Happens:** The title comes up with no Continue. The summary, with the run score, the unlocks and the achievements, can't be reached any more. The record book does count the run. Seen after a won League Final and after lost runs, both by reload and by quitting.
- **Should:** The player should still get the summary, at least once. A won leg in mid-run does come back after a reload, as the shop.
- **Cause:** `canContinue` at `src/render/run-scene.ts:604` needs a run that is still `playing`, and a page always starts on the title (`src/render/run-scene.ts:305`).
- **Fix idea:** Quit to menu at a finished run goes to the summary first. A loaded run that is over, and whose summary wasn't shown, opens on it.
- **Test:** For a won and a lost run, reload and quit at the last result card, and expect the summary.

<a id="g3"></a>

### G3. "Legs" on the scoreboard and the result card forgets the leg just lost

- **Reproduce:** On Tuesday Night, lose leg 1, play it again on the spare leg and win.
- **Happens:** The first card says "Legs 0 – 1". The replay starts at "Legs 0" for both, and its card says "Legs 1 – 0". Losing the same leg twice says "0 – 1" both times. In a run the line can only ever be 1 – 0 or 0 – 1, and the scoreboard says "Legs 0" through every leg.
- **Should:** Count the tries against this opponent, count the run, or leave the line out in a run.
- **Cause:** The count is the play's own record, which starts anew with each leg: `src/ui/hud-model.ts:627` and `:1181`.
- **Test:** The result card's text after a lost and replayed leg.

<a id="g4"></a>

### G4. Enter does nothing on a leg's result card

- **Reproduce:** Win or lose a leg with the mouse as the last device used. Wait a second, then press Enter or Space.
- **Happens:** Nothing. The button hasn't got the focus, and the first Tab goes to the gear. The shop, the opponent choice, the boss and the starting styles can all be passed with keys alone. With a gamepad, A works here.
- **Should:** Enter presses the card's only button, after the usual guard time. By the plan's rules for the focus, a click with the mouse must not leave it on what now stands under the pointer, so the button can't simply take it.
- **Cause:** The shop and the boss's card take the key to go on themselves (`onward`, `src/ui/shop-panel.ts:142` and `src/ui/hud.ts:453`). The result card (`src/ui/hud.ts:240`) doesn't.
- **Test:** Enter at the result card leads to the shop, and a press inside the guard time doesn't.

<a id="g5"></a>

### G5. The pause menu says "In the shop" over a result card

- **Reproduce:** Win leg 1 and press Escape while the result card is up.
- **Happens:** "In the shop, before leg 2 of 13 at The Back Room.", with the "Leg won" card still behind it.
- **Should:** Say that leg 1 is won, or name the leg just played.
- **Cause:** `whereOf` at `src/ui/hud-model.ts:819` asks only whether the run has a shop, and it has one as soon as the leg is won.
- **Test:** The pause line at a won leg's result card.

<a id="g6"></a>

### G6. Large numbers are written in two ways

- **Reproduce:** Compare an ordinary run's summary with a daily run's, or with the record book.
- **Happens:** The ordinary summary says "Points 5567" and "Run score 17397". The daily summary says "6,240" and "9,360", and the record book "17,760".
- **Should:** Write them one way everywhere, with the comma.
- **Cause:** `scoreRows` at `src/ui/night-model.ts:89` writes plain numbers, and only the daily run's rows are rewritten. Gold in the summary (`src/ui/hud-model.ts:963`) is plain in both. Points on the scoreboard are plain too.
- **Test:** Both summaries with a score over 1,000.

<a id="g7"></a>

### G7. Achievement names with a comma read as two in the summary

- **Reproduce:** Finish a run that earns "New Lampshade, Please".
- **Happens:** "Achieved: New Lampshade, Please, They Heard It Next Door" reads as three achievements.
- **Should:** Show where one name ends. "My Double, That One" has the same problem in the list.
- **Cause:** `earnedInRun` joins the names with commas, `src/ui/progress-model.ts:334`.
- **Fix idea:** Join them with " · ", as other lines do.
- **Test:** The line with a name that has a comma.

<a id="g8"></a>

### G8. In a squarer or tall window with larger text, the shop's Continue and Reroll are off the screen

- **Reproduce:** Open a shop at 1280×1024 with Large text. Also seen at 768×1024 with Large, and at 600×900 and 600×1000 with Largest (scenario `run-shop-full`).
- **Happens:** The shop is one long column that scrolls as a whole. At 1280×1024 with Large text, Continue starts at 1460 pixels, well below the window's end at 1024. The gear covers the end of an upgrade's text in the lower right corner.
- **Should:** Continue should stay on the screen, as it does at 1280×720 and 800×600.
- **Cause:** The rule for windows up to 5:4 in `src/ui/text-size.css:256`. The comment above it says that this column scrolls as a whole, so the scrolling is on purpose. Losing the two buttons may not be. Enter and R still work.
- **Fix idea:** Keep the row with the two buttons at the foot of the card.
- **Test:** The shop's check for Continue being on screen, also with the larger texts and at 1280×1024.

<a id="g9"></a>

### G9. Values in the record book break over two or three lines with the largest text

- **Reproduce:** Open the record book's Stats with Largest text at 800×600, 600×1000 or 2560×1080 (scenario `record-book`).
- **Happens:** "0 of 11" stands as "0 / of / 11", one word to a line.
- **Should:** Keep a value on one line, or use one column of pairs.
- **Cause:** Two pairs share a row in half the page's width, and the values may wrap: `src/ui/progress.css:106-113`.
- **Test:** No value cell higher than one line for "0 of 11".

<a id="g10"></a>

### G10. Hazard notes cover the player's hand in a small window with the largest text

- **Reproduce:** 800×600, Largest text, a leg with two new hazards (scenario `habit-shuts-up-shop`). Also seen in `twist-stay-on`, `leg-first-hazard` and `leg-four-darts`.
- **Happens:** The lower note lies over about half of the hand and its dart until the hazard starts.
- **Should:** The hand and the notes shouldn't overlap.
- **Cause:** The notes stand at the foot of the right column there (`.hud-hazard-notes`, `src/ui/hud.css:779` and the rules for squarer windows). The test "never covers the HUD, in any window" in `e2e/hand.spec.ts` doesn't have the notes in its list of parts, and runs with normal text only.
- **Test:** Add the notes and the text sizes to that test.

## Around the game

"Test build" is `--mode test`, with `window.__oche`.

<a id="s1"></a>

### S1. A throttle, pedals or an old joystick moves the menus and the aim by itself

- **Reproduce:** have the browser report one device that isn't a standard gamepad (`mapping: ""`) and that nobody touches. With pedals (`axes: [0, -1, 0]`, no buttons), open the title. With a throttle (`axes: [-1, -1, 0, 0]`), start a run and move the mouse to the bull. A fake `navigator.getGamepads` does it, in the test build.
- **What happens:** with the pedals the focus walks through the title by itself: Record book, Daily run, Learn to play, the seed box, and on. It goes on in the settings. In a leg the aim sits at the edge (0 / 225 mm with the pedals, −159 / 159 mm with the throttle) and the mouse doesn't move it until the player clicks. The controls count as a gamepad's from the start. Without a device the focus stays on New run and the aim is on the bull.
- **What should:** the plan says the gamepad is polled "through the browser's standard" layout. A device without it has other things on those axes, and a lever at its end isn't a stick held out.
- **Cause:** `src/platform/gamepad.ts:73-104` takes the first connected device and reads axes 0 to 3 as two sticks. `mapping` is never looked at.
- **Fix and test:** leave out pads whose `mapping` isn't `"standard"`, or count a stick only once it has been seen at rest. The second also helps a standard pad with a stuck stick. Test: a pad with mapping `""` and axes at −1 moves neither the focus nor the aim, and the device stays the mouse.

<a id="s2"></a>

### S2. The desktop tests sometimes hang or fail ([issue 24](https://github.com/lightwork-studio/oche/issues/24))

**a) "starts the page again after a crash" hangs in the test's own `nextPage()`.** The game comes back.

- **Reproduce:** run the test's steps again and again against the desktop shell, with a limit on every step. On an idle machine 25 of 25 passed. On two cores with another busy process, 41 of 46 passed. 2 stopped right after the first crash:
  - once `context.waitForEvent("page")` never came: the new connection had no page;
  - once the connection had a page with an empty address, and Continue never showed on it.
  - Both times the shell had logged that the page had loaded again. Two more tries didn't start within a limit of 30 s, and one ended slowly (below).
- **Cause:** `electron/e2e/desktop-game.ts:177` connects once, straight after the crash, while the shell is still replacing the page (`electron/main.ts`, `setImmediate` and `reload`). `pageOf` (line 127) then waits for an event with no limit, so the log names no step. That fits the failed run on `main`, whose log only says "Test timeout of 120000ms exceeded". It doesn't prove that this was the step there.
- **Fix:** in `nextPage`, connect again every moment until a page has the game's address and answers, with a limit of its own. Looking for the page over and over in this way, 48 of 51 tries under the same load went through both crashes. In the other three the script's own crash command seems to have got lost, so they say nothing about the game.
- **Also seen:** after the last message the process once took 17 s to end, and once more than 20 s, against 0.6 s usually. It wasn't stuck: the one that was waited for ended with code 1. `closed()` should have a limit that allows for it.

**b) `held-profile.test.ts` and `file-store.test.ts` read before the file is free.**

- **Reproduce:** run both files on one core with two busy processes. All 3 runs failed, with `EBUSY` in "is read once it is let go of", `locked` in "never makes the saved run look missing", and wrong numbers in "gives a run its number in the run's file first". Some others ran into their time limit, which is only the load.
- **Cause:** `release()` in `electron/testing/held-files.ts` only sends the kill. `letGo` (`held-profile.test.ts:64`) then waits 300 ms, and `file-store.test.ts:367` doesn't wait at all. Measured from the kill until the file could be read: 6 ms on an idle machine, and under that load 145 ms in the middle and 331 ms at most.
- **Fix:** let `release()` give a promise that resolves on the child's `exit`. In 45 of 45 tries the file was free by then.

<a id="s3"></a>

### S3. One run can get two numbers, and counts twice ([issue 43](https://github.com/lightwork-studio/oche/issues/43))

- **Reproduce:** play a run and quit. Hold the profile's file so it can't be read. Window A starts a run. Window B opens. Let go of the file, let B stand for 1.5 s, then quit A to its menu. The profile says 3 runs, and 2 were played. With only window A it says 2.
- **Cause:** `numberFor` and `numberOf` (`src/platform/profile-save.ts:188-195` and `:309-313`) give a run with a stand-in the next free number. Only a run from the backup is first looked up by its seed. Window B has read the same run from its file and counted it under a number by then, so A gives it another.
- **It also happens without a stand-in:** the profile can be read but not written. Window A has a daily run and window B an ordinary run, both with number 3. B crashes and opens again. After the file is free the profile says 5 runs, and 4 were started: the ordinary run was given a new number once more, while its file still said 3. In 600 random histories with two windows, held files and crashes, this was the only one that counted too much.
- **Fix and test:** before any new number is given, look in the profile for a counted run of the same kind and seed that no other run of this page has, and read the run's own file again. Daily runs of one day share a seed, so for them the file has to say it. Test: both histories above.
- **What fixed it instead:** a seed can't tell two runs apart, since it can be typed in again. #54 gives every run an ID of its own, and the profile finds the run by that.

<a id="s4"></a>

### S4. One window alone can count a run twice

- **Reproduce:** play a run and go to the menu. Now the profile's file gets damaged, and another program holds its backup. Start another run and go to the menu: the title says the record book can't be read right now. Let go of the backup and wait 1.5 s. The profile says 3 runs, and 2 were played.
- **What should:** 2. The plan names only the case with two windows as able to count twice.
- **Cause:** the profile in memory counts the second run under its stand-in number. When the files can be read again but hold nothing better, `reload` (`src/platform/profile-save.ts:243-245`) keeps that profile as it is (`else dirty = true`). `numberOf` then gives the run the next number, and it counts again. The other branch goes through `rebase`, which sorts this out.
- **How rare:** it takes a damaged file and a held backup while the game runs.
- **Fix and test:** in that branch, give the runs with a stand-in the number they were counted under. Test: the steps above in `profile-save.test.ts`.
- **What fixed it instead:** the run's ID (#54). The profile finds the run it has counted by it, whatever number the run has. The test is there.

<a id="s5"></a>

### S5. Settings from a newer version are lost without a word

- **Reproduce:** store settings with `"version": 2` and a volume of 11, open the game and switch on Mute. Starting a first run does it too.
- **What happens:** the game shows its defaults, says nothing, and writes version 1 over the file. The newer game's volumes and key bindings are gone.
- **Without a change by the player too:** the game notes the hints and the last run's summary they have seen in the settings (`see` and `sawSummary`).
- **What should:** a run or a record book from a newer version is left as it is, and the player is told.
- **Cause:** `parseSettings` (`src/platform/settings.ts:99`) gives the defaults for any other version, and `store` writes over them. Damaged settings go the same way.
- **Fix and test:** treat a newer version like a file that can't be read, so nothing is written over it, or keep a copy first. Do it before version 2 exists.

<a id="s6"></a>

### S6. Two tabs undo each other's settings

- **Reproduce:** open the game in two tabs. Set Master to 65 in the first, then switch on Mute in the second.
- **What happens:** the stored volume is 70 again. Each tab writes all its settings, not the change. Seen once, and the code allows nothing else. Noting a hint or a summary as seen (`see` and `sawSummary`) writes them all too.
- **Cause:** `store` in `src/platform/settings.ts` writes `settings` as this tab knows them. The desktop app is safe, since it runs once.
- **Fix:** read the file before writing and put only `changes` on top, as it already does for a file that was held.

<a id="s7"></a>

### S7. A second tab starts a new run over the first tab's without asking

- **Reproduce:** open the game in two tabs. Start a run in the first. Press New run in the second.
- **What happens:** the second tab doesn't ask "Start a new run?", as it read the slot before there was a run. Its run goes over the first one's save. Browser only.
- **What should:** New run asks when there is a run to lose.
- **Cause:** nothing looks at the slot again before a new run (`src/render/run-scene.ts`). `look()` in `save-slot.ts` is there, and only the profile uses it.
- **Fix:** look at the slot as New run is pressed, and ask if it has changed.

<a id="s8"></a>

### S8. Resume works while the picture is gone

- **Reproduce:** in a leg, make the browser lose the WebGL context (`WEBGL_lose_context`) and don't restore it. The game pauses, as it should. Press Resume.
- **What happens:** the leg goes on over a white screen with no board. The visit clock ran from 11 s to 9 s in the production build. Nothing says what is wrong. Once the context is back the picture is right again.
- **Cause:** `resume()` (`src/render/run-scene.ts:879`) doesn't ask whether there is a picture.
- **Fix:** hold the pause until `webglcontextrestored`, with a line such as "The picture is gone for a moment", and advise a reload after a while. The desktop app closes with a message when the picture doesn't come back.

<a id="s9"></a>

### S9. The page stays black until everything has loaded

- **Reproduce:** open the production build at 1.6 Mbit/s, or block its script.
- **What happens:** the page has no text until the title comes, after 8 s, or after 24 s at 0.5 Mbit/s. If the script can't be loaded the page stays black for good.
- **Cause:** `index.html` has an empty `#app`, and the one script has 1.1 MB before compression. The server used here doesn't compress, so a real host is quicker.
- **Fix:** the name and "Loading" as plain HTML in `index.html`, and a line for a script that fails.

<a id="s10"></a>

### S10. Without WebGL the player reads an error of the 3D library

- **Reproduce:** open the game in a browser without WebGL. Seen in one browser run.
- **What happens:** "Oche couldn't start. THREE.WebGLRenderer: Error creating WebGL context.", in small plain letters in the corner.
- **Fix:** say what to do: "Oche needs WebGL 2. Switch on hardware acceleration in your browser, or try another one." Keep the error below it.

<a id="s11"></a>

### S11. Two crashes end the game, however long it ran well in between

- **Reproduce:** desktop app: crash the page, let the game run on, crash it again. Seen with 90 s in between, and many times with less.
- **What happens:** "The game crashed twice, so it closes now." The run is saved, so nothing is lost.
- **Cause:** `restarted` in `electron/main.ts` is never set back. A second crash hours later counts like one at the start.
- **Fix:** forget the first crash after a few minutes. If it is meant this way, a sentence in the plan is enough.

<a id="s12"></a>

### S12. The question before a reset doesn't fit most cases

- **Reproduce:** Settings, Game, Reset progress, with no run at all.
- **What happens:** "Clear your stats, unlocks and achievements for good? The run you're in goes on, but won't count." The same words come with no run, with a saved run at the title, with a daily run waiting and in a leg. The reset also clears the daily run's best scores and tries (`resetProfile`, `src/core/meta/profile.ts`), which the question doesn't say.
- **Cause:** one fixed text, `src/ui/reset-progress.ts:50`.
- **Fix:** name the daily scores, and leave out the second sentence without a run. With one waiting: "Your saved run can be played on, but won't count."

<a id="s14"></a>

### S14. A double click on something "on tap" buys it twice

- **Reproduce:** in the first shop, double click Bar Towel with enough gold and two free slots (seed 1, twice). It happened with seed 7 too.
- **What happens:** two towels, two slots and twice the gold gone. Pawning one gives half back.
- **What should:** a double click counts once almost everywhere else in the game, and an offer on the counter can only be bought once.
- **Fix:** ignore a second press on the same staple for 300 ms. If buying two in a row quickly is wanted, only the second press of a double click has to go.

<a id="s15"></a>

### S15. A unit test leaves a folder behind at every run

- **Reproduce:** run `electron/file-store.test.ts` and count the `oche-store-*` folders in the system's temporary folder: one more each time.
- **Cause:** "writes text in any script whole, and makes the folder first" (line 107) sets `dir` to a folder inside the temporary one, so only that inner folder is removed.
- **Fix:** use a variable of its own for the inner folder.

## Not proven

- With the habit Same Old Double, a rival passes up some finishes that lead through a low score first, such as 67 with two darts: 113 of about 36,700 chances. It suits someone who holds out for one double.
- At 800×600 with the largest text a habit can shrink to its name while hazard notes are up. The stylesheet does part of this on purpose. Whether the explanation always comes back wasn't checked.
- The browser once reported `glBlitFramebuffer: Blit feedback loop` in a daily run with software drawing. The pictures looked right.
- When one part of a venue's music can't be made, `fill` in `src/audio/music-player.ts` may leave that venue without music. This is only read from the code.

## What was played

- **Rules:** 3,840 whole runs by the simulator's bot, 320 for each of the 12 pairs of night and starting style, with skills 1 to 5: 31,564 legs and 1.46 million darts. Every upgrade level, twist, hazard, habit and house
  rule alone with all four styles. Pairs of them, and 26,000 legs with random builds. 205,591 checkout hints against a search of its own. 117 runs saved and loaded after every event, 118,142 times. Three profiles of 150 runs each.
- **In the browser:** at least 25 whole runs through the page, with real clicks and the test hook for the throws. Each of the 12 pairs of night and style once (6 won, 6 lost), in all four venues with their bosses, the shop, the choice and spare legs. Six more in one page, without
  growth in memory or listeners. The daily run, the lesson, mouse, keyboard, a stand-in for a gamepad, Flick, and reloads at every kind of moment. Pictures in windows from 600×1000 to 2560×1080.
- **Around it:** about 1,800 random histories of saves with one and two windows, held and damaged files and crashes. Every setting. The desktop app hidden, with about 200 crashes, odd folder names and read-only files. The sound of
  all venues, measured. The production build from a sub path, slow, offline, and without WebGL. Midnight, summer time and clocks set back.

**Not reached:** a real gamepad and a held pointer, a real graphics card's frame rate, sleep and wake-up, fullscreen and a change of screen, the packaged desktop build, Firefox and WebKit, and Steam itself.
