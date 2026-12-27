import { performance } from 'node:perf_hooks';
import { queryCourses, loadVenue } from '../www/js/engine/data/venueRegistry.js';
import {
  buildRosterRaceField,
  solveMacroRace,
  WEATHER_PRESETS,
  FLUORO_FREE_WAX_CATALOG,
  computeWaxMatch,
  loadCourseTerrain,
  generateCourse,
  generateRaceWeather,
  evaluateMacroBibRun,
  createRaceWeekend,
  runDhTrainingSession,
  prepareRun1,
  stepRun1Next,
  prepareRun2,
  stepRun2Next,
  finalizeRaceWeekend,
  replayRunFromState,
} from '../www/js/engine/index.js';

const SETTER_PROFILES = ['classic', 'turny', 'fast', 'rhythmic_trap'];
const TIERS = ['WC', 'COC', 'FIS', 'ENL'];
const SEXES = ['M', 'W'];
const DISCS = ['DH', 'SG', 'GS', 'SL'];
const WEATHER_LIST = Array.isArray(WEATHER_PRESETS)
  ? WEATHER_PRESETS.map((w) => (typeof w === 'string' ? w : w.id))
  : Object.keys(WEATHER_PRESETS || {});

const RACES_PER_STRATUM = Math.max(10, Math.round((Number(process.argv[2]) || 10240) / 32));
const TOTAL_TARGET = RACES_PER_STRATUM * 32;

const tBoot = performance.now();
const allCourses = await queryCourses({});
const venueCache = new Map();
const wcVenueIds = new Set();
for (const c of allCourses) {
  if (!venueCache.has(c.venueId)) {
    venueCache.set(c.venueId, await loadVenue(c.venueId));
  }
  if (String(c.tier || '').toUpperCase() === 'WC') wcVenueIds.add(c.venueId);
}

// Prebuild all 32 realistic 60-skier fields (4 tiers x 2 sexes x 4 disciplines)
const fieldCache = new Map();
for (const tier of TIERS) {
  for (const sex of SEXES) {
    for (const disc of DISCS) {
      fieldCache.set(
        `${tier}:${sex}:${disc}`,
        await buildRosterRaceField({ gender: sex, discipline: disc, raceTier: tier, fieldSize: 60 })
      );
    }
  }
}

// Build strict per-stratum course pools & verify every course lands in at least one stratum
const strata = [];
const assignedCourseKeys = new Set();
for (const tier of TIERS) {
  for (const sex of SEXES) {
    for (const disc of DISCS) {
      let pool = allCourses.filter((c) => {
        const cTier = String(c.tier || 'FIS').toUpperCase();
        const cDisc = String(c.discipline || c.disciplines?.[0] || '').toUpperCase();
        const cg = String(c.gender || 'X').toUpperCase();
        return cTier === tier && cDisc === disc && (cg === sex || cg === 'X');
      });
      if (pool.length === 0) {
        pool = allCourses.filter((c) => {
          const cTier = String(c.tier || 'FIS').toUpperCase();
          const cDisc = String(c.discipline || c.disciplines?.[0] || '').toUpperCase();
          return cTier === tier && cDisc === disc;
        });
      }
      for (const c of pool) assignedCourseKeys.add(`${c.venueId}/${c.id}`);
      strata.push({ key: `${tier}:${sex}:${disc}`, tier, sex, disc, pool });
    }
  }
}

const bootMs = Math.round(performance.now() - tBoot);
console.log(
  `Loaded ${venueCache.size} venues (${allCourses.length} courses, ${wcVenueIds.size} WC venues) & ${fieldCache.size} roster fields in ${bootMs} ms.`
);
console.log(
  `Launching ${TOTAL_TARGET.toLocaleString()} stratified races (${RACES_PER_STRATUM}/stratum x 32 strata | 6 weathers | 4 setters | 25% full split audit)...\n`
);

// Accumulators
const venueHits = new Map();
const courseHits = new Map();
const stratumStats = new Map();
const weatherStats = new Map();
const setterStats = new Map();
const wcBoard = new Map();
const juryCounts = { GREEN_LIGHT: 0, DELAYED: 0, LOWERED_RESERVE_START: 0, CANCELLED: 0 };
const dnfReasons = {};
const injuryByDisc = { DH: 0, SG: 0, GS: 0, SL: 0 };
const injuryBySeverity = {};
const injuryByZone = {};

let totalStarts = 0;
let totalDnfs = 0;
let totalCrashes = 0;
let totalInjuries = 0;
let totalRecoveryDays = 0;
let completedRaces = 0;
let cancelledRaces = 0;
let dhTrainCancelled = 0;
let nightRaceCount = 0;
let peakHeapMb = 0;

// Forward sector audit telemetry
let splitAuditRaces = 0;
let splitAuditRuns = 0;
let splitMistakeRuns = 0;
let splitLeadComebacks = 0;
let splitMaxParityErr = 0;
let dnfSectorPinned = 0;
let dnfSectorChecked = 0;

let biggestLongshot = null;
let closestFinish = null;
let carnageRace = null;
let worstInjury = null;

function getBucket(map, key, initFn) {
  let b = map.get(key);
  if (!b) {
    b = initFn();
    map.set(key, b);
  }
  return b;
}

const tStart = performance.now();
let raceIdx = 0;

