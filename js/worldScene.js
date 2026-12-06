/*
 * 外の場面：バス停の小さなジオラマ。キャラクターがイヤホンをカバンに入れる最初の場面と、
 * カバンから取り出して解く場面。
 */
import * as THREE from '../lib/three.module.min.js';
import { Character } from './character.js';
import { CableMesh } from './cableMesh.js';
import { stageAt, GIVEUP } from './knot.js';

// 段階ごとのイライラの強さ（限界突破は「限界」と同じ動きで、もっと近く・もっと赤く）
const LEVEL = { calm: 0, huh: 1, meh: 2, angry: 3, furious: 4, rage: 5, beyond: 5 };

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
    this.cam = { pos: V(0.4, 2.3, 8.2), look: V(0.2, 1.55, 0) };
    this.camTarget = { pos: this.cam.pos.clone(), look: this.cam.look.clone() };
    this.camSpeed = 3;
    this.camShake = 0;
    this.onSpeech = null;
    this.onCaption = null;
    this.sound = null;
    this.held = null;
    this.flying = null;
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
    if (this.held) this.updateHeld(dt);
    if (this.tick) this.tick(dt);
  }

  render() { this.renderer.render(this.scene, this.camera); }

  speech(text, sec = 2) { this.onSpeech?.(text, sec); }
  caption(text, sec = 2.5) { this.onCaption?.(text, sec); }

  reset() {
    this.waiters = [];
    this.timeScale = 1;
    this.tick = null;
    this.flying = null;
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
    const mesh = new CableMesh(proxy, { radius: 0.17 });
    mesh.update();
    const group = new THREE.Group();
    const inner = new THREE.Group();
    inner.add(mesh.group);
    group.add(inner);
    group.scale.setScalar(0.055);
    this.scene.add(group);
    this.held = { group, inner, mesh, proxy, ball, neat, p: 0, wobble: 0, attached: true, local: V(0, 0.5, 0.66) };
    this.updateHeld(0);
  }

  updateHeld(dt) {
    const h = this.held;
    if (h.attached) {
      const w = this.char.spineToWorld(h.local);
      h.group.position.copy(w);
      this.char.spine.updateWorldMatrix(true, false);
      h.group.quaternion.setFromRotationMatrix(this.char.spine.matrixWorld);
    }
    const e = ease(h.p);
    const P = h.proxy.p;
    for (let i = 0; i < P.length; i++) P[i] = lerp(h.ball[i], h.neat[i], e);
    h.inner.rotation.set(Math.sin(this.time * 2.1) * h.wobble * 0.35, Math.sin(this.time * 1.4) * h.wobble * 0.6, Math.sin(this.time * 3.1) * h.wobble * 0.25);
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
    const realDur = 4.5 + 13.5 * (1 - Math.exp(-T / 110)) + Math.min(5, Math.max(0, T - GIVEUP) / 60);
    const clockEnd = T;
    // 5 分をすこし越えただけなら、限界突破は出さずにそのまま投げ出す
    const stageClock = (clock) => (T - GIVEUP < 15 ? Math.min(clock, GIVEUP - 0.01) : clock);
    let r = 0, stage = null, emoteT = 0, pullT = 0, stompT = 0, steamT = 0;
    let lastSecond = -1;
    await new Promise((resolve) => {
      this.tick = (dt) => {
        r += dt;
        const tau = Math.min(1, r / realDur);
        const clock = clockEnd * tau;
        const st = stageAt(stageClock(clock));
        if (st !== stage) { stage = st; this.enterStage(st, T); }
        onClock?.(clock, st, tau);
        if (Math.floor(clock) !== lastSecond) lastSecond = Math.floor(clock);
        // ほどけ具合：最初は進まず、だんだん
        const p = giveUp ? 0.32 * Math.pow(tau, 0.8) : Math.pow(tau, 1.6) * 0.92;
        this.held.p = Math.max(this.held.p, p + Math.sin(r * 3) * 0.008);
        // 手をせわしなく動かす
        const lvl = LEVEL[st.id];
        const sp = 3 + lvl * 2.2 + (st.id === 'beyond' ? 3 : 0), amp = 0.05 + lvl * 0.02;
        const a = r * sp;
        c.setHands([0.33 + Math.sin(a) * amp, 0.48 + Math.cos(a * 1.3) * amp, 0.62 + Math.sin(a * 0.7) * amp],
          [-0.33 + Math.sin(a + 2) * amp, 0.48 + Math.cos(a * 1.1 + 1) * amp, 0.62 + Math.cos(a * 0.9) * amp]);
        this.held.wobble = 0.3 + lvl * 0.25;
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
        if (lvl >= 3 && stompT <= 0) { stompT = lvl >= 5 ? 0.35 : 0.7; snd?.sfx('sfx_stomp', { gain: 0.4 + lvl * 0.06, rate: 0.9 + Math.random() * 0.2 }); }
        if (tau >= 1) { this.tick = null; resolve(); }
      };
    });
    onEnd?.(giveUp);
    if (giveUp) await this.giveUpEnding(T);
    else await this.solvedEnding(T);
  }

  enterStage(st, T) {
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
    if (lvl > 0) this.speech(st.line, 1.8);
    const sfx = [null, 'sfx_huh', 'sfx_meh', 'sfx_angry', 'sfx_furious', 'sfx_rage'][lvl];
    if (sfx) snd?.sfx(sfx, { gain: 0.7 });
    if (lvl === 0) snd?.playBgm('bgm_calm', { gain: 0.55, fade: 0.5 });
    if (lvl === 3) snd?.playBgm('bgm_irritated', { gain: 0.6, fade: 0.6 });
    if (st.id === 'rage') snd?.playBgm('bgm_rage', { gain: 0.6, fade: 0.4 });
    if (lvl === 4 || beyond) snd?.sfx('sfx_heartbeat', { gain: beyond ? 0.8 : 0.6 });
    if (beyond) { this.camShake = 0.07; this.scene.fog.color.set('#8a1028'); c.emote('fire', { offset: [0, 0.9, -0.2], size: 1.3, rise: 1, life: 1.2 }); }
    // 近づく
    const near = beyond ? 4.35 : [5.6, 5.4, 5.2, 5.0, 4.8, 4.6][lvl];
    this.setCam(V(0.5 + lvl * 0.03, 2.45, near), V(0.4, 2.3, 0), 1.2);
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
    const phone = new THREE.Group();
    const pb = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.38, 0.03), new THREE.MeshStandardMaterial({ color: '#30343c', roughness: 0.4 }));
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.33), new THREE.MeshStandardMaterial({ color: '#bfe3ff', emissive: '#6fb8ff', emissiveIntensity: 0.8 }));
    scr.position.z = 0.016;
    phone.add(pb, scr);
    this.scene.add(phone);
    this.extra.push(phone);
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
