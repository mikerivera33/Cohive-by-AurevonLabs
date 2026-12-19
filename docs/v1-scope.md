# Cohive v1 — scope against partner feedback (Dec 2026)

The partner read Cohive as **a shared planning space for groups**: collect options, vote,
stay within budget, turn the decision into a plan. Their advice: launch **group trip planning
first**, with Nest (homes) and Table (dinners) as v2 or under a "planning for groups" banner.

## Their v1 list → what exists

| Partner's v1 item | Status | Where |
| --- | --- | --- |
| Create a trip, invite the group | Built | Hives, invite links (`/api/invites`), placeholders that keep their money |
| Add options as links | Built | Link scanner (TikTok, Instagram, Maps, Airbnb, Booking text) |
| Share extension (Airbnb, Booking, Instagram) | Built for Android/PWA; iOS pending | `share_target` → scanner. iOS needs a native Share Extension (Xcode) |
| Link previews | Not built | Needs a server-side fetcher with SSRF guards; scanner reads pasted text today |
| Simple voting — like / dislike + must-have | Built as tiers | Must ★ / Maybe / If time. Decision for you: keep tiers or add 👍/👎 |
| Date voting | Built | **When?** card: propose ranges, mark "I'm in", ranked, "Everyone can make it" |
| Per-person budget, options over it flagged | Built | Budget → Per person; spots show "Over $X/person"; must-dos total vs cap |
| Voting deadlines + reminders | Built (in-app) | Vote-by date with countdown; For you reminders jump to the top ≤2 days out. Push notifications need APNs/FCM keys |
| Top-voted options → a plan | Built | Plan tab: deterministic day-by-day itinerary from the voted spots |

## "Is the deterministic planning engine the AI plan?"

Yes, that's the "turn the decision into a plan" step, but it isn't an LLM. It takes the voted
spots and schedules them into days with real clock times. Must-dos come first, then Maybe,
then If time. It respects opening hours and travel time between spots, and follows the
pace the group picks. The same votes always produce the same plan, which keeps it
explainable and cheap to run. An LLM layer, for summaries, suggestions or a "why this order"
explanation, could sit on top later without changing the scheduler.

## Launch shape

- `VITE_LAUNCH_SCOPE=trips` builds the trips-only v1 the partner recommends. Nest and Table
  are hidden everywhere, and their data and API stay intact.
- The default build stays `full`, which is the partner's alternative: launch all three as
  "planning for groups".
- Either is a build flag, not a branch. The decision can wait until store submission.

## Open decisions for the call

1. Trips-only v1, or all three under "planning for groups"?
2. Keep tiered voting, or add like/dislike alongside "must-have"?
3. Link previews: worth a server fetcher for v1, or ship with text-only scanning?
4. iOS Share Extension and push reminders: in the development contract's scope?
