// owl-barista-20261217
// One deterministic picture, drawn entirely from code: a tiny sleepy owl
// barista in a cozy morning cafe, one eye half-shut, pouring steamed milk
// into a big ceramic mug. The latte-art heart on the coffee is hilariously
// crooked -- rotated, one lobe swollen, tail bent -- and that is the joke.
// No network, no dependencies: shapes are rasterised into a supersampled
// buffer, box-downsampled, and encoded as PNG with node:zlib only.
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const SIZE = 1024; // final image is SIZE x SIZE, inside the image gate
const SS = 2; // supersampling factor for anti-aliasing
const W = SIZE * SS;
const buf = new Uint8Array(W * W * 3);

type RGB = [number, number, number];
const rgb = (hex: string): RGB => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];

// Palette: warm morning cafe, owl browns, teal apron, red mug.
const C = {
  wallTop: rgb("#f7dfba"), wallBot: rgb("#eebd8d"),
  windowSky: rgb("#ffe9b8"), windowSky2: rgb("#ffd98a"), sun: rgb("#fff3cf"),
  wood: rgb("#9a6238"), woodDark: rgb("#7c4c28"), woodLight: rgb("#b57e4c"),
  shelf: rgb("#8a5a34"), jarA: rgb("#c96f4a"), jarB: rgb("#7fa08a"), jarC: rgb("#d9a441"),
  lampShade: rgb("#b5502f"), lampGlow: rgb("#ffdf9e"),
  owl: rgb("#8a5a38"), owlDark: rgb("#6e4527"), owlLight: rgb("#a87448"),
  belly: rgb("#f3dfC0"), faceDisc: rgb("#f7e8cb"), wing: rgb("#77502f"),
  ink: rgb("#33241a"), eyeWhite: rgb("#fffaf0"), beak: rgb("#e8912d"),
  blush: rgb("#e89a7a"), apron: rgb("#2e7d74"), apronDark: rgb("#22635c"),
  apronTrim: rgb("#f2d492"), pitcher: rgb("#c9ccd1"), pitcherDark: rgb("#9aa0a8"),
  milk: rgb("#fffaf2"), mug: rgb("#c0392b"), mugDark: rgb("#992d21"),
  mugCream: rgb("#f7ead2"), coffee: rgb("#5a3620"), coffeeLight: rgb("#74482a"),
  crema: rgb("#a9743f"), heart: rgb("#f6e3c2"), steam: rgb("#ffffff"),
  leaf: rgb("#5d8a5a"), leafDark: rgb("#47703f"), pot: rgb("#b5502f"),
};

function px(x: number, y: number, col: RGB, a = 1): void {
  if (x < 0 || y < 0 || x >= W || y >= W) return;
  const i = (y * W + x) * 3;
  buf[i] = Math.round(buf[i] * (1 - a) + col[0] * a);
  buf[i + 1] = Math.round(buf[i + 1] * (1 - a) + col[1] * a);
  buf[i + 2] = Math.round(buf[i + 2] * (1 - a) + col[2] * a);
}

// Fill every supersampled pixel whose centre (in 1024-space) passes `inside`.
function paint(
  x0: number, y0: number, x1: number, y1: number,
  inside: (x: number, y: number) => boolean, col: RGB, a = 1,
): void {
  const sx0 = Math.max(0, Math.floor(x0 * SS)), sx1 = Math.min(W - 1, Math.ceil(x1 * SS));
  const sy0 = Math.max(0, Math.floor(y0 * SS)), sy1 = Math.min(W - 1, Math.ceil(y1 * SS));
  for (let sy = sy0; sy <= sy1; sy++) {
    const y = (sy + 0.5) / SS;
    for (let sx = sx0; sx <= sx1; sx++) {
      if (inside((sx + 0.5) / SS, y)) px(sx, sy, col, a);
    }
  }
}

const ellipse = (cx: number, cy: number, rx: number, ry: number, rot = 0) =>
  (x: number, y: number): boolean => {
    const dx = x - cx, dy = y - cy;
    const c = Math.cos(rot), s = Math.sin(rot);
    const u = (dx * c + dy * s) / rx, v = (-dx * s + dy * c) / ry;
    return u * u + v * v <= 1;
  };

