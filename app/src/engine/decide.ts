/**
 * Group decisions for a trip — the "when?", the per-person budget and the
 * voting deadline. Pure and dependency-free: the client applies actions
 * offline and the API server (via server-entry) applies the same actions, so
 * one set of rules runs on both sides, as with the ledger.
 *
 * - Dates: up to 6 proposed ranges; each member marks the ones they can make.
 * - Budget: a per-person cap; options whose per-person cost is over it are
 *   flagged, and must-dos are totalled against it.
 * - Vote by: a date after which voting is considered closed; reminders key off it.
 */

export type DecideMemberId = string | number;

export interface DateOption {
  id: string;
  /** Inclusive range, YYYY-MM-DD. */
  start: string;
  end: string;
  /** Member who proposed it; only they can withdraw it. */
  by: string;
}

export interface TripDecide {
  dates: DateOption[];
  /** option id → member ids (as strings) who can make it. */
  dateVotes: Record<string, string[]>;
  /** Whole dollars per person, or null for no cap. */
  budgetPerPerson: number | null;
  /** YYYY-MM-DD, or null for no deadline. */
  voteBy: string | null;
}

export const DECIDE_LIMITS = {
  dates: 6,
  /** Longest range a proposal may span. */
  maxSpanDays: 60,
  /** How far ahead a date may be proposed or a deadline set. */
  maxAheadDays: 3 * 365,
  maxBudget: 100_000,
  maxVotersPerOption: 200,
} as const;

export type DecideAction =
  | { type: 'propose_dates'; start: string; end: string }
  | { type: 'withdraw_dates'; id: string }
  | { type: 'toggle_date'; id: string }
  | { type: 'set_budget'; amount: number | null }
  | { type: 'set_vote_by'; date: string | null };

export type DecideResult = { decide: TripDecide } | { error: string; status: number };

const DAY_MS = 86_400_000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const OPTION_ID = /^[A-Za-z0-9_-]{1,32}$/;
/** Ids that would collide with Object.prototype when used as dateVotes keys. */
const RESERVED_IDS = new Set(['__proto__', 'constructor', 'prototype']);
const isOptionId = (v: unknown): v is string => typeof v === 'string' && OPTION_ID.test(v) && !RESERVED_IDS.has(v);

export const emptyDecide = (): TripDecide => ({ dates: [], dateVotes: {}, budgetPerPerson: null, voteBy: null });

