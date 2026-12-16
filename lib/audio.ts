import { Mp3Encoder } from "@breezystack/lamejs";
import { fetchFile } from "@ffmpeg/util";
import { withFFmpeg } from "./ffmpeg";

export type Format = "wav" | "mp3";

export type Clip = {
  id: string;
  name: string;
  buffer: AudioBuffer;
  peaks: number[];
  start: number; // seconds
  end: number; // seconds
};

let ctx: AudioContext | null = null;
function getCtx() {
  if (!ctx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new AC();
  }
  return ctx;
}

export async function decodeBlob(blob: Blob): Promise<AudioBuffer> {
  const data = await blob.arrayBuffer();
  return getCtx().decodeAudioData(data);
}

export function computePeaks(buffer: AudioBuffer, bars = 72): number[] {
  const data = buffer.getChannelData(0);
  const step = Math.max(1, Math.floor(data.length / bars));
  const out: number[] = [];
  for (let i = 0; i < bars; i++) {
    let max = 0;
    const from = i * step;
    const to = Math.min(from + step, data.length);
    for (let j = from; j < to; j += 8) max = Math.max(max, Math.abs(data[j]));
    out.push(max);
  }
  const top = Math.max(...out, 0.001);
  return out.map((p) => p / top);
}

/** Downsamples peaks to `bars` values by taking the max of each slice, so fine detail survives at narrow widths. */
export function resamplePeaks(peaks: number[], bars: number): number[] {
  if (bars <= 0 || peaks.length === 0) return [];
  return Array.from({ length: bars }, (_, k) => {
    const from = Math.floor((k * peaks.length) / bars);
    const to = Math.max(from + 1, Math.floor(((k + 1) * peaks.length) / bars));
    let max = 0;
    for (let j = from; j < to; j++) max = Math.max(max, peaks[j]);
    return max;
  });
}

export async function makeClip(blob: Blob, name: string): Promise<Clip> {
  const buffer = await decodeBlob(blob);
  return {
    id: crypto.randomUUID(),
    name,
    buffer,
    peaks: computePeaks(buffer, 480),
    start: 0,
    end: buffer.duration,
  };
}

export const MAX_OVERLAP = 5; // seconds

/**
 * Timeline of a merged render. Each join overlaps by `fades[i]` seconds, which is
 * capped to half of each neighbouring clip so the two fades never collide.
 */
export function layout(clips: Clip[], overlap: number) {
  const starts: number[] = [];
  const fades: number[] = [];
  let t = 0;
  clips.forEach((c, i) => {
    const len = c.end - c.start;
    const fade = i === 0 ? 0 : Math.min(overlap, len / 2, (clips[i - 1].end - clips[i - 1].start) / 2);
    fades.push(fade);
    starts.push(t - fade);
    t = t - fade + len;
  });
  return { starts, fades, total: t };
}

/** Waveform bars for the merged timeline, sampled from each clip's cached peaks (no re-render needed). */
export function mixPeaks(clips: Clip[], overlap: number, bars = 64): number[] {
  const { starts, total } = layout(clips, overlap);
  if (total <= 0) return [];
  return Array.from({ length: bars }, (_, k) => {
    const t = ((k + 0.5) / bars) * total;
    let i = 0;
    for (let j = 0; j < clips.length; j++) if (starts[j] <= t) i = j;
    const c = clips[i];
    const src = c.start + (t - starts[i]);
    const idx = Math.min(c.peaks.length - 1, Math.floor((src / c.buffer.duration) * c.peaks.length));
    return c.peaks[idx];
  });
}

function fadeCurve(kind: "in" | "out"): Float32Array {
  const n = 64;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * (Math.PI / 2);
    curve[i] = kind === "in" ? Math.sin(x) : Math.cos(x);
  }
  return curve;
}

/** Schedules clips on a timeline (trims, order, crossfades) starting at `at` seconds. */
function schedule(ctx: AudioContext | OfflineAudioContext, clips: Clip[], overlap: number, at: number) {
  const { starts, fades } = layout(clips, overlap);
  return clips.map((c, i) => {
    const len = c.end - c.start;
    const start = at + starts[i];
    const fadeIn = fades[i];
    const fadeOut = i < clips.length - 1 ? fades[i + 1] : 0;
    const gain = ctx.createGain();
    gain.connect(ctx.destination);
    if (fadeIn > 0) gain.gain.setValueCurveAtTime(fadeCurve("in"), start, fadeIn);
    if (fadeOut > 0) gain.gain.setValueCurveAtTime(fadeCurve("out"), start + len - fadeOut, fadeOut);
    const src = ctx.createBufferSource();
    src.buffer = c.buffer;
    src.connect(gain);
    src.start(start, c.start, len);
    return src;
  });
}

/** Trim + concatenate clips into one stereo buffer, crossfading each join by `overlap` seconds. */
export async function render(clips: Clip[], overlap = 0): Promise<AudioBuffer> {
  const rate = 44100;
  const { total } = layout(clips, overlap);
  const off = new OfflineAudioContext(2, Math.max(1, Math.ceil(total * rate)), rate);
  schedule(off, clips, overlap, 0);
  return off.startRendering();
}

