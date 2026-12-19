import { useState } from 'react';

import { copyText } from '../../lib/clipboard';
import { memberDot, press } from '../../lib/styles';
import { useApp } from '../../store/AppStore';
import { PersonName } from '../../components/people/PersonName';
import type { MemberId } from '../../types';

const isPlaceholder = (id: MemberId) => String(id).startsWith('invite-');

export function CrewView() {
  const { members, activity, addMember, apiLive, inviteLinkFor, say } = useApp();
  const [newMember, setNewMember] = useState('');

  const shareInvite = async (memberId?: MemberId) => {
    const url = await inviteLinkFor(memberId);
    if (!url) return;
    say((await copyText(url)) ? 'Invite link copied — send it to them' : url);
  };

  const onAdd = () => {
    const n = newMember.trim();
    if (!n) return;
    addMember(n);
    setNewMember('');
  };

  return (
    <>
      <p style={{ fontSize: 13, color: 'var(--soft)', margin: '0 0 14px', lineHeight: 1.55 }}>
        Everyone saves; everyone votes in tiers. The concierge treats{' '}
        <b style={{ color: 'var(--honey)' }}>Must</b> as a promise,{' '}
        <b style={{ color: 'var(--ink)' }}>Maybe</b> as a preference, and <b>If time</b> as a bonus.
      </p>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        {members.map((m) =>
          apiLive && isPlaceholder(m.id) ? (
            <button
              key={m.id}
              type="button"
              className="memberPill press"
              onClick={() => void shareInvite(m.id)}
              aria-label={`Copy invite link for ${m.name}`}
              style={{ ...press(0.96), minHeight: 44, cursor: 'pointer', color: 'var(--ink)' }}
            >
              <span style={memberDot(m.color)} />
              {m.name}
              <span style={{ fontSize: 10.5, color: 'var(--honey)', letterSpacing: '.06em', textTransform: 'uppercase' }}>· link</span>
            </button>
          ) : (
            <span key={m.id} className="memberPill" style={{ minHeight: 44 }}>
              <span style={memberDot(m.color)} />
              <PersonName name={m.name} memberId={m.id} />
            </span>
          )
        )}
      </div>

      <div style={{ display: 'flex', gap: 9, marginBottom: 20 }}>
        <input
          value={newMember}
          onChange={(e) => setNewMember(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && onAdd()}
          placeholder="Invite — e.g. Alex"
          aria-label="Invite a member"
          style={{ flex: 1 }}
        />
        <button
          type="button"
          className="press grot tapTarget"
          onClick={onAdd}
          aria-label="Add member"
          style={{
            ...press(0.94),
            minWidth: 48,
            minHeight: 48,
            background: 'var(--panelS)',
            border: '1px solid var(--lineB)',
            color: 'var(--honey)',
            borderRadius: 999,
            padding: '0 18px',
            fontWeight: 700,
            fontSize: 18,
            cursor: 'pointer',
          }}
        >
          +
        </button>
      </div>

      {apiLive ? (
        <button
          type="button"
          className="press grot"
          onClick={() => void shareInvite()}
          style={{
            ...press(0.98),
            width: '100%',
            margin: '-8px 0 20px',
            minHeight: 44,
            background: 'var(--panelS)',
            border: '1px solid var(--lineB)',
            color: 'var(--honey)',
            borderRadius: 999,
            fontWeight: 700,
            fontSize: 11.5,
            letterSpacing: '.09em',
            textTransform: 'uppercase',
            cursor: 'pointer',
          }}
        >
          Copy hive invite link
        </button>
      ) : null}

      <h2 className="sectionTitle" style={{ margin: '0 0 4px' }}>
        Trip activity
      </h2>
      {activity.map((a, i) => (
        <div
          key={a.who + a.what + i}
          style={{
            display: 'flex',
            gap: 10,
            padding: '12px 0',
            borderBottom: '1px solid var(--line)',
            fontSize: 13.5,
          }}
        >
          <span style={memberDot(members.find((m) => m.name === a.who)?.color || '#4EB4FF')} />
          <span style={{ color: 'var(--soft)' }}>
            <PersonName name={a.who} memberId={a.whoId} /> {a.what}
            <span style={{ display: 'block', fontSize: 11, marginTop: 2 }}>{a.when}</span>
          </span>
        </div>
      ))}
    </>
  );
}
