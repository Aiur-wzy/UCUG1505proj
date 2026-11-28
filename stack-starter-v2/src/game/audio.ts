export type Cue = 'select' | 'arm' | 'fire' | 'collision' | 'wall' | 'repel' | 'attract' | 'settle' | 'victory' | 'defeat' | 'draw';
export const masterVolume = 1.8;
/** Apply the requested boost after the existing compressor, preserving each cue's balance. */
export function createSoundOutput(context: BaseAudioContext, destination: AudioNode, volume = masterVolume): DynamicsCompressorNode {
  const compressor = context.createDynamicsCompressor(), master = context.createGain();
  compressor.threshold.value = -16; compressor.ratio.value = 5;
  master.gain.value = volume; compressor.connect(master); master.connect(destination);
  return compressor;
}
/** Kenney's short pluck confirms a successful selection without masking the lock/launch cues. */
export function playSampleCue(context: BaseAudioContext, destination: AudioNode, buffer: AudioBuffer, volume: number, onEnded = () => {}): () => void {
  const source = context.createBufferSource(), gain = context.createGain();
  source.buffer = buffer; gain.gain.value = volume;
  source.connect(gain); gain.connect(destination);
  let ended = false;
  const disconnect = () => { if (ended) return; ended = true; source.disconnect(); gain.disconnect(); onEnded(); };
  source.onended = disconnect; source.start();
  return () => { try { source.stop(); } catch { /* Already ended. */ } disconnect(); };
}
export function playSelectionCue(context: BaseAudioContext, destination: AudioNode, buffer: AudioBuffer, onEnded = () => {}): () => void {
  return playSampleCue(context, destination, buffer, .182, onEnded);
}
const noiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>();
function noiseBuffer(context: BaseAudioContext): AudioBuffer {
  let buffer = noiseBuffers.get(context);
  if (!buffer) {
    buffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const data = buffer.getChannelData(0); let seed = 4173;
    for (let i = 0; i < data.length; i++) { seed = (seed * 1664525 + 1013904223) >>> 0; data[i] = seed / 2147483648 - 1; }
    noiseBuffers.set(context, buffer);
  }
  return buffer;
}
/** Original procedural Foley, with no remote files or decoding delay. */
export function synthesizeCue(context: BaseAudioContext, destination: AudioNode, cue: Cue, strength = 1, pan = 0, onEnded = () => {}): () => void {
  const now = context.currentTime, level = Math.max(.08, Math.min(1, strength));
  const voices: AudioScheduledSourceNode[] = [], nodes: AudioNode[] = [];
  const bus = context.createGain(), stereo = context.createStereoPanner();
  bus.gain.value = .65; stereo.pan.value = Math.max(-.8, Math.min(.8, pan));
  bus.connect(stereo); stereo.connect(destination); nodes.push(bus, stereo);
  let pending = 0, ended = false;
  const disconnect = () => { if (ended) return; ended = true; nodes.forEach(node => node.disconnect()); onEnded(); };
  const connect = (source: AudioScheduledSourceNode, at: number, duration: number, volume: number, attack: number, filter?: BiquadFilterNode) => {
    const gain = context.createGain(); nodes.push(gain);
    gain.gain.setValueAtTime(.0001, at); gain.gain.exponentialRampToValueAtTime(Math.max(.0002, volume), at + attack);
    gain.gain.exponentialRampToValueAtTime(.0001, at + duration);
    if (filter) { source.connect(filter); filter.connect(gain); nodes.push(filter); } else source.connect(gain);
    gain.connect(bus); voices.push(source); pending++;
    source.onended = () => { source.disconnect(); if (--pending === 0) disconnect(); };
    source.start(at); source.stop(at + duration + .01);
  };
  const tone = (frequency: number, end: number, duration: number, volume: number, delay = 0, type: OscillatorType = 'sine') => {
    const source = context.createOscillator(); source.type = type;
    source.frequency.setValueAtTime(frequency, now + delay); source.frequency.exponentialRampToValueAtTime(end, now + delay + duration);
    connect(source, now + delay, duration, volume, .006);
  };
  const air = (from: number, to: number, duration: number, volume: number, attack: number, delay = 0, q = .8) => {
    const source = context.createBufferSource(); source.buffer = noiseBuffer(context);
    const filter = context.createBiquadFilter(); filter.type = 'bandpass'; filter.Q.value = q;
    filter.frequency.setValueAtTime(from, now + delay); filter.frequency.exponentialRampToValueAtTime(to, now + delay + duration);
    connect(source, now + delay, duration, volume, attack, filter);
  };
  switch (cue) {
    case 'select':
      tone(880, 1040, .09, .14); tone(1320, 1320, .10, .06, .045); break;
    case 'fire':
      air(650, 4200, .22, .55 * (.5 + level * .5), .065, 0, .55);
      air(3200, 500, .38, .24, .025, .07, .7); break;
    case 'wall':
      tone(175 + level * 65, 65, .13, .2 * level); tone(690, 430, .06, .08 * level, 0, 'triangle');
      air(1800, 800, .055, .32 * level, .002); break;
    case 'collision':
      tone(520 + 180 * level, 240, .095, .18 * level); tone(1030, 700, .065, .09 * level);
      air(3500, 1200, .045, .25 * level, .002); break;
    case 'repel':
      for (let i = 0; i < 3; i++) {
        tone(650 - i * 70, 150 - i * 18, .22, .15 / (1 + i * .45), i * .11);
        air(1500, 450, .17, .10 / (1 + i), .012, i * .11, 2);
      } break;
    case 'attract':
      air(380, 2400, .43, .48, .28, 0, 1.4); air(1900, 650, .25, .20, .055, .20, 1.1);
      tone(105, 210, .4, .055); break;
    case 'victory':
      // Immediate fallback if the bundled crowd recording is unavailable.
      for (let i = 0; i < 22; i++) air(1800 + (i % 4) * 500, 900, .09, .3, .002, i * .09, .5);
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, f, .42, .08, i * .14, 'triangle'));
      break;
    case 'defeat':
      // Original descending arcade phrase, ending in a gentle falling sigh.
      [392, 369.99, 329.63, 261.63].forEach((f, i) => {
        const duration = i === 3 ? .95 : .3, end = i === 3 ? 196 : f;
        tone(f, end, duration, .14, i * .26, 'triangle');
        tone(f / 2, end / 2, duration, .055, i * .26, 'sine');
      });
      break;
    case 'draw':
      tone(392, 392, .32, .09, 0, 'triangle'); tone(523.25, 523.25, .5, .08, .23, 'triangle'); break;
    default: {
      const notes = cue === 'arm' ? [660, 880] : [523.25, 659.25, 783.99];
      notes.forEach((frequency, i) => tone(frequency, frequency, .15, .065, i * .085, 'triangle'));
    }
  }
  return () => { for (const source of voices) { try { source.stop(); } catch { /* Already ended. */ } } disconnect(); };
}
export class GameAudio {
  private isMuted = false;
  private context: AudioContext | null = null;
  private output: DynamicsCompressorNode | null = null;
  private selection: AudioBuffer | null = null;
  private victory: AudioBuffer | null = null;
  private selectionData = fetch('/audio/select-pluck.ogg').then(response => response.ok ? response.arrayBuffer() : null).catch(() => null);
  private victoryData = fetch('/audio/victory-crowd.ogg').then(response => response.ok ? response.arrayBuffer() : null).catch(() => null);
  private lastImpact = new Map<Cue, number>();
  private active = new Set<() => void>();
  get muted(): boolean { return this.isMuted; }
  set muted(value: boolean) { this.isMuted = value; if (value) this.silence(); }
  unlock(): void {
    try {
      if (!this.context) {
        const context = new AudioContext(); this.context = context;
        this.output = createSoundOutput(context, context.destination);
        void this.selectionData.then(async data => {
          if (!data || this.context !== context) return;
          const decoded = await context.decodeAudioData(data);
          if (this.context === context) this.selection = decoded;
        }).catch(() => { /* The procedural selection cue remains available. */ });
        void this.victoryData.then(async data => {
          if (!data || this.context !== context) return;
          const decoded = await context.decodeAudioData(data);
          if (this.context === context) this.victory = decoded;
        }).catch(() => { /* The procedural celebration remains available. */ });
      }
      void this.context.resume().catch(() => {});
    } catch { /* Gameplay continues when browser audio is unavailable. */ }
  }
  play(cue: Cue, strength = 1, pan = 0): void {
    if (this.muted || !this.context || !this.output || this.context.state !== 'running') return;
    const now = this.context.currentTime;
    if (cue === 'collision' || cue === 'wall') {
      if (now - (this.lastImpact.get(cue) ?? -Infinity) < .035) return;
      this.lastImpact.set(cue, now);
    }
    const onEnded = () => this.active.delete(stop);
    const stop = cue === 'select' && this.selection
      ? playSelectionCue(this.context, this.output, this.selection, onEnded)
      : cue === 'victory' && this.victory
        ? playSampleCue(this.context, this.output, this.victory, .55, onEnded)
        : synthesizeCue(this.context, this.output, cue, strength, pan, onEnded);
    this.active.add(stop);
  }
  silence(): void { for (const stop of this.active) stop(); this.active.clear(); this.lastImpact.clear(); }
  destroy(): void { this.silence(); void this.context?.close().catch(() => {}); this.context = null; this.output = null; this.selection = null; this.victory = null; }
}
