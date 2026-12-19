import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';

import { planTrip, scanImport } from '../engine/engine';
import {
  SETTLEMENT_CATEGORY,
  isValidAmount,
  potShortfalls,
  summarizeLedger,
  toCents,
  withdrawable,
} from '../engine/ledger';
import type { LedgerSummary, Transfer } from '../engine/ledger';
import { applyDecide, budgetCheck, datesAwaiting, emptyDecide, localTodayOf, rankDates, sanitizeDecide, voteByState } from '../engine/decide';
import type { BudgetCheck, DecideAction, RankedDate, TripDecide } from '../engine/decide';
import * as seed from '../engine/seed';
import { buildPeopleIndex } from '../engine/people/index';
import { buildNudges } from '../engine/people/nudges';
import { mergeContacts, parseContacts } from '../engine/people/contacts';
import { emptyPeopleState, isPeopleStateLike, sanitizePeopleState, STATE_LIMITS } from '../engine/people/state';
import type { QueryVocab } from '../engine/people/query';
import type { Nudge, PeopleIndex, PeopleSources, PeopleState, Person } from '../engine/people/types';
import {
  ApiError,
  apiAcceptInvite,
  apiAddExpense,
  apiAddListing,
  apiAddMember,
  apiAddRestaurant,
  apiAddSpot,
  apiCreateTrip,
  apiDemoPurchase,
  apiGetHive,
  apiReact,
  apiUpdateProfile,
  apiUpdateRestaurant,
  apiVoidExpense,
  apiHiveVersion,
  onHiveSync,
  apiCastVote,
  apiDecide,
  apiContribute,
  apiCreateInvite,
  apiDeleteAccount,
  apiDemoAuth,
  apiGetTrip,
  apiHealthy,
  apiListTrips,
  apiMagicRequest,
  apiMagicVerify,
  apiMe,
  apiScan,
  apiWithdraw,
  isInviteCode,
  getApiToken,
  apiCompleteHandoff,
} from '../lib/api';
import { fireConfetti } from '../lib/confetti';
import { money } from '../lib/money';
import { sanitizeImportText } from '../lib/sanitize';
import { sharedTextFrom, withoutShareParams } from '../lib/shareIntake';
import { isBool, isShortString, isStringArray, load, save } from '../lib/storage';
import type {
  ActivityItem,
  Expense,
  FundEntry,
  HiveSummary,
  Listing,
  Member,
  MemberId,
  Pace,
  Payer,
  TripSummary,
  PlanTier,
  ReactionEmoji,
  Category,
  Restaurant,
  ScanCandidate,
  ScanResult,
  Spot,
  TabId,
  Tier,
  Trip,
  TripPlan,
  TripView,
} from '../types';
import { LAUNCH_SCOPE, tabInScope } from '../lib/launchScope';

/** Tiers that unlock account linking (chat 2: moved from Platinum to any paid tier). */
const CONNECTIONS_TIERS: PlanTier[] = ['Cohive+', 'Cohive+ Annual', 'Platinum'];
/** Tiers that unlock in-app booking — the Annual tier's headline promise. */
const BOOKING_TIERS: PlanTier[] = ['Cohive+ Annual', 'Platinum'];

const BUILD_STAGES = [
  'Reading the hive’s shortlist',
  'Clustering days by neighborhood',
  'Routing with real clock times',
  'Checking opening hours & meals',
  'Polishing the pass',
];

const STAGE_MS = 520;

/** How long the scanner spends "reading" before resolving. */
const SCAN_MS = 1100;

/** Bound feed growth under spam / stress so session state cannot run away. */
const ACTIVITY_CAP = 40;
const ADDED_IDS_CAP = 200;

export interface ExpenseOpts {
  category?: string;
  paidBy?: Payer;
  splitWith?: MemberId[];
}

const sameId = (a: MemberId, b: MemberId) => String(a) === String(b);
/** How often a live client asks the hive whether anyone else changed something. */
const LIVE_POLL_MS = 8000;
/** Referral codes look like MIKE-K7Q210 (name prefix, 4 random, the 10% marker). */
const isRefCode = (v: unknown): v is string => typeof v === 'string' && /^[A-Z]{2,4}-[A-Z0-9]{4}10$/.test(v);
const isTier = (v: unknown): v is PlanTier =>
  v === 'Free' || v === 'Cohive+' || v === 'Cohive+ Annual' || v === 'Platinum';

function prependActivity(prev: ActivityItem[], raw: ActivityItem): ActivityItem[] {
  // New rows carry a real time so People can say "since March", not "just now".
  const item = raw.at ? raw : { ...raw, at: new Date().toISOString() };
  return [item, ...prev].slice(0, ACTIVITY_CAP);
}

function appendAddedId(prev: string[], name: string): string[] {
  const next = prev.includes(name) ? prev : [...prev, name];
  return next.length > ADDED_IDS_CAP ? next.slice(-ADDED_IDS_CAP) : next;
}

interface AppStore {
  /* appearance */
  light: boolean;
  toggleTheme: () => void;

  /* onboarding */
  onboarded: boolean;
  /** Finish the welcome tour; names typed on the invite step join the hive as pending invites. */
  finishOnboarding: (hiveName?: string, invitees?: string[]) => void;
  replayOnboarding: () => void;
  /** Creates a real API session when the backend is up; no-ops offline. */
  authenticate: (
    provider: 'apple' | 'google' | 'email' | 'phone',
    opts?: { name?: string; contact?: string }
  ) => Promise<void>;
  /** Finish an OAuth / magic-link landing via the HttpOnly handoff cookie; never trusts a URL token. */
  acceptHandoff: () => Promise<boolean>;
  /**
   * Passwordless email. 'sent' = check your inbox; 'signed-in' = the API handed
   * back a dev link and the session is open; 'offline' = no API, use the demo path.
   */
  signInWithMagic: (email: string, name?: string) => Promise<'sent' | 'signed-in' | 'offline'>;
  /** Permanently delete the signed-in account (App Store + GDPR requirement). `keepPeople` leaves this phone's People record. */
  deleteAccount: (opts?: { keepPeople?: boolean }) => Promise<void>;
  /** Invite code captured from a `?invite=` link, waiting for a live session. */
  pendingInvite: string;
  joinInvite: (code: string) => Promise<void>;
  /** Fetch (and cache) the share link for a placeholder member. */
  inviteLinkFor: (memberId?: MemberId) => Promise<string | null>;
  /** True when votes/members/scan go through server-enforced ACL. */
  apiLive: boolean;

  /* navigation */
  tab: TabId;
  setTab: (t: TabId) => void;
  tripView: TripView;
  setTripView: (v: TripView) => void;

  /* hive data */
  /** The hive this session is in (offline: the seed hive). */
  hive: HiveSummary;
  /** Trips in the hive; `currentTripId` is the one on screen. */
  trips: TripSummary[];
  currentTripId: string;
  switchTrip: (id: string) => Promise<void>;
  /** Creates a trip in the hive; false when refused (empty name, Free limit). */
  createTrip: (name: string, city: string) => Promise<boolean>;
  /* Nest + Table */
  addListing: (input: { title: string; price: number; hood: string; beds?: number; baths?: number }) => Promise<boolean>;
  addRestaurant: (input: { name: string; cuisine: string; hood: string; mood?: string }) => Promise<boolean>;
  setTried: (id: number, tried: boolean) => void;
  trip: Trip;
  spots: Spot[];
  expenses: Expense[];
  members: Member[];
  /** Shared pot — every contribution and withdrawal, per member. */
  fund: FundEntry[];
  /** Pot, envelopes, IOU balances and the settle-up plan, derived from the books. */
  ledger: LedgerSummary;
  /** The member acting in this session (owner in demo mode, the signed-in user when live). */
  meId: MemberId;
  activity: ActivityItem[];
  nest: Listing[];
  table: Restaurant[];

