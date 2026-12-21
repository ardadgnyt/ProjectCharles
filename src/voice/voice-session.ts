// Pure, testable voice assistant audio session primitives:
// - adaptive noise-floor VAD with pre-roll and shorter waits for brief commands
// - barge-in detection with self-echo guard
// - follow-up timer (off / 5 / 8 / 15 s) starting only after playback completes
// - token-gated audio chunk filter for stale/late TTS chunks

export const VOICE_VAD = {
  sampleRate: 16000,
  frameSize: 1024, // 64 ms at 16 kHz
  preFrames: 7, // ~448 ms pre-speech ring buffer (~400 ms spec target)
  silenceFrames: 9, // ~576 ms for snappier short commands
  longSilenceFrames: 13, // ~832 ms for longer speech with natural pauses
  minSpeechFrames: 4, // ~256 ms minimum speech burst (rejects brief clicks and breaths)
  minVoicedFrames: 2, // at least 2 voiced low-ZCR frames so breath/hiss never reaches Whisper
  voicedZcrMax: 0.28, // voiced vowels sit around 0.03-0.22; unvoiced breath/hiss > 0.32
  peakMin: 0.018, // minimum peak RMS inside an utterance
  maxUtteranceFrames: 312, // ~20 s hard safety cap per utterance
  speechMin: 0.015,
  speechRatio: 2.5,
  quietRatio: 1.5,
  noiseStart: 0.004,
  noiseRise: 0.04,
  noiseFall: 0.25,
  noiseCap: 0.06,
  bargeInMin: 0.075,
  bargeInRatio: 4.2,
  bargeInOutputRatio: 0.7, // mic energy must clearly exceed residual speaker leakage while Charles talks
  bargeInFrames: 5, // ~320 ms sustained voiced speech to interrupt playback without self-echo loops
  bargeInOnsetMs: 500, // let speaker playback & AEC converge before allowing barge-in
  postSpeechCooldownMs: 650, // let OS playback buffers & room reverb decay before resuming capture
  postBargeInCooldownMs: 260, // brief echo drain after cutting Charles's playback
};

export function frameRms(samples: Float32Array): number {
  if (!samples.length) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i];
    sum += v * v;
  }
  return Math.sqrt(sum / samples.length);
}

/** Zero-crossing rate (0..1). Voiced human speech is low-ZCR; unvoiced breath/hiss is high-ZCR. */
export function frameZcr(samples: Float32Array): number {
  if (samples.length < 2) return 0;
  let crossings = 0;
  for (let i = 1; i < samples.length; i++) {
    if ((samples[i] >= 0 && samples[i - 1] < 0) || (samples[i] < 0 && samples[i - 1] >= 0)) crossings++;
  }
  return crossings / (samples.length - 1);
}

export class UtteranceDetector {
  noise = VOICE_VAD.noiseStart;
  speaking = false;
  speechFrames = 0;
  voicedFrames = 0;
  peakRms = 0;
  silentFrames = 0;
  bargeInStreak = 0;
  preRing: Float32Array[] = [];
  captured: Float32Array[] = [];

  reset(keepNoise = true) {
    if (!keepNoise) this.noise = VOICE_VAD.noiseStart;
    this.speaking = false;
    this.speechFrames = 0;
    this.voicedFrames = 0;
    this.peakRms = 0;
    this.silentFrames = 0;
    this.bargeInStreak = 0;
    this.preRing = [];
    this.captured = [];
  }

  /**
   * Seeds frames carried over from a wake-word detection (~400 ms pre-wake + wake + trailing words)
   * so single-breath utterances like "Hey Charles, Spotify'ı aç" never drop the first command word.
   */
  seedWakeFrames(frames: Float32Array[]) {
    this.reset(true);
    // Wake buffers use 4096 samples. Count 1024-sample VAD frames for the duration limit.
    const valid: Float32Array[] = [];
    for (const frame of frames) {
      for (let i = 0; i < (frame?.length || 0); i += VOICE_VAD.frameSize)
        valid.push(frame.slice(i, i + VOICE_VAD.frameSize));
    }
    if (!valid.length) return;
    this.captured = valid.slice(-VOICE_VAD.maxUtteranceFrames);
    this.speaking = true;
    this.speechFrames = Math.max(VOICE_VAD.minSpeechFrames, this.captured.length);
    this.voicedFrames = VOICE_VAD.minVoicedFrames;
    this.peakRms = VOICE_VAD.peakMin;
    this.silentFrames = 0;
  }

  /**
   * Evaluates whether user speech is strong and sustained enough to interrupt Charles's playback
   * without mistaking Charles's own speaker output for a command.
   * External playback (emergency SAPI fallback) has no Chromium AEC reference, so
   * acoustic barge-in is suppressed during external playback to prevent self-echo loops.
   */
  pushPlaybackFrame(
    samples: Float32Array,
    opts?: { outputRms?: number; externalPlayback?: boolean },
  ): { rms: number; interrupt: boolean } {
    const rms = frameRms(samples);
    if (opts?.externalPlayback) {
      this.bargeInStreak = 0;
      return { rms, interrupt: false };
    }
    const zcr = frameZcr(samples);
    const outFloor = Math.max(0, Number(opts?.outputRms) || 0) * VOICE_VAD.bargeInOutputRatio;
    const gate = Math.max(VOICE_VAD.bargeInMin, this.noise * VOICE_VAD.bargeInRatio, outFloor);
    if (rms >= gate && zcr <= VOICE_VAD.voicedZcrMax) {
      this.bargeInStreak++;
      if (this.bargeInStreak >= VOICE_VAD.bargeInFrames) {
        // Never seed `captured` with pre-ring frames recorded while Charles was still speaking:
        // those frames carry Charles's own speaker output and caused self-echo loops.
        this.reset(true);
        return { rms, interrupt: true };
      }
    } else {
      this.bargeInStreak = 0;
    }
    return { rms, interrupt: false };
  }

