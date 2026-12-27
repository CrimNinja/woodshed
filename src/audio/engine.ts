// Everything that touches the sound card: the synth, the click and the microphone.

import workletUrl from './mic-worklet.js?url&no-inline';
import { Listener, SAMPLE_RATE, type Handlers } from '../core/listen.ts';
import type { Note } from '../core/song.ts';
import { isMac } from '../ui/dom.ts';
import { renderPluck } from './string.ts';

const MIC_KEY = 'woodshed.mic';

class Engine {
  ctx = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: 'interactive' });
  private guitar: GainNode;
  private clicks: GainNode;
  private buffers = new Map<string, AudioBuffer>();
  private ringing: ({ src: AudioBufferSourceNode; gain: GainNode } | null)[] = [null, null, null, null, null, null];
  private live = new Set<AudioScheduledSourceNode>();

  constructor() {
    const { ctx } = this;
    this.guitar = new GainNode(ctx, { gain: 0.5 });
    // The hollow body: a few broad resonances, then a small room.
    const chain: AudioNode[] = [
      new BiquadFilterNode(ctx, { type: 'highpass', frequency: 65 }),
      new BiquadFilterNode(ctx, { type: 'peaking', frequency: 105, Q: 1.6, gain: 5 }),
      new BiquadFilterNode(ctx, { type: 'peaking', frequency: 215, Q: 1.8, gain: 4 }),
      new BiquadFilterNode(ctx, { type: 'peaking', frequency: 2600, Q: 0.8, gain: 2 }),
      new BiquadFilterNode(ctx, { type: 'highshelf', frequency: 6000, gain: -5 }),
    ];
    const out = new DynamicsCompressorNode(ctx, { threshold: -14, ratio: 4, attack: 0.004, release: 0.2 });
    let node: AudioNode = this.guitar;
    for (const next of chain) node = node.connect(next);
    node.connect(out);
    const room = new ConvolverNode(ctx, { buffer: this.roomResponse() });
    node.connect(new GainNode(ctx, { gain: 0.16 })).connect(room).connect(out);
    this.clicks = new GainNode(ctx, { gain: 1 });
    this.clicks.connect(ctx.destination);
    out.connect(ctx.destination);
  }

  private roomResponse() {
    const buf = this.ctx.createBuffer(2, SAMPLE_RATE * 1.1, SAMPLE_RATE);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < d.length; i++) { lp += 0.35 * (Math.random() * 2 - 1 - lp); d[i] = lp * Math.exp(-i / (SAMPLE_RATE * 0.18)); }
    }
    return buf;
  }

  get now() { return this.ctx.currentTime; }
  resume() { return this.ctx.state === 'running' ? Promise.resolve() : this.ctx.resume(); }
  set volume(v: number) { this.guitar.gain.setTargetAtTime(v * 0.6, this.now, 0.02); }

  private buffer(midi: number, dead: boolean) {
    const key = `${midi}${dead ? 'x' : ''}`;
    let b = this.buffers.get(key);
    if (!b) {
      const data = renderPluck(midi, { dead });
      b = this.ctx.createBuffer(1, data.length, SAMPLE_RATE);
      b.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
      this.buffers.set(key, b);
    }
    return b;
  }
  /** Render ahead of time so playback never waits. */
  warm(midis: Iterable<number>) { for (const m of new Set(midis)) this.buffer(m, false); }

  /** Pluck one string. A string can only sound one note, so the last one stops. */
  pluck(string: number, midi: number, at = this.now, gain = 0.7, dead = false) {
    const old = this.ringing[string];
    if (old) {
      old.gain.gain.setTargetAtTime(0, Math.max(at, this.now), 0.012);
      try { old.src.stop(Math.max(at, this.now) + 0.1); } catch { /* already ended */ }
    }
    const src = new AudioBufferSourceNode(this.ctx, { buffer: this.buffer(midi, dead) });
    const g = new GainNode(this.ctx, { gain });
    const pan = new StereoPannerNode(this.ctx, { pan: (string - 2.5) * 0.08 });
    src.connect(g).connect(pan).connect(this.guitar);
    src.start(Math.max(at, this.now));
    this.live.add(src);
    src.onended = () => this.live.delete(src);
    this.ringing[string] = { src, gain: g };
  }

  /** Play notes together, brushing across the strings if there are several. */
  play(notes: Note[], at = this.now, stroke: 'down' | 'up' = 'down', gain = 0.7) {
    const order = [...notes].sort((a, b) => (stroke === 'up' ? b.string - a.string : a.string - b.string));
    const spread = notes.length > 2 ? 0.014 : 0;
    const each = gain * (notes.length > 3 ? 0.62 : 0.9) * (stroke === 'up' ? 0.8 : 1);
    order.forEach((n, i) => this.pluck(n.string, n.midi, at + i * spread, each, n.dead));
  }

  click(at: number, accent: boolean) {
    const osc = new OscillatorNode(this.ctx, { frequency: accent ? 1900 : 1400, type: 'triangle' });
    const g = new GainNode(this.ctx, { gain: 0 });
    g.gain.setValueAtTime(accent ? 0.4 : 0.22, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.045);
    osc.connect(g).connect(this.clicks);
    osc.start(at);
    osc.stop(at + 0.06);
    this.live.add(osc);
    osc.onended = () => this.live.delete(osc);
  }

  /** Silence everything, including sounds queued for later. */
  hush() {
    for (const s of this.live) try { s.stop(this.now + 0.03); } catch { /* not started */ }
    for (const r of this.ringing) r?.gain.gain.setTargetAtTime(0, this.now, 0.01);
    this.ringing.fill(null);
  }
}
export const engine = new Engine();

