/**
 * Demo editions. One build serves both:
 *
 * - `full`  — Bucketlist (trips), Nest (homes) and Table (dinners).
 * - `trips` — the focused v1 App Genie proposed on Dec 17: group trip planning
 *   only, with simple like / dislike / must-have voting, date voting, a
 *   per-person budget limit, a voting deadline and an AI plan from the votes.
 *
 * Pick with `?edition=trips` (or `?edition=full`). The choice sticks for the
 * tab session so in-app navigation keeps it; a build can also pin it with
 * VITE_EDITION.
 */
export type Edition = 'full' | 'trips';

const KEY = 'cohive:edition';

function detect(): Edition {
  const pinned = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_EDITION?.toLowerCase();
  if (pinned === 'trips' || pinned === 'full') return pinned;
  try {
    const q = new URLSearchParams(window.location.search).get('edition')?.toLowerCase();
    if (q === 'trips' || q === 'v1') {
      window.sessionStorage.setItem(KEY, 'trips');
      return 'trips';
    }
    if (q === 'full') {
      window.sessionStorage.setItem(KEY, 'full');
      return 'full';
    }
    return window.sessionStorage.getItem(KEY) === 'trips' ? 'trips' : 'full';
  } catch {
    return 'full';
  }
}

export const EDITION: Edition = detect();
export const isTrips = EDITION === 'trips';

/** Reload into the other edition (used by the switch on the You tab). */
export function switchEdition(next: Edition): void {
  try {
    window.sessionStorage.setItem(KEY, next);
    const url = new URL(window.location.href);
    url.searchParams.set('edition', next);
    url.searchParams.delete('start');
    window.location.assign(url.toString());
  } catch {
    /* ignore */
  }
}
