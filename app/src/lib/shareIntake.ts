/**
 * Share-sheet intake. The PWA manifest's `share_target` opens
 * `/?share_title=…&share_text=…&share_url=…` when someone shares a TikTok,
 * Instagram, Airbnb, Booking or Maps link to Cohive. The payload lands in the
 * link scanner as text: nothing is fetched and nothing is added until the
 * user taps Scan, so a shared link is never trusted more than a pasted one.
 */
import { sanitizeImportText } from './sanitize';

export const SHARE_PARAMS = ['share_title', 'share_text', 'share_url'] as const;

/** The shared title, text and URL as one scanner input; '' when nothing was shared. */
export function sharedTextFrom(search: string): string {
  const q = new URLSearchParams(search);
  const parts = SHARE_PARAMS.map((k) => (q.get(k) ?? '').trim()).filter(Boolean);
  // Apps often repeat the URL inside the text (or the title inside both): keep each piece once.
  const kept = parts.filter((p, i) => !parts.some((other, j) => j !== i && other.includes(p) && (other !== p || j < i)));
  return sanitizeImportText(kept.join('\n'));
}

/** The same URL without the share parameters, so a reload doesn't re-import. */
export function withoutShareParams(href: string): string {
  const url = new URL(href);
  for (const k of SHARE_PARAMS) url.searchParams.delete(k);
  return url.pathname + (url.searchParams.toString() ? '?' + url.searchParams.toString() : '') + url.hash;
}
