import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';

import { copyText } from '../../lib/clipboard';
import { money } from '../../lib/money';
import { payLinkFor } from '../../lib/payLinks';
import { press } from '../../lib/styles';
import { useApp } from '../../store/AppStore';
import { projectForShare } from '../../engine/people/state';
import type { Person, PersonFact } from '../../engine/people/types';
import type { MemberId } from '../../types';
import { Sheet } from '../Sheet';
import { HexAvatar } from './HexAvatar';
import { WHAT_WE_PLAN } from '../../lib/launchScope';

const memberIdOf = (anchor: string): MemberId => {
  const raw = anchor.slice(2);
  return /^\d+$/.test(raw) ? Number(raw) : raw;
};

const SUB: CSSProperties = { fontSize: 12, color: 'var(--soft)', margin: 0, lineHeight: 1.5 };
const ROW_BTN: CSSProperties = { padding: '10px 14px', color: 'var(--honey)', flex: '1 1 auto' };

function FactRow({ f }: { f: PersonFact }) {
  return (
    <li className="listRow" style={{ alignItems: 'flex-start', gap: 10 }}>
      <span style={{ flex: 1, minWidth: 0, color: 'var(--ink)' }}>{f.text}</span>
      <span className={'srcChip' + (f.origin === 'device' ? ' srcChip--device' : '')}>{f.origin === 'device' ? 'Only on this phone' : 'From your hive'}</span>
    </li>
  );
}

/** Everything you share with one person, the money between you in words, and what to do next. */
export function PersonSheet() {
  const app = useApp();
  const { personSheet, closePerson, personOf } = app;
  const person = personSheet ? personOf(personSheet) : undefined;
  // A person can vanish under the sheet (removed, split): close instead of showing nothing.
  useEffect(() => {
    if (personSheet && !person) closePerson();
  }, [closePerson, person, personSheet]);

  return (
    <Sheet open={Boolean(person)} onClose={closePerson} label={person ? person.name : 'Person'} closeLabel="Close person" z={55}>
      {person ? <PersonBody key={person.id} person={person} /> : null}
    </Sheet>
  );
}

