import type { TripDecide } from './engine/decide';

export type Category =
  | 'food'
  | 'sight'
  | 'nature'
  | 'museum'
  | 'nightlife'
  | 'shopping'
  | 'hotel';

/** Tiered voting: the engine treats `must` as a promise, `maybe` as a preference. */
export type Tier = 'must' | 'maybe' | 'iftime';

export type Pace = 'relaxed' | 'balanced' | 'packed';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface Spot extends LatLng {
  id: number;
  name: string;
  category: Category;
  /** Minutes to spend there, before pace scaling. */
  duration: number;
  cost: number;
  rating: number;
  /** Opening hour as a decimal hour (17.5 = 17:30), or null when always open. */
  open: number | null;
  close: number | null;
  source: string;
  tier: Tier | null;
  votes: number;
  note: string;
  skipped?: boolean;
  /**
   * Who voted which tier — hive members only, keyed by member id. Optional:
   * older servers send only the aggregate `tier`/`votes`.
   */
  voters?: SpotVoter[];
}

export interface SpotVoter {
  memberId: MemberId;
  tier: Tier;
}

export type { FundEntry, MemberId, Payer } from './engine/ledger';
import type { MemberId, Payer } from './engine/ledger';

export interface Expense {
  id: number;
  label: string;
  category: string;
  amount: number;
  /** Member who covered it, or the shared pot. Legacy rows default to the current user. */
  paidBy?: Payer;
  /** Members sharing the cost. Legacy rows default to everyone. */
  splitWith?: MemberId[];
  /** Voided rows stay for the audit trail and count for nothing. */
  voidedAt?: string | null;
}

export interface TripSummary {
  id: string;
  name: string;
  city: string;
  country: string;
  startDate: string;
  days: number;
  hiveId?: string;
}

/** The membership unit: trips, Nest listings and Table entries live inside a hive. */
export interface HiveSummary {
  id: string;
  name: string;
  role: 'owner' | 'member';
  memberCount: number;
  trips: TripSummary[];
}

export interface Trip extends LatLng {
  id: number;
  /** Server trip id (or a local key offline) — the ledger of trips is keyed by this. */
  key?: string;
  hiveId?: string;
  name: string;
  city: string;
  country: string;
  startDate: string;
  days: number;
  pace: Pace;
  startHour: number;
  endHour: number;
  budget: number;
  currency: string;
  expenses: Expense[];
  /** Group decisions: date options + who can make them, per-person cap, vote-by. */
  decide?: TripDecide;
}

export interface Member {
  id: MemberId;
  name: string;
  color: string;
  /** venmo:@name, cashapp:$tag or paypal:name — powers settle-up hand-off links. */
  payHandle?: string | null;
}

export interface ActivityItem {
  who: string;
  what: string;
  when: string;
  /** Member id of `who` when known (new rows); legacy rows match by name. */
  whoId?: MemberId;
  /** ISO time when known. */
  at?: string;
  /** The tab a row is about when it isn't the trip — hidden when that tab is out of scope. */
  area?: TabId;
}

export type ReactionEmoji = '💍' | '🪴';

export interface Listing extends LatLng {
  id: number;
  title: string;
  price: number;
  beds: number;
  baths: number;
  sqft: number;
  hood: string;
  source: string;
  note: string;
  reactions: Record<ReactionEmoji, string[]>;
  tagged: string | null;
}

export interface Restaurant extends LatLng {
  id: number;
  name: string;
  cuisine: string;
  mood: string;
  price: string;
  hood: string;
  hours: string;
  tried: boolean;
  tier: Tier;
}

export interface PlanVisit extends LatLng {
  type: 'visit';
  id: number;
  name: string;
  category: Category;
  /** "HH:MM" wall-clock. */
  start: string;
  end: string;
  minutes: number;
  cost: number;
  tier: Tier | null;
  votes: number;
  source: string;
}

export interface PlanTravel {
  type: 'travel';
  minutes: number;
  from: string;
  to: string;
}

export type PlanItem = PlanVisit | PlanTravel;

export interface PlanDay {
  day: number;
  items: PlanItem[];
  warnings: string[];
  cost: number;
}

export interface PlanOpts {
  days: number;
  pace: Pace;
  startHour: number;
  endHour: number;
}

export interface TripPlan {
  days: PlanDay[];
  unplaced: string[];
  totalCost: number;
  opts: PlanOpts;
  generatedAt: string;
}

export interface ScanCandidate extends LatLng {
  name: string;
  category: Category;
  duration: number;
  cost: number;
  open: number | null;
  close: number | null;
  confidence: number;
  matched: 'exact' | 'inferred' | 'assist';
  city?: string;
}

export type ScanSource =
  | 'tiktok'
  | 'instagram'
  | 'youtube'
  | 'listing'
  | 'dining'
  | 'web'
  | 'note';

export interface ScanResult {
  source: ScanSource;
  candidates: ScanCandidate[];
}

export interface ScanContext extends LatLng {
  city: string;
}

export type PlanTier = 'Free' | 'Cohive+' | 'Cohive+ Annual' | 'Platinum';

export type TabId = 'home' | 'trip' | 'nest' | 'table' | 'you';

export type TripView = 'map' | 'spots' | 'plan' | 'budget' | 'crew';
