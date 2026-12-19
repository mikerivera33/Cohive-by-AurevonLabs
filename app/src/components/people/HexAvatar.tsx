import type { CSSProperties } from 'react';

const initials = (name: string): string => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  const a = Array.from(parts[0])[0] ?? '';
  const b = parts.length > 1 ? Array.from(parts[parts.length - 1])[0] ?? '' : '';
  return (a + b).toUpperCase();
};

/** Hex avatar — the Cohive mark carrying a person's initials. Decorative: the name is always shown beside it. */
export function HexAvatar({ name, color, size = 32, ring = false }: { name: string; color: string; size?: 20 | 32 | 44 | 72; ring?: boolean }) {
  const av = (
    <span aria-hidden className="hexAv" style={{ '--s': size + 'px', '--c': color } as CSSProperties}>
      {size > 20 ? initials(name) : ''}
    </span>
  );
  return ring ? (
    <span aria-hidden className="hexAvRing">
      {av}
    </span>
  ) : (
    av
  );
}
