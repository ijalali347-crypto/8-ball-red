'use strict';
/* 8 Ball Red — original design, plain JS, no build step.
   Pure game logic (rack, physics, rules, message validation) is kept
   separate from DOM code so it can be unit-tested under Node. */

// ---------- Table geometry (virtual units) ----------
// v8: wider, phone-landscape-shaped table (1120x540, was 1000x560) with
// thinner rails, so in landscape it fills ~96% of a wide phone's width at
// full height instead of ~82% — a visibly bigger table and bigger balls.
// Playfield 1016x436; all physics/pockets/rack/online coordinates derive
// from these constants, so every client on v8 stays consistent.
const TABLE = { w: 1120, h: 540, left: 52, right: 1068, top: 52, bottom: 488 };
// v16 ONE geometry: left/right/top/bottom are the CUSHION NOSE lines.
// Felt ends exactly at the nose; the cushion band runs 24 units outward
// from the nose, then 28 units of wood rail to the table edge (52 total).
// Physics rebounds when ball edge touches the nose line, and the drawing
// uses the same lines, so there is no invisible early bounce. (Before
// v16 the felt was drawn 24 units past the nose, so balls bounced a
// full cushion-width before reaching the visible wall, and the pockets
// sat on the felt extension instead of in the wall.)
TABLE.cushionW = 24; TABLE.woodW = 28; TABLE.railW = 52;
TABLE.cx = (TABLE.left + TABLE.right) / 2;   // 560
TABLE.cy = (TABLE.top + TABLE.bottom) / 2;   // 270
TABLE.cueX = 284;    // cue-ball home spot (behind the head string)
TABLE.headX = 372;   // head string: break placement must stay left of this
TABLE.apexX = 806;   // rack apex (foot spot)
const BALL_R = 15;
// v14 pockets that actually TAKE balls. Root cause of "holes not taking
// any ball": the old side-pocket capture radius was 22 (r 25 - 3) while
// the cushion clamp kept every ball centre >= 21 units from the pocket
// centre, so a side pot needed dead-centre aim within +/-6.5 units, and
// shallow corner shots bounced off the cushion before reaching capture.
// Now each pocket has a wide MOUTH (a real gap in the cushion segments),
// jaw points at the mouth edges, a generous capture radius checked
// before cushion reflection, and a gentle funnel ("hole gravity") inside
// the mouth cone so jaw hits rattle in instead of bouncing straight out.
// Centres sit in the rail, like the reference notch; mouth width is
// ~2.4 ball diameters (side); corner mouths open 68 units along each rail.
const POCKETS = [
  { x: TABLE.left - 5,  y: TABLE.top - 5,    kind: 'corner', captureR: 29, mouthHalf: 50 },
  { x: TABLE.cx,        y: TABLE.top - 13,   kind: 'side',   captureR: 28, mouthHalf: 36 },
  { x: TABLE.right + 5, y: TABLE.top - 5,    kind: 'corner', captureR: 29, mouthHalf: 50 },
  { x: TABLE.left - 5,  y: TABLE.bottom + 5,kind: 'corner', captureR: 29, mouthHalf: 50 },
  { x: TABLE.cx,        y: TABLE.bottom + 13,kind: 'side',   captureR: 28, mouthHalf: 36 },
  { x: TABLE.right + 5, y: TABLE.bottom + 5, kind: 'corner', captureR: 29, mouthHalf: 50 }
];
for (const p of POCKETS) {
  p.r = p.captureR; // compat: cue-placement exclusion, AI aim point
  // outward normal (pocket centre -> rail) and inward (toward the felt)
  const ox = p.kind === 'side' ? 0 : Math.sign(p.x - TABLE.cx);
  const oy = Math.sign(p.y - TABLE.cy);
  const ol = Math.hypot(ox, oy) || 1;
  p.outX = ox / ol; p.outY = oy / ol;
}
// v17 pocket CUTS (user reference close-up): the cushion band is cut
// with two straight angled (mitered) faces forming a trapezoid notch.
// Jaw TIPS sit exactly on the cushion nose (felt) line; each cut face
// runs outward through the 24-unit cushion band while stepping 22 units
// toward the pocket centre (42.5 deg miter), so the notch is widest at
// the felt and narrows into the rail, where the dark round hole sits
// recessed behind the nose line. Physics jaw colliders are these same
// tip points, so what you see is what the ball hits.
const JAW_R = 0; // point tip: ball edge touches the drawn tip
const CUT_RUN = 22; // along-rail step of the miter over cushionW depth
const POCKET_CUTS = POCKETS.map(p => {
  let tips, outers;
  if (p.kind === 'side') {
    const railY = p.outY < 0 ? TABLE.top : TABLE.bottom;
    tips = [{ x: p.x - p.mouthHalf, y: railY }, { x: p.x + p.mouthHalf, y: railY }];
    outers = tips.map(t => ({ x: t.x + Math.sign(p.x - t.x) * CUT_RUN,
                              y: railY + p.outY * TABLE.cushionW }));
  } else {
    const sx = Math.sign(p.x - TABLE.cx), sy = Math.sign(p.y - TABLE.cy);
    const railX = sx < 0 ? TABLE.left : TABLE.right;
    const railY = sy < 0 ? TABLE.top : TABLE.bottom;
    // tip 0 on the long rail, tip 1 on the short rail
    tips = [{ x: railX - sx * p.mouthHalf, y: railY },
            { x: railX, y: railY - sy * p.mouthHalf }];
    outers = [{ x: tips[0].x - sx * CUT_RUN, y: railY + sy * TABLE.cushionW },
              { x: railX + sx * TABLE.cushionW, y: tips[1].y - sy * CUT_RUN }];
  }
  return { tips, outers };
});
const POCKET_JAWS = [];
for (const c of POCKET_CUTS) for (const t of c.tips) POCKET_JAWS.push({ x: t.x, y: t.y });
// Slightly desaturated, cloth-realistic ball colours (v10 smoother look).
const BALL_COLORS = {
  1: '#e3b93c', 2: '#2e5296', 3: '#b83a34', 4: '#5d3a7d',
  5: '#d97a36', 6: '#1e6e52', 7: '#7a3b2e', 8: '#1b1b1e',
  9: '#e3b93c', 10: '#2e5296', 11: '#b83a34', 12: '#5d3a7d',
  13: '#d97a36', 14: '#1e6e52', 15: '#7a3b2e'
};
const groupOf = (id) => (id >= 1 && id <= 7 ? 'solids' : id >= 9 && id <= 15 ? 'stripes' : null);
const otherGroup = (g) => (g === 'solids' ? 'stripes' : 'solids');
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ---------- City tables (original UAE-themed designs, all unlocked) ----------
const TABLE_THEMES = [
  // v9 default: deep emerald-teal felt, dark walnut/black rails, gold
  // pinstripe — clearly different from the reference light-blue table.
  { id: 'crimson', name: 'Crimson Classic', emblem: '8',
    felt: ['#12806c', '#0e6b5c', '#07473c'], rail: ['#2a1d12', '#17110c', '#38271a', '#0e0a07'],
    accent: '#f2b705', diamond: '#f2b705', glow: 'rgba(120,240,205,.32)' },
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

// ---------- Changeable cues (original designs, cosmetic only) ----------
const CUES = [
  { id: 'crimson-classic', name: 'Crimson Classic', desc: 'Red wrap · gold ring',
    shaft: ['#f0d2a0', '#c08b4e'], wrap: '#2b0a12', stripe: '#d90429', ring: '#f2b705',
    ferrule: '#f5efe0', tip: '#7ec8e3', butt: '#12060a', pattern: 'bands' },
  { id: 'dubai-gold', name: 'Dubai Gold', desc: 'Gold wrap · black diamonds',
    shaft: ['#f7e3b0', '#d9a84e'], wrap: '#8a5a00', stripe: '#1c1206', ring: '#fff0bd',
    ferrule: '#fff8e6', tip: '#3a6ea5', butt: '#2a1a00', pattern: 'diamonds' },
  { id: 'marina-teal', name: 'Marina Teal', desc: 'Teal wrap · silver ring',
    shaft: ['#e8dcc0', '#b89a68'], wrap: '#07333a', stripe: '#14b8a6', ring: '#d7dde3',
    ferrule: '#eef4f2', tip: '#2563eb', butt: '#04222a', pattern: 'bands' },
  { id: 'desert-sand', name: 'Desert Sand', desc: 'Sand wrap · bronze ring',
    shaft: ['#f3dfba', '#cfa06a'], wrap: '#6b4a26', stripe: '#e8cf9a', ring: '#b57e4e',
    ferrule: '#f7ecd4', tip: '#8a5a2a', butt: '#3a2812', pattern: 'diamonds' },
  { id: 'midnight-carbon', name: 'Midnight Carbon', desc: 'Black carbon · red ring',
    shaft: ['#4a5058', '#171b20'], wrap: '#0b0d10', stripe: '#3d454f', ring: '#d90429',
    ferrule: '#d7dde3', tip: '#111827', butt: '#05070a', pattern: 'carbon' },
  { id: 'royal-emerald', name: 'Royal Emerald', desc: 'Emerald wrap · gold ring',
    shaft: ['#eed9ae', '#bd9257'], wrap: '#063d2a', stripe: '#10b981', ring: '#f2b705',
    ferrule: '#f2f7ee', tip: '#0d6b45', butt: '#03241a', pattern: 'bands' },
  { id: 'pearl-white', name: 'Pearl White', desc: 'Pearl wrap · rose ring',
    shaft: ['#faf3e6', '#d8c6a8'], wrap: '#e9e2d4', stripe: '#e0112e', ring: '#c98a9a',
    ferrule: '#ffffff', tip: '#7ec8e3', butt: '#8a7a68', pattern: 'plain' }
];
const CUE_IDS = CUES.map(c => c.id);
const validCueId = (id) => CUE_IDS.includes(id);
const cueById = (id) => CUES.find(c => c.id === id) || CUES[0];

// ---------- Aiming wheel math (fine rotation) ----------
const normalizeAngle = (a) => {
  let x = a % (Math.PI * 2);
  if (x > Math.PI) x -= Math.PI * 2;
  if (x < -Math.PI) x += Math.PI * 2;
  return x;
};
// Dragging around the wheel: pointer-angle movement maps to a much smaller
// aim change (default 0.12x) so a big thumb movement = precise adjustment.
function aimWheelDelta(prevPointerAngle, currPointerAngle, sensitivity) {
  const sens = isNum(sensitivity, 0.01, 1) ? sensitivity : 0.12;
  if (!Number.isFinite(prevPointerAngle) || !Number.isFinite(currPointerAngle)) return 0;
  return normalizeAngle(currPointerAngle - prevPointerAngle) * sens;
}

// v11 landscape layout = the user's red box: table rect x 11.5%..89.5%,
// y 14.5%..99% of the viewport. Left SHOOT column, right Spin/Cue/AIM
// column and top player bar live fully in the margins outside that box.
// The logical table is letterboxed inside the box preserving aspect, so
// all 6 pockets stay inside it and no HUD section overlaps the table.
function layoutSections(cssW, cssH) {
  const topH = cssH * 0.145, leftW = cssW * 0.115, rightW = cssW * 0.105;
  const bottom = cssH * 0.01;
  const box = { x: leftW, y: topH, w: Math.max(0, cssW - leftW - rightW),
                h: Math.max(0, cssH - topH - bottom) };
  const scale = Math.min(box.w / TABLE.w, box.h / TABLE.h);
  const tw = TABLE.w * scale, th = TABLE.h * scale;
  const table = { x: box.x + (box.w - tw) / 2, y: box.y + (box.h - th) / 2,
                  w: tw, h: th };
  return { top: { x: 0, y: 0, w: cssW, h: topH }, table, box,
           left: { x: 0, y: topH, w: leftW, h: cssH - topH },
           right: { x: cssW - rightW, y: topH, w: rightW, h: cssH - topH } };
}
// Spin disc: pointer position -> english value, clamped to the unit circle.
// Pure helper so the drag math is unit-testable without a browser.
function spinFromPoint(clientX, clientY, rect) {
  if (!rect || !rect.width || !rect.height) return { x: 0, y: 0 };
  let x = ((clientX - rect.left) / rect.width - 0.5) / 0.36;
  let y = (0.5 - (clientY - rect.top) / rect.height) / 0.36;
  const len = Math.hypot(x, y);
  if (len > 1) { x /= len; y /= len; }
  return { x: clamp(x, -1, 1), y: clamp(y, -1, 1) };
}
function spinLabel(sp) {
  if (!sp || Math.hypot(sp.x, sp.y) < 0.12) return 'Centre';
  const v = sp.y > 0.35 ? 'Follow' : sp.y < -0.35 ? 'Draw' : '';
  const h = sp.x > 0.35 ? 'Right' : sp.x < -0.35 ? 'Left' : '';
  return [v, h].filter(Boolean).join(' + ') || 'Centre';
}
// Vertical fine-aim ruler (landscape right column): drag dy px -> aim delta.
function fineAimRulerDelta(dyPx) {
  return (Number.isFinite(dyPx) ? dyPx : 0) * 0.0006;
}

// ---------- Real rolling balls: 3D orientation + angular velocity ----------
// Coordinates: x right, y down (table plane), z out of the felt toward the
// viewer. A ball rolling without slipping has angular velocity
//   omega = (-vy, vx, 0) / R
// so the top of the ball moves with the ball and the contact point is still.
// Each ball carries a unit quaternion `orient` (ball-local -> world) and an
// angular velocity vector `angVel` (rad/s). Rendering projects the stripe
// band / number spots / cue dots from this orientation, so balls visibly
// roll and spin like real balls instead of sliding with a fixed picture.
const SETTLE_ANGULAR = 0.35;   // rad/s below which spin counts as finished
const SETTLE_TIMEOUT = 25;     // s hard safety so a shot can never soft-lock
const quatIdentity = () => ({ w: 1, x: 0, y: 0, z: 0 });
function quatNormalize(q) {
  const n = Math.hypot(q.w, q.x, q.y, q.z) || 1;
  q.w /= n; q.x /= n; q.y /= n; q.z /= n;
  return q;
}
function quatMultiply(a, b) { // a after b (world-frame premultiply: a ⊗ b)
  return {
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w
  };
}
function quatFromAxisAngle(ax, ay, az, angle) {
  const len = Math.hypot(ax, ay, az);
  if (!len || !angle) return quatIdentity();
  const s = Math.sin(angle / 2) / len;
  return { w: Math.cos(angle / 2), x: ax * s, y: ay * s, z: az * s };
}
function quatRotate(q, v) { // rotate vector v by unit quaternion q
  const { w, x, y, z } = q;
  const ix =  w * v.x + y * v.z - z * v.y;
  const iy =  w * v.y + z * v.x - x * v.z;
  const iz =  w * v.z + x * v.y - y * v.x;
  const iw = -x * v.x - y * v.y - z * v.z;
  return {
    x: ix * w + iw * -x + iy * -z - iz * -y,
    y: iy * w + iw * -y + iz * -x - ix * -z,
    z: iz * w + iw * -z + ix * -y - iy * -x
  };
}
// Deterministic varied starting orientations so the rack looks natural.
function initialOrientation(id) {
  if (id === 0) return quatFromAxisAngle(0, 1, 0, 0.6);
  let q = quatFromAxisAngle(0, 1, 0, id * 0.83);
  q = quatMultiply(quatFromAxisAngle(1, 0, 0, Math.sin(id * 2.39) * 0.9), q);
  q = quatMultiply(quatFromAxisAngle(0, 0, 1, Math.cos(id * 1.71) * 0.7), q);
  return quatNormalize(q);
}
const rollAngularVelocity = (vx, vy) => ({ x: -vy / BALL_R, y: vx / BALL_R, z: 0 });
const angularSpeed = (b) => (b && b.angVel) ? Math.hypot(b.angVel.x, b.angVel.y, b.angVel.z) : 0;
function ensureBallSpin(b) {
  if (!b.orient) b.orient = initialOrientation(b.id || 0);
  if (!b.angVel) b.angVel = { x: 0, y: 0, z: 0 };
  return b;
}
// Advance one ball's spin/roll for dt. While it travels, angular velocity
// grips toward true rolling (cue-ball english blends in, side spin decays);
// once it stops travelling, any remaining spin visibly spins down in place.

// ---------- Ball surface projection (v12 number/stripe fix) ----------
// A real ball has the number spot printed on BOTH poles (+x and -x), but
// only the pole facing the viewer can ever be seen. v11 drew both poles
// with a low z threshold and no clipping, so near the limb the spot
// ellipse stuck out past the silhouette and read as a doubled/mirrored
// number. Now: pick the single front pole, cull it below z=0.28, squash
// it along the radial direction, clip everything to the ball circle, and
// orient the number from a proper (right, up, pole) frame so the digit
// is never mirrored (determinant > 0 whenever the spot is visible).
function numberSpotProjection(orient) {
  const poles = [1, -1].map(sign => {
    const p = quatRotate(orient, { x: sign, y: 0, z: 0 });
    return { sign, p };
  });
  const front = poles[0].p.z >= poles[1].p.z ? poles[0] : poles[1];
  const P = front.p;
  if (P.z < 0.28) return null; // spot on/near the limb: not visible
  const U = quatRotate(orient, { x: 0, y: -1, z: 0 });        // number "up"
  const R = quatRotate(orient, { x: 0, y: 0, z: -front.sign }); // number "right" = P x U
  const radial = Math.hypot(P.x, P.y);
  const k = 0.62 + 0.38 * P.z; // spot centre pulled in from the limb
  return {
    sign: front.sign, z: P.z,
    cx: P.x * k, cy: P.y * k,                       // unit-disc centre offset
    rx: 0.52 * P.z, ry: 0.50,                       // radial / tangential radii (unit)
    angle: radial > 1e-6 ? Math.atan2(P.y, P.x) : 0,
    textAngle: Math.atan2(R.y, R.x),
    // canvas text axes: right=(R.x,R.y), down=(-U.x,-U.y); det>0 = not mirrored
    determinant: R.x * (-U.y) - R.y * (-U.x),
    alpha: clamp((P.z - 0.28) / 0.22, 0, 1)
  };
}
// Stripe band as scanline rows on the unit disc: a surface point
// (x, y, sqrt(1-x^2-y^2)) is in the band when |A . point| <= 0.55, where
// A is the ball-local +y axis in world space. v11 filled the polygon
// between the two full boundary circles (front AND back), which collapsed
// to two thin lines when the band was edge-on. Rows give one smooth
// filled band with white caps in every orientation.
function stripeBandRows(orient) {
  const A = quatRotate(orient, { x: 0, y: 1, z: 0 });
  const edge = 0.55, rows = [], step = 0.045;
  for (let y = -1 + step / 2; y < 1; y += step) {
    const xmax = Math.sqrt(Math.max(0, 1 - y * y));
    const intervals = [];
    let start = null;
    for (let x = -xmax; x <= xmax + 1e-9; x += 0.02) {
      const z = Math.sqrt(Math.max(0, 1 - x * x - y * y));
      const inside = Math.abs(A.x * x + A.y * y + A.z * z) <= edge;
      if (inside && start === null) start = x;
      if (!inside && start !== null) { intervals.push([start, x - 0.02]); start = null; }
    }
    if (start !== null) intervals.push([start, xmax]);
    if (intervals.length) rows.push({ y, h: step, intervals });
  }
  return rows;
}
// Pocket visuals (v17 cut): dark round hole recessed in the rail
// behind the nose line, revealed through the trapezoid cushion cut.
// Side: visual centre 20 behind the nose, r26 (1.73x ball R) so the
// lower arc dips only 6 units past the nose between the jaw tips.
// Corner: visual centre 9,9 past the corner, r31 (2.07x ball R), arc
// cutting the felt corner. Capture centres stay as physics defines;
// the few units of visual offset are invisible in the drop animation.
// No seat/ring blob on the felt.
const POCKET_VISUAL = POCKETS.map((p, i) => {
  const sx = p.kind === 'side' ? 0 : Math.sign(p.x - TABLE.cx);
  const sy = Math.sign(p.y - TABLE.cy);
  return {
    x: p.x, y: p.y, kind: p.kind, mouthHalf: p.mouthHalf,
    vx: p.x + sx * 4, vy: p.y + sy * (p.kind === 'side' ? 7 : 4),
    visualR: p.kind === 'side' ? 26 : 31,
    tips: POCKET_CUTS[i].tips, outers: POCKET_CUTS[i].outers,
    outX: sx, outY: sy
  };
});

function updateBallSpin(b, dt) {
  ensureBallSpin(b);
  if (!b.active) { b.angVel.x = 0; b.angVel.y = 0; b.angVel.z = 0; return; }
  const speed = Math.hypot(b.vx, b.vy);
  if (speed > 0) {
    const roll = rollAngularVelocity(b.vx, b.vy);
    const grip = 1 - Math.exp(-(b.id === 0 ? 5.5 : 14) * dt);
    b.angVel.x += (roll.x - b.angVel.x) * grip;
    b.angVel.y += (roll.y - b.angVel.y) * grip;
    b.angVel.z *= Math.exp(-1.4 * dt); // side english wears off on the cloth
  } else {
    const decay = Math.exp(-2.4 * dt); // spin-down in place
    b.angVel.x *= decay; b.angVel.y *= decay; b.angVel.z *= decay;
    if (angularSpeed(b) < SETTLE_ANGULAR) { b.angVel.x = 0; b.angVel.y = 0; b.angVel.z = 0; }
  }
  const w = angularSpeed(b);
  if (w > 0) {
    const dq = quatFromAxisAngle(b.angVel.x, b.angVel.y, b.angVel.z, w * dt);
    b.orient = quatNormalize(quatMultiply(dq, b.orient));
  }
}
// A shot is finished only when every ball has stopped travelling AND
// finished spinning. Controls/turn wait for this.
function ballsSettled(s) {
  return s.balls.every(b => !b.active ||
    (b.vx === 0 && b.vy === 0 && angularSpeed(b) < SETTLE_ANGULAR));
}

// ---------- Pull-and-release shooting (no SHOOT button) ----------
// v13 accurate proportional power: pull fraction, displayed % and applied
// cue-ball speed are all the SAME linear scale. Pull 20% of the track ->
// shows 20% -> speed is exactly 20% of maximum. No curve, no base speed
// (v12's quadratic curve + 180 u/s base made low and full pulls feel alike).
const MAX_SHOT_SPEED = 1860; // table units/s at 100% (v12 max was 1460)
const shotSpeedForPower = (power) =>
  MAX_SHOT_SPEED * clamp(Number.isFinite(power) ? power : 0, 0, 100) / 100;
function pullPowerFromFraction(frac) {
  const f = clamp(Number.isFinite(frac) ? frac : 0, 0, 1);
  return Math.round(100 * f); // 1% steps, exactly as shown
}
const PULL_MIN_POWER = 3; // tiny deadzone: release below this cancels
const pullReleaseShoots = (power) => isNum(power, PULL_MIN_POWER, 100);
// Inverse of pullPowerFromFraction: power -> pull fraction (for drawing the
// shooting cue stick at the matching pull-back position).
function pullFractionFromPower(power) {
  return clamp(Number.isFinite(power) ? power : 0, 0, 100) / 100;
}
// Right-side shooting cue gesture: dragging DOWN from the grab point pulls
// the cue back. dyPx is downward travel, travelPx is the drag distance for
// a full pull; pushing back up returns toward zero (cancel below threshold).
function shootCuePullFraction(startFrac, dyPx, travelPx) {
  const start = clamp(Number.isFinite(startFrac) ? startFrac : 0, 0, 1);
  const travel = Number.isFinite(travelPx) && travelPx > 0 ? travelPx : 200;
  const dy = Number.isFinite(dyPx) ? dyPx : 0;
  return clamp(start + dy / travel, 0, 1);
}

// ---------- Adaptive render resolution ----------
// Start at up to 3x device pixels for a crisp standard look; if frames run
// consistently slow, step down a tier to keep play smooth (never step up
// mid-game, so it cannot oscillate).
const DPR_TIERS = [3, 2, 1.5, 1];
function initialDprTier(deviceDpr) {
  const d = Number.isFinite(deviceDpr) && deviceDpr > 0 ? deviceDpr : 1;
  return Math.min(d, DPR_TIERS[0]);
}
function nextDprTier(current, avgFrameMs) {
  if (!(avgFrameMs > 26)) return current; // smooth enough: keep quality
  for (const tier of DPR_TIERS) if (tier < current - 0.01) return tier;
  return current;
}

// ---------- View transform (landscape table / portrait vertical table) ----------
// One logical physics table (1120x540). Landscape renders it as-is;
// portrait rotates it so the rack is at the top and the cue ball at the
// bottom: display = (y, TABLE.w - x) in unscaled display units (540x1120).
function makeView(cssW, cssH, dpr) {
  const portrait = cssH > cssW;
  const dw = portrait ? TABLE.h : TABLE.w;
  const dh = portrait ? TABLE.w : TABLE.h;
  const scale = Math.min(cssW * dpr / dw, cssH * dpr / dh);
  return { portrait, scale, dpr,
           ox: (cssW * dpr - dw * scale) / 2,
           oy: (cssH * dpr - dh * scale) / 2, cssW, cssH };
}
function logicalToDisplay(view, x, y) {
  return view.portrait
    ? { x: view.ox + y * view.scale, y: view.oy + (TABLE.w - x) * view.scale }
    : { x: view.ox + x * view.scale, y: view.oy + y * view.scale };
}
function displayToLogical(view, px, py) {
  return view.portrait
    ? { x: TABLE.w - (py - view.oy) / view.scale, y: (px - view.ox) / view.scale }
    : { x: (px - view.ox) / view.scale, y: (py - view.oy) / view.scale };
}
// Aim direction: portrait display angle = logical angle - 90 degrees.
const logicalAimToDisplay = (portrait, a) => portrait ? normalizeAngle(a - Math.PI / 2) : normalizeAngle(a);
const displayAimToLogical = (portrait, a) => portrait ? normalizeAngle(a + Math.PI / 2) : normalizeAngle(a);

// ---------- Wrong-ball aim warning / trays ----------
function isWrongTarget(s, hitId) {
  if (!hitId || hitId === 0 || s.isBreak) return false;
  const g = s.groups[s.turn];
  if (!g) return hitId === 8;                    // open table: only 8 first is wrong
  const cleared = remainingOf(s, s.turn).length === 0;
  if (cleared) return hitId !== 8;               // on the 8: anything else is wrong
  return groupOf(hitId) !== g;                   // opponent group or early 8
}
function trayState(s, player) {
  const g = s.groups[player];
  const ids = g === 'stripes' ? [9,10,11,12,13,14,15]
            : g === 'solids' ? [1,2,3,4,5,6,7]
            : (player === 0 ? [1,2,3,4,5,6,7] : [9,10,11,12,13,14,15]);
  const pocketed = ids.filter(id => !s.balls[id].active);
  const remaining = ids.filter(id => s.balls[id].active);
  return { group: g, ids, pocketed, remaining,
           onEight: !!g && remaining.length === 0 && s.balls[8].active };
}

// ---------- Rack / state ----------
const RACK_ROWS = [[1], [9, 2], [3, 8, 10], [11, 4, 12, 5], [6, 13, 7, 14, 15]];
function createRack() {
  const mk = (id, x, y) => ({ id, x, y, vx: 0, vy: 0, active: true,
    orient: initialOrientation(id), angVel: { x: 0, y: 0, z: 0 } });
  const balls = [mk(0, TABLE.cueX, TABLE.cy)];
  const apexX = TABLE.apexX, dx = BALL_R * 1.74, dy = BALL_R * 2.02;
  RACK_ROWS.forEach((row, r) => {
    row.forEach((id, i) => {
      balls.push(mk(id, apexX + r * dx, TABLE.cy + (i - r / 2) * dy));
    });
  });
  return balls.sort((a, b) => a.id - b.id);
}

function createGameState(names, tableId, cueIds) {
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
    cueIds: [validCueId(cueIds && cueIds[0]) ? cueIds[0] : 'crimson-classic',
             validCueId(cueIds && cueIds[1]) ? cueIds[1] : 'midnight-carbon'],
    scratches: [0, 0],
    pocketedOrder: [],          // object balls pocketed this game, in order
    names: [String(names && names[0] || 'Player 1').slice(0, 16),
            String(names && names[1] || 'Player 2').slice(0, 16)],
    shot: null,                 // {firstContact, pocketed:[], scratch, wasBreak, clearedBefore}
    movingTime: 0,              // s since the shot; settle timeout safety
    spin: { x: 0, y: 0, dirX: 1, dirY: 0, applied: true } // simplified english
  };
}