for (let sIdx = 0; sIdx < strata.length; sIdx++) {
  const st = strata[sIdx];
  const athletes = fieldCache.get(st.key);

  for (let r = 0; r < RACES_PER_STRATUM; r++) {
    const pLen = st.pool.length;
    const course = st.pool[(r + Math.floor(r / Math.max(1, pLen))) % pLen];
    const weatherPreset = WEATHER_LIST[(r + sIdx) % WEATHER_LIST.length];
    const setterRun1 = SETTER_PROFILES[(Math.floor(r / WEATHER_LIST.length) + sIdx) % SETTER_PROFILES.length];
    const setterRun2 = SETTER_PROFILES[(Math.floor(r / WEATHER_LIST.length) + sIdx + 1) % SETTER_PROFILES.length];
    const isNightRace = Boolean(course.nightRace) || (st.disc === 'SL' && r % 5 === 0);
    if (isNightRace) nightRaceCount++;

    const includeSplits = (raceIdx % 4 === 0);
    const venueJson = venueCache.get(course.venueId);

    venueHits.set(course.venueId, (venueHits.get(course.venueId) || 0) + 1);
    courseHits.set(`${course.venueId}/${course.id}`, (courseHits.get(`${course.venueId}/${course.id}`) || 0) + 1);

    const res = solveMacroRace({
      venueJson,
      courseId: course.id,
      discipline: st.disc,
      tier: st.tier,
      athletes,
      seed: `stress2_${raceIdx}_${st.key}_${course.id}`,
      weatherPreset,
      isNightRace,
      setterProfileRun1: setterRun1,
      setterProfileRun2: setterRun2,
      dhTrainingSessionsPlanned: st.disc === 'DH' ? 1 : 0,
      skipJuryCancel: false,
      mutateAthletes: false,
      includeSplits,
    });

    const sb = getBucket(stratumStats, st.key, () => ({
      races: 0, comp: 0, canc: 0, resv: 0, winSum: 0, gap10Sum: 0, gap10N: 0,
      starts: 0, dnfs: 0, penSum: 0,
    }));
    const ws = getBucket(weatherStats, weatherPreset, () => ({
      races: 0, comp: 0, canc: 0, resv: 0, delayed: 0, winSum: 0, gap10Sum: 0, gap10N: 0,
      starts: 0, dnfs: 0, bib16Win: 0, bib16Pod: 0,
    }));

    sb.races++;
    ws.races++;

    const wasDelayed = Boolean(
      res.juryRun1?.wasDelayed ||
      res.juryRun2?.wasDelayed ||
      (res.juryRun1?.delayMinutes ?? 0) > 0 ||
      (res.juryRun2?.delayMinutes ?? 0) > 0 ||
      res.juryRun1?.decisions?.some((d) => d.status === 'DELAYED') ||
      res.juryRun2?.decisions?.some((d) => d.status === 'DELAYED')
    );
    const wasReserve = Boolean(
      (res.reserveStartRun1S ?? 0) > 0 ||
      (res.reserveStartRun2S ?? 0) > 0 ||
      res.juryRun1?.finalDecision?.status === 'LOWERED_RESERVE_START' ||
      res.juryRun2?.finalDecision?.status === 'LOWERED_RESERVE_START'
    );
    if (wasDelayed) ws.delayed++;

    if (res.cancelled) {
      cancelledRaces++;
      sb.canc++;
      ws.canc++;
      juryCounts.CANCELLED++;
      if (String(res.cancellationReason || '').includes('ICR 704')) dhTrainCancelled++;
    } else {
      completedRaces++;
      sb.comp++;
      ws.comp++;
      if (wasReserve) {
        sb.resv++;
        ws.resv++;
        juryCounts.LOWERED_RESERVE_START++;
      } else if (wasDelayed) {
        juryCounts.DELAYED++;
      } else {
        juryCounts.GREEN_LIGHT++;
      }

      const ss = getBucket(setterStats, setterRun1, () => ({
        comp: 0, winSum: 0, gap10Sum: 0, gap10N: 0, starts: 0, dnfs: 0,
      }));
      ss.comp++;

      const rows = res.officialResults?.standings;
      if (!Array.isArray(rows) || rows.length === 0) {
        throw new Error(`Anomaly race #${raceIdx}: missing officialResults.standings`);
      }

      if (includeSplits) splitAuditRaces++;
      const seenIds = new Set();
      const finishers = [];
      let raceStarts = 0;
      let raceDnfs = 0;

      for (const row of rows) {
        if (seenIds.has(row.athleteId)) {
          throw new Error(`Anomaly race #${raceIdx}: duplicate athleteId ${row.athleteId}`);
        }
        seenIds.add(row.athleteId);

        if (row.status !== 'DNS') {
          raceStarts++;
          totalStarts++;
        }

        if (row.status === 'FINISHED') {
          if (!Number.isFinite(row.timeSec) || row.timeSec <= 10 || row.timeSec > 500) {
            throw new Error(`Anomaly race #${raceIdx}: invalid finish time ${row.timeSec} for ${row.name}`);
          }
          finishers.push(row);

          // Forward sector split verification
          if (includeSplits && Array.isArray(row.splits) && row.splits.length > 0) {
            splitAuditRuns++;
            const runClock = res.isTwoRun ? row.run2TimeSec : row.timeSec;
            let prevT = 0;
            let prevS = 0;
            let hadMistake = false;
            for (const sp of row.splits) {
              if (!Number.isFinite(sp.timeSec) || sp.timeSec <= prevT) {
                throw new Error(`Split monotonicity fail race #${raceIdx} (${row.name}): ${sp.timeSec} <= ${prevT}`);
              }
              if (!Number.isFinite(sp.s) || sp.s <= prevS) {
                throw new Error(`Split distance fail race #${raceIdx} (${row.name}): ${sp.s} <= ${prevS}`);
              }
              if (!Number.isFinite(sp.speedKmh) || sp.speedKmh < 15 || sp.speedKmh > 166) {
                throw new Error(`Split speed out of bounds race #${raceIdx} (${row.name}): ${sp.speedKmh} km/h`);
              }
              if (sp.isMistakeSector) hadMistake = true;
              prevT = sp.timeSec;
              prevS = sp.s;
            }
            if (hadMistake) splitMistakeRuns++;
            if (Number.isFinite(runClock)) {
              const lastSp = row.splits[row.splits.length - 1];
              if (lastSp.timeSec > runClock + 0.025) {
                throw new Error(`Split exceeds run clock race #${raceIdx} (${row.name}): ${lastSp.timeSec} > ${runClock}`);
              }
              const err = Math.abs(runClock - lastSp.timeSec);
              if (err < 1.0 && err > splitMaxParityErr) splitMaxParityErr = err;
            }
          }
        } else if (row.status === 'DNF1' || row.status === 'DNF2' || row.status === 'DNF') {
          raceDnfs++;
          totalDnfs++;
          const reason = row.dnf?.reason || 'UNKNOWN';
          dnfReasons[reason] = (dnfReasons[reason] || 0) + 1;
          if (reason === 'CRASH') totalCrashes++;

          if (includeSplits && row.dnf) {
            dnfSectorChecked++;
            if (Number.isFinite(row.dnf.s) && row.dnf.s > 0 && row.dnf.sectorName && Number.isFinite(row.dnf.elapsedSec) && row.dnf.elapsedSec > 0) {
              dnfSectorPinned++;
            } else {
              throw new Error(`DNF missing forward sector metadata race #${raceIdx} (${row.name}): ${JSON.stringify(row.dnf)}`);
            }
          }

          const inj = row.dnf?.injury || row.injury;
          if (inj?.injured) {
            totalInjuries++;
            injuryByDisc[st.disc] = (injuryByDisc[st.disc] || 0) + 1;
            const sev = inj.severity || 'unknown';
            injuryBySeverity[sev] = (injuryBySeverity[sev] || 0) + 1;
            const zone = inj.wearZone || 'other';
            injuryByZone[zone] = (injuryByZone[zone] || 0) + 1;
            const days = Number(inj.recoveryDays || 0);
            totalRecoveryDays += days;
            if (!worstInjury || days > worstInjury.days) {
              worstInjury = {
                days,
                name: row.name,
                bodyPart: inj.bodyPart,
                severity: sev,
                event: `${st.key} @ ${course.venueName} (${course.id})`,
                speedKmh: row.dnf?.speedMs ? (row.dnf.speedMs * 3.6).toFixed(1) : '?',
                gLoad: row.dnf?.gLoad ?? '?',
              };
            }
          }
        }
      }

      if (finishers.length === 0) {
        throw new Error(`Anomaly race #${raceIdx}: 0 finishers`);
      }
      if (res.isTwoRun && finishers.length > 36) {
        throw new Error(`Anomaly race #${raceIdx}: 2-run event had ${finishers.length} > 36 finishers`);
      }
      for (let k = 1; k < finishers.length; k++) {
        if (finishers[k].timeSec < finishers[k - 1].timeSec - 1e-6) {
          throw new Error(`Anomaly race #${raceIdx}: unsorted finish times`);
        }
      }

      // Check forward sector comeback: did winner trail at any earlier split vs P2?
      if (includeSplits && !res.isTwoRun && finishers.length >= 2) {
        const s0 = finishers[0].splits;
        const s1 = finishers[1].splits;
        if (s0?.length >= 2 && s1?.length === s0.length) {
          let trailed = false;
          for (let k = 0; k < s0.length - 1; k++) {
            if (s0[k].timeSec > s1[k].timeSec + 0.02) { trailed = true; break; }
          }
          if (trailed) splitLeadComebacks++;
        }
      }

      const pen = res.officialResults?.penalty?.finalPenalty;
      if (!Number.isFinite(pen) || pen < 0) {
        throw new Error(`Anomaly race #${raceIdx}: invalid FIS penalty ${pen}`);
      }
      if (st.tier === 'WC' && pen !== 0) {
        throw new Error(`Anomaly race #${raceIdx}: WC penalty should be 0, got ${pen}`);
      }
      if (st.tier === 'COC' && pen < 15) {
        throw new Error(`Anomaly race #${raceIdx}: COC penalty floor violated (${pen} < 15)`);
      }
      if (st.tier === 'FIS' && pen < 23) {
        throw new Error(`Anomaly race #${raceIdx}: FIS penalty floor violated (${pen} < 23)`);
      }
      if (st.tier === 'ENL' && pen < 60) {
        throw new Error(`Anomaly race #${raceIdx}: ENL penalty floor violated (${pen} < 60)`);
      }

      const winner = finishers[0];
      const winTime = winner.timeSec;
      sb.winSum += winTime;
      ws.winSum += winTime;
      ss.winSum += winTime;
      sb.penSum += pen;
      sb.starts += raceStarts;
      sb.dnfs += raceDnfs;
      ws.starts += raceStarts;
      ws.dnfs += raceDnfs;
      ss.starts += raceStarts;
      ss.dnfs += raceDnfs;

      if (finishers.length >= 10) {
        const g10 = finishers[9].timeSec - winTime;
        sb.gap10Sum += g10; sb.gap10N++;
        ws.gap10Sum += g10; ws.gap10N++;
        ss.gap10Sum += g10; ss.gap10N++;
      }

      if (winner.bibNumber >= 16) ws.bib16Win++;
      for (let p = 0; p < Math.min(3, finishers.length); p++) {
        if (finishers[p].bibNumber >= 16) ws.bib16Pod++;
      }

      const margin = finishers.length >= 2 ? finishers[1].timeSec - winTime : 99;
      if (
        !biggestLongshot ||
        winner.bibNumber > biggestLongshot.bib ||
        (winner.bibNumber === biggestLongshot.bib && margin < biggestLongshot.margin)
      ) {
        biggestLongshot = {
          bib: winner.bibNumber,
          name: winner.name,
          event: `${st.key} @ ${course.venueName} (${course.id})`,
          weather: weatherPreset,
          margin,
        };
      }
      if (finishers.length >= 2 && (!closestFinish || margin < closestFinish.margin)) {
        closestFinish = {
          margin,
          p1: winner.name,
          p2: finishers[1].name,
          event: `${st.key} @ ${course.venueName} (${course.id})`,
        };
      }
      const dnfPct = raceStarts > 0 ? raceDnfs / raceStarts : 0;
      if (!carnageRace || dnfPct > carnageRace.pct) {
        carnageRace = {
          pct: dnfPct,
          dnfs: raceDnfs,
          starts: raceStarts,
          event: `${st.key} @ ${course.venueName} (${course.id})`,
          weather: weatherPreset,
        };
      }

      if (st.tier === 'WC') {
        const wb = getBucket(wcBoard, `${st.sex} ${st.disc}`, () => ({
          races: 0, top15Wins: 0, wins: new Map(),
        }));
        wb.races++;
        if (winner.bibNumber <= 15) wb.top15Wins++;
        wb.wins.set(winner.name, (wb.wins.get(winner.name) || 0) + 1);
      }
    }

    raceIdx++;
    if (raceIdx % 2048 === 0 || raceIdx === TOTAL_TARGET) {
      const heapMb = process.memoryUsage().heapUsed / (1024 * 1024);
      if (heapMb > peakHeapMb) peakHeapMb = heapMb;
      const elapsed = (performance.now() - tStart) / 1000;
      const rate = raceIdx / elapsed;
      console.log(
        `  [${String(raceIdx).padStart(5)}/${TOTAL_TARGET}] ${elapsed.toFixed(1)}s | ${rate.toFixed(0)} races/s | heap=${heapMb.toFixed(1)}MB | comp=${completedRaces} canc=${cancelledRaces} inj=${totalInjuries}`
      );
    }
  }
}

