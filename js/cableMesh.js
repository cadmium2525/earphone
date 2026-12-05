/*
 * ケーブルの見た目：粒子の位置からなめらかなチューブを毎フレーム組み直す。
 * イヤホン本体（L・R）、分岐、ジャックも付ける。
 */
import * as THREE from '../lib/three.module.min.js';

const RADIAL = 8;
const SUB = 3;

class Tube {
  constructor(count, radius, material) {
    this.count = count;                    // 元の点の数
    this.m = (count - 1) * SUB + 1;        // なめらかにした点の数
    this.radius = radius;
    const nv = this.m * (RADIAL + 1);
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(nv * 3);
    this.nor = new Float32Array(nv * 3);
    const uv = new Float32Array(nv * 2);
    const idx = [];
    for (let i = 0; i < this.m; i++) {
      for (let j = 0; j <= RADIAL; j++) {
        uv[(i * (RADIAL + 1) + j) * 2] = i / (this.m - 1);
        uv[(i * (RADIAL + 1) + j) * 2 + 1] = j / RADIAL;
        if (i < this.m - 1 && j < RADIAL) {
          const a = i * (RADIAL + 1) + j, b = a + RADIAL + 1;
          idx.push(a, a + 1, b, b, a + 1, b + 1);
        }
      }
    }
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    this.geo = geo;
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.pts = new Float32Array(this.m * 3);
    this.prevN = [1, 0, 0];
  }

