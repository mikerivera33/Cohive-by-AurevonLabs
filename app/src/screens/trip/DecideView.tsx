import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';

import { Reveal } from '../../lib/Reveal';
import { catChip, catLabel, press } from '../../lib/styles';
import {
  DATE_WINDOWS,
  addStayFromLink,
  castVote,
  extendDeadline,
  initDecide,
  lockDates,
  markNudged,
  scoreOf,
  setStayLimit,
  toggleDate,
  useDecide,
} from '../../store/decideStore';
import type { Vote } from '../../store/decideStore';
import { useApp } from '../../store/AppStore';
import type { Member, Tier } from '../../types';

const eyebrow: CSSProperties = {
  fontSize: 10,
  fontWeight: 600,
  letterSpacing: '.18em',
  textTransform: 'uppercase',
  color: 'var(--soft)',
};

const card: CSSProperties = {
  background: 'var(--panel)',
  border: '1px solid var(--line)',
  borderRadius: 24,
  padding: '15px 15px 14px',
  marginBottom: 12,
};

const SITE_COLORS: Record<string, string> = {
  Airbnb: '#FF5A5F',
  'Booking.com': '#4C8DF6',
  Instagram: '#E1306C',
  Link: '#8FD0FF',
};

const VOTE_BTNS: [Vote, string, string][] = [
  ['like', '👍', 'Like'],
  ['dislike', '👎', 'Pass'],
  ['must', '★', 'Must-have'],
];

function useCountdown(deadline: number): string {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  const ms = deadline - now;
  if (ms <= 0) return 'Voting closed';
  const h = Math.floor(ms / 3_600_000);
  const d = Math.floor(h / 24);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return d > 0 ? `${d}d ${h % 24}h left` : `${h}h ${m}m left`;
}

function Voters({ row, members }: { row: Record<string, Vote> | undefined; members: Member[] }) {
  const people = members.filter((m) => row && row[m.id]);
  if (!people.length) return <span style={{ fontSize: 10.5, color: 'var(--soft)' }}>No votes yet</span>;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
      {people.map((m) => {
        const v = row![m.id];
        return (
          <span
            key={m.id}
            title={m.name + ': ' + v}
            style={{
              fontSize: 10,
              fontWeight: 600,
              padding: '3px 7px',
              borderRadius: 99,
              border: `1px solid ${m.color}`,
              color: 'var(--ink)',
              background: 'var(--bg2)',
              whiteSpace: 'nowrap',
            }}
          >
            <span aria-hidden style={{ color: m.color }}>●</span> {m.name} {v === 'must' ? '★' : v === 'like' ? '👍' : '👎'}
          </span>
        );
      })}
    </span>
  );
}

function VoteRow({ voteKey, label, row }: { voteKey: string; label: string; row: Record<string, Vote> | undefined }) {
  const { meId, say, confetti } = useApp();
  const mine = row?.[meId];
  return (
    <div style={{ display: 'flex', gap: 6, marginTop: 10 }} role="group" aria-label={'Vote on ' + label}>
      {VOTE_BTNS.map(([v, icon, text]) => {
        const on = mine === v;
        const must = v === 'must';
        return (
          <button
            key={v}
            type="button"
            className="press grot"
            aria-pressed={on}
            aria-label={text + ' ' + label}
            onClick={() => {
              const next = castVote(voteKey, meId, v);
              if (next === 'must') {
                confetti();
                say('Must-have locked in ★');
              }
            }}
            style={{
              ...press(0.94),
              flex: must ? 1.3 : 1,
              minHeight: 44,
              borderRadius: 999,
              fontWeight: 600,
              fontSize: 11,
              letterSpacing: '.04em',
              cursor: 'pointer',
              transition: 'all .18s ease',
              border: on ? 'none' : '1px solid var(--line)',
              background: on ? (must ? 'var(--grad)' : 'var(--panelS)') : 'transparent',
              color: on ? (must ? 'var(--onGrad)' : 'var(--honey)') : 'var(--soft)',
              boxShadow: on && must ? 'var(--glow)' : 'none',
            }}
          >
            <span aria-hidden>{icon}</span> {text}
          </button>
        );
      })}
    </div>
  );
}