function fillEllipse(cx: number, cy: number, rx: number, ry: number, col: RGB, rot = 0, a = 1): void {
  const r = Math.max(rx, ry);
  paint(cx - r, cy - r, cx + r, cy + r, ellipse(cx, cy, rx, ry, rot), col, a);
}
const fillCircle = (cx: number, cy: number, r: number, col: RGB, a = 1) =>
  fillEllipse(cx, cy, r, r, col, 0, a);

function fillPoly(pts: [number, number][], col: RGB, a = 1): void {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  paint(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), (x, y) => {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }, col, a);
}

// Thick round-capped segment (also used for strokes, steam, feather marks).
function capsule(x1: number, y1: number, x2: number, y2: number, r: number, col: RGB, a = 1): void {
  const dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy || 1;
  paint(Math.min(x1, x2) - r, Math.min(y1, y2) - r, Math.max(x1, x2) + r, Math.max(y1, y2) + r,
    (x, y) => {
      const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / len2));
      const ex = x1 + t * dx - x, ey = y1 + t * dy - y;
      return ex * ex + ey * ey <= r * r;
    }, col, a);
}

// Polyline through points, optionally smoothed by quadratic midpoints.
function stroke(pts: [number, number][], r: number, col: RGB, a = 1): void {
  for (let i = 0; i + 1 < pts.length; i++) {
    capsule(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], r, col, a);
  }
}

function roundedRect(x: number, y: number, w: number, h: number, r: number, col: RGB, a = 1): void {
  paint(x, y, x + w, y + h, (pxx, pyy) => {
    const qx = Math.max(x + r - pxx, 0, pxx - (x + w - r));
    const qy = Math.max(y + r - pyy, 0, pyy - (y + h - r));
    return qx * qx + qy * qy <= r * r;
  }, col, a);
}

const lerpCol = (a: RGB, b: RGB, t: number): RGB => [
  Math.round(a[0] + (b[0] - a[0]) * t),
  Math.round(a[1] + (b[1] - a[1]) * t),
  Math.round(a[2] + (b[2] - a[2]) * t),
];

// ---------- background: warm cafe wall, arched window, shelf, lamps ----------
function drawBackground(): void {
  for (let sy = 0; sy < W; sy++) {
    const col = lerpCol(C.wallTop, C.wallBot, sy / W);
    for (let sx = 0; sx < W; sx++) px(sx, sy, col);
  }
  // Arched morning window, upper left, sun low in it.
  const win = (x: number, y: number) =>
    (x > 70 && x < 360 && y > 210 && y < 560) ||
    ellipse(215, 215, 145, 145)(x, y);
  paint(60, 60, 370, 570, win, C.windowSky);
  paint(60, 300, 370, 570, (x, y) => win(x, y) && y > 330, C.windowSky2, 0.55);
  fillCircle(215, 300, 86, C.sun);
  fillCircle(215, 300, 118, C.sun, 0.35);
  // Window frame + mullions.
  stroke([[70, 560], [70, 215]], 10, C.woodDark);
  stroke([[360, 560], [360, 215]], 10, C.woodDark);
  stroke([[215, 78], [215, 560]], 7, C.woodDark);
  stroke([[70, 360], [360, 360]], 7, C.woodDark);
  for (let i = 0; i <= 24; i++) {
    const t0 = Math.PI + (i / 24) * Math.PI, t1 = Math.PI + ((i + 1) / 24) * Math.PI;
    capsule(215 + 145 * Math.cos(t0), 215 + 145 * Math.sin(t0),
      215 + 145 * Math.cos(t1), 215 + 145 * Math.sin(t1), 10, C.woodDark);
  }
  roundedRect(48, 552, 334, 26, 10, C.wood);
  // Potted plant on the sill.
  fillPoly([[150, 552], [168, 500], [232, 500], [250, 552]], C.pot);
  roundedRect(162, 486, 76, 22, 8, C.pot);
  for (const [lx, ly, rot] of [[168, 452, -0.7], [200, 432, 0], [234, 452, 0.7], [184, 466, -0.35], [218, 466, 0.35]] as const) {
    fillEllipse(lx, ly, 17, 42, C.leaf, rot);
  }
  // Shelf with jars, upper right.
  roundedRect(640, 300, 330, 20, 8, C.shelf);
  const jars: [number, number, number, RGB][] = [
    [672, 196, 62, C.jarA], [752, 168, 74, C.jarB], [842, 204, 56, C.jarC], [908, 182, 58, C.jarA],
  ];
  for (const [jx, jy, jw, jc] of jars) {
    roundedRect(jx, jy, jw, 300 - jy, 14, jc);
    roundedRect(jx + 6, jy - 16, jw - 12, 20, 8, C.woodDark);
    fillEllipse(jx + jw / 2, jy + (300 - jy) / 2, jw * 0.3, (300 - jy) * 0.26, C.mugCream, 0, 0.85);
  }
  // Hanging lamps.
  for (const lx of [520, 830]) {
    capsule(lx, 0, lx, 96, 5, C.ink);
    fillPoly([[lx - 62, 168], [lx - 26, 96], [lx + 26, 96], [lx + 62, 168]], C.lampShade);
    fillEllipse(lx, 176, 66, 20, C.lampGlow, 0, 0.9);
    fillCircle(lx, 196, 52, C.lampGlow, 0.22);
  }
  // Counter the owl stands behind.
  paint(0, 838, SIZE, SIZE, () => true, C.wood);
  paint(0, 838, SIZE, 872, () => true, C.woodLight);
  for (const gy of [902, 952]) capsule(0, gy, SIZE, gy - 8, 4, C.woodDark, 0.5);
  capsule(0, 838, SIZE, 838, 5, C.woodDark);
}

