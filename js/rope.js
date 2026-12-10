/*
 * イヤホンのケーブル（Y 字型）の物理シミュレーション。
 *
 *   ジャック ── 本線 ── 分岐（Y）──┬── L 側 ── L イヤホン
 *                                    └── R 側 ── R イヤホン
 *
 * 位置ベースの Verlet 法を細かいサブステップで回す。ケーブル同士の当たり判定（カプセル同士）を
 * 毎サブステップ行い、1 サブステップの移動量を太さより小さく抑えるので、ケーブルがすり抜けない。
 * すり抜けないので、結び目は「端を輪にくぐらせた」ときにしかできない（本物と同じ）。
 *
 * 横からぶつかったケーブルが「上に乗り上げるか、下にもぐるか」は、次のように決める。
 *   - つまんで動かすとき（ぬいぬい）：ほかのケーブルを越えるたびに、上・下・上…と交互にする
 *   - ふった直後・かきまぜ中：ばらばらに決める（もみくちゃにされて、下にもぐりこむ）
 * どちらもすり抜けではないので、できた結び目は本物。
 *
 * カバンの奥には、カギの付いたキーリングが壁にもたれている（動かない障害物）。
 * ケーブルが輪をくぐると、解くのがさらに面倒になる。
 */
import { earphone } from './earphones.js';

export const SEG = 1.0;          // 1 区間の長さ
export const R = 0.15;           // ケーブルの当たり判定の半径（イヤホン本体の 1/4 くらいの細さ）
export const BUD_R = 0.62;       // イヤホン本体の半径
export const JACK_R = 0.42;      // ジャックの半径

export const BAG = { w: 22, d: 15, h: 9 };   // カバンの内側（x: 幅, z: 奥行き, y: 高さ）

export const N_MAIN = 36;        // 本線の区間数
export const N_BRANCH = 22;      // L・R それぞれの区間数

const GRAVITY = -55;
// 摩擦・かたさはイヤホンの種類ごと（earphones.js の phys）
export const PHYS = {
  gather: 35,        // ふった直後に真ん中へ寄る強さ
  tumble: 1.0,       // ふったあと、もみくちゃ（上下ばらばら）が続く秒数
  shakeUp: 12,       // ふったときの上向きの勢い
  shakeSide: 1,      // 横向きの勢い（倍率）
};
const SUBSTEPS = 12;
const MAX_DRAG_SPEED = 38;       // つまんだ点が動く最大の速さ（すり抜け防止）
const MAX_STEP = R * 0.45;       // 1 サブステップで動ける距離の上限
const SIDE = R * 0.85;           // 上下の差がこれより小さければ「横からぶつかった」とみなす

/**
 * キーリング：カバンの奥の壁にもたれた輪（真上から見ると楕円）と、床に落ちたカギ 2 本。
 * 輪は軸 u（上・奥向き）と x 軸で張る平面にあり、n はその法線。
 */
export const KEYRING = (() => {
  const tilt = 35 * Math.PI / 180;
  const c = [8.3, 1.5, -6.55];
  const u = [0, Math.cos(tilt), -Math.sin(tilt)];
  const n = [0, Math.sin(tilt), Math.cos(tilt)];
  const r = 1.3, tube = 0.09;
  const bottom = [c[0], c[1] - r * u[1], c[2] - r * u[2]];
  return {
    c, u, n, r, tube, tilt, bottom,
    keys: [
      { a: [7.95, 0.24, -5.45], b: [6.85, 0.24, -4.25], r: 0.3 },
      { a: [8.7, 0.24, -5.5], b: [9.75, 0.24, -4.45], r: 0.3 },
    ],
  };
})();
const RING_SEGS = 18;

