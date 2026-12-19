## Guardian Position — Orbit-style People layer

**Core recommendation:** Keep the People layer **on the device only** for the MVP. Imported contacts, notes, tags and share settings live only in validated localStorage, never reach `/api`, and never cause a message to anyone. Everything is private by default. The only "sharing" is a card the user previews and sends themselves. People who are already co-members of a hive are the one exception, because the existing hive ACL already covers them.

**Key argument:**
If the data stays on the device, the user is processing their own contacts for personal reasons. That falls under GDPR's household exemption (Art. 2(2)(c)) and outside CCPA's "business collects" trigger, so AurevonLabs does not become the **controller of data about people who never signed up**. If we sync the data, we become that controller. GDPR Art. 14 then obliges us to inform the imported people within a month. That directly contradicts "importing never notifies them", and the Art. 14(5)(b) "disproportionate effort" exemption is thin ground for a consumer app.

Free-text notes ("how we met", "met at the clinic") will sometimes contain Art. 9 special-category data. We should not hold that on a server. App Store guideline 5.1.2 also limits using contact data beyond the feature the user invoked, so server-side "who's on Cohive" matching is out.

The repo is already set up for this. `connect-src 'self'` blocks third-party lookups. Invites are links the user shares; `api.mjs` sends mail only to the account holder. Ledger balances are already scoped to the hive.

Two gaps need fixing:
- `sanitizeImportText` collapses all whitespace, so it would destroy CSV and vCard line structure.
- `storage.ts` documents that import content is never persisted. That policy has to change deliberately, with a validator, not silently.

**Risks if ignored:**
- Server sync or contact discovery makes us controller of non-user PII. That brings Art. 14 notice duties, DSARs from people who never signed up, and breach exposure for third-party address books. **Severity: High (regulatory fine territory).**
- Notes or contact fields leaking through share, export, logs or a shared device. That exposes possible special-category data about third parties. **Severity: High (privacy).**
- Account deletion erases the server profile but leaves `cohive:people*` on the device. The "delete anything" promise is then false, and the Privacy Policy would misstate retention. **Severity: Medium (accountability / deceptive practice).**

**Dependencies on other domains:**
- **Architect/Craftsman:**
  - `isPerson` validator: per-record, drop bad rows rather than wiping the list.
  - A line-aware import parser that sanitizes each field.
  - Update the `storage.ts` policy comment.
  - Clear people keys from the delete-account and sign-out flows.
- **Skeptic:** threat model for shared devices and import abuse (huge or malformed pastes).
- **Advocate:** visible "Only you can see this" state, delete affordances with ≥44pt targets, and axe-clean confirm dialogs.
- **Chronicler:** ship the Privacy Policy and Terms diffs below in the same PR.

---

### Appendix A — Data classification

| Data element | Source | Tier | Where it lives | Rule |
|---|---|---|---|---|
| Raw CSV/vCard paste | User paste (3rd-party PII) | Restricted (transient) | Memory only | Parse, then discard. Never persist, log or send. |
| Imported name, org, city | Third party via user | Confidential | Device | Private by default. Shareable only per field, by the owner's choice. |
| Imported email, phone | Third party via user | Confidential | Device | Off by default in share cards. Used only for `mailto:`/`tel:` built from validated values. |
| vCard PHOTO, BDAY, ADR, NOTE, X-SOCIAL | Third party | Not collected | — | Drop at parse (minimization). |
| "How we met" and private notes | User about 3rd party | **Restricted** | Device | Never shared, exported, synced or logged. |
| Tags, groups, reminders, "reach out" flags | User | Confidential | Device | Device only. |
| Person ↔ hive member link | User or derived | Internal | Device | Device only. Holds only the member id. |
| "Who owes whom" per person | Derived from ledger | Confidential (financial) | Computed at render, never stored | Shown only to the owner. The per-hive figure is already visible in that hive. Never include in share cards. |
| Hive co-member name, color, payHandle | Existing server | Confidential | Server (existing) | Unchanged; hive ACL applies. |
| Visibility and share settings | User | Internal | Device | Default: **Only me**. |
| "For you" suggestions | Derived from local data | Internal | Computed | No external enrichment or web research of people. |

