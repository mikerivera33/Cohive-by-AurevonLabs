## Herald Final Position — Orbit people layer

**Revised recommendation:** Keep the whole people layer free: the directory, the Person sheet, For you, invites and intros, and contact import from paste, CSV, vCard or the phone. Only people pulled from a linked social account stay behind the existing Cohive+ gate. Activation means 2 or more real members of a hive each do one shared action within 7 days.

**Concessions made:** I dropped my proposal for a sixth tab; People goes inside Hive as a Plans · People switch. Contacts permission is asked only after the user taps "Find your people". When the 3-hive cap is hit, offer "Add X to an existing hive" before the PricingSheet. Push nudges are deferred. Activity sharing across hives is deferred.

**Non-negotiables:**
- Fix the two leaks below.
- No new prices or tiers.
- For you shows at most 3 items, can be dismissed, and is hidden when empty.
- Invite links never pitch the referral code.

**Implementation notes:**
1. **Onboarding invitees (`Onboarding.tsx:138`, `690`).**
   - Start `invitees` empty, removing the demo seeds Maya and Ben.
   - Change the store signature to `finishOnboarding(hiveName?: string, invitees: string[] = [])`.
   - In `AppStore.tsx:1326`, call `invitees.forEach(addMember)` before `setOnboarded(true)`. That creates `invite-*` placeholders offline, or server members when `apiLive`, so ledger ids survive.
   - Call it at `:690` as `finishOnboarding(hiveName, invitees.map(i => i.name))`.
2. **Sending `?ref=` (`AppStore.tsx`).**
   - In `inviteLinkFor`, when `planTier !== 'Free' && refCode`, return `url + (url.includes('?') ? '&' : '?') + 'ref=' + encodeURIComponent(refCode)`.
   - Add a `pendingRef` state next to `pendingInvite` (`:300`). Read it from `URLSearchParams.get('ref')`, validate it against `/^[A-Z]{2,4}-[A-Z0-9]{4}10$/`, and keep it with `save('pendingRef')`.
   - At `:533`, call `apiMagicRequest(email, name, pendingRef || undefined)`. The server already stores `ref` and resolves it in `referrerFor`. OAuth start needs the same parameter.
   - Clear `pendingRef` after sign-in.
   - Add a `verify:api` check that a signup through a ref link gets `referredBy` set.
3. Instrument a local event funnel: onboarded, invitee added, link shared, second member acted, second plan. Send it to the server only when `apiLive`.
