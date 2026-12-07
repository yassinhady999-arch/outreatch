import type { SVGProps } from "react";

/**
 * مِرسال's own marks, drawn for this site (sources in public/brand/). The logo is an initial «مـ»
 * whose loop is a message bubble; the icons follow Lucide's grid (24px, stroke 2, round ends) so
 * they sit with the rest.
 */

/** The logo, in the current text colour (public/brand/logo-mark-mono.svg). */
export function LogoMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden {...props}>
      <path
        d="M40 47H10m30 0a15 15 0 1 0 0-30 15 15 0 0 0 0 30"
        fill="none"
        stroke="currentColor"
        strokeWidth="8"
        strokeLinecap="round"
      />
      <circle cx="40" cy="32" r="4.5" fill="currentColor" />
    </svg>
  );
}

/** The logo white on a teal tile, like the app icon on a phone's home screen. */
export function LogoTile({ className = "size-9" }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={`grid shrink-0 place-items-center rounded-[22%] bg-primary text-primary-foreground shadow-sm ${className}`}
    >
      <LogoMark className="size-[70%]" />
    </span>
  );
}

const lucide = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

/** Sending out: one point branching to three numbers (the «توزيع» button). */
export function DispatchIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...lucide} {...props}>
      <circle cx="19" cy="12" r="3" />
      <path d="M16 12H3" />
      <path d="M12 12V8a3 3 0 0 0-3-3H3" />
      <path d="M12 12v4a3 3 0 0 1-3 3H3" />
    </svg>
  );
}

/** A sending number: a phone with an arrow going out (forward, to the left, in RTL). */
export function SenderIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...lucide} {...props}>
      <rect x="13" y="2" width="9" height="20" rx="2" />
      <path d="M17.5 18h.01" />
      <path d="M10 12H2" />
      <path d="m5 9-3 3 3 3" />
    </svg>
  );
}

/** The management's number: a contact card with a tick. */
export function ManagerNumberIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...lucide} {...props}>
      <rect x="2" y="4" width="20" height="16" rx="2" />
      <circle cx="8" cy="10" r="2" />
      <path d="M4.5 16c.6-1.5 2-2.5 3.5-2.5s2.9 1 3.5 2.5" />
      <path d="m14 12 2 2 4-4" />
    </svg>
  );
}

type IllustrationName =
  "empty-conversation" | "empty-search" | "empty-list" | "bot-offline" | "auth-hero";

/** A drawing from public/illustrations/ (decorative: the text next to it says the same). */
export function Illustration({
  name,
  className = "w-40",
}: {
  name: IllustrationName;
  className?: string;
}) {
  const [width, height] = name === "auth-hero" ? [480, 360] : [240, 180];
  return (
    <img
      src={`/illustrations/${name}.svg`}
      alt=""
      width={width}
      height={height}
      draggable={false}
      className={`h-auto select-none ${className}`}
    />
  );
}
