/**
 * Fast Physics-Calibrated Background Macro Race Solver.
 * Consumes the exact same Athlete, Equipment, Weather, Venue & Tier inputs as `simulateRaceWeekend()`
 * and emits the exact same official FIS result / penalty / Cup points / finance object format.
 * Pure headless ES Module (zero DOM dependencies).
 */

import { createRng } from '../physics/prng.js';
import { getNatureModifiers } from '../models/athlete.js';
import {
  GEAR_TIER_SPECS,
  FLUORO_FREE_WAX_CATALOG,
  computeWaxMatch,
} from '../models/equipment.js';
import {
  generateRaceWeather,
  evolveWeatherToRun2,
} from '../models/weather.js';
import {
  assertDiscipline,
  normalizeTier,
  scoreOfficialRaceResults,
  settleRaceFinances,
} from './fisPoints.js';
import { generateStartList, buildRun2StartList } from './startList.js';
import { resolveJuryForSession, JURY_STATUS } from './jury.js';
import { DH_TRAINING_EFFORTS, MAX_DH_FAMILIARITY_BONUS } from './raceWeekend.js';

const DISCIPLINE_CALIBRATION = Object.freeze({
  DH: Object.freeze({
    refSpeedMs: 31.60,
    refGrade: 0.258,
    gradeSpeedExp: 0.34,
    skillSpreadPct: 0.095,
    baseDnfRate: 0.065,
    maxRutPenaltyPct: 0.0085,
    noiseSigmaPct: 0.0085,
    dnfReasons: ['CRASH', 'MISSED_GATE'],
  }),
  SG: Object.freeze({
    refSpeedMs: 26.42,
    refGrade: 0.275,
    gradeSpeedExp: 0.30,
    skillSpreadPct: 0.105,
    baseDnfRate: 0.095,
    maxRutPenaltyPct: 0.012,
    noiseSigmaPct: 0.010,
    dnfReasons: ['MISSED_GATE', 'CRASH'],
  }),
  GS: Object.freeze({
    refSpeedMs: 19.86,
    refGrade: 0.305,
    gradeSpeedExp: 0.24,
    skillSpreadPct: 0.115,
    baseDnfRate: 0.105,
    maxRutPenaltyPct: 0.022,
    noiseSigmaPct: 0.0115,
    dnfReasons: ['MISSED_GATE', 'CRASH'],
  }),
  SL: Object.freeze({
    refSpeedMs: 11.00,
    refGrade: 0.335,
    gradeSpeedExp: 0.18,
    skillSpreadPct: 0.125,
    baseDnfRate: 0.155,
    maxRutPenaltyPct: 0.032,
    noiseSigmaPct: 0.0135,
    dnfReasons: ['STRADDLE', 'MISSED_GATE'],
  }),
});

const SURFACE_TIME_MULT = Object.freeze({
  injected_ice: 0.986,
  icy_hard: 0.992,
  hard_packed: 1.0,
  packed_powder: 1.012,
  soft_spring: 1.046,
  wet_heavy: 1.052,
  slush: 1.058,
});

const SETTER_TIME_MULT = Object.freeze({
  fast: 0.985,
  classic: 1.0,
  balanced: 1.0,
  turny: 1.022,
  rhythmic_trap: 1.016,
});

const GEAR_TIME_PENALTY = Object.freeze({
  wc_service_course: 0.0,
  fis_race_stock: 0.011,
  retail_race: 0.023,
  used_club: 0.034,
});

const SETTER_KEYS = ['classic', 'fast', 'turny', 'rhythmic_trap'];
const WAX_BY_ID = new Map(FLUORO_FREE_WAX_CATALOG.map((w) => [w.id, w]));
const courseGeometryCache = new Map();

