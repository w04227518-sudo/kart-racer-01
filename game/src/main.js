// Neon Harbor Grand Prix — a hand-written kart racer.
// Top-down spline tracks, drift-boost physics, item boxes, five AI rivals,
// two circuits and selectable weather. Canvas 2D, WebAudio, no assets.

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const W = 1280, H = 720;
canvas.width = W; canvas.height = H;

const params = new URLSearchParams(location.search);
const SHOT = params.get('shot') || '';
let seed = (parseInt(params.get('seed') || '7', 10) || 7) >>> 0;
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;
function angDiff(a, b) { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; }
function fmtTime(s) {
  if (!isFinite(s)) return '--:--.--';
  const m = Math.floor(s / 60), sec = s - m * 60;
  return m + ':' + (sec < 10 ? '0' : '') + sec.toFixed(2);
}

// ---------------------------------------------------------------- tracks
const TRACKS = [
  {
    id: 'harbor', name: 'Neon Harbor Loop', sub: 'Floodlit docks · wide sweepers',
    width: 190, sky: '#0d2b45', ground: '#14606b', ground2: '#0f4c57',
    road: '#3c4457', roadEdge: '#e8f4ff', kerbA: '#ff4d6d', kerbB: '#f5f7fa',
    deco: 'harbor',
    pts: [[0,-980],[620,-900],[980,-520],[900,-60],[1180,330],[820,700],[300,560],[-60,860],[-620,760],[-980,380],[-760,-40],[-1080,-460],[-640,-820]],
  },
  {
    id: 'canyon', name: 'Sunset Canyon GP', sub: 'Red rock hairpins · tight and technical',
    width: 168, sky: '#3a1c33', ground: '#a8542f', ground2: '#8f4426',
    road: '#4a3a3f', roadEdge: '#ffe3c2', kerbA: '#ffb703', kerbB: '#402a2e',
    deco: 'canyon',
    pts: [[0,-900],[520,-980],[900,-640],[640,-260],[980,60],[760,520],[240,420],[-40,820],[-560,640],[-900,860],[-1080,300],[-700,-60],[-980,-520],[-480,-760]],
  },
];

function buildSpline(track) {
  const pts = track.pts, n = pts.length, samples = [];
  const per = 60;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    for (let j = 0; j < per; j++) {
      const t = j / per, t2 = t * t, t3 = t2 * t;
      const x = 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
      const y = 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      samples.push({ x, y });
    }
  }
  let length = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = samples[i], b = samples[(i + 1) % samples.length];
    a.tx = b.x - a.x; a.ty = b.y - a.y;
    const m = Math.hypot(a.tx, a.ty) || 1; a.tx /= m; a.ty /= m;
    a.nx = -a.ty; a.ny = a.tx;
    a.dist = length; length += m; a.seg = m;
  }
  return { samples, length };
}

// ---------------------------------------------------------------- racers
const RACER_DEFS = [
  { name: 'YOU', color: '#ffd60a', dark: '#b8860b', ai: false },
  { name: 'MIRA', color: '#ff4d6d', dark: '#a4133c', ai: true, skill: 0.985 },
  { name: 'KOBALT', color: '#4361ee', dark: '#2b2d8f', ai: true, skill: 0.972 },
  { name: 'PIP', color: '#2ec4b6', dark: '#14746a', ai: true, skill: 0.958 },
  { name: 'VESK', color: '#9d4edd', dark: '#5a189a', ai: true, skill: 0.945 },
  { name: 'OTTO', color: '#fb8500', dark: '#9a5200', ai: true, skill: 0.928 },
];
const ITEMS = ['boost', 'banana', 'shield', 'triple'];

let track = TRACKS[0], spline = buildSpline(track);
let weather = 'sun'; // 'sun' | 'rain'
let state = 'menu'; // menu | countdown | race | pause | finish
let karts = [], boxes = [], bananas = [], particles = [], marks = [], floaters = [];
let raceTime = 0, countdownT = 0, cam = { x: 0, y: 0, zoom: 1, shake: 0 };
let finishOrder = [], message = '', messageT = 0, bestLap = Infinity;
const LAPS = 3;

function makeKart(def, gridSlot) {
  const s = spline.samples;
  const back = 90 + Math.floor(gridSlot / 2) * 95;
  const idx = ((s.length - Math.round(back / (spline.length / s.length))) % s.length + s.length) % s.length;
  const p = s[idx], side = (gridSlot % 2 === 0 ? -1 : 1) * track.width * 0.24;
  return {
    def, x: p.x + p.nx * side, y: p.y + p.ny * side,
    vx: 0, vy: 0, angle: Math.atan2(p.ty, p.tx),
    idx, progress: -back, lap: 1, lapStart: 0, lastLap: Infinity,
    drifting: false, driftDir: 0, driftCharge: 0, boostT: 0, shieldT: 0,
    spinT: 0, item: null, itemCount: 0, finished: false, finishTime: 0,
    aiOffset: (rnd() - 0.5) * track.width * 0.55, aiPhase: rnd() * TAU,
    aiItemT: 4 + rnd() * 6, steerVis: 0, wheel: 0, offroad: false, rank: gridSlot + 1,
  };
}

function setupRace() {
  spline = buildSpline(track);
  seed = (parseInt(params.get('seed') || '7', 10) || 7) >>> 0;
  karts = RACER_DEFS.map((d, i) => makeKart(d, i));
  boxes = [];
  const s = spline.samples;
  for (let k = 0; k < 7; k++) {
    const idx = Math.floor(s.length * (k + 0.5) / 7);
    for (const side of [-0.28, 0, 0.28]) {
      const p = s[idx];
      boxes.push({ x: p.x + p.nx * track.width * side, y: p.y + p.ny * track.width * side, idx, active: true, respawn: 0, spin: rnd() * TAU });
    }
  }
  bananas = []; particles = []; marks = []; floaters = []; finishOrder = [];
  raceTime = 0; bestLap = Infinity; message = ''; messageT = 0;
  const me = karts[0];
  cam.x = me.x; cam.y = me.y; cam.zoom = 1; cam.shake = 0;
  updateRanks();
}

// ---------------------------------------------------------------- input
const keys = {};
const touch = { left: false, right: false, gas: false, brake: false, drift: false, item: false };
addEventListener('keydown', (e) => {
  if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code)) e.preventDefault();
  keys[e.code] = true;
  audioStart();
  if (e.code === 'KeyM') muted = !muted;
  if (state === 'menu') {
    if (e.code === 'Digit1') selectTrack(0);
    if (e.code === 'Digit2') selectTrack(1);
    if (e.code === 'KeyR') weather = weather === 'sun' ? 'rain' : 'sun';
    if (e.code === 'Enter' || e.code === 'Space') startCountdown();
  } else if (state === 'race' || state === 'countdown') {
    if (e.code === 'KeyP' || e.code === 'Escape') { state = 'pause'; }
  } else if (state === 'pause') {
    if (e.code === 'KeyP' || e.code === 'Escape' || e.code === 'Enter') state = 'race';
    if (e.code === 'KeyQ') { state = 'menu'; setupRace(); }
  } else if (state === 'finish') {
    if (e.code === 'Enter' || e.code === 'Space') { state = 'menu'; setupRace(); }
  }
});
addEventListener('keyup', (e) => { keys[e.code] = false; });

