/**
 * People layer property checks — `npm run verify:people`.
 *
 * The index is deterministic and agrees with the ledger, the query parser is
 * total, nudges are stable, contact import is idempotent and capped, damaged
 * state is salvaged, and nothing private ever reaches a share card.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

import { summarizeLedger, toCents } from '../src/engine/ledger.ts';
import * as seed from '../src/engine/seed.ts';
import { buildPeopleIndex } from '../src/engine/people/index.ts';
import { ASK_CHIPS, parseQuery, runQuery, type QueryVocab } from '../src/engine/people/query.ts';
import { buildNudges } from '../src/engine/people/nudges.ts';
import { CONTACT_LIMITS, mergeContacts, parseContacts } from '../src/engine/people/contacts.ts';
import { emptyPeopleState, projectForShare, sanitizePeopleState } from '../src/engine/people/state.ts';
import { normEmail, normName, normPhone } from '../src/engine/people/normalize.ts';
import type { PeopleSources, PeopleState } from '../src/engine/people/types.ts';
import type { Member } from '../src/types.ts';

let checks = 0;
const ok = (label: string, fn: () => void) => {
  fn();
  checks++;
  console.log('  ✓ ' + label);
};

const NOW = new Date('2026-12-17T12:00:00Z');
const TRIP_KEY = 'seed-' + seed.trip.id;

function seedSources(over: Partial<PeopleSources> = {}): PeopleSources {
  return {
    meIds: [1],
    hives: [{ id: 'seed-hive', name: 'Tokyo Crew', members: seed.members, nest: seed.nest, table: seed.table }],
    trips: [{
      key: TRIP_KEY, hiveId: 'seed-hive', name: seed.trip.name, city: seed.trip.city, startDate: seed.trip.startDate,
      members: seed.members, spots: seed.tripSpots, expenses: seed.trip.expenses, fund: seed.fund,
    }],
    activity: seed.activity,
    ...over,
  };
}
const vocabOf = (src: PeopleSources): QueryVocab => ({
  trips: src.trips.map((t) => ({ key: t.key, name: t.name, city: t.city })),
  hives: src.hives.map((h) => ({ id: h.id, name: h.name })),
  votingTrips: src.trips.filter((t) => t.spots.some((s) => (s.voters ?? []).length)).map((t) => t.key),
});

/** Seeded RNG so fuzz runs are reproducible. */
function rng(seedN: number) {
  let s = seedN >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}
const shuffle = <T,>(xs: readonly T[], r: () => number): T[] => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

const src = seedSources();
const state0 = emptyPeopleState();
const idx = buildPeopleIndex(src, state0, NOW);
const vocab = vocabOf(src);
const byName = (n: string) => idx.people.find((p) => p.name === n);

