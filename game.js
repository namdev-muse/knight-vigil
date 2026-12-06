// Knight's Vigil v0.4.0 — Three.js presentation layer (M4: oil flasks + rival patrols live).
// Pure sim lives in physics.js (no DOM, no Three.js). This file owns
// rendering, input, audio, game feel and the screen stack.
//
// Every input is a discrete tap (click a landing square / keyboard
// cursor + confirm), never a hold, so tap-only playtest tooling can
// genuinely play it (Tide/Cycle lessons). Legal-move highlights show
// where the knight CAN go (state), never a route: NO route preview
// or next-step oracle of any kind — feedback shows where things ARE
// (shrine flames, the home banner brightening), never where they
// should go (Orbit lesson).
import * as THREE from 'three';
import {
  VERSION, SAVE_KEY, BOARDS, boardById,
  createRun, startRun, leap as simLeap, solve, rankFor, legalLeaps,
  patrolActiveAt, rivalAttacked,
  defaultSave, parseSave, serializeSave, recordBest, isBoardUnlocked,
  FEEDBACK, clamp, mulberry32,
} from './physics.js';

const $ = (id) => document.getElementById(id);

// ------------------------------------------------------------------ save
let save;
try {
  save = parseSave(localStorage.getItem(SAVE_KEY) || '');
} catch {
  save = defaultSave();
}
function persistSave() {
  try { localStorage.setItem(SAVE_KEY, serializeSave(save)); } catch { /* private mode */ }
}
const settings = save.settings;

const params = new URLSearchParams(location.search);
const urlBoard = Number(params.get('board') || 0);
const urlUnlock = params.get('unlock') === '1';
if (urlUnlock) {
  save.unlocked = BOARDS.length;
  persistSave();
}

// ------------------------------------------------------------------ state
const state = {
  phase: 'menu', // 'menu' | 'playing' | 'pause' | 'complete' | 'gameover'
  screenStack: ['menu'],
  boardId: 1,
  run: null, // active sim run (real or demo)
  demo: true,
  demoBoard: 1,
  demoTimer: 0,
  demoPath: [],
  demoIndex: 0,
  runTime: 0,
  timeScale: 1,
  hitStopUntil: 0,
  trauma: 0,
  flashT: 0,
  lastDenied: null,
  autopilot: false,
  autoTimer: 0,
  autoIndex: 0,
  autoPath: [],
  cursor: { x: 0, y: 0 },
  toastUntil: 0,
  bumpT: 0, bumpTo: null, // denied-leap knight nudge toward the square
  glintT: 0, glintPos: null, // shrine-light glint ring
  landT: 0, landPos: null, // landing ring pulse on every successful leap (M3)
  bannerPhase: 0, // home banner cloth wave phase (M3)
  lowTorchTick: 0,
  homeFlare: 0, // home banner flare on clear
  leapAnim: null, // { fx, fz, tx, tz, t, dur } knight arc
};
const fxCounts = {
  leap: 0, light: 0, flask: 0, denied: 0, home: 0, rival: 0,
  clear: 0, fail: 0, restart: 0,
};
const DENIED_TEXT = {
  notleap: "Not a knight's leap — the knight moves in an L.",
  rubble: 'Rubble — broken stone blocks that landing.',
  offboard: 'Off the board — that way is open night.',
  badsquare: 'Not a square.',
  none: 'The vigil is over.',
};

// ------------------------------------------------------------------ audio
let audioCtx = null;
let masterGain = null;
let musicOn = settings.music !== false;
let musicTimer = null;
let musicBeat = 0;
let musicPlaying = false;
function ensureAudio() {
  if (audioCtx) {
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return true;
  }
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = settings.muted ? 0 : (settings.volume ?? 0.8);
    masterGain.connect(audioCtx.destination);
    return true;
  } catch {
    return false;
  }
}
function tone(freq, dur, type = 'sine', vol = 0.2, slideTo = null, delay = 0) {
  if (!audioCtx || settings.sfx === false) return;
  const t0 = audioCtx.currentTime + delay;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(vol, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g); g.connect(masterGain);
  osc.start(t0); osc.stop(t0 + dur + 0.05);
}
function noiseBurst(dur, vol, freq, delay = 0) {
  if (!audioCtx || settings.sfx === false) return;
  const t0 = audioCtx.currentTime + delay;
  const len = Math.max(1, Math.floor(audioCtx.sampleRate * dur));
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = audioCtx.createBufferSource();
  src.buffer = buf;
  const filter = audioCtx.createBiquadFilter();
  filter.type = 'bandpass'; filter.frequency.value = freq; filter.Q.value = 0.9;
  const g = audioCtx.createGain();
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(filter); filter.connect(g); g.connect(masterGain);
  src.start(t0);
}
const SFX = {
  leap() { noiseBurst(0.14, 0.1, 900); tone(210, 0.09, 'triangle', 0.12, 150, 0.12); noiseBurst(0.08, 0.08, 500, 0.13); },
  light() { tone(880, 0.18, 'sine', 0.22); tone(1318, 0.3, 'sine', 0.18, null, 0.06); tone(1760, 0.22, 'sine', 0.1, null, 0.12); noiseBurst(0.2, 0.06, 2400); },
  flask() { tone(440, 0.2, 'sine', 0.16, 660); noiseBurst(0.25, 0.08, 900); tone(660, 0.18, 'sine', 0.1, null, 0.08); },
  denied() { tone(120, 0.14, 'square', 0.16, 85); noiseBurst(0.1, 0.12, 350); },
  // M3: each denial reason sounds like what refused you — stone
  // clunk for rubble, open-night whoosh off-board, dull thud for
  // a non-leap. The toast still names it in words.
  'denied-rubble'() { noiseBurst(0.16, 0.18, 280); tone(85, 0.16, 'square', 0.14, 60); noiseBurst(0.08, 0.1, 900, 0.05); },
  'denied-offboard'() { noiseBurst(0.28, 0.08, 1400); tone(196, 0.2, 'sine', 0.05, 147); },
  'denied-notleap'() { tone(120, 0.14, 'square', 0.16, 85); noiseBurst(0.1, 0.12, 350); },
  'denied-badsquare'() { tone(120, 0.14, 'square', 0.16, 85); noiseBurst(0.1, 0.12, 350); },
  home() { tone(659, 0.5, 'sine', 0.16); tone(988, 0.4, 'sine', 0.1, null, 0.03); },
  homeReady() { tone(784, 0.35, 'sine', 0.14); tone(1175, 0.3, 'sine', 0.1, null, 0.05); },
  rival() { noiseBurst(0.5, 0.24, 600); tone(98, 0.5, 'sawtooth', 0.14, 55); },
  clear() { [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.45, 'sine', 0.16, null, i * 0.09)); tone(392, 0.8, 'triangle', 0.12, null, 0.05); },
  fail() { tone(220, 0.6, 'sawtooth', 0.14, 60); noiseBurst(0.5, 0.1, 400); },
  restart() { noiseBurst(0.2, 0.1, 1400); tone(330, 0.14, 'sine', 0.08, 440); },
  lowtorch() { tone(440, 0.08, 'sine', 0.1); tone(440, 0.08, 'sine', 0.08, null, 0.12); },
  ui() { tone(520, 0.07, 'sine', 0.08); },
};
function playSfx(name) {
  if (!ensureAudio()) return;
  try { (SFX[name] || SFX.ui)(); } catch { /* audio is best-effort */ }
}
// Generative vigil music: slow lute plucks + pads; density and
// brightness lift as shrines are lit (world-visible progression has
// an audible twin).
const MUSIC_SCALE = [220, 261.6, 293.7, 329.6, 392, 440, 523.3];
function musicTick() {
  if (!audioCtx || !musicOn) return;
  const lit = state.run && !state.demo ? state.run.litCount : 0;
  const total = state.run && !state.demo ? state.run.board.shrineStarts.length : 1;
  const voices = 1 + Math.min(2, lit);
  const beat = musicBeat++;
  const root = MUSIC_SCALE[(beat >> 2) % 4];
  tone(root / 2, 1.6, 'triangle', 0.05);
  if (voices >= 2 && beat % 2 === 0) tone(root * 1.5, 0.8, 'sine', 0.045);
  if (voices >= 3) tone(MUSIC_SCALE[(beat * 3 + 2) % MUSIC_SCALE.length] * 2, 0.35, 'sine', 0.05);
  if (lit >= total && total > 0 && beat % 2 === 1) {
    tone(MUSIC_SCALE[(beat + 4) % MUSIC_SCALE.length] * 3, 0.25, 'sine', 0.04);
  }
  if (beat % 4 === 0) noiseBurst(0.3, 0.015, 600);
}
function startMusic() {
  if (!ensureAudio() || !musicOn) return;
  if (musicTimer) return;
  musicPlaying = true;
  musicTimer = setInterval(musicTick, 480);
}
function stopMusic() {
  musicPlaying = false;
  if (musicTimer) { clearInterval(musicTimer); musicTimer = null; }
}
function audioInfo() {
  const lit = state.run && !state.demo ? state.run.litCount : 0;
  return {
    hasAudio: !!audioCtx,
    musicOn,
    musicPlaying,
    lift: lit * 2,
    voices: 1 + Math.min(2, lit),
  };
}

