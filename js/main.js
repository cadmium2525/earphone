/*
 * イヤホン、からまる。── 全体の流れ
 *   タイトル → 最初の場面（イヤホンをカバンへ）→ からませる（20 秒）→ 解く場面 → 結果
 *   結果から「自分で解いてみる」：こんどはプレイヤーが指で解く（解く側）
 *   共有リンクから「この記録に挑戦」：結果で、相手の記録との勝ち負けを出す
 */
import * as THREE from '../lib/three.module.min.js';
import { Sound } from './audio.js';
import { World, HAPPENINGS } from './worldScene.js';
import { BagScene } from './bagScene.js';
import { analyzeCable, untangleSeconds, rankOf, techniques, knotName, GIVEUP, STAGES, RANKS, TECHNIQUES, KNOT_DEX } from './knot.js';
import { encodeTangle, decodeTangle, shareUrl, shareText, untangleShareText, xIntentUrl, drawCard, formatTime, resultLabel, versus, VS_WORD, HASHTAG } from './share.js';
import { EARPHONES, earphone } from './earphones.js';
import { Recorder, roundBox } from './recorder.js';

const TANGLE_SEC = 20;
const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ───────────── 準備 ─────────────
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const sound = new Sound('audio/');
const world = new World(renderer);
const bag = new BagScene(renderer);
world.sound = sound;
bag.sound = sound;
const recorder = new Recorder(canvas, sound);

let state = 'title';
let active = world;          // 描画する場面
let result = null;
let runId = 0;               // 場面を飛ばしたときに古い流れを止める
let challenge = null;        // 挑戦中の相手の記録 { seconds, rank }（共有リンクの「この記録に挑戦」）

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  world.resize(w, h);
  bag.resize(w, h);
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);
window.addEventListener('resize', resize);

// ───────────── 画面の部品 ─────────────
const show = (id, on = true) => $(id).classList.toggle('show', on);
let fadeP = Promise.resolve();
function fade(on) {
  $('fade').classList.toggle('on', on);
  fadeP = sleep(460);
  return fadeP;
}

let speechTimer = 0;
world.onSpeech = (text, sec) => {
  const el = $('speech');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(speechTimer);
  speechTimer = setTimeout(() => el.classList.remove('show'), sec * 1000 / Math.max(1, world.timeScale));
};
let captionTimer = 0;
world.onCaption = (text, sec) => {
  const el = $('caption');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(captionTimer);
  captionTimer = setTimeout(() => el.classList.remove('show'), sec * 1000);
};
function placeSpeech() {
  const el = $('speech');
  if (!el.classList.contains('show') || active !== world) return;
  const who = world.speaker || world.char;
  const p = who.headWorld(V()).add(V(0, 1.05, 0)).project(world.camera);
  const w = window.innerWidth, h = window.innerHeight;
  const half = el.offsetWidth / 2 + 8;
  const x = Math.max(half, Math.min(w - half, (p.x * 0.5 + 0.5) * w));
  const y = Math.max(el.offsetHeight + 90, (-p.y * 0.5 + 0.5) * h);
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
}

let toastTimer = 0;
function toast(text, kind = '', id = 'toast') {
  const el = $(id);
  el.textContent = text;
  el.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 1500);
}

function bigText(text, word = false) {
  const el = $('count');
  el.textContent = text;
  el.className = `count${word ? ' word' : ''}`;
  void el.offsetWidth;
  el.classList.add('show');
}

// 道具の説明（あそびかた・スタート前）
const TOOL_HELP = [
  ['grab', 'つまむ', 'ケーブルをつまんで、ぐちゃぐちゃに動かす。ほかのケーブルの上・下・上…と縫うように通る'],
  ['stir', 'こする', '何もないところをこすると、カバンの中をかきまぜる'],
  ['shake', 'ふる', 'カバンごとふる。連打すると、もみくちゃに'],
];
function fillToolHelp(el) {
  el.innerHTML = '';
  for (const [tool, name, desc] of TOOL_HELP) {
    const svg = tool === 'shake' ? $('shakeBtn').querySelector('svg') : $('icons').content.querySelector(`[data-icon="${tool}"]`);
    const d = document.createElement('div');
    d.append(svg.cloneNode(true));
    const t = document.createElement('span');
    const b = document.createElement('b');
    b.textContent = name;
    t.append(b, desc);
    d.append(t);
    el.append(d);
  }
}
fillToolHelp($('toolsHelp'));
fillToolHelp($('toolsHelp2'));

