/**
 * Domain rules shared by every store backend (in-memory and Postgres):
 * limits, text hygiene, id/token generation and input normalisers.
 * Pure functions only — no I/O, no state.
 */
import { createHash, randomBytes } from 'node:crypto';

import { isValidAmount } from './engine-bundle.mjs';
import { clampFinite, clampLat, clampLng } from './safeJson.mjs';

export const LIMITS = {
  FREE_TRIP_LIMIT: 3,
  MAX_SPOTS_PER_TRIP: 200,
  MAX_MEMBERS_PER_TRIP: 50,
  MAX_EXPENSES_PER_TRIP: 500,
  MAX_FUND_ENTRIES_PER_TRIP: 1000,
  MAX_INVITES_PER_TRIP: 200,
  FREE_HIVE_LIMIT: 3,
  FREE_TRIPS_PER_HIVE: 3,
  MAX_LISTINGS_PER_HIVE: 300,
  MAX_RESTAURANTS_PER_HIVE: 300,
  PAID_HIVE_LIMIT: 20,
  PAID_TRIPS_PER_HIVE: 20,
  MAX_BILLING_EVENTS: 20_000,
  SESSION_TTL_MS: 30 * 24 * 60 * 60 * 1000,
  MAGIC_TTL_MS: 15 * 60 * 1000,
  INVITE_TTL_MS: 14 * 24 * 60 * 60 * 1000,
};

export const PLAN_TIERS = ['Free', 'Cohive+', 'Cohive+ Annual', 'Platinum'];
export const isPlanTier = (v) => PLAN_TIERS.includes(v);
/** What a tier unlocks — the server is the authority; the client only mirrors it. */
export const featuresFor = (tier) => ({
  connections: tier !== 'Free',
  booking: tier === 'Cohive+ Annual' || tier === 'Platinum',
});
export const capsFor = (tier) =>
  tier === 'Free'
    ? { hives: LIMITS.FREE_HIVE_LIMIT, tripsPerHive: LIMITS.FREE_TRIPS_PER_HIVE }
    : { hives: LIMITS.PAID_HIVE_LIMIT, tripsPerHive: LIMITS.PAID_TRIPS_PER_HIVE };
export const REFERRAL_CODE_RE = /^[A-Z]{2,4}-[A-Z0-9]{4}10$/;

export const MEMBER_COLORS = ['#60A5FA', '#F472B6', '#34D399', '#A78BFA', '#FBBF24'];
export const REACTIONS = ['💍', '🪴'];
export const TIERS = new Set(['must', 'maybe', 'iftime']);
export const OWNER_COLOR = '#4EB4FF';

export const ALLOWED_CATEGORIES = new Set([
  'food',
  'sight',
  'nature',
  'museum',
  'nightlife',
  'shopping',
  'hotel',
]);

/** Session and magic-link tokens: 24 random bytes as hex. */
export const TOKEN_RE = /^[a-f0-9]{48}$/;
/** Invite codes: 10 chars from an unambiguous alphabet (no 0/O/1/I). */
export const INVITE_CODE_RE = /^[A-HJ-NP-Z2-9]{10}$/;
const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const newId = () => randomBytes(12).toString('hex');
export const newToken = () => randomBytes(24).toString('hex');
export const sha256 = (s) => createHash('sha256').update(String(s)).digest('hex');
export function newInviteCode() {
  let code = '';
  for (const b of randomBytes(10)) code += INVITE_ALPHABET[b % INVITE_ALPHABET.length];
  return code;
}

/** Strip tags, trim and cap — the one text sanitiser for user-entered labels. */
export const cleanText = (v, max) => String(v ?? '').replace(/<[^>]*>/g, '').trim().slice(0, max);

/** Lower-cased, trimmed email or '' when it does not look like one. */
export function normalizeEmail(v) {
  const n = String(v || '').trim().toLowerCase();
  return n.includes('@') && !/\s/.test(n) && n.length <= 200 && n.length >= 3 ? n : '';
}

export function isPlaceholderMember(memberId) {
  return String(memberId).startsWith('invite-');
}

/** Server-written label for a hive slot after the bound user deletes their account. */
export const DELETED_MEMBER_NAME = 'Deleted member';

/**
 * A slot that once had a user, then lost them on account deletion.
 * Never re-bind these: the memberId is still the ledger key, so a new
 * account on the same slot could withdraw the deleted member's pot.
 * Accepts both memory-store (userId) and Postgres (user_id) rows.
 */
export function isRetiredSlot(member) {
  if (!member) return false;
  const userId = member.userId ?? member.user_id;
  return !userId && member.name === DELETED_MEMBER_NAME;
}

