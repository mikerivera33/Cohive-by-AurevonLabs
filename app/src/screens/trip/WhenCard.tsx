import { useState } from 'react';
import type { CSSProperties } from 'react';

import { localTodayOf, rangeLabel, voteByState } from '../../engine/decide';
import { press } from '../../lib/styles';
import { useApp } from '../../store/AppStore';

const card: CSSProperties = {
  background: 'var(--panel)',
  border: '1px solid var(--lineB)',
  borderRadius: 28,
  padding: '14px 16px',
  marginBottom: 14,
};

const smallButton = (on: boolean): CSSProperties => ({
  ...press(0.95),
  background: on ? 'var(--grad)' : 'transparent',
  border: on ? 'none' : '1px solid var(--lineB)',
  color: on ? 'var(--onGrad)' : 'var(--soft)',
  boxShadow: on ? 'var(--glow)' : 'none',
  borderRadius: 999,
  minHeight: 44,
  minWidth: 44,
  padding: '8px 14px',
  fontWeight: 600,
  fontSize: 11,
  letterSpacing: '.04em',
  cursor: 'pointer',
  whiteSpace: 'nowrap',
});

const linkButton: CSSProperties = {
  ...press(0.97),
  background: 'none',
  border: 'none',
  color: 'var(--honey)',
  fontWeight: 600,
  fontSize: 12,
  minHeight: 44,
  padding: '0 4px',
  cursor: 'pointer',
};

const fieldLabel: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, color: 'var(--soft)', flex: '1 1 120px' };

/**
 * "When?" — the trip's date poll. Members propose ranges, mark the ones they
 * can make, and the list ranks itself; a vote-by date closes the round.
 */
export function WhenCard() {
  const { rankedDates, decide, decideAction, meId, members, datesAwaitingMe } = useApp();
  const [proposing, setProposing] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [editingVoteBy, setEditingVoteBy] = useState(false);
  const [voteByDraft, setVoteByDraft] = useState('');

  const now = new Date();
  const today = localTodayOf(now);
  const me = String(meId);
  const memberCount = members.length;
  const nameOf = (id: string) => (id === me ? 'You' : members.find((m) => String(m.id) === id)?.name ?? 'Someone');
  const deadline = voteByState(decide.voteBy, now, today);

  const onPropose = async () => {
    if (await decideAction({ type: 'propose_dates', start: from, end: to || from })) {
      setFrom('');
      setTo('');
      setProposing(false);
    }
  };

  const onVoteBy = async (date: string | null) => {
    if (await decideAction({ type: 'set_vote_by', date })) setEditingVoteBy(false);
  };

  return (
    <section aria-labelledby="when-heading" style={card}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <h2 id="when-heading" className="grot" style={{ margin: 0, fontSize: 16, flex: 1 }}>
          When?
          {datesAwaitingMe > 0 && (
            <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 600, color: 'var(--honey)' }}>
              {datesAwaitingMe} to answer
            </span>
          )}
        </h2>
        {!editingVoteBy && (
          <button
            className="press"
            onClick={() => {
              setVoteByDraft(decide.voteBy ?? '');
              setEditingVoteBy(true);
            }}
            style={linkButton}
            aria-label={deadline ? `${deadline.label}. Change the vote-by date` : 'Set a vote-by date'}
          >
            {deadline ? deadline.label : 'Set vote-by'}
          </button>
        )}
      </div>

      {editingVoteBy && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap', marginTop: 8 }}>
          <label style={fieldLabel}>
            Vote by
            <input type="date" value={voteByDraft} min={today} onChange={(e) => setVoteByDraft(e.target.value)} />
          </label>
          <button className="press grot" onClick={() => void onVoteBy(voteByDraft || null)} style={smallButton(true)}>
            Save
          </button>
          {decide.voteBy && (
            <button className="press grot" onClick={() => void onVoteBy(null)} style={smallButton(false)}>
              Clear
            </button>
          )}
          <button className="press grot" onClick={() => setEditingVoteBy(false)} style={smallButton(false)}>
            Cancel
          </button>
        </div>
      )}

      {rankedDates.length === 0 && !proposing && (
        <p style={{ fontSize: 12.5, color: 'var(--soft)', margin: '8px 0 0' }}>No dates yet.</p>
      )}

      <ul style={{ listStyle: 'none', margin: '6px 0 0', padding: 0 }} aria-label="Date options">
        {rankedDates.map((d) => {
          const label = rangeLabel(d.start, d.end);
          const mine = (decide.dateVotes[d.id] ?? []).includes(me);
          return (
            <li
              key={d.id}
              style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0', borderTop: '1px solid var(--line)' }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <b className="grot" style={{ fontSize: 14 }}>
                  {label}
                </b>
                <div style={{ fontSize: 11, color: 'var(--soft)', marginTop: 2 }}>
                  {d.everyone ? (
                    <span style={{ color: 'var(--ink)', fontWeight: 600 }}>✓ Everyone can make it</span>
                  ) : (
                    `${d.yes.length} of ${memberCount} can make it`
                  )}
                  {d.by === me ? ' · your idea' : ` · from ${nameOf(d.by)}`}
                </div>
              </div>
              {d.by === me && (
                <button
                  className="press"
                  onClick={() => void decideAction({ type: 'withdraw_dates', id: d.id })}
                  style={{ ...smallButton(false), padding: '8px 10px' }}
                  aria-label={`Remove ${label}`}
                >
                  ✕
                </button>
              )}
              <button
                className="press grot"
                onClick={() => void decideAction({ type: 'toggle_date', id: d.id })}
                aria-pressed={mine}
                aria-label={`I can make ${label}`}
                style={smallButton(mine)}
              >
                {mine ? 'I’m in' : 'Can make it?'}
              </button>
            </li>
          );
        })}
      </ul>

      {proposing ? (
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap', marginTop: 8 }}>
          <label style={fieldLabel}>
            From
            <input type="date" value={from} min={today} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label style={fieldLabel}>
            To
            <input type="date" value={to} min={from || today} onChange={(e) => setTo(e.target.value)} />
          </label>
          <button className="press grot" onClick={() => void onPropose()} style={{ ...smallButton(true), opacity: from ? 1 : 0.5 }} disabled={!from}>
            Add
          </button>
          <button className="press grot" onClick={() => setProposing(false)} style={smallButton(false)}>
            Cancel
          </button>
        </div>
      ) : (
        <button className="press" onClick={() => setProposing(true)} style={{ ...linkButton, marginTop: 4 }}>
          + Suggest dates
        </button>
      )}
    </section>
  );
}
