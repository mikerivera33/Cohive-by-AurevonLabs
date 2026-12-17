/**
 * People index — everyone you plan with, in one place.
 *
 * A pure derivation over hive state (members, trips, ledger, votes, Nest
 * reactions, activity) plus the device-only People state (imported contacts,
 * notes, overrides). Deterministic: the same inputs in any order give the
 * same index. Money comes only from `summarizeLedger`, so a person's balance
 * always agrees with the Budget tab.
 */
import { summarizeLedger, toCents } from '../ledger';
import type { MemberId } from '../../types';
import { contactAnchor, dollars, memberAnchor, normEmail, normName, normPhone } from './normalize';
import type { Anchor, FactKind, PeopleIndex, PeopleSources, PeopleState, Person, PersonFact } from './types';

const PALETTE = ['#4EB4FF', '#A78BFA', '#34D399', '#F472B6', '#60A5FA', '#2DD4BF', '#8FD0FF'];
const TIER_LABEL: Record<string, string> = { must: 'Must', maybe: 'Maybe', iftime: 'If time' };
const KIND_ORDER: FactKind[] = [
  'i_owe', 'owes_me', 'pending_invite', 'no_pot', 'on_trip', 'member_of', 'contributed',
  'voted', 'reacted', 'activity', 'contact_field', 'note',
];

export const isPlaceholderId = (id: MemberId): boolean => String(id).startsWith('invite-');