console.log('\nindex');
ok('the seed yields Maya and Ben — never yourself', () => {
  assert.deepEqual(idx.people.map((p) => p.name), ['Ben', 'Maya']);
  assert.ok(!idx.people.some((p) => p.memberIds.some((id) => String(id) === '1')));
});
ok('every person has at least one fact, every fact a label', () => {
  for (const p of idx.people) {
    assert.ok(p.facts.length > 0, p.name);
    for (const f of p.facts) assert.ok(f.ref.label && f.text && f.id.startsWith(f.kind + ':'), f.id);
  }
});
ok('fact ids are unique', () => {
  const ids = idx.people.flatMap((p) => p.facts.map((f) => f.id));
  assert.equal(new Set(ids).size, ids.length);
});
ok('deterministic: shuffled spots, votes, reactions and pot rows give a deep-equal index', () => {
  // Member order is kept: the ledger hands out leftover cents in member order,
  // and the index must show exactly the cents the trip's money screen shows.
  const r = rng(7);
  for (let i = 0; i < 25; i++) {
    const s2 = seedSources({
      hives: src.hives.map((h) => ({ ...h, nest: shuffle(h.nest, r) })),
      trips: src.trips.map((t) => ({ ...t, spots: shuffle(t.spots, r).map((sp) => ({ ...sp, voters: sp.voters && shuffle(sp.voters, r) })), fund: shuffle(t.fund, r), expenses: shuffle(t.expenses, r) })),
      activity: src.activity,
    });
    assert.deepEqual(buildPeopleIndex(s2, state0, NOW), idx);
  }
});
ok('idempotent: building twice is identical', () => {
  assert.deepEqual(buildPeopleIndex(src, state0, NOW), idx);
});
ok('facts carry origin — hive data is "hive", contacts and notes are "device"', () => {
  const st: PeopleState = { ...emptyPeopleState(), notes: { 'm:2': { note: 'Vegetarian', howMet: 'College', updatedAt: NOW.toISOString() } } };
  const maya = buildPeopleIndex(src, st, NOW).people.find((p) => p.name === 'Maya')!;
  assert.ok(maya.facts.filter((f) => f.kind === 'note').every((f) => f.origin === 'device'));
  assert.ok(maya.facts.filter((f) => f.kind !== 'note').every((f) => f.origin === 'hive'));
});
ok('votes, reactions, pot and activity all attach to the right person', () => {
  const maya = byName('Maya')!;
  const ben = byName('Ben')!;
  assert.ok(maya.facts.some((f) => f.text === 'Voted Must on teamLab Planets'));
  assert.ok(maya.facts.some((f) => f.kind === 'reacted' && f.value === '💍'));
  assert.ok(maya.facts.some((f) => f.kind === 'contributed' && f.value === 15000));
  assert.ok(ben.facts.some((f) => f.kind === 'no_pot'));
  assert.ok(ben.facts.some((f) => f.kind === 'activity' && /TikTok/.test(f.text)));
});

console.log('\nidentity');
const twoHives = (memberB: Member, sameHive = false): PeopleSources => ({
  meIds: [1],
  hives: [
    { id: 'h1', name: 'One', members: [{ id: 1, name: 'You', color: '#fff' }, { id: 10, name: 'Ben', color: '#fff' }, ...(sameHive ? [memberB] : [])], nest: [], table: [] },
    ...(sameHive ? [] : [{ id: 'h2', name: 'Two', members: [{ id: 1, name: 'You', color: '#fff' }, memberB], nest: [], table: [] }]),
  ],
  trips: [],
  activity: [],
});
ok('the same name in two different hives is one person', () => {
  const i = buildPeopleIndex(twoHives({ id: 20, name: 'ben ' , color: '#fff' }), state0, NOW);
  assert.equal(i.people.length, 1);
  assert.deepEqual(i.people[0].hiveIds, ['h1', 'h2']);
});
ok('two people with the same name in one hive are never merged', () => {
  const i = buildPeopleIndex(twoHives({ id: 20, name: 'Ben', color: '#fff' }, true), state0, NOW);
  assert.equal(i.people.length, 2);
});
ok('a split override wins over a name merge; a merge override joins', () => {
  const s = twoHives({ id: 20, name: 'Ben', color: '#fff' });
  assert.equal(buildPeopleIndex(s, { ...emptyPeopleState(), overrides: [{ a: 'm:10', b: 'm:20', op: 'split' }] }, NOW).people.length, 2);
  const s2 = twoHives({ id: 20, name: 'Benjamin', color: '#fff' });
  assert.equal(buildPeopleIndex(s2, { ...emptyPeopleState(), overrides: [{ a: 'm:10', b: 'm:20', op: 'merge' }] }, NOW).people.length, 1);
});
ok('notes survive a merge and a split (they live on anchors)', () => {
  const s = twoHives({ id: 20, name: 'Ben', color: '#fff' });
  const notes = { 'm:20': { note: 'Owes me a coffee', howMet: '', updatedAt: NOW.toISOString() } };
  const merged = buildPeopleIndex(s, { ...emptyPeopleState(), notes }, NOW);
  assert.equal(merged.people[0].note, 'Owes me a coffee');
  const split = buildPeopleIndex(s, { ...emptyPeopleState(), notes, overrides: [{ a: 'm:10', b: 'm:20', op: 'split' }] }, NOW);
  assert.equal(split.people.find((p) => p.anchors.includes('m:20'))!.note, 'Owes me a coffee');
});
ok('an imported contact joins the hive member with the same name', () => {
  const st = { ...emptyPeopleState(), contacts: parseContacts('Maya <maya@example.com>', NOW.toISOString()).contacts };
  const i = buildPeopleIndex(src, st, NOW);
  const maya = i.people.find((p) => p.name === 'Maya')!;
  assert.equal(i.people.length, 2);
  assert.deepEqual(maya.emails, ['maya@example.com']);
  assert.equal(maya.contactOnly, false);
});
ok('invite placeholders are pending until they join', () => {
  const s = seedSources({ hives: [{ ...src.hives[0], members: [...seed.members, { id: 'invite-abc', name: 'Ana', color: '#fff' }] }] });
  const ana = buildPeopleIndex(s, state0, NOW).people.find((p) => p.name === 'Ana')!;
  assert.equal(ana.pending, true);
  assert.ok(ana.facts.some((f) => f.kind === 'pending_invite'));
});

