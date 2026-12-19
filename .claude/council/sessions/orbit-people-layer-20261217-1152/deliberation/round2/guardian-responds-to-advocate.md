## Guardian Response to Advocate (and Architect on sharing primitives)

**Their position:**
- **Advocate** proposes a Person sheet you reach by tapping any name.
- Sharing and privacy switches go in the You tab: payout handle on by default, cross-hive activity off by default, "imported contacts stay on this device" locked on, and "Delete imported contacts".
- Invite and intro are one tap and open the share sheet.
- **Architect** adds a persisted `visibility: { howMet: 'private'|'hive' }`.
- **Architect** also adds one server change: `getTrip` returns per-spot `voters` (member ids) to hive members.

**My response:** **Modify.** I accept both items, each with conditions.

**Reasoning:**
My rule for this round is that **a privacy control must be enforced at the point where the data leaves the device, or it must not exist.**

**1. A switch that does nothing is worse than no switch.** It misrepresents how the data is actually handled. Under FTC §5 and GDPR Art. 5(1)(a), that is a deceptive-design risk, not a UX nicety.

Each of Advocate's switches, checked against that rule:

| Switch | Does it control a real flow? | Verdict |
|---|---|---|
| "Show my payout handle to hive members" | Yes. Today the handle is sent to every hive member (`shapeMember` returns `payHandle` unconditionally). | Allowed, **default on**, because that is why the user entered it and Privacy Policy §1/§4 already says so. Only if the server honours it: a `user.showPayHandle` flag checked in `shapeMember` in **both** stores. Until then, ship no switch. Show static text plus "Remove payout handle". |
| "Show my activity across hives" | No. Activity is client-only and no feature sends it anywhere. | **Defer** until a real flow exists. |
| "Imported contacts stay on this device", locked on | Not a choice at all. A disabled switch confuses screen readers. | Replace with static text: "People you add are stored only on this device". |
| Architect's `howMet: 'hive'` | No. Phase 1 has no way to send it. | **Reject `'hive'` in v1.** Type `visibility` as the literal `'private'` and keep the field reserved. Sharing a note about Ben with Ben's hive is the third-party disclosure that needs the Phase-2 DPIA. |

**What else is required:**
- Replace "Delete imported contacts" with **"Delete all people data on this device"**. It covers contacts, notes, how you met, overrides and dismissed nudges, and sits behind a confirm.
- **Intro and invite are acceptable as designed.** The user starts them and the native share sheet sends them, so nothing reaches the imported person unless the user sends it.
  - The pre-filled intro text may hold only first names and the shared hive or trip name.
  - It must never pull in notes, how-you-met, email or phone.
  - `?person=` deep links carry only a member id, never names.
- **Person sheet "What's new" is fine.** It must be built only from data the viewer already receives from hives they belong to, so combining it on the device discloses nothing new.

**2. `voters` is acceptable, but it is a change in disclosure, not just a refactor.**
Today co-members see only totals (`spot.tier`, `spot.votes`). Showing who voted what makes past votes attributable that were cast as totals. Privacy Policy §4 already says hive members see "votes", so no policy amendment is required. Fairness still calls for these conditions:

- **Scope:** sent only through the existing `requireMember`-gated `getTrip`.
- **Ids:** `memberId`s via `memberIdFor`, never userId or email.
- **Tests:** Architect's checks for non-member 403 and memory/PG parity are **mandatory gates**.
- **Deleted accounts:** their votes are **left out** of `voters`. Keep them in the totals so the counts still add up, but attach no identity, not even "Deleted member". Unlike ledger keys, votes have no balance to settle.
- **Transparency:** a one-line note on the vote control, "Your hive can see how you voted". It must pass 4.5:1 contrast and appear the first time the feature is live, because it changes what voting meant before.
- **Offline:** `setTier` updates `voters` only for `meId`. Seed voters are fixture data.
- **Logging:** never log `voters`.

With those conditions met I support both items. Without the server-side check on the payout handle and without dropping `'hive'`, I would hold the visibility toggles.
