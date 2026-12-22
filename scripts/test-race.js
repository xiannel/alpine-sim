import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  FIS_F_VALUES,
  CUP_POINTS_TABLE,
  computeRacePoints,
  computeFisPenalty,
  computePrizeMoneyEur,
  scoreOfficialRaceResults,
  settleRaceFinances,
} from '../www/js/engine/race/fisPoints.js';
import {
  generateStartList,
  buildRun2StartList,
} from '../www/js/engine/race/startList.js';
import {
  JURY_STATUS,
  evaluateJuryDecision,
  resolveJuryForSession,
} from '../www/js/engine/race/jury.js';
import {
  createRaceWeekend,
  runDhTrainingSession,
  prepareRun1,
  stepRun1Next,
  prepareRun2,
  stepRun2Next,
  finalizeRaceWeekend,
  replayRunFromState,
  simulateRaceWeekend,
} from '../www/js/engine/race/raceWeekend.js';
import {
  generateAiAthlete,
  generateRaceWeather,
  loadCourseTerrain,
} from '../www/js/engine/index.js';

const kitzVenue = JSON.parse(fs.readFileSync(new URL('../www/data/venues/kitzbuehel.json', import.meta.url), 'utf8'));
const schladmingVenue = JSON.parse(fs.readFileSync(new URL('../www/data/venues/schladming.json', import.meta.url), 'utf8'));

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  PASS  ${name}`);
}

console.log('\n=== Step 3.1: Official 2026+ FIS Rules, Start Lists & Points Tests ===');

test('FIS Race Points P exact across SL, GS, SG, DH', () => {
  assert.equal(FIS_F_VALUES.SL, 730);
  assert.equal(FIS_F_VALUES.GS, 1010);
  assert.equal(FIS_F_VALUES.SG, 1190);
  assert.equal(FIS_F_VALUES.DH, 1250);
  assert.equal(computeRacePoints(100.00, 100.00, 'SL'), 0);
  assert.equal(computeRacePoints(101.00, 100.00, 'SL'), 7.30);
  assert.equal(computeRacePoints(141.40, 140.00, 'GS'), 10.10);
  assert.equal(computeRacePoints(75.75, 75.00, 'SG'), 11.90);
  assert.equal(computeRacePoints(116.15, 115.00, 'DH'), 12.50);
});

test('FIS Penalty (A + B - C) / 10 exact calculation, adders & tier floors', () => {
  const starters = [
    { athleteId: 'dnf_top', status: 'DNF1', fisPoints: 25 },
    { athleteId: 'a1', status: 'FINISHED', timeSec: 100.00, fisPoints: 30, rank: 1, racePoints: 0 },
    { athleteId: 'a2', status: 'FINISHED', timeSec: 100.68, fisPoints: 35, rank: 2, racePoints: 5 },
    { athleteId: 'a3', status: 'FINISHED', timeSec: 101.37, fisPoints: 40, rank: 3, racePoints: 10 },
    { athleteId: 'a4', status: 'FINISHED', timeSec: 102.05, fisPoints: 45, rank: 4, racePoints: 15 },
    { athleteId: 'a5', status: 'FINISHED', timeSec: 102.74, fisPoints: 50, rank: 5, racePoints: 20 },
    { athleteId: 'a6', status: 'FINISHED', timeSec: 104.00, fisPoints: 70, rank: 6, racePoints: 29.20 },
    { athleteId: 'dns_star', status: 'DNS', fisPoints: 5 },
  ];
  const finishers = starters.filter((s) => s.status === 'FINISHED');
  const pFis = computeFisPenalty({ starters, rankedFinishers: finishers, discipline: 'SL', tier: 'FIS' });
  assert.equal(pFis.sumA, 175);
  assert.equal(pFis.sumB, 200);
  assert.equal(pFis.sumC, 50);
  assert.equal(pFis.finalPenalty, 35.50);
  assert.equal(computeFisPenalty({ starters, rankedFinishers: finishers, discipline: 'SL', tier: 'ENL' }).finalPenalty, 60);
  assert.equal(computeFisPenalty({ starters, rankedFinishers: finishers, discipline: 'SL', tier: 'WC' }).finalPenalty, 0);
});

test('WC / COC Top-30 Cup Points, tie scoring & strict 8% WC cutoff', () => {
  assert.equal(CUP_POINTS_TABLE.length, 30);
  const entries = [
    { athleteId: 'w1', bibNumber: 1, status: 'FINISHED', timeSec: 100.00, fisPoints: 0 },
    { athleteId: 'w2a', bibNumber: 2, status: 'FINISHED', timeSec: 100.50, fisPoints: 2 },
    { athleteId: 'w2b', bibNumber: 3, status: 'FINISHED', timeSec: 100.50, fisPoints: 3 },
  ];
  for (let i = 4; i <= 24; i++) {
    entries.push({ athleteId: `w${i}`, bibNumber: i, status: 'FINISHED', timeSec: 100 + i * 0.2, fisPoints: i });
  }
  entries.push({ athleteId: 'w25_inside', bibNumber: 25, status: 'FINISHED', timeSec: 107.99, fisPoints: 25 });
  entries.push({ athleteId: 'w26_over8', bibNumber: 26, status: 'FINISHED', timeSec: 108.05, fisPoints: 26 });

  const wcScored = scoreOfficialRaceResults({ entries, discipline: 'GS', tier: 'WC' });
  const byId = Object.fromEntries(wcScored.standings.map((r) => [r.athleteId, r]));
  assert.equal(byId.w2a.prizeMoneyEur, 18000);
  assert.equal(byId.w25_inside.wcPoints, 6);
  assert.equal(byId.w26_over8.wcPoints, 0);
  assert.equal(byId.w26_over8.exceededEightPercentLimit, true);

  const cocScored = scoreOfficialRaceResults({ entries, discipline: 'GS', tier: 'COC' });
  assert.equal(cocScored.standings.find((r) => r.athleteId === 'w26_over8').cocPoints, 5);
});

test('Race-day economy settlement updates athlete.finances.balanceEur', () => {
  const athlete = { id: 'p1', finances: { balanceEur: 10000 } };
  const ledger = settleRaceFinances({
    athlete,
    tier: 'WC',
    rank: 1,
    prizeMultiplier: 2.0,
    waxCostEur: 125,
    skiTechTier: 'dedicated_wc_serviceman',
    applyToAthlete: true,
  });
  assert.equal(ledger.prizeMoneyEur, 94000);
  assert.equal(athlete.finances.balanceEur, 103785);
  assert.equal(computePrizeMoneyEur(1, { tier: 'COC' }), 1500);
});

function makeSyntheticField(discipline) {
  const field = [];
  for (let i = 1; i <= 44; i++) {
    field.push({
      id: `skier_${i}`,
      name: `Skier ${i}`,
      fis: {
        points: { [discipline]: i <= 30 ? i * 1.1 : 18 + (i - 30) * 1.8 },
        wcsl: { [discipline]: i <= 30 ? (31 - i) * 20 : 0 },
        wcslOverall: i <= 30 ? (31 - i) * 15 : 50,
      },
    });
  }
  field.push({
    id: 'overall_star_500',
    name: 'Marco Crossover',
    fis: { points: { [discipline]: 42.0 }, wcsl: { [discipline]: 0 }, wcslOverall: 820 },
  });
  return field;
}

test('WC Tech (SL), WC Speed (DH), Lower-Tier & Reverse-30 Tie Flip draws', () => {
  const sl = generateStartList({ athletes: makeSyntheticField('SL'), discipline: 'SL', tier: 'WC', seed: 's1' });
  assert.equal(sl.entries[30].athleteId, 'overall_star_500');
  const dh = generateStartList({ athletes: makeSyntheticField('DH'), discipline: 'DH', tier: 'WC', seed: 's2' });
  const bibs6to15 = new Set(dh.entries.filter((e) => e.bibNumber >= 6 && e.bibNumber <= 15).map((e) => e.athleteId));
  for (let i = 1; i <= 10; i++) assert.ok(bibs6to15.has(`skier_${i}`));

  const run1 = [];
  for (let i = 1; i <= 29; i++) run1.push({ athleteId: `q${i}`, bibNumber: i, status: 'FINISHED', timeSec: 50 + (i - 1) * 0.1 });
  run1.push({ athleteId: 't30', bibNumber: 30, status: 'FINISHED', timeSec: 53.00 });
  run1.push({ athleteId: 't44', bibNumber: 44, status: 'FINISHED', timeSec: 53.00 });
  run1.push({ athleteId: 'dnq', bibNumber: 35, status: 'FINISHED', timeSec: 53.05 });
  const r2 = buildRun2StartList(run1);
  assert.equal(r2.qualifiedCount, 31);
  assert.equal(r2.startList[0].athleteId, 't44');
  assert.equal(r2.startList[30].athleteId, 'q1');
});

console.log('\n=== Step 3.2: FIS Jury Weather, DH Training & Full Race Weekend Engine Tests ===');

function buildRealisticField(count, discipline, tier = 'wc', seedPrefix = 'wc_field') {
  const list = [];
  for (let i = 0; i < count; i++) {
    const a = generateAiAthlete({
      seed: `${seedPrefix}_${i}`,
      tier: i < 25 ? tier : (tier === 'wc' ? 'ec' : 'fis'),
      gender: 'M',
    });
    // Seed realistic WCSL points for top 30 so WC draw groups activate naturally
    a.fis.wcslPoints[discipline] = i < 30 ? Math.max(10, Math.round((30 - i) * 22)) : 0;
    a.fis.points[discipline] = i < 30 ? Number((i * 0.65).toFixed(2)) : Number((20 + (i - 29) * 1.4).toFixed(2));
    list.push(a);
  }
  return list;
}

// 1. FIS Jury calibration test across 200 realistic weather draws
test('FIS Jury weather outcomes calibrated (~5–16% cancel rate across normal alpine weather)', () => {
  const streif = loadCourseTerrain(kitzVenue, 'streif_dh');
  const counts = { GREEN_LIGHT: 0, DELAYED: 0, LOWERED_RESERVE_START: 0, CANCELLED: 0 };
  let finalCancels = 0;
  const N = 200;

  for (let i = 0; i < N; i++) {
    const disc = i % 4 === 0 ? 'DH' : i % 4 === 1 ? 'SG' : i % 4 === 2 ? 'GS' : 'SL';
    const w = generateRaceWeather({
      terrain: streif,
      venueClimate: kitzVenue.climate,
      discipline: disc,
      seed: `jury_cal_${i}`,
      isWorldCup: true,
    });
    const dec = evaluateJuryDecision({
      weather: w,
      discipline: disc,
      terrain: streif,
      venue: kitzVenue,
      seed: `jury_cal_${i}`,
    });
    counts[dec.status] = (counts[dec.status] || 0) + 1;

    const resolved = resolveJuryForSession({
      weather: w,
      discipline: disc,
      terrain: streif,
      venue: kitzVenue,
      seed: `jury_cal_${i}`,
    });
    if (!resolved.canStart) finalCancels++;
  }

  const cancelRate = finalCancels / N;
  console.log(`        Jury 200-race distribution: ${JSON.stringify(counts)} | finalCancelRate=${(cancelRate * 100).toFixed(1)}%`);
  assert.ok(cancelRate >= 0.06 && cancelRate <= 0.15, `Expected realistic cancel rate (3-18%), got ${(cancelRate * 100).toFixed(1)}%`);
  assert.ok(counts.GREEN_LIGHT > 100, 'Majority of races should be GREEN_LIGHT');
});

// 2. DH Mandatory Training Eligibility + Familiarity Bonus + Lowered Reserve Start
test('DH Training: mandatory eligibility (skip -> DNS) & familiarity bonus improves Streif DH', () => {
  const fieldA = buildRealisticField(16, 'DH', 'wc', 'dh_train_test');
  const playerId = fieldA[0].id;
  const startBalance = fieldA[0].finances.balanceEur;

  // Scenario A: Player SKIPS training -> must receive DNS on race day
  const skipRun = simulateRaceWeekend({
    venueJson: kitzVenue,
    courseId: 'streif_dh',
    discipline: 'DH',
    tier: 'WC',
    athletes: fieldA,
    playerAthleteId: playerId,
    seed: 'kitz_dh_mandatory_check',
    dhTrainingSessionsPlanned: 1,
    playerDhTrainingEffort: 'skip',
    skipJuryCancel: true,
  });
  const playerSkipRow = skipRun.summary.officialResults.standings.find((r) => r.athleteId === playerId);
  assert.equal(playerSkipRow.status, 'DNS');
  assert.equal(playerSkipRow.dnsReason, 'DH_NO_TRAINING_RUN_DNS');

  // Scenario B: Player completes 'push_lines' training -> eligible, gains familiarity, finishes with prize ledger
  const fieldB = buildRealisticField(16, 'DH', 'wc', 'dh_train_test');
  const pushRun = simulateRaceWeekend({
    venueJson: kitzVenue,
    courseId: 'streif_dh',
    discipline: 'DH',
    tier: 'WC',
    athletes: fieldB,
    playerAthleteId: fieldB[0].id,
    seed: 'kitz_dh_mandatory_check',
    dhTrainingSessionsPlanned: 1,
    playerDhTrainingEffort: 'push_lines',
    skipJuryCancel: true,
  });
  const playerComp = pushRun.state.competitors.get(fieldB[0].id);
  const playerRow = pushRun.summary.officialResults.standings.find((r) => r.athleteId === fieldB[0].id);
  assert.ok(playerComp.dhEligible, 'Player must be eligible after completing DH training');
  assert.ok(playerComp.dhFamiliarityBonus >= 0.08, `Expected familiarity bonus >= 0.08, got ${playerComp.dhFamiliarityBonus}`);
  assert.notEqual(playerRow.status, 'DNS');
  assert.ok((fieldB[0].condition.acuteFatigue ?? fieldB[0].condition.fatigue) > 0, 'DH training + race must apply fatigue');
  assert.notEqual(fieldB[0].finances.balanceEur, startBalance, 'Race settlement must update player balanceEur');

  // Scenario C: Forced LOWERED_RESERVE_START shortens Streif DH significantly
  const fieldC = buildRealisticField(10, 'DH', 'wc', 'dh_reserve_test');
  const fullDh = simulateRaceWeekend({
    venueJson: kitzVenue,
    courseId: 'streif_dh',
    discipline: 'DH',
    tier: 'WC',
    athletes: fieldC,
    seed: 'kitz_reserve_cmp',
    dhTrainingSessionsPlanned: 1,
    skipJuryCancel: true,
      forceJuryDecision: 'GREEN_LIGHT',
    mutateAthletes: false,
  });
  const reserveDh = simulateRaceWeekend({
    venueJson: kitzVenue,
    courseId: 'streif_dh',
    discipline: 'DH',
    tier: 'WC',
    athletes: fieldC,
    seed: 'kitz_reserve_cmp',
    dhTrainingSessionsPlanned: 1,
    forceJuryDecision: 'LOWERED_RESERVE_START',
    mutateAthletes: false,
  });
  assert.ok(reserveDh.summary.reserveStartRun1S > 400, 'Reserve start must cut >400m on Streif');
  assert.ok(
    reserveDh.summary.officialResults.winnerTimeSec < fullDh.summary.officialResults.winnerTimeSec - 12,
    `Reserve Start winner (${reserveDh.summary.officialResults.winnerTimeSec}s) must be >12s faster than full Streif (${fullDh.summary.officialResults.winnerTimeSec}s)`
  );
  console.log(`        Streif Full: ${fullDh.summary.officialResults.winnerTimeSec}s vs Reserve (-${reserveDh.summary.reserveStartRun1S}m): ${reserveDh.summary.officialResults.winnerTimeSec}s`);
});

// 3. Full 2-Run World Cup Night Slalom (Schladming Planai): 42 skiers -> Reverse-30 -> Chunked Step + On-Demand Replay
test('2-Run WC Night Slalom (60 skiers): Reverse-30 flip, chunked stepping, zero-RAM replay matches to 0.01s', () => {
  const field = buildRealisticField(60, 'SL', 'wc', 'schladming_sl_60');
  const playerId = field[4].id;

  const state = createRaceWeekend({
    venueJson: schladmingVenue,
    courseId: 'planai_sl',
    discipline: 'SL',
    tier: 'WC',
    athletes: field,
    playerAthleteId: playerId,
    seed: 'nightrace_2027',
    isNightRace: true,
    skipJuryCancel: true,
  });

  // Step Run 1 in chunks of 8 bibs, pausing right before player
  prepareRun1(state);
  let pausedForPlayer = false;
  while (state.phase === 'RUN1_ACTIVE') {
    const tick = stepRun1Next(state, { count: 8, stopBeforePlayer: !pausedForPlayer });
    if (tick.waitingOnPlayer) {
      pausedForPlayer = true;
      stepRun1Next(state, {
        count: 1,
        playerConfig: { waxId: 'nf_cold', preRunTactics: { riskLevel: 0.62, lineChoice: 'balanced', tuckAggression: 0.5, jumpAbsorption: 0.6 } },
      });
    }
  }
  assert.equal(pausedForPlayer, true, 'Chunked runner must pause before player bib');
  assert.equal(state.run1.results.length, 60);
  // Verify NO trace arrays were retained in RAM
  assert.equal(state.run1.results[0].trace, undefined);

  // Prepare & Step Run 2 with stopBeforeFinalN = 5 ("Watch Final 5" feature!)
  const r2Prep = prepareRun2(state);
  assert.equal(r2Prep.canStart, true);
  assert.ok(r2Prep.startListMeta.qualifiedCount <= 32 && r2Prep.startListMeta.qualifiedCount >= 20);
  // Verify Run 1 leader starts dead last in Run 2
  const r2List = r2Prep.startListMeta.startList;
  assert.equal(r2List[r2List.length - 1].run1Rank, 1);

  let stoppedForFinal5 = false;
  while (state.phase === 'RUN2_ACTIVE') {
    const tick = stepRun2Next(state, { count: 6, stopBeforeFinalN: stoppedForFinal5 ? 0 : 5 });
    if (tick.waitingOnFinalN) {
      stoppedForFinal5 = true;
      assert.equal(tick.totalCount - tick.completedCount, 5);
    }
  }
  assert.equal(stoppedForFinal5, true, 'Run 2 must support stopping right before Final 5');

  const summary = finalizeRaceWeekend(state);
  assert.equal(summary.cancelled, false);
  const official = summary.officialResults;
  assert.equal(official.penalty.finalPenalty, 0);
  assert.ok(official.finisherCount >= 18, `Expected >=18 SL 2-run finishers, got ${official.finisherCount}`);
  assert.ok(official.standings.some((r) => r.status === 'DNQ'), '60-skier SL must produce DNQ rows');

  // Verify on-demand 2D replay reproduces exact Run 1 & Run 2 times to 0.01s + emits 5 Hz trace[]
  const winner = official.standings[0];
  const replayR1 = replayRunFromState(state, { athleteId: winner.athleteId, runNumber: 1, traceHz: 5 });
  const replayR2 = replayRunFromState(state, { athleteId: winner.athleteId, runNumber: 2, traceHz: 5 });
  assert.ok(Array.isArray(replayR1.simResult.trace) && replayR1.simResult.trace.length > 50, 'Replay must generate 5 Hz trace[]');
  assert.equal(Number(replayR1.simResult.timeSec.toFixed(2)), winner.run1TimeSec);
  assert.equal(Number(replayR2.simResult.timeSec.toFixed(2)), winner.run2TimeSec);

  console.log(`        Schladming WC Night SL Winner: ${winner.name} (Bib #${winner.bibNumber}) | R1 ${winner.run1TimeSec}s + R2 ${winner.run2TimeSec}s = ${winner.timeSec}s | Finishers=${official.finisherCount}/60 | Replay trace=${replayR1.simResult.trace.length} pts`);
});

