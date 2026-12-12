/*
 * PV の絵コンテ：どの場面を、どこから・どの速さで使い、どんなテロップと音をのせるか。
 * 時刻は、録画のときの印（mark）からの秒数で書く（tools/pv/capture.cjs が記録する）。
 * 解く場面は、実際に起きたハプニング・あきらめたかどうかに合わせて組み立てる。
 */
const W = 1920, H = 1080;
const fmt = (sec) => (sec < 60 ? `${sec.toFixed(1)}秒` : `${Math.floor(sec / 60)}分${String(Math.floor(sec % 60)).padStart(2, '0')}秒`);
const EVENT = {
  search: { name: 'スマホで検索', real: 4.2 },
  cat: { name: 'ネコ乱入', real: 5.4 },
  bus: { name: 'バスを見送る', real: 6.6 },
  passerby: { name: '通りすがりに頼む', real: 6.8 },
  bite: { name: 'ガジガジ', real: 3.4 },
};

function buildEdit(e) {
  const A = 'A_intro', B = 'B_tangle', C = 'C_untangle';
  const big = (at, dur, html, x, y, o = {}) => e.telop(at, dur, 'big', html, x, y, o);
  const tag = (at, dur, html, x, y, o = {}) => e.telop(at, dur, `tag ${o.color || ''}`, html, x, y, { rot: -3, ...o });
  const event = (at, dur, name) => e.telop(at, dur, 'event', `<b>ハプニング</b>${name}`, 70, 210, { anchor: [0, 0.5], anim: 'slide' });
  const speed = (c, label) => e.telop(c.start + 0.1, c.end - c.start - 0.2, 'speed', label, W - 50, H - 50, { anchor: [1, 1], anim: 'fade', inDur: 0.15 });

  const real = e.info(B).real;               // からませた結果（記録の秒数・結び目）
  const T = real.sec;
  const giveUp = e.has(C, 'stage:あきらめた');
  const evs = e.marks(C, 'ev:').map((m) => ({ id: m.name.slice(3), t: m.t })).filter((x) => EVENT[x.id]);
  const evAt = (id) => evs.find((x) => x.id === id)?.t;
  const result = e.mark(C, 'result');

  // ① つかみ：いちばん荒れている場面（ガジガジ、なければブチギレ・イライラ）
  let hookFrom;
  if (evAt('bite') != null) hookFrom = evAt('bite') - 0.2;
  else if (e.has(C, 'stage:ブチギレ')) hookFrom = e.mark(C, 'stage:ブチギレ') + 0.3;
  else hookFrom = e.mark(C, 'stage:イライラ') + 0.3;
  let c = e.clip(C, hookFrom, hookFrom + 3.2, 1.1);
  // 最初のコマ（X のサムネイル）から出しておく
  big(c.start, c.end - c.start, `このイヤホン、<br>ほどくのに <em>${fmt(T)}</em>。`, W / 2, 905, { anim: 'none' });
  e.bed('bgm_rage', c.start, c.end + 0.3, { offset: 7.5, gain: 0.5, fadeIn: 0.05, fadeOut: 0.35 });
  // ② からませたのは…
  c = e.card(1.1, '#2b1f2e');
  big(c.start + 0.05, 1.05, 'からませたのは──', W / 2, H / 2, { anim: 'fade', inDur: 0.2 });
  e.hit('sfx_heartbeat', c.start + 0.05, { gain: 0.9 });
  // ③ タイトル
  c = e.card(1.6, '#ff9a7a');
  e.telop(c.start, 1.6, 'card', '<div class="logo">イヤホン、<br>からまる。<small>20秒前の、あなた。</small></div>', 0, 0, { anim: 'fade', inDur: 0.12, outDur: 0.12 });
  e.hit('sfx_rank', c.start, { gain: 0.8 });

  // ④ 最初の場面：「あ、着いた」→ ぽいっ → カバンの中へ → 説明（挑戦状つき）
  // （暗転のところは切る。説明が出るのは録画の終わりの 1.5 秒前）
  const introFrom = 4.2, briefT = e.dur(A) - 1.5;
  c = e.clip(A, introFrom, briefT - 0.95, 1.15);
  e.bed('bgm_listen', c.start, c.at(7.2), { offset: introFrom + 6, gain: 0.45, fadeIn: 0.3, fadeOut: 0.5 });
  e.clip(A, briefT - 0.12, e.dur(A) - 0.2, 1);

  // ⑤ からませる：3・2・1（2 倍）→ 20 秒（3 倍）→ そこまで！
  const t0 = e.mark(B, 'tangleStart');
  const IMPORTANT = ['sfx_count', 'sfx_start', 'sfx_shake', 'sfx_knot', 'sfx_timeup', 'sfx_sparkle'];
  e.clip(B, 0, t0, 2, { sfx: IMPORTANT });
  c = e.clip(B, t0, t0 + 20, 3, { sfx: IMPORTANT, sfxGain: 0.8 });
  speed(c, '▶▶ 3倍速');
  e.bed('bgm_tangle', c.start - 0.05, c.end + 0.1, { offset: 0, gain: 0.6, fadeIn: 0.03, fadeOut: 0.15 });
  const act = (n) => c.at(e.mark(B, `act:${n}`));
  tag(act('grab') + 0.1, act('ring') - act('grab') - 0.1, 'つまんで ぐるぐる', W / 2, 190);
  tag(act('ring'), act('shake') - act('ring'), 'カギの輪に くぐらせて', W / 2, 190, { rot: 2 });
  tag(act('shake'), act('stir') - act('shake'), 'カバンごと ふる！', W / 2, 190, { color: 'red' });
  tag(act('stir'), act('grab2') - act('stir'), 'こすって かきまぜ', W / 2, 190, { rot: 2 });
  tag(act('grab3'), c.end - act('grab3'), '時間いっぱい ぐちゃぐちゃ！', W / 2, 190);
  e.clip(B, t0 + 20, Math.min(e.dur(B), t0 + 21.4), 1.15);

  // ⑥ 数時間後：キャラが解く
  c = e.clip(C, 0.3, 3.6, 1.35);
  const untangle0 = c.start;
  big(c.start + 1.25, 2.5, 'ほどくのに かかった時間が<br><em>スコア</em>！', W / 2, 905, { rot: -1.5 });
  // 見せるハプニング（2 つまで）。あいだは早送り
  const pick = evAt('passerby') != null ? ['cat', 'passerby'] : evAt('bus') != null ? ['cat', 'bus'] : evs.slice(0, 2).map((x) => x.id);
  const show = pick.filter((id) => evAt(id) != null).sort((a, b) => evAt(a) - evAt(b));
  let cur = 3.6;
  const ff = (to, sfx) => {
    if (to - cur < 0.3) { cur = Math.max(cur, to); return null; }
    const k = Math.max(3, (to - cur) / 2.2);
    const f = e.clip(C, cur, to, k, { sfx });
    speed(f, '▶▶ 早送り');
    cur = to;
    return f;
  };
  let lastEv = null;
  for (const id of show) {
    ff(evAt(id) - 0.1, ['sfx_huh', 'sfx_keys', 'sfx_spin', 'sfx_angry']);
    const len = EVENT[id].real + 0.4;
    const k = id === 'passerby' ? 1.2 : 1.35;
    lastEv = e.clip(C, cur, cur + len, k);
    event(lastEv.start + 0.2, lastEv.end - lastEv.start - 0.3, EVENT[id].name);
    cur += len;
  }
  const endMark = giveUp ? e.mark(C, 'stage:あきらめた') : e.mark(C, 'stage:解けた！');
  const tail = giveUp ? 0.6 : 1.6;
  ff(endMark - tail, ['sfx_bite', 'sfx_furious', 'sfx_angry']);
  const bedSplit = lastEv ? lastEv.start : c.end;
  e.bed(T >= 150 ? 'bgm_irritated' : 'bgm_calm', untangle0, bedSplit, { offset: 0, gain: 0.45, fadeIn: 0.4, fadeOut: 0.3 });
  c = e.clip(C, cur, result, giveUp ? 1.4 : 1.15);
  e.bed(T >= 150 ? 'bgm_rage' : 'bgm_irritated', bedSplit - 0.05, c.start + (giveUp ? 0.9 : 0.6), { offset: 0, gain: 0.45, fadeIn: 0.3, fadeOut: 0.5 });
  if (giveUp) big(c.start + 1.0, Math.min(3.4, c.end - c.start - 1.2), '5分こえたら<br><em>ワイヤレス化</em>…', W / 2, 905, { rot: 1.5 });
  // 結果（挑戦状の勝ち負け）
  c = e.clip(C, result, result + 3.8, 1);
  const outro = c.start + 1.1;
  tag(c.start + 1.2, c.end - c.start - 1.2, '挑戦状で SNS対決！', 1500, 560, { color: 'red', rot: 4 });

  // ⑦ イヤホンの種類（4 分割）
  c = e.grid(['D_cloth', 'D_flat', 'D_curl', 'D_gold'], 0.4, 2.6);
  const feat0 = c.start;
  big(c.start + 0.1, c.end - c.start - 0.1, 'イヤホンは <em>6種類</em>', W / 2, H / 2);
  for (const f of [4, 30, 56, 82]) if (f / 30 >= 0.4 && f / 30 < 2.6) e.hit('sfx_shake', c.at(f / 30), { gain: 0.45, rate: 0.95 + (f % 7) * 0.02 });
  ['布巻き', 'きしめん', 'カール', 'ゴールド'].forEach((n, i) => tag(c.start + 0.2 + i * 0.1, c.end - c.start - 0.3 - i * 0.1, n, (i % 2) * 960 + 480, Math.floor(i / 2) * 540 + 470, { color: 'cream', rot: i % 2 ? 3 : -3 }));
  // ⑧ 自分で解く
  c = e.clip('E_solve', 0.2, 3.2, 1.1);
  big(c.start + 0.15, c.end - c.start - 0.15, '自分で解いて<br><em>タイムアタック</em>も', W / 2 + 260, 380, { rot: -2 });

  // ⑨ おしまい：タイトル画面をぼかして、ロゴと呼びかけ
  c = e.clip('F_title', 0.3, 4.8, 1, { vf: 'boxblur=14:2,eq=brightness=-0.06:saturation=1.1' });
  e.telop(c.start + 0.05, c.end - c.start - 0.05, 'logo', 'イヤホン、<br>からまる。', W / 2, 330, { inDur: 0.4 });
  big(c.start + 0.5, c.end - c.start - 0.5, 'あなたは <em>何分</em> からませられる？', W / 2, 660, { anim: 'slide' });
  tag(c.start + 1.0, c.end - c.start - 1.0, '#イヤホンからまる', W / 2 - 330, 880, { color: 'cream', rot: -2, anim: 'slide' });
  tag(c.start + 1.2, c.end - c.start - 1.2, 'ブラウザで すぐ遊べる', W / 2 + 330, 880, { rot: 2, anim: 'slide' });
  e.bed('bgm_tangle', outro, c.end, { offset: 4.5 - (feat0 - outro), gain: 0.5, fadeIn: 0.6, fadeOut: 1.4 });
  e.hit('sfx_ok', c.start + 1.0, { gain: 0.6 });
}

module.exports = { buildEdit };
