// Knight's Vigil v0.4.0 — pure simulation core (no DOM, no Three.js).
//
// A 3D knight's-tour shrine puzzle. The ONE verb: LEAP.
// The lantern knight leaps in knight moves (8 L-shapes) across a
// moonlit ruined chessboard terrace. Tap a legal landing square to
// leap there; landing on a shrine lights it. Every successful leap
// costs 1 torch. Light every shrine and leap back home within the
// torch budget to clear the board. Reading the board is the skill.
//
// Every input is a discrete tap (click a square / keyboard cursor +
// confirm), never a hold, so tap-only playtest tooling can genuinely
// play it (Tide/Cycle lessons). Legal-move highlights show where the
// knight CAN go (state), never a route: no route preview, no
// next-step indicator, no oracle (Orbit lesson). Feedback shows where
// things ARE — lit shrines flame, the home banner brightens when
// every shrine is lit — never where they should go.
//
// Coordinates: grid squares (x east, y south, matching map rows).
//
// Deterministic: boards are hand-built from fixed definitions; the
// leap rules and the BFS solver give identical results for identical
// inputs. No Math.random anywhere in the sim.
//
// Depth systems (seeded at M1, LIVE from M4):
//  (a) Oil flasks — flask squares refill +K torch when landed on,
//      each flask once per vigil (K = board.flaskRefill, default 6).
//      M1 boards run with flasksEnabled=false (flasks drawn as cold
//      seeds) so the leaping core is taught clean; the rule is
//      defined + unit-tested here.
//  (b) Rival patrols — obsidian rival knights with a per-board
//      patrol schedule { every }: on every Nth successful leap the
//      patrol is active, and landing on a square a rival attacks
//      (or a rival's own square) fails the vigil (failReason
//      'rival'). M1 boards run with rivalSchedule=null (rivals stand
//      cold) so they play clean; the rule is defined + unit-tested
//      here, and the solver models the patrol phase exactly.
// The systems interact (M4): flask routing changes arrival timing
// vs patrols; patrol timing changes which shrine order is affordable.

export const VERSION = '0.4.0';
export const SAVE_KEY = 'knight-vigil-save-v1';

// The 8 knight leaps, clockwise from north-north-east.
export const LEAPS = [
  { dx: 1, dy: -2 }, { dx: 2, dy: -1 }, { dx: 2, dy: 1 }, { dx: 1, dy: 2 },
  { dx: -1, dy: 2 }, { dx: -2, dy: 1 }, { dx: -2, dy: -1 }, { dx: -1, dy: -2 },
];
export const DEFAULT_FLASK_REFILL = 6;

export const SCORE = { clear: 1000, shrine: 500, torchBonus: 50 };

export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- boards
// Boards are authored as ASCII maps so the board reads at a glance:
//   '#' rubble   '.' terrace   '@' home square / knight start
//   's' shrine brazier   'f' oil flask (cold seed in M1)
//   'r' rival knight square (cold statue in M1)
// parLeaps is certified by the BFS solver below (tests/bot.js
// replays it through the public leap() hook); budget = par + 6
// (tightened at M2 from par + 9 after the M1 live playtest found
// 7–9 spare torch too generous), tuned so a random-leap bot clears
// 0/50 on every board (the anti-slop gate outranks convenience —
// Windward Ledger M1 lesson). The terrace grows with the curve:
// boards 1–6 are 8×8, 7–8 are 9×9, 9–11 are 10×10, 12 is 12×12,
// so solver par climbs 4 → 32 in +2 steps after board 3.

export function parseBoard(def) {
  const rows = def.map.length;
  const cols = def.map[0].length;
  const rubble = [];
  const knight = { x: 0, y: 0 };
  const shrines = [];
  const flasks = [];
  const rivals = [];
  for (let y = 0; y < rows; y++) {
    if (def.map[y].length !== cols) throw new Error(`board ${def.id}: ragged map row ${y}`);
    const row = [];
    for (let x = 0; x < cols; x++) {
      const ch = def.map[y][x];
      row.push(ch === '#');
      if (ch === '@') { knight.x = x; knight.y = y; }
      else if (ch === 's') shrines.push({ x, y });
      else if (ch === 'f') flasks.push({ x, y });
      else if (ch === 'r') rivals.push({ x, y });
    }
    rubble.push(row);
  }
  return {
    ...def,
    cols,
    rows,
    rubble,
    knightStart: knight,
    home: { ...knight },
    shrineStarts: shrines,
    flaskStarts: flasks,
    rivals,
    flasksEnabled: !!def.flasksEnabled,
    flaskRefill: def.flaskRefill ?? DEFAULT_FLASK_REFILL,
    rivalSchedule: def.rivalSchedule || null, // null | { every }
  };
}

