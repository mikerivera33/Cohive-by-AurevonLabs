import { useDeferredValue, useMemo, useState } from 'react';

import { chipStyle, press } from '../../lib/styles';
import { useApp } from '../../store/AppStore';
import { ASK_CHIPS, askPeople } from '../../engine/people/query';
import type { QueryHit } from '../../engine/people/types';
import { HexAvatar } from './HexAvatar';

/** One line under a name: why they matched, or who they are to you. */
function subline(hit: QueryHit): string {
  const p = hit.person;
  if (hit.because[0]) return hit.because[0].text + (hit.because.length > 1 ? ` · +${hit.because.length - 1} more` : '');
  if (p.pending) return 'Hasn’t joined yet';
  if (p.contactOnly) return [p.org, p.city].filter(Boolean).join(' · ') || 'Only on this phone';
  const member = p.facts.find((f) => f.kind === 'member_of');
  return member ? member.text : p.facts[0]?.text ?? '';
}

/** Hive → People: ask in plain words who you know, then open anyone. */
export function PeopleView() {
  const { people, peopleVocab, openPerson, setImportOpen } = useApp();
  const [ask, setAsk] = useState('');
  const deferred = useDeferredValue(ask);

  const result = useMemo(() => askPeople(people, deferred, peopleVocab, new Date()), [people, deferred, peopleVocab]);
  const asking = deferred.trim().length > 0;

  return (
    <section aria-label="People">
      <form
        role="search"
        className="askBar"
        onSubmit={(e) => e.preventDefault()}
        style={{ marginBottom: 10 }}
      >
        <span aria-hidden className="hex" style={{ width: 14, height: 14, background: 'var(--honey)', opacity: 0.85, flexShrink: 0 }} />
        <input
          type="search"
          value={ask}
          onChange={(e) => setAsk(e.target.value.slice(0, 200))}
          placeholder="Ask who you know — e.g. who’s going to Tokyo"
          aria-label="Ask who you know"
          enterKeyHint="search"
        />
        {ask ? (
          <button
            type="button"
            className="press"
            onClick={() => setAsk('')}
            aria-label="Clear question"
            style={{ ...press(0.9), minWidth: 44, minHeight: 44, border: 'none', background: 'none', color: 'var(--soft)', cursor: 'pointer', fontSize: 16 }}
          >
            ×
          </button>
        ) : null}
      </form>

      <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 4, marginBottom: 12 }}>
        {ASK_CHIPS.map((c) => {
          const on = ask === c.text;
          return (
            <button
              key={c.label}
              type="button"
              className="press"
              aria-pressed={on}
              onClick={() => setAsk(on ? '' : c.text)}
              style={{ ...chipStyle(on), ...press(0.95), whiteSpace: 'nowrap', flexShrink: 0 }}
            >
              {c.label}
            </button>
          );
        })}
      </div>

      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', margin: '0 0 4px' }}>
        <p aria-live="polite" style={{ fontSize: 12, color: 'var(--soft)', margin: 0 }}>
          {asking ? result.summary : people.people.length ? `${result.summary} in your hive` : 'No one here yet'}
        </p>
        <button
          type="button"
          className="press grot"
          onClick={() => setImportOpen(true)}
          style={{ ...press(0.96), minHeight: 44, border: 'none', background: 'none', color: 'var(--honey)', fontWeight: 700, fontSize: 11, letterSpacing: '.08em', textTransform: 'uppercase', cursor: 'pointer', padding: '0 2px' }}
        >
          + Add people
        </button>
      </div>

      {result.hits.length ? (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {result.hits.map((hit, i) => (
            <li key={hit.person.id} style={{ animation: asking ? 'cvfade .16s ease both' : 'cvrise .42s var(--ease-spring) both', animationDelay: asking ? '0ms' : Math.min(i, 8) * 40 + 'ms' }}>
              <button
                type="button"
                className="press listRow"
                onClick={() => openPerson(hit.person.id)}
                style={{ ...press(0.98), width: '100%', textAlign: 'left', background: 'none', border: 'none', borderBottom: '1px solid var(--line)', color: 'var(--ink)', cursor: 'pointer', minHeight: 56, fontFamily: "'Outfit', system-ui, sans-serif" }}
              >
                <HexAvatar name={hit.person.name} color={hit.person.color} size={32} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <b className="grot" style={{ display: 'block', fontSize: 14.5, fontWeight: 600 }}>
                    {hit.person.name}
                  </b>
                  <span style={{ display: 'block', fontSize: 12, color: 'var(--soft)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {subline(hit)}
                  </span>
                </span>
                {hit.person.pending ? <span className="srcChip">Invited</span> : hit.person.contactOnly ? <span className="srcChip srcChip--device">This phone</span> : null}
                <span aria-hidden style={{ color: 'var(--soft)' }}>
                  ›
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p style={{ fontSize: 13, color: 'var(--soft)', margin: '14px 0', lineHeight: 1.55 }}>
          {asking ? 'Nobody matches that yet. Try a name, a trip, a city, or a company.' : 'Invite someone to a hive, or add people from your contacts.'}
        </p>
      )}

    </section>
  );
}
