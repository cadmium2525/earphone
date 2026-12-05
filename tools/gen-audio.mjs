#!/usr/bin/env node
/*
 * BGM・効果音を「かなでる」（https://github.com/cadmium2525/mp4mp3 の daw/）で作る。
 *
 *   node tools/gen-audio.mjs <mp4mp3 のフォルダ> [--compose] [--only 名前]
 *
 *   --compose  BGM をおまかせ作曲からやり直して audio-src/bgm_*.json を作り直す
 *              （ふだんは audio-src/ の JSON をそのまま使う。JSON を手で直してから描画してもよい）
 *
 * 出力：audio/*.mp3 と audio/manifest.json（ループの位置など）
 * ループ曲は「2 周 + 1 小節」を描画し、2 周目をループ区間にする（MP3 の頭の無音のずれに強く、
 * リバーブの余韻もつながる）。
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const bool = (n) => { const i = args.indexOf(n); if (i < 0) return false; args.splice(i, 1); return true; };
const flag = (n) => { const i = args.indexOf(n); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
const doCompose = bool('--compose');
const only = flag('--only');
const tool = resolve(args[0] || '../mp4mp3');
const daw = join(tool, 'daw');
if (!existsSync(join(daw, 'tools/render.mjs'))) {
  console.error(`かなでる が見つかりません: ${daw}\n  git clone https://github.com/cadmium2525/mp4mp3 して、そのフォルダを指定してください`);
  process.exit(1);
}
const src = join(root, 'audio-src');
const out = join(root, 'audio');
mkdirSync(src, { recursive: true });
mkdirSync(out, { recursive: true });

// ───────────── BGM ─────────────
// loop: 何小節でループするか（null ならループしない）
const BGM = [
  // キャラクターがイヤホンで聴いている曲（タイトル・最初・解けたあと）
  { name: 'bgm_listen', compose: { style: 'lofi', bars: 8, loop: true, seed: 3, bpm: 84 }, loop: 8, loudness: -16 },
  // からませタイム（20 秒ちょうど）
  { name: 'bgm_tangle', compose: { style: 'comedy', seconds: 20, seed: 5, bpm: 140, energy: 0.9 }, loop: null, loudness: -15 },
  // 解いている間：ごきげん → いらいら → 限界
  { name: 'bgm_calm', compose: { style: 'acoustic', bars: 8, loop: true, seed: 2, bpm: 100 }, loop: 8, loudness: -18 },
  { name: 'bgm_irritated', compose: { style: 'tension', bars: 4, loop: true, seed: 4, bpm: 112 }, loop: 4, loudness: -17 },
  { name: 'bgm_rage', compose: { style: 'epic', bars: 4, loop: true, seed: 6, bpm: 128, energy: 1 }, loop: 4, loudness: -15 },
];

// ───────────── 効果音 ─────────────
const SFX = {
  sfx_grab: { preset: 'pop', pitch: 2 },
  sfx_release: { preset: 'tap', pitch: -4 },
  sfx_drag: { preset: 'swish', length: 0.7, tone: 0.3 },
  sfx_stir: { preset: 'swipe', pitch: -3, length: 0.8 },
  sfx_shake: {
    layers: [
      { src: 'pink', filter: { type: 'bp', freq: [[0, 2600], [0.6, 1400]], q: 0.8 }, amp: [[0, 0], [0.03, 1], [0.12, 0.35], [0.2, 0.9], [0.32, 0.3], [0.42, 0.75], [0.7, 0]], gain: -2, width: 0.9 },
      { src: 'crackle', density: 140, filter: { type: 'hp', freq: 2500 }, amp: [[0, 0], [0.05, 1], [0.6, 0]], gain: -9, width: 1 },
      { at: 0.03, src: 'sine', freq: [[0, 130], [0.12, 55]], amp: { a: 0.002, d: 0.2 }, gain: -7 },
    ],
    fx: [{ type: 'reverb', size: 0.4, decay: 0.4, mix: 0.12 }],
    normalize: -1, seed: 4,
  },
  sfx_knot: { preset: 'kiran' },
  sfx_unknot: { preset: 'doyon' },
  sfx_count: { preset: 'onebeep' },
  sfx_start: { preset: 'jan' },
  sfx_tick: { preset: 'tick' },
  sfx_timeup: { preset: 'kaan' },
  sfx_toss: { preset: 'hyuu', length: 0.6 },
  sfx_drop: { preset: 'drop' },
  sfx_pull: { preset: 'swish', length: 0.45, pitch: 4 },
  sfx_huh: { preset: 'pon', pitch: 3 },
  sfx_meh: { preset: 'doyon', pitch: -2 },
  sfx_angry: { preset: 'dodon' },
  sfx_furious: { preset: 'gaan' },
  sfx_rage: { preset: 'explosion', length: 0.8 },
  sfx_heartbeat: { preset: 'heartbeat' },
  sfx_stomp: { preset: 'footstep', pitch: -7, punch: 0.9 },
  sfx_steam: {
    layers: [
      { src: 'pink', filter: { type: 'hp', freq: [[0, 2500], [0.8, 4500]] }, amp: [[0, 0], [0.08, 1], [0.5, 0.6], [0.9, 0]], gain: -3, width: 0.7 },
      { src: 'noise', filter: { type: 'bp', freq: 7000, q: 2 }, amp: [[0, 0], [0.1, 0.6], [0.9, 0]], gain: -10 },
    ],
    normalize: -3, seed: 2,
  },
  sfx_throw: { preset: 'whooshheavy' },
  sfx_crash: { preset: 'dokaan' },
  sfx_done: { preset: 'tettere' },
  sfx_giveup: { preset: 'chiin' },
  sfx_buy: { preset: 'levelup' },
  sfx_rank: { preset: 'jajan' },
  sfx_click: { preset: 'click' },
  sfx_ok: { preset: 'kettei' },
  sfx_sparkle: { preset: 'sparkle' },
};

const manifest = {};
const run = (cmd, a) => {
  const r = spawnSync(cmd, a, { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });
  if (r.status !== 0) { console.error(r.stdout); throw new Error(`${cmd} ${a.join(' ')} に失敗`); }
  return r.stdout;
};

const { compose, bake } = await import(pathToFileURL(join(daw, 'js/engine/arranger.js')).href);
const { beatsPerBar } = await import(pathToFileURL(join(daw, 'js/engine/song.js')).href);

/** ループ曲：2 周 + 1 小節に並べ直す */
function makeLoopRender(song, loopBars) {
  const s = JSON.parse(JSON.stringify(song));
  const bpb = beatsPerBar(s);
  const D = loopBars * bpb;
  for (const tr of s.tracks) {
    const clips = [];
    for (const c of tr.clips || []) for (let k = 0; k < 3; k++) {
      if (c.at + k * D >= 2 * D + bpb) continue;
      clips.push({ ...c, at: c.at + k * D });
    }
    tr.clips = clips;
    delete tr.auto;
  }
  if (s.chords) s.chords = [0, 1, 2].flatMap((k) => s.chords.map(([b, ch]) => [b + k * D, ch]));
  s.bars = loopBars * 2 + 1;
  s.tail = 0;
  s.master = { ...(s.master || {}), fadeOut: 0 };
  return s;
}