$('shakeBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); if (state === 'tangle') bag.shake(); });

// 記録
const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const BEST_KEY = 'earphone-best';
function loadBest() { return store.get(BEST_KEY, null); }
function saveBest(r) { store.set(BEST_KEY, { seconds: r.seconds, rank: r.rank.rank }); }
function bestText(b) {
  return b.seconds >= GIVEUP ? `${formatTime(b.seconds)}でギブアップ` : formatTime(b.seconds);
}
function showBest() {
  const b = loadBest();
  $('best').textContent = b ? `じぶんの最長記録：${bestText(b)}（${b.rank}）` : '';
  $('dexDot').hidden = !dexHasUnseen();
}

// ───────────── 図鑑（結び目・技・ハプニング・称号・イヤホン・自分で解く） ─────────────
const DEX_KEY = 'earphone-dex';
const dex = { knots: {}, techs: {}, events: {}, ranks: {}, solve: {}, seen: {}, ...store.get(DEX_KEY, {}) };
// 前のバージョンの自己ベストのランクも、図鑑に入れておく
{ const b = loadBest(); if (b) dex.ranks[b.rank] ??= Date.now(); }
function saveDex() { store.set(DEX_KEY, dex); }
/** 新しく見つけたら true */
function discover(cat, id) {
  if (!id || dex[cat][id]) return false;
  dex[cat][id] = Date.now();
  return true;
}
const rankIdx = (rk) => RANKS.findIndex((r) => r.rank === rk);
function bestRankIdx() { let m = -1; for (const k of Object.keys(dex.ranks)) m = Math.max(m, rankIdx(k)); return m; }
/** そのイヤホンが使えるか（解放のランクか、それより上をとったことがある） */
function unlocked(id) { const e = earphone(id); return !e.unlock || bestRankIdx() >= rankIdx(e.unlock); }
const SOLVE_DEX = [
  { id: 'solved', name: '自力でほどいた', desc: '自分の指で解いた' },
  { id: 'faster', name: 'キャラより速い', desc: 'キャラが解く予定の時間より速く解いた' },
  { id: 'keysfree', name: 'カギはずし', desc: 'カギの輪をくぐったケーブルを、自分で外した' },
];
const DEX_CATS = [
  { cat: 'knots', title: '結び目', items: KNOT_DEX },
  { cat: 'techs', title: '技', items: TECHNIQUES },
  { cat: 'events', title: 'ハプニング', items: HAPPENINGS },
  { cat: 'ranks', title: '称号', items: RANKS.map((r) => ({ id: r.rank, name: `${r.rank}「${r.title}」`, desc: r.t >= GIVEUP ? '解くのをあきらめるからまり' : `解くのに${formatTime(r.t)}以上` })) },
  { cat: 'ears', title: 'イヤホン', items: EARPHONES.map((e) => ({ id: e.id, name: e.name, desc: e.desc, hint: e.unlock ? `${e.unlock}ランクをとると使える` : '' })) },
  { cat: 'solve', title: '自分で解く', items: SOLVE_DEX },
];
const found = (cat, id) => (cat === 'ears' ? unlocked(id) : !!dex[cat][id]);
function dexHasUnseen() {
  return DEX_CATS.some(({ cat, items }) => items.some((it) => cat !== 'ears' || it.id !== 'std' ? found(cat, it.id) && !dex.seen[`${cat}:${it.id}`] : false));
}
function renderDex() {
  const body = $('dexBody');
  body.innerHTML = '';
  let have = 0, all = 0;
  for (const { cat, title, items } of DEX_CATS) {
    const h = document.createElement('h3');
    const n = items.filter((it) => found(cat, it.id)).length;
    have += n; all += items.length;
    h.textContent = `${title}（${n}/${items.length}）`;
    const grid = document.createElement('div');
    grid.className = 'dexgrid';
    for (const it of items) {
      const d = document.createElement('div');
      const ok = found(cat, it.id);
      d.className = `dexitem${ok ? '' : ' locked'}`;
      const b = document.createElement('b');
      b.textContent = ok ? it.name : '？？？';
      d.append(b, ok ? it.desc : (it.hint || 'まだ見つけていない'));
      const key = `${cat}:${it.id}`;
      if (ok && !dex.seen[key] && !(cat === 'ears' && it.id === 'std')) {
        const nw = document.createElement('span');
        nw.className = 'new';
        nw.textContent = 'NEW';
        d.append(nw);
      }
      if (ok) dex.seen[key] = 1;
      grid.append(d);
    }
    body.append(h, grid);
  }
  $('dexCount').textContent = `${have}/${all}`;
  saveDex();
  $('dexDot').hidden = true;
}
$('dexBtn').addEventListener('click', () => { sound.sfx('sfx_ok', { gain: 0.4 }); renderDex(); show('dex'); });

/** 自分の結果を図鑑に入れる。新しく見つけたものと、新しく使えるようになったイヤホンを返す */
function recordDex(r) {
  const before = EARPHONES.filter((e) => unlocked(e.id)).map((e) => e.id);
  const added = [];
  for (const k of r.techs.knotIds || []) if (discover('knots', k)) added.push(KNOT_DEX.find((x) => x.id === k)?.name);
  for (const t of r.techs.list) if (discover('techs', t.id)) added.push(t.name);
  for (const e of r.events || []) if (discover('events', e.id)) added.push(e.name);
  if (discover('ranks', r.rank.rank)) added.push(`称号 ${r.rank.rank}`);
  saveDex();
  const ears = EARPHONES.filter((e) => unlocked(e.id) && !before.includes(e.id));
  return { added: added.filter(Boolean), ears };
}
function showNewItems(el, got) {
  el.innerHTML = '';
  if (!got || (!got.added.length && !got.ears.length)) { el.hidden = true; return; }
  if (got.added.length) {
    const a = document.createElement('div');
    a.append('ずかんに追加：', ...got.added.flatMap((n, i) => { const b = document.createElement('b'); b.textContent = n; return i ? ['・', b] : [b]; }));
    el.append(a);
  }
  if (got.ears.length) {
    const a = document.createElement('div');
    const b = document.createElement('b');
    b.textContent = got.ears.map((e) => `「${e.name}」`).join('');
    a.append('新しいイヤホン', b, 'が使えるようになった！');
    el.append(a);
  }
  el.hidden = false;
  sound.sfx(got.ears.length ? 'sfx_unlock' : 'sfx_sparkle', { gain: 0.55, delay: 0.7 });
}

// ───────────── イヤホンえらび ─────────────
let earType = store.get('earphone-type', 'std');
if (!unlocked(earType)) earType = 'std';
function swatch(e) {
  const L = e.look;
  if (L.weave) return `repeating-linear-gradient(45deg, ${L.color} 0 4px, ${L.weave} 4px 7px)`;
  if (L.curl) return `repeating-radial-gradient(circle, ${L.color} 0 3px, #fff 3px 5px)`;
  if (L.metalness) return `linear-gradient(135deg, #fff6c4, ${L.color} 45%, #a87a12)`;
  if (L.flat) return `linear-gradient(180deg, ${L.color} 30%, #fff 30% 42%, ${L.color} 42%)`;
  return L.color;
}
function fillEars() {
  const box = $('ears');
  box.innerHTML = '';
  for (const e of EARPHONES) {
    const ok = unlocked(e.id);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `ear${ok ? '' : ' locked'}`;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(e.id === earType));
    const sw = document.createElement('i');
    sw.style.background = swatch(e);
    b.append(sw, ok ? e.name : '？？？');
    b.addEventListener('click', () => {
      if (!ok) { $('earDesc').textContent = `🔒 ${e.unlock}ランクをとると使える`; sound.sfx('sfx_release', { gain: 0.4 }); return; }
      if (earType !== e.id) {
        earType = e.id;
        store.set('earphone-type', earType);
        world.setEarphone(earType);
        // カバンの中のケーブルを、えらんだイヤホンに入れかえる
        if (state === 'brief') { bag.reset({ type: earType }); bag.dropIn(); }
      }
      sound.sfx('sfx_grab', { gain: 0.5 });
      fillEars();
    });
    box.append(b);
  }
  const cur = earphone(earType);
  $('earDesc').textContent = `${cur.name}：${cur.desc}`;
}

