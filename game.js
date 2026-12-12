'use strict';
/* 8 Ball Red — original design, plain JS, no build step.
   Pure game logic (rack, physics, rules, message validation) is kept
   separate from DOM code so it can be unit-tested under Node. */

// ---------- Table geometry (virtual units) ----------
const TABLE = { w: 1000, h: 560, left: 62, right: 938, top: 62, bottom: 498 };
TABLE.cx = (TABLE.left + TABLE.right) / 2;   // 500
TABLE.cy = (TABLE.top + TABLE.bottom) / 2;   // 280
const BALL_R = 14;
const POCKETS = [
  { x: TABLE.left,  y: TABLE.top,    r: 27 },
  { x: TABLE.cx,    y: TABLE.top - 6, r: 24 },
  { x: TABLE.right, y: TABLE.top,    r: 27 },
  { x: TABLE.left,  y: TABLE.bottom, r: 27 },
  { x: TABLE.cx,    y: TABLE.bottom + 6, r: 24 },
  { x: TABLE.right, y: TABLE.bottom, r: 27 }
];
const BALL_COLORS = {
  1: '#f6c90e', 2: '#2456c8', 3: '#d92b2b', 4: '#6d28a8',
  5: '#f07d18', 6: '#12805c', 7: '#8a3324', 8: '#151515',
  9: '#f6c90e', 10: '#2456c8', 11: '#d92b2b', 12: '#6d28a8',
  13: '#f07d18', 14: '#12805c', 15: '#8a3324'
};
const groupOf = (id) => (id >= 1 && id <= 7 ? 'solids' : id >= 9 && id <= 15 ? 'stripes' : null);
const otherGroup = (g) => (g === 'solids' ? 'stripes' : 'solids');
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ---------- City tables (original UAE-themed designs, all unlocked) ----------
const TABLE_THEMES = [
  { id: 'crimson', name: 'Crimson Classic', emblem: '8',
    felt: ['#a30f2c', '#7d0a22', '#4d0514'], rail: ['#3a1408', '#1c0703', '#46200c', '#170502'],
    accent: '#f2b705', diamond: '#f2b705', glow: 'rgba(255,120,140,.35)' },
  { id: 'dubai-marina', name: 'Dubai Marina', emblem: 'DM',
    felt: ['#0f7a80', '#0b5e63', '#063a40'], rail: ['#1d4654', '#0d2833', '#26586a', '#081c24'],
    accent: '#ffd97a', diamond: '#ffd97a', glow: 'rgba(110,230,220,.35)' },
  { id: 'abu-dhabi-corniche', name: 'Abu Dhabi Corniche', emblem: 'AD',
    felt: ['#21508f', '#173a6b', '#0d2342'], rail: ['#5d452a', '#3a2a18', '#6f5433', '#2a1e10'],
    accent: '#e8cf9a', diamond: '#e8cf9a', glow: 'rgba(150,190,255,.35)' },
  { id: 'sharjah-heritage', name: 'Sharjah Heritage', emblem: 'SH',
    felt: ['#8c1d30', '#6e1423', '#420b15'], rail: ['#4d2f1e', '#2e1a0f', '#5f3b26', '#211208'],
    accent: '#f3e5c3', diamond: '#f3e5c3', glow: 'rgba(255,190,160,.35)' },
  { id: 'al-ain-oasis', name: 'Al Ain Oasis', emblem: 'AA',
    felt: ['#12855a', '#0d6b45', '#07402a'], rail: ['#3d3820', '#242112', '#4d4628', '#17140b'],
    accent: '#d99a4e', diamond: '#d99a4e', glow: 'rgba(140,255,190,.32)' },
  { id: 'fujairah-coast', name: 'Fujairah Coast', emblem: 'FJ',
    felt: ['#1783c9', '#1167a8', '#0a426e'], rail: ['#1f4a63', '#12303f', '#2a5d7d', '#0b212e'],
    accent: '#ff8a70', diamond: '#ffb09c', glow: 'rgba(150,220,255,.38)' },
  { id: 'ras-al-khaimah-peaks', name: 'Ras Al Khaimah Peaks', emblem: 'RAK',
    felt: ['#54687e', '#3d4a5a', '#232c36'], rail: ['#2e333b', '#1a1e24', '#3a414c', '#12151a'],
    accent: '#ffb02e', diamond: '#ffb02e', glow: 'rgba(200,220,255,.32)' }
];
const TABLE_IDS = TABLE_THEMES.map(t => t.id);
const validTableId = (id) => TABLE_IDS.includes(id);
const themeById = (id) => TABLE_THEMES.find(t => t.id === id) || TABLE_THEMES[0];

// ---------- Computer difficulty ----------
const DIFFICULTY = {
  easy:   { error: 0.05,  cutLimit: 0.8,  powerJitter: 16 },
  normal: { error: 0.022, cutLimit: 1.25, powerJitter: 7 },
  hard:   { error: 0.007, cutLimit: 1.4,  powerJitter: 2 }
};
const validDifficulty = (d) => Object.prototype.hasOwnProperty.call(DIFFICULTY, d);
const aiParamsFor = (d) => DIFFICULTY[validDifficulty(d) ? d : 'normal'];
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// ---------- Rack / state ----------
const RACK_ROWS = [[1], [9, 2], [3, 8, 10], [11, 4, 12, 5], [6, 13, 7, 14, 15]];
function createRack() {
  const balls = [{ id: 0, x: 262, y: TABLE.cy, vx: 0, vy: 0, active: true }];
  const apexX = 712, dx = BALL_R * 1.74, dy = BALL_R * 2.02;
  RACK_ROWS.forEach((row, r) => {
    row.forEach((id, i) => {
      balls.push({
        id, x: apexX + r * dx, y: TABLE.cy + (i - r / 2) * dy,
        vx: 0, vy: 0, active: true
      });
    });
  });
  return balls.sort((a, b) => a.id - b.id);
}

function createGameState(names, tableId) {
  return {
    balls: createRack(),
    turn: 0,
    groups: [null, null],       // 'solids' | 'stripes' | null (open table)
    phase: 'ballInHand',        // ballInHand | aim | moving | gameOver
    isBreak: true,
    breakPlacement: true,       // cue ball must stay behind the head string
    winner: null,
    message: '',
    tableId: validTableId(tableId) ? tableId : 'crimson',
    scratches: [0, 0],
    names: [String(names && names[0] || 'Player 1').slice(0, 16),
            String(names && names[1] || 'Player 2').slice(0, 16)],
    shot: null,                 // {firstContact, pocketed:[], scratch, wasBreak, clearedBefore}
    spin: { x: 0, y: 0, dirX: 1, dirY: 0, applied: true } // simplified english
  };
}

const cueBall = (s) => s.balls[0];
const remainingOf = (s, player) => {
  const g = s.groups[player];
  if (!g) return [];
  return s.balls.filter(b => b.active && groupOf(b.id) === g).map(b => b.id);
};
const ballsMoving = (s) => s.balls.some(b => b.active && (b.vx !== 0 || b.vy !== 0));

function validCueSpot(s, x, y) {
  if (x < TABLE.left + BALL_R || x > TABLE.right - BALL_R ||
      y < TABLE.top + BALL_R || y > TABLE.bottom - BALL_R) return false;
  if (s.breakPlacement && x > 338) return false; // behind head string on break
  for (const p of POCKETS) if (Math.hypot(x - p.x, y - p.y) < p.r + 4) return false;
  for (const b of s.balls) {
    if (b.id !== 0 && b.active && Math.hypot(x - b.x, y - b.y) < BALL_R * 2 + 1) return false;
  }
  return true;
}
function findFreeCueSpot(s) {
  const candidates = [[262, TABLE.cy], [262, 200], [262, 360], [500, TABLE.cy],
                      [400, 200], [400, 360], [600, TABLE.cy], [180, TABLE.cy]];
  for (const [x, y] of candidates) if (validCueSpot(s, x, y)) return { x, y };
  for (let x = TABLE.left + 40; x < TABLE.right - 40; x += 18)
    for (let y = TABLE.top + 40; y < TABLE.bottom - 40; y += 18)
      if (validCueSpot(s, x, y)) return { x, y };
  return { x: 262, y: TABLE.cy };
}