const menuButtons = [];
canvas.addEventListener('pointerdown', (e) => {
  audioStart();
  const r = canvas.getBoundingClientRect();
  const mx = (e.clientX - r.left) * W / r.width, my = (e.clientY - r.top) * H / r.height;
  if (state === 'menu') {
    for (const b of menuButtons) {
      if (mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h) { b.fn(); return; }
    }
  }
  if (state === 'finish') { state = 'menu'; setupRace(); return; }
  setTouch(mx, my, true);
});
canvas.addEventListener('pointermove', (e) => {
  if (!e.buttons) return;
  const r = canvas.getBoundingClientRect();
  setTouch((e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height, true);
});
addEventListener('pointerup', () => { for (const k in touch) touch[k] = false; });
function setTouch(mx, my, on) {
  if (state !== 'race') return;
  touch.left = on && mx < 150 && my > H - 190;
  touch.right = on && mx >= 150 && mx < 300 && my > H - 190;
  touch.gas = on && mx > W - 170 && my > H - 190;
  touch.drift = on && mx > W - 330 && mx <= W - 170 && my > H - 190;
  touch.item = on && mx > W - 170 && my <= H - 190 && my > H - 320;
}

function selectTrack(i) { track = TRACKS[i]; setupRace(); }
function startCountdown() { setupRace(); state = 'countdown'; countdownT = 3.6; beep(440, 0.12); }

// ---------------------------------------------------------------- audio
let AC = null, engineOsc = null, engineGain = null, muted = false;
function audioStart() {
  if (AC || SHOT) return;
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    engineOsc = AC.createOscillator(); engineOsc.type = 'sawtooth';
    const filt = AC.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 700;
    engineGain = AC.createGain(); engineGain.gain.value = 0;
    engineOsc.connect(filt); filt.connect(engineGain); engineGain.connect(AC.destination);
    engineOsc.start();
  } catch (err) { AC = null; }
}
function beep(freq, dur, type = 'square', vol = 0.08) {
  if (!AC || muted) return;
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(vol, AC.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, AC.currentTime + dur);
  o.connect(g); g.connect(AC.destination); o.start(); o.stop(AC.currentTime + dur);
}
function jingle(notes) { notes.forEach((n, i) => setTimeout(() => beep(n, 0.22, 'triangle', 0.1), i * 130)); }

// ---------------------------------------------------------------- physics
function nearestIdx(kart) {
  const s = spline.samples, n = s.length;
  let best = kart.idx, bestD = Infinity;
  for (let o = -40; o <= 40; o++) {
    const i = ((kart.idx + o) % n + n) % n;
    const dx = kart.x - s[i].x, dy = kart.y - s[i].y, d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = i; }
  }
  // progress unwrap
  let delta = s[best].dist - s[kart.idx].dist;
  if (delta > spline.length / 2) delta -= spline.length;
  if (delta < -spline.length / 2) delta += spline.length;
  kart.progress += delta;
  kart.idx = best;
  return Math.sqrt(bestD);
}

function giveItem(kart) {
  const roll = rnd();
  const behind = kart.rank >= 4;
  kart.item = roll < (behind ? 0.34 : 0.22) ? 'boost'
    : roll < (behind ? 0.55 : 0.5) ? 'banana'
    : roll < (behind ? 0.75 : 0.78) ? 'shield' : 'triple';
  kart.itemCount = kart.item === 'triple' ? 3 : 1;
  if (!kart.def.ai) { beep(880, 0.12, 'triangle', 0.1); floater(kart, itemName(kart.item) + '!'); }
}
function itemName(it) { return { boost: 'BOOST', banana: 'BANANA', shield: 'SHIELD', triple: 'TRIPLE BOOST' }[it] || ''; }

function useItem(kart) {
  if (!kart.item || kart.spinT > 0) return;
  if (kart.item === 'boost' || kart.item === 'triple') {
    kart.boostT = Math.max(kart.boostT, 1.5);
    spawnFlames(kart, 16);
    if (!kart.def.ai) beep(220, 0.35, 'sawtooth', 0.07);
  } else if (kart.item === 'banana') {
    bananas.push({ x: kart.x - Math.cos(kart.angle) * 42, y: kart.y - Math.sin(kart.angle) * 42, owner: kart, age: 0 });
    if (!kart.def.ai) beep(520, 0.15, 'triangle', 0.08);
  } else if (kart.item === 'shield') {
    kart.shieldT = 9;
    if (!kart.def.ai) beep(660, 0.25, 'sine', 0.1);
  }
  kart.itemCount--;
  if (kart.itemCount <= 0) kart.item = null;
}

function floater(kart, text) { floaters.push({ x: kart.x, y: kart.y - 46, text, t: 1.4 }); }
function spawnFlames(kart, n) {
  for (let i = 0; i < n; i++) particles.push({
    x: kart.x - Math.cos(kart.angle) * 26, y: kart.y - Math.sin(kart.angle) * 26,
    vx: -Math.cos(kart.angle) * (120 + rnd() * 160) + (rnd() - 0.5) * 70,
    vy: -Math.sin(kart.angle) * (120 + rnd() * 160) + (rnd() - 0.5) * 70,
    t: 0.35 + rnd() * 0.3, max: 0.65, r: 5 + rnd() * 8,
    color: rnd() < 0.5 ? '#ff9f1c' : '#ffd60a',
  });
}
function spawnSparks(kart, tier) {
  const colors = ['#b8f1ff', '#ffd60a', '#ff70a6'];
  for (let i = 0; i < 3; i++) particles.push({
    x: kart.x - Math.cos(kart.angle) * 18 + (rnd() - 0.5) * 24,
    y: kart.y - Math.sin(kart.angle) * 18 + (rnd() - 0.5) * 24,
    vx: (rnd() - 0.5) * 220, vy: (rnd() - 0.5) * 220,
    t: 0.3, max: 0.3, r: 2.5 + tier, color: colors[tier],
  });
}