/** 勝ち負けの表示（a・b は { label, sec }） */
function fillVs(el, a, b, verdict, text = VS_WORD[verdict]) {
  el.innerHTML = '';
  const side = (x) => { const d = document.createElement('div'); d.className = 'side'; const sm = document.createElement('small'); sm.textContent = x.label; const t = document.createElement('b'); t.textContent = formatTime(x.sec); d.append(sm, t); return d; };
  const mid = document.createElement('div'); mid.className = 'mid'; mid.textContent = 'VS';
  const v = document.createElement('div'); v.className = 'verdict'; v.textContent = text;
  el.append(side(a), mid, side(b), v);
  el.className = `vs ${verdict}`;
  el.hidden = false;
}

// 音を消す
function syncMute() { $('mute').classList.toggle('off', sound.muted); $('mute').setAttribute('aria-label', sound.muted ? '音を出す' : '音を消す'); }
$('mute').addEventListener('click', () => { sound.setMuted(!sound.muted); syncMute(); });
syncMute();

// ───────────── 入力（カバンの中） ─────────────
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
const playing = () => state === 'tangle' || state === 'solve';
canvas.addEventListener('pointerdown', (e) => {
  if (!playing()) return;
  canvas.setPointerCapture?.(e.pointerId);
  bag.pointerDown(e);
});
canvas.addEventListener('pointermove', (e) => { if (playing()) bag.pointerMove(e); });
const up = (e) => { if (playing()) bag.pointerUp(e); };
canvas.addEventListener('pointerup', up);
canvas.addEventListener('pointercancel', up);
window.addEventListener('keydown', (e) => {
  if (!playing()) return;
  if (e.key === ' ') { e.preventDefault(); if (!e.repeat) bag.shake(); }
});

// 判定が変わったとき
// からまり度のゲージ。結果（時間・称号）は解く場面までのお楽しみなので、数字は出さない
let messShown = 0;
function showMess(a) {
  const v = 1 - Math.exp(-Math.max(0, untangleSeconds(a) - 5) / 110);
  const bar = $('messBar');
  bar.style.width = `${(v * 100).toFixed(1)}%`;
  if (v > messShown + 0.04) {
    bar.parentElement.classList.remove('up');
    void bar.offsetWidth;
    bar.parentElement.classList.add('up');
  }
  messShown = v;
}
bag.onAnalysis = (a, prev) => {
  if (state === 'solve') { onSolveAnalysis(a, prev); return; }
  showMess(a);
  const ke = $('stKnot');
  ke.textContent = a.knots;
  if (state !== 'tangle') return;
  if (a.knots > prev.knots || (a.knotValue > prev.knotValue + 0.3 && a.knots >= 1)) {
    const names = a.paths.map((p) => knotName(p.det)).filter(Boolean);
    toast(`結び目ができた！ ${names[0] ? `（${names[0]}）` : ''}`, 'good');
    sound.sfx('sfx_knot', { gain: 0.7 });
    ke.classList.add('up');
    setTimeout(() => ke.classList.remove('up'), 700);
  } else if (a.knots < prev.knots) {
    toast('あっ、ほどけた…', 'bad');
    sound.sfx('sfx_unknot', { gain: 0.5 });
  } else if (a.ring > prev.ring) {
    toast('カギの輪をくぐった！', 'good');
    sound.sfx('sfx_keys', { gain: 0.6 });
  }
};

// ───────────── 流れ ─────────────
function hideScreens() {
  for (const k of ['title', 'brief', 'result', 'viewer', 'howto', 'cardView', 'videoView', 'uresult', 'dex']) show(k, false);
  $('uhud').classList.remove('show');
  $('videoEl').pause?.();
}

async function startGame(skipIntro = false) {
  const id = ++runId;
  await sound.unlock();
  recorder.cancel();
  hideScreens();
  history.replaceState(null, '', location.pathname + location.search);
  if (!skipIntro) {
    state = 'intro';
    active = world;
    show('skip', true);
    await world.playIntro();
    if (id !== runId) return;
    show('skip', false);
  }
  await fade(true);
  if (id !== runId) return;
  enterBag(id);
}

$('skip').addEventListener('click', async () => {
  if (state === 'intro') {
    const id = ++runId;
    show('skip', false);
    world.reset();
    sound.stopBgm(0.3);
    $('speech').classList.remove('show'); $('caption').classList.remove('show');
    await fade(true);
    if (id === runId) enterBag(id);
  } else if (state === 'untangle') {
    world.timeScale = 4;
    show('skip', false);
  }
});