export const BOARDS = [
  parseBoard({
    id: 1,
    name: 'First Vigil',
    hint: 'Leap to the shrine to light it, then leap back home before your torch burns out. The knight leaps in an L — two squares, then one to the side.',
    map: [
      '#......#',
      '........',
      '........',
      '........',
      '........',
      '.s......',
      '........',
      '.@.....#',
    ],
    budget: 10, parLeaps: 4,
  }),
  parseBoard({
    id: 2,
    name: 'The Broken Colonnade',
    hint: 'Two shrines and a rubble colonnade between them. Leaps jump rubble — but you cannot land on it. Route around the broken stone.',
    map: [
      '........',
      '.s......',
      '........',
      '...##...',
      '...##..s',
      '........',
      '....r.f.',
      '.@......',
    ],
    budget: 16, parLeaps: 10,
  }),
  parseBoard({
    id: 3,
    name: 'The Moonlit Court',
    hint: 'Three shrines around the court. Order matters — plan the tour that brings you home before the torch dies.',
    map: [
      '........',
      's......s',
      '........',
      '...##...',
      '...##...',
      '........',
      '..r...f.',
      '.@....s.',
    ],
    budget: 20, parLeaps: 14,
  }),
  parseBoard({
    id: 4,
    name: 'The Sunken Steps',
    hint: 'Two rubble steps cut the terrace. Your torch is short now — the amber oil flask refills +6 when you land on it. Route through it.',
    map: [
      's......s',
      '........',
      '..####..',
      '........',
      '..####..',
      '........',
      '....r.f.',
      '.@....s.',
    ],
    budget: 15, parLeaps: 18,
    flasksEnabled: true,
  }),
  parseBoard({
    id: 5,
    name: 'The Flooded Cloister',
    hint: 'Four shrines at the cloister corners. The beeline runs dark — the oil flask is part of the tour now.',
    map: [
      's......s',
      '........',
      '........',
      's......s',
      '........',
      '........',
      '....r.f.',
      '.@......',
    ],
    budget: 17, parLeaps: 20,
    flasksEnabled: true,
  }),
  parseBoard({
    id: 6,
    name: 'The Watchtower Court',
    hint: 'Home in the corner: only two leaps out. The flask nook is your lifeline — plan the detour.',
    map: [
      's......s',
      '........',
      '........',
      '........',
      '........',
      's.......',
      '....r.f.',
      '@......s',
    ],
    budget: 19, parLeaps: 22,
    flasksEnabled: true,
  }),
  parseBoard({
    id: 7,
    name: 'The Shattered Arcade',
    hint: 'Collapsed arcades wall the terrace into bands. The obsidian rival patrols every 5th leap — on a patrol leap, squares it attacks are death. Watch the patrol chip.',
    map: [
      's.......s',
      '.........',
      '#########',
      '.........',
      '....s....',
      '.........',
      '#########',
      '....r..f.',
      '@.......s',
    ],
    budget: 21, parLeaps: 24,
    flasksEnabled: true, rivalSchedule: { every: 5 },
  }),
  parseBoard({
    id: 8,
    name: 'The Drowned Chapel',
    hint: 'Six shrines drowned in the chapel dark. The rival patrols every 5th leap; the flask sits mid-court. Order is everything.',
    map: [
      's.......s',
      '.........',
      '..s...s..',
      '.........',
      '.........',
      '..s......',
      '......f..',
      '....r....',
      '@.......s',
    ],
    budget: 23, parLeaps: 26,
    flasksEnabled: true, rivalSchedule: { every: 5 },
  }),
  parseBoard({
    id: 9,
    name: 'The Starless Nave',
    hint: 'The nave is wider and starless. Patrols come every 3rd leap now — time your crossings, and drink the flask dry.',
    map: [
      's........s',
      '..........',
      '##########',
      '..........',
      '....s.....',
      '..........',
      '##########',
      '....r.....',
      's.....f..s',
      '@.........',
    ],
    budget: 25, parLeaps: 28,
    flasksEnabled: true, rivalSchedule: { every: 3 },
  }),
  parseBoard({
    id: 10,
    name: 'The Hollow Bastion',
    hint: 'Eight shrines ring the bastion, two rivals patrol every 4th leap. A long vigil: waste no leap, miss no flask.',
    map: [
      's........s',
      '..........',
      '..s....s..',
      '..........',
      '...r......',
      '..s....s..',
      '..........',
      's........s',
      '....r...f.',
      '@....f....',
    ],
    budget: 27, parLeaps: 28,
    flasksEnabled: true, rivalSchedule: { every: 4 },
  }),
  parseBoard({
    id: 11,
    name: 'The Penitent Maze',
    hint: 'The maze punishes wandering. Patrols every 3rd leap behind broken walls — commit to a tour, flask to flask.',
    map: [
      's........s',
      '.....f....',
      '..s....s..',
      '####..####',
      '...r......',
      '..s....s..',
      '####..####',
      '..........',
      's........s',
      '@...r..f..',
    ],
    budget: 29, parLeaps: 30,
    flasksEnabled: true, rivalSchedule: { every: 3 },
  }),
  parseBoard({
    id: 12,
    name: 'The Final Vigil',
    hint: 'The terrace at full extent: eight shrines, two flasks, patrols every 3rd leap. The last vigil.',
    map: [
      's..........s',
      '............',
      '..s......s..',
      '............',
      '...r........',
      '..s......s..',
      '............',
      's..........s',
      '............',
      '....r...f...',
      '........f...',
      '@...........',
    ],
    budget: 31, parLeaps: 34,
    flasksEnabled: true, rivalSchedule: { every: 3 },
  }),
];

