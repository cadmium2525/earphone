/*
 * 音の再生（Web Audio）。BGM・効果音は「かなでる」で作った audio/*.mp3。
 * ループ曲は、ループ区間の頭に「次の周の頭」を 60ms だけ重ねた専用のバッファを作って、
 * つなぎ目でプツッとならないようにする（MP3 の頭の無音のずれにも左右されない）。
 */
export class Sound {
  constructor(base = 'audio/') {
    this.base = base;
    this.ctx = null;
    this.buffers = {};
    this.manifest = {};
    this.muted = false;
    try { this.muted = localStorage.getItem('earphone-muted') === '1'; } catch {}
    this.bgm = null;       // { name, src, gain }
    this.loaded = 0;
    this.total = 1;
    this.raw = {};
  }

  /** 先にファイルだけ読み込んでおく（AudioContext は操作のあとで作る） */
  async preload(onProgress) {
    try {
      this.manifest = await (await fetch(this.base + 'manifest.json')).json();
    } catch { this.manifest = {}; }
    const names = Object.keys(this.manifest);
    this.total = names.length || 1;
    await Promise.all(names.map(async (n) => {
      try {
        const r = await fetch(this.base + this.manifest[n].file);
        this.raw[n] = await r.arrayBuffer();
      } catch {}
      this.loaded++;
      onProgress?.(this.loaded / this.total);
    }));
  }

  /** 最初のタップで呼ぶ */
  async unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 1;
      this.master.connect(this.ctx.destination);
      this.bgmBus = this.ctx.createGain();
      this.bgmFilter = this.ctx.createBiquadFilter();
      this.bgmFilter.type = 'lowpass';
      this.bgmFilter.frequency.value = 20000;
      this.bgmFilter.Q.value = 0.7;
      this.bgmHp = this.ctx.createBiquadFilter();
      this.bgmHp.type = 'highpass';
      this.bgmHp.frequency.value = 10;
      this.bgmBus.connect(this.bgmFilter).connect(this.bgmHp).connect(this.master);
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.connect(this.master);
    }
    try { await this.ctx.resume(); } catch {}
    // 読み込み済みのファイルをデコード
    await Promise.all(Object.entries(this.raw).map(async ([n, ab]) => {
      if (this.buffers[n]) return;
      try {
        const buf = await new Promise((res, rej) => this.ctx.decodeAudioData(ab.slice(0), res, rej));
        const lp = this.manifest[n]?.loop;
        this.buffers[n] = lp ? this.makeLoop(buf, lp.start, lp.end) : buf;
      } catch {}
    }));
  }

  makeLoop(buf, start, end) {
    const sr = buf.sampleRate;
    const s = Math.round(start * sr), e = Math.round(end * sr), len = e - s;
    const X = Math.min(Math.round(0.06 * sr), buf.length - e);
    const out = this.ctx.createBuffer(buf.numberOfChannels, len, sr);
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const x = buf.getChannelData(c), y = out.getChannelData(c);
      y.set(x.subarray(s, e));
      for (let i = 0; i < X; i++) {
        const a = i / X;
        y[i] = x[s + i] * a + x[e + i] * (1 - a);
      }
    }
    return out;
  }

  get now() { return this.ctx ? this.ctx.currentTime : performance.now() / 1000; }

  setMuted(m) {
    this.muted = m;
    try { localStorage.setItem('earphone-muted', m ? '1' : '0'); } catch {}
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 1, this.ctx.currentTime, 0.05);
  }

  sfx(name, { gain = 1, rate = 1, pan = 0, delay = 0, dur = 0 } = {}) {
    const b = this.buffers[name];
    if (!b || !this.ctx) return null;
    const src = this.ctx.createBufferSource();
    src.buffer = b;
    src.playbackRate.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    let node = src.connect(g);
    if (pan && this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      node = node.connect(p);
    }
    node.connect(this.sfxBus);
    const t0 = this.ctx.currentTime + delay;
    if (dur > 0) {
      g.gain.setValueAtTime(gain, t0 + dur);
      g.gain.linearRampToValueAtTime(0.0001, t0 + dur + 0.03);
      src.start(t0, 0, dur + 0.05);
    } else src.start(t0);
    return { src, gain: g };
  }

  /** BGM を切り替える（fade 秒でクロスフェード） */
  playBgm(name, { gain = 0.6, fade = 0.6, offset = 0 } = {}) {
    if (!this.ctx) return;
    if (this.bgm && this.bgm.name === name) { this.bgm.gain.gain.setTargetAtTime(gain, this.ctx.currentTime, fade / 3); return; }
    this.stopBgm(fade);
    const b = this.buffers[name];
    if (!b) return;
    const src = this.ctx.createBufferSource();
    src.buffer = b;
    src.loop = !!this.manifest[name]?.loop;
    const g = this.ctx.createGain();
    g.gain.value = 0.0001;
    g.gain.setTargetAtTime(gain, this.ctx.currentTime, Math.max(0.01, fade / 3));
    src.connect(g).connect(this.bgmBus);
    src.start(this.ctx.currentTime, offset);
    this.bgm = { name, src, gain: g, started: this.ctx.currentTime - offset };
  }

  stopBgm(fade = 0.5) {
    if (!this.bgm || !this.ctx) return;
    const { src, gain } = this.bgm;
    const t = this.ctx.currentTime;
    gain.gain.cancelScheduledValues(t);
    gain.gain.setValueAtTime(gain.gain.value, t);
    gain.gain.linearRampToValueAtTime(0.0001, t + Math.max(0.02, fade));
    try { src.stop(t + fade + 0.05); } catch {}
    this.bgm = null;
  }

  /** イヤホンから音がもれているような、こもった音にする（0 = ふつう、1 = シャカシャカ） */
  setLeak(amount, time = 0.4) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.bgmFilter.frequency.setTargetAtTime(20000 * Math.pow(3500 / 20000, amount), t, time / 3);
    this.bgmHp.frequency.setTargetAtTime(10 + amount * 900, t, time / 3);
  }
}