export class Cable {
  /** type: イヤホンの種類（earphones.js）、ring: カバンにキーリングがあるか */
  constructor({ type = 'std', ring = true } = {}) {
    this.type = earphone(type).id;
    this.ph = earphone(type).phys;
    // 粒子の並び：0..N_MAIN が本線（0 = ジャック、N_MAIN = 分岐）、続いて L、R
    this.split = N_MAIN;
    this.mainIdx = Array.from({ length: N_MAIN + 1 }, (_, i) => i);
    let k = N_MAIN + 1;
    this.lIdx = [this.split];
    for (let i = 0; i < N_BRANCH; i++) this.lIdx.push(k++);
    this.rIdx = [this.split];
    for (let i = 0; i < N_BRANCH; i++) this.rIdx.push(k++);
    this.n = k;
    this.jack = 0;
    this.budL = this.lIdx[this.lIdx.length - 1];
    this.budR = this.rIdx[this.rIdx.length - 1];

    const n = this.n;
    this.p = new Float64Array(n * 3);
    this.q = new Float64Array(n * 3);      // 1 サブステップ前の位置
    this.w = new Float64Array(n).fill(1);  // 質量の逆数
    this.rad = new Float64Array(n).fill(R);
    this.flag = new Int8Array(n);          // +1 上を通す / -1 下をくぐる / 0 ふつう（つまんだところ）
    this.aflag = new Int8Array(n);         // 同じ意味。ふった直後・かきまぜ中に、ばらばらに決める
    this.w[this.jack] = 0.6; this.rad[this.jack] = JACK_R;
    this.w[this.budL] = 0.45; this.rad[this.budL] = BUD_R;
    this.w[this.budR] = 0.45; this.rad[this.budR] = BUD_R;
    this.w[this.split] = 0.8;
    this.baseW = Float64Array.from(this.w);

    // 区間（辺）と曲げ
    const edges = [];
    const bends = [];
    for (const chain of [this.mainIdx, this.lIdx, this.rIdx]) {
      for (let i = 0; i + 1 < chain.length; i++) edges.push([chain[i], chain[i + 1]]);
      for (let i = 0; i + 2 < chain.length; i++) bends.push([chain[i], chain[i + 2], this.ph.bend]);
    }
    // 分岐をまたぐ曲げ（ゆるめ）
    const m = this.mainIdx;
    const bs = this.ph.bend / 3;
    bends.push([m[m.length - 2], this.lIdx[1], bs], [m[m.length - 2], this.rIdx[1], bs]);
    this.edges = edges;
    this.bends = bends;

    // 粒子どうしのグラフ上の距離（隣どうしの当たり判定を外す・つまんだ周りを決めるのに使う）
    const adj = Array.from({ length: n }, () => []);
    for (const [a, b] of edges) { adj[a].push(b); adj[b].push(a); }
    this.hop = new Uint8Array(n * n).fill(255);
    for (let s = 0; s < n; s++) {
      const qu = [s]; this.hop[s * n + s] = 0;
      for (let h = 0; h < qu.length; h++) {
        const u = qu[h], du = this.hop[s * n + u];
        if (du >= 250) continue;
        for (const v of adj[u]) if (this.hop[s * n + v] === 255) { this.hop[s * n + v] = du + 1; qu.push(v); }
      }
    }
    // 当たり判定をする区間の組（端点どうしのグラフ距離が 2 以上）
    const pairs = [];
    for (let i = 0; i < edges.length; i++) {
      for (let j = i + 1; j < edges.length; j++) {
        const [a, b] = edges[i], [c, d] = edges[j];
        const hmin = Math.min(this.hop[a * n + c], this.hop[a * n + d], this.hop[b * n + c], this.hop[b * n + d]);
        if (hmin >= 2) pairs.push(i, j);
      }
    }
    this.pairs = Uint16Array.from(pairs);
    // 大きい部品（ジャック・イヤホン）と区間の当たり判定
    this.bigs = [this.jack, this.budL, this.budR];
    this.bigPairs = [];
    for (const b of this.bigs) {
      for (let e = 0; e < edges.length; e++) {
        const [c, d] = edges[e];
        if (Math.min(this.hop[b * n + c], this.hop[b * n + d]) >= 2) this.bigPairs.push(b, e);
      }
    }
    for (let i = 0; i < this.bigs.length; i++) for (let j = i + 1; j < this.bigs.length; j++) this.bigPairs.push(this.bigs[i], -1 - this.bigs[j]);

    this.grabbed = -1;
    this.grabMode = 'over';     // いまの上下（'over' | 'under'）
    this.weaving = false;       // ぬいぬい（越えるたびに上下を入れかえる）
    this.weaveFlips = 0;        // 上下を入れかえた回数（音に使う）
    this.headPrev = [0, 0];
    this.lastCross = -1;
    this.lastCrossT = -1;
    this.target = [0, 0, 0];
    this.spoon = null;          // { x, z, vx, vz, r }
    this.tumble = 0;            // ふった直後の残り時間（秒）
    this.agitateT = 0;
    this.aflagOn = false;
    this.calm = false;          // 解く側：ふっても、かきまぜても、上下をばらばらにしない
    this.rnd = Math.random;
    // 動かない障害物（キーリングの輪とカギ）：{ a, b, r }（カプセル）
    this.obstacles = [];
    this.ring = ring ? KEYRING : null;
    if (ring) {
      const K = KEYRING;
      const pt = (k) => {
        const a = (k / RING_SEGS) * Math.PI * 2, ca = Math.cos(a) * K.r, sa = Math.sin(a) * K.r;
        return [K.c[0] + ca, K.c[1] + sa * K.u[1], K.c[2] + sa * K.u[2]];
      };
      for (let k = 0; k < RING_SEGS; k++) this.obstacles.push({ a: pt(k), b: pt(k + 1), r: K.tube });
      for (const key of K.keys) this.obstacles.push(key);
      // ざっくりした外枠（遠いケーブルを飛ばす）
      this.obsBound = { x: K.c[0], z: K.c[2] + 0.6, r: 3.2 };
    }
    this.h = 1 / 60 / SUBSTEPS;
    this.contacts = 0;          // 直近のステップの接触数（音に使う）
    this.time = 0;
    this.layoutFlat();
  }

  /** 交差のない、ゆるく折りたたんだ置き方（カバンに入れた直後の状態） */
  layoutFlat(y = R) {
    const main = samplePath([[-8.5, 5.4], [8.2, 5.4], [9.3, 4.2], [8.2, 2.6], [-6.8, 2.6]], N_MAIN);
    const l = samplePath([[-6.8, 2.6], [-8.6, 1.4], [-7.2, -0.4], [8.0, -0.4], [9.2, -1.8], [8.0, -3.2], [5.0, -3.2]], N_BRANCH);
    const r = samplePath([[-6.8, 2.6], [-9.6, 1.6], [-9.6, -4.6], [-8.0, -6.0], [6.0, -6.0]], N_BRANCH);
    const set = (i, xz) => { this.p[i * 3] = xz[0]; this.p[i * 3 + 1] = y; this.p[i * 3 + 2] = xz[1]; };
    main.forEach((xz, i) => set(this.mainIdx[i], xz));
    l.forEach((xz, i) => { if (i > 0) set(this.lIdx[i], xz); });
    r.forEach((xz, i) => { if (i > 0) set(this.rIdx[i], xz); });
    this.q.set(this.p);
  }

  /** 位置をまとめて設定（共有リンクの再生など） */
  setPositions(arr) {
    this.p.set(arr);
    this.q.set(arr);
  }

