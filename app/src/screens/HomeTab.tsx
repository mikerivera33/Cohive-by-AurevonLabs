import { useMemo, useState } from 'react';

import { MapPreview } from '../components/MapPreview';
import { ForYou } from '../components/people/ForYou';
import { PeopleView } from '../components/people/PeopleView';
import { PersonName } from '../components/people/PersonName';
import type { MapMarker } from '../components/LazyMap';
import { Reveal } from '../lib/Reveal';
import { catColor, memberDot, press } from '../lib/styles';
import { TOKYO_CENTER } from '../engine/seed';
import { useApp } from '../store/AppStore';
import type { TabId } from '../types';
import { LAUNCH_SCOPE, tabInScope } from '../lib/launchScope';

interface HiveCard {
  name: string;
  kind: string;
  desc: string;
  accent: string;
  tab: TabId;
  dots: string[];
  stat1: string;
  stat1l: string;
  stat2: string;
  stat2l: string;
}

const greeting = (): string => {
  const hr = new Date().getHours();
  return hr < 12 ? 'Good morning.' : hr < 18 ? 'Good afternoon.' : 'Good evening.';
};

export function HomeTab() {
  const {
    spots, nest, table, activity, members, light, setTab, hive, trips, currentTripId, switchTrip, createTrip, trip,
    nudges, homeMode, setHomeMode,
  } = useApp();
  const [newName, setNewName] = useState('');
  const [newCity, setNewCity] = useState('');

  const onCreate = async () => {
    if (await createTrip(newName, newCity)) {
      setNewName('');
      setNewCity('');
    }
  };

  const markers = useMemo<MapMarker[]>(
    () => spots.map((s) => ({ lat: s.lat, lng: s.lng, color: catColor(s.category), label: s.name })),
    [spots]
  );

  const cards: HiveCard[] = [
    {
      name: hive.name,
      kind: 'Bucketlist · Trip',
      desc: `${trip.name} · ${trip.city || 'somewhere new'} · ${trip.startDate}`,
      accent: 'var(--honey)',
      tab: 'trip',
      dots: ['#4EB4FF', '#A78BFA', '#34D399'],
      stat1: String(spots.length),
      stat1l: 'spots',
      stat2: String(spots.filter((x) => x.tier === 'must').length),
      stat2l: 'must-dos',
    },
    {
      name: 'The Apartment Hunt',
      kind: 'Nest · Home',
      desc: 'NYC · 2BRs under $4k trending',
      accent: '#A78BFA',
      tab: 'nest',
      dots: ['#4EB4FF', '#A78BFA'],
      stat1: String(nest.length),
      stat1l: 'listings',
      stat2: String(nest.reduce((a, n) => a + n.reactions['💍'].length, 0)),
      stat2l: '💍 reactions',
    },
    {
      name: 'Date Night',
      kind: 'Table · Dinners',
      desc: 'Lilia is winning the vote',
      accent: '#F472B6',
      tab: 'table',
      dots: ['#4EB4FF', '#A78BFA'],
      stat1: String(table.length),
      stat1l: 'places',
      stat2: String(table.filter((t) => t.tried).length),
      stat2l: 'tried',
    },
  ];

  return (
    <div style={{ animation: 'cvrise .4s cubic-bezier(.2,.9,.25,1.1) both' }}>
      <h1 className="grot" style={{ fontWeight: 700, fontSize: 29, letterSpacing: '-.03em', margin: '8px 0 4px' }}>
        {greeting()}
      </h1>
      {nudges.length ? null : (
        <p style={{ color: 'var(--soft)', fontSize: 14, margin: '0 0 16px' }}>
          {LAUNCH_SCOPE === 'trips' ? 'Here’s where the plans stand.' : 'Three hives are buzzing. Here’s where the plans stand.'}
        </p>
      )}

      <div className="segSwitch" role="group" aria-label="Show plans or people" style={{ margin: '4px 0 16px' }}>
        <button type="button" aria-pressed={homeMode === 'plans'} onClick={() => setHomeMode('plans')}>
          Plans
        </button>
        <button type="button" aria-pressed={homeMode === 'people'} onClick={() => setHomeMode('people')}>
          People
        </button>
      </div>

      <ForYou />

      {homeMode === 'people' ? (
        <PeopleView />
      ) : (
      <>

      <MapPreview
        id="map-home"
        center={TOKYO_CENTER}
        zoom={11}
        markers={markers}
        height={180}
        light={light}
        style={{ marginBottom: 16 }}
      >
        <div
          className="panelCard mapPreviewOverlay"
          style={{
            position: 'absolute',
            left: 10,
            bottom: 10,
            zIndex: 400,
            display: 'flex',
            gap: 12,
            alignItems: 'baseline',
            borderRadius: 999,
            padding: '8px 14px',
            fontSize: 11,
            color: 'var(--soft)',
            boxShadow: 'none',
            pointerEvents: 'none',
          }}
        >
          <b className="grot" style={{ fontSize: 12, color: 'var(--honey)' }}>
            {trip.name}
          </b>
          <span>
            <b className="grot" style={{ color: 'var(--ink)' }}>
              {spots.length}
            </b>{' '}
            spots live
          </span>
        </div>
      </MapPreview>

      <h2 className="sectionTitle" style={{ margin: '0 0 8px' }}>
        Your trips
      </h2>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
        {trips.map((t) => (
          <button
            key={t.id}
            type="button"
            className="press grot"
            aria-pressed={t.id === currentTripId}
            onClick={() => void switchTrip(t.id)}
            style={{
              ...press(0.95),
              minHeight: 44,
              padding: '0 14px',
              borderRadius: 999,
              border: t.id === currentTripId ? '1px solid var(--honey)' : '1px solid var(--lineB)',
              background: t.id === currentTripId ? 'var(--panelS)' : 'var(--bg2)',
              color: t.id === currentTripId ? 'var(--honey)' : 'var(--soft)',
              fontWeight: 600,
              fontSize: 11.5,
              cursor: 'pointer',
            }}
          >
            {t.name}
          </button>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 18, flexWrap: 'wrap' }}>
        <input id="new-trip-name" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="New trip — e.g. Kyoto weekend" aria-label="New trip name" style={{ flex: '1 1 120px', minWidth: 0 }} />
        <input value={newCity} onChange={(e) => setNewCity(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void onCreate()} placeholder="City" aria-label="New trip city" style={{ flex: '1 1 90px', minWidth: 0 }} />
        <button type="button" className="press grot" onClick={() => void onCreate()} style={{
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
                whiteSpace: 'nowrap',
              }}>
          Create trip
        </button>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {cards.filter((hv) => tabInScope(hv.tab)).map((hv) => (
          <Reveal
            as="button"
            key={hv.name}
            className="panelCard press"
            onClick={() => setTab(hv.tab)}
            style={{
              ...press(0.98),
              textAlign: 'left',
              borderRadius: 28,
              padding: '18px 18px',
              cursor: 'pointer',
              position: 'relative',
              overflow: 'hidden',
              color: 'var(--ink)',
              fontFamily: "'Outfit', system-ui, sans-serif",
              border: '1px solid var(--line)',
            }}
          >
            <div
              style={{
                position: 'absolute',
                inset: '0 auto 0 0',
                width: 4,
                borderRadius: '0 999px 999px 0',
                background: hv.accent,
              }}
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div
                className="hex"
                aria-hidden
                style={{ width: 36, height: 36, flexShrink: 0, background: hv.accent, opacity: 0.9 }}
              />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                  <b className="grot" style={{ fontSize: 16.5 }}>
                    {hv.name}
                  </b>
                  <span
                    style={{
                      fontSize: 9.5,
                      fontWeight: 600,
                      letterSpacing: '.16em',
                      textTransform: 'uppercase',
                      color: 'var(--soft)',
                    }}
                  >
                    {hv.kind}
                  </span>
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--soft)', marginTop: 3 }}>{hv.desc}</div>
              </div>
              <div style={{ display: 'flex' }}>
                {hv.dots.map((c, i) => (
                  <span
                    key={c + i}
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: 99,
                      background: c,
                      border: '2px solid var(--bg)',
                      marginLeft: i ? -7 : 0,
                      display: 'inline-block',
                    }}
                  />
                ))}
              </div>
            </div>
            <div
              style={{
                display: 'flex',
                gap: 16,
                marginTop: 13,
                paddingTop: 12,
                borderTop: '1px dashed var(--line)',
                fontSize: 12,
                color: 'var(--soft)',
              }}
            >
              <span>
                <b className="grot" style={{ color: 'var(--honey)' }}>
                  {hv.stat1}
                </b>{' '}
                {hv.stat1l}
              </span>
              <span>
                <b className="grot" style={{ color: 'var(--honey)' }}>
                  {hv.stat2}
                </b>{' '}
                {hv.stat2l}
              </span>
              <span className="grot" style={{ marginLeft: 'auto', color: 'var(--honey)', fontWeight: 600 }}>
                Open →
              </span>
            </div>
          </Reveal>
        ))}
      </div>

      <h2 className="sectionTitle" style={{ margin: '28px 0 4px' }}>
        Hive activity
      </h2>
      {activity.map((a, i) => (
        <Reveal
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
            <PersonName name={a.who} memberId={a.whoId} />{' '}
            {a.what}
            <span style={{ display: 'block', fontSize: 11, marginTop: 2 }}>{a.when}</span>
          </span>
        </Reveal>
      ))}
      </>
      )}
    </div>
  );
}
