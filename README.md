# Knight's Vigil

A 3D knight's-tour shrine puzzle built with Three.js. Leap the lantern knight across a moonlit ruined chessboard terrace, light every shrine, and return home before the torch burns out. Reading the board is the skill.

**Status: v0.1.0 — M1 core, built locally** (3 boards, solver pars strictly increasing 4 → 14. Not yet deployed — the first milestone run creates the repo, deploys Pages, and runs the live FUN playtest.) Local play: `npm run serve` (port 8957), then open the printed URL.

![Knight's Vigil menu — the demo knight at work behind the panels](docs/screenshots/menu-1280x720.png)

![Board gameplay — leaping the knight across the moonlit terrace](docs/screenshots/gameplay-1280x720.png)

3 hand-crafted boards with solver-certified pars in a strictly increasing difficulty curve (par 4 → 14), a live animated menu (a demo knight leaps the solver route behind the panels), full feedback bundles for every event (leap arc with lantern sway / shrine-light chime + glint / named denials / clear bell / torch-out fail / restart — lit shrines flame, the home banner brightens when the last shrine is lit), Web Audio SFX + generative vigil music that lifts as shrines are lit, particles / trauma shake / hit-stop, per-board best scores with S/A/B clear ranks, accessibility toggles, and bot-verified sim rules. **Depth systems are seeded, not live:** oil flasks (refill +6 torch once per vigil) and rival patrols (per-board schedules; landing on an attacked square on a patrol turn fails the vigil) are defined and unit-tested in `physics.js` but locked in the UI as "?" chips — M4 unlocks them.

## How to play

- **Leap in knight moves** — click a highlighted landing square, or move the cursor with arrow keys / WASD and press Enter. The knight leaps two squares then one to the side, jumping over rubble. Discrete taps only, never holds. Every successful leap costs **1 torch**.
- **Landing on a shrine lights it.** Light **every shrine**, then leap back onto the **home banner square** to clear the board. The home banner brightens when the last shrine is lit.
- Rubble blocks a landing — denied leaps cost nothing and always name the reason ("Not a knight's leap", "Rubble", "Off the board"). There is **no route preview**: reading the board is the skill. Restart is instant with a full torch — failure is cheap.
- Score: 1000 for the clear + 500 per shrine + 50 per torch left over. Best score and rank (S within 2 leaps of par · A within 8 · B any other clear) are saved per board; clearing unlocks the next.

## Boards (3)

| # | Board | Shrines | Par leaps | Budget (torch) | Identity |
|---|-------|---------|-----------|----------------|----------|
| 1 | First Vigil | 1 | 4 | 13 | Teaching board — one shrine out-and-back with one turn, open terrace, no dead ends to die in |
| 2 | The Broken Colonnade | 2 | 10 | 19 | Two shrines split by a rubble colonnade; route around the broken stone (cold rival + sealed flask seeds drawn) |
| 3 | The Moonlit Court | 3 | 14 | 23 | Three shrines around the court; ordering matters (cold rival + sealed flask seeds drawn) |

## Design rules

- **One verb: leap.** Discrete taps only, never holds — so tap-only playtest tooling can genuinely play it.
- **No oracle:** no route preview, no "go this way" hint, no next-step indicator. Legal-move highlights show where the knight *can* go (state), never where it *should* go. Feedback shows where things *are* (shrine flames, home banner brightening), never where they should go.
- **Every denied leap names its reason** (not a knight's leap / rubble / off the board) — never silence.
- Budgets sit at solver par + 9, so flailing spends the torch before luck can light every shrine and come home (random-leap bot: 0/50 per board; greedy nearest-shrine bot fails every board).
- **Depth systems seeded at M1:** oil flasks + rival patrols are sim-complete and unit-tested (including a flask-required solver gate and patrol-safe routing), locked in the UI until M4.

## Tech

- Three.js **0.160.0** pinned via jsdelivr import map (`three` + `three/addons/`), no build step, static files.
- `physics.js` is a pure, deterministic simulation core (grid boards, leap/light/return rules, named denials, exact BFS solver over knight square + lit-shrine mask + oil mask + rival phase, oil-flask + rival-patrol rules — no DOM/Three.js, no randomness). `game.js` is the presentation layer (rendering, input, audio, feel, screen stack).
- ACES tone mapping, shadow-casting moonlight key, procedural canvas textures (ivory/slate stone with moss), drifting mist, broken-column backdrop, moon disc. Custom carved-stone heraldic UI kit — no generic defaults, no neon.
- Web Audio synth SFX + generative music that lifts as shrines are lit. Accessibility toggles: shake %, reduce flashing, text size, high contrast.

## Tests

```sh
npm test              # smoke + bot gates
npm run smoke         # sim rules (leaps/denials/light/win/fail/score/rank/save,
                      # par certification, seeded flask + rival rules)
npm run bot           # anti-slop gates: solver clears all 3 boards in
                      # exactly par leaps; random-leap / greedy / spam /
                      # no-input bots fail everywhere
npm run render-check  # headless browser: menu/demo/HUD, real keyboard +
                      # click leaps, named denials, solver clear of board 1
                      # at par, deep links, a11y, portrait — zero errors
npm run screenshots   # size sweep at 1280x720 / 2560x1080 / 1080x2340
                      # + boards 2/3 + fail state — inspect by eye
```

## License

MIT — see [LICENSE](LICENSE).
