/**
 * v1 (Trips edition) decision state: simple like / dislike / must-have votes,
 * date voting, a per-person budget limit and a voting deadline.
 *
 * Kept in memory for the session, like the rest of the trip's votes (see the
 * persistence policy in lib/storage.ts). A module-level store so the state
 * survives switching between trip sub-views.
 */
import { useSyncExternalStore } from 'react';

import type { MemberId } from '../engine/ledger';

export type Vote = 'like' | 'dislike' | 'must';

/** A stay option pasted in as a link — shown with a link preview card. */
export interface StayOption {
  id: string;
  title: string;
  host: string;
  /** Where the link came from — drives the preview badge colour. */
  site: 'Airbnb' | 'Booking.com' | 'Instagram' | 'Link';
  url: string;
  /** Per person, per night, USD. */
  perNight: number;
  rating: number;
  hood: string;
  blurb: string;
  /** Gradient used as the preview "photo". */
  art: string;
}

export interface DateWindow {
  id: string;
  label: string;
  sub: string;
  nights: number;
}

export interface DecideState {
  /** key → memberId → vote. Keys: `spot:<id>` or `stay:<id>`. */
  votes: Record<string, Record<string, Vote>>;
  /** window id → member ids who can make it. */
  dateVotes: Record<string, MemberId[]>;
  lockedDates: string | null;
  /** Per person, per night, USD. */
  stayLimit: number;
  stays: StayOption[];
  /** Epoch ms when voting closes. */
  deadline: number;
  nudgedAt: number | null;
}

export const DATE_WINDOWS: DateWindow[] = [
  { id: 'sep1', label: 'Sep 1 – 4', sub: 'Labor Day weekend', nights: 3 },
  { id: 'sep17', label: 'Sep 17 – 21', sub: 'After the rush', nights: 4 },
  { id: 'oct8', label: 'Oct 8 – 11', sub: 'Autumn colours', nights: 3 },
];

const SEED_STAYS: StayOption[] = [
  {
    id: 'shibuya-loft',
    title: 'Shibuya loft · 2BR near the crossing',
    host: 'airbnb.com',
    site: 'Airbnb',
    url: 'https://www.airbnb.com/rooms/shibuya-loft',
    perNight: 74,
    rating: 4.92,
    hood: 'Shibuya',
    blurb: 'Sleeps 4 · 6 min walk to Shibuya Station',
    art: 'linear-gradient(135deg,#FF8A80 0%,#FF5A5F 45%,#7B1E3A 100%)',
  },
  {
    id: 'asakusa-ryokan',
    title: 'Asakusa ryokan with onsen',
    host: 'booking.com',
    site: 'Booking.com',
    url: 'https://www.booking.com/hotel/jp/asakusa-ryokan',
    perNight: 118,
    rating: 9.1,
    hood: 'Asakusa',
    blurb: 'Tatami rooms · breakfast included · Senso-ji views',
    art: 'linear-gradient(135deg,#8FD0FF 0%,#1B4FD8 55%,#0A1F5C 100%)',
  },
  {
    id: 'shinjuku-capsule',
    title: 'Design capsule hotel, Shinjuku',
    host: 'instagram.com',
    site: 'Instagram',
    url: 'https://www.instagram.com/p/shinjuku-capsule',
    perNight: 42,
    rating: 4.6,
    hood: 'Shinjuku',
    blurb: 'Saved from @tokyostays · rooftop bar',
    art: 'linear-gradient(135deg,#FCD34D 0%,#E1306C 55%,#5B21B6 100%)',
  },
];

// Seeded votes from the rest of the crew, so the demo opens mid-decision.
// Member 1 is "You" and starts with no votes.
const SEED_VOTES: Record<string, Record<string, Vote>> = {
  'stay:shibuya-loft': { 2: 'must', 3: 'like' },
  'stay:asakusa-ryokan': { 2: 'like', 3: 'dislike' },
  'stay:shinjuku-capsule': { 3: 'like' },
};

function seedSpotVotes(spotIds: number[]): Record<string, Record<string, Vote>> {
  const out: Record<string, Record<string, Vote>> = {};
  // Deterministic pattern: a few clear favourites, a few splits, a few duds.
  const pattern: [Vote | null, Vote | null][] = [
    ['must', 'like'],
    ['like', 'like'],
    ['like', null],
    ['must', 'must'],
    ['like', 'dislike'],
    [null, 'like'],
    ['dislike', 'like'],
    ['like', null],
    [null, null],
    ['like', 'like'],
    ['dislike', null],
    ['like', 'must'],
    [null, 'dislike'],
    ['like', null],
    [null, null],
  ];
  spotIds.forEach((id, i) => {
    const [maya, ben] = pattern[i % pattern.length];
    const row: Record<string, Vote> = {};
    if (maya) row[2] = maya;
    if (ben) row[3] = ben;
    out['spot:' + id] = row;
  });
  return out;
}

const DAY = 24 * 60 * 60 * 1000;

// One decision state per trip, so switching or creating a trip never shows
// another trip's stays, votes or deadline. `state` is the trip on screen.
const byTrip = new Map<string, DecideState>();
let state: DecideState | null = null;
let currentKey = '';
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

