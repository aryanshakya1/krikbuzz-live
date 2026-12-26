import { useState } from 'react';

const TEAM_CREST_MAP: Record<string, string> = {
  MUM: '/teams/mum.svg',
  BLR: '/teams/blr.svg',
};

export function TeamLogo({
  shortName,
  size = 'md',
  isActive = false,
  className = '',
}: {
  shortName: string;
  size?: 'sm' | 'md' | 'lg';
  isActive?: boolean;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const code = shortName.trim().toUpperCase();
  const src = TEAM_CREST_MAP[code];

  const dims =
    size === 'sm'
      ? 'h-6 w-6 text-[9px]'
      : size === 'lg'
        ? 'h-10 w-10 text-xs'
        : 'h-8 w-8 text-[10px]';

  if (!src || failed) {
    return (
      <span
        aria-hidden="true"
        className={`inline-flex items-center justify-center rounded-lg font-bold tracking-wider border shrink-0 font-['Space_Grotesk'] ${dims} ${
          isActive
            ? 'bg-kb-primary-soft text-kb-primary border-kb-primary/40'
            : 'bg-kb-elevated text-kb-muted border-kb-border'
        } ${className}`}
      >
        {code.slice(0, 3)}
      </span>
    );
  }

  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      width={size === 'sm' ? 24 : size === 'lg' ? 40 : 32}
      height={size === 'sm' ? 24 : size === 'lg' ? 40 : 32}
      onError={() => setFailed(true)}
      className={`${dims} shrink-0 object-contain select-none ${
        isActive ? 'drop-shadow-sm' : 'opacity-90'
      } ${className}`}
    />
  );
}
