import { isTrips } from '../lib/edition';
import { press } from '../lib/styles';
import { useApp } from '../store/AppStore';
import type { TabId } from '../types';

const ALL_TABS: [TabId, string, string][] = [
  ['home', 'Hive', 'polygon(50% 0%,93% 25%,93% 75%,50% 100%,7% 75%,7% 25%)'],
  ['trip', 'Trip', 'polygon(50% 0%,100% 50%,50% 100%,0% 50%)'],
  ['nest', 'Nest', 'circle(50% at 50% 50%)'],
  ['table', 'Table', 'inset(8% round 28%)'],
  ['you', 'You', 'circle(38% at 50% 42%)'],
];

// v1 is trips only: no Nest or Table tab.
const TABS = isTrips ? ALL_TABS.filter(([id]) => id !== 'nest' && id !== 'table') : ALL_TABS;

export function TabBar() {
  const { tab, setTab } = useApp();

  return (
    <nav className="tabBar" aria-label="Primary">
      {TABS.map(([id, label, clip]) => {
        const on = tab === id;
        return (
          <button
            key={id}
            type="button"
            className="press tabBarBtn"
            onClick={() => setTab(id)}
            aria-current={on ? 'page' : undefined}
            aria-label={label}
            style={{
              ...press(0.92),
              background: on ? 'var(--grad)' : 'transparent',
              color: on ? 'var(--onGrad)' : 'var(--soft)',
              boxShadow: on ? 'var(--glow)' : 'none',
            }}
          >
            <span
              aria-hidden
              style={{
                width: 15,
                height: 15,
                background: 'currentColor',
                clipPath: clip,
                display: 'block',
                transform: on ? 'scale(1.08)' : 'scale(1)',
                transition: 'transform .28s cubic-bezier(.2,.85,.25,1.1)',
              }}
            />
            <span className="grot" style={{ fontSize: 9, fontWeight: 600, letterSpacing: '.06em' }}>
              {label}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
