#!/usr/bin/env node
/*
 * PV の編集：録画した場面（capture.cjs）を切ってつなぎ、テロップと音を重ねて 1 本の mp4 にする。
 *
 *   node tools/pv/edit.cjs <素材フォルダ> <出力.mp4> [--preview]
 *
 * - 映像：場面ごとに切り出して速さを変え（早送り）、つなぐ（ffmpeg）
 * - テロップ：tools/pv/telops.html を 1 コマずつ透明な PNG に描いて、上に重ねる
 * - 音：ゲームの BGM・効果音（audio/*.mp3）を、録画のときの記録どおりに並べて混ぜる
 */
const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { chromium } = require('playwright');
const { buildEdit } = require(process.env.PV_BOARD ? path.resolve(process.env.PV_BOARD) : './storyboard.cjs');

const ROOT = path.resolve(__dirname, '../..');
const [SRC, OUT = 'pv.mp4', ...flags] = process.argv.slice(2);
const PREVIEW = flags.includes('--preview');
const FPS = 30, SR = 48000;
const WORK = process.env.PV_WORK || path.join(require('os').tmpdir(), 'earphone-pv-work');   // 途中のファイル（テロップの PNG・音）
fs.mkdirSync(WORK, { recursive: true });

// ───────────── 素材 ─────────────
const takes = {};
for (const f of fs.readdirSync(SRC)) if (f.endsWith('.json')) takes[f.replace(/\.json$/, '')] = JSON.parse(fs.readFileSync(path.join(SRC, f), 'utf8'));
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'audio/manifest.json'), 'utf8'));

// ───────────── 編集の道具 ─────────────
class Edit {
  constructor() { this.clips = []; this.telops = []; this.beds = []; this.sfx = []; this.cursor = 0; this.n = 0; }
  /** 場面の印（mark）の時刻（秒） */
  mark(take, name, nth = 0) {
    const m = takes[take].log.filter((e) => e.kind === 'mark' && e.name === name);
    if (!m[nth]) throw new Error(`mark ${take}:${name} がない`);
    return m[nth].t;
  }
  marks(take, prefix) { return takes[take].log.filter((e) => e.kind === 'mark' && e.name.startsWith(prefix)); }
  has(take, name) { return takes[take].log.some((e) => e.kind === 'mark' && e.name === name); }
  info(take) { return takes[take]; }
  dur(take) { return takes[take].frames / FPS; }
  /** 場面の from〜to 秒を speed 倍で使う。sfx：効果音を入れるか（true / false / 名前の配列） */
  clip(take, from, to, speed = 1, { sfx = speed <= 2.1, sfxGain = 1, vf = '' } = {}) {
    const d = (to - from) / speed;
    const c = { take, from, to, speed, vf, start: this.cursor, end: this.cursor + d };
    c.at = (s) => c.start + (s - from) / speed;
    this.clips.push(c);
    this.cursor += d;
    // 録画のときの効果音を、出来上がりの時刻にうつす
    for (const e of takes[take].log) {
      if (e.kind !== 'sfx' || e.t < from || e.t >= to) continue;
      if (sfx === false || (Array.isArray(sfx) && !sfx.includes(e.name))) continue;
      this.sfx.push({ name: e.name, at: c.at(e.t), gain: e.gain * sfxGain, rate: e.rate, dur: e.dur / speed });
    }
    return c;
  }
  /** 4 つの場面を 2×2 に並べる */
  grid(list, from, to, speed = 1) {
    const d = (to - from) / speed;
    const c = { grid: list, from, to, speed, start: this.cursor, end: this.cursor + d };
    c.at = (s) => c.start + (s - from) / speed;
    this.clips.push(c);
    this.cursor += d;
    return c;
  }
  /** 全面のカード（テロップで中身を描く） */
  card(d, color = '#ff9a7a') {
    const c = { card: color, start: this.cursor, end: this.cursor + d };
    this.clips.push(c);
    this.cursor += d;
    return c;
  }
  telop(at, dur, cls, html, x, y, opts = {}) { this.telops.push({ id: `t${this.n++}`, in: at, out: at + dur, cls, html, x, y, ...opts }); }
  bed(name, at, until, opts = {}) { this.beds.push({ name, at, until, offset: 0, gain: 0.55, fadeIn: 0.25, fadeOut: 0.5, ...opts }); }
  hit(name, at, opts = {}) { this.sfx.push({ name, at, gain: 1, rate: 1, dur: 0, ...opts }); }
}

