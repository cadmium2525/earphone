/*
 * SNS で競うための共有。
 *  ・X に投稿する文（時間・称号・結び目）
 *  ・からまりの形ごと URL に入れたリンク（開くと同じからまりを見られる）
 *  ・結果カードの画像
 */
import { BAG } from './rope.js';

export const HASHTAG = 'イヤホンからまる';
const VERSION = 1;

export function formatTime(sec, long = true) {
  if (sec < 60) return long ? `${sec.toFixed(1)}秒` : `${sec.toFixed(1)}s`;
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return long ? `${m}分${String(s).padStart(2, '0')}秒` : `${m}:${String(s).padStart(2, '0')}`;
}

const b64u = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** からまりの形と結果を短い文字列に */
export function encodeTangle(cable, result) {
  const n = cable.n;
  const bytes = new Uint8Array(6 + n * 3);
  const t = Math.min(65535, Math.round(result.seconds * 10));
  bytes[0] = VERSION;
  bytes[1] = t >> 8; bytes[2] = t & 255;
  bytes[3] = Math.min(255, result.analysis.crossings);
  bytes[4] = Math.min(255, Math.round(result.analysis.knotValue * 20));
  bytes[5] = n;
  const q = (v, lo, hi) => Math.max(0, Math.min(255, Math.round(((v - lo) / (hi - lo)) * 255)));
  for (let i = 0; i < n; i++) {
    bytes[6 + i * 3] = q(cable.p[i * 3], -BAG.w / 2, BAG.w / 2);
    bytes[7 + i * 3] = q(cable.p[i * 3 + 1], 0, BAG.h);
    bytes[8 + i * 3] = q(cable.p[i * 3 + 2], -BAG.d / 2, BAG.d / 2);
  }
  return b64u(bytes);
}

export function decodeTangle(str) {
  try {
    const b = unb64u(str);
    if (b[0] !== VERSION) return null;
    const n = b[5];
    if (b.length < 6 + n * 3) return null;
    const dq = (v, lo, hi) => lo + (v / 255) * (hi - lo);
    const pos = new Float64Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = dq(b[6 + i * 3], -BAG.w / 2, BAG.w / 2);
      pos[i * 3 + 1] = dq(b[7 + i * 3], 0, BAG.h);
      pos[i * 3 + 2] = dq(b[8 + i * 3], -BAG.d / 2, BAG.d / 2);
    }
    return { seconds: ((b[1] << 8) | b[2]) / 10, crossings: b[3], knotValue: b[4] / 20, n, pos };
  } catch { return null; }
}

export function baseUrl() {
  // 公開先（canonical）があればそこへ。手元で動かしているときだけ今の URL を使う
  const canon = document.querySelector('link[rel="canonical"]')?.href;
  const local = /^(localhost|127\.|\[::1\]|$)/.test(location.hostname);
  if (canon && !local) return canon;
  const u = new URL(location.href);
  u.hash = '';
  u.search = '';
  return u.toString();
}

/** 結果の大きな文字：あきらめたら時間ではなく「ギブアップ」 */
export function resultTime(r) {
  return r.giveUp ? 'ギブアップ' : formatTime(r.seconds);
}

/** 結果の見出し */
export function resultLabel(r) {
  return r.giveUp ? '5分で、解くのをあきらめた' : '解くのにかかった時間';
}

export function shareUrl(code) {
  return `${baseUrl()}#t=${code}`;
}

export function shareText(result) {
  const { rank, analysis, techs } = result;
  const knots = techs.knotNames.length ? techs.knotNames.join('・') : 'なし';
  const lines = [
    result.giveUp
      ? 'イヤホンをからませすぎて、5分で解くのをあきらめさせた！ワイヤレスを買わせた😇'
      : `カバンの中でイヤホンをからませたら、解くのに【${formatTime(result.seconds)}】かかった！`,
    `称号：${rank.rank}「${rank.title}」`,
    `結び目：${knots}／交差${analysis.crossings}`,
  ];
  if (techs.list.length) lines.push(`技：${techs.list.map((t) => t.name).join('・')}`);
  lines.push(`#${HASHTAG}`);
  return lines.join('\n');
}

export function xIntentUrl(text, url) {
  const u = new URL('https://x.com/intent/post');
  u.searchParams.set('text', text);
  if (url) u.searchParams.set('url', url);
  return u.toString();
}

/** 結果カード（1200×630）。snapshot は上から見たからまりの画像（canvas） */
export function drawCard(snapshot, result, faceCanvas) {
  const c = document.createElement('canvas');
  c.width = 1200; c.height = 630;
  const g = c.getContext('2d');
  const font = '"M PLUS Rounded 1c", "Hiragino Maru Gothic ProN", system-ui, sans-serif';
  // 背景
  const gr = g.createLinearGradient(0, 0, 1200, 630);
  gr.addColorStop(0, '#ffcf6e'); gr.addColorStop(1, '#ff7f8f');
  g.fillStyle = gr; g.fillRect(0, 0, 1200, 630);
  // からまり
  g.save();
  g.beginPath(); g.roundRect(40, 40, 620, 550, 36); g.clip();
  g.fillStyle = '#141a2e'; g.fillRect(40, 40, 620, 550);
  if (snapshot) {
    const s = Math.max(620 / snapshot.width, 550 / snapshot.height);
    const w = snapshot.width * s, h = snapshot.height * s;
    g.drawImage(snapshot, 40 + (620 - w) / 2, 40 + (550 - h) / 2, w, h);
  }
  g.restore();
  // 文字
  g.fillStyle = '#3a1d1d';
  g.font = `800 34px ${font}`;
  g.fillText('イヤホン、からまる。', 700, 100);
  g.font = `700 26px ${font}`;
  g.fillText(resultLabel(result), 700, 170);
  g.font = `800 92px ${font}`;
  g.fillText(resultTime(result), 696, 262, 470);
  g.font = `800 40px ${font}`;
  g.fillStyle = '#fff';
  g.beginPath(); g.roundRect(700, 300, 92, 64, 14); g.fillStyle = '#3a1d1d'; g.fill();
  g.fillStyle = result.rank.color; g.textAlign = 'center'; g.fillText(result.rank.rank, 746, 346);
  g.textAlign = 'left'; g.fillStyle = '#3a1d1d';
  g.font = `800 36px ${font}`;
  g.fillText(result.rank.title, 808, 346);
  g.font = `700 26px ${font}`;
  const knots = result.techs.knotNames.length ? result.techs.knotNames.join('・') : 'なし';
  g.fillText(`結び目：${knots}`, 700, 420, 460);
  g.fillText(`交差：${result.analysis.crossings}　LRねじれ：${result.analysis.lr}`, 700, 462, 460);
  if (result.techs.list.length) g.fillText(`技：${result.techs.list.map((t) => t.name).join('・')}`, 700, 504, 460);
  g.font = `700 24px ${font}`;
  g.fillStyle = 'rgba(58,29,29,0.75)';
  g.fillText(`#${HASHTAG}`, 700, 580);
  if (faceCanvas) {
    g.save();
    g.beginPath(); g.arc(1095, 560, 52, 0, Math.PI * 2); g.fillStyle = '#ffdcc8'; g.fill(); g.clip();
    g.drawImage(faceCanvas, 1095 - 62, 560 - 66, 124, 124);
    g.restore();
  }
  return c;
}
