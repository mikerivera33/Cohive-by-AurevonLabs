# Cohive — by AurevonLabs

Trips, homes and dinners in one shared hive. Three product lines under one roof:

- **Bucketlist** — trips: map, universal link import, tiered voting, itinerary studio, budget with a shared pot + cost splitting, crew
- **Nest** — shared home hunting: mapped listings with 💍/🪴 reactions
- **Table** — the dinner list that survives the group chat

Built from the Claude Design handoff in `../project/`, on the hardened trip-planning core of
[`mikerivera33/rhyme-plus`](https://github.com/mikerivera33/rhyme-plus) (`v2-universal-import`).

## Stack

React 18 + TypeScript + Vite, Leaflet for maps, Capacitor for the iOS/Android wrap.
No component framework — the design is expressed in CSS custom properties and the small
set of composites in `src/styles/globals.css`.

## Getting started

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + production build into dist/
npm run typecheck
```

On a phone-sized viewport the app fills the screen and honours the real safe-area insets.
At ≥900px wide it renders inside an iOS bezel, which is how the design was presented.

Two query params help when demoing:

| Param | Effect |
| --- | --- |
| `?start=app` | Skip onboarding |
| `?start=onboarding` | Force onboarding, ignoring saved state |

## Native builds

The `ios/` and `android/` Capacitor 8 projects are committed (iOS 15+ with
UIScene adoption, Android SDK 36 / minSdk 24, AGP 8.13, Gradle 8.14.3), with app
icons and splash screens (the Cohive hexagon on navy) already generated into both
via `npx @capacitor/assets generate --ios --android` from `assets/`.

```bash
npm run sync          # rebuild web assets + copy into both native shells

# Android — needs the Android SDK (set ANDROID_HOME):
cd android && ./gradlew assembleDebug     # or open in Android Studio

# iOS — needs a Mac with Xcode + CocoaPods:
cd ios/App && pod install && open App.xcworkspace
```

`capacitor.config.ts` sets the app id (`com.aurevonlabs.cohive`), the dark navy launch
background and an overlaying status bar so the app paints edge to edge. The synced
`public/` folders inside the native shells are build outputs and stay untracked —
run `npm run sync` after cloning.

## Layout

| Path | What it is |
| --- | --- |
| `src/engine/engine.ts` | The itinerary engine — day clustering, nearest-neighbour routing, real clock times, opening-hours and meal slotting, tier-aware scoring, the never-fail import scanner, `.ics` and text exports. Framework-free and dependency-free. |
| `src/engine/ledger.ts` | Trip money — the shared pot with per-member envelopes, cent-exact equal splits, Splitwise-style balances and greedy settle-up. Bundled into the API server so the same rules run on both sides. |
| `src/engine/people/` | The People layer (Orbit-style): a pure index of everyone you plan with, built on the device from hive data (members, votes, reactions, pot, money) plus a device-only record (imported contacts, private notes). Plain-words "ask who you know", the ranked "For you" nudges, contact import (vCard / CSV / lines) and the share-card projection. No React, no `window`, no API — `now` is passed in. |
| `src/engine/seed.ts` | Demo fixtures — Tokyo trip + gazetteer, NYC listings, NYC restaurants. Swap this module for API calls; nothing else reads the constants directly. |
| `src/store/AppStore.tsx` | All app state and the actions that mutate it, behind `useApp()`. |
| `src/screens/` | One file per tab; the Trip tab's five sub-views live in `screens/trip/`. |
| `src/components/` | Shared chrome — device frame, map, header, tab bar, bottom `Sheet`, pricing sheet, toast; `components/people/` holds For you, the People view, the Person sheet and the import sheet. |
| `src/lib/` | Reveal-on-scroll, confetti, safe clipboard, safe localStorage, style helpers. |
| `scripts/verify-engine.ts` | Engine property checks (see below). |
| `scripts/verify-people.ts` | People layer property checks (see below). |
| `scripts/smoke.mjs` | End-to-end browser walkthrough (see below). |

## Tests

### Engine — `npm run verify:engine`

46 property checks: every must-do gets placed at all three paces, no spot is scheduled
twice, visits stay inside the trip's daily window, nothing is scheduled before it opens,
times run strictly forward, day costs sum correctly, the scanner always resolves at least
one candidate (including emoji-only and empty-ish input), and the `.ics`/text exports
match the plan. The ledger checks cover cent-exact splits, envelopes summing to the pot,
withdrawals capped at what you put in, pot bills refused on any shortfall, and settle-up
clearing every balance in ≤ n−1 transfers.

### People — `npm run verify:people`

45 checks: the index is deterministic and idempotent, never includes you, and keeps two
same-named people in one hive apart while merging the same name across hives (a "separate"
choice always wins); every person's money facts add up to your own ledger balance across 200
random books; 37 plain-language phrasings parse to the right question and the parser is
total over 2,000 fuzz inputs; "For you" ranks money first, has stable ids, and dismissals
stick; vCard/CSV/line imports keep only name, emails, phones, company and city, are
idempotent and capped (256 KB paste, 500 contacts); damaged stored state is salvaged; share
cards never contain notes or contact details; and `engine/people/` imports no React, DOM,
storage or API client.

### End to end — `npm run smoke`

94 checks driving a real browser through every flow: onboarding → auth → create hive →
invite → home → trip map → scan and add → tier voting → date poll, vote-by and per-person cap → share-sheet intake → itinerary generation → budget →
crew → Nest → Table → pricing → all 21 connections → theme toggle → persistence across a
reload → replay tour → desktop bezel — plus deep flows: scanner results and list filters
surviving navigation, un-voting a tier, regenerating with a different day count, a real
`.ics` download, clipboard copy verified by reading the clipboard back, expense
validation, Platinum, downgrade re-locking, and referral-code permanence across
downgrade/re-purchase, and the People layer — For you cards and "Not now", asking "who owes
me", the Person sheet (sourced facts; a private note never reaches the share card), pasting a
contact and finding them by company, tappable names in Hive activity, and deleting the
on-phone People data from You. Fails on any console error.

Playwright is not a project dependency, so point at an install:

```bash
npm run build
npx vite preview --port 4173 &
PLAYWRIGHT=$(npm root -g)/playwright npm run smoke -- http://127.0.0.1:4173
```

`CHROMIUM=/path/to/chrome` overrides the browser binary. Map tiles come from a CDN — where
that is unreachable the tile images don't paint, so the map assertions check Leaflet
initialisation and the locally-rendered marker pins rather than loaded tiles.

### Payments — `npm run e2e:payments`

21 checks on an iPhone-sized touch viewport covering every money surface: the group pot
(contribute, refused overdraw, own-money withdrawal, refused short pot bill, covered pot
bill, settle-up), subscription tiers and the referral code, the booking gate, and the
persistence policy. Each screen is also held to iOS rules — `viewport-fit=cover`, no
horizontal scroll, ≥44pt tap targets on every control, ≥16px inputs so Safari never zooms.

### Stress + fuzz — `npm run stress:engine` and `npm run stress`

`stress:engine` fuzzes the engine with a seeded RNG: 300 randomized trips
(0–120 spots, world-spanning coords, inverted/zero windows, weird hours) and
2,000 adversarial scanner inputs (empty, whitespace, URLs, 10KB emoji floods),
asserting the invariants that must hold for any input, plus determinism and a
wall-clock budget (a 300-spot / 10-day packed plan schedules in ~16ms).

### Accessibility — `npm run a11y`

Runs axe-core over every screen and the pricing sheet, in dark and light mode,
failing on any serious/critical violation. Currently clean. The light-mode
`--soft`/`--honey` text colors were darkened slightly from the prototype to
clear WCAG AA contrast (4.5:1); the amber gradient CTAs are unchanged. The
pricing sheet traps focus while open, restores it on close, and closes on
Escape.

`stress` (same env vars as `smoke`) is the browser endurance run: 50 full tab
cycles with live map create/destroy while watching JS heap, DOM node and event
listener counts over CDP; an 8-scan import flood to 32 spots; vote/theme/sheet
spam; double-tap Generate; Days=999 clamping; oversized inputs and layout
overflow checks. Heap stayed 3.6→4.3MB across the full run with flat node and
listener counts, and exactly one live Leaflet map after churn.

## Backend

The API (`server/`) runs on one of two stores behind the same interface:

| Store | When | Notes |
| --- | --- | --- |
| Memory + JSON file | default in dev (`COHIVE_DATA_FILE`) | single node; used by `verify:api` |
| **Postgres** | `DATABASE_URL` is set | migrations in `server/migrations/`, applied on boot; money ops lock the trip row inside one transaction; used by `verify:pg` |

```bash
# local Postgres for the store checks
DATABASE_URL=postgres://cohive:cohive@127.0.0.1:5432/cohive_test npm run verify:pg   # 23 checks
DATABASE_URL=... npm start                                                             # API + static app on :8080
```

Environment (see `.env.example`): `DATABASE_URL`, `COHIVE_PUBLIC_URL` (where email and invite links
point), `RESEND_API_KEY` + `COHIVE_MAIL_FROM` (magic-link mail; without them the API returns a
`devLink` outside production), `GOOGLE_CLIENT_ID/SECRET`, `APPLE_CLIENT_ID/SECRET`, `COHIVE_CORS_ORIGIN`.

### Identity

A session is minted only from a proof, and the rules are the same in both stores:

- **Proofs** — a password (`register` / `login`), a consumed magic link (email ownership), or a
  provider identity that arrives verified: Google userinfo `email_verified`, Apple `id_token`
  signature-checked against Apple's JWKS with iss / aud / exp and `email_verified`. An unverified
  profile never mints a session (`unverified_identity`); the OAuth callback fails closed on a
  missing or mismatched `state`, a missing `code` or a failed exchange (`auth_error=…`).
- **Login CSRF** — `GET /api/auth/oauth/:provider` sets a random `state` in a 10-minute HttpOnly
  cookie and the callback must echo it (`SameSite=None; Secure` over https, because Apple's
  `form_post` callback is a cross-site POST).
- **No tokens in URLs** — OAuth and `GET /api/auth/magic/verify` land on `/?authed=1&mode=…` with
  the session in the `cohive_session` cookie plus a 2-minute `cohive_handoff` cookie scoped to
  `POST /api/auth/oauth/complete`, which trades it for the Bearer token native clients keep. The
  app scrubs and ignores any `?token=`.
- **Identity** — the provider's stable `sub` keys an OAuth account (`users.provider_sub`, migration
  006): Apple omits the email on repeat sign-ins, and a Google address change does not fork the
  account. Apple's first-login `user` form field supplies the display name.
- **A verified proof claims an unproven email** — `register` never verifies the address, so an
  account that was only registered or demo-created is provisional. The first magic link or
  verified provider sign-in for that email keeps the account, revokes every existing session and
  retires the provisional password (`claimUnverified`), so a squatter cannot ride along.
- **Demo sessions** (`POST /api/auth/demo`, the fallback when no provider keys exist) are unproven:
  they may only re-enter other demo accounts (`use_registered_login` otherwise), only they join the
  shared seed hive, and they are refused in production unless `COHIVE_ALLOW_DEMO=1`
  (`demo_disabled`). Verified and magic-link sign-ups start with their own hive and trip.
- **Apple client secret** — a static `APPLE_CLIENT_SECRET`, or minted from `APPLE_TEAM_ID` +
  `APPLE_KEY_ID` + `APPLE_PRIVATE_KEY` as an ES256 JWT renewed daily (Apple caps it at 6 months).
- **Sessions** — Bearer token for native, plus an `HttpOnly; SameSite=Lax` cookie for the web app.
- **Account deletion** — `DELETE /api/auth/me` revokes sessions and anonymises the profile; trip
  ledgers keep a "Deleted member" placeholder so balances still add up.

### Entitlements (payments groundwork)

The server is the authority on what a user has paid for. `GET /api/auth/me` returns
`{ user, entitlement: { tier, expiresAt, source }, features: { connections, booking },
caps: { hives, tripsPerHive }, referralCode }`. Caps are enforced by the API: Free = 3 hives /
3 trips per hive, any paid tier = 20 / 20. Billing providers feed
`POST /api/billing/webhook` with a normalised event `{ userId, tier, expiresAt?, source,
eventId }` signed with HMAC-SHA256 of the raw body (`X-Cohive-Signature`,
`COHIVE_BILLING_SECRET`); events are idempotent by `eventId` and an expired entitlement reads
as Free. The first paid event issues the user's permanent referral code (`MIKE-K7Q210`);
sign-ups carry `ref` for attribution. Outside production, `POST /api/billing/demo-purchase`
mirrors the demo pricing sheet server-side so the client's plan comes from the API when live.

### Money — voids and settle-up hand-offs

Expenses are never deleted: `POST /api/trips/:id/expenses/:eid/void` stamps `voidedAt` /
`voidedBy` (any member; 409 on a second void) and the ledger skips the row, so a pot-paid bill
that is voided refunds each envelope it charged. Cohive never moves money between people —
settle-up hands off to the payee's own app instead. `POST /api/auth/me/profile { payHandle }`
stores `venmo:@name`, `cashapp:$tag` or `paypal:name` (`''` clears); members expose it, and the
Budget view turns each "A pays B" line into a one-tap Venmo / Cash App / PayPal link
(`src/lib/payLinks.ts`) pre-filled with the amount and trip name.

### Legal pages

`legal/TERMS_OF_SERVICE.md` and `legal/PRIVACY_POLICY.md` are the source of truth; `npm run build:legal`
renders them to `public/legal/terms.html` and `public/legal/privacy.html` (linked from the pricing sheet
and the You tab; both stores and the Google consent screen need those URLs). Edit the markdown, rerun
the script, commit both. Have counsel review before launch.

### Live updates

Every hive carries a change counter (`hives.version` on Postgres, migration 005). The API bumps it
on any successful write inside the hive and stamps every hive/trip response with
`sync: { hiveId, version }`; `GET /api/hives/:id/version` is the cheap poll. A live client
remembers the newest version its own requests returned and, while the tab is visible, asks every
8 s — only a version it has not seen (someone else's change) triggers a silent re-sync of the trip,
members, books, Nest and Table, keeping the generated itinerary and invite links intact. Polling
rather than SSE so the same code works behind Netlify functions and the Node server alike.

### Hives

The hive is the membership unit. `GET /api/hives` lists yours with their trips; `POST /api/hives`
creates one (Free: 3 owned); `GET /api/hives/:id` bundles members, trips, Nest listings and
Table entries; `POST /api/hives/:id/trips` adds a trip (Free: 3 per hive). Nest: `POST
/api/hives/:id/nest`, `POST /api/hives/:id/nest/:id/react {emoji}` (keyed by member id). Table:
`POST /api/hives/:id/table`, `POST /api/hives/:id/table/:id {tried, tier}`. The app shows the
hive's trips on Home with create-and-switch; offline, trips are kept in memory per session.

### Invites

Adding a member creates a placeholder plus a single-use invite (`POST /api/trips/:id/members` →
`{ member, invite, url }`); `POST /api/trips/:id/invites` mints open links with `maxUses`.
`GET /api/invites/:code` previews without sign-in; `POST /api/invites/:code/accept` binds the
signed-in user to the placeholder — the placeholder's id stays the ledger key, so any pot
contributions logged against "Maya" before she joined are still hers. The app captures
`?invite=CODE` from a link, keeps it through onboarding, and redeems it once a session exists.

### Group decisions — dates, per-person budget, vote-by

One action per request: `POST /api/trips/:id/decide` with `{type: 'propose_dates', start, end}`,
`{type: 'withdraw_dates', id}` (proposer only), `{type: 'toggle_date', id}`,
`{type: 'set_budget', amount | null}` or `{type: 'set_vote_by', date | null}`; the reply is the
trip's whole `decide` state, also returned on `GET /api/trips/:id` as `trip.decide`. The rules
live in `src/engine/decide.ts` and run unchanged on the server (bundled) and offline. Postgres
keeps it in `trips.decide` (migration 008) and applies each action under the trip row lock.
Availability is keyed by member id, like votes and the ledger; only current members count when
ranking. In the app: the **When?** card on Spots, a per-person cap on Budget with
"Over $X/person" flags on spots, and For you reminders that move to the top within two days of
the vote-by date.

### Share-sheet intake

The PWA manifest's `share_target` opens `/?share_title=…&share_text=…&share_url=…`. The app
joins the three, drops repeats, sanitises them like a paste and fills the link scanner; nothing
is fetched or added until the user taps **Scan**, and the params are stripped from the URL.
Works for installed PWAs on Android. iOS needs a native Share Extension target in Xcode that
hands the shared URL to the app (not built yet).

### Launch scope

`VITE_LAUNCH_SCOPE=trips npm run build` builds group trip planning only: no Nest or Table tabs,
home cards, onboarding choices, map pins, activity rows or People facts. Anything else (or
unset) builds the full app. Data and API are unchanged, so switching back needs no migration.
`src/lib/launchScope.ts` is the only place that reads the variable;
`npm run scope:trips` checks a trips-only build (CI runs it on every push).

## Product rules

- **Money — pot + envelopes.** Each member's contribution sits in their own envelope; a
  member can only take out what they put in, never anyone else's money. The pot pays a bill
  only when every participant's envelope covers their share (otherwise it names who is short).
  Person-paid expenses split equally (cents distributed largest-remainder) into per-member
  balances, and "Settle up" suggests the minimal transfers; marking one paid records a
  settlement that nets both sides. When the API is live these rules are enforced server-side
  (`/api/trips/:id/fund`, `/fund/contributions`, `/fund/withdrawals`, `/expenses`) and the
  acting member is always the session user.

- **Free tier**: 3 hives, 3 trips; everything usable, booking and account linking gated
- **Cohive+ $4.99/mo**: unlimited hives and trips, travel + social account linking
- **Cohive+ Annual $33/yr** (featured): adds in-app booking — OpenTable & Resy
- **Platinum $129 once**: everything in Annual, for life
- Any paid plan generates a permanent, non-expirable referral code — 10% commission per
  signup, paid only when that signup buys a paid plan

## Hardening

- **Crash safety**: a top-level error boundary (styled with raw values so it
  renders even if theming breaks) catches any render error — reload, never a
  white screen.
- **CSP**: `index.html` ships a Content-Security-Policy locked to self and
  Carto tiles (fonts are self-hosted under `/fonts`); `object-src 'none'`,
  no-referrer, external links all `rel="noreferrer"`. Applies inside the
  Capacitor webviews too.
- **API**: `server.mjs` (and the Netlify `/api/*` function) enforce auth +
  membership ACL for trips, votes and members; import scanning is sanitized
  on ingest and rate-limited per account/IP. Offline/demo still works against
  seed fixtures when the API is unreachable. Node hosts persist to
  `data/cohive-store.json` (override with `COHIVE_DATA_FILE`); Netlify
  Functions stay memory-only unless a durable backend is wired.
- **Storage**: everything read back from localStorage is validated (type,
  whitelist, length caps) before use — corrupted or hand-edited values fall
  back to defaults instead of propagating.
- **Performance**: Leaflet is code-split and lazy-loaded (main bundle
  225KB / 70KB gzip; the 150KB map chunk loads when the first map renders,
  with a height-matched placeholder to avoid layout shift).
- **Native**: `android:allowBackup="false"`; iOS ATS fully on (no exceptions);
  app id and manifests validated.
- **CI**: `.github/workflows/ci.yml` runs audit (fails on any vulnerability),
  typecheck+build, the engine and People suites, the 94-check walkthrough, the browser
  stress run, the axe audit, and a `cap sync` sanity check on every push/PR.

## What's persisted

Theme, onboarding completion, plan tier, referral code, linked accounts, a pending invite
code, a pending referral code (`?ref=` from a paid member's invite link), and the API session
token survive a reload via `localStorage` (validated reads). The device-only People record
(`cohive:people` — imported contacts, private notes, merge/separate choices, dismissed
suggestions) is sanitized and capped, never sent to the server, and cleared from You → People
& privacy; the People index itself is derived on every render and never stored. Hive
content for the demo stays in-memory on the client; when `/api` is live, trips / votes /
members / money are server-authoritative — Postgres with `DATABASE_URL`, else a JSON file.

## Next engineering steps

1. Apple/Google OAuth keys on the hosts, native PKCE flows, push notifications
2. Live geocoding via Nominatim (cached and throttled, as in rhyme-plus `lib/geocode.js`)
3. Real OAuth for the 21 account connections; the UI is wired, the handshake is not
4. OpenTable/Resy deep-link booking behind the Annual entitlement
5. Payments — the pricing sheet currently just sets local state; nothing charges anything

---
© 2026 AurevonLabs · a division of Aurevon Ventures LLC. Demo data only.
