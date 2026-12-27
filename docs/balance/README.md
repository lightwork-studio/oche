# The balance report

What the game's numbers are worth, measured with the [balance simulator](../simulator.md). It is the
report of the balance pass (M4.T7). The findings come first and the tables after them. Everything is
measured with the human bot, and [what rests on its guesses](#what-rests-on-a-guess) is marked.

## The targets

League night (Thursday) with the _House Darts_ and everything unlocked is the game the targets are for.

| Target                                                                | Measured                         | The game before, same bot |
| --------------------------------------------------------------------- | -------------------------------- | ------------------------- |
| Skill 3 (a pub player) reaches leg 8 or later in at least 50% of runs | 57.5% ± 0.8                      | 30.4% ± 0.7               |
| Skill 5 (an advanced amateur) wins 25% to 35% of runs                 | 28.4% ± 0.7                      | 72.1% ± 0.7               |
| No upgrade wins more than 1.5 times as much as the median one         | 1.20 at skill 5, 1.38 at skill 4 | 1.16 and 1.44             |

The ± is one standard error. The third target goes by the **pick lift**: how much more often runs that held
an upgrade were won than runs that got to the same leg without it. The raw share of won runs says how late
an upgrade is bought rather than how good it is, because a run that can afford a dear upgrade on leg 10 has
already got to leg 10. An upgrade counts once at least 100 runs held it. At skill 3 and below hardly a run
is won on league night, so there is no pick lift to read there.

The ratio at skill 4 is 1.38 ± 0.05 over 20,000 runs, so it is under 1.5 by more than twice its error.
Smaller samples can't tell: with 4,000 runs it came out at 1.46 ± 0.1, with 1,000 at 1.64. The best of 42
upgrades is also the luckiest of them, so a small sample reads too high. At skill 5 it is 1.20 ± 0.04.

**The bot changed in this pass as well**, so the column on the right plays the numbers from before the pass
with today's bot. That is what the change of the numbers did. What the bot's change did shows on the numbers
from before:

| Thursday, numbers from before the pass   | The bot before | Today's bot |
| ---------------------------------------- | -------------- | ----------- |
| Skill 3 reaches leg 8                    | 26.8% ± 1.1    | 30.4% ± 0.7 |
| Skill 4 wins                             | 16.3% ± 1.2    | 32.6% ± 0.7 |
| Skill 5 wins                             | 46.1% ± 1.3    | 72.1% ± 0.7 |
| Best upgrade against the median, skill 5 | 1.46           | 1.16        |
| Best upgrade against the median, skill 4 | 1.66           | 1.44        |

On today's numbers the bot from before wins 6.5% of its runs at skill 5 and 1.2% at skill 4.

Today's bot is the better model of a player. The one before stopped rerolling at the first good upgrade on
the counter, even with a full case and no use for it, and stood before the last leg with 1,130 gold unspent
at skill 5. It also planned a checkout as if an upgrade that only counts from some score down counted all
the way, and it went on teasing a rival who no longer falls for it. A person does none of that for long. How
keenly the bot shops is still [a guess](#what-rests-on-a-guess).

So two things are plain. The third target was met before the pass too, once the bot spends its gold: the
pass moved many upgrades and kept the spread, and the gain from 1.46 and 1.66 is the bot's. And **the late
game got much harder for a good player**: skill 5 won 72% of its Thursdays and wins 28%, skill 4 won 33%
and wins 5.7%.

Tuesday and Saturday have no targets in the roadmap. The ones set here:

- **Tuesday** is practice night: skill 2 should see the later venues (it reaches leg 8 in 55% of its
  runs, against 2% on Thursday), and skill 3 should win now and then (8.9%).
- **Saturday** should be hard even for skill 5 (it wins 8.3%) and still worth it: its score is higher than
  Thursday's at every skill, and by the most for those who can take it (29,222 against 21,444 at skill 5).

## Findings

**The ladder was steep early and flat late.** From the second venue on skill 3 won five to seven legs in ten,
so most of its runs were over before leg 8, while skill 5 won nearly nine legs in ten or better all the way to
the last one. The ladder now starts lower and climbs fastest from leg 8 on. Upgrades add nearly 40 points to
skill 5's average over a run, and the rivals grow along with that. Skill 3 gets nearly twice as many runs to
leg 8, and skill 5 has to work for the last two venues: it wins 67%, 77%, 53% and 62% of the legs at the last
one, where it won 89%, 94%, 86% and 88%.

**What separates the skills is the upgrades.** A strong hand gets more out of every upgrade, so skill 4
wins far fewer runs than skill 5 however the ladder is bent: the gap on one leg is modest, and thirteen
legs multiply it. The nights are the answer to that. From skill 3 on each skill has one on which it wins some
runs and loses more.

Five other shapes of legs 8 to 13 were tried to bring skill 4 up from its 5.7% on a Thursday with skill 5 still
between 25% and 35%:

| Averages of the rivals, legs 8 to 13 | Skill 4 wins | Skill 5 wins |
| ------------------------------------ | ------------ | ------------ |
| 70, 92, 92, 106, 109, 122 (as it is) | 5.7%         | 28.4%        |
| 66, 82, 82, 92, 92, 150              | 7.8% ± 1.2   | 30.2% ± 2.1  |
| 66, 84, 80, 94, 90, 146              | 7.8% ± 0.8   | 33.7% ± 1.5  |
| 66, 88, 82, 94, 94, 138              | 8.8% ± 1.3   | 36.6% ± 2.2  |
| 66, 88, 84, 100, 96, 134             | 8.6% ± 0.9   | 37.9% ± 1.5  |
| 66, 89, 86, 101, 98, 138             | 6.7% ± 0.8   | 33.7% ± 1.5  |

At the same rate for skill 5, skill 4 gains one to three points at most. It takes easier legs and a last
boss who averages about 150, whose leg would be over before her three rules get going. The ladder stays as
it is. The one thing the others have going for them is that more runs get to see the last boss: 18% to 26%
of skill 4's instead of 11%.

**A few upgrades won the runs, and many did nothing.** Lodestone Tips pulled in darts from 2 mm off and is
now a legendary that reaches 1.2 mm. Old Faithful, Fat Wire and Friendly Neighbour give less at level 1. Most
upgrades now have three levels, so gold keeps something to buy when the case is full, and the weak ones do
something: House Rules finishes on any treble, Encore pays for every visit of 100 or more, Ice in the Veins
is no longer a legendary, and the steady-hand cards steady more. Top Shelf Only is a trade now, big trebles
for poor singles, and the outlier report rightly says that it hurts a player who hits few trebles.

**Wild Double was the hardest to place.** Finishing on any single is worth more than anything else to a
player whose doubles are weak: at skill 4 it won 1.8 times as much as the median. Raising its price didn't
change that. It now finishes on any bed with 10 or less left, which is still the way out of a missed
double, and no longer the way to win.

**Three habits were gifts.** Copycat, Same Old Double and Unlucky Number let a player who read the card put
the rival off for good: 33, 29 and 21 legs in 100 at skill 5. A rival is now wise to a trick after it has
worked, for one visit, and the unlucky number rattles them less. They are worth 17, 14 and 17: a reward for
paying attention, and still the reason to pick a rival.

_Since M7.T5_ a copycat throws straighter at your number, but with the first two darts of a visit only. With all
three, one cheap dart ruined a strong rival's whole visit, worth 19 legs in 100 at skill 4 and 5. Playing by the
card is now worth 5, 9 and 9 legs in 100 at skill 3, 4 and 5 against the same rival without the habit, over
6,400 legs each. The tables below are from before.

**The riskier card pays early and is a dare late.** Its rival is 6 to 7 points better, and most of its
twists hurt: it is won less often (80% against 88% at skill 5). For that it pays 50 gold, and more with the
harshest twists, against 10. At the second venue that comes out even: at skill 5 a bot that takes it there
and plays safe from then on wins 37.3% of its runs, and one that always plays safe 37.8% (± 1.5). Taken
every time it costs too much: 22.3%. The bot the targets are measured with picks by chance, the riskier card
60 times in 100 at skill 5, so a careful player of that skill wins more runs than the target says.

**Gold has something to buy to the end.** Skill 5 holds about 267 gold before the last leg and spends about
120 a visit all the way. Income wasn't cut to get there: a legendary costs 120, and an upgrade that is
held came round five times as often for its next level, ten times with M7's upgrades in the pool. Since M7.T6
the next level is always for sale in the dart case instead. What goes with a set the player has begun comes
round four times as often, so that M7's upgrades didn't make sets rarer.

## What rests on a guess

- **How the bot shops.** What it buys goes by a hand-made rating of every upgrade (only those of M7's
  upgrades about a whole visit were set again after measuring them), and how long it rerolls by
  the share of its gold a reroll costs. Nobody has watched people shop yet. It matters a lot: the bot's better
  shopping and checkouts took skill 5 from 46% to 72% on the numbers from before the pass. Players who
  leave gold unspent win fewer runs than the tables say.
- **The clock.** Last Call, Closing Time, Last Orders, Gold Watch and the Handful work through how much the
  bot hurries, which nobody has measured. They were left as they were, though the outlier report calls
  Last Call and Closing Time harsh at skills 1 to 3.
- **The hand.** The bot waits for a calm moment better than most people will, so it needs a steady hand less.
  Upgrades that calm the sway are probably worth more to a person than the tables say.
- **Reading the rival.** The bot always plays the answer to a habit. Someone who doesn't read the card gets
  less from it.
- **The sway assist** (off by default) steadies the hand and isn't part of any number here.

## The nights

| Runs won | Skill 1 | Skill 2 | Skill 3 | Skill 4 | Skill 5 |
| -------- | ------- | ------- | ------- | ------- | ------- |
| Tuesday  | 0.0%    | 0.0%    | 8.9%    | 65.2%   | 92.0%   |
| Thursday | 0.0%    | 0.0%    | 0.0%    | 5.7%    | 28.4%   |
| Saturday | 0.0%    | 0.0%    | 0.0%    | 0.7%    | 8.3%    |

| Reached leg 8 | Skill 1 | Skill 2 | Skill 3 | Skill 4 | Skill 5 |
| ------------- | ------- | ------- | ------- | ------- | ------- |
| Tuesday       | 0.8%    | 55.3%   | 98.7%   | 100.0%  | 100.0%  |
| Thursday      | 0.0%    | 1.9%    | 57.5%   | 92.7%   | 98.7%   |
| Saturday      | 0.0%    | 0.5%    | 20.9%   | 60.9%   | 83.5%   |

| Legs won a run | Skill 1 | Skill 2 | Skill 3 | Skill 4 | Skill 5 |
| -------------- | ------- | ------- | ------- | ------- | ------- |
| Tuesday        | 2.9     | 6.5     | 9.9     | 12.3    | 12.9    |
| Thursday       | 0.9     | 3.1     | 6.4     | 9.0     | 10.7    |
| Saturday       | 0.4     | 1.6     | 4.2     | 6.7     | 8.6     |

| Run score | Skill 1 | Skill 2 | Skill 3 | Skill 4 | Skill 5 |
| --------- | ------- | ------- | ------- | ------- | ------- |
| Tuesday   | 3,449   | 7,620   | 12,341  | 15,411  | 16,454  |
| Thursday  | 2,323   | 6,216   | 12,484  | 17,839  | 21,444  |
| Saturday  | 2,780   | 6,515   | 14,559  | 22,885  | 29,222  |

## The styles

On Thursday. The standard error of a win rate is up to 1.5 points.

| Style            | Skill 3 reaches leg 8 | Legs won | Skill 4 wins | Legs won | Skill 5 wins | Legs won |
| ---------------- | --------------------- | -------- | ------------ | -------- | ------------ | -------- |
| House Darts      | 57.5%                 | 6.4      | 5.7%         | 9.0      | 28.4%        | 10.7     |
| The Old Pair     | 53.8%                 | 6.3      | 8.7%         | 9.2      | 34.5%        | 10.9     |
| The Handful      | 73.7%                 | 7.3      | 2.2%         | 8.7      | 29.1%        | 10.9     |
| The All-Weathers | 72.6%                 | 7.0      | 3.7%         | 9.4      | 23.9%        | 10.9     |

Each of the three that have to be unlocked beats the _House Darts_ at something. The _Old Pair_ wins the
most at skills 4 and 5, by 3 and 6 points. That stays: two darts a visit is the hardest to play, and at
skill 3 it gets fewer runs to leg 8 than any other. The _Handful_ gets a weaker player further and is even
with them for a strong one. The _All-Weathers_ get further on average and win less often, with a slot less.

## League night, leg by leg

The share of runs that reached each leg:

| Leg | Skill 1 | Skill 2 | Skill 3 | Skill 4 | Skill 5 |
| --- | ------- | ------- | ------- | ------- | ------- |
| 1   | 100.0%  | 100.0%  | 100.0%  | 100.0%  | 100.0%  |
| 2   | 57.6%   | 95.2%   | 99.9%   | 100.0%  | 100.0%  |
| 3   | 21.4%   | 83.1%   | 98.9%   | 99.9%   | 100.0%  |
| 4   | 5.9%    | 67.6%   | 97.6%   | 99.9%   | 100.0%  |
| 5   | 0.9%    | 36.2%   | 88.4%   | 98.5%   | 99.6%   |
| 6   | 0.0%    | 18.3%   | 81.2%   | 97.4%   | 99.5%   |
| 7   | 0.0%    | 7.5%    | 67.8%   | 95.4%   | 99.1%   |
| 8   | 0.0%    | 1.9%    | 57.5%   | 92.7%   | 98.7%   |
| 9   | 0.0%    | 0.4%    | 32.6%   | 78.5%   | 94.0%   |
| 10  | 0.0%    | 0.0%    | 12.8%   | 58.6%   | 85.0%   |
| 11  | 0.0%    | 0.0%    | 4.2%    | 36.4%   | 68.9%   |
| 12  | 0.0%    | 0.0%    | 1.0%    | 25.2%   | 60.2%   |
| 13  | 0.0%    | 0.0%    | 0.1%    | 10.8%   | 39.5%   |

Legs won of those played, where at least 20 were. The opponent and strength are the ladder's own.

| Leg | Venue            | Opponent             | Skill 1 | Skill 2 | Skill 3 | Skill 4 | Skill 5 |
| --- | ---------------- | -------------------- | ------- | ------- | ------- | ------- | ------- |
| 1   | The Back Room    | Regular at 36        | 35%     | 79%     | 96%     | 100%    | 100%    |
| 2   | The Back Room    | Regular at 40        | 25%     | 71%     | 93%     | 98%     | 100%    |
| 3   | The Back Room    | Peg                  | 21%     | 66%     | 93%     | 99%     | 100%    |
| 4   | The Harbour Bar  | Regular at 48 / 54   | 12%     | 41%     | 76%     | 92%     | 96%     |
| 5   | The Harbour Bar  | Regular at 52 / 58   |         | 40%     | 81%     | 94%     | 98%     |
| 6   | The Harbour Bar  | Desmond              |         | 32%     | 70%     | 90%     | 96%     |
| 7   | The Ski Lodge    | Regular at 59 / 66   |         | 22%     | 75%     | 91%     | 97%     |
| 8   | The Ski Lodge    | Regular at 70 / 77   |         | 15%     | 45%     | 70%     | 84%     |
| 9   | The Ski Lodge    | Anselm               |         |         | 31%     | 60%     | 78%     |
| 10  | The League Final | Regular at 92 / 99   |         |         | 26%     | 50%     | 67%     |
| 11  | The League Final | Regular at 106 / 113 |         |         | 22%     | 59%     | 77%     |
| 12  | The League Final | Regular at 109 / 116 |         |         | 9%      | 35%     | 53%     |
| 13  | The League Final | Hortense             |         |         |         | 45%     | 62%     |

Gold, on average: held as the leg starts, earned in it and spent in the shop before it.

| Leg | Held, skill 3 | Earned | Spent before | Held, skill 5 | Earned | Spent before |
| --- | ------------- | ------ | ------------ | ------------- | ------ | ------------ |
| 1   | 0             | 83     |              | 0             | 85     |              |
| 2   | 13            | 88     | 71           | 11            | 93     | 74           |
| 3   | 36            | 92     | 66           | 19            | 99     | 85           |
| 4   | 92            | 95     | 99           | 33            | 102    | 145          |
| 5   | 121           | 97     | 105          | 47            | 102    | 129          |
| 6   | 151           | 79     | 105          | 64            | 91     | 123          |
| 7   | 199           | 92     | 111          | 98            | 100    | 129          |
| 8   | 226           | 78     | 104          | 120           | 95     | 116          |
| 9   | 256           | 63     | 99           | 148           | 85     | 113          |
| 10  | 307           | 62     | 110          | 198           | 87     | 126          |
| 11  | 330           | 64     | 107          | 218           | 93     | 122          |
| 12  | 344           | 44     | 120          | 240           | 79     | 119          |
| 13  | 327           | 43     | 159          | 267           | 82     | 122          |

## The upgrades

Runs that held it, how many of them were won, and the pick lift with one standard error, over 4,000 runs at
skill 5 and 20,000 at skill 4, which wins one run in 18 and so needs more of them. The table is sorted by
skill 5.

| Upgrade            | Runs, skill 5 | Raw pick-to-win | Pick lift, skill 5 | Runs, skill 4 | Raw pick-to-win | Pick lift, skill 4 |
| ------------------ | ------------- | --------------- | ------------------ | ------------- | --------------- | ------------------ |
| Lodestone Tips     | 2119          | 35%             | 1.18 ± 0.04        | 8780          | 8.6%            | 1.27 ± 0.05        |
| Old Faithful       | 2786          | 33%             | 1.15 ± 0.04        | 11758         | 7.8%            | 1.31 ± 0.04        |
| Fat Wire           | 2293          | 32%             | 1.13 ± 0.04        | 10787         | 7.4%            | 1.24 ± 0.04        |
| Wild Double        | 2340          | 34%             | 1.11 ± 0.04        | 9175          | 8.6%            | 1.24 ± 0.04        |
| Needle Point       | 1706          | 32%             | 1.10 ± 0.05        | 7592          | 7.6%            | 1.16 ± 0.05        |
| Bullseye Lens      | 206           | 31%             | 1.10 ± 0.14        | 1437          | 6.3%            | 1.06 ± 0.11        |
| Top Shelf Only     | 1888          | 33%             | 1.09 ± 0.04        | 7846          | 8.5%            | 1.20 ± 0.05        |
| Sea Legs           | 531           | 31%             | 1.08 ± 0.08        | 3282          | 4.9%            | 0.80 ± 0.06        |
| Brass Barrels      | 1692          | 32%             | 1.07 ± 0.05        | 7659          | 7.4%            | 1.11 ± 0.05        |
| Dinner Plate       | 336           | 30%             | 1.06 ± 0.11        | 2059          | 5.7%            | 0.98 ± 0.09        |
| Encore             | 367           | 31%             | 1.06 ± 0.10        | 2459          | 6.1%            | 0.95 ± 0.08        |
| Day Shift          | 1152          | 30%             | 1.05 ± 0.06        | 6938          | 6.0%            | 0.98 ± 0.05        |
| House Rules        | 505           | 30%             | 1.04 ± 0.08        | 3281          | 5.6%            | 0.89 ± 0.07        |
| Gold Watch         | 192           | 30%             | 1.04 ± 0.14        | 1149          | 6.0%            | 1.05 ± 0.13        |
| Golden Arrows      | 248           | 31%             | 1.04 ± 0.12        | 1922          | 6.0%            | 0.86 ± 0.08        |
| Tab Runner         | 351           | 29%             | 1.02 ± 0.10        | 2258          | 5.5%            | 0.90 ± 0.08        |
| Fresh Flights      | 1357          | 29%             | 1.02 ± 0.05        | 7267          | 5.7%            | 1.00 ± 0.05        |
| Prize Cheque       | 795           | 29%             | 1.02 ± 0.07        | 4849          | 5.9%            | 0.95 ± 0.06        |
| Fast Start         | 1864          | 30%             | 1.01 ± 0.04        | 9208          | 6.3%            | 0.99 ± 0.04        |
| Same Again         | 333           | 28%             | 0.99 ± 0.10        | 2025          | 5.9%            | 1.00 ± 0.09        |
| Bar Towel          | 739           | 28%             | 0.99 ± 0.07        | 5063          | 6.0%            | 1.06 ± 0.06        |
| Silver Service     | 625           | 29%             | 0.98 ± 0.07        | 3924          | 5.7%            | 0.89 ± 0.06        |
| Firm Grip          | 864           | 28%             | 0.98 ± 0.06        | 5076          | 5.7%            | 0.93 ± 0.05        |
| Friendly Neighbour | 1078          | 29%             | 0.98 ± 0.06        | 5537          | 6.7%            | 1.00 ± 0.05        |
| Bull Market        | 347           | 28%             | 0.97 ± 0.10        | 2100          | 5.8%            | 1.00 ± 0.09        |
| Chalk Line         | 673           | 28%             | 0.96 ± 0.07        | 3781          | 5.7%            | 0.86 ± 0.06        |
| Spare Flight       | 815           | 29%             | 0.96 ± 0.06        | 4372          | 5.6%            | 0.81 ± 0.05        |
| Wide Lane          | 2046          | 28%             | 0.93 ± 0.04        | 10239         | 5.7%            | 0.84 ± 0.03        |
| Tip Jar            | 275           | 27%             | 0.93 ± 0.11        | 1910          | 6.2%            | 1.01 ± 0.09        |
| Chalked Fingers    | 1553          | 27%             | 0.92 ± 0.04        | 8400          | 5.2%            | 0.79 ± 0.04        |
| Pint Money         | 828           | 26%             | 0.90 ± 0.06        | 4991          | 5.6%            | 0.92 ± 0.06        |
| Cannonballs        | 140           | 26%             | 0.90 ± 0.15        | 1161          | 6.4%            | 1.06 ± 0.12        |
| Deep Lungs         | 908           | 26%             | 0.89 ± 0.06        | 4975          | 4.9%            | 0.75 ± 0.05        |
| Lucky Bounce       | 1117          | 26%             | 0.86 ± 0.05        | 5733          | 4.6%            | 0.68 ± 0.04        |
| Ice in the Veins   | 1126          | 26%             | 0.85 ± 0.05        | 5723          | 4.9%            | 0.71 ± 0.04        |
| Crowd Pleaser      | 361           | 24%             | 0.85 ± 0.09        | 2281          | 6.0%            | 0.98 ± 0.08        |
| First of the Night | 2437          | 26%             | 0.84 ± 0.03        | 11697         | 5.0%            | 0.72 ± 0.03        |
| Second Wind        | 704           | 24%             | 0.82 ± 0.06        | 3750          | 5.2%            | 0.81 ± 0.06        |
| Slow Pulse         | 1238          | 24%             | 0.81 ± 0.05        | 6207          | 4.7%            | 0.68 ± 0.04        |
| Hot Hand           | 1618          | 25%             | 0.80 ± 0.04        | 7548          | 5.1%            | 0.72 ± 0.04        |
| Closing In         | 1775          | 24%             | 0.79 ± 0.04        | 9391          | 5.1%            | 0.76 ± 0.03        |
| Plumb Bob          | 372           | 22%             | 0.77 ± 0.08        | 2396          | 4.9%            | 0.79 ± 0.07        |

Five upgrades here stay as they are:

- **First of the Night, Closing In, Hot Hand and Slow Pulse** are at the bottom for skills 4 and 5. All four
  calm the sway, and the bot waits for a calm moment better than most people will, so they are probably
  worth more to a person than to the bot. The pass made each of them stronger. More than that waits for real
  throws.
- **Sea Legs** does almost nothing with the _All-Weathers_, who already feel a tenth of a hazard. The upgrade
  helps against hazards and the style has that built in. The shop can still offer it to them.

## Cards, twists and quirks

Legs won on league night with each. A twist is on the card the bot picked at random, and the riskier
card's rival is stronger, so its twists look harsher here than they are. The dealt legs
[below](#dealt-legs) compare them fairly.

| Card    | Skill 3 | Skill 4 | Skill 5 |
| ------- | ------- | ------- | ------- |
| Riskier | 61%     | 72%     | 80%     |
| Safer   | 76%     | 83%     | 88%     |

| Twist           | Skill 3 | Skill 4 | Skill 5 |
| --------------- | ------- | ------- | ------- |
| Long Night      | 78%     | 84%     | 90%     |
| Any Way Home    | 78%     | 85%     | 89%     |
| Side Bet        | 73%     | 82%     | 88%     |
| Happy Hour      | 76%     | 82%     | 87%     |
| Quiet Night     | 66%     | 76%     | 85%     |
| Rowdy House     | 67%     | 77%     | 83%     |
| Closing Time    | 55%     | 73%     | 82%     |
| Winner Stays On | 73%     | 76%     | 80%     |
| Head Start      | 59%     | 68%     | 78%     |
| Short Leg       | 56%     | 70%     | 77%     |

| Habit or house rule   | Skill 3 | Skill 4 | Skill 5 |
| --------------------- | ------- | ------- | ------- |
| Last Orders           | 93%     | 99%     | 100%    |
| Closed for Inspection | 70%     | 90%     | 96%     |
| Same Old Double       | 91%     | 85%     | 88%     |
| Copycat               | 63%     | 77%     | 84%     |
| Unlucky Number        | 75%     | 76%     | 81%     |
| Second Helpings       | 31%     | 60%     | 78%     |
| Shuts Up Shop         | 71%     | 74%     | 76%     |
| Any Other Business    | 0%      | 45%     | 62%     |

## Dealt legs

What each thing is worth in legs won in 100 against an even rival, ± one standard error, from 20,000 dealt legs
a skill (see [the outlier report](../simulator.md#the-outlier-report)). `~` rests on the bot's guessed
hurry, and `*` marks what the report flags.

| Name               | Group           | Skill 1      | Skill 2       | Skill 3       | Skill 4     | Skill 5     |
| ------------------ | --------------- | ------------ | ------------- | ------------- | ----------- | ----------- |
| Fresh Flights      | common          | −1.9 ± 1.9   | +3.6 ± 1.9    | +0.1 ± 1.9    | −1.4 ± 1.9  | −3.3 ± 1.9  |
| Bar Towel          | common          | +0.1 ± 1.9   | +2.3 ± 1.9    | +0.5 ± 1.9    | +0.8 ± 1.9  | +1.1 ± 1.8  |
| Fat Wire           | common          | −0.9 ± 2.3   | +5.0 ± 2.3    | +4.8 ± 2.2    | +4.3 ± 2.3  | +9.5 ± 2.2  |
| Wide Lane          | common          | +6.3 ± 2.2   | +6.4 ± 2.3    | +9.1 ± 2.2    | +4.8 ± 2.2  | +6.0 ± 2.2  |
| Dinner Plate       | common          | −2.0 ± 2.3   | +0.8 ± 2.2    | +2.7 ± 2.2    | +1.5 ± 2.1  | +1.1 ± 2.1  |
| Bullseye Lens      | uncommon        | +0.4 ± 2.3   | +0.7 ± 2.3    | +0.6 ± 2.2    | +7.8 ± 2.1  | +10.0 ± 2.2 |
| Chalk Line         | uncommon        | +2.3 ± 2.4   | +6.6 ± 2.3    | +7.4 ± 2.3    | +4.6 ± 2.2  | +5.2 ± 2.2  |
| Plumb Bob          | uncommon        | +1.5 ± 2.0   | −0.9 ± 2.0    | +2.7 ± 2.0    | +0.7 ± 2.0  | −0.8 ± 2.0  |
| Friendly Neighbour | uncommon        | +6.9 ± 2.3   | +5.1 ± 2.5    | +3.0 ± 2.3    | −2.3 ± 2.3  | +0.0 ± 2.3  |
| Old Faithful       | rare            | +2.8 ± 2.1   | +6.8 ± 2.1    | +3.7 ± 2.0    | +6.6 ± 2.0  | +9.6 ± 2.0  |
| Lodestone Tips     | legendary       | +3.1 ± 1.7   | +4.5 ± 1.7    | +7.2 ± 1.6    | +8.3 ± 1.6  | +8.7 ± 1.6  |
| Needle Point       | rare            | +0.6 ± 2.4   | +1.7 ± 2.4    | +7.6 ± 2.3    | +10.0 ± 2.4 | +6.5 ± 2.3  |
| Chalked Fingers    | common          | +1.3 ± 2.3   | +2.8 ± 2.4    | +0.4 ± 2.4    | +2.8 ± 2.3  | +4.9 ± 2.3  |
| Firm Grip          | common          | −3.1 ± 2.3   | −0.8 ± 2.4    | +2.7 ± 2.4    | +3.5 ± 2.3  | +4.7 ± 2.4  |
| First of the Night | common          | −3.3 ± 2.1   | −2.5 ± 2.2    | +0.2 ± 2.0    | −1.6 ± 2.0  | −1.7 ± 2.0  |
| Closing In         | common          | +0.3 ± 2.1   | +1.1 ± 2.1    | +1.9 ± 2.1    | +0.5 ± 2.1  | +0.9 ± 2.0  |
| Deep Lungs         | uncommon        | +2.8 ± 2.4   | +0.6 ± 2.3    | +1.4 ± 2.3    | +1.9 ± 2.3  | +1.2 ± 2.4  |
| Slow Pulse         | uncommon        | +0.2 ± 2.4   | +6.9 ± 2.3    | +1.5 ± 2.4    | +2.8 ± 2.3  | −1.8 ± 2.3  |
| Second Wind        | uncommon        | +4.4 ± 2.3   | +5.4 ± 2.3    | −0.6 ± 2.3    | +2.1 ± 2.3  | +3.2 ± 2.3  |
| Hot Hand           | uncommon        | +0.1 ± 2.2   | +3.7 ± 2.1    | +0.2 ± 2.1    | −2.0 ± 2.1  | +1.2 ± 2.1  |
| Sea Legs           | uncommon        | +4.6 ± 2.0   | +2.1 ± 2.1    | +0.4 ± 2.0    | +2.5 ± 2.0  | +1.9 ± 1.9  |
| Ice in the Veins   | uncommon        | +1.8 ± 2.1   | +4.9 ± 2.1    | +0.2 ± 2.1    | +3.1 ± 2.1  | +1.5 ± 2.1  |
| Fast Start         | common          | −1.4 ± 2.5   | +6.4 ± 2.4    | +2.4 ± 2.3    | +4.8 ± 2.3  | +5.4 ± 2.2  |
| Day Shift          | common          | +1.9 ± 2.4   | +12.6 ± 2.3 * | +11.9 ± 2.3 * | +4.8 ± 2.4  | +5.9 ± 2.3  |
| Brass Barrels      | rare            | −0.9 ± 2.4   | +0.3 ± 2.4    | +3.0 ± 2.3    | +6.5 ± 2.3  | +11.1 ± 2.2 |
| House Rules        | uncommon        | −0.7 ± 1.5   | +1.1 ± 1.5    | +1.5 ± 1.4    | +2.0 ± 1.4  | +0.9 ± 1.4  |
| Spare Flight       | rare            | +1.9 ± 2.3   | +3.5 ± 2.3    | +8.3 ± 2.3    | +6.8 ± 2.2  | +7.4 ± 2.2  |
| Lucky Bounce       | uncommon        | −0.8 ± 2.1   | +4.2 ± 2.1    | +0.7 ± 2.1    | −2.4 ± 2.1  | +1.9 ± 2.1  |
| Cannonballs        | rare            | −0.9 ± 2.2   | +1.1 ± 2.3    | −3.2 ± 2.3    | +7.6 ± 2.2  | +11.6 ± 2.1 |
| Top Shelf Only     | legendary       | −8.9 ± 1.7 * | −4.0 ± 1.7    | −2.1 ± 1.6 *  | +5.5 ± 1.6  | +6.3 ± 1.6  |
| Wild Double        | legendary       | +5.0 ± 1.6   | +0.8 ± 1.6    | +9.7 ± 1.5    | +5.2 ± 1.5  | +6.3 ± 1.5  |
| Pint Money         | common, gold    | −2.3 ± 2.1   | +2.3 ± 2.1    | +0.9 ± 2.0    | +1.8 ± 2.1  | −0.6 ± 2.0  |
| Bull Market        | common, gold    | −2.9 ± 1.6   | +2.4 ± 1.6    | +0.2 ± 1.6    | −3.0 ± 1.6  | −0.4 ± 1.6  |
| Prize Cheque       | common, gold    | −1.6 ± 1.6   | +1.8 ± 1.6    | −0.8 ± 1.5    | +2.3 ± 1.5  | +0.3 ± 1.5  |
| Gold Watch         | common          | ~−0.8 ± 1.7  | ~+3.3 ± 1.6   | ~+0.7 ± 1.7   | ~+1.1 ± 1.6 | ~+0.5 ± 1.6 |
| Tab Runner         | uncommon, gold  | −2.7 ± 1.7   | +1.1 ± 1.7    | −0.1 ± 1.6    | +0.3 ± 1.6  | +0.3 ± 1.6  |
| Silver Service     | uncommon, gold  | −3.3 ± 1.6   | +2.6 ± 1.6    | −0.4 ± 1.6    | −1.0 ± 1.6  | −2.4 ± 1.5  |
| Same Again         | uncommon, gold  | +0.3 ± 1.6   | +2.4 ± 1.6    | −0.1 ± 1.6    | −0.6 ± 1.6  | +1.0 ± 1.6  |
| Tip Jar            | rare, gold      | −2.0 ± 1.7   | +1.3 ± 1.7    | +0.2 ± 1.7    | +0.0 ± 1.6  | +1.3 ± 1.6  |
| Crowd Pleaser      | rare, gold      | −1.2 ± 1.6   | +0.2 ± 1.6    | +0.5 ± 1.6    | −1.8 ± 1.6  | −0.9 ± 1.6  |
| Encore             | rare, gold      | −2.9 ± 1.6   | +0.4 ± 1.6    | −0.1 ± 1.6    | −0.2 ± 1.6  | −0.4 ± 1.6  |
| Golden Arrows      | legendary, gold | −0.3 ± 1.6   | +2.7 ± 1.7    | +0.7 ± 1.7    | +2.1 ± 1.6  | −1.5 ± 1.6  |

| Name                             | Group           | Skill 1    | Skill 2    | Skill 3    | Skill 4    | Skill 5    |
| -------------------------------- | --------------- | ---------- | ---------- | ---------- | ---------- | ---------- |
| Fat Wire, a level more           | level           | +3.0 ± 1.6 | +2.3 ± 1.6 | +2.6 ± 1.6 | +4.4 ± 1.6 | +3.5 ± 1.5 |
| Wide Lane, a level more          | level           | +3.2 ± 1.5 | +2.9 ± 1.6 | +2.4 ± 1.5 | +2.1 ± 1.6 | −0.3 ± 1.5 |
| Dinner Plate, a level more       | level           | +0.8 ± 1.6 | −1.0 ± 1.5 | −0.3 ± 1.5 | +0.5 ± 1.4 | +1.8 ± 1.4 |
| Bullseye Lens, a level more      | level           | +0.5 ± 1.6 | +0.5 ± 1.6 | +0.5 ± 1.5 | +4.0 ± 1.5 | +2.9 ± 1.5 |
| Chalk Line, a level more         | level           | +6.0 ± 1.6 | +1.4 ± 1.6 | −0.4 ± 1.7 | +0.1 ± 1.5 | −0.9 ± 1.6 |
| Plumb Bob, a level more          | level           | −0.7 ± 1.3 | +1.5 ± 1.3 | −2.0 ± 1.3 | +1.9 ± 1.3 | +1.9 ± 1.2 |
| Friendly Neighbour, a level more | level           | −0.1 ± 1.6 | +6.2 ± 1.7 | +4.1 ± 1.6 | +3.9 ± 1.6 | +3.4 ± 1.6 |
| Old Faithful, a level more       | level           | −0.0 ± 1.4 | −0.3 ± 1.4 | +3.4 ± 1.3 | +2.8 ± 1.3 | +2.9 ± 1.3 |
| Needle Point, a level more       | level           | −1.1 ± 1.7 | +3.6 ± 1.7 | +0.3 ± 1.6 | +2.1 ± 1.6 | +3.9 ± 1.6 |
| Chalked Fingers, a level more    | level           | +1.4 ± 1.6 | +0.2 ± 1.6 | +0.6 ± 1.7 | +0.6 ± 1.6 | −1.4 ± 1.6 |
| Firm Grip, a level more          | level           | +2.1 ± 1.6 | +1.3 ± 1.7 | +0.4 ± 1.7 | +2.2 ± 1.6 | +1.3 ± 1.7 |
| First of the Night, a level more | level           | +2.6 ± 1.4 | +1.7 ± 1.4 | +0.9 ± 1.4 | +1.6 ± 1.3 | +3.0 ± 1.3 |
| Closing In, a level more         | level           | +0.1 ± 1.4 | +2.8 ± 1.4 | +2.4 ± 1.4 | +2.2 ± 1.4 | −1.3 ± 1.3 |
| Deep Lungs, a level more         | level           | −0.4 ± 1.7 | +2.5 ± 1.6 | +2.0 ± 1.6 | +2.0 ± 1.6 | −0.6 ± 1.6 |
| Slow Pulse, a level more         | level           | +1.5 ± 1.7 | −1.1 ± 1.6 | −0.0 ± 1.7 | −0.4 ± 1.6 | +2.8 ± 1.6 |
| Second Wind, a level more        | level           | −2.6 ± 1.6 | −0.9 ± 1.6 | +0.8 ± 1.7 | +0.8 ± 1.6 | −0.9 ± 1.6 |
| Hot Hand, a level more           | level           | −1.2 ± 1.5 | −0.9 ± 1.4 | +0.9 ± 1.4 | +2.2 ± 1.4 | −0.7 ± 1.4 |
| Sea Legs, a level more           | level           | −1.2 ± 1.3 | +0.7 ± 1.3 | +0.3 ± 1.3 | −2.1 ± 1.3 | −0.7 ± 1.3 |
| Ice in the Veins, a level more   | level           | +0.4 ± 1.4 | −0.4 ± 1.4 | +2.2 ± 1.4 | −1.8 ± 1.4 | −0.2 ± 1.3 |
| Fast Start, a level more         | level           | +1.6 ± 1.7 | −0.7 ± 1.6 | +4.1 ± 1.6 | +0.9 ± 1.6 | +0.7 ± 1.6 |
| Day Shift, a level more          | level           | +2.7 ± 1.7 | +0.1 ± 1.6 | −2.3 ± 1.6 | +2.9 ± 1.7 | +2.3 ± 1.6 |
| Brass Barrels, a level more      | level           | +1.9 ± 1.6 | +5.7 ± 1.7 | +3.3 ± 1.6 | +1.6 ± 1.6 | +0.3 ± 1.5 |
| Spare Flight, a level more       | level           | +1.3 ± 1.6 | +1.5 ± 1.6 | +1.0 ± 1.6 | +3.6 ± 1.6 | +4.5 ± 1.5 |
| Lucky Bounce, a level more       | level           | +3.4 ± 1.4 | −0.6 ± 1.4 | +2.1 ± 1.4 | +1.5 ± 1.4 | +1.1 ± 1.3 |
| Cannonballs, a level more        | level           | +0.6 ± 1.5 | +0.2 ± 1.6 | +1.5 ± 1.6 | +2.2 ± 1.5 | +2.4 ± 1.4 |
| Pint Money, a level more         | level, gold     | +1.3 ± 1.4 | +0.0 ± 1.4 | +0.7 ± 1.4 | −0.2 ± 1.4 | +1.5 ± 1.3 |
| Treble Club                      | small set       | +1.5 ± 1.6 | +0.7 ± 1.6 | +4.1 ± 1.5 | +5.5 ± 1.5 | +3.3 ± 1.5 |
| Double Act                       | small set       | +4.6 ± 1.7 | +5.6 ± 1.7 | +4.5 ± 1.7 | +0.7 ± 1.7 | +2.6 ± 1.6 |
| Bull Pen                         | small set       | +2.1 ± 1.9 | +3.5 ± 1.9 | −0.4 ± 1.9 | +1.4 ± 1.9 | +2.6 ± 1.9 |
| Cool Heads                       | small set       | −0.1 ± 1.6 | +2.1 ± 1.6 | +2.1 ± 1.6 | +1.8 ± 1.6 | +1.8 ± 1.6 |
| The Kitty                        | small set, gold | −0.3 ± 1.6 | −0.1 ± 1.6 | −0.1 ± 1.6 | +0.5 ± 1.6 | +2.7 ± 1.6 |
| Treble Club                      | full set        | +3.1 ± 3.3 | +1.6 ± 3.4 | +3.8 ± 3.1 | +4.5 ± 3.1 | +8.2 ± 3.1 |
| Double Act                       | full set        | −3.4 ± 3.4 | −3.6 ± 3.5 | −3.6 ± 3.4 | +5.0 ± 3.3 | +3.9 ± 3.3 |
| Bull Pen                         | full set        | −8.5 ± 3.6 | −2.1 ± 3.6 | +0.4 ± 3.6 | +9.8 ± 3.4 | +9.8 ± 3.2 |
| Cool Heads                       | full set        | +0.3 ± 3.5 | +2.2 ± 3.5 | +1.1 ± 3.5 | +0.1 ± 3.3 | −0.4 ± 3.4 |
| The Kitty                        | full set, gold  | +1.1 ± 3.4 | −3.0 ± 3.5 | +1.3 ± 3.5 | +1.8 ± 3.4 | −5.3 ± 3.3 |

| Name                  | Group       | Skill 1        | Skill 2        | Skill 3        | Skill 4       | Skill 5       |
| --------------------- | ----------- | -------------- | -------------- | -------------- | ------------- | ------------- |
| Happy Hour            | twist, gold | +2.1 ± 1.7     | −1.2 ± 1.7     | −1.8 ± 1.7     | +0.2 ± 1.6    | +0.4 ± 1.6    |
| Short Leg             | twist       | −7.4 ± 1.8 *   | −1.6 ± 1.7     | −5.2 ± 1.7     | −2.6 ± 1.6    | −4.7 ± 1.7    |
| Long Night            | twist       | +4.6 ± 1.7     | −0.1 ± 1.7     | +4.6 ± 1.6 *   | +4.5 ± 1.6    | +3.5 ± 1.6    |
| Side Bet              | twist, gold | +0.8 ± 1.7     | −2.2 ± 1.7     | +0.8 ± 1.7     | +0.8 ± 1.6    | −1.4 ± 1.6    |
| Closing Time          | twist       | ~−17.3 ± 1.7 * | ~−11.8 ± 1.7 * | ~−10.3 ± 1.7 * | ~−4.5 ± 1.6   | ~−2.0 ± 1.6   |
| Head Start            | twist       | −4.5 ± 1.7     | −7.9 ± 1.6 *   | −8.3 ± 1.7     | −9.9 ± 1.7 *  | −9.1 ± 1.6 *  |
| Winner Stays On       | twist       | +1.9 ± 1.7     | +2.9 ± 1.7     | −0.1 ± 1.6     | −2.3 ± 1.6    | −6.2 ± 1.7    |
| Quiet Night           | twist       | −0.1 ± 1.8     | +1.5 ± 1.8     | −3.4 ± 1.7     | +1.2 ± 1.7    | +0.8 ± 1.6    |
| Any Way Home          | twist       | +18.8 ± 1.6 *  | +10.3 ± 1.7 *  | +5.6 ± 1.6 *   | +6.3 ± 1.6 *  | +3.0 ± 1.6    |
| Rowdy House           | twist       | +0.1 ± 1.7     | +0.7 ± 1.7     | −2.7 ± 1.7     | −0.7 ± 1.6    | −2.2 ± 1.6    |
| Copycat               | habit       | +0.3 ± 1.4     | +5.0 ± 1.4     | +9.8 ± 1.4     | +16.2 ± 1.3 * | +16.9 ± 1.3 * |
| Unlucky Number        | habit       | +4.5 ± 1.4     | +1.0 ± 1.5     | +9.3 ± 1.4     | +14.2 ± 1.4   | +17.3 ± 1.3 * |
| Shuts Up Shop         | habit       | +2.3 ± 1.5     | −2.3 ± 1.5     | −2.7 ± 1.5     | −4.4 ± 1.5    | −3.0 ± 1.4    |
| Same Old Double       | habit       | +4.5 ± 1.5     | +4.7 ± 1.5     | +8.8 ± 1.4     | +13.4 ± 1.4   | +14.1 ± 1.3   |
| Last Orders           | rule        | ~+1.5 ± 1.6    | ~+1.1 ± 1.6    | ~−0.0 ± 1.5    | ~−0.2 ± 1.5   | ~−0.0 ± 1.5   |
| Closed for Inspection | rule        | +6.5 ± 1.6     | −1.7 ± 1.6     | +1.6 ± 1.5 *   | −0.0 ± 1.6    | −1.4 ± 1.5    |
| Second Helpings       | rule        | −2.8 ± 1.6     | −5.6 ± 1.6     | −9.3 ± 1.6     | −7.7 ± 1.5    | −8.1 ± 1.5    |
| Any Other Business    | rule        | ~+0.3 ± 1.6    | ~−9.3 ± 1.5    | ~−9.3 ± 1.6    | ~−9.7 ± 1.6   | ~−7.8 ± 1.5   |
| Merry-Go-Round        | hazard      | −4.5 ± 1.1 *   | −5.1 ± 1.1     | −3.9 ± 1.1     | −1.2 ± 1.1    | −1.8 ± 1.1    |
| Worn-Down Bull        | hazard      | +1.5 ± 1.1     | −1.8 ± 1.1     | +0.3 ± 1.1     | −1.9 ± 1.1    | −0.2 ± 1.1    |
| Power Cut             | hazard      | −2.5 ± 1.2     | −3.8 ± 1.2     | −4.1 ± 1.2     | −3.3 ± 1.2    | −3.8 ± 1.1    |
| Sticky Floor          | hazard      | −0.8 ± 1.5     | −3.5 ± 1.5     | −3.8 ± 1.5     | −5.0 ± 1.4    | −3.2 ± 1.4    |
| Wrong Numbers         | hazard      | +1.6 ± 1.4     | −4.5 ± 1.4     | −3.2 ± 1.4     | +0.6 ± 1.3    | +0.8 ± 1.3    |
| Last Call             | hazard      | ~−20.6 ± 1.2 * | ~−17.8 ± 1.2 * | ~−7.7 ± 1.2 *  | ~−3.2 ± 1.2   | ~+0.3 ± 1.2   |
| Jukebox               | hazard      | +0.9 ± 1.5     | −3.3 ± 1.4     | −0.3 ± 1.4     | +1.1 ± 1.4    | −0.5 ± 1.4    |
| Smoke Break           | hazard      | −2.2 ± 2.5     | −2.0 ± 2.5     | +2.9 ± 2.4     | +0.7 ± 2.5    | +3.8 ± 2.3    |
| Heavy Swell           | hazard      | +3.3 ± 1.8     | +2.5 ± 1.9     | −0.2 ± 1.8     | −1.6 ± 1.8    | +2.2 ± 1.8    |
| Black Ice             | hazard      | +1.4 ± 2.0     | −4.8 ± 2.1     | −0.4 ± 2.1     | −0.6 ± 2.1    | +0.4 ± 2.0    |
| Thin Air              | hazard      | +2.5 ± 2.1     | −1.5 ± 2.1     | +1.6 ± 2.0     | −4.7 ± 2.0    | −4.8 ± 2.1    |
| Spotlight             | hazard      | −4.4 ± 1.6     | −5.1 ± 1.5     | −3.3 ± 1.5     | −3.7 ± 1.5    | −3.1 ± 1.5    |

The report still flags these, and each stays as it is:

- **Top Shelf Only** for skills 1 and 3: it is a bet on trebles, and those hands hit few.
- **Day Shift** for skills 2 and 3: a card that helps the weaker hand most is welcome.
- **Head Start and Short Leg** are the riskier card's, and pay the most for a win (65 gold).
- **Closing Time and Last Call** rest on the guessed clock.
- **Any Way Home and Long Night** are the safer card's: it is meant to be the easy way.
- **Merry-Go-Round** for skill 1 only.
- **Closed for Inspection** is the mildest house rule and belongs to the second boss.
- **Copycat and Unlucky Number** for the strongest hands: see the findings.

## Playing it again

The seed is `oche` throughout, the default. The numbers don't depend on the number of workers.

```sh
pnpm sim --runs 4000 --skill 3..5 --tier thursday
pnpm sim --runs 1000 --skill 1,2 --tier thursday
pnpm sim --runs 1000 --tier tuesday
pnpm sim --runs 1000 --tier saturday
pnpm sim --runs 1000 --skill 3..5 --tier thursday --style old-pair   # and handful, all-weathers
pnpm sim --runs 1000 --skill 4,5 --tier thursday --wants all-on-red,bullseye-lens
pnpm sim --outliers 20000
```

The line with `--wants` is newer than this report. It shows what a pair is worth to a bot that goes for it
([Going for a build](../simulator.md#going-for-a-build)), which the pick lift can't: All on Red with a Bullseye
Lens won twice as many runs before its bull went from 150 to 100.

The bots that always take one card are the same bot with `riskierChance` in `src/sim/policy.ts` at 1 and
at 0, and the one that takes the riskier card at the second venue only has `pickCard` go by the leg. They
played 1,000 runs at skills 4 and 5 each. `src/sim/balance.test.ts` and `balance-strong.test.ts` play 200 and 400
runs of the first two targets with every `pnpm test`, with room for their error.

**When `balance-strong.test.ts` turns red**, play a larger sample before changing anything. Its limit of 18% is
close to what skill 5 wins since M7's upgrades: 20.9% of 1,200 runs on four seeds and 19.3% of 800 on
another, about 20.2% together. A fresh sample of 400 falls below the limit about one time in seven.

The numbers from before the pass are those of commit `1f44224`: 1,500 runs a skill with the bot of that
commit (1,000 for skill 4's wins), and 4,000 runs a skill with today's `src/sim/` over that commit's game.
The other way round, with that commit's `src/sim/` over today's game, are 1,000 runs. Skill 4's upgrades are
from `pnpm sim --runs 20000 --skill 4 --tier thursday`.