// Hard coverage assertions
if (venueHits.size !== venueCache.size) {
  throw new Error(`Incomplete venue coverage: ${venueHits.size}/${venueCache.size}`);
}
if (courseHits.size !== allCourses.length) {
  throw new Error(`Incomplete course coverage: ${courseHits.size}/${allCourses.length}`);
}
for (const wp of WEATHER_LIST) {
  const b = weatherStats.get(wp);
  if (!b || b.races < Math.floor((TOTAL_TARGET / WEATHER_LIST.length) * 0.9)) {
    throw new Error(`Unbalanced weather coverage for ${wp}: ${b?.races ?? 0}`);
  }
}

const macroSec = (performance.now() - tStart) / 1000;

// =========================================================================
// LAYER 3: 32-Stratum Live raceWeekend.js + 2D Replay Parity Audit
// =========================================================================
const tLive = performance.now();
let liveVerified = 0;
let liveReplayPts = 0;
let liveMaxReplayErr = 0;
for (let sIdx = 0; sIdx < strata.length; sIdx++) {
  const st = strata[sIdx];
  const course = st.pool[0];
  const venueJson = venueCache.get(course.venueId);
  const field = fieldCache.get(st.key).slice(0, 35).map((a) => JSON.parse(JSON.stringify(a)));
  const wk = createRaceWeekend({
    venueJson,
    courseId: course.id,
    discipline: st.disc,
    tier: st.tier,
    athletes: field,
    playerAthleteId: field[0].id,
    seed: `live32_${st.key}`,
    weatherPreset: WEATHER_LIST[sIdx % WEATHER_LIST.length],
    isNightRace: Boolean(course.nightRace),
    dhTrainingSessionsPlanned: st.disc === 'DH' ? 1 : 0,
    skipJuryCancel: true,
    mutateAthletes: false,
  });
  if (wk.isDh) {
    runDhTrainingSession(wk, { playerEffort: 'test_gear', playerWaxId: null, playerTuneAfter: true });
  }
  const p1 = prepareRun1(wk);
  if (!p1.canStart) throw new Error(`Live32 ${st.key} failed prepareRun1`);
  stepRun1Next(wk, { count: wk.startList.entries.length });

  if (wk.isTwoRun) {
    const p2 = prepareRun2(wk);
    if (p2.canStart) {
      const r2N = wk.run2?.startListMeta?.startList?.length || 0;
      if (r2N > 0) stepRun2Next(wk, { count: r2N });
    }
  }
  const summary = finalizeRaceWeekend(wk);
  const fin = (summary?.officialResults?.standings || []).filter((x) => x.status === 'FINISHED');
  if (fin.length < 3) throw new Error(`Live32 ${st.key} had <3 finishers (${fin.length})`);

  const runNum = wk.isTwoRun ? 2 : 1;
  const r1Winner = wk.run1.results.filter((x) => x.status === 'FINISHED').sort((a, b) => a.timeSec - b.timeSec)[0];
  const rep = replayRunFromState(wk, { athleteId: r1Winner.athleteId, runNumber: 1, traceHz: 5 });
  const tr = rep?.simResult?.trace || [];
  if (tr.length < 10) throw new Error(`Live32 ${st.key} replay trace too short (${tr.length})`);
  const endT = tr[tr.length - 1].t;
  const err = Math.abs(endT - r1Winner.timeSec);
  if (err > 0.05) throw new Error(`Live32 ${st.key} replay clock drift: ${endT} vs ${r1Winner.timeSec}`);
  for (const pt of tr) {
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y) || !Number.isFinite(pt.speedMs)) {
      throw new Error(`Live32 ${st.key} replay NaN point`);
    }
  }
  if (err > liveMaxReplayErr) liveMaxReplayErr = err;
  liveReplayPts += tr.length;
  liveVerified++;
}
const liveMs = Math.round(performance.now() - tLive);