// ---------- Physics (fixed substeps; caller passes small dt) ----------
function stepPhysics(s, dt, events) {
  const FRICTION = 0.62;        // exponential rolling decay /s
  const STOP = 7;               // px/s below which a ball stops
  for (const b of s.balls) {
    if (!b.active) continue;
    b.x += b.vx * dt; b.y += b.vy * dt;
    const decay = Math.exp(-FRICTION * dt);
    b.vx *= decay; b.vy *= decay;
    if (Math.hypot(b.vx, b.vy) < STOP) { b.vx = 0; b.vy = 0; }
  }
  // Pockets
  for (const b of s.balls) {
    if (!b.active) continue;
    for (const p of POCKETS) {
      if (Math.hypot(b.x - p.x, b.y - p.y) < p.r - 3) {
        b.active = false; b.vx = 0; b.vy = 0;
        if (events) events.push({ type: 'pocket', id: b.id, x: p.x, y: p.y });
        if (s.shot) {
          if (b.id === 0) s.shot.scratch = true;
          else s.shot.pocketed.push(b.id);
        }
        break;
      }
    }
  }
  // Cushions (cue-ball side spin kicks tangentially, then decays)
  for (const b of s.balls) {
    if (!b.active) continue;
    const kick = (axis) => {
      if (b.id !== 0 || !s.spin || !s.spin.x) return;
      const amount = clamp(s.spin.x, -1, 1) * 95;
      if (axis === 'x') b.vy += amount; else b.vx -= amount;
      s.spin.x *= 0.45;
    };
    if (b.x < TABLE.left + BALL_R)  { b.x = TABLE.left + BALL_R;  b.vx =  Math.abs(b.vx) * 0.82; kick('x'); if (events && Math.abs(b.vx) > 60) events.push({ type: 'rail' }); }
    if (b.x > TABLE.right - BALL_R) { b.x = TABLE.right - BALL_R; b.vx = -Math.abs(b.vx) * 0.82; kick('x'); if (events && Math.abs(b.vx) > 60) events.push({ type: 'rail' }); }
    if (b.y < TABLE.top + BALL_R)   { b.y = TABLE.top + BALL_R;   b.vy =  Math.abs(b.vy) * 0.82; kick('y'); if (events && Math.abs(b.vy) > 60) events.push({ type: 'rail' }); }
    if (b.y > TABLE.bottom - BALL_R){ b.y = TABLE.bottom - BALL_R;b.vy = -Math.abs(b.vy) * 0.82; kick('y'); if (events && Math.abs(b.vy) > 60) events.push({ type: 'rail' }); }
  }
  if (s.spin) { s.spin.x *= Math.exp(-0.35 * dt); s.spin.y *= Math.exp(-0.12 * dt); }
  // Ball-ball collisions (equal mass, near-elastic)
  for (let i = 0; i < s.balls.length; i++) {
    const a = s.balls[i]; if (!a.active) continue;
    for (let j = i + 1; j < s.balls.length; j++) {
      const b = s.balls[j]; if (!b.active) continue;
      let dx = b.x - a.x, dy = b.y - a.y;
      let d = Math.hypot(dx, dy);
      const min = BALL_R * 2;
      if (d === 0) { dx = 1; dy = 0; d = 1; }
      if (d < min) {
        const nx = dx / d, ny = dy / d;
        const overlap = (min - d) / 2;
        a.x -= nx * overlap; a.y -= ny * overlap;
        b.x += nx * overlap; b.y += ny * overlap;
        const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
        const along = rvx * nx + rvy * ny;
        if (along < 0) {
          const impulse = -along * 0.97;
          a.vx -= impulse * nx; a.vy -= impulse * ny;
          b.vx += impulse * nx; b.vy += impulse * ny;
          if (events) events.push({ type: 'click', strength: clamp(-along / 900, 0, 1), x: (a.x+b.x)/2, y: (a.y+b.y)/2 });
          if (s.shot && s.shot.firstContact === null) {
            if (a.id === 0) s.shot.firstContact = b.id;
            else if (b.id === 0) s.shot.firstContact = a.id;
          }
          // Simplified follow/draw: once, on first cue-ball contact.
          if ((a.id === 0 || b.id === 0) && s.spin && !s.spin.applied) {
            s.spin.applied = true;
            const cue = a.id === 0 ? a : b;
            const amt = clamp(s.spin.y, -1, 1) * 330;
            cue.vx += s.spin.dirX * amt;
            cue.vy += s.spin.dirY * amt;
          }
        }
      }
    }
  }
}

function shoot(s, angle, power, spin) {
  const cue = cueBall(s);
  const speed = 170 + (clamp(power, 0, 100) / 100) * 1180;
  cue.vx = Math.cos(angle) * speed;
  cue.vy = Math.sin(angle) * speed;
  const sp = spin && typeof spin === 'object' ? spin : {};
  s.spin = {
    x: isNum(sp.x, -1, 1) ? sp.x : 0,
    y: isNum(sp.y, -1, 1) ? sp.y : 0,
    dirX: Math.cos(angle), dirY: Math.sin(angle), applied: false
  };
  s.shot = {
    firstContact: null, pocketed: [], scratch: false,
    wasBreak: s.isBreak,
    clearedBefore: s.groups[s.turn] ? remainingOf(s, s.turn).length === 0 : false
  };
  s.phase = 'moving';
  s.breakPlacement = false;
}

// ---------- Rules: evaluate a settled shot ----------
function respot8(s) {
  const eight = s.balls[8];
  const spots = [[712 + 2 * BALL_R * 1.74, TABLE.cy], [712, TABLE.cy], [TABLE.cx, TABLE.cy]];
  let placed = false;
  for (const [x, y] of spots) {
    const blocked = s.balls.some(b => b.id !== 8 && b.active &&
      Math.hypot(x - b.x, y - b.y) < BALL_R * 2 + 1);
    if (!blocked) { eight.x = x; eight.y = y; placed = true; break; }
  }
  if (!placed) {
    outer: for (let x = TABLE.cx; x < TABLE.right - 40; x += 16)
      for (let y = TABLE.top + 40; y < TABLE.bottom - 40; y += 16) {
        if (!s.balls.some(b => b.id !== 8 && b.active &&
            Math.hypot(x - b.x, y - b.y) < BALL_R * 2 + 1)) {
          eight.x = x; eight.y = y; break outer;
        }
      }
  }
  eight.active = true; eight.vx = 0; eight.vy = 0;
}

function evaluateShot(s) {
  const shot = s.shot || { firstContact: null, pocketed: [], scratch: false, wasBreak: false, clearedBefore: false };
  const me = s.turn, opp = 1 - me;
  const myName = s.names[me], oppName = s.names[opp];
  const pocketed8 = shot.pocketed.includes(8);
  if (shot.scratch) { // explicit scratch system: counter + banner message
    if (!Array.isArray(s.scratches)) s.scratches = [0, 0];
    s.scratches[me]++;
  }
  const non8 = shot.pocketed.filter(id => id !== 8);
  s.isBreak = false;

  // 8-ball on the break: re-spot, no win/loss.
  if (pocketed8 && shot.wasBreak) {
    respot8(s);
    s.message = '8-ball on the break — re-spotted. Table stays open.';
    if (shot.scratch) return foulTurn(s, '💥 SCRATCH on the break! Cue ball pocketed.');
    if (non8.length) { s.phase = 'aim'; return { type: 'continue' }; }
    s.turn = opp; s.phase = 'aim'; return { type: 'turn' };
  }
  // 8-ball pocketed in normal play decides the game.
  if (pocketed8) {
    const legalWin = shot.clearedBefore && !shot.scratch;
    s.winner = legalWin ? me : opp;
    s.phase = 'gameOver';
    s.message = legalWin
      ? `🏆 ${myName} pockets the 8-ball and wins!`
      : (shot.scratch
          ? `💥 SCRATCH on the 8-ball! ${myName} loses — ${oppName} wins!`
          : `${myName} pocketed the 8-ball too early — ${oppName} wins!`);
    return { type: 'gameOver', winner: s.winner };
  }

  // Fouls
  let foul = null;
  if (shot.scratch) foul = '💥 SCRATCH! Cue ball pocketed.';
  else if (shot.firstContact === null) foul = 'Foul — no ball contacted.';
  else if (!shot.wasBreak && s.groups[me]) {
    const first = shot.firstContact;
    const legalFirst = shot.clearedBefore ? first === 8 : groupOf(first) === s.groups[me];
    if (!legalFirst) foul = `Foul — ${myName} hit the wrong ball first.`;
  } else if (!shot.wasBreak && !s.groups[me] && shot.firstContact === 8) {
    foul = 'Foul — the 8-ball cannot be hit first on an open table.';
  }
  if (foul) return foulTurn(s, foul);

  // Assign groups on first legally pocketed ball after the break.
  let assigned = false;
  if (!s.groups[me] && !shot.wasBreak && non8.length) {
    s.groups[me] = groupOf(non8[0]);
    s.groups[opp] = otherGroup(s.groups[me]);
    assigned = true;
  }
  const pocketedMine = s.groups[me]
    ? non8.some(id => groupOf(id) === s.groups[me])
    : non8.length > 0; // open table / break: any ball keeps the turn
  const pocketedTheirs = s.groups[me] && non8.some(id => groupOf(id) === s.groups[opp]);

  if (assigned) s.message = `${myName} is ${s.groups[me]}, ${oppName} is ${s.groups[opp]}.`;
  else if (pocketedMine) s.message = `${myName} pockets one — shoot again!`;
  else if (pocketedTheirs) s.message = `${myName} pocketed ${oppName}'s ball. Turn passes.`;
  else if (shot.wasBreak) s.message = non8.length ? 'Good break! Table is still open.' : 'Dry break. Table is open.';
  else s.message = '';

  if (pocketedMine) { s.phase = 'aim'; return { type: 'continue' }; }
  s.turn = opp; s.phase = 'aim';
  return { type: 'turn' };
}

