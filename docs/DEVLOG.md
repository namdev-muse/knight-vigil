# Knight's Vigil — devlog

## v0.1.0 — M1 core (2026-12-06, local only)

First build of Knight's Vigil, game #28 in the sprint chain (second 3D game of the next loop). Built locally by the Cinder Reef finale run; repo creation, Pages deploy and the live FUN playtest belong to the first milestone run (2026-12-06 02:20 +07). Not yet pushed anywhere.

**The game**: 3D knight's-tour shrine puzzle. Leap the carved ivory lantern knight in knight moves across a moonlit ruined chessboard terrace (ivory/slate squares, broken-stone rubble, shrine braziers, oil flasks, obsidian rival knights, one home banner square), light every shrine, and leap back home before the torch burns out. Reading the board is the skill. Score: 1000 clear + 500/shrine + 50/torch left; best + S/A/B rank saved per board.

**What's in M1**:
- Pure deterministic sim (`physics.js`): leap/light/return rules, named denials (not-a-knight-leap / rubble / off-board / badsquare — cost 0, never silent), torch budget, score/ranks, save key `knight-vigil-save-v1`. Exact BFS solver over (knight square, lit-shrine mask, oil mask, rival phase) certifying par: First Vigil par 4, The Broken Colonnade par 10, The Moonlit Court par 14; budgets par+9.
- Depth systems seeded + unit-tested, locked in UI: oil flasks (refill +6 torch once per flask per vigil; a flask-required synthetic board proves the no-flask solver cannot clear) and rival patrols (per-board schedule; landing on an attacked square on a patrol turn fails the vigil; solver routes patrol-safe). M1 boards run flasks-off / rivals-cold so the core teaches clean; "?" chips name their locks.
- 3 hand-crafted boards with distinct identities (one-shrine teaching out-and-back on an open terrace → rubble colonnade routing with 2 shrines → 3-shrine ordering around the court). Board 1 was tuned empirically: a naive 4-leap out-and-back let the greedy bot beeline home, so the shrine sits where the beeline loops but the read stays one turn — greedy fails, random 0/50, par 4.
- Live 3D menu with a demo knight leaping the solver route behind the panels, screen stack (menu / boards / how to play / settings / pause / complete / game over), torch-gauge HUD (torch biggest, shrine pips, score, time), locked "?" chips, legal-move highlight rings (state only, never a route), keyboard cursor + Enter leaps.
- Authored forms: carved ivory knight with hanging lantern (light + sway), stone shrine braziers that flame when lit, home banner that brightens on full light, obsidian rival knights, broken-stone rubble, procedural ivory/slate stone canvas textures with moss, drifting mist, broken-column backdrop, moon disc, ACES tone mapping, shadow-casting moonlight. Custom carved-stone heraldic UI kit — no generic defaults, no neon.
- Feedback bundles per event (sound/particles/shake/flash/pop/hit-stop), Web Audio synth (leap clop, shrine chime, denied clunk, clear bell, fail) + generative music lifting with shrines lit, accessibility toggles.
- Tests: smoke, bot anti-slop gates, headless render check (real keyboard/click leaps, solver clear of board 1 at par), size-sweep screenshots.

**Design rules kept**: NO route preview or next-step oracle of any kind (Orbit lesson) — legal-move highlights show where the knight *can* go, feedback shows where things *are*, never where they should go. Discrete taps only, never holds (Tide/Cycle lessons). Every denied leap names its reason (Tide lesson).

**Gates (local)**: see `hidden_files/milestone-M1.md` in the sprint workspace for counts — smoke, solver-at-par, random 0/50, greedy/no-input/spam fail everywhere, render check + size sweep.

**Honest limits**: no human hand has played this yet. The FUN verdict rests on the solver + eye-checks until the first milestone live playtest. Watch in that playtest: whether knight-leap reading feels fair at a glance in 3D, and whether Board 1's single turn teaches the L-leap without frustrating.
