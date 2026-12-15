import { FFmpeg } from "@ffmpeg/ffmpeg";
import { toBlobURL } from "@ffmpeg/util";

// Core files come from the matching release on unpkg so the ~30 MB build never enters git.
const CORE = "https://unpkg.com/@ffmpeg/core@0.12.10/dist/esm";

let ready: Promise<FFmpeg> | null = null;
let onProgress: ((p: number) => void) | null = null;
let queue: Promise<unknown> = Promise.resolve();

function getFFmpeg(): Promise<FFmpeg> {
  if (!ready) {
    ready = (async () => {
      const ff = new FFmpeg();
      ff.on("progress", ({ progress }) => onProgress?.(Math.min(1, Math.max(0, progress))));
      await ff.load({
        // Served from public/ffmpeg: Next's bundler breaks the worker's dynamic import of the core blob URL.
        classWorkerURL: new URL("/ffmpeg/worker.js", window.location.origin).href,
        coreURL: await toBlobURL(`${CORE}/ffmpeg-core.js`, "text/javascript"),
        wasmURL: await toBlobURL(`${CORE}/ffmpeg-core.wasm`, "application/wasm"),
      });
      return ff;
    })().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}

/** Runs one job at a time: ffmpeg.wasm has a single virtual filesystem, so concurrent jobs would clash. */
export function withFFmpeg<T>(task: (ff: FFmpeg) => Promise<T>, progress?: (p: number) => void): Promise<T> {
  const run = queue.then(async () => {
    onProgress = progress ?? null;
    try {
      return await task(await getFFmpeg());
    } finally {
      onProgress = null;
    }
  });
  queue = run.catch(() => {});
  return run;
}