function foulTurn(s, reason) {
  const opp = 1 - s.turn;
  s.turn = opp;
  s.phase = 'ballInHand';
  s.breakPlacement = false;
  const cue = cueBall(s);
  cue.active = true; cue.vx = 0; cue.vy = 0;
  const spot = findFreeCueSpot(s);
  cue.x = spot.x; cue.y = spot.y;
  s.message = `${reason} Ball in hand for ${s.names[opp]}.`;
  return { type: 'foul' };
}

// ---------- Online message validation ----------
function isNum(v, lo, hi) { return typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi; }
function validSpin(m) { // spin optional for older clients, but strictly bounded if present
  return (m.spinX === undefined || isNum(m.spinX, -1, 1)) &&
         (m.spinY === undefined || isNum(m.spinY, -1, 1));
}
const spinFromMsg = (m) => ({ x: isNum(m.spinX, -1, 1) ? m.spinX : 0,
                              y: isNum(m.spinY, -1, 1) ? m.spinY : 0 });
function validateMessage(m) {
  if (!m || typeof m !== 'object' || typeof m.type !== 'string') return false;
  switch (m.type) {
    case 'hello':  return typeof m.name === 'string' && m.name.length <= 16 &&
                          (m.tableId === undefined || validTableId(m.tableId));
    case 'aim':    return isNum(m.angle, -Math.PI * 2, Math.PI * 2) && isNum(m.power, 0, 100) && validSpin(m);
    case 'shoot':  return isNum(m.angle, -Math.PI * 2, Math.PI * 2) && isNum(m.power, 0, 100) && validSpin(m);
    case 'place':  return isNum(m.x, TABLE.left, TABLE.right) && isNum(m.y, TABLE.top, TABLE.bottom);
    case 'welcome': return typeof m.name === 'string' && m.name.length <= 16 &&
                          (m.tableId === undefined || validTableId(m.tableId));
    case 'state':  return !!m.state && Array.isArray(m.state.balls) && m.state.balls.length === 16 &&
                          m.state.balls.every(b => b && isNum(b.x, -50, TABLE.w + 50) && isNum(b.y, -50, TABLE.h + 50) &&
                                                   typeof b.active === 'boolean') &&
                          (m.state.turn === 0 || m.state.turn === 1) &&
                          typeof m.state.phase === 'string' &&
                          (m.state.tableId === undefined || validTableId(m.state.tableId)) &&
                          (m.state.scratches === undefined ||
                            (Array.isArray(m.state.scratches) && m.state.scratches.length === 2 &&
                             m.state.scratches.every(n => Number.isInteger(n) && n >= 0 && n < 1000)));
    case 'shot':   return isNum(m.angle, -Math.PI * 2, Math.PI * 2) && isNum(m.power, 0, 100) && validSpin(m) &&
                          isNum(m.cueX, TABLE.left, TABLE.right) && isNum(m.cueY, TABLE.top, TABLE.bottom) &&
                          (m.tableId === undefined || validTableId(m.tableId));
    default: return false;
  }
}
function serializeState(s) {
  return {
    balls: s.balls.map(b => ({ id: b.id, x: Math.round(b.x * 10) / 10, y: Math.round(b.y * 10) / 10, active: b.active })),
    turn: s.turn, groups: s.groups, phase: s.phase, isBreak: s.isBreak,
    breakPlacement: s.breakPlacement, winner: s.winner, message: s.message, names: s.names,
    tableId: validTableId(s.tableId) ? s.tableId : 'crimson',
    scratches: Array.isArray(s.scratches) ? [s.scratches[0] | 0, s.scratches[1] | 0] : [0, 0]
  };
}
function applySerializedState(s, data) {
  data.balls.forEach((b, i) => {
    if (!s.balls[i]) return;
    s.balls[i].x = b.x; s.balls[i].y = b.y; s.balls[i].active = b.active;
    s.balls[i].vx = 0; s.balls[i].vy = 0;
  });
  s.turn = data.turn; s.groups = data.groups; s.phase = data.phase;
  s.isBreak = !!data.isBreak; s.breakPlacement = !!data.breakPlacement;
  s.winner = (data.winner === 0 || data.winner === 1) ? data.winner : null;
  s.message = typeof data.message === 'string' ? data.message.slice(0, 200) : '';
  if (Array.isArray(data.names)) s.names = data.names.map(n => String(n).slice(0, 16));
  if (validTableId(data.tableId)) s.tableId = data.tableId;
  if (Array.isArray(data.scratches) && data.scratches.length === 2)
    s.scratches = data.scratches.map(n => clamp(n | 0, 0, 999));
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { TABLE, BALL_R, POCKETS, groupOf, createRack, createGameState,
    stepPhysics, shoot, evaluateShot, ballsMoving, validCueSpot, remainingOf,
    validateMessage, serializeState, applySerializedState,
    TABLE_THEMES, TABLE_IDS, validTableId, themeById,
    DIFFICULTY, validDifficulty, aiParamsFor };
}

