/*
 * カバンの中：プレイヤーがイヤホンをからませる場面。
 *   ケーブルをつまむ（越えるたびに上・下を交互に通す）／すきまをこする（かきまぜ）／カバンをふる
 * 解く側（mode = 'untangle'）では、つまむと持ち上げて引っぱる（ほかのケーブルの上を通る）。
 */
import * as THREE from '../lib/three.module.min.js';
import { Cable, BAG, R, KEYRING } from './rope.js';
import { CableMesh } from './cableMesh.js';
import { analyzeCable } from './knot.js';

function fabric(base, dark, w = 512) {
  const c = document.createElement('canvas');
  c.width = c.height = w;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, w, w);
  // 織り目
  for (let y = 0; y < w; y += 4) { g.fillStyle = `rgba(0,0,0,${0.05 + Math.random() * 0.04})`; g.fillRect(0, y, w, 1); }
  for (let x = 0; x < w; x += 4) { g.fillStyle = `rgba(255,255,255,${0.02 + Math.random() * 0.03})`; g.fillRect(x, 0, 1, w); }
  for (let i = 0; i < 4000; i++) { g.fillStyle = Math.random() < 0.5 ? dark : 'rgba(255,255,255,0.05)'; g.fillRect(Math.random() * w, Math.random() * w, 2, 1); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** キーリング（壁にもたれた輪）と、床のカギ 2 本 */
function makeKeyring() {
  const K = KEYRING;
  const g = new THREE.Group();
  const silver = new THREE.MeshStandardMaterial({ color: '#cfd5dd', roughness: 0.28, metalness: 0.55 });
  const brass = new THREE.MeshStandardMaterial({ color: '#e0b24f', roughness: 0.32, metalness: 0.5 });
  const shadowy = (m) => { m.castShadow = true; m.receiveShadow = true; return m; };
  const ring = shadowy(new THREE.Mesh(new THREE.TorusGeometry(K.r, K.tube, 10, 56), silver));
  ring.position.set(...K.c);
  ring.rotation.x = -K.tilt;
  g.add(ring);
  // カギ：輪の下から、床の上へ
  K.keys.forEach((key, idx) => {
    const m = idx === 0 ? brass : silver;
    const a = new THREE.Vector3(...key.a), b = new THREE.Vector3(...key.b);
    const dir = b.clone().sub(a);
    const len = dir.length();
    const k = new THREE.Group();
    // 持ち手（穴の開いた丸）
    const bow = shadowy(new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.13, 24), m));
    k.add(bow);
    const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.15, 12), new THREE.MeshBasicMaterial({ color: '#1c2540' }));
    hole.position.x = -0.18;
    k.add(hole);
    // 刃
    const blade = shadowy(new THREE.Mesh(new THREE.BoxGeometry(len - 0.2, 0.09, 0.26), m));
    blade.position.x = 0.2 + (len - 0.2) / 2;
    k.add(blade);
    for (let t = 0; t < 4; t++) {
      const tooth = shadowy(new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, 0.16), m));
      tooth.position.set(len * 0.55 + t * 0.2, 0, 0.18 + (t % 2) * 0.05);
      k.add(tooth);
    }
    k.position.copy(a);
    k.position.y = 0.09;
    k.rotation.y = -Math.atan2(dir.z, dir.x);
    g.add(k);
    // 輪とカギをつなぐ小さな輪
    const link = shadowy(new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.04, 6, 16), silver));
    const top = new THREE.Vector3(...K.bottom);
    link.position.copy(top.clone().lerp(a, 0.55));
    link.lookAt(top);
    g.add(link);
  });
  return g;
}