// ------------------------------------------------------------------ three
let renderer = null;
let scene = null;
let camera = null;
let boardGroup = null;
let knightGroup = null;
let knightParts = null;
let shrineMeshes = [];
let rubbleMeshes = [];
let rivalMeshes = [];
let flaskMeshes = [];
let legalRings = [];
let knightRing = null;
let cursorRing = null;
let glintRing = null;
let landRing = null;
let homeBanner = null;
let homeLight = null;
let mistPoints = null;
let emberPool = null;
let camBase = new THREE.Vector3(0, 10, 12);
let camTarget = new THREE.Vector3(0, 0, 0);
let knightVis = { x: 0, z: 0, tx: 0, tz: 0, angle: 0, tangle: 0 };
let fpsSamples = [];
let webglOk = false;

function canvasTexture(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
function stoneTexture(base, fleck, seed) {
  return canvasTexture(256, (g, s) => {
    g.fillStyle = base; g.fillRect(0, 0, s, s);
    const rng = mulberry32(seed);
    for (let i = 0; i < 1600; i++) {
      g.fillStyle = fleck(rng);
      g.fillRect(rng() * s, rng() * s, 1.6, 1.6);
    }
    g.strokeStyle = 'rgba(20,24,28,0.4)';
    for (let i = 0; i < 8; i++) {
      g.beginPath();
      let x = rng() * s, y = rng() * s;
      g.moveTo(x, y);
      for (let j = 0; j < 3; j++) { x += (rng() - 0.5) * 70; y += (rng() - 0.5) * 70; g.lineTo(x, y); }
      g.stroke();
    }
    // moss in the cracks
    g.fillStyle = 'rgba(90,120,70,0.35)';
    for (let i = 0; i < 40; i++) {
      g.beginPath(); g.arc(rng() * s, rng() * s, 2 + rng() * 5, 0, 7); g.fill();
    }
  });
}

function cellToWorld(board, x, y) {
  return { wx: x - (board.cols - 1) / 2, wz: y - (board.rows - 1) / 2 };
}

function initThree() {
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true });
  } catch {
    $('webgl-error').classList.remove('hidden');
    return;
  }
  webglOk = true;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  $('game-container').appendChild(renderer.domElement);

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x101a26);
  scene.fog = new THREE.Fog(0x101a26, 20, 52);
  camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 140);

  const hemi = new THREE.HemisphereLight(0x8fa8c8, 0x1c2420, 0.8);
  scene.add(hemi);
  const moon = new THREE.DirectionalLight(0xc8d8ee, 1.7);
  moon.position.set(7, 15, 5);
  moon.castShadow = true;
  moon.shadow.mapSize.set(1024, 1024);
  moon.shadow.camera.left = -12; moon.shadow.camera.right = 12;
  moon.shadow.camera.top = 12; moon.shadow.camera.bottom = -12;
  scene.add(moon);
  const warm = new THREE.DirectionalLight(0xe0a24a, 0.3);
  warm.position.set(-8, 4, -6);
  scene.add(warm);

  // Ruined terrace backdrop: broken columns + a moon disc + mist.
  const backdrop = new THREE.Group();
  const ruinMat = new THREE.MeshStandardMaterial({ color: 0x3a4654, roughness: 0.95 });
  const rng = mulberry32(42);
  for (let i = 0; i < 12; i++) {
    const h = 2.5 + rng() * 6;
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.65, h, 8), ruinMat);
    const ang = rng() * Math.PI * 2;
    const dist = 15 + rng() * 13;
    col.position.set(Math.cos(ang) * dist, h / 2 - 0.4, Math.sin(ang) * dist - 6);
    col.rotation.z = (rng() - 0.5) * 0.12;
    backdrop.add(col);
    if (rng() > 0.5) {
      const cap = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.4, 1.4), ruinMat);
      cap.position.set(col.position.x, h - 0.2, col.position.z);
      backdrop.add(cap);
    }
  }
  const moonDisc = new THREE.Mesh(
    new THREE.CircleGeometry(2.6, 32),
    new THREE.MeshBasicMaterial({ color: 0xe8eef8, fog: false }),
  );
  moonDisc.position.set(14, 17, -34);
  moonDisc.lookAt(0, 4, 0);
  backdrop.add(moonDisc);
  scene.add(backdrop);

  // Drifting mist.
  const mistCount = 380;
  const mistPos = new Float32Array(mistCount * 3);
  for (let i = 0; i < mistCount; i++) {
    mistPos[i * 3] = (rng() - 0.5) * 32;
    mistPos[i * 3 + 1] = rng() * 6;
    mistPos[i * 3 + 2] = (rng() - 0.5) * 32;
  }
  const mistGeo = new THREE.BufferGeometry();
  mistGeo.setAttribute('position', new THREE.BufferAttribute(mistPos, 3));
  mistPoints = new THREE.Points(mistGeo, new THREE.PointsMaterial({ color: 0xaec4dc, size: 0.09, transparent: true, opacity: 0.5 }));
  scene.add(mistPoints);

  // Ember particle pool (feel bursts).
  const embCount = 300;
  const embPos = new Float32Array(embCount * 3);
  const embGeo = new THREE.BufferGeometry();
  embGeo.setAttribute('position', new THREE.BufferAttribute(embPos, 3));
  const embPoints = new THREE.Points(embGeo, new THREE.PointsMaterial({ color: 0xffc978, size: 0.1, transparent: true, opacity: 0.9 }));
  embPoints.frustumCulled = false;
  scene.add(embPoints);
  emberPool = {
    points: embPoints,
    parts: Array.from({ length: embCount }, () => ({ x: 0, y: -99, z: 0, vx: 0, vy: 0, vz: 0, life: 0 })),
    cursor: 0,
  };

  window.addEventListener('resize', onResize);
  renderer.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); });
}

function onResize() {
  if (!renderer || !camera) return;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  fitCamera();
}

function fitCamera() {
  if (!camera || !state.run) return;
  const board = state.run.board;
  const span = Math.max(board.cols, board.rows);
  const aspect = window.innerWidth / Math.max(1, window.innerHeight);
  const dist = span * (aspect < 1 ? 2.05 : 1.42);
  camBase.set(0, dist * 1.12, dist * 0.66); // steep isometric: every square reads
  const menuOffset = state.demo && aspect >= 1 ? -span * 0.42 : 0;
  camTarget.set(menuOffset, 0, 0.4);
}

function spawnEmbers(wx, wz, n, spread = 0.35, up = 1.1) {
  if (!emberPool) return;
  const rng = Math.random;
  for (let i = 0; i < n; i++) {
    const p = emberPool.parts[emberPool.cursor];
    emberPool.cursor = (emberPool.cursor + 1) % emberPool.parts.length;
    p.x = wx + (rng() - 0.5) * spread;
    p.y = 0.3 + rng() * 0.4;
    p.z = wz + (rng() - 0.5) * spread;
    p.vx = (rng() - 0.5) * 0.35;
    p.vy = up * (0.6 + rng() * 0.7);
    p.vz = (rng() - 0.5) * 0.35;
    p.life = 0.7 + rng() * 0.8;
  }
}
function embersAlive() {
  if (!emberPool) return 0;
  return emberPool.parts.filter((p) => p.life > 0).length;
}

// Carved knight (ivory hero / obsidian rival share the silhouette).
function buildKnightMesh(mat, lantern) {
  const group = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.36, 0.12, 14), mat);
  base.position.y = 0.06; base.castShadow = true;
  group.add(base);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.05, 8, 16), mat);
  collar.rotation.x = Math.PI / 2; collar.position.y = 0.16;
  group.add(collar);
  // Curved neck: two stacked, tilted boxes.
  const neckLow = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.42, 0.24), mat);
  neckLow.position.set(-0.02, 0.36, 0); neckLow.rotation.z = 0.22; neckLow.castShadow = true;
  group.add(neckLow);
  const neckHigh = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.4, 0.22), mat);
  neckHigh.position.set(0.1, 0.62, 0); neckHigh.rotation.z = -0.3; neckHigh.castShadow = true;
  group.add(neckHigh);
  // Horse head: skull + muzzle + ear + mane ridge.
  const skull = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 0.18), mat);
  skull.position.set(0.16, 0.84, 0); skull.rotation.z = -0.35; skull.castShadow = true;
  group.add(skull);
  const muzzle = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.13, 0.13), mat);
  muzzle.position.set(0.34, 0.74, 0); muzzle.rotation.z = -0.5;
  group.add(muzzle);
  const ear = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.14, 6), mat);
  ear.position.set(0.02, 0.98, 0);
  group.add(ear);
  const mane = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.5, 0.06), mat);
  mane.position.set(-0.14, 0.6, 0); mane.rotation.z = 0.25;
  group.add(mane);
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x1a1410, roughness: 0.4 });
  for (const sz of [-0.095, 0.095]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), eyeMat);
    eye.position.set(0.22, 0.86, sz);
    group.add(eye);
  }
  let lanternLight = null;
  let lanternGroup = null;
  let lanternFlame = null;
  if (lantern) {
    lanternGroup = new THREE.Group();
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.3, 6), mat);
    arm.position.set(0.3, 0.62, 0.14); arm.rotation.z = 0.5;
    group.add(arm);
    const cageMat = new THREE.MeshStandardMaterial({ color: 0x3a3428, metalness: 0.7, roughness: 0.4 });
    const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.085, 0.16, 6, 1, true), cageMat);
    lanternGroup.add(cage);
    const flame = new THREE.Mesh(
      new THREE.SphereGeometry(0.045, 8, 6),
      new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffb46b, emissiveIntensity: 2.4 }),
    );
    lanternGroup.add(flame);
    lanternFlame = flame;
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.07, 6), cageMat);
    cap.position.y = 0.11;
    lanternGroup.add(cap);
    lanternGroup.position.set(0.42, 0.48, 0.16);
    group.add(lanternGroup);
    lanternLight = new THREE.PointLight(0xffb46b, 5, 6, 1.6);
    lanternLight.position.copy(lanternGroup.position);
    group.add(lanternLight);
  }
  return { group, lanternGroup, lanternLight, lanternFlame };
}

