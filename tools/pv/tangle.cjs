/*
 * PV の「からませる」場面の指の動き（台本）。
 * 本物のマウス操作（pointerdown / move / up）でゲームを動かし、指のカーソルを重ねて見せる。
 */
const H = require('./harness.cjs');

const KR = { x: 8.3, z: -6.55 };  // カギの輪（js/rope.js の KEYRING.c）

class Hand {
  constructor(page, rec) {
    this.page = page;
    this.rec = rec;
    this.x = 900; this.y = 650;   // 画面の外の近く（CSS px）
    this.down = false;
    this.visible = false;
  }

  async frame() {
    await this.page.mouse.move(this.x, this.y);
    await H.finger(this.page, this.visible ? this.x : null, this.y, this.down);
    await H.frame(this.page, this.rec);
  }

  /** 画面の点へ指を動かす（最大 px/コマ） */
  async moveTo(x, y, speed = 30) {
    this.visible = true;
    for (let k = 0; k < 120; k++) {
      const dx = x - this.x, dy = y - this.y, d = Math.hypot(dx, dy);
      if (d < 2) break;
      const s = Math.min(1, speed / d);
      this.x += dx * s; this.y += dy * s;
      await this.frame();
    }
  }

  async press() { this.down = true; await this.page.mouse.move(this.x, this.y); await this.page.mouse.down(); await this.frame(); }
  async release() { this.down = false; await this.page.mouse.up(); await this.frame(); }
  async wait(n) { for (let k = 0; k < n; k++) await this.frame(); }

  /** ケーブルの点 i の画面での位置 */
  async screenOf(i) {
    return this.page.evaluate((i) => { const b = window.__game.bag, p = b.cable.pos(i); return b.project(p[0], p[1], p[2]); }, i);
  }

  /** つまんだまま、カバンの中の点（x, z）をたどる。speed は 1 コマに動く量（カバンの単位） */
  async dragPath(path, speed = 0.42, maxFrames = 400) {
    let f = 0;
    for (const [x, z] of path) {
      for (let k = 0; k < 90 && f < maxFrames; k++, f++) {
        const r = await this.page.evaluate(([x, z, speed]) => {
          const b = window.__game.bag, c = b.cable;
          if (c.grabbed < 0 || window.__game.state !== 'tangle') return null;
          const p = c.pos(c.grabbed);
          const dx = x - p[0], dz = z - p[2], d = Math.hypot(dx, dz);
          const k2 = d > speed ? speed / d : 1;
          const y = b.pileY ?? 0.8;
          return { s: b.project(p[0] + dx * k2, y, p[2] + dz * k2), d };
        }, [x, z, speed]);
        if (!r) return f;
        this.x = r.s[0]; this.y = r.s[1];
        await this.frame();
        if (r.d < 0.35) break;
      }
    }
    return f;
  }

  /** 端をつまむ */
  async grab(which) {
    const i = await this.page.evaluate((w) => window.__game.bag.cable[w], which);
    const [x, y] = await this.screenOf(i);
    await this.moveTo(x, y, 36);
    const [x2, y2] = await this.screenOf(i);
    this.x = x2; this.y = y2;
    await this.press();
    return i;
  }

  async centroid() {
    return this.page.evaluate(() => {
      const c = window.__game.bag.cable;
      let x = 0, z = 0;
      for (let i = 0; i < c.n; i++) { x += c.p[i * 3]; z += c.p[i * 3 + 2]; }
      return [x / c.n, z / c.n];
    });
  }

  async tapShake(times = 3) {
    const b = await this.page.evaluate(() => { const r = document.getElementById('shakeBtn').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
    await this.moveTo(b[0], b[1], 40);
    for (let k = 0; k < times; k++) {
      await this.press();
      await this.wait(2);
      await this.release();
      await this.wait(9);
    }
  }

  /** 何もないところをこする（かきまぜ） */
  async stir(cx, cz, frames = 60) {
    const start = await this.page.evaluate(([x, z]) => window.__game.bag.project(x, 0, z), [cx + 3.2, cz]);
    await this.moveTo(start[0], start[1], 40);
    await this.press();
    for (let f = 0; f < frames; f++) {
      const a = f * 0.32, r = 3.2 + Math.sin(f * 0.11) * 0.8;
      const s = await this.page.evaluate(([x, z]) => window.__game.bag.project(x, 0, z), [cx + Math.cos(a) * r, cz + Math.sin(a) * r * 0.8]);
      this.x = s[0]; this.y = s[1];
      await this.frame();
    }
    await this.release();
  }
}

/** ぐるぐる・ジグザグの道（山の中心のまわり） */
function loopPath(cx, cz, n, r0, phase = 0) {
  const pts = [];
  for (let k = 0; k < n; k++) {
    const a = phase + k * 1.25, r = r0 + Math.sin(k * 1.7) * 1.1;
    pts.push([cx + Math.cos(a) * r * 1.25, cz + Math.sin(a) * r * 0.9]);
  }
  return pts;
}

async function tangle(page, rec) {
  const h = new Hand(page, rec);
  const inTangle = () => page.evaluate(() => window.__game.state === 'tangle');
  let [cx, cz] = await h.centroid();
  const mark = (n) => page.evaluate((n) => window.__pv.mark(n), n);
  // ① ジャックをつまんで、山の中をぐるぐる
  await mark('act:grab');
  await h.grab('jack');
  await h.dragPath(loopPath(cx, cz, 7, 2.4), 0.5, 125);
  await h.release();
  // ② イヤホン（L）をカギの輪にくぐらせる
  await mark('act:ring');
  await h.grab('budL');
  await h.dragPath([[KR.x - 2.6, KR.z + 3.2], [KR.x - 0.2, KR.z + 2.2], [KR.x + 0.1, KR.z - 0.6], [KR.x + 2.3, KR.z - 0.4], [KR.x + 1.2, KR.z + 3.4], [cx + 1, cz]], 0.4, 140);
  await h.release();
  // ③ ふる
  await mark('act:shake');
  await h.tapShake(4);
  // ④ こする
  [cx, cz] = await h.centroid();
  await mark('act:stir');
  await h.stir(cx, cz, 45);
  // ⑤ イヤホン（R）でぐるぐる
  if (await inTangle()) {
    [cx, cz] = await h.centroid();
    await mark('act:grab2');
    await h.grab('budR');
    await h.dragPath(loopPath(cx, cz, 8, 2.2, 2.0), 0.5, 110);
    await h.release();
  }
  // ⑥ 最後にもう一度ジャックで、時間いっぱい
  if (await inTangle()) {
    [cx, cz] = await h.centroid();
    await mark('act:grab3');
    await h.grab('jack');
    for (let k = 0; k < 8 && await inTangle(); k++) {
      [cx, cz] = await h.centroid();
      await h.dragPath(loopPath(cx, cz, 6, 2.2, 4.0 + k * 2.3), 0.5, 200);
    }
    if (await inTangle()) await h.release();
  }
  h.visible = false;
  await H.finger(page, null);
  await page.mouse.up().catch(() => {});
}

module.exports = { tangle, Hand };