export function boardById(id) {
  return BOARDS.find((b) => b.id === id) || null;
}

// ---------------------------------------------------------------- grid helpers
export function inBounds(board, x, y) {
  return x >= 0 && y >= 0 && x < board.cols && y < board.rows;
}

export function isRubble(board, x, y) {
  if (!inBounds(board, x, y)) return true; // outside the board is blocked
  return board.rubble[y][x];
}

export function isOffBoard(board, x, y) {
  return !inBounds(board, x, y);
}

export function isKnightLeap(fromX, fromY, toX, toY) {
  const dx = Math.abs(toX - fromX);
  const dy = Math.abs(toY - fromY);
  return (dx === 1 && dy === 2) || (dx === 2 && dy === 1);
}

function shrineIndexAt(board, x, y) {
  for (let i = 0; i < board.shrineStarts.length; i++) {
    if (board.shrineStarts[i].x === x && board.shrineStarts[i].y === y) return i;
  }
  return -1;
}

function flaskIndexAt(board, x, y) {
  for (let i = 0; i < board.flaskStarts.length; i++) {
    if (board.flaskStarts[i].x === x && board.flaskStarts[i].y === y) return i;
  }
  return -1;
}

// Squares a rival attacks: every knight-leap landing from a rival
// square, plus the rival squares themselves (occupied ground).
export function rivalAttacked(board, x, y) {
  for (const r of board.rivals) {
    if (r.x === x && r.y === y) return true;
    if (isKnightLeap(r.x, r.y, x, y)) return true;
  }
  return false;
}

// True when the leap count lands on a patrol turn.
export function patrolActiveAt(board, leaps) {
  const sched = board.rivalSchedule;
  return !!(sched && sched.every > 0 && leaps > 0 && leaps % sched.every === 0);
}

// Every square the knight could legally leap to from (x, y) right
// now — in bounds, a knight leap away, not rubble. This is STATE
// (where the knight can go), never a route (no oracle).
export function legalLeaps(board, x, y) {
  const out = [];
  for (const l of LEAPS) {
    const nx = x + l.dx;
    const ny = y + l.dy;
    if (!inBounds(board, nx, ny)) continue;
    if (board.rubble[ny][nx]) continue;
    out.push({ x: nx, y: ny });
  }
  return out;
}

