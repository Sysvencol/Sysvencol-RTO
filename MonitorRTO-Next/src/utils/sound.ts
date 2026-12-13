let audioCtx: AudioContext | null = null;

/**
 * Plays a high-volume, unmistakable industrial RTO alarm (3 sharp dual-harmonic pulses)
 * via Web Audio API. Used ONLY in the PC Monitor (never in Client PCs).
 */
export function playAlarmBeep(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!audioCtx) {
      audioCtx = new AudioCtx();
    }
    if (audioCtx.state === "suspended") {
      void audioCtx.resume();
    }

    const now = audioCtx.currentTime;
    // 3 loud attention pulses with harmonic pair (cuts through ambient cabin noise)
    const pulses = [
      { f1: 980, f2: 1470, start: 0.0, dur: 0.16 },
      { f1: 780, f2: 1170, start: 0.2, dur: 0.16 },
      { f1: 980, f2: 1470, start: 0.4, dur: 0.22 },
    ];

    const master = audioCtx.createGain();
    master.gain.setValueAtTime(0.85, now);
    master.connect(audioCtx.destination);

    for (const p of pulses) {
      for (const [freq, type, level] of [
        [p.f1, "sawtooth" as OscillatorType, 0.55],
        [p.f2, "square" as OscillatorType, 0.3],
      ] as const) {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now + p.start);

        gain.gain.setValueAtTime(0.001, now + p.start);
        gain.gain.linearRampToValueAtTime(level, now + p.start + 0.015);
        gain.gain.setValueAtTime(level, now + p.start + p.dur - 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, now + p.start + p.dur);

        osc.connect(gain);
        gain.connect(master);
        osc.start(now + p.start);
        osc.stop(now + p.start + p.dur + 0.02);
      }
    }
  } catch {
    // Ignore audio context errors when muted by OS
  }
}