// ---------- the owl: big in frame, ruffled, one eye half-shut ----------
// Head centre ~(420, 400); body merges into it, apron and wings come later.
function drawOwl(): void {
  // Soft shadow on the counter.
  fillEllipse(430, 858, 250, 34, C.woodDark, 0, 0.35);
  // Ear tufts, deliberately uneven: the left one flops, the right sticks up.
  for (const [tx, ty] of [[266, 206], [292, 192], [322, 202]] as const) {
    stroke([[306, 262], [(306 + tx) / 2 - 8, (262 + ty) / 2], [tx, ty]], 16, C.owlDark);
  }
  for (const [tx, ty] of [[556, 188], [584, 198], [598, 226]] as const) {
    stroke([[548, 258], [(548 + tx) / 2 + 8, (258 + ty) / 2], [tx, ty]], 16, C.owlDark);
  }
  // Body: one plump egg.
  fillEllipse(430, 545, 238, 318, C.owl);
  fillEllipse(430, 545, 238, 318, C.owlLight, 0, 0.0);
  // Ruffled feather scallops around the body's edge (deterministic zigzag).
  for (let i = 0; i < 26; i++) {
    const t = (i / 26) * Math.PI * 2;
    if (Math.sin(t) < -0.55) continue; // keep the crown smooth
    const ex = 430 + 232 * Math.cos(t), ey = 545 + 312 * Math.sin(t);
    const wob = i % 2 === 0 ? 16 : 6;
    fillCircle(ex, ey, 20 + wob, i % 3 === 0 ? C.owlDark : C.owl);
  }
  fillEllipse(430, 545, 224, 304, C.owl);
  // Belly patch (apron will cover most of it; edges peek out).
  fillEllipse(430, 640, 158, 205, C.belly);
  // Belly feather chevrons, slightly askew rows.
  for (let row = 0; row < 4; row++) {
    for (let k = -1; k <= 1; k++) {
      const cx = 430 + k * 78 + (row % 2 ? 16 : -10), cy = 590 + row * 58;
      stroke([[cx - 24, cy - 12], [cx, cy + 12], [cx + 24, cy - 12]], 6, C.owlLight, 0.75);
    }
  }
  // Face: two big pale discs merged like a heart mask.
  fillEllipse(348, 392, 118, 128, C.faceDisc);
  fillEllipse(512, 392, 118, 128, C.faceDisc);
  fillEllipse(430, 452, 96, 92, C.faceDisc);
  // Brow tufts: left droops (sleepy side), right raised in concentration.
  stroke([[276, 338], [334, 330], [396, 344]], 13, C.owlDark);
  stroke([[466, 326], [528, 308], [586, 314]], 13, C.owlDark);
  // LEFT eye (viewer left): half-shut. Big white, then a heavy lid over the
  // top two-thirds, a thick lash line, and the pupil peeking under it.
  fillCircle(348, 402, 66, C.eyeWhite);
  paint(278, 330, 420, 440, (x, y) =>
    ellipse(348, 402, 66, 66)(x, y) && y < 402 - 6 + 0.16 * (x - 348), C.owlLight);
  stroke([[294, 420], [348, 434], [404, 422]], 8, C.ink); // drooping lash line
  fillCircle(356, 448, 19, C.ink); // pupil half-hidden under the lid
  fillCircle(363, 441, 6, C.eyeWhite);
  // Sleepy under-eye crease + three tiny lashes.
  stroke([[318, 482], [350, 490], [384, 480]], 5, C.owlLight, 0.7);
  for (const [lx, ly] of [[302, 436], [330, 448], [392, 432]] as const) {
    capsule(lx, ly, lx - 5, ly + 14, 4, C.ink);
  }
  // RIGHT eye: wide open, pupil locked down-right on the mug (focus!).
  fillCircle(512, 402, 66, C.eyeWhite);
  fillCircle(534, 430, 30, C.ink);
  fillCircle(546, 418, 10, C.eyeWhite);
  fillCircle(522, 444, 5, C.eyeWhite);
  stroke([[452, 372], [512, 344], [574, 368]], 9, C.ink, 0.85); // upper lid line
  // Tiny beak between and below the eyes, tilted with effort.
  fillPoly([[404, 462], [458, 456], [428, 504]], C.beak);
  fillPoly([[404, 462], [458, 456], [434, 482]], rgb("#f2a94b"));
  // Blush.
  fillEllipse(292, 492, 40, 24, C.blush, 0, 0.65);
  fillEllipse(572, 492, 40, 24, C.blush, 0, 0.65);
  // Stray ruffled head feathers sticking out sideways.
  for (const [x1, y1, x2, y2] of [
    [232, 420, 172, 398], [238, 478, 182, 486], [626, 412, 686, 384], [624, 472, 682, 492],
    [392, 232, 378, 172], [452, 226, 470, 168],
  ] as const) {
    stroke([[x1, y1], [(x1 + x2) / 2, (y1 + y2) / 2 - 14], [x2, y2]], 13, C.owlDark);
  }
  // Sleepy "z z" drifting from the droopy side.
  const zee = (x: number, y: number, s: number, a: number) => {
    stroke([[x, y], [x + s, y], [x, y + s], [x + s, y + s]], s * 0.16, C.apronDark, a);
  };
  zee(150, 300, 44, 0.9);
  zee(108, 238, 32, 0.65);
  zee(78, 192, 23, 0.45);
}

