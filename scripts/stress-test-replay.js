/**
 * Multi-Discipline / Multi-Venue / Multi-Weather / Multi-Tier Replay Calibration Audit.
 * Measures broadcast live-delta realism, split parity, phantom overshoots, false-hope
 * finish flips, speed/G-load physics envelopes, and DNF timing sanity.
 */
import {
  queryCourses,
  loadVenue,
  buildRosterRaceField,
  createRaceWeekend,
  runDhTrainingSession,
  prepareRun1,
  stepRun1Next,
  prepareRun2,
  stepRun2Next,
  replayRunFromState,
  WEATHER_PRESETS,
} from '../www/js/engine/index.js';

const labelArg = process.argv.find((a) => a.startsWith('--label='));
const LABEL = labelArg ? labelArg.slice('--label='.length) : 'REPLAY AUDIT';
const STRICT = process.argv.includes('--strict');

const DISC_LIMITS = {
  DH: { minMaxKmh: 95, maxMaxKmh: 162, maxG: 3.6 },
  SG: { minMaxKmh: 80, maxMaxKmh: 138, maxG: 3.6 },
  GS: { minMaxKmh: 55, maxMaxKmh: 108, maxG: 3.6 },
  SL: { minMaxKmh: 34, maxMaxKmh: 76,  maxG: 3.6 },
};

function interpTAtS(tr, s) {
  if (!tr.length) return 0;
  if (s <= tr[0].s) return tr[0].t;
  const last = tr[tr.length - 1];
  if (s >= last.s) return last.t;
  let lo = 0;
  let hi = tr.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (tr[mid].s <= s) lo = mid;
    else hi = mid;
  }
  const a = tr[lo];
  const b = tr[hi];
  return a.t + (b.t - a.t) * ((s - a.s) / Math.max(1e-6, b.s - a.s));
}

function pickDiverseCourses(allCourses, disc, count = 3) {
  const pool = allCourses.filter((c) => {
    const ds = Array.isArray(c.disciplines) ? c.disciplines : [c.discipline];
    return ds.includes(disc) && (c.lengthM || 0) >= 350;
  });
  // Sort deterministically by lengthM to grab short/steep, mid, and long/gliding tracks
  pool.sort((a, b) => (a.lengthM || 0) - (b.lengthM || 0) || String(a.id).localeCompare(String(b.id)));
  if (pool.length <= count) return pool;
  const picks = [];
  const usedVenues = new Set();
  const idxs = [
    Math.floor(pool.length * 0.15),
    Math.floor(pool.length * 0.50),
    Math.floor(pool.length * 0.85),
  ];
  for (const idx of idxs) {
    let c = pool[idx];
    if (usedVenues.has(c.venueId)) {
      const alt = pool.find((x) => !usedVenues.has(x.venueId));
      if (alt) c = alt;
    }
    usedVenues.add(c.venueId);
    picks.push(c);
  }
  return picks;
}

const allCourses = await queryCourses({});
const rawWeather = Array.isArray(WEATHER_PRESETS) ? WEATHER_PRESETS : Object.values(WEATHER_PRESETS || {});
const weatherIds = rawWeather.map((w) => (typeof w === 'string' ? w : w?.id)).filter(Boolean);

const scenarios = [];
const discList = ['DH', 'SG', 'GS', 'SL'];
const tiers = ['WC', 'COC', 'ENL'];
const genders = ['M', 'W'];

let wCursor = 0;
for (const disc of discList) {
  const picked = pickDiverseCourses(allCourses, disc, 3);
  picked.forEach((course, idx) => {
    scenarios.push({
      disc,
      course,
      tier: tiers[idx % tiers.length],
      gender: genders[idx % genders.length],
      weatherPreset: weatherIds[wCursor++ % weatherIds.length],
      seed: `rep_audit_${disc}_${idx}`,
    });
  });
}

console.log(`\n=== ${LABEL} (${scenarios.length} races across DH/SG/GS/SL × 12 venues × ${weatherIds.length} weathers × M/W × WC/COC/ENL) ===`);

const statsByDisc = {};
for (const d of discList) {
  statsByDisc[d] = {
    runs: 0,
    dnfs: 0,
    signFlipsSum: 0,
    falseHope120m: 0,
    falseHopeEligible: 0,
    maxOvershoot: 0,
    p95Overshoots: [],
    maxStepJump: 0,
    maxSplitErr: 0,
    maxFinishErr: 0,
    speedViolations: 0,
    gViolations: 0,
    nonMonoTraces: 0,
    badDnfTime: 0,
    eventsTotal: 0,
  };
}

const venueCache = new Map();
const tStart = Date.now();