  /* trip interactions */
  addedIds: string[];
  setTier: (id: number, tier: Tier) => void;
  /** Group decisions for the current trip: date options, per-person cap, vote-by. */
  decide: TripDecide;
  /** Date options, most available first; `everyone` when every current member can make it. */
  rankedDates: RankedDate[];
  /** Spots over the per-person cap, and the must-dos total against it. */
  budgetFlags: BudgetCheck;
  /** Date options you haven't marked yourself available for. */
  datesAwaitingMe: number;
  /** Propose/withdraw dates, mark yourself available, set the cap or the vote-by date. */
  decideAction: (action: DecideAction) => Promise<boolean>;
  addSpotFromScan: (candidate: ScanCandidate, source: string) => void;
  /** Logs a split expense; false when it was refused (bad amount, pot shortfall). */
  addExpense: (label: string, amount: number, opts?: ExpenseOpts) => boolean;
  /** Put your own money into the pot. */
  contribute: (amount: number) => boolean;
  /** Take out up to what you put in — never anyone else's money. */
  withdraw: (amount: number) => boolean;
  /** Record a suggested transfer as paid, netting both balances. */
  settle: (t: Transfer) => void;
  /** Void an expense (audit trail kept); false when refused. */
  voidExpense: (id: number) => boolean;
  /** Your payout handle for settle-up links (venmo:@name, cashapp:$tag, paypal:name). */
  payHandle: string;
  setPayHandle: (handle: string) => Promise<boolean>;
  addMember: (name: string) => void;
  toggleReaction: (listingId: number, emoji: ReactionEmoji) => void;

  /* scanner — lives here so results survive switching sub-views */
  scanText: string;
  setScanText: (t: string) => void;
  scanning: boolean;
  scanResult: ScanResult | null;
  scan: () => void;

  /* list filters — persist across tab switches, as the design's single state did */
  catFilter: Category | 'all';
  setCatFilter: (c: Category | 'all') => void;
  tableFilter: string;
  setTableFilter: (f: string) => void;

  /* expense draft — survives an accidental tab flick */
  expLabel: string;
  setExpLabel: (v: string) => void;
  expAmt: string;
  setExpAmt: (v: string) => void;

  /* itinerary */
  planDays: number;
  setPlanDays: (n: number) => void;
  pace: Pace;
  setPace: (p: Pace) => void;
  plan: TripPlan | null;
  building: boolean;
  buildStage: number;
  buildStages: string[];
  generate: () => void;

  /* subscription */
  planTier: PlanTier;
  refCode: string;
  linked: string[];
  purchase: (tier: PlanTier) => void;
  toggleLink: (name: string) => void;
  connectionsUnlocked: boolean;
  bookingUnlocked: boolean;

  /* people — derived from the hive, plus a device-only record (notes, contacts) */
  people: PeopleIndex;
  peopleVocab: QueryVocab;
  /** "For you": at most a few ranked nudges, minus the dismissed ones. */
  nudges: Nudge[];
  peopleState: PeopleState;
  personOf: (id: string) => Person | undefined;
  /** The person for a hive member id, when they're in the index. */
  personForMember: (memberId: MemberId) => Person | undefined;
  personSheet: string | null;
  importOpen: boolean;
  setImportOpen: (open: boolean) => void;
  openPerson: (personId: string) => void;
  closePerson: () => void;
  setPersonNote: (anchor: string, note: { note?: string; howMet?: string }) => void;
  /** Paste/vCard/CSV import; returns how many were added and updated. */
  importContacts: (raw: string) => { added: number; updated: number; skipped: number; truncated: boolean };
  removeContact: (contactId: string) => void;
  /** These two records are different people — never merge them again. */
  splitPeople: (a: string, b: string) => void;
  dismissNudge: (id: string) => void;
  /** Remove every note, contact and dismissal kept on this phone. */
  clearPeople: () => void;
  /** People section of Home: Plans or People. */
  homeMode: 'plans' | 'people';
  setHomeMode: (m: 'plans' | 'people') => void;
  /** Spots in the current trip the crew voted on and you haven't. */
  unvotedSpots: number;

  /* chrome */
  toast: string;
  say: (message: string) => void;
  pricingOpen: boolean;
  openPricing: () => void;
  closePricing: () => void;
  confetti: () => void;
}

/** What a refused decide action tells you (codes from engine/decide.ts). */
const DECIDE_ERRORS: Record<string, string> = {
  invalid_dates: 'Pick a start and an end date',
  dates_out_of_range: 'Pick dates from today up to 3 years out',
  dates_too_long: 'Keep each option to 60 days or less',
  date_limit: 'Up to 6 date options per trip',
  voter_limit: 'This option has the most replies it can hold',
  duplicate_dates: 'Those dates are already on the list',
  option_not_found: 'Those dates were removed',
  forbidden: 'Only whoever proposed those dates can remove them',
  invalid_budget: 'Use a whole-dollar amount from 1 to 100,000',
  invalid_deadline: 'Pick a vote-by date',
  deadline_out_of_range: 'Pick a vote-by date from today on',
};

const Ctx = createContext<AppStore | null>(null);

/** Deep-copies the seed so a session's edits never mutate the fixture module. */
function cloneNest(): Listing[] {
  return seed.nest.map((n) => ({
    ...n,
    reactions: { '💍': [...n.reactions['💍']], '🪴': [...n.reactions['🪴']] },
  }));
}