console.log('\nmoney');
ok('Σ people balances equals my own ledger balance (seed)', () => {
  const books = summarizeLedger(seed.members.map((m) => m.id), seed.trip.expenses, seed.fund, 1);
  const sum = idx.people.reduce((s, p) => s + p.netCents, 0);
  assert.equal(sum, toCents(books.balances['1']));
});
ok('owes-me facts match the ledger transfers to me exactly', () => {
  const books = summarizeLedger(seed.members.map((m) => m.id), seed.trip.expenses, seed.fund, 1);
  const toMe = books.transfers.filter((t) => String(t.to) === '1').map((t) => [String(t.from), toCents(t.amount)]).sort();
  const facts = idx.people.flatMap((p) => p.facts.filter((f) => f.kind === 'owes_me').map((f) => [f.anchor.slice(2), f.value])).sort();
  assert.deepEqual(facts, toMe);
});
ok('Σ balances agrees with the ledger on 200 random books', () => {
  const r = rng(42);
  const ids = [1, 2, 3, 4];
  const members = ids.map((id) => ({ id, name: id === 1 ? 'You' : 'P' + id, color: '#fff' }));
  for (let n = 0; n < 200; n++) {
    const expenses = Array.from({ length: Math.floor(r() * 8) }, (_, i) => {
      const paidBy = r() < 0.15 ? ('pot' as const) : ids[Math.floor(r() * ids.length)];
      const splitWith = ids.filter(() => r() < 0.7);
      return { id: i + 1, label: 'x', category: 'food', amount: Math.round(r() * 50000) / 100, paidBy, splitWith: splitWith.length ? splitWith : [1] };
    });
    const fund = ids.filter(() => r() < 0.5).map((id, i) => ({ id: i + 1, memberId: id, kind: 'contribution' as const, amount: Math.round(r() * 30000) / 100, at: '2026-09-01T00:00:00Z' }));
    const s = seedSources({ hives: [{ id: 'h', name: 'H', members, nest: [], table: [] }], trips: [{ key: 't', hiveId: 'h', name: 'T', city: '', startDate: '2027-01-01', members, spots: [], expenses, fund }], activity: [] });
    const i = buildPeopleIndex(s, state0, NOW);
    const mine = toCents(summarizeLedger(ids, expenses, fund, 1).balances['1']);
    assert.equal(i.people.reduce((acc, p) => acc + p.netCents, 0), mine, `case ${n}`);
  }
});