const cueBall = (s) => s.balls[0];
const remainingOf = (s, player) => {
  const g = s.groups[player];
  if (!g) return [];
  return s.balls.filter(b => b.active && groupOf(b.id) === g).map(b => b.id);
};
// Moving = travelling OR still spinning: the turn waits for both to finish.
const ballsMoving = (s) => !ballsSettled(s);

function validCueSpot(s, x, y) {
  if (x < TABLE.left + BALL_R || x > TABLE.right - BALL_R ||
      y < TABLE.top + BALL_R || y > TABLE.bottom - BALL_R) return false;
  if (s.breakPlacement && x > TABLE.headX) return false; // behind head string on break
  for (const p of POCKETS) if (Math.hypot(x - p.x, y - p.y) < p.r + 4) return false;
  for (const b of s.balls) {
    if (b.id !== 0 && b.active && Math.hypot(x - b.x, y - b.y) < BALL_R * 2 + 1) return false;
  }
  return true;
}
function findFreeCueSpot(s) {
  const candidates = [[TABLE.cueX, TABLE.cy], [TABLE.cueX, TABLE.cy - 85],
                      [TABLE.cueX, TABLE.cy + 85], [TABLE.cx, TABLE.cy],
                      [440, TABLE.cy - 85], [440, TABLE.cy + 85],
                      [660, TABLE.cy], [190, TABLE.cy]];
  for (const [x, y] of candidates) if (validCueSpot(s, x, y)) return { x, y };
  for (let x = TABLE.left + 40; x < TABLE.right - 40; x += 18)
    for (let y = TABLE.top + 40; y < TABLE.bottom - 40; y += 18)
      if (validCueSpot(s, x, y)) return { x, y };
  return { x: TABLE.cueX, y: TABLE.cy };
}