// ---------------------------------------------------------------- runs
export function createRun(board) {
  const run = {
    board,
    knight: { ...board.knightStart },
    litMask: 0,
    oilMask: 0,
    leaps: 0,
    torch: board.budget,
    time: 0,
    phase: 'playing', // 'playing' | 'won' | 'lost'
    failReason: null, // 'torch' | 'rival'
    deniedReason: null, // 'notleap' | 'rubble' | 'offboard' | 'none' | 'badsquare'
    lastEvent: null, // { kind: 'leap'|'light'|'flask'|'home', ... }
    litCount: 0,
    score: 0,
    scoreParts: null,
  };
  refreshDerived(run);
  return run;
}

export function startRun(boardId) {
  const board = boardById(boardId);
  if (!board) return null;
  return createRun(board);
}

function popcount(n) {
  let c = 0;
  while (n) { n &= n - 1; c++; }
  return c;
}

function refreshDerived(run) {
  run.litCount = popcount(run.litMask);
}

export function shrinesLit(run) {
  return run.litCount;
}

export function allLit(run) {
  return run.board.shrineStarts.length > 0
    && run.litCount === run.board.shrineStarts.length;
}

export function onHome(run) {
  return run.knight.x === run.board.home.x && run.knight.y === run.board.home.y;
}

export function finishScore(run) {
  if (run.phase === 'won') {
    const eff = Math.max(0, run.torch) * SCORE.torchBonus;
    run.scoreParts = {
      clear: SCORE.clear,
      shrines: run.litCount * SCORE.shrine,
      efficiency: eff,
    };
    run.score = SCORE.clear + run.litCount * SCORE.shrine + eff;
  } else {
    run.scoreParts = { shrines: run.litCount * SCORE.shrine };
    run.score = run.litCount * SCORE.shrine;
  }
  return run.score;
}

// Clear ranks by leaps vs solver par: S ≤ par+1, A ≤ par+4, B
// otherwise (tightened at M2 from S ≤ par+2 / A ≤ par+8 after the
// M1 playtest found S too generous; budgets at par+6 keep B
// reachable at par+5…par+6).
export function rankFor(run) {
  if (run.phase !== 'won') return null;
  if (run.leaps <= run.board.parLeaps + 1) return 'S';
  if (run.leaps <= run.board.parLeaps + 4) return 'A';
  return 'B';
}

// One knight leap to square (x, y).
//  - A successful leap costs 1 torch and moves the knight. Landing
//    on a shrine lights it; landing on a live oil flask refills
//    +K torch (once per flask per vigil).
//  - Denied leaps cost 0, change nothing, and NAME the reason:
//    'offboard' (off the board), 'notleap' (not a knight's leap),
//    'rubble' (broken stone), 'none' (run over), 'badsquare'
//    (not a square). Never silence.
//  - After the leap, rival patrols resolve: on a patrol turn,
//    landing on a rival-attacked square loses the vigil ('rival').
//  - Win: every shrine lit AND knight back on the home square —
//    checked before the torch fail, so coming home on the last
//    flame still wins. Torch fail: torch reaches 0 without winning.
// Returns true when the leap happened.
export function leap(run, x, y) {
  run.deniedReason = null;
  run.lastEvent = null;
  if (run.phase !== 'playing') { run.deniedReason = 'none'; return false; }
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) {
    run.deniedReason = 'badsquare'; return false;
  }
  const board = run.board;
  if (isOffBoard(board, x, y)) { run.deniedReason = 'offboard'; return false; }
  if (!isKnightLeap(run.knight.x, run.knight.y, x, y)) { run.deniedReason = 'notleap'; return false; }
  if (isRubble(board, x, y)) { run.deniedReason = 'rubble'; return false; }

  run.knight.x = x;
  run.knight.y = y;
  run.leaps++;
  run.torch--;

  let lit = -1;
  const si = shrineIndexAt(board, x, y);
  if (si >= 0 && !(run.litMask & (1 << si))) {
    run.litMask |= (1 << si);
    lit = si;
  }

  let flaskRefill = 0;
  if (board.flasksEnabled) {
    const fi = flaskIndexAt(board, x, y);
    if (fi >= 0 && !(run.oilMask & (1 << fi))) {
      run.oilMask |= (1 << fi);
      flaskRefill = board.flaskRefill;
      run.torch += flaskRefill;
    }
  }

  refreshDerived(run);
  const patrol = patrolActiveAt(board, run.leaps);
  const attacked = rivalAttacked(board, x, y);
  const atHome = onHome(run);

  run.lastEvent = {
    kind: lit >= 0 ? 'light' : (flaskRefill > 0 ? 'flask' : 'leap'),
    shrine: lit,
    flaskRefill,
    patrol,
    attacked,
    atHome,
    allLit: allLit(run),
  };

  if (patrol && attacked) {
    run.phase = 'lost';
    run.failReason = 'rival';
    finishScore(run);
  } else if (allLit(run) && atHome) {
    run.phase = 'won';
    finishScore(run);
  } else if (run.torch <= 0) {
    run.phase = 'lost';
    run.failReason = 'torch';
    finishScore(run);
  } else {
    run.score = run.litCount * SCORE.shrine;
  }
  return true;
}