// =========================================================================
// LAYER 4: 11-Mechanic Forward Sensitivity Battery + Career Mutation Check
// =========================================================================
const tSens = performance.now();
const kitz = venueCache.get('kitzbuehel');
const schladming = venueCache.get('schladming');
const dhTerrain = loadCourseTerrain(kitz, 'streif_dh');
const dhPlan = generateCourse(dhTerrain, { discipline: 'DH', setterProfile: 'classic', seed: 'sens_dh' });
const slTerrain = loadCourseTerrain(schladming, 'planai_sl');
const slPlan = generateCourse(slTerrain, { discipline: 'SL', setterProfile: 'classic', seed: 'sens_sl' });
const wbColdDh = generateRaceWeather({ terrain: dhTerrain, discipline: 'DH', weatherPreset: 'bluebird_cold', seed: 'sens_cold' });
const wbWarmSl = generateRaceWeather({ terrain: slTerrain, discipline: 'SL', weatherPreset: 'warm_foehn_spring', seed: 'sens_warm' });
const baseDhAthlete = JSON.parse(JSON.stringify(fieldCache.get('WC:M:DH')[2]));
const baseSlAthlete = JSON.parse(JSON.stringify(fieldCache.get('WC:M:SL')[2]));

function sampleForwardMean({ terrain, coursePlan, weatherBundle, discipline, athlete, bib = 5, ski = null, waxId = null, skiTechTier = 'dedicated_wc_serviceman', preRunTactics = null, familiarityBonus = 0, n = 80 }) {
  let sumT = 0;
  let finN = 0;
  let dnfN = 0;
  for (let i = 0; i < n; i++) {
    const { sim } = evaluateMacroBibRun({
      terrain, coursePlan, weatherBundle, athlete, discipline,
      bibNumber: bib, runStartOrder: bib, runNumber: 1,
      ski, waxId, skiTechTier, preRunTactics, familiarityBonus,
      seed: `sens_${discipline}_${i}`,
    });
    if (sim.status === 'FINISHED') { sumT += sim.timeSec; finN++; }
    else dnfN++;
  }
  return { avgT: finN ? sumT / finN : NaN, dnfRate: dnfN / n };
}

