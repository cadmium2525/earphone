#!/usr/bin/env node
/*
 * PV の素材を録画する。ゲームを本物の操作で動かして、場面ごとに mp4 と音の記録（json）を書き出す。
 *
 *   node tools/pv/capture.cjs main  <出力フォルダ> [乱数の種] [記録の秒数] [挑戦状の相手の秒数]  … 最初の場面 → からませる → 解く → 結果
 *   node tools/pv/capture.cjs dry   -            <乱数の種>                 … 本編の下見（録画せず、からまり具合だけ）
 *   node tools/pv/capture.cjs extra <出力フォルダ>                           … イヤホンえらび・自分で解く
 *   node tools/pv/capture.cjs ears  <出力フォルダ>                           … イヤホンの種類ごとのカバンの中
 *   node tools/pv/capture.cjs title <出力フォルダ>                           … タイトル画面
 *
 * 先に `python3 -m http.server 8123` でゲームを配信しておく。
 */
const fs = require('fs');
const path = require('path');
const H = require('./harness.cjs');
const { tangle, Hand } = require('./tangle.cjs');

const [mode = 'main', OUT = 'pv-out', seedArg = '4', secArg = '', vsArg = ''] = process.argv.slice(2);
fs.mkdirSync(OUT, { recursive: true });
const file = (n) => path.join(OUT, `${n}.mp4`);
const state = (page) => page.evaluate(() => window.__game.state);

// すべてのランクをとった保存データ（イヤホンを全部えらべる）
const ALL_RANKS = JSON.stringify({ knots: {}, techs: {}, events: {}, ranks: { D: 1, C: 1, B: 1, A: 1, S: 1, SS: 1, SSS: 1 }, solve: {}, seen: {} });

/**
 * 本編。dry = true のときは録画せずに、からませた結果だけを返す（下見）。
 * 下見と本番は、ゲームの時計の進め方・操作・乱数がまったく同じなので、同じ種なら同じからまりになる。
 */
async function story(seed, { dry = false, want = 0 } = {}) {
  const take = (page, n) => (dry ? new H.NoTake(page) : new H.Take(page, file(n)));
  // PV_EAR=cloth などで、本編のイヤホンを変える（すべて使える保存データにする）
  const ear = process.env.PV_EAR;
  const storage = ear ? { 'earphone-dex': ALL_RANKS, 'earphone-type': JSON.stringify(ear) } : null;
  const { browser, page } = await H.open({ seed, scale: dry ? 1 : 1.5, storage });
  // 挑戦状つきで遊ぶ（結果に勝ち・負けが出る）
  const vs = Number(vsArg || 201.3);
  await page.evaluate(async (vs) => { const { rankOf } = await import('./js/knot.js'); window.__game.setChallenge({ seconds: vs, rank: rankOf(vs).rank }); }, vs);

  // A：最初の場面（イヤホンをカバンへ）→ 説明
  let rec = take(page, 'A_intro');
  await rec.start();
  await page.evaluate(() => { document.getElementById('play').click(); });
  await H.until(page, () => window.__game.state === 'brief' && document.getElementById('brief').classList.contains('show'), null, { rec });
  await H.frames(page, 45, rec);
  await rec.end();

  // B：3・2・1 → からませる 20 秒 → そこまで！
  rec = take(page, 'B_tangle');
  await rec.start();
  await page.evaluate(() => { document.getElementById('startBtn').click(); });
  await H.until(page, () => window.__game.state === 'tangle', null, { rec });
  // ここから乱数をそろえる（下見の tools/pv/dry.cjs と同じからまりになる）
  await page.evaluate((s) => { window.__pv.mark('tangleStart'); window.__pv.reseed(s); }, seed);
  await tangle(page, rec);
  let real = null;
  for (let k = 0; k < 400 && (await state(page)) !== 'untangle'; k++) {
    // 記録の秒数を指定したときは、結果が決まった直後に差しかえる
    const r = await page.evaluate(async (want) => {
      const r = window.__game.result;
      if (!r || r.__pv || window.__game.state !== 'settle') return null;
      const real = { sec: r.seconds, rank: r.rank.rank, knots: r.analysis.knots, cross: r.analysis.crossings, ring: r.analysis.ring, names: r.techs.knotNames };
      r.__pv = true;
      if (want) {
        const { rankOf } = await import('./js/knot.js');
        Object.assign(r, { seconds: want, rank: rankOf(want), giveUp: want >= 300 });
      }
      return real;
    }, want);
    if (r) real = r;
    await H.frame(page, rec);
  }
  await rec.end({ real });
  console.log(seed, 'tangle result', JSON.stringify(real));
  if (dry) { await browser.close(); return real; }

  // C：数時間後、キャラが解く → 結果
  rec = take(page, 'C_untangle');
  await rec.start();
  const happened = [];
  let last = '', lastStage = '';
  for (let k = 0; k < 6000 && (await state(page)) !== 'result'; k++) {
    const [h, st] = await page.evaluate(() => [window.__game.world.happened.join(','), document.getElementById('stageName').textContent]);
    if (h !== last) { last = h; await page.evaluate((id) => window.__pv.mark(`ev:${id}`), h.split(',').pop()); happened.push(h); }
    if (st !== lastStage) { lastStage = st; await page.evaluate((st) => window.__pv.mark(`stage:${st}`), st); }
    await H.frame(page, rec);
  }
  await page.evaluate(() => window.__pv.mark('result'));
  // 動画の共有ボタンは、録画が終わったあとの見た目にしておく
  await page.evaluate(() => { const b = document.getElementById('shareVideo'); b.hidden = false; b.disabled = false; b.textContent = '動画で共有'; });
  await H.frames(page, 210, rec);
  await rec.end({ happened });
  await browser.close();
  return real;
}