// ---------------------------------------------------------------- solver
// Exact minimum-leap solver: BFS over (knight square, lit-shrine
// mask, oil mask, rival phase) with every successful leap costing
// 1 (denied leaps are no-ops and never solver moves). Certifies
// each board's par under the FULL rules (oil flasks + rival patrols
// modeled exactly as leap() applies them). The first goal popped
// is optimal because every edge costs 1. A state is pruned when its
// torch would be ≤ 0 without winning — torch is fully determined
// by (leaps, oil mask), so the visited key stays sound: the same
// key reached in fewer leaps always has more torch.
//
// Options (bot gates): { ignoreFlasks: true } solves as if flasks
// were inert (the no-flask one-strategy bot); { ignoreRivals: true }
// solves as if rivals never patrol (the patrol-blind bot).
//
// Returns { leaps, path } where path is a list of {x, y} landing
// squares, or null if unsolvable within the budget.

function solveFromState(board, start, maxLeaps, opts = {}) {
  const flasksOn = board.flasksEnabled && !opts.ignoreFlasks;
  const sched = opts.ignoreRivals ? null : board.rivalSchedule;
  const rivalsOn = !!(sched && sched.every > 0);
  const refillOf = (oilMask) => (flasksOn ? popcount(oilMask) * board.flaskRefill : 0);
  const torchAt = (leaps, oilMask) => board.budget - leaps + refillOf(oilMask);
  const fullMask = (1 << board.shrineStarts.length) - 1;
  const phaseOf = (leaps) => (rivalsOn ? leaps % sched.every : 0);
  const keyOf = (x, y, mask, omask, phase) =>
    (((y * board.cols + x) * (1 << Math.max(1, board.shrineStarts.length)) + mask)
      * (1 << Math.max(1, board.flaskStarts.length)) + omask) * 64 + phase;

  const startNode = {
    x: start.knight.x, y: start.knight.y,
    mask: start.litMask || 0,
    omask: start.oilMask || 0,
    g: 0,
  };
  const isGoal = (n) => n.mask === fullMask && n.x === board.home.x && n.y === board.home.y;
  if (isGoal(startNode)) return { leaps: 0, path: [] };

  const parent = new Map(); // key -> { prevKey, x, y }
  const seen = new Set();
  const startKey = keyOf(startNode.x, startNode.y, startNode.mask, startNode.omask, phaseOf(start.leaps || 0));
  seen.add(startKey);
  startNode.key = startKey;
  let frontier = [startNode];

  while (frontier.length > 0) {
    const next = [];
    for (const node of frontier) {
      if (node.g >= maxLeaps) continue;
      for (const dest of legalLeaps(board, node.x, node.y)) {
        let mask = node.mask;
        const si = shrineIndexAt(board, dest.x, dest.y);
        if (si >= 0) mask |= (1 << si);
        let omask = node.omask;
        if (flasksOn) {
          const fi = flaskIndexAt(board, dest.x, dest.y);
          if (fi >= 0) omask |= (1 << fi);
        }
        const g = node.g + 1;
        const totalLeaps = (start.leaps || 0) + g;
        // Rival patrol: landing on an attacked square on a patrol
        // turn ends the vigil — the solver never routes there.
        if (rivalsOn && totalLeaps % sched.every === 0 && rivalAttacked(board, dest.x, dest.y)) continue;
        const child = { x: dest.x, y: dest.y, mask, omask, g };
        const won = isGoal(child);
        if (!won && torchAt(totalLeaps, omask) <= 0) continue;
        const key = keyOf(dest.x, dest.y, mask, omask, phaseOf(totalLeaps));
        if (seen.has(key)) continue;
        seen.add(key);
        child.key = key;
        parent.set(key, { prevKey: node.key, x: dest.x, y: dest.y });
        if (won) {
          const path = [];
          let k = key;
          while (parent.has(k)) {
            const rec = parent.get(k);
            path.unshift({ x: rec.x, y: rec.y });
            k = rec.prevKey;
          }
          return { leaps: g, path };
        }
        next.push(child);
      }
    }
    frontier = next;
  }
  return null;
}

