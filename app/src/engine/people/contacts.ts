/**
 * Contact import — paste a vCard, a CSV export (Google, Outlook, Apple) or
 * plain lines like "Maya Chen <maya@example.com>".
 *
 * Imported people stay on this device. Nobody is notified, invited or
 * matched against Cohive accounts. Structure is split first (lines, vCard
 * unfolding, CSV cells), then each field is sanitized and capped; photos,
 * birthdays, addresses, notes and X-* properties are dropped.
 */
import { sanitizeImportText } from '../../lib/sanitize';
import { normEmail, normName, normPhone } from './normalize';
import type { ImportedContact } from './types';

export const CONTACT_LIMITS = {
  pasteChars: 256 * 1024,
  perImport: 500,
  stored: 500,
  name: 80,
  org: 80,
  city: 80,
  email: 254,
  phone: 32,
  perField: 3,
} as const;

export interface ParseResult {
  contacts: ImportedContact[];
  /** Rows that had nothing usable (no name and no email). */
  skipped: number;
  /** True when the paste or the row count was over the cap and got cut. */
  truncated: boolean;
}

const EMAIL_RE = /[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[A-Za-z]{2,}/g;
const PHONE_RE = /\+?\d[\d\s().-]{5,}\d/g;

const clip = (s: string, n: number) => sanitizeImportText(s).slice(0, n).trim();
const cleanPhone = (s: string) => s.replace(/[^+\d\s().-]/g, '').replace(/\s+/g, ' ').trim().slice(0, CONTACT_LIMITS.phone);

function hashId(s: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0;
  for (let i = 0; i < s.length; i++) {
    h1 = Math.imul(h1 ^ s.charCodeAt(i), 16777619) >>> 0;
    h2 = (h2 * 31 + s.charCodeAt(i)) >>> 0;
  }
  return 'k' + h1.toString(36) + h2.toString(36);
}

interface Draft {
  name: string;
  emails: string[];
  phones: string[];
  org: string;
  city: string;
}

function finish(d: Draft, importedAt: string): ImportedContact | null {
  const emails = [...new Set(d.emails.map(normEmail).filter(Boolean))].slice(0, CONTACT_LIMITS.perField);
  const phones: string[] = [];
  const seenPhone = new Set<string>();
  for (const p of d.phones) {
    const c = cleanPhone(p);
    const k = normPhone(c);
    if (!k || seenPhone.has(k)) continue;
    seenPhone.add(k);
    phones.push(c);
    if (phones.length >= CONTACT_LIMITS.perField) break;
  }
  let name = clip(d.name.replace(/[<>]/g, ' '), CONTACT_LIMITS.name);
  if (!normName(name) && emails[0]) name = clip(emails[0].split('@')[0].replace(/[._-]+/g, ' '), CONTACT_LIMITS.name);
  if (!normName(name)) return null;
  const key = normName(name) + '|' + (emails[0] || normPhone(phones[0] || ''));
  return {
    id: hashId(key),
    name,
    emails,
    phones,
    org: clip(d.org, CONTACT_LIMITS.org),
    city: clip(d.city, CONTACT_LIMITS.city),
    importedAt,
  };
}

/* ── vCard ─────────────────────────────────────────────────────── */

function parseVCards(text: string): Draft[] {
  // Unfold RFC 6350 continuation lines (a line starting with space/tab continues the previous one).
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const out: Draft[] = [];
  let cur: Draft | null = null;
  let nField = '';
  for (const line of lines) {
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const head = line.slice(0, idx).toUpperCase();
    const value = line.slice(idx + 1).replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\n/gi, ' ');
    const prop = head.split(';')[0].replace(/^ITEM\d+\./, '');
    if (prop === 'BEGIN' && value.trim().toUpperCase() === 'VCARD') {
      cur = { name: '', emails: [], phones: [], org: '', city: '' };
      nField = '';
    } else if (prop === 'END' && cur) {
      if (!cur.name && nField) {
        const [last = '', first = ''] = nField.split(';');
        cur.name = `${first} ${last}`.trim();
      }
      out.push(cur);
      cur = null;
    } else if (cur) {
      if (prop === 'FN') cur.name = value;
      else if (prop === 'N') nField = value;
      else if (prop === 'EMAIL') cur.emails.push(value);
      else if (prop === 'TEL') cur.phones.push(value.replace(/^tel:/i, ''));
      else if (prop === 'ORG') cur.org = value.split(';')[0];
      // PHOTO, BDAY, ADR, NOTE, X-* and everything else: dropped on purpose.
    }
  }
  return out;
}

/* ── CSV ───────────────────────────────────────────────────────── */

function splitCsvLine(line: string, sep: string): string[] {
  const cells: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) {
      cells.push(cell);
      cell = '';
    } else cell += ch;
  }
  cells.push(cell);
  return cells.map((c) => c.trim());
}