  /** 全体を平行移動 */
  translate(dx, dy, dz) {
    for (let i = 0; i < this.n; i++) {
      this.p[i * 3] += dx; this.p[i * 3 + 1] += dy; this.p[i * 3 + 2] += dz;
      this.q[i * 3] += dx; this.q[i * 3 + 1] += dy; this.q[i * 3 + 2] += dz;
    }
  }

  /** mode: 'weave'（ぬいぬい：上・下を交互に）| 'over'（いつも上）| 'under'（いつも下） */
  grab(i, mode = 'weave') {
    this.release();
    this.grabbed = i;
    this.weaving = mode === 'weave';
    this.grabMode = mode === 'under' ? 'under' : 'over';
    this.w[i] = 0;
    this.setGrabFlags(this.grabMode === 'under' ? -1 : 1);
    this.target = [this.p[i * 3], this.p[i * 3 + 1], this.p[i * 3 + 2]];
    this.headPrev = [this.p[i * 3], this.p[i * 3 + 2]];
    this.lastCross = -1;
  }

  setGrabFlags(f) {
    const n = this.n, i = this.grabbed, H = this.weaving ? 5 : 6;
    for (let k = 0; k < n; k++) if (this.hop[i * n + k] <= H) this.flag[k] = f;
  }

  /**
   * ぬいぬい：つまんだ点が（真上から見て）ほかのケーブルを越えたら、次は逆の上下にする。
   * 実際に上を通ったか下を通ったかを高さで見て、その逆にするので、必ず交互になる。
   */
  weaveCheck() {
    const g = this.grabbed, { p, n, hop, edges } = this;
    const x1 = p[g * 3], z1 = p[g * 3 + 2], x0 = this.headPrev[0], z0 = this.headPrev[1];
    this.headPrev = [x1, z1];
    const mdx = x1 - x0, mdz = z1 - z0;
    if (mdx * mdx + mdz * mdz < 1e-6) return;
    for (let e = 0; e < edges.length; e++) {
      const [a, b] = edges[e];
      if (Math.min(hop[g * n + a], hop[g * n + b]) < 4) continue;
      const ax = p[a * 3], az = p[a * 3 + 2], ex = p[b * 3] - ax, ez = p[b * 3 + 2] - az;
      const den = mdx * ez - mdz * ex;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((ax - x0) * ez - (az - z0) * ex) / den;
      const u = ((ax - x0) * mdz - (az - z0) * mdx) / den;
      if (t < 0 || t > 1 || u < 0 || u > 1) continue;
      // 区間のつなぎ目をまたいだだけ（同じ交差を 2 回数えない）
      const lc = this.lastCross;
      if (lc >= 0 && this.time - this.lastCrossT < 0.3 && Math.min(hop[lc * n + a], hop[lc * n + b]) <= 1) continue;
      this.lastCross = a; this.lastCrossT = this.time;
      const ey = p[a * 3 + 1] + (p[b * 3 + 1] - p[a * 3 + 1]) * u;
      const wentOver = p[g * 3 + 1] > ey;
      this.grabMode = wentOver ? 'under' : 'over';
      this.setGrabFlags(wentOver ? -1 : 1);
      this.weaveFlips++;
      return;
    }
  }

  /** ふった直後・かきまぜ中：近くのケーブルの上下をばらばらに決めなおす */
  agitate(dt) {
    const { n, p, aflag } = this;
    const sp = this.spoon;
    if (this.calm || (this.tumble <= 0 && !sp)) {
      if (this.aflagOn) { aflag.fill(0); this.aflagOn = false; }
      return;
    }
    this.agitateT -= dt;
    if (this.agitateT > 0) return;
    this.agitateT = 0.18;
    this.aflagOn = true;
    const reach = sp ? (sp.r + 3) ** 2 : 0;
    for (let i = 0; i < n; i += 3) {
      const s = this.rnd() < 0.5 ? 1 : -1;
      for (let k = i; k < i + 3 && k < n; k++) {
        const near = this.tumble > 0 || (p[k * 3] - sp.x) ** 2 + (p[k * 3 + 2] - sp.z) ** 2 < reach;
        aflag[k] = near ? s : 0;
      }
    }
  }

  release() {
    if (this.grabbed < 0) return;
    const i = this.grabbed;
    this.w[i] = this.baseW[i];
    // 手を離した瞬間の速さは控えめに
    for (let a = 0; a < 3; a++) this.q[i * 3 + a] = this.p[i * 3 + a] - (this.p[i * 3 + a] - this.q[i * 3 + a]) * 0.3;
    this.grabbed = -1;
    this.weaving = false;
    this.flag.fill(0);
  }

  setTarget(x, y, z) { this.target = [x, y, z]; }

  /** カバンをふる：まとまりのある、ばらばらの勢いを加える */
  shake(power = 1, rnd = Math.random) {
    const h = 1 / 60 / SUBSTEPS;
    const k1 = 0.25 + rnd() * 0.35, k2 = 0.25 + rnd() * 0.35, k3 = 0.2 + rnd() * 0.3;
    const a1 = rnd() * 6.28, a2 = rnd() * 6.28, a3 = rnd() * 6.28;
    const ux = (rnd() - 0.5) * 14, uz = (rnd() - 0.5) * 12;
    const spin = (rnd() - 0.5) * 3.6;
    for (let i = 0; i < this.n; i++) {
      if (this.w[i] === 0) continue;
      const x = this.p[i * 3], z = this.p[i * 3 + 2];
      const vy = power * (PHYS.shakeUp + 8 * Math.sin(k1 * x + k2 * z + a1) + 4 * Math.sin(k3 * (x - z) + a2));
      const vx = power * PHYS.shakeSide * (ux + 10 * Math.sin(k2 * z + a2) - spin * z);
      const vz = power * PHYS.shakeSide * (uz + 10 * Math.sin(k1 * x + a3) + spin * x);
      this.q[i * 3] -= vx * h; this.q[i * 3 + 1] -= vy * h; this.q[i * 3 + 2] -= vz * h;
    }
    if (!this.calm) this.tumble = PHYS.tumble;
    this.agitateT = 0;
  }

