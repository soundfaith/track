export function AboutSoundFaith() {
  return (
    <footer className="animate-fade-up border-t border-white/[0.06] bg-white/[0.02]">
      <div className="mx-auto flex max-w-4xl flex-col gap-8 px-5 py-12 sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <div className="flex gap-4">
          <img src="/soundfaith.svg" alt="" className="size-12 shrink-0 rounded-xl ring-1 ring-white/10" />
          <div>
            <h2 className="text-sm font-medium tracking-tight">About SoundFaith</h2>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-white/45">
              Track is one of the tools from SoundFaith, a growing collection of Catholic resources for prayer, Scripture,
              worship preparation and faith formation.
            </p>
          </div>
        </div>
        <a
          href="https://soundfaith.app"
          target="_blank"
          rel="noopener noreferrer"
          className="shrink-0 self-start rounded-full bg-white px-6 py-3 text-center text-sm font-medium text-black transition hover:bg-white/90 active:scale-[0.97] sm:self-center"
        >
          Explore SoundFaith →
        </a>
      </div>
    </footer>
  );
}
