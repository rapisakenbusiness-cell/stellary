import type { Mood } from '../types/galaxy';

const SOUND_PREF_KEY = 'rant_galaxy_sound_v1';

export function loadSoundPreference(): boolean {
  try {
    const raw = localStorage.getItem(SOUND_PREF_KEY);
    if (raw === null) return true;
    return raw === '1';
  } catch {
    return true;
  }
}

export function saveSoundPreference(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_PREF_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
}

class UniverseAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private ambientStarted = false;
  private enabled = true;
  private noiseBuffer: AudioBuffer | null = null;

  constructor() {
    this.enabled = loadSoundPreference();
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.enabled ? 0.72 : 0;
      this.masterGain.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer) return this.noiseBuffer;
    const duration = 3;
    const sampleRate = ctx.sampleRate;
    const length = sampleRate * duration;
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.02 * white) / 1.02;
      data[i] = lastOut * 2.4;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  private startAmbient(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.ambientStarted) return;
    this.ambientStarted = true;

    const ambGain = ctx.createGain();
    ambGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    ambGain.connect(this.masterGain);
    this.ambientGain = ambGain;

    // 1. Soft low-pass cosmic wind (filtered brown noise)
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = this.getNoiseBuffer(ctx);
    noiseSrc.loop = true;

    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'lowpass';
    noiseFilter.frequency.value = 260;
    noiseFilter.Q.value = 1.4;

    const noiseLfo = ctx.createOscillator();
    noiseLfo.type = 'sine';
    noiseLfo.frequency.value = 0.065;
    const noiseLfoGain = ctx.createGain();
    noiseLfoGain.gain.value = 120;
    noiseLfo.connect(noiseLfoGain);
    noiseLfoGain.connect(noiseFilter.frequency);

    const noiseLevel = ctx.createGain();
    noiseLevel.gain.value = 0.22;

    noiseSrc.connect(noiseFilter);
    noiseFilter.connect(noiseLevel);
    noiseLevel.connect(ambGain);

    noiseSrc.start();
    noiseLfo.start();

    // 2. Warm evolving cosmic harmonic pad (A1 / E2 / B2 / E3)
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 420;
    padFilter.Q.value = 0.9;
    padFilter.connect(ambGain);

    const padLfo = ctx.createOscillator();
    padLfo.type = 'sine';
    padLfo.frequency.value = 0.045;
    const padLfoGain = ctx.createGain();
    padLfoGain.gain.value = 175;
    padLfo.connect(padLfoGain);
    padLfoGain.connect(padFilter.frequency);
    padLfo.start();

    const voices: Array<{ freq: number; type: OscillatorType; gain: number; detune: number }> = [
      { freq: 55, type: 'sine', gain: 0.14, detune: -3 },
      { freq: 82.41, type: 'triangle', gain: 0.055, detune: 4 },
      { freq: 123.47, type: 'sine', gain: 0.045, detune: -5 },
      { freq: 164.81, type: 'sine', gain: 0.032, detune: 6 },
    ];

    voices.forEach((v) => {
      const osc = ctx.createOscillator();
      osc.type = v.type;
      osc.frequency.value = v.freq;
      osc.detune.value = v.detune;
      const g = ctx.createGain();
      g.gain.value = v.gain;
      osc.connect(g);
      g.connect(padFilter);
      osc.start();
    });

    // Gentle fade-in to avoid abrupt pop
    ambGain.gain.linearRampToValueAtTime(this.enabled ? 0.52 : 0.0001, ctx.currentTime + 2.2);
  }

  public unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    if (this.enabled) {
      this.startAmbient();
      if (this.ambientGain && this.masterGain) {
        this.masterGain.gain.setTargetAtTime(0.72, ctx.currentTime, 0.25);
        this.ambientGain.gain.setTargetAtTime(0.52, ctx.currentTime, 0.5);
      }
    }
  }

  public setEnabled(next: boolean): void {
    this.enabled = next;
    saveSoundPreference(next);
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    if (next) {
      if (ctx.state === 'suspended') void ctx.resume();
      this.startAmbient();
      this.masterGain.gain.setTargetAtTime(0.72, ctx.currentTime, 0.18);
      if (this.ambientGain) {
        this.ambientGain.gain.setTargetAtTime(0.52, ctx.currentTime, 0.45);
      }
    } else {
      this.masterGain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.14);
    }
  }

  public playStarChime(mood?: Mood): void {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    if (ctx.state === 'suspended') void ctx.resume();

    const now = ctx.currentTime;
    const chords: Record<Mood, number[]> = {
      happy: [587.33, 880, 1174.66],
      calm: [440, 659.25, 987.77],
      sad: [349.23, 523.25, 659.25],
      angry: [293.66, 440, 587.33],
    };
    const notes = chords[mood || 'calm'];

    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.055);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now + i * 0.055);
      g.gain.exponentialRampToValueAtTime(0.09 / (i + 1), now + i * 0.055 + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.055 + 1.5);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(now + i * 0.055);
      osc.stop(now + i * 0.055 + 1.6);
    });
  }

  public playLaunchSound(): void {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    if (ctx.state === 'suspended') void ctx.resume();

    const now = ctx.currentTime;

    // Soft rising stardust whoosh
    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(280, now);
    filter.frequency.exponentialRampToValueAtTime(1900, now + 0.65);
    filter.Q.value = 1.6;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, now);
    ng.gain.exponentialRampToValueAtTime(0.16, now + 0.22);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.95);
    noise.connect(filter);
    filter.connect(ng);
    ng.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + 1.0);

    // Ascending star-birth shimmer chord
    const notes = [329.63, 440, 659.25, 987.77];
    notes.forEach((freq, i) => {
      const t = now + 0.12 + i * 0.09;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.065, t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 1.9);
    });
  }

  public playLightReaction(): void {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    if (ctx.state === 'suspended') void ctx.resume();

    const now = ctx.currentTime;
    [659.25, 987.77, 1318.51].forEach((freq, i) => {
      const t = now + i * 0.04;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.055 / (i * 0.4 + 1), t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.75);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 0.8);
    });
  }

  public playBlackHoleWhoosh(): void {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    if (ctx.state === 'suspended') void ctx.resume();

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(165, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.72);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.22, now + 0.14);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.78);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.82);
  }
}

export const universeAudio = new UniverseAudioEngine();