// ───────────── 音 ─────────────
const cache = {};
function decode(name) {
  if (cache[name]) return cache[name];
  const file = path.join(ROOT, 'audio', manifest[name].file);
  const buf = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'f32le', '-ac', '2', '-ar', String(SR), '-'], { maxBuffer: 1 << 29 });
  const f = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
  const n = f.length / 2, L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i++) { L[i] = f[i * 2]; R[i] = f[i * 2 + 1]; }
  return (cache[name] = { L, R, n });
}
/** ループする曲：頭からループの終わりまで → ループ区間をくり返す（つなぎ目は 60ms のクロスフェード、ゲームと同じ） */
function bedSample(name) {
  const d = decode(name), lp = manifest[name].loop;
  if (!lp) return (i) => (i < d.n ? [d.L[i], d.R[i]] : [0, 0]);
  const s = Math.round(lp.start * SR), e = Math.round(lp.end * SR), len = e - s, X = Math.min(Math.round(0.06 * SR), d.n - e);
  return (i) => {
    if (i < e) return [d.L[i], d.R[i]];
    const j = (i - e) % len, a = j < X ? j / X : 1;
    const k = s + j;
    return a < 1 ? [d.L[k] * a + d.L[e + j] * (1 - a), d.R[k] * a + d.R[e + j] * (1 - a)] : [d.L[k], d.R[k]];
  };
}
function mix(edit, total) {
  const N = Math.ceil(total * SR) + SR, L = new Float32Array(N), R = new Float32Array(N);
  for (const b of edit.beds) {
    const get = bedSample(b.name), i0 = Math.round(b.at * SR), i1 = Math.min(N, Math.round(b.until * SR)), off = Math.round(b.offset * SR);
    for (let i = i0; i < i1; i++) {
      const t = (i - i0) / SR, r = (i1 - i) / SR;
      const g = b.gain * Math.min(1, b.fadeIn > 0 ? t / b.fadeIn : 1) * Math.min(1, b.fadeOut > 0 ? r / b.fadeOut : 1);
      const [l, rr] = get(off + i - i0);
      L[i] += l * g; R[i] += rr * g;
    }
  }
  for (const s of edit.sfx) {
    if (!manifest[s.name]) continue;
    const d = decode(s.name), i0 = Math.round(s.at * SR), rate = s.rate || 1;
    const len = s.dur > 0 ? Math.min(d.n / rate, (s.dur + 0.03) * SR) : d.n / rate;
    for (let k = 0; k < len; k++) {
      const i = i0 + k;
      if (i < 0 || i >= N) continue;
      const p = k * rate, p0 = Math.floor(p), fr = p - p0;
      if (p0 + 1 >= d.n) break;
      let g = s.gain * (s.sfxScale ?? 0.9);
      if (s.dur > 0 && k > s.dur * SR) g *= Math.max(0, 1 - (k - s.dur * SR) / (0.03 * SR));
      L[i] += (d.L[p0] * (1 - fr) + d.L[p0 + 1] * fr) * g;
      R[i] += (d.R[p0] * (1 - fr) + d.R[p0 + 1] * fr) * g;
    }
  }
  // 最後に、やわらかく頭打ち（割れないように）
  const out = Buffer.alloc(Math.round(total * SR) * 8);
  for (let i = 0; i < out.length / 8; i++) {
    out.writeFloatLE(Math.tanh(L[i] * 0.9), i * 8);
    out.writeFloatLE(Math.tanh(R[i] * 0.9), i * 8 + 4);
  }
  const hdr = Buffer.alloc(44);
  hdr.write('RIFF', 0); hdr.writeUInt32LE(36 + out.length, 4); hdr.write('WAVE', 8); hdr.write('fmt ', 12);
  hdr.writeUInt32LE(16, 16); hdr.writeUInt16LE(3, 20); hdr.writeUInt16LE(2, 22); hdr.writeUInt32LE(SR, 24);
  hdr.writeUInt32LE(SR * 8, 28); hdr.writeUInt16LE(8, 32); hdr.writeUInt16LE(32, 34); hdr.write('data', 36); hdr.writeUInt32LE(out.length, 40);
  const file = path.join(WORK, 'mix.wav');
  fs.writeFileSync(file, Buffer.concat([hdr, out]));
  return file;
}