function enterBag(id) {
  state = 'brief';
  bag.reset({ type: earType });
  bag.dropIn();
  fillEars();
  const bv = $('briefVs');
  bv.hidden = !challenge;
  if (challenge) bv.textContent = `挑戦状：相手は ${formatTime(challenge.seconds)}（${challenge.rank}）。これより長くかかるからまりを作れ！`;
  bag.active = false;
  active = bag;
  $('speech').classList.remove('show');
  $('caption').classList.remove('show');
  messShown = 0; showMess(bag.analysis); $('stKnot').textContent = '0';
  $('timeNum').textContent = TANGLE_SEC.toFixed(1);
  $('timeBar').style.transform = 'scaleX(1)';
  $('hud').classList.remove('show');
  fade(false);
  setTimeout(() => { if (id === runId && state === 'brief') show('brief'); }, 500);
}

$('startBtn').addEventListener('click', () => countdown(runId));

async function countdown(id) {
  show('brief', false);
  sound.sfx('sfx_ok', { gain: 0.5 });
  state = 'countdown';
  $('hud').classList.add('show');
  const t0 = sound.now + 0.15;
  sound.sfx('sfx_count', { gain: 0.6, delay: 0.15 });
  for (const n of ['3', '2', '1']) {
    bigText(n);
    await sleep(1000);
    if (id !== runId) return;
  }
  bigText('スタート！', true);
  sound.playBgm('bgm_tangle', { gain: 0.6, fade: 0.02 });
  startTangle(id, sound.ctx ? t0 + 3 : null);
}

function startTangle(id, audioStart) {
  state = 'tangle';
  bag.active = true;
  bag.analyzeT = 0;
  const perfStart = performance.now() / 1000;
  const now = () => (sound.ctx ? sound.now - (audioStart ?? sound.now) : performance.now() / 1000 - perfStart);
  let lastTick = 99;
  tangleTick = () => {
    const left = Math.max(0, TANGLE_SEC - now());
    $('timeNum').textContent = left.toFixed(1);
    $('timeBar').style.transform = `scaleX(${left / TANGLE_SEC})`;
    $('timeNum').parentElement.classList.toggle('hurry', left <= 5);
    const sec = Math.ceil(left);
    if (left <= 5 && sec < lastTick && sec > 0) { lastTick = sec; sound.sfx('sfx_count', { gain: 0.35, dur: 0.12, rate: 1.25 }); }
    if (left <= 0) { tangleTick = null; endTangle(id); }
  };
}
let tangleTick = null;

async function endTangle(id) {
  tangleTick = null;
  state = 'settle';
  bag.active = false;
  bag.cancelInput();
  $('timeNum').parentElement.classList.remove('hurry');
  sound.stopBgm(0.15);
  sound.sfx('sfx_timeup', { gain: 0.7 });
  bigText('そこまで！', true);
  await sleep(1600);
  if (id !== runId) return;
  const a = analyzeCable(bag.cable);
  result = makeResult(a, bag.stats);
  result.code = encodeTangle(bag.cable, result);
  result.snapshot = snapshotBag();
  result.type = bag.cable.type;
  result.ring = !!bag.cable.ring;
  result.pos = Float64Array.from(bag.cable.p);
  result.challenge = challenge ? { ...challenge } : null;
  await fade(true);
  if (id !== runId) return;
  $('hud').classList.remove('show');
  playUntangle(id, bag.cable);
}

/** 記録。5 分（GIVEUP）以上なら、キャラはその時間まで粘ってからあきらめる */
function resultOf(seconds) {
  return { seconds, rank: rankOf(seconds), giveUp: seconds >= GIVEUP };
}
function makeResult(a, stats) {
  return { analysis: a, ...resultOf(untangleSeconds(a)), techs: techniques(a, stats), stats };
}

function snapshotBag() {
  bag.update(0);
  bag.render();
  const c = document.createElement('canvas');
  const src = renderer.domElement;
  const s = Math.min(1, 900 / src.width);
  c.width = Math.round(src.width * s); c.height = Math.round(src.height * s);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return c;
}

async function playUntangle(id, cable) {
  state = 'untangle';
  active = world;
  show('clock');
  show('skip', true);
  $('clockNum').textContent = '0:00';
  $('angerBar').style.width = '0%';
  $('stageName').textContent = STAGES[0].label;
  world.setEarphone(cable.type);
  fade(false);
  startRecording();
  await world.playUntangle(cable, result, (clock, st) => {
    $('clockNum').textContent = `${Math.floor(clock / 60)}:${String(Math.floor(clock % 60)).padStart(2, '0')}`;
    $('angerBar').style.width = `${Math.min(100, (clock / GIVEUP) * 100)}%`;
    if (st) $('stageName').textContent = st.label;
    $('clock').classList.toggle('over', st?.id === 'beyond');
  }, (giveUp) => { $('stageName').textContent = giveUp ? 'あきらめた' : '解けた！'; });
  if (id !== runId) return;
  result.events = world.happened.map((h) => HAPPENINGS.find((x) => x.id === h)).filter(Boolean);
  world.timeScale = 1;
  show('skip', false);
  show('clock', false);
  $('clock').classList.remove('over');
  showResult();
  finishRecording(id);
}

