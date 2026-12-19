## Advocate Response to Guardian

**Their position:** Imported people, notes, tags and share settings stay in validated device storage. They are never synced, matched against other users, or used to notify anyone. Hive co-members are the one exception, because the existing hive ACL already covers them. The only way to share is a card the user previews field by field and sends themselves, with every field off by default. Notes are never shared, exported or synced. Deleting the account or signing out clears people from the device.

**My response:** Modify. I accept the privacy boundary and challenge four interaction defaults.

**Reasoning:** Device-only storage plus a self-sent card is the right promise. It is also simpler for users than an Orbit-style "share your network" feature, which Cohive users never asked for. My Round 1 sharing switches ("show my payout handle" and "show my activity across hives") are about the user's own data in hives. That data is already under the hive ACL, so nothing in my plan conflicts with Guardian's.

Where the user experience suffers, I want these changes:

1. **Label two sources, not one.** The Person sheet must show which facts come from the hive ("From Tokyo budget") and which are private to this phone ("Only on this phone", with a lock and the text). A single "Stored only on this device" header would make users think their hive balances are not shared, and that is false.
2. **Pre-check the name on share cards.** If every field starts off, the first preview is an empty card. The name, plus any hive or trip shared with the recipient, should start on. Email, phone and notes start off, and notes cannot be switched on at all.
3. **Sign-out must not silently wipe people.** Show a choice with the count, for example "Remove 42 people from this phone?". Remove is the default and is clearly labeled, and Keep sits beside it. A plain "OK" that erases someone's address book is unrecoverable for the user.
4. **Make device loss explicit.** The import sheet should say in one line that people do not follow you to a new phone. For the follow-up release, consider a personal export with notes off by default. I defer to Guardian on whether notes may be included at all.

"Delete all people on this phone" must also work offline. Today "Delete my account" only appears when the API is live, so it cannot depend on that.
