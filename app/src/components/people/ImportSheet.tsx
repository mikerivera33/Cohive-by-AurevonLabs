import { useState } from 'react';

import { press } from '../../lib/styles';
import { useApp } from '../../store/AppStore';
import { CONTACT_LIMITS } from '../../engine/people/contacts';
import { Sheet } from '../Sheet';

interface PickedContact {
  name?: string[];
  email?: string[];
  tel?: string[];
}
interface ContactsManager {
  select: (props: string[], opts: { multiple: boolean }) => Promise<PickedContact[]>;
}

/** The Contact Picker API (Android Chrome, some WebViews). Feature-detected; never asked for until tapped. */
const contactPicker = (): ContactsManager | null => {
  const nav = navigator as Navigator & { contacts?: ContactsManager };
  return nav.contacts && typeof nav.contacts.select === 'function' ? nav.contacts : null;
};

/** One line per picked contact, in the format the importer already reads. */
const toLines = (picked: PickedContact[]): string =>
  picked
    .map((c) => [c.name?.[0] ?? '', ...(c.email ?? []).slice(0, 3), ...(c.tel ?? []).slice(0, 3)].filter(Boolean).join(', '))
    .filter(Boolean)
    .join('\n');

export function ImportSheet() {
  const { importContacts, say, importOpen: open, setImportOpen } = useApp();
  const onClose = () => setImportOpen(false);
  const [text, setText] = useState('');
  const picker = contactPicker();

  const finish = (raw: string) => {
    const r = importContacts(raw);
    const parts = [`${r.added} added`];
    if (r.updated) parts.push(`${r.updated} updated`);
    if (r.skipped) parts.push(`${r.skipped} skipped`);
    say((r.truncated ? 'Imported the first ' + CONTACT_LIMITS.perImport + ' — ' : '') + parts.join(' · '));
    if (r.added || r.updated) {
      setText('');
      onClose();
    }
  };

  const pick = async () => {
    if (!picker) return;
    try {
      const picked = await picker.select(['name', 'email', 'tel'], { multiple: true });
      if (picked.length) finish(toLines(picked));
    } catch {
      say('Contacts weren’t shared');
    }
  };

  const readFile = (file: File | undefined) => {
    if (!file) return;
    if (file.size > CONTACT_LIMITS.pasteChars) {
      say('That file is over 256 KB — export fewer contacts');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => finish(String(reader.result ?? ''));
    reader.onerror = () => say('Could not read that file');
    reader.readAsText(file);
  };

  return (
    <Sheet open={open} onClose={onClose} label="Add people" closeLabel="Close add people" z={60}>
      <h2 className="grot" style={{ fontWeight: 700, fontSize: 23, letterSpacing: '-.02em', margin: '0 0 4px' }}>
        Add your people.
      </h2>
      <p style={{ fontSize: 12.5, color: 'var(--soft)', margin: '0 0 16px', lineHeight: 1.5 }}>
        Nobody is notified. Stays on this phone. People don’t move to a new phone.
      </p>

      {picker ? (
        <button type="button" className="press ctaBtn" onClick={() => void pick()} style={{ ...press(0.98), width: '100%', marginBottom: 14, fontSize: 12 }}>
          Find your people
        </button>
      ) : null}

      <label htmlFor="people-paste" className="sectionTitle" style={{ display: 'block', margin: '0 0 8px' }}>
        Paste names, a CSV or vCard
      </label>
      <textarea
        id="people-paste"
        value={text}
        onChange={(e) => setText(e.target.value.slice(0, CONTACT_LIMITS.pasteChars))}
        placeholder={'Maya Chen <maya@example.com>\nPriya Shah, priya@stripe.com, Stripe, Austin'}
        rows={5}
        style={{ width: '100%', resize: 'vertical', fontSize: 13 }}
      />
      <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
        <button
          type="button"
          className={'press ' + (picker ? 'ghostBtn' : 'ctaBtn')}
          onClick={() => finish(text)}
          disabled={!text.trim()}
          style={{ ...press(0.97), flex: '1 1 140px', ...(picker ? { color: 'var(--honey)' } : { fontSize: 11.5 }), opacity: text.trim() ? 1 : 0.6, cursor: text.trim() ? 'pointer' : 'default' }}
        >
          Add from paste
        </button>
        <label className="press ghostBtn" style={{ ...press(0.97), flex: '1 1 140px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
          Choose a file
          <input type="file" accept=".vcf,.csv,.txt,text/vcard,text/csv,text/plain" className="sr-only" onChange={(e) => { readFile(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
      </div>
      <p style={{ fontSize: 11.5, color: 'var(--soft)', margin: '14px 0 0', lineHeight: 1.55 }}>
        We keep a name, up to 3 emails and phone numbers, company and city — photos, birthdays, addresses and notes are left out. Up to {CONTACT_LIMITS.stored} people. Remove them any time in You → People &amp; privacy.
      </p>
    </Sheet>
  );
}
