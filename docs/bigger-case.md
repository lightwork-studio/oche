# The bigger case (M7.T6): plan

A plan. Raising in the case is built (PR 1), the rest isn't yet. Each PR below moves its rules into
[plan.md](plan.md), and the last one deletes this file.

## What is wrong today

The case is full after two shops, and from then on gold has little to do. At skill 5 on a Thursday the bot holds 165
gold when it loses a leg, 240 before the last leg and 440 when it wins. Raising an upgrade has to wait until its next
level turns up on the counter. And after a lost leg the player replays the same leg with the same case.

## What the player gets

1. **Two more slots.** At the end of the case is a place that says "One more slot" and its price: 100 gold for the
   first, 200 for the second. They stay for the run.
2. **Raise in the case.** Every upgrade in the case that has a level left has a Raise button, at the price
   it had on the counter. The counter only shows things the player doesn't have.
3. **A shop before a lost leg is played again.** The player keeps the gold their darts earned in the lost leg and
   gets a new counter.

## Decisions

| Question                                            | Decision                                                                                                  | Why                                                                                                                                                                                                |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Slot prices                                         | 100 and 200                                                                                               | At 80 and 160 skill 5 wins 38% of its Thursdays, over the target of 25% to 35%. At 100 and 200 it is 35%, and the second slot is a choice: 68% of the runs buy it, not 85%                         |
| Who can buy them                                    | Every style, two each. The All-Weathers go from three to five                                             | One rule for all, and the small tin stays the smallest                                                                                                                                             |
| Selling a slot                                      | No                                                                                                        | Nothing to gain but a mistake                                                                                                                                                                      |
| Price of a raise                                    | As before: 1.5 and 2 times the first price. Pawning still pays half of everything                         | The player knows it, and raising alone moves the win rate little (19% to 24%)                                                                                                                      |
| How often                                           | Both slots in one visit, like any number of raises                                                        | Gold is the limit. No rule to learn                                                                                                                                                                |
| Upgrades without levels                             | Stay so: the eight legendaries, House Rules, Last Gasp, All on Red, twelve that pay gold, and the staples | A rule has no number to raise. Levels for the gold ones would pay for themselves. New levels are content and belong to M7.T10 if gold is still left over                                           |
| What a lost leg pays                                | The gold of its darts, about 50. No run score, no card, no purse, and nothing for the later wage          | Without it the shop would often have nothing to sell for the gold left (45). Losing on purpose never pays: a win brings the same gold, the card's on top and the same shop, and costs no spare leg |
| Its counter                                         | A new roll from a stream of its own, and rerolls start at 5 again                                         | The counter the player has just turned down is no help                                                                                                                                             |
| A loss in the first leg                             | Has a shop too                                                                                            | It is a new player's likeliest first loss                                                                                                                                                          |
| The opponent, card, twist and hazards of the replay | Stay                                                                                                      | As today                                                                                                                                                                                           |
| The last loss, and Saturday                         | No shop: the run is over                                                                                  | Nothing to play                                                                                                                                                                                    |

## What raising does

35 of the 58 upgrades have three levels, and their numbers stay as they are:

- **Rings and pulls:** wider rings, a longer reach. Two are special: Friendly Neighbour's 5 is worth more, and Needle
  Point raises the score and not the width it takes.
- **Hand:** less sway, a slower drift, a longer breath, an easier Sea Legs.
- **Points:** a higher share for the darts it names.
- **Counted ones:** Spare Flight and Lucky Bounce once more a leg, Go On, Then from a better visit on.
- **Gold:** Pint Money.

It counts from the next leg on, and so in the replay. A leg in play never changes.

## With the upgrades, hazards and twists of M7

- **Sets.** Six slots hold a full set and a half, or two full sets of upgrades with two traits. In the measured runs that
  got to leg 11 or further, two full sets won no more often than one (47% and 48%). Set bonuses stay.
  "Out of reach" with three slots becomes "needs a fourth slot".
- **Rings.** The rule that no purchase makes a ring narrower is tested with four slots. It has to hold with six, also
  past the bulls' limit of 67 mm.
