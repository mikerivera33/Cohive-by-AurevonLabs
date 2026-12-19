/**
 * The device-only People record (`cohive:people`): notes, how you met,
 * imported contacts, merge/split overrides and dismissed nudges.
 *
 * `sanitizePeopleState` salvages every valid entry from a damaged or
 * hand-edited blob instead of throwing the whole record away. This record
 * never goes to the API.
 */
import { CONTACT_LIMITS } from './contacts';
import { normEmail, normPhone } from './normalize';
import type { ImportedContact, PeopleOverride, PeopleState, Person, PersonalNote } from './types';

export const STATE_LIMITS = { notes: 500, note: 1000, howMet: 280, overrides: 200, dismissed: 200 } as const;

const ANCHOR_RE = /^[mc]:[A-Za-z0-9_.-]{1,80}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/;

export const emptyPeopleState = (): PeopleState => ({ v: 1, notes: {}, contacts: [], overrides: [], dismissed: [] });

const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length <= max ? v : null);

function cleanContact(v: unknown): ImportedContact | null {
  if (!v || typeof v !== 'object') return null;
  const c = v as Record<string, unknown>;
  const id = str(c.id, 40);
  const name = str(c.name, CONTACT_LIMITS.name);
  if (!id || !/^[A-Za-z0-9_-]+$/.test(id) || !name || !name.trim()) return null;
  const list = (x: unknown, ok: (s: string) => boolean, max: number) =>
    Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string' && s.length <= max && ok(s)).slice(0, CONTACT_LIMITS.perField) : [];
  return {
    id,
    name,
    emails: list(c.emails, (s) => normEmail(s) === s, CONTACT_LIMITS.email),
    phones: list(c.phones, (s) => /^[+\d\s().-]+$/.test(s) && Boolean(normPhone(s)), CONTACT_LIMITS.phone),
    org: str(c.org, CONTACT_LIMITS.org) ?? '',
    city: str(c.city, CONTACT_LIMITS.city) ?? '',
    importedAt: typeof c.importedAt === 'string' && ISO_RE.test(c.importedAt) ? c.importedAt : '1970-01-01T00:00:00.000Z',
  };
}

function cleanNote(v: unknown): PersonalNote | null {
  if (!v || typeof v !== 'object') return null;
  const n = v as Record<string, unknown>;
  const note = str(n.note, STATE_LIMITS.note) ?? '';
  const howMet = str(n.howMet, STATE_LIMITS.howMet) ?? '';
  if (!note && !howMet) return null;
  return { note, howMet, updatedAt: typeof n.updatedAt === 'string' && ISO_RE.test(n.updatedAt) ? n.updatedAt : '1970-01-01T00:00:00.000Z' };
}

export function sanitizePeopleState(raw: unknown): PeopleState {
  const out = emptyPeopleState();
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Record<string, unknown>;
  if (r.v !== 1) return out;

  if (r.notes && typeof r.notes === 'object' && !Array.isArray(r.notes)) {
    for (const [k, v] of Object.entries(r.notes as Record<string, unknown>)) {
      if (Object.keys(out.notes).length >= STATE_LIMITS.notes) break;
      if (!ANCHOR_RE.test(k)) continue;
      const n = cleanNote(v);
      if (n) out.notes[k] = n;
    }
  }
  if (Array.isArray(r.contacts)) {
    const ids = new Set<string>();
    for (const v of r.contacts) {
      if (out.contacts.length >= CONTACT_LIMITS.stored) break;
      const c = cleanContact(v);
      if (c && !ids.has(c.id)) {
        ids.add(c.id);
        out.contacts.push(c);
      }
    }
  }
  if (Array.isArray(r.overrides)) {
    for (const v of r.overrides) {
      if (out.overrides.length >= STATE_LIMITS.overrides) break;
      const o = v as Partial<PeopleOverride> | null;
      if (o && typeof o.a === 'string' && typeof o.b === 'string' && ANCHOR_RE.test(o.a) && ANCHOR_RE.test(o.b) && o.a !== o.b && (o.op === 'merge' || o.op === 'split')) {
        out.overrides.push({ a: o.a, b: o.b, op: o.op });
      }
    }
  }
  if (Array.isArray(r.dismissed)) {
    out.dismissed = r.dismissed.filter((d): d is string => typeof d === 'string' && d.length <= 160).slice(-STATE_LIMITS.dismissed);
  }
  return out;
}

/** Type guard for `load()`: anything object-shaped is accepted and then salvaged. */
export const isPeopleStateLike = (v: unknown): v is PeopleState => Boolean(v) && typeof v === 'object';

export interface ShareOptions {
  /** Shared hive and trip names. Default on. */
  plans: boolean;
  /** Sender's display name for the sign-off. */
  from?: string;
  /** Hive invite link to append, when there is one. */
  link?: string | null;
  hiveNames?: Record<string, string>;
  tripNames?: Record<string, string>;
}

/**
 * The person card a user previews and sends themselves. Always the name; the
 * shared plans only when chosen. Notes, how-you-met, emails and phone numbers
 * are never included — there is no option for them.
 */
export function projectForShare(person: Person, opts: ShareOptions): string {
  const lines = [person.name];
  if (opts.plans) {
    const hives = person.hiveIds.map((h) => opts.hiveNames?.[h]).filter(Boolean);
    const trips = person.tripKeys.map((t) => opts.tripNames?.[t]).filter(Boolean);
    const plans = [...new Set([...hives, ...trips])];
    if (plans.length) lines.push('Planning together on Cohive: ' + plans.join(', '));
  }
  if (opts.link) lines.push(opts.link);
  if (opts.from) lines.push('— ' + opts.from);
  return lines.join('\n');
}
