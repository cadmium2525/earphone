/*
 * PV 用の録画のしくみ（Playwright + ffmpeg）。
 *
 * ゲームの時間（performance.now・requestAnimationFrame・setTimeout・CSS アニメーション）を
 * ページの中で止めておき、1 コマ（1/30 秒）ずつ進めてはスクリーンショットを撮る。
 * 描画がどれだけ遅くても、なめらかな 30fps の動画になる。
 * 音は鳴らさず、効果音・BGM を「いつ・何を」鳴らしたかだけを記録して、あとで ffmpeg で重ねる。
 */
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs');

const FPS = 30;
const ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'];

// ページより先に入れる：時間を止める
const SHIM = `(() => {
  let vt = 0;
  // 乱数も固定して、毎回同じ動画になるように
  let seed = (window.__pvSeed || 1) >>> 0;
  Math.random = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  performance.now = () => vt;
  const raf = new Map(); let rid = 1;
  window.requestAnimationFrame = (cb) => { const id = rid++; raf.set(id, cb); return id; };
  window.cancelAnimationFrame = (id) => { raf.delete(id); };
  const timers = new Map(); let tid = 1, seq = 1;
  window.setTimeout = (fn, ms = 0, ...a) => { const id = tid++; timers.set(id, { at: vt + Math.max(0, +ms || 0), fn, a, seq: seq++ }); return id; };
  window.clearTimeout = (id) => { timers.delete(id); };
  window.setInterval = (fn, ms = 0, ...a) => {
    const id = tid++, iv = Math.max(1, +ms || 1);
    const arm = () => timers.set(id, { at: vt + iv, fn: () => { arm(); fn(...a); }, a: [], seq: seq++ });
    arm(); return id;
  };
  window.clearInterval = (id) => { timers.delete(id); };
  // マイクロタスクを流しきる
  const flush = () => new Promise((r) => { const ch = new MessageChannel(); ch.port1.onmessage = () => r(); ch.port2.postMessage(0); });
  const anims = new WeakMap();
  function syncAnims() {
    for (const an of document.getAnimations()) {
      let st = anims.get(an);
      if (st === undefined) { st = vt - (an.currentTime || 0); anims.set(an, st); try { an.pause(); } catch {} }
      try { an.currentTime = vt - st; } catch {}
    }
  }
  window.__pv = {
    get t() { return vt; },
    log: [],
    async step(ms) {
      const target = vt + ms;
      for (let guard = 0; guard < 10000; guard++) {
        await flush();
        let best = null;
        for (const [id, t] of timers) if (t.at <= target && (!best || t.at < best[1].at || (t.at === best[1].at && t.seq < best[1].seq))) best = [id, t];
        if (!best) break;
        timers.delete(best[0]);
        vt = Math.max(vt, best[1].at);
        try { best[1].fn(...best[1].a); } catch (e) { console.error(e); }
      }
      vt = target;
      const cbs = [...raf.values()]; raf.clear();
      for (const cb of cbs) { try { cb(vt); } catch (e) { console.error(e && e.stack || e); } }
      await flush();
      syncAnims();
    },
    // 音を鳴らさずに記録する
    muteAndLog() {
      const s = window.__game.sound;
      const log = this.log;
      const now = () => vt / 1000;
      s.unlock = async () => {};
      s.ctx = null;
      Object.defineProperty(s, 'now', { get: now, configurable: true });
      s.sfx = (name, o = {}) => { log.push({ t: now() + (o.delay || 0), kind: 'sfx', name, gain: o.gain ?? 1, rate: o.rate ?? 1, dur: o.dur || 0 }); return null; };
      s.playBgm = (name, o = {}) => { log.push({ t: now(), kind: 'bgm', name, gain: o.gain ?? 0.6, fade: o.fade ?? 0.6, offset: o.offset || 0 }); };
      s.stopBgm = (fade = 0.5) => { log.push({ t: now(), kind: 'stop', fade }); };
      s.setLeak = (amount) => { log.push({ t: now(), kind: 'leak', amount }); };
      const rec = window.__game.recorder;
      rec.start = () => false;
      rec.cancel = () => {};
    },
    mark(name) { this.log.push({ t: vt / 1000, kind: 'mark', name }); },
    reseed(n) { seed = n >>> 0; },
  };
  // 指のカーソル（つまんでいるところを見せる）
  addEventListener('DOMContentLoaded', () => {
    const f = document.createElement('div');
    f.id = 'pvFinger';
    f.innerHTML = '<svg viewBox="0 0 64 64" width="64" height="64"><circle cx="20" cy="18" r="14" fill="rgba(255,255,255,.35)" stroke="#fff" stroke-width="3"/><path d="M20 18 L20 44 Q20 54 30 56 L44 56 Q54 54 54 44 L54 32 Q54 28 50 28 Q46 28 46 32 L46 30 Q46 26 42 26 Q38 26 38 30 L38 29 Q38 25 34 25 Q30 25 30 29 L30 18 Q30 13 25 13 Q20 13 20 18 Z" fill="#fff6e6" stroke="#3a1d1d" stroke-width="3" stroke-linejoin="round"/></svg>';
    f.style.cssText = 'position:fixed;left:0;top:0;z-index:9999;pointer-events:none;transform:translate(-20px,-18px);display:none;filter:drop-shadow(0 3px 0 rgba(58,29,29,.5));transition:none';
    document.body.appendChild(f);
  });
})();`;