function buildBoardView(board) {
  if (!scene) return;
  if (boardGroup) {
    scene.remove(boardGroup);
    boardGroup.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  }
  boardGroup = new THREE.Group();
  shrineMeshes = [];
  legalRings = [];
  const ivoryTex = stoneTexture('#cfc4a8', (r) => `rgb(${190 + Math.floor(r() * 30)},${180 + Math.floor(r() * 26)},${150 + Math.floor(r() * 24)})`, 1234);
  const slateTex = stoneTexture('#55626e', (r) => `rgb(${80 + Math.floor(r() * 26)},${92 + Math.floor(r() * 26)},${104 + Math.floor(r() * 28)})`, 777);
  const ivoryMat = new THREE.MeshStandardMaterial({ map: ivoryTex, roughness: 0.9 });
  const slateMat = new THREE.MeshStandardMaterial({ map: slateTex, roughness: 0.9 });
  const squareGeo = new THREE.BoxGeometry(0.98, 0.16, 0.98);

  // Terrace squares: ivory / slate checker with worn variation.
  const rng = mulberry32(board.id * 31 + 7);
  for (let y = 0; y < board.rows; y++) {
    for (let x = 0; x < board.cols; x++) {
      const { wx, wz } = cellToWorld(board, x, y);
      const sq = new THREE.Mesh(squareGeo, (x + y) % 2 === 0 ? ivoryMat : slateMat);
      sq.position.set(wx, -0.08 + rng() * 0.015, wz);
      sq.receiveShadow = true;
      sq.name = 'floor';
      boardGroup.add(sq);
    }
  }
  const outer = new THREE.Mesh(
    new THREE.PlaneGeometry(90, 90),
    new THREE.MeshStandardMaterial({ color: 0x232e28, roughness: 1 }),
  );
  outer.rotation.x = -Math.PI / 2;
  outer.position.y = -0.2;
  outer.receiveShadow = true;
  boardGroup.add(outer);

  // Knight locator ring: marks the knight's own square (where things
  // ARE, never where to go).
  knightRing = new THREE.Mesh(
    new THREE.RingGeometry(0.3, 0.44, 28),
    new THREE.MeshBasicMaterial({ color: 0xe0a24a, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }),
  );
  knightRing.rotation.x = -Math.PI / 2;
  knightRing.position.y = 0.03;
  knightRing.renderOrder = 2;
  boardGroup.add(knightRing);
  // Keyboard cursor ring.
  cursorRing = new THREE.Mesh(
    new THREE.RingGeometry(0.36, 0.48, 4),
    new THREE.MeshBasicMaterial({ color: 0xfaf3e0, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }),
  );
  cursorRing.rotation.x = -Math.PI / 2;
  cursorRing.rotation.z = Math.PI / 4;
  cursorRing.position.y = 0.035;
  cursorRing.renderOrder = 3;
  boardGroup.add(cursorRing);
  // Shrine-light glint ring.
  glintRing = new THREE.Mesh(
    new THREE.RingGeometry(0.2, 0.34, 28),
    new THREE.MeshBasicMaterial({ color: 0xffe9b0, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }),
  );
  glintRing.rotation.x = -Math.PI / 2;
  glintRing.position.y = 0.06;
  glintRing.renderOrder = 3;
  boardGroup.add(glintRing);

  // Landing ring: a dust pulse where the knight lands (M3) — it
  // marks where the knight IS, never where it should go.
  landRing = new THREE.Mesh(
    new THREE.RingGeometry(0.24, 0.38, 28),
    new THREE.MeshBasicMaterial({ color: 0xd8c9a8, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }),
  );
  landRing.rotation.x = -Math.PI / 2;
  landRing.position.y = 0.05;
  landRing.renderOrder = 3;
  boardGroup.add(landRing);

  // Legal-move highlight rings (state only — where the knight CAN go).
  // Per-ring materials: on a patrol-next leap, rings on rival-attacked
  // squares burn crimson (danger state, never a route — M4).
  for (let i = 0; i < 8; i++) {
    const legalMat = new THREE.MeshBasicMaterial({ color: 0xffc978, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.26, 20), legalMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.025;
    ring.renderOrder = 2;
    ring.visible = false;
    boardGroup.add(ring);
    legalRings.push(ring);
  }

  // Rubble: broken stone blocks.
  const rubbleMat = new THREE.MeshStandardMaterial({ map: slateTex, roughness: 1 });
  rubbleMeshes = [];
  for (let y = 0; y < board.rows; y++) {
    for (let x = 0; x < board.cols; x++) {
      if (!board.rubble[y][x]) continue;
      const { wx, wz } = cellToWorld(board, x, y);
      const block = new THREE.Group();
      const big = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.4, 0.7), rubbleMat);
      big.position.y = 0.2; big.rotation.y = rng() * 0.6; big.castShadow = true; big.receiveShadow = true;
      block.add(big);
      const small = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.24, 0.36), rubbleMat);
      small.position.set(0.18, 0.12, -0.14); small.rotation.y = rng() * 1.2; small.castShadow = true;
      block.add(small);
      const chip = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.2), rubbleMat);
      chip.position.set(-0.24, 0.06, 0.2); chip.rotation.y = rng() * 1.2;
      block.add(chip);
      block.position.set(wx, 0, wz);
      boardGroup.add(block);
      rubbleMeshes.push(block);
    }
  }

  // Shrine braziers: stone pedestal + bowl; flame appears when lit.
  const stoneMat = new THREE.MeshStandardMaterial({ map: slateTex, roughness: 0.95 });
  const bowlMat = new THREE.MeshStandardMaterial({ color: 0x6a5a3a, metalness: 0.6, roughness: 0.5 });
  board.shrineStarts.forEach((s, i) => {
    const { wx, wz } = cellToWorld(board, s.x, s.y);
    const shrine = new THREE.Group();
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.28, 0.34, 10), stoneMat);
    pedestal.position.y = 0.17; pedestal.castShadow = true;
    shrine.add(pedestal);
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.16, 0.14, 12), bowlMat);
    bowl.position.y = 0.42; bowl.castShadow = true;
    shrine.add(bowl);
    const coals = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 6), new THREE.MeshStandardMaterial({ color: 0x2a2320, roughness: 1 }));
    coals.scale.y = 0.4; coals.position.y = 0.48;
    shrine.add(coals);
    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.13, 0.42, 10),
      new THREE.MeshStandardMaterial({ color: 0xffc978, emissive: 0xff9a3d, emissiveIntensity: 2.2, transparent: true, opacity: 0.95 }),
    );
    flame.position.y = 0.72;
    flame.visible = false;
    shrine.add(flame);
    const flameLight = new THREE.PointLight(0xffb46b, 0, 5, 1.6);
    flameLight.position.y = 0.8;
    shrine.add(flameLight);
    // Amber cell marker so the shrine's exact square reads in 3D.
    const marker = new THREE.Mesh(
      new THREE.RingGeometry(0.36, 0.47, 24),
      new THREE.MeshBasicMaterial({ color: 0xe0a24a, transparent: true, opacity: 0.8, side: THREE.DoubleSide }),
    );
    marker.rotation.x = -Math.PI / 2;
    marker.position.y = 0.02;
    shrine.add(marker);
    shrine.position.set(wx, 0, wz);
    boardGroup.add(shrine);
    shrineMeshes.push({ group: shrine, flame, flameLight, marker, index: i, wx, wz });
  });

  // Oil flasks (LIVE from M4): amber glass flask on the stone.
  // Per-flask material so a drained flask can go grey and empty.
  flaskMeshes = [];
  board.flaskStarts.forEach((f, fi) => {
    const flaskGlass = new THREE.MeshStandardMaterial({ color: 0xc98a3a, transparent: true, opacity: 0.75, roughness: 0.2, emissive: 0x6a4210, emissiveIntensity: 0.4 });
    const { wx, wz } = cellToWorld(board, f.x, f.y);
    const flask = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), flaskGlass);
    body.position.y = 0.13; body.castShadow = true;
    flask.add(body);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.1, 8), flaskGlass);
    neck.position.y = 0.28;
    flask.add(neck);
    const cork = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.05, 8), new THREE.MeshStandardMaterial({ color: 0x8a6a44, roughness: 1 }));
    cork.position.y = 0.35;
    flask.add(cork);
    flask.position.set(wx + 0.24, 0, wz + 0.24);
    boardGroup.add(flask);
    flaskMeshes.push({ group: flask, glass: flaskGlass, index: fi });
  });

  // Rival knights (LIVE patrols from M4): obsidian knight + crimson
  // banner + RIVAL nameplate so the role reads in a still frame.
  rivalMeshes = [];
  const obsidian = new THREE.MeshStandardMaterial({ color: 0x14181e, metalness: 0.35, roughness: 0.3 });
  const rivalBannerMat = new THREE.MeshStandardMaterial({ color: 0x7a1f24, roughness: 0.85, emissive: 0x3a0d10, emissiveIntensity: 0.35, side: THREE.DoubleSide });
  const labelCanvas = document.createElement('canvas');
  labelCanvas.width = 256; labelCanvas.height = 72;
  const lctx = labelCanvas.getContext('2d');
  lctx.font = 'bold 40px Georgia, serif';
  lctx.textAlign = 'center'; lctx.textBaseline = 'middle';
  lctx.fillStyle = 'rgba(12,10,14,0.72)';
  lctx.fillRect(28, 8, 200, 56);
  lctx.strokeStyle = '#a8433f'; lctx.lineWidth = 3;
  lctx.strokeRect(28, 8, 200, 56);
  lctx.fillStyle = '#e8b4a0';
  lctx.fillText('RIVAL', 128, 38);
  const rivalLabelTex = new THREE.CanvasTexture(labelCanvas);
  for (const r of board.rivals) {
    const { wx, wz } = cellToWorld(board, r.x, r.y);
    const built = buildKnightMesh(obsidian, false);
    built.group.position.set(wx, 0, wz);
    built.group.rotation.y = -Math.PI / 2;
    built.group.scale.setScalar(0.92);
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.5), rivalBannerMat);
    banner.position.set(-0.3, 0.95, -0.3);
    banner.rotation.y = Math.PI / 4;
    built.group.add(banner);
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: rivalLabelTex, transparent: true, depthWrite: false }));
    label.scale.set(0.9, 0.25, 1);
    label.position.set(0, 1.55, 0);
    built.group.add(label);
    boardGroup.add(built.group);
    rivalMeshes.push({ group: built.group, banner, bannerMat: rivalBannerMat });
  }

  // Home banner square: pole + banner cloth + lamp.
  const homePos = cellToWorld(board, board.home.x, board.home.y);
  const homeGroup = new THREE.Group();
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x4a3a28, roughness: 0.8 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 1.3, 8), poleMat);
  pole.position.set(-0.32, 0.65, -0.32); pole.castShadow = true;
  homeGroup.add(pole);
  const bannerMat = new THREE.MeshStandardMaterial({ color: 0x7a3a2e, roughness: 0.9, emissive: 0x3a1a12, emissiveIntensity: 0.4, side: THREE.DoubleSide });
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.3), bannerMat);
  banner.position.set(-0.11, 1.08, -0.32);
  homeGroup.add(banner);
  const lamp = new THREE.Mesh(
    new THREE.SphereGeometry(0.07, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffb46b, emissiveIntensity: 1.2 }),
  );
  lamp.position.set(-0.32, 1.36, -0.32);
  homeGroup.add(lamp);
  homeLight = new THREE.PointLight(0xffb46b, 5, 6, 1.6);
  homeLight.position.set(-0.32, 1.4, -0.32);
  homeGroup.add(homeLight);
  const homeMarker = new THREE.Mesh(
    new THREE.RingGeometry(0.36, 0.47, 24),
    new THREE.MeshBasicMaterial({ color: 0x6a8a5a, transparent: true, opacity: 0.85, side: THREE.DoubleSide }),
  );
  homeMarker.rotation.x = -Math.PI / 2;
  homeMarker.position.y = 0.02;
  homeGroup.add(homeMarker);
  homeGroup.position.set(homePos.wx, 0, homePos.wz);
  boardGroup.add(homeGroup);
  homeBanner = { banner, bannerMat, lamp, group: homeGroup };

  scene.add(boardGroup);

  // The lantern knight (rebuilt per board view).
  if (knightGroup) scene.remove(knightGroup);
  const ivory = new THREE.MeshStandardMaterial({ color: 0xe8dfc8, roughness: 0.45 });
  const built = buildKnightMesh(ivory, true);
  knightGroup = built.group;
  knightParts = built;
  scene.add(knightGroup);
  syncKnightVisual(true);
  syncShrineVisuals();
  syncLegalRings();
  syncFlaskVisuals();
  syncRivalVisuals();
  fitCamera();
}