// ───────────── ブチギレ動画（解く場面の録画） ─────────────
let videoBlob = null, videoUrl = null, videoPlate = null;
const FONT = '"M PLUS Rounded 1c", "Hiragino Maru Gothic ProN", system-ui, sans-serif';
function startRecording() {
  videoBlob = null;
  videoPlate = null;
  const btn = $('shareVideo');
  btn.hidden = !Recorder.supported();
  btn.disabled = true;
  btn.textContent = '動画を作成中…';
  if (!recorder.start(drawOverlay)) btn.hidden = true;
}
async function finishRecording(id) {
  if (!recorder.recording) return;
  const r = result;
  videoPlate = { label: resultLabel(r), time: formatTime(r.seconds), rank: r.rank, events: r.events || [] };
  await sleep(2800);
  if (id !== runId || !recorder.recording) return;
  const blob = await recorder.stop();
  videoPlate = null;
  if (id !== runId) return;
  videoBlob = blob;
  const btn = $('shareVideo');
  btn.hidden = !blob;
  btn.disabled = false;
  btn.textContent = '動画で共有';
}
/** 動画に、時計・吹き出し・字幕（HTML の部分）を描き込む */
function drawOverlay(g, w, h, s) {
  const k = Math.max(w, h) / 960;
  g.save();
  g.textBaseline = 'middle';
  const ink = '#3a1d1d';
  if ($('clock').classList.contains('show')) {
    const bw = Math.min(w * 0.92, 520 * k), bh = 66 * k, x = (w - bw) / 2, y = 12 * k;
    roundBox(g, x, y, bw, bh, 16 * k, '#fff6e6', ink, 3 * k);
    const over = $('clock').classList.contains('over');
    g.fillStyle = over ? '#ff4d5e' : ink;
    g.textAlign = 'left';
    g.font = `800 ${36 * k}px ${FONT}`;
    g.fillText($('clockNum').textContent, x + 16 * k, y + bh / 2 + 2 * k);
    const bx = x + 128 * k, bwid = bw - 146 * k, f = (parseFloat($('angerBar').style.width) || 0) / 100;
    roundBox(g, bx, y + 14 * k, bwid, 13 * k, 7 * k, 'rgba(58,29,29,.15)');
    const gr = g.createLinearGradient(bx, 0, bx + bwid, 0);
    gr.addColorStop(0, '#7ed36b'); gr.addColorStop(0.4, '#f4b63f'); gr.addColorStop(0.8, '#ff4d5e'); gr.addColorStop(1, '#a0105a');
    if (f > 0) roundBox(g, bx, y + 14 * k, Math.max(13 * k, bwid * f), 13 * k, 7 * k, gr);
    g.fillStyle = over ? '#ff4d5e' : ink;
    g.font = `800 ${21 * k}px ${FONT}`;
    g.fillText($('stageName').textContent, bx, y + 47 * k);
  }
  const sp = $('speech');
  if (sp.classList.contains('show') && sp.textContent) {
    const cx = parseFloat(sp.style.left) * s, by = parseFloat(sp.style.top) * s;
    g.font = `800 ${24 * k}px ${FONT}`;
    const bw = g.measureText(sp.textContent).width + 32 * k, bh = 48 * k;
    const x = Math.max(4, Math.min(w - bw - 4, cx - bw / 2)), y = Math.max(4, by - bh - 12 * k);
    roundBox(g, x, y, bw, bh, 16 * k, '#fff', ink, 3 * k);
    g.beginPath();
    g.moveTo(cx - 10 * k, y + bh - 1.5 * k); g.lineTo(cx, y + bh + 12 * k); g.lineTo(cx + 10 * k, y + bh - 1.5 * k);
    g.fillStyle = '#fff'; g.fill();
    g.lineWidth = 3 * k; g.strokeStyle = ink;
    g.beginPath(); g.moveTo(cx - 10 * k, y + bh); g.lineTo(cx, y + bh + 12 * k); g.lineTo(cx + 10 * k, y + bh); g.stroke();
    g.fillStyle = ink; g.textAlign = 'center';
    g.fillText(sp.textContent, x + bw / 2, y + bh / 2 + 2 * k);
  }
  const cap = $('caption');
  if (cap.classList.contains('show') && cap.textContent) {
    g.font = `800 ${24 * k}px ${FONT}`;
    const bw = Math.min(w - 16, g.measureText(cap.textContent).width + 36 * k), bh = 46 * k;
    roundBox(g, (w - bw) / 2, h - bh - 30 * k, bw, bh, 12 * k, 'rgba(20,26,46,.8)');
    g.fillStyle = '#fff'; g.textAlign = 'center';
    g.fillText(cap.textContent, w / 2, h - bh / 2 - 30 * k + 2 * k, w - 32);
  }
  // 結果（最後の数秒）
  if (videoPlate) {
    const P = videoPlate;
    g.fillStyle = 'rgba(20,26,46,.45)'; g.fillRect(0, 0, w, h);
    const bw = Math.min(w * 0.86, 560 * k), bh = 250 * k, x = (w - bw) / 2, y = (h - bh) / 2;
    roundBox(g, x, y, bw, bh, 26 * k, '#fff6e6', ink, 4 * k);
    g.textAlign = 'center'; g.fillStyle = ink;
    g.font = `800 ${22 * k}px ${FONT}`; g.fillText(P.label, w / 2, y + 36 * k);
    g.font = `800 ${74 * k}px ${FONT}`; g.fillText(P.time, w / 2, y + 100 * k, bw - 30 * k);
    g.font = `800 ${30 * k}px ${FONT}`;
    const t = `${P.rank.rank}「${P.rank.title}」`;
    g.fillText(t, w / 2, y + 160 * k, bw - 30 * k);
    g.font = `700 ${18 * k}px ${FONT}`;
    g.fillText(P.events.length ? `ハプニング：${P.events.map((e) => e.name).join('・')}` : `#${HASHTAG}`, w / 2, y + 210 * k, bw - 30 * k);
  }
  // 小さな題字
  g.textAlign = 'left';
  g.font = `800 ${17 * k}px ${FONT}`;
  g.lineWidth = 4 * k; g.strokeStyle = 'rgba(20,26,46,.75)';
  const mark = `イヤホン、からまる。 #${HASHTAG}`;
  g.strokeText(mark, 12 * k, h - 14 * k);
  g.fillStyle = '#fff6e6';
  g.fillText(mark, 12 * k, h - 14 * k);
  g.restore();
}
$('shareVideo').addEventListener('click', () => {
  if (!videoBlob) return;
  const v = $('videoEl');
  if (videoUrl) URL.revokeObjectURL(videoUrl);
  videoUrl = URL.createObjectURL(videoBlob);
  $('videoNote').textContent = '';
  v.onerror = () => { $('videoNote').textContent = 'このページでは動画を再生できないようです（保存はできるかもしれません）。'; };
  v.src = videoUrl;
  show('videoView');
  v.play().catch(() => {});
});
$('videoSave').addEventListener('click', async () => {
  if (!videoBlob) return;
  const name = `earphone-karamaru.${recorder.ext}`;
  const file = new File([videoBlob], name, { type: videoBlob.type });
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], text: `${shareText(result)}\n${shareUrl(result.code)}` });
      return;
    }
  } catch (e) { if (e?.name === 'AbortError') return; }
  try {
    const a = document.createElement('a');
    a.href = videoUrl;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    $('videoNote').textContent = '保存できなかったときは、動画を長押し（右クリック）して保存してね。';
  } catch { $('videoNote').textContent = 'この環境では保存できません。'; }
});

