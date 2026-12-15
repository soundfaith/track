"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { download, encodeMp3, encodeWav, fmt, layout, mixPeaks, play, resamplePeaks, BufferPlayer, render, type Clip, type Format } from "@/lib/audio";
import { useBarCount } from "./useBarCount";
import { CrossfadeControl } from "./CrossfadeControl";
import { Segmented } from "./Segmented";
import { Notice } from "./Notice";
import { Extractor } from "./Extractor";
import { Modal } from "./Modal";
import { Dropzone } from "./Dropzone";
import { CoverPicker } from "./CoverPicker";
import { renderVideo } from "@/lib/video";
import type { Chapter } from "@/lib/chapters";

type Handle = "start" | "end";

type Props = {
  clips: Clip[];
  setClips: React.Dispatch<React.SetStateAction<Clip[]>>;
  onAddFiles: (blob: Blob, name: string) => Promise<void>;
  onAddChapters: (blob: Blob, chapters: Chapter[]) => Promise<void>;
  onFinalExport: () => void;
};

export function Editor({ clips, setClips, onAddFiles, onAddChapters, onFinalExport }: Props) {
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [format, setFormat] = useState<Format>("wav");
  const [overlap, setOverlap] = useState(1);
  const [linkOpen, setLinkOpen] = useState(false);
  const [pending, setPending] = useState<{ id: string; name: string }[]>([]);
  const [cover, setCover] = useState<File | null>(null);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [videoProgress, setVideoProgress] = useState<number | null>(null);

  useEffect(() => {
    if (!cover) return;
    const url = URL.createObjectURL(cover);
    setCoverUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [cover]);

  async function addClip(blob: Blob, name: string) {
    const id = crypto.randomUUID();
    setPending((p) => [...p, { id, name }]);
    try {
      await onAddFiles(blob, name);
    } finally {
      setPending((p) => p.filter((x) => x.id !== id));
    }
  }

  async function addChapterClips(blob: Blob, chapters: Chapter[]) {
    const id = crypto.randomUUID();
    setPending((p) => [...p, { id, name: `${chapters.length} chapters` }]);
    try {
      await onAddChapters(blob, chapters);
    } finally {
      setPending((p) => p.filter((x) => x.id !== id));
    }
  }

  async function addFiles(files: FileList | File[]) {
    setError("");
    for (const f of Array.from(files)) {
      try {
        await addClip(f, f.name.replace(/\.[^.]+$/, ""));
      } catch {
        const isVideo = /\.(mp4|mov|m4v|webm)$/i.test(f.name) || f.type.startsWith("video/");
        setError(
          isVideo
            ? `Your browser can't read the audio in “${f.name}”. Try an MP4 with AAC audio, or extract the audio first.`
            : `Couldn't read “${f.name}”. Try MP3, WAV, M4A, OGG, MP4 or MOV.`,
        );
      }
    }
  }

  function update(id: string, patch: Partial<Clip>) {
    setClips((cs) => cs.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    setClips((cs) => {
      const from = cs.findIndex((c) => c.id === active.id);
      const to = cs.findIndex((c) => c.id === over.id);
      return from < 0 || to < 0 ? cs : arrayMove(cs, from, to);
    });
  }

  async function exportClips(list: Clip[], name: string, fade: number) {
    setExporting(true);
    setError("");
    try {
      const buf = await render(list, fade);
      const blob = format === "mp3" ? encodeMp3(buf) : encodeWav(buf);
      download(blob, `${name}.${format}`);
      return true;
    } catch {
      setError("Export failed. The audio may be too large for this device.");
      return false;
    } finally {
      setExporting(false);
    }
  }

  const baseName = clips.length === 1 ? clips[0].name : "track-merge";

  async function exportAll() {
    const ok = await exportClips(clips, baseName, overlap);
    if (ok) onFinalExport();
  }

  async function exportVideo() {
    if (!cover) return;
    setExporting(true);
    setError("");
    setVideoProgress(0);
    try {
      const audio = encodeWav(await render(clips, overlap));
      const video = await renderVideo(cover, audio, (p) => setVideoProgress(p));
      download(video, `${baseName}.mp4`);
      onFinalExport();
    } catch (err) {
      console.error("video export", err);
      setError("Video export failed. Try a different image, or export audio instead.");
    } finally {
      setExporting(false);
      setVideoProgress(null);
    }
  }

  return (
    <div>
      <Dropzone
        variant={pending.length > 0 || clips.length > 0 ? "compact" : "hero"}
        onFiles={(files) => void addFiles(files)}
        onLink={() => setLinkOpen(true)}
      />

      <Modal open={linkOpen} onClose={() => setLinkOpen(false)} title="Import from a link">
        <Extractor
          onAdd={async (b, n) => { await addClip(b, n); setLinkOpen(false); }}
          onAddChapters={async (b, chs) => { await addChapterClips(b, chs); setLinkOpen(false); }}
        />
      </Modal>

      {error && (
        <p role="alert" className="animate-fade-up mt-6 rounded-2xl bg-red-500/10 px-5 py-4 text-sm text-red-300 ring-1 ring-red-500/20">
          {error}
        </p>
      )}

      {(clips.length > 0 || pending.length > 0) && (
        <div className="mt-14 flex items-baseline justify-between">
          <h2 className="text-xs uppercase tracking-[0.2em] text-white/35">Tracks · drag to reorder</h2>
          <span className="text-xs tabular-nums text-white/30">{clips.length} {clips.length === 1 ? "clip" : "clips"}</span>
        </div>
      )}

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={clips.map((c) => c.id)} strategy={verticalListSortingStrategy}>
          <ul className="mt-5 space-y-5">
            {clips.map((c, i) => (
              <ClipCard
                key={c.id}
                clip={c}
                index={i}
                onChange={(p) => update(c.id, p)}
                onRemove={() => setClips((cs) => cs.filter((x) => x.id !== c.id))}
                onSave={() => void exportClips([c], c.name, 0)}
                disabled={exporting}
                format={format}
              />
            ))}
            {pending.map((p) => (
              <li key={p.id}>
                <PendingClip name={p.name} />
              </li>
            ))}
          </ul>
        </SortableContext>
      </DndContext>

      {clips.length > 0 && (
        <FinalMix
          clips={clips}
          overlap={overlap}
          onOverlap={setOverlap}
          format={format}
          onFormat={setFormat}
          exporting={exporting}
          onExport={exportAll}
          cover={cover}
          coverUrl={coverUrl}
          onCover={setCover}
          videoProgress={videoProgress}
          onExportVideo={exportVideo}
          single={clips.length === 1}
        />
      )}
    </div>
  );
}

function FinalMix({
  clips, overlap, onOverlap, format, onFormat, exporting, onExport,
  cover, coverUrl, onCover, videoProgress, onExportVideo, single,
}: {
  clips: Clip[];
  overlap: number;
  onOverlap: (v: number) => void;
  format: Format;
  onFormat: (f: Format) => void;
  exporting: boolean;
  onExport: () => void;
  cover: File | null;
  coverUrl: string | null;
  onCover: (f: File | null) => void;
  videoProgress: number | null;
  onExportVideo: () => void;
  single: boolean;
}) {
  const { starts, fades, total: dur } = layout(clips, overlap);
  const [pos, setPos] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const player = useRef<BufferPlayer | null>(null);
  const mix = useRef<{ clips: Clip[]; overlap: number; buffer: AudioBuffer } | null>(null);
  const version = useRef(0);
  const track = useRef<HTMLDivElement>(null);
  const scrubbing = useRef(false);
  const barCount = useBarCount(track);
  const bars = useMemo(() => mixPeaks(clips, overlap, barCount), [clips, overlap, barCount]);

  // Edits invalidate the rendered mix and stop playback.
  useEffect(() => {
    setPos((p) => Math.min(p, dur));
    return () => {
      version.current++;
      player.current?.pause();
      player.current = null;
      mix.current = null;
      setPlaying(false);
    };
  }, [clips, overlap]);

  useEffect(() => {
    if (!playing) return;
    let id = 0;
    const tick = () => {
      if (!scrubbing.current && player.current) setPos(player.current.time());
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [playing]);

  async function toggle() {
    if (playing) {
      const p = player.current;
      if (p) {
        p.pause();
        setPos(p.time());
      }
      setPlaying(false);
      return;
    }
    if (loading || dur <= 0) return;
    const v = version.current;
    setLoading(true);
    try {
      let buffer: AudioBuffer;
      if (mix.current && mix.current.clips === clips && mix.current.overlap === overlap) {
        buffer = mix.current.buffer;
      } else {
        buffer = await render(clips, overlap);
        if (v !== version.current) return;
        mix.current = { clips, overlap, buffer };
      }
      const from = pos >= dur - 0.05 ? 0 : pos;
      player.current = new BufferPlayer(buffer, () => {
        setPlaying(false);
        setPos(dur);
      });
      player.current.play(from);
      setPos(from);
      setPlaying(true);
    } finally {
      setLoading(false);
    }
  }

  function timeAt(x: number) {
    const r = track.current!.getBoundingClientRect();
    return Math.min(dur, Math.max(0, ((x - r.left) / r.width) * dur));
  }

  function seekTo(t: number) {
    setPos(t);
    player.current?.seek(t);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    const step = e.shiftKey ? 10 : 5;
    if (e.key === "ArrowLeft") seekTo(Math.max(0, pos - step));
    else if (e.key === "ArrowRight") seekTo(Math.min(dur, pos + step));
    else return;
    e.preventDefault();
  }

  const frac = dur > 0 ? (pos / dur) * 100 : 0;
  const joins = fades
    .map((f, i) => ({ f, s: starts[i], i }))
    .filter((j) => j.i > 0 && j.f > 0);

  return (
    <section className="animate-fade-up relative mt-10 overflow-hidden rounded-[2rem] bg-gradient-to-b from-white/[0.09] to-white/[0.02] p-6 ring-1 ring-white/15 sm:mt-12 sm:p-10">
      <div className="pointer-events-none absolute -top-24 left-1/2 size-80 -translate-x-1/2 rounded-full bg-accent/20 blur-3xl" />

      <div className="relative flex items-end justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-white/40">Final mix</p>
          <p className="mt-2 text-3xl font-medium tabular-nums tracking-tight sm:text-4xl">
            {fmt(pos)} <span className="text-white/25">/ {fmt(dur)}</span>
          </p>
        </div>
        <button
          onClick={toggle}
          disabled={dur <= 0}
          aria-label={playing ? "Pause final mix" : "Play final mix"}
          className="grid size-14 shrink-0 place-items-center rounded-full bg-white text-black shadow-[0_10px_40px_-10px_rgb(124_108_255/0.8)] transition hover:scale-105 active:scale-95 disabled:opacity-40"
        >
          {loading ? (
            <span className="size-3 animate-pulse rounded-full bg-black" />
          ) : playing ? (
            <svg width="16" height="16" viewBox="0 0 14 14" fill="currentColor"><rect x="2" y="2" width="10" height="10" rx="2" /></svg>
          ) : (
            <svg width="16" height="16" viewBox="0 0 14 14" fill="currentColor"><path d="M3 1.8v10.4a.6.6 0 0 0 .9.5l8.3-5.2a.6.6 0 0 0 0-1L3.9 1.3a.6.6 0 0 0-.9.5Z" /></svg>
          )}
        </button>
      </div>

      <div
        ref={track}
        role="slider"
        tabIndex={0}
        aria-label="Seek final mix"
        aria-valuemin={0}
        aria-valuemax={dur}
        aria-valuenow={pos}
        aria-valuetext={fmt(pos)}
        onKeyDown={onKeyDown}
        onPointerDown={(e) => {
          scrubbing.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          seekTo(timeAt(e.clientX));
        }}
        onPointerMove={(e) => {
          if (scrubbing.current) seekTo(timeAt(e.clientX));
        }}
        onPointerUp={() => (scrubbing.current = false)}
        onPointerCancel={() => (scrubbing.current = false)}
        className="relative mt-8 h-40 cursor-pointer touch-none select-none rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-white/30"
      >
        {joins.map((j) => (
          <div
            key={j.i}
            className="pointer-events-none absolute inset-y-0 bg-accent/15"
            style={{ left: `${(j.s / dur) * 100}%`, width: `${(j.f / dur) * 100}%` }}
          />
        ))}
        <div className="pointer-events-none absolute inset-0 flex items-center">
          {bars.map((p, i) => {
            const x = ((i + 0.5) / bars.length) * 100;
            return (
              <span key={i} className="flex h-full min-w-0 flex-1 items-center justify-center">
                <span
                  className={`w-[60%] rounded-full transition-colors duration-150 ${x <= frac ? "bg-white" : "bg-white/20"}`}
                  style={{ height: `${Math.max(8, p * 160)}px` }}
                />
              </span>
            );
          })}
        </div>
        <div className="pointer-events-none absolute inset-y-0 w-px bg-white shadow-[0_0_12px_2px_rgb(255_255_255/0.5)]" style={{ left: `${frac}%` }} />
      </div>

      <div className="relative mt-5 flex justify-between text-xs tabular-nums text-white/35">
        <span>0:00</span>
        <span>{fmt(dur)}</span>
      </div>

      <div className="relative mt-8 flex flex-col gap-8 border-t border-white/10 pt-8 md:flex-row md:items-end md:justify-between">
        <div className="w-full md:max-w-sm">
          <CrossfadeControl value={overlap} onChange={onOverlap} />
        </div>
        <div className="flex w-full flex-col gap-3 md:w-80">
          <CoverPicker file={cover} url={coverUrl} onFile={onCover} onRemove={() => onCover(null)} />
          <Segmented
            label="Audio format"
            value={format}
            onChange={onFormat}
            options={[
              { value: "wav" as Format, label: "WAV" },
              { value: "mp3" as Format, label: "MP3" },
            ]}
          />
          {cover ? (
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={onExport}
                disabled={exporting || dur <= 0}
                className="whitespace-nowrap rounded-2xl bg-white/10 px-4 py-4 text-sm font-medium text-white ring-1 ring-white/10 transition hover:bg-white/15 active:scale-[0.97] disabled:opacity-40"
              >
                Export audio
              </button>
              <button
                onClick={onExportVideo}
                disabled={exporting || dur <= 0}
                className="whitespace-nowrap rounded-2xl bg-white px-4 py-4 text-sm font-medium text-black transition hover:bg-white/90 active:scale-[0.97] disabled:opacity-40"
              >
                {videoProgress !== null ? `Rendering ${Math.round(videoProgress * 100)}%` : "Export video"}
              </button>
            </div>
          ) : (
            <button
              onClick={onExport}
              disabled={exporting || dur <= 0}
              className="w-full whitespace-nowrap rounded-2xl bg-white px-8 py-4 text-sm font-medium text-black transition hover:bg-white/90 active:scale-[0.97] disabled:opacity-40"
            >
              {exporting ? "Rendering…" : `${single ? "Download" : "Merge & download"} .${format}`}
            </button>
          )}
        </div>
      </div>
      <Notice className="relative mt-6 text-center md:text-right" />
    </section>
  );
}

function PendingClip({ name }: { name: string }) {
  return (
    <div role="status" aria-label={`Loading ${name}`} className="animate-fade-up relative overflow-hidden rounded-3xl bg-white/[0.04] p-5 ring-1 ring-white/10 sm:p-6">
      <div aria-hidden className="select-none blur-md">
        <p className="truncate text-sm text-white/70">{name}</p>
        <div className="mt-5 h-20 rounded-xl bg-white/[0.06]" />
      </div>
      <div className="absolute inset-0 grid place-items-center">
        <div className="flex items-center gap-3 rounded-full bg-black/50 px-4 py-2 text-xs tracking-wide text-white/75 ring-1 ring-white/10 backdrop-blur-md">
          <span className="size-3.5 animate-spin rounded-full border-2 border-white/20 border-t-white" />
          Preparing audio
        </div>
      </div>
    </div>
  );
}

function ClipCard({
  clip, index, onChange, onRemove, onSave, disabled, format,
}: {
  clip: Clip;
  index: number;
  onChange: (p: Partial<Clip>) => void;
  onRemove: () => void;
  onSave: () => void;
  disabled: boolean;
  format: Format;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: clip.id });
  const [playing, setPlaying] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  const d = clip.buffer.duration;
  const a = (clip.start / d) * 100;
  const b = (clip.end / d) * 100;
  const gap = Math.min(0.1, d / 2);
  const trackRef = useRef<HTMLDivElement>(null);
  const barCount = useBarCount(trackRef);
  const shownPeaks = useMemo(() => resamplePeaks(clip.peaks, barCount), [clip.peaks, barCount]);
  const dragging = useRef<Handle | null>(null);

  function apply(which: Handle, t: number) {
    if (which === "start") onChange({ start: Math.max(0, Math.min(t, clip.end - gap)) });
    else onChange({ end: Math.min(d, Math.max(t, clip.start + gap)) });
  }

  function timeAt(x: number) {
    const r = trackRef.current!.getBoundingClientRect();
    return Math.min(d, Math.max(0, ((x - r.left) / r.width) * d));
  }

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    const t = timeAt(e.clientX);
    const which: Handle = Math.abs(t - clip.start) <= Math.abs(t - clip.end) ? "start" : "end";
    dragging.current = which;
    e.currentTarget.setPointerCapture(e.pointerId);
    apply(which, t);
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (dragging.current) apply(dragging.current, timeAt(e.clientX));
  }

  function onKeyDown(which: Handle, e: React.KeyboardEvent) {
    const step = e.shiftKey ? 1 : 0.1;
    const dir = e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : 0;
    if (!dir) return;
    e.preventDefault();
    apply(which, (which === "start" ? clip.start : clip.end) + dir * step);
  }

  useEffect(() => () => stop.current?.(), []);

  function toggle() {
    if (playing) {
      stop.current?.();
      return;
    }
    setPlaying(true);
    stop.current = play(clip, () => setPlaying(false));
  }

  const iconBtn = "grid size-9 place-items-center rounded-full text-white/50 transition hover:bg-white/10 hover:text-white disabled:opacity-20 disabled:hover:bg-transparent";

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`rounded-3xl bg-white/[0.04] p-5 ring-1 transition-[box-shadow,opacity] duration-300 sm:p-6 ${
        isDragging ? "relative z-10 scale-[1.01] bg-white/[0.08] opacity-90 ring-accent/50 shadow-2xl shadow-black/50" : "ring-white/10"
      }`}
    >
      <div className="animate-fade-up" style={{ animationDelay: `${Math.min(index, 5) * 60}ms` }}>
      <div className="flex items-center gap-3">
        <button
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={`Reorder ${clip.name}. Press space, then arrow keys to move.`}
          className="grid h-11 w-6 shrink-0 cursor-grab touch-none place-items-center rounded-md text-white/30 transition hover:text-white/70 focus-visible:text-white active:cursor-grabbing"
        >
          <svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor" aria-hidden>
            <circle cx="2" cy="2" r="1.5" /><circle cx="8" cy="2" r="1.5" />
            <circle cx="2" cy="8" r="1.5" /><circle cx="8" cy="8" r="1.5" />
            <circle cx="2" cy="14" r="1.5" /><circle cx="8" cy="14" r="1.5" />
          </svg>
        </button>
        <button
          onClick={toggle}
          aria-label={playing ? "Stop" : "Play trimmed section"}
          className={`grid size-11 shrink-0 place-items-center rounded-full bg-white text-black transition active:scale-90 ${playing ? "animate-pulse-ring" : ""}`}
        >
          {playing ? (
            <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor"><rect x="2" y="2" width="10" height="10" rx="2" /></svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor"><path d="M3 1.8v10.4a.6.6 0 0 0 .9.5l8.3-5.2a.6.6 0 0 0 0-1L3.9 1.3a.6.6 0 0 0-.9.5Z" /></svg>
          )}
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{clip.name}</p>
          <p className="text-xs tabular-nums text-white/40">
            {fmt(clip.end - clip.start)} <span className="text-white/20">of {fmt(d)}</span>
          </p>
        </div>
        <button className={iconBtn} onClick={onRemove} aria-label={`Remove ${clip.name}`}>✕</button>
      </div>

      <div
        ref={trackRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => (dragging.current = null)}
        onPointerCancel={() => (dragging.current = null)}
        className="relative mt-5 h-20 cursor-pointer touch-none select-none"
      >
        <div className="pointer-events-none absolute inset-0 flex items-center">
          {shownPeaks.map((p, i) => {
            const pos = (i / shownPeaks.length) * 100;
            const inside = pos >= a && pos <= b;
            return (
              <span key={i} className="flex h-full min-w-0 flex-1 items-center justify-center">
                <span
                  className={`w-[60%] rounded-full transition-colors duration-300 ${inside ? "bg-white/80" : "bg-white/15"}`}
                  style={{ height: `${Math.max(6, p * 80)}px` }}
                />
              </span>
            );
          })}
        </div>
        <div className="pointer-events-none absolute inset-y-0 border-x-2 border-accent" style={{ left: `${a}%`, right: `${100 - b}%` }} />
        {(["start", "end"] as const).map((which) => (
          <div
            key={which}
            role="slider"
            tabIndex={0}
            aria-label={which === "start" ? "Trim start" : "Trim end"}
            aria-valuemin={0}
            aria-valuemax={d}
            aria-valuenow={clip[which]}
            aria-valuetext={fmt(clip[which])}
            onKeyDown={(e) => onKeyDown(which, e)}
            className="absolute inset-y-0 flex w-8 -translate-x-1/2 items-center justify-center outline-none focus-visible:[&>span]:bg-white"
            style={{ left: `${which === "start" ? a : b}%` }}
          >
            <span className="h-10 w-2.5 rounded-full bg-accent shadow-[0_0_0_4px_rgb(11_11_15/0.6)] transition-transform duration-200 active:scale-y-110" />
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between text-xs tabular-nums text-white/40">
        <span>{fmt(clip.start)}</span>
        <span>{fmt(clip.end)}</span>
      </div>

      <div className="mt-5 flex flex-col gap-3 border-t border-white/10 pt-5 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-white/40">Drag the handles to trim. Only the highlighted part is saved.</p>
        <button
          onClick={onSave}
          disabled={disabled}
          className="self-start rounded-full px-4 py-2 text-xs font-medium text-white ring-1 ring-white/15 transition hover:bg-white/10 active:scale-[0.97] disabled:opacity-40 sm:self-auto"
        >
          Save trim as .{format}
        </button>
      </div>
      </div>
    </li>
  );
}