function driveKart(kart, ctrl, dt) {
  const fx = Math.cos(kart.angle), fy = Math.sin(kart.angle);
  let fSpeed = kart.vx * fx + kart.vy * fy;
  const gripBase = weather === 'rain' ? 5.2 : 7.5;

  if (kart.spinT > 0) {
    kart.spinT -= dt;
    kart.angle += 11 * dt;
    kart.vx *= Math.exp(-2.4 * dt); kart.vy *= Math.exp(-2.4 * dt);
    kart.drifting = false; kart.driftCharge = 0;
  } else {
    // steering: authority grows with speed, drift sharpens the turn
    const speedFactor = clamp(Math.abs(fSpeed) / 260, 0, 1);
    let steer = ctrl.steer;
    if (kart.drifting) steer = kart.driftDir * (0.55 + 0.45 * Math.max(0, ctrl.steer * kart.driftDir));
    const turnRate = (kart.drifting ? 2.35 : 1.72) * (0.35 + 0.65 * speedFactor);
    kart.angle += steer * turnRate * dt * (fSpeed < -10 ? -1 : 1);
    kart.steerVis = lerp(kart.steerVis, ctrl.steer, 1 - Math.exp(-10 * dt));

    const boosting = kart.boostT > 0;
    if (boosting) kart.boostT -= dt;
    const topSpeed = (boosting ? 640 : 452) * (kart.def.ai ? kart.def.skill : 1);
    if (ctrl.gas) {
      const headroom = clamp(1 - Math.max(0, fSpeed) / (topSpeed * 1.12), 0.12, 1);
      const accel = (boosting ? 560 : 400) * headroom;
      kart.vx += fx * accel * dt; kart.vy += fy * accel * dt;
    }
    if (ctrl.brake) {
      if (fSpeed > 30) { kart.vx -= fx * 520 * dt; kart.vy -= fy * 520 * dt; }
      else { kart.vx -= fx * 200 * dt; kart.vy -= fy * 200 * dt; }
    }
    // drift state
    const wantDrift = ctrl.drift && Math.abs(ctrl.steer) > 0.25 && fSpeed > 230;
    if (wantDrift && !kart.drifting) { kart.drifting = true; kart.driftDir = Math.sign(ctrl.steer); kart.driftCharge = 0; }
    if (kart.drifting) {
      if (!ctrl.drift || fSpeed < 150) {
        // release: charged drift pays out as a mini-turbo
        if (kart.driftCharge > 1.5) { kart.boostT = Math.max(kart.boostT, 1.15); spawnFlames(kart, 22); if (!kart.def.ai) beep(300, 0.3, 'sawtooth', 0.07); }
        else if (kart.driftCharge > 0.75) { kart.boostT = Math.max(kart.boostT, 0.65); spawnFlames(kart, 12); }
        kart.drifting = false; kart.driftCharge = 0;
      } else {
        kart.driftCharge += dt * (weather === 'rain' ? 1.25 : 1);
        const tier = kart.driftCharge > 1.5 ? 2 : kart.driftCharge > 0.75 ? 1 : 0;
        spawnSparks(kart, tier);
        marks.push({ x: kart.x, y: kart.y, a: kart.angle, t: 2.6 });
        if (marks.length > 900) marks.splice(0, marks.length - 900);
      }
    }
    // grip: kill lateral velocity, less while drifting (that slide is the skill)
    const nfx = Math.cos(kart.angle), nfy = Math.sin(kart.angle);
    fSpeed = kart.vx * nfx + kart.vy * nfy;
    let latX = kart.vx - nfx * fSpeed, latY = kart.vy - nfy * fSpeed;
    const grip = kart.drifting ? gripBase * 0.32 : gripBase;
    const keep = Math.exp(-grip * dt);
    latX *= keep; latY *= keep;
    kart.vx = nfx * fSpeed + latX; kart.vy = nfy * fSpeed + latY;
    // drag + top speed soft cap
    const drag = kart.offroad && !boosting ? 1.15 : 0.28;
    kart.vx *= Math.exp(-drag * dt); kart.vy *= Math.exp(-drag * dt);
    fSpeed = kart.vx * nfx + kart.vy * nfy;
    if (fSpeed > topSpeed) {
      const excess = (fSpeed - topSpeed) * Math.min(1, 11 * dt);
      kart.vx -= nfx * excess; kart.vy -= nfy * excess;
    }
    if (fSpeed < -150) { kart.vx -= nfx * (fSpeed + 150) * 0.5; kart.vy -= nfy * (fSpeed + 150) * 0.5; }
    if (boosting && rnd() < 0.75) spawnFlames(kart, 2);
  }

  kart.x += kart.vx * dt; kart.y += kart.vy * dt;
  kart.wheel += fSpeed * dt * 0.06;
  if (kart.shieldT > 0) kart.shieldT -= dt;

  const distC = nearestIdx(kart);
  kart.offroad = distC > track.width / 2;
  // soft outer wall so nobody gets lost in the scenery
  if (distC > track.width / 2 + 130) {
    const p = spline.samples[kart.idx];
    const dx = kart.x - p.x, dy = kart.y - p.y, m = Math.hypot(dx, dy) || 1;
    const limit = track.width / 2 + 130;
    kart.x = p.x + dx / m * limit; kart.y = p.y + dy / m * limit;
    kart.vx *= 0.55; kart.vy *= 0.55;
    if (!kart.def.ai) cam.shake = Math.max(cam.shake, 5);
  }
  // lap counting by total progress
  const lapNow = Math.floor(kart.progress / spline.length) + 1;
  if (lapNow > kart.lap && !kart.finished) {
    kart.lastLap = raceTime - kart.lapStart;
    kart.lapStart = raceTime;
    if (!kart.def.ai) {
      bestLap = Math.min(bestLap, kart.lastLap);
      if (lapNow <= LAPS) { message = lapNow === LAPS ? 'FINAL LAP!' : 'LAP ' + lapNow; messageT = 2.2; beep(740, 0.18, 'triangle', 0.1); }
    }
    kart.lap = lapNow;
    if (lapNow > LAPS) {
      kart.finished = true; kart.finishTime = raceTime;
      finishOrder.push(kart);
      if (!kart.def.ai) {
        state = 'finish';
        jingle(kart.rank === 1 ? [523, 659, 784, 1046] : [392, 523, 659]);
        statusEl.textContent = 'Finished in position ' + kart.rank;
      }
    }
  }
}

function aiControl(kart, dt) {
  const s = spline.samples, n = s.length;
  const speed = Math.hypot(kart.vx, kart.vy);
  const look = Math.round((150 + speed * 0.55) / (spline.length / n));
  const ti = (kart.idx + look) % n;
  const wobble = Math.sin(raceTime * 0.45 + kart.aiPhase) * track.width * 0.16;
  let tx = s[ti].x + s[ti].nx * (kart.aiOffset + wobble);
  let ty = s[ti].y + s[ti].ny * (kart.aiOffset + wobble);
  // shy away from bananas just ahead
  for (const b of bananas) {
    const dx = b.x - kart.x, dy = b.y - kart.y;
    if (dx * dx + dy * dy < 130 * 130) { tx -= dx * 0.8; ty -= dy * 0.8; }
  }
  const want = Math.atan2(ty - kart.y, tx - kart.x);
  const diff = angDiff(want, kart.angle);
  const steer = clamp(diff * 2.1, -1, 1);
  const sharp = Math.abs(diff) > 0.62 && speed > 330;
  // mild rubber-banding keeps the pack honest but beatable
  const me = karts[0];
  const gap = kart.progress - me.progress;
  const pace = clamp(1 - gap / 9000, 0.94, 1.045);
  kart.def.skill = clamp(kart.def.skill, 0.9, 1.0);
  const ctrl = {
    steer,
    gas: !(sharp && speed > 390 * pace),
    brake: sharp && speed > 430,
    drift: Math.abs(diff) > 0.34 && speed > 300 && Math.abs(steer) > 0.5,
  };
  kart.aiItemT -= dt;
  if (kart.item && kart.aiItemT <= 0 && kart.spinT <= 0) {
    if (kart.item === 'banana' || Math.abs(diff) < 0.3) useItem(kart);
    kart.aiItemT = 3.5 + rnd() * 5;
  }
  return ctrl;
}

function playerControl() {
  const left = keys.ArrowLeft || keys.KeyA || touch.left;
  const right = keys.ArrowRight || keys.KeyD || touch.right;
  return {
    steer: (right ? 1 : 0) - (left ? 1 : 0),
    gas: !!(keys.ArrowUp || keys.KeyW || touch.gas),
    brake: !!(keys.ArrowDown || keys.KeyS || touch.brake),
    drift: !!(keys.ShiftLeft || keys.ShiftRight || keys.Space || touch.drift),
  };
}
let itemKeyWas = false;

