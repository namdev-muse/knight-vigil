// Knight's Vigil v0.4.0 — bot harness (anti-slop gates).
// Run: node tests/bot.js
//
// Gates:
//  - Decision bot (BFS solver over knight square + lit-shrine mask +
//    oil mask + rival phase, replayed through the public leap()
//    hook) clears every board within budget, in exactly parLeaps.
//  - No-input bot loses every board (starting state unwon).
//  - Greedy nearest-shrine bot loses every board: it leaps toward
//    the nearest dark shrine (then home) by Manhattan distance and
//    falls for the rubble and the knight geometry — reading the
//    board is the skill, beelining is not.
//  - Spam bots lose every board: one fixed leap-offset forever.
//  - Random-leap bot (uniform random legal leap each turn, 50 seeds
//    per board) wins 0/50 on every board: budgets sit at par+6 so
//    flailing spends the torch before luck can light every shrine
//    and come home (verified 0/50 per board during M2 tuning).
import { BOARDS, LEAPS, startRun, leap, solve, legalLeaps, mulberry32 } from '../physics.js';

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log('  PASS ' + name);
  else { failed++; console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}

const GUARD = 10000;

// Greedy nearest-shrine bot: target the nearest dark shrine by
// Manhattan distance (home once all are lit); leap to the legal
// square that minimizes Manhattan distance to the target.
function greedyRun(board) {
  const run = startRun(board.id);
  let guard = 0;
  while (run.phase === 'playing' && guard++ < GUARD) {
    let target = board.home;
    let bd = Infinity;
    board.shrineStarts.forEach((s, i) => {
      if (run.litMask & (1 << i)) return;
      const d = Math.abs(s.x - run.knight.x) + Math.abs(s.y - run.knight.y);
      if (d < bd) { bd = d; target = s; }
    });
    const legal = legalLeaps(board, run.knight.x, run.knight.y);
    if (!legal.length) break;
    legal.sort((a, c) =>
      (Math.abs(a.x - target.x) + Math.abs(a.y - target.y))
      - (Math.abs(c.x - target.x) + Math.abs(c.y - target.y)));
    if (!leap(run, legal[0].x, legal[0].y)) break;
  }
  return run;
}

for (const board of BOARDS) {
  const sol = solve(board);
  check(`board ${board.id} ${board.name}: solver finds a solution`, sol !== null);
  if (sol) {
    const run = startRun(board.id);
    for (const d of sol.path) leap(run, d.x, d.y);
    check(`board ${board.id}: decision bot clears (torch economy respected)`,
      run.phase === 'won' && run.torch >= 0,
      `phase=${run.phase} leaps=${run.leaps} torch=${run.torch}`);
    check(`board ${board.id}: decision bot leaps == parLeaps (${board.parLeaps})`,
      sol.leaps === board.parLeaps && run.leaps === board.parLeaps,
      `solver=${sol.leaps} replayed=${run.leaps}`);
  }

  // M4 one-strategy gates: no-flask play runs dark on flask boards;
  // patrol-blind play is caught on the late rival boards.
  if (board.flasksEnabled) {
    check(`board ${board.id}: no-flask one-strategy bot has no route (flask gate)`,
      solve(board, { ignoreFlasks: true }) === null);
  }
  if (board.rivalSchedule && [9, 10, 12].includes(board.id)) {
    const blind = solve(board, { ignoreRivals: true });
    let blindPhase = 'nosol';
    if (blind) { const r = startRun(board.id); for (const d of blind.path) leap(r, d.x, d.y); blindPhase = `${r.phase}/${r.failReason}`; }
    check(`board ${board.id}: patrol-blind one-strategy bot is caught (patrol gate)`, blindPhase === 'lost/rival', blindPhase);
  }

  const idle = startRun(board.id);
  check(`board ${board.id}: no-input bot loses`, idle.phase !== 'won');

  const greedy = greedyRun(board);
  check(`board ${board.id}: greedy nearest-shrine bot loses`, greedy.phase !== 'won',
    `phase=${greedy.phase} lit=${greedy.litCount}/${board.shrineStarts.length} leaps=${greedy.leaps}`);

  for (let i = 0; i < LEAPS.length; i++) {
    const spam = startRun(board.id);
    let guard = 0;
    while (spam.phase === 'playing' && guard++ < GUARD) {
      leap(spam, spam.knight.x + LEAPS[i].dx, spam.knight.y + LEAPS[i].dy);
    }
    check(`board ${board.id}: spam-leap-${i} bot loses`, spam.phase !== 'won', `phase=${spam.phase}`);
  }

  let wins = 0;
  const SEEDS = 50;
  for (let s = 0; s < SEEDS; s++) {
    const rng = mulberry32(1000 + board.id * 101 + s);
    const run = startRun(board.id);
    let guard = 0;
    while (run.phase === 'playing' && guard++ < GUARD) {
      const legal = legalLeaps(board, run.knight.x, run.knight.y);
      if (!legal.length) break;
      const d = legal[Math.floor(rng() * legal.length)];
      leap(run, d.x, d.y);
    }
    if (run.phase === 'won') wins++;
  }
  check(`board ${board.id}: random-leap bot wins 0/${SEEDS}`, wins === 0, `wins=${wins}`);
}

if (failed > 0) { console.error(`bot: ${failed} failure(s)`); process.exit(1); }
console.log('bot: all gates pass');
