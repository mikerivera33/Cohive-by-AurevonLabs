/**
 * "For you" — what changed with your people and who to reach out to, as
 * one-tap actions. Deterministic ranking and stable ids, so a dismissed card
 * stays dismissed until its subject actually changes.
 */
import { DAY_MS, dollars, monthLabel } from './normalize';
import type { MemberId } from '../../types';
import type { Nudge, PeopleIndex } from './types';

export interface NudgeContext {
  /** Current user's member id on the current trip (the payer of a settle-up). */
  meId: MemberId;
  /** Current trip key and how many of its spots still lack your vote. */
  tripKey: string;
  unvotedSpots: number;
  /** Days without a shared plan before someone counts as "quiet". */
  staleDays?: number;
}

const RANK = { settle_out: 10, settle_in: 20, unvoted: 30, pending_invite: 40, no_pot: 50, stale: 60 } as const;

const memberIdOf = (anchor: string): MemberId => {
  const raw = anchor.slice(2);
  return /^\d+$/.test(raw) ? Number(raw) : raw;
};

export function buildNudges(index: PeopleIndex, ctx: NudgeContext, dismissed: readonly string[], now: Date): Nudge[] {
  const out: Nudge[] = [];
  const staleMs = (ctx.staleDays ?? 60) * DAY_MS;

  for (const p of index.people) {
    for (const f of p.facts) {
      if (f.kind === 'i_owe') {
        const cents = Number(f.value);
        out.push({
          id: `settle_out:${p.id}:${f.ref.tripKey}:${cents}`,
          kind: 'settle_out',
          personId: p.id,
          text: `You owe ${p.name} ${dollars(cents)}`,
          action: 'settle',
          actionLabel: 'Settle up',
          rank: RANK.settle_out,
          transfer: { from: ctx.meId, to: memberIdOf(f.anchor), amount: cents / 100, tripKey: f.ref.tripKey as string },
        });
      } else if (f.kind === 'owes_me') {
        out.push({
          id: `settle_in:${p.id}:${f.ref.tripKey}:${f.value}`,
          kind: 'settle_in',
          personId: p.id,
          text: `${p.name} owes you ${dollars(Number(f.value))}`,
          action: 'person',
          actionLabel: 'View',
          rank: RANK.settle_in,
        });
      } else if (f.kind === 'pending_invite') {
        out.push({
          id: `pending_invite:${p.id}:${f.ref.hiveId}`,
          kind: 'pending_invite',
          personId: p.id,
          text: `${p.name} hasn’t joined yet`,
          action: 'invite',
          actionLabel: 'Send link',
          rank: RANK.pending_invite,
        });
      } else if (f.kind === 'no_pot' && f.ref.tripKey === ctx.tripKey) {
        out.push({
          id: `no_pot:${p.id}:${f.ref.tripKey}`,
          kind: 'no_pot',
          personId: p.id,
          text: `${p.name} hasn’t chipped in to the pot`,
          action: 'person',
          actionLabel: 'View',
          rank: RANK.no_pot,
        });
      }
    }

    if (!p.pending && !p.contactOnly && p.lastTogether && !p.facts.some((f) => f.kind === 'on_trip' && !f.at)) {
      if (now.getTime() - Date.parse(p.lastTogether) > staleMs) {
        out.push({
          id: `stale:${p.id}:${p.lastTogether.slice(0, 10)}`,
          kind: 'stale',
          personId: p.id,
          text: `No plans with ${p.name} since ${monthLabel(p.lastTogether, now)}`,
          action: 'plan',
          actionLabel: 'Plan something',
          rank: RANK.stale,
        });
      }
    }
  }

  if (ctx.unvotedSpots > 0) {
    const n = ctx.unvotedSpots;
    out.push({
      id: `unvoted:${ctx.tripKey}:${n}`,
      kind: 'unvoted',
      personId: null,
      text: `${n} ${n === 1 ? 'spot needs' : 'spots need'} your vote`,
      action: 'vote',
      actionLabel: 'Vote',
      rank: RANK.unvoted,
    });
  }

  const hidden = new Set(dismissed);
  return out
    .filter((n) => !hidden.has(n.id))
    .sort((a, b) => a.rank - b.rank || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