/** Milliseconds at UTC midnight for a valid YYYY-MM-DD, else NaN. Rejects 2026-02-31. */
export function dayMs(iso: unknown): number {
  if (typeof iso !== 'string' || !ISO_DATE.test(iso)) return NaN;
  const ms = Date.parse(iso + 'T00:00:00Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === iso ? ms : NaN;
}

/** Today in UTC as YYYY-MM-DD — callers pass `now` so tests stay deterministic. */
export const todayOf = (now: Date): string => now.toISOString().slice(0, 10);

/** Today on this device's calendar, YYYY-MM-DD. Date pickers and reminders use it, not UTC. */
export const localTodayOf = (now: Date): string =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

/**
 * The server judges "today" in UTC, but a member west of UTC can still be on
 * yesterday's date. One day of slack lets them pick their own today.
 */
const TZ_GRACE_DAYS = 1;

const isBudget = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= DECIDE_LIMITS.maxBudget;

/**
 * Salvage whatever is valid from stored or received state. Never throws;
 * anything malformed is dropped rather than repaired into something new.
 */
export function sanitizeDecide(raw: unknown): TripDecide {
  const out = emptyDecide();
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Record<string, unknown>;
  const seen = new Set<string>();
  if (Array.isArray(r.dates)) {
    for (const d of r.dates) {
      if (out.dates.length >= DECIDE_LIMITS.dates) break;
      if (!d || typeof d !== 'object') continue;
      const o = d as Record<string, unknown>;
      const s = dayMs(o.start);
      const e = dayMs(o.end);
      if (!isOptionId(o.id) || seen.has(o.id)) continue;
      if (!Number.isFinite(s) || !Number.isFinite(e) || e < s || (e - s) / DAY_MS > DECIDE_LIMITS.maxSpanDays) continue;
      seen.add(o.id);
      out.dates.push({ id: o.id, start: o.start as string, end: o.end as string, by: String(o.by ?? '').slice(0, 64) });
    }
  }
  if (r.dateVotes && typeof r.dateVotes === 'object' && !Array.isArray(r.dateVotes)) {
    for (const [id, voters] of Object.entries(r.dateVotes as Record<string, unknown>)) {
      if (!seen.has(id) || !Array.isArray(voters)) continue;
      const clean = [...new Set(voters.filter((v) => typeof v === 'string' || typeof v === 'number').map((v) => String(v).slice(0, 64)))];
      if (clean.length) out.dateVotes[id] = clean.slice(0, DECIDE_LIMITS.maxVotersPerOption);
    }
  }
  if (isBudget(r.budgetPerPerson)) out.budgetPerPerson = r.budgetPerPerson;
  if (Number.isFinite(dayMs(r.voteBy))) out.voteBy = r.voteBy as string;
  return out;
}

const fail = (error: string, status = 400): DecideResult => ({ error, status });

/**
 * Apply one action by `actor`. Returns a new state (the input is never
 * mutated) or `{ error, status }`. `newId` names a proposed date option;
 * `now` bounds how far back or ahead dates may go.
 */
export function applyDecide(
  current: TripDecide,
  action: DecideAction,
  actor: DecideMemberId,
  opts: { newId: string; now: Date }
): DecideResult {
  const state = sanitizeDecide(current);
  const me = String(actor);
  const today = dayMs(todayOf(opts.now));
  const earliest = today - TZ_GRACE_DAYS * DAY_MS;
  const latest = today + DECIDE_LIMITS.maxAheadDays * DAY_MS;
  const a = action as Partial<Record<string, unknown>> & { type?: unknown };

  switch (a.type) {
    case 'propose_dates': {
      const s = dayMs(a.start);
      const e = dayMs(a.end);
      if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return fail('invalid_dates');
      if (s < earliest || e > latest) return fail('dates_out_of_range');
      if ((e - s) / DAY_MS > DECIDE_LIMITS.maxSpanDays) return fail('dates_too_long');
      if (state.dates.length >= DECIDE_LIMITS.dates) return fail('date_limit', 409);
      if (state.dates.some((d) => d.start === a.start && d.end === a.end)) return fail('duplicate_dates', 409);
      if (!isOptionId(opts.newId) || state.dates.some((d) => d.id === opts.newId)) return fail('invalid_option_id', 500);
      const option: DateOption = { id: opts.newId, start: a.start as string, end: a.end as string, by: me };
      // Proposing a range means you can make it.
      return { decide: { ...state, dates: [...state.dates, option], dateVotes: { ...state.dateVotes, [option.id]: [me] } } };
    }
    case 'withdraw_dates': {
      const option = state.dates.find((d) => d.id === a.id);
      if (!option) return fail('option_not_found', 404);
      if (option.by !== me) return fail('forbidden', 403);
      const dateVotes = { ...state.dateVotes };
      delete dateVotes[option.id];
      return { decide: { ...state, dates: state.dates.filter((d) => d.id !== option.id), dateVotes } };
    }
    case 'toggle_date': {
      const option = state.dates.find((d) => d.id === a.id);
      if (!option) return fail('option_not_found', 404);
      const voters = state.dateVotes[option.id] ?? [];
      const joining = !voters.includes(me);
      if (joining && voters.length >= DECIDE_LIMITS.maxVotersPerOption) return fail('voter_limit', 409);
      const next = joining ? [...voters, me] : voters.filter((v) => v !== me);
      const dateVotes = { ...state.dateVotes };
      if (next.length) dateVotes[option.id] = next;
      else delete dateVotes[option.id];
      return { decide: { ...state, dateVotes } };
    }
    case 'set_budget': {
      if (a.amount === null) return { decide: { ...state, budgetPerPerson: null } };
      if (!isBudget(a.amount)) return fail('invalid_budget');
      return { decide: { ...state, budgetPerPerson: a.amount } };
    }
    case 'set_vote_by': {
      if (a.date === null) return { decide: { ...state, voteBy: null } };
      const d = dayMs(a.date);
      if (!Number.isFinite(d)) return fail('invalid_deadline');
      if (d < earliest || d > latest) return fail('deadline_out_of_range');
      return { decide: { ...state, voteBy: a.date as string } };
    }
    default:
      return fail('invalid_action');
  }
}

export interface RankedDate extends DateOption {
  /** Members (from `memberIds`) who can make it. */
  yes: string[];
  /** Every current member can make it. */
  everyone: boolean;
}

/**
 * Date options, most-available first (then earliest). Only current members
 * count, so someone who left the hive no longer tips the result.
 */
export function rankDates(decide: TripDecide, memberIds: readonly DecideMemberId[]): RankedDate[] {
  const members = new Set(memberIds.map(String));
  return decide.dates
    .map((d) => {
      const yes = (decide.dateVotes[d.id] ?? []).filter((m) => members.has(m));
      return { ...d, yes, everyone: members.size > 0 && yes.length === members.size };
    })
    .sort((x, y) => y.yes.length - x.yes.length || x.start.localeCompare(y.start) || x.id.localeCompare(y.id));
}

/** Date options this member hasn't marked yet. */
export function datesAwaiting(decide: TripDecide, member: DecideMemberId): number {
  const me = String(member);
  return decide.dates.filter((d) => !(decide.dateVotes[d.id] ?? []).includes(me)).length;
}

export interface BudgetCheck {
  /** Spot ids whose per-person cost is over the cap. */
  overIds: number[];
  /** Per-person cost of everything voted Must. */
  mustTotal: number;
  /** True when the must-dos alone exceed the cap. */
  mustOver: boolean;
}

/** Flag options over the per-person cap. With no cap nothing is flagged. */
export function budgetCheck(spots: ReadonlyArray<{ id: number; cost: number; tier: string | null }>, cap: number | null): BudgetCheck {
  const cost = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);
  const mustTotal = spots.filter((s) => s.tier === 'must').reduce((sum, s) => sum + cost(s.cost), 0);
  if (cap === null) return { overIds: [], mustTotal, mustOver: false };
  return { overIds: spots.filter((s) => cost(s.cost) > cap).map((s) => s.id), mustTotal, mustOver: mustTotal > cap };
}

