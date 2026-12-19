## Architect Position: Orbit-style People layer

**Core recommendation:** Build People as a **pure, framework-free derivation module** at `app/src/engine/people/`, styled after `ledger.ts`. It recomputes a People index from the store's existing state on every change and is never persisted. Only data the user writes themselves (notes, how you met, imported contacts, merge/split overrides, dismissed nudges, visibility) goes into one versioned `cohive:people` record, read through `load()` and run through a sanitizer that keeps the valid entries. Phase 1 needs one additive server change: per-member `voters` on spots. Everything else works offline.

**Key argument:**
Cohive already holds most of the people data, spread across several places: hive `members` (ledger keys), `fund`, `expenses` (paidBy/splitWith), Nest `reactions` (member-id strings), `activity`, and invite placeholders (`invite-*`). Orbit's value comes from **derivation with provenance**, not from more storage. So the design is a one-way pipeline:

```
collectSources(store) ─► buildPeopleIndex(sources, local, now) ─► { people, facts }
                                                     │
              parseQuery(text, vocab) ─► runQuery(index, q) ─► results (+ matching facts)
              buildNudges(index, now, dismissed) ─► "For you"
              parseContacts(text) ─► dedupeContacts(existing, incoming)
```

Every function is deterministic. `now` is passed in, and there is no `Date.now()`, `window` or React inside the module. That makes the layer property-testable the way the ledger is.

1. **Identity.** Facts attach to **anchors**, never to a derived person id. An anchor is `m:<memberId>` or `c:<contactId>`. Anchors join through union-find on: (a) the same member id, which covers live users whose `memberId === userId` across hives, and accepted placeholders that keep their id; (b) the same normalized name, but only across *different* hives and only when the two anchors never co-occur in one hive, because two "Ben"s in one hive are provably two people; (c) a contact's email or phone matching another contact; (d) user overrides (`merge` / `split`). `personId` = the lexicographically smallest anchor. Notes are stored by anchor, so a merge or split never orphans a note. Self (`meId`) is excluded.
2. **Provenance.** Every fact has a `source` (`hive | trip | expense | fund | vote | reaction | table | activity | contact | note`) and a `ref` (ids plus a label) that the UI can deep-link to. A person with no facts cannot exist. That is a checked invariant.
3. **Money facts reuse `summarizeLedger` for each trip.** People never re-implements money rules, so "who owes me" always agrees with the Budget tab.
4. **Query parser.** A small rule table maps normalized text to typed intents: `owes_me`, `i_owe`, `on_trip`, `in_hive`, `voted{tier,spot}`, `reacted{emoji?,listing}`, `not_joined`, `stale{days}`, `note_text`, plus a `name` fuzzy fallback. Entity slots (trip, city, spot, listing, hive) are resolved against a `vocab` built from the index. The parser is total: any input returns a `PeopleQuery`, and a miss becomes `{kind:'name', text}`. It does not use an LLM.
5. **Live data gap.** The store holds only the current hive and trip. The `localTrips` stash is a non-reactive ref, so promote it to state or add a version counter. In live mode, the People screen fans out over the endpoints that already exist (`apiListHives`, then `apiGetHive`, then `apiGetTrip`) and caches each result by `apiHiveVersion`, the change counter the app already polls. It refetches only when a hive's version moves. The worst case is bounded (Free is 3 hives with 3 trips each). A new aggregate endpoint waits until real usage shows the fan-out is a problem.

**Risks if ignored:**
- *Structural:* People state could end up as a second, mutable copy of members/ledger, keyed by name. Balances would then drift from the Budget tab, and a rename or invite-accept would orphan notes. Anchor-keyed notes and a derived index prevent both.
- *Privacy/data:* Persisting the derived index would put hive-mates' money and votes into localStorage, which breaks `storage.ts` policy. Notes or contacts reaching an `api*` body would break "private by default". The rule: only user-authored data persists, and nothing in `people/` imports `lib/api`.
- *Integration:* "Who voted must on X" cannot be answered today. The server keeps per-user `votes` (`votesByTrip`, PG `votes` table), but the client receives only `spot.tier` and `spot.votes`. Without `voters`, that query would have to be guessed from activity text.
- *Performance:* Rebuilding on every keystroke. Memoize the index on source identity. Parsing is O(len), and queries run in O(P+F) on hundreds of people and a few thousand facts. That is fine without indexing.

**Dependencies on other domains:**
- **Advocate/Pathfinder:** where People lives (a new `TabId` vs. Home "For you" + You). This module is UI-agnostic.
- **Guardian/Skeptic:** contact import stores third-party PII locally. Caps, sanitizing via `sanitizeImportText`, and a "delete all imported" action need sign-off.
- **Craftsman:** the `verify:people` script, smoke and a11y coverage for the new screen, and CI wiring.
- **Herald:** whether contact import or sharing is gated behind paid tiers.

