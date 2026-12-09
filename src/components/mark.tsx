import { useId } from "react";

/** Geometric P from the Polysium mark: three separate blocks, periwinkle gradient. */
export function Mark({ className, title }: { className?: string; title?: string }) {
  const grad = `polysium-${useId().replace(/:/g, "")}`;
  return (
    <svg
      viewBox="0 0 434 473"
      className={className}
      role={title ? "img" : "presentation"}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <defs>
        <linearGradient id={grad} x1="217" y1="0" x2="217" y2="480" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#e7ebff" />
          <stop offset="38%" stopColor="#8b9cff" />
          <stop offset="100%" stopColor="#6e7cf5" />
        </linearGradient>
      </defs>
      <g fill={`url(#${grad})`}>
        <path d="M0 189L154 116V397L0 473Z" />
        <path d="M156 1H296V114H156Z" />
        <path d="M297 116H434V229L297 295Z" />
      </g>
    </svg>
  );
}
