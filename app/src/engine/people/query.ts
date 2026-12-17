/**
 * "Ask your hive" — a plain-language query parser with no model behind it.
 *
 * `parseQuery` is total: any string (including emoji floods and empty input)
 * returns a valid `PeopleQuery`, and anything it doesn't recognise becomes a
 * free-text search over names, cities, companies, notes and facts.
 */
import { DAY_MS, normText } from './normalize';
import type { PeopleIndex, PeopleQuery, PersonFact, QueryHit, QueryResult } from './types';

export interface QueryVocab {
  trips: Array<{ key: string; name: string; city: string }>;
  hives: Array<{ id: string; name: string }>;
  /** Trips whose spots carry per-member voters — "hasn't voted" is only knowable there. */
  votingTrips: string[];
}

/** The five suggestion chips shown under the Ask bar. */
export const ASK_CHIPS: Array<{ label: string; text: string }> = [
  { label: 'Who owes me', text: 'who owes me' },
  { label: 'Who I owe', text: 'who do i owe' },
  { label: 'Hasn’t voted', text: 'who hasn’t voted' },
  { label: 'Not joined yet', text: 'who hasn’t joined' },
  { label: 'Quiet lately', text: 'who’s been quiet lately' },
];

const MAX_INPUT = 200;

function tierOf(s: string | undefined): 'must' | 'maybe' | 'iftime' | null {
  if (!s) return null;
  if (s.startsWith('must')) return 'must';
  if (s.startsWith('maybe')) return 'maybe';
  if (s.startsWith('if')) return 'iftime';
  return null;
}

function daysOf(t: string): number {
  const m = t.match(/(\d{1,3})\s*(day|week|month|year)/);
  if (!m) return 60;
  const n = Math.max(1, Number(m[1]));
  const mult = m[2] === 'week' ? 7 : m[2] === 'month' ? 30 : m[2] === 'year' ? 365 : 1;
  return Math.min(n * mult, 3650);
}

