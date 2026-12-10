/*
 * 外の場面：バス停の小さなジオラマ。キャラクターがイヤホンをカバンに入れる最初の場面と、
 * カバンから取り出して解く場面。
 */
import * as THREE from '../lib/three.module.min.js';
import { Character } from './character.js';
import { CableMesh, lookOf } from './cableMesh.js';
import { stageAt, GIVEUP } from './knot.js';

// 段階ごとのイライラの強さ（限界突破は「限界」と同じ動きで、もっと近く・もっと赤く）
const LEVEL = { calm: 0, huh: 1, meh: 2, angry: 3, furious: 4, rage: 5, beyond: 5 };

/**
 * 解いている途中のハプニング。記録（解くのにかかる時間）がそこまで届いたときだけ起きる。
 * at: 時計が何秒のときか、clock: ハプニングの間に進む時計の秒数、real: 実際の長さ（だいたい）
 */
export const HAPPENINGS = [
  { id: 'search', name: 'スマホで検索', desc: '「イヤホン 絡まる 解き方」で調べた', at: 50, clock: 8, real: 4.2 },
  { id: 'cat', name: 'ネコ乱入', desc: 'ネコがじゃれてきた', at: 95, clock: 15, real: 5.4 },
  { id: 'bus', name: 'バス見送り', desc: '乗るはずのバスが行ってしまった', at: 160, clock: 25, real: 6.6 },
  { id: 'passerby', name: '通りすがりに頼む', desc: '知らない人に解いてもらおうとした（ワイヤレス派だった）', at: 215, clock: 12, real: 6.8 },
  { id: 'bite', name: 'ガジガジ', desc: '歯で噛みはじめた', at: 265, clock: 10, real: 3.4 },
  { id: 'wireless', name: 'ワイヤレス購入', desc: 'あきらめて、ワイヤレスイヤホンを買った', at: null },
];

/** 記録 T のときに起きるハプニング（あとのハプニングのぶんも時計が進むので、後ろから選ぶ） */
export function plannedHappenings(T) {
  const out = [];
  let later = 0;
  for (let k = HAPPENINGS.length - 1; k >= 0; k--) {
    const h = HAPPENINGS[k];
    if (h.at == null) continue;
    if (h.at + h.clock + later + 8 <= T) { out.unshift(h); later += h.clock; }
  }
  return out;
}

/** 結び目の種類・からまり方を見たときのひとこと（多いときは前から 3 つ） */
export function remarksFor(a, techs) {
  const names = techs.knotNames;
  const out = [];
  if (a.ring >= 1) out.push({ text: a.ring >= 3 ? 'カギまで、ぐるぐる巻き…！？' : 'カギまでからまってる！？', keys: true });
  if (names.some((n) => n.includes('8の字'))) out.push({ text: '8の字…？' });
  else if (names.includes('三つ葉結び')) out.push({ text: 'ちゃんと結ばれてる…' });
  if (a.knots >= 3) out.push({ text: '結び目、何個あるの…' });
  if (names.some((n) => n.startsWith('混沌') || n.startsWith('謎'))) out.push({ text: 'どういう結び方…？' });
  if (a.lr >= 6) out.push({ text: 'LとRがねじれてる…くるくる…', spin: true });
  if (a.crossings >= 35) out.push({ text: 'スパゲッティ…？' });
  if (a.compact >= 0.75) out.push({ text: '毛玉みたい…' });
  if (a.knots === 0 && a.crossings >= 12) out.push({ text: '見た目ほどじゃない…かも' });
  return out.slice(0, 3);
}

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const ease = (t) => (t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t));
const lerp = (a, b, t) => a + (b - a) * t;

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  t.anisotropy = 4;
  return t;
}

export function skyTexture(top, mid, bottom) {
  return canvasTex(4, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, top); gr.addColorStop(0.55, mid); gr.addColorStop(1, bottom);
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
}

/** トートバッグの布（外側） */
export function toteTexture() {
  return canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#efe6d2'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(120,100,70,${Math.random() * 0.06})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    g.fillStyle = '#2f4a8a'; g.fillRect(0, h * 0.72, w, h * 0.1);
    // イヤホンの絵
    g.strokeStyle = '#2f4a8a'; g.lineWidth = 10; g.lineCap = 'round';
    g.beginPath(); g.moveTo(200, 170); g.bezierCurveTo(200, 280, 260, 260, 256, 330); g.moveTo(312, 170); g.bezierCurveTo(312, 280, 252, 260, 256, 330); g.stroke();
    g.fillStyle = '#2f4a8a';
    g.beginPath(); g.arc(200, 160, 26, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(312, 160, 26, 0, Math.PI * 2); g.fill();
    g.fillRect(246, 330, 20, 40);
  });
}

export class World {
  constructor(renderer) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
    this.skyCalm = skyTexture('#8fc3ff', '#ffd9b8', '#ffb7a1');
    this.skyAngry = skyTexture('#5a2a55', '#ff7058', '#ffb36b');
    this.skyRage = skyTexture('#2a0b1a', '#c8243a', '#ff7a3a');
    this.scene.background = this.skyCalm;
    this.scene.fog = new THREE.Fog('#ffd2b5', 14, 40);

