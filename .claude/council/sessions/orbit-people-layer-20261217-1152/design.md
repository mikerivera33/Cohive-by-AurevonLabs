# Design Document: Orbit-style People layer for Cohive

Council (auto mode): Advocate, Architect, Artisan, Herald, Guardian. Steward synthesis, 2026-12-17.

## Overview
Orbit's pitch is "everyone you know, in one place". It researches each person with sourced facts,
answers plain-language questions about your network, and shows a "For you" feed of what changed and
who to reach out to, all private by default. Cohive already has every person a user plans with (hive
members, ledger, votes, Nest reactions, activity), but no name in the app can be tapped. This change
adds a **People layer** derived from that state. Every name opens a Person sheet, Hive gains a
**Plans · People** switch with an Ask bar, and a **For you** stack turns state into one-tap actions:
settle up, vote, send an invite link, plan something. It is all Free, works offline, and stays on the
device.

## Architecture
- `src/engine/people/` is a pure module, like `ledger.ts`: no React, no window, no lib/api, and `now`
  is passed in. Files: `types`, `normalize`, `index` (anchors `m:`/`c:`, union-find merge, facts with
  `source` + `origin`), `query` (total rule parser with no LLM), `nudges` (stable ids, deterministic
  rank), `contacts` (CSV/vCard/lines, dedupe, caps), `state` (sanitize the persisted record, share
  projection).
- The index is recomputed with `useMemo` in AppStore and never persisted. Only user-written data
  persists, in one record `cohive:people` (notes, how-met, contacts, overrides, dismissed), validated
  on load so valid entries survive a damaged record.
- Money facts come only from `summarizeLedger`, so People always agrees with Budget.
- Server: an additive `voters` field on spots (memberIds, members only), with parity across both
  stores. **Deferred to phase 2:** cross-hive live fan-out and `addedBy`.

## User Experience
- **Hive tab.** A For you stack (≤3, "Not now" on each card, hidden when empty) sits under the
  greeting. A Plans · People segmented switch opens the People view: an Ask bar, five chips (Who owes
  me · Who I owe · Hasn't voted · Not joined yet · Quiet lately), an aria-live result count, and a
  person list.
- **Person sheet** (dialog, focus trap, Escape, focus return): facts labelled "From your hive" or
  "Only on this phone". Money is stated in words, with Settle up through the existing pay links. Also
  Plan something, Send invite link (or copy invite text offline), private note + how we met, a share
  card preview (name on; notes and contact details never included), and remove contact.
- **Import sheet:** paste CSV, vCard or lines, or "Find your people" through the Contact Picker where
  the browser supports it (permission is asked only on that tap). "Nobody is notified. Stays on this
  phone. People don't move to a new phone."
- **You tab:** a People & privacy section with counts, import, and delete all people data on this
  device (with confirm). Sign-out and delete account ask before clearing, showing a count.

## Risk Assessment (Guardian)
Device-only storage keeps imported third parties outside controller duties (GDPR household
exemption). Caps: 256 KB paste; 500 contacts; name and org/city 80; email 254 (≤3); phone 32 (≤3);
note 1000; how-met 280; 200 overrides; 200 dismissed. Parsing splits lines and unfolds vCard first,
then sanitizes each field; PHOTO, BDAY, ADR, NOTE and X-* are dropped. Values render as text only.
The Privacy Policy update (§1/§4/§5/§7, effective Dec 17 2026) ships in the same PR.

## Visual & Motion (Artisan)
New composites: `.hexAv` (navy initial on member fill, 7:1+), `.hexAvRing`, `.nudgeCard`
(+`.is-leaving`), `.srcChip`, `.askBar`, and `.cvSheet` with a shared `<Sheet>`. Tokens only; staggers
are 40ms capped at 8; motion is transform/opacity only. Reduced-motion fix: zero the
animation/transition delays.

## Growth (Herald)
Activation = a hive where ≥2 real members each take a shared action within 7 days. Leaks fixed in this
PR: onboarding invitees become real placeholder members, and invite links from paid users carry
`ref=`, which is passed to sign-in. Deferred: push nudges and the funnel telemetry.

## Quality Strategy
`npm run verify:people` covers index determinism, ledger agreement, parser corpus + fuzz totality,
nudge stability, contact idempotence and caps, state salvage, notes never shared, and a static import
check. Existing gates stay green: build, verify:engine, verify:api, smoke, a11y.

## Tension Resolutions
| Tension | Agents | Resolution | Reasoning |
|---|---|---|---|
| Is contact import gated? | Advocate ↔ Herald | Free. Only linked-social imports stay behind Cohive+ | Phone contacts aren't one of the 21 connections; gating them chokes the invite funnel |
| Orbit-style sharing controls | Advocate ↔ Guardian | No synced sharing. Preview-and-send person card, name on, notes/contact fields never | Syncing third-party data makes us controller; a toggle without enforcement is a lie |
| How-met visibility | Architect ↔ Guardian | `'private'` only | Nothing enforces hive visibility yet |
| Orbit ring visual | Artisan | Deferred to V2; hex-avatar list now | Ship legible list first |

## Decision Log
| Decision | Options | Chosen | Reasoning |
|---|---|---|---|
| Placement | 6th tab / inside Hive | Inside Hive + Person sheet everywhere | Keeps 5 × 52pt tabs; people serve plans |
| Search | LLM / rule parser | Deterministic rule parser | Offline, testable, private |
| Storage | Sync / device | Device-only `cohive:people` | Privacy, GDPR household exemption |
| Index | Persist / derive | Derive every render (memo) | No drift from ledger; no hive data in localStorage |
| Pricing | Gate / Free | Free (existing gates only) | Activation; no new prices |