function r2(x) {
  return Math.round(x * 100) * 0.01;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function makeRand(seed) {
  const rng = createRng(seed);
  if (typeof rng === 'function') return rng;
  if (rng && typeof rng.next === 'function') return () => rng.next();
  if (rng && typeof rng.float === 'function') return () => rng.float();
  if (rng && typeof rng.random === 'function') return () => rng.random();
  throw new Error('Unsupported PRNG returned by createRng');
}

function getCourseGeometry(venueJson, courseId, reserveStartS = 0) {
  const cut = reserveStartS > 0 ? Math.round(reserveStartS) : 0;
  const key = `${venueJson?.id || 'v'}:${courseId}:${cut}`;
  const cached = courseGeometryCache.get(key);
  if (cached) return cached;

  const course = venueJson?.courses?.find((c) => c.id === courseId);
  if (!course) throw new Error(`Course ${courseId} not found in venue ${venueJson?.id}`);

  const wps = course.waypoints || [];
  const totalS = wps.length > 0 ? wps[wps.length - 1].s : 1500;
  const effectiveCut = Math.min(cut, Math.floor(totalS * 0.45));

  let startElev = wps[0]?.elevationM ?? 1600;
  if (effectiveCut > 0 && wps.length >= 2) {
    let idx = 0;
    while (idx < wps.length - 2 && wps[idx + 1].s < effectiveCut) idx++;
    const w0 = wps[idx];
    const w1 = wps[idx + 1];
    const t = clamp((effectiveCut - w0.s) / Math.max(1e-6, w1.s - w0.s), 0, 1);
    startElev = w0.elevationM + (w1.elevationM - w0.elevationM) * t;
  }
  const finishElev = wps[wps.length - 1]?.elevationM ?? (startElev - 400);
  const lengthM = Math.max(250, totalS - effectiveCut);
  const dropM = Math.max(40, startElev - finishElev);
  const avgGrade = clamp(dropM / lengthM, 0.12, 0.55);

  const sectors = (course.sectors || [])
    .filter((sec) => sec.endS > effectiveCut + 5)
    .map((sec) => ({
      sectorId: sec.id || sec.sectorId || 's',
      sectorName: sec.name || sec.sectorName || 'Sector',
      s: r2(sec.endS - effectiveCut),
      frac: clamp((sec.endS - effectiveCut) / lengthM, 0.05, 1.0),
    }));

  const geom = {
    course,
    totalLengthM: totalS,
    lengthM,
    dropM,
    avgGrade,
    defaultSurface: course.defaultSurface || 'hard_packed',
    sectors,
    terrainStub: {
      venue: { id: venueJson.id, name: venueJson.name, baseAltitudeM: venueJson.baseAltitudeM ?? finishElev },
      course: { id: course.id, name: course.name, defaultSurface: course.defaultSurface || 'hard_packed', disciplines: course.disciplines },
      totalLengthM: lengthM,
      stations: [{ s: 0, elevationM: startElev }, { s: lengthM, elevationM: finishElev }],
    },
  };
  courseGeometryCache.set(key, geom);
  return geom;
}

function computeDisciplineSkill01(athlete, discipline) {
  const inn = athlete?.intrinsic;
  const ext = athlete?.extrinsic;
  const isWomen = athlete?.gender === 'W';
  const refMassKg = isWomen ? 65 : 78;
  const massKg = ext && typeof ext.massKg === 'number' ? ext.massKg : refMassKg;
  const massBonus = clamp((massKg - refMassKg) * 0.0020, -0.038, 0.045);

  const glidingAero = (ext?.glidingAero ?? 65) * 0.01;
  const jumpTech = (ext?.jumpTerrainTech ?? 65) * 0.01;
  const carving = (ext?.carvingEdgeFeel ?? 65) * 0.01;
  const legStr = (ext?.legStrength ?? 65) * 0.01;
  const lineIQ = (ext?.courseLineIQ ?? 65) * 0.01;
  const core = (ext?.coreStability ?? 65) * 0.01;
  const quickFeet = (ext?.quickFeetRhythm ?? 65) * 0.01;
  const stamina = (ext?.stamina ?? 65) * 0.01;
  const composure = (ext?.raceComposure ?? 65) * 0.01;
  const speedNerve = (inn?.speedNerve ?? inn?.fearThreshold ?? 65) * 0.01;
  const fiberFast = (inn?.fiberBias ?? inn?.fastTwitch ?? 55) * 0.01;
  const reflex = (inn?.reflexProprioception ?? 65) * 0.01;
  const startPop = ext?.startPush != null
    ? ext.startPush * 0.01
    : (legStr * 0.45 + quickFeet * 0.30 + fiberFast * 0.25);

  let base;
  if (discipline === 'DH') {
    base =
      glidingAero * 0.22 + jumpTech * 0.16 + carving * 0.13 + speedNerve * 0.13 +
      legStr * 0.11 + lineIQ * 0.10 + core * 0.07 + startPop * 0.04 + stamina * 0.04 + massBonus;
  } else if (discipline === 'SG') {
    base =
      carving * 0.20 + glidingAero * 0.17 + lineIQ * 0.15 + jumpTech * 0.12 +
      legStr * 0.12 + speedNerve * 0.09 + core * 0.08 + composure * 0.07 + massBonus * 0.60;
  } else if (discipline === 'GS') {
    base =
      carving * 0.25 + legStr * 0.17 + lineIQ * 0.13 + core * 0.12 +
      fiberFast * 0.10 + quickFeet * 0.10 + stamina * 0.07 + composure * 0.06;
  } else {
    base =
      quickFeet * 0.25 + reflex * 0.18 + carving * 0.16 + fiberFast * 0.12 +
      core * 0.10 + lineIQ * 0.09 + startPop * 0.05 + composure * 0.05;
  }

  // Blend real v2.0 disciplineCraft (32% weight) so specialists separate cleanly
  const craftRaw = ext?.disciplineCraft?.[discipline.toLowerCase()];
  if (typeof craftRaw === 'number') {
    base = base * 0.68 + (craftRaw * 0.01) * 0.32;
  }
  return clamp(base, 0.15, 1.05);
}

/** Pre-computes best wax + waxMatch once per skiTechTier for a given run's snow conditions. */
function buildRunWaxTable(weatherBundle, surface) {
  const actual = weatherBundle?.actual || {};
  const snowTemp = Number.isFinite(actual.snowTempC) ? actual.snowTempC : -4;
  const snowCond = {
    snowTempC: snowTemp,
    snowMoisture: weatherBundle?.snowMoisture ?? 'dry',
    surface,
  };

  const tiers = [
    ['dedicated_wc_serviceman', Infinity, 0.5],
    ['national_pool_tech', 95, 1.3],
    ['club_tech', 45, 2.5],
    ['self_tuned', 20, 4.0],
  ];

  const table = Object.create(null);
  for (let t = 0; t < tiers.length; t++) {
    const [tierId, maxCost, jitter] = tiers[t];
    let bestWax = FLUORO_FREE_WAX_CATALOG[0];
    let bestScore = -1;
    for (let i = 0; i < FLUORO_FREE_WAX_CATALOG.length; i++) {
      const w = FLUORO_FREE_WAX_CATALOG[i];
      if ((w.costPerRaceEur ?? 10) > maxCost) continue;
      const opt = w.optimalTempC ?? ((w.minSnowTempC + w.maxSnowTempC) * 0.5);
      const score = (w.peakGlideScore ?? 0.85) - Math.abs(snowTemp - opt) * 0.03;
      if (score > bestScore) {
        bestScore = score;
        bestWax = w;
      }
    }
    const wm = computeWaxMatch(bestWax.id, snowCond, { skiTechTier: tierId });
    table[tierId] = {
      waxId: bestWax.id,
      costEur: bestWax.costPerRaceEur ?? 12,
      baseMatch: wm?.waxMatch ?? 0.82,
      jitterScale: jitter * 0.015,
    };
  }
  return table;
}

function buildRunContext(geom, discipline, weatherBundle, setterProfile, includeSplits) {
  const cal = DISCIPLINE_CALIBRATION[discipline];
  const surface = String(
    weatherBundle?.dominantSurface ?? weatherBundle?.actual?.surfaceOverride ?? geom.defaultSurface ?? 'hard_packed'
  ).toLowerCase();
  const isIce = surface.indexOf('ice') !== -1 || surface === 'hard_packed';
  const isSoft = !isIce && (surface.indexOf('soft') !== -1 || surface.indexOf('slush') !== -1 || surface.indexOf('wet') !== -1);
  const refSpeed = cal.refSpeedMs * Math.pow(geom.avgGrade / cal.refGrade, cal.gradeSpeedExp);
  const baseTimeSec = (geom.lengthM / refSpeed) * (SURFACE_TIME_MULT[surface] ?? 1.0) * (SETTER_TIME_MULT[setterProfile] ?? 1.0);
  const actual = weatherBundle?.actual || {};

  return {
    cal,
    geom,
    discipline,
    surface,
    isIce,
    isSoft,
    baseTimeSec,
    rutMult: actual.rutMultiplier ?? 1.0,
    visPenalty: 1.0 + Math.max(0, 0.85 - (actual.visibility ?? 0.9)) * 0.55,
    waxPenaltyWeight: discipline === 'DH' ? 0.030 : discipline === 'SG' ? 0.024 : 0.016,
    edgePenaltyWeight: isIce ? 0.032 : 0.018,
    waxTable: buildRunWaxTable(weatherBundle, surface),
    includeSplits,
  };
}

function simSingleFast(comp, ctx, runStartOrder, tacticsRisk, familiarityBonus, rand) {
  const cal = ctx.cal;
  const athlete = comp.athlete;
  const inn = athlete?.intrinsic;
  const ext = athlete?.extrinsic;
  const cond = athlete?.condition;

  const skillDeltaPct = (0.80 - comp.skill01) * cal.skillSpreadPct;

  let snowMasteryDeltaPct = 0;
  if (ctx.isIce) {
    snowMasteryDeltaPct = (0.72 - (ext?.iceGrip ?? 65) * 0.01) * 0.022;
  } else if (ctx.isSoft) {
    snowMasteryDeltaPct = (0.72 - (ext?.softSlushFeel ?? 65) * 0.01) * 0.024;
  }

  const waxInfo = ctx.waxTable[comp.skiTechTier] || ctx.waxTable.club_tech;
  const waxMatch = clamp(waxInfo.baseMatch - rand() * waxInfo.jitterScale, 0.45, 1.0);
  const waxPenaltyPct = (1.0 - waxMatch) * ctx.waxPenaltyWeight;

  const bibFrac = clamp((runStartOrder - 1) / 55, 0, 1.25);
  const rut01 = (ext?.rutRoughHandling ?? 65) * 0.01;
  const rutPenaltyPct = bibFrac * cal.maxRutPenaltyPct * ctx.rutMult * (1.18 - rut01 * 0.58);

  const nD = comp.natureDeltas || { attack: 0, composure: 0, nerve: 0, drive: 0 };
  const isSpeedEvent = ctx.discipline === 'DH' || ctx.discipline === 'SG';
  const fatiguePct = clamp(cond?.acuteFatigue ?? cond?.fatigue ?? 8, 0, 100) * 0.00036 * (1 - nD.drive * 0.60);
  const sharpnessPct = (64 - clamp(cond?.sharpness ?? 64, 0, 100)) * 0.00010;
  const formDeltaPct = (55 - clamp(cond?.form ?? 55, 0, 100)) * 0.00016;
  const moralePct = (62 - clamp(cond?.morale ?? 62, 0, 100)) * 0.00005;
  const yipsPct = clamp(cond?.crashYips ?? 0, 0, 100) * 0.00018 * (isSpeedEvent ? 1.25 : 0.75) * clamp(1 - nD.nerve * 1.4, 0.55, 1.35);
  const naturePacePct = -(isSpeedEvent ? nD.nerve * 0.018 : nD.composure * 0.010);
  const familiaritySpeedupPct = ctx.discipline === 'DH' ? -(familiarityBonus * 0.13) : 0;

  const risk = tacticsRisk !== null
    ? tacticsRisk
    : clamp(0.46 + (((inn?.riskAppetite ?? 55) * 0.01) - 0.5) * 0.35 + nD.attack * 0.18 + (rand() - 0.5) * 0.12, 0.22, 0.90);
  const riskSpeedupPct = -(risk - 0.50) * 0.022;

  // Calibrated DNF check
  const recovery01 = (ext?.recoverySave ?? 65) * 0.01;
  const reflex01 = (inn?.reflexProprioception ?? 65) * 0.01;
  const consistency01 = (ext?.consistency ?? 68) * 0.01;

  let dnfProb = cal.baseDnfRate *
    (0.62 + risk * 0.92) *
    (1.32 - (recovery01 * 0.42 + reflex01 * 0.25 + consistency01 * 0.18)) *
    clamp(1.0 - nD.composure * 0.45 + nD.attack * 0.30, 0.72, 1.35) *
    (1.0 + bibFrac * 0.36 * ctx.rutMult) *
    ctx.visPenalty *
    comp.edgeDnfMult;

  if (ctx.discipline === 'DH' && familiarityBonus > 0) {
    dnfProb *= Math.max(0.62, 1.0 - familiarityBonus * 2.5);
  }
  dnfProb = clamp(dnfProb, 0.012, 0.58);

  if (rand() < dnfProb) {
    return {
      status: 'DNF',
      timeSec: null,
      splits: null,
      dnf: { reason: cal.dnfReasons[rand() < 0.72 ? 0 : 1], s: r2(ctx.geom.lengthM * (0.18 + rand() * 0.72)) },
      waxId: waxInfo.waxId,
      waxCostEur: waxInfo.costEur,
      waxMatch,
    };
  }

  // Fast Irwin-Hall normal approximation (mean 0, std ~1) without Math.log/cos
  const z = (rand() + rand() + rand() - 1.5) * 2.0;
  const noisePct = clamp(z * cal.noiseSigmaPct * (1.35 - consistency01 * 0.70) * clamp(1 - nD.composure * 0.35, 0.78, 1.25), -0.04, 0.055);

  const totalMult =
    1.0 +
    skillDeltaPct +
    snowMasteryDeltaPct +
    comp.gearPenaltyPct +
    comp.edgeDeficit * ctx.edgePenaltyWeight +
    waxPenaltyPct +
    rutPenaltyPct +
    fatiguePct +
    sharpnessPct +
    formDeltaPct +
    moralePct +
    yipsPct +
    naturePacePct +
    familiaritySpeedupPct +
    riskSpeedupPct +
    noisePct;

  const timeSec = r2(Math.max(12.0, ctx.baseTimeSec * totalMult));
  let splits = null;
  if (ctx.includeSplits) {
    const secs = ctx.geom.sectors;
    const avgKmh = r2((ctx.geom.lengthM / timeSec) * 3.6);
    splits = new Array(secs.length);
    for (let i = 0; i < secs.length; i++) {
      const s = secs[i];
      splits[i] = { sectorId: s.sectorId, sectorName: s.sectorName, s: s.s, timeSec: r2(timeSec * s.frac), speedKmh: avgKmh };
    }
  }

  return {
    status: 'FINISHED',
    timeSec,
    splits,
    dnf: null,
    waxId: waxInfo.waxId,
    waxCostEur: waxInfo.costEur,
    waxMatch,
  };
}

function inferMacroComp(entry, discipline, isPlayer, isDh) {
  const athlete = entry.athlete;
  const raw = entry.rawEntry;
  const existingSki = raw?.ski || athlete?.quiver?.skis?.[discipline] || null;
  const existingTech = raw?.skiTechTier || athlete?.equipmentSlots?.skiTechTier || athlete?.quiver?.skiTechTier || null;
  const funding = athlete?.finances?.fundingTier;

  let gearTier = existingSki?.tier;
  if (!gearTier) {
    gearTier =
      funding === 'national_a_team' ? 'wc_service_course' :
      funding === 'national_b_team' ? 'fis_race_stock' :
      funding === 'regional_squad' ? 'retail_race' :
      (entry.fisPoints <= 12 ? 'wc_service_course' : entry.fisPoints <= 35 ? 'fis_race_stock' : 'retail_race');
  }
  const skiTechTier = existingTech || (
    gearTier === 'wc_service_course' ? 'dedicated_wc_serviceman' :
    gearTier === 'fis_race_stock' ? 'national_pool_tech' :
    gearTier === 'retail_race' ? 'club_tech' : 'self_tuned'
  );
  const edgeSharpness = existingSki?.edgeSharpness ?? (GEAR_TIER_SPECS[gearTier]?.edgeSharpnessCap ?? 0.92);

  return {
    athleteId: entry.athleteId,
    name: entry.name,
    country: entry.country,
    bibNumber: entry.bibNumber,
    seedGroup: entry.seedGroup,
    fisPoints: entry.fisPoints,
    athlete,
    isPlayer,
    skill01: computeDisciplineSkill01(athlete, discipline),
    natureDeltas: athlete?.intrinsic?.nature ? getNatureModifiers(athlete.intrinsic.nature, athlete.intrinsic.natureTier ?? 1).deltas : { attack: 0, composure: 0, nerve: 0, drive: 0 },
    gearTier,
    gearPenaltyPct: GEAR_TIME_PENALTY[gearTier] ?? 0.011,
    edgeDeficit: Math.max(0, 0.92 - edgeSharpness),
    edgeDnfMult: 1.0 + Math.max(0, 0.85 - edgeSharpness) * 0.45,
    skiTechTier,
    dhTrainingCompleted: 0,
    dhFamiliarityBonus: 0,
    dhEligible: !isDh,
    waxSpentEur: 0,
    injuredOut: Boolean((athlete?.health?.injury?.active ?? athlete?.injury?.active)),
  };
}

export function solveMacroRace({
  venueJson,
  courseId,
  discipline,
  tier = 'WC',
  athletes = [],
  playerAthleteId = null,
  seed = 'alpine-macro-2026',
  weatherPreset = null,
  forceSurfaceOverride = null,
  isNightRace = false,
  setterProfileRun1 = null,
  setterProfileRun2 = null,
  dhTrainingSessionsPlanned = 1,
  playerDhTrainingEffort = 'test_gear',
  prizeMultiplier = null,
  skipJuryCancel = false,
  forceJuryDecision = null,
  mutateAthletes = false,
  includeSplits = false,
}) {
  const d = assertDiscipline(discipline);
  const tierId = normalizeTier(tier);
  const isTwoRun = d === 'SL' || d === 'GS';
  const isDh = d === 'DH';
  const rand = makeRand(`${seed}:macro:${tierId}:${d}`);

  const baseGeom = getCourseGeometry(venueJson, courseId, 0);
  const effectivePrizeMult = prizeMultiplier ??
    (venueJson?.id === 'kitzbuehel' && tierId === 'WC' ? 2.0 : 1.0);

  const startList = generateStartList({
    athletes,
    discipline: d,
    tier: tierId,
    seed: `${seed}:startlist`,
  });

  const entries = startList.entries;
  const n = entries.length;
  const comps = new Array(n);
  const compById = Object.create(null);

  for (let i = 0; i < n; i++) {
    const e = entries[i];
    const c = inferMacroComp(e, d, playerAthleteId !== null && e.athleteId === playerAthleteId, isDh);
    comps[i] = c;
    compById[e.athleteId] = c;
  }

  // 1. DH Mandatory Training
  const dhTrainingSessions = [];
  if (isDh && dhTrainingSessionsPlanned > 0) {
    const planned = dhTrainingSessionsPlanned > 2 ? 2 : 1;
    for (let sNum = 1; sNum <= planned; sNum++) {
      const trainWeather = generateRaceWeather({
        terrain: baseGeom.terrainStub,
        venueClimate: venueJson?.climate,
        discipline: 'DH',
        bibNumber: 1,
        seed: `${seed}:dh_train_${sNum}:weather`,
        isWorldCup: tierId === 'WC' || tierId === 'WSC' || tierId === 'OWG',
      });
      let trainJury = resolveJuryForSession({
        weather: trainWeather,
        discipline: 'DH',
        terrain: baseGeom.terrainStub,
        venue: venueJson,
        runNumber: sNum,
        sessionType: 'DH_TRAINING',
        seed: `${seed}:dh_train_${sNum}:jury`,
      });
      if (skipJuryCancel && !trainJury.canStart) {
        trainJury = { ...trainJury, canStart: true, finalDecision: { ...trainJury.finalDecision, status: JURY_STATUS.GREEN_LIGHT } };
      }

      if (!trainJury.canStart) {
        dhTrainingSessions.push({ sessionNumber: sNum, cancelled: true, fastestTimeSec: null, juryStatus: trainJury.finalDecision.status });
        continue;
      }

      const trainGeom = trainJury.reserveStartS > 0 ? getCourseGeometry(venueJson, courseId, trainJury.reserveStartS) : baseGeom;
      const tCtx = buildRunContext(trainGeom, 'DH', trainJury.effectiveWeather, setterProfileRun1 || 'classic', false);
      let fastest = Infinity;

      for (let i = 0; i < n; i++) {
        const comp = comps[i];
        if (comp.injuredOut) continue;
        const effortId = comp.isPlayer
          ? (Array.isArray(playerDhTrainingEffort) ? (playerDhTrainingEffort[sNum - 1] ?? 'test_gear') : playerDhTrainingEffort)
          : (sNum === 1 ? (rand() < 0.35 ? 'cruise_learn' : rand() < 0.8 ? 'test_gear' : 'push_lines') : (rand() < 0.25 ? 'skip' : 'test_gear'));
        if (effortId === 'skip') continue;

        const effortSpec = DH_TRAINING_EFFORTS[effortId] || DH_TRAINING_EFFORTS.test_gear;
        const sim = simSingleFast(comp, tCtx, comp.bibNumber, effortSpec.tactics.riskLevel, comp.dhFamiliarityBonus, rand);
        if (sim.status === 'FINISHED') {
          comp.dhTrainingCompleted += 1;
          comp.dhEligible = true;
          const decay = comp.dhTrainingCompleted === 1 ? 1.0 : 0.45;
          comp.dhFamiliarityBonus = r2(Math.min(MAX_DH_FAMILIARITY_BONUS, comp.dhFamiliarityBonus + effortSpec.familiarityGain * decay));
          if (sim.timeSec < fastest) fastest = sim.timeSec;
        }
      }

      dhTrainingSessions.push({
        sessionNumber: sNum,
        cancelled: false,
        fastestTimeSec: fastest < Infinity ? fastest : null,
        juryStatus: trainJury.finalDecision.status,
      });
    }

    if (dhTrainingSessions.every((s) => s.cancelled)) {
      return {
        solver: 'macro',
        cancelled: true,
        cancellationReason: 'All official DH training runs cancelled by FIS Jury (ICR 704).',
        discipline: d,
        tier: tierId,
        venueId: venueJson?.id,
        courseId,
        isTwoRun,
        dhTrainingSessions,
        officialResults: null,
        financesByAthlete: {},
        playerFinanceLedger: null,
      };
    }
  }

  // 2. Run 1 Weather & FIS Jury
  const run1BaseWeather = generateRaceWeather({
    terrain: baseGeom.terrainStub,
    venueClimate: venueJson?.climate,
    discipline: d,
    bibNumber: 1,
    seed: `${seed}:weather:r1`,
    weatherPreset,
    isWorldCup: tierId === 'WC' || tierId === 'WSC' || tierId === 'OWG',
    forceSurfaceOverride,
  });

  let juryRun1 = resolveJuryForSession({
    weather: run1BaseWeather,
    discipline: d,
    terrain: baseGeom.terrainStub,
    venue: venueJson,
    runNumber: 1,
    sessionType: 'RACE',
    isNightRace,
    seed: `${seed}:r1:jury`,
  });

  if (forceJuryDecision && JURY_STATUS[forceJuryDecision]) {
    const forced = forceJuryDecision;
    const forcedReserveS = forced === JURY_STATUS.LOWERED_RESERVE_START ? Math.round(baseGeom.lengthM * 0.22) : 0;
    juryRun1 = {
      ...juryRun1,
      canStart: forced !== JURY_STATUS.CANCELLED,
      reserveStartS: forcedReserveS,
      finalDecision: { ...juryRun1.finalDecision, status: forced, reserveStartS: forcedReserveS },
    };
  } else if (skipJuryCancel && !juryRun1.canStart) {
    juryRun1 = { ...juryRun1, canStart: true, finalDecision: { ...juryRun1.finalDecision, status: JURY_STATUS.GREEN_LIGHT } };
  }

  if (!juryRun1.canStart) {
    return {
      solver: 'macro',
      cancelled: true,
      cancellationReason: juryRun1.finalDecision.headline,
      discipline: d,
      tier: tierId,
      venueId: venueJson?.id,
      courseId,
      isTwoRun,
      juryRun1,
      juryRun2: null,
      reserveStartRun1S: 0,
      reserveStartRun2S: 0,
      dhTrainingSessions,
      officialResults: null,
      financesByAthlete: {},
      playerFinanceLedger: null,
    };
  }

  const r1Setter = setterProfileRun1 || SETTER_KEYS[Math.floor(rand() * SETTER_KEYS.length)];
  const r1Geom = juryRun1.reserveStartS > 0 ? getCourseGeometry(venueJson, courseId, juryRun1.reserveStartS) : baseGeom;
  const r1Ctx = buildRunContext(r1Geom, d, juryRun1.effectiveWeather, r1Setter, includeSplits);
  const run1Results = new Array(n);

  for (let i = 0; i < n; i++) {
    const comp = comps[i];
    if (comp.injuredOut || (isDh && !comp.dhEligible)) {
      run1Results[i] = {
        athleteId: comp.athleteId,
        name: comp.name,
        country: comp.country,
        bibNumber: comp.bibNumber,
        seedGroup: comp.seedGroup,
        isPlayer: comp.isPlayer,
        fisPoints: comp.fisPoints,
        status: 'DNS',
        dnsReason: comp.injuredOut ? 'INJURED_DNS' : 'DH_NO_TRAINING_RUN_DNS',
        run1TimeSec: null,
        run2TimeSec: null,
        timeSec: null,
        splits: [],
        dnf: null,
      };
      continue;
    }

    const sim = simSingleFast(comp, r1Ctx, comp.bibNumber, null, isDh ? comp.dhFamiliarityBonus : 0, rand);
    comp.waxSpentEur += sim.waxCostEur;
    run1Results[i] = {
      athleteId: comp.athleteId,
      name: comp.name,
      country: comp.country,
      bibNumber: comp.bibNumber,
      seedGroup: comp.seedGroup,
      isPlayer: comp.isPlayer,
      fisPoints: comp.fisPoints,
      status: sim.status === 'FINISHED' ? 'FINISHED' : 'DNF1',
      run1TimeSec: sim.timeSec,
      run2TimeSec: null,
      timeSec: sim.timeSec,
      splits: sim.splits || [],
      dnf: sim.dnf,
      waxId: sim.waxId,
      waxMatch: sim.waxMatch,
    };
  }

  // 3. Run 2 (SL / GS only)
  let juryRun2 = null;
  let reserveStartRun2S = 0;
  let finalRawEntries = run1Results;

  if (isTwoRun) {
    const r2Meta = buildRun2StartList(run1Results);
    const evolvedWeather = evolveWeatherToRun2(juryRun1.effectiveWeather, {
      seed: `${seed}:weather:r2`,
      hoursLater: 3.0,
      discipline: d,
      isNightRace,
    });

    juryRun2 = resolveJuryForSession({
      weather: evolvedWeather,
      discipline: d,
      terrain: baseGeom.terrainStub,
      venue: venueJson,
      runNumber: 2,
      sessionType: 'RACE',
      isNightRace,
      seed: `${seed}:r2:jury`,
    });
    if (forceJuryDecision && JURY_STATUS[forceJuryDecision]) {
      const f = forceJuryDecision;
      const rS = f === JURY_STATUS.LOWERED_RESERVE_START ? Math.round(baseGeom.lengthM * 0.22) : 0;
      juryRun2 = { ...juryRun2, canStart: f !== JURY_STATUS.CANCELLED, reserveStartS: rS, finalDecision: { ...juryRun2.finalDecision, status: f, reserveStartS: rS } };
    } else if (skipJuryCancel && !juryRun2.canStart) {
      juryRun2 = { ...juryRun2, canStart: true, finalDecision: { ...juryRun2.finalDecision, status: JURY_STATUS.GREEN_LIGHT } };
    }

    if (!juryRun2.canStart) {
      return {
        solver: 'macro',
        cancelled: true,
        cancellationReason: juryRun2.finalDecision.headline,
        discipline: d,
        tier: tierId,
        venueId: venueJson?.id,
        courseId,
        isTwoRun,
        juryRun1,
        juryRun2,
        reserveStartRun1S: juryRun1.reserveStartS,
        reserveStartRun2S: 0,
        dhTrainingSessions,
        officialResults: null,
        financesByAthlete: {},
        playerFinanceLedger: null,
      };
    }

    reserveStartRun2S = Math.max(juryRun1.reserveStartS, juryRun2.reserveStartS);
    const r2Geom = reserveStartRun2S > 0 ? getCourseGeometry(venueJson, courseId, reserveStartRun2S) : baseGeom;
    const r2Setter = setterProfileRun2 || SETTER_KEYS[Math.floor(rand() * SETTER_KEYS.length)];
    const r2Ctx = buildRunContext(r2Geom, d, juryRun2.effectiveWeather, r2Setter, includeSplits);

    const r2ById = Object.create(null);
    const qList = r2Meta.startList;
    for (let i = 0; i < qList.length; i++) {
      const q = qList[i];
      const comp = compById[q.athleteId];
      const sim = simSingleFast(comp, r2Ctx, q.run2StartOrder, null, 0, rand);
      comp.waxSpentEur += sim.waxCostEur;
      r2ById[q.athleteId] = {
        run1Rank: q.run1Rank,
        run2StartOrder: q.run2StartOrder,
        status: sim.status === 'FINISHED' ? 'FINISHED' : 'DNF2',
        run2TimeSec: sim.timeSec,
        timeSec: sim.status === 'FINISHED' ? r2(q.run1TimeSec + sim.timeSec) : null,
        splits: sim.splits || [],
        dnf: sim.dnf,
      };
    }

    const dnqSet = Object.create(null);
    for (let i = 0; i < r2Meta.dnq.length; i++) dnqSet[r2Meta.dnq[i].athleteId] = true;

    for (let i = 0; i < n; i++) {
      const r1 = run1Results[i];
      const r2res = r2ById[r1.athleteId];
      if (r2res) {
        r1.status = r2res.status;
        r1.run1Rank = r2res.run1Rank;
        r1.run2StartOrder = r2res.run2StartOrder;
        r1.run2TimeSec = r2res.run2TimeSec;
        r1.timeSec = r2res.timeSec;
        r1.splits = r2res.splits;
        r1.dnf = r2res.dnf;
      } else if (dnqSet[r1.athleteId]) {
        r1.status = 'DNQ';
        r1.timeSec = null;
      } else {
        r1.timeSec = null;
      }
    }
  }

  // 4. Official FIS Scoring + Economy Settlement
  const official = scoreOfficialRaceResults({
    entries: finalRawEntries,
    discipline: d,
    tier: tierId,
    prizeMultiplier: effectivePrizeMult,
  });

  const financesByAthlete = {};
  const standings = official.standings;
  for (let i = 0; i < standings.length; i++) {
    const row = standings[i];
    const comp = compById[row.athleteId];
    const ledger = settleRaceFinances({
      athlete: comp?.athlete,
      tier: tierId,
      rank: row.rank,
      tieCount: row.tieCount || 1,
      prizeMultiplier: effectivePrizeMult,
      waxCostEur: comp?.waxSpentEur ?? 0,
      skiTechTier: comp?.skiTechTier ?? 'self_tuned',
      trainingRunsCount: comp?.dhTrainingCompleted ?? 0,
      didStart: row.status !== 'DNS',
      applyToAthlete: mutateAthletes,
    });
    financesByAthlete[row.athleteId] = ledger;
    row.financeLedger = ledger;
  }

  return {
    solver: 'macro',
    cancelled: false,
    discipline: d,
    tier: tierId,
    venueId: venueJson?.id,
    courseId,
    isTwoRun,
    juryRun1,
    juryRun2,
    reserveStartRun1S: juryRun1.reserveStartS,
    reserveStartRun2S,
    dhTrainingSessions,
    officialResults: official,
    financesByAthlete,
    playerFinanceLedger: playerAthleteId ? (financesByAthlete[playerAthleteId] || null) : null,
  };
}