const cloneA = (a, mutateFn) => { const c = JSON.parse(JSON.stringify(a)); mutateFn(c); return c; };
const warmConds = {
  snowTempC: Number.isFinite(wbWarmSl?.actual?.snowTempC) ? wbWarmSl.actual.snowTempC : 1,
  snowMoisture: wbWarmSl?.snowMoisture ?? 'wet',
  surface: wbWarmSl?.dominantSurface ?? 'soft_spring',
};
const rankedWax = FLUORO_FREE_WAX_CATALOG
  .map((w) => ({ id: w.id, match: computeWaxMatch(w.id, warmConds, { skiTechTier: 'dedicated_wc_serviceman' }).waxMatch ?? 0 }))
  .sort((a, b) => b.match - a.match);
const bestWaxId = rankedWax[0].id;
const worstWaxId = rankedWax[rankedWax.length - 1].id;

const sensChecks = [];
function assertDelta(name, delta, expectPositive, unit = 's') {
  const pass = expectPositive ? delta > 0 : delta < 0;
  sensChecks.push({ name, delta: `${delta >= 0 ? '+' : ''}${delta.toFixed(2)}${unit}`, pass });
  if (!pass) throw new Error(`Sensitivity check FAILED [${name}]: got ${delta.toFixed(3)}${unit}`);
}

// 1) Wax match (best vs worst catalog wax on warm SL)
const slWarmGood = sampleForwardMean({ terrain: slTerrain, coursePlan: slPlan, weatherBundle: wbWarmSl, discipline: 'SL', athlete: baseSlAthlete, waxId: bestWaxId });
const slWarmBad = sampleForwardMean({ terrain: slTerrain, coursePlan: slPlan, weatherBundle: wbWarmSl, discipline: 'SL', athlete: baseSlAthlete, waxId: worstWaxId });
assertDelta('Wax Miss Penalty (Warm SL)', slWarmBad.avgT - slWarmGood.avgT, true);

// 2) Bib Rut degradation (Bib #55 slower than Bib #1 in warm SL)
const slBib1 = sampleForwardMean({ terrain: slTerrain, coursePlan: slPlan, weatherBundle: wbWarmSl, discipline: 'SL', athlete: baseSlAthlete, bib: 1 });
const slBib55 = sampleForwardMean({ terrain: slTerrain, coursePlan: slPlan, weatherBundle: wbWarmSl, discipline: 'SL', athlete: baseSlAthlete, bib: 55 });
assertDelta('Bib #55 Rut Penalty (Warm SL)', slBib55.avgT - slBib1.avgT, true);

// 3) DH Training Familiarity speedup
const dhFam0 = sampleForwardMean({ terrain: dhTerrain, coursePlan: dhPlan, weatherBundle: wbColdDh, discipline: 'DH', athlete: baseDhAthlete, familiarityBonus: 0 });
const dhFamMax = sampleForwardMean({ terrain: dhTerrain, coursePlan: dhPlan, weatherBundle: wbColdDh, discipline: 'DH', athlete: baseDhAthlete, familiarityBonus: 0.115 });
assertDelta('DH Familiarity Gain', dhFamMax.avgT - dhFam0.avgT, false);

