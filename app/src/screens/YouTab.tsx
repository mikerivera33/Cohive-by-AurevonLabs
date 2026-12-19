import { useState } from 'react';
import { copyText } from '../lib/clipboard';
import { press } from '../lib/styles';
import { useApp } from '../store/AppStore';

/** Row label + brand dot colour. */
type Account = [string, string];

const TRAVEL_ACCOUNTS: Account[] = [
  ['Airbnb', '#FF5A5F'],
  ['Hotels.com', '#D32F2F'],
  ['Expedia', '#FDC02F'],
  ['Priceline', '#0068EF'],
  ['Uber', '#9CA3AF'],
  ['Resy', '#FF462D'],
  ['American — AAdvantage', '#E11B22'],
  ['United Airlines', '#4C9EEB'],
  ['Delta Air Lines', '#C8102E'],
  ['Southwest Airlines', '#F9B612'],
  ['Frontier Airlines', '#00A650'],
];

const SOCIAL_ACCOUNTS: Account[] = [
  ['X', '#B9C2CF'],
  ['TikTok', '#69C9D0'],
  ['Instagram', '#E1306C'],
  ['Threads', '#D1D5DB'],
  ['YouTube', '#FF3D3D'],
  ['Pinterest', '#E60023'],
  ['VSCO', '#A3A3A3'],
  ['Snapchat', '#FFFC00'],
  ['LinkedIn', '#0A66C2'],
  ['Facebook', '#1877F2'],
];

function AccountRows({ accounts }: { accounts: Account[] }) {
  const { linked, connectionsUnlocked, toggleLink, openPricing } = useApp();

  return (
    <>
      {accounts.map(([name, color]) => {
        const on = linked.includes(name);
        return (
          <div key={name} className="listRow acctRow">
            <span
              aria-hidden
              style={{
                width: 9,
                height: 9,
                borderRadius: 99,
                background: color,
                boxShadow: `0 0 7px ${color}`,
                display: 'inline-block',
                flexShrink: 0,
              }}
            />
            {name}
            <button
              type="button"
              className="press grot"
              onClick={() => (connectionsUnlocked ? toggleLink(name) : openPricing())}
              aria-pressed={connectionsUnlocked ? on : undefined}
              style={{
                ...press(0.95),
                marginLeft: 'auto',
                flexShrink: 0,
                borderRadius: 99,
                minHeight: 44,
                padding: '8px 14px',
                fontSize: 10.5,
                fontWeight: 600,
                cursor: 'pointer',
                transition: 'all .18s ease',
                border: on ? '1px solid var(--honey)' : '1px solid var(--line)',
                background: on ? 'rgba(78,180,255,.14)' : 'none',
                color: on ? 'var(--honey)' : 'var(--soft)',
              }}
            >
              {!connectionsUnlocked ? '🔒 Cohive+' : on ? 'Connected ✓' : 'Connect'}
            </button>
          </div>
        );
      })}
    </>
  );
}

