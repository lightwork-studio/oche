# Oche

Oche (working title) is a first-person darts roguelike for desktop, built with TypeScript and
Three.js. You play 501 against a ladder of rivals on a late-night bar league, spend your winnings
on upgrades, and survive the hazards the venues throw at you.

- [Plan](docs/plan.md): the game design, the tech stack and the architecture
- [Roadmap](docs/roadmap.md): milestones and tasks, and what each one waits for
- [Simulator](docs/simulator.md): the bots that play the game for balance, and what they are set by
- [Bug hunt](docs/bug-bash.md): the bugs found before 1.0, and which are fixed
- [Contributing](CONTRIBUTING.md) and [review and merge](docs/review-and-merge.md)

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm dev            # play with hot reload
pnpm check:static   # lint, types, tests and build. CI adds the browser tests
pnpm shots          # screenshots of every scenario in test-results/shots/
pnpm store:shots    # the Steam page's pictures. docs/store/README.md has these and the trailer
```

## License

Copyright (c) 2026 Tim Weber. All rights reserved. The source is not open source. See
[LICENSE.md](LICENSE.md).