// 4) Gear Quality Tier (WC Service Course vs Retail Race)
const dhGearWc = sampleForwardMean({ terrain: dhTerrain, coursePlan: dhPlan, weatherBundle: wbColdDh, discipline: 'DH', athlete: baseDhAthlete, ski: { tier: 'wc_service_course', edgeSharpness: 0.96 } });
const dhGearRet = sampleForwardMean({ terrain: dhTerrain, coursePlan: dhPlan, weatherBundle: wbColdDh, discipline: 'DH', athlete: baseDhAthlete, ski: { tier: 'retail_race', edgeSharpness: 0.80 } });
assertDelta('Gear Tier Gap (Retail vs WC)', dhGearRet.avgT - dhGearWc.avgT, true);

// 5) Acute Fatigue penalty
const dhFresh = sampleForwardMean({ terrain: dhTerrain, coursePlan: dhPlan, weatherBundle: wbColdDh, discipline: 'DH', athlete: cloneA(baseDhAthlete, (a) => { a.condition = { ...(a.condition || {}), acuteFatigue: 5 }; }) });
const dhTired = sampleForwardMean({ terrain: dhTerrain, coursePlan: dhPlan, weatherBundle: wbColdDh, discipline: 'DH', athlete: cloneA(baseDhAthlete, (a) => { a.condition = { ...(a.condition || {}), acuteFatigue: 85 }; }) });
assertDelta('Acute Fatigue (85 vs 5)', dhTired.avgT - dhFresh.avgT, true);

// 6) Chronic Overload penalty
const dhChrLow = sampleForwardMean({ terrain: dhTerrain, coursePlan: dhPlan, weatherBundle: wbColdDh, discipline: 'DH', athlete: cloneA(baseDhAthlete, (a) => { a.condition = { ...(a.condition || {}), chronicLoad: 30 }; }) });
const dhChrHi = sampleForwardMean({ terrain: dhTerrain, coursePlan: dhPlan, weatherBundle: wbColdDh, discipline: 'DH', athlete: cloneA(baseDhAthlete, (a) => { a.condition = { ...(a.condition || {}), chronicLoad: 95 }; }) });
assertDelta('Chronic Overload (95 vs 30)', dhChrHi.avgT - dhChrLow.avgT, true);

// 7) Knee/Back Body Wear penalty
const dhWearOk = sampleForwardMean({ terrain: dhTerrain, coursePlan: dhPlan, weatherBundle: wbColdDh, discipline: 'DH', athlete: cloneA(baseDhAthlete, (a) => { a.health = { ...(a.health || {}), wear: { knees: 95, back: 95, upperBody: 95, head: 95 } }; }) });
const dhWearBad = sampleForwardMean({ terrain: dhTerrain, coursePlan: dhPlan, weatherBundle: wbColdDh, discipline: 'DH', athlete: cloneA(baseDhAthlete, (a) => { a.health = { ...(a.health || {}), wear: { knees: 25, back: 30, upperBody: 70, head: 70 } }; }) });
assertDelta('Body Wear (Knees/Back)', dhWearBad.avgT - dhWearOk.avgT, true);

// 8) Equipment Prep speedup (2 vs 0)
const dhPrep0 = sampleForwardMean({ terrain: dhTerrain, coursePlan: dhPlan, weatherBundle: wbColdDh, discipline: 'DH', athlete: cloneA(baseDhAthlete, (a) => { a.condition = { ...(a.condition || {}), equipmentPrep: 0 }; }) });
const dhPrep2 = sampleForwardMean({ terrain: dhTerrain, coursePlan: dhPlan, weatherBundle: wbColdDh, discipline: 'DH', athlete: cloneA(baseDhAthlete, (a) => { a.condition = { ...(a.condition || {}), equipmentPrep: 2 }; }) });
assertDelta('Equipment Prep Gain (2 vs 0)', dhPrep2.avgT - dhPrep0.avgT, false);

// 9) Crash Yips penalty (80 vs 0)
const dhNoYips = sampleForwardMean({ terrain: dhTerrain, coursePlan: dhPlan, weatherBundle: wbColdDh, discipline: 'DH', athlete: cloneA(baseDhAthlete, (a) => { a.condition = { ...(a.condition || {}), crashYips: 0 }; }) });
const dhYips = sampleForwardMean({ terrain: dhTerrain, coursePlan: dhPlan, weatherBundle: wbColdDh, discipline: 'DH', athlete: cloneA(baseDhAthlete, (a) => { a.condition = { ...(a.condition || {}), crashYips: 80 }; }) });
assertDelta('Crash Yips Penalty (80 vs 0)', dhYips.avgT - dhNoYips.avgT, true);

// 10) Form & Sharpness slump penalty
const dhPeakForm = sampleForwardMean({ terrain: dhTerrain, coursePlan: dhPlan, weatherBundle: wbColdDh, discipline: 'DH', athlete: cloneA(baseDhAthlete, (a) => { a.condition = { ...(a.condition || {}), form: 90, sharpness: 92, morale: 90 }; }) });
const dhSlumpForm = sampleForwardMean({ terrain: dhTerrain, coursePlan: dhPlan, weatherBundle: wbColdDh, discipline: 'DH', athlete: cloneA(baseDhAthlete, (a) => { a.condition = { ...(a.condition || {}), form: 20, sharpness: 25, morale: 25 }; }) });
assertDelta('Form/Sharpness Slump', dhSlumpForm.avgT - dhPeakForm.avgT, true);

// 11) Risk Slider Convex DNF Bite (0.88 tight vs 0.28 round in SL)
const slSafe = sampleForwardMean({ terrain: slTerrain, coursePlan: slPlan, weatherBundle: wbWarmSl, discipline: 'SL', athlete: baseSlAthlete, preRunTactics: { riskLevel: 0.28, lineChoice: 'round' }, n: 200 });
const slAttack = sampleForwardMean({ terrain: slTerrain, coursePlan: slPlan, weatherBundle: wbWarmSl, discipline: 'SL', athlete: baseSlAthlete, preRunTactics: { riskLevel: 0.88, lineChoice: 'tight' }, n: 200 });
assertDelta('Risk Attack DNF Bite (SL)', (slAttack.dnfRate - slSafe.dnfRate) * 100, true, '%');

