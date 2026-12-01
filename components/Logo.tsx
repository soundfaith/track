export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={className}>
      <defs>
        <linearGradient id="track-logo-fill" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#8b7dff" />
          <stop offset="1" stopColor="#38bdf8" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="10" fill="url(#track-logo-fill)" />
      <rect x="0.5" y="0.5" width="31" height="31" rx="9.5" fill="none" stroke="white" strokeOpacity="0.2" />
      <g fill="white">
        <rect x="6.5" y="12" width="2.8" height="8" rx="1.4" />
        <rect x="11.6" y="7.5" width="2.8" height="17" rx="1.4" />
        <rect x="16.7" y="10.5" width="2.8" height="11" rx="1.4" opacity="0.55" />
        <rect x="21.8" y="13.5" width="2.8" height="5" rx="1.4" />
      </g>
    </svg>
  );
}
