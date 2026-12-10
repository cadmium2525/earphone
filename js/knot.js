/*
 * からまり具合の判定。
 *
 * ・交差数：カバンを真上から見たときの、ケーブル同士の重なりの数（見た目のぐちゃぐちゃ度）
 * ・結び目：ケーブルの 2 つの端（ジャック・L・R のうち 2 つ）を真上に引き上げてつないだ輪を作り、
 *   その輪の「結び目の行列式」（Fox の 3 彩色行列の小行列式）を計算する。
 *   ほどけている（端を引っぱればするっと抜ける）なら 1、ひと結び（三つ葉結び）なら 3、8 の字結びなら 5 …。
 *   見た目がどれだけぐちゃぐちゃでも、本当に結ばれていなければ 1 になる。
 * ・カギ：キーリングの輪をくぐっている回数
 * ・解くのにかかる時間：上の数値から計算する（これがスコア）
 */

const BIG = 1e6;

/** 経路（3D 点の配列）を閉じた輪にして、真上から見た交差を求める */
export function diagram(pts) {
  const n = pts.length;
  // 区間 i : pts[i] → pts[i+1]、最後の区間 n-1 : pts[n-1] → pts[0]（はるか上空を通る）
  const segs = n;
  const crossings = [];
  for (let i = 0; i < segs; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const ax = a[0], az = a[2], bx = b[0], bz = b[2];
    const minx = Math.min(ax, bx), maxx = Math.max(ax, bx), minz = Math.min(az, bz), maxz = Math.max(az, bz);
    for (let j = i + 2; j < segs; j++) {
      if (i === 0 && j === segs - 1) continue;   // 輪の継ぎ目で隣どうし
      const c = pts[j], d = pts[(j + 1) % n];
      const cx = c[0], cz = c[2], dx = d[0], dz = d[2];
      if (Math.max(cx, dx) < minx || Math.min(cx, dx) > maxx || Math.max(cz, dz) < minz || Math.min(cz, dz) > maxz) continue;
      const rx = bx - ax, rz = bz - az, sx = dx - cx, sz = dz - cz;
      const den = rx * sz - rz * sx;
      if (Math.abs(den) < 1e-12) continue;
      const qx = cx - ax, qz = cz - az;
      const s = (qx * sz - qz * sx) / den;
      const t = (qx * rz - qz * rx) / den;
      if (s <= 0 || s >= 1 || t <= 0 || t >= 1) continue;
      const ya = i === segs - 1 ? BIG : a[1] + (b[1] - a[1]) * s;
      const yc = j === segs - 1 ? BIG : c[1] + (d[1] - c[1]) * t;
      const pa = i + s, pc = j + t;
      crossings.push(ya >= yc ? { over: pa, under: pc } : { over: pc, under: pa });
    }
  }
  return crossings;
}

