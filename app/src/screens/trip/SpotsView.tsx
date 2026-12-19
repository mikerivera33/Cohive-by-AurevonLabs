import { Reveal } from '../../lib/Reveal';
import { catChip, catColor, catLabel, chipStyle, press } from '../../lib/styles';
import { useApp } from '../../store/AppStore';
import type { Category, Tier } from '../../types';
import { WhenCard } from './WhenCard';

const TIER_BUTTONS: [Tier, string][] = [
  ['must', 'Must ★'],
  ['maybe', 'Maybe'],
  ['iftime', 'If time'],
];

export function SpotsView() {
  const { spots, setTier, catFilter, setCatFilter, decide, budgetFlags, setTripView } = useApp();
  const cap = decide.budgetPerPerson;

  const cats: (Category | 'all')[] = ['all', ...new Set(spots.map((s) => s.category))];
  const visible = spots.filter((s) => catFilter === 'all' || s.category === catFilter);

  return (
    <>
      <WhenCard />

      <div
        style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--soft)', margin: '0 0 12px' }}
        aria-live="polite"
      >
        <span style={{ flex: 1 }}>
          {cap === null ? (
            'No per-person budget yet'
          ) : (
            <>
              Must-dos{' '}
              <b style={{ color: budgetFlags.mustOver ? 'var(--ink)' : 'var(--soft)' }}>
                ${budgetFlags.mustTotal} of ${cap}
              </b>{' '}
              per person{budgetFlags.mustOver ? ' — over budget' : ''}
            </>
          )}
        </span>
        <button
          className="press"
          onClick={() => setTripView('budget')}
          style={{ ...press(0.97), background: 'none', border: 'none', color: 'var(--honey)', fontWeight: 600, fontSize: 12, minHeight: 44, cursor: 'pointer' }}
        >
          {cap === null ? 'Set budget' : 'Change'}
        </button>
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
        {cats.map((c) => (
          <button
            key={c}
            className="press"
            onClick={() => setCatFilter(c)}
            aria-pressed={catFilter === c}
            style={{ ...chipStyle(catFilter === c), ...press(0.95) }}
          >
            {c === 'all' ? 'All' : catLabel(c)}
          </button>
        ))}
      </div>

      <p style={{ fontSize: 11.5, color: 'var(--soft)', margin: '0 0 10px' }}>Your hive can see how you voted.</p>

      {visible.map((s) => (
        <Reveal
          key={s.id}
          style={{
            background: 'var(--panel)',
            border: '1px solid var(--line)',
            borderLeft: `3px solid ${catColor(s.category)}`,
            borderRadius: 28,
            padding: '13px 14px',
            marginBottom: 9,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={catChip(s.category)} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <b className="grot" style={{ fontSize: 14.5 }}>
                {s.name}
              </b>
              <div style={{ fontSize: 11, color: 'var(--soft)', marginTop: 2 }}>
                {catLabel(s.category)} · {s.duration} min
                {s.cost ? ' · $' + s.cost : ''}
                {s.note ? ' · ' + s.note : ''}
              </div>
              {cap !== null && budgetFlags.overIds.includes(s.id) && (
                <span
                  style={{
                    display: 'inline-block',
                    marginTop: 5,
                    fontSize: 10.5,
                    fontWeight: 600,
                    color: 'var(--ink)',
                    border: '1px solid var(--amber)',
                    borderRadius: 999,
                    padding: '2px 8px',
                  }}
                >
                  Over ${cap}/person
                </span>
              )}
            </div>
            <span style={{ fontSize: 11, color: 'var(--soft)', whiteSpace: 'nowrap' }}>▲ {s.votes}</span>
          </div>
          <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
            {TIER_BUTTONS.map(([t, label]) => {
              const on = s.tier === t;
              return (
                <button
                  key={t}
                  className="press grot"
                  onClick={() => setTier(s.id, t)}
                  aria-pressed={on}
                  style={{
                    ...press(0.94),
                    flex: 1,
                    fontWeight: 600,
                    fontSize: 10.5,
                    letterSpacing: '.04em',
                    textTransform: 'uppercase',
                    borderRadius: 999,
                    minHeight: 44,
                    padding: '10px 0',
                    cursor: 'pointer',
                    transition: 'all .18s ease',
                    border: on ? 'none' : '1px solid var(--line)',
                    background: on ? (t === 'must' ? 'var(--grad)' : 'var(--panelS)') : 'transparent',
                    color: on ? (t === 'must' ? 'var(--onGrad)' : 'var(--honey)') : 'var(--soft)',
                    boxShadow: on && t === 'must' ? 'var(--glow)' : 'none',
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </Reveal>
      ))}
    </>
  );
}