// Career mutation smoke test (mutateAthletes: true)
const mutField = (await buildRosterRaceField({ gender: 'M', discipline: 'DH', raceTier: 'WC', fieldSize: 60 })).map((a) => JSON.parse(JSON.stringify(a)));
let mutInjured = 0;
let mutWearDropped = 0;
let mutYipsAdded = 0;
let mutFatigueAdded = 0;
for (let m = 0; m < 25; m++) {
  solveMacroRace({
    venueJson: kitz, courseId: 'streif_dh', discipline: 'DH', tier: 'WC',
    athletes: mutField, seed: `mut2_check_${m}`, weatherPreset: 'heavy_snow_wind',
    dhTrainingSessionsPlanned: 1, skipJuryCancel: true, mutateAthletes: true,
  });
}
for (const a of mutField) {
  if (a.health?.injury?.active) mutInjured++;
  const w = a.health?.wear || {};
  if ((w.knees ?? 95) < 95 || (w.back ?? 95) < 95 || (w.upperBody ?? 95) < 95 || (w.head ?? 95) < 95) mutWearDropped++;
  if ((a.condition?.crashYips ?? 0) > 0) mutYipsAdded++;
  if ((a.condition?.acuteFatigue ?? 0) > 15) mutFatigueAdded++;
}
if (mutInjured === 0 || mutYipsAdded === 0 || mutFatigueAdded === 0) {
  throw new Error(`Mutation smoke failed: inj=${mutInjured}, yips=${mutYipsAdded}, fatigue=${mutFatigueAdded}`);
}
const sensMs = Math.round(performance.now() - tSens);

// =========================================================================
// REPORT
// =========================================================================
const courseCounts = [...courseHits.values()];
const venueCounts = [...venueHits.values()];

console.log('\n==================== GLOBAL FORWARD-ENGINE AUDIT v2.0 ====================');
console.log(
  `Races: ${TOTAL_TARGET.toLocaleString()} in ${macroSec.toFixed(2)}s (${((macroSec * 1000) / TOTAL_TARGET).toFixed(2)} ms/race, ${(TOTAL_TARGET / macroSec).toFixed(0)} races/s) | Peak Heap: ${peakHeapMb.toFixed(1)} MB`
);
console.log(
  `Coverage: Venues ${venueHits.size}/${venueCache.size} (min=${Math.min(...venueCounts)}, max=${Math.max(...venueCounts)}) | Courses ${courseHits.size}/${allCourses.length} (min=${Math.min(...courseCounts)}, max=${Math.max(...courseCounts)}) | Night Races: ${nightRaceCount}`
);
console.log(
  `Outcomes: Completed=${completedRaces.toLocaleString()} (${((completedRaces / TOTAL_TARGET) * 100).toFixed(1)}%) | Cancelled=${cancelledRaces.toLocaleString()} (${((cancelledRaces / TOTAL_TARGET) * 100).toFixed(1)}%, incl. ${dhTrainCancelled} DH ICR-704 wipes)`
);
console.log(`Jury Final Statuses: ${JSON.stringify(juryCounts)}`);
console.log(
  `Skier Starts: ${totalStarts.toLocaleString()} | DNFs: ${totalDnfs.toLocaleString()} (${((totalDnfs / totalStarts) * 100).toFixed(2)}%) | Reasons: ${JSON.stringify(dnfReasons)}`
);
console.log(
  `Forward Split Audit: ${splitAuditRaces.toLocaleString()} races / ${splitAuditRuns.toLocaleString()} finished runs | Mistake Sector Rate: ${((splitMistakeRuns / Math.max(1, splitAuditRuns)) * 100).toFixed(1)}% | 1-Run Comeback Wins: ${splitLeadComebacks} | Max Split Parity Err: ${splitMaxParityErr.toFixed(3)}s | DNF Sector Pinned: ${dnfSectorPinned}/${dnfSectorChecked}`
);
console.log(
  `Crash Injuries: ${totalInjuries.toLocaleString()} from ${totalCrashes.toLocaleString()} crashes (${totalCrashes ? ((totalInjuries / totalCrashes) * 100).toFixed(1) : '0.0'}% injury-on-crash, ${((totalInjuries / totalStarts) * 100).toFixed(3)}% per start) | Avg Rehab: ${totalInjuries ? (totalRecoveryDays / totalInjuries).toFixed(1) : '0'}d`
);
console.log(`  By Disc:     ${JSON.stringify(injuryByDisc)}`);
console.log(`  By Severity: ${JSON.stringify(injuryBySeverity)}`);
console.log(`  By WearZone: ${JSON.stringify(injuryByZone)}`);
console.log(`  Mutation Smoke (25x storm DH): injured=${mutInjured}/60, wearScarred=${mutWearDropped}/60, yips=${mutYipsAdded}/60, fatigue=${mutFatigueAdded}/60`);
console.log(`Live32 Weekend + Replay Audit: ${liveVerified}/32 strata PASS in ${liveMs}ms (${liveReplayPts.toLocaleString()} trace pts, maxClockErr=${liveMaxReplayErr.toFixed(3)}s)`);

