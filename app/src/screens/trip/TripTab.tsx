import { useEffect } from 'react';

import { chipStyle, press } from '../../lib/styles';
import { useApp } from '../../store/AppStore';
import type { TripView } from '../../types';

import { isTrips } from '../../lib/edition';
import { DATE_WINDOWS, initDecide, useDecide } from '../../store/decideStore';

import { BudgetView } from './BudgetView';
import { CrewView } from './CrewView';
import { DecideView } from './DecideView';
import { PlanView } from './PlanView';
import { SpotsView } from './SpotsView';
import { TripMapView } from './TripMapView';

// The Trips edition (v1) swaps tiered voting for simple votes and leaves the
// shared pot and cost splitting (v2 scope) to the full edition.
const VIEWS: TripView[] = isTrips ? ['decide', 'plan', 'map', 'crew'] : ['map', 'spots', 'plan', 'budget', 'crew'];
let lastTripId = '';
const VIEW_LABEL: Partial<Record<TripView, string>> = { decide: 'Vote' };

export function TripTab() {
  const { spots, tripView, setTripView, trip, currentTripId } = useApp();
  // Idempotent per trip: the demo Tokyo trip opens mid-decision, a new trip starts clean.
  if (isTrips) initDecide(currentTripId, spots.map((s) => s.id), /tokyo/i.test(trip.city));
  const { lockedDates } = useDecide();
  // v1: a different trip opens on its vote board.
  useEffect(() => {
    if (isTrips && lastTripId && lastTripId !== currentTripId) setTripView('decide');
    lastTripId = currentTripId;
  }, [currentTripId, setTripView]);
  const locked = isTrips ? DATE_WINDOWS.find((w) => w.id === lockedDates) : undefined;
  const dates = locked ? locked.label.replace(' – ', '–') + ' 🔒' : 'Sep 1–4';

  return (
    <div style={{ animation: 'cvrise .4s cubic-bezier(.2,.9,.25,1.1) both' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 9, margin: '4px 0 3px' }}>
        <h1 className="grot" style={{ fontWeight: 700, fontSize: 24, letterSpacing: '-.03em', margin: 0 }}>
          {trip.name}
        </h1>
        <span
          style={{
            fontSize: 9.5,
            fontWeight: 600,
            letterSpacing: '.16em',
            textTransform: 'uppercase',
            color: 'var(--honey)',
          }}
        >
          {isTrips ? 'Trips · v1' : 'Bucketlist'}
        </span>
      </div>
      <p style={{ color: 'var(--soft)', fontSize: 12.5, margin: '0 0 14px' }}>
        {dates} · 3 in the hive · {spots.length} spots saved
      </p>

      <div
        style={{
          display: 'flex',
          gap: 6,
          background: 'var(--panelS)',
          border: '1px solid var(--line)',
          borderRadius: 99,
          padding: 4,
          marginBottom: 16,
          overflowX: 'auto',
        }}
      >
        {VIEWS.map((id) => (
          <button
            key={id}
            className="press"
            onClick={() => setTripView(id)}
            aria-pressed={tripView === id}
            style={{
              ...chipStyle(tripView === id),
              ...press(0.95),
              flexShrink: 0,
              padding: '8px 14px',
            }}
          >
            {VIEW_LABEL[id] ?? id[0].toUpperCase() + id.slice(1)}
          </button>
        ))}
      </div>

      {tripView === 'decide' && <DecideView />}
      {tripView === 'map' && <TripMapView />}
      {tripView === 'spots' && <SpotsView />}
      {tripView === 'plan' && <PlanView />}
      {tripView === 'budget' && <BudgetView />}
      {tripView === 'crew' && <CrewView />}
    </div>
  );
}