/**
 * Who voted what on a spot, keyed by hive member id (the ledger key) — never a
 * user id. `memberIdByUser` maps the hive's current users to their member ids,
 * so votes from anyone no longer in the hive (a deleted account) drop out.
 * Accepts memory-store ({ spotId, userId }) and Postgres ({ spot_id, user_id }) rows.
 * Sorted for a stable response.
 */
export function votersFor(spotId, votes, memberIdByUser) {
  const out = [];
  for (const v of votes) {
    if (Number(v.spotId ?? v.spot_id) !== Number(spotId)) continue;
    const memberId = memberIdByUser.get(v.userId ?? v.user_id);
    if (memberId === undefined || memberId === null) continue;
    if (!TIERS.has(v.tier)) continue;
    out.push({ memberId, tier: v.tier });
  }
  return out.sort((a, b) => (String(a.memberId) < String(b.memberId) ? -1 : String(a.memberId) > String(b.memberId) ? 1 : 0));
}

/** Normalise a scanner candidate into a stored spot, or return `{ error }`. */
export function spotFromCandidate(candidate, source, id) {
  if (!candidate || typeof candidate !== 'object' || typeof candidate.name !== 'string') {
    return { error: 'invalid_candidate', status: 400 };
  }
  const category =
    typeof candidate.category === 'string' && ALLOWED_CATEGORIES.has(candidate.category)
      ? candidate.category
      : 'sight';
  const hour = (v, max) =>
    v == null || !Number.isFinite(Number(v)) ? null : clampFinite(v, 0, max);
  return {
    spot: {
      id,
      name: cleanText(candidate.name, 120) || 'Untitled spot',
      category,
      lat: clampLat(candidate.lat),
      lng: clampLng(candidate.lng),
      duration: clampFinite(candidate.duration, 60, 24 * 60) || 60,
      cost: clampFinite(candidate.cost, 0, 1_000_000),
      rating: 4,
      open: hour(candidate.open, 24),
      close: hour(candidate.close, 28),
      source: cleanText(source || 'import', 80),
      tier: null,
      votes: 0,
      note: candidate.matched === 'exact' ? '' : 'Confirmed from scan',
    },
  };
}

/**
 * Normalise an expense request against the trip's member ids.
 * `fallbackPayer` is the caller's member id. Returns `{ error }` or the row
 * minus its id.
 */
export function expenseFromInput(input, memberIds, fallbackPayer) {
  const label = cleanText(input?.label, 80);
  if (!label) return { error: 'invalid_label', status: 400 };
  const amount = Number(input?.amount);
  if (!isValidAmount(amount)) return { error: 'invalid_amount', status: 400 };
  const category = cleanText(input?.category, 24).toLowerCase() || 'other';
  const ids = memberIds.map(String);
  const paidBy =
    input?.paidBy === 'pot' ? 'pot' : ids.includes(String(input?.paidBy)) ? String(input.paidBy) : String(fallbackPayer);
  let splitWith = Array.isArray(input?.splitWith)
    ? [...new Set(input.splitWith.slice(0, LIMITS.MAX_MEMBERS_PER_TRIP).map(String))].filter((x) => ids.includes(x))
    : [];
  if (!splitWith.length) splitWith = ids;
  return { expense: { label, category, amount, paidBy, splitWith } };
}

/** Normalise a create-trip body. */
export function tripFromBody(body, ownerId, id) {
  return {
    id,
    name: cleanText(body?.name || 'New trip', 80) || 'New trip',
    city: cleanText(body?.city, 80),
    country: cleanText(body?.country, 80),
    startDate: /^\d{4}-\d{2}-\d{2}$/.test(String(body?.startDate || ''))
      ? String(body.startDate)
      : new Date().toISOString().slice(0, 10),
    days: Math.max(1, Math.min(14, Math.floor(clampFinite(body?.days, 3, 14)) || 3)),
    pace: body?.pace === 'relaxed' || body?.pace === 'packed' ? body.pace : 'balanced',
    startHour: Math.min(23, Math.floor(clampFinite(body?.startHour, 9, 23))),
    endHour: Math.min(24, Math.floor(clampFinite(body?.endHour, 21, 24))),
    budget: clampFinite(body?.budget, 0, 10_000_000),
    currency: cleanText(body?.currency || 'USD', 8) || 'USD',
    lat: clampLat(body?.lat),
    lng: clampLng(body?.lng),
    expenses: [],
    ownerId,
  };
}

/** Permanent referral code: name prefix + 4 random + the 10% marker, e.g. MIKE-K7Q210. */
export function newReferralCode(name) {
  const prefix = cleanText(name, 20).replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 4) || 'HIVE';
  let body = '';
  for (const b of randomBytes(4)) body += INVITE_ALPHABET[b % INVITE_ALPHABET.length];
  return `${prefix.padEnd(2, 'X')}-${body}10`;
}

/**
 * Normalise a billing event (RevenueCat / Stripe adapters translate into this
 * shape). Returns `{ error }` or `{ userId, tier, expiresAt, source, eventId }`.
 */
