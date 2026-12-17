import { useEffect, useRef, useState } from 'react';

import { press } from '../../lib/styles';
import { useApp } from '../../store/AppStore';
import type { Nudge } from '../../engine/people/types';
import { HexAvatar } from './HexAvatar';

/** At most this many cards — the rest wait until one is handled. */
const MAX_CARDS = 3;
const LEAVE_MS = 240;

/**
 * "For you" — what changed with your people and the one thing to do about it.
 * Hidden entirely when there's nothing to do.
 */
export function ForYou() {
  const { nudges, dismissNudge, openPerson, personOf, setTab, setTripView } = useApp();
  const [leaving, setLeaving] = useState<string[]>([]);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  const shown = nudges.slice(0, MAX_CARDS);
  if (!shown.length) return null;

  const notNow = (id: string) => {
    setLeaving((prev) => [...prev, id]);
    timers.current.push(
      window.setTimeout(() => {
        dismissNudge(id);
        setLeaving((prev) => prev.filter((x) => x !== id));
      }, LEAVE_MS)
    );
  };

  const act = (n: Nudge) => {
    if (n.action === 'vote') {
      setTripView('spots');
      setTab('trip');
      return;
    }
    if (n.personId) openPerson(n.personId);
  };

  return (
    <section aria-labelledby="for-you-title" style={{ marginBottom: 18 }}>
      <h2 id="for-you-title" className="sectionTitle" style={{ margin: '0 0 10px' }}>
        For you
      </h2>
      {shown.map((n, i) => {
        const person = n.personId ? personOf(n.personId) : undefined;
        return (
          <div
            key={n.id}
            className={'nudgeCard' + (leaving.includes(n.id) ? ' is-leaving' : '')}
            style={{ animationDelay: Math.min(i, 8) * 40 + 'ms' }}
          >
            {person ? (
              <HexAvatar name={person.name} color={person.color} size={32} />
            ) : (
              <span aria-hidden className="hex" style={{ width: 32, height: 32, flexShrink: 0, background: 'var(--honey)', opacity: 0.9 }} />
            )}
            <span style={{ flex: 1, minWidth: 0, fontSize: 13.5, lineHeight: 1.35 }}>{n.text}</span>
            <button
              type="button"
              className="press ghostBtn"
              onClick={() => act(n)}
              aria-label={n.actionLabel + ' — ' + n.text}
              style={{ ...press(0.96), color: 'var(--honey)', padding: '10px 14px', whiteSpace: 'nowrap' }}
            >
              {n.actionLabel}
            </button>
            <button
              type="button"
              className="press"
              onClick={() => notNow(n.id)}
              aria-label={'Not now — ' + n.text}
              style={{
                ...press(0.92),
                minWidth: 44,
                minHeight: 44,
                border: 'none',
                background: 'none',
                color: 'var(--soft)',
                fontSize: 11,
                fontFamily: "'Space Grotesk', system-ui, sans-serif",
                fontWeight: 600,
                cursor: 'pointer',
                padding: '0 4px',
              }}
            >
              Not now
            </button>
          </div>
        );
      })}
    </section>
  );
}