  step(dt) {
    dt = Math.min(dt, 1 / 30);
    const h = dt / SUBSTEPS;
    this.agitate(dt);
    let contacts = 0;
    for (let s = 0; s < SUBSTEPS; s++) contacts += this.substep(h);
    this.contacts = contacts / SUBSTEPS;
    this.time += dt;
    this.tumble = Math.max(0, this.tumble - dt);
    if (this.grabbed >= 0 && this.weaving) this.weaveCheck();
  }

  substep(h) {
    this.h = h;
    const { p, q, w, n } = this;
    const damp = 0.999;
    const g = GRAVITY * h * h;
    // ふった直後は、カバンの底がたわんで真ん中に寄る
    const gather = this.tumble > 0 ? PHYS.gather * h * h : 0;
    // 動かす
    for (let i = 0; i < n; i++) {
      if (w[i] === 0) continue;
      const o = i * 3;
      let vx = (p[o] - q[o]) * damp, vy = (p[o + 1] - q[o + 1]) * damp, vz = (p[o + 2] - q[o + 2]) * damp;
      vy += g;
      if (gather) { vx -= gather * p[o] / (BAG.w / 2); vz -= gather * p[o + 2] / (BAG.d / 2); }
      // 1 サブステップの移動量を制限（すり抜け防止）
      const sp = Math.hypot(vx, vy, vz);
      if (sp > MAX_STEP) { const f = MAX_STEP / sp; vx *= f; vy *= f; vz *= f; }
      q[o] = p[o]; q[o + 1] = p[o + 1]; q[o + 2] = p[o + 2];
      p[o] += vx; p[o + 1] += vy; p[o + 2] += vz;
    }
    // つまんでいる点を目標に向けて動かす
    if (this.grabbed >= 0) {
      const o = this.grabbed * 3;
      const dx = this.target[0] - p[o], dy = this.target[1] - p[o + 1], dz = this.target[2] - p[o + 2];
      const d = Math.hypot(dx, dy, dz), mx = Math.min(MAX_DRAG_SPEED * h, MAX_STEP * 0.9);
      const f = d > mx ? mx / d : 1;
      q[o] = p[o]; q[o + 1] = p[o + 1]; q[o + 2] = p[o + 2];
      p[o] += dx * f; p[o + 1] += dy * f; p[o + 2] += dz * f;
      this.clampBounds(this.grabbed, true);
      // つまんだ点も、キーリング・カギは通り抜けられない（輪の縁をすべる）
      if (this.obstacles.length) this.pushOutStatic(this.grabbed);
    }
    // スプーン（かきまぜ）
    if (this.spoon) this.applySpoon(h);

    // 長さを保つ（カールコードは少し伸びる）
    const st = this.ph.stretch;
    for (const [a, b] of this.edges) this.distance(a, b, SEG, st);
    // 曲げ（ゆるくまっすぐに戻ろうとする）
    for (const [a, c, k] of this.bends) this.distance(a, c, SEG * 1.9, k, true);
    // もう一度長さ
    for (const [a, b] of this.edges) this.distance(a, b, SEG, st);
    // ケーブル同士（細いので、めり込みを残さないよう最後に解く）
    const contacts = this.collide();
    // カバンの壁と床
    for (let i = 0; i < n; i++) if (w[i] > 0) this.clampBounds(i, false);
    return contacts;
  }

  distance(a, b, rest, k, onlyPush = false) {
    const { p, w } = this;
    const wa = w[a], wb = w[b], ws = wa + wb;
    if (ws === 0) return;
    const oa = a * 3, ob = b * 3;
    const dx = p[ob] - p[oa], dy = p[ob + 1] - p[oa + 1], dz = p[ob + 2] - p[oa + 2];
    const d = Math.hypot(dx, dy, dz);
    if (d < 1e-9) return;
    if (onlyPush && d > rest) return;
    const c = ((d - rest) / d / ws) * k;
    p[oa] += dx * c * wa; p[oa + 1] += dy * c * wa; p[oa + 2] += dz * c * wa;
    p[ob] -= dx * c * wb; p[ob + 1] -= dy * c * wb; p[ob + 2] -= dz * c * wb;
  }

  clampBounds(i, kinematic) {
    const { p, q } = this;
    const o = i * 3, r = this.rad[i];
    const hx = BAG.w / 2 - r, hz = BAG.d / 2 - r;
    const lowFloor = kinematic && this.grabMode === 'under' ? r * 0.55 : r;
    if (p[o] < -hx) p[o] = -hx; else if (p[o] > hx) p[o] = hx;
    if (p[o + 2] < -hz) p[o + 2] = -hz; else if (p[o + 2] > hz) p[o + 2] = hz;
    if (p[o + 1] > BAG.h) p[o + 1] = BAG.h;
    if (p[o + 1] < lowFloor) {
      p[o + 1] = lowFloor;
      if (!kinematic) {
        // 床の摩擦（ゆっくりなら止める）
        const vx = p[o] - q[o], vz = p[o + 2] - q[o + 2];
        const fr = vx * vx + vz * vz < (this.ph.stick * this.h) ** 2 ? 1 : this.ph.floor;
        q[o] += vx * fr; q[o + 2] += vz * fr;
        if (q[o + 1] < p[o + 1]) q[o + 1] = p[o + 1];
      }
    }
  }