// ---------- Physics (fixed substeps; caller passes small dt) ----------
function stepPhysics(s, dt, events) {
  const FRICTION = 0.62;        // exponential rolling decay /s
  const STOP = 7;               // px/s below which a ball stops
  if (s.phase === 'moving') {
    s.movingTime = (s.movingTime || 0) + dt;
    if (s.movingTime > SETTLE_TIMEOUT) { // hard safety: never soft-lock a turn
      for (const b of s.balls) {
        b.vx = 0; b.vy = 0;
        if (b.angVel) { b.angVel.x = 0; b.angVel.y = 0; b.angVel.z = 0; }
      }
      return;
    }
  }
  for (const b of s.balls) {
    if (!b.active) continue;
    b.x += b.vx * dt; b.y += b.vy * dt;
    const decay = Math.exp(-FRICTION * dt);
    b.vx *= decay; b.vy *= decay;
    if (Math.hypot(b.vx, b.vy) < STOP) { b.vx = 0; b.vy = 0; }
  }
  // Pocket funnel ("hole gravity"): inside the mouth cone and close to
  // the hole, balls are drawn toward the centre, so a ball that clips a
  // jaw rattles in and a slow ball over the hole drops instead of
  // rolling across it. Outside the cone / farther away there is no pull,
  // so a ball passing by is not sucked in.
  for (const b of s.balls) {
    if (!b.active) continue;
    for (const p of POCKETS) {
      const dx = p.x - b.x, dy = p.y - b.y;
      const d = Math.hypot(dx, dy);
      if (d >= 76 || d === 0) continue;
      // ball must be in front of the mouth (felt side), within ~70 deg
      const cosCone = (-dx * -p.outX + -dy * -p.outY) / d;
      if (cosCone < 0.35) continue;
      // Only pull balls that are in the mouth/rail zone, already very
      // close to the hole, or clearly aimed at it (velocity line passes
      // within 20 units of the centre) — a ball merely passing by on
      // the felt (34+ units from the centre) must not be sucked in, and
      // a ball at rest near (not over) the pocket must settle.
      const beyondCushion = (-dx * p.outX + -dy * p.outY) > -BALL_R;
      const speed = Math.hypot(b.vx, b.vy);
      const heading = speed > 0 ? (b.vx * dx + b.vy * dy) / (speed * d) : 0;
      const impact = speed > 0 ? Math.abs(b.vx * dy - b.vy * dx) / speed : 999;
      const aimedAtHole = heading > 0.5 && impact < 20;
      if (!beyondCushion && d >= 34 && !aimedAtHole) continue;
      if (d >= 52 && !aimedAtHole) continue;
      const range = aimedAtHole ? 76 : 52;
      const accel = 1600 * (1 - d / range) + 400;
      b.vx += (dx / d) * accel * dt;
      b.vy += (dy / d) * accel * dt;
    }
  }
  // Pockets: capture checked BEFORE cushion reflection, generous radius.
  for (const b of s.balls) {
    if (!b.active) continue;
    for (const p of POCKETS) {
      if (Math.hypot(b.x - p.x, b.y - p.y) < p.captureR) {
        b.active = false; b.vx = 0; b.vy = 0;
        if (b.angVel) { b.angVel.x = 0; b.angVel.y = 0; b.angVel.z = 0; }
        if (events) events.push({ type: 'pocket', id: b.id, x: p.x, y: p.y });
        if (s.shot) {
          if (b.id === 0) s.shot.scratch = true;
          else s.shot.pocketed.push(b.id);
        }
        break;
      }
    }
  }
  // Jaw points at the mouth edges: dead collision, guides balls in.
  for (const b of s.balls) {
    if (!b.active) continue;
    for (const j of POCKET_JAWS) {
      let dx = b.x - j.x, dy = b.y - j.y;
      let d = Math.hypot(dx, dy);
      const min = BALL_R + JAW_R;
      if (d >= min) continue;
      if (d === 0) { dx = 0; dy = 1; d = 1; }
      const nx = dx / d, ny = dy / d;
      b.x = j.x + nx * min; b.y = j.y + ny * min;
      const along = b.vx * nx + b.vy * ny;
      if (along < 0) {
        b.vx -= (1 + 0.25) * along * nx;
        b.vy -= (1 + 0.25) * along * ny;
        if (events && -along > 60) events.push({ type: 'rail' });
      }
    }
  }
  // Cushions, with real GAPS at every pocket mouth (no invisible wall
  // across the hole). Cue-ball side spin kicks tangentially, then decays.
  const sideMouth = POCKETS[1].mouthHalf, cornerMouth = POCKETS[0].mouthHalf;
  const inLongRailMouth = (x) =>
    Math.abs(x - TABLE.cx) < sideMouth ||
    x < TABLE.left + cornerMouth || x > TABLE.right - cornerMouth;
  const inShortRailMouth = (y) =>
    y < TABLE.top + cornerMouth || y > TABLE.bottom - cornerMouth;
  for (const b of s.balls) {
    if (!b.active) continue;
    const kick = (axis) => {
      if (b.id !== 0 || !s.spin || !s.spin.x) return;
      const amount = clamp(s.spin.x, -1, 1) * clamp((s.spin.speed || 0) * 0.07, 0, 130);
      if (axis === 'x') b.vy += amount; else b.vx -= amount;
      s.spin.x *= 0.45;
    };
    if (b.x < TABLE.left + BALL_R && !inShortRailMouth(b.y))  { b.x = TABLE.left + BALL_R;  b.vx =  Math.abs(b.vx) * 0.82; kick('x'); if (events && Math.abs(b.vx) > 60) events.push({ type: 'rail' }); }
    if (b.x > TABLE.right - BALL_R && !inShortRailMouth(b.y)) { b.x = TABLE.right - BALL_R; b.vx = -Math.abs(b.vx) * 0.82; kick('x'); if (events && Math.abs(b.vx) > 60) events.push({ type: 'rail' }); }
    if (b.y < TABLE.top + BALL_R && !inLongRailMouth(b.x))   { b.y = TABLE.top + BALL_R;   b.vy =  Math.abs(b.vy) * 0.82; kick('y'); if (events && Math.abs(b.vy) > 60) events.push({ type: 'rail' }); }
    if (b.y > TABLE.bottom - BALL_R && !inLongRailMouth(b.x)){ b.y = TABLE.bottom - BALL_R;b.vy = -Math.abs(b.vy) * 0.82; kick('y'); if (events && Math.abs(b.vy) > 60) events.push({ type: 'rail' }); }
    // Safety: a ball that entered a mouth but missed capture can never
    // escape behind the rails — the pocket back throws it back in play
    // (in practice the funnel/capture takes it first).
    if (b.x < TABLE.left - 16)  { b.x = TABLE.left - 16;  b.vx =  Math.abs(b.vx) * 0.5; }
    if (b.x > TABLE.right + 16) { b.x = TABLE.right + 16; b.vx = -Math.abs(b.vx) * 0.5; }
    if (b.y < TABLE.top - 16)   { b.y = TABLE.top - 16;   b.vy =  Math.abs(b.vy) * 0.5; }
    if (b.y > TABLE.bottom + 16){ b.y = TABLE.bottom + 16;b.vy = -Math.abs(b.vy) * 0.5; }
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
          if (events) events.push({ type: 'click', strength: clamp(-along / 1400, 0, 1), x: (a.x+b.x)/2, y: (a.y+b.y)/2 });
          if (s.shot && s.shot.firstContact === null) {
            if (a.id === 0) s.shot.firstContact = b.id;
            else if (b.id === 0) s.shot.firstContact = a.id;
          }
          // Simplified follow/draw: once, on first cue-ball contact.
          if ((a.id === 0 || b.id === 0) && s.spin && !s.spin.applied) {
            s.spin.applied = true;
            const cue = a.id === 0 ? a : b;
            const amt = clamp(s.spin.y, -1, 1) * clamp((s.spin.speed || 0) * 0.25, 0, 465);
            cue.vx += s.spin.dirX * amt;
            cue.vy += s.spin.dirY * amt;
          }
        }
      }
    }
  }
  // Real rolling/spinning: orientation follows travel + english every step.
  for (const b of s.balls) updateBallSpin(b, dt);
}

