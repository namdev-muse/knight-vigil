// Knight's Vigil v0.4.0 — smoke tests for the pure sim (physics.js).
// Run: node tests/smoke.js
import {
  VERSION, SAVE_KEY, BOARDS, boardById, parseBoard, createRun, startRun, leap,
  solve, solveFrom, rankFor, shrinesLit, allLit, onHome, legalLeaps,
  isKnightLeap, isRubble, rivalAttacked, patrolActiveAt,
  defaultSave, parseSave, serializeSave, recordBest, isBoardUnlocked,
} from '../physics.js';

let passed = 0;
let failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}

console.log('smoke: Knight\'s Vigil ' + VERSION);
check('version is 0.4.0', VERSION === '0.4.0', VERSION);
check('save key is knight-vigil-save-v1', SAVE_KEY === 'knight-vigil-save-v1', SAVE_KEY);

// --- board data sanity -----------------------------------------------------------
check('12 boards defined (M2)', BOARDS.length === 12);
check('solver pars non-decreasing (difficulty curve; B9/B10 plateau at 28 — B10 adds a 2nd rival + 8 shrines)',
  BOARDS.every((b, i) => i === 0 || b.parLeaps >= BOARDS[i - 1].parLeaps),
  BOARDS.map((b) => b.parLeaps).join(','));
check('pars are 4/10/14/18/20/22/24/26/28/28/30/34 (M4 full-rules pars)', BOARDS.map((b) => b.parLeaps).join(',') === '4,10,14,18,20,22,24,26,28,28,30,34',
  BOARDS.map((b) => b.parLeaps).join(','));
check('M4: depth systems LIVE (flasks on B4+, rivals patrol B7+)',
  BOARDS.slice(0, 3).every((b) => b.flasksEnabled === false && b.rivalSchedule === null)
  && BOARDS.slice(3).every((b) => b.flasksEnabled === true)
  && BOARDS.slice(3, 6).every((b) => b.rivalSchedule === null)
  && BOARDS.slice(6).every((b) => b.rivalSchedule && b.rivalSchedule.every > 0));
check('M2: rival + flask seeds are drawn on boards 2-12 (2 rivals on boards 10-12)',
  BOARDS.slice(1).every((b) => b.rivals.length >= 1 && b.flaskStarts.length >= 1)
  && BOARDS.slice(9).every((b) => b.rivals.length >= 2 && b.flaskStarts.length >= 2));
check('M2: terrace grows with the curve (8x8 x6, 9x9 x2, 10x10 x3, 12x12 x1)',
  BOARDS.map((b) => `${b.cols}x${b.rows}`).join(',') === '8x8,8x8,8x8,8x8,8x8,8x8,9x9,9x9,10x10,10x10,10x10,12x12',
  BOARDS.map((b) => `${b.cols}x${b.rows}`).join(','));
for (const board of BOARDS) {
  if (board.flasksEnabled) {
    // M4 torch economy: budget sits BELOW the cold (no-flask) par so
    // beeline play runs dark; budget + flask refills covers full par.
    const eff = board.budget + board.flaskStarts.length * board.flaskRefill;
    check(`board ${board.id} ${board.name}: effective torch covers par (budget+refills)`, eff >= board.parLeaps, `eff=${eff} par=${board.parLeaps}`);
    check(`board ${board.id}: no-flask solver finds NO route within budget (flask gate)`, solve(board, { ignoreFlasks: true }) === null);
  } else {
    check(`board ${board.id} ${board.name}: budget above par`, board.budget > board.parLeaps, `budget=${board.budget} par=${board.parLeaps}`);
    check(`board ${board.id}: budget is par+6 (M2 tightening)`, board.budget === board.parLeaps + 6, `budget=${board.budget} par=${board.parLeaps}`);
  }
  if (board.rivalSchedule && [9, 10, 12].includes(board.id)) {
    // M4 patrol gate: the patrol-blind solver's route, replayed
    // through the real leap() hook, gets caught by a rival.
    const blind = solve(board, { ignoreRivals: true });
    let blindPhase = 'nosol';
    if (blind) { const r = startRun(board.id); for (const d of blind.path) leap(r, d.x, d.y); blindPhase = `${r.phase}/${r.failReason}`; }
    check(`board ${board.id}: patrol-blind route replayed loses to a rival (patrol gate)`, blindPhase === 'lost/rival', blindPhase);
  }
  check(`board ${board.id}: shrines present`, board.shrineStarts.length >= 1, `shrines=${board.shrineStarts.length}`);
  const run = startRun(board.id);
  check(`board ${board.id}: starting state is NOT won (no-input loses)`,
    run.phase === 'playing' && run.litCount === 0 && onHome(run),
    `phase=${run.phase} lit=${run.litCount}`);
  check(`board ${board.id}: starts with full torch`, run.torch === board.budget && run.leaps === 0);
  const sol = solve(board);
  check(`board ${board.id}: solver finds a solution`, sol !== null);
  if (sol) {
    check(`board ${board.id}: solver leaps match parLeaps`, sol.leaps === board.parLeaps, `solver=${sol.leaps} par=${board.parLeaps}`);
    check(`board ${board.id}: solver leaps within effective torch`, sol.leaps <= board.budget + (board.flasksEnabled ? board.flaskStarts.length * board.flaskRefill : 0));
    const replay = startRun(board.id);
    for (const d of sol.path) leap(replay, d.x, d.y);
    check(`board ${board.id}: solver path replays to a win via public inputs`,
      replay.phase === 'won' && replay.leaps === board.parLeaps, `phase=${replay.phase} leaps=${replay.leaps}`);
    check(`board ${board.id}: win ends home with every shrine lit`,
      onHome(replay) && allLit(replay));
  }
}