// ---------- apron, wings, pitcher, mug, and the crooked heart ----------
function drawApronAndWings(): void {
  // Apron straps over the shoulders, bib, skirt, pocket, trim.
  fillCircle(332, 522, 13, C.apronTrim);
  fillCircle(528, 522, 13, C.apronTrim);
  fillPoly([[318, 516], [542, 516], [586, 848], [274, 848]], C.apron);
  fillPoly([[318, 516], [542, 516], [552, 600], [308, 600]], C.apronDark, 0.55);
  stroke([[318, 516], [542, 516]], 10, C.apronTrim);
  stroke([[292, 820], [568, 820]], 8, C.apronTrim, 0.9);
  // Pocket with a tiny spoon and a (straight!) heart pin for contrast.
  roundedRect(372, 688, 116, 96, 16, C.apronDark);
  stroke([[372, 712], [488, 712]], 7, C.apronTrim);
  capsule(452, 688, 470, 640, 7, C.pitcherDark);
  fillEllipse(474, 630, 14, 20, C.pitcher, 0.4);
  fillCircle(352, 566, 17, C.apronTrim);
  fillCircle(352, 566, 11, C.mug);
  // Waist ties bowing out at the sides.
  stroke([[286, 640], [222, 612], [206, 660]], 13, C.apronDark);
  stroke([[574, 640], [628, 606], [646, 652]], 13, C.apronDark);
  // Left wing rests on the counter, feathers splayed, half asleep too.
  fillEllipse(252, 706, 58, 122, C.wing, 0.42);
  for (let i = 0; i < 4; i++) {
    stroke([[222 + i * 22, 788], [206 + i * 26, 846]], 13, i % 2 ? C.owlDark : C.wing);
  }
  // Right wing reaches out and up, gripping the pitcher handle.
  fillEllipse(612, 636, 130, 62, C.wing, -0.55);
  for (let i = 0; i < 3; i++) {
    stroke([[668 + i * 8, 596 - i * 16], [716 + i * 4, 566 - i * 18]], 14, i % 2 ? C.owlDark : C.wing);
  }
}

