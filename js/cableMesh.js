/*
 * ケーブルの見た目：粒子の位置からなめらかなチューブを毎フレーム組み直す。
 * イヤホン本体（L・R）、分岐、ジャックも付ける。
 * イヤホンの種類で、色・布の編み目・平たいケーブル（きしめん）・カールコードを描き分ける。
 */
import * as THREE from '../lib/three.module.min.js';
import { earphone } from './earphones.js';

const RADIAL = 8;
const UP = [0, 1, 0];

class Tube {
  /** shape: { flat, curl } */
  constructor(count, radius, material, shape = {}) {
    const SUB = shape.curl ? 18 : 3;
    this.SUB = SUB;
    this.shape = shape;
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
        uv[(i * (RADIAL + 1) + j) * 2] = i / SUB;   // ケーブルの長さ 1 で 1（布の編み目の向きをそろえる）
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
    this.helix = shape.curl ? new Float32Array(this.m * 3) : null;
    this.prevN = [[1, 0, 0], [1, 0, 0]];   // 前のフレームの枠（中心線用・らせん用）
  }

  /** src: 粒子の位置の配列、ids: 使う粒子の番号 */
  update(src, ids) {
    const { pts, m, SUB } = this;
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

    if (this.helix) {
      // カールコード：中心線のまわりをらせんに回る細い線
      const H = this.helix, coil = this.radius * 1.15, perTurn = 6;
      this.frames(pts, (i, cx, cy, cz, nx, ny, nz, bx, by, bz) => {
        const a = (i / perTurn) * Math.PI * 2, c = Math.cos(a) * coil, s = Math.sin(a) * coil;
        H[i * 3] = cx + nx * c + bx * s; H[i * 3 + 1] = cy + ny * c + by * s; H[i * 3 + 2] = cz + nz * c + bz * s;
      }, false, 0);
      this.rings(H, this.radius * 0.42, this.radius * 0.42, false, 1);
    } else if (this.shape.flat) this.rings(pts, this.radius * 1.6, this.radius * 0.42, true);
    else this.rings(pts, this.radius, this.radius, false);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.normal.needsUpdate = true;
  }

  /** 平行移動の枠（接線に直交する N・B）を順に渡す。flat なら N をできるだけ水平にする */
  frames(pts, fn, flat = false, slot = 0) {
    const m = this.m, pn = this.prevN[slot];
    let nx = pn[0], ny = pn[1], nz = pn[2];
    for (let i = 0; i < m; i++) {
      const a = Math.max(0, i - 1), b = Math.min(m - 1, i + 1);
      let tx = pts[b * 3] - pts[a * 3], ty = pts[b * 3 + 1] - pts[a * 3 + 1], tz = pts[b * 3 + 2] - pts[a * 3 + 2];
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl; ty /= tl; tz /= tl;
      if (flat) {
        // 平たいケーブル：幅の向き = 接線 × 上（寝かせて置いたリボン）
        const hx = ty * UP[2] - tz * UP[1], hy = tz * UP[0] - tx * UP[2], hz = tx * UP[1] - ty * UP[0];
        const hl = Math.hypot(hx, hy, hz);
        if (hl > 0.25) {
          let fx = hx / hl, fy = hy / hl, fz = hz / hl;
          if (fx * nx + fy * ny + fz * nz < 0) { fx = -fx; fy = -fy; fz = -fz; }
          nx = fx; ny = fy; nz = fz;
        }
      }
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
      if (i === 0 && !flat) this.prevN[slot] = [nx, ny, nz];
      const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx;
      fn(i, pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2], nx, ny, nz, bx, by, bz);
    }
  }

  /** 断面（楕円：N 向きに ra、B 向きに rb）のリングを並べる */
  rings(pts, ra, rb, flat, slot = 0) {
    this.frames(pts, (i, cx, cy, cz, nx, ny, nz, bx, by, bz) => {
      for (let j = 0; j <= RADIAL; j++) {
        const ang = (j / RADIAL) * Math.PI * 2, c = Math.cos(ang), s = Math.sin(ang);
        const ox = nx * c * ra + bx * s * rb, oy = ny * c * ra + by * s * rb, oz = nz * c * ra + bz * s * rb;
        let mx = nx * c / ra + bx * s / rb, my = ny * c / ra + by * s / rb, mz = nz * c / ra + bz * s / rb;
        const ml = Math.hypot(mx, my, mz) || 1;
        mx /= ml; my /= ml; mz /= ml;
        const v = (i * (RADIAL + 1) + j) * 3;
        this.pos[v] = cx + ox; this.pos[v + 1] = cy + oy; this.pos[v + 2] = cz + oz;
        this.nor[v] = mx; this.nor[v + 1] = my; this.nor[v + 2] = mz;
      }
    }, flat, slot);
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

/** 布の編み目（ななめの 2 方向の糸） */
function weaveTexture(base, dark) {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, 64, 64);
  g.strokeStyle = dark; g.lineWidth = 5;
  for (let k = -64; k < 128; k += 16) {
    g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 64, 64); g.stroke();
  }
  g.globalAlpha = 0.45;
  for (let k = -64; k < 128; k += 16) {
    g.beginPath(); g.moveTo(k + 64, 0); g.lineTo(k, 64); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 1);
  t.anisotropy = 4;
  return t;
}

/** イヤホンの種類の見た目（色・材質）。character.js の着けているイヤホンにも使う */
export function lookOf(type) {
  const L = earphone(type).look;
  return { color: L.color, roughness: L.roughness ?? 0.38, metalness: L.metalness ?? 0, bud: L.bud ?? L.color, ...L };
}

export class CableMesh {
  /** type: イヤホンの種類（cable.type があればそれ） */
  constructor(cable, { radius = 0.13, type } = {}) {
    this.cable = cable;
    this.group = new THREE.Group();
    const look = lookOf(type ?? cable.type ?? 'std');
    this.look = look;
    radius *= look.thick ?? 1;
    const color = look.color;
    const mat = new THREE.MeshStandardMaterial({
      color: look.weave ? '#ffffff' : color, roughness: look.roughness, metalness: look.metalness,
      map: look.weave ? weaveTexture(color, look.weave) : null,
      emissive: look.metalness > 0.5 ? '#3a2a00' : '#000000',
    });
    this.mat = mat;
    const shape = { flat: !!look.flat, curl: !!look.curl };
    this.tubes = [
      { tube: new Tube(cable.mainIdx.length, radius, mat, shape), ids: cable.mainIdx },
      { tube: new Tube(cable.lIdx.length, radius * 0.92, mat, shape), ids: cable.lIdx },
      { tube: new Tube(cable.rIdx.length, radius * 0.92, mat, shape), ids: cable.rIdx },
    ];
    for (const t of this.tubes) this.group.add(t.tube.mesh);

    const white = new THREE.MeshStandardMaterial({
      color: look.bud, roughness: Math.min(0.5, look.roughness), metalness: look.metalness,
      emissive: look.metalness > 0.5 ? '#3a2a00' : '#000000',
    });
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
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 0.9, 14), white);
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
    const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.15, 0.95, 18), white);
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
    this.splitter = shadowy(new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.17, 0.6, 16), white));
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