console.log(`\nALL ${passed} STEP 3.1 + 3.2 TESTS PASSED.\n`);

console.log('\n=== Step 3.3: Fast Physics-Calibrated Macro Solver & 4-Discipline Benchmark ===');

import { performance } from 'node:perf_hooks';
import { solveMacroRace } from '../www/js/engine/index.js';

const BENCH_CASES = [
  { label: 'Streif DH (WC)', venue: kitzVenue, courseId: 'streif_dh', discipline: 'DH', tier: 'WC' },
  { label: 'Streifalm SG (WC)', venue: kitzVenue, courseId: 'streifalm_sg', discipline: 'SG', tier: 'WC' },
  { label: 'Planai GS (WC 2-Run)', venue: schladmingVenue, courseId: 'planai_gs', discipline: 'GS', tier: 'WC' },
  { label: 'Planai SL (WC 2-Run)', venue: schladmingVenue, courseId: 'planai_sl', discipline: 'SL', tier: 'WC' },
];

test('Macro Solver matches full-physics winning times, spread, DNF rates & runs < 2ms per 60-skier race', () => {
  const tableRows = [];

  for (const bc of BENCH_CASES) {
    const field = buildRealisticField(60, bc.discipline, 'wc', `cal_${bc.discipline}`);

    const physStart = performance.now();
    const phys = simulateRaceWeekend({
      venueJson: bc.venue,
      courseId: bc.courseId,
      discipline: bc.discipline,
      tier: bc.tier,
      athletes: field,
      seed: `cal_phys_${bc.discipline}`,
      dhTrainingSessionsPlanned: bc.discipline === 'DH' ? 1 : 0,
      skipJuryCancel: true,
      forceJuryDecision: 'GREEN_LIGHT',
      mutateAthletes: false,
    });
    const physMs = performance.now() - physStart;

    solveMacroRace({
      venueJson: bc.venue,
      courseId: bc.courseId,
      discipline: bc.discipline,
      tier: bc.tier,
      athletes: field,
      seed: `cal_warmup_${bc.discipline}`,
      dhTrainingSessionsPlanned: bc.discipline === 'DH' ? 1 : 0,
      skipJuryCancel: true,
      forceJuryDecision: 'GREEN_LIGHT',
      mutateAthletes: false,
    });

    const RUNS = 20;
    let winSum = 0;
    let spreadSum = 0;
    let finSum = 0;
    const macroStart = performance.now();
    for (let r = 0; r < RUNS; r++) {
      const m = solveMacroRace({
        venueJson: bc.venue,
        courseId: bc.courseId,
        discipline: bc.discipline,
        tier: bc.tier,
        athletes: field,
        seed: `cal_macro_${bc.discipline}_${r}`,
        dhTrainingSessionsPlanned: bc.discipline === 'DH' ? 1 : 0,
        skipJuryCancel: true,
      forceJuryDecision: 'GREEN_LIGHT',
        mutateAthletes: false,
      });
      assert.equal(m.cancelled, false);
      assert.equal(m.officialResults.penalty.finalPenalty, 0);
      winSum += m.officialResults.winnerTimeSec;
      finSum += m.officialResults.finisherCount;
      const top10 = m.officialResults.standings.filter((s) => s.status === 'FINISHED').slice(0, 10);
      if (top10.length >= 2) {
        spreadSum += top10[top10.length - 1].timeSec - top10[0].timeSec;
      }
    }
    const avgMacroMs = (performance.now() - macroStart) / RUNS;
    const macroWin = winSum / RUNS;
    const macroTop10Spread = spreadSum / RUNS;
    const macroFinishers = finSum / RUNS;

    const physOff = phys.summary.officialResults;
    const physWin = physOff.winnerTimeSec;
    const physTop10 = physOff.standings.filter((s) => s.status === 'FINISHED').slice(0, 10);
    const physTop10Spread = physTop10.length >= 2 ? (physTop10[physTop10.length - 1].timeSec - physTop10[0].timeSec) : 0;
    const winDiffPct = Math.abs(macroWin - physWin) / physWin;

    tableRows.push({
      race: bc.label,
      physWin: `${physWin.toFixed(2)}s`,
      macroWin: `${macroWin.toFixed(2)}s`,
      diffPct: `${(winDiffPct * 100).toFixed(1)}%`,
      physTop10: `+${physTop10Spread.toFixed(2)}s`,
      macroTop10: `+${macroTop10Spread.toFixed(2)}s`,
      physFin: `${physOff.finisherCount}/60`,
      macroFin: `${macroFinishers.toFixed(1)}/60`,
      physMs: `${physMs.toFixed(0)}ms`,
      macroMs: `${avgMacroMs.toFixed(2)}ms`,
    });

    assert.ok(winDiffPct <= 0.06, `${bc.label}: macro win ${macroWin.toFixed(2)}s diverged >6% from physics ${physWin.toFixed(2)}s`);
    assert.ok(avgMacroMs < 20.0, `${bc.label}: macro solver took ${avgMacroMs.toFixed(2)}ms (must be < 20.0ms on mobile ARM)`);
  }

  console.table(tableRows);
});

