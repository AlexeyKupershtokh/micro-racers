"use strict";
/* =====================================================================
   MICRO RACERS — процедурный звук WebAudio. Без аудиофайлов.
   В node-тестах window.AudioContext отсутствует — все методы guarded.
   ===================================================================== */
const Snd = {
  ac: null, master: null, muted: false, noiseBuf: null,
  engOsc: null, engOsc2: null, engGain: null, engFilter: null,
  musicTimer: 0, musicStep: 0, skidSrc: null, skidGain: null,
  init() {
    if (this.ac) { if (this.ac.state === 'suspended') this.ac.resume(); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ac = new AC();
      this.master = this.ac.createGain();
      this.master.gain.value = 0.55;
      this.master.connect(this.ac.destination);
      const len = this.ac.sampleRate * 1.2;
      this.noiseBuf = this.ac.createBuffer(1, len, this.ac.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      // двигатель игрока
      this.engOsc = this.ac.createOscillator(); this.engOsc.type = 'sawtooth';
      this.engOsc2 = this.ac.createOscillator(); this.engOsc2.type = 'square';
      this.engFilter = this.ac.createBiquadFilter(); this.engFilter.type = 'lowpass';
      this.engFilter.frequency.value = 400;
      this.engGain = this.ac.createGain(); this.engGain.gain.value = 0;
      this.engOsc.connect(this.engFilter); this.engOsc2.connect(this.engFilter);
      this.engFilter.connect(this.engGain); this.engGain.connect(this.master);
      this.engOsc.frequency.value = 50; this.engOsc2.frequency.value = 25;
      this.engOsc.start(); this.engOsc2.start();
      // шум юза
      this.skidSrc = this.ac.createBufferSource(); this.skidSrc.buffer = this.noiseBuf;
      this.skidSrc.loop = true;
      const bp = this.ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.7;
      this.skidGain = this.ac.createGain(); this.skidGain.gain.value = 0;
      this.skidSrc.connect(bp); bp.connect(this.skidGain); this.skidGain.connect(this.master);
      this.skidSrc.start();
    } catch (e) { this.ac = null; }
  },
  toggleMute() { this.muted = !this.muted; if (this.master) this.master.gain.value = this.muted ? 0 : 0.55; },
  blip(freq, dur, type, vol, slide) {
    if (!this.ac || this.muted) return;
    try {
      const t = this.ac.currentTime;
      const o = this.ac.createOscillator(), g = this.ac.createGain();
      o.type = type || 'square'; o.frequency.setValueAtTime(freq, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
      g.gain.setValueAtTime(vol || 0.06, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
    } catch (e) {}
  },
  noise(dur, vol, freq, q) {
    if (!this.ac || this.muted) return;
    try {
      const t = this.ac.currentTime;
      const s = this.ac.createBufferSource(); s.buffer = this.noiseBuf;
      const f = this.ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq || 500; f.Q.value = q || 0.8;
      const g = this.ac.createGain(); g.gain.setValueAtTime(vol || 0.1, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      s.connect(f); f.connect(g); g.connect(this.master);
      s.start(t, Math.random()); s.stop(t + dur + 0.02);
    } catch (e) {}
  },
  shot() { this.blip(340 + Math.random() * 60, 0.06, 'square', 0.035, -260); },
  rocket() { this.noise(0.35, 0.08, 700, 0.5); this.blip(120, 0.3, 'sawtooth', 0.05, -60); },
  explode(big) {
    this.noise(big ? 0.7 : 0.4, big ? 0.22 : 0.12, big ? 180 : 320, 0.4);
    this.blip(big ? 55 : 80, big ? 0.5 : 0.3, 'sine', big ? 0.25 : 0.12, -30);
  },
  pickup() { this.blip(660, 0.07, 'sine', 0.07); setTimeout(() => this.blip(990, 0.09, 'sine', 0.07), 70); },
  lap() { this.blip(523, 0.09, 'triangle', 0.09); setTimeout(() => this.blip(784, 0.12, 'triangle', 0.09), 90); },
  count(go) { this.blip(go ? 880 : 440, go ? 0.4 : 0.15, 'triangle', 0.12); },
  shield() { this.blip(300, 0.3, 'sine', 0.06, +500); },
  boost() { this.noise(0.4, 0.06, 1200, 0.6); this.blip(200, 0.35, 'sawtooth', 0.05, +300); },
  engine(speedAbs, boost) {
    if (!this.ac) return;
    try {
      const f = 45 + speedAbs * 0.5 + (boost ? 40 : 0);
      this.engOsc.frequency.value = f;
      this.engOsc2.frequency.value = f * 0.5;
      this.engFilter.frequency.value = 250 + speedAbs * 2.2;
      this.engGain.gain.value = this.muted ? 0 : clamp(0.015 + speedAbs / 9000, 0, 0.05);
    } catch (e) {}
  },
  skid(amount) {
    if (!this.ac) return;
    try { this.skidGain.gain.value = this.muted ? 0 : clamp(amount * 0.0006, 0, 0.07); } catch (e) {}
  },
  // минимум: простой бас-секвенсор
  BASS: [110, 0, 110, 131, 0, 110, 165, 131],
  LEAD: [440, 0, 523, 0, 659, 0, 523, 587],
  music(dt) {
    if (!this.ac || this.muted) return;
    this.musicTimer -= dt;
    if (this.musicTimer <= 0) {
      this.musicTimer = 0.22;
      const s = this.musicStep % 8;
      const b = this.BASS[s]; if (b) this.blip(b, 0.18, 'triangle', 0.045);
      if (this.musicStep % 16 >= 8) { const l = this.LEAD[s]; if (l) this.blip(l * 2, 0.12, 'square', 0.018); }
      this.musicStep++;
    }
  }
};