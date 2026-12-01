import { MAX_OVERLAP } from "@/lib/audio";

const W = 320;
const H = 72;
const EDGE = 200; // where the outgoing track ends
const OV_MAX = 120; // overlap band width at MAX_OVERLAP
const A_TOP = 6;
const B_TOP = 42;
const BAR_H = 24;

function curve(x0: number, width: number, top: number, kind: "in" | "out") {
  const steps = 20;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const g = kind === "in" ? Math.sin((t * Math.PI) / 2) : Math.cos((t * Math.PI) / 2);
    return `${(x0 + t * width).toFixed(1)},${(top + BAR_H * (1 - g)).toFixed(1)}`;
  }).join(" ");
}

export function CrossfadeControl({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const ov = (value / MAX_OVERLAP) * OV_MAX;
  const bStart = EDGE - ov;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-baseline justify-between">
        <span className="text-xs uppercase tracking-[0.2em] text-white/35">Crossfade</span>
        <span className="text-sm tabular-nums text-white/80">{value === 0 ? "Off" : `${value.toFixed(1)}s`}</span>
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Each join overlaps by ${value.toFixed(1)} seconds`}>
        <rect x={0} y={A_TOP} width={EDGE} height={BAR_H} rx={6} className="fill-white/15" />
        <rect x={bStart} y={B_TOP} width={W - bStart} height={BAR_H} rx={6} className="fill-white/25" />
        {ov > 0 && (
          <>
            <rect x={bStart} y={0} width={ov} height={H} className="fill-accent/15" />
            <polyline points={curve(bStart, ov, A_TOP, "out")} fill="none" strokeWidth={2} strokeLinejoin="round" className="stroke-accent" />
            <polyline points={curve(bStart, ov, B_TOP, "in")} fill="none" strokeWidth={2} strokeLinejoin="round" className="stroke-accent" />
          </>
        )}
      </svg>

      <input
        type="range"
        min={0}
        max={MAX_OVERLAP}
        step={0.1}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label="Crossfade length in seconds"
        className="w-full cursor-pointer accent-white"
      />

      <p className="text-xs leading-relaxed text-white/40">
        {value === 0
          ? "Hard cut: each track starts the moment the previous one ends."
          : "The ending track fades out while the next one fades in over the shaded overlap."}
      </p>
    </div>
  );
}
