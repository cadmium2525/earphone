/*
 * キャラクター：三頭身。顔はキャンバスに描いて頭に貼る（表情を自由に変えられる）。
 * 腕は手の位置を指定すると肩とひじの角度を決める（2 関節の IK）。
 */
import * as THREE from '../lib/three.module.min.js';

const SKIN = new THREE.Color('#ffdcc8');
const SKIN_RED = new THREE.Color('#ff7a6a');
const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);

const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...o });
const capsule = (r, len, m) => {
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 6, 14), m);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
};
const sphere = (r, m, ws = 20, hs = 14) => {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, ws, hs), m);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
};

// ───────────────────────── 顔 ─────────────────────────
export const FACES = {
  happy: { eyes: 'happy', brow: 0, mouth: 'smile', blush: 0.6 },
  listen: { eyes: 'happy', brow: -0.1, mouth: 'hum', blush: 0.5 },
  neutral: { eyes: 'open', brow: 0, mouth: 'smile', blush: 0.3 },
  surprised: { eyes: 'wide', brow: -0.3, mouth: 'o', blush: 0.2 },
  calm: { eyes: 'open', brow: -0.05, mouth: 'smile', blush: 0.4 },
  huh: { eyes: 'open', brow: -0.25, browTilt: 0.3, mouth: 'flat', blush: 0.15 },
  meh: { eyes: 'half', brow: 0.15, mouth: 'wavy', blush: 0, sweat: true, gloom: true },
  angry: { eyes: 'angry', brow: 0.55, mouth: 'pout', blush: 0, vein: true, sweat: true },
  furious: { eyes: 'angry', brow: 0.8, mouth: 'teeth', blush: 0, vein: true },
  rage: { eyes: 'white', brow: 0.95, mouth: 'scream', blush: 0, vein: true },
  tired: { eyes: 'tired', brow: -0.2, mouth: 'wavy', blush: 0, sweat: true },
  relief: { eyes: 'happy', brow: -0.2, mouth: 'grin', blush: 0.6 },
  blank: { eyes: 'dot', brow: -0.1, mouth: 'flat', blush: 0, gloom: true },
  smug: { eyes: 'half', brow: -0.1, mouth: 'smile', blush: 0.5 },
};