function syncShrineVisuals() {
  if (!state.run) return;
  for (const sm of shrineMeshes) {
    const lit = !!(state.run.litMask & (1 << sm.index));
    sm.flame.visible = lit;
    sm.flameLight.intensity = lit ? 7 : 0;
    if (sm.marker) sm.marker.visible = !lit;
  }
  if (homeBanner) {
    const all = state.run.litCount === state.run.board.shrineStarts.length;
    const base = all ? 3.4 : 1.2;
    homeBanner.lamp.material.emissiveIntensity = base + state.homeFlare * 3;
    homeBanner.bannerMat.emissiveIntensity = (all ? 1.6 : 0.4) + state.homeFlare * 1.5;
    if (homeLight) homeLight.intensity = (all ? 13 : 5) + state.homeFlare * 16;
  }
}

function patrolNextLeap(run) {
  // True when the NEXT successful leap lands on a patrol turn.
  return !!run && patrolActiveAt(run.board, run.leaps + 1);
}

function syncLegalRings() {
  if (!state.run) return;
  const run = state.run;
  const legal = legalLeaps(run.board, run.knight.x, run.knight.y);
  const danger = patrolNextLeap(run);
  legalRings.forEach((ring, i) => {
    if (i < legal.length && run.phase === 'playing') {
      const { wx, wz } = cellToWorld(run.board, legal[i].x, legal[i].y);
      ring.position.x = wx;
      ring.position.z = wz;
      ring.visible = true;
      // Danger state (M4): crimson ring = rival-attacked on a
      // patrol-next leap. Shows where death IS, never a route.
      const hot = danger && rivalAttacked(run.board, legal[i].x, legal[i].y);
      ring.material.color.setHex(hot ? 0xd84a3a : 0xffc978);
      ring.material.opacity = hot ? 0.85 : 0.55;
      ring.userData.danger = hot;
    } else {
      ring.visible = false;
      ring.userData.danger = false;
    }
  });
}

function syncFlaskVisuals() {
  if (!state.run) return;
  const run = state.run;
  for (const fm of flaskMeshes) {
    const used = !!(run.oilMask & (1 << fm.index));
    fm.glass.color.setHex(used ? 0x6a655c : 0xc98a3a);
    fm.glass.emissiveIntensity = used ? 0 : 0.4;
    fm.glass.opacity = used ? 0.35 : 0.75;
    fm.group.scale.setScalar(used ? 0.8 : 1);
    fm.group.userData.used = used;
  }
}

function syncRivalVisuals() {
  if (!state.run) return;
  const hot = patrolNextLeap(state.run);
  for (const rm of rivalMeshes) {
    rm.bannerMat.emissiveIntensity = hot ? 1.6 : 0.35;
    rm.group.userData.patrolHot = hot;
  }
}

function syncKnightVisual(snap = false) {
  if (!state.run || !knightGroup) return;
  const { wx, wz } = cellToWorld(state.run.board, state.run.knight.x, state.run.knight.y);
  knightVis.tx = wx;
  knightVis.tz = wz;
  if (snap) {
    knightVis.x = wx; knightVis.z = wz;
    knightGroup.position.set(wx, 0, wz);
    state.leapAnim = null;
  } else if (Math.abs(wx - knightVis.x) > 0.01 || Math.abs(wz - knightVis.z) > 0.01) {
    // Leap arc: the knight bounds square to square.
    state.leapAnim = { fx: knightVis.x, fz: knightVis.z, tx: wx, tz: wz, t: 0, dur: 0.42 };
    knightVis.tangle = Math.atan2(wx - knightVis.x, wz - knightVis.z);
  }
  // Cursor follows the knight after every leap.
  state.cursor = { x: state.run.knight.x, y: state.run.knight.y };
}

