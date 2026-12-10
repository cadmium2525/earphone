// node test/rope.test.mjs [シード] [イヤホンの種類] — 物理の安定性と、すり抜けが起きないかのテスト
import { Cable, SEG, R } from '../js/rope.js';
import { earphone } from '../js/earphones.js';
import { analyzeCable, untangleSeconds } from '../js/knot.js';

let seed = Number(process.argv[2] || 7);
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const type = process.argv[3] || 'std';
const c = new Cable({ type });
c.rnd = rnd;
// キーリング・カギとケーブルのいちばん近い距離（めり込み・すり抜けの確認）
const obstacleGap = () => {
  let m = 9;
  for (const [a, b] of c.edges) for (const o of c.obstacles) for (const s of [0, 0.5, 1]) for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    const P = [0, 1, 2].map((i) => c.p[a * 3 + i] * (1 - s) + c.p[b * 3 + i] * s);
    const Q = [0, 1, 2].map((i) => o.a[i] * (1 - t) + o.b[i] * t);
    m = Math.min(m, Math.hypot(P[0] - Q[0], P[1] - Q[1], P[2] - Q[2]) - o.r);
  }
  return m;
};
console.log('type', type, 'initial obstacle gap', obstacleGap().toFixed(3));
let minObs = 9, maxThreads = 0;
const a0 = analyzeCable(c);
console.log('initial', a0.crossings, a0.paths.map((p) => p.det).join(','));
let maxStretch = 0, minGap = 9, worst = 0;
const t0 = performance.now();
let frames = 0;
const minPairGap = () => {
  // 隣接しない区間どうしの最小距離
  let m = 9;
  const { p, edges, pairs } = c;
  for (let k = 0; k < pairs.length; k += 2) {
    const [a, b] = edges[pairs[k]], [cc, d] = edges[pairs[k + 1]];
    // 粗く：端点と中点 3x3
    for (const s of [0, 0.5, 1]) for (const t of [0, 0.5, 1]) {
      const P = [0, 1, 2].map((i) => p[a * 3 + i] * (1 - s) + p[b * 3 + i] * s);
      const Q = [0, 1, 2].map((i) => p[cc * 3 + i] * (1 - t) + p[d * 3 + i] * t);
      m = Math.min(m, Math.hypot(P[0] - Q[0], P[1] - Q[1], P[2] - Q[2]));
    }
  }
  return m;
};
for (let sec = 0; sec < 30; sec++) {
  if (sec % 2 === 0) c.shake(1, rnd);
  // ときどき端をつまんで引きずる（ときどきキーリングの輪をくぐらせる）
  if (sec % 6 === 4) {
    c.grab(c.jack, 'over');
    for (const [x, y, z] of [[5.5, 1.5, -4.5], [8.3, 1.45, -4.6], [8.3, 1.45, -7.0], [10, 1.2, -7.0]]) {
      for (let f = 0; f < 90; f++) {
        const p = c.pos(c.jack), dx = x - p[0], dy = y - p[1], dz = z - p[2], d = Math.hypot(dx, dy, dz), k = d > 0.3 ? 0.3 / d : 1;
        c.setTarget(p[0] + dx * k, p[1] + dy * k, p[2] + dz * k); c.step(1 / 60); frames++;
        if (f % 10 === 0) minObs = Math.min(minObs, obstacleGap());
      }
    }
    c.release();
    maxThreads = Math.max(maxThreads, c.ringThreads());
  } else if (sec % 3 === 1) {
    const i = [c.jack, c.budL, c.budR, 20, 45][Math.floor(rnd() * 5)];
    c.grab(i, ['weave', 'over', 'under'][Math.floor(rnd() * 3)]);
  }
  for (let f = 0; f < 60; f++) {
    if (c.grabbed >= 0) c.setTarget(Math.sin(sec + f * 0.05) * 9, c.grabMode === 'under' ? R * 0.55 : 2.5, Math.cos(sec * 1.3 + f * 0.05) * 6);
    c.step(1 / 60); frames++;
    for (const [a, b] of c.edges) {
      const d = Math.hypot(c.p[a * 3] - c.p[b * 3], c.p[a * 3 + 1] - c.p[b * 3 + 1], c.p[a * 3 + 2] - c.p[b * 3 + 2]);
      maxStretch = Math.max(maxStretch, Math.abs(d - SEG) / SEG);
    }
    if (f % 10 === 0) { const g = minPairGap(); minGap = Math.min(minGap, g); minObs = Math.min(minObs, obstacleGap()); }
  }
  if (sec % 3 === 2) c.release();
  if (c.p.some((v) => !Number.isFinite(v))) { console.log('NaN!'); process.exit(1); }
  const a = analyzeCable(c);
  maxThreads = Math.max(maxThreads, a.ring);
  console.log(`t=${String(sec).padStart(2)} cross=${String(a.crossings).padStart(3)} lr=${String(a.lr).padStart(2)} ring=${a.ring} det=${a.paths.map((p) => p.det).join(',')} knot=${a.knotValue.toFixed(2)} rg=${a.rg.toFixed(1)} T=${untangleSeconds(a)}s`);
}
const ms = (performance.now() - t0) / frames;
console.log(`maxStretch=${(maxStretch * 100).toFixed(1)}%  minGap=${minGap.toFixed(3)} (2R=${2 * R})  obstacleGap=${minObs.toFixed(3)} (R=${R})  threads=${maxThreads}  ${ms.toFixed(2)} ms/frame`);
// すり抜け（間がほぼ 0 になる）・伸びすぎがあれば失敗（カールコードは伸びるもの）
const stretchLimit = earphone(type).phys.stretch < 1 ? 0.6 : 0.3;
if (minGap < 2 * R * 0.66 || maxStretch > stretchLimit || minObs < R * 0.4) { console.log('NG: ケーブルがすり抜けた／伸びすぎた'); process.exit(1); }
if (!maxThreads) { console.log('NG: キーリングの輪をくぐらせられなかった'); process.exit(1); }
console.log('OK  rope stable');
