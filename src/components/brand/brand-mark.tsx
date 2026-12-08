export function BrandMark({ size = 20 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect
        x="2"
        y="3"
        width="16"
        height="14"
        rx="2"
        stroke="var(--text-primary)"
        strokeWidth="1.6"
      />
      <path d="M2 7.5H18" stroke="var(--text-primary)" strokeWidth="1.4" />
      <rect x="10.5" y="1.75" width="5.5" height="3.2" rx="1" fill="var(--accent-primary)" />
      <path
        d="M5.5 11.25H13.5M5.5 14H10.5"
        stroke="var(--accent-primary)"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <BrandMark size={compact ? 20 : 22} />
      {!compact && (
        <span className="text-[16px]/[1] font-semibold tracking-[-0.02em] text-text-primary">
          RisetKit
        </span>
      )}
    </span>
  );
}
