/**
 * People layer — types.
 *
 * Everything under `engine/people/` is framework-free: no React, no window,
 * no `lib/api`. The current time is always passed in. The index is derived
 * from hive state on every change and never persisted; only what the user
 * writes themselves (notes, imported contacts, overrides, dismissed nudges)
 * lives in the device-only `PeopleState` record.
 */
import type { ActivityItem, Expense, FundEntry, Listing, Member, MemberId, ReactionEmoji, Restaurant, Spot, Tier } from '../../types';

/** `m:<memberId>` for a hive member, `c:<contactId>` for an imported contact. */
export type Anchor = string;

export type FactSource = 'hive' | 'trip' | 'expense' | 'fund' | 'vote' | 'reaction' | 'table' | 'activity' | 'contact' | 'note';

/** Where a fact came from: shared hive data, or something only on this phone. */
export type FactOrigin = 'hive' | 'device';

export type FactKind =
  | 'member_of'
  | 'on_trip'
  | 'owes_me'
  | 'i_owe'
  | 'contributed'
  | 'no_pot'
  | 'voted'
  | 'reacted'
  | 'activity'
  | 'pending_invite'
  | 'contact_field'
  | 'note';

export interface FactRef {
  hiveId?: string;
  tripKey?: string;
  spotId?: number;
  listingId?: number;
  /** Human label of the thing the fact points at (trip name, spot, listing…). */
  label: string;
}

export interface PersonFact {
  /** Stable: `${kind}:${anchor}:${ref ids}`. */
  id: string;
  anchor: Anchor;
  source: FactSource;
  origin: FactOrigin;
  kind: FactKind;
  ref: FactRef;
  /** Ready-to-read sentence, e.g. "Voted Must on teamLab Planets". */
  text: string;
  /** Cents for money facts, the tier for votes, the emoji for reactions. */
  value?: number | string;
  /** ISO time when known. */
  at?: string;
}

export interface Person {
  /** Lexicographically smallest anchor — stable across rebuilds. */
  id: string;
  anchors: Anchor[];
  name: string;
  color: string;
  memberIds: MemberId[];
  hiveIds: string[];
  tripKeys: string[];
  /** Σ over trips from the ledger's settle-up plan, in cents. + = they owe me, − = I owe them. */
  netCents: number;
  /** Latest shared moment (pot contribution or a trip that has started), ISO. */
  lastTogether: string | null;
  /** Only an unaccepted invite placeholder — never joined. */
  pending: boolean;
  contactOnly: boolean;
  emails: string[];
  phones: string[];
  org: string;
  city: string;
  note: string;
  howMet: string;
  facts: PersonFact[];
}

export interface PeopleIndex {
  people: Person[];
  /** anchor → person id */
  byAnchor: Record<string, string>;
}

/* ── sources (gathered by the store) ───────────────────────────── */

export interface PeopleSourceTrip {
  key: string;
  hiveId: string;
  name: string;
  city: string;
  startDate: string;
  members: Member[];
  spots: Spot[];
  expenses: Expense[];
  fund: FundEntry[];
}

export interface PeopleSourceHive {
  id: string;
  name: string;
  members: Member[];
  nest: Listing[];
  table: Restaurant[];
}

export interface PeopleSources {
  /** The current user's member id(s) — excluded from People. */
  meIds: MemberId[];
  hives: PeopleSourceHive[];
  trips: PeopleSourceTrip[];
  activity: ActivityItem[];
}

/* ── device-only state ─────────────────────────────────────────── */

export interface ImportedContact {
  id: string;
  name: string;
  emails: string[];
  phones: string[];
  org: string;
  city: string;
  importedAt: string;
}

export interface PersonalNote {
  note: string;
  howMet: string;
  updatedAt: string;
}

export interface PeopleOverride {
  a: Anchor;
  b: Anchor;
  op: 'merge' | 'split';
}

export interface PeopleState {
  v: 1;
  notes: Record<Anchor, PersonalNote>;
  contacts: ImportedContact[];
  overrides: PeopleOverride[];
  dismissed: string[];
}

/* ── query ─────────────────────────────────────────────────────── */

export type PeopleQuery =
  | { kind: 'all' }
  | { kind: 'owes_me' }
  | { kind: 'i_owe' }
  | { kind: 'not_voted' }
  | { kind: 'not_joined' }
  | { kind: 'stale'; days: number }
  | { kind: 'voted'; tier: Tier | null; spot: string }
  | { kind: 'reacted'; emoji: ReactionEmoji | null; listing: string }
  | { kind: 'on_trip'; tripKey: string; label: string }
  | { kind: 'in_hive'; hiveId: string; label: string }
  | { kind: 'text'; text: string };

export interface QueryHit {
  person: Person;
  because: PersonFact[];
}

export interface QueryResult {
  query: PeopleQuery;
  hits: QueryHit[];
  /** e.g. "2 people" */
  summary: string;
}

/* ── nudges ("For you") ────────────────────────────────────────── */

export type NudgeKind = 'settle_out' | 'settle_in' | 'unvoted' | 'dates' | 'pending_invite' | 'no_pot' | 'stale';
export type NudgeAction = 'settle' | 'person' | 'vote' | 'invite' | 'plan';

export interface Nudge {
  /** `${kind}:${personId|trip}:${subject}` — stable so dismissals stick. */
  id: string;
  kind: NudgeKind;
  personId: string | null;
  text: string;
  action: NudgeAction;
  actionLabel: string;
  /** Lower ranks first. */
  rank: number;
  /** settle_out: the transfer to record. */
  transfer?: { from: MemberId; to: MemberId; amount: number; tripKey: string };
}