function updateRanks() {
  const sorted = [...karts].sort((a, b) =>
    (b.finished - a.finished) || (a.finished ? a.finishTime - b.finishTime : b.progress - a.progress));
  sorted.forEach((k, i) => k.rank = i + 1);
  return sorted;
}

function update(dt) {
  if (state === 'countdown') {
    const before = Math.ceil(countdownT);
    countdownT -= dt;
    const after = Math.ceil(countdownT);
    if (after !== before && after >= 1) beep(440, 0.12);
    if (countdownT <= 0) { state = 'race'; message = 'GO!'; messageT = 1.1; beep(880, 0.4, 'square', 0.1); }
    updateCamera(dt);
    return;
  }
  if (state !== 'race' && state !== 'finish') { updateCamera(dt); return; }
  if (state === 'race') raceTime += dt;

  for (const kart of karts) {
    if (kart.finished && kart.def.ai) continue;
    const ctrl = kart.def.ai ? aiControl(kart, dt) : playerControl();
    driveKart(kart, ctrl, dt);
  }
  const itemKey = !!(keys.KeyE || keys.KeyF || keys.Enter || touch.item);
  if (itemKey && !itemKeyWas && state === 'race') useItem(karts[0]);
  itemKeyWas = itemKey;

  // kart-to-kart bumps
  for (let i = 0; i < karts.length; i++) for (let j = i + 1; j < karts.length; j++) {
    const a = karts[i], b = karts[j];
    const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
    if (d2 < 46 * 46 && d2 > 0.01) {
      const d = Math.sqrt(d2), push = (46 - d) / 2, nx = dx / d, ny = dy / d;
      a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
      const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (rel < 0) {
        a.vx += nx * rel * 0.55; a.vy += ny * rel * 0.55;
        b.vx -= nx * rel * 0.55; b.vy -= ny * rel * 0.55;
        if (!a.def.ai || !b.def.ai) { cam.shake = Math.max(cam.shake, 3); beep(140, 0.1, 'square', 0.05); }
      }
    }
  }
  // item boxes
  for (const box of boxes) {
    box.spin += dt * 2.4;
    if (!box.active) { box.respawn -= dt; if (box.respawn <= 0) box.active = true; continue; }
    for (const kart of karts) {
      if (kart.item || kart.spinT > 0) continue;
      const dx = kart.x - box.x, dy = kart.y - box.y;
      if (dx * dx + dy * dy < 44 * 44) { box.active = false; box.respawn = 6; giveItem(kart); break; }
    }
  }
  // bananas
  for (let i = bananas.length - 1; i >= 0; i--) {
    const b = bananas[i]; b.age += dt;
    if (b.age > 45) { bananas.splice(i, 1); continue; }
    for (const kart of karts) {
      if (kart === b.owner && b.age < 1.2) continue;
      const dx = kart.x - b.x, dy = kart.y - b.y;
      if (dx * dx + dy * dy < 34 * 34) {
        bananas.splice(i, 1);
        if (kart.shieldT > 0) { kart.shieldT = 0; floater(kart, 'SHIELD SAVED!'); }
        else {
          kart.spinT = 1.25; kart.boostT = 0;
          if (!kart.def.ai) { cam.shake = 8; beep(180, 0.4, 'sawtooth', 0.09); message = 'BANANA!'; messageT = 1.2; }
          floater(kart, 'SPUN OUT!');
        }
        break;
      }
    }
  }
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i]; p.t -= dt; p.x += p.vx * dt; p.y += p.vy * dt;
    p.vx *= Math.exp(-2 * dt); p.vy *= Math.exp(-2 * dt);
    if (p.t <= 0) particles.splice(i, 1);
  }
  for (const m of marks) m.t -= dt;
  marks = marks.filter(m => m.t > 0);
  for (const f of floaters) { f.t -= dt; f.y -= 34 * dt; }
  floaters = floaters.filter(f => f.t > 0);
  if (messageT > 0) messageT -= dt;
  updateRanks();
  updateCamera(dt);
  if (engineGain && !muted) {
    const me = karts[0], sp = Math.hypot(me.vx, me.vy);
    engineOsc.frequency.value = 55 + sp * 0.32 + (me.boostT > 0 ? 40 : 0);
    engineGain.gain.value = state === 'race' ? 0.028 : 0.012;
  } else if (engineGain) engineGain.gain.value = 0;
}

function updateCamera(dt) {
  const me = karts[0];
  if (!me) return;
  const lookX = me.x + me.vx * 0.32;
  const lookY = me.y + me.vy * 0.32 + (state === 'menu' ? 330 : 0);
  const k = 1 - Math.exp(-4.2 * dt);
  cam.x = lerp(cam.x, lookX, k); cam.y = lerp(cam.y, lookY, k);
  const sp = Math.hypot(me.vx, me.vy);
  cam.zoom = lerp(cam.zoom, state === 'menu' ? 0.62 : clamp(1.06 - sp / 2600, 0.82, 1.06), 1 - Math.exp(-2 * dt));
  cam.shake = Math.max(0, cam.shake - 26 * dt);
}

// ---------------------------------------------------------------- render
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function text(str, x, y, size, color, align = 'center', weight = 800) {
  ctx.font = weight + ' ' + size + 'px "Trebuchet MS", Verdana, sans-serif';
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(5,8,20,0.22)'; ctx.fillText(str, x + 1.5, y + 2);
  ctx.fillStyle = color; ctx.fillText(str, x, y);
}

let decoCache = null;
function decorations() {
  const key = track.id;
  if (decoCache && decoCache.key === key) return decoCache.items;
  let s = 1234567;
  const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const items = [];
  const samples = spline.samples;
  for (let i = 0; i < 260; i++) {
    const x = (r() - 0.5) * 3400, y = (r() - 0.5) * 3000;
    let near = Infinity;
    for (let j = 0; j < samples.length; j += 12) {
      const dx = x - samples[j].x, dy = y - samples[j].y, d = dx * dx + dy * dy;
      if (d < near) near = d;
    }
    if (near < (track.width / 2 + 70) ** 2) continue;
    items.push({ x, y, kind: r(), size: 14 + r() * 42, rot: r() * TAU });
  }
  decoCache = { key, items };
  return items;
}