### Appendix B — Compliance checklist

**Mandatory**
- [ ] No people data (fields, hashes, counts with names) is sent to `/api`, analytics or logs. CSP stays unchanged.
- [ ] Imported people are never notified. No email, SMS or push to them, no contact discovery or matching, and no auto-invite. Intros and invites are links the user sends.
- [ ] Notes are never included in share cards, clipboard exports or any synced payload.
- [ ] Private by default. Every shareable field starts off, and the card is previewed before it is copied.
- [ ] Delete per person, per field, and "Delete all people on this device" behind a confirm. Undo is in memory only.
- [ ] Delete account and sign-out clear `cohive:people*`. Sign-out may offer to keep them, unchecked by default.
- [ ] Import limits:
  - Raw paste ≤ 256 KB.
  - ≤ 1,000 people per import and ≤ 2,000 stored.
  - Fields: name ≤ 80, email ≤ 254 (format-checked), phone ≤ 32 (`[+\d\s().-]`), org/city ≤ 80, note ≤ 1,000, ≤ 10 tags × 24 chars.
- [ ] Parsing:
  - Split lines first and unfold vCard continuation lines.
  - Run `sanitizeImportText` on each field, never on the whole blob.
  - Accept only known columns and drop the rest.
- [ ] Render as text only. No `dangerouslySetInnerHTML`, and no `href` taken from imported URLs.
- [ ] Load through `load('people', [], isPeopleArray)` with per-record validation and caps.
- [ ] Privacy Policy updated in the same release (Appendix C).

**Strongly recommended**
- [ ] A one-line "Stored only on this device" label in the People header and on the import sheet.
- [ ] If CSV export ships, guard against formula injection: prefix cells starting with `= + - @` with `'`.
- [ ] Deduplicate on import, preview the result, and let the user deselect rows before saving.
- [ ] Terms 2.5 / §6: "You may add only contacts you have a lawful reason to keep. Don't use People to harass, profile or spam."

**Advisory (future server phase)**
- Before any cross-user sharing of imported people, do a DPIA and an Art. 14 notice plan. Add per-field ACLs in `rules.mjs`, revocation that actually deletes the recipient's copy, and an audit log of who shared what with whom and when.

### Appendix C — Privacy Policy diff (`legal/PRIVACY_POLICY.md`)

```diff
-**Effective date:** September 17, 2026
+**Effective date:** December 17, 2026
@@ 1. What we collect
 - **App data:** hives, trips, places, votes, ...
+- **People you add (stored on your device):** contacts you type or paste
+  (CSV or vCard) — name, email, phone, company, city — plus your tags and
+  private notes. This stays in your device's storage and is not sent to
+  Cohive servers. We keep only the fields above; other contact fields
+  (photos, birthdays, addresses) are discarded on import.
@@ 4. Sharing
+**People you add are private by default.** We never contact, notify or
+invite anyone because you added them, and we don't match your contacts
+against other Cohive users. If you choose to share a person's details,
+Cohive shows you exactly which fields will be shared, and you send them
+yourself. Private notes are never shared.
@@ 5. Retention
+People you add stay on your device until you delete them. You can delete
+one person, one field, or everything from the People screen. Deleting
+your account or signing out also removes them from that device. Copies
+in device backups you control follow your backup settings.
@@ 7. Your rights
+**If someone added you to their Cohive:** that information is kept on
+their device, not by us, so we cannot see or delete it. Ask that person,
+or contact privacy@aurevonlabs.com and we will explain how they can
+remove it.
```

Also update the `storage.ts` header comment: "Persisted: People (validated, capped, device-only). Still never persisted: raw import paste."
