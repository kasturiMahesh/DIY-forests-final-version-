import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement>;
// Default size so an icon never balloons to its container when no CSS sizes it
// (the reference's inline SVGs had no size, which is what made the cart icon huge).
// Context rules such as `.icon-btn svg` or `.includes-list svg` still override these attributes.
const base = { viewBox: "0 0 24 24", fill: "none", width: 18, height: 18 } as const;

export const CheckIcon = (p: P) => (
  <svg {...base} aria-hidden="true" {...p}>
    <path
      d="M20 6L9 17l-5-5"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
export const CartIcon = ({ strokeWidth = 1.8, wheels = false, ...p }: P & { wheels?: boolean }) => (
  <svg {...base} aria-hidden="true" {...p}>
    <path
      d="M3 4h2l2.4 12.2a2 2 0 0 0 2 1.6h7.6a2 2 0 0 0 2-1.6L21 8H6"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    {wheels ? (
      <>
        <circle cx="9" cy="20" r="1.4" fill="currentColor" />
        <circle cx="17" cy="20" r="1.4" fill="currentColor" />
      </>
    ) : null}
  </svg>
);
export const ChevronLeft = ({ strokeWidth = 2, ...p }: P) => (
  <svg {...base} aria-hidden="true" {...p}>
    <path
      d="M15 18l-6-6 6-6"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
export const ChevronRight = ({ strokeWidth = 2, ...p }: P) => (
  <svg {...base} aria-hidden="true" {...p}>
    <path
      d="M9 18l6-6-6-6"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
export const CloseIcon = (p: P) => (
  <svg {...base} aria-hidden="true" {...p}>
    <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);
export const MenuIcon = (p: P) => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true" {...p}>
    <path
      d="M3 6h18M3 12h18M3 18h18"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  </svg>
);
export const ArrowUp = (p: P) => (
  <svg {...base} aria-hidden="true" {...p}>
    <path
      d="M12 19V5M5 12l7-7 7 7"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
export const StarIcon = ({ filled = true }: { filled?: boolean }) => (
  <svg viewBox="0 0 20 20" aria-hidden="true" style={filled ? undefined : { fill: "var(--line)" }}>
    <path d="M10 1l2.6 5.9 6.4.6-4.8 4.3 1.4 6.2L10 14.9 4.4 18l1.4-6.2L1 7.5l6.4-.6L10 1z" />
  </svg>
);
export const BrandMark = ({ inverse = false }: { inverse?: boolean }) => (
  <svg className="brand-mark" viewBox="0 0 40 40" fill="none" aria-hidden="true">
    <circle cx="20" cy="20" r="20" fill={inverse ? "var(--bg-raised)" : "var(--forest)"} />
    <path
      d="M20 30V19M20 19C15 19 12 15 12 10C17 10 20 13 20 17C20 13 23 10 28 10C28 15 25 19 20 19Z"
      stroke={inverse ? "var(--forest)" : "var(--on-forest)"}
      strokeWidth="1.8"
      strokeLinejoin="round"
      strokeLinecap="round"
    />
  </svg>
);
export const PAY_ICONS = {
  upi: (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M4 12h16M4 6h16M4 18h10"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  ),
  card: (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3" y="6" width="18" height="13" rx="2" stroke="currentColor" strokeWidth="1.8" />
      <path d="M3 10h18" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  ),
  netbanking: (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M4 10l8-6 8 6M5 10v9h14v-9M10 19v-6h4v6"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  ),
};

export const PlayIcon = (p: P) => (
  <svg {...base} aria-hidden="true" {...p}>
    <path
      d="M8 5.5v13a.8.8 0 0 0 1.2.7l10.4-6.5a.8.8 0 0 0 0-1.4L9.2 4.8A.8.8 0 0 0 8 5.5Z"
      fill="currentColor"
    />
  </svg>
);

export const PauseIcon = (p: P) => (
  <svg {...base} aria-hidden="true" {...p}>
    <path d="M8 5.5v13M16 5.5v13" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
  </svg>
);
