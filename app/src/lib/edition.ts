/**
 * Demo editions. One build serves both:
 *
 * - `full`  — Bucketlist (trips), Nest (homes) and Table (dinners).
 * - `trips` — the focused v1 App Genie proposed on Dec 17: group trip planning
 *   only, with simple like / dislike / must-have voting, date voting, a
 *   per-person budget limit, a voting deadline and an AI plan from the votes.
 *
 * Pick with `?edition=trips`; no parameter (or `?edition=full`) is the full
 * app. The app has no client-side routing, so the parameter stays in the URL
 * while you navigate. A build can also pin the edition with VITE_EDITION.
 */
export type Edition = 'full' | 'trips';

function detect(): Edition {
  const pinned = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_EDITION?.toLowerCase();
  if (pinned === 'trips' || pinned === 'full') return pinned;
  try {
    const q = new URLSearchParams(window.location.search).get('edition')?.toLowerCase();
    if (q === 'trips' || q === 'v1') {
      return 'trips';
    }
    if (q === 'full') {
      return 'full';
    }
    // No parameter means the full app, so the plain link always shows it.
    return 'full';
  } catch {
    return 'full';
  }
}

export const EDITION: Edition = detect();
export const isTrips = EDITION === 'trips';

/** Reload into the other edition (used by the switch on the You tab). */
export function switchEdition(next: Edition): void {
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('edition', next);
    url.searchParams.delete('start');
    window.location.assign(url.toString());
  } catch {
    /* ignore */
  }
}