function drawFace(g, f, blink) {
  const W = 512;
  g.clearRect(0, 0, W, W);
  const ink = '#3a2620';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const ex = [180, 332], ey = 262;
  // ほお
  if (f.blush > 0) {
    for (const x of ex) {
      const gr = g.createRadialGradient(x, ey + 62, 4, x, ey + 62, 46);
      gr.addColorStop(0, `rgba(255,120,140,${0.55 * f.blush})`);
      gr.addColorStop(1, 'rgba(255,120,140,0)');
      g.fillStyle = gr;
      g.beginPath(); g.ellipse(x, ey + 62, 52, 30, 0, 0, Math.PI * 2); g.fill();
    }
  }
  // どんより線
  if (f.gloom) {
    g.strokeStyle = 'rgba(70,60,120,0.55)';
    g.lineWidth = 6;
    for (let i = 0; i < 6; i++) { const x = 170 + i * 34; g.beginPath(); g.moveTo(x, 95); g.lineTo(x, 150 + (i % 2) * 18); g.stroke(); }
  }
  // まゆ
  const by = ey - 72 - (f.brow < 0 ? f.brow * 30 : 0);
  g.strokeStyle = ink;
  g.lineWidth = 11;
  for (let k = 0; k < 2; k++) {
    const side = k === 0 ? -1 : 1, x = ex[k];
    const tilt = (f.brow || 0) * 0.55 + (f.browTilt && k === 1 ? f.browTilt : 0);
    const inner = x - side * 34, outer = x + side * 34;
    g.beginPath();
    g.moveTo(outer, by - tilt * 14);
    g.quadraticCurveTo(x, by - 12 - (f.brow < 0 ? 6 : 0), inner, by + tilt * 30);
    g.stroke();
  }
  // 目
  const eyes = blink && ['open', 'angry', 'half', 'wide', 'tired'].includes(f.eyes) ? 'closed' : f.eyes;
  for (let k = 0; k < 2; k++) {
    const side = k === 0 ? -1 : 1, x = ex[k];
    g.fillStyle = ink; g.strokeStyle = ink;
    switch (eyes) {
      case 'open': case 'angry': case 'half': case 'tired': {
        g.save();
        g.beginPath(); g.ellipse(x, ey, 27, 38, 0, 0, Math.PI * 2); g.clip();
        g.fillStyle = '#4a2f27'; g.fillRect(x - 40, ey - 50, 80, 100);
        const gr = g.createLinearGradient(0, ey - 38, 0, ey + 38);
        gr.addColorStop(0, '#2a1712'); gr.addColorStop(1, '#8b5a3c');
        g.fillStyle = gr; g.beginPath(); g.ellipse(x, ey + 4, 22, 32, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#fff';
        g.beginPath(); g.ellipse(x - 8, ey - 14, 9, 11, 0, 0, Math.PI * 2); g.fill();
        g.beginPath(); g.arc(x + 9, ey + 14, 4.5, 0, Math.PI * 2); g.fill();
        // まぶた
        g.fillStyle = '#ffdcc8';
        if (eyes === 'half' || eyes === 'tired') g.fillRect(x - 40, ey - 50, 80, eyes === 'tired' ? 52 : 46);
        if (eyes === 'angry') {
          g.beginPath(); g.moveTo(x - 40, ey - 60); g.lineTo(x + 40, ey - 60);
          g.lineTo(x + 40, ey - 60 + (side > 0 ? 18 : 48)); g.lineTo(x - 40, ey - 60 + (side > 0 ? 48 : 18)); g.fill();
        }
        g.restore();
        g.lineWidth = 8;
        g.beginPath();
        if (eyes === 'angry') { g.moveTo(x - 30, ey - 12 - (side > 0 ? 0 : 30) + 10); g.lineTo(x + 30, ey - 12 - (side > 0 ? 30 : 0) + 10); }
        else if (eyes === 'half' || eyes === 'tired') { g.moveTo(x - 30, ey - 4); g.lineTo(x + 30, ey - 4); }
        else { g.ellipse(x, ey, 28, 39, 0, Math.PI * 1.15, Math.PI * 1.85); }
        g.stroke();
        if (eyes === 'tired') { g.lineWidth = 4; g.beginPath(); g.arc(x, ey + 34, 20, 0.2, Math.PI - 0.2); g.stroke(); }
        break;
      }
      case 'wide':
        g.fillStyle = '#fff'; g.lineWidth = 6;
        g.beginPath(); g.ellipse(x, ey, 30, 40, 0, 0, Math.PI * 2); g.fill(); g.stroke();
        g.fillStyle = ink; g.beginPath(); g.arc(x, ey + 4, 11, 0, Math.PI * 2); g.fill();
        break;
      case 'white':
        g.fillStyle = '#fff'; g.lineWidth = 9;
        g.beginPath(); g.moveTo(x - 34, ey - 22 + side * 10); g.lineTo(x + 34, ey - 22 - side * 10); g.lineTo(x + 26, ey + 26); g.lineTo(x - 26, ey + 26); g.closePath(); g.fill(); g.stroke();
        break;
      case 'happy':
        g.lineWidth = 10;
        g.beginPath(); g.arc(x, ey + 12, 26, Math.PI * 1.1, Math.PI * 1.9); g.stroke();
        break;
      case 'closed':
        g.lineWidth = 9;
        g.beginPath(); g.arc(x, ey - 8, 26, Math.PI * 0.15, Math.PI * 0.85); g.stroke();
        break;
      case 'dot':
        g.beginPath(); g.arc(x, ey, 8, 0, Math.PI * 2); g.fill();
        break;
    }
  }
  // 口
  const mx = 256, my = 372;
  g.strokeStyle = ink; g.fillStyle = '#7a2a2a'; g.lineWidth = 9;
  switch (f.mouth) {
    case 'smile': g.beginPath(); g.arc(mx, my - 24, 30, Math.PI * 0.2, Math.PI * 0.8); g.stroke(); break;
    case 'hum':
      g.beginPath(); g.arc(mx, my - 14, 16, Math.PI * 0.15, Math.PI * 0.85); g.stroke();
      break;
    case 'grin':
      g.beginPath(); g.moveTo(mx - 40, my - 12); g.quadraticCurveTo(mx, my + 52, mx + 40, my - 12); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = '#ff8c96'; g.beginPath(); g.ellipse(mx, my + 16, 16, 9, 0, 0, Math.PI * 2); g.fill();
      break;
    case 'o': g.beginPath(); g.ellipse(mx, my, 16, 20, 0, 0, Math.PI * 2); g.fill(); g.stroke(); break;
    case 'flat': g.beginPath(); g.moveTo(mx - 22, my); g.lineTo(mx + 22, my); g.stroke(); break;
    case 'wavy':
      g.beginPath(); g.moveTo(mx - 36, my);
      for (let i = 1; i <= 6; i++) g.lineTo(mx - 36 + i * 12, my + (i % 2 ? -8 : 8));
      g.stroke(); break;
    case 'pout': g.beginPath(); g.arc(mx, my + 22, 26, Math.PI * 1.2, Math.PI * 1.8); g.stroke(); break;
    case 'teeth':
      g.fillStyle = '#fff';
      g.beginPath(); g.roundRect(mx - 48, my - 20, 96, 40, 10); g.fill(); g.stroke();
      g.lineWidth = 5; g.beginPath(); g.moveTo(mx - 46, my); g.lineTo(mx + 46, my);
      for (let i = -2; i <= 2; i++) { g.moveTo(mx + i * 19, my - 18); g.lineTo(mx + i * 19, my + 18); }
      g.stroke(); break;
    case 'scream':
      g.beginPath(); g.ellipse(mx, my + 12, 46, 56, 0, 0, Math.PI * 2); g.fill(); g.stroke();
      g.fillStyle = '#ff7c88'; g.beginPath(); g.ellipse(mx, my + 46, 26, 14, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fff'; g.fillRect(mx - 30, my - 40, 60, 12);
      break;
  }
  // 汗
  if (f.sweat) {
    g.fillStyle = '#8fd3ff'; g.strokeStyle = '#3f8fd8'; g.lineWidth = 4;
    const x = 420, y = 170;
    g.beginPath(); g.moveTo(x, y - 34); g.quadraticCurveTo(x + 26, y + 4, x, y + 16); g.quadraticCurveTo(x - 26, y + 4, x, y - 34); g.fill(); g.stroke();
  }
  // 怒りマーク
  if (f.vein) {
    g.strokeStyle = '#e8283c'; g.lineWidth = 11;
    const x = 380, y = 110;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const cx = x + Math.cos(a) * 22, cy = y + Math.sin(a) * 22;
      g.beginPath(); g.arc(cx, cy, 16, a + Math.PI * 0.6, a + Math.PI * 1.4); g.stroke();
    }
  }
}

// ───────────────────────── 吹き出し・記号 ─────────────────────────
function emoteTexture(kind) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.lineCap = 'round'; g.lineJoin = 'round';
  switch (kind) {
    case 'note':
      g.fillStyle = '#ff6fa4'; g.strokeStyle = '#ff6fa4'; g.lineWidth = 10;
      g.beginPath(); g.ellipse(44, 92, 22, 16, -0.4, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.moveTo(62, 88); g.lineTo(62, 22); g.quadraticCurveTo(92, 34, 100, 58); g.stroke();
      break;
    case 'q':
      g.font = '900 104px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 12; g.strokeStyle = '#fff'; g.strokeText('?', 64, 70);
      g.fillStyle = '#3d7bff'; g.fillText('?', 64, 70);
      break;
    case 'ex':
      g.font = '900 104px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 12; g.strokeStyle = '#fff'; g.strokeText('!', 64, 70);
      g.fillStyle = '#ff4d5e'; g.fillText('!', 64, 70);
      break;
    case 'vein':
      g.strokeStyle = '#e8283c'; g.lineWidth = 14;
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        g.beginPath(); g.arc(64 + Math.cos(a) * 26, 64 + Math.sin(a) * 26, 20, a + Math.PI * 0.6, a + Math.PI * 1.4); g.stroke();
      }
      break;
    case 'steam': {
      const gr = g.createRadialGradient(64, 64, 6, 64, 64, 60);
      gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.6, 'rgba(255,255,255,0.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(64, 64, 60, 0, Math.PI * 2); g.fill();
      break;
    }
    case 'spark':
      g.fillStyle = '#ffd84a'; g.strokeStyle = '#fff'; g.lineWidth = 6;
      g.beginPath();
      for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4, r = i % 2 ? 18 : 58; g.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r); }
      g.closePath(); g.stroke(); g.fill();
      break;
    case 'sweat':
      g.fillStyle = '#8fd3ff'; g.strokeStyle = '#3f8fd8'; g.lineWidth = 6;
      g.beginPath(); g.moveTo(64, 10); g.quadraticCurveTo(110, 80, 64, 112); g.quadraticCurveTo(18, 80, 64, 10); g.fill(); g.stroke();
      break;
    case 'fire': {
      const gr = g.createRadialGradient(64, 84, 6, 64, 70, 60);
      gr.addColorStop(0, 'rgba(255,240,120,1)'); gr.addColorStop(0.5, 'rgba(255,120,40,0.85)'); gr.addColorStop(1, 'rgba(255,40,40,0)');
      g.fillStyle = gr;
      g.beginPath(); g.moveTo(64, 4); g.quadraticCurveTo(120, 70, 96, 110); g.quadraticCurveTo(64, 128, 32, 110); g.quadraticCurveTo(8, 70, 64, 4); g.fill();
      break;
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const EMOTE_TEX = {};
const emoteTex = (k) => (EMOTE_TEX[k] ||= emoteTexture(k));

// ───────────────────────── キャラクター ─────────────────────────
export class Character {
  /** colors: 服や髪の色（通りすがりの人など、ほかの人を作るとき） */
  constructor(colors = {}) {
    const C = { hoodie: '#f4b63f', hoodieDark: '#e09a23', pants: '#34406b', sole: '#e45b5b', hair: '#3d2a24', ...colors };
    this.root = new THREE.Group();
    const hoodie = mat(C.hoodie);
    const hoodieDark = mat(C.hoodieDark);
    const pants = mat(C.pants);
    const shoe = mat('#fafafa', { roughness: 0.5 });
    const sole = mat(C.sole);
    this.skinMat = mat(SKIN.clone(), { roughness: 0.6 });
    const hair = mat(C.hair, { roughness: 0.55 });
    this.hairMat = hair;

    this.hips = new THREE.Group();
    this.hips.position.y = 0.92;
    this.root.add(this.hips);
    // 脚
    this.legs = [];
    for (const side of [1, -1]) {
      const leg = new THREE.Group();
      leg.position.set(0.2 * side, 0, 0);
      const thigh = capsule(0.17, 0.3, pants); thigh.position.y = -0.24;
      const knee = new THREE.Group(); knee.position.y = -0.5;
      const shin = capsule(0.15, 0.22, pants); shin.position.y = -0.18;
      const foot = new THREE.Group(); foot.position.y = -0.38;
      const shoeM = sphere(0.19, shoe); shoeM.scale.set(1, 0.7, 1.45); shoeM.position.set(0, -0.02, 0.08);
      const soleM = sphere(0.19, sole); soleM.scale.set(1.02, 0.25, 1.47); soleM.position.set(0, -0.1, 0.08);
      foot.add(shoeM, soleM);
      knee.add(shin, foot);
      leg.add(thigh, knee);
      this.hips.add(leg);
      this.legs.push({ leg, knee, foot });
    }
    // 体
    this.spine = new THREE.Group();
    this.spine.position.y = 0.05;
    this.hips.add(this.spine);
    const torso = capsule(0.42, 0.42, hoodie);
    torso.position.y = 0.42;
    torso.scale.set(1, 1, 0.82);
    this.spine.add(torso);
    const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.2, 0.06), hoodieDark);
    pocket.position.set(0, 0.22, 0.33);
    pocket.rotation.x = -0.15;
    this.spine.add(pocket);
    const hood = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.12, 10, 24), hoodieDark);
    hood.position.set(0, 0.82, -0.12);
    hood.rotation.x = Math.PI / 2 + 0.3;
    hood.castShadow = true;
    this.spine.add(hood);
    for (const side of [1, -1]) {
      const str = capsule(0.025, 0.2, shoe); str.position.set(0.09 * side, 0.62, 0.34); str.rotation.x = 0.15;
      this.spine.add(str);
    }
    // 頭
    this.neck = new THREE.Group();
    this.neck.position.y = 0.85;
    this.spine.add(this.neck);
    this.head = new THREE.Group();
    this.head.position.y = 0.6;
    this.neck.add(this.head);
    const skull = sphere(0.72, this.skinMat, 32, 24);
    skull.scale.set(1.04, 0.96, 0.98);
    this.head.add(skull);
    for (const side of [1, -1]) {
      const ear = sphere(0.13, this.skinMat); ear.position.set(0.73 * side, -0.02, 0); ear.scale.set(0.6, 1, 0.9);
      this.head.add(ear);
    }
    // 顔
    this.faceCanvas = document.createElement('canvas');
    this.faceCanvas.width = this.faceCanvas.height = 512;
    this.faceCtx = this.faceCanvas.getContext('2d');
    this.faceTex = new THREE.CanvasTexture(this.faceCanvas);
    this.faceTex.colorSpace = THREE.SRGBColorSpace;
    this.faceTex.anisotropy = 4;
    const faceGeo = new THREE.SphereGeometry(0.728, 40, 30, Math.PI / 2 - 1.05, 2.1, 0.75, 1.4);
    const face = new THREE.Mesh(faceGeo, new THREE.MeshStandardMaterial({ map: this.faceTex, transparent: true, roughness: 0.7, depthWrite: false }));
    face.scale.set(1.04, 0.96, 0.98);
    face.renderOrder = 2;
    this.head.add(face);
    // 髪
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.78, 32, 20, 0, Math.PI * 2, 0, 1.45), hair);
    cap.position.set(0, 0.03, -0.03);
    cap.rotation.x = -0.35;
    cap.castShadow = true;
    this.head.add(cap);
    const back = sphere(0.72, hair); back.position.set(0, 0.05, -0.2); back.scale.set(1.05, 0.95, 0.9);
    this.head.add(back);
    // 前髪
    for (let i = -3; i <= 3; i++) {
      const b = sphere(0.2, hair, 12, 10);
      b.scale.set(0.95, 1.25, 0.55);
      const a = i * 0.27;
      b.position.set(Math.sin(a) * 0.66, 0.44 - Math.abs(i) * 0.03, Math.cos(a) * 0.58);
      b.rotation.set(-0.5, a, i * -0.12);
      this.head.add(b);
    }
    for (const side of [1, -1]) {
      const s = sphere(0.2, hair, 12, 10); s.scale.set(0.7, 1.7, 0.7); s.position.set(0.7 * side, -0.05, 0.1);
      this.head.add(s);
    }
    // アホ毛
    this.ahoge = new THREE.Group();
    this.ahoge.position.set(0.05, 0.78, 0.05);
    const strand = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.035, 6, 16, Math.PI * 1.2), hair);
    strand.position.set(0.12, 0.08, 0);
    strand.rotation.z = -0.6;
    this.ahoge.add(strand);
    this.head.add(this.ahoge);
    // 怒りでとがる髪
    this.spikes = new THREE.Group();
    for (let i = 0; i < 7; i++) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.5, 8), hair);
      const a = (i / 6 - 0.5) * 2.2;
      cone.position.set(Math.sin(a) * 0.55, 0.62 + Math.cos(a) * 0.12, -0.1);
      cone.rotation.z = -a * 0.8;
      cone.castShadow = true;
      this.spikes.add(cone);
    }
    this.spikes.scale.setScalar(0.001);
    this.head.add(this.spikes);

    // 腕
    this.arms = [];
    for (const side of [1, -1]) {
      const shoulder = new THREE.Group();
      shoulder.position.set(0.5 * side, 0.7, 0);
      const upper = capsule(0.13, 0.3, hoodie); upper.position.y = -0.22;
      const elbow = new THREE.Group(); elbow.position.y = -0.46;
      const fore = capsule(0.12, 0.26, hoodie); fore.position.y = -0.2;
      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.035, 6, 14), hoodieDark); cuff.rotation.x = Math.PI / 2; cuff.position.y = -0.38;
      const hand = new THREE.Group(); hand.position.y = -0.46;
      const palm = sphere(0.14, this.skinMat); palm.scale.set(1, 1.1, 0.8);
      hand.add(palm);
      elbow.add(fore, cuff, hand);
      shoulder.add(upper, elbow);
      this.spine.add(shoulder);
      this.arms.push({ side, shoulder, elbow, hand, target: new THREE.Vector3(0.62 * side, -0.1, 0.1), cur: new THREE.Vector3(0.62 * side, -0.1, 0.1) });
    }

    // イヤホン（耳に着けているとき）
    this.wornBuds = new THREE.Group();
    const bw = mat('#f7f7f4', { roughness: 0.3 });
    this.budMat = bw;
    for (const side of [1, -1]) {
      const b = new THREE.Group();
      const h = sphere(0.1, bw); b.add(h);
      const st = capsule(0.035, 0.18, bw); st.position.y = -0.14; b.add(st);
      b.position.set(0.78 * side, -0.04, 0.05);
      this.wornBuds.add(b);
    }
    this.head.add(this.wornBuds);
    this.wornCable = new THREE.Mesh(new THREE.BufferGeometry(), bw);
    this.wornCable.castShadow = true;
    this.root.add(this.wornCable);
    this.wornCable.visible = false;

    // 吹き出し（スプライト）
    this.emotes = [];
    this.emoteGroup = new THREE.Group();
    this.root.add(this.emoteGroup);

    this.face = null;
    this.setFace('neutral');
    this.blinkT = 2;
    this.blinking = false;
    this.redness = 0;
    this.targetRed = 0;
    this.spikeAmt = 0;
    this.t = 0;
    this.headRot = new THREE.Euler();
    this.headTarget = new THREE.Euler();
    this.spineTarget = new THREE.Euler();
    this.shake = 0;
    this.bob = 0;          // 頭を振るリズム（拍/秒）
    this.tap = 0;          // 足ぶみの強さ
    this.stomp = 0;
    this.jitter = 0;
    this._v = new THREE.Vector3();
  }

  /** 着けているイヤホンの色（イヤホンの種類） */
  setEarphoneLook(look) {
    this.budMat.color.set(look.weave ? look.color : look.bud ?? look.color);
    this.budMat.metalness = look.metalness ?? 0;
    this.budMat.roughness = Math.min(0.5, look.roughness ?? 0.3);
  }

  setFace(name) {
    if (this.face === name) return;
    this.face = name;
    this.redrawFace();
  }

  redrawFace() {
    drawFace(this.faceCtx, FACES[this.face] || FACES.neutral, this.blinking);
    this.faceTex.needsUpdate = true;
  }

  /** 手の位置（体の座標）を指定する */
  setHands(l, r) {
    if (l) this.arms[0].target.set(...l);
    if (r) this.arms[1].target.set(...r);
  }

  setHead(x = 0, y = 0, z = 0) { this.headTarget.set(x, y, z); }
  setSpine(x = 0, y = 0, z = 0) { this.spineTarget.set(x, y, z); }

  /** 体の座標の点を世界座標に */
  spineToWorld(v, out = new THREE.Vector3()) {
    this.spine.updateWorldMatrix(true, false);
    return out.copy(v).applyMatrix4(this.spine.matrixWorld);
  }

  handWorld(i, out = new THREE.Vector3()) {
    this.arms[i].hand.updateWorldMatrix(true, false);
    return out.setFromMatrixPosition(this.arms[i].hand.matrixWorld);
  }

  headWorld(out = new THREE.Vector3()) {
    this.head.updateWorldMatrix(true, false);
    return out.setFromMatrixPosition(this.head.matrixWorld);
  }

  /** 吹き出しの記号を出す */
  emote(kind, { life = 1.4, size = 0.55, offset = [0.7, 0.85, 0.2], rise = 0.25, drift = [0, 0] } = {}) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: emoteTex(kind), transparent: true, depthWrite: false }));
    sp.renderOrder = 5;
    const hp = this.headWorld();
    this.root.worldToLocal(hp);
    sp.position.set(hp.x + offset[0], hp.y + offset[1], hp.z + offset[2]);
    sp.scale.setScalar(0.01);
    this.emoteGroup.add(sp);
    this.emotes.push({ sp, life, age: 0, size, rise, drift });
  }

  solveArm(arm, dt) {
    const k = 1 - Math.exp(-dt * 12);
    arm.cur.lerp(arm.target, k);
    const T = this._v.copy(arm.cur);
    if (this.jitter > 0) T.add(new THREE.Vector3((Math.random() - 0.5) * this.jitter, (Math.random() - 0.5) * this.jitter, (Math.random() - 0.5) * this.jitter));
    const S = arm.shoulder.position;
    const a = 0.46, b = 0.46;
    const d0 = new THREE.Vector3().subVectors(T, S);
    let d = d0.length();
    d = Math.max(0.15, Math.min(a + b - 0.002, d));
    const dir = d0.normalize();
    const cosA = (a * a + d * d - b * b) / (2 * a * d);
    const alpha = Math.acos(Math.max(-1, Math.min(1, cosA)));
    // ひじの向き：外・うしろ・下
    const pole = new THREE.Vector3(0.9 * arm.side, -0.7, -0.8);
    const n = pole.sub(dir.clone().multiplyScalar(pole.dot(dir)));
    if (n.lengthSq() < 1e-6) n.set(arm.side, 0, 0);
    n.normalize();
    const u = dir.clone().multiplyScalar(Math.cos(alpha)).add(n.multiplyScalar(Math.sin(alpha))).normalize();
    const E = S.clone().add(u.clone().multiplyScalar(a));
    const T2 = S.clone().add(dir.clone().multiplyScalar(d));
    const f = T2.sub(E).normalize();
    arm.shoulder.quaternion.setFromUnitVectors(DOWN, u);
    const fl = f.applyQuaternion(arm.shoulder.quaternion.clone().invert());
    arm.elbow.quaternion.setFromUnitVectors(DOWN, fl);
  }

  /** 着けているイヤホンのケーブル（耳 → 胸の分岐 → ポケット） */
  updateWornCable(fromHands = false) {
    if (!this.wornCable.visible) return;
    this.root.updateWorldMatrix(true, true);
    const inv = this.root.matrixWorld.clone().invert();
    const toLocal = (v) => v.applyMatrix4(inv);
    const ends = [];
    if (fromHands) {
      ends.push(toLocal(this.handWorld(0)), toLocal(this.handWorld(1)));
    } else {
      for (const b of this.wornBuds.children) { b.updateWorldMatrix(true, false); ends.push(toLocal(new THREE.Vector3(0, -0.2, 0).applyMatrix4(b.matrixWorld))); }
    }
    const split = toLocal(this.spineToWorld(new THREE.Vector3(0, 0.62, 0.42)));
    const pocket = toLocal(this.spineToWorld(new THREE.Vector3(0.1, 0.24, 0.38)));
    const curve = new THREE.CatmullRomCurve3([
      ends[0], ends[0].clone().lerp(split, 0.5).add(new THREE.Vector3(0, -0.15, 0.12)), split,
      split.clone().lerp(pocket, 0.5).add(new THREE.Vector3(0.08, 0, 0.08)), pocket,
    ]);
    const curve2 = new THREE.CatmullRomCurve3([ends[1], ends[1].clone().lerp(split, 0.5).add(new THREE.Vector3(0, -0.15, 0.12)), split]);
    const g1 = new THREE.TubeGeometry(curve, 40, 0.022, 6);
    const g2 = new THREE.TubeGeometry(curve2, 20, 0.022, 6);
    const merged = mergeTubes(g1, g2);
    this.wornCable.geometry.dispose();
    this.wornCable.geometry = merged;
    g1.dispose(); g2.dispose();
  }

  update(dt) {
    this.t += dt;
    const t = this.t;
    // まばたき
    this.blinkT -= dt;
    if (this.blinkT <= 0) {
      if (!this.blinking) { this.blinking = true; this.blinkT = 0.12; }
      else { this.blinking = false; this.blinkT = 1.8 + Math.random() * 2.5; }
      this.redrawFace();
    }
    // 頭と体
    const k = 1 - Math.exp(-dt * 8);
    const bobA = this.bob > 0 ? Math.sin(t * Math.PI * 2 * this.bob) : 0;
    this.headRot.x += (this.headTarget.x + bobA * 0.12 - this.headRot.x) * k;
    this.headRot.y += (this.headTarget.y - this.headRot.y) * k;
    this.headRot.z += (this.headTarget.z + (this.bob > 0 ? Math.sin(t * Math.PI * this.bob) * 0.08 : 0) - this.headRot.z) * k;
    const sh = this.shake;
    this.head.rotation.set(this.headRot.x + (Math.random() - 0.5) * sh * 0.1, this.headRot.y + (Math.random() - 0.5) * sh * 0.15, this.headRot.z + (Math.random() - 0.5) * sh * 0.1);
    this.spine.rotation.x += (this.spineTarget.x - this.spine.rotation.x) * k;
    this.spine.rotation.y += (this.spineTarget.y - this.spine.rotation.y) * k;
    this.spine.rotation.z += (this.spineTarget.z - this.spine.rotation.z) * k;
    const breathe = 1 + Math.sin(t * 2.2) * 0.012;
    this.spine.scale.set(1, breathe, 1);
    this.hips.position.x = (Math.random() - 0.5) * sh * 0.05;
    this.hips.position.y = 0.92 + (this.bob > 0 ? Math.abs(bobA) * 0.03 : 0) - this.stompDip();
    // 足ぶみ
    const tapA = this.tap > 0 ? Math.max(0, Math.sin(t * 14)) * this.tap : 0;
    this.legs[1].foot.rotation.x = -tapA * 0.5;
    const st = this.stomp > 0 ? Math.max(0, Math.sin(t * 9)) * this.stomp : 0;
    const st2 = this.stomp > 0 ? Math.max(0, -Math.sin(t * 9)) * this.stomp : 0;
    this.legs[0].leg.rotation.x = -st * 0.6; this.legs[0].knee.rotation.x = st * 1.0;
    this.legs[1].leg.rotation.x = -st2 * 0.6; this.legs[1].knee.rotation.x = st2 * 1.0;
    // 腕
    for (const a of this.arms) this.solveArm(a, dt);
    // 顔の赤さ・とがった髪
    this.redness += (this.targetRed - this.redness) * (1 - Math.exp(-dt * 3));
    this.skinMat.color.copy(SKIN).lerp(SKIN_RED, this.redness * 0.75);
    const sk = this.spikeAmt;
    const cur = this.spikes.scale.x;
    this.spikes.scale.setScalar(Math.max(0.001, cur + (sk - cur) * (1 - Math.exp(-dt * 6))));
    this.ahoge.rotation.z = Math.sin(t * 3) * 0.15 + (this.bob > 0 ? bobA * 0.3 : 0);
    // 吹き出し
    for (let i = this.emotes.length - 1; i >= 0; i--) {
      const e = this.emotes[i];
      e.age += dt;
      const p = e.age / e.life;
      const pop = Math.min(1, e.age / 0.15);
      const s = e.size * (pop < 1 ? pop * 1.2 : 1 + Math.sin(e.age * 8) * 0.04);
      e.sp.scale.setScalar(s);
      e.sp.position.y += e.rise * dt;
      e.sp.position.x += e.drift[0] * dt;
      e.sp.position.z += e.drift[1] * dt;
      e.sp.material.opacity = p > 0.7 ? Math.max(0, 1 - (p - 0.7) / 0.3) : 1;
      if (p >= 1) { this.emoteGroup.remove(e.sp); e.sp.material.dispose(); this.emotes.splice(i, 1); }
    }
  }

  stompDip() { return this.stomp > 0 ? Math.abs(Math.sin(this.t * 9)) * 0.04 * this.stomp : 0; }
}

function mergeTubes(a, b) {
  const g = new THREE.BufferGeometry();
  const pa = a.attributes.position.array, pb = b.attributes.position.array;
  const na = a.attributes.normal.array, nb = b.attributes.normal.array;
  const pos = new Float32Array(pa.length + pb.length); pos.set(pa); pos.set(pb, pa.length);
  const nor = new Float32Array(na.length + nb.length); nor.set(na); nor.set(nb, na.length);
  const ia = a.index.array, ib = b.index.array, off = pa.length / 3;
  const idx = new Uint32Array(ia.length + ib.length); idx.set(ia); for (let i = 0; i < ib.length; i++) idx[ia.length + i] = ib[i] + off;
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}
