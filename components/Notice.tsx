const TEXT =
  "You may only use content that you own, have permission to use, or are otherwise authorized to use. Users are responsible for complying with applicable copyright laws and platform terms.";

export function Notice({ className = "" }: { className?: string }) {
  return <p className={`text-xs leading-relaxed text-white/30 ${className}`}>{TEXT}</p>;
}