async function open({ width = 1280, height = 720, scale = 1.5, url = 'http://127.0.0.1:8123/', seed = 1, storage = null } = {}) {
  const browser = await chromium.launch({ args: ARGS });
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  page.on('pageerror', (e) => console.log(`[pageerror] ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') console.log(`[error] ${m.text()}`); });
  // 保存データ（ずかん・イヤホン）をそろえてから始める
  await page.addInitScript(`window.__pvSeed = ${seed}; try { localStorage.clear(); ${storage ? Object.entries(storage).map(([k, v]) => `localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join(' ') : ''} } catch {}`);
  await page.addInitScript(SHIM);
  await page.goto(url, { waitUntil: 'load' });
  // 読みこみ（音のファイル・フォント）を待つ。ゲームの時計は 0 のまま進めない
  // （待ち時間で時計がずれると、毎回ちがう動画になる）
  for (let k = 0; k < 600; k++) {
    if (await page.evaluate(() => window.__game && !document.getElementById('play').disabled && document.fonts.status === 'loaded')) break;
    await new Promise((r) => setTimeout(r, 50));
  }
  await page.evaluate(() => window.__pv.muteAndLog());
  // 音量ボタン・スキップは映さない
  await page.addStyleTag({ content: '#mute, #skip { visibility: hidden !important; }' });
  return { browser, page };
}

/** 録画しないとき（下見）の代わり */
class NoTake {
  constructor(page) { this.page = page; this.frames = 0; }
  async start() {}
  async shot() { this.frames++; }
  async end() { return null; }
}

/** 動画ファイルに 1 コマずつ書く */
class Take {
  constructor(page, file) {
    this.page = page;
    this.file = file;
    this.frames = 0;
    this.ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', '-',
      '-c:v', 'libx264', '-preset', 'fast', '-crf', '14', '-pix_fmt', 'yuv420p', file], { stdio: ['pipe', 'inherit', 'inherit'] });
    this.done = new Promise((r) => this.ff.on('close', r));
    this.t0 = null;
  }
  async start() { this.t0 = await this.page.evaluate(() => window.__pv.t / 1000); }
  async shot() {
    const buf = await this.page.screenshot({ type: 'jpeg', quality: 93 });
    if (!this.ff.stdin.write(buf)) await new Promise((r) => this.ff.stdin.once('drain', r));
    this.frames++;
  }
  async end(extra = {}) {
    this.ff.stdin.end();
    await this.done;
    const t1 = await this.page.evaluate(() => window.__pv.t / 1000);
    const log = await this.page.evaluate(([a, b]) => window.__pv.log.filter((e) => e.t >= a - 0.001 && e.t <= b + 3), [this.t0, t1]);
    const info = { file: this.file, t0: this.t0, frames: this.frames, fps: FPS, log: log.map((e) => ({ ...e, t: +(e.t - this.t0).toFixed(4) })), ...extra };
    fs.writeFileSync(this.file.replace(/\.mp4$/, '.json'), JSON.stringify(info, null, 1));
    return info;
  }
}

/** 1 コマ進める（rec があれば撮る） */
async function frame(page, rec) {
  await page.evaluate(() => window.__pv.step(1000 / 30));
  if (rec) await rec.shot();
}

/** 条件が満たされるまで進める */
async function until(page, fn, arg, { rec = null, max = 3000 } = {}) {
  for (let k = 0; k < max; k++) {
    if (await page.evaluate(fn, arg)) return true;
    await frame(page, rec);
  }
  throw new Error(`until: timeout ${fn}`);
}

async function frames(page, n, rec, each) {
  for (let k = 0; k < n; k++) { if (each) await each(k); await frame(page, rec); }
}

/** 指のカーソルを動かす（x, y は CSS ピクセル。null で隠す） */
async function finger(page, x, y, down = false) {
  await page.evaluate(([x, y, down]) => {
    const f = document.getElementById('pvFinger');
    if (x == null) { f.style.display = 'none'; return; }
    f.style.display = 'block';
    f.style.left = `${x}px`; f.style.top = `${y}px`;
    f.style.transform = `translate(-20px,-18px) scale(${down ? 0.9 : 1})`;
  }, [x, y, down]);
}

module.exports = { open, Take, NoTake, frame, frames, until, finger, FPS };