  applySpoon(h) {
    const sp = this.spoon, { p, q, w, n } = this;
    const rr = sp.r;
    for (let i = 0; i < n; i++) {
      if (w[i] === 0) continue;
      const o = i * 3;
      const dx = p[o] - sp.x, dz = p[o + 2] - sp.z;
      const d = Math.hypot(dx, dz);
      const reach = rr + this.rad[i];
      if (d < reach + 1.6) {
        // 近くの粒子はスプーンの動きに引きずられる
        const t = 1 - Math.max(0, d - reach) / 1.6;
        const pull = 0.18 * t;
        const vx = p[o] - q[o], vz = p[o + 2] - q[o + 2];
        const nvx = vx + (sp.vx * h - vx) * pull, nvz = vz + (sp.vz * h - vz) * pull;
        q[o] = p[o] - nvx; q[o + 2] = p[o + 2] - nvz;
      }
      if (d < reach) {
        const nx = d > 1e-6 ? dx / d : 1, nz = d > 1e-6 ? dz / d : 0;
        const push = Math.min(reach - d, MAX_STEP);
        p[o] += nx * push; p[o + 2] += nz * push;
        // 押しのけられたら少し持ち上がる（積み重なってからまりやすくする）
        p[o + 1] += push * 0.35;
      }
    }
  }

  collide() {
    const { p, w, edges, pairs, rad, flag, aflag } = this;
    let contacts = 0;
    const lim = (SEG + 2 * R) * (SEG + 2 * R) * 0.25 + 1e-9;
    for (let k = 0; k < pairs.length; k += 2) {
      const [a, b] = edges[pairs[k]], [c, d] = edges[pairs[k + 1]];
      const oa = a * 3, ob = b * 3, oc = c * 3, od = d * 3;
      // 中点どうしの距離で、明らかに遠い組を飛ばす
      const mx = (p[oa] + p[ob] - p[oc] - p[od]) * 0.5, my = (p[oa + 1] + p[ob + 1] - p[oc + 1] - p[od + 1]) * 0.5, mz = (p[oa + 2] + p[ob + 2] - p[oc + 2] - p[od + 2]) * 0.5;
      if (mx * mx + my * my + mz * mz > lim * 4) continue;
      // 区間どうしの最近点
      const ux = p[ob] - p[oa], uy = p[ob + 1] - p[oa + 1], uz = p[ob + 2] - p[oa + 2];
      const vx = p[od] - p[oc], vy = p[od + 1] - p[oc + 1], vz = p[od + 2] - p[oc + 2];
      const wx = p[oa] - p[oc], wy = p[oa + 1] - p[oc + 1], wz = p[oa + 2] - p[oc + 2];
      const A = ux * ux + uy * uy + uz * uz, B = ux * vx + uy * vy + uz * vz, C = vx * vx + vy * vy + vz * vz;
      const D = ux * wx + uy * wy + uz * wz, E = vx * wx + vy * wy + vz * wz;
      const den = A * C - B * B;
      let s = den > 1e-9 ? (B * E - C * D) / den : 0;
      s = s < 0 ? 0 : s > 1 ? 1 : s;
      let t = (B * s + E) / C;
      if (t < 0) { t = 0; s = -D / A; s = s < 0 ? 0 : s > 1 ? 1 : s; }
      else if (t > 1) { t = 1; s = (B - D) / A; s = s < 0 ? 0 : s > 1 ? 1 : s; }
      const Px = p[oa] + ux * s, Py = p[oa + 1] + uy * s, Pz = p[oa + 2] + uz * s;
      const Qx = p[oc] + vx * t, Qy = p[oc + 1] + vy * t, Qz = p[oc + 2] + vz * t;
      let nx = Px - Qx, ny = Py - Qy, nz = Pz - Qz;
      const dist = Math.hypot(nx, ny, nz);
      const minD = 2 * R;
      if (dist >= minD) continue;
      contacts++;
      if (dist > 1e-9) { nx /= dist; ny /= dist; nz /= dist; } else { nx = 0; ny = 1; nz = 0; }
      // 「上を通す」「下をくぐらせる」の向きづけ：横から近づいたときだけ、上下を決める
      const fa = flag[a] || flag[b] || aflag[a] || aflag[b], fc = flag[c] || flag[d] || aflag[c] || aflag[d];
      if (fa !== fc) {
        const aBelow = fa === -1 || fc === 1;  // 区間 ab を下にしたい
        const dy = Py - Qy;
        if (aBelow ? dy < SIDE : dy > -SIDE) {
          const hlen = Math.hypot(nx, nz);
          const hx = hlen > 1e-6 ? (nx / hlen) * 0.35 : 0, hz = hlen > 1e-6 ? (nz / hlen) * 0.35 : 0;
          const vy2 = aBelow ? -1 : 1;
          const nl = Math.hypot(hx, vy2, hz);
          nx = hx / nl; ny = vy2 / nl; nz = hz / nl;
        }
      }
      const wa = w[a] * (1 - s) * (1 - s), wb = w[b] * s * s, wc = w[c] * (1 - t) * (1 - t), wd = w[d] * t * t;
      const ws = wa + wb + wc + wd;
      if (ws < 1e-9) continue;
      const depth = Math.min(minD - dist, MAX_STEP);
      const lam = depth / ws;
      const ka = w[a] * (1 - s) * lam, kb = w[b] * s * lam, kc = w[c] * (1 - t) * lam, kd = w[d] * t * lam;
      p[oa] += nx * ka; p[oa + 1] += ny * ka; p[oa + 2] += nz * ka;
      p[ob] += nx * kb; p[ob + 1] += ny * kb; p[ob + 2] += nz * kb;
      p[oc] -= nx * kc; p[oc + 1] -= ny * kc; p[oc + 2] -= nz * kc;
      p[od] -= nx * kd; p[od + 1] -= ny * kd; p[od + 2] -= nz * kd;
      this.friction(a, b, s, c, d, t, nx, ny, nz);
    }
    // ジャック・イヤホンの大きな当たり判定
    const bp = this.bigPairs;
    for (let k = 0; k < bp.length; k += 2) {
      const i = bp[k], e = bp[k + 1];
      const oi = i * 3;
      if (e < 0) {
        const j = -1 - e, oj = j * 3;
        this.spherePush(i, j, rad[i] + rad[j]);
        continue;
      }
      const [c, d] = edges[e];
      const oc = c * 3, od = d * 3;
      const vx = p[od] - p[oc], vy = p[od + 1] - p[oc + 1], vz = p[od + 2] - p[oc + 2];
      const C = vx * vx + vy * vy + vz * vz;
      let t = ((p[oi] - p[oc]) * vx + (p[oi + 1] - p[oc + 1]) * vy + (p[oi + 2] - p[oc + 2]) * vz) / C;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      let nx = p[oi] - (p[oc] + vx * t), ny = p[oi + 1] - (p[oc + 1] + vy * t), nz = p[oi + 2] - (p[oc + 2] + vz * t);
      const dist = Math.hypot(nx, ny, nz), minD = rad[i] + R;
      if (dist >= minD) continue;
      contacts++;
      if (dist > 1e-9) { nx /= dist; ny /= dist; nz /= dist; } else { nx = 0; ny = 1; nz = 0; }
      const fi = flag[i] || aflag[i], fs = flag[c] || flag[d] || aflag[c] || aflag[d];
      if (fi !== fs) {
        const iBelow = fi === -1 || fs === 1;
        const dy = p[oi + 1] - (p[oc + 1] + vy * t);
        if (iBelow ? dy < SIDE : dy > -SIDE) {
          const hlen = Math.hypot(nx, nz);
          const hx = hlen > 1e-6 ? (nx / hlen) * 0.35 : 0, hz = hlen > 1e-6 ? (nz / hlen) * 0.35 : 0;
          const vy2 = iBelow ? -1 : 1, nl = Math.hypot(hx, vy2, hz);
          nx = hx / nl; ny = vy2 / nl; nz = hz / nl;
        }
      }
      const wi = w[i], wc = w[c] * (1 - t) * (1 - t), wd = w[d] * t * t, ws = wi + wc + wd;
      if (ws < 1e-9) continue;
      const lam = Math.min(minD - dist, MAX_STEP) / ws;
      p[oi] += nx * wi * lam; p[oi + 1] += ny * wi * lam; p[oi + 2] += nz * wi * lam;
      const kc = w[c] * (1 - t) * lam, kd = w[d] * t * lam;
      p[oc] -= nx * kc; p[oc + 1] -= ny * kc; p[oc + 2] -= nz * kc;
      p[od] -= nx * kd; p[od + 1] -= ny * kd; p[od + 2] -= nz * kd;
      this.friction(i, i, 0, c, d, t, nx, ny, nz);
    }
    if (this.obstacles.length) contacts += this.collideObstacles();
    return contacts;
  }

