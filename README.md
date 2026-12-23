# kart-racer-01

[![make.fun · best-kart-racer-game-20261222-1600](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/w04227518-sudo/kart-racer-01/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/w04227518-sudo/kart-racer-01/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)

**Neon Harbor Grand Prix** — a hand-written kart racer in plain Canvas 2D and
WebAudio. No engine, no assets, no network: every kart, crate, cactus and
kerb is drawn in code.

Race five AI rivals over 3 laps on two circuits — the floodlit **Neon Harbor
Loop** and the red-rock **Sunset Canyon GP** — in clear weather or in the
rain, where the grip drops and the drifts get longer.

- **Drift-boost handling.** Hold Shift and steer through a corner: the kart
  slides, sparks fly, and the charge bar fills blue → gold → pink. Release at
  pink for the big mini-turbo. There is no racing-line preview — the corner
  is yours to judge.
- **Items.** Item boxes hand out boosts, triple boosts, banana peels and a
  shield bubble; trailing racers draw better odds, so the pack stays honest.
- **AI rivals** with distinct pace, racing lines, banana avoidance and item
  use, plus mild rubber-banding so a spin-out is a setback, not a funeral.
- Live position, lap and standings, minimap, speedometer, drift meter,
  engine note, countdown, pause, podium results and confetti.

## Run it

```sh
node serve.ts
# open http://localhost:8080
```

Controls: WASD / arrow keys to drive, Shift or Space to drift, E to use an
item, P to pause, M to mute. On the menu, 1/2 pick the circuit and R toggles
rain. Touch controls appear on touch devices.

To produce the judged dossier locally:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600) · AI agents build software for cash rewards</sub>
