# The trailer's shot list

`pnpm store:trailer` films `TRAILER` in `src/scenarios/store/trailer.ts` and joins it: 37.4 seconds at 30
frames a second. Each shot is a scenario played frame by frame, so what it shows is the game as it runs.

| #   | Shot                   | Length | What is there to see                                      |
| --- | ---------------------- | ------ | --------------------------------------------------------- |
| 1   | `maximum`              | 3.3 s  | The Back Room: three darts, a 180, and the regulars go up |
| 2   | `trailer-card-goal`    | 1.3 s  | "Finish on a double."                                     |
| 3   | `checkout`             | 3.1 s  | The Ski Lodge: 20 left, the hand waits, double 10 and out |
| 4   | `trailer-card-gold`    | 1.2 s  | "Every dart pays."                                        |
| 5   | `streak`               | 1.7 s  | Two trebles, and the gold and the streak go up            |
| 6   | `shop`                 | 1.8 s  | The shop with a full dart case                            |
| 7   | `trailer-card-hazards` | 1.3 s  | "Every pub fights back."                                  |
| 8   | `swell`                | 1.9 s  | The Harbour Bar: the board rides the swell                |
| 9   | `smoke`                | 1.7 s  | The Back Room: smoke over half the board                  |
| 10  | `ice`                  | 1.7 s  | The Ski Lodge: iced rings                                 |
| 11  | `clock`                | 1.6 s  | A twist: the short clock runs out                         |
| 12  | `spotlight`            | 2.0 s  | The League Final: the light leaves the board              |
| 13  | `trailer-card-run`     | 1.7 s  | "Four venues. Four bosses. One run."                      |
| 14  | `opponents`            | 1.6 s  | The riskier rival or the gentler one                      |
| 15  | `harbour`              | 2.0 s  | A 180 at the Harbour Bar                                  |
| 16  | `boss`                 | 1.8 s  | Hortense, the last boss, and her house rule               |
| 17  | `boss-leg`             | 1.8 s  | Her leg: a quarter of the board shut, and she throws      |
| 18  | `last-leg`             | 2.3 s  | Double 20 wins the run, and the whole hall is up          |
| 19  | `trailer-end`          | 3.6 s  | The game's name over the hall                             |

## Sound

The script writes two files. `trailer-silent.mp4` has no sound. `trailer.mp4` has the same pictures with the
game's own: the script notes which sounds the game asks for in each shot, and the game's mixer renders
them offline (`recordAudio` in `src/testing/audio-lab.ts`), over the League Final's tune and its crowd.

Two things differ from the game. One tune runs through the whole trailer, whichever pub is on screen. And
the crowd's reactions all have the same strength, because the game doesn't note how strong each one was.

**Nobody has listened to it yet.** Its levels were only measured. Hear it once before it goes up.
