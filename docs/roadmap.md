# Roadmap

The order of work from the first throw to a 1.0 release candidate. The design is in
[plan.md](plan.md). Each task is one pull request, or a few small ones on a
[feature branch](review-and-merge.md#feature-branches), delivered under
[review-and-merge.md](review-and-merge.md).

**Done** means milestone M6 is merged. At that point a Windows build plays a complete, balanced
run with every v1 system and its content, with no known P0–P2 bugs. What remains is the
Steam-side work that only the maintainer can do.

## How tasks move

- `[ ]` is open. `[x]` is merged, and the line ends with the PR number. The PR that finishes a
  task ticks its own line, and in a task PR that is the only change this file may get. The numbers
  of M0.T1 to M2.T9 and of M3.T1 are from before this repository was published, so they don't match
  its pull requests.
- A task PR's title starts with its ID and a colon (for example `M1.T2: …`).
- On a [feature branch](review-and-merge.md#feature-branches), a task that is merged there counts as merged
  for the other tasks on that branch. Its line is ticked by the small pull request that finishes it. Tasks
  that change saves can follow each other there in the same way, still one at a time. While a feature branch
  holds one that isn't on `main` yet, the next one goes to the same branch, not to `main`.
- A PR that needs the maintainer carries the label `waiting-on-maintainer`, and its description
  ends with the question. Only an answer from the maintainer releases it (see
  [review-and-merge.md](review-and-merge.md#maintainer-approval)).
- A task waits only for the tasks in its `after:` list, so work from several milestones can run at
  the same time. When several tasks are eligible, the first in file order goes first.
- Tasks that can make an older save unreadable merge one at a time, because each one may add the next
  save version. The next one may be built on top of the one before as soon as that is in review, and
  then takes over every later change to it. Its pull request targets the same branch as the one before, and
  its review starts once that one is merged and the branch is brought in. These are M3.T3,
  M4.T1–M4.T8 and M6.T1, and any other task that changes the save format or the content a save is
  checked against (the ladder, its pools, opponents, card rewards and content IDs).
- Each task lists acceptance criteria that tests prove. Every visible task adds screenshots to its
  PR.
- **Checkpoints** are playtests by the maintainer. They don't block later tasks. An agent ticks a
  checkpoint once the maintainer reports it, and their feedback becomes new tasks in the next
  milestone. Each new task gets an `after:` list, and is added to the lists of the tasks that have
  to wait for it. A list that says "every task" never includes checkpoints.

### Build loop

One agent session, the lead, works through this file until M6 is merged or nothing is eligible
(step 7). It hands each task to subagents and merges the result under
[review-and-merge.md](review-and-merge.md):

1. **Fix a red `main` first.** If the newest finished `check` on `main` failed, re-run it once.
   If it fails again, the next PR is the fix or revert, titled `Fix main: …`.
2. **Continue open work.** An open PR from the maintainer's account and a branch in this repository,
   whose title starts with a task ID or with `Fix main:`, is that task's work, unless it waits on the
   maintainer. Continue it instead of starting the task again. A task with such a PR is never handed
   to a new builder. This is also how a new lead resumes after a lost session. PRs from anyone else
   don't count, and they don't hold a task back. A `feature/*` branch that isn't merged is open work too:
   the tasks ticked in its copy of this file are done, a task with a small pull request merged there but no
   tick goes on there, and the branch goes to `main` before a new one is started.
3. **Otherwise take the next task:** the first `[ ]` task in file order that isn't a checkpoint, has
   no open PR and no tick on a feature branch, and whose prerequisites are merged. A task whose last PR was closed without merging
   waits for the maintainer: the lead asks in chat and lists it in step 7, and when the maintainer
   says to retry, it reopens that PR or starts a new one, as they say. Tasks whose prerequisites are
   all merged and that touch different areas may be built in parallel, across milestones too. Of the
   tasks that [change saves](#how-tasks-move), the next one may start while the one before is in review,
   which then counts as merged for its `after:` list. The lead merges them one at a time, and each
   later one is brought up to date with `main` and checked again.
4. **Build and review with separate agents.** A builder subagent implements the task, proves the
   acceptance criteria and opens the PR. A different subagent, which didn't build it, reviews the
   finished change, plus a second focused reviewer where
   [review-and-merge.md](review-and-merge.md#changes-that-need-additional-review) requires one.
   Reviewers only report. The builder fixes the findings, and the fixes are checked as described
   under [Review rounds](review-and-merge.md#review-rounds). Only the lead merges.
5. **Stop and ask instead of guessing.** Label the PR `waiting-on-maintainer`, write the question
   in its description, ask in chat, and carry on with other eligible tasks, when the task:
   - needs an account, a credential or money;
   - needs a change to the plan's scope or a task's acceptance criteria;
   - makes a gate change that needs approval (see
     [review-and-merge.md](review-and-merge.md#gate-changes));
   - still has a blocking finding after the third round of review, or has had two rounds of CI fail
     without converging. The count starts again after the maintainer answers.

   A waiting task holds back every task that comes after it, so ask as early as possible.
6. **Propose, don't weaken.** If an acceptance criterion is wrong or can't be tested, propose the
   corrected criterion in the PR and handle it as in step 5.
7. **End when done or stalled.** The loop ends when M6 is merged, or when no task is eligible and
   no PR is in progress (waiting PRs don't count). The lead then names the waiting PRs, their
   questions, and the tasks queued behind them.

---

## M0: Foundation

- [x] **M0.T1** Project skeleton, CI and delivery rules. #1
  - `pnpm check` runs lint, types, tests and the build. CI runs `check` on every PR and on `main`.
  - CONTRIBUTING.md, review-and-merge.md, a PR template, a license, the asset ledger
    and this roadmap.
  - A seeded RNG with tests that pin its output, and a placeholder scene.

## M1: Throw prototype ("find the fun")

The goal is one complete leg of 501 against an AI with a throw that feels good.

- [x] **M1.T1** Screenshot and e2e harness. _(Additive CI change.)_ #2
  - Playwright (Chromium) loads a test build (`vite build --mode test`) with `?scenario=<name>&seed=<seed>`, and
    `pnpm shots` writes PNGs for each scenario to `test-results/shots/`.
  - `pnpm e2e` runs browser tests headless and is part of CI's `check`.
  - The app exposes a test-only hook (`window.__oche`) in dev and test builds, which can read
    state and inject inputs. The production build (`vite build`) strips it, and a test checks the production bundle
    for it.
- [x] **M1.T2** Board geometry and hit-testing. _after: M1.T1_ #3
  - Regulation geometry and segment order live in `src/core/board/`.
  - `hitTest(point, geometry)` returns the ring (miss, single, double, treble, outer bull, bull),
    the segment and the score. Boundaries, angles that wrap past the top, and points on the wires
    are tested.
  - Geometry takes modifiers (per-ring width scale, per-segment value, rotation, segment order),
    and tests cover the modified cases.
- [x] **M1.T3** The 501 match state machine. _after: M1.T2_ #4
  - Visits of 3 darts, busts (going below 0, landing on exactly 1, or reaching 0 without a
    double), finishing on a double or the bull, and alternating starts across legs.
  - A configurable start score (301, 501, 701) and darts per visit.
  - Tests replay known legs, including a 9-darter, busts at every edge, and a bull finish.
- [x] **M1.T4** Rendered board and venue blockout. _after: M1.T2_ #5
  - The board is drawn from core geometry, so a modified ring width shows on screen. It has
    numbers, wire and a back wall with lighting.
  - Scenario screenshots show the default board and a board with a 1.5× treble ring.
- [x] **M1.T5** Throw model and controls. _after: M1.T3, M1.T4_ #7
  - In core, a sway model (summed noise with amplitude and frequency) plus breathe (a limited
    damping window per visit) and release, giving a landing point with a small Gaussian scatter.
  - Mouse aim, click to throw and a key to breathe. The dart flies, sticks and is cleared after
    the visit.
  - A statistical test proves that more sway gives a wider landing spread and that breathe
    narrows it.
  - An e2e test throws 3 darts through the test hook and sees the score update.
- [x] **M1.T6** Opponent AI. _after: M1.T3_ #6
  - A checkout solver gives the preferred route for every finish from 2 to 170. Tests check a
    table of standard routes, and that 159, 162, 163, 165, 166, 168 and 169 have no route.
  - The AI throws with Gaussian scatter σ derived from its scoring and finishing stats.
  - A calibration test shows that a stronger opponent averages more per visit.
- [x] **M1.T7** A playable leg. _after: M1.T5, M1.T6_ #8
  - The HUD shows both scores, darts left, the visit total, a checkout hint and a visit timer.
  - Turns alternate with the AI, with a win or lose screen and a rematch.
  - An e2e test plays a full leg to a result through the test hook.
- [x] **M1.T8** Juice v0. _after: M1.T7_ #10
  - Synthesized thunk, bust and checkout sounds. Callouts for trebles, 180s, busts and checkouts.
    A brief hit-stop and camera shake.
  - Settings for volume and reduced motion, kept between sessions.
- [ ] **M1 Checkpoint** (maintainer): play about 10 legs with `pnpm play` and give feedback.

## M2: The run loop

The goal is a complete roguelike run from start to finish with placeholder content.

- [x] **M2.T1** Effect pipeline and content registry. #12
  - The `Effect` interface from the plan, with ordered priorities. Board, sway, landing and
    scoring hooks, and visit, leg and run events.
  - A typed content schema that is checked at load (unique IDs, valid numbers). Tests cover
    effects that stack and conflict.
- [x] **M2.T2** Run state and save. _after: M2.T1_ #14
  - Seeded runs over a venue and leg ladder (start with 9 legs across 3 venues). Losing ends the
    run.
  - Save and resume a run mid-leg. The save format is versioned. Each save keeps the previous file
    as a backup, and a corrupt save falls back to it.
  - Run-end summary screen.
- [x] **M2.T3** Gold, hot streak, crowd and run score. _after: M2.T2_ #15
  - Gold per hit by ring, bonuses for 180s and checkouts, a crowd meter that scales them, a hot
    streak multiplier, and a run score. All values are data.
  - HUD readouts for gold, hot streak and crowd.
- [x] **M2.T4** Shop. _after: M2.T3_ #18
  - Offers rolled by rarity weight from the run seed, plus staples that never sell out.
    Buying, rising reroll costs, selling for a refund, and a slot limit.
  - Shop UI with screenshots. Tests cover the economy rules.
- [x] **M2.T5** First 15 upgrades. _after: M2.T4_ #20
  - Five ring and board, four sway and breathe, three dart count or value, and three economy
    upgrades, each with a test of its effect.
- [x] **M2.T6** Hazards. _after: M2.T2_ #16
  - Hazards are effects that build up during a leg, capped per venue, and are visible in the HUD
    with an icon and name.
  - The first 6: spinning board, shrinking bull, power cut (flicker), sticky floor (reticle lag),
    shuffled numbers, and last call (a shorter timer).
- [x] **M2.T7** Opponent choice and rule twists. _after: M2.T3, M2.T6_ #19
  - From the second venue on, two opponent cards appear (riskier and safer), each with stats, a
    rule twist and a reward.
  - The first 4 twists: happy hour, short leg (301), long night (701), bounty segment.
- [x] **M2.T8** Menus and flow. _after: M2.T4_ #21
  - Title screen, a new run with a seed (random or entered), continue, pause, settings, and quit
    to the menu.
  - An e2e test goes from the menu through two legs and the shop to a game over.
- [x] **M2.T9** Balance simulator. _after: M2.T5, M2.T7. Additive CI change._ #24
  - `pnpm sim --runs 1000 --skill 1..5` plays full runs headless with a bot whose sway control
    and target choice scale with skill.
  - It reports the win rate per leg, gold curves and pick-to-win rates per upgrade.
  - CI runs a 50-run smoke simulation that must finish with no exceptions.
- [ ] **M2 Checkpoint** (maintainer): play three runs.

## M3: Identity, art and audio

The goal is that it looks and sounds like a real game with its own character.

- [x] **M3.T1** Art direction and UI kit. #26
  - `docs/art-direction.md`: palette, typography, shapes and the bar-league mood, with reference
    screenshots.
  - The HUD, shop and menus restyled to the kit.
- [x] **M3.T2** Venues. _after: M3.T1_ #1
  - Four venue scenes (the Back Room, the Harbour Bar, the Ski Lodge, the League Final hall),
    built from procedural or low-poly geometry and CC0 assets.
  - Each has its own board skin, lighting and one signature visual hazard.
- [x] **M3.T3** The cast. _after: M3.T1_ #3
  - Original opponent characters with procedural portraits or figures.
  - Banter lines on events (a good visit, a bust, winning, losing). The writing tone guide lives
    in the art-direction doc.
- [x] **M3.T4** First-person hand and dart. _after: M3.T1_ #4
  - A hand model with a throw animation, dart flight with a trail, and landing effects per ring.
- [x] **M3.T5** Big moments. _after: M3.T2_ #8
  - Camera punch-ins and a crowd reaction (instanced crowd) on 180s and checkouts, with the
    reduced-motion setting respected.
- [x] **M3.T6** Audio. _after: M3.T2_ #5
  - A sound effect set, a music loop per venue, and crowd ambience, all CC0 or synthesized and
    recorded in assets.md.
  - A mixer with volume per channel.
- [ ] **M3 Checkpoint** (maintainer): give a verdict on the look and feel.

## M4: Content and balance

The goal is the full v1 content set, tuned.

- [x] **M4.T1** Upgrades to about 40. _after: M3.T1_ #7
  - Rarity tiers, set traits with set bonuses, and levels for a few.
- [x] **M4.T2** Hazards to 12. _after: M3.T2_ #17
  - Each venue gets signature hazards.
- [x] **M4.T3** Rule twists to 10. _after: M3.T1_ #10
- [x] **M4.T4** Starting styles. _after: M4.T8_ #27
  - Four styles that change dart count, sway, ring sizes or hazard resistance, with unlock conditions.
- [x] **M4.T5** Opponents and bosses. _after: M3.T2, M3.T3_ #20
  - About 20 opponents and 4 bosses with signature behaviour.
  - The ladder grows to 12–15 legs across 4 venues.
- [x] **M4.T6** Difficulty and controls. _after: M3.T4, M4.T8_ #31
  - Difficulty tiers with score multipliers, the Flick control scheme, gamepad support, and a hints
    toggle that multiplies the score.
- [x] **M4.T7** Balance pass. _after: M4.T1–M4.T6_ #37
  - Tune until the simulator shows: skill 3 reaches leg 8 or later in at least 50% of runs, skill
    5 wins 25–35% of runs, and no upgrade's pick-to-win rate is more than 1.5× the median.
  - The report is committed to `docs/balance/`.
- [x] **M4.T8** Meta progression. _after: M3.T1_ #15
  - Unlocks, lifetime stats, and a local achievements list.
- [ ] **M4 Checkpoint** (maintainer): play runs on two difficulties.

## M5: Desktop

The goal is that it runs as a proper Windows game.

- [x] **M5.T1** Electron shell. _after: M3.T1_ _(Additive CI change.)_ #6
  - Windowed and fullscreen, resolution and vsync options, pause when the window loses focus,
    and save files in the user data folder.
  - CI builds a Windows zip as an artifact.
- [x] **M5.T2** Options and accessibility. _after: M3.T5, M3.T6, M4.T1, M4.T2, M4.T5, M4.T6_ #32
  - Key and button remapping, a colour-blind safe palette for rings and HUD, text size, a sway
    assist, and a reduced-motion audit.
- [x] **M5.T3** Performance. _after: M3.T3–M3.T5, M4.T2, M4.T5_ _(Additive CI change.)_ #25
  - A scripted benchmark scenario reports draw calls, triangles and frame times.
  - Budgets, enforced in CI: at most 300 draw calls and 500k triangles in every scenario, and no
    heap growth over 10 simulated runs.
  - The maintainer confirms 60 fps at 1080p and a quick cold start on their PC at the M5
    checkpoint.
- [x] **M5.T4** Tutorial. _after: M4.T1, M4.T2, M4.T6_ #33
  - A first-run onboarding that teaches aim, sway, breathe, busts and doubles, the shop and hazards.
    It can be skipped and replayed.
- [ ] **M5.T5** Steamworks bridge. _after: M4.T8, M5.T1_
  - Achievements and cloud saves through `steamworks.js`, built and tested against Steam's public
    test app ID 480. Without Steam they do nothing.
  - The code is merged and tested with a stand-in for Steam. What is left is the live test, which needs the
    maintainer's Steam account ([#23](https://github.com/lightwork-studio/oche/issues/23)). Don't build it
    again. A fault that the live test finds is fixed under this task. M6.T3 and M6.T5 don't wait for it.
    M6.T6 does.
  - The real app ID is a config value the maintainer fills in later, which doesn't block this
    task.

- [ ] **M5 Checkpoint** (maintainer): play the Windows build, and confirm the performance on
      their PC.

## M6: Release candidate

- [x] **M6.T1** Daily run. _after: M4.T7_ #39
  - One seed per day and a local best score for it.
- [x] **M6.T3** Bug hunt. _after: M6.T1, and every task of M3–M5 except the live test of M5.T5_ #48
  - Play full runs on every difficulty and style through the test hook and the simulator.
  - Record every bug found in `docs/bug-bash.md`, with a priority and a way to reproduce it.
- [x] **M6.T4** Bug fixes. _after: M6.T3_ #55
  - Fix every P0–P2 bug in `docs/bug-bash.md`, one PR per bug, titled `M6.T4: <bug id> …`.
  - Each PR marks its bug fixed in the list.
  - The PR that fixes the last open P0–P2 bug also ticks this task.
- [x] **M6.T5** Store kit. _after: every task of M3–M5 except the live test of M5.T5_ #42
  - Capsule images, screenshots and a trailer capture script.
  - A store description draft in `docs/store/`.
- [ ] **M6.T6** Version 1.0.0-rc. _after: every other task_
  - A changelog, a version shown in game, and a release build artifact.

## M8: Career

A second way to play, next to the league run: from a shaky pub player to the top of the professional tour, in plain
501 without upgrades or hazards. The maintainer asked for it on 2026-12-25. It is built on `feature/career`, beside
the other work. The tour, its events and its people are invented. The career has a save of its own, and changes
nothing in the league run, its saves or the profile.

- [x] **M8.T1** The tour. #62
  - Some 400 people play a year of events, with draws, prize money, rankings over two years and tour cards.
  - Ten seasons repeat exactly from their seed, and the money by place stays near a real tour's.
- [x] **M8.T2** Match and hand. #61
  - Legs, sets, starting on a double and two clear legs. Six attributes set the sway, the scatter and the breath.
  - Test players average like a pub player with the first hand, and like a professional with the best.
- [x] **M8.T3** The week. _after: M8.T1, M8.T2_ #67
  - Plan, training, freshness and money, and a save of its own that loses nothing wherever the game stops.
- [x] **M8.T4** The office. _after: M8.T3_ #69
  - Making a player, the calendar, rankings, draws and results, with mouse, keyboard and gamepad.
- [x] **M8.T5** Playing a match. _after: M8.T2, M8.T3_ #68
  - A whole tournament can be played, joined near the end or simulated, in three lengths.
- [x] **M8.T6** Training drills. _after: M8.T5_ #76
  - Every kind of training can be played at the board, and a played one never brings less than it does by itself.
  - A drill that was left goes on from the same dart, and each training counts once.
- [x] **M8.T7** Faces and halls. _after: M8.T4_ #71
  - Everybody on the tour has a face of their own, and the places go from the pub to a big stage with a walk-on.
- [ ] **M8.T8** Life around the board: messages, sponsors, a coach, darts, rivals. _after: M8.T5_
  - Every message has a cause in the career.
  - Sponsors set goals and pay for them. The coach, the darts and the room to practise change the training or the
    throw, and the page shows by how much before anything is bought.
  - Whoever is met often becomes a rival, and the game keeps the score between the two.
  - Careers of version 1 still load: a change to what `src/core/career/save/format.ts` lists, prize money included,
    comes with a new version and a migration.
- [ ] **M8.T9** Balance over whole careers. _after: M8.T6, M8.T8_
  - For each of the skills 1 to 5 there is a difficulty at which, over at least 20 careers of ten seasons by
    `pnpm sim:careers`, at least half reach the top 64 and at most 80 % win the World Championship.
  - Careers of version 1 still load, as in M8.T8.
- [ ] **M8.T10** Names of one's own for people and events. _after: M8.T4_
  - People and events can be renamed, and the names saved as a file and loaded again. The career's save stays the same.

## Postponed

The maintainer took this out of the release candidate on 2026-12-23. It isn't part of M6, and nothing waits
for it. No task may add network features for it.

- **M6.T2** Online leaderboard. _(Additional review: network and leaderboard. Needs the maintainer to OK
  the infrastructure plan.)_
  - A Cloudflare Worker with D1, set up through our infrastructure code.
  - The server replays each run's seed and inputs before it accepts a score.

## After M6 (the maintainer)

Steamworks registration and the app fee, the store page, pricing, the release date, and the
Steam review submission.
