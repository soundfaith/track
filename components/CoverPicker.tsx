"use client";

import { useRef } from "react";

export const COVER_ACCEPT = "image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp";

type Props = {
  file: File | null;
  url: string | null;
  onFile: (file: File) => void;
  onRemove: () => void;
};

export function CoverPicker({ file, url, onFile, onRemove }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const picker = (
    <input
      ref={input}
      type="file"
      accept={COVER_ACCEPT}
      hidden
      onChange={(e) => {
        const f = e.target.files?.[0];
        if (f) onFile(f);
        e.target.value = "";
      }}
    />
  );

  if (!file || !url) {
    return (
      <button
        type="button"
        onClick={() => input.current?.click()}
        className="flex w-full items-center gap-4 rounded-2xl border border-dashed border-white/15 px-4 py-3 text-left transition hover:border-white/30 hover:bg-white/[0.03] active:scale-[0.99]"
      >
        {picker}
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-white/[0.06] text-white/50">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <rect x="3" y="3" width="18" height="18" rx="3" />
            <circle cx="9" cy="9" r="1.8" />
            <path d="m21 15-5-5L5 21" />
          </svg>
        </span>
        <span className="min-w-0">
          <span className="block text-sm text-white/80">Add cover image</span>
          <span className="block text-xs text-white/35">Optional · turns the mix into a video</span>
        </span>
      </button>
    );
  }

  return (
    <div className="flex items-center gap-3 rounded-2xl bg-white/[0.04] p-2.5 ring-1 ring-white/10">
      {picker}
      <img src={url} alt="" className="size-11 shrink-0 rounded-xl object-cover ring-1 ring-white/10" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm text-white/80">{file.name}</p>
        <button
          type="button"
          onClick={() => input.current?.click()}
          className="text-xs text-white/40 transition hover:text-white"
        >
          Replace
        </button>
      </div>
      <button
        type="button"
        onClick={onRemove}
        aria-label="Remove cover image"
        className="grid size-9 shrink-0 place-items-center rounded-full text-white/40 transition hover:bg-white/10 hover:text-white"
      >
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
          <path d="M3 3l8 8M11 3l-8 8" />
        </svg>
      </button>
    </div>
  );
}