---

### Appendix A: Codebase-context briefing (for all agents)

- **Stack:** React 18 + TS 5.6 + Vite 8, Capacitor 8. There is no router and no state library. All state lives in `src/store/AppStore.tsx` (`useApp()`, about 1,440 LOC, `useState` + `useMemo`).
- **Pure core:** `src/engine/engine.ts` (itinerary + scanner) and `src/engine/ledger.ts` (pot/envelopes/IOU/settle-up, integer cents). Both are bundled into the server via `server-entry.ts`. `seed.ts` is the only source of fixtures.
- **Persistence:** `lib/storage.ts` `load(key, fallback, validator)` and `save()`, with the `cohive:` prefix. Policy: prefs, plan tier, refCode, linked, and the token persist. Spots, members, votes, expenses and reactions do **not**.
- **Identity:** `MemberId = number | string`, which is the ledger key. Offline seed: You=1, Maya=2, Ben=3, `meId=1`. Live: a direct member's `memberId = userId`. A placeholder is `invite-<id>` (`userId:null`) and keeps that id when someone accepts it.
- **Per-person signals that exist today:** `fund[].memberId/at`; `expenses[].paidBy/splitWith` (no timestamp); `listing.reactions[emoji]: string[]` of member ids; `activity {who: name, what, when: free text}`. Activity is client-only, has no id and no ISO time, and the server has no activity concept. Restaurants and listings have **no** `addedBy`. Spots show aggregate `tier/votes` only.
- **Server:** `store.mjs` (memory/JSON) and `store-pg.mjs` (Postgres) implement one interface, with shared validation in `rules.mjs` (caps: Free 3 hives/3 trips, Paid 20 hives). Votes are keyed by **userId**, so the voter shape must go through `memberIdFor()` to produce ledger keys. Hive change counter: `GET hive version` (`apiHiveVersion`).
- **Offline mode:** this is the default when `/api/health` fails. Every People feature must work from local state alone.
- **Gates:** build (tsc), verify:engine (47), verify:api (57), verify:pg (20), stress:engine, smoke (fails on any console error), a11y (axe, both themes), e2e:payments. `index.html` has a CSP.

### Appendix B: Module layout

```
src/engine/people/            (NOT exported from server-entry.ts)
  types.ts      types below
  normalize.ts  normName (NFKD, strip marks/emoji, collapse ws, lowercase), normEmail, normPhone (digits, last 10)
  index.ts      collectSources-shape → buildPeopleIndex (union-find, facts, stats)
  query.ts      parseQuery, buildVocab, runQuery
  nudges.ts     buildNudges (stable ids, deterministic ranking)
  contacts.ts   parseContacts (CSV w/ header sniff, vCard 3/4, "Name <email>" lines), dedupeContacts
  state.ts      sanitizePeopleState, projectForShare
src/store/AppStore.tsx  people slice: collectSources() + useMemo index + mutators (setNote, importContacts, merge/split, dismiss)
```

### Appendix C: Types