console.log('\nquery');
const corpus: Array<[string, string]> = [
  ['who owes me', 'owes_me'], ['Who still owes me money?', 'owes_me'], ['owed', 'owes_me'],
  ['who do I owe', 'i_owe'], ['who I owe', 'i_owe'], ['what do i owe them', 'i_owe'],
  ['who hasn’t voted', 'not_voted'], ["who hasn't voted yet", 'not_voted'], ['no votes', 'not_voted'], ['who still needs to vote', 'not_voted'],
  ['who hasn’t joined', 'not_joined'], ['not joined yet', 'not_joined'], ['pending', 'not_joined'], ['who never signed up', 'not_joined'],
  ['who’s been quiet lately', 'stale'], ['who haven’t I planned with in a while', 'stale'], ['reach out', 'stale'], ['catch up', 'stale'],
  ['who voted must on teamlab', 'voted'], ['voted maybe', 'voted'], ['who voted', 'voted'],
  ['who reacted 💍 to park slope', 'reacted'], ['💍', 'reacted'], ['who put a ring on the greenpoint loft', 'reacted'],
  ['who’s going to Tokyo', 'on_trip'], ['tokyo', 'on_trip'], ['who is on the tokyo trip', 'on_trip'], ["who's in Tokyo this week", 'on_trip'],
  ['tokyo crew', 'in_hive'], ['who is in the tokyo crew', 'in_hive'],
  ['who do I know at Stripe', 'text'], ['maya', 'text'], ['who’s in Austin this week', 'text'], ['college', 'text'],
  ['', 'all'], ['   ', 'all'], ['everyone', 'all'],
];
ok(`${corpus.length} phrasings parse to the expected intent`, () => {
  for (const [text, kind] of corpus) assert.equal(parseQuery(text, vocab).kind, kind, text);
});
ok('the Ask chips parse to their own intents', () => {
  assert.deepEqual(ASK_CHIPS.map((c) => parseQuery(c.text, vocab).kind), ['owes_me', 'i_owe', 'not_voted', 'not_joined', 'stale']);
});
ok('slots resolve: tier, spot, trip, emoji, days', () => {
  assert.deepEqual(parseQuery('who voted must on teamLab', vocab), { kind: 'voted', tier: 'must', spot: 'teamlab' });
  assert.deepEqual(parseQuery('tokyo', vocab), { kind: 'on_trip', tripKey: TRIP_KEY, label: seed.trip.name });
  const r = parseQuery('💍 to park slope', vocab);
  assert.ok(r.kind === 'reacted' && r.emoji === '💍' && r.listing === 'park slope');
  assert.deepEqual(parseQuery('quiet for 3 weeks', vocab), { kind: 'stale', days: 21 });
  assert.deepEqual(parseQuery('who do I know at Stripe', vocab), { kind: 'text', text: 'stripe' });
});
ok('total over 2,000 fuzz inputs — never throws, always a known kind', () => {
  const r = rng(99);
  const alphabet = 'abc xyz who owes me voted 💍🪴🐝 tokyo ?!.,\'"<>\u0000\u200b\ud83d';
  const kinds = new Set(['all', 'owes_me', 'i_owe', 'not_voted', 'not_joined', 'stale', 'voted', 'reacted', 'on_trip', 'in_hive', 'text']);
  for (let i = 0; i < 2000; i++) {
    const len = Math.floor(r() * (i % 50 === 0 ? 5000 : 60));
    let s = '';
    for (let k = 0; k < len; k++) s += alphabet[Math.floor(r() * alphabet.length)];
    const q = parseQuery(s, vocab);
    assert.ok(kinds.has(q.kind), s);
    runQuery(idx, q, vocab, NOW);
  }
  for (const odd of [null, undefined, 42, {}, [], '🐝'.repeat(10_000)]) assert.ok(kinds.has(parseQuery(odd, vocab).kind));
});
ok('results are right on the seed', () => {
  const names = (t: string) => runQuery(idx, parseQuery(t, vocab), vocab, NOW).hits.map((h) => h.person.name).sort();
  assert.deepEqual(names('who owes me'), ['Ben', 'Maya']);
  assert.deepEqual(names('who do i owe'), []);
  assert.deepEqual(names('who voted must on teamlab'), ['Ben', 'Maya']);
  assert.deepEqual(names('who voted must on senso'), ['Maya']);
  assert.deepEqual(names('💍'), ['Maya']);
  assert.deepEqual(names('tokyo'), ['Ben', 'Maya']);
  assert.deepEqual(names('maya'), ['Maya']);
  assert.deepEqual(names('who hasn’t voted'), []);
});
ok('"hasn\'t voted" finds trip members with no vote on that trip', () => {
  const s = seedSources({ trips: [{ ...src.trips[0], spots: seed.tripSpots.map((sp) => ({ ...sp, voters: (sp.voters ?? []).filter((v) => v.memberId !== 3) })) }] });
  const i = buildPeopleIndex(s, state0, NOW);
  const hits = runQuery(i, parseQuery('who hasn’t voted', vocabOf(s)), vocabOf(s), NOW).hits;
  assert.deepEqual(hits.map((h) => h.person.name), ['Ben']);
  assert.ok(hits[0].because.every((f) => f.kind === 'on_trip'));
});
ok('every hit explains itself (because-facts belong to that person)', () => {
  for (const [text] of corpus) {
    for (const h of runQuery(idx, parseQuery(text, vocab), vocab, NOW).hits) {
      for (const f of h.because) assert.ok(h.person.anchors.includes(f.anchor));
    }
  }
});
ok('free text finds org, city and notes from this phone', () => {
  const st: PeopleState = {
    ...emptyPeopleState(),
    contacts: parseContacts('Priya Shah, priya@stripe.com, Stripe, Austin', NOW.toISOString()).contacts,
    notes: { 'm:3': { note: '', howMet: 'College roommates', updatedAt: NOW.toISOString() } },
  };
  const i = buildPeopleIndex(src, st, NOW);
  const names = (t: string) => runQuery(i, parseQuery(t, vocab), vocab, NOW).hits.map((h) => h.person.name);
  assert.deepEqual(names('who do I know at Stripe'), ['Priya Shah']);
  assert.deepEqual(names('who’s in Austin this week'), ['Priya Shah']);
  assert.deepEqual(names('college'), ['Ben']);
});

