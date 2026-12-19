## Architect Final Position: Orbit People layer

**Revised recommendation:** Build a pure `src/engine/people/` module (index, query, nudges, contacts, state) that derives People from store state, plus a device-only `cohive:people` record. The whole layer is Free. The only server change is an additive `voters` field on spots. The UI is Hive's Plans · People switch, a For you stack, a Person sheet and controls in You. There is no new tab.

**Concessions:**
- `Visibility` has a single value: `'private'`. I dropped the `'hive'` option and the visibility settings object.
- Sharing is a person card the user previews and sends. `projectForShare` emits only the name and the fields the user picks. It never emits notes or contact fields.
- No aggregate `/api/people` endpoint and no cross-hive activity toggle.
- Facts carry `origin: 'hive' | 'device'` so the UI can show "From your hive" or "Only on this phone".

**Non-negotiables:**
1. The derived index is never persisted. Only user-written data goes into `cohive:people`, read through `load()` and sanitized so valid entries survive a damaged record.
2. Notes attach to anchors, not person ids. Two same-name people in one hive never auto-merge.
3. Money facts come only from `summarizeLedger`.
4. `engine/people/` never imports `lib/api`, React or `window`.
5. `voters` keeps parity across both stores, uses memberIds, and is visible only to hive members.

**Implementation notes (one PR, in this order):**
1. **Types:** `people/types.ts`, plus optional `Spot.voters`, `ActivityItem.whoId/at`, and `Listing/Restaurant.addedBy`.
2. **Server:** a shared voter shape in `rules.mjs`. `getTrip` in `store.mjs` and `store-pg.mjs` maps userId to memberId and leaves out deleted accounts. `addListing` and `addRestaurant` stamp `addedBy`. Add verify:api and verify:pg checks: 403 for non-members, memberIds only, a placeholder's votes survive invite-accept, parity between stores. Then rebuild the server bundle.
3. **Seed:** add voters and `addedBy` fixtures to `seed.ts`.
4. **Pure modules:** `normalize`, then `index` (union-find + facts), `query`, `nudges`, `contacts`, `state`.
5. **`scripts/verify-people.ts`** with about 40 checks (list in Round 1 Appendix E), plus `npm run verify:people`, a CI step, and the stress fuzz section.
6. **Store:**
   - Promote the `localTrips` stash to state.
   - Add `collectSources()`, a memoized index, and mutators: setNote, importContacts, merge/split, dismiss, clearPeople.
   - Offline `setTier` maintains `voters`.
   - New activity rows carry `whoId/at`.
   - In live mode, fetch other hives when the user opens the People view, cached by hive version.
7. **UI:** the Plans · People switch, the For you stack (up to 3, hidden when empty), a Person sheet with facts labelled by origin, the share-card preview, contact paste/CSV/vCard import and the "Find your people" permission, and controls in You with a count shown before clearing.
8. **Gates:** smoke checks for search and For you, the a11y sweep in both themes, and the CLAUDE.md command list updated with the new counts.
