// node test/rope.test.mjs — 物理の安定性と、すり抜けが起きないかのテスト
import { Cable, SEG, R } from '../js/rope.js';
import { analyzeCable, untangleSeconds } from '../js/knot.js';

let seed = Number(process.argv[2] || 7);
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const c = new Cable();
c.rnd = rnd;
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
  // ときどき端をつまんで引きずる
  if (sec % 3 === 1) {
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
    if (f % 10 === 0) { const g = minPairGap(); minGap = Math.min(minGap, g); }
  }
  if (sec % 3 === 2) c.release();
  if (c.p.some((v) => !Number.isFinite(v))) { console.log('NaN!'); process.exit(1); }
  const a = analyzeCable(c);
  console.log(`t=${String(sec).padStart(2)} cross=${String(a.crossings).padStart(3)} lr=${String(a.lr).padStart(2)} det=${a.paths.map((p) => p.det).join(',')} knot=${a.knotValue.toFixed(2)} rg=${a.rg.toFixed(1)} T=${untangleSeconds(a)}s`);
}
const ms = (performance.now() - t0) / frames;
console.log(`maxStretch=${(maxStretch * 100).toFixed(1)}%  minGap=${minGap.toFixed(3)} (2R=${2 * R})  ${ms.toFixed(2)} ms/frame`);
// すり抜け（間がほぼ 0 になる）・伸びすぎがあれば失敗
if (minGap < 2 * R * 0.66 || maxStretch > 0.3) { console.log('NG: ケーブルがすり抜けた／伸びすぎた'); process.exit(1); }
console.log('OK  rope stable');