// ------------------------------------------------------------------ feel
function fireFx(kind, opts = {}) {
  const spec = FEEDBACK[kind] || FEEDBACK.leap;
  fxCounts[kind] = (fxCounts[kind] || 0) + 1;
  const shakeSetting = (settings.shake ?? 100) / 100;
  state.trauma = clamp(state.trauma + spec.trauma * shakeSetting, 0, 1);
  if (spec.hitStop > 0) {
    state.timeScale = 0.05;
    state.hitStopUntil = performance.now() + spec.hitStop * 1000;
  }
  if (spec.flash > 0 && settings.flash !== false) {
    state.flashT = spec.flash;
    $('hit-flash').style.opacity = String(spec.flash);
  }
  if (state.run && knightGroup) {
    const spread = kind === 'clear' ? 1.4 : kind === 'rival' ? 0.9 : 0.35;
    const up = kind === 'rival' ? 2.2 : kind === 'clear' ? 1.8 : 1.1;
    spawnEmbers(knightGroup.position.x, knightGroup.position.z, spec.particles, spread, up);
    if (kind === 'light' && opts.shrinePos) {
      spawnEmbers(opts.shrinePos.wx, opts.shrinePos.wz, 14, 0.5, 1.4);
    }
    if (kind === 'clear' && state.run) {
      const hp = cellToWorld(state.run.board, state.run.board.home.x, state.run.board.home.y);
      spawnEmbers(hp.wx, hp.wz, 30, 0.8, 2.0);
    }
  }
  if (opts.pop) showPop(opts.pop);
  playSfx(opts.sfx || spec.sfx);
}
function showPop(text) {
  const el = document.createElement('div');
  el.className = 'pop';
  el.textContent = text;
  el.style.left = `${46 + Math.random() * 8}%`;
  el.style.top = '38%';
  el.style.fontSize = '1.4em';
  $('pops').appendChild(el);
  setTimeout(() => el.remove(), 950);
}
function showToast(text, ms = 2200) {
  const toast = $('hud-toast');
  toast.textContent = text;
  toast.classList.remove('hidden');
  state.toastUntil = performance.now() + ms;
  $('sr-status').textContent = text;
}
function feelInfo() {
  return {
    fxCounts: { ...fxCounts },
    particlesAlive: embersAlive(),
    trauma: state.trauma,
    flashT: state.flashT,
    zoomT: 0,
    shakeSetting: (settings.shake ?? 100) / 100,
    flashEnabled: settings.flash !== false,
    litFlames: shrineMeshes.filter((s) => s.flame.visible).length,
    homeGlow: homeBanner ? homeBanner.lamp.material.emissiveIntensity : 0,
    homeFlare: state.homeFlare,
    mist: mistPoints ? mistPoints.geometry.attributes.position.count : 0,
    knightRing: !!knightRing,
    legalHighlights: legalRings.filter((r) => r.visible).length,
    cursor: { ...state.cursor },
    glint: state.glintT > 0,
    landRing: state.landT > 0,
    bannerSway: homeBanner ? homeBanner.banner.rotation.y : 0,
    bannerPhase: state.bannerPhase,
    lantern: state.lanternState ? { ...state.lanternState } : null,
    lanternLight: knightParts && knightParts.lanternLight ? knightParts.lanternLight.intensity : 0,
    lastDenied: state.lastDenied,
    toastVisible: !$('hud-toast').classList.contains('hidden'),
    bump: state.bumpT > 0,
    rivals: rivalMeshes.length,
    lowTorch: !!(state.run && !state.demo && state.run.torch <= 3 && state.run.phase === 'playing'),
  };
}

// ------------------------------------------------------------------ screens
const SCREENS = ['menu', 'boards', 'howto', 'settings', 'pause', 'complete', 'gameover'];
function showScreen(name) {
  for (const s of SCREENS) $(s).classList.toggle('hidden', s !== name);
  const inGame = name === null;
  $('hud').classList.toggle('hidden', !inGame && name !== 'pause');
}
function pushScreen(name) {
  state.screenStack.push(name);
  showScreen(name);
  const focusId = {
    menu: 'btn-play', boards: 'btn-boards-back', howto: 'btn-howto-close',
    settings: 'btn-settings-close', pause: 'btn-resume',
    complete: 'btn-next', gameover: 'btn-retry',
  }[name];
  if (focusId) setTimeout(() => { const el = $(focusId); if (el) el.focus(); }, 30);
}
function popScreen() {
  state.screenStack.pop();
  const top = state.screenStack[state.screenStack.length - 1];
  if (top) showScreen(top);
  else showScreen(null);
}
function resetScreens(name) {
  state.screenStack = name ? [name] : [];
  showScreen(name);
}

function renderBoardCards() {
  const grid = $('board-grid');
  grid.innerHTML = '';
  for (const board of BOARDS) {
    const unlocked = isBoardUnlocked(save, board.id) || urlUnlock;
    const best = save.best[board.id];
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'level-card';
    card.disabled = !unlocked;
    card.innerHTML = unlocked
      ? `${best ? '<span class="card-banner">⚑</span> ' : ''}Board ${board.id} — ${board.name} · ${board.cols}×${board.rows} · ${board.shrineStarts.length} shrine${board.shrineStarts.length === 1 ? '' : 's'} · par ${board.parLeaps}${best ? ` · Best ${best.score} <span class="card-rank">RANK ${best.rank || ''}</span>` : ''}`
      : `Board ${board.id} — Locked`;
    card.addEventListener('click', () => { playSfx('ui'); startBoardById(board.id); });
    grid.appendChild(card);
  }
  $('boards-hint').textContent = 'Clear a board to unlock the next. Ranks: S within 1 leap of par · A within 4 · B any clear.';
}

function updateMenuLines() {
  const cleared = Object.keys(save.best).length;
  $('menu-best').textContent = cleared > 0
    ? `${cleared} of ${BOARDS.length} boards cleared — best scores saved per board.`
    : 'Twelve boards to ride. Light every shrine and come home.';
}

function nextUnclearedId() {
  for (const board of BOARDS) {
    if (!save.best[board.id]) return board.id;
  }
  return BOARDS.length;
}

// ------------------------------------------------------------------ game flow
function startDemo() {
  state.demo = true;
  state.demoBoard = 1;
  startDemoBoard(1);
}
function startDemoBoard(id) {
  const run = startRun(id);
  if (!run) return;
  state.run = run;
  state.demoBoard = id;
  const sol = solve(run.board);
  state.demoPath = sol ? sol.path : [];
  state.demoIndex = 0;
  state.demoTimer = 0;
  buildBoardView(run.board);
}
function startBoardById(id) {
  const run = startRun(id);
  if (!run) return false;
  state.demo = false;
  state.boardId = id;
  state.run = run;
  state.phase = 'playing';
  state.runTime = 0;
  state.autopilot = false;
  state.autoIndex = 0;
  buildBoardView(run.board);
  resetScreens(null);
  updateHud();
  ensureAudio();
  startMusic();
  showToast(`${run.board.name} — ${run.board.hint}`, 3600);
  return true;
}
function restartBoard() {
  if (state.demo || !state.run) return;
  const id = state.boardId;
  startBoardById(id);
  fireFx('restart');
  showToast('Board reset — full torch.', 1400);
}
function quitToMenu() {
  document.body.classList.remove('low-torch');
  state.phase = 'menu';
  state.autopilot = false;
  resetScreens('menu');
  renderBoardCards();
  updateMenuLines();
  startDemo();
}
function pauseGame() {
  if (state.phase !== 'playing') return;
  state.phase = 'pause';
  stopMusic(); // the vigil holds its breath (M3)
  pushScreen('pause');
}
function resumeGame() {
  if (state.phase !== 'pause') return;
  state.phase = 'playing';
  state.screenStack = [];
  showScreen(null);
  startMusic();
}

function onRunEnd() {
  document.body.classList.remove('low-torch');
  const run = state.run;
  if (run.phase === 'won') {
    state.homeFlare = 1;
    fireFx('clear', { pop: `+${run.score}` });
    const rank = rankFor(run);
    recordBest(save, run.board.id, { score: run.score, leaps: run.leaps, rank, won: true });
    persistSave();
    state.phase = 'complete';
    $('hud-toast').classList.add('hidden'); state.toastUntil = 0;
    $('complete-title').textContent = `${run.board.name} Cleared`;
    $('complete-score').textContent = `Score ${run.score}`;
    const p = run.scoreParts;
    $('complete-parts').textContent = `Clear ${p.clear} + Shrines ${p.shrines} + Torch left ${p.efficiency} = ${run.score}`;
    $('complete-detail').textContent = `Home in ${run.leaps} leaps (par ${run.board.parLeaps}) with ${run.torch} torch to spare.`;
    $('complete-rank').textContent = `RANK ${rank}`;
    $('btn-next').disabled = run.board.id >= BOARDS.length;
    pushScreen('complete');
  } else if (run.phase === 'lost') {
    fireFx('fail');
    stopMusic(); // the music dies with the lantern (M3)
    state.phase = 'gameover';
    $('hud-toast').classList.add('hidden'); state.toastUntil = 0;
    if (run.failReason === 'rival') {
      $('gameover-title').textContent = 'Caught by the Rival';
      $('gameover-detail').textContent = 'The rival knight held that square on its patrol. Time your crossings — or stay off attacked squares on patrol turns.';
    } else {
      $('gameover-title').textContent = 'The Torch Went Out';
      $('gameover-detail').textContent = `The lantern died with ${run.litCount} of ${run.board.shrineStarts.length} shrines lit. Shorter tours, more torch.`;
    }
    pushScreen('gameover');
  }
}