function showResult() {
  state = 'result';
  const r = result;
  const best = loadBest();
  const isBest = !r.shared && (!best || r.seconds > best.seconds);
  if (isBest) saveBest(r);
  $('resLabel').textContent = resultLabel(r);
  $('resTime').textContent = formatTime(r.seconds);
  $('resRank').textContent = r.rank.rank;
  $('resTitle').textContent = r.rank.title;
  $('resBest').textContent = r.shared ? 'とどいた記録です。この時間をこえられる？' : isBest ? '★ 自己ベスト更新！' : `自己ベスト：${bestText(best)}`;
  $('again').textContent = r.shared ? 'この記録に挑戦' : 'もう一回からませる';
  $('resKnots').textContent = r.techs.knotNames.length ? r.techs.knotNames.join('・') : 'なし';
  $('resCross').textContent = r.analysis.crossings;
  $('resLR').textContent = r.analysis.lr;
  $('resBall').textContent = `${Math.round(r.analysis.compact * 100)}%`;
  const ul = $('resTechs');
  ul.innerHTML = '';
  for (const t of r.techs.list) {
    const li = document.createElement('li');
    li.textContent = t.name;
    const sm = document.createElement('small');
    sm.textContent = t.desc;
    li.append(sm);
    ul.append(li);
  }
  // 挑戦状の勝ち負け
  const vs = $('resVs');
  if (r.challenge) {
    const v = versus(r.seconds, r.challenge.seconds);
    fillVs(vs, { label: 'あなた', sec: r.seconds }, { label: `相手（${r.challenge.rank}）`, sec: r.challenge.seconds }, v);
    sound.sfx(v === 'win' ? 'sfx_win' : v === 'lose' ? 'sfx_lose' : 'sfx_ok', { gain: 0.6, delay: 0.6 });
  } else vs.hidden = true;
  const ev = $('resEvents');
  ev.hidden = !r.events?.length;
  ev.textContent = r.events?.length ? `ハプニング：${r.events.map((e) => e.name).join('・')}` : '';
  // 図鑑（自分の結果だけ）
  if (!r.shared && !r.dex) r.dex = recordDex(r);
  showNewItems($('resNew'), r.shared ? null : r.dex);
  $('selfSolve').hidden = !r.pos;
  const url = shareUrl(r.code);
  $('shareX').href = xIntentUrl(shareText(r), url);
  $('shareNote').textContent = '';
  show('result');
  sound.sfx('sfx_rank', { gain: 0.6 });
}

$('shareCopy').addEventListener('click', async () => {
  const text = `${shareText(result)}\n${shareUrl(result.code)}`;
  try { await navigator.clipboard.writeText(text); $('shareNote').textContent = 'コピーしました。SNS に貼りつけてね。'; }
  catch { $('shareNote').textContent = 'コピーできませんでした。'; }
});
let cardBlob = null;
$('shareImg').addEventListener('click', async () => {
  const btn = $('shareImg');
  if (btn.disabled) return;
  btn.disabled = true;
  btn.textContent = '作成中…';
  try {
    const card = drawCard(result.snapshot, result, world.char.faceCanvas);
    cardBlob = await new Promise((res) => card.toBlob(res, 'image/png'));
    const img = $('cardImg');
    if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src);
    img.src = URL.createObjectURL(cardBlob);
    await img.decode().catch(() => {});
    $('cardNote').textContent = '';
    if (state === 'result') show('cardView');
  } finally {
    btn.disabled = false;
    btn.textContent = '画像で共有';
  }
});
$('cardSave').addEventListener('click', async () => {
  if (!cardBlob) return;
  const file = new File([cardBlob], 'earphone-karamaru.png', { type: 'image/png' });
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], text: `${shareText(result)}\n${shareUrl(result.code)}` });
      return;
    }
  } catch (e) { if (e?.name === 'AbortError') return; }
  try {
    const a = document.createElement('a');
    a.href = $('cardImg').src;
    a.download = 'earphone-karamaru.png';
    document.body.append(a);
    a.click();
    a.remove();
    $('cardNote').textContent = '保存できなかったときは、画像を長押し（右クリック）してね。';
  } catch { $('cardNote').textContent = 'この環境では保存できません。画像を長押し（右クリック）して保存してね。'; }
});
$('again').addEventListener('click', async () => {
  sound.sfx('sfx_ok', { gain: 0.5 });
  // とどいた記録を見たあとなら、その記録への挑戦
  if (result?.shared) challenge = { seconds: result.seconds, rank: result.rank.rank };
  recorder.cancel();
  hideScreens();
  sound.stopBgm(0.4);
  const id = ++runId;
  await fade(true);
  if (id === runId) enterBag(id);
});
$('toTitle').addEventListener('click', () => { hideScreens(); goTitle(); });
$('selfSolve').addEventListener('click', () => {
  const r = result;
  if (!r?.pos) return;
  sound.sfx('sfx_ok', { gain: 0.5 });
  startSolve({ pos: r.pos, type: r.type, ring: r.ring, predicted: r.seconds, code: r.code });
});

