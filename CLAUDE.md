# Cohive by AurevonLabs

Trips (Bucketlist), homes (Nest) and dinners (Table) in one shared hive.
A React 18 + TypeScript + Vite mobile app, Capacitor-ready for iOS/Android.

## Layout

| Path | What it is |
| --- | --- |
| `app/` | The real application. See `app/README.md` for everything. |
| `project/` | The original Claude Design prototype bundle — the design source of truth. `project/HANDOFF.md` explains it; `chats/` holds the design-session transcripts where product decisions were made. |
| `branding/` | AurevonLabs brand assets. `branding/aurevonlabs-logo.jpg` is the official parent-company logo (blue-gradient angular A monogram, `AUREVON` in white caps over `LABS` in gray, on near-black navy) — see `branding/README.md` before using it anywhere. |

## Commands (run in `app/`)

```bash
npm install
npm run dev            # http://localhost:5173
npm run build          # tsc --noEmit + vite build
npm run verify:engine  # 56 engine property checks (itinerary, money ledger, group decisions)
npm run verify:people  # 45 People-layer checks (index, ask, For you + vote-by reminders, contact import, privacy boundaries)
npm run verify:api     # 65 API checks on the memory store (auth, identity hardening, ACL, money, invites, magic links, hives, entitlements, voters, decide)
npm run verify:pg      # 23 checks against a real Postgres (needs DATABASE_URL) — concurrency, durability, hives, entitlements, voters, decide
npm run stress:engine  # seeded fuzz: 300 trips + 2,000 scanner inputs
npm run smoke          # 94-check browser walkthrough (needs Playwright — see app/README.md)
npm run e2e:payments   # 21-check payments walkthrough on an iPhone viewport (pot, tiers, booking gate, iOS tap targets)
npm run stress         # browser endurance: heap/node/listener tracking, floods, spam
npm run a11y           # axe audit, all screens, both themes — must stay clean
npm run scope:trips    # trips-only build check (VITE_LAUNCH_SCOPE=trips — see app/README.md)
```

CI (`.github/workflows/ci.yml`) runs all of the above plus `npm audit`
(fails on any vulnerability) and a `cap sync` sanity check on every push/PR.

## Things future sessions should know

- **Brand**: Cohive is deliberately its own consumer identity — navy `#0A0F1C` +
  honey amber `#F5A524`, hexagon mark, Space Grotesk/Outfit — with only a small
  "by AurevonLabs" credit. The blue AurevonLabs logo in `branding/` is the parent
  company's mark; don't restyle the app toward it.
- **Design fidelity**: `project/Cohive by AurevonLabs.dc.html` is the pixel
  reference. Token values in `app/src/styles/globals.css` are copied from it
  verbatim — change them only if the design changes.
- **Engine**: `app/src/engine/engine.ts` is ported from rhyme-plus
  (`mikerivera33/rhyme-plus`, branch `v2-universal-import`); keep its scheduling
  maths in sync with any upstream fixes. Seed/fixture data lives only in
  `app/src/engine/seed.ts` — swap that module when a backend lands.
- **Money**: `app/src/engine/ledger.ts` is the single source of truth for the shared pot
  and cost splitting (bundled into the server via `src/engine/server-entry.ts`). Invariants:
  a member withdraws at most their own envelope, the pot pays a bill only when every share
  is covered, Σ envelopes === pot, balances net to zero. Keep `verify:engine`, the ledger
  fuzz in `stress:engine` and the money section of `verify:api` green when touching it.
- **Backend**: `server/store.mjs` (memory + JSON file) and `server/store-pg.mjs` (Postgres,
  `DATABASE_URL`) implement one interface; shared validation lives in `server/rules.mjs` — change
  rules there, never in one store only. The hive is the membership unit (trips, Nest and Table
  live inside it; invites and the ACL attach to it). Member ids are the ledger keys: a placeholder created by
  "Invite Maya" keeps its id when Maya accepts, so money logged before she joined stays hers.
- **Product rules**: Free = 3 hives / 3 trips, booking + account linking gated;
  Cohive+ $4.99/mo unlocks the 21 account connections; Annual $33/yr (featured)
  adds in-app booking; Platinum $129 lifetime. Any paid plan generates a
  permanent, non-expirable referral code (10% commission, paid only when the
  referred signup buys a paid plan).
- **People layer** (`app/src/engine/people/`, Orbit-style): a pure, derived index of the people
  you plan with — never persisted. Facts come from the hive (members, `spot.voters`, Nest
  reactions, pot, ledger transfers) or from the device-only `cohive:people` record (contacts,
  private notes); every fact is labelled with its origin. Rules: money facts come only from
  `summarizeLedger` and must add up to your own balance; same-named people in one hive are
  never merged; a "separate" choice always wins; share cards never include notes or contact
  details; contact import is Free and nobody is notified. Server `voters` are computed on read,
  keyed by member id (never user id), and drop deleted accounts — shared helper `votersFor` in
  `server/rules.mjs`. Keep `verify:people` green when touching any of it.
- **Group decisions** (`app/src/engine/decide.ts`): date options + availability, per-person cap and
  vote-by live on the trip (`trip.decide`), one rule set for server and offline client like the
  ledger. Availability is keyed by member id; ranking counts current members only. Postgres applies
  each action under `SELECT … FOR UPDATE` (migration 008).
- **Launch scope**: `VITE_LAUNCH_SCOPE=trips` builds trips only (partner advice for v1); default is
  `full`. Read it only through `app/src/lib/launchScope.ts` (`tabInScope`, `LAUNCH_SCOPE`); any new
  Nest/Table surface must check it. `npm run scope:trips` guards the trips build in CI.
- **Tests**: keep `npm run verify:engine` and the smoke suite green; the smoke
  suite fails on any browser console error. Map tile CDNs may be unreachable in
  sandboxes — the map checks assert Leaflet init + marker pins, not painted tiles.
- **Hardening invariants**: `index.html` carries a CSP (extend it if a new
  origin is ever needed — don't remove it); localStorage reads go through the
  validated `load()` in `src/lib/storage.ts`; Leaflet stays lazy-loaded via
  `LazyMap`; light-mode `--soft`/`--honey` were darkened for WCAG AA — check
  contrast (4.5:1) before changing any text color, and keep `npm run a11y`
  clean.
