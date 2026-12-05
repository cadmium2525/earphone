// node test/knot.test.mjs — 結び目判定のテスト
import { diagram, knotDeterminant } from '../js/knot.js';

function curve(f, n = 400, cut = 0.02) {
  // 閉じた曲線から小さな区間を切り取って開いたひもにする
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = cut + (2 * Math.PI - 2 * cut) * (i / (n - 1));
    pts.push(f(t));
  }
  return pts;
}
// 結び目を横に寝かせて（y を高さに）
const trefoil = (t) => [Math.sin(t) + 2 * Math.sin(2 * t), -Math.sin(3 * t), Math.cos(t) - 2 * Math.cos(2 * t)];
const fig8 = (t) => [(2 + Math.cos(2 * t)) * Math.cos(3 * t), Math.sin(4 * t), (2 + Math.cos(2 * t)) * Math.sin(3 * t)];
const unknot = (t) => [Math.cos(t) * 3, Math.sin(3 * t) * 0.5, Math.sin(t) * 3 + Math.cos(5 * t)];
const cinquefoil = (t) => [Math.cos(2 * t) * (3 + Math.cos(5 * t)), Math.sin(5 * t), Math.sin(2 * t) * (3 + Math.cos(5 * t))];
// 7_1 は無理なので (2,5) トーラス結び目 = 5_1 (det 5)
const rot = (f, a) => (t) => { const [x, y, z] = f(t); const c = Math.cos(a), s = Math.sin(a); return [x, y * c - z * s, y * s + z * c]; };

let ok = true;
const check = (name, pts, want) => {
  const cr = diagram(pts);
  const d = knotDeterminant(cr);
  const pass = d === want;
  ok &&= pass;
  console.log(`${pass ? 'OK ' : 'NG '} ${name.padEnd(22)} crossings=${String(cr.length).padStart(3)} det=${d} (want ${want})`);
};
check('unknot', curve(unknot), 1);
check('trefoil', curve(trefoil), 3);
check('trefoil tilted', curve(rot(trefoil, 0.7)), 3);
check('figure-eight', curve(fig8), 5);
check('figure-eight tilted', curve(rot(fig8, 1.1)), 5);
check('cinquefoil (5_1)', curve(cinquefoil), 5);
check('straight', [[0, 0, 0], [1, 0, 0], [2, 0, 0]], 1);
// 端を上に引き抜けるだけの、ぐちゃぐちゃな平面の巻き（結び目なし）
const spiral = []; for (let i = 0; i < 300; i++) { const t = i * 0.12; spiral.push([Math.cos(t) * (1 + t * 0.2), i * 0.01, Math.sin(t) * (1 + t * 0.2)]); }
check('rising coil', spiral, 1);
// 平面で何周も巻いたコイル（高さが下がっていく：上から見ると交差だらけ、でも結び目なし）
const coil = []; for (let i = 0; i < 300; i++) { const t = i * 0.12; coil.push([Math.cos(t) * 3, 3 - i * 0.01, Math.sin(t) * 3 + t * 0.05]); }
check('coil', coil, 1);
process.exit(ok ? 0 : 1);
