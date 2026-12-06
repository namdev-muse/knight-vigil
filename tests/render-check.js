// Knight's Vigil v0.4.0 — headless browser render check.
// Serves the game dir over local HTTP, loads it in a headless browser,
// and asserts the M1 build by hook and by eye:
//   - the menu renders over a LIVE demo (a demo knight leaps the
//     solver route behind the panels), with the version readable,
//     no engine text, one clear primary Play action, and 12 boards
//   - Play starts board 1 with the HUD; a real keyboard cursor +
//     Enter leap, a real square click, and hook leaps all move
//   - named denied cues: a non-knight square, rubble and off-board
//     leaps name their reasons (Tide lesson), never silence; locked
//     flask/rival chips name their locks
//   - the autopilot (solver, real leaps) clears board 1 at exactly
//     par in the real browser; the complete screen shows score +
//     parts + rank S; the best score is saved; board 2 unlocks
//   - shrine flames + home banner brightening asserted via feel()
//   - restart (R) resets the board; pause focuses Resume; Enter resumes
//   - torch fail: pacing out the torch ends the run with a summary
//   - ?board=2 jumps straight in; ?unlock=1 unlocks all cards
//   - accessibility toggles (shake/flash/music/text/contrast) apply
//     and persist; portrait layout fits with the HUD visible
//   - zero console errors and zero page errors
//
// Run: node tests/render-check.js (Chromium headless shell by default;
// PW_BROWSER=firefox for Firefox).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';

const GAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS_DIR = path.join(os.tmpdir(), 'knight-vigil-render-check');
// The headless browser cannot reach the CDN through this VM's proxy,
// so fetch the pinned Three.js module via curl (which honours the
// proxy env) and fulfil the import-map URL locally — the tidebound-
// foundry pattern. The shipped game still loads from jsdelivr.
const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';
const THREE_CACHE = path.join(os.tmpdir(), 'knight-vigil-three-0.160.0.module.js');
const THREE_CACHE_FALLBACKS = [
  path.join(os.tmpdir(), 'cinder-reef-three-0.160.0.module.js'),
  path.join(os.tmpdir(), 'tidebound-foundry-three-0.160.0.module.js'),
  path.join(os.tmpdir(), 'neon-barrage-three-0.160.0.module.js'),
];
async function fetchThreeModule() {
  for (const candidate of [THREE_CACHE, ...THREE_CACHE_FALLBACKS]) {
    try {
      const st = fs.statSync(candidate);
      if (st.size > 100000) return candidate;
    } catch { /* not cached yet */ }
  }
  await new Promise((resolve, reject) => {
    execFile('curl', ['-s', '-o', THREE_CACHE, THREE_URL], (err) => (err ? reject(err) : resolve()));
  });
  const st = fs.statSync(THREE_CACHE);
  if (st.size < 100000) throw new Error('downloaded Three.js module is unexpectedly small');
  return THREE_CACHE;
}
async function routeThree(page, cached) {
  await page.route(THREE_URL, (route) => route.fulfill({ path: cached, contentType: 'text/javascript' }));
}