export function DecideView() {
  const { spots, members, meId, say, confetti, applyTiers, setTripView, generate, building, currentTripId, trip, light } = useApp();
  // TripTab already selected this trip's board; this keeps the view safe on its own.
  initDecide(currentTripId, spots.map((s) => s.id), /tokyo/i.test(trip.city));
  const d = useDecide();
  const countdown = useCountdown(d.deadline);
  const [link, setLink] = useState('');

  const others = members.filter((m) => m.id !== meId);
  const optionKeys = [...spots.map((s) => 'spot:' + s.id), ...d.stays.map((s) => 'stay:' + s.id)];
  const myVoteCount = optionKeys.filter((k) => d.votes[k]?.[meId]).length;
  const red = light ? '#B91C1C' : '#F87171';
  const totalOptions = spots.length + d.stays.length;
  const waitingOn = members.filter((m) => !optionKeys.some((k) => d.votes[k]?.[m.id]));

  // Dates
  const dateLeader = [...DATE_WINDOWS].sort(
    (a, b) => (d.dateVotes[b.id]?.length || 0) - (d.dateVotes[a.id]?.length || 0)
  )[0];
  const lockedWindow = DATE_WINDOWS.find((w) => w.id === d.lockedDates) || null;
  const nights = (lockedWindow || dateLeader).nights;

  // Stays
  const rankedStays = [...d.stays].sort((a, b) => scoreOf(d.votes['stay:' + b.id]) - scoreOf(d.votes['stay:' + a.id]));
  const topStay = rankedStays.find((s) => s.perNight <= d.stayLimit && scoreOf(d.votes['stay:' + s.id]) > 0) || null;

  // Activities
  const rankedSpots = [...spots].sort((a, b) => scoreOf(d.votes['spot:' + b.id]) - scoreOf(d.votes['spot:' + a.id]));
  const shortlist = rankedSpots.filter((s) => scoreOf(d.votes['spot:' + s.id]) > 0);
  const activityPP = shortlist.reduce((a, s) => a + (s.cost || 0), 0);
  const perPerson = (topStay ? topStay.perNight * nights : 0) + activityPP;

  const onAddLink = () => {
    const opt = addStayFromLink(link);
    if (!opt) {
      say('Paste an Airbnb, Booking.com or Instagram link');
      return;
    }
    setLink('');
    say('Added from ' + opt.site + ' — the crew can vote now');
  };

  const onBuildPlan = () => {
    const tiers: Record<number, Tier | null> = {};
    for (const s of spots) {
      const row = d.votes['spot:' + s.id];
      const anyMust = row && Object.values(row).includes('must');
      const score = scoreOf(row);
      tiers[s.id] = anyMust ? 'must' : score >= 2 ? 'maybe' : score === 1 ? 'iftime' : null;
    }
    applyTiers(tiers);
    setTripView('plan');
    // The engine reads the spots when the build finishes, after the tiers land.
    generate();
  };

  return (
    <>
      {/* Deadline + progress */}
      <Reveal className="panelCard" style={{ ...card, border: '1px solid var(--lineB)', position: 'relative', overflow: 'hidden' }}>
        <div style={{ position: 'absolute', inset: '0 0 auto 0', height: 3, background: 'var(--grad)' }} />
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div>
            <div style={eyebrow}>Voting closes</div>
            <b className="grot" style={{ fontSize: 20 }} data-testid="countdown">
              {countdown}
            </b>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={eyebrow}>Your votes</div>
            <b className="grot" style={{ fontSize: 20 }}>
              {myVoteCount}/{totalOptions}
            </b>
          </div>
        </div>
        <div style={{ height: 6, borderRadius: 99, background: 'var(--bg2)', marginTop: 10, overflow: 'hidden' }}>
          <div
            style={{
              width: Math.min(100, Math.round((myVoteCount / Math.max(1, totalOptions)) * 100)) + '%',
              height: '100%',
              background: 'var(--grad)',
              borderRadius: 99,
              transition: 'width .5s ease',
            }}
          />
        </div>
        <p style={{ fontSize: 12, color: 'var(--soft)', margin: '10px 0 10px', lineHeight: 1.5 }}>
          {waitingOn.length
            ? 'Still waiting on ' + waitingOn.map((m) => m.name).join(', ') + '.'
            : 'Everyone has voted. Build the plan whenever you are ready.'}
        </p>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className="press grot"
            onClick={() => {
              markNudged();
              say('Reminder sent to ' + others.map((m) => m.name).join(' and ') + ' (demo)');
            }}
            style={{ ...press(0.95), ...ghostBtn, flex: 1 }}
          >
            {d.nudgedAt ? 'Nudged ✓' : 'Nudge the crew'}
          </button>
          <button
            type="button"
            className="press grot"
            onClick={() => {
              extendDeadline();
              say('Deadline pushed back a day');
            }}
            style={{ ...press(0.95), ...ghostBtn, flex: 1 }}
          >
            +1 day
          </button>
        </div>
        <button
          type="button"
          className="press ctaBtn"
          onClick={onBuildPlan}
          disabled={building}
          style={{ ...press(0.96), width: '100%', marginTop: 10, borderRadius: 999, minHeight: 46, fontSize: 12, letterSpacing: '.08em' }}
        >
          ✦ Build the plan from votes
        </button>
      </Reveal>

      {/* Date voting */}
      <Reveal style={card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <h2 className="grot" style={{ fontSize: 17, fontWeight: 700, margin: 0 }}>
            When are we going?
          </h2>
          <span style={eyebrow}>{lockedWindow ? 'Locked' : 'Tap all that work'}</span>
        </div>
        <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>
          {DATE_WINDOWS.map((w) => {
            const who = d.dateVotes[w.id] || [];
            const mine = who.includes(meId);
            const locked = d.lockedDates === w.id;
            const pct = Math.round((who.length / Math.max(1, members.length)) * 100);
            return (
              <button
                key={w.id}
                type="button"
                className="press"
                aria-pressed={mine}
                disabled={!!d.lockedDates && !locked}
                onClick={() => toggleDate(w.id, meId)}
                style={{
                  ...press(0.97),
                  textAlign: 'left',
                  minHeight: 56,
                  padding: '11px 14px',
                  borderRadius: 18,
                  cursor: d.lockedDates ? 'default' : 'pointer',
                  border: locked ? '1px solid var(--honey)' : mine ? '1px solid var(--lineB)' : '1px solid var(--line)',
                  background: locked ? 'var(--panelS)' : 'var(--bg2)',
                  color: 'var(--ink)',
                  opacity: d.lockedDates && !locked ? 0.45 : 1,
                  position: 'relative',
                  overflow: 'hidden',
                }}
              >
                <span
                  aria-hidden
                  style={{
                    position: 'absolute',
                    inset: 0,
                    width: pct + '%',
                    background: 'var(--grad)',
                    opacity: 0.14,
                    transition: 'width .4s ease',
                  }}
                />
                <span style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span
                    aria-hidden
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: 99,
                      flexShrink: 0,
                      display: 'grid',
                      placeItems: 'center',
                      fontSize: 12,
                      fontWeight: 800,
                      border: mine || locked ? 'none' : '1.5px solid var(--lineB)',
                      background: mine || locked ? 'var(--grad)' : 'transparent',
                      color: 'var(--onGrad)',
                    }}
                  >
                    {locked ? '🔒' : mine ? '✓' : ''}
                  </span>
                  <span style={{ flex: 1 }}>
                    <b className="grot" style={{ fontSize: 14 }}>
                      {w.label}
                    </b>
                    <span style={{ display: 'block', fontSize: 11, color: 'var(--soft)' }}>
                      {w.sub} · {w.nights} nights
                    </span>
                  </span>
                  <span style={{ display: 'inline-flex', gap: 3 }}>
                    {members
                      .filter((m) => who.includes(m.id))
                      .map((m) => (
                        <span
                          key={m.id}
                          title={m.name}
                          style={{ width: 9, height: 9, borderRadius: 99, background: m.color, boxShadow: `0 0 6px ${m.color}` }}
                        />
                      ))}
                  </span>
                  <span className="grot" style={{ fontSize: 12, fontWeight: 700, minWidth: 28, textAlign: 'right' }}>
                    {who.length}/{members.length}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          className="press ctaBtn"
          onClick={() => {
            if (d.lockedDates) {
              lockDates(null);
              say('Dates reopened for voting');
              return;
            }
            lockDates(dateLeader.id);
            confetti();
            say('Locked ' + dateLeader.label + ' for the whole hive');
          }}
          style={{ ...press(0.96), width: '100%', marginTop: 12, borderRadius: 999, minHeight: 46, fontSize: 12, letterSpacing: '.08em' }}
        >
          {lockedWindow ? 'Reopen dates' : 'Lock ' + dateLeader.label}
        </button>
      </Reveal>

      {/* Budget limit */}
      <Reveal style={card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <h2 className="grot" style={{ fontSize: 17, fontWeight: 700, margin: 0 }}>
            Per-person limit
          </h2>
          <b className="grot gradText" style={{ fontSize: 18 }}>
            ${d.stayLimit}/night
          </b>
        </div>
        <input
          type="range"
          min={20}
          max={250}
          step={5}
          value={d.stayLimit}
          aria-label="Per-person nightly stay limit"
          onChange={(e) => setStayLimit(Number(e.target.value))}
          style={{ width: '100%', marginTop: 12, accentColor: 'var(--honey)' }}
        />
        <p style={{ fontSize: 12, color: 'var(--soft)', margin: '8px 0 0', lineHeight: 1.5 }}>
          Stays above the limit are flagged and left out of the plan. Current pick comes to about{' '}
          <b style={{ color: 'var(--ink)' }}>${perPerson} per person</b> for {nights} nights
          {topStay ? ' at ' + topStay.title.split('·')[0].trim() : ''}, plus {shortlist.length} activities.
        </p>
      </Reveal>

      {/* Stays from links */}
      <div style={{ ...eyebrow, margin: '18px 4px 8px' }}>Where we stay · from links</div>
      <Reveal style={{ ...card, padding: 12 }}>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            type="url"
            inputMode="url"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onAddLink();
            }}
            placeholder="Paste an Airbnb, Booking or Instagram link"
            aria-label="Paste a stay link"
            style={{ flex: 1, minWidth: 0 }}
          />
          <button
            type="button"
            className="press ctaBtn"
            onClick={onAddLink}
            style={{ ...press(0.95), borderRadius: 999, minHeight: 44, padding: '0 18px', fontSize: 11, letterSpacing: '.08em' }}
          >
            Add
          </button>
        </div>
        <p style={{ fontSize: 11, color: 'var(--soft)', margin: '8px 2px 0' }}>
          On iPhone, tap Share → Cohive in Airbnb, Booking or Instagram to add in one tap.
        </p>
      </Reveal>

      {rankedStays.map((s) => {
        const row = d.votes['stay:' + s.id];
        const over = s.perNight > d.stayLimit;
        const score = scoreOf(row);
        return (
          <Reveal key={s.id} style={{ ...card, padding: 0, overflow: 'hidden', opacity: over ? 0.78 : 1 }}>
            <div style={{ height: 92, background: s.art, position: 'relative' }}>
              <span
                style={{
                  position: 'absolute',
                  top: 10,
                  left: 10,
                  fontSize: 10,
                  fontWeight: 700,
                  letterSpacing: '.06em',
                  padding: '4px 9px',
                  borderRadius: 99,
                  background: 'rgba(5,9,20,.72)',
                  color: '#fff',
                  border: `1px solid ${SITE_COLORS[s.site]}`,
                }}
              >
                {s.site}
              </span>
              {over && (
                <span
                  style={{
                    position: 'absolute',
                    top: 10,
                    right: 10,
                    fontSize: 10,
                    fontWeight: 700,
                    padding: '4px 9px',
                    borderRadius: 99,
                    background: '#B91C1C',
                    color: '#fff',
                  }}
                >
                  Over limit
                </span>
              )}
              {score > 0 && s === topStay && (
                <span
                  style={{
                    position: 'absolute',
                    bottom: 10,
                    right: 10,
                    fontSize: 10,
                    fontWeight: 700,
                    padding: '4px 9px',
                    borderRadius: 99,
                    background: 'var(--grad)',
                    color: 'var(--onGrad)',
                  }}
                >
                  Crew favourite
                </span>
              )}
            </div>
            <div style={{ padding: '12px 14px 14px' }}>
              <b className="grot" style={{ fontSize: 14.5 }}>
                {s.title}
              </b>
              <div style={{ fontSize: 11, color: 'var(--soft)', marginTop: 3 }}>
                {s.host} · {s.hood} · ★ {s.rating} · {s.blurb}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, gap: 8 }}>
                <Voters row={row} members={members} />
                <span className="grot" style={{ fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap', color: over ? red : 'var(--ink)' }}>
                  ${s.perNight}
                  <span style={{ fontSize: 10, color: 'var(--soft)', fontWeight: 500 }}>/person/night</span>
                </span>
              </div>
              <VoteRow voteKey={'stay:' + s.id} label={s.title} row={row} />
            </div>
          </Reveal>
        );
      })}

      {/* Activities */}
      <div style={{ ...eyebrow, margin: '18px 4px 8px' }}>What we do · ranked by the crew</div>
      {spots.length === 0 && (
        <div style={{ ...card, textAlign: 'center', borderStyle: 'dashed' }}>
          <b className="grot" style={{ fontSize: 14 }}>
            Nothing to vote on yet
          </b>
          <p style={{ fontSize: 12, color: 'var(--soft)', margin: '6px 0 10px' }}>
            Drop a TikTok, Reel or blog link and the scanner finds the places.
          </p>
          <button type="button" className="press grot" onClick={() => setTripView('map')} style={{ ...press(0.95), ...ghostBtn }}>
            Open the link scanner
          </button>
        </div>
      )}
      {rankedSpots.map((s) => {
        const row = d.votes['spot:' + s.id];
        const score = scoreOf(row);
        return (
          <Reveal
            key={s.id}
            style={{ ...card, padding: '13px 14px', borderRadius: 22, borderLeft: score > 0 ? '3px solid var(--honey)' : '1px solid var(--line)' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={catChip(s.category)} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <b className="grot" style={{ fontSize: 14.5 }}>
                  {s.name}
                </b>
                <div style={{ fontSize: 11, color: 'var(--soft)', marginTop: 2 }}>
                  {catLabel(s.category)} · {s.duration} min{s.cost ? ' · $' + s.cost + ' pp' : ' · free'}
                  {s.source ? ' · via ' + s.source : ''}
                </div>
              </div>
              <span
                className="grot"
                style={{ fontSize: 12, fontWeight: 700, color: score > 0 ? 'var(--honey)' : score < 0 ? red : 'var(--soft)' }}
              >
                {score > 0 ? '+' + score : score}
              </span>
            </div>
            <div style={{ marginTop: 8 }}>
              <Voters row={row} members={members} />
            </div>
            <VoteRow voteKey={'spot:' + s.id} label={s.name} row={row} />
          </Reveal>
        );
      })}

      {/* AI plan */}
      <div style={{ paddingTop: 8 }}>
        <button
          type="button"
          className="press ctaBtn"
          onClick={onBuildPlan}
          disabled={building}
          style={{ ...press(0.96), width: '100%', borderRadius: 999, minHeight: 50, fontSize: 12.5, letterSpacing: '.08em' }}
        >
          ✦ Turn top votes into a plan
        </button>
        <p style={{ fontSize: 11, color: 'var(--soft)', textAlign: 'center', margin: '7px 0 0' }}>
          {shortlist.length} activities and {topStay ? '1 stay' : 'no stay yet'} make the cut · must-haves are always placed
        </p>
      </div>
    </>
  );
}

const ghostBtn: CSSProperties = {
  background: 'none',
  border: '1px solid var(--lineB)',
  color: 'var(--ink)',
  borderRadius: 999,
  minHeight: 44,
  padding: '10px 14px',
  fontWeight: 600,
  fontSize: 11,
  letterSpacing: '.06em',
  textTransform: 'uppercase',
  cursor: 'pointer',
};