// ---------- microphone ----------

class Mic {
  readonly listener = new Listener();
  level = 0;
  active = false;
  state: 'off' | 'starting' | 'on' | 'error' = 'off';
  error = '';
  deviceId = '';
  onState: (() => void)[] = [];
  private users: Handlers[] = [];
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private node: AudioWorkletNode | null = null;
  private opening: Promise<void> | null = null;

  constructor() {
    const send = <K extends keyof Handlers>(k: K) => (e: never) => this.users.forEach((u) => (u[k] as ((e: never) => void) | undefined)?.(e));
    const h = this.listener.handlers;
    h.level = (e) => { this.level = Math.max(e.rms, this.level * 0.85); this.active = e.active; send('level')(e as never); };
    h.onset = send('onset');
    h.note = send('note');
    h.strum = send('strum');
  }

  private changed(state: Mic['state'], error = '') {
    this.state = state;
    this.error = error;
    this.onState.forEach((f) => f());
  }

  /** Listen until the returned function is called. Opens the mic if needed. */
  listen(handlers: Handlers): () => void {
    this.users.push(handlers);
    // Frame analysis is the costly part, so only run it when someone wants it.
    const refresh = () => { this.listener.handlers.frame = this.users.some((u) => u.frame) ? (e) => this.users.forEach((u) => u.frame?.(e)) : undefined; };
    refresh();
    void this.start();
    return () => {
      this.users = this.users.filter((u) => u !== handlers);
      refresh();
    };
  }

  start(): Promise<void> {
    if (this.state === 'on') return Promise.resolve();
    this.opening ??= this.open(localStorage.getItem(MIC_KEY) ?? undefined).finally(() => { this.opening = null; });
    return this.opening;
  }

  async open(deviceId?: string): Promise<void> {
    this.changed('starting');
    try {
      await engine.resume();
      if (!this.node) {
        await engine.ctx.audioWorklet.addModule(workletUrl);
        this.node = new AudioWorkletNode(engine.ctx, 'mic-blocks');
        this.node.port.onmessage = ({ data }) => this.listener.push(data.block, data.time);
        // Connected but silent, so the browser keeps the worklet running.
        this.node.connect(new GainNode(engine.ctx, { gain: 0 })).connect(engine.ctx.destination);
      }
      const get = (id?: string) => navigator.mediaDevices.getUserMedia({
        // Voice processing treats a ringing guitar as noise and removes it.
        audio: { ...(id && { deviceId: { exact: id } }), echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
      });
      const stream = await get(deviceId).catch((e) => { if (deviceId) return get(); throw e; });
      this.source?.disconnect();
      this.stream?.getTracks().forEach((t) => t.stop());
      this.stream = stream;
      const track = stream.getAudioTracks()[0];
      track.onended = () => this.changed('error', 'The microphone was unplugged. Plug it back in or choose another.');
      this.deviceId = track.getSettings().deviceId ?? '';
      this.source = new MediaStreamAudioSourceNode(engine.ctx, { mediaStream: stream });
      this.source.connect(this.node);
      this.changed('on');
    } catch (e) {
      const name = (e as DOMException).name;
      this.changed('error', name === 'NotAllowedError' ? isMac
        ? 'Microphone access is blocked. Allow Woodshed in System Settings, Privacy & Security, Microphone, then reopen the app.'
        : 'Microphone access is blocked. Allow it for desktop apps in your system privacy settings, then try again.'
        : name === 'NotFoundError' ? 'No microphone found. Plug one in and try again.' : 'The microphone didn\'t open. Another app may be using it.');
    }
  }

  /** Let go of the microphone. The next thing that needs it opens it again. */
  stop() {
    this.source?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.level = 0;
    this.active = false;
    this.changed('off');
  }

  async choose(deviceId: string) {
    localStorage.setItem(MIC_KEY, deviceId);
    await this.open(deviceId);
  }
  async devices() {
    const all = await navigator.mediaDevices.enumerateDevices();
    return all.filter((d) => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications');
  }
  /** How much later a played-along strum arrives than its click was scheduled. */
  get delay() {
    return (engine.ctx.outputLatency || 0) + (this.stream?.getAudioTracks()[0]?.getSettings() as { latency?: number } | undefined)?.latency! || 0.02;
  }
}
export const mic = new Mic();