/**
 * Select (and seed on first sight) the decision state for a trip. The demo
 * Tokyo trip opens mid-decision; any other trip starts clean.
 */
export function initDecide(tripKey: string, spotIds: number[], demo: boolean): void {
  if (tripKey === currentKey && state) return;
  if (state && currentKey) byTrip.set(currentKey, state);
  currentKey = tripKey;
  const existing = byTrip.get(tripKey);
  // Other components (the trip header) read this store too; tell them.
  queueMicrotask(emit);
  if (existing) {
    state = existing;
    return;
  }
  state = demo
    ? {
        votes: { ...seedSpotVotes(spotIds), ...SEED_VOTES },
        dateVotes: { sep1: [2, 3], sep17: [3], oct8: [2] },
        lockedDates: null,
        stayLimit: 90,
        stays: SEED_STAYS.map((st) => ({ ...st })),
        deadline: Date.now() + 2 * DAY - 3 * 60 * 60 * 1000,
        nudgedAt: null,
      }
    : {
        votes: {},
        dateVotes: {},
        lockedDates: null,
        stayLimit: 90,
        stays: [],
        deadline: Date.now() + 3 * DAY,
        nudgedAt: null,
      };
  byTrip.set(tripKey, state);
}

function set(next: Partial<DecideState>) {
  if (!state) return;
  state = { ...state, ...next };
  byTrip.set(currentKey, state);
  emit();
}

const EMPTY: DecideState = {
  votes: {},
  dateVotes: {},
  lockedDates: null,
  stayLimit: 90,
  stays: [],
  deadline: 0,
  nudgedAt: null,
};

export function useDecide(): DecideState {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state ?? EMPTY,
    () => state ?? EMPTY
  );
}

/** Tap a vote; tapping your current vote clears it. */
export function castVote(key: string, me: MemberId, vote: Vote): Vote | null {
  if (!state) return null;
  const row = { ...(state.votes[key] || {}) };
  const next = row[me] === vote ? null : vote;
  if (next) row[me] = next;
  else delete row[me];
  set({ votes: { ...state.votes, [key]: row } });
  return next;
}

export function toggleDate(windowId: string, me: MemberId): void {
  if (!state || state.lockedDates) return;
  const cur = state.dateVotes[windowId] || [];
  const next = cur.includes(me) ? cur.filter((m) => m !== me) : [...cur, me];
  set({ dateVotes: { ...state.dateVotes, [windowId]: next } });
}

export function lockDates(windowId: string | null): void {
  set({ lockedDates: windowId });
}

export function setStayLimit(n: number): void {
  set({ stayLimit: Math.max(20, Math.min(250, Math.round(n))) });
}

export function markNudged(): void {
  set({ nudgedAt: Date.now() });
}

export function extendDeadline(): void {
  if (!state) return;
  set({ deadline: Math.max(state.deadline, Date.now()) + DAY });
}

/** Add a pasted stay link as an option. Returns the new option, or null when the link is not usable. */
export function addStayFromLink(raw: string): StayOption | null {
  if (!state) return null;
  let url: URL;
  try {
    url = new URL(raw.trim().startsWith('http') ? raw.trim() : 'https://' + raw.trim());
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol) || !url.hostname.includes('.')) return null;
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  const site: StayOption['site'] = host.includes('airbnb')
    ? 'Airbnb'
    : host.includes('booking')
      ? 'Booking.com'
      : host.includes('instagram')
        ? 'Instagram'
        : 'Link';
  const last = url.pathname.split('/').filter(Boolean).pop() || '';
  let decoded = last;
  try {
    decoded = decodeURIComponent(last);
  } catch {
    // A malformed %-escape: fall back to the raw path segment.
  }
  const slug = decoded
    .replace(/[-_+]+/g, ' ')
    .replace(/[^\p{L}\p{N} ]/gu, '')
    .trim()
    .slice(0, 40);
  const pretty = slug && !/^\d+$/.test(slug) ? slug[0].toUpperCase() + slug.slice(1) : 'Saved stay';
  const arts = [
    'linear-gradient(135deg,#6EE7B7 0%,#0EA5A4 55%,#134E4A 100%)',
    'linear-gradient(135deg,#C4B5FD 0%,#7C3AED 55%,#2E1065 100%)',
    'linear-gradient(135deg,#FDBA74 0%,#EA580C 55%,#431407 100%)',
  ];
  const opt: StayOption = {
    id: 'link-' + Date.now().toString(36),
    title: pretty,
    host,
    site,
    url: url.toString(),
    // Demo estimate until the link-preview service returns the real rate.
    perNight: 60 + ((host.length * 17 + slug.length * 7) % 90),
    rating: site === 'Booking.com' ? 8.7 : 4.8,
    hood: 'Tokyo',
    blurb: site === 'Link' ? 'Preview from ' + host : 'Imported from ' + site + ' · preview',
    art: arts[state.stays.length % arts.length],
  };
  set({ stays: [opt, ...state.stays] });
  return opt;
}

/** Score used to rank options: must-have 3, like 1, dislike −1. */
export function scoreOf(row: Record<string, Vote> | undefined): number {
  if (!row) return 0;
  return Object.values(row).reduce((a, v) => a + (v === 'must' ? 3 : v === 'like' ? 1 : -1), 0);
}