export function AppProvider({ children }: { children: ReactNode }) {
  /* ── appearance ───────────────────────────────────────────── */
  const [light, setLight] = useState<boolean>(() => load('light', false, isBool));
  useEffect(() => save('light', light), [light]);

  /* ── onboarding ───────────────────────────────────────────── */
  const [onboarded, setOnboarded] = useState<boolean>(() => {
    // `?start=app` / `?start=onboarding` mirrors the prototype's demo toggle.
    const start = new URLSearchParams(window.location.search).get('start');
    if (start === 'app') return true;
    if (start === 'onboarding') return false;
    return load('onboarded', false, isBool);
  });
  useEffect(() => save('onboarded', onboarded), [onboarded]);

  /* ── navigation ───────────────────────────────────────────── */
  const [tab, setTab] = useState<TabId>('home');
  const [tripView, setTripView] = useState<TripView>('map');

  /* ── hive data ────────────────────────────────────────────── */
  const [spots, setSpots] = useState<Spot[]>(() => seed.tripSpots.map((s) => ({ ...s })));
  const [expenses, setExpenses] = useState<Expense[]>(() =>
    seed.trip.expenses.map((e) => ({ ...e }))
  );
  const [members, setMembers] = useState<Member[]>(() => seed.members.map((m) => ({ ...m })));
  const [fund, setFund] = useState<FundEntry[]>(() => seed.fund.map((f) => ({ ...f })));
  const [meId, setMeId] = useState<MemberId>(seed.members[0].id);
  const [inviteLinks, setInviteLinks] = useState<Record<string, string>>({});
  // `?invite=CODE` survives onboarding and OAuth redirects via validated storage.
  const [pendingInvite, setPendingInvite] = useState<string>(() => {
    const fromUrl = new URLSearchParams(window.location.search).get('invite');
    return isInviteCode(fromUrl) ? fromUrl : load('pendingInvite', '', isInviteCode);
  });
  useEffect(() => save('pendingInvite', pendingInvite), [pendingInvite]);
  const [activity, setActivity] = useState<ActivityItem[]>(() => seed.activity.slice());
  const [nest, setNest] = useState<Listing[]>(cloneNest);
  const [table, setTable] = useState<Restaurant[]>(() => seed.table.map((t) => ({ ...t })));
  const seedTripSummary: TripSummary = {
    id: 'seed-' + seed.trip.id,
    name: seed.trip.name,
    city: seed.trip.city,
    country: seed.trip.country,
    startDate: seed.trip.startDate,
    days: seed.trip.days,
    hiveId: 'seed-hive',
  };
  const [hive, setHive] = useState<HiveSummary>({
    id: 'seed-hive',
    name: 'Tokyo Crew',
    role: 'owner',
    memberCount: seed.members.length,
    trips: [seedTripSummary],
  });
  const [currentTripId, setCurrentTripId] = useState<string>(seedTripSummary.id);
  // Offline: each trip's working set is stashed here when you switch away.
  const localTrips = useRef<Record<string, { trip: Trip; spots: Spot[]; expenses: Expense[]; fund: FundEntry[]; plan: TripPlan | null }>>({});
  const [addedIds, setAddedIds] = useState<string[]>([]);
  const [apiLive, setApiLive] = useState(false);
  const [apiTripId, setApiTripId] = useState<string | null>(null);
  const [tripMeta, setTripMeta] = useState<Trip>(() => ({ ...seed.trip, decide: seed.seedDecide() }));

  /* ── scanner ──────────────────────────────────────────────── */
  // A link shared to Cohive from another app (manifest share_target) pre-fills the scanner.
  const [sharedAtLaunch] = useState(() => sharedTextFrom(window.location.search));
  const [scanText, setScanText] = useState(sharedAtLaunch);
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);

  /* ── filters + drafts ─────────────────────────────────────── */
  const [catFilter, setCatFilter] = useState<Category | 'all'>('all');
  const [tableFilter, setTableFilter] = useState('All');
  const [expLabel, setExpLabel] = useState('');
  const [expAmt, setExpAmt] = useState('');

  /* ── itinerary ────────────────────────────────────────────── */
  const [planDays, setPlanDays] = useState(4);
  const [pace, setPace] = useState<Pace>('balanced');
  const [plan, setPlan] = useState<TripPlan | null>(null);
  const [building, setBuilding] = useState(false);
  const [buildStage, setBuildStage] = useState(-1);

  /* ── subscription ─────────────────────────────────────────── */
  const [planTier, setPlanTier] = useState<PlanTier>(() => load<PlanTier>('planTier', 'Free', isTier));
  const [refCode, setRefCode] = useState<string>(() => load('refCode', '', isShortString));
  const [payHandle, setPayHandleState] = useState<string>(() => load('payHandle', '', isShortString));
  useEffect(() => save('payHandle', payHandle), [payHandle]);
  const [linked, setLinked] = useState<string[]>(() => load<string[]>('linked', [], isStringArray));
  useEffect(() => save('planTier', planTier), [planTier]);
  useEffect(() => save('refCode', refCode), [refCode]);
  useEffect(() => save('linked', linked), [linked]);

  /* ── people (device-only record; the index itself is derived, never stored) ── */
  const [peopleState, setPeopleState] = useState<PeopleState>(() =>
    sanitizePeopleState(load<unknown>('people', null, isPeopleStateLike))
  );
  useEffect(() => save('people', peopleState), [peopleState]);
  const [personSheet, setPersonSheet] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [homeMode, setHomeMode] = useState<'plans' | 'people'>('plans');
  // `?ref=CODE` from a paid member's invite link rides along until sign-in.
  const [pendingRef, setPendingRef] = useState<string>(() => {
    const fromUrl = new URLSearchParams(window.location.search).get('ref');
    return isRefCode(fromUrl) ? fromUrl : load('pendingRef', '', isRefCode);
  });
  useEffect(() => save('pendingRef', pendingRef), [pendingRef]);

  /* ── chrome ───────────────────────────────────────────────── */
  const [toast, setToast] = useState('');
  const [pricingOpen, setPricingOpen] = useState(false);

  const nextId = useRef(500);
  const toastTimer = useRef<number | undefined>(undefined);
  const buildTimer = useRef<number | undefined>(undefined);
  const scanTimer = useRef<number | undefined>(undefined);
  const apiTripIdRef = useRef<string | null>(null);
  const apiLiveRef = useRef(false);

  // The build runs on a timer, so it needs the spot list as of the moment it
  // finishes rather than the one captured when the button was tapped.
  const spotsRef = useRef(spots);
  useEffect(() => {
    spotsRef.current = spots;
  }, [spots]);
  useEffect(() => {
    apiTripIdRef.current = apiTripId;
  }, [apiTripId]);
  useEffect(() => {
    apiLiveRef.current = apiLive;
  }, [apiLive]);


  useEffect(
    () => () => {
      window.clearTimeout(toastTimer.current);
      window.clearTimeout(buildTimer.current);
      window.clearTimeout(scanTimer.current);
    },
    []
  );

  const say = useCallback((message: string) => {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 2200);
  }, []);

  // Launch-only: runs once for the URL the app was opened with.
  useEffect(() => {
    if (!sharedAtLaunch) return;
    window.history.replaceState(window.history.state, '', withoutShareParams(window.location.href));
    if (!onboarded) return; // kept in the scanner until onboarding is done
    setTab('trip');
    setTripView('map');
    say('Shared to Cohive — tap Scan to add it');
  }, []);

  /** Newest hive version this client has seen — its own writes stamp it, so only strangers' changes trigger a refresh. */
  const seenVersion = useRef<{ hiveId: string; version: number } | null>(null);
  useEffect(() => {
    onHiveSync((s) => {
      const cur = seenVersion.current;
      if (!cur || cur.hiveId !== s.hiveId || s.version > cur.version) seenVersion.current = { hiveId: s.hiveId, version: s.version };
    });
    return () => onHiveSync(null);
  }, []);

  /** Load (or, with `refresh`, silently re-sync) a trip and its hive from the API. */
  const hydrateFromApi = useCallback(async (tripId: string, opts: { refresh?: boolean } = {}) => {
    const data = await apiGetTrip(tripId);
    const refresh = Boolean(opts.refresh);
    setApiTripId(tripId);
    setApiLive(true);
    setCurrentTripId(tripId);
    setTripMeta({
      ...seed.trip,
      id: Number(data.trip.id) || seed.trip.id,
      key: tripId,
      hiveId: data.trip.hiveId,
      name: data.trip.name,
      city: data.trip.city,
      lat: data.trip.lat,
      lng: data.trip.lng,
      decide: sanitizeDecide(data.trip.decide),
    });
    setSpots(data.spots.map((s) => ({ ...s })));
    // Server member ids are ledger keys — keep them exactly.
    setMembers(data.members.map((m) => ({ id: m.id, name: m.name, color: m.color })));
    setFund((data.fund || []).map((f) => ({ ...f })));
    if (data.trip.expenses) setExpenses(data.trip.expenses.map((e) => ({ ...e })));
    if (!refresh) {
      setPlan(null);
      setInviteLinks({});
    }
    if (data.me) setMeId(data.me);
    if (data.trip.hiveId) {
      try {
        const h = await apiGetHive(data.trip.hiveId);
        setHive(h.hive);
        setNest(h.nest.map((n) => ({ ...n, reactions: { '💍': [...(n.reactions?.['💍'] || [])], '🪴': [...(n.reactions?.['🪴'] || [])] } })));
        setTable(h.table.map((t) => ({ ...t })));
        if (h.me) setMeId(h.me);
      } catch {
        // Trip screens still work; Nest/Table keep whatever was loaded.
      }
    }
    if (refresh) return;
    try {
      const profile = await apiMe();
      if (!data.me) setMeId(profile.user.id);
      applyProfile(profile);
    } catch {
      // Stay on the demo identity; money actions will simply be refused server-side.
    }
  }, []);

  /**
   * Live updates: while the API is live and the tab is visible, poll the hive's
   * change counter and re-sync when another member changed something.
   */
  useEffect(() => {
    if (!apiLive || !tripMeta.hiveId) return;
    const hiveId = tripMeta.hiveId;
    let busy = false;
    const tick = async () => {
      if (busy || document.visibilityState === 'hidden' || !apiTripIdRef.current) return;
      busy = true;
      const before = seenVersion.current;
      try {
        const remote = await apiHiveVersion(hiveId);
        if (before && before.hiveId === hiveId && remote.version > before.version) {
          // The poll response is itself stamped, so seenVersion already sits at
          // `remote`. If the re-sync fails, roll the watermark back so the next
          // tick retries instead of silently treating the change as seen.
          try {
            await hydrateFromApi(apiTripIdRef.current, { refresh: true });
          } catch (e) {
            seenVersion.current = before;
            throw e;
          }
          say('Your hive changed — synced');
        }
      } catch {
        // Offline blips are fine; the next tick retries.
      } finally {
        busy = false;
      }
    };
    const id = window.setInterval(tick, LIVE_POLL_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [apiLive, tripMeta.hiveId, hydrateFromApi, say]);

  /** The server's entitlement wins over whatever the demo sheet stored locally. */
  function applyProfile(p: { entitlement: { tier: PlanTier }; referralCode: string | null; payHandle?: string | null }) {
    if (isTier(p.entitlement.tier)) setPlanTier(p.entitlement.tier);
    if (p.referralCode) setRefCode(p.referralCode);
    if (p.payHandle !== undefined) setPayHandleState(p.payHandle || '');
  }

  const setPayHandle = useCallback(
    async (handle: string) => {
      const clean = handle.trim();
      if (clean && !/^(venmo|cashapp|paypal):[A-Za-z0-9_.$@-]{2,40}$/.test(clean)) {
        say('Use venmo:@name, cashapp:$tag or paypal:name');
        return false;
      }
      if (apiLiveRef.current) {
        try {
          applyProfile(await apiUpdateProfile({ payHandle: clean }));
        } catch {
          say('Could not save your payout handle');
          return false;
        }
      } else {
        setPayHandleState(clean);
        setMembers((prev) => prev.map((m) => (sameId(m.id, meId) ? { ...m, payHandle: clean || null } : m)));
      }
      say(clean ? 'Payout handle saved — settle-up links now point at you' : 'Payout handle cleared');
      return true;
    },
    [meId, say]
  );

  const signInWithMagic = useCallback(
    async (email: string, name?: string): Promise<'sent' | 'signed-in' | 'offline'> => {
      if (!(await apiHealthy())) return 'offline';
      try {
        const r = await apiMagicRequest(email, name, pendingRef || undefined);
        // The server holds the code with the magic link now; it's spent here.
        setPendingRef('');
        if (!r.devLink) return 'sent';
        // No mail provider on this host: the API hands the link straight back.
        const token = new URL(r.devLink).searchParams.get('token') || '';
        await apiMagicVerify(token);
        const { trips } = await apiListTrips();
        if (trips[0]) await hydrateFromApi(trips[0].id);
        return 'signed-in';
      } catch (e) {
        const code = e instanceof ApiError ? e.code : 'auth_failed';
        say(code === 'mail_not_configured' ? 'Email sign-in is not set up on this server yet' : 'Sign-in failed (' + code + ')');
        return 'offline';
      }
    },
    [hydrateFromApi, pendingRef, say]
  );

  const joinInvite = useCallback(
    async (code: string) => {
      if (!isInviteCode(code)) return;
      try {
        const r = await apiAcceptInvite(code);
        await hydrateFromApi(r.trip.id);
        setPendingInvite('');
        say(r.joined ? 'You joined ' + r.trip.name + ' 🐝' : 'You’re already in ' + r.trip.name);
      } catch (e) {
        const code2 = e instanceof ApiError ? e.code : 'network';
        if (code2 === 'invite_expired' || code2 === 'invite_used') say('That invite link has already been used');
        else if (code2 === 'invite_not_found') say('Invite not found');
        else if (code2 === 'unauthorized') return; // keep it pending until sign-in completes
        else say('Could not join (' + code2 + ')');
        if (code2 !== 'unauthorized' && code2 !== 'network') setPendingInvite('');
      }
    },
    [hydrateFromApi, say]
  );

  // Once a real session exists, redeem the pending invite.
  useEffect(() => {
    if (apiLive && pendingInvite) void joinInvite(pendingInvite);
  }, [apiLive, pendingInvite, joinInvite]);

  const inviteLinkFor = useCallback(
    async (memberId?: MemberId) => {
      const tripId = apiTripIdRef.current;
      if (!apiLiveRef.current || !tripId) {
        say('Invite links need a signed-in hive — email sign-in opens one');
        return null;
      }
      const key = memberId === undefined ? '*' : String(memberId);
      // Paid members' links carry their permanent referral code (10% when the invitee buys a plan).
      const withRef = (url: string) => {
        if (planTier === 'Free' || !isRefCode(refCode)) return url;
        try {
          const u = new URL(url);
          u.searchParams.set('ref', refCode);
          return u.toString();
        } catch {
          return url;
        }
      };
      if (inviteLinks[key]) return withRef(inviteLinks[key]);
      try {
        // A hive-wide link should admit the whole crew, not just the first tap.
        const { url } = await apiCreateInvite(tripId, memberId === undefined ? { maxUses: 50 } : { memberId });
        setInviteLinks((prev) => ({ ...prev, [key]: url }));
        return withRef(url);
      } catch (e) {
        say(e instanceof ApiError && e.code === 'already_joined' ? 'They already joined' : 'Could not create invite link');
        return null;
      }
    },
    [inviteLinks, planTier, refCode, say]
  );

  const deleteAccount = useCallback(async (opts: { keepPeople?: boolean } = {}) => {
    try {
      await apiDeleteAccount();
    } catch {
      say('Could not delete the account — try again');
      return;
    }
    // Everything about this person is gone server-side; start the app clean.
    save('pendingInvite', '');
    save('pendingRef', '');
    if (!opts.keepPeople) save('people', emptyPeopleState());
    window.location.assign(window.location.pathname + '?start=onboarding');
  }, [say]);

  // Resume a prior session when the API is up; otherwise stay on seed fixtures.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const healthy = await apiHealthy();
      if (cancelled || !healthy) return;
      const token = getApiToken();
      if (!token) {
        setApiLive(false);
        return;
      }
      try {
        const { trips } = await apiListTrips();
        if (cancelled || !trips.length) return;
        await hydrateFromApi(trips[0].id);
      } catch {
        if (!cancelled) setApiLive(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [hydrateFromApi]);

  const authenticate = useCallback(
    async (
      provider: 'apple' | 'google' | 'email' | 'phone',
      opts?: { name?: string; contact?: string }
    ) => {
      try {
        const healthy = await apiHealthy();
        if (!healthy) return;
        await apiDemoAuth(provider, opts);
        const { trips } = await apiListTrips();
        if (trips[0]) await hydrateFromApi(trips[0].id);
      } catch (e) {
        const code = e instanceof ApiError ? e.code : 'auth_failed';
        say('Sign-in unavailable (' + code + ') — continuing offline');
      }
    },
    [hydrateFromApi, say]
  );

  const acceptHandoff = useCallback(async () => {
    try {
      if (!(await apiHealthy())) return false;
      await apiCompleteHandoff();
      const { trips } = await apiListTrips();
      if (trips[0]) await hydrateFromApi(trips[0].id);
      return true;
    } catch (e) {
      const code = e instanceof ApiError ? e.code : 'auth_failed';
      say('Sign-in did not complete (' + code + ')');
      return false;
    }
  }, [hydrateFromApi, say]);

  const setTier = useCallback(
    (id: number, tier: Tier) => {
      const tripId = apiTripIdRef.current;
      if (apiLiveRef.current && tripId) {
        void (async () => {
          try {
            const current = spotsRef.current.find((s) => s.id === id);
            const nextTier = current?.tier === tier ? null : tier;
            const { spot } = await apiCastVote(tripId, id, nextTier);
            setSpots((prev) => prev.map((sp) => (sp.id === id ? { ...spot } : sp)));
            if (nextTier === 'must') {
              fireConfetti();
              say('Locked in as a must-do ★');
            }
          } catch (e) {
            say(e instanceof ApiError && e.code === 'forbidden' ? 'Not a hive member' : 'Vote failed');
          }
        })();
        return;
      }
      setSpots((prev) =>
        prev.map((sp) => {
          if (sp.id !== id) return sp;
          const clearing = sp.tier === tier;
          // Who voted what — so People can answer "who hasn't voted".
          const others = (sp.voters ?? []).filter((v) => !sameId(v.memberId, meId));
          return {
            ...sp,
            // Tapping the active tier clears it; the vote already cast stands.
            tier: clearing ? null : tier,
            votes: clearing ? sp.votes : sp.votes + 1,
            voters: clearing ? others : [...others, { memberId: meId, tier }],
          };
        })
      );
      if (tier === 'must') {
        fireConfetti();
        say('Locked in as a must-do ★');
      }
    },
    [meId, say]
  );

  /* ── decide: dates, per-person budget, vote-by (rules in engine/decide.ts) ── */
  const decide = useMemo(() => sanitizeDecide(tripMeta.decide), [tripMeta.decide]);
  const decideRef = useRef(decide);
  decideRef.current = decide;
  const decideAction = useCallback(
    async (action: DecideAction) => {
      const tripId = apiTripIdRef.current;
      if (apiLiveRef.current && tripId) {
        try {
          const res = await apiDecide(tripId, action);
          if (apiTripIdRef.current === tripId) setTripMeta((t) => ({ ...t, decide: sanitizeDecide(res.decide) }));
          return true;
        } catch (e) {
          say(e instanceof ApiError ? DECIDE_ERRORS[e.code] ?? 'Could not save that' : 'Could not save that');
          return false;
        }
      }
      const result = applyDecide(decideRef.current, action, meId, { newId: 'd' + nextId.current++, now: new Date() });
      if ('error' in result) {
        say(DECIDE_ERRORS[result.error] ?? 'Could not save that');
        return false;
      }
      decideRef.current = result.decide;
      setTripMeta((t) => ({ ...t, decide: result.decide }));
      return true;
    },
    [meId, say]
  );

  const addSpotFromScan = useCallback(
    (c: ScanCandidate, source: string) => {
      const tripId = apiTripIdRef.current;
      if (apiLiveRef.current && tripId) {
        void (async () => {
          try {
            const { spot } = await apiAddSpot(tripId, c, source);
            setSpots((prev) => [...prev, spot]);
            setAddedIds((prev) => appendAddedId(prev, c.name));
            setActivity((prev) =>
              prependActivity(prev, { who: 'You', what: 'imported ' + c.name, when: 'just now' })
            );
            say('Saved to ' + tripMeta.name);
          } catch {
            say('Could not save spot');
          }
        })();
        return;
      }
      setSpots((prev) => [
        ...prev,
        {
          id: nextId.current++,
          name: c.name,
          category: c.category,
          lat: c.lat,
          lng: c.lng,
          duration: c.duration || 60,
          cost: c.cost || 0,
          rating: 4,
          open: c.open ?? null,
          close: c.close ?? null,
          source,
          tier: null,
          votes: 0,
          note: c.matched === 'exact' ? '' : 'Confirmed from scan',
        },
      ]);
      setAddedIds((prev) => appendAddedId(prev, c.name));
      setActivity((prev) =>
        prependActivity(prev, { who: 'You', what: 'imported ' + c.name, when: 'just now' })
      );
      say('Saved to ' + tripMeta.name);
    },
    [say, tripMeta.name]
  );

  const scan = useCallback(() => {
    const cleaned = sanitizeImportText(scanText);
    if (!cleaned) {
      say('Paste a link or caption first');
      return;
    }
    setScanning(true);
    setScanResult(null);
    window.clearTimeout(scanTimer.current);

    const tripId = apiTripIdRef.current;
    if (apiLiveRef.current && tripId) {
      void (async () => {
        try {
          const result = await apiScan(tripId, cleaned);
          setScanResult({ source: result.source, candidates: result.candidates });
        } catch (e) {
          if (e instanceof ApiError && e.status === 429) {
            say('Scan limit reached — try again shortly');
          } else {
            say('Scan failed');
          }
        } finally {
          setScanning(false);
        }
      })();
      return;
    }

    scanTimer.current = window.setTimeout(() => {
      setScanResult(
        scanImport(cleaned, {
          city: tripMeta.city,
          lat: tripMeta.lat || seed.TOKYO_CENTER[0],
          lng: tripMeta.lng || seed.TOKYO_CENTER[1],
        })
      );
      setScanning(false);
    }, SCAN_MS);
  }, [scanText, say, tripMeta.city, tripMeta.lat, tripMeta.lng]);

  /* ── money: shared pot + splitting ────────────────────────── */
  const memberIds = useMemo(() => members.map((m) => m.id), [members]);
  const rankedDates = useMemo(() => rankDates(decide, memberIds), [decide, memberIds]);
  const budgetFlags = useMemo(() => budgetCheck(spots, decide.budgetPerPerson), [decide.budgetPerPerson, spots]);
  const datesAwaitingMe = useMemo(() => datesAwaiting(decide, meId), [decide, meId]);
  const ledger = useMemo(
    () => summarizeLedger(memberIds, expenses, fund, meId),
    [memberIds, expenses, fund, meId]
  );

  const nameOf = useCallback(
    (id: MemberId) => members.find((m) => sameId(m.id, id))?.name ?? 'Someone',
    [members]
  );

  const shortfallMessage = useCallback(
    (short: Array<{ memberId: MemberId; short: number }>) => {
      const first = short[0];
      const more = short.length > 1 ? ` (+${short.length - 1} more)` : '';
      return `${nameOf(first.memberId)} is $${money(first.short)} short of their share${more} — top up the pot first`;
    },
    [nameOf]
  );

  const envelopeMessage = (limit: number) =>
    limit > 0
      ? `You can take out up to $${money(limit)} — only what you put in`
      : 'Nothing of yours is in the pot — only what you put in can come out';

  const applyBooks = useCallback((p: { fund: FundEntry[]; expenses: Expense[] }) => {
    setFund(p.fund.map((f) => ({ ...f })));
    setExpenses(p.expenses.map((e) => ({ ...e })));
  }, []);

  const moneyError = useCallback(
    (e: unknown, fallback: string) => {
      if (!(e instanceof ApiError)) return fallback;
      if (e.code === 'forbidden') return 'Not a hive member';
      if (e.code === 'exceeds_envelope') return envelopeMessage(Number(e.data.withdrawable) || 0);
      if (e.code === 'pot_shortfall' && Array.isArray(e.data.shortfalls)) {
        return shortfallMessage(e.data.shortfalls as Array<{ memberId: MemberId; short: number }>);
      }
      return fallback;
    },
    [shortfallMessage]
  );

  const addExpense = useCallback(
    (label: string, amount: number, opts: ExpenseOpts = {}) => {
      if (!isValidAmount(amount)) {
        say('Enter a valid amount');
        return false;
      }
      const paidBy: Payer = opts.paidBy ?? meId;
      const chosen = (opts.splitWith ?? memberIds).filter((id) => memberIds.some((x) => sameId(x, id)));
      const draft: Expense = {
        id: nextId.current++,
        label,
        category: opts.category ?? 'other',
        amount,
        paidBy,
        splitWith: chosen.length ? chosen : memberIds,
      };
      if (paidBy === 'pot') {
        const short = potShortfalls(draft, memberIds, expenses, fund, meId);
        if (short.length) {
          say(shortfallMessage(short));
          return false;
        }
      }
      const settled = draft.category === SETTLEMENT_CATEGORY;
      const done = () => {
        say(settled ? 'Marked as settled' : 'Expense logged');
        setActivity((prev) =>
          prependActivity(prev, {
            who: 'You',
            what: settled ? 'settled up: ' + label : `logged ${label} · $${money(amount)}`,
            when: 'just now',
          })
        );
      };
      const tripId = apiTripIdRef.current;
      if (apiLiveRef.current && tripId) {
        void (async () => {
          try {
            applyBooks(
              await apiAddExpense(tripId, {
                label,
                amount,
                category: draft.category,
                paidBy,
                splitWith: draft.splitWith,
              })
            );
            done();
          } catch (e) {
            say(moneyError(e, 'Could not log expense'));
          }
        })();
        return true;
      }
      setExpenses((prev) => [...prev, draft]);
      done();
      return true;
    },
    [applyBooks, expenses, fund, meId, memberIds, moneyError, say, shortfallMessage]
  );

  const contribute = useCallback(
    (amount: number) => {
      if (!isValidAmount(amount)) {
        say('Enter a valid amount');
        return false;
      }
      const done = () => {
        say(`Added $${money(amount)} to the pot`);
        setActivity((prev) =>
          prependActivity(prev, { who: 'You', what: `added $${money(amount)} to the pot`, when: 'just now' })
        );
      };
      const tripId = apiTripIdRef.current;
      if (apiLiveRef.current && tripId) {
        void (async () => {
          try {
            applyBooks(await apiContribute(tripId, amount));
            done();
          } catch (e) {
            say(moneyError(e, 'Could not add to the pot'));
          }
        })();
        return true;
      }
      setFund((prev) => [
        ...prev,
        { id: nextId.current++, memberId: meId, kind: 'contribution', amount, at: new Date().toISOString() },
      ]);
      done();
      return true;
    },
    [applyBooks, meId, moneyError, say]
  );

  const withdraw = useCallback(
    (amount: number) => {
      if (!isValidAmount(amount)) {
        say('Enter a valid amount');
        return false;
      }
      // Client-side guard for instant feedback; the server re-checks when live.
      const limit = withdrawable(meId, memberIds, expenses, fund, meId);
      if (toCents(amount) > toCents(limit)) {
        say(envelopeMessage(limit));
        return false;
      }
      const done = () => {
        say(`Took $${money(amount)} out of the pot`);
        setActivity((prev) =>
          prependActivity(prev, { who: 'You', what: `took $${money(amount)} out of the pot`, when: 'just now' })
        );
      };
      const tripId = apiTripIdRef.current;
      if (apiLiveRef.current && tripId) {
        void (async () => {
          try {
            applyBooks(await apiWithdraw(tripId, amount));
            done();
          } catch (e) {
            say(moneyError(e, 'Could not take money out'));
          }
        })();
        return true;
      }
      setFund((prev) => [
        ...prev,
        { id: nextId.current++, memberId: meId, kind: 'withdrawal', amount, at: new Date().toISOString() },
      ]);
      done();
      return true;
    },
    [applyBooks, expenses, fund, meId, memberIds, moneyError, say]
  );

  const settle = useCallback(
    (t: Transfer) => {
      addExpense(`${nameOf(t.from)} paid ${nameOf(t.to)}`, t.amount, {
        category: SETTLEMENT_CATEGORY,
        paidBy: t.from,
        splitWith: [t.to],
      });
    },
    [addExpense, nameOf]
  );

  const voidExpense = useCallback(
    (expenseId: number) => {
      const target = expenses.find((e) => e.id === expenseId);
      if (!target || target.voidedAt) return false;
      const tripId = apiTripIdRef.current;
      if (apiLiveRef.current && tripId) {
        void (async () => {
          try {
            applyBooks(await apiVoidExpense(tripId, expenseId));
            say('Voided — the books recalculated');
          } catch (e) {
            say(moneyError(e, 'Could not void that expense'));
          }
        })();
        return true;
      }
      setExpenses((prev) => prev.map((e) => (e.id === expenseId ? { ...e, voidedAt: new Date().toISOString() } : e)));
      setActivity((prev) => prependActivity(prev, { who: 'You', what: 'voided ' + target.label, when: 'just now' }));
      say('Voided — the books recalculated');
      return true;
    },
    [applyBooks, expenses, moneyError, say]
  );

  const addMember = useCallback(
    (name: string) => {
      const tripId = apiTripIdRef.current;
      if (apiLiveRef.current && tripId) {
        void (async () => {
          try {
            const { member, url } = await apiAddMember(tripId, name);
            setMembers((prev) => [
              ...prev,
              {
                id: member.id, // server member id — must match the ledger keys
                name: member.name,
                color: member.color,
              },
            ]);
            if (url) setInviteLinks((prev) => ({ ...prev, [String(member.id)]: url }));
            setActivity((prev) =>
              prependActivity(prev, {
                who: 'You',
                what: 'invited ' + name + ' to the hive',
                when: 'just now',
              })
            );
            say(name + ' invited');
          } catch (e) {
            say(e instanceof ApiError && e.code === 'forbidden' ? 'Not a hive member' : 'Invite failed');
          }
        })();
        return;
      }
      // `invite-` ids mark a placeholder until they join — the same id stays theirs after.
      setMembers((prev) => [...prev, { id: 'invite-' + Date.now().toString(36) + (nextId.current++).toString(36), name, color: '#60A5FA' }]);
      setActivity((prev) =>
        prependActivity(prev, {
          who: 'You',
          what: 'invited ' + name + ' to the hive',
          when: 'just now',
        })
      );
      say(name + ' invited');
    },
    [say]
  );

  const toggleReaction = useCallback(
    (listingId: number, emoji: ReactionEmoji) => {
      if (apiLiveRef.current && hive.id !== 'seed-hive') {
        void (async () => {
          try {
            const { listing } = await apiReact(hive.id, listingId, emoji);
            setNest((prev) => prev.map((x) => (x.id === listingId ? { ...x, reactions: listing.reactions } : x)));
            if (listing.reactions[emoji].includes(String(meId))) fireConfetti();
          } catch {
            say('Could not save your reaction');
          }
        })();
        return;
      }
      const me = String(meId);
      let added = false;
      setNest((prev) =>
        prev.map((x) => {
          if (x.id !== listingId) return x;
          const mine = x.reactions[emoji].includes(me);
          added = !mine;
          return {
            ...x,
            reactions: { ...x.reactions, [emoji]: mine ? x.reactions[emoji].filter((p) => p !== me) : [...x.reactions[emoji], me] },
          };
        })
      );
      if (added) fireConfetti();
    },
    [hive.id, meId, say]
  );

  /* ── trips: switch + create ───────────────────────────────── */
  const stashCurrent = useCallback(() => {
    localTrips.current[currentTripId] = { trip: tripMeta, spots, expenses, fund, plan };
  }, [currentTripId, tripMeta, spots, expenses, fund, plan]);

  const switchTrip = useCallback(
    async (id: string) => {
      if (id === currentTripId) return;
      if (apiLiveRef.current) {
        try {
          await hydrateFromApi(id);
        } catch {
          say('Could not open that trip');
        }
        return;
      }
      stashCurrent();
      const next = localTrips.current[id];
      if (!next) return;
      setTripMeta(next.trip);
      setSpots(next.spots);
      setExpenses(next.expenses);
      setFund(next.fund);
      setPlan(next.plan);
      setCurrentTripId(id);
      say('Switched to ' + next.trip.name);
    },
    [currentTripId, hydrateFromApi, say, stashCurrent]
  );

  const createTrip = useCallback(
    async (name: string, city: string) => {
      const label = name.trim().slice(0, 80);
      if (!label) {
        say('Give the trip a name');
        return false;
      }
      if (apiLiveRef.current && hive.id !== 'seed-hive') {
        try {
          const { trip } = await apiCreateTrip(hive.id, { name: label, city: city.trim(), lat: tripMeta.lat, lng: tripMeta.lng });
          const h = await apiGetHive(hive.id);
          setHive(h.hive);
          await hydrateFromApi(trip.id);
          say('Trip created — ' + trip.name);
          return true;
        } catch (e) {
          if (e instanceof ApiError && e.code === 'trip_limit') {
            say('Free hives hold 3 trips — Cohive+ lifts the limit');
            setPricingOpen(true);
          } else say('Could not create the trip');
          return false;
        }
      }
      if (hive.trips.length >= 3) {
        say('Free hives hold 3 trips — Cohive+ lifts the limit');
        setPricingOpen(true);
        return false;
      }
      stashCurrent();
      const key = 'local-' + nextId.current++;
      const trip: Trip = {
        ...seed.trip,
        id: nextId.current++,
        key,
        hiveId: hive.id,
        name: label,
        city: city.trim() || seed.trip.city,
        startDate: new Date().toISOString().slice(0, 10),
        expenses: [],
        decide: emptyDecide(),
      };
      const summary: TripSummary = { id: key, name: trip.name, city: trip.city, country: trip.country, startDate: trip.startDate, days: trip.days, hiveId: hive.id };
      localTrips.current[key] = { trip, spots: [], expenses: [], fund: [], plan: null };
      setHive((h) => ({ ...h, trips: [...h.trips, summary] }));
      setTripMeta(trip);
      setSpots([]);
      setExpenses([]);
      setFund([]);
      setPlan(null);
      setCurrentTripId(key);
      setActivity((prev) => prependActivity(prev, { who: 'You', what: 'started a new trip: ' + label, when: 'just now' }));
      say('Trip created — ' + label);
      return true;
    },
    [hive.id, hive.trips.length, hydrateFromApi, say, stashCurrent, tripMeta.lat, tripMeta.lng]
  );

  /* ── Nest + Table ─────────────────────────────────────────── */
  const addListing = useCallback(
    async (input: { title: string; price: number; hood: string; beds?: number; baths?: number }) => {
      const title = input.title.trim();
      if (!title) {
        say('Give the listing a title');
        return false;
      }
      const base = { ...input, title, lat: seed.NYC_NEST_CENTER[0] + (Math.random() - 0.5) * 0.05, lng: seed.NYC_NEST_CENTER[1] + (Math.random() - 0.5) * 0.05 };
      if (apiLiveRef.current && hive.id !== 'seed-hive') {
        try {
          const { listing } = await apiAddListing(hive.id, base);
          setNest((prev) => [...prev, listing]);
          say('Listing saved to the hive');
          return true;
        } catch {
          say('Could not save the listing');
          return false;
        }
      }
      setNest((prev) => [
        ...prev,
        {
          id: nextId.current++,
          title,
          price: Math.max(0, Math.round(input.price || 0)),
          beds: input.beds || 1,
          baths: input.baths || 1,
          sqft: 0,
          hood: input.hood.trim(),
          lat: base.lat,
          lng: base.lng,
          source: 'saved',
          note: '',
          reactions: { '💍': [], '🪴': [] },
          tagged: null,
        },
      ]);
      say('Listing saved to the hive');
      return true;
    },
    [hive.id, say]
  );

  const addRestaurant = useCallback(
    async (input: { name: string; cuisine: string; hood: string; mood?: string }) => {
      const name = input.name.trim();
      if (!name) {
        say('Give the place a name');
        return false;
      }
      const base = { ...input, name, lat: seed.NYC_TABLE_CENTER[0] + (Math.random() - 0.5) * 0.04, lng: seed.NYC_TABLE_CENTER[1] + (Math.random() - 0.5) * 0.04 };
      if (apiLiveRef.current && hive.id !== 'seed-hive') {
        try {
          const { restaurant } = await apiAddRestaurant(hive.id, base);
          setTable((prev) => [...prev, restaurant]);
          say(name + ' added to the list');
          return true;
        } catch {
          say('Could not add the place');
          return false;
        }
      }
      setTable((prev) => [
        ...prev,
        { id: nextId.current++, name, cuisine: input.cuisine.trim() || 'Dinner', mood: input.mood?.trim() || 'Cozy', price: '$$', hood: input.hood.trim(), lat: base.lat, lng: base.lng, hours: '', tried: false, tier: 'maybe' },
      ]);
      say(name + ' added to the list');
      return true;
    },
    [hive.id, say]
  );

  const setTried = useCallback(
    (id: number, tried: boolean) => {
      setTable((prev) => prev.map((t) => (t.id === id ? { ...t, tried } : t)));
      if (apiLiveRef.current && hive.id !== 'seed-hive') {
        void apiUpdateRestaurant(hive.id, id, { tried }).catch(() => {
          setTable((prev) => prev.map((t) => (t.id === id ? { ...t, tried: !tried } : t)));
          say('Could not update — try again');
        });
      }
    },
    [hive.id, say]
  );

  const generate = useCallback(() => {
    if (building) return;
    setBuilding(true);
    setBuildStage(0);
    setPlan(null);

    let i = 0;
    const tick = () => {
      i++;
      if (i < BUILD_STAGES.length) {
        setBuildStage(i);
        buildTimer.current = window.setTimeout(tick, STAGE_MS);
      } else {
        setPlan(
          planTrip(spotsRef.current, {
            days: Math.max(1, Math.min(10, planDays)),
            pace,
            startHour: seed.trip.startHour,
            endHour: seed.trip.endHour,
          })
        );
        setBuilding(false);
        say('Itinerary ready — every must-do placed');
      }
    };
    buildTimer.current = window.setTimeout(tick, STAGE_MS);
  }, [building, planDays, pace, say]);

  const purchase = useCallback(
    (tier: PlanTier) => {
      setPricingOpen(false);
      if (apiLiveRef.current) {
        void (async () => {
          try {
            applyProfile(await apiDemoPurchase(tier));
            say(tier === 'Free' ? 'You’re on Free' : tier + ' active — your referral code is live (demo, nothing charged)');
          } catch (e) {
            const code = e instanceof ApiError ? e.code : 'network';
            say(code === 'billing_not_configured' ? 'Billing is not switched on for this server yet' : 'Could not change your plan');
          }
        })();
        return;
      }
      if (tier === 'Free') {
        setPlanTier('Free');
        say('You’re on Free');
        return;
      }
      setPlanTier(tier);
      // Permanent, non-expirable — generated once and never regenerated.
      setRefCode(
        (prev) => prev || 'MIKE-' + Math.random().toString(36).slice(2, 6).toUpperCase() + '10'
      );
      say(tier + ' active — your referral code is live (demo, nothing charged)');
    },
    [say]
  );

  const toggleLink = useCallback(
    (name: string) => {
      let connected = false;
      setLinked((prev) => {
        const on = prev.includes(name);
        connected = !on;
        return on ? prev.filter((x) => x !== name) : [...prev, name];
      });
      say(connected ? name + ' connected' : name + ' disconnected');
    },
    [say]
  );

  const replayOnboarding = useCallback(() => setOnboarded(false), []);

  /* ── people: derived index + device-only record ─────────────── */
  // Rows about an out-of-scope tab (Nest/Table in a trips-only build) never show.
  const visibleActivity = useMemo(() => activity.filter((a) => !a.area || tabInScope(a.area)), [activity]);

  const peopleSources = useMemo<PeopleSources>(() => {
    const trips: PeopleSources['trips'] = [
      { key: currentTripId, hiveId: hive.id, name: tripMeta.name, city: tripMeta.city, startDate: tripMeta.startDate, members, spots, expenses, fund },
    ];
    // Offline, the other trips of this hive live in the stash; live, only the open trip is loaded.
    if (!apiLive) {
      for (const t of hive.trips) {
        const stash = t.id === currentTripId ? null : localTrips.current[t.id];
        if (stash) trips.push({ key: t.id, hiveId: hive.id, name: stash.trip.name, city: stash.trip.city, startDate: stash.trip.startDate, members, spots: stash.spots, expenses: stash.expenses, fund: stash.fund });
      }
    }
    // Trips-only builds keep Nest/Table data out of People, so no fact points at a hidden tab.
    const inScope = LAUNCH_SCOPE === 'full';
    return { meIds: [meId], hives: [{ id: hive.id, name: hive.name, members, nest: inScope ? nest : [], table: inScope ? table : [] }], trips, activity: visibleActivity };
  }, [visibleActivity, apiLive, currentTripId, expenses, fund, hive.id, hive.name, hive.trips, meId, members, nest, spots, table, tripMeta]);

  const people = useMemo(() => buildPeopleIndex(peopleSources, peopleState, new Date()), [peopleSources, peopleState]);

  const peopleVocab = useMemo<QueryVocab>(
    () => ({
      trips: peopleSources.trips.map((t) => ({ key: t.key, name: t.name, city: t.city })),
      hives: peopleSources.hives.map((h) => ({ id: h.id, name: h.name })),
      votingTrips: peopleSources.trips.filter((t) => t.spots.some((sp) => (sp.voters ?? []).length > 0)).map((t) => t.key),
    }),
    [peopleSources]
  );

  const unvotedSpots = useMemo(
    () => spots.filter((sp) => (sp.voters ?? []).length > 0 && !(sp.voters ?? []).some((v) => sameId(v.memberId, meId))).length,
    [meId, spots]
  );

  const nudges = useMemo(
    () =>
      buildNudges(
        people,
        { meId, tripKey: currentTripId, unvotedSpots, datesAwaiting: datesAwaitingMe, voteBy: voteByState(decide.voteBy, new Date(), localTodayOf(new Date())) },
        peopleState.dismissed,
        new Date()
      ),
    [currentTripId, datesAwaitingMe, decide.voteBy, meId, people, peopleState.dismissed, unvotedSpots]
  );

  const personOf = useCallback((id: string) => people.people.find((p) => p.id === id), [people]);
  const personForMember = useCallback(
    (memberId: MemberId) => {
      const root = people.byAnchor['m:' + String(memberId)];
      return root ? people.people.find((p) => p.id === root) : undefined;
    },
    [people]
  );
  const openPerson = useCallback((id: string) => setPersonSheet(id), []);
  const closePerson = useCallback(() => setPersonSheet(null), []);

  const setPersonNote = useCallback((anchor: string, patch: { note?: string; howMet?: string }) => {
    if (!/^[mc]:[A-Za-z0-9_.-]{1,80}$/.test(anchor)) return;
    setPeopleState((prev) => {
      const cur = prev.notes[anchor] ?? { note: '', howMet: '', updatedAt: '' };
      const note = patch.note === undefined ? cur.note : sanitizeImportText(patch.note).slice(0, STATE_LIMITS.note);
      const howMet = patch.howMet === undefined ? cur.howMet : sanitizeImportText(patch.howMet).slice(0, STATE_LIMITS.howMet);
      const notes = { ...prev.notes };
      if (!note && !howMet) delete notes[anchor];
      else notes[anchor] = { note, howMet, updatedAt: new Date().toISOString() };
      // Keep the newest entries when the cap is hit.
      const keys = Object.keys(notes);
      if (keys.length > STATE_LIMITS.notes) {
        keys.sort((a, b) => notes[a].updatedAt.localeCompare(notes[b].updatedAt));
        for (const k of keys.slice(0, keys.length - STATE_LIMITS.notes)) delete notes[k];
      }
      return { ...prev, notes };
    });
  }, []);

  const importContacts = useCallback(
    (raw: string) => {
      const parsed = parseContacts(raw, new Date().toISOString());
      const merged = mergeContacts(peopleState.contacts, parsed.contacts);
      setPeopleState((prev) => ({ ...prev, contacts: mergeContacts(prev.contacts, parsed.contacts).contacts }));
      return { added: merged.added, updated: merged.updated, skipped: parsed.skipped + merged.dropped, truncated: parsed.truncated };
    },
    [peopleState.contacts]
  );

  const removeContact = useCallback((contactId: string) => {
    setPeopleState((prev) => {
      const notes = { ...prev.notes };
      delete notes['c:' + contactId];
      return {
        ...prev,
        notes,
        contacts: prev.contacts.filter((c) => c.id !== contactId),
        overrides: prev.overrides.filter((o) => o.a !== 'c:' + contactId && o.b !== 'c:' + contactId),
      };
    });
  }, []);

  const splitPeople = useCallback((a: string, b: string) => {
    if (a === b) return;
    setPeopleState((prev) => ({
      ...prev,
      overrides: [...prev.overrides.filter((o) => !((o.a === a && o.b === b) || (o.a === b && o.b === a))), { a, b, op: 'split' as const }].slice(-STATE_LIMITS.overrides),
    }));
  }, []);

  const dismissNudge = useCallback((id: string) => {
    setPeopleState((prev) =>
      prev.dismissed.includes(id) ? prev : { ...prev, dismissed: [...prev.dismissed, id].slice(-STATE_LIMITS.dismissed) }
    );
  }, []);

  const clearPeople = useCallback(() => {
    setPeopleState(emptyPeopleState());
    setPersonSheet(null);
  }, []);

  const finishOnboarding = useCallback(
    (hiveName?: string, invitees: string[] = []) => {
      setOnboarded(true);
      // The names typed on the invite step become real pending invites.
      // Signed in: real pending invites in the hive. Offline the hive is the demo
      // one, whose money is split across its members — so the names wait in
      // People on this phone instead, each one tap from an invite link.
      const names = [...new Set(invitees.map((n) => sanitizeImportText(n).slice(0, 40).trim()).filter(Boolean))].slice(0, 12);
      if (apiLiveRef.current) for (const n of names) addMember(n);
      else if (names.length) importContacts(names.join('\n'));
      if (hiveName !== undefined) say('Welcome to ' + (hiveName.trim() || 'your hive'));
    },
    [addMember, importContacts, say]
  );

  const value = useMemo<AppStore>(
    () => ({
      light,
      toggleTheme: () => setLight((v) => !v),
      onboarded,
      finishOnboarding,
      replayOnboarding,
      authenticate,
      acceptHandoff,
      signInWithMagic,
      deleteAccount,
      pendingInvite,
      joinInvite,
      inviteLinkFor,
      apiLive,
      tab,
      setTab,
      tripView,
      setTripView,
      hive,
      trips: hive.trips,
      currentTripId,
      switchTrip,
      createTrip,
      addListing,
      addRestaurant,
      setTried,
      trip: tripMeta,
      spots,
      expenses,
      members,
      fund,
      ledger,
      meId,
      activity: visibleActivity,
      nest,
      table,
      addedIds,
      setTier,
      decide,
      rankedDates,
      budgetFlags,
      datesAwaitingMe,
      decideAction,
      addSpotFromScan,
      addExpense,
      contribute,
      withdraw,
      settle,
      voidExpense,
      payHandle,
      setPayHandle,
      addMember,
      toggleReaction,
      scanText,
      setScanText,
      scanning,
      scanResult,
      scan,
      catFilter,
      setCatFilter,
      tableFilter,
      setTableFilter,
      expLabel,
      setExpLabel,
      expAmt,
      setExpAmt,
      planDays,
      setPlanDays,
      pace,
      setPace,
      plan,
      building,
      buildStage,
      buildStages: BUILD_STAGES,
      generate,
      planTier,
      refCode,
      linked,
      purchase,
      toggleLink,
      connectionsUnlocked: CONNECTIONS_TIERS.includes(planTier),
      bookingUnlocked: BOOKING_TIERS.includes(planTier),
      toast,
      say,
      pricingOpen,
      openPricing: () => setPricingOpen(true),
      closePricing: () => setPricingOpen(false),
      confetti: fireConfetti,
      people,
      peopleVocab,
      nudges,
      peopleState,
      personOf,
      personForMember,
      personSheet,
      importOpen,
      setImportOpen,
      openPerson,
      closePerson,
      setPersonNote,
      importContacts,
      removeContact,
      splitPeople,
      dismissNudge,
      clearPeople,
      homeMode,
      setHomeMode,
      unvotedSpots,
    }),
    [
      light, onboarded, finishOnboarding, replayOnboarding, authenticate, acceptHandoff, apiLive, tab, tripView,
      signInWithMagic, deleteAccount, pendingInvite, joinInvite, inviteLinkFor,
      tripMeta, spots, expenses, members, fund, ledger, meId, visibleActivity, nest, table, addedIds,
      hive, currentTripId, switchTrip, createTrip, addListing, addRestaurant, setTried,
      setTier, decide, rankedDates, budgetFlags, datesAwaitingMe, decideAction, addSpotFromScan, addExpense, contribute, withdraw, settle, voidExpense, payHandle, setPayHandle, addMember, toggleReaction,
      scanText, scanning, scanResult, scan,
      catFilter, tableFilter, expLabel, expAmt,
      planDays, pace, plan, building, buildStage, generate,
      planTier, refCode, linked, purchase, toggleLink,
      toast, say, pricingOpen,
      people, peopleVocab, nudges, peopleState, personOf, personForMember, personSheet, importOpen, openPerson, closePerson,
      setPersonNote, importContacts, removeContact, splitPeople, dismissNudge, clearPeople, homeMode, unvotedSpots,
    ]
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppStore {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useApp must be used inside <AppProvider>');
  return ctx;
}