export function solve(board, opts = {}) {
  return solveFromState(board, {
    knight: board.knightStart, litMask: 0, oilMask: 0, leaps: 0,
  }, board.budget + (board.flasksEnabled ? board.flaskStarts.length * board.flaskRefill : 0), opts);
}

export function solveFrom(run) {
  if (run.phase !== 'playing') return null;
  const remaining = run.torch + (run.board.flasksEnabled
    ? (run.board.flaskStarts.length - popcount(run.oilMask)) * run.board.flaskRefill
    : 0);
  return solveFromState(run.board, {
    knight: run.knight, litMask: run.litMask, oilMask: run.oilMask, leaps: run.leaps,
  }, remaining);
}

// ---------------------------------------------------------------- save
export function defaultSave() {
  return {
    version: 1,
    unlocked: 1,
    best: {},
    settings: {
      volume: 0.8,
      shake: 100,
      music: true,
      sfx: true,
      muted: false,
      flash: true,
      textSize: 'normal',
      contrast: false,
    },
  };
}

export function serializeSave(save) {
  return JSON.stringify(save);
}

export function parseSave(text) {
  const base = defaultSave();
  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== 'object') return base;
    if (typeof data.unlocked === 'number') base.unlocked = clamp(Math.floor(data.unlocked), 1, BOARDS.length);
    if (data.best && typeof data.best === 'object') {
      for (const [k, v] of Object.entries(data.best)) {
        if (v && typeof v.score === 'number') {
          base.best[k] = {
            score: v.score,
            leaps: typeof v.leaps === 'number' ? v.leaps : 0,
            rank: ['S', 'A', 'B'].includes(v.rank) ? v.rank : null,
          };
        }
      }
    }
    if (data.settings && typeof data.settings === 'object') {
      Object.assign(base.settings, data.settings);
    }
    return base;
  } catch {
    return base;
  }
}

export function recordBest(save, boardId, result) {
  const prev = save.best[boardId];
  if (!prev || result.score > prev.score) {
    save.best[boardId] = { score: result.score, leaps: result.leaps || 0, rank: result.rank || null };
  }
  if (result.won) {
    save.unlocked = Math.max(save.unlocked, Math.min(BOARDS.length, boardId + 1));
  }
  return save;
}

export function isBoardUnlocked(save, boardId) {
  return boardId <= (save.unlocked || 1);
}

// ---------------------------------------------------------------- feedback tiers
export const FEEDBACK_TIERS = {
  small: { trauma: [0.10, 0.20], hitStop: 0 },
  medium: { trauma: [0.30, 0.50], hitStop: 0.05 },
  large: { trauma: [0.70, 1.00], hitStop: 0.12 },
};
export const FEEDBACK = {
  leap: { tier: 'small', trauma: 0.10, hitStop: 0, sfx: 'leap', particles: 5, flash: 0 },
  light: { tier: 'medium', trauma: 0.32, hitStop: 0.05, sfx: 'light', particles: 22, flash: 0.18 },
  flask: { tier: 'medium', trauma: 0.30, hitStop: 0.05, sfx: 'flask', particles: 18, flash: 0.12 },
  denied: { tier: 'small', trauma: 0.16, hitStop: 0, sfx: 'denied', particles: 6, flash: 0 },
  home: { tier: 'small', trauma: 0.12, hitStop: 0, sfx: 'home', particles: 10, flash: 0.05 },
  rival: { tier: 'medium', trauma: 0.45, hitStop: 0.05, sfx: 'rival', particles: 30, flash: 0.2 },
  clear: { tier: 'large', trauma: 0.85, hitStop: 0.12, sfx: 'clear', particles: 70, flash: 0.45 },
  fail: { tier: 'large', trauma: 0.75, hitStop: 0.12, sfx: 'fail', particles: 40, flash: 0.25 },
  restart: { tier: 'small', trauma: 0.12, hitStop: 0, sfx: 'restart', particles: 8, flash: 0 },
};