/** 結び目の行列式 |Δ(-1)|。0 交差なら 1。 */
export function knotDeterminant(crossings) {
  const n = crossings.length;
  if (n <= 1) return 1;
  const unders = crossings.map((c) => c.under).sort((x, y) => x - y);
  // 位置 p を含む弧（下を通る点で区切った区間）の番号
  const arcOf = (p) => {
    let lo = 0, hi = n - 1, ans = n - 1;
    if (p < unders[0]) return n - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (unders[mid] < p) { ans = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return ans;
  };
  const M = Array.from({ length: n }, () => new Float64Array(n));
  for (const c of crossings) {
    const m = arcOf(c.under + 1e-12);         // 下を通った先の弧（= この交差の番号）
    const inc = (m - 1 + n) % n;              // 下を通る手前の弧
    const ov = arcOf(c.over);
    M[m][ov] += 2;
    M[m][inc] -= 1;
    M[m][m] -= 1;
  }
  // 最後の行と列を除いた小行列式
  return Math.abs(det(M, n - 1));
}

function det(M, k) {
  const A = M.slice(0, k).map((row) => Float64Array.from(row.subarray(0, k)));
  let logAbs = 0, sign = 1;
  for (let c = 0; c < k; c++) {
    let piv = c, best = Math.abs(A[c][c]);
    for (let r = c + 1; r < k; r++) { const v = Math.abs(A[r][c]); if (v > best) { best = v; piv = r; } }
    if (best < 1e-9) return 0;
    if (piv !== c) { const t = A[piv]; A[piv] = A[c]; A[c] = t; sign = -sign; }
    const pv = A[c][c];
    logAbs += Math.log(Math.abs(pv));
    if (pv < 0) sign = -sign;
    const rowc = A[c];
    for (let r = c + 1; r < k; r++) {
      const f = A[r][c] / pv;
      if (f === 0) continue;
      const row = A[r];
      for (let x = c; x < k; x++) row[x] -= f * rowc[x];
    }
  }
  const v = Math.exp(logAbs);
  return v < 1e12 ? Math.round(v) : v;
}

/** 区間の集合どうしの、真上から見た交差の数 */
function countCross(segsA, segsB, same) {
  let n = 0;
  for (let i = 0; i < segsA.length; i++) {
    const [a, b, ia, ib] = segsA[i];
    for (let j = same ? i + 1 : 0; j < segsB.length; j++) {
      const [c, d, ic, id] = segsB[j];
      if (ia === ic || ia === id || ib === ic || ib === id) continue;
      if (segIntersect(a, b, c, d)) n++;
    }
  }
  return n;
}

function segIntersect(a, b, c, d) {
  const rx = b[0] - a[0], rz = b[2] - a[2], sx = d[0] - c[0], sz = d[2] - c[2];
  const den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-12) return false;
  const qx = c[0] - a[0], qz = c[2] - a[2];
  const s = (qx * sz - qz * sx) / den, t = (qx * rz - qz * rx) / den;
  return s > 0 && s < 1 && t > 0 && t < 1;
}

export const KNOT_NAMES = {
  1: null,
  3: '三つ葉結び',
  5: '8の字結び',
  7: '五角結び',
  9: 'こま結び級',
  11: '六交差結び',
  13: '六交差結び',
  15: 'W三つ葉&8の字',
  25: 'W8の字',
  27: 'トリプル三つ葉',
};

export function knotName(d) {
  if (d <= 1) return null;
  if (KNOT_NAMES[d]) return KNOT_NAMES[d];
  if (d < 100) return `謎の結び目(${d})`;
  return `混沌の結び目(${d < 1e6 ? d : '∞'})`;
}

/**
 * ケーブル全体を評価する。
 * cable: Cable（p, mainIdx, lIdx, rIdx を持つもの）
 */
export function analyzeCable(cable) {
  const P = (i) => [cable.p[i * 3], cable.p[i * 3 + 1], cable.p[i * 3 + 2]];
  const main = cable.mainIdx, L = cable.lIdx, R = cable.rIdx;
  const pathA = [...main, ...L.slice(1)];                 // ジャック → L
  const pathB = [...main, ...R.slice(1)];                 // ジャック → R
  const pathC = [...[...L].reverse(), ...R.slice(1)];     // L → R
  const paths = [
    { id: 'jl', name: 'ジャック〜L', idx: pathA },
    { id: 'jr', name: 'ジャック〜R', idx: pathB },
    { id: 'lr', name: 'L〜R', idx: pathC },
  ].map((pa) => {
    const cr = diagram(pa.idx.map(P));
    const d = knotDeterminant(cr);
    return { ...pa, det: d, crossings: cr.length };
  });

  // 交差数（木全体・L と R のねじれ・本線と枝）
  const mk = (chain) => chain.slice(0, -1).map((a, k) => [P(a), P(chain[k + 1]), a, chain[k + 1]]);
  const sm = mk(main), sl = mk(L), sr = mk(R);
  const all = [...sm, ...sl, ...sr];
  const crossings = countCross(all, all, true);
  const lr = countCross(sl, sr, false);

  // まとまり具合（重心からの広がり）
  let cx = 0, cz = 0, cy = 0;
  for (let i = 0; i < cable.n; i++) { cx += cable.p[i * 3]; cy += cable.p[i * 3 + 1]; cz += cable.p[i * 3 + 2]; }
  cx /= cable.n; cz /= cable.n; cy /= cable.n;
  let rg = 0;
  for (let i = 0; i < cable.n; i++) rg += (cable.p[i * 3] - cx) ** 2 + (cable.p[i * 3 + 2] - cz) ** 2;
  rg = Math.sqrt(rg / cable.n);
  const compact = Math.max(0, Math.min(1, (7.5 - rg) / 5));

  const log3 = (v) => Math.log(Math.max(1, v)) / Math.log(3);
  // 結び目はどれも 3 本の経路のうち 2 本に現れるので、半分にする
  const knotValue = paths.reduce((s, pa) => s + log3(pa.det), 0) / 2;
  const knots = Math.round(knotValue);

  const ring = cable.ringThreads ? cable.ringThreads() : 0;
  return { paths, crossings, lr, rg, compact, knotValue, knots, height: cy, ring };
}