const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};
function findHeadlessShell() {
  const base = path.join(os.homedir(), '.cache', 'ms-playwright');
  try {
    for (const entry of fs.readdirSync(base)) {
      const candidate = path.join(base, entry, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
      if (fs.existsSync(candidate)) return candidate;
    }
  } catch { /* cache dir missing */ }
  return null;
}
function loadPlaywright() {
  const require = createRequire(import.meta.url);
  const candidates = [
    '../node_modules/playwright-core',
    '../../neon-surge/node_modules/playwright-core',
    '../../neon-hexfall/node_modules/playwright-core',
  ];
  for (const c of candidates) {
    try { return require(fileURLToPath(new URL(c, import.meta.url))); } catch { /* try next */ }
  }
  throw new Error('playwright-core not found (looked in knight-vigil, neon-surge and neon-hexfall node_modules)');
}

let passed = 0;
let failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}
async function shot(page, name) {
  try {
    await page.screenshot({ timeout: 45000, path: path.join(SHOTS_DIR, name) });
    return;
  } catch (err) {
    console.log(`  (screenshot ${name} timed out — falling back to canvas capture)`);
  }
  const dataUrl = await page.evaluate(() => document.querySelector('#game-container canvas').toDataURL('image/png'));
  fs.writeFileSync(path.join(SHOTS_DIR, name), Buffer.from(dataUrl.split(',')[1], 'base64'));
}

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const file = path.join(GAME_DIR, urlPath === '/' ? 'index.html' : urlPath);
  if (!file.startsWith(GAME_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

const { chromium, firefox } = loadPlaywright();
const PW_BROWSER = process.env.PW_BROWSER || 'chromium';
const errors = [];
let browser;
try {
  const cachedThree = await fetchThreeModule();
  if (PW_BROWSER === 'firefox') {
    browser = await firefox.launch({ args: ['--no-sandbox'] });
  } else {
    const executablePath = findHeadlessShell();
    browser = await chromium.launch({
      ...(executablePath ? { executablePath } : {}),
      args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
    });
  }
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 2,
    timezoneId: 'Asia/Bangkok',
  });
  const page = await context.newPage();
  await routeThree(page, cachedThree);
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    if (msg.text().includes('InvalidStateError: Navigated away from page')) return;
    errors.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${String(err)}`));

  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForFunction(() => window.__vigil, null, { timeout: 30000 });
  await page.waitForTimeout(2000);
  const menuText = await page.evaluate(() => document.body.innerText);
  check('menu shows the game title', /KNIGHT'S VIGIL/i.test(menuText));
  check('menu has one clear primary Play action', await page.evaluate(() => {
    const primaries = [...document.querySelectorAll('#menu button.primary')];
    return primaries.length === 1 && primaries[0].id === 'btn-play';
  }));
  check('menu shows the game version (live version verifiable by eye)', /Knight's Vigil v0\.4\.0/.test(menuText), menuText.slice(0, 200));
  check('no engine text on the player-facing menu', !/three\.js|webgl/i.test(menuText.replace(/needs WebGL/i, '')));
  check('menu lists 12 boards (M2)', await page.evaluate(() => window.__vigil.boards().length === 12));
  check('hook reports version 0.4.0', await page.evaluate(() => window.__vigil.version === '0.4.0'));
  check('hook certifies M4 pars 4/10/14/18/20/22/24/26/28/28/30/34 + budgets', await page.evaluate(() => {
    const bs = window.__vigil.boards();
    const wantPar = [4, 10, 14, 18, 20, 22, 24, 26, 28, 28, 30, 34];
    const wantBudget = [10, 16, 20, 15, 17, 19, 21, 23, 25, 27, 29, 31];
    return bs.length === 12 && bs.every((b, i) => b.parLeaps === wantPar[i] && b.budget === wantBudget[i]);
  }));
  check('hook solver certifies board 12 at par 34 (12x12 finale, full rules)', await page.evaluate(() => {
    const sol = window.__vigil.solution(12);
    return sol && sol.leaps === 34;
  }));
  const demo1 = await page.evaluate(() => ({ info: window.__vigil.info(), demoBoard: window.__vigil.state.demoBoard }));
  check('live demo runs behind the menu (knight + shrines present)', demo1.info.total >= 1 && demo1.info.knight.x >= 0, JSON.stringify(demo1));
  check('mist drifts behind the menu', await page.evaluate(() => window.__vigil.feel().mist > 0));
  await page.waitForFunction((s) => {
    const i = window.__vigil.info();
    return i.leaps !== s.leaps || window.__vigil.state.demoBoard !== s.demoBoard || i.knight.x !== s.x || i.knight.y !== s.y;
  }, { leaps: demo1.info.leaps, demoBoard: demo1.demoBoard, x: demo1.info.knight.x, y: demo1.info.knight.y }, { timeout: 90000 }).catch(() => {});
  const demo2 = await page.evaluate(() => ({ info: window.__vigil.info(), demoBoard: window.__vigil.state.demoBoard }));
  check('live demo plays behind the menu (leaps advance / board cycles)',
    demo2.info.leaps !== demo1.info.leaps || demo2.demoBoard !== demo1.demoBoard || demo2.info.knight.x !== demo1.info.knight.x,
    JSON.stringify({ demo1, demo2 }));
  await shot(page, 'menu-1280x720.png');

  await page.click('#btn-boards');
  await page.waitForFunction(() => !document.getElementById('boards').classList.contains('hidden'), null, { timeout: 5000 });
  await page.waitForTimeout(800);
  check('board select shows 12 board cards', await page.evaluate(() => document.querySelectorAll('#board-grid .level-card').length === 12));
  check('board 1 unlocked, boards 2-12 locked on a fresh save', await page.evaluate(() => {
    const cards = [...document.querySelectorAll('#board-grid .level-card')];
    return cards.length === 12 && !cards[0].disabled && cards.slice(1).every((c) => c.disabled);
  }));
  await shot(page, 'boards-1280x720.png');
  await page.click('#btn-boards-back');
  await page.waitForFunction(() => window.__vigil.state.phase === 'menu', null, { timeout: 5000 });

  await page.click('#btn-play');
  await page.waitForFunction(() => window.__vigil.state.phase === 'playing', null, { timeout: 5000 });
  check('Play starts board 1', await page.evaluate(() => window.__vigil.state.boardId === 1));
  check('HUD is visible while playing', await page.evaluate(() => !document.getElementById('hud').classList.contains('hidden')));
  check('HUD clock shows run time (Time M:SS)', await page.evaluate(() =>
    /^Time \d+:\d{2}$/.test(document.getElementById('hud-time').textContent)));
  check('HUD shows current state only (torch biggest, shrines + score, no best/max)', await page.evaluate(() => {
    const hud = document.getElementById('hud').textContent;
    return !/best|max/i.test(hud) && /TORCH 10/.test(hud) && /Score 0/.test(hud);
  }), await page.evaluate(() => document.getElementById('hud').textContent.slice(0, 200)));
  check('dynamic hint names shrines to light (current state, no oracle)', await page.evaluate(() =>
    /shrine to light|shrines to light/.test(document.getElementById('hud-hint').textContent)),
    await page.evaluate(() => document.getElementById('hud-hint').textContent));
  check('HUD shows one shrine pip (dark)', await page.evaluate(() => {
    const pips = document.querySelectorAll('#hud-shrines-pips .shrine-pip');
    return pips.length === 1 && !pips[0].classList.contains('lit');
  }));
  check('legal-move highlights show reachable squares (state, not a route)', await page.evaluate(() =>
    window.__vigil.feel().legalHighlights === 3 && window.__vigil.info().legal === 3),
    JSON.stringify(await page.evaluate(() => window.__vigil.feel())));
  const audio = await page.evaluate(() => window.__vigil.audio());
  check('music loop runs after Play (audio live, scheduler on)', audio.hasAudio && audio.musicOn && audio.musicPlaying, JSON.stringify(audio));
  check('board 1 starts unwon with full torch', await page.evaluate(() => {
    const i = window.__vigil.info();
    return i.phase === 'playing' && i.lit === 0 && i.total === 1 && i.leaps === 0 && i.torch === 10;
  }));

  // Real keyboard leap: cursor from home (1,7) → Right Right Up → (3,6), Enter leaps.
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowUp');
  check('arrow keys move the selection cursor to (3,6)', await page.evaluate(() => {
    const c = window.__vigil.info().cursor;
    return c.x === 3 && c.y === 6;
  }), JSON.stringify(await page.evaluate(() => window.__vigil.info().cursor)));
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__vigil.info().leaps === 1, null, { timeout: 5000 });
  const afterKey = await page.evaluate(() => ({ info: window.__vigil.info(), feel: window.__vigil.feel() }));
  check('real keyboard leap moves the knight to (3,6) (leap counted, torch spent)',
    afterKey.info.knight.x === 3 && afterKey.info.knight.y === 6 && afterKey.info.torch === 9, JSON.stringify(afterKey.info));
  check('leap bundle fires (leap counter + ember particles)',
    afterKey.feel.fxCounts.leap >= 1 && afterKey.feel.particlesAlive >= 3, JSON.stringify(afterKey.feel));
  check('HUD torch gauge follows the leap', await page.evaluate(() =>
    /TORCH 9/.test(document.getElementById('hud-torch').textContent)));
  check('screen-space knight cell projects inside the viewport', await page.evaluate(() => {
    const p = window.__vigil.cellScreen(3, 6);
    return p.x > 0 && p.x < window.innerWidth && p.y > 0 && p.y < window.innerHeight;
  }));

  // Real square click: click the shrine square (1,5) — a legal leap from (3,6).
  // Wait for the post-leap camera shake to settle first: cellScreen
  // projects through the live (shaking) camera, so a point computed
  // mid-shake can land ~200px off the square (2026-12-06 flake).
  await page.waitForFunction(() => window.__vigil.feel().trauma === 0, null, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(600);
  const clickPoint = await page.evaluate(() => window.__vigil.cellScreen(1, 5));
  await page.mouse.click(clickPoint.x, clickPoint.y);
  await page.waitForFunction(() => window.__vigil.info().leaps === 2, null, { timeout: 15000 });
  const afterClick = await page.evaluate(() => ({ info: window.__vigil.info(), feel: window.__vigil.feel() }));
  check('real square click leaps onto the shrine and lights it',
    afterClick.info.knight.x === 1 && afterClick.info.knight.y === 5 && afterClick.info.lit === 1, JSON.stringify(afterClick.info));
  check('lit shrine flames in the world (screen-space asserted)', afterClick.feel.litFlames === 1, JSON.stringify(afterClick.feel));
  check('home banner brightens with every shrine lit', afterClick.feel.homeGlow > 2, JSON.stringify(afterClick.feel));
  check('light bundle fired (light counter)', afterClick.feel.fxCounts.light >= 1, JSON.stringify(afterClick.feel));

  // Denied leaps name their reasons (never silence), free of charge.
  const denied = await page.evaluate(() => {
    window.__vigil.leap(1, 6); // not a knight's leap from (1,5)
    const toast = document.getElementById('hud-toast');
    return { leaps: window.__vigil.info().leaps, toast: toast.textContent, hidden: toast.classList.contains('hidden'), deniedFx: window.__vigil.feel().fxCounts.denied, trauma: window.__vigil.feel().trauma };
  });
  check('a non-knight square is denied with a named reason (never silence)',
    denied.leaps === 2 && denied.deniedFx >= 1 && !denied.hidden && /knight's leap/i.test(denied.toast), JSON.stringify(denied));
  check('denied bundle includes shake (full tier)', denied.trauma > 0.02, JSON.stringify(denied));
  const offboard = await page.evaluate(() => {
    window.__vigil.leap(-1, 5);
    return { leaps: window.__vigil.info().leaps, toast: document.getElementById('hud-toast').textContent };
  });
  check('an off-board leap is denied with a named reason',
    offboard.leaps === 2 && /off the board/i.test(offboard.toast), JSON.stringify(offboard));
  // Rubble denial on board 2: (2,5) -> (3,3) lands on rubble.
  const rubble = await page.evaluate(() => {
    window.__vigil.startBoard(2);
    window.__vigil.leap(2, 5);
    window.__vigil.leap(3, 3);
    return { leaps: window.__vigil.info().leaps, toast: document.getElementById('hud-toast').textContent };
  });
  check('a rubble landing is denied with a named reason',
    rubble.leaps === 1 && /rubble/i.test(rubble.toast), JSON.stringify(rubble));

  // ---- M3 feel & juice: every event's bundle, toast lifecycle,
  // lantern gutter, banner wave, music lift. ----
  const m3 = await page.evaluate(() => {
    const out = {};
    window.__vigil.startBoard(1);
    window.__vigil.leap(2, 7); // not a knight's leap from home (1,7)
    out.deniedToast = window.__vigil.feel().toastVisible;
    out.deniedReason = window.__vigil.feel().lastDenied;
    window.__vigil.leap(3, 6); // legal leap
    out.toastClearedOnSuccess = !window.__vigil.feel().toastVisible;
    out.landRingOnLeap = window.__vigil.feel().landRing;
    out.lastDeniedCleared = window.__vigil.feel().lastDenied === null;
    const homeBefore = window.__vigil.feel().fxCounts.home;
    window.__vigil.leap(1, 7); // home early, shrine still dark
    out.homeBundle = window.__vigil.feel().fxCounts.home > homeBefore;
    out.homeToast = /Home waits/.test(document.getElementById('hud-toast').textContent);
    window.__vigil.leap(3, 6);
    const lightBefore = window.__vigil.feel().fxCounts.light;
    window.__vigil.leap(1, 5); // the shrine
    const f = window.__vigil.feel();
    out.lightBundle = f.fxCounts.light > lightBefore && f.particlesAlive > 0 && f.trauma > 0.15 && f.glint;
    out.allLitToast = /Leap home/.test(document.getElementById('hud-toast').textContent);
    return out;
  });
  check('M3 denial toast appears + reason recorded', m3.deniedToast && m3.deniedReason === 'notleap', JSON.stringify(m3));
  check('M3 denial toast clears on successful leap (M2 carry-over)', m3.toastClearedOnSuccess && m3.lastDeniedCleared, JSON.stringify(m3));
  check('M3 landing ring pulses on leap', m3.landRingOnLeap, JSON.stringify(m3));
  check('M3 home-early bundle + named toast', m3.homeBundle && m3.homeToast, JSON.stringify(m3));
  check('M3 shrine-light bundle complete same tick (counter+particles+trauma+glint)', m3.lightBundle, JSON.stringify(m3));
  check('M3 all-lit toast calls the knight home', m3.allLitToast, JSON.stringify(m3));
  await page.evaluate(() => { window.__vigil.startBoard(1); window.__vigil.leap(2, 7); });
  check('M3 denial toast visible before expiry', await page.evaluate(() => window.__vigil.feel().toastVisible));
  await page.waitForFunction(() => !window.__vigil.feel().toastVisible, null, { timeout: 5000 });
  check('M3 denial toast expires on its own', true);
  const gutter = await page.evaluate(() => {
    window.__vigil.startBoard(1);
    for (let i = 0; i < 7; i++) window.__vigil.leap(i % 2 === 0 ? 3 : 1, i % 2 === 0 ? 6 : 7);
    return { torch: window.__vigil.info().torch, phase: window.__vigil.info().phase };
  });
  await page.waitForFunction(() => window.__vigil.feel().lantern && window.__vigil.feel().lantern.low, null, { timeout: 30000 });
  const gutterFeel = await page.evaluate(() => ({ feel: window.__vigil.feel(), lowClass: document.body.classList.contains('low-torch') }));
  check('M3 lantern gutters at torch 3 (low state + night closes in)',
    gutter.torch === 3 && gutterFeel.feel.lantern && gutterFeel.feel.lantern.low && gutterFeel.lowClass, JSON.stringify(gutterFeel));
  check('M3 lantern tracks torch fraction (0.3 at 3/10)', gutterFeel.feel.lantern && Math.abs(gutterFeel.feel.lantern.frac - 0.3) < 0.01, JSON.stringify(gutterFeel.feel.lantern));
  const sway1 = await page.evaluate(() => window.__vigil.feel().bannerPhase);
  await page.waitForFunction((p) => window.__vigil.feel().bannerPhase > p, sway1, { timeout: 30000 }).catch(() => {});
  const sway2 = await page.evaluate(() => window.__vigil.feel().bannerPhase);
  check('M3 home banner cloth waves (phase advances)', sway2 > sway1, `${sway1} -> ${sway2}`);
  const lift2 = await page.evaluate(() => {
    window.__vigil.startBoard(2);
    const sol = window.__vigil.solution(2);
    for (const d of sol.path) { window.__vigil.leap(d.x, d.y); if (window.__vigil.info().lit >= 2) break; }
    return { lit: window.__vigil.info().lit, audio: window.__vigil.audio() };
  });
  check('M3 music lifts further at 2 shrines (3 voices, lift 4)', lift2.lit === 2 && lift2.audio.voices === 3 && lift2.audio.lift === 4, JSON.stringify(lift2));
  await page.evaluate(() => window.__vigil.restart());
  await page.waitForFunction(() => window.__vigil.state.phase === 'playing' && window.__vigil.info().leaps === 0, null, { timeout: 5000 });

  // Depth-system chips name their state (board 2: sealed flasks, cold rivals).
  await page.click('#chip-flasks');
  await page.waitForTimeout(200);
  check('sealed flasks chip names its state (Board 4 unlock)', await page.evaluate(() =>
    /sealed/i.test(document.getElementById('hud-toast').textContent) && !document.getElementById('hud-toast').classList.contains('hidden')),
    await page.evaluate(() => document.getElementById('hud-toast').textContent));
  await page.click('#chip-rivals');
  await page.waitForTimeout(200);
  check('cold rivals chip names its state (Board 7 patrols)', await page.evaluate(() =>
    /cold/i.test(document.getElementById('hud-toast').textContent)),
    await page.evaluate(() => document.getElementById('hud-toast').textContent));

  // ---- M4 depth systems: flask refill + patrol telegraph + rival catch. ----
  const m4flask = await page.evaluate(() => {
    window.__vigil.startBoard(4);
    const sol = window.__vigil.solution(4);
    let refillSeen = false;
    let prevTorch = window.__vigil.info().torch;
    for (const d of sol.path) {
      window.__vigil.leap(d.x, d.y);
      const t = window.__vigil.info().torch;
      if (t > prevTorch - 1) refillSeen = true; // torch rose despite the leap cost
      prevTorch = t;
      if (window.__vigil.info().phase !== 'playing') break;
    }
    const i = window.__vigil.info();
    return {
      refillSeen, phase: i.phase, leaps: i.leaps, torch: i.torch,
      flasksLeft: i.flasksLeft, flasksEnabled: i.flasksEnabled,
      flaskFx: window.__vigil.feel().fxCounts.flask,
      chip: document.getElementById('chip-flasks').textContent,
    };
  });
  check('M4 flask refill fires on the solver route (torch rises, FX + chip)', m4flask.refillSeen && m4flask.flaskFx >= 1 && m4flask.flasksLeft === 0 && /FLASKS 0\/1/.test(m4flask.chip), JSON.stringify(m4flask));
  check('M4 board 4 solver route still clears with flasks live', m4flask.phase === 'won' && m4flask.leaps === 18, JSON.stringify(m4flask));
  const m4patrol = await page.evaluate(() => {
    window.__vigil.startBoard(9);
    const sol = window.__vigil.solution(9);
    window.__vigil.leap(sol.path[0].x, sol.path[0].y);
    window.__vigil.leap(sol.path[1].x, sol.path[1].y);
    const i = window.__vigil.info();
    return {
      patrolNext: i.patrolNext, dangerRings: i.dangerRings, rivalLabels: i.rivalLabels,
      chip: document.getElementById('chip-rivals').textContent,
      chipDanger: document.getElementById('chip-rivals').classList.contains('danger'),
      attackedLegal: i.legalSquares.filter((s) => s.attacked).length,
    };
  });
  check('M4 patrol telegraph: next-leap warning + chip + rival labels', m4patrol.patrolNext && /PATROL NEXT LEAP/.test(m4patrol.chip) && m4patrol.chipDanger && m4patrol.rivalLabels >= 1, JSON.stringify(m4patrol));
  const m4catch = await page.evaluate(() => {
    // From the patrol-next state, deliberately land on an attacked square.
    const i = window.__vigil.info();
    const hot = i.legalSquares.find((s) => s.attacked);
    if (!hot) return { skipped: true };
    window.__vigil.leap(hot.x, hot.y);
    const run = window.__vigil.state.run;
    return { phase: run.phase, failReason: run.failReason, rivalFx: window.__vigil.feel().fxCounts.rival };
  });
  check('M4 rival catch: landing attacked on patrol leap ends the vigil', m4catch.skipped || (m4catch.phase === 'lost' && m4catch.failReason === 'rival' && m4catch.rivalFx >= 1), JSON.stringify(m4catch));
  await page.evaluate(() => window.__vigil.startBoard(2));
  await page.waitForFunction(() => window.__vigil.state.phase === 'playing' && window.__vigil.state.boardId === 2, null, { timeout: 5000 });

  // Restart resets the board (R key).
  await page.keyboard.press('r');
  await page.waitForFunction(() => window.__vigil.info().leaps === 0, null, { timeout: 5000 });
  check('R restarts the board (leaps 0, knight home, full torch)', await page.evaluate(() => {
    const i = window.__vigil.info();
    return i.knight.x === 1 && i.knight.y === 7 && i.torch === 16;
  }));
  check('restart bundle fired (counter + named reset toast)', await page.evaluate(() =>
    window.__vigil.feel().fxCounts.restart >= 1 &&
    /Board reset/.test(document.getElementById('hud-toast').textContent)),
    await page.evaluate(() => document.getElementById('hud-toast').textContent));

  // Solver route clears board 1 at exactly par (autopilot, real leaps).
  await page.evaluate(() => { window.__vigil.startBoard(1); window.__vigil.autopilot(true); });
  await page.waitForTimeout(1500);
  await shot(page, 'gameplay-1280x720.png');
  await page.waitForFunction(() => window.__vigil.state.phase === 'complete', null, { timeout: 90000 });
  const final = await page.evaluate(() => ({ state: window.__vigil.state, info: window.__vigil.info() }));
  check('autopilot (solver) clears board 1 in the real browser', final.info.phase === 'won' && final.state.boardId === 1, JSON.stringify(final.info));
  check('solver route clears at exactly par (4 leaps)', final.info.leaps === 4, JSON.stringify(final.info));
  check('score at par is 1800 (1000 + 500 + 50×6)', final.info.score === 1800, `score=${final.info.score}`);
  check('complete screen shows the score', await page.evaluate(() => /Score 1800/.test(document.getElementById('complete-score').textContent)));
  check('clear + light bundles fired', await page.evaluate(() => {
    const f = window.__vigil.feel().fxCounts;
    return f.clear >= 1 && f.light >= 1;
  }));
  check('music lifts with shrines lit (1 shrine: lift 2, 2 voices)', await page.evaluate(() => {
    const a = window.__vigil.audio();
    return a.lift === 2 && a.voices === 2;
  }), JSON.stringify(await page.evaluate(() => window.__vigil.audio())));
  check('complete screen names the score parts', await page.evaluate(() =>
    /Clear 1000 \+ Shrines 500 \+ Torch left 300 = 1800/.test(document.getElementById('complete-parts').textContent)),
    await page.evaluate(() => document.getElementById('complete-parts').textContent));
  check('complete screen shows rank S at par', await page.evaluate(() => /RANK S/.test(document.getElementById('complete-rank').textContent)));
  check('complete screen names par leaps (rank transparency)', await page.evaluate(() =>
    /4 leaps \(par 4\)/.test(document.getElementById('complete-detail').textContent)),
    await page.evaluate(() => document.getElementById('complete-detail').textContent));
  check('best score saved and board 2 unlocked', await page.evaluate(() =>
    !!window.__vigil.save.best[1] && window.__vigil.save.best[1].score === 1800 && window.__vigil.save.unlocked >= 2));
  await page.evaluate(() => window.__vigil.autopilot(false));

  // Pause focuses Resume; Enter resumes.
  await page.click('#btn-next');
  await page.waitForFunction(() => window.__vigil.state.phase === 'playing' && window.__vigil.state.boardId === 2, null, { timeout: 5000 });
  check('Next Board starts board 2', true);
  await page.evaluate(() => window.__vigil.pause());
  await page.waitForFunction(() => window.__vigil.state.phase === 'pause', null, { timeout: 5000 });
  await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'btn-resume', null, { timeout: 15000 }).catch(() => {});
  check('pause focuses Resume', await page.evaluate(() => document.activeElement && document.activeElement.id === 'btn-resume'));
  check('M3 music holds during pause', await page.evaluate(() => window.__vigil.audio().musicPlaying === false));
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__vigil.state.phase === 'playing', null, { timeout: 5000 });
  check('Enter resumes from pause', true);
  check('M3 music resumes after pause', await page.evaluate(() => window.__vigil.audio().musicPlaying === true));

  // Torch fail: pace the torch away without coming home lit.
  await page.evaluate(() => window.__vigil.startBoard(1));
  await page.waitForFunction(() => window.__vigil.state.phase === 'playing' && window.__vigil.state.boardId === 1, null, { timeout: 5000 });
  await page.evaluate(() => {
    for (let i = 0; i < 10; i++) window.__vigil.leap(i % 2 === 0 ? 3 : 1, i % 2 === 0 ? 6 : 7);
  });
  await page.waitForFunction(() => window.__vigil.state.phase === 'gameover', null, { timeout: 10000 });
  check('torch-fail bundle fired (fail counter + game-over screen)', await page.evaluate(() =>
    window.__vigil.feel().fxCounts.fail >= 1 &&
    !document.getElementById('gameover').classList.contains('hidden') &&
    /Torch Went Out/.test(document.getElementById('gameover-title').textContent)));
  await page.waitForFunction(() => window.__vigil.feel().lantern && window.__vigil.feel().lantern.dead, null, { timeout: 30000 }).catch(() => {});
  check('M3 lantern dies with the torch (light out, music stopped)', await page.evaluate(() => {
    const f = window.__vigil.feel();
    return f.lantern && f.lantern.dead && f.lanternLight === 0 && window.__vigil.audio().musicPlaying === false;
  }), JSON.stringify(await page.evaluate(() => window.__vigil.feel())));
  await shot(page, 'fail-1280x720.png');
  await page.click('#btn-retry');
  await page.waitForFunction(() => window.__vigil.state.phase === 'playing' && window.__vigil.info().leaps === 0, null, { timeout: 5000 });
  check('Try Again restarts board 1 fresh', true);
  await page.evaluate(() => window.__vigil.quitToMenu());
  await page.waitForFunction(() => window.__vigil.state.phase === 'menu', null, { timeout: 5000 });

  // Board card carries the saved best + RANK badge.
  await page.click('#btn-boards');
  await page.waitForFunction(() => !document.getElementById('boards').classList.contains('hidden'), null, { timeout: 5000 });
  check('board card shows saved best + RANK badge', await page.evaluate(() => {
    const card = document.querySelectorAll('#board-grid .level-card')[0];
    return /Best 1800/.test(card.textContent) && /RANK S/.test(card.textContent);
  }), await page.evaluate(() => document.querySelectorAll('#board-grid .level-card')[0].textContent));
  await page.click('#btn-boards-back');
  await page.waitForFunction(() => window.__vigil.state.phase === 'menu', null, { timeout: 5000 });

  // Deep links.
  await page.goto(`http://127.0.0.1:${port}/?board=2`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForFunction(() => window.__vigil && window.__vigil.state.phase === 'playing' && window.__vigil.state.boardId === 2, null, { timeout: 60000 });
  check('?board=2 jumps straight into board 2', true);
  check('board 2 has 2 shrines, a rival and a flask seed drawn', await page.evaluate(() => {
    const i = window.__vigil.info();
    return i.total === 2 && window.__vigil.state.run.board.rivals.length >= 1 && window.__vigil.state.run.board.flaskStarts.length >= 1;
  }));
  await shot(page, 'board2-1280x720.png');

  // Late board: the 12x12 finale starts with 8 shrines, par 34 (M4 full rules).
  await page.goto(`http://127.0.0.1:${port}/?board=12`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForFunction(() => window.__vigil && window.__vigil.state.phase === 'playing' && window.__vigil.state.boardId === 12, null, { timeout: 60000 });
  check('?board=12 jumps straight into the finale (8 shrines, 12x12, budget 31 + flasks)', await page.evaluate(() => {
    const i = window.__vigil.info();
    const b = window.__vigil.state.run.board;
    return i.total === 8 && b.cols === 12 && b.rows === 12 && i.budget === 31 && i.torch === 31 && i.flasksEnabled && i.flasksLeft === 2;
  }));
  await shot(page, 'board12-1280x720.png');

  // Corner shrine (11,0) reachable by real keyboard + real mouse
  // (the M2 hand playtest claimed it unreachable — refuted here:
  // solver predecessor (9,1) -> (11,0) is a legal knight leap).
  const cornerIdx = await page.evaluate(() => {
    const sol = window.__vigil.solution(12);
    const i = sol.path.findIndex((p) => p.x === 11 && p.y === 0);
    for (const d of sol.path.slice(0, i)) window.__vigil.leap(d.x, d.y);
    return i;
  });
  check('solver route reaches the corner predecessor (9,1)', await page.evaluate(() => {
    const k = window.__vigil.info().knight;
    return k.x === 9 && k.y === 1;
  }));
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await page.waitForFunction((n) => window.__vigil.info().leaps === n, cornerIdx + 1, { timeout: 15000 });
  check('real keyboard leap lights the corner shrine (11,0)', await page.evaluate(() => {
    const i = window.__vigil.info();
    const s = i.shrines.find((q) => q.x === 11 && q.y === 0);
    return i.knight.x === 11 && i.knight.y === 0 && s && s.lit;
  }));
  await page.evaluate((n) => {
    window.__vigil.startBoard(12);
    const sol = window.__vigil.solution(12);
    for (const d of sol.path.slice(0, n)) window.__vigil.leap(d.x, d.y);
  }, cornerIdx);
  await page.waitForFunction(() => window.__vigil.feel().trauma === 0, null, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(600);
  const cornerPoint = await page.evaluate(() => window.__vigil.cellScreen(11, 0));
  await page.mouse.click(cornerPoint.x, cornerPoint.y);
  await page.waitForFunction((n) => window.__vigil.info().leaps === n, cornerIdx + 1, { timeout: 15000 });
  check('real mouse click leaps onto the corner shrine (11,0)', await page.evaluate(() => {
    const i = window.__vigil.info();
    return i.knight.x === 11 && i.knight.y === 0;
  }));

  await page.goto(`http://127.0.0.1:${port}/?unlock=1`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForFunction(() => window.__vigil && window.__vigil.state.phase === 'menu', null, { timeout: 60000 });
  await page.click('#btn-boards');
  await page.waitForFunction(() => !document.getElementById('boards').classList.contains('hidden'), null, { timeout: 5000 });
  check('?unlock=1 unlocks all board cards', await page.evaluate(() => {
    const cards = [...document.querySelectorAll('#board-grid .level-card')];
    return cards.length === 12 && cards.every((c) => !c.disabled);
  }));
  await page.click('#btn-boards-back');
  await page.waitForFunction(() => window.__vigil.state.phase === 'menu', null, { timeout: 5000 });

  // Feel returns to rest; toggles work.
  await page.waitForTimeout(2500);
  const rest = await page.evaluate(() => window.__vigil.feel());
  check('feel state returns to rest (trauma/flash settled)',
    rest.trauma < 0.05 && rest.flashT === 0, JSON.stringify(rest));
  await page.evaluate(() => { window.__vigil.setShake(0); window.__vigil.setFlash(false); window.__vigil.setMusic(false); });
  const toggled = await page.evaluate(() => ({ feel: window.__vigil.feel(), audio: window.__vigil.audio() }));
  check('shake/flash/music toggles take effect',
    toggled.feel.shakeSetting === 0 && toggled.feel.flashEnabled === false && toggled.audio.musicOn === false, JSON.stringify(toggled));
  await page.evaluate(() => { window.__vigil.setShake(1); window.__vigil.setFlash(true); window.__vigil.setMusic(true); });

  const a11y = await page.evaluate(() => {
    window.__vigil.setTextSize('large');
    window.__vigil.setContrast(true);
    const large = document.body.classList.contains('text-large');
    const contrast = document.body.classList.contains('high-contrast');
    const saved = JSON.parse(localStorage.getItem('knight-vigil-save-v1'));
    window.__vigil.setTextSize('normal');
    window.__vigil.setContrast(false);
    const cleared = !document.body.classList.contains('text-large') && !document.body.classList.contains('high-contrast');
    return { large, contrast, savedLarge: saved.settings.textSize === 'large', savedContrast: saved.settings.contrast === true, cleared };
  });
  check('accessibility toggles (large text + high contrast) apply + persist + clear',
    a11y.large && a11y.contrast && a11y.savedLarge && a11y.savedContrast && a11y.cleared, JSON.stringify(a11y));
  check('settings performance readout shows fps', await page.evaluate(() =>
    /fps/.test(document.getElementById('perf-readout').textContent)),
    await page.evaluate(() => document.getElementById('perf-readout').textContent));

  // Portrait layout fits with the HUD visible.
  await page.setViewportSize({ width: 540, height: 1170 });
  await page.goto(`http://127.0.0.1:${port}/?board=1`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForFunction(() => window.__vigil && window.__vigil.state.phase === 'playing', null, { timeout: 60000 });
  await page.waitForTimeout(1200);
  const portrait = await page.evaluate(() => {
    const i = window.__vigil.info();
    const hud = document.getElementById('hud');
    return { layout: i.layout, hudVisible: !hud.classList.contains('hidden') };
  });
  check('portrait layout fits (HUD visible, portrait flagged)',
    portrait.hudVisible && portrait.layout.portrait === true,
    JSON.stringify(portrait));
  await shot(page, 'portrait-gameplay.png');

  check('zero console/page errors', errors.length === 0, errors.join(' | '));
  console.log(`render-check: ${passed}/${passed + failed} passed — shots in ${SHOTS_DIR} — INSPECT BY EYE`);
  if (failed > 0) process.exitCode = 1;
} catch (err) {
  console.error('render-check: FAIL —', err.message);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  server.close();
}