function shoot(s, angle, power, spin) {
  const cue = cueBall(s);
  const speed = shotSpeedForPower(power); // exactly proportional to % shown
  cue.vx = Math.cos(angle) * speed;
  cue.vy = Math.sin(angle) * speed;
  const sp = spin && typeof spin === 'object' ? spin : {};
  s.spin = {
    x: isNum(sp.x, -1, 1) ? sp.x : 0,
    y: isNum(sp.y, -1, 1) ? sp.y : 0,
    dirX: Math.cos(angle), dirY: Math.sin(angle), applied: false,
    speed // follow/draw/side-spin effects scale with the shot's power
  };
  // Visible english from the strike: centre hit starts mostly sliding and
  // grips into a roll; follow adds top-spin, draw adds back-spin, side
  // english spins the cue ball about the vertical axis.
  ensureBallSpin(cue);
  const roll = rollAngularVelocity(cue.vx, cue.vy);
  const followFactor = 0.15 + s.spin.y * 1.1;
  cue.angVel = { x: roll.x * followFactor, y: roll.y * followFactor,
                 z: -s.spin.x * 16 };
  s.movingTime = 0;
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
  const spots = [[TABLE.apexX + 2 * BALL_R * 1.74, TABLE.cy], [TABLE.apexX, TABLE.cy], [TABLE.cx, TABLE.cy]];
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
  if (eight.angVel) { eight.angVel.x = 0; eight.angVel.y = 0; eight.angVel.z = 0; }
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
  if (!Array.isArray(s.pocketedOrder)) s.pocketedOrder = [];
  for (const id of shot.pocketed)
    if (id !== 0 && !s.pocketedOrder.includes(id)) s.pocketedOrder.push(id);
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
  if (cue.angVel) { cue.angVel.x = 0; cue.angVel.y = 0; cue.angVel.z = 0; }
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
const validCueField = (m) => m.cueId === undefined || validCueId(m.cueId);
const validCuePair = (v) => v === undefined ||
  (Array.isArray(v) && v.length === 2 && v.every(validCueId));
function validateMessage(m) {
  if (!m || typeof m !== 'object' || typeof m.type !== 'string') return false;
  switch (m.type) {
    case 'hello':  return typeof m.name === 'string' && m.name.length <= 16 &&
                          (m.tableId === undefined || validTableId(m.tableId)) && validCueField(m);
    case 'aim':    return isNum(m.angle, -Math.PI * 2, Math.PI * 2) && isNum(m.power, 0, 100) && validSpin(m) && validCueField(m);
    case 'shoot':  return isNum(m.angle, -Math.PI * 2, Math.PI * 2) && isNum(m.power, 0, 100) && validSpin(m) && validCueField(m);
    case 'place':  return isNum(m.x, TABLE.left, TABLE.right) && isNum(m.y, TABLE.top, TABLE.bottom);
    case 'welcome': return typeof m.name === 'string' && m.name.length <= 16 &&
                          (m.tableId === undefined || validTableId(m.tableId)) && validCueField(m);
    case 'state':  return !!m.state && Array.isArray(m.state.balls) && m.state.balls.length === 16 &&
                          m.state.balls.every(b => b && isNum(b.x, -50, TABLE.w + 50) && isNum(b.y, -50, TABLE.h + 50) &&
                                                   typeof b.active === 'boolean') &&
                          (m.state.turn === 0 || m.state.turn === 1) &&
                          typeof m.state.phase === 'string' &&
                          (m.state.tableId === undefined || validTableId(m.state.tableId)) &&
                          validCuePair(m.state.cueIds) &&
                          (m.state.pocketedOrder === undefined ||
                            (Array.isArray(m.state.pocketedOrder) && m.state.pocketedOrder.length <= 15 &&
                             m.state.pocketedOrder.every(id => Number.isInteger(id) && id >= 1 && id <= 15))) &&
                          (m.state.scratches === undefined ||
                            (Array.isArray(m.state.scratches) && m.state.scratches.length === 2 &&
                             m.state.scratches.every(n => Number.isInteger(n) && n >= 0 && n < 1000)));
    case 'shot':   return isNum(m.angle, -Math.PI * 2, Math.PI * 2) && isNum(m.power, 0, 100) && validSpin(m) &&
                          isNum(m.cueX, TABLE.left, TABLE.right) && isNum(m.cueY, TABLE.top, TABLE.bottom) &&
                          (m.tableId === undefined || validTableId(m.tableId)) && validCueField(m);
    default: return false;
  }
}
function serializeState(s) {
  return {
    balls: s.balls.map(b => ({ id: b.id, x: Math.round(b.x * 10) / 10, y: Math.round(b.y * 10) / 10, active: b.active })),
    turn: s.turn, groups: s.groups, phase: s.phase, isBreak: s.isBreak,
    breakPlacement: s.breakPlacement, winner: s.winner, message: s.message, names: s.names,
    tableId: validTableId(s.tableId) ? s.tableId : 'crimson',
    cueIds: [validCueId(s.cueIds && s.cueIds[0]) ? s.cueIds[0] : 'crimson-classic',
             validCueId(s.cueIds && s.cueIds[1]) ? s.cueIds[1] : 'midnight-carbon'],
    scratches: Array.isArray(s.scratches) ? [s.scratches[0] | 0, s.scratches[1] | 0] : [0, 0],
    pocketedOrder: Array.isArray(s.pocketedOrder)
      ? s.pocketedOrder.filter(id => Number.isInteger(id) && id >= 1 && id <= 15) : []
  };
}
function applySerializedState(s, data) {
  data.balls.forEach((b, i) => {
    if (!s.balls[i]) return;
    s.balls[i].x = b.x; s.balls[i].y = b.y; s.balls[i].active = b.active;
    s.balls[i].vx = 0; s.balls[i].vy = 0;
    ensureBallSpin(s.balls[i]); // orientation stays local; host reconciles positions
    s.balls[i].angVel.x = 0; s.balls[i].angVel.y = 0; s.balls[i].angVel.z = 0;
  });
  s.movingTime = 0;
  s.turn = data.turn; s.groups = data.groups; s.phase = data.phase;
  s.isBreak = !!data.isBreak; s.breakPlacement = !!data.breakPlacement;
  s.winner = (data.winner === 0 || data.winner === 1) ? data.winner : null;
  s.message = typeof data.message === 'string' ? data.message.slice(0, 200) : '';
  if (Array.isArray(data.names)) s.names = data.names.map(n => String(n).slice(0, 16));
  if (validTableId(data.tableId)) s.tableId = data.tableId;
  if (validCuePair(data.cueIds) && Array.isArray(data.cueIds)) s.cueIds = data.cueIds.slice();
  if (Array.isArray(data.scratches) && data.scratches.length === 2)
    s.scratches = data.scratches.map(n => clamp(n | 0, 0, 999));
  if (Array.isArray(data.pocketedOrder))
    s.pocketedOrder = [...new Set(data.pocketedOrder.filter(id =>
      Number.isInteger(id) && id >= 1 && id <= 15))];
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { TABLE, BALL_R, POCKETS, groupOf, createRack, createGameState,
    stepPhysics, shoot, evaluateShot, ballsMoving, validCueSpot, remainingOf,
    validateMessage, serializeState, applySerializedState,
    TABLE_THEMES, TABLE_IDS, validTableId, themeById,
    DIFFICULTY, validDifficulty, aiParamsFor,
    CUES, CUE_IDS, validCueId, cueById, normalizeAngle, aimWheelDelta,
    makeView, logicalToDisplay, displayToLogical, logicalAimToDisplay,
    displayAimToLogical, isWrongTarget, trayState,
    quatIdentity, quatNormalize, quatMultiply, quatFromAxisAngle, quatRotate,
    initialOrientation, rollAngularVelocity, angularSpeed, updateBallSpin,
    ballsSettled, SETTLE_ANGULAR, SETTLE_TIMEOUT,
    numberSpotProjection, stripeBandRows, POCKET_VISUAL, POCKET_JAWS, JAW_R, POCKET_CUTS, CUT_RUN,
    pullPowerFromFraction, pullFractionFromPower, shootCuePullFraction,
    MAX_SHOT_SPEED, shotSpeedForPower,
    layoutSections, fineAimRulerDelta, spinFromPoint, spinLabel,
    PULL_MIN_POWER, pullReleaseShoots,
    DPR_TIERS, initialDprTier, nextDprTier };
}

// ================= Browser app =================
if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const canvas = $('table'), ctx = canvas.getContext('2d');
  let state = createGameState(['Player 1', 'Player 2']);
  let scores = [0, 0];
  let aimAngle = 0, power = 0; // pull-and-release: power starts at zero each turn
  let spin = { x: 0, y: 0 };
  let effects = [], striking = null, toastTimer = null, lastToastMsg = '';
  let fallingBalls = [];
  let turnKey = '', turnStartedAt = Date.now();
  let lifetime = { wins: 0, games: 0 };
  try { const saved = JSON.parse(localStorage.getItem('8ballred') || 'null');
        if (saved && Number.isInteger(saved.wins) && Number.isInteger(saved.games)) lifetime = saved; } catch (e) {}
  function saveLifetime() { try { localStorage.setItem('8ballred', JSON.stringify(lifetime)); } catch (e) {} }
  function syncMenuStats() { $('menuWins').textContent = lifetime.wins; $('menuGames').textContent = lifetime.games; }
  let mode = 'ai';              // local | ai | online (menu default: vs computer)
  let difficulty = 'normal';
  let selectedTableId = 'crimson';
  let selectedCueId = 'crimson-classic';
  let opponentCueId = 'midnight-carbon'; // AI / online opponent (synced online)
  // persisted menu choices (table + difficulty) on this phone only
  try {
    const savedSettings = JSON.parse(localStorage.getItem('8ballred-settings') || 'null');
    if (savedSettings) {
      if (validTableId(savedSettings.tableId)) selectedTableId = savedSettings.tableId;
      if (validDifficulty(savedSettings.difficulty)) difficulty = savedSettings.difficulty;
      if (validCueId(savedSettings.cueId)) selectedCueId = savedSettings.cueId;
    }
  } catch (e) {}
  function saveSettings() {
    try { localStorage.setItem('8ballred-settings',
      JSON.stringify({ tableId: selectedTableId, difficulty, cueId: selectedCueId })); } catch (e) {}
  }
  const currentTheme = () => themeById(state.tableId);
  function syncTablePicker() {
    document.querySelectorAll('.table-btn').forEach((b) => {
      const on = b.dataset.table === selectedTableId;
      b.classList.toggle('selected', on);
      b.setAttribute('aria-checked', String(on));
    });
  }
  function syncCuePicker() {
    syncShootCueDesign(selectedCueId);
    document.querySelectorAll('.cue-btn').forEach((b) => {
      const on = b.dataset.cue === selectedCueId;
      b.classList.toggle('selected', on);
      b.setAttribute('aria-checked', String(on));
    });
  }
  const myCueIndex = () => (mode === 'online' && onlineRole === 'guest') ? 1 : 0;
  function applySelectedCue() {
    if (!Array.isArray(state.cueIds)) state.cueIds = ['crimson-classic', 'midnight-carbon'];
    state.cueIds[myCueIndex()] = selectedCueId;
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
  let onlinePanelOpen = false;
  let isPlaying = false;
  let peer = null, conn = null, onlineConnected = false;
  let aiTimer = null, lastAimSent = 0, guestAim = null, guestShotSent = false;
  let muted = false, audioCtx = null;
  try { muted = localStorage.getItem('8br-muted') === '1'; } catch (e) {}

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
  // The shooting cue (left section in landscape) is THE shooting control: its stick slides
  // down as power grows, the track fills green->yellow->red, % alongside.
  let aiPulling = false;
  const shootCueLocked = () =>
    !(state.phase === 'aim' && humanTurn() && !striking && !guestShotSent);
  function syncShootCueDesign(cueId) {
    const rail = $('shootCueRail');
    if (!rail || rail.dataset.cue === cueId) return;
    const d = cueById(cueId);
    rail.dataset.cue = d.id;
    rail.style.setProperty('--shaft1', d.shaft[0]);
    rail.style.setProperty('--shaft2', d.shaft[1]);
    rail.style.setProperty('--wrap', d.wrap);
    rail.style.setProperty('--stripe', d.stripe);
    rail.style.setProperty('--ring', d.ring);
    rail.style.setProperty('--ferrule', d.ferrule);
    rail.style.setProperty('--tip', d.tip);
    rail.style.setProperty('--butt', d.butt);
  }
  function syncPowerUI() {
    const pct = clamp(power, 0, 100);
    const rail = $('shootCueRail'), cueEl = $('shootCue');
    if (rail) rail.style.setProperty('--pull', pullFractionFromPower(pct).toFixed(3));
    const fill = $('shootCueFill');
    if (fill) fill.style.height = pct + '%';
    if (cueEl) {
      cueEl.setAttribute('aria-valuenow', String(Math.round(pct)));
      const locked = shootCueLocked() && !aiPulling;
      cueEl.classList.toggle('locked', locked);
      cueEl.setAttribute('aria-disabled', String(locked));
      cueEl.classList.toggle('ai-pulling', aiPulling);
    }
    $('powerValue').textContent = Math.round(pct) + '%';
  }
  function syncSpinUI() {
    const dot = $('spinDot');
    dot.style.left = (50 + spin.x * 36) + '%';
    dot.style.top = (50 - spin.y * 36) + '%';
    const label = $('spinValue');
    if (label) label.textContent = spinLabel(spin);
    const ball = $('spinBall');
    if (ball) ball.setAttribute('aria-valuetext', spinLabel(spin));
  }
  // Pull-and-release shooting (no SHOOT button): pull the side cue
  // stick DOWN (or drag the table cue back), release to strike; push back
  // to near-zero and release to cancel.
  let pullHintSeen = false;
  try { pullHintSeen = localStorage.getItem('8ballred-left-cue-hint-v9') === 'seen'; } catch (e) {}
  function markPullHintSeen() {
    if (pullHintSeen) return;
    pullHintSeen = true;
    try { localStorage.setItem('8ballred-left-cue-hint-v9', 'seen'); } catch (e) {}
    syncPullHint();
  }
  function syncPullHint() {
    const el = $('pullHint');
    if (!el) return;
    const show = !pullHintSeen && isPlaying && state.phase === 'aim' && humanTurn() && !striking;
    el.classList.toggle('hidden', !show);
  }
  function fireShot() {
    if (state.phase !== 'aim' || !humanTurn() || striking || guestShotSent) return false;
    if (!pullReleaseShoots(power)) return false;
    markPullHintSeen();
    const shotPower = power;
    if (mode === 'online' && onlineRole === 'guest') {
      if (!onlineConnected) {
        setOnlineStatus('Not connected — join a room first. Local modes still work.');
        power = 0; syncPowerUI();
        return false;
      }
      send({ type: 'shoot', angle: aimAngle, power: shotPower, spinX: spin.x, spinY: spin.y, cueId: selectedCueId });
      guestShotSent = true;
      power = 0; syncPowerUI(); updateUI(); // host broadcasts the shot/state back
    } else {
      doShoot(aimAngle, shotPower);
      power = 0; syncPowerUI();
    }
    return true;
  }
  function cancelPull() { // released below the threshold: no shot, power resets
    power = 0; syncPowerUI(); sendAimThrottled();
  }
  function releasePull() {
    if (!fireShot()) cancelPull();
  }

  function resetAimToRack() {
    const cue = cueBall(state);
    const target = state.isBreak ? { x: TABLE.apexX, y: TABLE.cy }
      : (state.balls.find(b => b.active && b.id !== 0) || { x: TABLE.cx, y: TABLE.cy });
    aimAngle = Math.atan2(target.y - cue.y, target.x - cue.x);
  }

  function newGame(keepScores) {
    const names = [$('name0').value.trim() || 'Player 1',
                   mode === 'ai' ? ($('name1').value.trim() || 'Computer') : ($('name1').value.trim() || 'Player 2')];
    if (mode === 'online' && onlineRole === 'guest') names.reverse();
    const oppCue = mode === 'local' ? 'pearl-white' : opponentCueId;
    state = createGameState(names, selectedTableId,
      (mode === 'online' && onlineRole === 'guest') ? [oppCue, selectedCueId]
                                                     : [selectedCueId, oppCue]);
    if (!keepScores) scores = [0, 0];
    guestAim = null; spin = { x: 0, y: 0 }; power = 0; effects = []; striking = null; prevGroups = [null, null];
    syncSpinUI(); syncPowerUI();
    resetAimToRack();
    state.message = state.isBreak ? 'Place the cue ball behind the line, then break!' : '';
    updateUI();
    if (mode === 'online' && onlineRole === 'host' && onlineConnected) broadcastState();
    maybeAITurn();
  }

  // ----- UI -----
  const miniBallHtml = (id, down, extra) => {
    const stripe = id > 8;
    return `<span class="mini-ball${down ? ' done' : ''}${extra || ''}" title="${id}" style="border-color:${id === 8 ? '#fff' : BALL_COLORS[id]};${id === 8 ? 'background:#151515;color:#fff' : stripe ? 'background:linear-gradient(180deg,#fff 22%,' + BALL_COLORS[id] + ' 22%,' + BALL_COLORS[id] + ' 78%,#fff 78%)' : 'background:' + BALL_COLORS[id]}">${id}</span>`;
  };
  function miniBalls(player) {
    const tray = trayState(state, player);
    let html = tray.ids.map(id => miniBallHtml(id, !state.balls[id].active)).join('');
    if (tray.onEight) html += miniBallHtml(8, false, ' on-eight');
    return html;
  }
  function syncPocketedTray() {
    const el = $('pocketedTray');
    if (!el) return;
    const order = Array.isArray(state.pocketedOrder) ? state.pocketedOrder : [];
    el.innerHTML = '<span class="pocketed-label">Pocketed</span>' +
      (order.length ? order.map(id => miniBallHtml(id, false)).join('')
                    : '<span class="pocketed-empty">—</span>');
  }
  let prevGroups = [null, null], announceTimer = null;
  function syncGroupAnnouncement() {
    const now = state.groups;
    const justAssigned = !prevGroups[0] && !prevGroups[1] && now[0] && now[1];
    prevGroups = [now[0], now[1]];
    if (!justAssigned) return;
    const cap = (g) => g === 'solids' ? 'Solids' : 'Stripes';
    const el = $('groupAnnounce');
    if (!el) return;
    el.textContent = mode === 'local'
      ? `${state.names[0]}: ${cap(now[0])}! · ${state.names[1]}: ${cap(now[1])}!`
      : `You are ${cap(now[(mode === 'online' && onlineRole === 'guest') ? 1 : 0])}!`;
    el.classList.remove('hidden');
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    clearTimeout(announceTimer);
    announceTimer = setTimeout(() => el.classList.add('hidden'), 2600);
  }
  function syncWrongWarning() {
    const el = $('wrongBallLabel');
    if (!el) return;
    let wrong = false;
    if (state.phase === 'aim' && (humanTurn() || guestAim)) {
      const guide = aimGuide();
      wrong = !!(guide.hitBall && isWrongTarget(state, guide.hitBall.id));
    }
    el.classList.toggle('hidden', !wrong);
  }
  function updateUI() {
    $('nameLabel0').textContent = state.names[0];
    $('nameLabel1').textContent = state.names[1];
    $('wins0').textContent = '🏆 ' + scores[0];
    const scoreTile = $('scoreTile'); if (scoreTile) scoreTile.textContent = scores[0] + ' - ' + scores[1];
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
    else if (state.phase === 'moving') {
      const travelling = state.balls.some(b => b.active && (b.vx !== 0 || b.vy !== 0));
      banner.textContent = travelling ? 'Balls rolling…' : 'Ball spinning — wait for it to settle…';
    }
    else if (state.phase === 'ballInHand')
      banner.textContent = humanTurn() ? `Drag the white ball${state.breakPlacement ? ' (behind the line)' : ''}` : `${state.names[state.turn]}: drag the white ball`;
    else banner.textContent = `${state.names[state.turn]} to shoot${state.isBreak ? ' — break!' : ''}` +
      (mode === 'online' && !myTurnOnline() ? ' (waiting for friend…)' : '');
    $('message').textContent = state.message || '';
    $('tableName').textContent = '🏙️ ' + currentTheme().name;
    applyThemeAccent();
    syncShootCueDesign((state.cueIds && state.cueIds[state.turn]) || selectedCueId);
    syncPowerUI();
    syncPullHint();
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
    $('onlinePanel').classList.toggle('hidden', !(mode === 'online' && onlinePanelOpen));
    $('onlineBtn').classList.toggle('hidden', mode !== 'online');
    syncPocketedTray();
    syncGroupAnnouncement();
    syncWrongWarning();
    const wheel = $('aimWheel');
    if (wheel) {
      const wheelOn = state.phase === 'aim' && humanTurn() && !striking;
      wheel.classList.toggle('disabled', !wheelOn);
      wheel.setAttribute('aria-disabled', String(!wheelOn));
      wheel.style.setProperty('--wheel-rot', (aimAngle * 180 / Math.PI) + 'deg');
    }
  }

  // ----- rendering -----
  // Fixed logical table coordinates (1120x540); rendering letterboxes the
  // table into the full viewport so it is as large as possible, undistorted.
  let view = makeView(TABLE.w, TABLE.h, 1);
  // Crisp standard look: render up to 3x device pixels, stepping down a
  // tier only if frames run consistently slow (see frame loop).
  let renderDpr = initialDprTier(window.devicePixelRatio || 1);
  let frameMsEma = 16, slowFrames = 0;
  function resize() {
    // Portrait = vertical table with side rail; landscape = horizontal.
    // Set the body class first so CSS reserves the rail/control areas,
    // then measure the canvas box it leaves for the table.
    const portrait = (window.innerHeight || 0) > (window.innerWidth || 0);
    document.body.classList.toggle('portrait', portrait);
    document.body.dataset.orientation = portrait ? 'portrait' : 'landscape';
    // v11: size the table box explicitly in JS (red-box rect) so no CSS
    // cascade/cache mix can stretch the table under the HUD sections.
    const wrap = canvas.parentElement;
    if (wrap) {
      if (!portrait && window.innerWidth && window.innerHeight) {
        const box = layoutSections(window.innerWidth, window.innerHeight).box;
        wrap.style.left = box.x + 'px'; wrap.style.top = box.y + 'px';
        wrap.style.width = box.w + 'px'; wrap.style.height = box.h + 'px';
        wrap.style.right = 'auto'; wrap.style.bottom = 'auto';
      } else {
        wrap.style.left = wrap.style.top = wrap.style.width =
          wrap.style.height = wrap.style.right = wrap.style.bottom = '';
      }
    }
    const w = canvas.clientWidth || window.innerWidth || TABLE.w;
    const h = canvas.clientHeight || window.innerHeight || TABLE.h;
    const dpr = Math.min(window.devicePixelRatio || 1, renderDpr);
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    view = makeView(w, h, dpr);
    view.portrait = portrait; // window orientation decides, not canvas box
    const dw = portrait ? TABLE.h : TABLE.w, dh = portrait ? TABLE.w : TABLE.h;
    view.scale = Math.min(canvas.width / dw, canvas.height / dh);
    view.ox = (canvas.width - dw * view.scale) / 2;
    view.oy = (canvas.height - dh * view.scale) / 2;
  }
  function updateOrientationUI() { resize(); syncRotateOverlay(); }
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 60));
  document.addEventListener('fullscreenchange', () => setTimeout(resize, 60));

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

  // ----- realistic rolling-ball rendering -----
  // Fixed light (screen upper-left; compensated for the portrait rotation so
  // the highlight/shadow stay put while the ball surface rolls under them).
  const lightDir = () => view.portrait ? { x: 0.62, y: -0.45 } : { x: -0.45, y: -0.62 };
  function shade(hex, f) { // f<1 darker, f>1 toward white
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    if (f <= 1) { r *= f; g *= f; b *= f; }
    else { const k = Math.min(f - 1, 1); r += (255 - r) * k; g += (255 - g) * k; b += (255 - b) * k; }
    return 'rgb(' + Math.round(r) + ',' + Math.round(g) + ',' + Math.round(b) + ')';
  }
  // Project a ball-local unit direction through the ball's orientation.
  // Returns screen offset (logical units), depth z (toward viewer), and the
  // projected local "up" angle so numbers rotate with the surface.
  function projectFeature(b, local) {
    const w = quatRotate(b.orient, local);
    const up = quatRotate(b.orient, { x: 0, y: -1, z: 0 });
    return { x: b.x + w.x * BALL_R, y: b.y + w.y * BALL_R, z: w.z,
             upAngle: Math.atan2(up.y, up.x) + Math.PI / 2 };
  }
  function drawNumberSpot(b) {
    // ONE spot only: the front pole, clipped to the ball silhouette.
    const p = numberSpotProjection(b.orient);
    if (!p) return;
    ctx.save();
    ctx.beginPath(); ctx.arc(b.x, b.y, BALL_R, 0, Math.PI * 2); ctx.clip();
    ctx.globalAlpha = p.alpha;
    const cx = b.x + p.cx * BALL_R, cy = b.y + p.cy * BALL_R;
    ctx.save();
    ctx.translate(cx, cy); ctx.rotate(p.angle);
    ctx.beginPath();
    ctx.ellipse(0, 0, Math.max(p.rx * BALL_R, 1.2), p.ry * BALL_R, 0, 0, Math.PI * 2);
    const spot = ctx.createRadialGradient(-2, -3, 1, 0, 0, BALL_R * 0.6);
    spot.addColorStop(0, '#fdfbf6'); spot.addColorStop(0.72, '#f1ecdf');
    spot.addColorStop(1, 'rgba(216,208,192,.92)');
    ctx.fillStyle = spot; ctx.fill();
    ctx.restore();
    if (p.z > 0.42) { // number readable only when reasonably facing us
      ctx.save();
      ctx.translate(cx, cy); ctx.rotate(p.textAngle);
      ctx.scale(clamp(p.z, 0.4, 1), 1);
      ctx.fillStyle = '#141414';
      ctx.font = '800 ' + (b.id > 9 ? 11.5 : 13.5) + 'px system-ui';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(b.id), 0, 0.5);
      ctx.restore();
    }
    ctx.restore();
  }
  function drawStripeBand(b) {
    // One smooth filled band (scanline rows), clipped to the silhouette;
    // white caps remain above/below. No outline lines.
    const rows = stripeBandRows(b.orient);
    const L = lightDir();
    const grad = ctx.createRadialGradient(
      b.x + L.x * BALL_R * 0.7, b.y + L.y * BALL_R * 0.7, 2, b.x, b.y, BALL_R * 1.25);
    grad.addColorStop(0, shade(BALL_COLORS[b.id], 1.14));
    grad.addColorStop(0.45, BALL_COLORS[b.id]);
    grad.addColorStop(0.84, shade(BALL_COLORS[b.id], 0.87));
    grad.addColorStop(1, shade(BALL_COLORS[b.id], 0.72));
    ctx.save();
    ctx.beginPath(); ctx.arc(b.x, b.y, BALL_R, 0, Math.PI * 2); ctx.clip();
    ctx.strokeStyle = grad; ctx.lineCap = 'butt';
    for (const row of rows) {
      ctx.lineWidth = row.h * BALL_R + 0.6;
      for (const [x1, x2] of row.intervals) {
        ctx.beginPath();
        ctx.moveTo(b.x + x1 * BALL_R, b.y + row.y * BALL_R);
        ctx.lineTo(b.x + x2 * BALL_R, b.y + row.y * BALL_R);
        ctx.stroke();
      }
    }
    ctx.restore();
  }
  const CUE_DOTS = [
    { x: 1, y: 0, z: 0 }, { x: -1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 },
    { x: 0, y: -1, z: 0 }, { x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: -1 }
  ];
  // Small original hand (drawn, no emoji) shown over the cue ball while
  // placing: drag the white ball, release to confirm.
  function drawPlaceHand(x, y, portrait) {
    ctx.save();
    ctx.translate(x, y);
    if (portrait) ctx.rotate(Math.PI / 2);
    ctx.fillStyle = '#f2c79b'; ctx.strokeStyle = 'rgba(90,50,20,.85)'; ctx.lineWidth = 1.6;
    const finger = (fx, fy, len, w) => {
      ctx.beginPath();
      ctx.roundRect(fx - w / 2, fy - len, w, len + 6, w / 2);
      ctx.fill(); ctx.stroke();
    };
    finger(-11, 2, 15, 6.5); finger(-4, 0, 19, 6.5);
    finger(3, 0, 17, 6.5); finger(10, 2, 12, 6);
    ctx.beginPath(); // palm
    ctx.ellipse(0, 8, 13, 11, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); // thumb
    ctx.ellipse(-14, 8, 5, 8, 0.7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  function drawBall(b) {
    ensureBallSpin(b);
    const L = lightDir();
    const isStripe = b.id > 8;
    const base = b.id === 0 ? '#f4f1e8' : isStripe ? '#f4f1e8' : BALL_COLORS[b.id];
    // sphere body with fixed-light shading
    const g = ctx.createRadialGradient(
      b.x + L.x * BALL_R * 0.72, b.y + L.y * BALL_R * 0.72, 1.5,
      b.x, b.y, BALL_R * 1.28);
    g.addColorStop(0, shade(base, 1.16));
    g.addColorStop(0.38, shade(base, 1.05));
    g.addColorStop(0.68, base);
    g.addColorStop(0.88, shade(base, 0.88));
    g.addColorStop(1, shade(base, 0.74));
    ctx.beginPath(); ctx.arc(b.x, b.y, BALL_R, 0, Math.PI * 2);
    ctx.fillStyle = g; ctx.fill();
    // surface features rolling with the ball
    if (isStripe) drawStripeBand(b);
    if (b.id !== 0) {
      drawNumberSpot(b);
    } else {
      ctx.save();
      ctx.beginPath(); ctx.arc(b.x, b.y, BALL_R, 0, Math.PI * 2); ctx.clip();
      for (const d of CUE_DOTS) { // red dots make cue-ball spin visible
        const p = projectFeature(b, d);
        if (p.z < 0.3) continue;
        ctx.save();
        ctx.globalAlpha = clamp(p.z * 0.85, 0, 0.8);
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, 2.1 * Math.max(p.z, 0.15), 2.1, p.upAngle, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(175,45,55,.8)'; ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }
    // limb shading + rim light (fixed to the light, not the surface)
    ctx.save();
    ctx.beginPath(); ctx.arc(b.x, b.y, BALL_R, 0, Math.PI * 2); ctx.clip();
    const limb = ctx.createRadialGradient(b.x, b.y, BALL_R * 0.62, b.x, b.y, BALL_R);
    limb.addColorStop(0, 'rgba(0,0,0,0)'); limb.addColorStop(0.8, 'rgba(0,0,0,.05)');
    limb.addColorStop(1, 'rgba(0,0,0,.16)');
    ctx.fillStyle = limb; ctx.fillRect(b.x - BALL_R, b.y - BALL_R, BALL_R * 2, BALL_R * 2);
    const bounce = ctx.createRadialGradient(
      b.x - L.x * BALL_R * 0.95, b.y - L.y * BALL_R * 0.95, 1,
      b.x - L.x * BALL_R * 0.95, b.y - L.y * BALL_R * 0.95, BALL_R * 0.9);
    bounce.addColorStop(0, 'rgba(255,255,255,.07)'); bounce.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = bounce; ctx.fillRect(b.x - BALL_R, b.y - BALL_R, BALL_R * 2, BALL_R * 2);
    ctx.restore();
    ctx.beginPath(); ctx.arc(b.x, b.y, BALL_R, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(0,0,0,.12)'; ctx.lineWidth = 0.7; ctx.stroke();
    // glossy specular highlight (does not rotate with the ball)
    const hx = b.x + L.x * BALL_R * 0.52, hy = b.y + L.y * BALL_R * 0.52;
    const hl = ctx.createRadialGradient(hx, hy, 0.3, hx, hy, 4.6);
    hl.addColorStop(0, 'rgba(255,255,255,.55)');
    hl.addColorStop(0.4, 'rgba(255,255,255,.18)');
    hl.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.beginPath();
    ctx.ellipse(hx, hy, 3.8, 2.5, Math.atan2(L.y, L.x) + Math.PI / 2, 0, Math.PI * 2);
    ctx.fillStyle = hl; ctx.fill();
  }

  // Felt texture generated once per theme (fine cloth speckle + fibres),
  // tiled as a pattern so the cloth reads real at high resolution.
  let feltPatternCache = { id: null, pattern: null };
  function feltPattern(theme) {
    if (feltPatternCache.id === theme.id && feltPatternCache.pattern)
      return feltPatternCache.pattern;
    try {
      const c = document.createElement('canvas');
      c.width = 140; c.height = 140;
      const g = c.getContext('2d');
      let seed = 1234567;
      const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
      for (let i = 0; i < 5200; i++) {
        const x = rnd() * 140, y = rnd() * 140;
        g.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,.055)' : 'rgba(0,0,0,.07)';
        g.fillRect(x, y, 1.3, 1.3);
      }
      g.strokeStyle = 'rgba(255,255,255,.035)'; g.lineWidth = 1;
      for (let i = 0; i < 260; i++) {
        const x = rnd() * 140, y = rnd() * 140, a = rnd() * Math.PI;
        g.beginPath(); g.moveTo(x, y);
        g.lineTo(x + Math.cos(a) * 5, y + Math.sin(a) * 5); g.stroke();
      }
      const pattern = ctx.createPattern(c, 'repeat');
      feltPatternCache = { id: theme.id, pattern };
      return pattern;
    } catch (e) { return null; }
  }

  function draw() {
    const theme0 = currentTheme();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const bg = ctx.createRadialGradient(canvas.width / 2, canvas.height / 2, 40,
      canvas.width / 2, canvas.height / 2, Math.max(canvas.width, canvas.height) * 0.72);
    bg.addColorStop(0, '#1b2436'); bg.addColorStop(0.55, '#101623'); bg.addColorStop(1, '#070a12');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (view.portrait)
      ctx.setTransform(0, -view.scale, view.scale, 0, view.ox, view.oy + TABLE.w * view.scale);
    else
      ctx.setTransform(view.scale, 0, 0, view.scale, view.ox, view.oy);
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
    // v16 aligned geometry + v17 pocket cuts: felt INSIDE the nose
    // lines only (the lines physics rebounds on); cushion drawn below
    // as mitered segments around the recessed pocket holes.
    const cush = ctx.createLinearGradient(0, 0, TABLE.w, TABLE.h);
    cush.addColorStop(0, theme.felt[1]); cush.addColorStop(0.5, theme.felt[2]);
    cush.addColorStop(1, theme.felt[1]);
    // city felt with vignette + centre emblem (playfield only)
    const felt = ctx.createRadialGradient(TABLE.cx, TABLE.cy, 60, TABLE.cx, TABLE.cy, 640);
    felt.addColorStop(0, theme.felt[0]); felt.addColorStop(0.55, theme.felt[1]); felt.addColorStop(1, theme.felt[2]);
    ctx.fillStyle = felt;
    ctx.beginPath(); ctx.rect(TABLE.left, TABLE.top,
      TABLE.right - TABLE.left, TABLE.bottom - TABLE.top); ctx.fill();
    ctx.save();
    ctx.beginPath(); ctx.rect(TABLE.left, TABLE.top,
      TABLE.right - TABLE.left, TABLE.bottom - TABLE.top); ctx.clip();
    const feltTex = feltPattern(theme);
    if (feltTex) {
      ctx.fillStyle = feltTex;
      ctx.fillRect(TABLE.left, TABLE.top,
        TABLE.right - TABLE.left, TABLE.bottom - TABLE.top);
    }
    // brushed-cloth sheen bands (nap direction), very subtle
    ctx.strokeStyle = 'rgba(255,255,255,.028)'; ctx.lineWidth = 9;
    for (let x = TABLE.left - 40; x < TABLE.right + 60; x += 92) {
      ctx.beginPath(); ctx.moveTo(x, TABLE.top); ctx.lineTo(x + 30, TABLE.bottom); ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(TABLE.cx, TABLE.cy, 86, 0, Math.PI * 2);
    ctx.strokeStyle = theme.accent; ctx.globalAlpha = 0.28; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = theme.accent; ctx.globalAlpha = 0.22;
    ctx.font = '900 ' + (theme.emblem.length > 2 ? 40 : theme.emblem.length > 1 ? 52 : 64) + 'px system-ui';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.save(); ctx.translate(TABLE.cx, TABLE.cy);
    if (view.portrait) ctx.rotate(Math.PI / 2);
    ctx.fillText(theme.emblem, 0, -8);
    ctx.globalAlpha = 0.30; ctx.font = '800 17px system-ui';
    ctx.fillText(theme.name.toUpperCase(), 0, 42);
    ctx.restore();
    ctx.globalAlpha = 1;
    const vig = ctx.createRadialGradient(TABLE.cx, TABLE.cy, 240, TABLE.cx, TABLE.cy, 640);
    vig.addColorStop(0, 'rgba(0,0,0,0)'); vig.addColorStop(1, 'rgba(0,0,0,.42)');
    ctx.fillStyle = vig; ctx.fillRect(0, 0, TABLE.w, TABLE.h);
    ctx.restore();
    // v17 pocket holes: dark round hole recessed in the rail behind
    // the nose line, lower arc dipping past the nose between the jaw
    // tips. Drawn over felt/wood, then the cushion segments below
    // cover its sides, leaving the trapezoid cut as the mouth.
    for (const p of POCKET_VISUAL) {
      const r = p.visualR;
      const pg = ctx.createRadialGradient(p.vx + 3, p.vy + 4, 1, p.vx, p.vy, r);
      pg.addColorStop(0, '#000'); pg.addColorStop(0.62, '#030303');
      pg.addColorStop(0.9, '#141419'); pg.addColorStop(1, '#26262c');
      ctx.beginPath(); ctx.arc(p.vx, p.vy, r, 0, Math.PI * 2);
      ctx.fillStyle = pg; ctx.fill();
      // inner shadow on the rail side, faint catch light on felt side
      const outA = Math.atan2(p.outY, p.outX || 0.0001);
      ctx.beginPath(); ctx.arc(p.vx, p.vy, r - 2.5, outA - Math.PI * 0.55, outA + Math.PI * 0.55);
      ctx.strokeStyle = 'rgba(0,0,0,.9)'; ctx.lineWidth = 5; ctx.stroke();
      ctx.beginPath(); ctx.arc(p.vx, p.vy, r - 3.5, outA + Math.PI * 0.72, outA + Math.PI * 1.28);
      ctx.strokeStyle = 'rgba(255,255,255,.14)'; ctx.lineWidth = 2.5; ctx.stroke();
      // subtle rim only on the rail side (wood stays continuous there)
      ctx.beginPath(); ctx.arc(p.vx, p.vy, r + 1, outA - Math.PI * 0.5, outA + Math.PI * 0.5);
      ctx.strokeStyle = theme.accent; ctx.globalAlpha = 0.35; ctx.lineWidth = 2;
      ctx.stroke(); ctx.globalAlpha = 1;
    }
    // Cushion segments with straight mitered cut faces at every pocket
    // (reference cut): each segment is a polygon from jaw tip to jaw
    // tip along the nose, outer edge 24 units into the rail, ends cut
    // at 42.5 deg toward the pocket. Cut faces shaded darker so the
    // cut reads 3D; nose edge stroked = exact physics wall.
    const PV = POCKET_VISUAL;
    const segs = [
      [PV[0].tips[0], PV[1].tips[0], PV[1].outers[0], PV[0].outers[0]], // top-left
      [PV[1].tips[1], PV[2].tips[0], PV[2].outers[0], PV[1].outers[1]], // top-right
      [PV[3].tips[0], PV[4].tips[0], PV[4].outers[0], PV[3].outers[0]], // bottom-left
      [PV[4].tips[1], PV[5].tips[0], PV[5].outers[0], PV[4].outers[1]], // bottom-right
      [PV[0].tips[1], PV[3].tips[1], PV[3].outers[1], PV[0].outers[1]], // left
      [PV[2].tips[1], PV[5].tips[1], PV[5].outers[1], PV[2].outers[1]]  // right
    ];
    for (const [a, b, bo, ao] of segs) {
      const poly = () => {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
        ctx.lineTo(bo.x, bo.y); ctx.lineTo(ao.x, ao.y);
        ctx.closePath();
      };
      poly(); ctx.fillStyle = cush; ctx.fill();
      ctx.save(); poly(); ctx.clip();
      // shaded cut faces (darker cushion side) + bevel highlight
      ctx.strokeStyle = theme.felt[2]; ctx.globalAlpha = 0.85;
      ctx.lineWidth = 9; ctx.lineCap = 'butt';
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(ao.x, ao.y); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(bo.x, bo.y); ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = theme.glow; ctx.globalAlpha = 0.4; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo((a.x + ao.x) / 2, (a.y + ao.y) / 2);
      ctx.lineTo((b.x + bo.x) / 2, (b.y + bo.y) / 2); ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.restore();
      // nose edge = physics wall, stops exactly at the jaw tips
      ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = 3; ctx.lineCap = 'butt';
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      // crisp cut-face outline
      ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(ao.x, ao.y); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(bo.x, bo.y); ctx.stroke();
    }
    // head string + spots
    ctx.strokeStyle = 'rgba(255,233,187,.4)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(TABLE.headX, TABLE.top); ctx.lineTo(TABLE.headX, TABLE.bottom); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.5)';
    for (const [x, y] of [[TABLE.cueX, TABLE.cy], [TABLE.apexX, TABLE.cy], [TABLE.cx, TABLE.cy]]) {
      ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
    }
    // diamonds
    ctx.fillStyle = theme.diamond;
    for (let i = 1; i < 8; i++) {
      if (i === 4) continue;
      const x = TABLE.left + (TABLE.right - TABLE.left) * i / 8;
      for (const y of [15, TABLE.h - 15]) {
        ctx.save(); ctx.translate(x, y); ctx.rotate(Math.PI / 4); ctx.fillRect(-5, -5, 10, 10); ctx.fillStyle='rgba(255,255,255,.85)'; ctx.fillRect(-3.4,-3.4,3,3); ctx.fillStyle=theme.diamond; ctx.restore();
      }
    }
    for (let i = 1; i < 4; i++) {
      const y = TABLE.top + (TABLE.bottom - TABLE.top) * i / 4;
      for (const x of [15, TABLE.w - 15]) {
        ctx.save(); ctx.translate(x, y); ctx.rotate(Math.PI / 4); ctx.fillRect(-5, -5, 10, 10); ctx.fillStyle='rgba(255,255,255,.85)'; ctx.fillRect(-3.4,-3.4,3,3); ctx.fillStyle=theme.diamond; ctx.restore();
      }
    }
    const showAim = state.phase === 'aim' && (humanTurn() || guestAim);
    if (showAim) {
      const guide = aimGuide();
      const wrongAim = !!(guide.hitBall && isWrongTarget(state, guide.hitBall.id));
      const ex = guide.cue.x + guide.dx * guide.t, ey = guide.cue.y + guide.dy * guide.t;
      ctx.save();
      ctx.strokeStyle = wrongAim ? 'rgba(255,45,70,.95)' : 'rgba(255,255,255,.85)';
      ctx.lineWidth = 2.2; ctx.setLineDash(wrongAim ? [5, 6] : []);
      ctx.beginPath();
      ctx.moveTo(guide.cue.x + guide.dx * (BALL_R + 3), guide.cue.y + guide.dy * (BALL_R + 3));
      ctx.lineTo(ex, ey); ctx.stroke();
      ctx.setLineDash([]);
      if (guide.hitBall) {
        ctx.beginPath(); ctx.arc(ex, ey, BALL_R, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.stroke();
        const tx = guide.hitBall.x - ex, ty = guide.hitBall.y - ey;
        const tl = Math.hypot(tx, ty) || 1;
        ctx.strokeStyle = wrongAim ? 'rgba(255,45,70,.95)' : 'rgba(251,191,36,.95)'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(guide.hitBall.x, guide.hitBall.y);
        ctx.lineTo(guide.hitBall.x + tx / tl * 64, guide.hitBall.y + ty / tl * 64); ctx.stroke();
      }
      // detailed cue stick; pull-back grows with power, lunges on strike
      let pull = 10 + power * 0.72; // pull-back matches % exactly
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
      const cueDesign = cueById(state.cueIds && state.cueIds[state.turn]);
      const base = BALL_R + pull;
      seg(base + 6, base + 330, 13, 'rgba(0,0,0,.35)');            // shadow
      seg(base, base + 12, 8, cueDesign.tip);                      // tip
      seg(base + 10, base + 26, 9, cueDesign.ferrule);             // ferrule
      const shaft = ctx.createLinearGradient(...at(base + 24), ...at(base + 210));
      shaft.addColorStop(0, cueDesign.shaft[0]); shaft.addColorStop(1, cueDesign.shaft[1]);
      seg(base + 24, base + 210, 10, shaft);                       // shaft
      seg(base + 210, base + 222, 12, cueDesign.ring);             // ring
      seg(base + 222, base + 310, 13, cueDesign.wrap);             // wrap
      if (cueDesign.pattern === 'bands') {
        for (let d = base + 232; d < base + 306; d += 13) seg(d, d + 5, 13.5, cueDesign.stripe);
      } else if (cueDesign.pattern === 'diamonds') {
        for (let d = base + 236; d < base + 306; d += 18) {
          const [px, py] = at(d);
          ctx.save(); ctx.translate(px, py); ctx.rotate(Math.PI / 4);
          ctx.fillStyle = cueDesign.stripe; ctx.fillRect(-4.5, -4.5, 9, 9); ctx.restore();
        }
      } else if (cueDesign.pattern === 'carbon') {
        for (let d = base + 228; d < base + 308; d += 7) seg(d, d + 2.5, 13.5, cueDesign.stripe);
      } else { // plain: one elegant stripe
        seg(base + 258, base + 270, 13.5, cueDesign.stripe);
      }
      seg(base + 310, base + 326, 13, cueDesign.butt);             // butt cap
      ctx.restore();
    }
    if (state.phase === 'ballInHand' && humanTurn()) {
      const cue = cueBall(state);
      const ok = validCueSpot(state, cue.x, cue.y);
      ctx.save();
      ctx.strokeStyle = ok ? '#fbbf24' : '#ff2038'; ctx.lineWidth = 3; ctx.setLineDash([6, 6]);
      ctx.beginPath(); ctx.arc(cue.x, cue.y, BALL_R + 8, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
      drawPlaceHand(cue.x, cue.y - BALL_R - 20, view.portrait);
    }
    // ONE very soft, tight contact shadow directly under each ball.
    // (v10: removed the extra offset shadow + ambient-occlusion ellipse +
    // motion streak that made balls look fake with additional shadows.)
    for (const b of state.balls) {
      if (!b.active) continue;
      const sx = b.x, sy = b.y + BALL_R * 0.22;
      const sh = ctx.createRadialGradient(sx, sy, 1, sx, sy, BALL_R * 1.02);
      sh.addColorStop(0, 'rgba(0,0,0,.20)');
      sh.addColorStop(0.65, 'rgba(0,0,0,.10)');
      sh.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.beginPath();
      ctx.ellipse(sx, sy, BALL_R * 0.98, BALL_R * 0.78, 0, 0, Math.PI * 2);
      ctx.fillStyle = sh; ctx.fill();
    }
    for (const b of state.balls) if (b.active) drawBall(b);
    // balls dropping into the pocket: slide to the hole, shrink, fade
    const nowMs = performance.now();
    fallingBalls = fallingBalls.filter(f => nowMs - f.t < 300);
    for (const f of fallingBalls) {
      const k = (nowMs - f.t) / 300, ease = k * k;
      const ghost = { ...f.ball,
        x: f.ball.x + (f.px - f.ball.x) * ease,
        y: f.ball.y + (f.py - f.ball.y) * ease };
      ctx.save();
      ctx.globalAlpha = 1 - ease * 0.85;
      ctx.translate(ghost.x, ghost.y);
      ctx.scale(1 - ease * 0.45, 1 - ease * 0.45);
      ctx.translate(-ghost.x, -ghost.y);
      drawBall(ghost);
      ctx.restore();
    }
    if (showAim) { // red no-entry marker over a wrong-group target
      const guide2 = aimGuide();
      if (guide2.hitBall && isWrongTarget(state, guide2.hitBall.id)) {
        const hb = guide2.hitBall, r = BALL_R + 7;
        ctx.save();
        ctx.strokeStyle = '#ff2038'; ctx.lineWidth = 5; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(hb.x, hb.y, r, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(hb.x - r * 0.72, hb.y + r * 0.72);
        ctx.lineTo(hb.x + r * 0.72, hb.y - r * 0.72); ctx.stroke();
        ctx.fillStyle = '#ff2038'; ctx.font = '900 15px system-ui';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.save(); ctx.translate(hb.x, hb.y - r - 14);
        if (view.portrait) ctx.rotate(Math.PI / 2);
        ctx.fillText('Wrong ball', 0, 0); ctx.restore();
        ctx.restore();
      }
    }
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
    const rawMs = lastTs ? ts - lastTs : 16;
    const dt = Math.min(rawMs / 1000 || 0, 0.05);
    lastTs = ts;
    // Adaptive quality: if frames run consistently slow, drop a resolution
    // tier (3x -> 2x -> 1.5x -> 1x) so play stays smooth on weaker phones.
    if (isPlaying && rawMs > 0 && rawMs < 250) {
      frameMsEma = frameMsEma * 0.92 + rawMs * 0.08;
      if (frameMsEma > 26 && ++slowFrames > 90) {
        const next = nextDprTier(renderDpr, frameMsEma);
        slowFrames = 0; frameMsEma = 16;
        if (next !== renderDpr) { renderDpr = next; resize(); }
      } else if (frameMsEma <= 26) slowFrames = 0;
    }
    const menuOpen = !$('pauseOverlay').classList.contains('hidden');
    if (menuOpen) accumulator = 0;
    if (state.phase === 'moving' && !menuOpen) {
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
            const pb = state.balls[e.id];
            if (pb) fallingBalls.push({ ball: { ...pb }, px: e.x, py: e.y, t: performance.now() });
            effects.push({ x: e.x, y: e.y, t: performance.now(), life: 620, size: 58, color: e.id === 0 ? '#ffffff' : '#ff4d63' });
          }
          else if (e.type === 'rail') sndRail();
        }
        accumulator -= step;
        if (ballsSettled(state)) break;
      }
      // Turn resolves only once balls have stopped travelling AND spinning.
      if (ballsSettled(state) && state.phase === 'moving') onShotSettled();
      else if (state.phase === 'moving' &&
               !state.balls.some(b => b.active && (b.vx !== 0 || b.vy !== 0))) {
        const banner = $('banner');
        const txt = 'Ball spinning — wait for it to settle…';
        if (banner && banner.textContent !== txt) banner.textContent = txt;
      }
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
    guestAim = null; power = 0; syncPowerUI();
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
      send({ type: 'shot', angle, power: pow, spinX: useSpin.x, spinY: useSpin.y, cueX: cue.x, cueY: cue.y, tableId: state.tableId, cueId: selectedCueId });
    }
    striking = { start: performance.now() };
    updateUI();
    setTimeout(() => {
      striking = null;
      if (state.phase === 'aim') shoot(state, angle, pow, useSpin);
      spin = { x: 0, y: 0 }; power = 0; syncSpinUI(); syncPowerUI();
      updateUI();
    }, 175);
  }

  // ----- input -----
  function canvasPoint(ev) {
    const r = canvas.getBoundingClientRect();
    const px = (ev.clientX - r.left) / (r.width || view.cssW) * canvas.width;
    const py = (ev.clientY - r.top) / (r.height || view.cssH) * canvas.height;
    return displayToLogical(view, px, py);
  }
  let dragging = false;
  // Cue-pull gesture: touch on/near the cue stick (behind the cue ball,
  // along the aim line) and drag backwards to pull, release to strike.
  // Dragging anywhere else on the table aims, as before.
  let cuePull = null; // {startProj} projection of touch along -aim at grab
  function cuePullZone(p) {
    if (state.phase !== 'aim') return false;
    const cue = cueBall(state);
    const dx = Math.cos(aimAngle), dy = Math.sin(aimAngle);
    const rx = p.x - cue.x, ry = p.y - cue.y;
    const along = rx * dx + ry * dy;          // <0 behind the ball
    const perp = Math.abs(rx * -dy + ry * dx);
    return along < -BALL_R * 0.4 && along > -430 && perp < 52;
  }
  let placeDrag = null; // {startX,startY} while dragging cue ball to place
  function confirmPlacement() {
    const cue = cueBall(state);
    if (!validCueSpot(state, cue.x, cue.y)) return false;
    if (mode === 'online' && onlineRole === 'guest') {
      send({ type: 'place', x: cue.x, y: cue.y });
      state.phase = 'aim'; resetAimToRack(); updateUI();
    } else {
      state.phase = 'aim'; resetAimToRack(); updateUI();
      if (mode === 'online' && onlineRole === 'host' && onlineConnected) broadcastState();
    }
    return true;
  }
  canvas.addEventListener('pointerdown', (ev) => {
    if (!humanTurn() || striking) return;
    try { canvas.setPointerCapture(ev.pointerId); } catch (e) {}
    const p = canvasPoint(ev);
    if (state.phase === 'aim' && !guestShotSent && cuePullZone(p)) {
      const cue = cueBall(state);
      cuePull = { startProj: (p.x - cue.x) * -Math.cos(aimAngle) +
                             (p.y - cue.y) * -Math.sin(aimAngle) };
      return;
    }
    if (state.phase === 'ballInHand') {
      const cue = cueBall(state);
      if (Math.hypot(p.x - cue.x, p.y - cue.y) > 120) return; // grab the white ball / hand
      placeDrag = { startX: cue.x, startY: cue.y };
    }
    dragging = true;
    handleDrag(ev);
  });
  canvas.addEventListener('pointermove', (ev) => {
    if (cuePull) {
      const p = canvasPoint(ev);
      const cue = cueBall(state);
      const proj = (p.x - cue.x) * -Math.cos(aimAngle) +
                   (p.y - cue.y) * -Math.sin(aimAngle);
      const pulled = Math.max(0, proj - cuePull.startProj);
      power = pullPowerFromFraction(pulled / 300); // ~300 table units = full pull
      syncPowerUI(); sendAimThrottled();
      return;
    }
    if (dragging) handleDrag(ev);
  });
  canvas.addEventListener('pointerup', () => {
    if (cuePull) { cuePull = null; releasePull(); return; }
    dragging = false;
    if (placeDrag && state.phase === 'ballInHand' && humanTurn()) {
      const cue = cueBall(state);
      if (!confirmPlacement()) { cue.x = placeDrag.startX; cue.y = placeDrag.startY; updateUI(); }
    }
    placeDrag = null;
  });
  canvas.addEventListener('pointercancel', () => {
    if (cuePull) { cuePull = null; cancelPull(); }
    dragging = false;
    if (placeDrag && state.phase === 'ballInHand') {
      const cue = cueBall(state);
      cue.x = placeDrag.startX; cue.y = placeDrag.startY; updateUI();
    }
    placeDrag = null;
  });
  function handleDrag(ev) {
    const p = canvasPoint(ev);
    if (state.phase === 'ballInHand') {
      const x = clamp(p.x, TABLE.left + BALL_R, TABLE.right - BALL_R);
      const y = clamp(p.y, TABLE.top + BALL_R, TABLE.bottom - BALL_R);
      const c = cueBall(state); c.x = x; c.y = y; c.active = true; // red ring if invalid; release returns it
    } else if (state.phase === 'aim') {
      const cue = cueBall(state);
      if (Math.hypot(p.x - cue.x, p.y - cue.y) > 12) {
        aimAngle = Math.atan2(p.y - cue.y, p.x - cue.x);
        syncWrongWarning();
        sendAimThrottled();
      }
    }
  }
  function sendAimThrottled() {
    if (mode !== 'online' || !onlineConnected) return;
    const now = Date.now();
    if (now - lastAimSent < 120) return;
    lastAimSent = now;
    send({ type: 'aim', angle: aimAngle, power, spinX: spin.x, spinY: spin.y, cueId: selectedCueId });
  }
  const fineAim = (deg) => {
    if (state.phase !== 'aim' || !humanTurn()) return;
    aimAngle += deg * Math.PI / 180;
    syncWrongWarning();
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

  // fine-aim ruler: drag up/down (landscape) or left/right (portrait) for fine aim.
  // Pointer rotation maps to a small aim change via aimWheelDelta (0.12x),
  // so a big thumb sweep makes a precise adjustment. Vertical drags near
  // the rim work too because they change the pointer angle around centre.
  const aimWheel = $('aimWheel');
  let wheelDragging = false, wheelLastAngle = null, wheelLastX = null, wheelLastY = null;
  const wheelPointerAngle = (ev) => {
    const r = aimWheel.getBoundingClientRect();
    return Math.atan2(ev.clientY - (r.top + r.height / 2),
                      ev.clientX - (r.left + r.width / 2));
  };
  const wheelAllowed = () => state.phase === 'aim' && humanTurn() && !striking;
  aimWheel.addEventListener('pointerdown', (ev) => {
    if (!wheelAllowed()) return;
    ev.preventDefault();
    wheelDragging = true;
    wheelLastAngle = wheelPointerAngle(ev);
    wheelLastX = ev.clientX; wheelLastY = ev.clientY;
    try { aimWheel.setPointerCapture(ev.pointerId); } catch (e) {}
    aimWheel.classList.add('active');
  });
  aimWheel.addEventListener('pointermove', (ev) => {
    if (!wheelDragging) return;
    if (!wheelAllowed()) { wheelDragging = false; aimWheel.classList.remove('active'); return; }
    if (view.portrait) { // horizontal fine-aim ruler along the bottom
      const dxPx = ev.clientX - (wheelLastX === null ? ev.clientX : wheelLastX);
      wheelLastX = ev.clientX;
      aimAngle = normalizeAngle(aimAngle + dxPx * 0.00045);
    } else { // landscape vertical fine-aim ruler: drag up/down
      const dyPx = ev.clientY - (wheelLastY === null ? ev.clientY : wheelLastY);
      wheelLastY = ev.clientY;
      aimAngle = normalizeAngle(aimAngle + fineAimRulerDelta(dyPx));
    }
    syncWrongWarning();
    aimWheel.style.setProperty('--wheel-rot', (aimAngle * 180 / Math.PI) + 'deg');
    sendAimThrottled();
  });
  const wheelStop = () => { wheelDragging = false; wheelLastAngle = null; wheelLastX = null; wheelLastY = null; aimWheel.classList.remove('active'); };
  aimWheel.addEventListener('pointerup', wheelStop);
  aimWheel.addEventListener('pointercancel', wheelStop);
  aimWheel.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowLeft' || ev.key === 'ArrowDown') { ev.preventDefault(); fineAim(-0.1); }
    if (ev.key === 'ArrowRight' || ev.key === 'ArrowUp') { ev.preventDefault(); fineAim(0.1); }
  });

  // Shooting cue: pull it DOWN to set power (stick slides down,
  // table cue pulls back in sync), RELEASE to strike. Push back up to
  // near-zero and release to cancel. This is the primary shooting control
  // in both portrait and landscape; there is no shoot button.
  const shootCue = $('shootCue');
  let shootCueDrag = null; // {startY, startFrac, travelPx}
  const canPull = () => humanTurn() && state.phase === 'aim' && !striking && !guestShotSent;
  shootCue.addEventListener('pointerdown', (ev) => {
    if (!canPull()) return;
    ev.preventDefault();
    const r = shootCue.getBoundingClientRect();
    shootCueDrag = {
      startY: ev.clientY,
      startFrac: pullFractionFromPower(power),
      travelPx: clamp((r.height || 300) * 0.55, 180, 340) // long pull: ~3px per 1%
    };
    try { shootCue.setPointerCapture(ev.pointerId); } catch (e) {}
    shootCue.classList.add('pulling');
  });
  shootCue.addEventListener('pointermove', (ev) => {
    if (!shootCueDrag) return;
    if (!canPull()) { shootCueDrag = null; shootCue.classList.remove('pulling'); cancelPull(); return; }
    const frac = shootCuePullFraction(shootCueDrag.startFrac,
      ev.clientY - shootCueDrag.startY, shootCueDrag.travelPx);
    power = pullPowerFromFraction(frac);
    syncPowerUI(); sendAimThrottled();
  });
  const shootCueRelease = () => {
    if (!shootCueDrag) return;
    shootCueDrag = null;
    shootCue.classList.remove('pulling');
    releasePull(); // strike, or cancel if pushed back below the threshold
  };
  shootCue.addEventListener('pointerup', shootCueRelease);
  shootCue.addEventListener('pointercancel', () => {
    shootCueDrag = null; shootCue.classList.remove('pulling'); cancelPull();
  });
  shootCue.addEventListener('keydown', (ev) => {
    // Keyboard accessibility (no visible button): arrows pull the cue,
    // Enter/Space release the shot at the current power.
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowRight' ||
        ev.key === 'ArrowUp' || ev.key === 'ArrowLeft') {
      ev.preventDefault();
      const down = ev.key === 'ArrowDown' || ev.key === 'ArrowRight';
      power = clamp(power + (down ? 2 : -2), 0, 100);
      syncPowerUI(); sendAimThrottled();
    } else if ((ev.key === 'Enter' || ev.key === ' ') && canPull()) {
      ev.preventDefault(); releasePull();
    }
  });
  // spin / english widget: tap or drag anywhere on the disc.
  // v10 fix: v9 called setPointerCapture() unguarded BEFORE applying the
  // value, so on phones where capture throws the dot never moved. Apply
  // first, capture in try/catch, and also track on window as a fallback.
  const spinBall = $('spinBall');
  let spinDragging = false;
  const setSpinFromEvent = (ev) => {
    const t = (ev.changedTouches && ev.changedTouches[0]) || ev;
    spin = spinFromPoint(t.clientX, t.clientY, spinBall.getBoundingClientRect());
    syncSpinUI(); sendAimThrottled();
  };
  const spinAllowed = () => humanTurn() && state.phase === 'aim' && !striking;
  const spinStart = (ev) => {
    if (!spinAllowed()) return;
    ev.preventDefault(); ev.stopPropagation();
    spinDragging = true;
    setSpinFromEvent(ev); // move the dot first — never blocked by capture
    try { spinBall.setPointerCapture(ev.pointerId); } catch (e) {}
  };
  const spinMove = (ev) => {
    if (!spinDragging) return;
    ev.preventDefault();
    setSpinFromEvent(ev);
  };
  const spinEnd = () => { spinDragging = false; };
  spinBall.addEventListener('pointerdown', spinStart);
  spinBall.addEventListener('pointermove', spinMove);
  spinBall.addEventListener('pointerup', spinEnd);
  spinBall.addEventListener('pointercancel', spinEnd);
  spinBall.addEventListener('touchstart', spinStart, { passive: false });
  spinBall.addEventListener('touchmove', spinMove, { passive: false });
  spinBall.addEventListener('touchend', spinEnd);
  spinBall.addEventListener('touchcancel', spinEnd);
  window.addEventListener('pointermove', spinMove);
  window.addEventListener('pointerup', spinEnd);
  spinBall.addEventListener('keydown', (ev) => {
    const step = 0.15; let used = true;
    if (ev.key === 'ArrowUp') spin.y = clamp(spin.y + step, -1, 1);
    else if (ev.key === 'ArrowDown') spin.y = clamp(spin.y - step, -1, 1);
    else if (ev.key === 'ArrowLeft') spin.x = clamp(spin.x - step, -1, 1);
    else if (ev.key === 'ArrowRight') spin.x = clamp(spin.x + step, -1, 1);
    else used = false;
    if (used) { ev.preventDefault(); syncSpinUI(); sendAimThrottled(); }
  });
  const spinToggleBtn = $('spinToggleBtn');
  const closeSpin = () => {
    document.body.classList.remove('spin-open');
    if (spinToggleBtn) spinToggleBtn.setAttribute('aria-expanded', 'false');
  };
  if (spinToggleBtn) spinToggleBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    const open = document.body.classList.toggle('spin-open');
    spinToggleBtn.setAttribute('aria-expanded', String(open));
  });
  // Tap anywhere outside the spin panel/button closes it (and that tap
  // still aims normally — we only close, never swallow the event).
  document.addEventListener('pointerdown', (ev) => {
    if (!document.body.classList.contains('spin-open')) return;
    if (ev.target && ev.target.closest &&
        ev.target.closest('.spin-wrap, #spinToggleBtn')) return;
    closeSpin();
  });
  $('spinReset').addEventListener('click', (ev) => {
    ev.stopPropagation();
    spin = { x: 0, y: 0 }; syncSpinUI(); sendAimThrottled();
  });
  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (e.key === 'ArrowLeft') fineAim(-0.18);
    else if (e.key === 'ArrowRight') fineAim(0.18);
    else if ((e.key === ' ' || e.key === 'Enter') && state.phase === 'aim' && humanTurn()) { e.preventDefault(); releasePull(); } // fires exactly at the % shown
  });

  function syncMuteUI() {
    const home = $('muteBtn');
    if (home) { home.textContent = muted ? '🔇' : '🔊'; home.setAttribute('aria-pressed', String(muted)); }
    const t = $('muteToggleBtn');
    if (t) { t.textContent = muted ? 'Unmute Sound' : 'Mute Sound'; t.setAttribute('aria-pressed', String(muted)); }
  }
  const toggleMute = () => {
    muted = !muted;
    try { localStorage.setItem('8br-muted', muted ? '1' : '0'); } catch (e) {}
    syncMuteUI();
  };
  $('muteBtn').addEventListener('click', toggleMute);
  $('muteToggleBtn').addEventListener('click', toggleMute);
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
  // Landscape-first opening (v8): the game opens/plays ROTATED (landscape),
  // not flat. Browsers only allow fullscreen + orientation lock from a user
  // gesture, so we attempt it on PLAY, on rematch/resume, and on the first
  // tap anywhere while portrait. If the lock is blocked (iOS Safari, some
  // in-app browsers), a friendly rotate overlay asks the player to turn the
  // phone sideways; after an attempt they may also continue upright — the
  // portrait vertical table remains as a fallback, never a hard block.
  const isPortraitNow = () => (window.innerHeight || 0) > (window.innerWidth || 0);
  const isTouchPhone = () => {
    try {
      return !window.matchMedia || window.matchMedia('(pointer: coarse)').matches;
    } catch (e) { return true; }
  };
  let portraitFallback = false;   // player chose / settled for upright play
  let landscapeTapTried = false;  // first-tap attempt already made
  async function enterLandscape() {
    try {
      const el = document.documentElement;
      if (el && el.requestFullscreen && !document.fullscreenElement) {
        try { await el.requestFullscreen({ navigationUI: 'hide' }); }
        catch (e) { await el.requestFullscreen(); }
      }
    } catch (e) { /* fullscreen blocked: lock will fail too, overlay helps */ }
    try {
      if (screen.orientation && screen.orientation.lock)
        await screen.orientation.lock('landscape');
    } catch (e) { /* lock blocked: player rotates manually or plays upright */ }
    setTimeout(() => { resize(); syncRotateOverlay(); }, 80);
    setTimeout(syncRotateOverlay, 450); // rotation may land a beat later
  }
  function syncRotateOverlay() {
    const el = $('rotateOverlay');
    if (!el) return;
    const show = isPortraitNow() && !portraitFallback && isTouchPhone();
    el.classList.toggle('hidden', !show);
    const sub = $('rotateSub');
    if (sub) sub.textContent = isPlaying
      ? 'The table is bigger sideways. Tap below and the game will rotate for you — or turn your phone.'
      : '8 Ball Red opens sideways, like a real pool table. Tap below to rotate — or turn your phone.';
  }
  async function attemptLandscapeFromTap() {
    landscapeTapTried = true;
    await enterLandscape();
    // Give the rotation a moment; if still upright, don't trap the player:
    // hide the overlay and let them play portrait as the fallback.
    setTimeout(() => {
      if (isPortraitNow()) { portraitFallback = true; syncRotateOverlay(); resize(); }
    }, 600);
  }
  function exitFullscreenLandscape() {
    try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch (e) {}
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        const r = document.exitFullscreen();
        if (r && r.catch) r.catch(() => {});
      }
    } catch (e) {}
  }
  function showGame() {
    isPlaying = true;
    syncRotateOverlay();
    document.body.classList.add('playing');
    $('menuScreen').classList.add('hidden');
    $('gameScreen').classList.remove('hidden');
    $('pauseOverlay').classList.add('hidden');
    resize();
    updateOrientationUI();
  }
  function showMenu() {
    isPlaying = false;
    onlinePanelOpen = false;
    document.body.classList.remove('playing');
    $('pauseOverlay').classList.add('hidden');
    $('gameScreen').classList.add('hidden');
    $('menuScreen').classList.remove('hidden');
    exitFullscreenLandscape();
    syncMenuStats();
    updateOrientationUI();
    syncRotateOverlay();
  }
  $('playBtn').addEventListener('click', () => {
    if (mode !== 'online') onlineRole = null;
    onlinePanelOpen = mode === 'online';
    showGame();
    enterLandscape(); // inside the tap gesture: fullscreen + rotate to landscape
    newGame(false);
    updateUI();
    if (mode === 'online' && typeof Peer === 'undefined')
      setOnlineStatus('Online library could not load (no internet/CDN blocked). Local modes still work — try again when online.');
  });
  const pullHintEl = $('pullHint');
  if (pullHintEl) pullHintEl.addEventListener('click', markPullHintSeen);
  $('cueBtn').addEventListener('click', openMenu);
  let exitStep = 0; // 0 menu, 1 first ask, 2 second ask
  function syncExitConfirm() {
    const box = $('exitConfirm');
    box.classList.toggle('hidden', exitStep === 0);
    if (exitStep === 1) { $('exitConfirmText').textContent = 'Exit this game?'; $('exitNoBtn').textContent = 'No, stay'; }
    if (exitStep === 2) { $('exitConfirmText').textContent = 'Are you sure? Your game will end.'; $('exitNoBtn').textContent = 'Cancel'; }
  }
  function openMenu() { exitStep = 0; syncExitConfirm(); syncMuteUI(); $('pauseOverlay').classList.remove('hidden'); syncCuePicker(); }
  $('menuBtn').addEventListener('click', openMenu);
  $('exitGameBtn').addEventListener('click', () => { exitStep = 1; syncExitConfirm(); });
  $('exitNoBtn').addEventListener('click', () => { exitStep = 0; syncExitConfirm(); });
  $('exitYesBtn').addEventListener('click', () => {
    if (exitStep === 1) { exitStep = 2; syncExitConfirm(); return; }
    if (exitStep === 2) { exitStep = 0; syncExitConfirm(); showMenu(); }
  });
  $('resumeBtn').addEventListener('click', () => {
    exitStep = 0; syncExitConfirm();
    $('pauseOverlay').classList.add('hidden');
    enterLandscape();
  });
  $('onlineBtn').addEventListener('click', () => { onlinePanelOpen = !onlinePanelOpen; updateUI(); });
  $('closeOnlineBtn').addEventListener('click', () => { onlinePanelOpen = false; updateUI(); });
  $('pauseNewBtn').addEventListener('click', () => { $('pauseOverlay').classList.add('hidden'); enterLandscape(); newGame(false); });
  $('pauseRematchBtn').addEventListener('click', () => { $('pauseOverlay').classList.add('hidden'); $('rematchBtn').click(); });
  // stop pull-to-refresh / pinch-zoom gestures stealing shots during play
  $('gameScreen').addEventListener('touchmove', (ev) => {
    if (ev.target.closest && ev.target.closest('.pause-overlay, .online')) return;
    if (isPlaying) ev.preventDefault();
  }, { passive: false });
  document.addEventListener('gesturestart', (ev) => { if (isPlaying) ev.preventDefault(); });
  $('winMenuBtn').addEventListener('click', showMenu);
  $('winRematchBtn').addEventListener('click', () => $('rematchBtn').click());
  $('newGameBtn').addEventListener('click', () => newGame(false));
  $('rematchBtn').addEventListener('click', () => {
    if (mode === 'online' && onlineRole === 'guest') {
      setOnlineStatus('Ask the room host to start the rematch.');
      return;
    }
    enterLandscape(); // rematch tap: re-assert landscape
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
    best.power = Math.round(clamp(best.power + (Math.random() * 2 - 1) * ai.powerJitter, 18, 96)); // integer %: shown = applied
    if (state.isBreak) { best.angle = Math.atan2(TABLE.cy - cue.y, TABLE.apexX - cue.x) + (Math.random() - 0.5) * 0.03; best.power = 92; }
    return best;
  }
  function maybeAITurn() {
    clearTimeout(aiTimer);
    if (!$('pauseOverlay').classList.contains('hidden')) { aiTimer = setTimeout(maybeAITurn, 600); return; }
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
        aimAngle = shot.angle;
        // Animate the shooting cue pulling down, then release to strike,
        // mirroring the human gesture.
        aiPulling = true; power = 0; syncPowerUI(); updateUI();
        const pullStart = Date.now(), pullMs = 700;
        const pullStep = () => {
          if (mode !== 'ai' || state.turn !== 1 || state.phase !== 'aim') {
            aiPulling = false; power = 0; syncPowerUI(); return;
          }
          const t = clamp((Date.now() - pullStart) / pullMs, 0, 1);
          power = Math.round(shot.power * (t * t * (3 - 2 * t))); // smoothstep pull
          syncPowerUI();
          if (t < 1) { aiTimer = setTimeout(pullStep, 30); return; }
          aiPulling = false;
          doShoot(aimAngle, shot.power);
        };
        aiTimer = setTimeout(pullStep, 30);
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
        send({ type: 'hello', name: $('name0').value.trim() || 'Player 2', cueId: selectedCueId });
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
        if (validCueId(msg.cueId)) { opponentCueId = msg.cueId; state.cueIds[1] = msg.cueId; }
        state.names[1] = msg.name.slice(0, 16) || 'Friend';
        $('name1').value = state.names[1];
        send({ type: 'welcome', name: state.names[0], tableId: state.tableId, cueId: selectedCueId });
        broadcastState(); updateUI();
      } else if (state.turn !== 1) {
        return; // guest intents only on guest's turn
      } else if (msg.type === 'aim' && state.phase === 'aim') {
        if (validCueId(msg.cueId)) { opponentCueId = msg.cueId; state.cueIds[1] = msg.cueId; }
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
        if (validCueId(msg.cueId)) { opponentCueId = msg.cueId; state.cueIds[1] = msg.cueId; }
        doShoot(msg.angle, msg.power, spinFromMsg(msg)); // broadcasts 'shot', state on settle
      }
    } else if (onlineRole === 'guest') {
      if (msg.type === 'welcome') {
        if (validCueId(msg.cueId)) { opponentCueId = msg.cueId; state.cueIds[0] = msg.cueId; }
        state.names[0] = msg.name.slice(0, 16) || 'Host';
        if (validTableId(msg.tableId)) { state.tableId = msg.tableId; selectedTableId = msg.tableId; syncTablePicker(); }
        setOnlineStatus('Connected to host. Host breaks first.');
      } else if (msg.type === 'shot' && state.phase !== 'moving') {
        guestShotSent = false;
        if (validCueId(msg.cueId)) { opponentCueId = msg.cueId; state.cueIds[0] = msg.cueId; }
        if (validTableId(msg.tableId)) state.tableId = msg.tableId;
        const cue = cueBall(state); cue.x = msg.cueX; cue.y = msg.cueY; cue.active = true;
        aimAngle = msg.angle; power = msg.power; spin = spinFromMsg(msg);
        syncPowerUI(); syncSpinUI();
        striking = { start: performance.now() };
        updateUI();
        setTimeout(() => { // simulate locally; host state reconciles on settle
          striking = null;
          if (state.phase === 'aim') shoot(state, msg.angle, msg.power, spinFromMsg(msg));
          spin = { x: 0, y: 0 }; power = 0; syncSpinUI(); syncPowerUI(); updateUI();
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
        if (validCueId(msg.cueId)) { opponentCueId = msg.cueId; state.cueIds[0] = msg.cueId; }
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
  document.querySelectorAll('.cue-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!validCueId(btn.dataset.cue)) return;
      selectedCueId = btn.dataset.cue;
      applySelectedCue();
      saveSettings(); syncCuePicker();
      sendAimThrottled(); // online friend sees the new cue on your turn
    });
  });
  syncTablePicker(); syncDifficultyUI(); syncCuePicker();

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
      navigator.serviceWorker.register('sw.js?v=17').then((reg) => reg.update()).catch(() => { /* offline cache is optional */ });
    });
  }

  // Rotate overlay: tap = attempt fullscreen+landscape lock; if the phone
  // stays upright (lock blocked), play continues portrait as fallback.
  const rotateOverlayEl = $('rotateOverlay');
  if (rotateOverlayEl) {
    rotateOverlayEl.addEventListener('click', (ev) => {
      if (ev.target && ev.target.id === 'rotateContinueBtn') return;
      attemptLandscapeFromTap();
    });
  }
  const rotateContinueBtn = $('rotateContinueBtn');
  if (rotateContinueBtn) rotateContinueBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    portraitFallback = true;
    landscapeTapTried = true;
    syncRotateOverlay(); resize();
  });
  // First tap anywhere while portrait also attempts the rotation (gesture
  // requirement), unless the player already chose upright play.
  document.addEventListener('pointerdown', (ev) => {
    if (landscapeTapTried || portraitFallback || !isPortraitNow() || !isTouchPhone()) return;
    if (ev.target && ev.target.id === 'rotateContinueBtn') return;
    attemptLandscapeFromTap();
  });

  // ----- init -----
  syncMenuStats(); syncPowerUI(); syncSpinUI(); syncMuteUI();
  syncRotateOverlay();
  newGame(false);
  resize();
  requestAnimationFrame(frame);
}
