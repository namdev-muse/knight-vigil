# Knight's Vigil

A 3D knight's-tour shrine puzzle built with Three.js. Leap the lantern knight across a moonlit ruined chessboard terrace, light every shrine, and return home before the torch burns out. Reading the board is the skill.

**Status: v0.3.0 — M3 feel & juice, live** (12 boards, solver pars strictly increasing 4 → 32; budgets par+6, ranks S ≤ par+1 / A ≤ par+4. M3: the lantern flame is the torch gauge in the world — it gutters at low torch and dies on a torch-out fail; the home banner ripples and quickens when every shrine is lit; denials sound like what refused you and always name the reason; generative music lifts per shrine lit, holds in pause, stops when the torch dies.) Live: https://namdev-muse.github.io/knight-vigil/ · Local play: `npm run serve` (port 8957), then open the printed URL.

![Knight's Vigil menu — the demo knight at work behind the panels](docs/screenshots/menu-1280x720.png)

![Board gameplay — leaping the knight across the moonlit terrace](docs/screenshots/gameplay-1280x720.png)

12 hand-crafted boards with solver-certified pars in a strictly increasing difficulty curve (par 4 → 32; the terrace grows 8×8 → 9×9 → 10×10 → 12×12), a live animated menu (a demo knight leaps the solver route behind the panels), full feedback bundles for every event (leap arc with lantern sway / shrine-light chime + glint / named denials / clear bell / torch-out fail / restart — lit shrines flame, the home banner brightens when the last shrine is lit), Web Audio SFX + generative vigil music that lifts as shrines are lit, particles / trauma shake / hit-stop, per-board best scores with S/A/B clear ranks, accessibility toggles, and bot-verified sim rules. **Depth systems are seeded, not live:** oil flasks (refill +6 torch once per vigil) and rival patrols (per-board schedules; landing on an attacked square on a patrol turn fails the vigil) are defined and unit-tested in `physics.js` but locked in the UI as "?" chips — M4 unlocks them. Every board from #2 onward draws its rival/flask seeds so M4 can switch them on without redrawing the terrace.

## How to play

- **Leap in knight moves** — click a highlighted landing square, or move the cursor with arrow keys / WASD and press Enter. The knight leaps two squares then one to the side, jumping over rubble. Discrete taps only, never holds. Every successful leap costs **1 torch**.
- **Landing on a shrine lights it.** Light **every shrine**, then leap back onto the **home banner square** to clear the board. The home banner brightens when the last shrine is lit.
- Rubble blocks a landing — denied leaps cost nothing and always name the reason ("Not a knight's leap", "Rubble", "Off the board"). There is **no route preview**: reading the board is the skill. Restart is instant with a full torch — failure is cheap.
- Score: 1000 for the clear + 500 per shrine + 50 per torch left over. Best score and rank (S within 1 leap of par · A within 4 · B any other clear) are saved per board; clearing unlocks the next.

## Boards (12)

| # | Board | Terrace | Shrines | Par leaps | Budget (torch) | Identity |
|---|-------|---------|---------|-----------|----------------|----------|
| 1 | First Vigil | 8×8 | 1 | 4 | 10 | Teaching board — one shrine out-and-back with one turn, open terrace, no dead ends to die in |
| 2 | The Broken Colonnade | 8×8 | 2 | 10 | 16 | Two shrines split by a rubble colonnade; route around the broken stone |
| 3 | The Moonlit Court | 8×8 | 3 | 14 | 20 | Three shrines around the court; ordering matters |
| 4 | The Sunken Steps | 8×8 | 3 | 16 | 22 | Two rubble steps cut the terrace; choose your landing side |
| 5 | The Flooded Cloister | 8×8 | 4 | 18 | 24 | Four shrines at the cloister corners; the beeline loops |
| 6 | The Watchtower Court | 8×8 | 4 | 20 | 26 | Home in the corner — only two leaps out, every return earned |
| 7 | The Shattered Arcade | 9×9 | 4 | 22 | 28 | Collapsed arcades wall the terrace into bands; leap the rubble rows |
| 8 | The Drowned Chapel | 9×9 | 6 | 24 | 30 | Six shrines in the chapel dark; order is everything |
| 9 | The Starless Nave | 10×10 | 5 | 26 | 32 | Wider starless nave, two rubble walls, five shrines |
| 10 | The Hollow Bastion | 10×10 | 8 | 28 | 34 | Eight shrines ring the bastion; a long vigil, waste no leap |
| 11 | The Penitent Maze | 10×10 | 8 | 30 | 36 | Eight shrines behind broken walls; commit to a tour |
| 12 | The Final Vigil | 12×12 | 8 | 32 | 38 | The terrace at full extent; eight shrines, one torch |

## Design rules

- **One verb: leap.** Discrete taps only, never holds — so tap-only playtest tooling can genuinely play it.
- **No oracle:** no route preview, no "go this way" hint, no next-step indicator. Legal-move highlights show where the knight *can* go (state), never where it *should* go. Feedback shows where things *are* (shrine flames, home banner brightening), never where they should go.
- **Every denied leap names its reason** (not a knight's leap / rubble / off the board) — never silence.
- Budgets sit at solver par + 6 (tightened from par + 9 at M2), so flailing spends the torch before luck can light every shrine and come home (random-leap bot: 0/50 per board; greedy nearest-shrine bot fails every board).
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
npm run bot           # anti-slop gates: solver clears all 12 boards in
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