function doLeap(x, y) {
  if (!state.run || state.demo) return false;
  if (state.phase !== 'playing') return false;
  const run = state.run;
  const ok = simLeap(run, x, y);
  if (!ok) {
    state.lastDenied = run.deniedReason;
    // The knight nudges toward the refused square and back — the
    // denial reads in the world, not only in text.
    if (typeof x === 'number' && typeof y === 'number' && x >= 0 && y >= 0 && x < run.board.cols && y < run.board.rows) {
      state.bumpTo = cellToWorld(run.board, x, y);
      state.bumpT = 0.22;
    }
    fireFx('denied', { sfx: `denied-${run.deniedReason}` });
    showToast(DENIED_TEXT[run.deniedReason] || 'That leap is blocked.', 1600);
    updateHud();
    return false;
  }
  state.lastDenied = null;
  // A successful leap clears any lingering denial toast at once
  // (M2 playtest: stale "Not a knight's leap" outlived the leap).
  $('hud-toast').classList.add('hidden');
  state.toastUntil = 0;
  const ev = run.lastEvent;
  // Landing ring pulse at the square just landed on (M3).
  state.landT = 0.32;
  state.landPos = cellToWorld(run.board, run.knight.x, run.knight.y);
  syncKnightVisual();
  syncShrineVisuals();
  syncLegalRings();
  syncFlaskVisuals();
  syncRivalVisuals();
  if (ev && ev.kind === 'light') {
    const s = run.board.shrineStarts[ev.shrine];
    const shrinePos = s ? cellToWorld(run.board, s.x, s.y) : null;
    state.glintT = 0.45;
    state.glintPos = shrinePos;
    fireFx('light', { pop: '+500 shrine', shrinePos });
    if (ev.allLit) {
      playSfx('homeReady');
      showToast('Every shrine lit — the home banner is bright. Leap home!', 2600);
    }
  } else if (ev && ev.kind === 'flask') {
    fireFx('flask', { pop: `+${ev.flaskRefill} torch` });
  } else if (ev && ev.atHome && !ev.allLit && run.phase === 'playing') {
    fireFx('home');
    const left = run.board.shrineStarts.length - run.litCount;
    showToast(`Home waits — ${left} shrine${left === 1 ? '' : 's'} still dark.`, 1800);
  } else {
    fireFx('leap');
  }
  if (run.phase === 'lost' && run.failReason === 'rival') fireFx('rival');
  updateHud();
  if (run.phase !== 'playing') onRunEnd();
  return true;
}

function updateHud() {
  const run = state.run;
  if (!run || state.demo) return;
  $('hud-board').textContent = `Board ${run.board.id} — ${run.board.name} · ${run.board.cols}×${run.board.rows}`;
  const t = Math.floor(state.runTime);
  $('hud-time').textContent = `Time ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  $('hud-score').textContent = `Score ${run.score}`;
  $('hud-leaps').textContent = `Leaps ${run.leaps} · par ${run.board.parLeaps}`;
  const torchEl = $('hud-torch');
  torchEl.textContent = `TORCH ${run.torch}`;
  torchEl.classList.toggle('low', run.torch <= 3 && run.phase === 'playing');
  // The night closes in as the torch gutters (M3).
  document.body.classList.toggle('low-torch', run.torch <= 3 && run.phase === 'playing');
  const fill = $('hud-torch-fill');
  if (fill) {
    const pct = Math.max(0, Math.min(100, (run.torch / Math.max(1, run.board.budget)) * 100));
    fill.style.width = `${pct}%`;
    fill.classList.toggle('low', run.torch <= 3 && run.phase === 'playing');
  }
  $('hud-shrines-count').textContent = `${run.litCount}/${run.board.shrineStarts.length}`;
  const pips = $('hud-shrines-pips');
  pips.innerHTML = '';
  run.board.shrineStarts.forEach((s, i) => {
    const pip = document.createElement('span');
    pip.className = 'shrine-pip' + (run.litMask & (1 << i) ? ' lit' : '');
    pips.appendChild(pip);
  });
  const left = run.board.shrineStarts.length - run.litCount;
  $('hud-hint').textContent = left > 0
    ? `${left} shrine${left === 1 ? '' : 's'} to light — then back home.`
    : 'All shrines lit — leap home!';
  // Depth-system chips (M4): live state, never locked text on live boards.
  const fChip = $('chip-flasks');
  const totalF = run.board.flaskStarts.length;
  let usedF = 0;
  for (let i = 0; i < totalF; i++) if (run.oilMask & (1 << i)) usedF++;
  if (run.board.flasksEnabled) {
    fChip.textContent = `FLASKS ${totalF - usedF}/${totalF} +${run.board.flaskRefill}`;
    fChip.classList.remove('locked');
    fChip.setAttribute('aria-label', `Oil flasks: ${totalF - usedF} of ${totalF} left, each refills ${run.board.flaskRefill} torch`);
  } else {
    fChip.textContent = '? FLASKS';
    fChip.classList.add('locked');
    fChip.setAttribute('aria-label', 'Oil flasks (sealed on this board)');
  }
  const rChip = $('chip-rivals');
  const sched = run.board.rivalSchedule;
  if (sched && sched.every > 0) {
    const into = run.leaps % sched.every;
    const until = into === 0 ? sched.every : sched.every - into;
    if (patrolNextLeap(run)) {
      rChip.textContent = 'PATROL NEXT LEAP';
      rChip.classList.add('danger');
    } else {
      rChip.textContent = `PATROL IN ${until}`;
      rChip.classList.remove('danger');
    }
    rChip.classList.remove('locked');
    rChip.setAttribute('aria-label', `Rival patrol every ${sched.every} leaps; next patrol in ${until}`);
  } else if (run.board.rivals.length) {
    rChip.textContent = 'RIVALS COLD';
    rChip.classList.add('locked');
    rChip.classList.remove('danger');
    rChip.setAttribute('aria-label', 'Rival knights stand cold on this board');
  } else {
    rChip.textContent = '? RIVALS';
    rChip.classList.add('locked');
    rChip.classList.remove('danger');
    rChip.setAttribute('aria-label', 'Rival patrols (none on this board)');
  }
}
function updateHudTimeOnly() {
  const run = state.run;
  if (!run || state.demo) return;
  const t = Math.floor(state.runTime);
  $('hud-time').textContent = `Time ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

// ------------------------------------------------------------------ input
function wireUi() {
  $('btn-play').addEventListener('click', () => { playSfx('ui'); startBoardById(nextUnclearedId()); });
  $('btn-boards').addEventListener('click', () => { playSfx('ui'); renderBoardCards(); pushScreen('boards'); });
  $('btn-boards-back').addEventListener('click', () => { playSfx('ui'); popScreen(); });
  $('btn-howto').addEventListener('click', () => { playSfx('ui'); pushScreen('howto'); });
  $('btn-howto-close').addEventListener('click', () => { playSfx('ui'); popScreen(); });
  $('btn-settings').addEventListener('click', () => { playSfx('ui'); pushScreen('settings'); });
  $('btn-settings-close').addEventListener('click', () => { playSfx('ui'); popScreen(); });
  $('btn-next').addEventListener('click', () => { playSfx('ui'); startBoardById(Math.min(BOARDS.length, state.boardId + 1)); });
  $('btn-replay').addEventListener('click', () => { playSfx('ui'); startBoardById(state.boardId); });
  $('btn-menu-complete').addEventListener('click', () => { playSfx('ui'); quitToMenu(); });
  $('btn-retry').addEventListener('click', () => { playSfx('ui'); startBoardById(state.boardId); });
  $('btn-menu-gameover').addEventListener('click', () => { playSfx('ui'); quitToMenu(); });
  $('btn-resume').addEventListener('click', () => { playSfx('ui'); resumeGame(); });
  $('btn-restart').addEventListener('click', () => { playSfx('ui'); resumeGame(); restartBoard(); });
  $('btn-quit').addEventListener('click', () => { playSfx('ui'); quitToMenu(); });
  $('btn-pause').addEventListener('click', () => { playSfx('ui'); pauseGame(); });
  const toggleMute = () => {
    settings.muted = !settings.muted;
    if (masterGain) masterGain.gain.value = settings.muted ? 0 : (settings.volume ?? 0.8);
    persistSave();
    applySettings();
  };
  $('btn-mute-menu').addEventListener('click', toggleMute);
  $('btn-mute-hud').addEventListener('click', toggleMute);
  $('btn-mute-pause').addEventListener('click', toggleMute);
  $('chip-flasks').addEventListener('click', () => {
    playSfx('ui');
    const run = state.run;
    if (run && run.board.flasksEnabled) {
      showToast(`Oil flasks: land on an amber flask to refill +${run.board.flaskRefill} torch (once each). Late boards run dark without them.`, 3200);
    } else {
      showToast('Oil flasks are sealed on this board — they refill your torch from Board 4 on.', 2600);
    }
  });
  $('chip-rivals').addEventListener('click', () => {
    playSfx('ui');
    const run = state.run;
    const sched = run && run.board.rivalSchedule;
    if (sched && sched.every > 0) {
      showToast(`Rival patrols: every ${sched.every}th leap is a patrol leap. Landing on a crimson-ringed square then ends the vigil.`, 3400);
    } else if (run && run.board.rivals.length) {
      showToast('The obsidian rivals stand cold on this board — they patrol from Board 7 on.', 2600);
    } else {
      showToast('No rivals on this board — obsidian patrol knights arrive in later boards.', 2600);
    }
  });
  document.querySelectorAll('.btn, .level-card, .chip, .icon-btn').forEach((el) => {
    el.addEventListener('mouseenter', () => { if (audioCtx) tone(700, 0.05, 'sine', 0.04); });
  });
}

function wireSettings() {
  const vol = $('volume-range');
  const shake = $('shake-range');
  vol.value = String(Math.round((settings.volume ?? 0.8) * 100));
  $('volume-value').textContent = `${vol.value}%`;
  shake.value = String(settings.shake ?? 100);
  $('shake-value').textContent = `${shake.value}%`;
  $('music-toggle').checked = settings.music !== false;
  $('sfx-toggle').checked = settings.sfx !== false;
  $('reduce-flashing').checked = settings.flash === false;
  $('text-size-select').value = settings.textSize || 'normal';
  $('high-contrast-toggle').checked = !!settings.contrast;
  vol.addEventListener('input', () => {
    settings.volume = Number(vol.value) / 100;
    $('volume-value').textContent = `${vol.value}%`;
    if (masterGain && !settings.muted) masterGain.gain.value = settings.volume;
    persistSave();
  });
  shake.addEventListener('input', () => {
    settings.shake = Number(shake.value);
    $('shake-value').textContent = `${shake.value}%`;
    persistSave();
  });
  $('music-toggle').addEventListener('change', (e) => {
    settings.music = e.target.checked;
    musicOn = settings.music;
    persistSave();
    if (musicOn) startMusic(); else stopMusic();
  });
  $('sfx-toggle').addEventListener('change', (e) => { settings.sfx = e.target.checked; persistSave(); });
  $('reduce-flashing').addEventListener('change', (e) => { settings.flash = !e.target.checked; persistSave(); applySettings(); });
  $('text-size-select').addEventListener('change', (e) => { settings.textSize = e.target.value; persistSave(); applySettings(); });
  $('high-contrast-toggle').addEventListener('change', (e) => { settings.contrast = e.target.checked; persistSave(); applySettings(); });
}
function applySettings() {
  document.body.classList.toggle('text-large', settings.textSize === 'large');
  document.body.classList.toggle('text-xlarge', settings.textSize === 'xlarge');
  document.body.classList.toggle('high-contrast', !!settings.contrast);
  document.body.classList.toggle('reduce-flashing', settings.flash === false);
  const label = settings.muted ? 'Sound: Off' : 'Sound: On';
  for (const id of ['btn-mute-menu', 'btn-mute-hud', 'btn-mute-pause']) {
    const el = $(id);
    if (el) el.textContent = label;
  }
  if (settings.flash === false) { state.flashT = 0; $('hit-flash').style.opacity = '0'; }
}

function wirePointer() {
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  renderer.domElement.addEventListener('pointerdown', (e) => {
    if (state.phase !== 'playing' || state.demo || !state.run) return;
    pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const board = state.run.board;
    // Shrine braziers are tall: a click on the bowl/pedestal must
    // leap to the shrine's own square, not the floor square the
    // ray would reach behind it (M2 playtest friction). A shrine
    // hit closer than the floor hit wins.
    const shrineGroups = shrineMeshes.map((s) => s.group);
    const shrineHits = shrineGroups.length ? raycaster.intersectObjects(shrineGroups, true) : [];
    const floors = boardGroup ? boardGroup.children.filter((c) => c.name === 'floor') : [];
    const hits = floors.length ? raycaster.intersectObjects(floors) : [];
    if (shrineHits.length && (!hits.length || shrineHits[0].distance < hits[0].distance)) {
      let obj = shrineHits[0].object;
      while (obj && !shrineGroups.includes(obj)) obj = obj.parent;
      const idx = shrineGroups.indexOf(obj);
      if (idx >= 0) {
        const s = board.shrineStarts[shrineMeshes[idx].index];
        doLeap(s.x, s.y);
        return;
      }
    }
    if (!hits.length) {
      // Click into the open night: name it, never silence (M3 carry-over).
      doLeap(-1, -1);
      return;
    }
    const cx = Math.round(hits[0].point.x + (board.cols - 1) / 2);
    const cy = Math.round(hits[0].point.z + (board.rows - 1) / 2);
    doLeap(cx, cy);
  });
}

window.addEventListener('keydown', (e) => {
  const key = e.key;
  if (state.phase === 'playing') {
    const moves = {
      ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
      w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0],
      W: [0, -1], S: [0, 1], A: [-1, 0], D: [1, 0],
    };
    if (moves[key] && state.run) {
      e.preventDefault();
      const board = state.run.board;
      state.cursor.x = clamp(state.cursor.x + moves[key][0], 0, board.cols - 1);
      state.cursor.y = clamp(state.cursor.y + moves[key][1], 0, board.rows - 1);
      return;
    }
    if (key === 'Enter' || key === ' ') {
      e.preventDefault();
      doLeap(state.cursor.x, state.cursor.y);
      return;
    }
    if (key === 'r' || key === 'R') { restartBoard(); return; }
    if (key === 'p' || key === 'P') { pauseGame(); return; }
    if (key === 'Escape') { pauseGame(); return; }
  } else if (state.phase === 'pause') {
    if (key === 'Enter' || key === 'Escape' || key === 'p' || key === 'P') { resumeGame(); return; }
  } else {
    if (key === 'Escape' && state.screenStack.length > 1) { popScreen(); return; }
  }
  if (key === 'm' || key === 'M') {
    settings.muted = !settings.muted;
    if (masterGain) masterGain.gain.value = settings.muted ? 0 : (settings.volume ?? 0.8);
    persistSave();
    applySettings();
  }
});