export function YouTab() {
  const {
    planTier, refCode, light, toggleTheme, openPricing, replayOnboarding, say, apiLive, deleteAccount, payHandle, setPayHandle,
    peopleState, clearPeople, setImportOpen,
  } = useApp();
  const saved = {
    contacts: peopleState.contacts.length,
    notes: Object.keys(peopleState.notes).length,
    hidden: peopleState.dismissed.length,
  };
  const savedTotal = saved.contacts + saved.notes + saved.hidden;
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const [handleDraft, setHandleDraft] = useState(payHandle);

  const isFree = planTier === 'Free';
  const planName = isFree ? 'Free plan' : planTier;
  const planSub = isFree
    ? 'Everything’s usable. Booking, account linking and your referral code live upstairs.'
    : planTier === 'Platinum'
      ? 'Lifetime access. Account linking unlocked — connect everything below.'
      : 'All features unlocked — account linking included. Connect everything below.';

  const onCopyRef = async () => {
    const ok = await copyText(refCode);
    say(ok ? 'Referral code copied — 10% on every paid signup' : 'Couldn’t reach the clipboard');
  };

  return (
    <div style={{ animation: 'cvrise .4s cubic-bezier(.2,.9,.25,1.1) both' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 13, margin: '8px 0 20px' }}>
        <div
          className="grot"
          style={{
            width: 52,
            height: 52,
            borderRadius: 99,
            background: 'var(--grad)',
            display: 'grid',
            placeItems: 'center',
            fontWeight: 700,
            fontSize: 20,
            color: 'var(--onGrad)',
          }}
        >
          M
        </div>
        <div>
          <b className="grot" style={{ fontSize: 18 }}>
            Mike
          </b>
          <div style={{ fontSize: 12, color: 'var(--soft)' }}>3 hives · 1 active trip</div>
        </div>
      </div>

      <div
        style={{
          background: 'var(--panel)',
          border: '1px solid var(--lineB)',
          borderRadius: 24,
          padding: '16px 18px',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        <div style={{ position: 'absolute', inset: '0 0 auto 0', height: 3, background: 'var(--grad)' }} />
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
          <b className="grot" style={{ fontSize: 16 }}>
            {planName}
          </b>
          <span style={{ fontSize: 11, color: 'var(--soft)' }}>3 of 3 hives · 1 of 3 trips</span>
        </div>
        <p style={{ fontSize: 12.5, color: 'var(--soft)', margin: '6px 0 12px' }}>{planSub}</p>
        <button
          type="button"
          className="press ctaBtn"
          onClick={openPricing}
          style={{ ...press(0.96), borderRadius: 999, padding: '12px 20px', fontSize: 11.5, letterSpacing: '.09em' }}
        >
          See Cohive+ plans
        </button>
      </div>

      {!isFree ? (
        <div
          style={{
            background: 'var(--panel)',
            border: '1px solid var(--honey)',
            borderRadius: 24,
            padding: '16px 18px',
            marginTop: 16,
            position: 'relative',
            overflow: 'hidden',
            boxShadow: 'var(--glow)',
          }}
        >
          <div
            className="grot"
            style={{ fontSize: 10, fontWeight: 600, letterSpacing: '.2em', textTransform: 'uppercase', color: 'var(--honey)' }}
          >
            Your referral code
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '8px 0 6px' }}>
            <b className="grot" style={{ fontSize: 21, letterSpacing: '.06em' }}>
              {refCode}
            </b>
            <button
              className="press ctaBtn"
              onClick={onCopyRef}
              style={{
                ...press(0.95),
                marginLeft: 'auto',
                borderRadius: 999,
                padding: '8px 16px',
                fontSize: 10.5,
                letterSpacing: '.07em',
                boxShadow: 'none',
              }}
            >
              Copy
            </button>
          </div>
          <p style={{ fontSize: 11.5, color: 'var(--soft)', margin: 0, lineHeight: 1.55 }}>
            Never expires. Earn <b style={{ color: 'var(--honey)' }}>10% commission</b> on every signup with
            your code — paid only when that signup purchases a paid plan.
          </p>
        </div>
      ) : (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            background: 'var(--panel)',
            border: '1px dashed var(--lineB)',
            borderRadius: 24,
            padding: '13px 16px',
            marginTop: 14,
            fontSize: 12.5,
            color: 'var(--soft)',
          }}
        >
          <span style={{ color: 'var(--honey)' }}>⬡</span> Every paid plan includes a permanent referral code
          — 10% commission on each paid signup.
          <button
            type="button"
            className="press grot"
            onClick={openPricing}
            style={{
              ...press(0.95),
              marginLeft: 'auto',
              flexShrink: 0,
              background: 'none',
              border: '1px solid var(--lineB)',
              color: 'var(--honey)',
              borderRadius: 99,
              minHeight: 44,
              padding: '8px 14px',
              fontWeight: 600,
              fontSize: 10.5,
              cursor: 'pointer',
            }}
          >
            Plans
          </button>
        </div>
      )}

      <h2 className="sectionTitle" style={{ margin: '24px 0 4px' }}>
        Travel &amp; booking accounts
      </h2>
      <AccountRows accounts={TRAVEL_ACCOUNTS} />

      <h2 className="sectionTitle" style={{ margin: '24px 0 4px' }}>
        Social accounts
      </h2>
      <AccountRows accounts={SOCIAL_ACCOUNTS} />

      <h2 className="sectionTitle" style={{ margin: '24px 0 4px' }}>
        People &amp; privacy
      </h2>
      <div className="listRow" style={{ alignItems: 'flex-start', flexDirection: 'column', gap: 4 }}>
        <span>
          {plural(saved.contacts, 'contact', 'contacts')} · {plural(saved.notes, 'private note', 'private notes')} on this phone
        </span>
        <span style={{ fontSize: 12, color: 'var(--soft)', lineHeight: 1.5 }}>
          Nobody is notified. Stays on this phone. People don’t move to a new phone. What your hive sees comes from the hive itself — your votes, reactions and what you put in the pot.
        </span>
      </div>
      <button
        type="button"
        className="press listRow"
        onClick={() => setImportOpen(true)}
        style={{ ...press(0.98), width: '100%', textAlign: 'left', background: 'none', border: 'none', borderBottom: '1px solid var(--line)', color: 'var(--ink)', minHeight: 48, fontFamily: "'Outfit', system-ui, sans-serif", cursor: 'pointer' }}
      >
        Add people from contacts
        <span aria-hidden style={{ marginLeft: 'auto', color: 'var(--soft)' }}>
          ›
        </span>
      </button>
      <button
        type="button"
        className="press listRow"
        disabled={!savedTotal}
        onClick={() => {
          const parts = [plural(saved.contacts, 'contact', 'contacts'), plural(saved.notes, 'note', 'notes')];
          if (window.confirm(`Delete ${parts.join(' and ')} from this phone? This can’t be undone. Your hive’s trips and money are not touched.`)) {
            clearPeople();
            say('People data removed from this phone');
          }
        }}
        style={{ ...press(0.98), width: '100%', textAlign: 'left', background: 'none', border: 'none', borderBottom: '1px solid var(--line)', color: 'var(--soft)', minHeight: 48, fontFamily: "'Outfit', system-ui, sans-serif", cursor: savedTotal ? 'pointer' : 'default', opacity: savedTotal ? 1 : 0.7 }}
      >
        {savedTotal ? `Delete all people data on this phone (${savedTotal})` : 'No people data on this phone'}
      </button>

      <h2 className="sectionTitle" style={{ margin: '24px 0 4px' }}>
        Preferences
      </h2>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          padding: '13px 2px',
          borderBottom: '1px solid var(--line)',
          fontSize: 13.5,
        }}
      >
        Light mode
        <button
          type="button"
          className="press"
          onClick={toggleTheme}
          role="switch"
          aria-checked={light}
          aria-label="Light mode"
          style={{
            ...press(0.95),
            marginLeft: 'auto',
            width: 52,
            height: 32,
            minHeight: 44,
            borderRadius: 99,
            border: '1px solid var(--lineB)',
            background: light ? 'var(--grad)' : 'var(--bg2)',
            cursor: 'pointer',
            position: 'relative',
            transition: 'background .25s ease',
            padding: 0,
            boxSizing: 'content-box',
          }}
        >
          <span
            style={{
              position: 'absolute',
              top: '50%',
              left: light ? 26 : 4,
              marginTop: -10,
              width: 20,
              height: 20,
              borderRadius: 99,
              background: '#fff',
              transition: 'left .25s cubic-bezier(.2,.9,.25,1.2)',
              display: 'block',
              boxShadow: '0 1px 4px rgba(0,0,0,.3)',
            }}
          />
        </button>
      </div>
      <div style={{ padding: '14px 2px', borderBottom: '1px solid var(--line)' }}>
        <div style={{ fontSize: 13.5, marginBottom: 6 }}>Payout handle</div>
        <p style={{ fontSize: 11.5, color: 'var(--soft)', margin: '0 0 8px', lineHeight: 1.5 }}>
          Settle-up shows friends a one-tap link to pay you. Cohive never holds the money.
        </p>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            value={handleDraft}
            onChange={(e) => setHandleDraft(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void setPayHandle(handleDraft)}
            placeholder="venmo:@name · cashapp:$tag · paypal:name"
            aria-label="Payout handle"
            style={{ flex: 1, minWidth: 0 }}
          />
          <button
            type="button"
            className="press grot"
            onClick={() => void setPayHandle(handleDraft)}
            style={{
              ...press(0.98),
              minHeight: 44,
              background: 'var(--panelS)',
              border: '1px solid var(--lineB)',
              color: 'var(--honey)',
              borderRadius: 999,
              padding: '0 16px',
              fontWeight: 700,
              fontSize: 11,
              letterSpacing: '.08em',
              textTransform: 'uppercase',
              cursor: 'pointer',
            }}
          >
            Save
          </button>
        </div>
      </div>
      <button
        type="button"
        className="press"
        onClick={replayOnboarding}
        style={{
          ...press(0.98),
          display: 'block',
          width: '100%',
          textAlign: 'left',
          background: 'none',
          border: 'none',
          borderBottom: '1px solid var(--line)',
          color: 'var(--ink)',
          minHeight: 48,
          padding: '14px 2px',
          fontSize: 13.5,
          fontFamily: "'Outfit', system-ui, sans-serif",
          cursor: 'pointer',
        }}
      >
        Replay welcome tour
      </button>
      {apiLive ? (
        <button
          type="button"
          className="press"
          onClick={() => {
            if (window.confirm('Delete your Cohive account? Your sign-in is revoked and your profile is erased. Shared trip records keep a "Deleted member" placeholder so balances still add up.')) {
              // Ask before clearing what's only on this phone — OK removes, Cancel keeps.
              const n = saved.contacts + saved.notes;
              const keepPeople = n > 0 && !window.confirm(`Also remove ${plural(n, 'saved person and note', 'saved people and notes')} from this phone? OK removes them; Cancel keeps them.`);
              void deleteAccount({ keepPeople });
            }
          }}
          style={{
            ...press(0.98),
            display: 'block',
            width: '100%',
            textAlign: 'left',
            background: 'none',
            border: 'none',
            borderBottom: '1px solid var(--line)',
            color: 'var(--soft)',
            minHeight: 48,
            padding: '14px 2px',
            fontSize: 13.5,
            fontFamily: "'Outfit', system-ui, sans-serif",
            cursor: 'pointer',
          }}
        >
          Delete my account
        </button>
      ) : null}
      <p style={{ fontSize: 11.5, color: 'var(--soft)', textAlign: 'center', margin: '18px 0 0', lineHeight: 1.6 }}>
        <a href="/legal/terms.html" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--soft)' }}>
          Terms of Service
        </a>
        {' · '}
        <a href="/legal/privacy.html" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--soft)' }}>
          Privacy Policy
        </a>
      </p>

      <p style={{ fontSize: 10.5, color: 'var(--soft)', textAlign: 'center', margin: '26px 0 0', lineHeight: 1.6 }}>
        Cohive 1.0 · crafted by <b style={{ color: 'var(--honey)' }}>AurevonLabs</b>
        <br />a division of Aurevon Ventures LLC
      </p>
    </div>
  );
}