function receiptTex() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#fbfaf4'; g.fillRect(0, 0, 128, 256);
  g.fillStyle = '#9a9a9a';
  g.font = 'bold 16px system-ui, sans-serif'; g.fillText('RECEIPT', 28, 26);
  for (let i = 0; i < 12; i++) g.fillRect(14, 44 + i * 16, 40 + Math.random() * 60, 4);
  g.fillRect(14, 240, 100, 3);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class BagScene {
  constructor(renderer) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#141a2e');
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.5, 200);
    this.cable = new Cable();
    this.cableMesh = new CableMesh(this.cable);
    this.scene.add(this.cableMesh.group);
    this.build();
    this.pointer = null;     // { id, x, y }
    this.mode = 'tangle';    // 'tangle'（からませる）| 'untangle'（解く）
    this.hover = -1;
    this.active = false;     // 操作できるか
    this.shakeT = 0;
    this.camShake = 0;
    this.stats = { drags: 0, stirs: 0, shakes: 0 };
    this.analysis = analyzeCable(this.cable);
    this.analyzeT = 0;
    this.lastFlips = 0;
    this.onAnalysis = null;
    this.sound = null;
    this.dragSoundT = 0;
    this.pileY = 2;
    this.raycaster = new THREE.Raycaster();
    this._ndc = new THREE.Vector2();
    this._v = new THREE.Vector3();
    this.paused = false;
  }

  build() {
    const s = this.scene;
    const W = BAG.w, D = BAG.d, wallH = 3.6;
    const floorTex = fabric('#24315a', 'rgba(10,15,35,0.25)');
    floorTex.repeat.set(3, 2);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W + 1, D + 1), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 1 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    s.add(floor);
    // 壁（内側の布。下ほど暗く）
    const wallTex = fabric('#2b3a68', 'rgba(10,15,35,0.25)');
    wallTex.repeat.set(3, 0.6);
    const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 1 });
    const mkWall = (w, x, z, ry) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, wallH), wallMat);
      m.position.set(x, wallH / 2, z);
      m.rotation.y = ry;
      m.receiveShadow = true;
      s.add(m);
    };
    mkWall(W + 1, 0, -D / 2 - 0.5, 0);
    mkWall(W + 1, 0, D / 2 + 0.5, Math.PI);
    mkWall(D + 1, -W / 2 - 0.5, 0, Math.PI / 2);
    mkWall(D + 1, W / 2 + 0.5, 0, -Math.PI / 2);
    // ふち（外側の生成り色の布）
    const rimMat = new THREE.MeshStandardMaterial({ color: '#efe6d2', roughness: 0.95 });
    const stripe = new THREE.MeshStandardMaterial({ color: '#2f4a8a', roughness: 0.9 });
    const mkRim = (w, d, x, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.7, d), rimMat);
      m.position.set(x, wallH + 0.35, z);
      m.castShadow = true;
      s.add(m);
    };
    const t = 1.6;
    mkRim(W + 1 + t * 2, t, 0, -D / 2 - 0.5 - t / 2);
    mkRim(W + 1 + t * 2, t, 0, D / 2 + 0.5 + t / 2);
    mkRim(t, D + 1, -W / 2 - 0.5 - t / 2, 0);
    mkRim(t, D + 1, W / 2 + 0.5 + t / 2, 0);
    // 床の小物（当たり判定なし）
    const rc = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 4.4), new THREE.MeshStandardMaterial({ map: receiptTex(), roughness: 0.9 }));
    rc.rotation.set(-Math.PI / 2, 0, 0.5);
    rc.position.set(-2.8, 0.02, -5.4);
    rc.receiveShadow = true;
    s.add(rc);
    const wrapper = new THREE.Mesh(new THREE.CircleGeometry(0.8, 6), new THREE.MeshStandardMaterial({ color: '#ff7aa8', roughness: 0.4, metalness: 0.3 }));
    wrapper.rotation.set(-Math.PI / 2, 0, 0.3);
    wrapper.position.set(-7.5, 0.02, -5.3);
    s.add(wrapper);
    for (let i = 0; i < 14; i++) {
      const crumb = new THREE.Mesh(new THREE.SphereGeometry(0.06 + Math.random() * 0.06, 5, 4), new THREE.MeshStandardMaterial({ color: '#d8c49a' }));
      crumb.position.set((Math.random() - 0.5) * W * 0.9, 0.03, (Math.random() - 0.5) * D * 0.9);
      s.add(crumb);
    }

    // キーリングとカギ（rope.js の KEYRING と同じ位置・大きさ）
    this.keyring = makeKeyring();
    s.add(this.keyring);

    // 光
    s.add(new THREE.HemisphereLight('#c9d6ff', '#1a2040', 1.1));
    const key = new THREE.DirectionalLight('#fff3df', 2.4);
    key.position.set(-6, 26, 9);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -16, right: 16, top: 12, bottom: -12, near: 5, far: 60 });
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.03;
    s.add(key);
    const fill = new THREE.PointLight('#8fb2ff', 40, 40, 1.5);
    fill.position.set(8, 10, -6);
    s.add(fill);

    // つまむ位置の輪
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.09, 8, 32), new THREE.MeshBasicMaterial({ color: '#ffe066', transparent: true, opacity: 0.9, depthTest: false }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.renderOrder = 10;
    this.ring.visible = false;
    s.add(this.ring);
    // かきまぜの棒
    this.spoon = new THREE.Group();
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.35, 6, 16), new THREE.MeshStandardMaterial({ color: '#d9a066', roughness: 0.6 }));
    stick.position.y = 3;
    stick.castShadow = true;
    this.spoon.add(stick);
    const swirl = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.06, 6, 40), new THREE.MeshBasicMaterial({ color: '#9fd7ff', transparent: true, opacity: 0.7 }));
    swirl.rotation.x = -Math.PI / 2;
    swirl.position.y = 0.1;
    this.spoon.add(swirl);
    this.spoon.visible = false;
    s.add(this.spoon);
  }

  /** type: イヤホンの種類、ring: キーリングを置くか */
  reset({ type = 'std', ring = true } = {}) {
    this.cable = new Cable({ type, ring });
    this.keyring.visible = ring;
    this.scene.remove(this.cableMesh.group);
    this.cableMesh = new CableMesh(this.cable);
    this.scene.add(this.cableMesh.group);
    this.stats = { drags: 0, stirs: 0, shakes: 0 };
    this.analysis = analyzeCable(this.cable);
    this.lastFlips = 0;
    this.pointer = null;
    this.hover = -1;
    this.ring.visible = false;
    this.spoon.visible = false;
    this.cable.spoon = null;
    this.setMode('tangle');
  }

  setMode(mode) {
    this.mode = mode;
    this.cable.calm = mode === 'untangle';
  }

  /** 上から落ちてくる（カバンに入れた直後） */
  dropIn() {
    this.cable.translate(0, 5, 0);
    for (let i = 0; i < this.cable.n; i++) {
      this.cable.p[i * 3 + 1] += Math.sin(i * 0.4) * 0.6 + 0.6;
      this.cable.q[i * 3 + 1] = this.cable.p[i * 3 + 1];
    }
  }

  resize(w, h) {
    const a = w / h;
    this.aspect = a;
    this.camera.aspect = a;
    const portrait = a < 1;
    const tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const needW = (portrait ? BAG.d : BAG.w) + 4.5, needH = (portrait ? BAG.w : BAG.d) + 6.5;
    const H = Math.max(needW / (2 * tan * a), needH / (2 * tan));
    const tilt = Math.tan(THREE.MathUtils.degToRad(14));
    this.camBase = portrait ? new THREE.Vector3(H * tilt, H, 0) : new THREE.Vector3(0, H, H * tilt);
    this.camLook = portrait ? new THREE.Vector3(0.6, 0, 0) : new THREE.Vector3(0, 0, 0.6);
    this.camera.updateProjectionMatrix();
  }

  project(x, y, z) {
    this._v.set(x, y, z).project(this.camera);
    const el = this.renderer.domElement;
    return [(this._v.x * 0.5 + 0.5) * el.clientWidth, (-this._v.y * 0.5 + 0.5) * el.clientHeight];
  }

  rayToPlane(sx, sy, planeY) {
    const el = this.renderer.domElement;
    this._ndc.set((sx / el.clientWidth) * 2 - 1, -(sy / el.clientHeight) * 2 + 1);
    this.raycaster.setFromCamera(this._ndc, this.camera);
    const r = this.raycaster.ray;
    if (Math.abs(r.direction.y) < 1e-6) return null;
    const t = (planeY - r.origin.y) / r.direction.y;
    return [r.origin.x + r.direction.x * t, planeY, r.origin.z + r.direction.z * t];
  }

  pick(sx, sy) {
    const touch = this.lastPointerType === 'touch';
    return this.cable.pick(sx, sy, (x, y, z) => this.project(x, y, z), touch ? 46 : 34);
  }

  // ───────────── 操作 ─────────────
  pointerDown(e) {
    if (!this.active || this.pointer) return;
    this.lastPointerType = e.pointerType;
    // ケーブルの近くならつまむ。何もないところなら、かきまぜ（解く側では何もしない）
    const i = this.pick(e.x, e.y);
    if (i < 0 && this.mode === 'untangle') return;
    const mode = i < 0 ? 'stir' : 'grab';
    this.pointer = { id: e.pointerId, x: e.x, y: e.y, mode, lx: e.x, ly: e.y, t: performance.now() };
    if (mode === 'stir') {
      const p = this.rayToPlane(e.x, e.y, 0);
      if (!p) return;
      this.cable.spoon = { x: p[0], z: p[2], vx: 0, vz: 0, r: 0.9 };
      this.spoon.visible = true;
      this.spoon.position.set(p[0], 0, p[2]);
      this.stats.stirs++;
      this.sound?.sfx('sfx_stir', { gain: 0.5 });
      return;
    }
    // からませる：越えるたびに上・下を交互に。解く：持ち上げて、ほかの上を通す
    this.cable.grab(i, this.mode === 'untangle' ? 'over' : 'weave');
    this.lastFlips = this.cable.weaveFlips;
    this.stats.drags++;
    const p = this.cable.pos(i);
    this.pileY = p[1];
    this.sound?.sfx('sfx_grab', { gain: 0.55, rate: 1.1 });
    this.pointerMove(e);
  }

  pointerMove(e) {
    this.lastPointerType = e.pointerType;
    if (!this.pointer) {
      if (this.active && e.pointerType === 'mouse') this.hover = this.pick(e.x, e.y);
      return;
    }
    if (e.pointerId !== this.pointer.id) return;
    this.pointer.x = e.x; this.pointer.y = e.y;
  }

  pointerUp(e) {
    if (!this.pointer || e.pointerId !== this.pointer.id) return;
    if (this.pointer.mode === 'stir') { this.cable.spoon = null; this.spoon.visible = false; }
    else if (this.cable.grabbed >= 0) { this.cable.release(); this.sound?.sfx('sfx_release', { gain: 0.4 }); }
    this.pointer = null;
  }

  cancelInput() {
    if (this.cable.grabbed >= 0) this.cable.release();
    this.cable.spoon = null;
    this.spoon.visible = false;
    this.pointer = null;
    this.hover = -1;
  }

  shake() {
    if (!this.active || this.shakeT > 0) return false;
    this.shakeT = 0.4;
    // 解く側では、軽くゆするだけ（もみくちゃにはならない）
    this.cable.shake(this.mode === 'untangle' ? 0.55 : 1);
    this.stats.shakes++;
    this.camShake = 1;
    this.sound?.sfx('sfx_shake', { gain: 0.8, rate: 0.9 + Math.random() * 0.2 });
    return true;
  }

  // ───────────── 毎フレーム ─────────────
  update(dt) {
    dt = Math.min(dt, 1 / 30);
    this.shakeT = Math.max(0, this.shakeT - dt);
    const c = this.cable;
    const ptr = this.pointer;
    if (ptr && ptr.mode !== 'stir' && c.grabbed >= 0) {
      let y;
      const gp = c.pos(c.grabbed);
      const want = c.dragHeight(gp[0], gp[2]);
      if (c.grabMode === 'under') { y = want; this.pileY = gp[1]; }
      else if (this.mode === 'untangle') {
        // 解く側：山より少し高く持ち上げて引っぱる
        this.pileY += (Math.max(want, 2.2) - this.pileY) * Math.min(1, dt * 10);
        y = this.pileY;
      }
      else {
        this.pileY += (want - this.pileY) * Math.min(1, dt * 10);
        y = this.pileY;
      }
      const p = this.rayToPlane(ptr.x, ptr.y, y);
      if (p) c.setTarget(p[0], p[1], p[2]);
      // 上・下が入れかわったら、小さく鳴らす
      if (c.weaveFlips !== this.lastFlips) {
        this.lastFlips = c.weaveFlips;
        this.sound?.sfx('sfx_grab', { gain: 0.28, rate: c.grabMode === 'under' ? 1.35 : 0.8 });
      }
      // 引きずる音
      const sp = Math.hypot(ptr.x - ptr.lx, ptr.y - ptr.ly) / Math.max(dt, 1e-3);
      this.dragSoundT -= dt;
      if (sp > 500 && this.dragSoundT <= 0) { this.dragSoundT = 0.22; this.sound?.sfx('sfx_drag', { gain: Math.min(0.5, sp / 4000), rate: 0.9 + Math.random() * 0.3 }); }
      ptr.lx = ptr.x; ptr.ly = ptr.y;
    }
    if (ptr && ptr.mode === 'stir' && c.spoon) {
      const p = this.rayToPlane(ptr.x, ptr.y, 0);
      if (p) {
        const vx = (p[0] - c.spoon.x) / Math.max(dt, 1e-3), vz = (p[2] - c.spoon.z) / Math.max(dt, 1e-3);
        c.spoon.vx += (vx - c.spoon.vx) * 0.4; c.spoon.vz += (vz - c.spoon.vz) * 0.4;
        // すり抜けないよう、1 フレームに動ける距離を制限
        const dx = p[0] - c.spoon.x, dz = p[2] - c.spoon.z, d = Math.hypot(dx, dz), mx = 0.6;
        const f = d > mx ? mx / d : 1;
        c.spoon.x += dx * f; c.spoon.z += dz * f;
        this.spoon.position.set(c.spoon.x, 0, c.spoon.z);
        this.spoon.children[1].rotation.z += dt * 6;
        const sp = Math.hypot(c.spoon.vx, c.spoon.vz);
        this.dragSoundT -= dt;
        if (sp > 25 && this.dragSoundT <= 0) { this.dragSoundT = 0.3; this.sound?.sfx('sfx_stir', { gain: Math.min(0.45, sp / 120), rate: 0.85 + Math.random() * 0.3 }); }
      }
    }
    if (!this.paused) c.step(dt);
    this.cableMesh.update();

    // 輪の表示
    const show = c.grabbed >= 0 ? c.grabbed : (this.active && !ptr ? this.hover : -1);
    if (show >= 0) {
      const p = c.pos(show);
      this.ring.visible = true;
      this.ring.position.set(p[0], p[1] + 0.05, p[2]);
      const s = c.grabbed >= 0 ? 1 + Math.sin(performance.now() / 120) * 0.08 : 0.8;
      this.ring.scale.setScalar(s * (c.rad[show] > R ? 1.4 : 1));
      this.ring.material.color.set(c.grabbed >= 0 && c.grabMode === 'under' ? '#7fd4ff' : '#ffe066');
    } else this.ring.visible = false;

    // カメラ
    this.camShake = Math.max(0, this.camShake - dt * 3);
    const cs = this.camShake;
    this.camera.position.copy(this.camBase).add(new THREE.Vector3((Math.random() - 0.5) * cs * 0.8, (Math.random() - 0.5) * cs * 0.4, (Math.random() - 0.5) * cs * 0.8));
    this.camera.lookAt(this.camLook);

    // 判定
    this.analyzeT -= dt;
    if (this.analyzeT <= 0 && this.active) {
      this.analyzeT = 0.4;
      const prev = this.analysis;
      this.analysis = analyzeCable(c);
      this.onAnalysis?.(this.analysis, prev);
    }
  }

  render() { this.renderer.render(this.scene, this.camera); }
}