function drawPitcherAndStream(): void {
  // Stainless milk pitcher, tilted hard toward the mug. Body is a tapered
  // jug; the spout lip points down-right where the stream leaves.
  fillPoly([[612, 520], [716, 556], [700, 664], [648, 694], [596, 660], [588, 556]], C.pitcher);
  fillPoly([[612, 520], [664, 538], [656, 680], [620, 668], [596, 600]], rgb("#dde1e6"));
  // Opening ellipse (milk surface inside), skewed by the tilt.
  fillEllipse(664, 538, 58, 20, C.pitcherDark, 0.32);
  fillEllipse(664, 538, 48, 14, C.milk, 0.32);
  // Spout wedge + handle loop the wing feathers wrap around.
  fillPoly([[700, 556], [756, 596], [702, 622]], C.pitcher);
  stroke([[600, 556], [548, 580], [556, 648], [604, 656]], 15, C.pitcherDark);
  // Feather tips over the handle: the grip.
  for (let i = 0; i < 3; i++) {
    fillEllipse(566 + i * 6, 592 + i * 26, 26, 15, C.wing, 0.7);
  }
  // The milk stream: a wobbling white ribbon from spout to coffee, with a
  // couple of stray droplets escaping sideways (part of the comedy).
  const stream: [number, number][] = [
    [748, 600], [738, 640], [752, 676], [740, 712], [748, 748],
  ];
  stroke(stream, 11, C.milk);
  stroke(stream, 5, rgb("#ffffff"));
  fillCircle(712, 664, 8, C.milk);
  fillCircle(782, 700, 6, C.milk);
  fillCircle(722, 716, 5, C.milk);
}

// The payoff: a latte-art heart that went WRONG. Rotated ~30 degrees, left
// lobe swollen, right lobe dented, tail bent sideways, plus a stray blob.
function crookedHeart(cx: number, cy: number, scale: number): [number, number][] {
  const pts: [number, number][] = [];
  const rot = 0.38; // ~30 degrees of pure regret
  for (let i = 0; i < 90; i++) {
    const t = (i / 90) * Math.PI * 2;
    let hx = 16 * Math.pow(Math.sin(t), 3);
    let hy = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    // Asymmetry: fat left lobe, pinched right lobe, dent near the top notch.
    hx *= hx < 0 ? 1.28 : 0.74;
    if (hy > 6 && hx > -2 && hx < 7) hy -= 3.2; // the dent
    hy = -hy; // heart points down in image space
    // Bent tail: drag the bottom tip sideways as it descends.
    if (hy > 8) hx += (hy - 8) * 0.85;
    const x = hx * scale, y = hy * scale * 0.58; // squash onto the coffee ellipse
    pts.push([cx + x * Math.cos(rot) - y * Math.sin(rot),
              cy + x * Math.sin(rot) + y * Math.cos(rot)]);
  }
  return pts;
}

