/*
 * 解く場面を短い動画にする（SNS 用）。
 * WebGL の画面と、時計・吹き出し・字幕（HTML の部分）を 1 枚のキャンバスに描き直して、
 * MediaRecorder で録画する。音は Web Audio の出口を分けて、いっしょに録る。
 * 録れない環境（MediaRecorder がない・captureStream がない）では、何もしない。
 */
export class Recorder {
  constructor(source, sound) {
    this.source = source;        // WebGL のキャンバス
    this.sound = sound;
    this.rec = null;
    this.chunks = [];
    this.canvas = null;
    this.overlay = null;
    this.mime = '';
  }

  static supported() {
    return typeof MediaRecorder !== 'undefined' && !!HTMLCanvasElement.prototype.captureStream && !!pickMime();
  }

  get recording() { return !!this.rec; }

  /** overlay(g, w, h, scale) で、HTML の部分を描く */
  start(overlay) {
    if (this.rec || !Recorder.supported()) return false;
    try {
      const sw = this.source.width, sh = this.source.height;
      const long = 960;
      const s = Math.min(1, long / Math.max(sw, sh));
      const c = document.createElement('canvas');
      // 動画のエンコーダーは偶数の大きさが安全
      c.width = Math.max(2, Math.round(sw * s / 2) * 2);
      c.height = Math.max(2, Math.round(sh * s / 2) * 2);
      this.canvas = c;
      this.g = c.getContext('2d');
      this.overlay = overlay;
      const stream = c.captureStream(30);
      const snd = this.sound;
      if (snd?.ctx && snd.master) {
        this.dest = snd.ctx.createMediaStreamDestination();
        snd.master.connect(this.dest);
        for (const t of this.dest.stream.getAudioTracks()) stream.addTrack(t);
      }
      this.mime = pickMime();
      this.chunks = [];
      this.rec = new MediaRecorder(stream, { mimeType: this.mime, videoBitsPerSecond: 2_500_000, audioBitsPerSecond: 128_000 });
      this.rec.ondataavailable = (e) => { if (e.data && e.data.size) this.chunks.push(e.data); };
      this.rec.start(500);
      this.frame();
      return true;
    } catch (e) {
      console.warn('録画できません', e);
      this.cleanup();
      return false;
    }
  }

  /** 毎フレーム、描画の直後に呼ぶ */
  frame() {
    if (!this.rec) return;
    const { g, canvas: c } = this;
    g.drawImage(this.source, 0, 0, c.width, c.height);
    this.overlay?.(g, c.width, c.height, c.width / this.source.clientWidth);
  }

  /** 録画を止めて、Blob を返す（録っていなければ null） */
  stop() {
    const rec = this.rec;
    if (!rec) return Promise.resolve(null);
    return new Promise((res) => {
      rec.onstop = () => {
        const blob = this.chunks.length ? new Blob(this.chunks, { type: this.mime.split(';')[0] }) : null;
        this.cleanup();
        res(blob);
      };
      try { rec.stop(); } catch { this.cleanup(); res(null); }
    });
  }

  cancel() {
    if (!this.rec) return;
    try { this.rec.onstop = null; this.rec.stop(); } catch {}
    this.cleanup();
  }

  cleanup() {
    if (this.dest && this.sound?.master) { try { this.sound.master.disconnect(this.dest); } catch {} }
    this.dest = null;
    this.rec = null;
    this.chunks = [];
  }

  /** 拡張子（mp4 か webm） */
  get ext() { return this.mime.includes('mp4') ? 'mp4' : 'webm'; }
}

function pickMime() {
  if (typeof MediaRecorder === 'undefined') return '';
  const list = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  return list.find((m) => { try { return MediaRecorder.isTypeSupported(m); } catch { return false; } }) || '';
}

/** 角丸の吹き出し・ラベルを描く小道具 */
export function roundBox(g, x, y, w, h, r, fill, stroke, lw) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fillStyle = fill;
  g.fill();
  if (stroke) { g.lineWidth = lw; g.strokeStyle = stroke; g.stroke(); }
}
