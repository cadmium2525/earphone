/*
 * イヤホン、からまる。── 全体の流れ
 *   タイトル → 最初の場面（イヤホンをカバンへ）→ からませる（20 秒）→ 解く場面 → 結果
 */
import * as THREE from '../lib/three.module.min.js';
import { Sound } from './audio.js';
import { World } from './worldScene.js';
import { BagScene } from './bagScene.js';
import { analyzeCable, untangleSeconds, rankOf, techniques, knotName, GIVEUP, STAGES } from './knot.js';
import { encodeTangle, decodeTangle, shareUrl, shareText, xIntentUrl, drawCard, formatTime, resultLabel } from './share.js';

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

let state = 'title';
let active = world;          // 描画する場面
let result = null;
let runId = 0;               // 場面を飛ばしたときに古い流れを止める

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
  const p = world.char.headWorld(V()).add(V(0, 1.05, 0)).project(world.camera);
  const w = window.innerWidth, h = window.innerHeight;
  const half = el.offsetWidth / 2 + 8;
  const x = Math.max(half, Math.min(w - half, (p.x * 0.5 + 0.5) * w));
  const y = Math.max(el.offsetHeight + 90, (-p.y * 0.5 + 0.5) * h);
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
}

let toastTimer = 0;
function toast(text, kind = '') {
  const el = $('toast');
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
const BEST_KEY = 'earphone-best';
function loadBest() { try { return JSON.parse(localStorage.getItem(BEST_KEY)) || null; } catch { return null; } }
function saveBest(r) { try { localStorage.setItem(BEST_KEY, JSON.stringify({ seconds: r.seconds, rank: r.rank.rank })); } catch {} }
function bestText(b) {
  return b.seconds >= GIVEUP ? `${formatTime(b.seconds)}でギブアップ` : formatTime(b.seconds);
}
function showBest() {
  const b = loadBest();
  $('best').textContent = b ? `じぶんの最長記録：${bestText(b)}（${b.rank}）` : '';
}

// 音を消す
function syncMute() { $('mute').classList.toggle('off', sound.muted); $('mute').setAttribute('aria-label', sound.muted ? '音を出す' : '音を消す'); }
$('mute').addEventListener('click', () => { sound.setMuted(!sound.muted); syncMute(); });
syncMute();

// ───────────── 入力（カバンの中） ─────────────
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  if (state !== 'tangle') return;
  canvas.setPointerCapture?.(e.pointerId);
  bag.pointerDown(e);
});
canvas.addEventListener('pointermove', (e) => { if (state === 'tangle') bag.pointerMove(e); });
const up = (e) => { if (state === 'tangle') bag.pointerUp(e); };
canvas.addEventListener('pointerup', up);
canvas.addEventListener('pointercancel', up);
window.addEventListener('keydown', (e) => {
  if (state !== 'tangle') return;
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
  }
};

// ───────────── 流れ ─────────────
async function startGame(skipIntro = false) {
  const id = ++runId;
  await sound.unlock();
  show('title', false); show('result', false); show('viewer', false); show('howto', false); show('cardView', false);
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
  bag.reset();
  bag.dropIn();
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
  fade(false);
  await world.playUntangle(cable, result, (clock, st) => {
    $('clockNum').textContent = `${Math.floor(clock / 60)}:${String(Math.floor(clock % 60)).padStart(2, '0')}`;
    $('angerBar').style.width = `${Math.min(100, (clock / GIVEUP) * 100)}%`;
    $('stageName').textContent = st.label;
    $('clock').classList.toggle('over', st.id === 'beyond');
  }, (giveUp) => { $('stageName').textContent = giveUp ? 'あきらめた' : '解けた！'; });
  if (id !== runId) return;
  world.timeScale = 1;
  show('skip', false);
  show('clock', false);
  $('clock').classList.remove('over');
  showResult();
}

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
  show('result', false); show('cardView', false);
  sound.stopBgm(0.4);
  const id = ++runId;
  await fade(true);
  if (id === runId) enterBag(id);
});
$('toTitle').addEventListener('click', () => { show('result', false); goTitle(); });

function goTitle() {
  ++runId;
  state = 'title';
  active = world;
  world.reset();
  idleWorld();
  show('title');
  showBest();
  fade(false);
}

function idleWorld() {
  const c = world.char;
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
for (const b of document.querySelectorAll('.modal .close')) b.addEventListener('click', () => b.closest('.modal').classList.remove('show'));
$('play').addEventListener('click', () => { sound.sfx('sfx_ok', { gain: 0.5 }); startGame(false); });

// ───────────── 共有リンクで来たとき ─────────────
function openShared(code) {
  const d = decodeTangle(code);
  if (!d || d.n !== bag.cable.n) return false;
  state = 'viewer';
  bag.reset();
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
    result = { ...r, code, shared: true };
    result.snapshot = snapshotBag();
    await fade(true);
    bag.paused = false;
    playUntangle(id, bag.cable);
  };
  $('vPlay').onclick = () => { bag.paused = false; startGame(false); };
  return true;
}

// ───────────── ループ ─────────────
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (tangleTick) tangleTick();
  if (active === bag) { bag.update(dt); bag.render(); }
  else { world.update(dt); world.render(); placeSpeech(); }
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
  world, bag, sound, get state() { return state; }, get result() { return result; }, startGame,
  endTangle: () => endTangle(runId),
  /** 解く場面だけを、指定した秒数で見る */
  async debugUntangle(sec) {
    await sound.unlock();
    const id = ++runId;
    show('title', false);
    const a = analyzeCable(bag.cable);
    result = makeResult(a, bag.stats);
    Object.assign(result, resultOf(sec));
    Object.assign(result, { code: encodeTangle(bag.cable, result), snapshot: snapshotBag() });
    playUntangle(id, bag.cable);
  },
};
