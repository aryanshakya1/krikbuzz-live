export function BrandLogo({
  size = 'md',
  className = '',
}: {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const dims =
    size === 'sm' ? 'h-6 w-6' : size === 'lg' ? 'h-12 w-12' : 'h-9 w-9';

  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={`${dims} shrink-0 ${className}`}
    >
      <rect width="64" height="64" rx="16" fill="var(--kb-elevated)" />
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="14"
        stroke="var(--kb-primary)"
        strokeOpacity="0.45"
        strokeWidth="2.5"
      />
      <circle cx="32" cy="32" r="13.5" fill="var(--kb-primary)" />
      <path
        d="M23.5 22C27.2 27.6 27.2 36.4 23.5 42"
        stroke="var(--kb-on-primary)"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M40.5 22C36.8 27.6 36.8 36.4 40.5 42"
        stroke="var(--kb-on-primary)"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M28.5 25L35.5 28.5M28.5 32H35.5M28.5 39L35.5 35.5"
        stroke="var(--kb-on-primary)"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
      <path
        d="M13.5 22.5C9.8 28 9.8 36 13.5 41.5"
        stroke="var(--kb-secondary)"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      <path
        d="M50.5 22.5C54.2 28 54.2 36 50.5 41.5"
        stroke="var(--kb-secondary)"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
    </svg>
  );
}
