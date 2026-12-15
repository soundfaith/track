import { FFmpeg } from "@ffmpeg/ffmpeg";
import { toBlobURL } from "@ffmpeg/util";

// Core files come from the matching release on unpkg so the ~30 MB build never enters git.
const CORE = "https://unpkg.com/@ffmpeg/core@0.12.10/dist/esm";
const LOAD_TIMEOUT_MS = 60_000;

let ready: Promise<FFmpeg> | null = null;
let onProgress: ((p: number) => void) | null = null;
let queue: Promise<unknown> = Promise.resolve();

function getFFmpeg(): Promise<FFmpeg> {
  if (!ready) {
    ready = (async () => {
      const ff = new FFmpeg();
      ff.on("progress", ({ progress }) => onProgress?.(Math.min(1, Math.max(0, progress))));
      const coreURL = await toBlobURL(`${CORE}/ffmpeg-core.js`, "text/javascript");
      const wasmURL = await toBlobURL(`${CORE}/ffmpeg-core.wasm`, "application/wasm");
      // A stalled worker never settles, so bound the load and let the next attempt start fresh.
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          ff.terminate();
          reject(new Error("The audio engine didn't start. Please try again."));
        }, LOAD_TIMEOUT_MS);
      });
      try {
        await Promise.race([
          ff.load({
            // Served from public/ffmpeg: Next's bundler breaks the worker's dynamic import of the core blob URL.
            classWorkerURL: new URL("/ffmpeg/worker.js", window.location.origin).href,
            coreURL,
            wasmURL,
          }),
          timeout,
        ]);
      } finally {
        clearTimeout(timer);
      }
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