console.log('\nnudges');
const ctx = { meId: 1, tripKey: TRIP_KEY, unvotedSpots: 3 };
const nudges = buildNudges(idx, ctx, [], NOW);
ok('the seed asks for votes, flags the empty pot share and who owes you', () => {
  const kinds = nudges.map((n) => n.kind);
  assert.ok(kinds.includes('unvoted'));
  assert.ok(kinds.includes('settle_in'));
  assert.ok(kinds.includes('no_pot'));
  assert.equal(nudges.find((n) => n.kind === 'unvoted')!.text, '3 spots need your vote');
});
ok('ranking is deterministic and money comes first', () => {
  assert.deepEqual(buildNudges(idx, ctx, [], NOW), nudges);
  for (let i = 1; i < nudges.length; i++) assert.ok(nudges[i - 1].rank <= nudges[i].rank);
  assert.equal(nudges[0].kind, 'settle_in');
});
ok('nudge ids are unique and stable across rebuilds', () => {
  assert.equal(new Set(nudges.map((n) => n.id)).size, nudges.length);
  const again = buildNudges(buildPeopleIndex(src, state0, NOW), ctx, [], NOW).map((n) => n.id);
  assert.deepEqual(again, nudges.map((n) => n.id));
});
ok('dismissed nudges stay dismissed', () => {
  const left = buildNudges(idx, ctx, [nudges[0].id], NOW);
  assert.ok(!left.some((n) => n.id === nudges[0].id));
  assert.equal(left.length, nudges.length - 1);
});
ok('date options awaiting you become an "Answer" nudge after the vote nudge', () => {
  const withDates = buildNudges(idx, { ...ctx, datesAwaiting: 2 }, [], NOW);
  const d = withDates.find((n) => n.kind === 'dates')!;
  assert.equal(d.text, '2 date options need your answer');
  assert.equal(d.action, 'vote');
  assert.ok(withDates.indexOf(d) > withDates.findIndex((n) => n.kind === 'unvoted'));
  assert.ok(!buildNudges(idx, { ...ctx, datesAwaiting: 0 }, [], NOW).some((n) => n.kind === 'dates'));
});
ok('a near vote-by date puts open votes first, names the deadline and re-surfaces a dismissed card', () => {
  const calm = buildNudges(idx, { ...ctx, datesAwaiting: 1, voteBy: { daysLeft: 5, closed: false, label: 'Voting closes in 5 days' } }, [], NOW);
  assert.equal(calm.find((n) => n.kind === 'unvoted')!.text, '3 spots need your vote', 'far deadlines change nothing');
  const dismissed = calm.filter((n) => n.kind === 'unvoted' || n.kind === 'dates').map((n) => n.id);
  const due = buildNudges(idx, { ...ctx, datesAwaiting: 1, voteBy: { daysLeft: 1, closed: false, label: 'Voting closes tomorrow' } }, dismissed, NOW);
  assert.equal(due[0].kind, 'unvoted', 'urgent votes outrank money');
  assert.equal(due[0].text, '3 spots need your vote — voting closes tomorrow');
  assert.equal(due[1].text, '1 date option needs your answer — voting closes tomorrow');
  const closed = buildNudges(idx, { ...ctx, voteBy: { daysLeft: -1, closed: true, label: 'Voting closed' } }, [], NOW);
  assert.equal(closed.find((n) => n.kind === 'unvoted')!.text, '3 spots need your vote', 'a closed vote adds no urgency');
});
ok('settle-up nudges carry the exact transfer', () => {
  const ex = [{ id: 1, label: 'Dinner', category: 'food', amount: 76, paidBy: 3, splitWith: [1, 3] }];
  const s = seedSources({ trips: [{ ...src.trips[0], expenses: ex, fund: [] }] });
  const n = buildNudges(buildPeopleIndex(s, state0, NOW), { ...ctx, unvotedSpots: 0 }, [], NOW);
  const out = n.find((x) => x.kind === 'settle_out')!;
  assert.equal(out.text, 'You owe Ben $38');
  assert.deepEqual(out.transfer, { from: 1, to: 3, amount: 38, tripKey: TRIP_KEY });
});
ok('quiet friends: a started trip over 60 days ago, nothing upcoming', () => {
  const stale = nudges.filter((n) => n.kind === 'stale');
  assert.deepEqual(stale.map((n) => n.text).sort(), ['No plans with Ben since September', 'No plans with Maya since September']);
  const fresh = buildNudges(idx, ctx, [], new Date('2026-09-20T00:00:00Z'));
  assert.ok(!fresh.some((n) => n.kind === 'stale'));
});

