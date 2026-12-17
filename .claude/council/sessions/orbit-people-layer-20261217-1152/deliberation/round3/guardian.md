## Guardian Final Position — Orbit People layer

**Revised recommendation:** Ship it Free and device-only. The user's own data lives in `cohive:people`, read through validated `load()`. Sharing is a person card the user previews and sends themselves. The only server change is `voters`, under the conditions from Round 2.

**Concessions made:**
- Phone-contacts import stays Free.
- Sign-out and delete account *ask* before clearing People instead of clearing silently. The prompt shows a count, and "Remove" is the primary action.
- `voters` is accepted.

The residual risk is acceptable. Nothing about imported people reaches our servers, so we stay outside controller duties (GDPR Art. 2(2)(c) household processing, no Art. 14 notices).

**Non-negotiables:**
- No People data in `/api`, logs or analytics. `engine/people/` never imports `lib/api`.
- Nobody is ever notified, matched or auto-invited because they were imported.
- Notes, how-met, email and phone never appear on share cards. How-met is `'private'` only.
- A switch exists only if something enforces it.
- "Delete all people data on this device" sits behind a confirm.
- Contacts permission is requested only after the user taps "Find your people". Prefer the picker over a full address-book read. Include `NSContactsUsageDescription`.
- `voters`:
  - only through `requireMember`, keyed by memberIds
  - deleted accounts excluded
  - 403 and store-parity tests as gates
  - the "Your hive can see how you voted" note shown
- The Privacy Policy update ships in the same PR.

**Implementation notes — final import caps:**
- Pasted input: 256 KB raw.
- Per import: 500 contacts. Stored total: 500 contacts, 500 notes, 200 overrides, 200 dismissed nudges.
- Field limits:

  | Field | Limit |
  |---|---|
  | name | 80 |
  | email | 254, format-checked, 3 per contact max |
  | phone | 32 `[+\d\s().-]`, 3 per contact max |
  | org, city | 80 |
  | note | 1,000 |
  | how-met | 280 |

- Parsing: split lines and unfold vCard continuations first, then run `sanitizeImportText` on each field.
- Drop PHOTO, BDAY, ADR, NOTE and X-* fields. Never persist the raw paste. Render values as text only.

**Privacy Policy text to add.** Also set the effective date to December 17, 2026.

> §1 — **People you add (stored on your device):** contacts you type, paste or pick from your phone (name, email, phone, company, city), plus your tags, notes and how you met. This stays on your device and is not sent to Cohive servers; other contact fields are discarded.
> §4 — We never contact, notify or invite anyone because you added them, and we don't match your contacts against Cohive users. Shared person cards show you exactly what is included; notes and contact details are never included. Hive members can see how each member voted.
> §5 — People data stays on your device until you delete it, sign out or delete your account. It does not move to a new phone.
> §7 — If someone added you, that data is on their device, not ours; ask them to remove it.