console.log('\n--- All 32 Strata (Tier x Sex x Discipline, Exact Balanced Coverage) ---');
console.log('Stratum   | Races | Canc% | Resv% | AvgWin  | #1->10 | DNF%  | AvgPen');
console.log('----------+-------+-------+-------+---------+--------+-------+-------');
for (const st of strata) {
  const b = stratumStats.get(st.key);
  const avgWin = b.comp ? (b.winSum / b.comp).toFixed(2) + 's' : '  -   ';
  const avgG10 = b.gap10N ? (b.gap10Sum / b.gap10N).toFixed(2) + 's' : '  -  ';
  const dnfP = b.starts ? ((b.dnfs / b.starts) * 100).toFixed(1) + '%' : ' -  ';
  const avgPen = b.comp ? (b.penSum / b.comp).toFixed(1) : '  - ';
  console.log(
    `${st.key.padEnd(9)} | ${String(b.races).padStart(5)} | ${(((b.canc / b.races) * 100).toFixed(1) + '%').padStart(5)} | ${(((b.resv / Math.max(1, b.comp)) * 100).toFixed(1) + '%').padStart(5)} | ${avgWin.padStart(7)} | ${avgG10.padStart(6)} | ${dnfP.padStart(5)} | ${avgPen.padStart(6)}`
  );
}

console.log('\n--- All 6 Weather Presets (Balanced Coverage) ---');
console.log('Weather Preset      | Races | Canc% | Del%  | Resv% | AvgWin  | #1->10 | DNF%  | Bib16+Win | Bib16+Pod');
console.log('--------------------+-------+-------+-------+-------+---------+--------+-------+-----------+----------');
for (const preset of WEATHER_LIST) {
  const b = weatherStats.get(preset);
  if (!b) continue;
  const avgWin = b.comp ? (b.winSum / b.comp).toFixed(2) + 's' : '  -   ';
  const avgG10 = b.gap10N ? (b.gap10Sum / b.gap10N).toFixed(2) + 's' : '  -  ';
  const dnfP = b.starts ? ((b.dnfs / b.starts) * 100).toFixed(1) + '%' : ' -  ';
  console.log(
    `${preset.padEnd(19)} | ${String(b.races).padStart(5)} | ${(((b.canc / b.races) * 100).toFixed(1) + '%').padStart(5)} | ${(((b.delayed / b.races) * 100).toFixed(1) + '%').padStart(5)} | ${(((b.resv / Math.max(1, b.comp)) * 100).toFixed(1) + '%').padStart(5)} | ${avgWin.padStart(7)} | ${avgG10.padStart(6)} | ${dnfP.padStart(5)} | ${String(b.bib16Win).padStart(9)} | ${String(b.bib16Pod).padStart(9)}`
  );
}

console.log('\n--- All 4 Course Setter Profiles ---');
console.log('Setter Profile | Comp | AvgWin  | #1->10 | DNF%');
console.log('---------------+------+---------+--------+------');
for (const sp of SETTER_PROFILES) {
  const b = setterStats.get(sp);
  console.log(
    `${sp.padEnd(14)} | ${String(b.comp).padStart(4)} | ${((b.winSum / b.comp).toFixed(2) + 's').padStart(7)} | ${((b.gap10Sum / Math.max(1, b.gap10N)).toFixed(2) + 's').padStart(6)} | ${(((b.dnfs / Math.max(1, b.starts)) * 100).toFixed(1) + '%').padStart(5)}`
  );
}

console.log(`\n--- World Cup Leaderboard Parity (All ${wcVenueIds.size} WC Venues, Equal M/W Coverage) ---`);
console.log('Event | Races | UniqW | Bib<=15% | Top 3 Winners');
console.log('------+-------+-------+----------+------------------------------------------------------');
for (const sex of SEXES) {
  for (const disc of DISCS) {
    const wb = wcBoard.get(`${sex} ${disc}`);
    if (!wb) continue;
    const top3 = [...wb.wins.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([n, w]) => `${n.split(' ').slice(-1)[0]}(${w})`)
      .join(', ');
    console.log(
      `${sex} ${disc.padEnd(3)} | ${String(wb.races).padStart(5)} | ${String(wb.wins.size).padStart(5)} | ${(((wb.top15Wins / wb.races) * 100).toFixed(1) + '%').padStart(8)} | ${top3}`
    );
  }
}

console.log(`\n--- 11-Mechanic Forward Sensitivity Battery (${sensMs} ms) ---`);
for (const c of sensChecks) {
  console.log(`  PASS  ${c.name.padEnd(30)} | ${c.delta}`);
}

console.log('\n--- Hall of Fame & Extremes ---');
if (biggestLongshot) {
  console.log(`Biggest Longshot Winner : Bib #${biggestLongshot.bib} ${biggestLongshot.name} (${biggestLongshot.event}, ${biggestLongshot.weather}, margin +${biggestLongshot.margin.toFixed(2)}s)`);
}
if (closestFinish) {
  console.log(`Photo-Finish Victory    : ${closestFinish.p1} vs ${closestFinish.p2} by +${closestFinish.margin.toFixed(2)}s (${closestFinish.event})`);
}
if (carnageRace) {
  console.log(`Carnage Race (Max DNF%) : ${(carnageRace.pct * 100).toFixed(1)}% (${carnageRace.dnfs}/${carnageRace.starts} DNF) in ${carnageRace.event} [${carnageRace.weather}]`);
}
if (worstInjury) {
  console.log(`Worst Crash Injury      : ${worstInjury.name} — ${worstInjury.bodyPart} (${worstInjury.severity}, ${worstInjury.days}d rehab) @ ${worstInjury.speedKmh} km/h (${worstInjury.gLoad}G) in ${worstInjury.event}`);
}
console.log(
  `\nPASS: ZERO ANOMALIES ACROSS ALL ${TOTAL_TARGET.toLocaleString()} RACES (${venueHits.size}/${venueCache.size} VENUES, ${courseHits.size}/${allCourses.length} COURSES, 32/32 LIVE+REPLAY, 11/11 MECHANICS)!`
);
