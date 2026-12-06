# Knight's Vigil — devlog

## v0.4.0 — M4 depth systems (2026-12-06, live)

The two seeded systems switch on, tuned so one-strategy play provably fails:

- **Oil flasks live (Boards 4–12):** landing on an amber flask refills +6 torch, once per flask per vigil. Budgets now sit one torch below the cold no-flask par, so the beeline tour runs dark — the flask detour (+2 leaps on most boards) is part of every late tour. The no-flask solver finds no route at all on Boards 4–12 (bot gate). Drained flasks go grey and empty in the world; the HUD chip counts flasks left.
- **Rival patrols live (Boards 7–12):** obsidian rivals patrol every 5th (B7–8), 3rd (B9, B11, B12) or 4th (B10) leap. On a patrol leap, landing on a rival-attacked square ends the vigil. The patrol chip counts down (PATROL IN n → PATROL NEXT LEAP, pulsing crimson), legal-move rings on attacked squares burn crimson on a patrol-next leap, and rivals carry a crimson banner + RIVAL nameplate. Patrol-blind solver routes replayed through the real leap hook are caught on Boards 9, 10 and 12 (bot gate); Boards 7–8 teach the system gently, Board 11's open terrace lets a blind route through — its gate is the flask economy plus the maze walls, stated honestly.
- **Systems interact:** flask routing changes arrival timing against the patrol clock; patrol timing changes which shrine order is affordable. Full-rules solver pars: 4/10/14/18/20/22/24/26/28/28/30/34 (B9/B10 plateau at 28 — B10 adds a second rival and eight shrines). Two flasks were repositioned during tuning (B8 → mid-court, B9 → south nave) so the detour costs real leaps instead of riding the optimal route for free.
- **M3 carry-over closed:** clicking into the open night off the board now names the denial ("Off the board") instead of silence.
- Tests: smoke 192/192, bot gates pass (decision bot clears all 12 at par; no-flask, patrol-blind, greedy, spam and random 0/50 bots all lose where gated), render-check asserts the flask refill bundle, patrol telegraph, and a deliberate rival catch.

## v0.3.0 — M3 feel & juice (2026-12-06, live)

The full feedback tier, audited event by event and made readable in the world, not just in numbers:

- **The lantern is the torch gauge**: the knight's lantern flame shrinks as torch drains, sputters at 3 or less (with the night closing in around the vignette and the low-torch heartbeat), and dies with the vigil on a torch-out fail — the music dies with it.
- **Home banner states in motion**: the banner cloth now ripples in the night air, and quickens when every shrine is lit, on top of the lamp/banner brightening and the clear flare.
- **Landing ring**: every successful leap lands with a dust pulse on the square the knight now occupies (where things ARE, never where they should go).
- **Denials sound like what refused you**: rubble clunks like stone, off-board whooshes into open night, a non-leap thuds — and the toast still names the reason in words. The M2 carry-over is closed: render-check now asserts the denial toast appears, clears the instant a leap succeeds, and expires on its own.
- **Music breathes with the game**: generative lute/pad voices lift per shrine lit (1 → 2 → 3 voices), hold during pause, and stop when the torch dies.
- Render-check asserts every event's bundle same-tick (counter + particles + trauma + glint), the lantern gutter at torch 3, the dead lantern + stopped music on fail, and the 2-shrine music lift. Size sweep adds a 3-frame leap motion sequence and a low-torch state shot.

## v0.2.1 — M2 playtest fixes (2026-12-06, live)

The M2 hand playtest cleared Board 4 at par (S) and Board 8 (A) — FUN GO — but reported Board 12's top-right corner shrine as unreachable. Checked against the shipped sim: the shrine at (11,0) is a legal knight leap from both (9,1) and (10,2), and the solver route uses (9,1) → (11,0) — not a sim bug; the 12×12 perspective rows are simply easy to miscount by eye (the playtester flagged the same). The real friction underneath it is fixed here:

- Shrine-aware mouse raycast: clicking a brazier's bowl/pedestal now leaps to the shrine's own square instead of the floor square behind it.
- A successful leap clears any lingering denial toast immediately (stale "Not a knight's leap" no longer outlives the leap).
- Terrace size is stated in the HUD and on board cards (8×8 / 9×9 / 10×10 / 12×12) so the growing board never surprises.
- Render-check now asserts the corner shrine by real keyboard (cursor + Enter) and real mouse click in CI, so the claim stays refuted.

## v0.2.0 — M2 board craft (2026-12-06, live)

Twelve boards. The M1 live playtest (all 3 boards cleared by hand, FUN GO) left two tuning notes — torch budgets too generous (7–9 spare) and Rank S too easy — and M2 answers both while growing the terrace.

**What's new**:
- 9 new hand-crafted boards (#4–#12) with distinct identities: sunken rubble steps, flooded cloister corners, corner-home watchtower court, shattered-arcade rubble bands, drowned chapel (6 shrines), starless nave, hollow bastion + penitent maze (8 shrines each), and the 12×12 Final Vigil. The terrace grows with the curve (8×8 ×6, 9×9 ×2, 10×10 ×3, 12×12 ×1) so solver par climbs 4 → 10 → 14 → 16 → 18 → 20 → 22 → 24 → 26 → 28 → 30 → 32 — strictly increasing, +2 steps after board 3, no cliff. Par was tuned empirically against the BFS solver: corner homes, approach-square rubble and full rubble bands are the levers that actually lengthen a knight tour (random rubble barely slows a knight, which jumps it).
- Budgets tightened par+9 → par+6 on every board; ranks tightened S ≤ par+1 / A ≤ par+4 (B reachable at par+5…6). Board 1's par-clear score is now 1800 (was 1950); saves from v0.1.0 still load (best scores and unlocks carry over; a v0.1.0 best on boards 1–3 may sit above the new maximum — noted, harmless).
- M4 seeds everywhere: boards 2–12 draw rival knights + oil flasks (2 of each on boards 10–12), still cold/sealed behind the "?" chips.
- Tests scaled: smoke certifies all 12 pars + budgets + seeds + terrace sizes; bot gates (solver at par, random 0/50, greedy/spam/no-input fail) run on all 12; render-check adds the 12×12 finale deep link; size sweep adds mid (board 8) and late (board 12) active-play shots.

**Gates**: see `hidden_files/milestone-M2.md` in the sprint workspace for counts and the live FUN playtest spread (early/mid/late).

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