function parseCsv(lines: string[], sep: string): Draft[] | null {
  if (lines[0].includes('@')) return null; // a data row, not a header
  const header = splitCsvLine(lines[0], sep).map((h) => h.toLowerCase());
  const col = (re: RegExp, not?: RegExp) => header.map((h, i) => (re.test(h) && !(not && not.test(h)) ? i : -1)).filter((i) => i >= 0);
  const nameCols = col(/^(name|full name|display name|contact name)$/);
  const firstCols = col(/first|given/);
  const lastCols = col(/last|family|surname/);
  const emailCols = col(/e-?mail/, /type|label/);
  const phoneCols = col(/phone|mobile|tel|cell/, /type|label/);
  const orgCols = col(/org|company/, /title|type|label|department|job/);
  const cityCols = col(/city|locality/);
  if (!nameCols.length && !firstCols.length && !emailCols.length) return null; // no header — treat as lines
  return lines.slice(1).map((line) => {
    const c = splitCsvLine(line, sep);
    const pick = (cols: number[]) => cols.map((i) => c[i] || '').filter(Boolean);
    const name = pick(nameCols)[0] || [pick(firstCols)[0], pick(lastCols)[0]].filter(Boolean).join(' ');
    return { name, emails: pick(emailCols), phones: pick(phoneCols), org: pick(orgCols)[0] || '', city: pick(cityCols)[0] || '' };
  });
}

/* ── plain lines ───────────────────────────────────────────────── */

function parseLine(line: string): Draft {
  const emails = line.match(EMAIL_RE) ?? [];
  let rest = line.replace(EMAIL_RE, ' ');
  const phones = rest.match(PHONE_RE) ?? [];
  rest = rest.replace(PHONE_RE, ' ');
  const parts = rest.split(/[,;\t|]/).map((s) => s.replace(/[<>()"]/g, ' ').trim()).filter(Boolean);
  return { name: parts[0] || '', emails, phones, org: parts[1] || '', city: parts[2] || '' };
}

export function parseContacts(raw: unknown, importedAt: string): ParseResult {
  if (typeof raw !== 'string') return { contacts: [], skipped: 0, truncated: false };
  let truncated = raw.length > CONTACT_LIMITS.pasteChars;
  const text = raw.slice(0, CONTACT_LIMITS.pasteChars);

  let drafts: Draft[];
  if (/BEGIN:VCARD/i.test(text)) drafts = parseVCards(text);
  else {
    const lines = text.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean);
    const sep = lines[0]?.includes('\t') ? '\t' : lines[0]?.includes(';') && !lines[0].includes(',') ? ';' : ',';
    drafts = (lines.length > 1 && parseCsv(lines, sep)) || lines.map(parseLine);
  }

  const contacts: ImportedContact[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (const d of drafts) {
    const c = finish(d, importedAt);
    if (!c) {
      skipped++;
      continue;
    }
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    contacts.push(c);
    if (contacts.length >= CONTACT_LIMITS.perImport) {
      truncated = truncated || drafts.length > contacts.length + skipped;
      break;
    }
  }
  return { contacts, skipped, truncated };
}

/**
 * Merge an import into the stored list. Idempotent: importing the same paste
 * twice changes nothing. A shared email or phone, or the same id, merges the
 * two records (missing fields fill in); the stored total is capped.
 */
export function mergeContacts(existing: readonly ImportedContact[], incoming: readonly ImportedContact[]): { contacts: ImportedContact[]; added: number; updated: number; dropped: number } {
  const out = existing.map((c) => ({ ...c, emails: [...c.emails], phones: [...c.phones] }));
  let added = 0;
  let updated = 0;
  let dropped = 0;
  for (const inc of incoming) {
    const keys = new Set([...inc.emails.map((e) => 'e:' + normEmail(e)), ...inc.phones.map((p) => 'p:' + normPhone(p))]);
    const hit = out.find(
      (c) => c.id === inc.id || c.emails.some((e) => keys.has('e:' + normEmail(e))) || c.phones.some((p) => keys.has('p:' + normPhone(p)))
    );
    if (hit) {
      const before = JSON.stringify(hit);
      const emails = [...new Set([...hit.emails, ...inc.emails])].slice(0, CONTACT_LIMITS.perField);
      const phoneKeys = new Set(hit.phones.map(normPhone));
      const phones = [...hit.phones, ...inc.phones.filter((p) => !phoneKeys.has(normPhone(p)))].slice(0, CONTACT_LIMITS.perField);
      Object.assign(hit, { emails, phones, org: hit.org || inc.org, city: hit.city || inc.city });
      if (JSON.stringify(hit) !== before) updated++;
    } else if (out.length >= CONTACT_LIMITS.stored) {
      dropped++;
    } else {
      out.push({ ...inc, emails: [...inc.emails], phones: [...inc.phones] });
      added++;
    }
  }
  return { contacts: out, added, updated, dropped };
}