for (const b of BGM) {
  if (only && only !== b.name) continue;
  const jsonPath = join(src, `${b.name}.json`);
  let song;
  if (doCompose || !existsSync(jsonPath)) {
    song = bake(compose(b.compose));
    song.master = { ...(song.master || {}), loudness: b.loudness };
    writeFileSync(jsonPath, JSON.stringify(song, null, 1));
    console.log(`作曲: ${jsonPath}`);
  } else song = JSON.parse(readFileSync(jsonPath, 'utf8'));
  const spb = 60 / song.bpm;
  let renderSong = song, loop = null;
  if (b.loop) {
    renderSong = makeLoopRender(song, b.loop);
    const D = b.loop * beatsPerBar(song) * spb;
    loop = { start: D, end: 2 * D };
  }
  const tmp = join(out, `${b.name}.render.json`);
  writeFileSync(tmp, JSON.stringify(renderSong));
  run('node', [join(daw, 'tools/render.mjs'), tmp, join(out, `${b.name}.wav`)]);
  run('ffmpeg', ['-v', 'error', '-y', '-i', join(out, `${b.name}.wav`), '-c:a', 'libmp3lame', '-b:a', '128k', join(out, `${b.name}.mp3`)]);
  spawnSync('rm', ['-f', tmp, join(out, `${b.name}.wav`)]);
  manifest[b.name] = { file: `${b.name}.mp3`, loop, bpm: song.bpm };
  console.log(`BGM: ${b.name}.mp3 ${loop ? `ループ ${loop.start.toFixed(3)}〜${loop.end.toFixed(3)}s` : ''}`);
}

for (const [name, def] of Object.entries(SFX)) {
  if (only && only !== name) continue;
  const jsonPath = join(src, `${name}.json`);
  writeFileSync(jsonPath, JSON.stringify(def, null, 1));
  run('node', [join(daw, 'tools/render.mjs'), jsonPath, join(out, `${name}.wav`)]);
  run('ffmpeg', ['-v', 'error', '-y', '-i', join(out, `${name}.wav`), '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '96k', join(out, `${name}.mp3`)]);
  spawnSync('rm', ['-f', join(out, `${name}.wav`)]);
  manifest[name] = { file: `${name}.mp3` };
  console.log(`SE: ${name}.mp3`);
}

const mPath = join(out, 'manifest.json');
const prev = existsSync(mPath) ? JSON.parse(readFileSync(mPath, 'utf8')) : {};
writeFileSync(mPath, JSON.stringify({ ...prev, ...manifest }, null, 1));
console.log(`書き出し: ${mPath}（${readdirSync(out).filter((f) => f.endsWith('.mp3')).length} ファイル）`);