/**
 * 解くのにかかる時間（秒）。これがスコア。
 * 見た目のぐちゃぐちゃ（交差・LとRのねじれ・まとまり）だけでも時間がかかり、本物の結び目でぐっと伸びる。
 */
export function untangleSeconds(a) {
  const base = 5 + 1.0 * a.crossings + 1.5 * a.lr + 45 * a.knotValue + RING_SEC * Math.min(6, a.ring || 0);
  return Math.round(base * (1 + 0.5 * a.compact) * 10) / 10;
}

/** キーリングの輪を 1 回くぐるごとに増える秒数 */
export const RING_SEC = 18;

/** いらいら段階（表情・行動）。秒で区切る */
export const STAGES = [
  { t: 0, id: 'calm', label: 'ごきげん', line: 'さーて、音楽聴こっと♪' },
  { t: 15, id: 'huh', label: 'あれ？', line: 'あれ？ からまってる…' },
  { t: 40, id: 'meh', label: 'むっ', line: 'んー…どこがどうなって…' },
  { t: 80, id: 'angry', label: 'イライラ', line: 'もう！なんでこうなるの！' },
  { t: 150, id: 'furious', label: 'ブチギレ', line: 'ぐぬぬぬぬ……！！' },
  { t: 240, id: 'rage', label: '限界', line: 'ああああああああ！！！' },
  { t: 300, id: 'beyond', label: '限界突破', line: 'まだ……まだ解ける……！！' },
];
/** 記録がこれ以上なら、記録の時間まで粘ったあげく投げ出して、ワイヤレスイヤホンを買う */
export const GIVEUP = 300;

export function stageAt(sec) {
  let s = STAGES[0];
  for (const st of STAGES) if (sec >= st.t) s = st;
  return s;
}

export const RANKS = [
  { t: 0, rank: 'D', title: 'するっと解けた', color: '#7fb7ff' },
  { t: 20, rank: 'C', title: 'ちょいモヤ', color: '#8fd18f' },
  { t: 45, rank: 'B', title: 'イライラ製造機', color: '#f5c84c' },
  { t: 90, rank: 'A', title: 'ブチギレ職人', color: '#ff9a3c' },
  { t: 160, rank: 'S', title: '絶望の結び手', color: '#ff5a5a' },
  { t: 240, rank: 'SS', title: 'ゴルディアスの再来', color: '#d65cff' },
  { t: GIVEUP, rank: 'SSS', title: 'ワイヤレス化の引き金', color: '#ffffff' },
];

export function rankOf(sec) {
  let r = RANKS[0];
  for (const x of RANKS) if (sec >= x.t) r = x;
  return r;
}

