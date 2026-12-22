/**
 * Automated Solo-Dev Realism & Anti-Lockdown Guardrail (npm run test:realism).
 * Verifies systemic alpine realism across all 8 Men's & Women's WC disciplines
 * (skill separation, realistic gaps, DNF rates, and emergent winner variety —
 * never hardcoding a single skier's rank), plus Interactive Macro 2D Replay parity.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import {
  buildRosterRaceField,
  solveMacroRace,
  createRaceWeekend,
  runDhTrainingSession,
  prepareRun1,
  stepRun1Next,
  prepareRun2,
  stepRun2Next,
  finalizeRaceWeekend,
  replayRunFromState,
} from '../www/js/engine/index.js';

function findVenue(dir, id) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      const r = findVenue(p, id);
      if (r) return r;
    } else if (e.name.endsWith('.json')) {
      const o = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (o?.id === id) return o;
    }
  }
  throw new Error(`Venue not found: ${id}`);
}

const EVENTS = [
  { gender: 'M', disc: 'DH', venueId: 'kitzbuehel', courseId: 'streif_dh' },
  { gender: 'M', disc: 'SG', venueId: 'kitzbuehel', courseId: 'streifalm_sg' },
  { gender: 'M', disc: 'GS', venueId: 'soelden', courseId: 'rettenbach_gs' },
  { gender: 'M', disc: 'SL', venueId: 'levi', courseId: 'levi_black_sl' },
  { gender: 'W', disc: 'DH', venueId: 'copper_mountain', courseId: 'copper_speed_dh' },
  { gender: 'W', disc: 'SG', venueId: 'copper_mountain', courseId: 'copper_speed_sg' },
  { gender: 'W', disc: 'GS', venueId: 'soelden', courseId: 'rettenbach_gs' },
  { gender: 'W', disc: 'SL', venueId: 'levi', courseId: 'levi_black_sl' },
];

const RACES = 25;
const t0 = performance.now();
console.log(`=== Systemic Realism & Anti-Lockdown Check (Macro v2.1, ${RACES} WC Races x 8 Events) ===`);
console.log('Evt  | Top10Win% | UniqW | #1->10 | TailGap | DNF%  | Top 3 Avg Pace');
console.log('-----+-----------+-------+--------+---------+-------+--------------------------------------------');

for (const ev of EVENTS) {
  const venue = findVenue('www/data/venues', ev.venueId);
  const field = await buildRosterRaceField({ gender: ev.gender, discipline: ev.disc, raceTier: 'WC', fieldSize: 60 });
  const top10Ids = new Set(field.slice(0, 10).map((a) => a.id));
  const tailIds = new Set(field.slice(45).map((a) => a.id));

  const stats = new Map();
  for (const a of field) {
    stats.set(a.id, { name: a.name, fin: 0, wins: 0, pods: 0, sumGap: 0 });
  }

  let top10Wins = 0;
  let spread10Sum = 0;
  let top10GapSum = 0;
  let top10GapN = 0;
  let tailGapSum = 0;
  let tailGapN = 0;
  let dnfTotal = 0;
  let startsTotal = 0;
  const uniqueWinners = new Set();

  for (let r = 0; r < RACES; r++) {
    const res = solveMacroRace({
      venueJson: venue,
      courseId: ev.courseId,
      discipline: ev.disc,
      tier: 'WC',
      athletes: field,
      seed: `realism_${ev.gender}_${ev.disc}_${r}`,
      forceJuryDecision: 'GREEN_LIGHT',
      skipJuryCancel: true,
      dhTrainingSessionsPlanned: ev.disc === 'DH' ? 1 : 0,
      mutateAthletes: false,
    });
    assert.equal(res.cancelled, false);
    const st = res.officialResults.standings;
    const fin = st.filter((x) => x.status === 'FINISHED');
    assert.ok(fin.length >= 15, `${ev.gender} ${ev.disc}: too few finishers (${fin.length})`);

    const winT = fin[0].timeSec;
    uniqueWinners.add(fin[0].athleteId);
    if (top10Ids.has(fin[0].athleteId)) top10Wins++;
    if (fin[9]) spread10Sum += (fin[9].timeSec - winT);

    for (let i = 0; i < fin.length; i++) {
      const row = fin[i];
      const gap = row.timeSec - winT;
      const s = stats.get(row.athleteId);
      s.fin++;
      s.sumGap += gap;
      if (i === 0) s.wins++;
      if (i < 3) s.pods++;
      if (top10Ids.has(row.athleteId)) { top10GapSum += gap; top10GapN++; }
      if (tailIds.has(row.athleteId)) { tailGapSum += gap; tailGapN++; }
    }
    for (const row of st) {
      startsTotal++;
      if (row.status === 'DNF' || row.status === 'DNF1' || row.status === 'DNF2') dnfTotal++;
    }
  }

  const ranked = [...stats.values()]
    .filter((s) => s.fin >= 5)
    .sort((a, b) => (a.sumGap / a.fin) - (b.sumGap / b.fin));

  const top10WinRate = top10Wins / RACES;
  const avgSpread10 = spread10Sum / RACES;
  const skillEdgeSec = (tailGapN > 0 && top10GapN > 0)
    ? (tailGapSum / tailGapN) - (top10GapSum / top10GapN)
    : avgSpread10;
  const dnfRate = dnfTotal / startsTotal;
  const top3Str = ranked.slice(0, 3).map((x) => `${x.name.split(' ').slice(-1)[0]}(${x.wins}W)`).join(', ');

  console.log(
    `${ev.gender} ${ev.disc} | ${(top10WinRate * 100).toFixed(0).padStart(8)}% | ` +
    `${String(uniqueWinners.size).padStart(5)} | ${avgSpread10.toFixed(2).padStart(5)}s | ` +
    `+${skillEdgeSec.toFixed(2).padStart(5)}s | ${(dnfRate * 100).toFixed(1).padStart(4)}% | ${top3Str}`
  );

  // Systemic guardrails: skill separates cleanly, gaps/DNFs feel authentic, AND no single-skier lockdown
  assert.ok(top10WinRate >= 0.44, `${ev.gender} ${ev.disc}: Top-10 WCSL win share too random (${(top10WinRate * 100).toFixed(0)}%)`);
  assert.ok(uniqueWinners.size >= 4, `${ev.gender} ${ev.disc}: too locked down — only ${uniqueWinners.size} unique winners in ${RACES} races`);
  assert.ok(avgSpread10 >= 0.35 && avgSpread10 <= 2.80, `${ev.gender} ${ev.disc}: #1->10 spread unrealistic (${avgSpread10.toFixed(2)}s)`);
  assert.ok(skillEdgeSec >= 0.80, `${ev.gender} ${ev.disc}: Top-10 vs Bibs 46-60 separation too flat (+${skillEdgeSec.toFixed(2)}s)`);
  assert.ok(dnfRate >= 0.02 && dnfRate <= 0.38, `${ev.gender} ${ev.disc}: DNF rate unrealistic (${(dnfRate * 100).toFixed(1)}%)`);
}

// Interactive Race Weekend + Macro Replay Synthesizer parity check (GS 2-Run + DH)
const kitz = findVenue('www/data/venues', 'kitzbuehel');
const soelden = findVenue('www/data/venues', 'soelden');
const menGs = await buildRosterRaceField({ gender: 'M', discipline: 'GS', raceTier: 'WC', fieldSize: 40 });
const st = createRaceWeekend({
  venueJson: soelden,
  courseId: 'rettenbach_gs',
  discipline: 'GS',
  tier: 'WC',
  athletes: menGs,
  playerAthleteId: menGs[0].id,
  seed: 'realism_wk_gs',
  forceJuryDecision: 'GREEN_LIGHT',
  skipJuryCancel: true,
  mutateAthletes: false,
});
prepareRun1(st);
stepRun1Next(st, { count: 100 });
prepareRun2(st);
stepRun2Next(st, { count: 100 });
const summary = finalizeRaceWeekend(st);
const winner = summary.officialResults.standings.find((r) => r.status === 'FINISHED');
assert.ok(winner, 'Interactive Macro GS must produce a winner');
const rep1 = replayRunFromState(st, { athleteId: winner.athleteId, runNumber: 1, traceHz: 5 });
const rep2 = replayRunFromState(st, { athleteId: winner.athleteId, runNumber: 2, traceHz: 5 });
assert.ok(rep1.simResult.trace.length > 100, 'Macro replay synthesizer must emit 5 Hz trace[]');
assert.equal(rep1.simResult.trace[rep1.simResult.trace.length - 1].t, winner.run1TimeSec, 'R1 trace end must match official time to 0.01s');
assert.equal(rep2.simResult.trace[rep2.simResult.trace.length - 1].t, winner.run2TimeSec, 'R2 trace end must match official time to 0.01s');

const menDh = await buildRosterRaceField({ gender: 'M', discipline: 'DH', raceTier: 'WC', fieldSize: 30 });
const dhSt = createRaceWeekend({
  venueJson: kitz,
  courseId: 'streif_dh',
  discipline: 'DH',
  tier: 'WC',
  athletes: menDh,
  playerAthleteId: menDh[0].id,
  seed: 'realism_wk_dh',
  forceJuryDecision: 'GREEN_LIGHT',
  skipJuryCancel: true,
  mutateAthletes: false,
});
runDhTrainingSession(dhSt, { playerEffort: 'test_gear' });
prepareRun1(dhSt);
stepRun1Next(dhSt, { count: 50 });
const dhFin = dhSt.run1.results.find((r) => r.status === 'FINISHED');
const dhRep = replayRunFromState(dhSt, { athleteId: dhFin.athleteId, runNumber: 1, traceHz: 5 });
assert.equal(dhRep.simResult.trace[dhRep.simResult.trace.length - 1].t, dhFin.timeSec, 'DH trace end must match official time to 0.01s');

console.log(`\nPASS  All 8 systemic realism + anti-lockdown guardrails & Interactive 2D Replay parity verified in ${(performance.now() - t0).toFixed(0)} ms!`);
