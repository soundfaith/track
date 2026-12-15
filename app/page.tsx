"use client";

import { useEffect, useState } from "react";
import { AboutSoundFaith } from "@/components/AboutSoundFaith";
import { Editor } from "@/components/Editor";
import { Logo } from "@/components/Logo";
import { makeClip, type Clip } from "@/lib/audio";
import { makeChapterClips, type Chapter } from "@/lib/chapters";

const EXPORTED_KEY = "track:exported";

export default function Home() {
  const [clips, setClips] = useState<Clip[]>([]);
  const [hasExported, setHasExported] = useState(false);

  useEffect(() => {
    try {
      setHasExported(localStorage.getItem(EXPORTED_KEY) === "1");
    } catch {
      // Storage can be unavailable (e.g. private mode); the note just stays hidden.
    }
  }, []);

  function markExported() {
    setHasExported(true);
    try {
      localStorage.setItem(EXPORTED_KEY, "1");
    } catch {
      // Ignored: the note still shows for this session.
    }
  }

  async function addBlob(blob: Blob, name: string) {
    const clip = await makeClip(blob, name);
    setClips((c) => [...c, clip]);
  }

  async function addChapters(blob: Blob, chapters: Chapter[]) {
    const made = await makeChapterClips(blob, chapters);
    setClips((c) => [...c, ...made]);
  }

  return (
    <div className="relative isolate flex min-h-dvh flex-col overflow-hidden">
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
        <div className="animate-float absolute -top-40 left-1/2 size-[36rem] -translate-x-1/2 rounded-full bg-accent/20 blur-[120px]" />
        <div className="animate-float absolute top-1/2 -right-40 size-[28rem] rounded-full bg-sky-500/10 blur-[120px] [animation-delay:-6s]" />
      </div>

    <header className="animate-fade-up sticky top-0 z-30 border-b border-white/[0.06] bg-black/40 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-5 sm:px-8">
        <div className="flex items-center gap-3">
          <Logo className="size-8 drop-shadow-[0_0_14px_rgb(124_108_255/0.45)]" />
          <div className="flex flex-col leading-none">
            <span className="text-base font-medium tracking-tight">track</span>
            <a
              href="https://soundfaith.app"
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1.5 text-[11px] tracking-wide text-white/35 transition hover:text-white/70"
            >
              by SoundFaith
            </a>
          </div>
        </div>
        <span className="hidden text-xs uppercase tracking-[0.2em] text-white/30 sm:block">Private · In browser</span>
      </div>
    </header>

    <main className="mx-auto w-full max-w-4xl flex-1 px-5 pt-14 sm:px-8 sm:pt-20">
      <Editor clips={clips} setClips={setClips} onAddFiles={addBlob} onAddChapters={addChapters} onFinalExport={markExported} />
    </main>

    <p className="mx-auto w-full max-w-4xl px-5 pb-12 pt-20 text-center text-xs text-white/30 sm:px-8">
      Trimming, merging and exporting happen privately in your browser.
    </p>

    {hasExported && <AboutSoundFaith />}
    </div>
  );
}