export function entitlementFromInput(input) {
  const userId = cleanText(input?.userId, 64);
  if (!userId) return { error: 'invalid_user', status: 400 };
  if (!isPlanTier(input?.tier)) return { error: 'invalid_tier', status: 400 };
  let expiresAt = null;
  if (input?.expiresAt != null && input.expiresAt !== '') {
    const t = Date.parse(String(input.expiresAt));
    if (!Number.isFinite(t)) return { error: 'invalid_expiry', status: 400 };
    expiresAt = new Date(t).toISOString();
  }
  return {
    entitlement: {
      userId,
      tier: input.tier,
      expiresAt,
      source: cleanText(input?.source || 'webhook', 40).toLowerCase(),
      eventId: cleanText(input?.eventId, 120) || null,
    },
  };
}

/** Payout handle for settle-up hand-offs: venmo:@name, cashapp:$tag, paypal:name. */
export const PAY_HANDLE_RE = /^(venmo|cashapp|paypal):[A-Za-z0-9_.$@-]{2,40}$/;
export function normalizePayHandle(v) {
  const s = cleanText(v, 60).replace(/\s+/g, '');
  if (!s) return '';
  return PAY_HANDLE_RE.test(s) ? s : null; // '' clears, null = invalid
}

/** Normalise a create-hive body. */
export function hiveFromBody(body, ownerId, id) {
  return { id, name: cleanText(body?.name || 'My hive', 60) || 'My hive', ownerId, createdAt: new Date().toISOString() };
}

/** Normalise a saved home listing (Nest). */
export function listingFromInput(input, id) {
  const title = cleanText(input?.title, 120);
  if (!title) return { error: 'invalid_title', status: 400 };
  return {
    listing: {
      id,
      title,
      price: Math.round(clampFinite(input?.price, 0, 1_000_000)),
      beds: clampFinite(input?.beds, 1, 20),
      baths: clampFinite(input?.baths, 1, 20),
      sqft: Math.round(clampFinite(input?.sqft, 0, 100_000)),
      hood: cleanText(input?.hood, 60),
      lat: clampLat(input?.lat),
      lng: clampLng(input?.lng),
      source: cleanText(input?.source || 'saved', 40).toLowerCase(),
      note: cleanText(input?.note, 240),
      reactions: Object.fromEntries(REACTIONS.map((r) => [r, []])),
      tagged: null,
    },
  };
}

/** Normalise a dinner-list entry (Table). */
export function restaurantFromInput(input, id) {
  const name = cleanText(input?.name, 120);
  if (!name) return { error: 'invalid_name', status: 400 };
  return {
    restaurant: {
      id,
      name,
      cuisine: cleanText(input?.cuisine, 60) || 'Dinner',
      mood: cleanText(input?.mood, 30) || 'Cozy',
      price: /^\$+$/.test(String(input?.price || '')) ? String(input.price).slice(0, 4) : '$$',
      hood: cleanText(input?.hood, 60),
      lat: clampLat(input?.lat),
      lng: clampLng(input?.lng),
      hours: cleanText(input?.hours, 40),
      tried: Boolean(input?.tried),
      tier: TIERS.has(input?.tier) ? input.tier : 'maybe',
    },
  };
}

/** Shape an invite row for API responses. */
export function publicInvite(i) {
  const expiresAt = typeof i.expiresAt === 'number' ? new Date(i.expiresAt).toISOString() : i.expiresAt;
  return {
    code: i.code,
    hiveId: String(i.hiveId),
    memberId: i.memberId || null,
    expiresAt,
    maxUses: i.maxUses,
    uses: i.uses,
  };
}

export function inviteExhausted(i, now = Date.now()) {
  const exp = typeof i.expiresAt === 'number' ? i.expiresAt : new Date(i.expiresAt).getTime();
  return exp < now || i.uses >= i.maxUses;
}

/**
 * Record a proven OAuth subject without dropping a different provider's sub.
 * Apple omits email on repeat sign-ins, so both Apple and Google subjects must
 * stay on the same user after an email-link merge.
 */
export function rememberProviderSub(user, provider, sub) {
  const p = provider === 'apple' ? 'apple' : 'google';
  if (!user || !sub) return user;
  if (p === 'apple') user.appleSub = sub;
  else user.googleSub = sub;
  if (!user.providerSub || user.provider === p) {
    user.provider = p;
    user.providerSub = sub;
  }
  return user;
}

/** True when `sub` is this user's proven subject for `provider`. */
export function matchesProviderSub(user, provider, sub) {
  if (!user || user.deletedAt || !sub) return false;
  const p = provider === 'apple' ? 'apple' : 'google';
  if (user.provider === p && user.providerSub === sub) return true;
  return p === 'apple' ? user.appleSub === sub : user.googleSub === sub;
}