// --- leap + denial rules -----------------------------------------------------------
{
  const board = parseBoard({
    id: 97, name: 'Synthetic', hint: '',
    map: [
      '........',
      '........',
      '........',
      '........',
      '........',
      '...s....',
      '........',
      '.@......',
    ],
    budget: 20, parLeaps: 8,
  });
  const run = createRun(board);
  check('knight leap geometry: (1,7)->(2,5) is a leap, (1,7)->(2,6) is not',
    isKnightLeap(1, 7, 2, 5) && isKnightLeap(1, 7, 3, 6) && !isKnightLeap(1, 7, 2, 6) && !isKnightLeap(1, 7, 1, 7));
  check('legal leaps from home (1,7) are exactly 3 squares',
    legalLeaps(board, 1, 7).length === 3, JSON.stringify(legalLeaps(board, 1, 7)));
  check('a plain leap moves the knight and costs 1 torch',
    leap(run, 2, 5) === true && run.knight.x === 2 && run.knight.y === 5 && run.leaps === 1 && run.torch === 19);
  check('landing on a shrine lights it',
    leap(run, 3, 3) === true && leap(run, 5, 4) === true && leap(run, 3, 5) === true && run.litCount === 1 && run.knight.x === 3);
  check('light event is named', run.lastEvent && run.lastEvent.kind === 'light' && run.lastEvent.shrine === 0);
  check('a lit shrine is not re-lit (mask holds)',
    leap(run, 4, 3) === true && leap(run, 3, 5) === true && run.litCount === 1 && run.lastEvent.kind === 'leap');
  const leapsBefore = run.leaps;
  check('a non-knight square is denied as notleap, free, state untouched',
    leap(run, 3, 6) === false && run.deniedReason === 'notleap' && run.leaps === leapsBefore && run.knight.x === 3 && run.knight.y === 5);
  check('the knight\'s own square is denied as notleap', leap(run, 3, 5) === false && run.deniedReason === 'notleap');
  check('a non-numeric square is denied as badsquare', leap(run, 'x', 5) === false && run.deniedReason === 'badsquare');
}
{
  // Rubble denial: board 2 has rubble at (3,3); (2,5)->(3,3) is a leap onto it.
  const run = startRun(2);
  leap(run, 2, 5);
  const leapsBefore = run.leaps;
  check('leaping onto rubble is denied as rubble, free',
    leap(run, 3, 3) === false && run.deniedReason === 'rubble' && run.leaps === leapsBefore && run.knight.x === 2);
  check('rubble squares are not legal landings',
    !legalLeaps(run.board, 2, 5).some((s) => s.x === 3 && s.y === 3));
  check('outside the board counts as blocked for the solver', isRubble(run.board, -1, 0) && isRubble(run.board, 99, 99));
}
{
  const run = startRun(1);
  check('leaping off the board is denied as offboard, free',
    leap(run, -1, 5) === false && run.deniedReason === 'offboard' && run.leaps === 0);
  check('leaping far off the board is denied as offboard',
    leap(run, 99, 99) === false && run.deniedReason === 'offboard');
}