// ================= Browser app =================
if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const canvas = $('table'), ctx = canvas.getContext('2d');
  let state = createGameState(['Player 1', 'Player 2']);
  let scores = [0, 0];
  let aimAngle = 0, power = 55;
  let spin = { x: 0, y: 0 };
  let effects = [], striking = null, toastTimer = null, lastToastMsg = '';
  let turnKey = '', turnStartedAt = Date.now();
  let lifetime = { wins: 0, games: 0 };
  try { const saved = JSON.parse(localStorage.getItem('8ballred') || 'null');
        if (saved && Number.isInteger(saved.wins) && Number.isInteger(saved.games)) lifetime = saved; } catch (e) {}
  function saveLifetime() { try { localStorage.setItem('8ballred', JSON.stringify(lifetime)); } catch (e) {} }
  function syncMenuStats() { $('menuWins').textContent = lifetime.wins; $('menuGames').textContent = lifetime.games; }
  let mode = 'ai';              // local | ai | online (menu default: vs computer)
  let difficulty = 'normal';
  let selectedTableId = 'crimson';
  // persisted menu choices (table + difficulty) on this phone only
  try {
    const savedSettings = JSON.parse(localStorage.getItem('8ballred-settings') || 'null');
    if (savedSettings) {
      if (validTableId(savedSettings.tableId)) selectedTableId = savedSettings.tableId;
      if (validDifficulty(savedSettings.difficulty)) difficulty = savedSettings.difficulty;
    }
  } catch (e) {}
  function saveSettings() {
    try { localStorage.setItem('8ballred-settings',
      JSON.stringify({ tableId: selectedTableId, difficulty })); } catch (e) {}
  }
  const currentTheme = () => themeById(state.tableId);
  function syncTablePicker() {
    document.querySelectorAll('.table-btn').forEach((b) => {
      const on = b.dataset.table === selectedTableId;
      b.classList.toggle('selected', on);
      b.setAttribute('aria-checked', String(on));
    });
  }
  function syncDifficultyUI() {
    document.querySelectorAll('.diff-btn').forEach((b) => {
      const on = b.dataset.difficulty === difficulty;
      b.classList.toggle('selected', on);
      b.setAttribute('aria-checked', String(on));
    });
  }
  function applyThemeAccent() {
    try { document.documentElement.style.setProperty('--accent', currentTheme().accent); } catch (e) {}
  }
  let onlineRole = null;        // 'host' | 'guest' | null
  let peer = null, conn = null, onlineConnected = false;
  let aiTimer = null, lastAimSent = 0, guestAim = null, guestShotSent = false;
  let muted = false, audioCtx = null;

  // ----- sound -----
  function beep(freq, dur, gain, type) {
    if (muted) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = type || 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(gain, audioCtx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
      o.connect(g).connect(audioCtx.destination);
      o.start(); o.stop(audioCtx.currentTime + dur);
    } catch (e) { /* sound is optional */ }
  }
  const sndClick = (s) => beep(1800 + s * 900, 0.05, 0.04 + s * 0.16, 'triangle');
  const sndPocket = () => { beep(220, 0.18, 0.22, 'sine'); setTimeout(() => beep(140, 0.22, 0.18, 'sine'), 70); };
  const sndRail = () => beep(320, 0.06, 0.05, 'triangle');

  // ----- helpers -----
  const myTurnOnline = () => mode !== 'online' ||
    (onlineRole === 'host' && state.turn === 0) ||
    (onlineRole === 'guest' && state.turn === 1);
  const humanTurn = () => myTurnOnline() && !(mode === 'ai' && state.turn === 1);
  function setOnlineStatus(t) { $('onlineStatus').textContent = t; }
  function syncPowerUI() {
    const pct = clamp(power, 0, 100);
    $('powerFill').style.height = pct + '%';
    $('powerKnob').style.bottom = pct + '%';
    $('powerBar').setAttribute('aria-valuenow', String(Math.round(pct)));
    $('powerValue').textContent = Math.round(pct) + '%';
  }
  function syncSpinUI() {
    const dot = $('spinDot');
    dot.style.left = (50 + spin.x * 36) + '%';
    dot.style.top = (50 - spin.y * 36) + '%';
  }

  function resetAimToRack() {
    const cue = cueBall(state);
    const target = state.isBreak ? { x: 712, y: TABLE.cy }
      : (state.balls.find(b => b.active && b.id !== 0) || { x: TABLE.cx, y: TABLE.cy });
    aimAngle = Math.atan2(target.y - cue.y, target.x - cue.x);
  }

  function newGame(keepScores) {
    const names = [$('name0').value.trim() || 'Player 1',
                   mode === 'ai' ? ($('name1').value.trim() || 'Computer') : ($('name1').value.trim() || 'Player 2')];
    if (mode === 'online' && onlineRole === 'guest') names.reverse();
    state = createGameState(names, selectedTableId);
    if (!keepScores) scores = [0, 0];
    guestAim = null; spin = { x: 0, y: 0 }; effects = []; striking = null;
    syncSpinUI(); syncPowerUI();
    resetAimToRack();
    state.message = state.isBreak ? 'Place the cue ball behind the line, then break!' : '';
    updateUI();
    if (mode === 'online' && onlineRole === 'host' && onlineConnected) broadcastState();
    maybeAITurn();
  }

  // ----- UI -----
  function miniBalls(player) {
    const g = state.groups[player];
    const ids = g ? state.balls.filter(b => groupOf(b.id) === g).map(b => b.id)
                  : (player === 0 ? [1,2,3,4,5,6,7] : [9,10,11,12,13,14,15]);
    return ids.map(id => {
      const down = !state.balls[id].active;
      const stripe = id > 8;
      return `<span class="mini-ball${down ? ' done' : ''}" title="${id}" style="border-color:${BALL_COLORS[id]};${stripe ? 'background:linear-gradient(180deg,#fff 22%,' + BALL_COLORS[id] + ' 22%,' + BALL_COLORS[id] + ' 78%,#fff 78%)' : 'background:' + BALL_COLORS[id]}">${id}</span>`;
    }).join('');
  }
  function updateUI() {
    $('nameLabel0').textContent = state.names[0];
    $('nameLabel1').textContent = state.names[1];
    $('wins0').textContent = '🏆 ' + scores[0];
    $('wins1').textContent = '🏆 ' + scores[1];
    for (const p of [0, 1]) {
      const initials = state.names[p].trim().split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase() || 'P' + (p + 1);
      $('avatar' + p).textContent = initials;
    }
    for (const p of [0, 1]) {
      $('card' + p).classList.toggle('active', state.turn === p && state.phase !== 'gameOver');
      $('group' + p).textContent = state.groups[p]
        ? (state.groups[p] === 'solids' ? '● Solids 1–7' : '◐ Stripes 9–15') +
          (remainingOf(state, p).length === 0 ? ' — on the 8-ball!' : ` — ${remainingOf(state, p).length} left`)
        : 'Open table';
      $('remaining' + p).innerHTML = miniBalls(p);
      $('scratch' + p).textContent = 'Scratches: ' + ((state.scratches && state.scratches[p]) || 0);
    }
    const banner = $('banner');
    if (state.phase === 'gameOver') banner.textContent = `🏆 ${state.names[state.winner]} wins the game! Tap Rematch.`;
    else if (state.phase === 'moving') banner.textContent = 'Balls rolling…';
    else if (state.phase === 'ballInHand')
      banner.textContent = `${state.names[state.turn]}: place the cue ball${state.breakPlacement ? ' behind the line' : ''}`;
    else banner.textContent = `${state.names[state.turn]} to shoot${state.isBreak ? ' — break!' : ''}` +
      (mode === 'online' && !myTurnOnline() ? ' (waiting for friend…)' : '');
    $('message').textContent = state.message || '';
    $('tableName').textContent = '🏙️ ' + currentTheme().name;
    applyThemeAccent();
    $('powerValue').textContent = Math.round(power) + '%';
    $('shootBtn').disabled = !(state.phase === 'aim' && humanTurn() && !guestShotSent && !striking);
    // win overlay + foul toast
    const over = state.phase === 'gameOver' && state.winner !== null;
    $('winOverlay').classList.toggle('hidden', !over);
    if (over) {
      $('winTitle').textContent = state.names[state.winner] + ' wins!';
      $('winSub').textContent = state.message || '';
    }
    if (state.message && state.message !== lastToastMsg &&
        /foul|scratch/i.test(state.message)) {
      lastToastMsg = state.message;
      const toast = $('toast');
      const isScratch = /scratch/i.test(state.message);
      toast.textContent = isScratch ? '💥 SCRATCH! Ball in hand for ' +
        state.names[state.phase === 'gameOver' ? state.winner : state.turn]
        : '⚠️ ' + state.message;
      toast.classList.toggle('scratch', isScratch);
      toast.classList.remove('hidden');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toast.classList.add('hidden'), isScratch ? 3400 : 2600);
    }
    const key = state.turn + '|' + state.phase + '|' + (state.isBreak ? 'b' : '');
    if (key !== turnKey) { turnKey = key; turnStartedAt = Date.now(); }
    $('placeBtn').classList.toggle('hidden', !(state.phase === 'ballInHand' && humanTurn()));
    $('onlinePanel').classList.toggle('hidden', mode !== 'online');
  }

  // ----- rendering -----
  function resize() {
    const w = canvas.clientWidth, h = w * TABLE.h / TABLE.w;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  }
  window.addEventListener('resize', resize);

  function aimGuide() {
    const cue = cueBall(state);
    const dx = Math.cos(aimAngle), dy = Math.sin(aimAngle);
    let bestT = Infinity, hitBall = null;
    for (const b of state.balls) {
      if (!b.active || b.id === 0) continue;
      const rx = b.x - cue.x, ry = b.y - cue.y;
      const t = rx * dx + ry * dy;
      if (t <= 0) continue;
      const perp2 = rx * rx + ry * ry - t * t;
      const R = BALL_R * 2;
      if (perp2 < R * R) {
        const hit = t - Math.sqrt(R * R - perp2);
        if (hit < bestT) { bestT = hit; hitBall = b; }
      }
    }
    // cushion distance
    let wallT = Infinity;
    if (dx > 0) wallT = Math.min(wallT, (TABLE.right - BALL_R - cue.x) / dx);
    if (dx < 0) wallT = Math.min(wallT, (TABLE.left + BALL_R - cue.x) / dx);
    if (dy > 0) wallT = Math.min(wallT, (TABLE.bottom - BALL_R - cue.y) / dy);
    if (dy < 0) wallT = Math.min(wallT, (TABLE.top + BALL_R - cue.y) / dy);
    return { cue, dx, dy, t: Math.min(bestT, wallT), hitBall: bestT <= wallT ? hitBall : null };
  }

  function drawBall(b) {
    const g = ctx.createRadialGradient(b.x - 5, b.y - 6, 2, b.x, b.y, BALL_R + 2);
    if (b.id === 0) { g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#cfd4d1'); }
    else if (b.id > 8) { g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#d8dcd9'); }
    else { g.addColorStop(0, '#ffffffcc'); g.addColorStop(0.25, BALL_COLORS[b.id]); g.addColorStop(1, BALL_COLORS[b.id]); }
    ctx.beginPath(); ctx.arc(b.x, b.y, BALL_R, 0, Math.PI * 2);
    ctx.fillStyle = g; ctx.fill();
    ctx.save();
    ctx.beginPath(); ctx.arc(b.x, b.y, BALL_R, 0, Math.PI * 2); ctx.clip();
    if (b.id > 8) { ctx.fillStyle = BALL_COLORS[b.id]; ctx.fillRect(b.x - BALL_R, b.y - BALL_R * 0.55, BALL_R * 2, BALL_R * 1.1); }
    ctx.restore();
    ctx.beginPath(); ctx.arc(b.x, b.y, BALL_R, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 1; ctx.stroke();
    if (b.id !== 0) {
      ctx.beginPath(); ctx.arc(b.x, b.y, BALL_R * 0.58, 0, Math.PI * 2);
      ctx.fillStyle = '#fff'; ctx.fill();
      ctx.fillStyle = '#111'; ctx.font = `800 ${b.id > 9 ? 11 : 13}px system-ui`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(b.id), b.x, b.y + 0.5);
    } else {
      ctx.beginPath(); ctx.arc(b.x + 5, b.y - 4, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = '#d92b2b'; ctx.fill();
    }
    // glossy specular highlight
    const hl = ctx.createRadialGradient(b.x - 5, b.y - 7, 0.5, b.x - 5, b.y - 7, 8);
    hl.addColorStop(0, 'rgba(255,255,255,.95)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.beginPath(); ctx.ellipse(b.x - 5, b.y - 7, 6.5, 4.2, -0.6, 0, Math.PI * 2);
    ctx.fillStyle = hl; ctx.fill();
  }

  function draw() {
    const scale = canvas.width / TABLE.w;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    // city-table rails with grain + accent pinstripe (original 8 Ball Red look)
    const theme = currentTheme();
    const wood = ctx.createLinearGradient(0, 0, TABLE.w, TABLE.h);
    wood.addColorStop(0, theme.rail[0]); wood.addColorStop(0.35, theme.rail[1]);
    wood.addColorStop(0.65, theme.rail[2]); wood.addColorStop(1, theme.rail[3]);
    ctx.fillStyle = wood;
    ctx.beginPath(); ctx.roundRect(0, 0, TABLE.w, TABLE.h, 38); ctx.fill();
    ctx.save();
    ctx.beginPath(); ctx.roundRect(0, 0, TABLE.w, TABLE.h, 38); ctx.clip();
    ctx.strokeStyle = 'rgba(255,170,90,.10)'; ctx.lineWidth = 2;
    for (let i = 0; i < 26; i++) { // wood grain streaks
      const y = (i * 67) % TABLE.h, wob = Math.sin(i * 2.7) * 9;
      ctx.beginPath(); ctx.moveTo(-20, y);
      ctx.bezierCurveTo(300, y + wob, 700, y - wob, TABLE.w + 20, y + wob / 2); ctx.stroke();
    }
    const sheen = ctx.createLinearGradient(0, 0, 0, TABLE.h);
    sheen.addColorStop(0, 'rgba(255,255,255,.14)'); sheen.addColorStop(0.25, 'rgba(255,255,255,0)');
    sheen.addColorStop(1, 'rgba(0,0,0,.35)');
    ctx.fillStyle = sheen; ctx.fillRect(0, 0, TABLE.w, TABLE.h);
    ctx.restore();
    ctx.strokeStyle = theme.accent; ctx.globalAlpha = 0.8; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(7, 7, TABLE.w - 14, TABLE.h - 14, 32); ctx.stroke();
    ctx.globalAlpha = 1;
    // city felt with vignette + centre emblem
    const felt = ctx.createRadialGradient(TABLE.cx, TABLE.cy, 60, TABLE.cx, TABLE.cy, 640);
    felt.addColorStop(0, theme.felt[0]); felt.addColorStop(0.55, theme.felt[1]); felt.addColorStop(1, theme.felt[2]);
    ctx.fillStyle = felt;
    ctx.beginPath(); ctx.roundRect(TABLE.left - 26, TABLE.top - 26,
      TABLE.right - TABLE.left + 52, TABLE.bottom - TABLE.top + 52, 22); ctx.fill();
    ctx.save();
    ctx.beginPath(); ctx.roundRect(TABLE.left - 26, TABLE.top - 26,
      TABLE.right - TABLE.left + 52, TABLE.bottom - TABLE.top + 52, 22); ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,.045)'; ctx.lineWidth = 1;
    for (let x = TABLE.left - 20; x < TABLE.right + 20; x += 7) {
      ctx.beginPath(); ctx.moveTo(x, TABLE.top - 26); ctx.lineTo(x + 14, TABLE.bottom + 26); ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(TABLE.cx, TABLE.cy, 86, 0, Math.PI * 2);
    ctx.strokeStyle = theme.accent; ctx.globalAlpha = 0.28; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = theme.accent; ctx.globalAlpha = 0.22;
    ctx.font = '900 ' + (theme.emblem.length > 2 ? 40 : theme.emblem.length > 1 ? 52 : 64) + 'px system-ui';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(theme.emblem, TABLE.cx, TABLE.cy - 8);
    ctx.globalAlpha = 0.30; ctx.font = '800 17px system-ui';
    ctx.fillText(theme.name.toUpperCase(), TABLE.cx, TABLE.cy + 42);
    ctx.globalAlpha = 1;
    const vig = ctx.createRadialGradient(TABLE.cx, TABLE.cy, 240, TABLE.cx, TABLE.cy, 640);
    vig.addColorStop(0, 'rgba(0,0,0,0)'); vig.addColorStop(1, 'rgba(0,0,0,.42)');
    ctx.fillStyle = vig; ctx.fillRect(0, 0, TABLE.w, TABLE.h);
    ctx.restore();
    // cushion faces
    ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.roundRect(TABLE.left - 24, TABLE.top - 24,
      TABLE.right - TABLE.left + 48, TABLE.bottom - TABLE.top + 48, 20); ctx.stroke();
    ctx.strokeStyle = theme.glow; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(TABLE.left - 20, TABLE.top - 20,
      TABLE.right - TABLE.left + 40, TABLE.bottom - TABLE.top + 40, 18); ctx.stroke();
    // head string + spots
    ctx.strokeStyle = 'rgba(255,233,187,.4)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(338, TABLE.top); ctx.lineTo(338, TABLE.bottom); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.5)';
    for (const [x, y] of [[262, TABLE.cy], [712, TABLE.cy], [TABLE.cx, TABLE.cy]]) {
      ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
    }
    // diamonds
    ctx.fillStyle = theme.diamond;
    for (let i = 1; i < 8; i++) {
      if (i === 4) continue;
      const x = TABLE.left + (TABLE.right - TABLE.left) * i / 8;
      for (const y of [30, TABLE.h - 30]) {
        ctx.save(); ctx.translate(x, y); ctx.rotate(Math.PI / 4); ctx.fillRect(-5, -5, 10, 10); ctx.restore();
      }
    }
    for (let i = 1; i < 4; i++) {
      const y = TABLE.top + (TABLE.bottom - TABLE.top) * i / 4;
      for (const x of [30, TABLE.w - 30]) {
        ctx.save(); ctx.translate(x, y); ctx.rotate(Math.PI / 4); ctx.fillRect(-5, -5, 10, 10); ctx.restore();
      }
    }
    // pockets
    for (const p of POCKETS) {
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r + 9, 0, Math.PI * 2);
      ctx.fillStyle = '#12060a'; ctx.fill();
      ctx.strokeStyle = theme.accent; ctx.globalAlpha = 0.85; ctx.lineWidth = 3; ctx.stroke(); ctx.globalAlpha = 1;
      const pg = ctx.createRadialGradient(p.x - 4, p.y - 5, 2, p.x, p.y, p.r + 4);
      pg.addColorStop(0, '#2a2a2e'); pg.addColorStop(0.45, '#050505'); pg.addColorStop(1, '#000');
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r + 4, 0, Math.PI * 2); ctx.fillStyle = pg; ctx.fill();
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r - 5, Math.PI * 0.15, Math.PI * 0.85);
      ctx.strokeStyle = 'rgba(255,255,255,.16)'; ctx.lineWidth = 3; ctx.stroke();
    }

    const showAim = state.phase === 'aim' && (humanTurn() || guestAim);
    if (showAim) {
      const guide = aimGuide();
      const ex = guide.cue.x + guide.dx * guide.t, ey = guide.cue.y + guide.dy * guide.t;
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 2.5; ctx.setLineDash([9, 8]);
      ctx.beginPath();
      ctx.moveTo(guide.cue.x + guide.dx * (BALL_R + 3), guide.cue.y + guide.dy * (BALL_R + 3));
      ctx.lineTo(ex, ey); ctx.stroke();
      ctx.setLineDash([]);
      if (guide.hitBall) {
        ctx.beginPath(); ctx.arc(ex, ey, BALL_R, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.stroke();
        const tx = guide.hitBall.x - ex, ty = guide.hitBall.y - ey;
        const tl = Math.hypot(tx, ty) || 1;
        ctx.strokeStyle = 'rgba(251,191,36,.95)'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(guide.hitBall.x, guide.hitBall.y);
        ctx.lineTo(guide.hitBall.x + tx / tl * 64, guide.hitBall.y + ty / tl * 64); ctx.stroke();
      }
      // detailed cue stick; pull-back grows with power, lunges on strike
      let pull = 22 + power * 0.6;
      if (striking) {
        const t = clamp((performance.now() - striking.start) / 170, 0, 1);
        pull = pull * (1 - t * t) + 2;
      }
      const at = (d) => [guide.cue.x - guide.dx * d, guide.cue.y - guide.dy * d];
      const seg = (d1, d2, width, style) => {
        const [x1, y1] = at(d1), [x2, y2] = at(d2);
        ctx.strokeStyle = style; ctx.lineWidth = width; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      };
      const base = BALL_R + pull;
      seg(base + 6, base + 330, 13, 'rgba(0,0,0,.35)');            // shadow
      seg(base, base + 12, 8, '#7ec8e3');                          // tip
      seg(base + 10, base + 26, 9, '#f5efe0');                     // ferrule
      const shaft = ctx.createLinearGradient(...at(base + 24), ...at(base + 210));
      shaft.addColorStop(0, '#f0d2a0'); shaft.addColorStop(1, '#c08b4e');
      seg(base + 24, base + 210, 10, shaft);                       // shaft
      seg(base + 210, base + 222, 12, '#f2b705');                  // gold ring
      seg(base + 222, base + 310, 13, '#2b0a12');                  // wrap
      for (let d = base + 232; d < base + 306; d += 13) seg(d, d + 5, 13.5, '#d90429');
      seg(base + 310, base + 326, 13, '#12060a');                  // butt cap
      ctx.restore();
    }
    if (state.phase === 'ballInHand') {
      const cue = cueBall(state);
      ctx.save();
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 3; ctx.setLineDash([6, 6]);
      ctx.beginPath(); ctx.arc(cue.x, cue.y, BALL_R + 8, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
    // shadows then balls
    for (const b of state.balls) {
      if (!b.active) continue;
      ctx.beginPath(); ctx.ellipse(b.x + 3, b.y + 5, BALL_R, BALL_R * 0.82, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,.28)'; ctx.fill();
    }
    for (const b of state.balls) if (b.active) drawBall(b);
    // juice: pocket rings + impact flashes
    const now = performance.now();
    effects = effects.filter(e => now - e.t < e.life);
    for (const e of effects) {
      const k = (now - e.t) / e.life;
      ctx.save();
      ctx.globalAlpha = (1 - k) * 0.9;
      ctx.strokeStyle = e.color; ctx.lineWidth = 4 * (1 - k) + 1;
      ctx.beginPath(); ctx.arc(e.x, e.y, 10 + k * e.size, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
  }

  // ----- game loop -----
  let lastTs = 0, accumulator = 0;
  function frame(ts) {
    requestAnimationFrame(frame);
    const dt = Math.min((ts - lastTs) / 1000 || 0, 0.05);
    lastTs = ts;
    if (state.phase === 'moving') {
      accumulator += dt;
      const step = 1 / 240;
      let guard = 0;
      while (accumulator >= step && guard++ < 40) {
        const events = [];
        stepPhysics(state, step, events);
        for (const e of events) {
          if (e.type === 'click' && e.strength > 0.03) {
            sndClick(e.strength);
            if (e.strength > 0.45 && effects.length < 14)
              effects.push({ x: e.x, y: e.y, t: performance.now(), life: 320, size: 34, color: '#ffd97a' });
          }
          else if (e.type === 'pocket') {
            sndPocket();
            effects.push({ x: e.x, y: e.y, t: performance.now(), life: 620, size: 58, color: e.id === 0 ? '#ffffff' : '#ff4d63' });
          }
          else if (e.type === 'rail') sndRail();
        }
        accumulator -= step;
        if (!ballsMoving(state)) break;
      }
      if (!ballsMoving(state) && state.phase === 'moving') onShotSettled();
    }
    // visual turn timer (30s, no penalty — just a gentle guide)
    const elapsed = (Date.now() - turnStartedAt) / 30000;
    for (const pl of [0, 1]) {
      const el = $('timer' + pl);
      if (el) el.style.width = (state.turn === pl && state.phase !== 'gameOver' && state.phase !== 'moving')
        ? Math.min(100, elapsed * 100) + '%' : '0%';
    }
    draw();
  }

  function onShotSettled() {
    const result = evaluateShot(state);
    if (result.type === 'gameOver') {
      scores[state.winner]++;
      lifetime.games++;
      const myIndex = (mode === 'online' && onlineRole === 'guest') ? 1 : 0;
      if (state.winner === myIndex) lifetime.wins++;
      saveLifetime(); syncMenuStats();
    }
    guestAim = null;
    if (state.phase === 'aim') resetAimToRack();
    updateUI();
    if (mode === 'online' && onlineRole === 'host' && onlineConnected) broadcastState();
    maybeAITurn();
  }

  function doShoot(angle, pow, sp) {
    if (state.phase !== 'aim' || striking) return;
    const useSpin = sp || spin;
    if (mode === 'online' && onlineRole === 'host' && onlineConnected) {
      const cue = cueBall(state);
      send({ type: 'shot', angle, power: pow, spinX: useSpin.x, spinY: useSpin.y, cueX: cue.x, cueY: cue.y, tableId: state.tableId });
    }
    striking = { start: performance.now() };
    updateUI();
    setTimeout(() => {
      striking = null;
      if (state.phase === 'aim') shoot(state, angle, pow, useSpin);
      spin = { x: 0, y: 0 }; syncSpinUI();
      updateUI();
    }, 175);
  }

  // ----- input -----
  function canvasPoint(ev) {
    const r = canvas.getBoundingClientRect();
    return { x: (ev.clientX - r.left) / r.width * TABLE.w,
             y: (ev.clientY - r.top) / r.height * TABLE.h };
  }
  let dragging = false;
  canvas.addEventListener('pointerdown', (ev) => {
    if (!humanTurn()) return;
    dragging = true;
    canvas.setPointerCapture(ev.pointerId);
    handleDrag(ev);
  });
  canvas.addEventListener('pointermove', (ev) => { if (dragging) handleDrag(ev); });
  canvas.addEventListener('pointerup', () => { dragging = false; });
  canvas.addEventListener('pointercancel', () => { dragging = false; });
  function handleDrag(ev) {
    const p = canvasPoint(ev);
    if (state.phase === 'ballInHand') {
      const x = clamp(p.x, TABLE.left + BALL_R, TABLE.right - BALL_R);
      const y = clamp(p.y, TABLE.top + BALL_R, TABLE.bottom - BALL_R);
      if (validCueSpot(state, x, y)) { const c = cueBall(state); c.x = x; c.y = y; c.active = true; }
    } else if (state.phase === 'aim') {
      const cue = cueBall(state);
      if (Math.hypot(p.x - cue.x, p.y - cue.y) > 12) {
        aimAngle = Math.atan2(p.y - cue.y, p.x - cue.x);
        sendAimThrottled();
      }
    }
  }
  function sendAimThrottled() {
    if (mode !== 'online' || !onlineConnected) return;
    const now = Date.now();
    if (now - lastAimSent < 120) return;
    lastAimSent = now;
    send({ type: 'aim', angle: aimAngle, power, spinX: spin.x, spinY: spin.y });
  }
  const fineAim = (deg) => {
    if (state.phase !== 'aim' || !humanTurn()) return;
    aimAngle += deg * Math.PI / 180;
    sendAimThrottled();
  };
  let fineTimer = null;
  const holdFine = (btn, deg) => {
    const start = (e) => { e.preventDefault(); fineAim(deg);
      clearInterval(fineTimer); fineTimer = setInterval(() => fineAim(deg), 90); };
    const stop = () => clearInterval(fineTimer);
    btn.addEventListener('pointerdown', start);
    btn.addEventListener('pointerup', stop);
    btn.addEventListener('pointerleave', stop);
  };
  holdFine($('aimLeft'), -0.18);
  holdFine($('aimRight'), 0.18);

  // vertical power bar: drag up/down (foolproof: SHOOT button still fires)
  const powerBar = $('powerBar');
  let powerDragging = false;
  const setPowerFromEvent = (ev) => {
    const r = powerBar.getBoundingClientRect();
    power = clamp(Math.round((1 - (ev.clientY - r.top) / r.height) * 100), 5, 100);
    syncPowerUI(); sendAimThrottled();
  };
  powerBar.addEventListener('pointerdown', (ev) => {
    if (!humanTurn() || state.phase !== 'aim') return;
    powerDragging = true; powerBar.setPointerCapture(ev.pointerId); setPowerFromEvent(ev);
  });
  powerBar.addEventListener('pointermove', (ev) => { if (powerDragging) setPowerFromEvent(ev); });
  powerBar.addEventListener('pointerup', () => { powerDragging = false; });
  powerBar.addEventListener('pointercancel', () => { powerDragging = false; });
  powerBar.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') {
      ev.preventDefault();
      power = clamp(power + (ev.key === 'ArrowUp' ? 5 : -5), 5, 100);
      syncPowerUI(); sendAimThrottled();
    }
  });
  // spin / english widget: drag the dot on the cue ball
  const spinBall = $('spinBall');
  let spinDragging = false;
  const setSpinFromEvent = (ev) => {
    const r = spinBall.getBoundingClientRect();
    let x = ((ev.clientX - r.left) / r.width - 0.5) / 0.36;
    let y = (0.5 - (ev.clientY - r.top) / r.height) / 0.36;
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    spin = { x: clamp(x, -1, 1), y: clamp(y, -1, 1) };
    syncSpinUI(); sendAimThrottled();
  };
  spinBall.addEventListener('pointerdown', (ev) => {
    if (!humanTurn() || state.phase !== 'aim') return;
    spinDragging = true; spinBall.setPointerCapture(ev.pointerId); setSpinFromEvent(ev);
  });
  spinBall.addEventListener('pointermove', (ev) => { if (spinDragging) setSpinFromEvent(ev); });
  spinBall.addEventListener('pointerup', () => { spinDragging = false; });
  spinBall.addEventListener('pointercancel', () => { spinDragging = false; });
  $('spinReset').addEventListener('click', () => { spin = { x: 0, y: 0 }; syncSpinUI(); sendAimThrottled(); });
  $('shootBtn').addEventListener('click', () => {
    if (state.phase !== 'aim' || !humanTurn()) return;
    if (mode === 'online' && onlineRole === 'guest') {
      if (!onlineConnected) { setOnlineStatus('Not connected — join a room first. Local modes still work.'); return; }
      send({ type: 'shoot', angle: aimAngle, power, spinX: spin.x, spinY: spin.y });
      guestShotSent = true; updateUI(); // host broadcasts the shot/state back
    } else doShoot(aimAngle, power);
  });
  $('placeBtn').addEventListener('click', () => {
    if (state.phase !== 'ballInHand' || !humanTurn()) return;
    const cue = cueBall(state);
    if (!validCueSpot(state, cue.x, cue.y)) {
      const spot = findFreeCueSpot(state); cue.x = spot.x; cue.y = spot.y;
    }
    if (mode === 'online' && onlineRole === 'guest') {
      send({ type: 'place', x: cue.x, y: cue.y });
      state.phase = 'aim'; resetAimToRack(); updateUI();
    } else {
      state.phase = 'aim'; resetAimToRack(); updateUI();
      if (mode === 'online' && onlineRole === 'host' && onlineConnected) broadcastState();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (e.key === 'ArrowLeft') fineAim(-0.18);
    else if (e.key === 'ArrowRight') fineAim(0.18);
    else if (e.key === ' ' && state.phase === 'aim' && humanTurn()) { e.preventDefault(); $('shootBtn').click(); }
  });

  $('muteBtn').addEventListener('click', () => {
    muted = !muted;
    $('muteBtn').textContent = muted ? '🔇' : '🔊';
    $('muteBtn').setAttribute('aria-pressed', String(muted));
  });
  // home menu: mode cards + PLAY
  document.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      mode = btn.dataset.mode;
      document.querySelectorAll('.mode-btn').forEach((b) => {
        b.classList.toggle('selected', b === btn);
        b.setAttribute('aria-checked', String(b === btn));
      });
      if (mode === 'ai' && $('name1').value === 'Player 2') $('name1').value = 'Computer';
      if (mode === 'local' && $('name1').value === 'Computer') $('name1').value = 'Player 2';
    });
  });
  function showGame() {
    $('menuScreen').classList.add('hidden');
    $('gameScreen').classList.remove('hidden');
    resize();
  }
  function showMenu() {
    $('gameScreen').classList.add('hidden');
    $('menuScreen').classList.remove('hidden');
    syncMenuStats();
  }
  $('playBtn').addEventListener('click', () => {
    if (mode !== 'online') onlineRole = null;
    showGame();
    newGame(false);
    if (mode === 'online' && typeof Peer === 'undefined')
      setOnlineStatus('Online library could not load (no internet/CDN blocked). Local modes still work — try again when online.');
  });
  $('homeBtn').addEventListener('click', showMenu);
  $('winMenuBtn').addEventListener('click', showMenu);
  $('winRematchBtn').addEventListener('click', () => $('rematchBtn').click());
  $('newGameBtn').addEventListener('click', () => newGame(false));
  $('rematchBtn').addEventListener('click', () => {
    if (mode === 'online' && onlineRole === 'guest') {
      setOnlineStatus('Ask the room host to start the rematch.');
      return;
    }
    newGame(true);
  });
  for (const id of ['name0', 'name1']) $(id).addEventListener('change', () => newGame(true));

  // ----- simple AI -----
  function pathClear(from, to, ignoreIds) {
    for (const b of state.balls) {
      if (!b.active || ignoreIds.includes(b.id)) continue;
      const vx = to.x - from.x, vy = to.y - from.y;
      const len2 = vx * vx + vy * vy || 1;
      let t = ((b.x - from.x) * vx + (b.y - from.y) * vy) / len2;
      t = clamp(t, 0, 1);
      const px = from.x + vx * t, py = from.y + vy * t;
      if (Math.hypot(b.x - px, b.y - py) < BALL_R * 2 - 2) return false;
    }
    return true;
  }
  function aiChooseShot() {
    const ai = aiParamsFor(difficulty);
    const cue = cueBall(state);
    const me = 1;
    let targets;
    if (!state.groups[me]) targets = state.balls.filter(b => b.active && b.id !== 0 && b.id !== 8);
    else if (remainingOf(state, me).length === 0) targets = state.balls.filter(b => b.active && b.id === 8);
    else targets = state.balls.filter(b => b.active && groupOf(b.id) === state.groups[me]);
    let best = null;
    for (const t of targets) {
      for (const p of POCKETS) {
        const ux = (p.x - t.x), uy = (p.y - t.y);
        const ul = Math.hypot(ux, uy) || 1;
        const ghost = { x: t.x - ux / ul * BALL_R * 2, y: t.y - uy / ul * BALL_R * 2 };
        if (ghost.x < TABLE.left + BALL_R || ghost.x > TABLE.right - BALL_R ||
            ghost.y < TABLE.top + BALL_R || ghost.y > TABLE.bottom - BALL_R) continue;
        const cueDist = dist(cue, ghost), ballDist = ul;
        const cut = Math.abs(Math.atan2(ghost.y - cue.y, ghost.x - cue.x) -
                             Math.atan2(p.y - t.y, p.x - t.x));
        const cutNorm = Math.min(cut, Math.PI * 2 - cut);
        if (cutNorm > ai.cutLimit) continue; // too thin for this difficulty
        if (!pathClear(cue, ghost, [0, t.id])) continue;
        if (!pathClear(t, p, [0, t.id])) continue;
        const score = cueDist + ballDist * 1.2 + cutNorm * 320;
        if (!best || score < best.score)
          best = { score, angle: Math.atan2(ghost.y - cue.y, ghost.x - cue.x),
                   power: clamp(30 + (cueDist + ballDist) / 16, 34, 88) };
      }
    }
    if (!best && targets.length) { // safety: roll toward nearest legal ball
      const t = targets.sort((a, b) => dist(cue, a) - dist(cue, b))[0];
      best = { angle: Math.atan2(t.y - cue.y, t.x - cue.x), power: 42 };
    }
    if (!best) best = { angle: 0, power: 50 };
    best.angle += (Math.random() + Math.random() - 1) * ai.error; // difficulty aim error
    best.power = clamp(best.power + (Math.random() * 2 - 1) * ai.powerJitter, 18, 96);
    if (state.isBreak) { best.angle = Math.atan2(TABLE.cy - cue.y, 712 - cue.x) + (Math.random() - 0.5) * 0.03; best.power = 92; }
    return best;
  }
  function maybeAITurn() {
    clearTimeout(aiTimer);
    if (mode !== 'ai' || state.turn !== 1 || state.phase === 'gameOver' || state.phase === 'moving') return;
    aiTimer = setTimeout(() => {
      if (mode !== 'ai' || state.turn !== 1) return;
      if (state.phase === 'ballInHand') {
        const spot = findFreeCueSpot(state);
        const cue = cueBall(state); cue.x = spot.x; cue.y = spot.y; cue.active = true;
        state.phase = 'aim'; updateUI();
        aiTimer = setTimeout(maybeAITurn, 650);
        return;
      }
      if (state.phase === 'aim') {
        const shot = aiChooseShot();
        aimAngle = shot.angle; power = shot.power;
        syncPowerUI();
        updateUI();
        aiTimer = setTimeout(() => { if (mode === 'ai' && state.turn === 1 && state.phase === 'aim') doShoot(aimAngle, power); }, 750);
      }
    }, 900);
  }

  // ----- online beta (PeerJS, host authoritative) -----
  const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const makeCode = () => Array.from({ length: 6 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
  const peerIdFor = (code) => 'pool-friends-' + code.toLowerCase();
  function send(msg) {
    try { if (conn && conn.open) conn.send(msg); } catch (e) { /* handled by status */ }
  }
  function broadcastState() { send({ type: 'state', state: serializeState(state), scores }); }

  function peerUnavailable() {
    if (typeof Peer === 'undefined') {
      setOnlineStatus('Online library could not load (CDN/internet blocked). Local modes still work.');
      return true;
    }
    return false;
  }
  function setupConnection(c) {
    conn = c;
    c.on('open', () => {
      onlineConnected = true;
      if (onlineRole === 'guest') {
        send({ type: 'hello', name: $('name0').value.trim() || 'Player 2' });
        setOnlineStatus('Connected! Waiting for the host to start…');
      } else {
        setOnlineStatus('Friend connected! You break — place the cue ball and shoot.');
      }
      updateUI();
    });
    c.on('data', (msg) => { if (validateMessage(msg)) handleOnlineMessage(msg); });
    c.on('close', () => {
      onlineConnected = false;
      setOnlineStatus('Connection closed. You can keep playing locally, or create/join a room again.');
      updateUI();
    });
    c.on('error', () => setOnlineStatus('Connection problem. Some networks block direct phone-to-phone play — local modes still work.'));
  }
  function handleOnlineMessage(msg) {
    if (onlineRole === 'host') {
      if (msg.type === 'hello') {
        state.names[1] = msg.name.slice(0, 16) || 'Friend';
        $('name1').value = state.names[1];
        send({ type: 'welcome', name: state.names[0], tableId: state.tableId });
        broadcastState(); updateUI();
      } else if (state.turn !== 1) {
        return; // guest intents only on guest's turn
      } else if (msg.type === 'aim' && state.phase === 'aim') {
        guestAim = { angle: msg.angle, power: msg.power };
        aimAngle = msg.angle; power = msg.power; spin = spinFromMsg(msg);
        syncPowerUI(); syncSpinUI();
        updateUI();
      } else if (msg.type === 'place' && state.phase === 'ballInHand') {
        if (validCueSpot(state, msg.x, msg.y)) {
          const cue = cueBall(state); cue.x = msg.x; cue.y = msg.y; cue.active = true;
          state.phase = 'aim'; resetAimToRack(); updateUI(); broadcastState();
        }
      } else if (msg.type === 'shoot' && state.phase === 'aim') {
        doShoot(msg.angle, msg.power, spinFromMsg(msg)); // broadcasts 'shot', state on settle
      }
    } else if (onlineRole === 'guest') {
      if (msg.type === 'welcome') {
        state.names[0] = msg.name.slice(0, 16) || 'Host';
        if (validTableId(msg.tableId)) { state.tableId = msg.tableId; selectedTableId = msg.tableId; syncTablePicker(); }
        setOnlineStatus('Connected to host. Host breaks first.');
      } else if (msg.type === 'shot' && state.phase !== 'moving') {
        guestShotSent = false;
        if (validTableId(msg.tableId)) state.tableId = msg.tableId;
        const cue = cueBall(state); cue.x = msg.cueX; cue.y = msg.cueY; cue.active = true;
        aimAngle = msg.angle; power = msg.power; spin = spinFromMsg(msg);
        syncPowerUI(); syncSpinUI();
        striking = { start: performance.now() };
        updateUI();
        setTimeout(() => { // simulate locally; host state reconciles on settle
          striking = null;
          if (state.phase === 'aim') shoot(state, msg.angle, msg.power, spinFromMsg(msg));
          spin = { x: 0, y: 0 }; syncSpinUI(); updateUI();
        }, 175);
      } else if (msg.type === 'state') {
        guestShotSent = false;
        const wasOver = state.phase === 'gameOver';
        applySerializedState(state, msg.state);
        if (validTableId(state.tableId)) { selectedTableId = state.tableId; syncTablePicker(); }
        if (Array.isArray(msg.scores) && msg.scores.length === 2 &&
            msg.scores.every(n => Number.isInteger(n) && n >= 0 && n < 10000)) scores = msg.scores;
        if (state.phase === 'aim') resetAimToRack();
        if (state.phase === 'gameOver' && !wasOver) setOnlineStatus('Game over — host can start a rematch.');
        updateUI();
      } else if (msg.type === 'aim') {
        aimAngle = msg.angle; power = msg.power; spin = spinFromMsg(msg);
        syncPowerUI(); syncSpinUI();
      }
    }
  }

  $('createRoomBtn').addEventListener('click', () => {
    if (peerUnavailable()) return;
    try { if (peer) peer.destroy(); } catch (e) {}
    onlineRole = 'host';
    const code = makeCode();
    setOnlineStatus('Creating room…');
    try {
      peer = new Peer(peerIdFor(code));
    } catch (e) {
      setOnlineStatus('Could not start online play on this browser. Local modes still work.');
      return;
    }
    peer.on('open', () => {
      $('roomCode').textContent = code;
      $('roomCode').classList.remove('hidden');
      setOnlineStatus('Share this code with your friend. Waiting for them to join…');
      newGame(true);
    });
    peer.on('connection', (c) => setupConnection(c));
    peer.on('error', (err) => {
      setOnlineStatus(err && err.type === 'unavailable-id'
        ? 'That room code was taken — tap Create room again.'
        : 'Online connection failed (broker/network). Local modes still work; a backend server is the reliable next step.');
    });
  });

  $('joinRoomBtn').addEventListener('click', () => {
    if (peerUnavailable()) return;
    const code = $('joinCode').value.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) { setOnlineStatus('Enter the 6-letter room code your friend shared.'); return; }
    try { if (peer) peer.destroy(); } catch (e) {}
    onlineRole = 'guest';
    setOnlineStatus('Joining room ' + code + '…');
    try {
      peer = new Peer();
    } catch (e) {
      setOnlineStatus('Could not start online play on this browser. Local modes still work.');
      return;
    }
    peer.on('open', () => setupConnection(peer.connect(peerIdFor(code), { reliable: true })));
    peer.on('error', (err) => {
      setOnlineStatus(err && err.type === 'peer-unavailable'
        ? 'Room not found — check the code and that your friend created the room.'
        : 'Online connection failed (broker/network). Local modes still work; a backend server is the reliable next step.');
    });
  });

  // menu: city table picker + difficulty (persisted)
  document.querySelectorAll('.table-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!validTableId(btn.dataset.table)) return;
      selectedTableId = btn.dataset.table;
      state.tableId = selectedTableId;
      saveSettings(); syncTablePicker(); updateUI();
    });
  });
  document.querySelectorAll('.diff-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!validDifficulty(btn.dataset.difficulty)) return;
      difficulty = btn.dataset.difficulty;
      saveSettings(); syncDifficultyUI();
    });
  });
  syncTablePicker(); syncDifficultyUI();

  // installable PWA: install prompt when the browser offers it
  let deferredInstall = null;
  window.addEventListener('beforeinstallprompt', (ev) => {
    ev.preventDefault();
    deferredInstall = ev;
    $('installBtn').classList.remove('hidden');
    $('installHint').textContent = 'Install it like an app — no Play Store needed.';
  });
  $('installBtn').addEventListener('click', async () => {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    try { await deferredInstall.userChoice; } catch (e) {}
    deferredInstall = null;
    $('installBtn').classList.add('hidden');
  });
  window.addEventListener('appinstalled', () => {
    $('installBtn').classList.add('hidden');
    $('installHint').textContent = '✅ Installed! Open 8 Ball Red from your home screen.';
  });
  // service worker (versioned cache; guarded so file:// and old browsers never crash)
  if ('serviceWorker' in navigator && /^https?:$/.test(window.location.protocol)) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js?v=3').catch(() => { /* offline cache is optional */ });
    });
  }

  // ----- init -----
  syncMenuStats(); syncPowerUI(); syncSpinUI();
  newGame(false);
  requestAnimationFrame(frame);
}