console.log('\ncontacts');
const VCARD = [
  'BEGIN:VCARD', 'VERSION:3.0', 'N:Chen;Maya;;;', 'FN:Maya Chen', 'EMAIL;TYPE=INTERNET:maya@example.com',
  'TEL;TYPE=CELL:+1 (212) 555-0100', 'ORG:Acme Corp;Design', 'NOTE:secret stuff', 'BDAY:1990-01-01', 'ADR:;;1 Main St;NYC;;;',
  'PHOTO;ENCODING=b:AAAA', 'X-SOCIAL:whatever', 'END:VCARD',
  'BEGIN:VCARD', 'VERSION:4.0', 'N:Okafor;Ben;;;', 'EMAIL:ben@exam', ' ple.com', 'END:VCARD',
].join('\r\n');
ok('vCard: unfolds continuation lines, keeps name/email/phone/org, drops the rest', () => {
  const { contacts } = parseContacts(VCARD, NOW.toISOString());
  assert.equal(contacts.length, 2);
  const [maya, ben] = contacts;
  assert.equal(maya.name, 'Maya Chen');
  assert.deepEqual(maya.emails, ['maya@example.com']);
  assert.deepEqual(maya.phones, ['+1 (212) 555-0100']);
  assert.equal(maya.org, 'Acme Corp');
  assert.ok(!JSON.stringify(contacts).includes('secret') && !JSON.stringify(contacts).includes('Main St') && !JSON.stringify(contacts).includes('1990'));
  assert.equal(ben.name, 'Ben Okafor');
  assert.deepEqual(ben.emails, ['ben@example.com']);
});
ok('CSV: Google and Outlook headers map to the right fields', () => {
  const google = 'First Name,Last Name,E-mail 1 - Type,E-mail 1 - Value,Phone 1 - Type,Phone 1 - Value,Organization Name\nPriya,Shah,* Home,priya@stripe.com,Mobile,512 555 0199,Stripe';
  const [p] = parseContacts(google, NOW.toISOString()).contacts;
  assert.deepEqual([p.name, p.emails[0], p.phones[0], p.org], ['Priya Shah', 'priya@stripe.com', '512 555 0199', 'Stripe']);
  const outlook = '"Name","E-mail Address","Mobile Phone","Company","Home City"\n"Leo, Jr.","leo@x.io","","Figma","Lisbon"';
  const [l] = parseContacts(outlook, NOW.toISOString()).contacts;
  assert.deepEqual([l.name, l.emails[0], l.org, l.city], ['Leo, Jr.', 'leo@x.io', 'Figma', 'Lisbon']);
});
ok('plain lines: "Name <email>", "Name, email, Company", bare names', () => {
  const { contacts } = parseContacts('Maya Chen <maya@example.com>\nPriya Shah, priya@stripe.com, Stripe, Austin\nSam\n\n   ', NOW.toISOString());
  assert.deepEqual(contacts.map((c) => c.name), ['Maya Chen', 'Priya Shah', 'Sam']);
  assert.equal(contacts[1].city, 'Austin');
});
ok('markup and dangerous schemes are stripped from every field', () => {
  const { contacts } = parseContacts('<img src=x onerror=alert(1)>Eve, javascript:alert(1), <b>Evil</b> Inc', NOW.toISOString());
  const s = JSON.stringify(contacts);
  // Inert text: no tag can survive and no field can act as a script URL.
  assert.ok(!/[<>]|javascript:/i.test(s), s);
});
ok('importing the same paste twice changes nothing (idempotent)', () => {
  const once = mergeContacts([], parseContacts(VCARD, NOW.toISOString()).contacts);
  const twice = mergeContacts(once.contacts, parseContacts(VCARD, NOW.toISOString()).contacts);
  assert.deepEqual(twice.contacts, once.contacts);
  assert.equal(twice.added + twice.updated, 0);
});
ok('a shared email or phone merges records and fills missing fields', () => {
  const a = parseContacts('Maya Chen <maya@example.com>', NOW.toISOString()).contacts;
  const b = parseContacts('M. Chen, maya@example.com, Acme', NOW.toISOString()).contacts;
  const m = mergeContacts(mergeContacts([], a).contacts, b);
  assert.equal(m.contacts.length, 1);
  assert.equal(m.contacts[0].org, 'Acme');
});
ok('caps: 256 KB paste, 500 per import, 500 stored, field lengths', () => {
  const many = Array.from({ length: 900 }, (_, i) => `Person ${i} <p${i}@example.com>`).join('\n');
  const r = parseContacts(many, NOW.toISOString());
  assert.equal(r.contacts.length, CONTACT_LIMITS.perImport);
  assert.equal(r.truncated, true);
  const more = parseContacts(Array.from({ length: 300 }, (_, i) => `Other ${i} <o${i}@example.com>`).join('\n'), NOW.toISOString()).contacts;
  const merged = mergeContacts(r.contacts, more);
  assert.equal(merged.contacts.length, CONTACT_LIMITS.stored);
  assert.equal(merged.dropped, 300);
  assert.equal(parseContacts('x'.repeat(300_000), NOW.toISOString()).truncated, true);
  const long = parseContacts('A'.repeat(500) + ' <a@b.co>', NOW.toISOString()).contacts[0];
  assert.ok(long.name.length <= CONTACT_LIMITS.name);
});
ok('the contact parser is total over fuzz input', () => {
  const r = rng(5);
  const alphabet = 'BEGIN:VCARD\r\nEND:,;"<>@.+0123456789 abc\t💍';
  for (let i = 0; i < 1000; i++) {
    let s = '';
    for (let k = 0, n = Math.floor(r() * 400); k < n; k++) s += alphabet[Math.floor(r() * alphabet.length)];
    const { contacts } = parseContacts(s, NOW.toISOString());
    for (const c of contacts) assert.ok(c.name.length > 0 && c.emails.every((e) => normEmail(e) === e));
  }
  for (const odd of [null, 3, {}, undefined]) assert.equal(parseContacts(odd, '').contacts.length, 0);
});
ok('normalisers: names, emails, phones', () => {
  assert.equal(normName('  José  Núñez 🐝 '), 'jose nunez');
  assert.equal(normEmail(' Maya@Example.COM '), 'maya@example.com');
  assert.equal(normEmail('not an email'), '');
  assert.equal(normPhone('+1 (212) 555-0100'), normPhone('212 555 0100'));
});