- **The checkout hint.** Its search has a limit of 8,000 beds, and with four slots a leg needs at most 6,462. PR 2
  measures it with six and fixes it there if a leg goes over.
- **Hazards and twists** don't look at the case. The legs with random cases are played with up to six upgrades, and the
  dealt legs of the outlier report too.
- **Darts in a visit.** One for the Road, Spare Flight, Go On, Then and the Handful already fit into four slots, so the
  most darts stay the same.

## Screens

- **Shop.** The case shows up to six rows in two columns. The last place is the slot for sale. It has to fit
  1280x720 without scrolling, and be checked in every text size, in tall windows, and with keys and gamepad. No new
  keys: the numbers stay with the counter.
- **Shop after a loss.** The line says "Leg 5 of 13 again, against Wick. 1 spare leg left."
- **Result card of a covered loss.** It names the gold the player keeps.
- **Style cards.** The All-Weathers lose the line "No full sets of 4".
- **Lesson.** It sells no slots.

## Simulator

A prototype, human bot, House Darts, everything unlocked. ± is one standard error. The samples are small, so these
numbers set the direction and not the last word.

| Night, skill              | Now         | Raise only  | Slots only, 80/160 | All, 80/160 | All, 100/200    |
| ------------------------- | ----------- | ----------- | ------------------ | ----------- | --------------- |
| Thursday, 5 (300 runs)    | 19.3% ± 2.3 | 24.0% ± 2.5 | 35.7% ± 2.8        | 37.7% ± 2.8 | **35.0% ± 2.8** |
| Thursday, 4 (200 and 180) | 4.5% ± 1.5  |             |                    |             | **13.3% ± 2.5** |
| Tuesday, 3 (120)          | 5.0% ± 2.0  |             |                    |             | **20.0% ± 3.7** |
| Saturday, 5 (150)         | 4.7% ± 1.7  |             |                    |             | **10.0% ± 2.4** |

- The present content is below the target for skill 5 on a Thursday (25% to 35%). This brings it back to the upper end.
- Gold before the last leg falls from 240 to 66, and a winner spends 1,648 instead of 1,388. A winner still ends with
  266, most of it the last leg's own pay.
- With 100/200 the fifth slot comes before leg 5 on average and the sixth before leg 10. 91% of the winners have both.
- The bot buys a slot when it can also pay for something to put in it. How people decide, nobody has watched.

## Saves: version 17

- **Added to a run:** `extraSlots`, a whole number from 0 to 2: how many slots were bought. The room is the gear's slots
  and these. The gear itself stays what the style gave, so the next price is always known.
- **New states of what is there:** a shop before a leg that was lost, with its card already picked, also before the first
  leg, and gold in the tally of a covered loss. Version 16 refuses such a shop as damaged, so the version has to rise
  for this too.
- **Migration:** `extraSlots` is 0. Everything else stays. A version 16 run that waits for its replay goes straight to it.
- **Checks as in #87:** a recorded set 17 with bought slots and a shop before a replay, `expected.ts` by hand, damaged
  files, and that a build of version 16 leaves a version 17 file alone: the run, its backup and the daily run. The ends
  of old saves in which a covered leg is lost move by that leg's gold, with the reason written down.
- If `main` has taken version 17 by then, it is the next free one.
- The daily run's edition has risen with PR 1, once for all of this.

## Pull requests

| PR  | What                                                                                     | Saves                                                        |
| --- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| 1   | Raise in the case: rule, screen, bot. The counter shows only new things                  | No: it writes only levels and gold, which version 16 reads   |
| 2   | Two slots to buy: rule, screen, bot, sets, styles, rings and hint with six upgrades      | **Yes: version 17**, migration, set 17                       |
| 3   | The shop before a lost leg is played again: rule, result card, shop line, profile        | **Yes:** new states within version 17, set 17 recorded again |
| 4   | Balance: 2,000 runs or more a night, final prices, report, pictures of the shop, roadmap | No                                                           |

Each can be played on its own. PR 2 and 3 go online together, so version 17 is released once.
