type WebkitWindow = Window & {
  webkitAudioContext?: typeof AudioContext;
};

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext ?? (window as WebkitWindow).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx || sharedCtx.state === 'closed') {
    sharedCtx = new Ctor();
  }
  return sharedCtx;
}

/**
 * Unlocks/resumes the shared AudioContext during a user gesture so
 * subsequent live SSE status alerts can play without autoplay blocking.
 */
export async function unlockAudioContext(): Promise<boolean> {
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    return ctx.state === 'running';
  } catch {
    return false;
  }
}

/**
 * Synthesizes a warm three-note pickup counter chime (C5 -> E5 -> G5)
 * using Web Audio API oscillators with smooth attack/decay envelopes.
 * Returns true if the chime was scheduled on a running AudioContext.
 */
export async function playReadyChime(): Promise<boolean> {
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;

    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    if (ctx.state !== 'running') {
      return false;
    }

    const now = ctx.currentTime + 0.02;
    const notes: { freq: number; offset: number; duration: number; peak: number }[] = [
      { freq: 523.25, offset: 0.0, duration: 0.45, peak: 0.16 }, // C5
      { freq: 659.25, offset: 0.14, duration: 0.52, peak: 0.18 }, // E5
      { freq: 783.99, offset: 0.28, duration: 0.85, peak: 0.2 }, // G5
    ];

    for (const note of notes) {
      const start = now + note.offset;
      const stop = start + note.duration;

      const osc = ctx.createOscillator();
      const harmonic = ctx.createOscillator();
      const gain = ctx.createGain();
      const harmonicGain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, start);

      harmonic.type = 'triangle';
      harmonic.frequency.setValueAtTime(note.freq * 2, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(note.peak, start + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, stop);

      harmonicGain.gain.setValueAtTime(0.0001, start);
      harmonicGain.gain.linearRampToValueAtTime(note.peak * 0.18, start + 0.012);
      harmonicGain.gain.exponentialRampToValueAtTime(0.0001, start + note.duration * 0.65);

      osc.connect(gain);
      harmonic.connect(harmonicGain);
      harmonicGain.connect(gain);
      gain.connect(ctx.destination);

      osc.start(start);
      harmonic.start(start);
      osc.stop(stop + 0.02);
      harmonic.stop(stop + 0.02);
    }

    return true;
  } catch {
    return false;
  }
}