/** Strip question scaffolding: "who's going on the tokyo trip?" → "tokyo". */
function subject(t: string, keepNoun = false): string {
  const core = t
    .replace(/^(show me|find|list|who do i know|who('s| is| are)?|anyone|people|everyone)\s*/g, '')
    .replace(/^(going|coming|planning|traveling|travelling|been|is|are|was|were)\s+/g, '')
    .replace(/^(on|to|in|at|for|from|with|into)\s+/g, '')
    .replace(/^(the|my|our)\s+/g, '')
    .replace(/\s+(this|next|last)\s+(week|weekend|month|year)$/g, '')
    .replace(/\s+(today|tonight|now|lately|recently)$/g, '')
    .trim();
  return keepNoun ? core : core.replace(/\s+(trip|hive|crew|group)$/g, '').trim();
}

export function parseQuery(raw: unknown, vocab: QueryVocab): PeopleQuery {
  const t = normText(typeof raw === 'string' ? raw.slice(0, MAX_INPUT) : '');
  if (!t || /^(who|all|everyone|people|anyone)$/.test(t)) return { kind: 'all' };

  if (/\b(i owe|do i owe|i still owe|pay back|who i owe|owe them)\b/.test(t)) return { kind: 'i_owe' };
  if (/\b(owes? me|owed|owes|still owe me|pay me)\b/.test(t)) return { kind: 'owes_me' };
  if (/\b(hasn'?t|haven'?t|has not|have not|didn'?t|did not|not yet|not|never|still to|needs? to)\s*(yet\s+)?vot/.test(t) || /\bno votes?\b/.test(t))
    return { kind: 'not_voted' };
  if (/\b(not|hasn'?t|haven'?t|never|yet to)\s*(yet\s+)?(joined|join|signed up|accepted)\b/.test(t) || /\b(pending|not joined|invited)\b/.test(t))
    return { kind: 'not_joined' };
  if (/\b(quiet|lately|in a while|a while|long time|reach out|catch up|stale|haven'?t (planned|seen|talked)|been a while)\b/.test(t))
    return { kind: 'stale', days: daysOf(t) };

  const vote = t.match(/\bvoted?\s*(must|maybe|if ?time)?(?:\s+(?:on|for)\s+(?:the\s+)?(.+))?$/);
  if (vote) return { kind: 'voted', tier: tierOf(vote[1]), spot: (vote[2] || '').trim() };

  const react = t.match(/(💍|🪴|\bring\b|\bplant\b|\breacted\b|\breaction\b|\bloves?\b)(?:.*?\b(?:to|on)\b\s+(?:the\s+)?(.+))?/u);
  if (react && /💍|🪴|ring|plant|react/u.test(react[1])) {
    const emoji = react[1] === '💍' || react[1] === 'ring' ? '💍' : react[1] === '🪴' || react[1] === 'plant' ? '🪴' : null;
    return { kind: 'reacted', emoji, listing: (react[2] || '').trim() };
  }

  const s = subject(t);
  const whole = subject(t, true);
  if (s) {
    // Exact names first (hive by its full name, then trip, then hive), then
    // partial — so "tokyo crew" is the hive, not the trip to Tokyo.
    const namedHive = vocab.hives.find((x) => normText(x.name) === whole);
    if (namedHive) return { kind: 'in_hive', hiveId: namedHive.id, label: namedHive.name };
    const exactTrip = vocab.trips.find((x) => normText(x.name) === s || normText(x.city) === s);
    if (exactTrip) return { kind: 'on_trip', tripKey: exactTrip.key, label: exactTrip.name };
    const exactHive = vocab.hives.find((x) => normText(x.name) === s);
    if (exactHive) return { kind: 'in_hive', hiveId: exactHive.id, label: exactHive.name };
    if (s.length >= 3) {
      const trip = vocab.trips.find((x) => normText(x.name).includes(s) || normText(x.city).includes(s));
      if (trip) return { kind: 'on_trip', tripKey: trip.key, label: trip.name };
      const hive = vocab.hives.find((x) => normText(x.name).includes(s));
      if (hive) return { kind: 'in_hive', hiveId: hive.id, label: hive.name };
    }
  }
  return { kind: 'text', text: s || t };
}

const plural = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;

export function runQuery(index: PeopleIndex, q: PeopleQuery, vocab: QueryVocab, now: Date): QueryResult {
  const hits: QueryHit[] = [];
  const nowMs = now.getTime();
  const of = (facts: PersonFact[], pred: (f: PersonFact) => boolean) => facts.filter(pred);

  for (const person of index.people) {
    const f = person.facts;
    let because: PersonFact[] | null = null;
    switch (q.kind) {
      case 'all':
        because = [];
        break;
      case 'owes_me':
        if (person.netCents > 0) because = of(f, (x) => x.kind === 'owes_me');
        break;
      case 'i_owe':
        if (person.netCents < 0) because = of(f, (x) => x.kind === 'i_owe');
        break;
      case 'not_joined':
        if (person.pending) because = of(f, (x) => x.kind === 'pending_invite');
        break;
      case 'not_voted': {
        if (person.pending || person.contactOnly) break;
        const voted = new Set(of(f, (x) => x.kind === 'voted').map((x) => x.ref.tripKey));
        const open = of(f, (x) => x.kind === 'on_trip' && vocab.votingTrips.includes(x.ref.tripKey as string) && !voted.has(x.ref.tripKey));
        if (open.length) because = open;
        break;
      }
      case 'stale': {
        if (person.pending) break;
        const upcoming = f.some((x) => x.kind === 'on_trip' && !x.at);
        if (upcoming) break;
        const last = person.lastTogether ? Date.parse(person.lastTogether) : null;
        if (last === null || nowMs - last > q.days * DAY_MS) {
          because = of(f, (x) => (x.kind === 'on_trip' || x.kind === 'contributed') && x.at === person.lastTogether).slice(0, 1);
        }
        break;
      }
      case 'voted': {
        const spot = normText(q.spot);
        const m = of(f, (x) => x.kind === 'voted' && (!q.tier || x.value === q.tier) && (!spot || normText(x.ref.label).includes(spot)));
        if (m.length) because = m;
        break;
      }
      case 'reacted': {
        const listing = normText(q.listing);
        const m = of(f, (x) => x.kind === 'reacted' && (!q.emoji || x.value === q.emoji) && (!listing || normText(x.ref.label).includes(listing)));
        if (m.length) because = m;
        break;
      }
      case 'on_trip': {
        const m = of(f, (x) => x.kind === 'on_trip' && x.ref.tripKey === q.tripKey);
        if (m.length) because = m;
        break;
      }
      case 'in_hive': {
        const m = of(f, (x) => x.kind === 'member_of' && x.ref.hiveId === q.hiveId);
        if (m.length) because = m;
        break;
      }
      case 'text': {
        const needle = normText(q.text);
        if (!needle) break;
        const terms = needle.split(' ').filter((w) => w.length > 1 || /\p{Extended_Pictographic}/u.test(w));
        if (!terms.length) break;
        const hay = (s: string) => normText(s);
        const nameHit = terms.every((w) => hay(person.name).includes(w));
        const m = of(f, (x) => terms.every((w) => hay(x.text).includes(w)));
        const fieldHit = terms.every((w) => hay([person.org, person.city, person.note, person.howMet, ...person.emails].join(' ')).includes(w));
        if (nameHit || m.length || fieldHit) because = m;
        break;
      }
    }
    if (because) hits.push({ person, because });
  }
  if (q.kind === 'owes_me' || q.kind === 'i_owe') hits.sort((a, b) => Math.abs(b.person.netCents) - Math.abs(a.person.netCents) || (a.person.id < b.person.id ? -1 : 1));
  return { query: q, hits, summary: plural(hits.length) };
}

/** Convenience: parse + run. */
export function askPeople(index: PeopleIndex, text: string, vocab: QueryVocab, now: Date): QueryResult {
  return runQuery(index, parseQuery(text, vocab), vocab, now);
}
