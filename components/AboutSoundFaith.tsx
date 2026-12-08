export function AboutSoundFaith() {
  return (
    <footer className="animate-fade-up border-t border-white/[0.06]">
      <div className="mx-auto flex max-w-4xl items-center justify-between gap-4 px-5 py-5 sm:px-8">
        <div className="flex items-center gap-2.5 text-xs text-white/40">
          <img src="/soundfaith.svg" alt="" className="size-5 shrink-0 rounded-md opacity-80" />
          <p>
            <span className="font-medium text-white/65">Built by SoundFaith</span>
            <span className="hidden sm:inline">
              <span className="mx-1.5">·</span>
              Catholic prayer, Scripture, worship and formation tools.
            </span>
          </p>
        </div>
        <a
          href="https://soundfaith.app"
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs font-medium text-white/60 transition hover:text-white"
        >
          Explore SoundFaith →
        </a>
      </div>
    </footer>
  );
}