function goTitle() {
  ++runId;
  state = 'title';
  challenge = null;
  recorder.cancel();
  solve = null;
  bag.paused = false;
  active = world;
  world.reset();
  idleWorld();
  show('title');
  showBest();
  fade(false);
}

function idleWorld() {
  const c = world.char;
  world.setEarphone(earType);   // タイトル・最初の場面のキャラも、えらんだイヤホンを着ける
  c.wornBuds.visible = true;
  c.wornCable.visible = true;
  c.setFace('listen');
  c.bob = 84 / 60;
  c.setHands([0.5, 0.25, 0.42], [-0.62, -0.1, 0.12]);
  world.setCam(V(0.6, 2.2, 7.8), V(0.3, 2.55, 0));
  world.snapCam();
  let noteT = 0;
  world.tick = (dt) => { noteT -= dt; if (noteT <= 0) { noteT = 0.9; c.emote('note', { size: 0.4, offset: [0.5 + Math.random() * 0.6, 0.5, 0.3], drift: [0.15, 0], rise: 0.5, life: 1.6 }); } };
}

// あそびかた
$('howtoBtn').addEventListener('click', () => { show('howto'); });
for (const b of document.querySelectorAll('.modal .close')) b.addEventListener('click', () => { b.closest('.modal').classList.remove('show'); $('videoEl').pause?.(); });

// ───────────── 解く側：自分の指で解く ─────────────
let solve = null;
const SOLVE_CROSS = 8;
function fmtClock(sec) {
  const m = Math.floor(sec / 60), s = sec - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}