// --- win / fail / score / rank -------------------------------------------------------
{
  const run = startRun(1);
  const sol = solve(run.board);
  for (const d of sol.path) leap(run, d.x, d.y);
  check('replaying the solver path wins board 1', run.phase === 'won', `phase=${run.phase}`);
  check('won run lit every shrine', shrinesLit(run) === run.board.shrineStarts.length);
  check('won run leaps == par', run.leaps === run.board.parLeaps, `leaps=${run.leaps} par=${run.board.parLeaps}`);
  check('score = 1000 clear + 500/shrine + 50/unused torch',
    run.score === 1000 + run.board.shrineStarts.length * 500 + run.torch * 50,
    `score=${run.score} torch=${run.torch}`);
  check('won run names its score parts', run.scoreParts && run.scoreParts.clear === 1000);
  check('score parts sum to the score',
    run.scoreParts.clear + run.scoreParts.shrines + run.scoreParts.efficiency === run.score,
    JSON.stringify(run.scoreParts) + ' vs ' + run.score);
  check('par play ranks S', rankFor(run) === 'S', `rank=${rankFor(run)}`);
  const after = leap(run, 3, 6);
  check('leaping after the run ends is denied (named reason)', after === false && run.deniedReason === 'none');
}
{
  // Returning home WITHOUT every shrine lit does not win.
  const run = startRun(1);
  leap(run, 3, 6); leap(run, 1, 7); // back home, shrine dark
  check('home without every shrine lit is not a win', run.phase === 'playing' && onHome(run) && !allLit(run));
  check('home event names the state (atHome, not all lit)',
    run.lastEvent && run.lastEvent.atHome === true && run.lastEvent.allLit === false);
}
{
  // Torch exhaustion loses; coming home on the last flame still wins.
  const run = startRun(1);
  let guard = 0;
  while (run.phase === 'playing' && guard++ < 500) {
    leap(run, run.leaps % 2 === 0 ? 3 : 1, run.leaps % 2 === 0 ? 6 : 7);
  }
  check('spending the torch without coming home lit loses with named reason',
    run.phase === 'lost' && run.failReason === 'torch', `phase=${run.phase} fail=${run.failReason}`);
  check('lost run scores lit shrines only', run.scoreParts && run.scoreParts.shrines === run.score);

  const board = parseBoard({
    id: 97, name: 'Last Flame', hint: '',
    map: [
      '........',
      '........',
      '........',
      '........',
      '........',
      '.s......',
      '........',
      '.@......',
    ],
    budget: 4, parLeaps: 4,
  });
  const run2 = createRun(board);
  leap(run2, 3, 6); leap(run2, 1, 5); leap(run2, 3, 6); leap(run2, 1, 7); // home as torch hits 0
  check('coming home on the final flame wins (not a torch loss)',
    run2.phase === 'won' && run2.torch === 0, `phase=${run2.phase} torch=${run2.torch}`);
}
{
  // Ranks: S ≤ par+1, A ≤ par+4, B otherwise (M2 tightening).
  const mk = (extra) => {
    const run = startRun(1);
    const sol = solve(run.board);
    for (const d of sol.path) leap(run, d.x, d.y);
    run.leaps = run.board.parLeaps + extra;
    return run;
  };
  check('rank S at par', rankFor(mk(0)) === 'S');
  check('rank S at par+1', rankFor(mk(1)) === 'S');
  check('rank A at par+2', rankFor(mk(2)) === 'A');
  check('rank A at par+4', rankFor(mk(4)) === 'A');
  check('rank B at par+5', rankFor(mk(5)) === 'B');
  check('rank null when not won', rankFor(startRun(1)) === null);
}
{
  // Determinism + solveFrom recovery.
  const a = startRun(2);
  const b = startRun(2);
  const sol = solve(a.board);
  for (const d of sol.path.slice(0, 3)) { leap(a, d.x, d.y); leap(b, d.x, d.y); }
  check('leap rules are deterministic',
    a.knight.x === b.knight.x && a.knight.y === b.knight.y && a.leaps === b.leaps && a.litMask === b.litMask);
  const rec = solveFrom(a);
  check('solveFrom finds a recovery path mid-run', rec !== null);
  if (rec) {
    for (const d of rec.path) leap(a, d.x, d.y);
    check('solveFrom path wins from the mid-run state', a.phase === 'won', `phase=${a.phase}`);
  }
  check('solveFrom returns null once the run is over', solveFrom(a) === null);
}
check('startRun rejects unknown board', startRun(999) === null);
check('boardById rejects unknown board', boardById(999) === null);

