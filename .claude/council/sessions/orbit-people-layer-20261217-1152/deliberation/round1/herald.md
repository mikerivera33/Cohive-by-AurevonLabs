## Herald Position — Orbit people layer for Cohive

**Core recommendation:** Make the people layer free on every tier. It is how Cohive gets new users and how it gets them to their first real use, so it should not be sold. Build three loops in this order: (1) "Plan something with X" from a person, (2) a "For you" list where every item is one tap to act, (3) contact import that stays on the phone. Double-opt-in intros and referral codes on invites come second. Charge only through the gates that already exist: hive/trip caps, the Cohive+ account connections and Annual booking. No new prices or tiers.

**Key argument:**
Cohive's value only appears once a second real person acts in a hive. One person alone is a bookmark app. So the people layer is not a side feature. It is the shortest path to activation. Orbit grows invite-only because each person you add brings an existing relationship. For Cohive, each person is the next trip, house or dinner. The code shows two leaks that matter more than any new feature:
1. **Onboarding loses the invitees.** `Onboarding.tsx` step `invite` ("Bring your people.") collects names. Then `finishOnboarding(hiveName)` in `AppStore.tsx:1326` only shows a toast, so both the invitees and the hive name are dropped. Users do the activation work and it vanishes. Fix: turn the invitees into `invite-*` placeholder members, using the existing `addMember` path. That works offline, and ledger ids survive when they join.
2. **Referral attribution is never sent.** The server accepts `ref` (`store.mjs:309/334/402`, `referrerFor`), and `apiMagicRequest(email, name, ref)` has the parameter. But the only caller, `AppStore.tsx:533`, never passes it, and nothing reads `?ref=` from the URL. So every paid user's "permanent 10% referral code" currently earns about $0. Fix: when a paid user creates an invite link, add `&ref=<code>` to it. Keep `?ref` in validated storage, the same way `pendingInvite` is kept, and pass it to sign-in.

Gating the people layer would charge for the very friction that stops activation. The upgrade moment should come naturally: "Plan something with Maya" hits the 3-hive cap when someone wants a fourth group. That is a user wanting more, not a user stuck mid-task.

**Risks if ignored:**
- Activation: invitees typed in onboarding are lost, hives stay single-player, and D7 retention collapses to whatever one person gets from saved links alone.
- Monetization: no referral attribution means the paid-plan promise ("permanent 10% code") is hollow, which is a trust risk once someone checks their earnings.
- Growth: without a "For you" list, there is no reason to open the app between trips. Money owed and open votes are the natural reasons to come back, and right now they sit unseen in sub-tabs.

**Dependencies on other domains:**
- Architect: what a "person" is. I propose a view over members across hives, matched by contact, with no new server entity. Also how an intro works as a pending local state offline.
- Guardian: contact import is read on the device, never uploaded and never notifies anyone. Delete-anything and revoke rules.
- Skeptic: limit nudges (at most 3, dismissible, no guilt copy about money); make sure intros can't become spam.
- Advocate: one-tap targets of at least 44pt, axe-clean "For you" cards in both themes.
- Strategist: MVP cut and event instrumentation (no analytics exists today).

---

### Appendix A — Activation metric and core loop

**Aha moment:** a hive with **at least 2 real members who have each done one shared action** (vote, expense, pot contribution, saved spot) **within 7 days of creation**.
**Leading indicator:** at least 1 invite link copied or shared in the first session (target: under 3 minutes after sign-in).

**Core loop (people → plan → action → people):**
```
Person (from hive members / contacts)
  → "Plan something with X" (trip · home · dinner, or add to an existing hive)
  → Invite link (+ &ref= if the inviter is paid)
  → X joins and keeps their placeholder id (ledger intact)
  → Shared action: vote / log / settle
  → "For you" surfaces the next action for both sides
  → Trip ends → "Plan something with the Lisbon crew" → loop
```
K-factor drivers: invites per hive × join rate. Each joiner who later goes paid gets their own code, which compounds the loop.

### Appendix B — Funnel (estimates are hypotheses; instrument first)

| Step | Event | Target | Intervention |
|---|---|---|---|
| 1 | Onboarding complete | 80% | Already skippable; keep it that way |
| 2 | At least 1 invitee added | 60% | Contact picker plus "nobody is notified" line |
| 3 | Invitees persisted as placeholders | 100% of step 2 | **Fix the dropped-invitees bug** |
| 4 | Invite link shared | 45% | Per-person "Send link" in For you |
| 5 | Second member acts within 7 days | 30% | Vote/settle nudges to the joiner |
| 6 | Second plan with the same people | 20% at D30 | "Plan something with X" |

Instrumentation: a local counter of these events (no PII), sent to `/api` only when `apiLive`. Use a pre/post comparison with a 10% holdout flag rather than full A/B tests, because traffic is too low for 2-week significance.

### Appendix C — "For you" items (derived from local state, offline)

| Trigger | Source | Action |
|---|---|---|
| You owe / are owed | `ledger` settle plan | Settle up (pay link) |
| Spots without your vote | spots `tier === null` | Vote |
| Placeholder hasn't joined after 2 days | `invite-*` members | Send link |
| Bill not fully covered by the pot | ledger cover rule | Add to pot |
| No shared plan with a person in 60+ days | activity + members | Plan something |

Show at most 3 items, sorted by money first. Each item has a dismiss control. In-app only at first; push comes later via Capacitor, opt-in.

### Appendix D — Gating (existing tiers only)

| Surface | Tier |
|---|---|
| People list, profile, For you, intros, device contact import | Free |
| "Plan something" creating a 4th hive or trip | Existing Free cap, then PricingSheet |
| Import from linked travel/social accounts | Existing Cohive+ connections gate |
| "Book it" from a For you dinner item | Existing Annual booking gate |
| Referral code on invites | Automatic for any paid tier (no invitee discount) |

### Appendix E — Copy (short, plain)

- Profile CTA: **Plan something with Maya** → sheet: *Trip · Home · Dinner · Add to a hive*
- Cap hit: *Free holds 3 hives. Add Maya to one, or go unlimited with Cohive+.*
- Intro (sender): **Introduce Maya to Lisbon crew** · *She joins only if she says yes.*
- Intro (recipient): *Sam wants you in Lisbon crew.* **Join** / **Not now**
- For you: *You owe Alex $42* **Settle up** · *3 spots need your vote* **Vote** · *Jo hasn't joined yet* **Send link** · *No plans with Priya since June* **Plan something**
- Contact import: **Find your people** · *Pick from contacts. Nobody is notified. Stays on this phone.*
- Onboarding invite step (kept): *Bring your people.* Add one line under the field: *They're saved to your hive. Send links any time.*
- You tab referral: *Your invite links carry your code. You earn 10% when someone you invited buys a paid plan.* Keep the code out of the invite message itself. The invite is about the plan, not a sales pitch.