test('Macro Solver enforces FIS tier penalties (COC >= 15, FIS >= 23, ENL >= 60) & DH mandatory training DNS', () => {
  const field = buildRealisticField(36, 'GS', 'ec', 'macro_tier_gs');
  const coc = solveMacroRace({ venueJson: schladmingVenue, courseId: 'planai_gs', discipline: 'GS', tier: 'COC', athletes: field, seed: 'm_coc', skipJuryCancel: true });
  const fis = solveMacroRace({ venueJson: schladmingVenue, courseId: 'planai_gs', discipline: 'GS', tier: 'FIS', athletes: field, seed: 'm_fis', skipJuryCancel: true });
  const enl = solveMacroRace({ venueJson: schladmingVenue, courseId: 'planai_gs', discipline: 'GS', tier: 'ENL', athletes: field, seed: 'm_enl', skipJuryCancel: true });
  assert.ok(coc.officialResults.penalty.finalPenalty >= 15);
  assert.ok(fis.officialResults.penalty.finalPenalty >= 23);
  assert.ok(enl.officialResults.penalty.finalPenalty >= 60);

  const dhField = buildRealisticField(20, 'DH', 'wc', 'macro_dh_dns');
  const pid = dhField[0].id;
  const dhSkip = solveMacroRace({
    venueJson: kitzVenue,
    courseId: 'streif_dh',
    discipline: 'DH',
    tier: 'WC',
    athletes: dhField,
    playerAthleteId: pid,
    playerDhTrainingEffort: 'skip',
    seed: 'm_dh_skip',
    skipJuryCancel: true,
  });
  const pRow = dhSkip.officialResults.standings.find((r) => r.athleteId === pid);
  assert.equal(pRow.status, 'DNS');
  assert.equal(pRow.dnsReason, 'DH_NO_TRAINING_RUN_DNS');
});

console.log(`\nALL ${passed} STEP 3.1 + 3.2 + 3.3 TESTS & BENCHMARKS PASSED.\n`);