function drawWorld() {
  const grad = ctx.createRadialGradient(W / 2, H / 2, 120, W / 2, H / 2, 900);
  grad.addColorStop(0, track.ground); grad.addColorStop(1, track.sky);
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);

  ctx.save();
  const shX = cam.shake ? (rnd() - 0.5) * cam.shake : 0;
  const shY = cam.shake ? (rnd() - 0.5) * cam.shake : 0;
  ctx.translate(W / 2 + shX, H / 2 + shY);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x, -cam.y);

  // ground texture patches
  ctx.fillStyle = track.ground2;
  for (const d of decorations()) {
    if (d.kind < 0.45) { ctx.beginPath(); ctx.ellipse(d.x, d.y, d.size * 1.7, d.size, d.rot, 0, TAU); ctx.fill(); }
  }
  drawRoad();
  // scenery above road edges
  for (const d of decorations()) {
    if (d.kind < 0.45) continue;
    if (track.deco === 'harbor') {
      // dock crates, buoys and neon lamps
      if (d.kind < 0.72) {
        ctx.save(); ctx.translate(d.x, d.y); ctx.rotate(d.rot);
        ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(-d.size / 2 + 5, -d.size / 2 + 7, d.size, d.size);
        ctx.fillStyle = ['#8a5a33', '#6d4525', '#a06a3b'][Math.floor(d.kind * 30) % 3];
        ctx.fillRect(-d.size / 2, -d.size / 2, d.size, d.size);
        ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 3;
        ctx.strokeRect(-d.size / 2, -d.size / 2, d.size, d.size);
        ctx.beginPath(); ctx.moveTo(-d.size / 2, -d.size / 2); ctx.lineTo(d.size / 2, d.size / 2); ctx.stroke();
        ctx.restore();
      } else {
        const glow = ctx.createRadialGradient(d.x, d.y, 2, d.x, d.y, 52);
        glow.addColorStop(0, 'rgba(120,240,255,0.75)'); glow.addColorStop(1, 'rgba(120,240,255,0)');
        ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(d.x, d.y, 52, 0, TAU); ctx.fill();
        ctx.fillStyle = '#dffcff'; ctx.beginPath(); ctx.arc(d.x, d.y, 5, 0, TAU); ctx.fill();
      }
    } else {
      // canyon rocks and cacti
      if (d.kind < 0.78) {
        ctx.save(); ctx.translate(d.x, d.y); ctx.rotate(d.rot);
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        ctx.beginPath(); ctx.ellipse(6, 9, d.size, d.size * 0.62, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = ['#c46a3d', '#b05730', '#d17c4a'][Math.floor(d.kind * 30) % 3];
        ctx.beginPath();
        ctx.moveTo(-d.size, d.size * 0.5); ctx.lineTo(-d.size * 0.4, -d.size * 0.7);
        ctx.lineTo(d.size * 0.5, -d.size * 0.45); ctx.lineTo(d.size, d.size * 0.5); ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(255,220,180,0.35)';
        ctx.beginPath(); ctx.moveTo(-d.size * 0.4, -d.size * 0.7); ctx.lineTo(d.size * 0.5, -d.size * 0.45);
        ctx.lineTo(d.size * 0.1, d.size * 0.1); ctx.closePath(); ctx.fill();
        ctx.restore();
      } else {
        ctx.strokeStyle = '#2d6a4f'; ctx.lineWidth = 9; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(d.x, d.y + 16); ctx.lineTo(d.x, d.y - 26);
        ctx.moveTo(d.x, d.y - 6); ctx.lineTo(d.x - 16, d.y - 6); ctx.lineTo(d.x - 16, d.y - 22);
        ctx.moveTo(d.x, d.y + 2); ctx.lineTo(d.x + 16, d.y + 2); ctx.lineTo(d.x + 16, d.y - 14); ctx.stroke();
      }
    }
  }
  // tire marks
  ctx.strokeStyle = 'rgba(12,12,16,0.5)'; ctx.lineWidth = 7; ctx.lineCap = 'round';
  for (const m of marks) {
    ctx.globalAlpha = clamp(m.t / 2.6, 0, 1) * 0.8;
    const px = Math.cos(m.a + Math.PI / 2) * 13, py = Math.sin(m.a + Math.PI / 2) * 13;
    ctx.beginPath();
    ctx.moveTo(m.x + px - Math.cos(m.a) * 8, m.y + py - Math.sin(m.a) * 8);
    ctx.lineTo(m.x + px + Math.cos(m.a) * 8, m.y + py + Math.sin(m.a) * 8);
    ctx.moveTo(m.x - px - Math.cos(m.a) * 8, m.y - py - Math.sin(m.a) * 8);
    ctx.lineTo(m.x - px + Math.cos(m.a) * 8, m.y - py + Math.sin(m.a) * 8);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  for (const b of bananas) drawBanana(b.x, b.y);
  for (const box of boxes) if (box.active) drawItemBox(box);
  for (const p of particles) {
    ctx.globalAlpha = clamp(p.t / p.max, 0, 1);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
  const order = [...karts].sort((a, b) => a.y - b.y);
  for (const kart of order) drawKart(kart);
  for (const f of floaters) text(f.text, f.x, f.y, 21, '#ffffff');
  ctx.restore();

  if (weather === 'rain') drawRain();
  const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, H * 0.95);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(2,4,14,0.42)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
}

function roadPath(offset, widthScale = 1) {
  const s = spline.samples;
  ctx.beginPath();
  for (let i = 0; i <= s.length; i++) {
    const p = s[i % s.length];
    const x = p.x + p.nx * offset, y = p.y + p.ny * offset;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawRoad() {
  const hw = track.width / 2;
  // shoulder shadow + kerbs
  ctx.lineJoin = 'round';
  roadPath(0); ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = track.width + 34; ctx.stroke();
  const s = spline.samples;
  for (let i = 0; i < s.length; i += 6) {
    const p = s[i];
    ctx.strokeStyle = (Math.floor(i / 6) % 2 === 0) ? track.kerbA : track.kerbB;
    ctx.lineWidth = 17;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(p.x + p.nx * side * (hw + 7), p.y + p.ny * side * (hw + 7));
      const q = s[(i + 6) % s.length];
      ctx.lineTo(q.x + q.nx * side * (hw + 7), q.y + q.ny * side * (hw + 7));
      ctx.stroke();
    }
  }
  roadPath(0); ctx.strokeStyle = track.road; ctx.lineWidth = track.width; ctx.stroke();
  // asphalt sheen + edge lines
  roadPath(0); ctx.strokeStyle = 'rgba(255,255,255,0.05)'; ctx.lineWidth = track.width * 0.62; ctx.stroke();
  for (const side of [-1, 1]) {
    roadPath(side * (hw - 9)); ctx.strokeStyle = track.roadEdge; ctx.lineWidth = 4; ctx.globalAlpha = 0.85; ctx.stroke(); ctx.globalAlpha = 1;
  }
  // centre dashes
  ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 5; ctx.setLineDash([34, 42]);
  roadPath(0); ctx.stroke(); ctx.setLineDash([]);
  // start/finish checker band
  const p = s[0];
  ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(Math.atan2(p.ty, p.tx));
  const cell = 19;
  for (let r = 0; r < 3; r++) for (let c = 0; c < Math.floor(track.width / cell); c++) {
    ctx.fillStyle = (r + c) % 2 ? '#101018' : '#f5f7fa';
    ctx.fillRect(-cell * 1.5 + r * cell, -hw + c * cell, cell, cell);
  }
  ctx.restore();
  // grid slots
  ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 3;
  for (const kart of karts) {
    if (state !== 'menu' && state !== 'countdown') break;
    ctx.save(); ctx.translate(kart.x, kart.y); ctx.rotate(kart.angle);
    ctx.strokeRect(-30, -24, 60, 48); ctx.restore();
  }
}

function drawItemBox(box) {
  const bob = Math.sin(box.spin * 1.6) * 4;
  ctx.save(); ctx.translate(box.x, box.y + bob); ctx.rotate(Math.sin(box.spin) * 0.22);
  const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 44);
  glow.addColorStop(0, 'rgba(255,214,10,0.55)'); glow.addColorStop(1, 'rgba(255,214,10,0)');
  ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, 0, 44, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; rr(-19, -13, 40, 40, 9); ctx.fill();
  const g = ctx.createLinearGradient(-20, -20, 20, 20);
  g.addColorStop(0, '#ffe45e'); g.addColorStop(0.55, '#ffb703'); g.addColorStop(1, '#fb8500');
  ctx.fillStyle = g; rr(-20, -20, 40, 40, 9); ctx.fill();
  ctx.strokeStyle = '#fff3c4'; ctx.lineWidth = 3; rr(-20, -20, 40, 40, 9); ctx.stroke();
  text('?', 0, 2, 30, '#5c3400');
  ctx.restore();
}

function drawBanana(x, y) {
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(3, 6, 17, 7, 0, 0, TAU); ctx.fill();
  ctx.strokeStyle = '#ffd60a'; ctx.lineWidth = 8; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(0, -4, 15, Math.PI * 0.15, Math.PI * 0.95); ctx.stroke();
  ctx.strokeStyle = '#e0a800'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(0, -4, 15, Math.PI * 0.3, Math.PI * 0.8); ctx.stroke();
  ctx.restore();
}

function drawKart(kart) {
  const me = !kart.def.ai;
  ctx.save(); ctx.translate(kart.x, kart.y);
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.38)';
  ctx.beginPath(); ctx.ellipse(5, 9, 34, 21, kart.angle, 0, TAU); ctx.fill();
  ctx.rotate(kart.angle);
  const lean = kart.drifting ? kart.driftDir * 0.16 : kart.steerVis * 0.05;
  ctx.rotate(lean);
  // wheels
  ctx.fillStyle = '#14141c';
  const steerA = kart.steerVis * 0.42;
  for (const [wx, wy, front] of [[19, -19, 1], [19, 19, 1], [-19, -20, 0], [-19, 20, 0]]) {
    ctx.save(); ctx.translate(wx, wy); if (front) ctx.rotate(steerA);
    rr(-10, -6, 20, 12, 5); ctx.fill();
    ctx.fillStyle = '#3a3f4d'; rr(-6, -3, 12, 6, 3); ctx.fill(); ctx.fillStyle = '#14141c';
    ctx.restore();
  }
  // body
  const g = ctx.createLinearGradient(0, -22, 0, 22);
  g.addColorStop(0, kart.def.color); g.addColorStop(1, kart.def.dark);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(34, 0); ctx.quadraticCurveTo(30, -17, 8, -19); ctx.lineTo(-20, -17);
  ctx.quadraticCurveTo(-32, -10, -32, 0); ctx.quadraticCurveTo(-32, 10, -20, 17);
  ctx.lineTo(8, 19); ctx.quadraticCurveTo(30, 17, 34, 0); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.4)'; ctx.lineWidth = 2.5; ctx.stroke();
  // nose stripe + spoiler
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath(); ctx.moveTo(34, 0); ctx.quadraticCurveTo(24, -6, 12, -6); ctx.lineTo(12, 6);
  ctx.quadraticCurveTo(24, 6, 34, 0); ctx.fill();
  ctx.fillStyle = kart.def.dark; rr(-38, -22, 10, 44, 4); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.25)'; rr(-38, -22, 10, 7, 3); ctx.fill();
  // seat + driver
  ctx.fillStyle = '#20242f'; ctx.beginPath(); ctx.ellipse(-6, 0, 15, 13, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = kart.def.dark; ctx.beginPath(); ctx.arc(-4, 0, 10.5, 0, TAU); ctx.fill(); // suit
  const hg = ctx.createRadialGradient(2, -4, 2, 0, 0, 13);
  hg.addColorStop(0, '#ffffff'); hg.addColorStop(0.35, kart.def.color); hg.addColorStop(1, kart.def.dark);
  ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(1, 0, 11.5, 0, TAU); ctx.fill();
  ctx.fillStyle = '#101826'; // visor
  ctx.beginPath(); ctx.ellipse(8, 0, 5.5, 8, 0, -1.25, 1.25); ctx.fill();
  ctx.restore();

  if (kart.shieldT > 0) {
    ctx.save(); ctx.translate(kart.x, kart.y);
    ctx.strokeStyle = 'rgba(120,240,255,0.9)'; ctx.lineWidth = 3.5;
    ctx.fillStyle = 'rgba(120,240,255,0.13)';
    ctx.beginPath(); ctx.arc(0, 0, 46 + Math.sin(raceTime * 6) * 3, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  // name tag (player gets a marker instead of a label)
  if (me) {
    const bob = Math.sin(raceTime * 5) * 3;
    ctx.fillStyle = '#ffd60a';
    ctx.beginPath();
    ctx.moveTo(kart.x, kart.y - 46 + bob); ctx.lineTo(kart.x - 10, kart.y - 62 + bob); ctx.lineTo(kart.x + 10, kart.y - 62 + bob);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 2; ctx.stroke();
  } else if (state === 'race' || state === 'countdown') {
    text(kart.def.name, kart.x, kart.y - 44, 15, 'rgba(255,255,255,0.92)');
  }
}

let rainDrops = [];
function drawRain() {
  ctx.fillStyle = 'rgba(10,18,44,0.28)'; ctx.fillRect(0, 0, W, H);
  if (!rainDrops.length) for (let i = 0; i < 170; i++) rainDrops.push({ x: rnd() * W, y: rnd() * H, v: 620 + rnd() * 420 });
  ctx.strokeStyle = 'rgba(170,220,255,0.5)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
  ctx.beginPath();
  for (const d of rainDrops) {
    d.y += d.v * 0.016; d.x += 130 * 0.016;
    if (d.y > H + 20) { d.y = -20; d.x = rnd() * W; }
    if (d.x > W + 20) d.x = -20;
    ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - 5, d.y - 17);
  }
  ctx.stroke();
}

// ---------------------------------------------------------------- HUD / screens
function panel(x, y, w, h, alpha = 0.72) {
  ctx.fillStyle = 'rgba(8,12,30,' + alpha + ')'; rr(x, y, w, h, 16); ctx.fill();
  ctx.strokeStyle = 'rgba(140,200,255,0.35)'; ctx.lineWidth = 2; rr(x, y, w, h, 16); ctx.stroke();
}

function drawMinimap(x, y, w, h) {
  panel(x, y, w, h, 0.6);
  const s = spline.samples;
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  for (const p of s) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
  const sc = Math.min((w - 26) / (maxX - minX), (h - 26) / (maxY - minY));
  const ox = x + w / 2 - (minX + maxX) / 2 * sc, oy = y + h / 2 - (minY + maxY) / 2 * sc;
  ctx.beginPath();
  for (let i = 0; i <= s.length; i += 6) {
    const p = s[i % s.length];
    const px = ox + p.x * sc, py = oy + p.y * sc;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 5; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.strokeStyle = 'rgba(20,26,48,0.9)'; ctx.lineWidth = 2.4; ctx.stroke();
  for (const kart of karts) {
    ctx.fillStyle = kart.def.color;
    ctx.beginPath(); ctx.arc(ox + kart.x * sc, oy + kart.y * sc, kart.def.ai ? 4.5 : 6.5, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#0b1026'; ctx.lineWidth = 1.6; ctx.stroke();
  }
}

function drawHUD() {
  const me = karts[0];
  // position + lap, top-left
  panel(22, 20, 196, 108);
  const suffix = ['st', 'nd', 'rd', 'th', 'th', 'th'][me.rank - 1];
  text(me.rank + suffix, 74, 62, 52, me.rank === 1 ? '#ffd60a' : '#ffffff');
  text('/ 6', 140, 74, 24, 'rgba(255,255,255,0.65)', 'left');
  text('LAP ' + clamp(me.lap, 1, LAPS) + ' / ' + LAPS, 120, 108, 21, '#9be7ff');
  // race clock, top-centre
  panel(W / 2 - 118, 20, 236, 64);
  text(fmtTime(raceTime), W / 2, 44, 30, '#ffffff');
  text('BEST ' + fmtTime(bestLap) + (weather === 'rain' ? '   ·   RAIN' : ''), W / 2, 70, 15, 'rgba(255,255,255,0.7)');
  drawMinimap(W - 232, 20, 210, 168);
  // item slot, bottom-left above touch zone
  panel(22, H - 252, 104, 104, 0.78);
  if (me.item) {
    if (me.item === 'banana') drawBanana(74, H - 196);
    else if (me.item === 'shield') {
      ctx.strokeStyle = '#78f0ff'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(74, H - 200, 30, 0, TAU); ctx.stroke();
      text('◈', 74, H - 198, 34, '#b8f1ff');
    } else {
      ctx.fillStyle = me.item === 'triple' ? '#ff70a6' : '#ffb703';
      ctx.beginPath();
      ctx.moveTo(74, H - 238); ctx.lineTo(96, H - 192); ctx.lineTo(80, H - 192);
      ctx.lineTo(88, H - 164); ctx.lineTo(52, H - 204); ctx.lineTo(68, H - 204);
      ctx.closePath(); ctx.fill();
    }
    text(itemName(me.item) + (me.itemCount > 1 ? ' ×' + me.itemCount : ''), 74, H - 160, 14, '#ffe45e');
  } else {
    text('ITEM', 74, H - 212, 16, 'rgba(255,255,255,0.45)');
    text('—', 74, H - 186, 30, 'rgba(255,255,255,0.35)');
  }
  text('E to use', 74, H - 136, 13, 'rgba(255,255,255,0.55)');
  // speed + drift charge, bottom-right
  const kmh = Math.round(Math.hypot(me.vx, me.vy) * 0.42);
  panel(W - 238, H - 148, 216, 126, 0.78);
  text(String(kmh), W - 140, H - 106, 50, me.boostT > 0 ? '#ffd60a' : '#ffffff', 'right');
  text('km/h', W - 128, H - 90, 17, 'rgba(255,255,255,0.65)', 'left');
  const charge = clamp(me.driftCharge / 1.5, 0, 1);
  ctx.fillStyle = 'rgba(255,255,255,0.16)'; rr(W - 218, H - 58, 176, 15, 7); ctx.fill();
  if (charge > 0) {
    ctx.fillStyle = me.driftCharge > 1.5 ? '#ff70a6' : me.driftCharge > 0.75 ? '#ffd60a' : '#7ee8fa';
    rr(W - 218, H - 58, 176 * charge, 15, 7); ctx.fill();
  }
  text(me.drifting ? 'DRIFT!' : 'DRIFT CHARGE', W - 130, H - 72, 13, 'rgba(255,255,255,0.6)');
  // live standings strip, left under position
  panel(22, 140, 196, 150, 0.55);
  const sorted = updateRanks();
  sorted.forEach((k, i) => {
    ctx.fillStyle = k.def.color;
    ctx.beginPath(); ctx.arc(46, 164 + i * 23, 7, 0, TAU); ctx.fill();
    text((i + 1) + '. ' + k.def.name, 62, 164 + i * 23, 16,
      k.def.ai ? 'rgba(255,255,255,0.85)' : '#ffd60a', 'left');
  });
  if (messageT > 0) {
    ctx.save();
    const scale = 1 + Math.max(0, messageT - 1.8) * 0.8;
    ctx.translate(W / 2, 190); ctx.scale(scale, scale);
    text(message, 0, 0, 64, '#ffd60a');
    ctx.restore();
  }
  if (state === 'countdown') {
    const n = Math.ceil(countdownT);
    text(countdownT > 0.6 ? String(Math.min(3, n)) : 'GO!', W / 2, H / 2 - 90, 120, '#ffffff');
    text(track.name + ' · ' + LAPS + ' laps' + (weather === 'rain' ? ' · rain — slippery!' : ''), W / 2, H / 2 + 6, 24, '#9be7ff');
  }
  drawTouchHints();
}

function drawTouchHints() {
  if (!('ontouchstart' in window) || state !== 'race') return;
  ctx.globalAlpha = 0.35;
  for (const [x, label] of [[24, '◀'], [164, '▶'], [W - 320, 'DRIFT'], [W - 160, 'GAS']]) {
    ctx.fillStyle = '#0b1026'; rr(x, H - 150, 130, 126, 18); ctx.fill();
    text(label, x + 65, H - 87, 30, '#ffffff');
  }
  ctx.globalAlpha = 1;
}

function drawMenu() {
  // Title sits in a top band; the grid and track stay fully visible below it.
  const band = ctx.createLinearGradient(0, 0, 0, 196);
  band.addColorStop(0, 'rgba(5,8,26,0.92)'); band.addColorStop(1, 'rgba(5,8,26,0)');
  ctx.fillStyle = band; ctx.fillRect(0, 0, W, 196);
  text('NEON HARBOR', W / 2, 52, 58, '#ffd60a');
  text('G R A N D   P R I X', W / 2, 104, 30, '#9be7ff');
  text('Drift the corners, charge the mini-turbo, outsmart five rivals over 3 laps.', W / 2, 142, 19, 'rgba(255,255,255,0.88)');

  menuButtons.length = 0;
  // track cards
  TRACKS.forEach((t, i) => {
    const x = 262 + i * 396, y = 468, w = 360, h = 96;
    const sel = track === t;
    ctx.fillStyle = sel ? 'rgba(255,214,10,0.92)' : 'rgba(8,12,30,0.78)';
    rr(x, y, w, h, 16); ctx.fill();
    ctx.strokeStyle = sel ? '#fff3c4' : 'rgba(140,200,255,0.4)'; ctx.lineWidth = sel ? 4 : 2;
    rr(x, y, w, h, 16); ctx.stroke();
    text((i + 1) + '  ' + t.name, x + w / 2, y + 34, 25, sel ? '#231a00' : '#ffffff');
    text(t.sub, x + w / 2, y + 66, 16, sel ? 'rgba(35,26,0,0.75)' : 'rgba(255,255,255,0.65)');
    menuButtons.push({ x, y, w, h, fn: () => selectTrack(i) });
  });
  // weather toggle + start
  const wx = 262, wy = 582, ww = 360, wh = 62;
  ctx.fillStyle = 'rgba(8,12,30,0.78)'; rr(wx, wy, ww, wh, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(140,200,255,0.4)'; ctx.lineWidth = 2; rr(wx, wy, ww, wh, 14); ctx.stroke();
  text(weather === 'rain' ? '☂  WEATHER: RAIN (R)' : '☀  WEATHER: CLEAR (R)', wx + ww / 2, wy + wh / 2, 21, '#9be7ff');
  menuButtons.push({ x: wx, y: wy, w: ww, h: wh, fn: () => { weather = weather === 'sun' ? 'rain' : 'sun'; } });

  const sx = 658, sy = 582, sw = 360, sh = 62;
  const pulse = 0.9 + Math.sin(performance.now() / 280) * 0.1;
  ctx.save(); ctx.globalAlpha = pulse;
  const g = ctx.createLinearGradient(sx, sy, sx + sw, sy);
  g.addColorStop(0, '#ff4d6d'); g.addColorStop(1, '#fb8500');
  ctx.fillStyle = g; rr(sx, sy, sw, sh, 14); ctx.fill();
  ctx.restore();
  text('▶  START RACE', sx + sw / 2, sy + sh / 2, 27, '#ffffff');
  menuButtons.push({ x: sx, y: sy, w: sw, h: sh, fn: startCountdown });

  panel(262, 660, 756, 44, 0.62);
  text('WASD / arrows drive · SHIFT drift (release for mini-turbo) · E item · P pause · M mute', W / 2, 682, 16.5, 'rgba(255,255,255,0.85)');
}

function drawPause() {
  ctx.fillStyle = 'rgba(4,6,18,0.62)'; ctx.fillRect(0, 0, W, H);
  panel(W / 2 - 230, H / 2 - 150, 460, 300, 0.9);
  text('PAUSED', W / 2, H / 2 - 92, 52, '#ffd60a');
  text('P / Esc — resume', W / 2, H / 2 - 18, 23, '#ffffff');
  text('Q — back to menu', W / 2, H / 2 + 26, 23, '#ffffff');
  text('Hold SHIFT + steer to drift;', W / 2, H / 2 + 82, 17, 'rgba(255,255,255,0.7)');
  text('release when the bar turns pink for the big boost.', W / 2, H / 2 + 108, 17, 'rgba(255,255,255,0.7)');
}

function drawFinish() {
  ctx.fillStyle = 'rgba(4,6,18,0.45)'; ctx.fillRect(0, 0, W, H);
  const me = karts[0];
  panel(W / 2 - 300, 92, 600, 500, 0.9);
  const titles = ['🏆 CHAMPION!', '🥈 SO CLOSE!', '🥉 PODIUM!', 'FINISHED', 'FINISHED', 'FINISHED'];
  text(titles[me.rank - 1], W / 2, 152, 50, me.rank <= 3 ? '#ffd60a' : '#ffffff');
  text('You placed ' + me.rank + ['st','nd','rd','th','th','th'][me.rank - 1] + ' of 6 · ' + fmtTime(me.finishTime) +
       ' · best lap ' + fmtTime(bestLap), W / 2, 198, 19, '#9be7ff');
  const sorted = updateRanks();
  sorted.forEach((k, i) => {
    const y = 252 + i * 52;
    if (!k.def.ai) { ctx.fillStyle = 'rgba(255,214,10,0.18)'; rr(W / 2 - 262, y - 23, 524, 46, 12); ctx.fill(); }
    text(String(i + 1), W / 2 - 222, y, 26, i === 0 ? '#ffd60a' : '#ffffff');
    ctx.fillStyle = k.def.color;
    ctx.beginPath(); ctx.arc(W / 2 - 176, y, 13, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 2; ctx.stroke();
    text(k.def.name, W / 2 - 146, y, 24, k.def.ai ? '#ffffff' : '#ffd60a', 'left');
    const gap = k.finished ? fmtTime(k.finishTime) : '+' + Math.max(0, (LAPS * spline.length - k.progress) / 420).toFixed(1) + 's';
    text(gap, W / 2 + 232, y, 21, 'rgba(255,255,255,0.8)', 'right');
  });
  text('ENTER / tap — back to menu', W / 2, 556, 19, 'rgba(255,255,255,0.75)');
  // confetti for a podium
  if (me.rank <= 3 && rnd() < 0.5) {
    particles.push({ x: cam.x + (rnd() - 0.5) * 700, y: cam.y - 320, vx: (rnd() - 0.5) * 60, vy: 60 + rnd() * 80,
      t: 1.6, max: 1.6, r: 4 + rnd() * 4, color: ['#ffd60a', '#ff4d6d', '#2ec4b6', '#9be7ff'][Math.floor(rnd() * 4)] });
  }
}

function render() {
  drawWorld();
  if (state === 'menu') drawMenu();
  else {
    drawHUD();
    if (state === 'pause') drawPause();
    if (state === 'finish') drawFinish();
  }
}

// ---------------------------------------------------------------- staged screenshots
function stageShot(kind) {
  setupRace();
  if (kind === 'start') { state = 'menu'; cam.zoom = 0.62; cam.y += 330; return; }
  // put the pack mid-race on a lively corner
  state = 'race'; raceTime = 31.48; bestLap = 24.61;
  const s = spline.samples;
  const base = Math.floor(s.length * 0.34);
  karts.forEach((kart, i) => {
    const idx = (base - i * 13 + s.length) % s.length;
    const p = s[idx];
    const side = [-0.18, 0.22, -0.34, 0.05, 0.36, -0.05][i] * track.width;
    kart.x = p.x + p.nx * side; kart.y = p.y + p.ny * side;
    kart.idx = idx; kart.progress = spline.length + p.dist - i * 60;
    kart.lap = 2; kart.angle = Math.atan2(p.ty, p.tx) + (i === 0 && kind === 'drift' ? 0.42 : 0.04 * (i - 2));
    const sp = 400 - i * 14;
    kart.vx = Math.cos(kart.angle) * sp; kart.vy = Math.sin(kart.angle) * sp;
  });
  const me = karts[0];
  if (kind === 'drift') {
    me.drifting = true; me.driftDir = 1; me.driftCharge = 1.7; me.steerVis = 0.9; me.item = 'boost'; me.itemCount = 1;
    for (let i = 0; i < 26; i++) spawnSparks(me, 2);
    for (let i = 0; i < 30; i++) {
      const p = s[(me.idx - i + s.length) % s.length];
      marks.push({ x: p.x + p.nx * -0.18 * track.width, y: p.y + p.ny * -0.18 * track.width, a: Math.atan2(p.ty, p.tx), t: 2.6 });
    }
    message = ''; 
  } else {
    me.item = 'shield'; me.itemCount = 1; me.shieldT = 6;
    karts[1].boostT = 1; spawnFlames(karts[1], 14);
    bananas.push({ x: s[(base + 70) % s.length].x, y: s[(base + 70) % s.length].y, owner: karts[2], age: 5 });
  }
  updateRanks();
  cam.x = me.x + me.vx * 0.3; cam.y = me.y + me.vy * 0.3; cam.zoom = 0.86;
  if (kind === 'end') {
    state = 'finish'; raceTime = 74.18;
    const order = [0, 1, 3, 2, 4, 5];
    order.forEach((ki, place) => {
      const kart = karts[ki];
      kart.finished = place < 4;
      kart.finishTime = 74.18 + place * 1.86;
      kart.progress = LAPS * spline.length - place * 500;
      kart.lap = LAPS;
    });
    me.finishTime = 74.18; bestLap = 24.08;
    updateRanks();
  }
}

// ---------------------------------------------------------------- boot + loop
setupRace();
if (SHOT) stageShot(SHOT);
statusEl.textContent = 'Neon Harbor Grand Prix. Press Enter to start.';
let last = performance.now();
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  if (!SHOT) update(dt);
  else if (state === 'finish') { for (const p of particles) { p.t -= dt; p.x += p.vx * dt; p.y += p.vy * dt; } particles = particles.filter(p => p.t > 0); }
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// tiny handle for automated playtests (read-only state peek + start hook)
window.__kart = { get state() { return state; }, get karts() { return karts; }, start: startCountdown, setupRace };