```ts
export type Anchor = `m:${string}` | `c:${string}`;
export type FactSource = 'hive'|'trip'|'expense'|'fund'|'vote'|'reaction'|'table'|'activity'|'contact'|'note';
export interface FactRef { hiveId?: string; tripId?: string; expenseId?: number; spotId?: number; listingId?: number; restaurantId?: number; label: string }
export interface PersonFact {
  id: string;                    // `${source}:${ref ids}:${anchor}` — stable
  anchor: Anchor; source: FactSource; ref: FactRef;
  kind: 'member_of'|'on_trip'|'balance'|'contributed'|'voted'|'reacted'|'pending_invite'|'contact_field'|'note';
  value?: number | string;       // balance in cents (+ = they owe me), tier, emoji, field value
  at?: string;                   // ISO when known (fund.at, trip.startDate, activity.at)
}
export interface Person {
  id: string; anchors: Anchor[]; name: string; color?: string;
  hiveIds: string[]; tripIds: string[];
  netCents: number;              // Σ over trips, from summarizeLedger; + = owes me
  lastSharedAt: string | null;   // max(at) over shared facts
  pending: boolean;              // only invite-* anchors, never joined
  isContactOnly: boolean;
}
export interface PeopleIndex { people: Person[]; byAnchor: Record<string, string>; facts: PersonFact[] }

export interface PeopleSourceTrip { hiveId: string; summary: TripSummary; members: Member[]; spots: Spot[]; expenses: Expense[]; fund: FundEntry[] }
export interface PeopleSources { meIds: MemberId[]; hives: Array<HiveSummary & { members: Member[]; nest: Listing[]; table: Restaurant[] }>; trips: PeopleSourceTrip[]; activity: ActivityItem[] }

export type PeopleQuery =
  | { kind: 'owes_me' } | { kind: 'i_owe' } | { kind: 'not_joined' }
  | { kind: 'on_trip'; tripId: string } | { kind: 'in_hive'; hiveId: string }
  | { kind: 'voted'; tier: Tier | null; spotId?: number }
  | { kind: 'reacted'; emoji?: ReactionEmoji; listingId?: number }
  | { kind: 'stale'; days: number } | { kind: 'note_text'; text: string }
  | { kind: 'name'; text: string };
export interface QueryResult { query: PeopleQuery; people: Array<{ person: Person; because: PersonFact[] }>; summary: string }

export type NudgeKind = 'settle_in'|'settle_out'|'unvoted_must'|'pending_invite'|'pot_empty'|'stale';
export interface Nudge { id: string /* `${kind}:${personId}:${subject}` */; kind: NudgeKind; personId: string; text: string; because: PersonFact[]; rank: number }

export interface ImportedContact { id: string; name: string; emails: string[]; phones: string[]; city?: string; org?: string; importedAt: string }
export interface PersonalNote { note: string /* ≤1000 */; howMet: string /* ≤280 */; updatedAt: string }
export type Visibility = 'private' | 'hive';
export interface PeopleStateV1 {
  v: 1;
  notes: Record<Anchor, PersonalNote>;           // ≤500
  contacts: ImportedContact[];                   // ≤500, never sent to API
  overrides: Array<{ a: Anchor; b: Anchor; op: 'merge'|'split' }>;   // ≤200
  dismissed: string[];                           // nudge ids, FIFO ≤200
  visibility: { howMet: Visibility; notes: 'private' };  // notes are always private
}
```

**Additive changes to existing types:** `Spot.voters?: Array<{ memberId: MemberId; tier: Tier }>`; `ActivityItem.whoId?: MemberId; at?: string` (new items only, so legacy rows stay valid); `Restaurant.addedBy?` and `Listing.addedBy?: MemberId`, both optional.

### Appendix D: Server (yes, minimal and additive)

- `getTrip` in **both** stores attaches `voters` to each spot, mapped userId→memberId through `memberIdFor`. The shape lives in `rules.mjs` so the two stores cannot diverge. No migration: the PG `votes` table already exists, so this is one grouped `SELECT` in the same query path.
- `addListing` / `addRestaurant` stamp `addedBy` (optional, JSON `data` column, no migration).
- Offline: `setTier` maintains `voters` for `meId`, and `seed.ts` gains fixture voters (for example, Maya → must on teamLab, which matches the seeded activity).
- Deferred to Phase 2: cross-user sharing of a People view, an aggregate `GET /api/people` endpoint, and server-side notes. None of these are needed for Phase 1.

### Appendix E: Test plan

New `scripts/verify-people.ts` + `npm run verify:people` (esbuild bundle, same harness as verify-engine), about 40 checks, wired into CI:
1. **Index:** determinism (shuffled sources give a deep-equal index); idempotence; self excluded; every person has ≥1 fact and every fact has a resolvable `ref`; same-hive "Ben"/"Ben" stay two people; cross-hive same id merges; a `split` override wins over a name merge; notes survive merge/split.
2. **Money:** for each trip, Σ person `netCents` = −(my balance); for each seed scenario, `owes_me` exactly matches the `ledger.transfers` where `to === meId`.
3. **Parser:** a corpus of 60+ phrasings maps to the expected intents ("who owes me", "who's on tokyo", "who voted must on teamlab", "who haven't i planned with lately" → `stale{60}`); it is total over 2,000 fuzz strings (never throws, always returns a valid `kind`).
4. **Nudges:** stable ids across rebuilds; dismissed ids are excluded; deterministic ranking; seed produces `pot_empty` (Ben) and the expected settle nudges.
5. **Contacts:** CSV/vCard/line fixtures; `dedupe(dedupe(x)) === dedupe(x)`; email/phone collisions merge; caps enforced; parser total over fuzz.
6. **State:** `sanitizePeopleState` salvages valid entries from corrupted blobs; `projectForShare` never emits notes.
7. **Static:** no file under `engine/people/` imports `lib/api`, `react` or `window`.

Also: a `stress:engine` fuzz section (300 random hives, order-independence); `verify:api` and `verify:pg` checks for `voters` (they use memberIds, a placeholder's votes survive accept, non-members get 403, parity across stores); smoke checks for People search + "For you"; a11y across the new screen in both themes.
