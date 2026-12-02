"use client";

import { useRef, useState, type DragEvent } from "react";

// Deterministic heights so server and client render the same markup.
const BARS = Array.from({ length: 33 }, (_, i) => 22 + Math.round(78 * Math.abs(Math.sin(i * 0.47 + 0.6)) ** 1.5));

type Props = {
  variant: "hero" | "compact";
  onFiles: (files: FileList) => void;
  onLink: () => void;
};

export function Dropzone({ variant, onFiles, onLink }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);

  const dropProps = {
    onDragOver: (e: DragEvent) => { e.preventDefault(); setDrag(true); },
    onDragLeave: () => setDrag(false),
    onDrop: (e: DragEvent) => { e.preventDefault(); setDrag(false); onFiles(e.dataTransfer.files); },
  };

  const picker = (
    <input
      ref={input}
      type="file"
      accept="audio/*,video/*,.m4a,.mp3,.wav,.ogg,.aac,.flac,.mp4,.mov,.m4v,.webm"
      multiple
      hidden
      onChange={(e) => { if (e.target.files) onFiles(e.target.files); e.target.value = ""; }}
    />
  );

  if (variant === "compact") {
    return (
      <div
        {...dropProps}
        className={`animate-fade-up flex flex-col gap-4 rounded-2xl border border-dashed px-5 py-4 transition duration-300 sm:flex-row sm:items-center sm:justify-between ${
          drag ? "border-accent bg-accent/10" : "border-white/15"
        }`}
      >
        {picker}
        <p className="text-sm text-white/45">Drop more audio or video here</p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => input.current?.click()}
            className="rounded-full bg-white/10 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-white/15 active:scale-[0.97]"
          >
            Add files
          </button>
          <button
            type="button"
            onClick={onLink}
            className="rounded-full px-5 py-2.5 text-sm text-white/60 ring-1 ring-white/10 transition hover:text-white active:scale-[0.97]"
          >
            From a link
          </button>
        </div>
      </div>
    );
  }

  return (
    <section
      {...dropProps}
      className={`animate-fade-up relative overflow-hidden rounded-[2rem] px-6 py-16 text-center ring-1 transition duration-500 sm:px-14 sm:py-24 ${
        drag ? "scale-[1.01] bg-accent/10 ring-accent/60" : "bg-white/[0.03] ring-white/10"
      }`}
    >
      {picker}
      <div aria-hidden className="pointer-events-none absolute left-1/2 top-0 size-[28rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent/25 blur-[100px]" />

      <div aria-hidden className="relative mx-auto flex h-20 items-center justify-center gap-[5px]">
        {BARS.map((h, i) => (
          <span
            key={i}
            className="w-1 origin-center animate-wave rounded-full bg-gradient-to-t from-accent to-white/90"
            style={{ height: `${h}%`, animationDelay: `${(i * 90) % 1400}ms` }}
          />
        ))}
      </div>

      <h1 className="relative mt-10 text-balance text-4xl font-medium leading-[1.05] tracking-tight sm:text-6xl">
        Trim. Merge.
        <br />
        <span className="text-white/40">Export in one take.</span>
      </h1>
      <p className="relative mx-auto mt-6 max-w-md text-sm leading-relaxed text-white/50 sm:text-base">
        Drop audio or video, or paste a YouTube link. Trim to the exact moment, crossfade the joins, then export audio, or a video with your own cover image.
      </p>

      <div className="relative mt-10 flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
        <button
          type="button"
          onClick={() => input.current?.click()}
          className="w-full rounded-full bg-white px-7 py-3.5 text-sm font-medium text-black shadow-[0_0_40px_rgb(124_108_255/0.35)] transition hover:bg-white/90 active:scale-[0.97] sm:w-auto"
        >
          Choose files
        </button>
        <button
          type="button"
          onClick={onLink}
          className="w-full rounded-full px-7 py-3.5 text-sm font-medium text-white/80 ring-1 ring-white/15 transition hover:bg-white/[0.06] hover:text-white active:scale-[0.97] sm:w-auto"
        >
          Import from a link
        </button>
      </div>
      <p className="relative mt-8 text-xs text-white/30">MP3 · WAV · M4A · MP4 · MOV · WebM</p>
    </section>
  );
}