function drawMug(): void {
  // Big ceramic mug, foreground right, sitting on the counter.
  fillEllipse(748, 986, 216, 26, C.woodDark, 0, 0.4); // shadow
  // Handle first (behind body edge).
  stroke([[936, 806], [1006, 836], [1002, 918], [928, 940]], 30, C.mugDark);
  stroke([[936, 806], [1006, 836], [1002, 918], [928, 940]], 18, C.mug);
  // Body: slightly tapered, rounded bottom.
  paint(540, 748, 956, 990, (x, y) => {
    const t = (y - 748) / 242;
    const half = 208 - 26 * t;
    if (y > 946) return ellipse(748, 946, 182, 44)(x, y) && Math.abs(x - 748) <= half;
    return Math.abs(x - 748) <= half;
  }, C.mug);
  // Cream band + a sleepy crescent moon printed on the mug.
  paint(540, 856, 956, 896, (x, y) => Math.abs(x - 748) <= 208 - 26 * ((y - 748) / 242), C.mugCream);
  fillCircle(748, 876, 26, C.jarC);
  fillCircle(762, 868, 22, C.mugCream);
  // Glossy highlight down the left side.
  fillEllipse(604, 862, 26, 96, rgb("#ffffff"), 0.08, 0.28);
  // Coffee surface: rim ellipse, crema ring, dark coffee.
  fillEllipse(748, 756, 212, 80, C.mugCream);
  fillEllipse(748, 756, 196, 71, C.crema);
  fillEllipse(748, 758, 182, 64, C.coffee);
  fillEllipse(700, 742, 110, 34, C.coffeeLight, -0.1, 0.7);
  // THE crooked heart, big enough to read at thumbnail size.
  const heartPts = crookedHeart(738, 772, 5.1);
  fillPoly(heartPts, C.heart);
  stroke([...heartPts, heartPts[0]], 4, C.crema, 0.85);
  // Stray milk blob + a drip escaping toward the rim.
  fillEllipse(866, 726, 26, 13, C.heart, 0.4);
  fillEllipse(622, 792, 18, 9, C.heart, -0.3);
  stroke([[640, 786], [612, 800]], 7, C.heart);
  // Splash crown where the stream lands.
  for (const [sx, sy] of [[726, 736], [748, 730], [770, 738], [738, 744], [760, 746]] as const) {
    fillCircle(sx, sy, 7, C.milk);
  }
  // Steam curls rising past the pitcher.
  for (const [ox, ph] of [[640, 0], [856, 2.1]] as const) {
    const pts: [number, number][] = [];
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      pts.push([ox + Math.sin(t * 5.2 + ph) * 18, 706 - t * 150]);
    }
    stroke(pts, 7, C.steam, 0.45);
  }
  // Saucer peeking under the mug + scattered beans on the counter.
  fillEllipse(748, 986, 212, 19, rgb('#d9c39c'));
  fillEllipse(748, 982, 212, 19, rgb('#e8d7b8'));
  for (const [bx, by, r] of [[470, 948, 0.6], [516, 972, -0.4], [962, 962, 0.9], [420, 976, 0.2]] as const) {
    fillEllipse(bx, by, 17, 11, C.coffee, r);
    stroke([[bx - 12 * Math.cos(r), by - 12 * Math.sin(r)], [bx + 12 * Math.cos(r), by + 12 * Math.sin(r)]], 3, C.coffeeLight);
  }
}

// ---------- PNG encoding (own encoder, node:zlib only) ----------
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function encodePng(): Uint8Array {
  // Box-downsample the supersampled buffer to SIZE x SIZE, filter byte 0.
  const raw = new Uint8Array(SIZE * (1 + SIZE * 3));
  for (let y = 0; y < SIZE; y++) {
    const rowStart = y * (1 + SIZE * 3);
    raw[rowStart] = 0;
    for (let x = 0; x < SIZE; x++) {
      for (let ch = 0; ch < 3; ch++) {
        let sum = 0;
        for (let dy = 0; dy < SS; dy++) {
          for (let dx = 0; dx < SS; dx++) {
            sum += buf[((y * SS + dy) * W + (x * SS + dx)) * 3 + ch];
          }
        }
        raw[rowStart + 1 + x * 3 + ch] = Math.round(sum / (SS * SS));
      }
    }
  }
  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, SIZE);
  ihdrView.setUint32(4, SIZE);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour RGB
  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const parts = [
    signature,
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", new Uint8Array(0)),
  ];
  const total = parts.reduce((n, p) => n + p.length, 0);
  const png = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    png.set(part, offset);
    offset += part.length;
  }
  return png;
}

// ---------- compose and write ----------
drawBackground();
drawOwl();
drawApronAndWings();
drawMug();
drawPitcherAndStream();

const png = encodePng();
// Gate self-check: whole PNG, at most 1 MiB, 1024 x 1024.
if (png.length > 1024 * 1024) {
  throw new Error(`entry.png is ${png.length} bytes, over the 1 MiB gate`);
}
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? process.env.OUTPUT_DIR ?? "/output";
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "entry.png"), png);
console.log(`wrote ${join(outDir, "entry.png")} (${png.length} bytes, ${SIZE}x${SIZE})`);
