"use client";

import { useState } from "react";
import { decodeBlob, download, encodeMp3 } from "@/lib/audio";

type Info = {
  title: string;
  duration: number | null;
  thumbnail: string | null;
  video: { height: number; label: string }[];
};
type Audio = { blob: Blob; title: string; ext: string };
type Progress = { loaded: number; total: number };
type Busy = "audio" | "video" | null;

async function fetchFile(url: string, onProgress: (p: Progress) => void) {
  const res = await fetch(url);
  if (!res.ok) {
    const j = await res.json().catch(() => null);
    throw new Error(j?.error ?? "Something went wrong.");
  }
  const total = Number(res.headers.get("X-Size")) || 0;
  const reader = res.body!.getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value as Uint8Array<ArrayBuffer>);
    loaded += value.length;
    onProgress({ loaded, total });
  }
  return {
    blob: new Blob(parts, { type: res.headers.get("Content-Type") ?? "application/octet-stream" }),
    title: decodeURIComponent(res.headers.get("X-Title") ?? "download"),
    ext: res.headers.get("X-Ext") ?? "bin",
  };
}

const safeName = (s: string) => s.replace(/[\\/:*?"<>|]/g, "").trim() || "download";
const duration = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function Extractor({ onAdd, onClose }: { onAdd: (blob: Blob, name: string) => Promise<void>; onClose: () => void }) {
  const [url, setUrl] = useState("");
  const [link, setLink] = useState("");
  const [info, setInfo] = useState<Info | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [audio, setAudio] = useState<Audio | null>(null);
  const [height, setHeight] = useState<number | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [progress, setProgress] = useState<Progress>({ loaded: 0, total: 0 });
  const [error, setError] = useState("");
  const [added, setAdded] = useState(false);

  async function lookup(e: React.FormEvent) {
    e.preventDefault();
    const next = url.trim();
    if (!next || lookingUp) return;
    setLookingUp(true);
    setError("");
    setInfo(null);
    setAudio(null);
    setAdded(false);
    try {
      const res = await fetch(`/api/youtube/info?url=${encodeURIComponent(next)}`);
      const j = await res.json().catch(() => null);
      if (!res.ok) throw new Error(j?.error ?? "Couldn't read that link.");
      setInfo(j as Info);
      setLink(next);
      setHeight(j.video.at(-1)?.height ?? null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLookingUp(false);
    }
  }

  // The audio is fetched once per link and reused by "Import" and "Download audio".
  async function getAudio(): Promise<Audio> {
    if (audio) return audio;
    const a = await fetchFile(`/api/extract?url=${encodeURIComponent(link)}`, setProgress);
    const result = { blob: a.blob, title: a.title, ext: a.ext };
    setAudio(result);
    return result;
  }

  async function run(kind: Busy, task: () => Promise<void>) {
    if (busy) return;
    setBusy(kind);
    setError("");
    setProgress({ loaded: 0, total: 0 });
    try {
      await task();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const importAudio = () =>
    run("audio", async () => {
      const a = await getAudio();
      try {
        await onAdd(a.blob, a.title);
      } catch {
        throw new Error("Your browser couldn't decode this audio for editing. Download it instead.");
      }
      setAdded(true);
    });

  const downloadAudio = () =>
    run("audio", async () => {
      const a = await getAudio();
      download(a.blob, `${safeName(a.title)}.${a.ext}`);
    });

  const downloadMp3 = () =>
    run("audio", async () => {
      const a = await getAudio();
      try {
        download(encodeMp3(await decodeBlob(a.blob)), `${safeName(a.title)}.mp3`);
      } catch {
        throw new Error("Your browser couldn't convert this audio to MP3. Download the original instead.");
      }
    });

  const downloadVideo = () =>
    run("video", async () => {
      if (!height) return;
      const v = await fetchFile(`/api/youtube/video?url=${encodeURIComponent(link)}&height=${height}`, setProgress);
      download(v.blob, `${safeName(v.title)} (${height}p).${v.ext}`);
    });

  const pct = progress.total ? Math.min(100, (progress.loaded / progress.total) * 100) : 0;
  const mb = (progress.loaded / 1048576).toFixed(1);

  return (
    <div className="rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10 sm:p-6">
      <div className="flex items-center justify-between">
        <p className="text-sm text-white/55">Paste a YouTube link. Use audio you’re authorized to use.</p>
        <button type="button" onClick={onClose} className="text-xs text-white/35 transition hover:text-white/70">
          Close
        </button>
      </div>

      <form onSubmit={lookup} className="mt-5">
        <div className="group flex flex-col gap-3 rounded-2xl bg-white/[0.04] p-1.5 ring-1 ring-white/10 transition focus-within:bg-white/[0.06] focus-within:ring-accent/50 sm:flex-row sm:items-center">
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="Paste a link"
            className="min-w-0 flex-1 bg-transparent px-4 py-2.5 text-base outline-none placeholder:text-white/25"
          />
          <button
            type="submit"
            disabled={lookingUp || !url.trim()}
            className="rounded-xl bg-white px-6 py-2.5 text-sm font-medium text-black transition duration-300 hover:bg-white/90 active:scale-[0.97] disabled:opacity-30"
          >
            {lookingUp ? "Looking…" : "Look up"}
          </button>
        </div>
      </form>

      {lookingUp && <div className="animate-shimmer mt-8 h-16 rounded-2xl bg-white/[0.04] bg-[length:200%_100%]" />}

      {error && (
        <p role="alert" className="animate-fade-up mt-8 rounded-2xl bg-red-500/10 px-5 py-4 text-sm text-red-300 ring-1 ring-red-500/20">
          {error}
        </p>
      )}

      {info && (
        <div className="animate-fade-up mt-10">
          <div className="flex gap-4 sm:gap-5">
            {info.thumbnail && (
              <img src={info.thumbnail} alt="" className="h-16 w-28 shrink-0 rounded-xl object-cover ring-1 ring-white/10 sm:h-20 sm:w-36" />
            )}
            <div className="min-w-0">
              <h2 className="line-clamp-2 text-balance text-base font-medium tracking-tight sm:text-lg">{info.title}</h2>
              {info.duration != null && <p className="mt-1 text-sm text-white/40">{duration(info.duration)}</p>}
            </div>
          </div>

          <div className="mt-8 grid gap-4 md:grid-cols-3">
            <div className="flex flex-col rounded-2xl bg-white/[0.04] p-5 ring-1 ring-white/10">
              <h3 className="text-sm font-medium">Import Audio Into Track</h3>
              <p className="mt-2 flex-1 text-sm leading-relaxed text-white/45">
                Trim, merge and export it with your other clips. Works for videos too; only the sound is used.
              </p>
              <button
                onClick={importAudio}
                disabled={!!busy}
                className="mt-5 rounded-xl bg-white px-5 py-3 text-sm font-medium text-black transition hover:bg-white/90 active:scale-[0.97] disabled:opacity-40"
              >
                {added ? "Added to mix" : busy === "audio" ? "Importing…" : "Import"}
              </button>
            </div>

            <div className="flex flex-col rounded-2xl bg-white/[0.04] p-5 ring-1 ring-white/10">
              <h3 className="text-sm font-medium">Download Audio</h3>
              <p className="mt-2 flex-1 text-sm leading-relaxed text-white/45">Save the sound to your device as a file.</p>
              <div className="mt-5 grid grid-cols-2 gap-2">
                <button
                  onClick={downloadAudio}
                  disabled={!!busy}
                  className="rounded-xl px-4 py-3 text-sm font-medium text-white ring-1 ring-white/15 transition hover:bg-white/[0.06] active:scale-[0.97] disabled:opacity-40"
                >
                  Original
                </button>
                <button
                  onClick={downloadMp3}
                  disabled={!!busy}
                  className="rounded-xl px-4 py-3 text-sm font-medium text-white ring-1 ring-white/15 transition hover:bg-white/[0.06] active:scale-[0.97] disabled:opacity-40"
                >
                  MP3
                </button>
              </div>
            </div>

            <div className="flex flex-col rounded-2xl bg-white/[0.04] p-5 ring-1 ring-white/10">
              <h3 className="text-sm font-medium">Download Video</h3>
              <p className="mt-2 flex-1 text-sm leading-relaxed text-white/45">Save the video file. It isn’t added to the editor.</p>
              {info.video.length ? (
                <div className="mt-5 flex gap-2">
                  <select
                    value={height ?? ""}
                    onChange={(e) => setHeight(Number(e.target.value))}
                    disabled={!!busy}
                    aria-label="Video quality"
                    className="min-w-0 flex-1 rounded-xl bg-black px-3 py-3 text-sm text-white ring-1 ring-white/15 outline-none focus:ring-accent/50"
                  >
                    {info.video.map((v) => (
                      <option key={v.height} value={v.height}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={downloadVideo}
                    disabled={!!busy || !height}
                    className="rounded-xl bg-white px-5 py-3 text-sm font-medium text-black transition hover:bg-white/90 active:scale-[0.97] disabled:opacity-40"
                  >
                    {busy === "video" ? "Downloading…" : "Download"}
                  </button>
                </div>
              ) : (
                <p className="mt-5 text-sm text-white/35">No video downloads for this link.</p>
              )}
            </div>
          </div>

          {busy && (
            <div className="animate-fade-in mt-8">
              <div className="h-1 overflow-hidden rounded-full bg-white/10">
                <div
                  className={`h-full rounded-full bg-gradient-to-r from-accent via-white to-accent transition-[width] duration-300 ${
                    progress.total ? "" : "animate-shimmer w-full bg-[length:200%_100%]"
                  }`}
                  style={progress.total ? { width: `${pct}%` } : undefined}
                />
              </div>
              <p className="mt-3 text-sm text-white/40">{progress.total ? `${pct.toFixed(0)}%` : `${mb} MB`} received</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