console.log('\nstate + sharing');
ok('a damaged record keeps every valid entry', () => {
  const good = { id: 'k1', name: 'Maya', emails: ['maya@example.com'], phones: ['212 555 0100'], org: '', city: '', importedAt: NOW.toISOString() };
  const s = sanitizePeopleState({
    v: 1,
    notes: { 'm:2': { note: 'ok', howMet: 'x', updatedAt: NOW.toISOString() }, 'bad key': { note: 'x' }, 'm:3': 'nope', 'm:4': { note: 'y'.repeat(5000) } },
    contacts: [good, { id: '<script>', name: 'x' }, null, 'str', { ...good, emails: ['bad', 'maya@example.com'] }, { ...good, id: 'k2', phones: ['javascript:1'] }],
    overrides: [{ a: 'm:1', b: 'm:2', op: 'split' }, { a: 'm:1', b: 'm:1', op: 'merge' }, { a: 'x', b: 'y', op: 'merge' }],
    dismissed: ['a', 3, 'b'],
  });
  assert.deepEqual(Object.keys(s.notes), ['m:2']);
  assert.deepEqual(s.contacts.map((c) => c.id), ['k1', 'k2']);
  assert.deepEqual(s.contacts[1].phones, []);
  assert.equal(s.overrides.length, 1);
  assert.deepEqual(s.dismissed, ['a', 'b']);
});
ok('garbage of any shape becomes an empty record', () => {
  for (const g of [null, 1, 'x', [], { v: 2 }, { v: 1, notes: [], contacts: {}, overrides: 'x' }]) {
    assert.deepEqual(sanitizePeopleState(g), emptyPeopleState());
  }
});
ok('share cards never include notes, how-you-met, emails or phones', () => {
  const st: PeopleState = {
    ...emptyPeopleState(),
    contacts: parseContacts('Maya <maya@example.com>, +1 212 555 0100', NOW.toISOString()).contacts,
    notes: { 'm:2': { note: 'PRIVATE-NOTE', howMet: 'PRIVATE-MET', updatedAt: NOW.toISOString() } },
  };
  const maya = buildPeopleIndex(src, st, NOW).people.find((p) => p.name === 'Maya')!;
  for (const plans of [true, false]) {
    const card = projectForShare(maya, { plans, from: 'You', link: 'https://cohive.app/?invite=x', hiveNames: { 'seed-hive': 'Tokyo Crew' }, tripNames: { [TRIP_KEY]: seed.trip.name } });
    assert.ok(card.startsWith('Maya'));
    assert.ok(!/PRIVATE|maya@|555/.test(card), card);
    assert.equal(card.includes('Tokyo Crew'), plans);
  }
});

console.log('\nboundaries');
ok('engine/people imports no React, window, document, storage or API client', () => {
  // Bundled into node_modules/.cache, so resolve from the app root npm runs in.
  const dir = 'src/engine/people/';
  for (const f of readdirSync(dir)) {
    const code = readFileSync(dir + f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.ok(!/from ['"]react|lib\/api|lib\/storage|\bwindow\.|\bdocument\.|localStorage|Date\.now\(|new Date\(\)/.test(code), f);
  }
});

console.log(`\n${checks} checks passed.\n`);
