#!/usr/bin/env node
/*
 * ゲームバランスの確認：いろいろな「からませ方」をロボットに 20 秒やらせて、
 * 結び目ができる割合・交差の数・解くのにかかる時間の平均を出す。
 *
 *   node tools/balance.mjs [回数]
 */
import { Cable, R } from '../js/rope.js';
import { analyzeCable, untangleSeconds } from '../js/knot.js';

const N = Number(process.argv[2] || 20);
let seed = 5;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const FPS = 60, LIMIT = 20 * FPS;

function drag(c, i, mode, path) {
  c.grab(i, mode);
  let f = 0;
  for (const [x, z] of path) for (let k = 0; k < 300; k++) {
    const p = c.pos(i);
    const y = mode === 'under' ? R * 0.55 : Math.max(1.9, c.pileHeightNear(p[0], p[2], 1.8) + 1.15);
    c.setTarget(x, y, z); c.step(1 / FPS); f++;
    if (Math.hypot(p[0] - x, p[2] - z) < 0.3) break;
  }
  c.release();
  for (let k = 0; k < 20; k++) c.step(1 / FPS);
  return f + 20;
}

const STRATEGIES = {
  // 何もしない
  nothing: (c) => { for (let f = 0; f < LIMIT; f++) c.step(1 / FPS); },
  // カバンをふるだけ（0.8 秒ごと）
  shake: (c) => { for (let s = 0; s < 25; s++) { c.shake(1, rnd); for (let f = 0; f < 48; f++) c.step(1 / FPS); } },
  // ぐるぐるかきまぜるだけ
  stir: (c) => {
    let cx = 0, cz = 0;
    c.spoon = { x: 0, z: 0, vx: 0, vz: 0, r: 0.9 };
    for (let f = 0; f < LIMIT; f++) {
      if (f % 300 === 0) { cx = (rnd() - 0.5) * 10; cz = (rnd() - 0.5) * 6; }
      const a = f * 0.09, rr = 3 + 3 * Math.sin(f * 0.004);
      const nx = cx + Math.cos(a) * rr, nz = cz + Math.sin(a) * rr;
      const d = Math.hypot(nx - c.spoon.x, nz - c.spoon.z), s = d > 0.6 ? 0.6 / d : 1;
      c.spoon.vx = (nx - c.spoon.x) * FPS; c.spoon.vz = (nz - c.spoon.z) * FPS;
      c.spoon.x += (nx - c.spoon.x) * s; c.spoon.z += (nz - c.spoon.z) * s;
      c.step(1 / FPS);
    }
    c.spoon = null;
  },
  // 端をケーブルの下にくぐらせて、上から抜く（結び目ねらい）
  weave: (c) => {
    let frames = 0;
    while (frames < LIMIT) {
      const end = [c.jack, c.budL, c.budR][Math.floor(rnd() * 3)];
      const mp = c.pos(Math.floor(rnd() * c.n)), ep = c.pos(end);
      const dx = mp[0] - ep[0], dz = mp[2] - ep[2];
      frames += drag(c, end, 'under', [[mp[0] + dx * 0.15, mp[2] + dz * 0.15]]);
      frames += drag(c, end, 'over', [[mp[0] + dx * 0.6 + (rnd() - 0.5) * 4, mp[2] + dz * 0.6 + (rnd() - 0.5) * 4]]);
    }
  },
};

for (const [name, run] of Object.entries(STRATEGIES)) {
  let knotted = 0, T = 0, C = 0, max = 0;
  for (let t = 0; t < N; t++) {
    const c = new Cable();
    run(c);
    for (let f = 0; f < 60; f++) c.step(1 / FPS);
    const a = analyzeCable(c);
    const s = untangleSeconds(a);
    if (a.knots >= 1) knotted++;
    T += s; C += a.crossings; max = Math.max(max, s);
  }
  console.log(`${name.padEnd(8)} 結び目あり ${String(knotted).padStart(2)}/${N}  交差 ${(C / N).toFixed(1).padStart(5)}  平均 ${(T / N).toFixed(1).padStart(5)}秒  最長 ${max.toFixed(1)}秒`);
}