const main = () => story(Number(seedArg), { want: secArg ? Number(secArg) : 0 });
/** 下見：node tools/pv/capture.cjs dry - <種> */
const dry = () => story(Number(seedArg), { dry: true });

async function extra() {
  const { browser, page } = await H.open({ seed: 11, storage: { 'earphone-dex': ALL_RANKS } });
  await page.evaluate(() => { window.__game.startGame(true); });
  await H.until(page, () => window.__game.state === 'brief' && document.getElementById('brief').classList.contains('show'));
  await H.frames(page, 20);

  // D：イヤホンえらび（えらぶたびにカバンに落ちてくる）
  let rec = new H.Take(page, file('D_ears'));
  await rec.start();
  const h = new Hand(page, rec);
  await h.wait(6);
  for (const idx of [2, 3, 4, 5]) {
    const b = await page.evaluate((i) => { const r = document.querySelectorAll('#ears > *')[i].getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, idx);
    await h.moveTo(b[0], b[1], 34);
    await h.press();
    await h.release();
    await h.wait(30);
  }
  await rec.end();

  // E：自分で解く（カールのからまりを、指でつまんで持ち上げる）
  await page.evaluate(() => {
    const g = window.__game;
    g.bag.reset({ type: 'curl' });
    const c = g.bag.cable;
    for (let s = 0; s < 16; s++) { c.shake(1); for (let f = 0; f < 30; f++) c.step(1 / 60); }
    g.startSolve({ pos: Float64Array.from(c.p), type: 'curl', ring: true, predicted: 165, code: null });
  });
  await H.until(page, () => window.__game.state === 'solve');
  rec = new H.Take(page, file('E_solve'));
  await rec.start();
  const h2 = new Hand(page, rec);
  await h2.wait(8);
  const i = await h2.grab('jack');
  const p0 = await page.evaluate((i) => { const p = window.__game.bag.cable.pos(i); return p; }, i);
  // 左上へ、ゆっくり引っぱる
  for (let k = 0; k < 75; k++) {
    const s = await page.evaluate(([x, z]) => window.__game.bag.project(x, 2.2, z), [p0[0] - k * 0.11, p0[2] + Math.sin(k * 0.08) * 1.5]);
    h2.x = s[0]; h2.y = s[1];
    await h2.frame();
  }
  await h2.release();
  await h2.wait(12);
  await rec.end();
  await browser.close();
}

/** イヤホンの種類ごとに、からまったカバンの中を少しずつ（あとで 4 分割で並べる） */
async function ears() {
  const { browser, page } = await H.open({ seed: 21, storage: { 'earphone-dex': ALL_RANKS } });
  await page.evaluate(() => { window.__game.startGame(true); });
  await H.until(page, () => window.__game.state === 'brief' && document.getElementById('brief').classList.contains('show'));
  await page.evaluate(() => document.getElementById('brief').classList.remove('show'));
  for (const type of ['cloth', 'flat', 'curl', 'gold']) {
    await page.evaluate((type) => {
      const b = window.__game.bag;
      b.reset({ type });
      const c = b.cable;
      for (let s = 0; s < 10; s++) { c.shake(1); for (let f = 0; f < 30; f++) c.step(1 / 60); }
    }, type);
    await H.frames(page, 3);
    const rec = new H.Take(page, file(`D_${type}`));
    await rec.start();
    await H.frames(page, 84, rec, async (k) => {
      if (k % 26 === 4) await page.evaluate(() => { const b = window.__game.bag; b.cable.shake(1); b.camShake = 1; });
    });
    await rec.end();
  }
  await browser.close();
}

async function title() {
  const { browser, page } = await H.open({ seed: 3 });
  await H.frames(page, 20);
  const rec = new H.Take(page, file('F_title'));
  await rec.start();
  await H.frames(page, 150, rec);
  await rec.end();
  await browser.close();
}

({ main, dry, extra, ears, title })[mode]().catch((e) => { console.error(e); process.exit(1); });