  /** キーリング・カギ（動かない）とケーブルの当たり判定 */
  collideObstacles() {
    const { p, w, edges, rad, obstacles, bigs } = this;
    const B = this.obsBound, reach = (B.r + SEG) ** 2;
    let contacts = 0;
    for (let e = 0; e < edges.length; e++) {
      const [a, b] = edges[e];
      const oa = a * 3, ob = b * 3;
      const mx = (p[oa] + p[ob]) * 0.5 - B.x, mz = (p[oa + 2] + p[ob + 2]) * 0.5 - B.z;
      if (mx * mx + mz * mz > reach) continue;
      for (const o of obstacles) {
        const hit = segSeg(p[oa], p[oa + 1], p[oa + 2], p[ob], p[ob + 1], p[ob + 2], o.a[0], o.a[1], o.a[2], o.b[0], o.b[1], o.b[2]);
        const minD = R + o.r;
        if (hit.d >= minD) continue;
        contacts++;
        let nx = hit.nx, ny = hit.ny, nz = hit.nz;
        if (hit.d < 1e-9) { nx = 0; ny = 1; nz = 0; }
        const s = hit.s;
        const wa = w[a] * (1 - s) * (1 - s), wb = w[b] * s * s, ws = wa + wb;
        if (ws < 1e-9) continue;
        const lam = Math.min(minD - hit.d, MAX_STEP) / ws;
        const ka = w[a] * (1 - s) * lam, kb = w[b] * s * lam;
        p[oa] += nx * ka; p[oa + 1] += ny * ka; p[oa + 2] += nz * ka;
        p[ob] += nx * kb; p[ob + 1] += ny * kb; p[ob + 2] += nz * kb;
        this.staticFriction(a, b, s, nx, ny, nz);
      }
    }
    // ジャック・イヤホン
    for (const i of bigs) {
      if (w[i] === 0) continue;
      const oi = i * 3;
      const mx = p[oi] - B.x, mz = p[oi + 2] - B.z;
      if (mx * mx + mz * mz > reach) continue;
      for (const o of obstacles) {
        const hit = segSeg(p[oi], p[oi + 1], p[oi + 2], p[oi], p[oi + 1], p[oi + 2], o.a[0], o.a[1], o.a[2], o.b[0], o.b[1], o.b[2]);
        const minD = rad[i] + o.r;
        if (hit.d >= minD) continue;
        contacts++;
        const push = Math.min(minD - hit.d, MAX_STEP);
        if (hit.d < 1e-9) { p[oi + 1] += push; continue; }
        p[oi] += hit.nx * push; p[oi + 1] += hit.ny * push; p[oi + 2] += hit.nz * push;
        this.staticFriction(i, i, 0, hit.nx, hit.ny, hit.nz);
      }
    }
    return contacts;
  }