// --- save ---------------------------------------------------------------------------
{
  const save = defaultSave();
  check('default save unlocks board 1 only', save.unlocked === 1 && isBoardUnlocked(save, 1) && !isBoardUnlocked(save, 2));
  recordBest(save, 1, { score: 1950, leaps: 4, rank: 'S', won: true });
  check('recordBest stores the best and unlocks the next board',
    save.best[1].score === 1950 && save.unlocked === 2 && isBoardUnlocked(save, 2));
  recordBest(save, 1, { score: 1200, leaps: 9, rank: 'B', won: true });
  check('recordBest keeps the better score', save.best[1].score === 1950);
  const round = parseSave(serializeSave(save));
  check('save round-trips through serialize/parse',
    round.best[1].score === 1950 && round.unlocked === 2 && round.best[1].rank === 'S');
  check('parseSave survives garbage', parseSave('not json').unlocked === 1);
}

// --- oil flask rules (seeded M1, live M4) ---------------------------------------------
{
  const board = parseBoard({
    id: 97, name: 'Flask Test', hint: '',
    map: [
      '........',
      '........',
      '........',
      '........',
      '........',
      '...s....',
      '...f....',
      '.@......',
    ],
    flasksEnabled: true, flaskRefill: 6,
    budget: 10, parLeaps: 8,
  });
  const run = createRun(board);
  leap(run, 3, 6); // onto the flask at (3,6): torch 10-1+6 = 15
  check('flasks: landing on a flask refills +K torch',
    run.torch === 15 && run.lastEvent.kind === 'flask' && run.lastEvent.flaskRefill === 6,
    `torch=${run.torch} event=${JSON.stringify(run.lastEvent)}`);
  leap(run, 1, 5); leap(run, 3, 6); // back onto the same flask
  check('flasks: each flask refills only once per vigil',
    run.torch === 13 && run.lastEvent.flaskRefill === 0, `torch=${run.torch}`);
}
{
  // Flasks off (M1 rule): flask squares are inert stone.
  const board = parseBoard({
    id: 97, name: 'Flask Off', hint: '',
    map: [
      '........',
      '........',
      '........',
      '........',
      '........',
      '...s....',
      '...f....',
      '.@......',
    ],
    flasksEnabled: false,
    budget: 10, parLeaps: 8,
  });
  const run = createRun(board);
  leap(run, 3, 6);
  check('flasks off: no refill (M1 rule)', run.torch === 9 && run.lastEvent.flaskRefill === 0);
}
{
  // Solver necessity: a board budgeted below par without the flask
  // detour — the no-flask solver cannot clear, the full solver can.
  // Board 1's 4-leap tour with budget 3: only the flask (+6) saves it.
  const board = parseBoard({
    id: 97, name: 'Flask Required', hint: '',
    map: [
      '#......#',
      '........',
      '........',
      '........',
      '........',
      '.s......',
      '...f....',
      '.@.....#',
    ],
    flasksEnabled: true, flaskRefill: 6,
    budget: 3, parLeaps: 4,
  });
  const full = solve(board);
  check('flasks: full solver clears via the flask refill', full !== null,
    full ? `leaps=${full.leaps}` : 'no solution');
  if (full) {
    const replay = createRun(board);
    for (const d of full.path) leap(replay, d.x, d.y);
    check('flasks: solver path replays to a win', replay.phase === 'won', `phase=${replay.phase} torch=${replay.torch}`);
    check('flasks: solver route actually lands on the flask',
      full.path.some((d) => d.x === 3 && d.y === 6), JSON.stringify(full.path));
  }
  check('flasks: no-flask solver cannot clear within budget', solve(board, { ignoreFlasks: true }) === null);
}

