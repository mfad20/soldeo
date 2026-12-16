export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 font-bold text-brand-700">
      <svg viewBox="0 0 32 32" className="size-8" aria-hidden>
        <rect width="32" height="32" rx="9" fill="currentColor" />
        <path d="M10 19.5c0 2 2.6 3.5 6 3.5s6-1.4 6-3.6c0-4.8-11.6-2.6-11.6-7.2 0-2 2.4-3.4 5.6-3.4 3 0 5.2 1.2 5.6 3"
          fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
      </svg>
      {!compact && <span className="text-xl tracking-tight">Soldeo</span>}
    </span>
  );
}
