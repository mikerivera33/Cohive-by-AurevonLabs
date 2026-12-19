## Advocate Position — Orbit people layer in Cohive

**Core recommendation:** Do not add a sixth tab. Make people tappable everywhere and give them one home. Every name in Cohive (activity rows, crew pills, balances, reactions) opens a **Person sheet**. **Hive** gets a two-segment switch, **Plans · People**, and a short **For you** stack goes where the static intro line sits today. The job users hire Cohive for is "plan with my people", not "manage my contacts", so the people layer should serve plans, not compete with them.

**Key argument:**
Maya opens Cohive the night before Tokyo. The Hive tab greets her with three hive cards and an activity list in which "Ben imported 3 spots" is plain text she cannot tap. To find out whether she owes Ben money she has to go Trip → Budget and work it out from the ledger. To invite her sister she has to go Trip → Crew, type a name, and then tap a pill that only becomes a link when the API is live. Orbit's insight is that the *person* is the unit of memory. In Cohive the person is already there: `members`, `activity.who`, Nest `reactions`, ledger `balances` and `transfers`. They are just scattered and inert. The fix is cheap and familiar. Tapping "Ben" anywhere opens a bottom sheet that shows what you share (hives and trips), where the money stands ("You owe Ben $38", with a primary **Settle up** button built on the existing `payLinks`), what's new (his last three activity items), and how you met ("Joined Tokyo Trip · invited by you"). Each fact carries a small source line ("from Tokyo budget", "from activity, yesterday") so trust is earned, not asserted. The tab bar stays at five 52 pt targets. Adding a sixth would shrink every tab and put "People" on the same level as Trip, which overstates its role.

**Risks if ignored:**
- **Dead-end names.** Users keep tapping names that do nothing. That is the most common "this app is broken" moment, and today every activity row and crew pill is one.
- **Money anxiety stays hidden.** Unsettled balances sit three taps deep. A "For you · Settle up with Ben" card turns the ledger, Cohive's strongest feature, into a habit.
- **Tab bloat and privacy surprise.** A sixth tab weakens navigation. Contact import that notifies people, or shows them as members before they accept, breaks the "private by default" promise Orbit's users value most.

**Dependencies on other domains:**
- **Architect:** a pure `people.ts` selector (no new store state) that derives a `Person` from members × activity × ledger × nest reactions × hives, keyed by member id. It must be the same on the memory and Postgres paths and work fully offline. Placeholder `invite-*` ids keep their identity, so the money stays theirs.
- **Craftsman:** smoke checks covering tapping a name to open the sheet, focus return, Escape, and "Ask" queries. Axe must stay clean in both themes. The existing gap to fix: CrewView's "+" button has no 44 pt `minHeight`.
- **Herald/Strategist:** gating. I propose the directory, Person sheet, For you and invites stay **Free**, because they drive the network effect. Contact import counts as one of the account connections, so it sits behind **Cohive+**, as connections already do.
- **Skeptic/Guardian:** sharing controls and import semantics (no notifications, device-only by default, delete anytime).

---

### Appendix A — Journey map (skill: journey-mapping)

**Persona:** Maya, a returning member of 2–3 hives on iPhone. Usually task-focused ("am I square with everyone?"), sometimes social ("who haven't I planned with lately?").

**Entry points:**
```
[Tap any name: activity / crew pill / budget row / reaction] ─→ [Person sheet]
[Hive ▸ People segment] ─→ [Directory + Ask field] ─→ [Person sheet]
[Hive ▸ For you card] ─→ [Inline action or Person sheet]
[You ▸ Sharing & privacy] ─→ [Controls]
[Invite link / deep link ?person=id] ─→ [Person sheet]
```

| Step | Screen/View | User Action | System Response | Emotion | Notes |
|---|---|---|---|---|---|
| 1 | Hive (Plans) | Opens app | For you shows ≤3 cards: "Settle up with Ben · $38", "2 spots need your vote", "Ana hasn't joined yet" | Oriented | Cards replace the "Three hives are buzzing" line. Hidden entirely when there is nothing to do |
| 2 | For you card | Taps **Settle up** | Pay-link hand-off (venmo/cashapp/paypal). Toast "Marked as sent to Ben", with Undo | Relieved | Reuses `settle()` and `payLinks` |
| 3 | Hive ▸ People | Switches segment | Merged list sorted by recency: avatar dot, name, "3 hives · owes you $12" | Curious | Search field pinned at top |
| 4 | Ask field | Types "who owes me" | List filters live. Header reads "2 people owe you $50" | Confident | Chips: *Who owes me · Who hasn't voted · Quiet lately · In Tokyo* |
| 5 | Person sheet | Taps Ben | Sheet rises (cvrise, 300 ms). Sections: Shared · Money · What's new · How you met | Informed | Every fact has a source line |
| 6 | Person sheet | **Invite to Date Night** | Adds a placeholder and copies the link. Offline: copies invite text | In control | Nothing is ever sent automatically |
| 7 | Person sheet | **Introduce…** → picks Ana | Composes "Ben, meet Ana — you're both in…" and opens the native share sheet | Delighted | Double opt-in only once the server exists |

