import { fetchFile } from "@ffmpeg/util";
import { zipSync } from "fflate";
import { computePeaks, decodeBlob, type Clip } from "./audio";
import { withFFmpeg } from "./ffmpeg";

export type Chapter = { title: string; start: number; end: number }; // seconds

export type ChapterCut = { name: string; title: string; start: number; end: number };

/** "01 - Opening Prayer.m4a": the number keeps the video's chapter order and makes names unique. */
export function chapterFileName(number: number, title: string, ext: string) {
  const clean = title.replace(/[\\/:*?"<>|\x00-\x1f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120).replace(/[. ]+$/, "");
  return `${String(number).padStart(2, "0")} - ${clean || `Chapter ${number}`}.${ext}`;
}

/**
 * Builds one clip per chapter. All clips share the same decoded buffer and peaks,
 * so the audio is decoded once no matter how many chapters are imported.
 */
export async function makeChapterClips(blob: Blob, chapters: Chapter[]): Promise<Clip[]> {
  const buffer = await decodeBlob(blob);
  const peaks = computePeaks(buffer, 480);
  return chapters
    .map((c) => ({
      id: crypto.randomUUID(),
      name: c.title,
      buffer,
      peaks,
      start: Math.max(0, Math.min(c.start, buffer.duration)),
      end: Math.max(0, Math.min(c.end, buffer.duration)),
    }))
    .filter((c) => c.end > c.start);
}

/**
 * Cuts each chapter out of the original audio by copying the stream (no re-encode),
 * so every file keeps the source's codec and container (`ext`).
 */
export function cutChapters(audio: Blob, ext: string, cuts: ChapterCut[]): Promise<Blob[]> {
  const safeExt = /^[a-z0-9]{1,5}$/.test(ext) ? ext : "m4a";
  const source = `source.${safeExt}`;
  const out = `chapter.${safeExt}`;
  return withFFmpeg(async (ff) => {
    await ff.writeFile(source, await fetchFile(audio));
    try {
      const files: Blob[] = [];
      for (const cut of cuts) {
        const code = await ff.exec([
          "-ss", cut.start.toFixed(3), "-i", source,
          "-t", (cut.end - cut.start).toFixed(3),
          "-vn", "-map_metadata", "-1", "-metadata", `title=${cut.title}`,
          "-c", "copy", "-y", out,
        ]);
        if (code !== 0) throw new Error(`ffmpeg exited with code ${code}`);
        const data = await ff.readFile(out);
        files.push(new Blob([data as Uint8Array<ArrayBuffer>], { type: audio.type }));
        await ff.deleteFile(out).catch(() => {});
      }
      return files;
    } finally {
      await ff.deleteFile(source).catch(() => {});
    }
  });
}

/** Stores files without compression: audio is already compressed, so deflate would only cost time. */
export async function zipFiles(files: { name: string; blob: Blob }[]): Promise<Blob> {
  const entries: Record<string, [Uint8Array, { level: 0 }]> = {};
  for (const f of files) entries[f.name] = [new Uint8Array(await f.blob.arrayBuffer()), { level: 0 }];
  return new Blob([zipSync(entries) as Uint8Array<ArrayBuffer>], { type: "application/zip" });
}