  /** 粒子 i（つまんでいる点）を障害物の外へ出す */
  pushOutStatic(i) {
    const { p } = this, o3 = i * 3;
    for (let it = 0; it < 2; it++) {
      for (const o of this.obstacles) {
        const hit = segSeg(p[o3], p[o3 + 1], p[o3 + 2], p[o3], p[o3 + 1], p[o3 + 2], o.a[0], o.a[1], o.a[2], o.b[0], o.b[1], o.b[2]);
        const minD = this.rad[i] + o.r;
        if (hit.d >= minD) continue;
        if (hit.d < 1e-9) { p[o3 + 1] += minD; continue; }
        const push = minD - hit.d;
        p[o3] += hit.nx * push; p[o3 + 1] += hit.ny * push; p[o3 + 2] += hit.nz * push;
      }
    }
  }

  /** 動かないものとの摩擦（ケーブル側だけ遅くする） */
  staticFriction(a, b, s, nx, ny, nz) {
    const { p, q } = this;
    const oa = a * 3, ob = b * 3;
    let rx = (1 - s) * (p[oa] - q[oa]) + s * (p[ob] - q[ob]);
    let ry = (1 - s) * (p[oa + 1] - q[oa + 1]) + s * (p[ob + 1] - q[ob + 1]);
    let rz = (1 - s) * (p[oa + 2] - q[oa + 2]) + s * (p[ob + 2] - q[ob + 2]);
    const vn = rx * nx + ry * ny + rz * nz;
    rx -= vn * nx; ry -= vn * ny; rz -= vn * nz;
    const vt = Math.hypot(rx, ry, rz);
    if (vt < 1e-12) return;
    const k = vt < this.ph.stick * this.h ? 1 : this.ph.friction;
    for (const [i, f] of b === a ? [[a, 1]] : [[a, 1 - s], [b, s]]) {
      if (this.w[i] === 0) continue;
      const o = i * 3;
      q[o] += rx * k * f; q[o + 1] += ry * k * f; q[o + 2] += rz * k * f;
    }
  }

  /**
   * ケーブルがキーリングの輪を何回くぐっているか（輪の面をつらぬく区間の数）。
   * 端から入れて抜けば 0 に戻る。くぐらせたまま引っぱっても、輪の縁にひっかかる。
   */
  ringThreads() {
    if (!this.ring) return 0;
    const K = this.ring, { p } = this;
    const hole = K.r - K.tube;
    let count = 0;
    for (const [a, b] of this.edges) {
      const oa = a * 3, ob = b * 3;
      const sa = (p[oa] - K.c[0]) * K.n[0] + (p[oa + 1] - K.c[1]) * K.n[1] + (p[oa + 2] - K.c[2]) * K.n[2];
      const sb = (p[ob] - K.c[0]) * K.n[0] + (p[ob + 1] - K.c[1]) * K.n[1] + (p[ob + 2] - K.c[2]) * K.n[2];
      if ((sa > 0) === (sb > 0) || sa === sb) continue;
      const t = sa / (sa - sb);
      const x = p[oa] + (p[ob] - p[oa]) * t - K.c[0];
      const y = p[oa + 1] + (p[ob + 1] - p[oa + 1]) * t - K.c[1];
      const z = p[oa + 2] + (p[ob + 2] - p[oa + 2]) * t - K.c[2];
      if (x * x + y * y + z * z < hole * hole) count++;
    }
    return count;
  }

  spherePush(i, j, minD) {
    const { p, w } = this;
    const oi = i * 3, oj = j * 3;
    let nx = p[oi] - p[oj], ny = p[oi + 1] - p[oj + 1], nz = p[oi + 2] - p[oj + 2];
    const d = Math.hypot(nx, ny, nz);
    if (d >= minD) return;
    if (d > 1e-9) { nx /= d; ny /= d; nz /= d; } else { nx = 0; ny = 1; nz = 0; }
    const ws = w[i] + w[j];
    if (ws === 0) return;
    const lam = Math.min(minD - d, MAX_STEP) / ws;
    p[oi] += nx * w[i] * lam; p[oi + 1] += ny * w[i] * lam; p[oi + 2] += nz * w[i] * lam;
    p[oj] -= nx * w[j] * lam; p[oj + 1] -= ny * w[j] * lam; p[oj + 2] -= nz * w[j] * lam;
  }

  /**
   * ケーブル同士の摩擦。接したところ（区間 ab の s の点と、区間 cd の t の点）の、
   * 法線と直角な向きの相対速度を減らす。ゆっくりなら止める。
   * 片方だけを遅くするのではなく、もう片方を引きずる（つまんで動かすと、触れたケーブルも少しついてくる）。
   */
  friction(a, b, s, c, d, t, nx, ny, nz) {
    const { p, q, w } = this;
    const ka = w[a] * (1 - s), kb = w[b] * s, kc = w[c] * (1 - t), kd = w[d] * t;
    const W = ka * (1 - s) + kb * s + kc * (1 - t) + kd * t;
    if (W < 1e-9) return;
    const oa = a * 3, ob = b * 3, oc = c * 3, od = d * 3;
    let rx = (1 - s) * (p[oa] - q[oa]) + s * (p[ob] - q[ob]) - (1 - t) * (p[oc] - q[oc]) - t * (p[od] - q[od]);
    let ry = (1 - s) * (p[oa + 1] - q[oa + 1]) + s * (p[ob + 1] - q[ob + 1]) - (1 - t) * (p[oc + 1] - q[oc + 1]) - t * (p[od + 1] - q[od + 1]);
    let rz = (1 - s) * (p[oa + 2] - q[oa + 2]) + s * (p[ob + 2] - q[ob + 2]) - (1 - t) * (p[oc + 2] - q[oc + 2]) - t * (p[od + 2] - q[od + 2]);
    const vn = rx * nx + ry * ny + rz * nz;
    rx -= vn * nx; ry -= vn * ny; rz -= vn * nz;
    const vt = Math.hypot(rx, ry, rz);
    if (vt < 1e-12) return;
    const k = (vt < this.ph.stick * this.h ? 1 : this.ph.friction) / W;
    rx *= k; ry *= k; rz *= k;
    // 速さ = p - q なので、q を動かして速さだけ変える
    q[oa] += rx * ka; q[oa + 1] += ry * ka; q[oa + 2] += rz * ka;
    if (b !== a) { q[ob] += rx * kb; q[ob + 1] += ry * kb; q[ob + 2] += rz * kb; }
    q[oc] -= rx * kc; q[oc + 1] -= ry * kc; q[oc + 2] -= rz * kc;
    q[od] -= rx * kd; q[od + 1] -= ry * kd; q[od + 2] -= rz * kd;
  }