  /** src: 粒子の位置の配列、ids: 使う粒子の番号 */
  update(src, ids) {
    const { pts, m } = this;
    const n = ids.length;
    const P = (k) => { k = Math.max(0, Math.min(n - 1, k)); const o = ids[k] * 3; return [src[o], src[o + 1], src[o + 2]]; };
    // Catmull-Rom で補間
    let w = 0;
    for (let k = 0; k < n - 1; k++) {
      const p0 = P(k - 1), p1 = P(k), p2 = P(k + 1), p3 = P(k + 2);
      for (let s = 0; s < SUB; s++) {
        const t = s / SUB, t2 = t * t, t3 = t2 * t;
        for (let a = 0; a < 3; a++) {
          pts[w * 3 + a] = 0.5 * (2 * p1[a] + (-p0[a] + p2[a]) * t + (2 * p0[a] - 5 * p1[a] + 4 * p2[a] - p3[a]) * t2 + (-p0[a] + 3 * p1[a] - 3 * p2[a] + p3[a]) * t3);
        }
        w++;
      }
    }
    const last = P(n - 1);
    pts[w * 3] = last[0]; pts[w * 3 + 1] = last[1]; pts[w * 3 + 2] = last[2];

    // 平行移動の枠でリングを作る
    let nx = this.prevN[0], ny = this.prevN[1], nz = this.prevN[2];
    const r = this.radius;
    for (let i = 0; i < m; i++) {
      const a = Math.max(0, i - 1), b = Math.min(m - 1, i + 1);
      let tx = pts[b * 3] - pts[a * 3], ty = pts[b * 3 + 1] - pts[a * 3 + 1], tz = pts[b * 3 + 2] - pts[a * 3 + 2];
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl; ty /= tl; tz /= tl;
      // 法線を接線に直交させる
      let d = nx * tx + ny * ty + nz * tz;
      nx -= d * tx; ny -= d * ty; nz -= d * tz;
      let nl = Math.hypot(nx, ny, nz);
      if (nl < 1e-4) {
        // 接線と平行になったら作り直す
        if (Math.abs(ty) < 0.9) { nx = -tz; ny = 0; nz = tx; } else { nx = 1; ny = 0; nz = 0; }
        d = nx * tx + ny * ty + nz * tz; nx -= d * tx; ny -= d * ty; nz -= d * tz;
        nl = Math.hypot(nx, ny, nz);
      }
      nx /= nl; ny /= nl; nz /= nl;
      if (i === 0) this.prevN = [nx, ny, nz];
      const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx;
      const cx = pts[i * 3], cy = pts[i * 3 + 1], cz = pts[i * 3 + 2];
      for (let j = 0; j <= RADIAL; j++) {
        const ang = (j / RADIAL) * Math.PI * 2, c = Math.cos(ang), s = Math.sin(ang);
        const ox = nx * c + bx * s, oy = ny * c + by * s, oz = nz * c + bz * s;
        const v = (i * (RADIAL + 1) + j) * 3;
        this.pos[v] = cx + ox * r; this.pos[v + 1] = cy + oy * r; this.pos[v + 2] = cz + oz * r;
        this.nor[v] = ox; this.nor[v + 1] = oy; this.nor[v + 2] = oz;
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.normal.needsUpdate = true;
  }
}

function lettering(text, color) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = color;
  g.beginPath(); g.arc(32, 32, 30, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#fff';
  g.font = 'bold 40px system-ui, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 32, 35);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class CableMesh {
  constructor(cable, { radius = 0.27, color = 0xf7f7f4, highlight = false } = {}) {
    this.cable = cable;
    this.group = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.38, metalness: 0.0 });
    this.mat = mat;
    this.tubes = [
      { tube: new Tube(cable.mainIdx.length, radius, mat), ids: cable.mainIdx },
      { tube: new Tube(cable.lIdx.length, radius * 0.92, mat), ids: cable.lIdx },
      { tube: new Tube(cable.rIdx.length, radius * 0.92, mat), ids: cable.rIdx },
    ];
    for (const t of this.tubes) this.group.add(t.tube.mesh);

    const white = new THREE.MeshStandardMaterial({ color, roughness: 0.3 });
    const grille = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.6, metalness: 0.3 });
    const metal = new THREE.MeshStandardMaterial({ color: 0xd9dde3, roughness: 0.18, metalness: 1.0 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.5 });
    const shadowy = (o) => { o.traverse((x) => { if (x.isMesh) { x.castShadow = true; x.receiveShadow = true; } }); return o; };

    // イヤホン本体
    const makeBud = (label, ringColor) => {
      const g = new THREE.Group();
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.56, 24, 16), white);
      head.scale.set(1, 0.92, 1.05);
      head.position.y = 0.42;
      g.add(head);
      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 0.32, 18), grille);
      nozzle.rotation.x = Math.PI / 2;
      nozzle.position.set(0, 0.48, 0.5);
      g.add(nozzle);
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.22, 0.9, 14), white);
      stem.position.y = -0.1;
      g.add(stem);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.06, 8, 20), new THREE.MeshStandardMaterial({ color: ringColor, roughness: 0.4 }));
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.1;
      g.add(ring);
      const tag = new THREE.Mesh(new THREE.CircleGeometry(0.2, 20), new THREE.MeshBasicMaterial({ map: lettering(label, ringColor), transparent: true }));
      tag.position.set(0, 0.42, -0.58);
      tag.rotation.y = Math.PI;
      g.add(tag);
      return shadowy(g);
    };
    this.budL = makeBud('L', '#3d7bff');
    this.budR = makeBud('R', '#ff4d5e');
    // ジャック
    this.jack = new THREE.Group();
    const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.24, 0.95, 18), white);
    housing.position.y = 0.0;
    const plug = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.85, 14), metal);
    plug.position.y = 0.88;
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8), metal);
    tip.position.y = 1.31;
    this.jack.add(housing, plug, tip);
    for (const y of [0.7, 0.98]) {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.05, 14), dark);
      band.position.y = y;
      this.jack.add(band);
    }
    shadowy(this.jack);
    // 分岐
    this.splitter = shadowy(new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.26, 0.75, 16), white));
    this.group.add(this.budL, this.budR, this.jack, this.splitter);
    this._v = new THREE.Vector3();
    this._d = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
  }

  orient(obj, at, from, offset = 0) {
    const p = this.cable.p;
    this._d.set(p[at * 3] - p[from * 3], p[at * 3 + 1] - p[from * 3 + 1], p[at * 3 + 2] - p[from * 3 + 2]);
    const l = this._d.length();
    if (l > 1e-6) this._d.divideScalar(l); else this._d.set(0, 1, 0);
    obj.quaternion.setFromUnitVectors(this._up, this._d);
    obj.position.set(p[at * 3] + this._d.x * offset, p[at * 3 + 1] + this._d.y * offset, p[at * 3 + 2] + this._d.z * offset);
  }

  update() {
    const c = this.cable;
    for (const t of this.tubes) t.tube.update(c.p, t.ids);
    const L = c.lIdx, R = c.rIdx, M = c.mainIdx;
    this.orient(this.budL, c.budL, L[L.length - 2], 0.15);
    this.orient(this.budR, c.budR, R[R.length - 2], 0.15);
    this.orient(this.jack, c.jack, M[1], 0.2);
    this.orient(this.splitter, c.split, M[M.length - 2], -0.1);
  }
}