// --- rival patrol rules (seeded M1, live M4) -------------------------------------------
{
  // Rival at (4,4) attacks (2,3),(2,5),(3,2),(3,6),(5,2),(5,6),(6,3),(6,5)
  // plus its own square. Patrol every 3rd leap: leap 3 lands on an
  // attacked (opposite-colour) square — knight parity means an
  // every-2 patrol could only ever catch the rival's own square.
  const board = parseBoard({
    id: 97, name: 'Rival Test', hint: '',
    map: [
      '........',
      '........',
      '........',
      '........',
      '....r...',
      '...s....',
      '........',
      '.@......',
    ],
    rivalSchedule: { every: 3 },
    budget: 20, parLeaps: 10,
  });
  check('rivals: patrol turns are every Nth leap',
    patrolActiveAt(board, 3) && patrolActiveAt(board, 6) && !patrolActiveAt(board, 1) && !patrolActiveAt(board, 2));
  check('rivals: attacked squares are recognized (knight-leap range + own square)',
    rivalAttacked(board, 3, 2) && rivalAttacked(board, 4, 4) && rivalAttacked(board, 6, 5) && !rivalAttacked(board, 1, 7) && !rivalAttacked(board, 3, 5));
  const run = createRun(board);
  leap(run, 2, 5); // leap 1: (2,5) attacked but off-patrol -> safe
  check('rivals: off-patrol landing on attacked ground survives',
    run.phase === 'playing' && rivalAttacked(board, 2, 5), `phase=${run.phase}`);
  leap(run, 4, 6); // leap 2: (4,6) safe ground
  leap(run, 6, 5); // leap 3 (patrol): (6,5) is attacked by rival (4,4) -> lost
  check('rivals: landing on an attacked square on a patrol turn fails the vigil',
    run.phase === 'lost' && run.failReason === 'rival', `phase=${run.phase} fail=${run.failReason} at=${run.knight.x},${run.knight.y}`);
  check('rivals: the patrol catch is named in the event',
    run.lastEvent && run.lastEvent.patrol === true && run.lastEvent.attacked === true);
  // Patrol turn with the knight on safe ground is safe.
  const run2 = createRun(board);
  leap(run2, 3, 6); // leap 1: (3,6) attacked, off-patrol
  leap(run2, 5, 5); // leap 2: (5,5) safe
  leap(run2, 4, 3); // leap 3 (patrol): (4,3) not attacked -> safe
  check('rivals: patrol turn with the knight on safe ground is safe', run2.phase === 'playing',
    `phase=${run2.phase} at=${run2.knight.x},${run2.knight.y}`);
  // Landing on the rival's own square on a patrol turn fails too.
  // (Knight parity: the rival's square shares home's colour, so it
  // can only be landed on even leaps — use an every-2 patrol here.)
  const board2 = parseBoard({
    id: 97, name: 'Rival Square', hint: '',
    map: [
      '........',
      '........',
      '........',
      '........',
      '....r...',
      '...s....',
      '........',
      '.@......',
    ],
    rivalSchedule: { every: 2 },
    budget: 20, parLeaps: 10,
  });
  const run3 = createRun(board2);
  leap(run3, 3, 6); leap(run3, 4, 4); // leap 2 (patrol): onto the rival -> lost
  check('rivals: landing on the rival itself on a patrol turn fails',
    run3.phase === 'lost' && run3.failReason === 'rival', `phase=${run3.phase}`);
}
{
  // Solver models the patrol phase: its route never lands on an
  // attacked square on a patrol turn, and replays to a win.
  const board = parseBoard({
    id: 97, name: 'Rival Route', hint: '',
    map: [
      '........',
      '........',
      '........',
      '........',
      '....r...',
      '...s....',
      '........',
      '.@......',
    ],
    rivalSchedule: { every: 2 },
    budget: 20, parLeaps: 10,
  });
  const sol = solve(board);
  check('rivals: solver finds a patrol-safe route', sol !== null);
  if (sol) {
    const replay = createRun(board);
    let safe = true;
    for (const d of sol.path) {
      leap(replay, d.x, d.y);
      if (replay.lastEvent && replay.lastEvent.patrol && replay.lastEvent.attacked) safe = false;
    }
    check('rivals: solver route replays to a win, never caught', replay.phase === 'won' && safe,
      `phase=${replay.phase}`);
  }
  // Cold rivals (M1 rule): no schedule, attacked squares are safe ground.
  const cold = parseBoard({
    id: 97, name: 'Cold Rival', hint: '',
    map: [
      '........',
      '........',
      '........',
      '........',
      '....r...',
      '...s....',
      '........',
      '.@......',
    ],
    budget: 20, parLeaps: 10,
  });
  const run = createRun(cold);
  leap(run, 2, 5); // onto attacked ground (2,5), cold rival
  check('rivals: cold (M1) attacked squares are safe ground',
    run.phase === 'playing' && run.knight.x === 2 && rivalAttacked(cold, 2, 5));
}

console.log(`smoke: ${passed}/${passed + failed} passed`);
if (failed > 0) process.exit(1);
