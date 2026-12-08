import type { RainMode } from '../types/models';

export interface OceanAudioParams {
  enabled: boolean;
  volume: number; // 0..100
  rainMode: RainMode;
  wind: number; // 0..100
}

export interface OceanAudioStateSnapshot extends OceanAudioParams {
  isPlaying: boolean;
  effectiveRainLevel: number; // 0..1
}

export function rainModeToGain(mode: RainMode, randomPhase = 0.5): number {
  switch (mode) {
    case 'off':
      return 0;
    case 'drizzle':
      return 0.22;
    case 'moderate':
      return 0.52;
    case 'heavy':
      return 0.9;
    case 'random':
      return 0.2 + 0.65 * Math.max(0, Math.min(1, randomPhase));
  }
}

/**
 * Pure Web Audio API procedural Ocean Surf + Rain soundscape engine.
 * - Zero external audio files required (works 100% offline in PWA).
 * - Strictly INDEPENDENT from canvas `motionEnabled` and `prefers-reduced-motion`:
 *   audio plays/stops solely based on the user's explicit audio controls.
 */
export class OceanAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private surfGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private surfFilter: BiquadFilterNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private started = false;
  private randomTimer: number | null = null;
  private suspendTimer: number | null = null;
  private randomPhase = 0.45;

  private params: OceanAudioParams = {
    enabled: false,
    volume: 65,
    rainMode: 'off',
    wind: 25,
  };

  public getState(): OceanAudioStateSnapshot {
    return {
      ...this.params,
      isPlaying: this.params.enabled && this.started,
      effectiveRainLevel: rainModeToGain(this.params.rainMode, this.randomPhase),
    };
  }

  private ensureGraph(): boolean {
    if (this.ctx) return true;
    if (typeof window === 'undefined') return false;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    const ctx = new AudioCtx();
    const sampleRate = ctx.sampleRate;
    const bufferLen = sampleRate * 4;

    // 1. Pink/Brown-ish noise buffer for warm ocean surf
    const surfBuf = ctx.createBuffer(2, bufferLen, sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = surfBuf.getChannelData(ch);
      let lastOut = 0;
      for (let i = 0; i < bufferLen; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.03 * white) / 1.03;
        data[i] = lastOut * 3.1;
      }
    }

    // 2. Crisp pink noise buffer for rain ambience
    const rainBuf = ctx.createBuffer(2, bufferLen, sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = rainBuf.getChannelData(ch);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < bufferLen; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.95 * b2 + white * 0.048;
        data[i] = (b0 + b1 + b2 + white * 0.14) * 0.55;
      }
    }

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0;
    masterGain.connect(ctx.destination);

    // Ocean surf chain + gentle organic wave LFO (~9s cycle)
    const surfSrc = ctx.createBufferSource();
    surfSrc.buffer = surfBuf;
    surfSrc.loop = true;

    const surfFilter = ctx.createBiquadFilter();
    surfFilter.type = 'lowpass';
    surfFilter.frequency.value = 340;
    surfFilter.Q.value = 0.75;

    const surfGain = ctx.createGain();
    surfGain.gain.value = 0.58;

    const waveLfo = ctx.createOscillator();
    waveLfo.type = 'sine';
    waveLfo.frequency.value = 0.11;
    const waveLfoDepth = ctx.createGain();
    waveLfoDepth.gain.value = 140;
    waveLfo.connect(waveLfoDepth);
    waveLfoDepth.connect(surfFilter.frequency);

    const waveVolDepth = ctx.createGain();
    waveVolDepth.gain.value = 0.18;
    waveLfo.connect(waveVolDepth);
    waveVolDepth.connect(surfGain.gain);

    surfSrc.connect(surfFilter);
    surfFilter.connect(surfGain);
    surfGain.connect(masterGain);

    // Rain chain
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = rainBuf;
    rainSrc.loop = true;

    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = 'bandpass';
    rainFilter.frequency.value = 1450;
    rainFilter.Q.value = 0.55;

    const rainGain = ctx.createGain();
    rainGain.gain.value = 0;

    rainSrc.connect(rainFilter);
    rainFilter.connect(rainGain);
    rainGain.connect(masterGain);

    surfSrc.start();
    rainSrc.start();
    waveLfo.start();

    this.ctx = ctx;
    this.masterGain = masterGain;
    this.surfGain = surfGain;
    this.rainGain = rainGain;
    this.surfFilter = surfFilter;
    this.rainFilter = rainFilter;
    this.started = true;
    return true;
  }

  public async sync(next: Partial<OceanAudioParams>): Promise<void> {
    this.params = { ...this.params, ...next };

    if (!this.params.enabled) {
      if (this.randomTimer !== null) {
        window.clearInterval(this.randomTimer);
        this.randomTimer = null;
      }
      if (this.suspendTimer !== null) {
        window.clearTimeout(this.suspendTimer);
        this.suspendTimer = null;
      }
      if (this.ctx && this.masterGain) {
        this.masterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.14);
        const ctxToSuspend = this.ctx;
        this.suspendTimer = window.setTimeout(() => {
          this.suspendTimer = null;
          if (!this.params.enabled && this.ctx === ctxToSuspend && ctxToSuspend.state === 'running') {
            void ctxToSuspend.suspend().catch(() => {});
          }
        }, 420);
      }
      return;
    }

    if (this.suspendTimer !== null) {
      window.clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }

    const ok = this.ensureGraph();
    if (!ok || !this.ctx || !this.masterGain || !this.rainGain || !this.surfFilter || !this.rainFilter) {
      return;
    }

    if (this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        // Browser may require a user gesture before resuming
      }
    }

    // Abort if disabled while awaiting AudioContext.resume()
    if (!this.params.enabled || !this.ctx) {
      return;
    }

    this.applyLevels();

    if (this.params.rainMode === 'random' && this.randomTimer === null) {
      this.randomTimer = window.setInterval(() => {
        this.randomPhase = 0.5 + 0.5 * Math.sin(Date.now() / 6500);
        this.applyLevels();
      }, 1500);
    } else if (this.params.rainMode !== 'random' && this.randomTimer !== null) {
      window.clearInterval(this.randomTimer);
      this.randomTimer = null;
    }
  }

  private applyLevels(): void {
    if (!this.ctx || !this.masterGain || !this.rainGain || !this.surfFilter || !this.rainFilter || !this.surfGain) {
      return;
    }
    const now = this.ctx.currentTime;
    const vol = Math.max(0, Math.min(1, this.params.volume / 100));
    const windFrac = Math.max(0, Math.min(1, this.params.wind / 100));
    const rainLevel = rainModeToGain(this.params.rainMode, this.randomPhase);

    this.masterGain.gain.setTargetAtTime(vol * 0.65, now, 0.2);
    this.surfFilter.frequency.setTargetAtTime(280 + windFrac * 260, now, 0.35);
    this.surfGain.gain.setTargetAtTime(0.48 + windFrac * 0.22, now, 0.35);
    this.rainFilter.frequency.setTargetAtTime(1250 + windFrac * 550, now, 0.3);
    this.rainGain.gain.setTargetAtTime(rainLevel * 0.58, now, 0.35);
  }

  public dispose(): void {
    if (this.randomTimer !== null) {
      window.clearInterval(this.randomTimer);
      this.randomTimer = null;
    }
    if (this.suspendTimer !== null) {
      window.clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.masterGain = null;
    this.surfGain = null;
    this.rainGain = null;
    this.surfFilter = null;
    this.rainFilter = null;
    this.started = false;
  }
}

export const sharedOceanAudio = new OceanAudioEngine();