function showSolveStats(a) {
  $('uKnot').textContent = a.knots;
  $('uCross').textContent = a.crossings;
  $('uRing').textContent = a.ring;
  $('uKnot').classList.toggle('up', a.knots > 0);
  $('uCross').classList.toggle('up', a.crossings > SOLVE_CROSS);
  $('uRing').classList.toggle('up', a.ring > 0);
}
/** src: { pos, type, ring, predicted（キャラが解く予定の時間）, code } */
async function startSolve(src) {
  const id = ++runId;
  await sound.unlock();
  recorder.cancel();
  hideScreens();
  sound.stopBgm(0.4);
  await fade(true);
  if (id !== runId) return;
  state = 'solveReady';
  world.reset();
  bag.reset({ type: src.type, ring: src.ring });
  bag.cable.setPositions(src.pos);
  bag.setMode('untangle');
  bag.paused = false;
  bag.active = false;
  active = bag;
  // 共有リンクの位置はおおまかなので、少しなじませる
  for (let i = 0; i < 20; i++) bag.cable.step(1 / 60);
  const a = analyzeCable(bag.cable);
  bag.analysis = a;
  showSolveStats(a);
  $('uRingWrap').hidden = !src.ring;
  $('uTime').textContent = '0:00.0';
  $('uhud').classList.add('show');
  $('speech').classList.remove('show');
  $('caption').classList.remove('show');
  fade(false);
  await sleep(500);
  for (const n of ['3', '2', '1']) {
    if (id !== runId) return;
    bigText(n);
    sound.sfx('sfx_count', { gain: 0.5, dur: 0.12 });
    await sleep(800);
  }
  if (id !== runId) return;
  bigText('解け！', true);
  sound.sfx('sfx_start', { gain: 0.6 });
  sound.playBgm('bgm_irritated', { gain: 0.4, fade: 0.5 });
  state = 'solve';
  bag.active = true;
  bag.analyzeT = 0;
  solve = { src, t0: performance.now() / 1000, ok: 0, id, startRing: a.ring };
}
function onSolveAnalysis(a, prev) {
  showSolveStats(a);
  if (a.knots < prev.knots) { toast('結び目がほどけた！', 'good', 'utoast'); sound.sfx('sfx_loose', { gain: 0.55 }); }
  else if (a.knots > prev.knots) { toast('あっ、結んじゃった…', 'bad', 'utoast'); sound.sfx('sfx_unknot', { gain: 0.5 }); }
  else if (a.ring < prev.ring) { toast('カギから抜けた！', 'good', 'utoast'); sound.sfx('sfx_keys', { gain: 0.55 }); }
  // 結び目なし・カギなし・交差 8 以下で、手を離して 2 回続けて（0.8 秒）なら完成
  const ok = a.knotValue < 0.01 && a.ring === 0 && a.crossings <= SOLVE_CROSS && bag.cable.grabbed < 0;
  solve.ok = ok ? solve.ok + 1 : 0;
  if (solve.ok >= 2) finishSolve(true);
}
$('uShake').addEventListener('pointerdown', (e) => { e.preventDefault(); if (state === 'solve') bag.shake(); });
$('uGiveUp').addEventListener('click', () => { if (state === 'solve') finishSolve(false); });
async function finishSolve(solved) {
  const sv = solve;
  if (!sv || state !== 'solve') return;
  state = 'solveEnd';
  bag.active = false;
  bag.cancelInput();
  const sec = performance.now() / 1000 - sv.t0;
  sound.stopBgm(0.3);
  if (solved) { sound.sfx('sfx_done', { gain: 0.8 }); bigText('ほどけた！', true); }
  else { sound.sfx('sfx_giveup', { gain: 0.7 }); bigText('あきらめた…', true); }
  await sleep(1500);
  if (sv.id !== runId) return;
  $('uhud').classList.remove('show');
  showSolveResult({ solved, seconds: Math.round(sec * 10) / 10, predicted: sv.src.predicted, knotsLeft: bag.analysis.knots, src: sv.src, freedKeys: solved && sv.startRing > 0 });
}
function showSolveResult(u) {
  state = 'solveResult';
  $('urLabel').textContent = u.solved ? '自分で解いた時間' : 'あきらめるまで';
  $('urTime').textContent = formatTime(u.seconds);
  if (u.solved) {
    const v = u.seconds < u.predicted ? 'win' : 'lose';
    fillVs($('urVs'), { label: 'あなた', sec: u.seconds }, { label: 'キャラ（予定）', sec: u.predicted }, v, v === 'win' ? 'キャラより速い！' : 'キャラに負けた…');
    sound.sfx(v === 'win' ? 'sfx_win' : 'sfx_lose', { gain: 0.6, delay: 0.4 });
  } else {
    const el = $('urVs');
    el.className = 'vs lose';
    el.hidden = false;
    el.innerHTML = '';
    const v = document.createElement('div');
    v.className = 'verdict';
    v.textContent = u.knotsLeft > 0 ? `結び目が ${u.knotsLeft} こ残った…` : 'あと少しだったのに…';
    el.append(v);
  }
  const got = { added: [], ears: [] };
  if (u.solved && discover('solve', 'solved')) got.added.push('自力でほどいた');
  if (u.solved && u.seconds < u.predicted && discover('solve', 'faster')) got.added.push('キャラより速い');
  if (u.freedKeys && discover('solve', 'keysfree')) got.added.push('カギはずし');
  saveDex();
  showNewItems($('urNew'), got);
  const text = untangleShareText(u);
  $('urShareX').href = xIntentUrl(text, u.src.code ? shareUrl(u.src.code) : baseShare());
  $('urNote').textContent = '';
  $('urCopy').onclick = async () => {
    try { await navigator.clipboard.writeText(`${text}\n${u.src.code ? shareUrl(u.src.code) : baseShare()}`); $('urNote').textContent = 'コピーしました。SNS に貼りつけてね。'; }
    catch { $('urNote').textContent = 'コピーできませんでした。'; }
  };
  $('urRetry').onclick = () => { sound.sfx('sfx_ok', { gain: 0.5 }); startSolve(u.src); };
  show('uresult');
}
const baseShare = () => shareUrl('').replace(/#t=$/, '');
$('urTitle').addEventListener('click', () => { hideScreens(); goTitle(); });
$('play').addEventListener('click', () => { sound.sfx('sfx_ok', { gain: 0.5 }); startGame(false); });

// ───────────── 共有リンクで来たとき ─────────────
function openShared(code) {
  const d = decodeTangle(code);
  if (!d || d.n !== bag.cable.n) return false;
  state = 'viewer';
  bag.reset({ type: d.type, ring: d.ring });
  bag.cable.setPositions(d.pos);
  bag.active = false;
  bag.paused = true;
  active = bag;
  const a = analyzeCable(bag.cable);
  const r = { analysis: a, ...resultOf(d.seconds), techs: techniques(a, { shakes: 0, drags: 0, stirs: 0 }), stats: {} };
  $('vTime').textContent = formatTime(r.seconds);
  $('vRank').textContent = r.rank.rank;
  $('vTitle').textContent = r.rank.title;
  $('vKnots').textContent = r.techs.knotNames.length ? r.techs.knotNames.join('・') : 'なし';
  $('vCross').textContent = a.crossings;
  show('title', false);
  show('viewer');
  $('vWatch').onclick = async () => {
    await sound.unlock();
    const id = ++runId;
    show('viewer', false);
    result = { ...r, code, shared: true, type: d.type, ring: d.ring, pos: d.pos };
    result.snapshot = snapshotBag();
    await fade(true);
    bag.paused = false;
    playUntangle(id, bag.cable);
  };
  $('vSolve').onclick = () => { bag.paused = false; startSolve({ pos: d.pos, type: d.type, ring: d.ring, predicted: d.seconds, code }); };
  $('vPlay').onclick = () => { bag.paused = false; challenge = { seconds: d.seconds, rank: r.rank.rank }; startGame(false); };
  return true;
}

// ───────────── ループ ─────────────
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (tangleTick) tangleTick();
  if (state === 'solve' && solve) $('uTime').textContent = fmtClock(performance.now() / 1000 - solve.t0);
  if (active === bag) { bag.update(dt); bag.render(); }
  else { world.update(dt); world.render(); placeSpeech(); }
  if (recorder.recording) recorder.frame();
  requestAnimationFrame(frame);
}

resize();
idleWorld();
showBest();
requestAnimationFrame(frame);

const m = location.hash.match(/^#t=([A-Za-z0-9_-]+)/);
if (m) openShared(m[1]);

sound.preload((p) => { $('load').firstElementChild.style.width = `${Math.round(p * 100)}%`; }).then(() => {
  $('load').classList.add('done');
  $('play').disabled = false;
  $('play').textContent = 'あそぶ';
});

// デバッグ・テスト用
window.__game = {
  world, bag, sound, recorder, dex, get state() { return state; }, get result() { return result; }, startGame, startSolve,
  get videoBlob() { return videoBlob; },
  endTangle: () => endTangle(runId),
  finishSolve,
  /** すべてのランクをとったことにする（イヤホンを全部使えるように） */
  unlockAll() { for (const r of RANKS) dex.ranks[r.rank] ??= Date.now(); saveDex(); },
  setChallenge(c) { challenge = c; },
  /** 解く場面だけを、指定した秒数で見る */
  async debugUntangle(sec) {
    await sound.unlock();
    const id = ++runId;
    show('title', false);
    const a = analyzeCable(bag.cable);
    result = makeResult(a, bag.stats);
    Object.assign(result, resultOf(sec));
    Object.assign(result, { code: encodeTangle(bag.cable, result), snapshot: snapshotBag(), type: bag.cable.type, ring: !!bag.cable.ring, pos: Float64Array.from(bag.cable.p), challenge });
    playUntangle(id, bag.cable);
  },
};
