#!/usr/bin/env node
/*
 * ゲームバランスの確認：いろいろな「からませ方」をロボットに 20 秒やらせて、
 * 結び目ができる割合・交差の数・解くのにかかる時間の平均を出す。
 *
 *   node tools/balance.mjs [回数] [イヤホンの種類]
 */
import { Cable, KEYRING } from '../js/rope.js';
import { analyzeCable, untangleSeconds } from '../js/knot.js';

const N = Number(process.argv[2] || 20);
const TYPE = process.argv[3] || 'std';
let seed = 5;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const FPS = 60, LIMIT = 20 * FPS;

// つまんで path の点を順にたどる（ぬいぬい：越えるたびに上下が入れかわる）
function drag(c, i, mode, path, speed = 1) {
  c.grab(i, mode);
  let f = 0;
  for (const [x, z] of path) for (let k = 0; k < 300; k++) {
    const p = c.pos(i);
    const y = c.dragHeight(p[0], p[2]);
    // 人の指くらいの速さで目標を動かす
    const dx = x - p[0], dz = z - p[2], d = Math.hypot(dx, dz), st = 0.35 * speed;
    const k2 = d > st ? st / d : 1;
    c.setTarget(p[0] + dx * k2, y, p[2] + dz * k2); c.step(1 / FPS); f++;
    if (d < 0.3) break;
  }
  c.release();
  for (let k = 0; k < 10; k++) c.step(1 / FPS);
  return f + 10;
}

function centroid(c) {
  let x = 0, z = 0;
  for (let i = 0; i < c.n; i++) { x += c.p[i * 3]; z += c.p[i * 3 + 2]; }
  return [x / c.n, z / c.n];
}

// ぐちゃぐちゃに指を動かす（山の真ん中あたりをジグザグ）
function scribble(c, i, frames, spread = 5) {
  const [cx, cz] = centroid(c);
  const pts = [];
  for (let k = 0; k < 8; k++) pts.push([cx + (rnd() - 0.5) * spread * 2, cz + (rnd() - 0.5) * spread * 1.4]);
  let f = 0;
  c.grab(i, 'weave');
  for (const [x, z] of pts) {
    for (let k = 0; k < 60 && f < frames; k++, f++) {
      const p = c.pos(i);
      const y = c.dragHeight(p[0], p[2]);
      const dx = x - p[0], dz = z - p[2], d = Math.hypot(dx, dz), st = 0.4;
      const k2 = d > st ? st / d : 1;
      c.setTarget(p[0] + dx * k2, y, p[2] + dz * k2); c.step(1 / FPS);
      if (d < 0.3) break;
    }
  }
  c.release();
  return f;
}

function stirFor(c, frames) {
  let [cx, cz] = centroid(c);
  c.spoon = { x: cx, z: cz, vx: 0, vz: 0, r: 0.9 };
  for (let f = 0; f < frames; f++) {
    const a = f * 0.09, rr = 2.5 + 2.5 * Math.sin(f * 0.01);
    const nx = cx + Math.cos(a) * rr, nz = cz + Math.sin(a) * rr;
    const d = Math.hypot(nx - c.spoon.x, nz - c.spoon.z), s = d > 0.6 ? 0.6 / d : 1;
    c.spoon.vx = (nx - c.spoon.x) * FPS; c.spoon.vz = (nz - c.spoon.z) * FPS;
    c.spoon.x += (nx - c.spoon.x) * s; c.spoon.z += (nz - c.spoon.z) * s;
    c.step(1 / FPS);
  }
  c.spoon = null;
  return frames;
}

const ends = (c) => [c.jack, c.budL, c.budR];

// 端をつまんで、カギの輪の前 → 輪の向こう → 手前へ、をくり返す
function threadRing(c, i) {
  const K = KEYRING;
  const front = [K.c[0] + (rnd() - 0.5) * 1.2, K.c[2] + 2.2], back = [K.c[0] + (rnd() - 0.5) * 1.2, K.c[2] - 0.55];
  return drag(c, i, 'weave', [[K.c[0] - 3, K.c[2] + 3], front, back, [K.c[0] + 2.3, K.c[2] - 0.4], [K.c[0] + 1, K.c[2] + 3.5]]);
}

const STRATEGIES = {
  // 何もしない
  nothing: (c) => { for (let f = 0; f < LIMIT; f++) c.step(1 / FPS); },
  // ふるボタンを連打するだけ（0.5 秒ごと）
  shake: (c) => { for (let s = 0; s < 40; s++) { c.shake(1, rnd); for (let f = 0; f < 30; f++) c.step(1 / FPS); } },
  // ぐるぐるかきまぜるだけ
  stir: (c) => { let f = 0; while (f < LIMIT) f += stirFor(c, 300); },
  // どこでもつまんで、ぐちゃぐちゃに動かすだけ
  scribble: (c) => { let f = 0; while (f < LIMIT) f += scribble(c, Math.floor(rnd() * c.n), 120) + 6; },
  // 端（イヤホン・ジャック）をつまんで、ぐちゃぐちゃに動かす
  ends: (c) => { let f = 0; while (f < LIMIT) f += scribble(c, ends(c)[Math.floor(rnd() * 3)], 150) + 6; },
  // 端をカギの輪にくぐらせてから、ぐちゃぐちゃ
  keys: (c) => {
    let f = 0;
    for (let k = 0; k < 2; k++) f += threadRing(c, ends(c)[Math.floor(rnd() * 3)]);
    while (f < LIMIT) f += scribble(c, ends(c)[Math.floor(rnd() * 3)], 150) + 6;
  },
  // ぜんぶまぜる（ふる・かきまぜ・端をぐちゃぐちゃ）
  mix: (c) => {
    let f = 0;
    while (f < LIMIT) {
      const r = rnd();
      if (r < 0.3) { c.shake(1, rnd); for (let k = 0; k < 30; k++) c.step(1 / FPS); f += 30; }
      else if (r < 0.5) f += stirFor(c, 90);
      else f += scribble(c, ends(c)[Math.floor(rnd() * 3)], 120) + 6;
    }
  },
};

for (const [name, run] of Object.entries(STRATEGIES)) {
  let knotted = 0, T = 0, C = 0, max = 0, LR = 0, K = 0, CP = 0, RG = 0;
  for (let t = 0; t < N; t++) {
    const c = new Cable({ type: TYPE });
    c.rnd = rnd;
    run(c);
    for (let f = 0; f < 60; f++) c.step(1 / FPS);
    const a = analyzeCable(c);
    const s = untangleSeconds(a);
    if (a.knots >= 1) knotted++;
    T += s; C += a.crossings; max = Math.max(max, s); LR += a.lr; K += a.knotValue; CP += a.compact; RG += a.ring;
  }
  console.log(`${name.padEnd(8)} 結び目あり ${String(knotted).padStart(2)}/${N}  交差 ${(C / N).toFixed(1).padStart(5)}  LR ${(LR / N).toFixed(1).padStart(4)}  結び ${(K / N).toFixed(2)}  カギ ${(RG / N).toFixed(1)}  まとまり ${(CP / N).toFixed(2)}  平均 ${(T / N).toFixed(1).padStart(5)}秒  最長 ${max.toFixed(1)}秒`);
}