function hashColor(s: string): string {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

interface AnchorInfo {
  anchor: Anchor;
  name: string;
  color: string;
  memberId: MemberId | null;
  hives: Set<string>;
}

/** Union-find over anchors that refuses any union crossing a `split` pair. */
class Groups {
  private parent = new Map<string, string>();
  constructor(anchors: string[], private forbidden: Array<[string, string]>) {
    for (const a of anchors) this.parent.set(a, a);
  }
  find(a: string): string {
    let r = a;
    while (this.parent.get(r) !== r) r = this.parent.get(r) as string;
    let c = a;
    while (c !== r) {
      const n = this.parent.get(c) as string;
      this.parent.set(c, r);
      c = n;
    }
    return r;
  }
  members(root: string): string[] {
    return [...this.parent.keys()].filter((k) => this.find(k) === root);
  }
  union(a: string, b: string): boolean {
    if (!this.parent.has(a) || !this.parent.has(b)) return false;
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return true;
    const A = new Set(this.members(ra));
    const B = new Set(this.members(rb));
    for (const [x, y] of this.forbidden) {
      if ((A.has(x) && B.has(y)) || (A.has(y) && B.has(x))) return false;
    }
    // Smaller anchor becomes the root so roots are order-independent.
    if (cmp(ra, rb) < 0) this.parent.set(rb, ra);
    else this.parent.set(ra, rb);
    return true;
  }
}

export function buildPeopleIndex(src: PeopleSources, state: PeopleState, now: Date): PeopleIndex {
  const me = new Set(src.meIds.map(String));
  const nowMs = now.getTime();
  const info = new Map<Anchor, AnchorInfo>();
  const facts: PersonFact[] = [];
  const addFact = (f: Omit<PersonFact, 'id'> & { idSuffix: string }) => {
    const { idSuffix, ...rest } = f;
    facts.push({ ...rest, id: `${f.kind}:${f.anchor}:${idSuffix}` });
  };

  const hives = [...src.hives].sort((a, b) => cmp(a.id, b.id));
  const trips = [...src.trips].sort((a, b) => cmp(a.key, b.key));

  const touchMember = (m: { id: MemberId; name: string; color: string }, hiveId: string) => {
    if (me.has(String(m.id))) return null;
    const a = memberAnchor(m.id);
    let i = info.get(a);
    if (!i) {
      i = { anchor: a, name: m.name, color: m.color || hashColor(a), memberId: m.id, hives: new Set() };
      info.set(a, i);
    }
    i.hives.add(hiveId);
    return i;
  };

  /* hives: membership, pending invites, Nest reactions */
  for (const h of hives) {
    for (const m of [...h.members].sort((a, b) => cmp(String(a.id), String(b.id)))) {
      const i = touchMember(m, h.id);
      if (!i) continue;
      addFact({ anchor: i.anchor, source: 'hive', origin: 'hive', kind: 'member_of', ref: { hiveId: h.id, label: h.name }, text: `In ${h.name}`, idSuffix: h.id });
      if (isPlaceholderId(m.id)) {
        addFact({ anchor: i.anchor, source: 'hive', origin: 'hive', kind: 'pending_invite', ref: { hiveId: h.id, label: h.name }, text: `Hasn’t joined ${h.name} yet`, idSuffix: h.id });
      }
    }
    for (const l of [...h.nest].sort((a, b) => a.id - b.id)) {
      for (const emoji of ['💍', '🪴'] as const) {
        for (const id of [...(l.reactions?.[emoji] ?? [])].sort()) {
          const a = memberAnchor(id);
          if (!info.has(a)) continue;
          addFact({ anchor: a, source: 'reaction', origin: 'hive', kind: 'reacted', ref: { hiveId: h.id, listingId: l.id, label: l.title }, text: `Reacted ${emoji} to ${l.title}`, value: emoji, idSuffix: `${h.id}:${l.id}:${emoji}` });
        }
      }
    }
  }

  /* trips: who's on it, money, pot, votes */
  for (const t of trips) {
    const label = t.name;
    const started = t.startDate && Date.parse(t.startDate) <= nowMs ? new Date(Date.parse(t.startDate)).toISOString() : undefined;
    const ids = t.members.map((m) => m.id);
    for (const m of [...t.members].sort((a, b) => cmp(String(a.id), String(b.id)))) {
      const i = touchMember(m, t.hiveId);
      if (!i) continue;
      addFact({ anchor: i.anchor, source: 'trip', origin: 'hive', kind: 'on_trip', ref: { hiveId: t.hiveId, tripKey: t.key, label }, text: `On ${label}${t.city ? ' · ' + t.city : ''}`, at: started, idSuffix: t.key });
    }

    const myId = ids.find((id) => me.has(String(id)));
    if (myId !== undefined) {
      const books = summarizeLedger(ids, t.expenses, t.fund, myId);
      for (const tr of books.transfers) {
        const cents = toCents(tr.amount);
        if (cents <= 0) continue;
        if (String(tr.to) === String(myId) && info.has(memberAnchor(tr.from))) {
          addFact({ anchor: memberAnchor(tr.from), source: 'expense', origin: 'hive', kind: 'owes_me', ref: { hiveId: t.hiveId, tripKey: t.key, label }, text: `Owes you ${dollars(cents)} on ${label}`, value: cents, idSuffix: t.key });
        } else if (String(tr.from) === String(myId) && info.has(memberAnchor(tr.to))) {
          addFact({ anchor: memberAnchor(tr.to), source: 'expense', origin: 'hive', kind: 'i_owe', ref: { hiveId: t.hiveId, tripKey: t.key, label }, text: `You owe them ${dollars(cents)} on ${label}`, value: cents, idSuffix: t.key });
        }
      }
    }

    const put = new Map<string, { cents: number; at: string }>();
    for (const f of t.fund) {
      if (f.kind !== 'contribution') continue;
      const k = String(f.memberId);
      const prev = put.get(k) ?? { cents: 0, at: '' };
      put.set(k, { cents: prev.cents + toCents(f.amount), at: f.at > prev.at ? f.at : prev.at });
    }
    for (const m of t.members) {
      const a = memberAnchor(m.id);
      if (!info.has(a)) continue;
      const p = put.get(String(m.id));
      if (p && p.cents > 0) {
        addFact({ anchor: a, source: 'fund', origin: 'hive', kind: 'contributed', ref: { hiveId: t.hiveId, tripKey: t.key, label }, text: `Put ${dollars(p.cents)} in the ${label} pot`, value: p.cents, at: p.at, idSuffix: t.key });
      } else if (put.size > 0 && !isPlaceholderId(m.id)) {
        addFact({ anchor: a, source: 'fund', origin: 'hive', kind: 'no_pot', ref: { hiveId: t.hiveId, tripKey: t.key, label }, text: `Hasn’t chipped in to the ${label} pot`, idSuffix: t.key });
      }
    }

    for (const s of [...t.spots].sort((a, b) => a.id - b.id)) {
      for (const v of s.voters ?? []) {
        const a = memberAnchor(v.memberId);
        if (!info.has(a)) continue;
        addFact({ anchor: a, source: 'vote', origin: 'hive', kind: 'voted', ref: { hiveId: t.hiveId, tripKey: t.key, spotId: s.id, label: s.name }, text: `Voted ${TIER_LABEL[v.tier] ?? v.tier} on ${s.name}`, value: v.tier, idSuffix: `${t.key}:${s.id}` });
      }
    }
  }

  /* activity: by member id when known, else by a unique name match */
  const byName = new Map<string, Anchor[]>();
  for (const i of info.values()) {
    const k = normName(i.name);
    byName.set(k, [...(byName.get(k) ?? []), i.anchor].sort());
  }
  src.activity.forEach((a, n) => {
    let anchor: Anchor | undefined;
    if (a.whoId !== undefined) anchor = info.has(memberAnchor(a.whoId)) ? memberAnchor(a.whoId) : undefined;
    else {
      const hits = byName.get(normName(a.who)) ?? [];
      anchor = hits.length === 1 ? hits[0] : undefined;
    }
    if (!anchor) return;
    addFact({ anchor, source: 'activity', origin: 'hive', kind: 'activity', ref: { label: a.what }, text: `${a.what[0]?.toUpperCase() ?? ''}${a.what.slice(1)} · ${a.when}`, at: a.at, idSuffix: `${n}:${normName(a.what).slice(0, 40)}` });
  });

  /* imported contacts (device only) */
  const contacts = [...state.contacts].sort((a, b) => cmp(a.id, b.id));
  for (const c of contacts) {
    const a = contactAnchor(c.id);
    info.set(a, { anchor: a, name: c.name, color: hashColor(a), memberId: null, hives: new Set() });
    c.emails.forEach((e) => addFact({ anchor: a, source: 'contact', origin: 'device', kind: 'contact_field', ref: { label: 'Email' }, text: `Email ${e}`, value: e, idSuffix: 'e:' + e }));
    c.phones.forEach((p) => addFact({ anchor: a, source: 'contact', origin: 'device', kind: 'contact_field', ref: { label: 'Phone' }, text: `Phone ${p}`, value: p, idSuffix: 'p:' + p }));
    if (c.org) addFact({ anchor: a, source: 'contact', origin: 'device', kind: 'contact_field', ref: { label: 'Works at' }, text: `Works at ${c.org}`, value: c.org, idSuffix: 'o' });
    if (c.city) addFact({ anchor: a, source: 'contact', origin: 'device', kind: 'contact_field', ref: { label: 'City' }, text: `Lives in ${c.city}`, value: c.city, idSuffix: 'c' });
  }

  /* notes (device only) — attached to anchors so merges never orphan them */
  for (const [anchor, n] of Object.entries(state.notes).sort(([a], [b]) => cmp(a, b))) {
    if (!info.has(anchor)) continue;
    if (n.howMet) addFact({ anchor, source: 'note', origin: 'device', kind: 'note', ref: { label: 'How you met' }, text: `How you met: ${n.howMet}`, idSuffix: 'howmet' });
    if (n.note) addFact({ anchor, source: 'note', origin: 'device', kind: 'note', ref: { label: 'Note' }, text: `Note: ${n.note}`, idSuffix: 'note' });
  }

  /* identity: who is the same person? */
  const anchors = [...info.keys()].sort();
  const splits = state.overrides.filter((o) => o.op === 'split').map((o) => [o.a, o.b] as [string, string]);
  const g = new Groups(anchors, splits);

  // (a) the same name across different hives — never two people who share a hive.
  const memberAnchors = anchors.filter((a) => a.startsWith('m:'));
  for (let i = 0; i < memberAnchors.length; i++) {
    for (let j = i + 1; j < memberAnchors.length; j++) {
      const A = info.get(memberAnchors[i]) as AnchorInfo;
      const B = info.get(memberAnchors[j]) as AnchorInfo;
      if (normName(A.name) !== normName(B.name) || !normName(A.name)) continue;
      if ([...A.hives].some((h) => B.hives.has(h))) continue;
      g.union(A.anchor, B.anchor);
    }
  }
  // (b) contacts sharing an email or phone.
  const seen = new Map<string, string>();
  for (const c of contacts) {
    for (const k of [...c.emails.map((e) => 'e:' + normEmail(e)), ...c.phones.map((p) => 'p:' + normPhone(p))]) {
      if (k.length <= 2) continue;
      const prev = seen.get(k);
      if (prev) g.union(prev, contactAnchor(c.id));
      else seen.set(k, contactAnchor(c.id));
    }
  }
  // (c) a contact whose name matches exactly one member group.
  for (const c of contacts) {
    const roots = new Set(memberAnchors.filter((a) => normName((info.get(a) as AnchorInfo).name) === normName(c.name)).map((a) => g.find(a)));
    if (roots.size === 1 && normName(c.name)) g.union([...roots][0], contactAnchor(c.id));
  }
  // (d) explicit merges.
  for (const o of state.overrides) if (o.op === 'merge') g.union(o.a, o.b);

  /* assemble people */
  const groups = new Map<string, Anchor[]>();
  for (const a of anchors) {
    const r = g.find(a);
    groups.set(r, [...(groups.get(r) ?? []), a]);
  }
  const factsBy = new Map<Anchor, PersonFact[]>();
  for (const f of facts) factsBy.set(f.anchor, [...(factsBy.get(f.anchor) ?? []), f]);

  const people: Person[] = [];
  const byAnchor: Record<string, string> = {};
  for (const [, group] of [...groups.entries()].sort(([a], [b]) => cmp(a, b))) {
    const list = [...group].sort();
    const id = list[0];
    const members = list.filter((a) => a.startsWith('m:')).map((a) => info.get(a) as AnchorInfo);
    const contactInfos = list.filter((a) => a.startsWith('c:'));
    const lead = members.find((m) => !isPlaceholderId(m.memberId as MemberId)) ?? members[0] ?? (info.get(list[0]) as AnchorInfo);
    const pf = list.flatMap((a) => factsBy.get(a) ?? []);
    pf.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || cmp(a.id, b.id));
    const sum = (k: FactKind) => pf.filter((f) => f.kind === k).reduce((s, f) => s + Number(f.value || 0), 0);
    const times = pf.filter((f) => (f.kind === 'on_trip' || f.kind === 'contributed') && f.at).map((f) => f.at as string).sort();
    const cs = state.contacts.filter((c) => contactInfos.includes(contactAnchor(c.id))).sort((a, b) => cmp(a.id, b.id));
    const uniq = (xs: string[]) => [...new Set(xs)];
    const noteAnchor = list.find((a) => state.notes[a]);
    const note = noteAnchor ? state.notes[noteAnchor] : undefined;
    people.push({
      id,
      anchors: list,
      name: lead.name,
      color: lead.color,
      memberIds: members.map((m) => m.memberId as MemberId),
      hiveIds: uniq(members.flatMap((m) => [...m.hives])).sort(),
      tripKeys: uniq(pf.filter((f) => f.kind === 'on_trip').map((f) => f.ref.tripKey as string)).sort(),
      netCents: sum('owes_me') - sum('i_owe'),
      lastTogether: times.length ? times[times.length - 1] : null,
      pending: members.length > 0 && members.every((m) => isPlaceholderId(m.memberId as MemberId)),
      contactOnly: members.length === 0,
      emails: uniq(cs.flatMap((c) => c.emails)),
      phones: uniq(cs.flatMap((c) => c.phones)),
      org: cs.find((c) => c.org)?.org ?? '',
      city: cs.find((c) => c.city)?.city ?? '',
      note: note?.note ?? '',
      howMet: note?.howMet ?? '',
      facts: pf,
    });
    for (const a of list) byAnchor[a] = id;
  }
  people.sort((a, b) => cmp(normName(a.name), normName(b.name)) || cmp(a.id, b.id));
  return { people, byAnchor };
}

/** Name of a hive id from the sources (used by the query vocab). */
export function hiveLabel(src: PeopleSources, hiveId: string): string {
  return src.hives.find((h) => h.id === hiveId)?.name ?? '';
}