**Alternate paths:**
- **First-timer (solo hive):** People shows "You" plus a single primary **Invite someone** button. For you is hidden. No sad illustration, and no explaining what the screen would show.
- **Mobile:** the Person sheet is a bottom sheet with a drag handle and a sticky primary action. On desktop (DeviceFrame) the same sheet is centered.

**Error and edge paths:**
- **Offline / static host (`!apiLive`):** everything is derived locally, and source lines read "on this device". The invite button becomes **Copy invite text** (today the button disappears, which is a dead end).
- **No match on Ask:** "No one matches 'Stripe'. Try a name, a hive or a city", followed by the chips. Never a blank list.
- **Clipboard or share fails:** toast via `say()` that shows the URL text, matching the existing CrewView fallback.
- **Deleted member:** "Deleted member". The money section stays visible so balances still add up, and there are no actions.

**Friction and mitigation:**
- *Step 4:* free text invites queries the parser can't answer. Mitigate with visible chips and placeholder text "Ask: who owes me?". The parser is deterministic: names, hive or trip names, cities, owes/owed, voted, quiet.
- *Step 6:* "Will this text Ben?" Mitigate with an explicit button label ("Copy link", "Share…") and the line "Nothing is sent until you send it".

**Delight:** settling from the For you card with a single tap; a gentle mint check when a balance reaches $0 ("You and Ben are square"); and "How you met" recalling the first shared trip.

---

### Appendix B — Component specs (skill: interaction-design)

**1. `PersonSheet`** — `role="dialog" aria-modal="true" aria-labelledby="person-name"`. Reuse PricingSheet's focus trap, Escape-to-close and focus return to the opener.

| State | Treatment |
|---|---|
| Default | panelCard, `--r-panel` 28 px, 4 px member-color accent bar, name in `grot` 20 px |
| Loading (apiLive enrichment only) | Local facts render instantly. Server rows get one shimmer line each, announced via `aria-busy` |
| Empty section | Section hidden. Never "No data" |
| Error | Inline line in `--soft`: "Couldn't refresh — showing what's on this device" |
| Money settled | Text "Square" plus a mint dot. Color is never the only signal |
| Disabled action | Placeholder member: Settle up is hidden. Shows "Hasn't joined yet · Copy link" |

Props: `personId: MemberId; onClose()`. Actions: one primary per sheet. It is **Settle up** if there is a non-zero balance, otherwise **Invite to…**. Secondary actions are ghost capsules. All controls ≥44 pt and full-width on mobile.

**2. `PersonRow`** (directory, activity, crew): it is a `<button>`, with `min-height: 48px` and the accessible name "Ben, 3 shared hives, owes you $12". Current `<span className="memberPill">` and activity `<b>` become buttons styled the same, so the visuals don't change. Focus uses the existing `:focus-visible` 2 px `--honey` outline.

**3. `AskField`** — wrap in `role="search"`. The input stays at 16 px, as globals already enforce, to prevent iOS zoom. Below it, a results summary in `aria-live="polite"` ("2 people"). Chips are `aria-pressed` toggles, ≥44 pt. Matching is debounced 120 ms and runs in memory.

**4. `ForYouCard`** — max 3, priority order: money > votes > pending invites > quiet friends (no activity in 14 days, max 1). Each card has one action plus a "Not now" dismiss. A dismissal is remembered per item for 7 days. Cards enter with the existing `Reveal`, and `prefers-reduced-motion` is honored by the existing rules.

**5. Sharing & privacy (You tab)** — switches styled like the "Light mode" switch (`role="switch"`):
- "Show my payout handle to hive members", default on, because settle-up needs it
- "Show my activity across hives", default off
- "Imported contacts stay on this device", locked on, explanatory only
- **Delete imported contacts**, a destructive ghost button with confirm


**Content constraints:**
- Source lines are ≤40 characters, 11 px, `--soft`, which passes 4.5:1 in both themes.
- Money is always stated in words ("owes you" / "you owe"), never ± alone.

**Accessibility checklist:**
- [x] Dialog role and label
- [x] Focus trap and return
- [x] Escape closes the sheet
- [x] Every name is a real button
- [x] Live region for search results
- [x] Money not conveyed by color alone
- [x] ≥44 pt targets (fix CrewView "+")
- [x] 16 px inputs
- [x] Axe clean in light and dark
- [x] Reduced motion honored

**Out of scope for launch (follow-ups):**
- Built-in messages: hand off to the native share sheet or SMS instead.
- LinkedIn and calendar enrichment.
- Daily change detection.
