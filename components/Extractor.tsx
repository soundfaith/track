"use client";

import { useRef, useState } from "react";
import { decodeBlob, download, encodeMp3 } from "@/lib/audio";

type Result = { blob: Blob; title: string; ext: string };

export function Extractor({ onAdd, onClose }: { onAdd: (blob: Blob, name: string) => Promise<void>; onClose: () => void }) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(0);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [adding, setAdding] = useState(false);
  const abort = useRef<AbortController | null>(null);

  async function run(e: React.FormEvent) {
    e.preventDefault();
    if (!url.trim() || busy) return;
    setBusy(true);
    setError("");
    setResult(null);
    setLoaded(0);
    setTotal(0);
    abort.current = new AbortController();
    try {
      const res = await fetch(`/api/extract?url=${encodeURIComponent(url.trim())}`, { signal: abort.current.signal });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        throw new Error(j?.error ?? "Something went wrong.");
      }
      setTotal(Number(res.headers.get("X-Size")) || 0);
      const reader = res.body!.getReader();
      const parts: Uint8Array<ArrayBuffer>[] = [];
      let n = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value as Uint8Array<ArrayBuffer>);
        n += value.length;
        setLoaded(n);
      }
      setResult({
        blob: new Blob(parts, { type: res.headers.get("Content-Type") ?? "audio/mp4" }),
        title: decodeURIComponent(res.headers.get("X-Title") ?? "audio"),
        ext: res.headers.get("X-Ext") ?? "m4a",
      });
    } catch (err) {
      if ((err as Error).name !== "AbortError") setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const pct = total ? Math.min(100, (loaded / total) * 100) : 0;
  const safeName = result ? result.title.replace(/[\\/:*?"<>|]/g, "") : "";
  const mb = (loaded / 1048576).toFixed(1);

  return (
    <div className="rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10 sm:p-6">
      <div className="flex items-center justify-between">
        <p className="text-sm text-white/55">Paste a link to audio you’re authorized to use.</p>
        <button type="button" onClick={onClose} className="text-xs text-white/35 transition hover:text-white/70">
          Close
        </button>
      </div>

      <form onSubmit={run} className="mt-5">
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
            disabled={busy || !url.trim()}
            className="rounded-xl bg-white px-6 py-2.5 text-sm font-medium text-black transition duration-300 hover:bg-white/90 active:scale-[0.97] disabled:opacity-30"
          >
            {busy ? "Importing…" : "Import"}
          </button>
        </div>
      </form>

      {busy && (
        <div className="animate-fade-in mt-8">
          <div className="h-1 overflow-hidden rounded-full bg-white/10">
            <div
              className={`h-full rounded-full bg-gradient-to-r from-accent via-white to-accent transition-[width] duration-300 ${
                total ? "" : "animate-shimmer w-full bg-[length:200%_100%]"
              }`}
              style={total ? { width: `${pct}%` } : undefined}
            />
          </div>
          <p className="mt-3 text-sm text-white/40">{total ? `${pct.toFixed(0)}%` : `${mb} MB`} received</p>
        </div>
      )}

      {error && (
        <p role="alert" className="animate-fade-up mt-10 rounded-2xl bg-red-500/10 px-5 py-4 text-sm text-red-300 ring-1 ring-red-500/20">
          {error}
        </p>
      )}

      {result && (
        <div className="animate-fade-up mt-12 rounded-3xl bg-white/[0.04] p-6 ring-1 ring-white/10 sm:p-8">
          <p className="text-xs uppercase tracking-[0.2em] text-white/30">Ready</p>
          <h2 className="mt-3 text-balance text-xl font-medium tracking-tight sm:text-2xl">{result.title}</h2>
          <audio controls src={URL.createObjectURL(result.blob)} className="mt-6 w-full" />
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <button
              onClick={() => download(result.blob, `${safeName}.${result.ext}`)}
              className="rounded-2xl bg-white px-6 py-3.5 text-sm font-medium text-black transition hover:bg-white/90 active:scale-[0.97]"
            >
              Download .{result.ext}
            </button>
            <button
              onClick={async () => {
                try {
                  download(encodeMp3(await decodeBlob(result.blob)), `${safeName}.mp3`);
                } catch {
                  setError("Your browser couldn't convert this audio to MP3. Download the original instead.");
                }
              }}
              className="rounded-2xl px-6 py-3.5 text-sm font-medium text-white ring-1 ring-white/15 transition hover:bg-white/[0.06] active:scale-[0.97]"
            >
              Download .mp3
            </button>
            <button
              disabled={adding}
              onClick={async () => {
                setAdding(true);
                try {
                  await onAdd(result.blob, result.title);
                } catch {
                  setError("Your browser couldn't decode this format for editing. Download it instead.");
                  setAdding(false);
                }
              }}
              className="rounded-2xl px-6 py-3.5 text-sm font-medium text-white ring-1 ring-white/15 transition hover:bg-white/[0.06] active:scale-[0.97] disabled:opacity-40"
            >
              {adding ? "Adding…" : "Add to mix"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