for (const sc of scenarios) {
  let venue = venueCache.get(sc.course.venueId);
  if (!venue) {
    venue = await loadVenue(sc.course.venueId);
    venueCache.set(sc.course.venueId, venue);
  }
  const field = await buildRosterRaceField({
    gender: sc.gender,
    discipline: sc.disc,
    raceTier: sc.tier,
    fieldSize: 18,
  });

  const isDh = sc.disc === 'DH';
  const st = createRaceWeekend({
    venueJson: venue,
    courseId: sc.course.id,
    discipline: sc.disc,
    tier: sc.tier,
    athletes: field,
    playerAthleteId: field[0].id,
    seed: sc.seed,
    weatherPreset: sc.weatherPreset,
    dhTrainingSessionsPlanned: isDh ? 1 : 0,
    skipJuryCancel: true,
    forceJuryDecision: 'GREEN',
    mutateAthletes: false,
  });

  if (isDh && st.phase === 'DH_TRAINING') {
    runDhTrainingSession(st, { playerEffort: 'test_gear', playerWaxId: null, playerTuneAfter: true });
  }
  prepareRun1(st);
  let guard = 0;
  while ((st.phase === 'RUN1_READY' || st.phase === 'RUN1_ACTIVE') && guard++ < field.length + 6) {
    stepRun1Next(st, { count: 1 });
  }

  const runConfigs = [{ runNumber: 1, results: st.run1?.results || [] }];

  // Also test Run 2 for GS/SL
  if ((sc.disc === 'GS' || sc.disc === 'SL') && st.phase === 'RUN2_READY') {
    prepareRun2(st);
    let g2 = 0;
    while ((st.phase === 'RUN2_READY' || st.phase === 'RUN2_ACTIVE') && g2++ < field.length + 6) {
      stepRun2Next(st, { count: 1 });
    }
    if (st.run2?.results?.length) {
      runConfigs.push({ runNumber: 2, results: st.run2.results });
    }
  }

  const agg = statsByDisc[sc.disc];
  const lim = DISC_LIMITS[sc.disc];

  for (const rc of runConfigs) {
    const fin = rc.results
      .filter((r) => r && r.status === 'FINISHED' && Number.isFinite(r.timeSec))
      .sort((a, b) => a.timeSec - b.timeSec);
    const dnfs = rc.results.filter((r) => r && r.status !== 'FINISHED' && r.status !== 'DNS');
    if (fin.length < 3) continue;

    const leadRow = fin[0];
    const leadRep = replayRunFromState(st, { athleteId: leadRow.athleteId, runNumber: rc.runNumber, traceHz: 5 });
    const leadTr = leadRep.simResult.trace;
    const leadSplits = leadRep.simResult.splits || [];
    const leadEndT = leadTr[leadTr.length - 1].t;
    const leadR1T = rc.runNumber === 2
      ? (st.run1?.results?.find((x) => x.athleteId === leadRow.athleteId)?.timeSec ?? 0)
      : 0;

    // Audit up to 10 finishers against leader ghost
    for (const row of fin.slice(1, 11)) {
      const rep = replayRunFromState(st, { athleteId: row.athleteId, runNumber: rc.runNumber, traceHz: 5 });
      const sim = rep.simResult;
      const tr = sim.trace || [];
      if (tr.length < 5) continue;

      agg.runs++;
      agg.eventsTotal += (sim.events || []).length;

      // Monotonicity + physics bounds
      let maxV = 0;
      let maxG = 0;
      let monoOk = true;
      for (let i = 0; i < tr.length; i++) {
        if (tr[i].speedMs * 3.6 > maxV) maxV = tr[i].speedMs * 3.6;
        if (tr[i].gLoad > maxG) maxG = tr[i].gLoad;
        if (i > 0 && (tr[i].t < tr[i - 1].t - 1e-6 || tr[i].s < tr[i - 1].s - 1e-6)) monoOk = false;
      }
      if (!monoOk) agg.nonMonoTraces++;
      if (maxV > lim.maxMaxKmh || (sc.tier === 'WC' && maxV < lim.minMaxKmh * 0.72)) agg.speedViolations++;
      if (maxG > lim.maxG) agg.gViolations++;

      // Finish & split parity
      const endS = tr[tr.length - 1].s;
      const endT = tr[tr.length - 1].t;
      agg.maxFinishErr = Math.max(agg.maxFinishErr, Math.abs(endT - sim.timeSec));
      const splits = sim.splits || [];
      for (const sp of splits) {
        if (!Number.isFinite(sp?.s) || !Number.isFinite(sp?.timeSec)) continue;
        const err = Math.abs(interpTAtS(tr, sp.s) - sp.timeSec);
        agg.maxSplitErr = Math.max(agg.maxSplitErr, err);
      }

      const r1T = rc.runNumber === 2
        ? (st.run1?.results?.find((x) => x.athleteId === row.athleteId)?.timeSec ?? 0)
        : 0;
      const r1Gap = rc.runNumber === 2 ? (r1T - leadR1T) : 0;

      // Build official split delta checkpoints
      const pts = [{ s: 0, d: r1Gap }];
      for (let k = 0; k < Math.min(splits.length, leadSplits.length); k++) {
        if (splits[k].s < endS - 10) {
          pts.push({ s: splits[k].s, d: (splits[k].timeSec - leadSplits[k].timeSec) + r1Gap });
        }
      }
      const finDelta = (endT - leadEndT) + r1Gap;
      pts.push({ s: endS, d: finDelta });

      let prevD = null;
      let prevSign = 0;
      let flips = 0;
      let flashedGreenLate = false;
      const prevBeamDelta = pts.length >= 2 ? pts[pts.length - 2].d : r1Gap;

      for (let i = 1; i < tr.length; i++) {
        const d = (tr[i].t - interpTAtS(leadTr, tr[i].s)) + r1Gap;
        if (prevD !== null) agg.maxStepJump = Math.max(agg.maxStepJump, Math.abs(d - prevD));
        const sgn = d <= 0.004 ? -1 : 1;
        if (prevSign !== 0 && sgn !== prevSign) flips++;
        if (tr[i].s >= endS - 120 && tr[i].s <= endS - 15 && d < -0.02) flashedGreenLate = true;
        prevD = d;
        prevSign = sgn;
      }

      if (prevBeamDelta > 0.01 && finDelta > 0.01) {
        agg.falseHopeEligible++;
        if (flashedGreenLate) agg.falseHope120m++;
      }

      let runMaxOver = 0;
      for (let k = 0; k < pts.length - 1; k++) {
        const loD = Math.min(pts[k].d, pts[k + 1].d);
        const hiD = Math.max(pts[k].d, pts[k + 1].d);
        for (const pt of tr) {
          if (pt.s > pts[k].s + 6 && pt.s < pts[k + 1].s - 6) {
            const d = (pt.t - interpTAtS(leadTr, pt.s)) + r1Gap;
            if (d < loD) runMaxOver = Math.max(runMaxOver, loD - d);
            if (d > hiD) runMaxOver = Math.max(runMaxOver, d - hiD);
          }
        }
      }
      agg.maxOvershoot = Math.max(agg.maxOvershoot, runMaxOver);
      agg.p95Overshoots.push(runMaxOver);
      agg.signFlipsSum += flips;
    }

    // Audit DNFs for realistic pre-crash timing vs leader at DNF distance
    for (const dRow of dnfs.slice(0, 4)) {
      try {
        const rep = replayRunFromState(st, { athleteId: dRow.athleteId, runNumber: rc.runNumber, traceHz: 5 });
        const tr = rep.simResult.trace || [];
        if (tr.length < 3) continue;
        agg.dnfs++;
        const last = tr[tr.length - 1];
        const leadAtDnfS = interpTAtS(leadTr, last.s);
        // A DNF skier shouldn't be >2.5s faster than the leader right before crashing
        if (leadAtDnfS - last.t > 2.5) agg.badDnfTime++;
      } catch (_) {}
    }
  }
}