function PersonBody({ person }: { person: Person }) {
  const {
    apiLive, closePerson, currentTripId, hive, inviteLinkFor, ledger, meId, members, peopleState, removeContact,
    say, setHomeMode, setPersonNote, setTab, settle, splitPeople, trip,
  } = useApp();

  // Private notes live on an anchor; edit the one that already holds them.
  const noteAnchor = person.anchors.find((a) => peopleState.notes[a]) ?? person.id;
  const [howMet, setHowMet] = useState(person.howMet);
  const [note, setNote] = useState(person.note);
  const [withPlans, setWithPlans] = useState(true);

  const memberAnchors = person.anchors.filter((a) => a.startsWith('m:'));
  const contactAnchors = person.anchors.filter((a) => a.startsWith('c:'));
  const memberId = memberAnchors.length ? memberIdOf(memberAnchors[0]) : null;
  const member = memberId === null ? undefined : members.find((m) => String(m.id) === String(memberId));

  /* Money on the open trip — the transfers the settle-up screen shows. */
  const youOwe = ledger.transfers.filter((t) => String(t.from) === String(meId) && memberAnchors.includes('m:' + String(t.to)));
  const theyOwe = ledger.transfers.filter((t) => String(t.to) === String(meId) && memberAnchors.includes('m:' + String(t.from)));
  const elsewhere = person.facts.filter((f) => (f.kind === 'owes_me' || f.kind === 'i_owe') && f.ref.tripKey !== currentTripId);

  const facts = person.facts.filter((f) => f.kind !== 'note' && f.kind !== 'owes_me' && f.kind !== 'i_owe');
  const subtitle = person.pending
    ? 'Invited · hasn’t joined yet'
    : person.contactOnly
      ? [person.org, person.city].filter(Boolean).join(' · ') || 'Only on this phone'
      : person.hiveIds.length
        ? `In ${person.hiveIds.length === 1 ? hive.name : person.hiveIds.length + ' hives'}`
        : '';

  const card = useMemo(
    () =>
      projectForShare(person, {
        plans: withPlans,
        from: members.find((m) => String(m.id) === String(meId))?.name,
        hiveNames: { [hive.id]: hive.name },
        tripNames: Object.fromEntries(hive.trips.map((t) => [t.id, t.name])),
      }),
    [hive.id, hive.name, hive.trips, meId, members, person, withPlans]
  );

  const saveNotes = () => {
    if (howMet !== person.howMet || note !== person.note) setPersonNote(noteAnchor, { howMet, note });
  };

  const sendInvite = async () => {
    if (apiLive && member) {
      const url = await inviteLinkFor(member.id);
      if (url) say((await copyText(url)) ? `Invite link copied — send it to ${person.name}` : url);
      return;
    }
    const text = `Join me in ${hive.name} on Cohive — ${WHAT_WE_PLAN} in one shared hive. ${window.location.origin}`;
    say((await copyText(text)) ? 'Invite copied — paste it to ' + person.name : text);
  };

  const shareCard = async () => {
    const nav = navigator as Navigator & { share?: (d: { text: string }) => Promise<void> };
    if (nav.share) {
      try {
        await nav.share({ text: card });
        return;
      } catch {
        // cancelled or unavailable — fall back to copy
      }
    }
    say((await copyText(card)) ? 'Card copied' : 'Could not copy the card');
  };

  const planSomething = () => {
    closePerson();
    setHomeMode('plans');
    setTab('home');
    say('Name a trip — then invite ' + person.name);
    window.setTimeout(() => document.getElementById('new-trip-name')?.focus(), 450);
  };

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 16 }}>
        <HexAvatar name={person.name} color={person.color} size={72} />
        <div style={{ minWidth: 0 }}>
          <h2 className="grot" style={{ fontWeight: 700, fontSize: 23, letterSpacing: '-.02em', margin: '0 0 4px', overflowWrap: 'anywhere' }}>
            {person.name}
          </h2>
          {subtitle ? <p style={SUB}>{subtitle}</p> : null}
        </div>
      </div>

      {youOwe.length || theyOwe.length || elsewhere.length ? (
        <section aria-label="Money" className="panelCard" style={{ padding: '14px 16px', marginBottom: 16, borderRadius: 24 }}>
          {youOwe.map((t) => {
            const link = payLinkFor(member?.payHandle, t.amount, `Cohive · ${trip.name}`);
            return (
              <div key={'o' + String(t.to)}>
                <p style={{ margin: '0 0 10px', fontSize: 14 }}>
                  You owe {person.name} <b className="grot">${money(t.amount)}</b> for {trip.name}.
                </p>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {link ? (
                    <a className="press ctaBtn" href={link.href} target="_blank" rel="noopener noreferrer" style={{ ...press(0.97), display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '0 16px', fontSize: 11, textDecoration: 'none', flex: '1 1 auto' }}>
                      Pay via {link.app}
                    </a>
                  ) : null}
                  <button type="button" className="press ghostBtn" onClick={() => settle(t)} style={{ ...press(0.97), ...ROW_BTN }}>
                    Mark as paid
                  </button>
                </div>
              </div>
            );
          })}
          {theyOwe.map((t) => (
            <div key={'i' + String(t.from)} style={{ marginTop: youOwe.length ? 12 : 0 }}>
              <p style={{ margin: '0 0 10px', fontSize: 14 }}>
                {person.name} owes you <b className="grot">${money(t.amount)}</b> for {trip.name}.
              </p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="press ghostBtn"
                  onClick={async () => say((await copyText(`Hey ${person.name} — your Cohive share for ${trip.name} is $${money(t.amount)}.`)) ? 'Reminder copied' : 'Could not copy')}
                  style={{ ...press(0.97), ...ROW_BTN }}
                >
                  Copy a reminder
                </button>
                <button type="button" className="press ghostBtn" onClick={() => settle(t)} style={{ ...press(0.97), ...ROW_BTN }}>
                  Mark as paid
                </button>
              </div>
            </div>
          ))}
          {elsewhere.map((f) => (
            <p key={f.id} style={{ ...SUB, marginTop: 8 }}>
              {f.kind === 'i_owe' ? `You owe ${person.name} ${f.text.replace(/^You owe them /, '')}` : f.text} — open that trip to settle.
            </p>
          ))}
        </section>
      ) : null}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 18 }}>
        {person.pending || person.contactOnly ? (
          <button type="button" className="press ghostBtn" onClick={() => void sendInvite()} style={{ ...press(0.97), ...ROW_BTN }}>
            {person.pending && apiLive ? 'Send invite link' : 'Copy an invite'}
          </button>
        ) : null}
        {!person.contactOnly ? (
          <button type="button" className="press ghostBtn" onClick={planSomething} style={{ ...press(0.97), ...ROW_BTN }}>
            Plan something
          </button>
        ) : null}
      </div>

      {facts.length ? (
        <section aria-labelledby="person-facts">
          <h3 id="person-facts" className="sectionTitle" style={{ margin: '0 0 2px' }}>
            What you share
          </h3>
          <ul style={{ listStyle: 'none', margin: '0 0 18px', padding: 0 }}>
            {facts.map((f) => (
              <FactRow key={f.id} f={f} />
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="person-private">
        <h3 id="person-private" className="sectionTitle" style={{ margin: '0 0 10px' }}>
          Private · only on this phone
        </h3>
        <label htmlFor="person-howmet" style={{ ...SUB, display: 'block', marginBottom: 6 }}>
          How you met
        </label>
        <input id="person-howmet" value={howMet} maxLength={280} onChange={(e) => setHowMet(e.target.value)} onBlur={saveNotes} placeholder="e.g. College roommates" style={{ width: '100%', marginBottom: 10 }} />
        <label htmlFor="person-note" style={{ ...SUB, display: 'block', marginBottom: 6 }}>
          Note
        </label>
        <textarea id="person-note" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} onBlur={saveNotes} rows={3} placeholder="Vegetarian, hates early flights…" style={{ width: '100%', resize: 'vertical' }} />
        <p style={{ ...SUB, margin: '6px 0 18px' }}>Never shared — not with your hive, not on a card.</p>
      </section>

      <section aria-labelledby="person-share">
        <h3 id="person-share" className="sectionTitle" style={{ margin: '0 0 10px' }}>
          Share {person.name}
        </h3>
        <label style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, fontSize: 13.5, cursor: 'pointer' }}>
          <input type="checkbox" checked={withPlans} onChange={(e) => setWithPlans(e.target.checked)} style={{ width: 20, height: 20, accentColor: 'var(--honey)' }} />
          Include the plans you share
        </label>
        <pre
          aria-label="Card preview"
          style={{ whiteSpace: 'pre-wrap', fontFamily: "'Outfit', system-ui, sans-serif", fontSize: 13, background: 'var(--panelS)', border: '1px solid var(--line)', borderRadius: 18, padding: '12px 14px', margin: '6px 0 10px', color: 'var(--ink)' }}
        >
          {card}
        </pre>
        <button type="button" className="press ghostBtn" onClick={() => void shareCard()} style={{ ...press(0.97), width: '100%', color: 'var(--honey)' }}>
          Send card
        </button>
        <p style={{ ...SUB, margin: '6px 0 18px' }}>Notes and contact details are never included.</p>
      </section>

      {person.anchors.length > 1 || contactAnchors.length ? (
        <section aria-labelledby="person-manage">
          <h3 id="person-manage" className="sectionTitle" style={{ margin: '0 0 6px' }}>
            Manage
          </h3>
          {person.anchors.length > 1
            ? person.anchors
                .filter((a) => a !== person.id)
                .map((a) => (
                  <button
                    key={a}
                    type="button"
                    className="press listRow"
                    onClick={() => {
                      splitPeople(person.id, a);
                      say('Kept apart — they won’t be merged again');
                    }}
                    style={{ ...press(0.98), width: '100%', background: 'none', border: 'none', borderBottom: '1px solid var(--line)', color: 'var(--ink)', cursor: 'pointer', textAlign: 'left', minHeight: 48 }}
                  >
                    These are different people ({a.startsWith('c:') ? 'a contact' : 'a hive member'}) — separate them
                  </button>
                ))
            : null}
          {contactAnchors.map((a) => (
            <button
              key={'rm' + a}
              type="button"
              className="press listRow"
              onClick={() => {
                if (window.confirm(`Remove ${person.name}’s contact details from this phone?`)) {
                  removeContact(a.slice(2));
                  say('Removed from this phone');
                }
              }}
              style={{ ...press(0.98), width: '100%', background: 'none', border: 'none', borderBottom: '1px solid var(--line)', color: 'var(--soft)', cursor: 'pointer', textAlign: 'left', minHeight: 48 }}
            >
              Remove contact from this phone
            </button>
          ))}
        </section>
      ) : null}
    </>
  );
}
