import { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile, toBlobURL } from "@ffmpeg/util";

// Core files come from the matching release on unpkg so the ~30 MB build never enters git.
const CORE = "https://unpkg.com/@ffmpeg/core@0.12.10/dist/esm";

let ready: Promise<FFmpeg> | null = null;
let onProgress: ((p: number) => void) | null = null;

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

/** Re-encodes any browser-readable image as PNG so ffmpeg never needs a codec for webp/jpg. */
async function imageToPng(file: File) {
  const bitmap = await createImageBitmap(file);
  const { width, height } = bitmap;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
  bitmap.close();
  const png = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't read the image"))), "image/png"),
  );
  return { width, height, data: await fetchFile(png) };
}

/**
 * Builds an MP4 that shows `image` centred (aspect preserved) for the full length of `audio`.
 * Landscape artwork gets a 1920×1080 frame, everything else a 1080×1080 square.
 */
export async function renderVideo(image: File, audio: Blob, progress?: (p: number) => void): Promise<Blob> {
  const ff = await getFFmpeg();
  const img = await imageToPng(image);
  const [w, h] = img.width / img.height > 1.2 ? [1920, 1080] : [1080, 1080];

  onProgress = progress ?? null;
  await ff.writeFile("cover.png", img.data);
  await ff.writeFile("audio.wav", await fetchFile(audio));
  try {
    const code = await ff.exec([
      "-loop", "1", "-framerate", "2", "-i", "cover.png",
      "-i", "audio.wav",
      "-vf", `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=black,format=yuv420p`,
      "-c:v", "libx264", "-preset", "veryfast", "-tune", "stillimage", "-crf", "23", "-r", "2",
      "-c:a", "aac", "-b:a", "192k",
      "-shortest", "-movflags", "+faststart",
      "out.mp4",
    ]);
    if (code !== 0) throw new Error(`ffmpeg exited with code ${code}`);
    const data = await ff.readFile("out.mp4");
    return new Blob([data as Uint8Array<ArrayBuffer>], { type: "video/mp4" });
  } finally {
    onProgress = null;
    for (const f of ["cover.png", "audio.wav", "out.mp4"]) await ff.deleteFile(f).catch(() => {});
  }
}