export interface VoteByState {
  /** Whole days from today to the deadline (0 = today, negative = passed). */
  daysLeft: number;
  closed: boolean;
  /** "Voting closes today" · "Voting closes tomorrow" · "Voting closes in 3 days" · "Voting closed" */
  label: string;
}

/** `today` defaults to UTC; the app passes `localTodayOf(now)` so "closes today" matches the member's calendar. */
export function voteByState(voteBy: string | null, now: Date, today: string = todayOf(now)): VoteByState | null {
  const d = dayMs(voteBy);
  const t = dayMs(today);
  if (!Number.isFinite(d) || !Number.isFinite(t)) return null;
  const daysLeft = Math.round((d - t) / DAY_MS);
  if (daysLeft < 0) return { daysLeft, closed: true, label: 'Voting closed' };
  const label = daysLeft === 0 ? 'Voting closes today' : daysLeft === 1 ? 'Voting closes tomorrow' : `Voting closes in ${daysLeft} days`;
  return { daysLeft, closed: false, label };
}

/** "Sep 1 – 5", "Aug 30 – Sep 2", "Dec 30 – Jan 2, 2027" — compact, locale-stable. */
export function rangeLabel(start: string, end: string): string {
  const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const [sy, sm, sd] = start.split('-').map(Number);
  const [ey, em, ed] = end.split('-').map(Number);
  if (start === end) return `${M[sm - 1]} ${sd}`;
  if (sy !== ey) return `${M[sm - 1]} ${sd}, ${sy} – ${M[em - 1]} ${ed}, ${ey}`;
  return sm === em ? `${M[sm - 1]} ${sd} – ${ed}` : `${M[sm - 1]} ${sd} – ${M[em - 1]} ${ed}`;
}