// ───────────── テロップ ─────────────
async function renderTelops(edit, total) {
  const dir = path.join(WORK, 'ov');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  await page.goto(`file://${path.join(__dirname, 'telops.html')}`, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate((items) => window.setItems(items), edit.telops);
  await page.evaluate(() => document.fonts.ready);
  const frames = Math.round(total * FPS);
  let prev = null, prevKey = null, made = 0;
  for (let n = 0; n < frames; n++) {
    const r = await page.evaluate((t) => window.render(t), n / FPS);
    const file = path.join(dir, `${String(n).padStart(5, '0')}.png`);
    if (prev && !r.moving && r.key === prevKey) fs.copyFileSync(prev, file);
    else { await page.screenshot({ path: file, omitBackground: true }); made++; }
    prev = file; prevKey = r.moving ? null : r.key;
  }
  await browser.close();
  console.log(`テロップ ${frames} コマ（描いたのは ${made}）`);
  return path.join(dir, '%05d.png');
}

// ───────────── 映像 ─────────────
function render(edit, total, ovPattern, wav) {
  const args = ['-y', '-v', 'error', '-stats'];
  const parts = [];
  let idx = 0;
  for (const c of edit.clips) {
    const d = c.end - c.start;
    if (c.card) { parts.push(`color=c=${c.card}:s=1920x1080:r=${FPS}:d=${d.toFixed(4)},format=yuv420p[v${parts.length}]`); continue; }
    if (c.grid) {
      const k = parts.length, ins = [];
      for (const [j, take] of c.grid.entries()) {
        args.push('-ss', c.from.toFixed(4), '-t', (c.to - c.from + 0.1).toFixed(4), '-i', path.join(SRC, `${take}.mp4`));
        ins.push(`[${idx}:v]setpts=(PTS-STARTPTS)/${c.speed},crop=1440:810:190:30,scale=960:540[g${k}_${j}]`);
        idx++;
      }
      parts.push(`${ins.join(';')};${c.grid.map((_, j) => `[g${k}_${j}]`).join('')}xstack=inputs=4:layout=0_0|w0_0|0_h0|w0_h0,fps=${FPS},trim=duration=${d.toFixed(4)},setpts=PTS-STARTPTS,format=yuv420p[v${k}]`);
      continue;
    }
    args.push('-ss', c.from.toFixed(4), '-t', (c.to - c.from + 0.1).toFixed(4), '-i', path.join(SRC, `${c.take}.mp4`));
    parts.push(`[${idx}:v]setpts=(PTS-STARTPTS)/${c.speed},fps=${FPS},trim=duration=${d.toFixed(4)},setpts=PTS-STARTPTS${c.vf ? `,${c.vf}` : ''},format=yuv420p[v${parts.length}]`);
    idx++;
  }
  args.push('-framerate', String(FPS), '-i', ovPattern);
  const ov = idx++;
  args.push('-i', wav);
  const au = idx++;
  const n = parts.length;
  const filter = `${parts.join(';')};${Array.from({ length: n }, (_, i) => `[v${i}]`).join('')}concat=n=${n}:v=1:a=0[base];` +
    `[base][${ov}:v]overlay=0:0:format=auto:shortest=1,format=yuv420p[outv];` +
    `[${au}:a]loudnorm=I=-14:TP=-1.5:LRA=11,aresample=${SR}[outa]`;
  args.push('-filter_complex', filter, '-map', '[outv]', '-map', '[outa]', '-t', total.toFixed(3),
    '-c:v', 'libx264', '-profile:v', 'high', '-preset', PREVIEW ? 'veryfast' : 'slow', '-crf', PREVIEW ? '26' : '18', '-pix_fmt', 'yuv420p', '-r', String(FPS),
    '-c:a', 'aac', '-b:a', '192k', '-ar', String(SR), '-movflags', '+faststart', OUT);
  const r = spawnSync('ffmpeg', args, { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('ffmpeg failed');
}

(async () => {
  const edit = new Edit();
  buildEdit(edit);
  const total = edit.cursor;
  console.log(`長さ ${total.toFixed(2)} 秒、場面 ${edit.clips.length}、テロップ ${edit.telops.length}、効果音 ${edit.sfx.length}`);
  fs.writeFileSync(path.join(WORK, 'edit.json'), JSON.stringify({ total, clips: edit.clips.map(({ at, ...c }) => c), telops: edit.telops, beds: edit.beds }, null, 1));
  const wav = mix(edit, total);
  const ov = await renderTelops(edit, total);
  render(edit, total, ov, wav);
  console.log('できた', OUT);
})().catch((e) => { console.error(e); process.exit(1); });
