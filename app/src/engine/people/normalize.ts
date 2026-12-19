/** Normalisers shared by the index, the contact importer and the query parser. */

/** Accent-, case- and emoji-insensitive name key. "  José  Núñez 🐝" → "jose nunez". */
export function normName(raw: string): string {
  return String(raw ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}' -]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normEmail(raw: string): string {
  const e = String(raw ?? '').trim().toLowerCase();
  return /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[a-z]{2,}$/i.test(e) && e.length <= 254 ? e : '';
}

/** Digits only, compared on the last 10 so "+1 (212) 555-0100" matches "212 555 0100". */
export function normPhone(raw: string): string {
  const d = String(raw ?? '').replace(/\D+/g, '');
  return d.length >= 7 ? d.slice(-10) : '';
}

/** Free text for matching queries: lower-case, accent-free, single-spaced. */
export function normText(raw: string): string {
  return String(raw ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[^\p{L}\p{N}\p{Extended_Pictographic}' $-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const memberAnchor = (id: string | number): string => 'm:' + String(id);
export const contactAnchor = (id: string): string => 'c:' + id;

/** Whole dollars when round, cents otherwise: 3800 → "$38", 3850 → "$38.50". */
export function dollars(cents: number): string {
  const abs = Math.abs(Math.round(cents));
  const whole = abs % 100 === 0;
  const s = whole ? String(abs / 100) : (abs / 100).toFixed(2);
  return '$' + s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "June" within the same year as `now`, else "June 2025". */
export function monthLabel(iso: string, now: Date): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'a while';
  const m = MONTHS[d.getUTCMonth()];
  return d.getUTCFullYear() === now.getUTCFullYear() ? m : `${m} ${d.getUTCFullYear()}`;
}

export const DAY_MS = 86_400_000;
