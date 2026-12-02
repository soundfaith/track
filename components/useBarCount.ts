import { useEffect, useState, type RefObject } from "react";

/** How many waveform bars fit an element, at roughly one bar per `pitch` pixels. */
export function useBarCount(ref: RefObject<HTMLElement | null>, pitch = 5): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setCount(Math.max(24, Math.round(entry.contentRect.width / pitch))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, pitch]);
  return count;
}
