## Advocate Final Position — Orbit people layer

**Revised recommendation:** Keep five tabs. Hive gets a **Plans · People** switch. A For you stack replaces the subtitle under the greeting: at most 3 cards, each dismissible, and none shown when empty. Every name opens a Person sheet. Privacy and people controls live in You. Everything is Free, except importing people from a linked social account, which stays behind the existing Cohive+ connections gate.

**Concessions made:**
- Contact import is Free.
- Notes and contact details stay on the phone; neither is synced or shared.
- There is no cross-hive activity toggle, because nothing would enforce it.
- How-met is private only.

**Non-negotiables:**
- Every name is a real button. Any control that triggers an action is at least 44pt.
- 16px inputs; money stated in words, not color alone.
- Each fact is labeled **From your hive** or **Only on this phone**.
- Contacts permission is requested only after the user taps **Find your people**.
- At the 3-hive cap, **Add X to an existing hive** is offered before the upgrade.
- Nothing is sent unless the user sends it.
- Sign-out shows a count and asks before clearing people.

**Implementation notes — exact copy:**

*For you cards*:
- You owe Ben $38 · **Settle up**
- 3 spots need your vote · **Vote**
- Ana hasn't joined yet · **Send link**
- No plans with Priya since June · **Plan something**
- Dismiss control on every card: **Not now**

*Ask field:*
- Placeholder: Ask: who owes me?
- Chips: **Who owes me** · **Who I owe** · **Hasn't voted** · **Not joined yet** · **Quiet lately**
- Results line (aria-live): 2 people
- No match: No one matches "Stripe". Try a name, hive or city.

*Empty states:*
- People list, solo user: Just you so far. Then **Invite someone** and **Find your people**
- Person sheet, nothing shared yet: Nothing planned together yet. Then **Plan something with Maya**
- Offline invite: Copy invite text.
- Import sheet: Pick from contacts. Nobody is notified. Stays on this phone. Second line: People don't move to a new phone.
- Share card preview: Name is on. Notes and contact details are never included.
- Sign-out: Remove 42 people from this phone? Options **Remove** and **Keep**

*Shared votes:* Your hive can see how you voted.

*Interaction:*
- The Person sheet reuses PricingSheet's `role="dialog"`, focus trap, Escape and focus return.
- Fix CrewView's "+" to 44pt.