/** Plays a rendered buffer from any offset; seeking while playing restarts from the new position. */
export class BufferPlayer {
  private src: AudioBufferSourceNode | null = null;
  private startedAt = 0;
  private offset = 0;

  constructor(
    private readonly buffer: AudioBuffer,
    private readonly onEnd: () => void,
  ) {}

  time(): number {
    if (!this.src) return this.offset;
    return Math.min(this.buffer.duration, this.offset + (getCtx().currentTime - this.startedAt));
  }

  play(from: number) {
    this.halt();
    const c = getCtx();
    void c.resume();
    const src = c.createBufferSource();
    src.buffer = this.buffer;
    src.connect(c.destination);
    src.onended = () => {
      if (this.src !== src) return;
      this.src = null;
      this.offset = this.buffer.duration;
      this.onEnd();
    };
    this.offset = from;
    this.startedAt = c.currentTime;
    src.start(0, from);
    this.src = src;
  }

  pause() {
    if (!this.src) return;
    this.offset = this.time();
    this.halt();
  }

  seek(t: number) {
    if (this.src) this.play(t);
    else this.offset = t;
  }

  private halt() {
    const s = this.src;
    if (!s) return;
    this.src = null;
    s.onended = null;
    try { s.stop(); } catch {}
  }
}


export function encodeMp3(buffer: AudioBuffer, kbps = 192): Blob {
  const ch = Math.min(2, buffer.numberOfChannels);
  const enc = new Mp3Encoder(ch, buffer.sampleRate, kbps);
  const toInt16 = (f: Float32Array) => {
    const out = new Int16Array(f.length);
    for (let i = 0; i < f.length; i++) {
      const s = Math.max(-1, Math.min(1, f[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  };
  const left = toInt16(buffer.getChannelData(0));
  const right = ch === 2 ? toInt16(buffer.getChannelData(1)) : undefined;
  const block = 1152;
  const parts: Uint8Array<ArrayBuffer>[] = [];
  for (let i = 0; i < left.length; i += block) {
    const out = enc.encodeBuffer(left.subarray(i, i + block), right?.subarray(i, i + block));
    if (out.length) parts.push(new Uint8Array(out));
  }
  const tail = enc.flush();
  if (tail.length) parts.push(new Uint8Array(tail));
  return new Blob(parts, { type: "audio/mpeg" });
}

export function encodeWav(buffer: AudioBuffer): Blob {
  const ch = buffer.numberOfChannels;
  const len = buffer.length * ch * 2;
  const view = new DataView(new ArrayBuffer(44 + len));
  const str = (o: number, s: string) => [...s].forEach((c, i) => view.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  view.setUint32(4, 36 + len, true);
  str(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, ch, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * ch * 2, true);
  view.setUint16(32, ch * 2, true);
  view.setUint16(34, 16, true);
  str(36, "data");
  view.setUint32(40, len, true);
  const chans = Array.from({ length: ch }, (_, i) => buffer.getChannelData(i));
  let o = 44;
  for (let i = 0; i < buffer.length; i++) {
    for (let c = 0; c < ch; c++) {
      const s = Math.max(-1, Math.min(1, chans[c][i]));
      view.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += 2;
    }
  }
  return new Blob([view], { type: "audio/wav" });
}

/** Plays the trimmed region of a clip; returns a stop function. */
export function play(clip: Clip, onEnd: () => void): () => void {
  const c = getCtx();
  void c.resume();
  const src = c.createBufferSource();
  src.buffer = clip.buffer;
  src.connect(c.destination);
  src.onended = onEnd;
  src.start(0, clip.start, clip.end - clip.start);
  return () => {
    try { src.stop(); } catch {}
  };
}

export function fmt(sec: number) {
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, "0")}`;
}

/**
 * Converts the original file to MP3 with ffmpeg. Unlike decoding, this never holds the whole
 * recording as uncompressed samples, so long videos don't run the tab out of memory.
 */
export function transcodeMp3(audio: Blob, ext: string): Promise<Blob> {
  const safeExt = /^[a-z0-9]{1,5}$/.test(ext) ? ext : "m4a";
  const input = `input.${safeExt}`;
  const output = "output.mp3";
  return withFFmpeg(async (ff) => {
    await ff.writeFile(input, await fetchFile(audio));
    try {
      const code = await ff.exec(["-i", input, "-vn", "-map_metadata", "-1", "-c:a", "libmp3lame", "-b:a", "192k", "-y", output]);
      if (code !== 0) throw new Error(`ffmpeg exited with code ${code}`);
      const data = await ff.readFile(output);
      return new Blob([data as Uint8Array<ArrayBuffer>], { type: "audio/mpeg" });
    } finally {
      await ff.deleteFile(input).catch(() => {});
      await ff.deleteFile(output).catch(() => {});
    }
  });
}

export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