// ------------------------------------------------------------------ hooks
function info() {
  const run = state.run;
  const W = window.innerWidth;
  const H = window.innerHeight;
  if (!run) return { phase: state.phase, leaps: 0, layout: { W, H, portrait: H > W } };
  return {
    phase: run.phase,
    leaps: run.leaps,
    torch: run.torch,
    budget: run.board.budget,
    lit: run.litCount,
    total: run.board.shrineStarts.length,
    knight: { x: run.knight.x, y: run.knight.y },
    cursor: { ...state.cursor },
    score: run.score,
    shrines: run.board.shrineStarts.map((s, i) => ({ x: s.x, y: s.y, lit: !!(run.litMask & (1 << i)) })),
    legal: legalLeaps(run.board, run.knight.x, run.knight.y).length,
    flasksEnabled: run.board.flasksEnabled,
    flasksLeft: run.board.flaskStarts.length - flaskMeshes.filter((f) => f.group.userData.used).length,
    patrolNext: patrolNextLeap(run),
    legalSquares: legalLeaps(run.board, run.knight.x, run.knight.y)
      .map((s) => ({ x: s.x, y: s.y, attacked: rivalAttacked(run.board, s.x, s.y) })),
    dangerRings: legalRings.filter((r) => r.visible && r.userData.danger).length,
    rivalLabels: rivalMeshes.length,
    layout: { W, H, portrait: H > W },
  };
}
function cellScreen(x, y) {
  if (!state.run || !camera) return { x: 0, y: 0 };
  const { wx, wz } = cellToWorld(state.run.board, x, y);
  const v = new THREE.Vector3(wx, 0.3, wz).project(camera);
  return { x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (-v.y * 0.5 + 0.5) * window.innerHeight };
}

window.__vigil = {
  version: VERSION,
  boards: () => BOARDS.map((b) => ({
    id: b.id, name: b.name, shrines: b.shrineStarts.length,
    budget: b.budget, parLeaps: b.parLeaps,
    cols: b.cols, rows: b.rows,
  })),
  solution: (n) => {
    const board = boardById(n);
    if (!board) return null;
    const sol = solve(board);
    if (!sol) return null;
    return { leaps: sol.leaps, path: sol.path };
  },
  get state() {
    return {
      phase: state.phase, boardId: state.boardId, run: state.run,
      demo: state.demo, demoBoard: state.demoBoard,
      screenStack: [...state.screenStack],
    };
  },
  get save() { return save; },
  info,
  startBoard: (n) => startBoardById(n),
  leap: (x, y) => doLeap(x, y),
  restart: () => restartBoard(),
  cellScreen,
  autopilot: (on) => {
    state.autopilot = !!on;
    if (on && state.run) {
      const sol = solve(state.run.board);
      state.autoPath = sol ? sol.path : [];
      state.autoIndex = 0;
      state.autoTimer = 0.2;
    }
  },
  pause: () => pauseGame(),
  resume: () => resumeGame(),
  quitToMenu: () => quitToMenu(),
  feel: feelInfo,
  audio: audioInfo,
  setShake: (v) => { settings.shake = Math.round(v * 100); persistSave(); applySettings(); },
  setFlash: (on) => { settings.flash = !!on; persistSave(); applySettings(); },
  setMusic: (on) => { settings.music = !!on; musicOn = !!on; persistSave(); if (on) startMusic(); else stopMusic(); },
  setTextSize: (v) => { settings.textSize = v; persistSave(); applySettings(); },
  setContrast: (on) => { settings.contrast = !!on; persistSave(); applySettings(); },
};