let anyFail = false;
console.log('Disc | Runs | DNFs | AvgFlips | FalseHope120m | p95Over | MaxOver | MaxJump | SplitErr | BadDNF | BoundsErr');
console.log('-----+------+------+----------+---------------+---------+---------+---------+----------+--------+----------');
for (const d of discList) {
  const a = statsByDisc[d];
  const sortedO = [...a.p95Overshoots].sort((x, y) => x - y);
  const p95 = sortedO.length ? sortedO[Math.floor(sortedO.length * 0.95)] : 0;
  const avgFlips = a.runs ? a.signFlipsSum / a.runs : 0;
  const fhStr = `${a.falseHope120m}/${a.falseHopeEligible}`;
  const bErr = a.speedViolations + a.gViolations + a.nonMonoTraces;
  console.log(
    `${d.padEnd(4)} | ${String(a.runs).padStart(4)} | ${String(a.dnfs).padStart(4)} | ${avgFlips.toFixed(2).padStart(8)} | ${fhStr.padStart(13)} | ${(p95.toFixed(2) + 's').padStart(7)} | ${(a.maxOvershoot.toFixed(2) + 's').padStart(7)} | ${(a.maxStepJump.toFixed(3) + 's').padStart(7)} | ${(a.maxSplitErr.toFixed(3) + 's').padStart(8)} | ${String(a.badDnfTime).padStart(6)} | ${String(bErr).padStart(9)}`
  );
  if (STRICT) {
    if (a.maxSplitErr > 0.03) { console.error(`[FAIL] ${d} maxSplitErr ${a.maxSplitErr.toFixed(3)}s > 0.03s`); anyFail = true; }
    if (a.falseHope120m > 0) { console.error(`[FAIL] ${d} falseHope120m = ${a.falseHope120m} (expected 0)`); anyFail = true; }
    if (p95 > 0.28) { console.error(`[FAIL] ${d} p95Overshoot ${p95.toFixed(2)}s > 0.28s`); anyFail = true; }
    if (a.maxStepJump > 0.16) { console.error(`[FAIL] ${d} maxStepJump ${a.maxStepJump.toFixed(3)}s > 0.16s`); anyFail = true; }
    if (a.nonMonoTraces > 0 || a.gViolations > 0) { console.error(`[FAIL] ${d} trace physics violations=${bErr}`); anyFail = true; }
    if (a.badDnfTime > 0) { console.error(`[FAIL] ${d} badDnfTime=${a.badDnfTime}`); anyFail = true; }
  }
}
console.log(`Elapsed: ${Date.now() - tStart} ms`);
if (STRICT && anyFail) process.exit(1);
