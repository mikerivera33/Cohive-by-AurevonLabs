## Herald Response to Advocate

**Their position:** The people layer lives inside Hive behind a Plans · People switch, with no sixth tab. Every name opens a Person sheet, and the directory, For you and invites are Free. Contact import counts as an "account connection", so it sits behind Cohive+.

**My response:** Modify. I agree with the layout, the Person sheet and the Free directory, For you and invites. I disagree that device contact import should be paid. Only importing people through one of the linked accounts stays behind Cohive+.

**Reasoning:** "Account connections" is an existing, counted list. In `YouTab.tsx` the 21 are 11 travel accounts (`Airbnb` … `Frontier Airlines`) and 10 social accounts (`X` … `Facebook`). The phone's own contacts are not on that list. Gating them would effectively add a 22nd paid feature, and CLAUDE.md fixes what each tier sells. Contact import is also the wrong place for a paywall. It happens at the top of the funnel, often during onboarding ("Bring your people."), before the user has seen any value. A Free user who is stopped while picking who to invite will usually just not invite anyone. That kills the activation metric: 2 or more real members, each doing one shared action in 7 days. It also cuts off the referral loop, which only pays when invitees sign up and later buy. Device import is also the safe option. It uses the iOS/Android contact picker, the Web Contact Picker API, or a pasted vCard/CSV. The data is read on the phone, stays on the phone, notifies nobody and needs no server. So there is no running cost to justify charging for it. The fair split:
- **Free:** device contact picker and vCard/CSV import.
- **Cohive+ (existing gate, unchanged):** pulling people in through a linked social account such as LinkedIn or Facebook, which is already one of the 21.
- **Paywall moments:** the 4th hive or trip, people from linked accounts, and Annual booking. These come when a user wants more, not when they are trying to start.