  /**
   * Pushes one 16 kHz mono frame while listening.
   * Returns completed PCM frames once end-of-speech or max length is reached.
   */
  pushListenFrame(samples: Float32Array): { rms: number; frames: Float32Array[] | null; started: boolean } {
    const rms = frameRms(samples);
    const copy = samples.slice();
    let started = false;

    const zcr = frameZcr(samples);
    if (!this.speaking) {
      const clamped = Math.min(rms, VOICE_VAD.noiseCap);
      this.noise += (clamped - this.noise) * (clamped < this.noise ? VOICE_VAD.noiseFall : VOICE_VAD.noiseRise);
      this.preRing.push(copy);
      if (this.preRing.length > VOICE_VAD.preFrames) this.preRing.shift();

      const openGate = Math.max(VOICE_VAD.speechMin, this.noise * VOICE_VAD.speechRatio);
      if (rms >= openGate && zcr <= VOICE_VAD.voicedZcrMax + 0.08) {
        this.speaking = true;
        this.speechFrames = 1;
        this.voicedFrames = zcr <= VOICE_VAD.voicedZcrMax ? 1 : 0;
        this.peakRms = rms;
        this.silentFrames = 0;
        this.captured = this.preRing.slice();
        started = true;
      }
      return { rms, frames: null, started };
    }

    this.captured.push(copy);
    if (rms > this.peakRms) this.peakRms = rms;
    const holdGate = Math.max(VOICE_VAD.speechMin * 0.72, this.noise * VOICE_VAD.quietRatio);
    if (rms >= holdGate) {
      this.speechFrames++;
      if (zcr <= VOICE_VAD.voicedZcrMax) this.voicedFrames++;
      this.silentFrames = 0;
    } else {
      this.silentFrames++;
    }

    if (
      this.silentFrames >= (this.speechFrames >= 36 ? VOICE_VAD.longSilenceFrames : VOICE_VAD.silenceFrames) ||
      this.captured.length >= VOICE_VAD.maxUtteranceFrames
    ) {
      const validSpeech =
        this.speechFrames >= VOICE_VAD.minSpeechFrames &&
        this.voicedFrames >= VOICE_VAD.minVoicedFrames &&
        this.peakRms >= Math.max(VOICE_VAD.peakMin, this.noise * 2.6);
      const out = validSpeech ? this.captured.slice() : null;
      this.reset(true);
      return { rms, frames: out, started: false };
    }
    return { rms, frames: null, started: false };
  }

  /** Forces completion of any currently captured speech (e.g. when user presses stop-speaking). */
  flush(): Float32Array[] | null {
    const validSpeech =
      this.speaking &&
      this.speechFrames >= VOICE_VAD.minSpeechFrames &&
      this.voicedFrames >= VOICE_VAD.minVoicedFrames;
    const out = validSpeech ? this.captured.slice() : null;
    this.reset(true);
    return out;
  }
}

export type TimerClock = {
  setTimeout: (fn: () => void, ms: number) => any;
  clearTimeout: (handle: any) => void;
};

export class FollowUpTimer {
  private handle: any = null;
  private activeSeconds = 0;
  private clock: TimerClock;

  constructor(clock?: TimerClock) {
    this.clock = clock || {
      setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
      clearTimeout: (h) => globalThis.clearTimeout(h),
    };
  }

  get active(): boolean {
    return this.handle !== null;
  }

  get seconds(): number {
    return this.activeSeconds;
  }

  /**
   * Arms the follow-up window strictly AFTER audio playback ends.
   * Does nothing if `seconds <= 0` or microphone is blocked.
   */
  arm(seconds: number, { micBlocked = false, onExpire }: { micBlocked?: boolean; onExpire: () => void }): boolean {
    this.cancel();
    const s = Number(seconds);
    if (micBlocked || ![5, 8, 15].includes(s)) return false;
    this.activeSeconds = s;
    this.handle = this.clock.setTimeout(() => {
      this.handle = null;
      this.activeSeconds = 0;
      onExpire();
    }, s * 1000);
    return true;
  }

  cancel() {
    if (this.handle !== null) {
      this.clock.clearTimeout(this.handle);
      this.handle = null;
    }
    this.activeSeconds = 0;
  }
}

export class AudioChunkGate {
  private token = '';

  begin(token: string) {
    this.token = String(token || '');
  }

  clear() {
    this.token = '';
  }

  current(): string {
    return this.token;
  }

  accept(token: string): boolean {
    return Boolean(this.token && token && this.token === token);
  }
}
