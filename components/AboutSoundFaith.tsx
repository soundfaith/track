export function AboutSoundFaith() {
  return (
    <aside className="animate-fade-up mt-20 flex flex-col gap-6 rounded-3xl bg-white/[0.03] p-6 ring-1 ring-white/10 sm:flex-row sm:items-center sm:justify-between sm:p-8">
      <div className="flex gap-4">
        <img src="/soundfaith.svg" alt="" className="size-11 shrink-0 rounded-xl ring-1 ring-white/10" />
        <div>
          <h2 className="text-sm font-medium tracking-tight">About SoundFaith</h2>
          <p className="mt-1.5 max-w-md text-sm leading-relaxed text-white/45">
            Track is one of the tools from SoundFaith, a growing collection of Catholic resources for prayer, Scripture,
            worship preparation and faith formation.
          </p>
        </div>
      </div>
      <a
        href="https://soundfaith.app"
        target="_blank"
        rel="noopener noreferrer"
        className="shrink-0 rounded-xl bg-white px-5 py-3 text-center text-sm font-medium text-black transition hover:bg-white/90 active:scale-[0.97]"
      >
        Explore SoundFaith →
      </a>
    </aside>
  );
}