  /** つまんで動かすときの高さ：上を通すなら山より上、下をくぐらせるなら床すれすれ */
  dragHeight(x, z) {
    if (this.grabMode === 'under') return R * 0.55;
    return Math.min(BAG.h - 1, Math.max(1.2, this.pileHeightNear(x, z, 1.8) + 0.75));
  }

  /** 画面上の点に一番近い粒子（project は [x, y, z] → [sx, sy]） */
  pick(sx, sy, project, maxDist = 40) {
    let best = -1, bd = maxDist * maxDist;
    for (let i = 0; i < this.n; i++) {
      const [px, py] = project(this.p[i * 3], this.p[i * 3 + 1], this.p[i * 3 + 2]);
      const extra = this.rad[i] > R ? 1.6 : 1;
      const d = ((px - sx) ** 2 + (py - sy) ** 2) / (extra * extra);
      // 同じくらいの距離なら上にある方を優先
      const score = d - this.p[i * 3 + 1] * 6;
      if (d < bd && (best < 0 || score < bd)) { bd = d; best = i; }
    }
    return best;
  }

  /** つまんだ点の周りで、一番高く積み重なっている高さ */
  pileHeightNear(x, z, radius = 1.6) {
    let top = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.flag[i] !== 0) continue;
      const o = i * 3;
      if ((this.p[o] - x) ** 2 + (this.p[o + 2] - z) ** 2 < radius * radius) top = Math.max(top, this.p[o + 1]);
    }
    return top;
  }

  /** 粒子 i の位置を配列で返す */
  pos(i) { return [this.p[i * 3], this.p[i * 3 + 1], this.p[i * 3 + 2]]; }
}

/** 線分 P0P1 と Q0Q1 の最近点。d は距離、n は Q から P への向き、s は P 側の位置 */
const _hit = { d: 0, nx: 0, ny: 1, nz: 0, s: 0 };
function segSeg(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz) {
  const ux = bx - ax, uy = by - ay, uz = bz - az, vx = dx - cx, vy = dy - cy, vz = dz - cz;
  const wx = ax - cx, wy = ay - cy, wz = az - cz;
  const A = ux * ux + uy * uy + uz * uz, Bv = ux * vx + uy * vy + uz * vz, C = vx * vx + vy * vy + vz * vz;
  const D = ux * wx + uy * wy + uz * wz, E = vx * wx + vy * wy + vz * wz;
  const den = A * C - Bv * Bv;
  let s = den > 1e-9 ? (Bv * E - C * D) / den : 0;
  s = s < 0 ? 0 : s > 1 ? 1 : s;
  let t = C > 1e-12 ? (Bv * s + E) / C : 0;
  if (t < 0) { t = 0; s = A > 1e-12 ? -D / A : 0; s = s < 0 ? 0 : s > 1 ? 1 : s; }
  else if (t > 1) { t = 1; s = A > 1e-12 ? (Bv - D) / A : 0; s = s < 0 ? 0 : s > 1 ? 1 : s; }
  let nx = ax + ux * s - (cx + vx * t), ny = ay + uy * s - (cy + vy * t), nz = az + uz * s - (cz + vz * t);
  const d = Math.hypot(nx, ny, nz);
  if (d > 1e-9) { nx /= d; ny /= d; nz /= d; }
  _hit.d = d; _hit.nx = nx; _hit.ny = ny; _hit.nz = nz; _hit.s = s;
  return _hit;
}

/** 折れ線を角を丸めてなめらかにし、等間隔（SEG）に nSeg 区間ぶん取り出す（xz 平面） */
export function samplePath(way, nSeg) {
  let pts = way.map((v) => [...v]);
  for (let it = 0; it < 3; it++) {
    const out = [pts[0]];
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1];
      out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    out.push(pts[pts.length - 1]);
    pts = out;
  }
  const res = [pts[0]];
  let need = SEG, i = 0, cur = [...pts[0]];
  while (res.length <= nSeg) {
    if (i + 1 >= pts.length) {
      // 足りなければまっすぐ延ばす
      const a = res[res.length - 2] || [cur[0] - 1, cur[1]], b = res[res.length - 1];
      const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
      res.push([b[0] + (dx / l) * SEG, b[1] + (dz / l) * SEG]);
      continue;
    }
    const nx = pts[i + 1];
    const dx = nx[0] - cur[0], dz = nx[1] - cur[1], l = Math.hypot(dx, dz);
    if (l >= need) {
      cur = [cur[0] + (dx / l) * need, cur[1] + (dz / l) * need];
      res.push([...cur]);
      need = SEG;
    } else {
      need -= l;
      cur = [...nx];
      i++;
    }
  }
  return res;
}