/** 技の一覧（図鑑用。順番も図鑑の並び） */
export const TECHNIQUES = [
  { id: 'knot', name: '本結び', desc: '本物の結び目を作った' },
  { id: 'multi', name: '多重結び', desc: '結び目を3つ以上' },
  { id: 'craft', name: '手しごと', desc: 'ふらずに結んだ' },
  { id: 'luck', name: '運まかせ', desc: 'ふるだけで結べた' },
  { id: 'spaghetti', name: 'スパゲッティ', desc: '交差35以上' },
  { id: 'twist', name: 'LRねじねじ', desc: 'LとRが6回以上交差' },
  { id: 'ball', name: '毛玉', desc: 'ぎゅっと丸めた' },
  { id: 'stir', name: 'かきまぜ名人', desc: 'かきまぜ6回以上' },
  { id: 'keys', name: 'カギどおし', desc: 'キーリングにくぐらせた' },
  { id: 'keys3', name: 'カギぐるぐる', desc: 'キーリングに3回以上くぐらせた' },
  { id: 'kind', name: 'やさしい世界', desc: 'ほぼ からめなかった' },
];

/** 図鑑に載せる結び目（行列式 → 名前）。謎・混沌はまとめて 1 つ */
export const KNOT_DEX = [
  { id: '3', name: '三つ葉結び', desc: 'いちばん基本の結び目。行列式 3' },
  { id: '5', name: '8の字結び', desc: '数字の8みたいな結び目。行列式 5' },
  { id: '7', name: '五角結び', desc: '交差5つの結び目。行列式 7' },
  { id: '9', name: 'こま結び級', desc: '結び目2つぶん。行列式 9' },
  { id: '11', name: '六交差結び', desc: '交差6つの結び目。行列式 11・13' },
  { id: '15', name: 'W三つ葉&8の字', desc: '三つ葉と8の字がいっしょに。行列式 15' },
  { id: '25', name: 'W8の字', desc: '8の字がふたつ。行列式 25' },
  { id: '27', name: 'トリプル三つ葉', desc: '三つ葉がみっつ。行列式 27' },
  { id: 'mystery', name: '謎の結び目', desc: '名前のない結び目。行列式 100 未満' },
  { id: 'chaos', name: '混沌の結び目', desc: '行列式 100 以上。もはや何もわからない' },
];

/** 行列式 → 図鑑の番号 */
export function knotDexId(d) {
  if (d <= 1) return null;
  if (d === 13) return '11';
  if (KNOT_NAMES[d]) return String(d);
  return d < 100 ? 'mystery' : 'chaos';
}

/** 達成した「技」 */
export function techniques(a, stats) {
  const out = [];
  const names = [];
  const dex = [];
  for (const pa of a.paths) { const nm = knotName(pa.det); if (nm) { names.push(nm); dex.push(knotDexId(pa.det)); } }
  if (a.knots >= 3) out.push({ id: 'multi', name: '多重結び', desc: '結び目を3つ以上' });
  else if (a.knots >= 1) out.push({ id: 'knot', name: '本結び', desc: '本物の結び目を作った' });
  if (a.knots >= 1 && stats.shakes === 0) out.push({ id: 'craft', name: '手しごと', desc: 'ふらずに結んだ' });
  if (a.knots >= 1 && stats.shakes >= 8 && stats.drags <= 2) out.push({ id: 'luck', name: '運まかせ', desc: 'ふるだけで結べた' });
  if (a.crossings >= 35) out.push({ id: 'spaghetti', name: 'スパゲッティ', desc: '交差35以上' });
  if (a.lr >= 6) out.push({ id: 'twist', name: 'LRねじねじ', desc: 'LとRが6回以上交差' });
  if (a.compact >= 0.75) out.push({ id: 'ball', name: '毛玉', desc: 'ぎゅっと丸めた' });
  if (stats.stirs >= 6) out.push({ id: 'stir', name: 'かきまぜ名人', desc: 'かきまぜ6回以上' });
  if (a.ring >= 3) out.push({ id: 'keys3', name: 'カギぐるぐる', desc: 'キーリングに3回以上くぐらせた' });
  else if (a.ring >= 1) out.push({ id: 'keys', name: 'カギどおし', desc: 'キーリングにくぐらせた' });
  if (a.crossings <= 3 && a.knots === 0 && !a.ring) out.push({ id: 'kind', name: 'やさしい世界', desc: 'ほぼ からめなかった' });
  return { list: out, knotNames: [...new Set(names)], knotIds: [...new Set(dex)] };
}