// ------------------------------------------------------------------ loop
let lastNow = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  const rawDt = Math.min(0.1, (now - lastNow) / 1000);
  lastNow = now;
  fpsSamples.push(1 / Math.max(rawDt, 0.0001));
  if (fpsSamples.length > 60) fpsSamples.shift();
  if (state.hitStopUntil && now > state.hitStopUntil) {
    state.timeScale = 1;
    state.hitStopUntil = 0;
  }
  const dt = rawDt * state.timeScale;

  state.trauma = Math.max(0, state.trauma - rawDt * 1.8);
  if (state.flashT > 0) {
    state.flashT = Math.max(0, state.flashT - rawDt * 2.2);
    $('hit-flash').style.opacity = String(state.flashT);
  }
  if (state.toastUntil && now > state.toastUntil) {
    $('hud-toast').classList.add('hidden');
    state.toastUntil = 0;
  }
  const perf = $('perf-readout');
  if (perf && fpsSamples.length) {
    const avg = fpsSamples.reduce((a, b) => a + b, 0) / fpsSamples.length;
    perf.textContent = `Performance: ${Math.round(avg)} fps`;
  }

  if (state.phase === 'playing' && !state.demo) {
    state.runTime += dt;
    if (state.run) state.run.time = state.runTime;
    updateHudTimeOnly();
  }

  // Demo knight: solver loop behind the menu.
  if (state.demo && state.run) {
    state.demoTimer += dt;
    if (state.demoTimer > 0.6) {
      state.demoTimer = 0;
      if (state.demoIndex < state.demoPath.length && state.run.phase === 'playing') {
        const dest = state.demoPath[state.demoIndex++];
        simLeap(state.run, dest.x, dest.y);
        syncKnightVisual();
        syncShrineVisuals();
        syncLegalRings();
        syncFlaskVisuals();
        syncRivalVisuals();
        if (state.run.lastEvent && state.run.lastEvent.kind === 'light') {
          spawnEmbers(knightGroup.position.x, knightGroup.position.z, 10);
        }
      } else {
        const next = (state.demoBoard % BOARDS.length) + 1;
        startDemoBoard(next);
      }
    }
  }

  // Autopilot: solver route through public leaps (playtest hook).
  if (state.autopilot && state.phase === 'playing' && !state.demo && state.run) {
    state.autoTimer += dt;
    if (state.autoTimer > 0.28) {
      state.autoTimer = 0;
      if (state.autoIndex < state.autoPath.length && state.run.phase === 'playing') {
        const dest = state.autoPath[state.autoIndex++];
        doLeap(dest.x, dest.y);
      } else {
        state.autopilot = false;
      }
    }
  }

  // Knight leap arc + facing.
  if (knightGroup && state.run) {
    if (state.leapAnim) {
      const a = state.leapAnim;
      a.t += dt / a.dur;
      const t = Math.min(1, a.t);
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      knightVis.x = a.fx + (a.tx - a.fx) * ease;
      knightVis.z = a.fz + (a.tz - a.fz) * ease;
      const lift = Math.sin(t * Math.PI) * 0.85;
      knightGroup.position.set(knightVis.x, lift, knightVis.z);
      knightGroup.rotation.x = Math.sin(t * Math.PI) * 0.18;
      if (t >= 1) {
        state.leapAnim = null;
        knightGroup.rotation.x = 0;
        spawnEmbers(knightVis.x, knightVis.z, 4, 0.3, 0.5);
      }
    } else {
      let bumpX = 0, bumpZ = 0;
      if (state.bumpT > 0 && state.bumpTo) {
        state.bumpT = Math.max(0, state.bumpT - rawDt);
        const k = Math.sin((state.bumpT / 0.22) * Math.PI) * 0.16;
        const dx = state.bumpTo.wx - knightVis.x;
        const dz = state.bumpTo.wz - knightVis.z;
        const len = Math.hypot(dx, dz) || 1;
        bumpX = (dx / len) * k;
        bumpZ = (dz / len) * k;
      }
      knightGroup.position.set(knightVis.x + bumpX, 0, knightVis.z + bumpZ);
    }
    let da = knightVis.tangle - knightVis.angle;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    knightVis.angle += da * Math.min(1, dt * 8);
    knightGroup.rotation.y = knightVis.angle;
    // Lantern sway.
    if (knightParts && knightParts.lanternGroup) {
      const sway = state.leapAnim ? Math.sin(now * 0.012) * 0.3 : Math.sin(now * 0.002) * 0.08;
      knightParts.lanternGroup.rotation.z = sway;
      knightParts.lanternGroup.rotation.x = sway * 0.6;
    }
    // Rings follow their squares.
    if (knightRing) {
      const { wx, wz } = cellToWorld(state.run.board, state.run.knight.x, state.run.knight.y);
      knightRing.position.x = wx;
      knightRing.position.z = wz;
      const pulse = 1 + Math.sin(now * 0.004) * 0.06;
      knightRing.scale.setScalar(pulse);
    }
    if (cursorRing && !state.demo) {
      const { wx, wz } = cellToWorld(state.run.board, state.cursor.x, state.cursor.y);
      cursorRing.position.x = wx;
      cursorRing.position.z = wz;
      cursorRing.visible = state.phase === 'playing';
    } else if (cursorRing) {
      cursorRing.visible = false;
    }
  }

  // Shrine flames flicker; glint ring expands.
  for (const sm of shrineMeshes) {
    if (sm.flame.visible) {
      const f = 1 + Math.sin(now * 0.02 + sm.index * 2.1) * 0.14 + Math.sin(now * 0.047 + sm.index) * 0.08;
      sm.flame.scale.set(f, 1 + (f - 1) * 1.6, f);
      sm.flameLight.intensity = 7 * f;
    }
  }
  if (state.glintT > 0 && glintRing && state.glintPos) {
    state.glintT = Math.max(0, state.glintT - rawDt);
    const k = 1 - state.glintT / 0.45;
    glintRing.position.x = state.glintPos.wx;
    glintRing.position.z = state.glintPos.wz;
    glintRing.scale.setScalar(1 + k * 2.2);
    glintRing.material.opacity = (1 - k) * 0.8;
  } else if (glintRing) {
    glintRing.material.opacity = 0;
  }
  if (state.homeFlare > 0) {
    state.homeFlare = Math.max(0, state.homeFlare - rawDt * 0.8);
    syncShrineVisuals();
  }

  // Landing ring pulse (M3): expands and fades where the knight landed.
  if (state.landT > 0 && landRing && state.landPos) {
    state.landT = Math.max(0, state.landT - rawDt);
    const k = 1 - state.landT / 0.32;
    landRing.position.x = state.landPos.wx;
    landRing.position.z = state.landPos.wz;
    landRing.scale.setScalar(0.6 + k * 1.5);
    landRing.material.opacity = (1 - k) * 0.7;
  } else if (landRing) {
    landRing.material.opacity = 0;
  }

  // Home banner cloth wave (M3): a lazy ripple that quickens when
  // every shrine is lit — a banner state you can read in motion.
  if (homeBanner && state.run) {
    const all = state.run.litCount === state.run.board.shrineStarts.length;
    state.bannerPhase += rawDt * (all ? 2.6 : 1.1);
    homeBanner.banner.rotation.y = Math.sin(state.bannerPhase) * (all ? 0.34 : 0.16);
    homeBanner.banner.rotation.x = Math.sin(state.bannerPhase * 0.7 + 1.2) * 0.08;
  }

  // Lantern gutter (M3): the flame IS the torch gauge in the world.
  // It shrinks as torch drains, sputters at 3 or less, and dies
  // with the vigil on a torch-out fail.
  if (knightParts && knightParts.lanternFlame && state.run) {
    const frac = Math.max(0, state.run.torch / Math.max(1, state.run.board.budget));
    const dead = state.run.phase === 'lost' && state.run.failReason === 'torch';
    const low = !state.demo && state.run.torch <= 3 && state.run.phase === 'playing';
    const flicker = dead ? 0 : 1 + Math.sin(now * 0.03) * (low ? 0.35 : 0.1) + Math.sin(now * 0.11) * (low ? 0.25 : 0.05);
    const base = dead ? 0 : 0.45 + frac * 0.75;
    knightParts.lanternFlame.visible = !dead;
    knightParts.lanternFlame.scale.setScalar(Math.max(0.05, base * flicker));
    knightParts.lanternFlame.material.emissiveIntensity = dead ? 0 : (1.2 + frac * 1.6) * flicker;
    if (knightParts.lanternLight) {
      knightParts.lanternLight.intensity = dead ? 0 : (2 + frac * 4.5) * flicker;
    }
    state.lanternState = { frac, low, dead, flicker };
  }

  // Low-torch heartbeat.
  if (state.run && !state.demo && state.run.phase === 'playing' && state.run.torch <= 3) {
    state.lowTorchTick += dt;
    if (state.lowTorchTick > 1.1) {
      state.lowTorchTick = 0;
      playSfx('lowtorch');
    }
  }

  // Mist drift + embers.
  if (mistPoints) {
    mistPoints.rotation.y += dt * 0.008;
    mistPoints.position.x = Math.sin(now * 0.0001) * 0.8;
  }
  if (emberPool) {
    const pos = emberPool.points.geometry.attributes.position;
    emberPool.parts.forEach((p, i) => {
      if (p.life > 0) {
        p.life -= dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        p.vy += dt * 0.3;
        if (p.life <= 0) p.y = -99;
      }
      pos.setXYZ(i, p.x, p.y, p.z);
    });
    pos.needsUpdate = true;
  }

  // Camera + trauma shake (visual only).
  if (camera) {
    const shake = state.trauma * state.trauma;
    const sx = (Math.random() - 0.5) * shake * 0.5;
    const sy = (Math.random() - 0.5) * shake * 0.4;
    camera.position.set(camBase.x + sx, camBase.y + sy, camBase.z);
    camera.lookAt(camTarget);
  }

  if (renderer && scene && camera) renderer.render(scene, camera);
}

// ------------------------------------------------------------------ boot
initThree();
wireUi();
wireSettings();
applySettings();
if (webglOk && renderer) wirePointer();
renderBoardCards();
updateMenuLines();
if (urlBoard >= 1 && urlBoard <= BOARDS.length) {
  startBoardById(urlBoard);
} else {
  startDemo();
}
requestAnimationFrame(loop);