    const hemi = new THREE.HemisphereLight('#cfe3ff', '#f3d2b4', 1.25);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight('#fff0dc', 2.2);
    sun.position.set(4, 9, 6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 30 });
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.02;
    this.scene.add(sun);
    this.sun = sun;
    this.hemi = hemi;

    this.buildIsland();
    this.char = new Character();
    this.char.root.position.set(0.45, 0, 0.25);
    this.char.root.rotation.y = -0.08;
    this.scene.add(this.char.root);

    this.timeScale = 1;
    this.waiters = [];
    this.time = 0;
    this.speaker = null;
    this.lastSpeech = -9;
    this.earLook = lookOf('std');
    this.cam = { pos: V(0.4, 2.3, 8.2), look: V(0.2, 1.55, 0) };
    this.camTarget = { pos: this.cam.pos.clone(), look: this.cam.look.clone() };
    this.camSpeed = 3;
    this.camShake = 0;
    this.onSpeech = null;
    this.onCaption = null;
    this.sound = null;
    this.held = null;
    this.flying = null;
    this.follow = null;
    this.animators = new Set();
    this.npc = null;
    this.extra = [];
    this.happened = [];
    this.mode = 'idle';
    this.char.setFace('neutral');
  }

  buildIsland() {
    const s = this.scene;
    const paving = canvasTex(512, 512, (g, w, h) => {
      g.fillStyle = '#e9dcc6'; g.fillRect(0, 0, w, h);
      const n = 8, sz = w / n;
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const l = 84 + Math.random() * 8;
        g.fillStyle = `hsl(${30 + Math.random() * 8}, 32%, ${l}%)`;
        g.fillRect(x * sz + 3, y * sz + 3, sz - 6, sz - 6);
      }
    }, [3, 3]);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 5.6, 0.5, 64), [
      new THREE.MeshStandardMaterial({ color: '#9b7656', roughness: 0.9 }),
      new THREE.MeshStandardMaterial({ map: paving, roughness: 0.85 }),
      new THREE.MeshStandardMaterial({ color: '#7d5c44' }),
    ]);
    top.position.y = -0.25;
    top.receiveShadow = true;
    s.add(top);
    const soil = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 4.2, 1.6, 64), new THREE.MeshStandardMaterial({ color: '#8a6a50', roughness: 1 }));
    soil.position.y = -1.3;
    s.add(soil);
    // 芝生のふち
    const grass = new THREE.Mesh(new THREE.TorusGeometry(5.45, 0.22, 8, 64), new THREE.MeshStandardMaterial({ color: '#7fc46a', roughness: 0.9 }));
    grass.rotation.x = Math.PI / 2;
    grass.position.y = 0.02;
    grass.receiveShadow = true;
    s.add(grass);

    const wood = new THREE.MeshStandardMaterial({ color: '#c98a4b', roughness: 0.7 });
    const iron = new THREE.MeshStandardMaterial({ color: '#3b4252', roughness: 0.5, metalness: 0.4 });
    const add = (geo, m, x, y, z, rx = 0, ry = 0, rz = 0) => {
      const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz);
      o.castShadow = true; o.receiveShadow = true; s.add(o); return o;
    };
    // ベンチ
    const bz = -0.9;
    for (let i = 0; i < 3; i++) add(new THREE.BoxGeometry(3.0, 0.08, 0.2), wood, -0.3, 0.62, bz - 0.22 + i * 0.22);
    for (let i = 0; i < 2; i++) add(new THREE.BoxGeometry(3.0, 0.16, 0.06), wood, -0.3, 0.95 + i * 0.24, bz - 0.4, -0.12);
    for (const x of [-1.6, 1.0]) {
      add(new THREE.BoxGeometry(0.08, 0.62, 0.08), iron, x, 0.31, bz + 0.18);
      add(new THREE.BoxGeometry(0.08, 1.25, 0.08), iron, x, 0.62, bz - 0.38, -0.12);
    }
    // バス停の標識
    const sign = canvasTex(256, 256, (g) => {
      g.fillStyle = '#fff'; g.beginPath(); g.arc(128, 128, 124, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#2e7d4f'; g.lineWidth = 16; g.stroke();
      g.fillStyle = '#2e7d4f'; g.font = '800 64px "M PLUS Rounded 1c", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('バス停', 128, 110);
      g.font = '700 30px "M PLUS Rounded 1c", system-ui, sans-serif'; g.fillText('からまり町', 128, 172);
    });
    add(new THREE.CylinderGeometry(0.06, 0.06, 3.2, 12), iron, 2.6, 1.6, -0.6);
    add(new THREE.CylinderGeometry(0.64, 0.64, 0.06, 40), iron, 2.6, 3.0, -0.5, Math.PI / 2, 0, 0);
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.62, 40), new THREE.MeshStandardMaterial({ map: sign }));
    face.position.set(2.6, 3.0, -0.466);
    s.add(face);
    const table = canvasTex(128, 160, (g) => {
      g.fillStyle = '#fdfdf7'; g.fillRect(0, 0, 128, 160);
      g.fillStyle = '#2e7d4f'; g.fillRect(0, 0, 128, 26);
      g.fillStyle = '#fff'; g.font = '700 18px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText('時刻表', 64, 20);
      g.fillStyle = '#777';
      for (let i = 0; i < 7; i++) { g.fillRect(12, 38 + i * 17, 18, 8); g.fillRect(40, 38 + i * 17, 30 + ((i * 37) % 50), 8); }
    });
    add(new THREE.BoxGeometry(0.7, 0.9, 0.05), [iron, iron, iron, iron, new THREE.MeshStandardMaterial({ map: table }), iron], 2.6, 1.7, -0.56);
    // 街灯
    add(new THREE.CylinderGeometry(0.07, 0.1, 4.2, 12), iron, -3.4, 2.1, -1.6);
    add(new THREE.CylinderGeometry(0.03, 0.03, 0.8, 8), iron, -3.1, 4.15, -1.6, 0, 0, Math.PI / 2);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), new THREE.MeshStandardMaterial({ color: '#fff3c4', emissive: '#ffd36b', emissiveIntensity: 1.6 }));
    bulb.position.set(-2.75, 4.0, -1.6);
    s.add(bulb);
    const lampLight = new THREE.PointLight('#ffc874', 3, 6, 1.5);
    lampLight.position.copy(bulb.position);
    s.add(lampLight);
    // 木
    add(new THREE.CylinderGeometry(0.14, 0.2, 1.8, 10), new THREE.MeshStandardMaterial({ color: '#7b5236' }), 3.8, 0.9, -2.4);
    const leaf = new THREE.MeshStandardMaterial({ color: '#6dbb5e', roughness: 0.85 });
    for (const [x, y, z, r] of [[3.8, 2.3, -2.4, 0.9], [3.3, 2.0, -2.1, 0.6], [4.3, 2.0, -2.2, 0.62], [3.9, 2.9, -2.5, 0.6]]) add(new THREE.IcosahedronGeometry(r, 1), leaf, x, y, z);
    // 植え込み
    const bush = new THREE.MeshStandardMaterial({ color: '#86cf6c', roughness: 0.9 });
    for (const [x, z, r] of [[-4.2, 1.2, 0.5], [-3.7, 1.9, 0.38], [4.4, 1.0, 0.45], [-4.5, -0.5, 0.42]]) add(new THREE.IcosahedronGeometry(r, 1), bush, x, r * 0.7, z);
    const flower = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 });
    for (const [x, z, c] of [[-4.0, 1.5, '#ff8fb1'], [4.2, 1.4, '#ffd166'], [-3.6, 2.2, '#ffffff'], [4.6, 0.6, '#ff8fb1']]) add(new THREE.SphereGeometry(0.1, 8, 6), flower(c), x, 0.75, z);

    // 島のうしろを通る道路（バスが来る）
    const asphalt = canvasTex(256, 64, (g, w, h) => {
      g.fillStyle = '#6b6f78'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.12})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
      g.fillStyle = '#f4f1e6';
      for (let x = 8; x < w; x += 64) g.fillRect(x, h / 2 - 2, 32, 4);
      g.fillRect(0, 3, w, 3); g.fillRect(0, h - 6, w, 3);
    }, [24, 1]);
    const road = new THREE.Mesh(new THREE.BoxGeometry(80, 0.5, 2.9), [
      new THREE.MeshStandardMaterial({ color: '#4a4d55' }), new THREE.MeshStandardMaterial({ color: '#4a4d55' }),
      new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.95 }), new THREE.MeshStandardMaterial({ color: '#4a4d55' }),
      new THREE.MeshStandardMaterial({ color: '#4a4d55' }), new THREE.MeshStandardMaterial({ color: '#4a4d55' }),
    ]);
    road.position.set(0, -0.23, -5.0);
    road.receiveShadow = true;
    s.add(road);
    this.roadZ = -5.0;

    // トートバッグ
    this.bag = new THREE.Group();
    const tote = toteTexture();
    const inner = new THREE.MeshStandardMaterial({ color: '#1c2540', roughness: 1, side: THREE.BackSide });
    const outer = new THREE.MeshStandardMaterial({ map: tote, roughness: 0.95 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.95, 0.36, 1, 1, 1), [outer, outer, new THREE.MeshBasicMaterial({ visible: false }), outer, outer, outer]);
    body.castShadow = true; body.receiveShadow = true;
    body.position.y = 0.475;
    const lining = new THREE.Mesh(new THREE.BoxGeometry(0.97, 0.93, 0.33), [inner, inner, new THREE.MeshBasicMaterial({ visible: false }), inner, inner, inner]);
    lining.position.y = 0.48;
    this.bag.add(body, lining);
    const strapMat = new THREE.MeshStandardMaterial({ color: '#2f4a8a', roughness: 0.8 });
    for (const z of [0.16, -0.16]) {
      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.035, 8, 24, Math.PI), strapMat);
      strap.position.set(0, 0.95, z);
      strap.castShadow = true;
      this.bag.add(strap);
    }
    this.bag.position.set(-1.05, 0.66, -0.82);
    this.bag.rotation.y = 0.18;
    s.add(this.bag);
    this.bagWiggle = 0;
  }

  resize(w, h) {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.aspect = w / h;
    this.refit();
  }

  /** カメラの目標（縦長の画面では引く） */
  setCam(pos, look, speed = 3) {
    this.camRaw = { pos: pos.clone(), look: look.clone() };
    const a = this.aspect || 1;
    const pull = a < 0.9 ? 1 + (0.9 - a) * 1.35 : 1;
    const p = look.clone().add(pos.clone().sub(look).multiplyScalar(pull));
    this.camTarget = { pos: p, look: look.clone() };
    this.camSpeed = speed;
  }

  /** 画面の縦横が変わったら、同じ構図で引き直す */
  refit() { if (this.camRaw) this.setCam(this.camRaw.pos, this.camRaw.look, this.camSpeed); }

  snapCam() { this.cam.pos.copy(this.camTarget.pos); this.cam.look.copy(this.camTarget.look); }

  wait(sec) { return new Promise((res) => this.waiters.push({ t: this.time + sec, res })); }

  update(dt) {
    dt *= this.timeScale;
    this.time += dt;
    for (let i = this.waiters.length - 1; i >= 0; i--) if (this.time >= this.waiters[i].t) { const w = this.waiters[i]; this.waiters.splice(i, 1); w.res(); }
    const k = 1 - Math.exp(-dt * this.camSpeed);
    this.cam.pos.lerp(this.camTarget.pos, k);
    this.cam.look.lerp(this.camTarget.look, k);
    this.camera.position.copy(this.cam.pos);
    if (this.camShake > 0) this.camera.position.add(V((Math.random() - 0.5) * this.camShake, (Math.random() - 0.5) * this.camShake, 0));
    this.camera.lookAt(this.cam.look);
    this.char.update(dt);
    if (this.char.wornCable.visible) this.char.updateWornCable(this.wornFromHands);
    // バッグのゆれ
    if (this.bagWiggle > 0) {
      this.bagWiggle = Math.max(0, this.bagWiggle - dt * 2);
      this.bag.rotation.z = Math.sin(this.time * 30) * 0.08 * this.bagWiggle;
    }
    if (this.flying) this.flying(dt);
    for (const fn of [...this.animators]) fn(dt);
    if (this.follow) this.follow(dt);
    if (this.npc) this.npc.update(dt);
    if (this.held) this.updateHeld(dt);
    if (this.tick) this.tick(dt);
  }

  render() { this.renderer.render(this.scene, this.camera); }

  /** who: 話す人（ふだんは主人公。通りすがりの人も話す） */
  speech(text, sec = 2, who = this.char) { this.speaker = who; this.lastSpeech = this.time; this.onSpeech?.(text, sec); }
  caption(text, sec = 2.5) { this.onCaption?.(text, sec); }

  reset() {
    this.waiters = [];
    this.timeScale = 1;
    this.tick = null;
    this.flying = null;
    this.follow = null;
    this.animators.clear();
    this.npc = null;
    if (this.held) { this.scene.remove(this.held.group); this.held = null; }
    if (this.bundle) { this.scene.remove(this.bundle); this.bundle = null; }
    if (this.extra) { for (const o of this.extra) o.parent?.remove(o); }
    this.extra = [];
    const c = this.char;
    c.bob = 0; c.tap = 0; c.stomp = 0; c.shake = 0; c.jitter = 0; c.targetRed = 0; c.spikeAmt = 0;
    c.wornBuds.visible = false; c.wornCable.visible = false;
    c.setHands([0.62, -0.1, 0.12], [-0.62, -0.1, 0.12]);
    c.setHead(0, 0, 0); c.setSpine(0, 0, 0);
    c.setFace('neutral');
    this.scene.background = this.skyCalm;
    this.camShake = 0;
    this.wornFromHands = false;
    this.speaker = c;
    this.happened = [];
  }

  /** イヤホンの種類（解く場面のケーブル・着けているイヤホンの色） */
  setEarphone(type) {
    this.earType = type;
    this.earLook = lookOf(type);
    this.char.setEarphoneLook(this.earLook);
  }

  // ───────────────────────── 最初の場面 ─────────────────────────
  async playIntro() {
    this.reset();
    const c = this.char, snd = this.sound;
    this.setCam(V(0.4, 2.3, 8.2), V(0.1, 1.55, 0));
    this.snapCam();
    c.wornBuds.visible = true;
    c.wornCable.visible = true;
    c.setFace('listen');
    c.bob = 84 / 60;
    c.setHands([0.5, 0.25, 0.42], [-0.62, -0.1, 0.12]);
    snd?.playBgm('bgm_listen', { gain: 0.75, fade: 0.8 });
    snd?.setLeak(0, 0.05);
    this.caption('いつもの帰り道。お気に入りの曲を聴きながら…', 3.2);
    this.setCam(V(0.6, 2.4, 6.6), V(0.3, 1.7, 0), 0.6);
    let noteT = 0;
    this.tick = (dt) => { noteT -= dt; if (noteT <= 0) { noteT = 0.7; c.emote('note', { size: 0.42, offset: [0.5 + Math.random() * 0.6, 0.5, 0.3], drift: [0.15, 0], rise: 0.5, life: 1.6 }); } };
    await this.wait(3.4);
    this.tick = null;
    c.bob = 0;
    c.setFace('surprised');
    c.emote('ex', { offset: [0.75, 0.75, 0.2], size: 0.5 });
    snd?.sfx('sfx_huh', { gain: 0.6 });
    this.speech('あ、着いた', 1.4);
    snd?.setLeak(1, 0.3);
    if (snd?.bgm) snd.bgm.gain.gain.setTargetAtTime(0.35, snd.ctx.currentTime, 0.1);
    await this.wait(0.9);
    // 耳からはずす
    c.setFace('neutral');
    c.setHands([0.62, 1.45, 0.25], [-0.62, 1.45, 0.25]);
    await this.wait(0.55);
    c.wornBuds.visible = false;
    this.wornFromHands = true;
    snd?.sfx('sfx_click', { gain: 0.5 });
    snd?.stopBgm(0.25);
    c.setHands([0.25, 0.55, 0.55], [-0.25, 0.55, 0.55]);
    c.setHead(0.3, 0, 0);
    await this.wait(0.5);
    // ぐるっとまとめて
    c.wornCable.visible = false;
    this.wornFromHands = false;
    this.bundle = new THREE.Mesh(new THREE.TorusKnotGeometry(0.11, 0.022, 64, 6, 2, 3), new THREE.MeshStandardMaterial({ color: '#f7f7f4', roughness: 0.35 }));
    this.bundle.castShadow = true;
    this.scene.add(this.bundle);
    c.setHands([0.45, 0.1, 0.3], [-0.55, 0.75, -0.35]);
    c.setHead(0.1, -0.6, 0);
    c.setSpine(0, -0.35, 0);
    c.setFace('smug');
    let hold = true;
    this.flying = () => { if (hold) c.handWorld(1, this.bundle.position); };
    await this.wait(0.45);
    // ぽいっ
    c.setHands([0.45, 0.1, 0.3], [-0.75, 0.6, 0.55]);
    await this.wait(0.12);
    hold = false;
    snd?.sfx('sfx_toss', { gain: 0.8 });
    this.speech('ぽいっ', 1.0);
    const from = this.bundle.position.clone();
    const to = this.bag.localToWorld(V(0, 0.75, 0));
    let ft = 0;
    this.flying = (dt) => {
      ft += dt / 0.55;
      const t = Math.min(1, ft);
      this.bundle.position.lerpVectors(from, to, t);
      this.bundle.position.y += Math.sin(t * Math.PI) * 0.9;
      this.bundle.rotation.x += dt * 12; this.bundle.rotation.y += dt * 9;
      if (t >= 1) { this.flying = null; this.scene.remove(this.bundle); this.bundle = null; snd?.sfx('sfx_drop', { gain: 0.8 }); this.bagWiggle = 1; }
    };
    await this.wait(0.7);
    c.setSpine(0, 0, 0);
    c.setHead(0, -0.2, 0);
    c.setFace('happy');
    c.setHands([0.62, -0.1, 0.12], [-0.62, -0.1, 0.12]);
    this.caption('そして、カバンの中で──', 1.8);
    await this.wait(0.6);
    // カバンの中へ
    const bc = this.bag.localToWorld(V(0, 0.4, 0));
    this.camTarget = { pos: bc.clone().add(V(-0.75, 1.55, 0.45)), look: bc.clone() };
    this.camSpeed = 2.2;
    await this.wait(1.1);
  }

  // ───────────────────────── 解く場面 ─────────────────────────
  /** 手に持つ、からまったケーブル。positions はカバンの中の座標 */
  makeHeld(cable) {
    const n = cable.n;
    const src = cable.p;
    let cx = 0, cz = 0, cy = 0;
    for (let i = 0; i < n; i++) { cx += src[i * 3]; cy += src[i * 3 + 1]; cz += src[i * 3 + 2]; }
    cx /= n; cy /= n; cz /= n;
    let rg = 0;
    for (let i = 0; i < n; i++) rg += (src[i * 3] - cx) ** 2 + (src[i * 3 + 2] - cz) ** 2;
    rg = Math.sqrt(rg / n) || 1;
    const Rb = 6.2;
    const ball = new Float64Array(n * 3);
    for (let i = 0; i < n; i++) {
      const x = src[i * 3] - cx, z = src[i * 3 + 2] - cz, y = src[i * 3 + 1] - cy;
      const r = Math.hypot(x, z);
      const r2 = Rb * Math.tanh(r / (rg * 1.15));
      const f = r > 1e-6 ? r2 / r : 0;
      const bx = x * f, bz = z * f;
      // カバンを真上から見た形を、こちら向きに（上にあったものは手前に）
      const bulge = 2.2 * Math.cos(Math.min(1, Math.hypot(bx, bz) / Rb) * Math.PI / 2);
      ball[i * 3] = bx;
      ball[i * 3 + 1] = -bz;
      ball[i * 3 + 2] = y * 1.2 + bulge;
    }
    // ほどけた形：左手にジャック、右手にイヤホン
    const neat = new Float64Array(n * 3);
    const A = V(13, 6.5, -2), S = V(-1.5, -9.5, 1), B = V(-13, 6.5, -2);
    const put = (ids, pts) => ids.forEach((id, k) => { neat[id * 3] = pts[k].x; neat[id * 3 + 1] = pts[k].y; neat[id * 3 + 2] = pts[k].z; });
    put(cable.mainIdx, sagPath(A, S, cable.mainIdx.length - 1, V(0, -1, 0)));
    put(cable.lIdx, sagPath(S, B.clone().add(V(0, 0.6, 0.9)), cable.lIdx.length - 1, V(0, -1, 0.15)));
    put(cable.rIdx, sagPath(S, B.clone().add(V(0, -0.4, -0.9)), cable.rIdx.length - 1, V(0, -1, -0.15)));
    const proxy = {
      n, p: Float64Array.from(ball), mainIdx: cable.mainIdx, lIdx: cable.lIdx, rIdx: cable.rIdx,
      budL: cable.budL, budR: cable.budR, jack: cable.jack, split: cable.split,
    };
    const mesh = new CableMesh(proxy, { radius: 0.17, type: this.earType || 'std' });
    mesh.update();
    const group = new THREE.Group();
    const inner = new THREE.Group();
    inner.add(mesh.group);
    group.add(inner);
    group.scale.setScalar(0.055);
    this.scene.add(group);
    this.held = { group, inner, mesh, proxy, ball, neat, p: 0, wobble: 0, attached: true, local: V(0, 0.5, 0.66), cur: V(0, 0.5, 0.66), spin: 0, spinA: 0, keys: null };
    this.updateHeld(0);
  }

  /** からまったケーブルにぶら下がるキーリング（輪をくぐっていたとき） */
  hangKeys() {
    const h = this.held;
    if (!h || h.keys) return;
    const silver = new THREE.MeshStandardMaterial({ color: '#cfd5dd', roughness: 0.28, metalness: 0.55 });
    const brass = new THREE.MeshStandardMaterial({ color: '#e0b24f', roughness: 0.32, metalness: 0.5 });
    const pivot = new THREE.Group();
    pivot.position.set(1.5, -4.6, 2.4);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.9, 0.16, 8, 32), silver);
    ring.position.y = -1.9;
    pivot.add(ring);
    [[brass, -0.5], [silver, 0.6]].forEach(([m, a]) => {
      const k = new THREE.Group();
      const bow = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.22, 20), m);
      bow.rotation.x = Math.PI / 2;
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.5, 2.4, 0.18), m);
      blade.position.y = -1.9;
      k.add(bow, blade);
      k.position.set(Math.sin(a) * 1.9, -3.8 - 0.5, 0);
      k.rotation.z = a * 0.6;
      pivot.add(k);
    });
    pivot.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    h.inner.add(pivot);
    h.keys = pivot;
  }

  makePhone() {
    const phone = new THREE.Group();
    const pb = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.38, 0.03), new THREE.MeshStandardMaterial({ color: '#30343c', roughness: 0.4 }));
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.33), new THREE.MeshStandardMaterial({ color: '#bfe3ff', emissive: '#6fb8ff', emissiveIntensity: 0.8 }));
    scr.position.z = 0.016;
    phone.add(pb, scr);
    this.scene.add(phone);
    this.extra.push(phone);
    return phone;
  }

  /** ネコ（+x 向き） */
  makeCat() {
    const fur = new THREE.MeshStandardMaterial({ color: '#f0a55a', roughness: 0.85 });
    const white = new THREE.MeshStandardMaterial({ color: '#fff7ee', roughness: 0.85 });
    const dark = new THREE.MeshStandardMaterial({ color: '#2a2020', roughness: 0.5 });
    const cat = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.36, 6, 14), fur);
    body.rotation.z = Math.PI / 2;
    body.position.y = 0.33;
    cat.add(body);
    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), white);
    belly.scale.set(1.5, 0.8, 1);
    belly.position.set(0.05, 0.24, 0);
    cat.add(belly);
    const head = new THREE.Group();
    head.position.set(0.36, 0.55, 0);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 14), fur);
    skull.scale.set(1, 0.92, 1.05);
    head.add(skull);
    for (const z of [-0.1, 0.1]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.14, 8), fur);
      ear.position.set(0, 0.19, z);
      ear.rotation.x = z > 0 ? 0.25 : -0.25;
      head.add(ear);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), dark);
      eye.position.set(0.17, 0.04, z * 0.75);
      head.add(eye);
    }
    const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), white);
    muzzle.position.set(0.17, -0.05, 0);
    head.add(muzzle);
    cat.add(head);
    const legs = [];
    for (const [x, z] of [[0.2, 0.1], [0.2, -0.1], [-0.2, 0.1], [-0.2, -0.1]]) {
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.16, 4, 8), x > 0 ? white : fur);
      leg.position.set(x, 0.12, z);
      cat.add(leg);
      legs.push(leg);
    }
    const tailCurve = new THREE.CatmullRomCurve3([V(-0.35, 0.35, 0), V(-0.55, 0.45, 0), V(-0.6, 0.75, 0.05), V(-0.5, 0.9, 0.1)]);
    const tail = new THREE.Mesh(new THREE.TubeGeometry(tailCurve, 16, 0.045, 6), fur);
    cat.add(tail);
    cat.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    cat.userData = { head, legs, tail, body };
    this.scene.add(cat);
    this.extra.push(cat);
    return cat;
  }

  /** 路線バス（+x 向き） */
  makeBus() {
    const bus = new THREE.Group();
    const side = canvasTex(256, 96, (g, w, h) => {
      g.fillStyle = '#f7f3ea'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#2e7d4f'; g.fillRect(0, h * 0.68, w, h * 0.14);
      g.fillStyle = '#9fd0ff';
      for (let x = 12; x < w - 40; x += 38) g.fillRect(x, 10, 30, 30);
      g.fillStyle = '#5a6270'; g.fillRect(w - 34, 10, 24, h * 0.62);
      g.fillStyle = '#2e7d4f'; g.font = '700 14px system-ui, sans-serif'; g.fillText('からまり町', 14, h * 0.62);
    });
    const body = new THREE.Mesh(new THREE.BoxGeometry(5.4, 2.0, 1.9), [
      new THREE.MeshStandardMaterial({ color: '#f7f3ea' }), new THREE.MeshStandardMaterial({ color: '#f7f3ea' }),
      new THREE.MeshStandardMaterial({ color: '#e9e4d8' }), new THREE.MeshStandardMaterial({ color: '#7d8796' }),
      new THREE.MeshStandardMaterial({ map: side }), new THREE.MeshStandardMaterial({ map: side }),
    ]);
    body.position.y = 1.45;
    bus.add(body);
    const front = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.9), new THREE.MeshStandardMaterial({ color: '#9fd0ff', roughness: 0.2 }));
    front.position.set(2.71, 1.75, 0);
    front.rotation.y = Math.PI / 2;
    bus.add(front);
    const tire = new THREE.MeshStandardMaterial({ color: '#2a2b30', roughness: 0.8 });
    for (const x of [-1.7, 1.7]) for (const z of [-0.9, 0.9]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.3, 16), tire);
      w.rotation.x = Math.PI / 2;
      w.position.set(x, 0.42, z);
      bus.add(w);
    }
    bus.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
    bus.position.set(-26, 0, this.roadZ);
    this.scene.add(bus);
    this.extra.push(bus);
    return bus;
  }

  /** obj を from から to へ dur 秒で動かす（ease: 'in' | 'out' | 'inout'）。onStep(t) も呼ぶ */
  moveTo(obj, to, dur, ease0 = 'inout', onStep) {
    const from = obj.position.clone();
    let t = 0;
    return new Promise((res) => {
      const fn = (dt) => {
        t += dt / dur;
        const u = Math.min(1, t);
        const e = ease0 === 'in' ? u * u : ease0 === 'out' ? 1 - (1 - u) * (1 - u) : ease(u);
        obj.position.lerpVectors(from, to, e);
        onStep?.(u, dt);
        if (u >= 1) { this.animators.delete(fn); res(); }
      };
      this.animators.add(fn);
    });
  }

  // ───────────────────────── ハプニング ─────────────────────────
  async happening(id) {
    const c = this.char, snd = this.sound;
    const h = this.held;
    if (id === 'search') {
      const phone = this.makePhone();
      c.setHands([0.4, 0.4, 0.6], [-0.14, 0.95, 0.62]);
      c.setHead(0.38, -0.12, 0);
      c.setFace('meh');
      this.follow = () => { phone.position.copy(c.handWorld(1)).add(V(0, 0.12, 0.05)); phone.lookAt(this.camera.position); phone.rotateX(-0.5); };
      snd?.sfx('sfx_click', { gain: 0.5 });
      snd?.sfx('sfx_click', { gain: 0.5, delay: 0.18 });
      this.speech('「イヤホン 絡まる 解き方」…', 1.7);
      await this.wait(1.8);
      c.setFace('tired');
      this.speech('…「落ち着いて、端からゆっくり」', 1.6);
      await this.wait(1.7);
      this.follow = null;
      this.scene.remove(phone);
      c.setFace('meh');
      this.speech('それができたら…', 0.9);
      await this.wait(0.7);
    } else if (id === 'cat') {
      const cat = this.makeCat();
      const U = cat.userData;
      cat.position.set(5.2, 0, 1.7);
      cat.rotation.y = Math.PI;   // -x 向き
      const walk = (u, dt) => { const a = this.time * 14; U.legs.forEach((l, k) => { l.rotation.z = Math.sin(a + k * Math.PI / 2) * 0.5; }); cat.position.y = Math.abs(Math.sin(a)) * 0.04; U.tail.rotation.x = Math.sin(this.time * 4) * 0.2; };
      // 足もとまで見えるように引く
      this.setCam(V(1.0, 1.75, 6.6), V(0.75, 1.15, 0.4), 1.8);
      snd?.sfx('sfx_meow', { gain: 0.55 });
      await this.moveTo(cat, V(1.6, 0, 1.25), 1.1, 'out', walk);
      U.legs.forEach((l) => { l.rotation.z = 0; });
      c.setHead(0.42, 0.45, 0);
      c.setFace('surprised');
      c.emote('ex', { offset: [0.75, 0.75, 0.2], size: 0.45 });
      this.speech('ネコ…？', 0.9);
      await this.wait(0.8);
      // ぴょん、ぴょん（ケーブルにじゃれる）
      for (let k = 0; k < 2; k++) {
        snd?.sfx('sfx_meow', { gain: 0.45, rate: 1.25 });
        snd?.sfx('sfx_pull', { gain: 0.5, delay: 0.2 });
        if (h) h.wobble = 2.2;
        await this.moveTo(cat, V(1.25, 0.95, 1.05), 0.25, 'out', () => { U.head.rotation.z = 0.4; });
        await this.moveTo(cat, V(1.6, 0, 1.25), 0.3, 'in');
      }
      c.setFace('angry');
      this.speech('ちょっ、やめて！', 1.0);
      await this.wait(0.5);
      cat.rotation.y = 0;
      await this.moveTo(cat, V(6.5, 0, 1.9), 0.8, 'in', walk);
      this.scene.remove(cat);
      c.setHead(0.38, 0, 0);
      c.setFace('tired');
      this.speech('…ふえた気がする', 1.4);
      await this.wait(1.1);
    } else if (id === 'bus') {
      const bus = this.makeBus();
      const back = this.camTarget;
      this.setCam(V(0.6, 2.7, 7.4), V(0.4, 1.7, -1.6), 1.6);
      snd?.sfx('sfx_bus', { gain: 0.75 });
      await this.moveTo(bus, V(0.8, 0, this.roadZ), 1.7, 'out');
      c.setHead(0.15, -0.75, 0);
      c.setFace('surprised');
      c.emote('ex', { offset: [-0.6, 0.8, 0], size: 0.5 });
      this.speech('あ、バス…', 1.0);
      await this.wait(1.0);
      c.setHead(0.3, -0.4, 0);
      this.speech('ま、まって…これ解いてから…', 1.3);
      await this.wait(1.1);
      snd?.sfx('sfx_busgo', { gain: 0.7 });
      await this.moveTo(bus, V(28, 0, this.roadZ), 1.9, 'in');
      this.scene.remove(bus);
      c.setFace('blank');
      c.setHead(0.38, 0, 0);
      c.emote('sweat', { offset: [-0.7, 0.3, 0.3], size: 0.35, rise: -0.3 });
      this.speech('……行っちゃった', 1.4);
      this.camTarget = back;
      await this.wait(1.2);
    } else if (id === 'passerby') {
      const npc = new Character({ hoodie: '#7fb7ff', hoodieDark: '#5a92dd', pants: '#3b3b46', hair: '#1b1a1f', sole: '#4c7bd9' });
      npc.setFace('neutral');
      npc.root.position.set(-6.5, 0, 1.1);
      npc.root.rotation.y = Math.PI / 2;
      this.scene.add(npc.root);
      this.extra.push(npc.root);
      this.npc = npc;
      npc.stomp = 0.7;
      this.setCam(V(-0.45, 2.25, 7.0), V(-0.55, 1.55, 0.2), 1.6);
      await this.moveTo(npc.root, V(-1.75, 0, 1.15), 1.4, 'out');
      npc.stomp = 0;
      npc.root.rotation.y = 0.75;
      c.setHead(0.3, -0.55, 0);
      c.setFace('tired');
      this.speech('あの…これ、解けます？', 1.4);
      await this.wait(1.4);
      npc.setFace('surprised');
      npc.emote('q', { size: 0.45 });
      this.speech('えっ…', 0.8, npc);
      await this.wait(0.8);
      npc.setFace('meh');
      npc.setHead(0, 0.35, 0);
      this.speech('……ムリっす。ワイヤレスなんで', 1.5, npc);
      await this.wait(1.4);
      npc.root.rotation.y = -Math.PI / 2;
      npc.setHead(0, 0, 0);
      npc.stomp = 0.7;
      c.setHead(0.38, 0, 0);
      this.speech('ですよね…', 1.0);
      await this.moveTo(npc.root, V(-7.5, 0, 1.3), 1.1, 'in');
      this.scene.remove(npc.root);
      this.npc = null;
    } else if (id === 'bite') {
      c.setFace('furious');
      if (h) { h.local = V(0, 1.12, 0.62); h.wobble = 1.4; }
      c.setHands([0.24, 1.05, 0.6], [-0.24, 1.05, 0.6]);
      this.speech('ガジガジガジ…', 1.5);
      for (let k = 0; k < 6; k++) snd?.sfx('sfx_bite', { gain: 0.6, rate: 0.9 + Math.random() * 0.25, delay: k * 0.22 });
      await this.wait(1.6);
      if (h) h.local = V(0, 0.5, 0.66);
      c.setFace('tired');
      this.speech('……しょっぱい', 1.2);
      await this.wait(1.1);
    }
  }

  updateHeld(dt) {
    const h = this.held;
    if (h.attached) {
      h.cur.lerp(h.local, 1 - Math.exp(-dt * 8));
      const w = this.char.spineToWorld(h.cur);
      h.group.position.copy(w);
      this.char.spine.updateWorldMatrix(true, false);
      h.group.quaternion.setFromRotationMatrix(this.char.spine.matrixWorld);
    }
    const e = ease(h.p);
    const P = h.proxy.p;
    for (let i = 0; i < P.length; i++) P[i] = lerp(h.ball[i], h.neat[i], e);
    if (h.spin > 0) { h.spin -= dt; h.spinA += dt * 13; }
    h.inner.rotation.set(Math.sin(this.time * 2.1) * h.wobble * 0.35, Math.sin(this.time * 1.4) * h.wobble * 0.6 + h.spinA, Math.sin(this.time * 3.1) * h.wobble * 0.25);
    if (h.keys) h.keys.rotation.set(Math.sin(this.time * 5.3) * 0.25 * (0.4 + h.wobble), 0, Math.sin(this.time * 4.1 + 1) * 0.35 * (0.4 + h.wobble));
    h.mesh.update();
  }

  /**
   * 解く場面を再生する。res.seconds（解くのにかかる時間）がスコア。
   * onClock(秒, 段階) で時計を表示する。
   */
  async playUntangle(cable, res, onClock, onEnd) {
    this.reset();
    const c = this.char, snd = this.sound;
    const T = res.seconds;
    const giveUp = T >= GIVEUP;
    this.setCam(V(0.5, 2.25, 6.2), V(0.25, 1.55, 0));
    this.snapCam();
    c.setFace('calm');
    this.caption('── 数時間後 ──', 1.6);
    await this.wait(1.4);
    // カバンから取り出す
    c.setSpine(0.15, -0.5, 0);
    c.setHands([0.6, 0.0, 0.2], [-0.9, -0.05, -0.7]);
    c.setHead(0.35, -0.6, 0);
    this.speech('さーて、音楽聴こっと♪', 1.8);
    await this.wait(0.7);
    snd?.sfx('sfx_pull', { gain: 0.7 });
    this.bagWiggle = 1;
    this.makeHeld(cable);
    this.held.attached = false;
    const hand = c.handWorld(1);
    this.held.group.position.copy(hand);
    this.held.group.scale.setScalar(0.03);
    await this.wait(0.05);
    c.setSpine(0, 0, 0);
    c.setHead(0.32, 0, 0);
    c.setHands([0.33, 0.48, 0.62], [-0.33, 0.48, 0.62]);
    // 胸の前へ
    let tt = 0;
    const startPos = this.held.group.position.clone();
    this.flying = (dt) => {
      tt += dt / 0.45;
      const t = ease(Math.min(1, tt));
      const target = c.spineToWorld(this.held.local);
      this.held.group.position.lerpVectors(startPos, target, t);
      this.held.group.scale.setScalar(lerp(0.03, 0.055, t));
      if (tt >= 1) { this.flying = null; this.held.attached = true; }
    };
    this.setCam(V(0.5, 2.45, 5.6), V(0.4, 2.3, 0), 1.6);
    await this.wait(0.6);
    c.setFace(T < 15 ? 'calm' : 'surprised');
    if (T >= 15) { c.emote('q', { size: 0.5 }); snd?.sfx('sfx_huh', { gain: 0.7 }); }
    await this.wait(0.5);

    // 解いていく。時計は記録の時間まで進む（5 分をこえた記録は、そのぶん少し長く粘る）
    // 記録が長いと、途中でハプニングが起きる（その間も時計は進む）
    const events = plannedHappenings(T);
    const evClock = events.reduce((sum, e) => sum + e.clock, 0);
    const Tn = T - evClock;          // ハプニング以外で進む時計
    const realDur = 4.5 + 13.5 * (1 - Math.exp(-T / 110)) + Math.min(5, Math.max(0, T - GIVEUP) / 60);
    // 5 分をすこし越えただけなら、限界突破は出さずにそのまま投げ出す
    const stageClock = (clock) => (T - GIVEUP < 15 ? Math.min(clock, GIVEUP - 0.01) : clock);
    // 結び目の種類・からまり方へのひとこと
    const remarks = T >= 15 && res.analysis && res.techs ? remarksFor(res.analysis, res.techs) : [];
    if (res.analysis?.ring >= 1) this.hangKeys();
    let r = 0, stage = null, emoteT = 0, pullT = 0, stompT = 0, steamT = 0;
    let done = 0, next = 0, ev = null;
    const say = (rm) => {
      this.speech(rm.text, 1.9);
      if (rm.spin && this.held) { this.held.spin = 1.3; snd?.sfx('sfx_spin', { gain: 0.55 }); }
      if (rm.keys) snd?.sfx('sfx_keys', { gain: 0.6 });
    };
    await new Promise((resolve) => {
      this.tick = (dt) => {
        let clock;
        if (ev) {
          // ハプニングの間：時計はゆっくり ev.clock 秒ぶん進む
          ev.r += dt;
          clock = ev.start + ev.h.clock * Math.min(1, ev.r / ev.h.real) * (ev.finished ? 1 : 0.97);
          if (ev.finished) { done += ev.h.clock; clock = ev.start + ev.h.clock; ev = null; this.enterStage(stage, T, true); }
          onClock?.(clock, stage, Math.min(1, r / realDur));
          return;
        }
        r += dt;
        const tau = Math.min(1, r / realDur);
        clock = Tn * tau + done;
        // ハプニングの時間になった
        if (next < events.length && clock >= events[next].at) {
          const h = events[next++];
          ev = { h, r: 0, start: clock, finished: false };
          this.happened.push(h.id);
          this.happening(h.id).then(() => { ev.finished = true; });
          onClock?.(clock, stage, tau);
          return;
        }
        const st = stageAt(stageClock(clock));
        if (st !== stage) { stage = st; this.enterStage(st, T); }
        onClock?.(clock, st, tau);
        // ほどけ具合：最初は進まず、だんだん
        const p = giveUp ? 0.32 * Math.pow(tau, 0.8) : Math.pow(tau, 1.6) * 0.92;
        this.held.p = Math.max(this.held.p, p + Math.sin(r * 3) * 0.008);
        // ひとこと（ほかのせりふと重ならないように）
        if (remarks.length && this.time - this.lastSpeech > 2.3 && tau > 0.08 && tau < 0.9) say(remarks.shift());
        // 手をせわしなく動かす
        const lvl = LEVEL[st.id];
        const sp = 3 + lvl * 2.2 + (st.id === 'beyond' ? 3 : 0), amp = 0.05 + lvl * 0.02;
        const a = r * sp;
        c.setHands([0.33 + Math.sin(a) * amp, 0.48 + Math.cos(a * 1.3) * amp, 0.62 + Math.sin(a * 0.7) * amp],
          [-0.33 + Math.sin(a + 2) * amp, 0.48 + Math.cos(a * 1.1 + 1) * amp, 0.62 + Math.cos(a * 0.9) * amp]);
        this.held.wobble += (0.3 + lvl * 0.25 - this.held.wobble) * Math.min(1, dt * 3);
        // 吹き出し・効果音
        emoteT -= dt; pullT -= dt; stompT -= dt; steamT -= dt;
        if (pullT <= 0) { pullT = Math.max(0.18, 0.75 - lvl * 0.1) * (0.7 + Math.random() * 0.6); snd?.sfx('sfx_pull', { gain: 0.25 + lvl * 0.04, rate: 0.9 + Math.random() * 0.3, pan: (Math.random() - 0.5) * 0.6 }); }
        if (emoteT <= 0) {
          emoteT = 1.1 - lvl * 0.1;
          const kinds = ['note', 'q', 'sweat', 'vein', 'vein', 'fire'];
          const k = kinds[lvl];
          if (k === 'sweat') c.emote('sweat', { offset: [-0.7 + Math.random() * 0.2, 0.3, 0.3], size: 0.3, rise: -0.3 });
          else if (k === 'fire') c.emote('fire', { offset: [(Math.random() - 0.5) * 1.4, 0.6, -0.2], size: 0.9, rise: 0.8, life: 0.8 });
          else c.emote(k, { offset: [0.65 + Math.random() * 0.3, 0.75, 0.2], size: k === 'note' ? 0.38 : 0.45 });
        }
        if (lvl >= 4 && steamT <= 0) {
          steamT = 0.35;
          for (const s of [-1, 1]) c.emote('steam', { offset: [0.35 * s, 0.85, 0], size: 0.5, rise: 1.4, life: 0.9, drift: [0.4 * s, 0] });
          if (Math.random() < 0.4) snd?.sfx('sfx_steam', { gain: 0.35 });
        }
        if (lvl >= 3 && stompT <= 0) { stompT = lvl >= 5 ? 0.35 : 0.7; snd?.sfx('sfx_stomp', { gain: 0.4 + lvl * 0.06, rate: 0.9 + Math.random() * 0.3 }); }
        if (tau >= 1) { this.tick = null; resolve(); }
      };
    });
    onEnd?.(giveUp);
    if (giveUp) await this.giveUpEnding(T);
    else await this.solvedEnding(T);
  }

  /** quiet: ハプニングのあとで元に戻すだけ（せりふ・音・BGM は出さない） */
  enterStage(st, T, quiet = false) {
    if (!st) return;
    const c = this.char, snd = this.sound;
    const lvl = LEVEL[st.id];
    const beyond = st.id === 'beyond';
    c.setFace(beyond ? 'rage' : st.id);
    c.tap = lvl === 3 ? 1 : lvl >= 2 ? 0.5 : 0;
    c.stomp = lvl >= 5 ? 1 : lvl >= 4 ? 0.45 : 0;
    c.shake = lvl >= 5 ? 1 : lvl >= 4 ? 0.5 : lvl >= 3 ? 0.15 : 0;
    c.targetRed = [0, 0, 0.1, 0.4, 0.75, 1][lvl];
    c.spikeAmt = lvl >= 5 ? 1 : lvl >= 4 ? 0.5 : 0;
    c.setHead(lvl === 1 ? 0.3 : 0.38, 0, lvl === 1 ? 0.25 : 0);
    this.camShake = lvl >= 5 ? 0.04 : lvl >= 4 ? 0.015 : 0;
    this.scene.background = lvl >= 5 ? this.skyRage : lvl >= 3 ? this.skyAngry : this.skyCalm;
    this.scene.fog.color.set(lvl >= 5 ? '#c8243a' : lvl >= 3 ? '#ff8a6a' : '#ffd2b5');
    this.hemi.intensity = lvl >= 5 ? 0.9 : 1.25;
    // 近づく
    const near = beyond ? 4.35 : [5.6, 5.4, 5.2, 5.0, 4.8, 4.6][lvl];
    this.setCam(V(0.5 + lvl * 0.03, 2.45, near), V(0.4, 2.3, 0), 1.2);
    if (beyond) { this.camShake = 0.07; this.scene.fog.color.set('#8a1028'); }
    if (quiet) return;
    if (lvl > 0) this.speech(st.line, 1.8);
    const sfx = [null, 'sfx_huh', 'sfx_meh', 'sfx_angry', 'sfx_furious', 'sfx_rage'][lvl];
    if (sfx) snd?.sfx(sfx, { gain: 0.7 });
    if (lvl === 0) snd?.playBgm('bgm_calm', { gain: 0.55, fade: 0.5 });
    if (lvl === 3) snd?.playBgm('bgm_irritated', { gain: 0.6, fade: 0.6 });
    if (st.id === 'rage') snd?.playBgm('bgm_rage', { gain: 0.6, fade: 0.4 });
    if (lvl === 4 || beyond) snd?.sfx('sfx_heartbeat', { gain: beyond ? 0.8 : 0.6 });
    if (beyond) c.emote('fire', { offset: [0, 0.9, -0.2], size: 1.3, rise: 1, life: 1.2 });
  }

  calmDown() {
    const c = this.char;
    c.tap = 0; c.stomp = 0; c.shake = 0; c.targetRed = 0; c.spikeAmt = 0; c.jitter = 0;
    this.camShake = 0;
    this.scene.background = this.skyCalm;
    this.scene.fog.color.set('#ffd2b5');
    this.hemi.intensity = 1.25;
  }

  async solvedEnding(T) {
    const c = this.char, snd = this.sound;
    this.held.p = 1;
    this.held.wobble = 0;
    this.calmDown();
    snd?.stopBgm(0.4);
    snd?.sfx('sfx_done', { gain: 0.8 });
    c.setFace(T > 80 ? 'tired' : 'relief');
    c.setHands([0.78, 0.95, 0.42], [-0.78, 0.95, 0.42]);
    c.setHead(0.05, 0, 0);
    this.held.local = V(0, 0.5, 0.6);
    for (let i = 0; i < 6; i++) c.emote('spark', { offset: [(Math.random() - 0.5) * 2, Math.random() * 0.4 - 0.9, 0.6], size: 0.3, rise: 0.4 });
    this.speech(T > 150 ? 'や…やっと解けた……' : T > 45 ? 'ふぅ…解けた！' : '解けた〜♪', 2);
    this.setCam(V(0.5, 2.1, 5.2), V(0.35, 1.6, 0), 1.5);
    await this.wait(2.0);
    // 着ける
    c.setHands([0.62, 1.45, 0.25], [-0.62, 1.45, 0.25]);
    await this.wait(0.45);
    this.scene.remove(this.held.group);
    this.held = null;
    c.wornBuds.visible = true;
    c.wornCable.visible = true;
    c.setHands([0.5, 0.25, 0.42], [-0.62, -0.1, 0.12]);
    c.setFace('listen');
    c.bob = 84 / 60;
    snd?.setLeak(0, 0.05);
    snd?.playBgm('bgm_listen', { gain: 0.7, fade: 1.2 });
    this.speech(T > 150 ? '……もう何分たったの' : 'さ、聴こっと', 1.6);
    await this.wait(1.6);
  }

  async giveUpEnding(T) {
    const c = this.char, snd = this.sound;
    snd?.stopBgm(0.2);
    c.setFace('rage');
    this.speech('もういいっ！！！', 1.6);
    snd?.sfx('sfx_furious', { gain: 0.6 });
    c.setHands([0.35, 1.85, 0.05], [-0.35, 1.85, 0.05]);
    c.stomp = 0; c.tap = 0;
    this.held.local = V(0, 1.75, 0.1);
    await this.wait(0.6);
    c.setHands([0.3, 0.9, 0.85], [-0.3, 0.9, 0.85]);
    await this.wait(0.12);
    // 投げる
    snd?.sfx('sfx_throw', { gain: 0.8 });
    const h = this.held;
    h.attached = false;
    const vel = V(1.5, 6.5, -7);
    this.flying = (dt) => {
      vel.y -= 9.8 * dt;
      h.group.position.addScaledVector(vel, dt);
      h.group.rotation.x += dt * 10; h.group.rotation.z += dt * 7;
      if (h.group.position.y < -3) {
        this.flying = null;
        snd?.sfx('sfx_crash', { gain: 0.8 });
        this.camShake = 0.08;
      }
    };
    this.setCam(V(0.5, 2.6, 7.4), V(0.4, 1.8, -1), 1.4);
    await this.wait(1.5);
    this.camShake = 0;
    if (this.held) { this.scene.remove(this.held.group); this.held = null; }
    this.calmDown();
    c.setFace('blank');
    c.setHands([0.62, -0.1, 0.12], [-0.62, -0.1, 0.12]);
    snd?.sfx('sfx_giveup', { gain: 0.7 });
    this.speech('……', 1.2);
    await this.wait(1.3);
    // スマホで買う
    const phone = this.makePhone();
    this.happened.push('wireless');
    c.setHands([0.12, 0.85, 0.55], [-0.12, 0.95, 0.6]);
    c.setHead(0.35, 0, 0);
    this.setCam(V(0.5, 2.15, 4.4), V(0.4, 1.8, 0), 1.6);
    this.flying = () => {
      const p = c.handWorld(1);
      phone.position.copy(p).add(V(0, 0.12, 0.05));
      phone.lookAt(this.camera.position);
      phone.rotateX(-0.5);
    };
    this.speech('ポチッ', 0.9);
    for (let i = 0; i < 3; i++) { snd?.sfx('sfx_click', { gain: 0.6, delay: i * 0.22 }); }
    await this.wait(1.0);
    snd?.sfx('sfx_buy', { gain: 0.7 });
    this.flying = null;
    this.scene.remove(phone);
    // ワイヤレスイヤホンのケース
    const box = new THREE.Group();
    const caseM = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.25 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.16, 6, 16), caseM);
    body.rotation.z = Math.PI / 2;
    body.scale.set(1, 1, 0.65);
    box.add(body);
    this.scene.add(box);
    this.extra.push(box);
    c.setHands([0.15, 0.7, 0.6], [-0.15, 0.7, 0.6]);
    c.setFace('smug');
    for (let i = 0; i < 8; i++) c.emote('spark', { offset: [(Math.random() - 0.5) * 1.4, -0.9 + Math.random() * 0.3, 0.7], size: 0.28, rise: 0.5 });
    this.flying = () => { box.position.copy(c.spineToWorld(V(0, 0.85, 0.75))); box.rotation.y = Math.sin(this.time * 2) * 0.4; };
    this.speech('ワイヤレスにしよ。', 2);
    await this.wait(2.0);
    this.flying = null;
    this.scene.remove(box);
    c.setHands([0.62, 1.45, 0.25], [-0.62, 1.45, 0.25]);
    await this.wait(0.45);
    c.wornBuds.visible = true;
    c.wornCable.visible = false;
    c.setHands([0.62, -0.1, 0.12], [-0.62, -0.1, 0.12]);
    c.setFace('listen');
    c.bob = 84 / 60;
    snd?.setLeak(0, 0.05);
    snd?.playBgm('bgm_listen', { gain: 0.7, fade: 1.2 });
    this.setCam(V(0.4, 2.3, 6.6), V(0.3, 1.7, 0), 1);
    await this.wait(1.4);
  }
}

/** A から B へ、たるんだケーブルの点を n 区間ぶん（長さ n） */
function sagPath(A, B, n, down) {
  const L = n * 1.0;
  const mid = A.clone().lerp(B, 0.5);
  const curve = (h) => new THREE.QuadraticBezierCurve3(A, mid.clone().addScaledVector(down, h), B);
  let lo = 0, hi = 60;
  for (let i = 0; i < 40; i++) {
    const h = (lo + hi) / 2;
    if (curve(h).getLength() < L) lo = h; else hi = h;
  }
  const c = curve((lo + hi) / 2);
  return c.getSpacedPoints(n);
}
