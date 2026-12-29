/**
 * Official Macro-First Alpine Race Solver (v2.1).
 * Single source of truth for both background races (solveMacroRace) and
 * interactive Race Weekends (evaluateMacroBibRun + synthesizeMacroReplay).
 * Pure headless ES Module (zero DOM dependencies).
 */

import { createRng } from '../physics/prng.js';
import { getNatureModifiers } from '../models/athlete.js';
import { evaluatePostRunInjury } from '../models/injury.js';
import { SETTER_PROFILES } from '../physics/courseGenerator.js';
import {
  GEAR_TIER_SPECS,
  FLUORO_FREE_WAX_CATALOG,
  computeWaxMatch,
  createStarterQuiver,
  applyRunWear,
  tuneSki,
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
import { synthesizeMacroReplay } from './replaySynthesizer.js';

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
    peakSpeedMult: 1.24,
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
    peakSpeedMult: 1.21,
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
    peakSpeedMult: 1.18,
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
    peakSpeedMult: 1.15,
  }),
});

const CLASSIC_VENUE_IDS = new Set([
  'kitzbuehel', 'wengen', 'schladming', 'adelboden', 'val_gardena',
  'bormio', 'cortina', 'soelden', 'st_anton', 'garmisch',
  'kranjska_gora', 'flachau', 'madonna_di_campiglio', 'alta_badia', 'val_disere',
]);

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

const SETTER_KEYS = Object.keys(SETTER_PROFILES);
const WAX_BY_ID = new Map(FLUORO_FREE_WAX_CATALOG.map((w) => [w.id, w]));
const courseGeometryCache = new Map();

function r2(x) {
  return Math.round(x * 100) / 100;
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
  const rawCut = Number.isFinite(reserveStartS) && reserveStartS > 10 ? Math.round(reserveStartS) : 0;
  const key = `${venueJson?.id || 'v'}:${courseId}:${rawCut}`;
  const cached = courseGeometryCache.get(key);
  if (cached) return cached;

  const course = venueJson?.courses?.find((c) => c.id === courseId);
  if (!course) throw new Error(`Course ${courseId} not found in venue ${venueJson?.id}`);

  const wps = course.waypoints || [];
  const totalS = wps.length > 0 ? wps[wps.length - 1].s : 1500;
  const clampedCut = Math.min(rawCut, Math.floor(totalS * 0.45));
  const effectiveCut = clampedCut > 10 ? clampedCut : 0;

  let startElev = wps[0]?.elevationM ?? 1600;
  if (effectiveCut > 0 && wps.length >= 2) {
    let idx = 0;
    while (idx < wps.length - 2 && wps[idx + 1].s < effectiveCut) idx++;
    const w0 = wps[idx];
    const w1 = wps[idx + 1];
    const t = clamp((effectiveCut - w0.s) / Math.max(1e-6, w1.s - w0.s), 0, 1);
    startElev = r2(w0.elevationM + (w1.elevationM - w0.elevationM) * t);
  } else {
    startElev = r2(startElev);
  }
  const finishElev = r2(wps[wps.length - 1]?.elevationM ?? (startElev - 400));
  const lengthM = Math.max(250, r2(totalS - effectiveCut));
  const dropM = Math.max(40, r2(startElev - finishElev));
  const avgGrade = clamp(dropM / lengthM, 0.12, 0.55);

  const interpWpElev = (sTarget, fallback) => {
    if (!wps.length) return fallback;
    if (sTarget <= wps[0].s) return wps[0].elevationM ?? fallback;
    if (sTarget >= wps[wps.length - 1].s) return wps[wps.length - 1].elevationM ?? fallback;
    let i0 = 0;
    while (i0 < wps.length - 2 && wps[i0 + 1].s < sTarget) i0++;
    const a = wps[i0];
    const b = wps[i0 + 1];
    const u = clamp((sTarget - a.s) / Math.max(1e-6, b.s - a.s), 0, 1);
    return a.elevationM + (b.elevationM - a.elevationM) * u;
  };
  const courseFeatures = Array.isArray(course.features) ? course.features : [];
  const filteredSecs = (course.sectors || []).filter((sec) => sec.endS > effectiveCut + 5);
  let prevRawEnd = effectiveCut;
  const rawSecProfiles = filteredSecs.map((sec, idx) => {
    const rawStart = Number.isFinite(sec.startS) ? Math.max(effectiveCut, sec.startS) : prevRawEnd;
    const rawEnd = Math.min(totalS, sec.endS);
    prevRawEnd = Math.max(prevRawEnd, rawEnd);
    const lenM = Math.max(25, r2(rawEnd - rawStart));
    const e0 = interpWpElev(rawStart, startElev);
    const e1 = interpWpElev(rawEnd, finishElev);
    const grade = clamp((e0 - e1) / lenM, 0.05, 0.65);
    const relGrade = clamp(grade / Math.max(0.12, avgGrade), 0.45, 1.85);
    const hasJump = courseFeatures.some(
      (f) =>
        Number.isFinite(f?.centerS) &&
        (f.type === 'jump' || (f.type === 'roller' && (f.heightM ?? 0) >= 0.85)) &&
        f.centerS >= rawStart - 30 &&
        f.centerS <= rawEnd + 30
    );
    const speedRel = Math.pow(clamp(relGrade, 0.55, 1.60), 0.24) * (idx === 0 ? 0.90 : 1.0);
    const timeWeight = lenM / Math.max(0.45, speedRel);
    return {
      sectorId: sec.id || sec.sectorId || `s_${idx + 1}`,
      sectorName: sec.name || sec.sectorName || `Sector ${idx + 1}`,
      startS: r2(Math.max(0, rawStart - effectiveCut)),
      s: r2(Math.max(5, rawEnd - effectiveCut)),
      lenM,
      grade: r2(grade),
      relGrade: r2(relGrade),
      hasJump,
      timeWeight,
    };
  });
  const lastSecS = rawSecProfiles.length ? rawSecProfiles[rawSecProfiles.length - 1].s : 0;
  const tailLenM = Math.max(0, lengthM - lastSecS);
  const totalWeight = rawSecProfiles.reduce((acc, x) => acc + x.timeWeight, 0) + (tailLenM > 25 ? tailLenM : 0);
  let cumW = 0;
  const sectors = rawSecProfiles.map((p) => {
    cumW += p.timeWeight;
    const baseDurFrac = totalWeight > 0 ? p.timeWeight / totalWeight : (p.lenM / lengthM);
    return {
      sectorId: p.sectorId,
      sectorName: p.sectorName,
      startS: p.startS,
      s: p.s,
      lenM: p.lenM,
      grade: p.grade,
      relGrade: p.relGrade,
      hasJump: p.hasJump,
      baseDurFrac,
      frac: clamp(totalWeight > 0 ? cumW / totalWeight : p.s / lengthM, 0.04, 1.0),
    };
  });

  const geom = {
    course,
    venueId: venueJson?.id || null,
    totalLengthM: totalS,
    lengthM,
    dropM,
    avgGrade,
    defaultSurface: course.defaultSurface || 'hard_packed',
    sectors,
    terrainStub: {
      venue: {
        id: venueJson.id,
        name: venueJson.name,
        country: venueJson.country,
        climate: venueJson.climate,
        baseAltitudeM: venueJson.baseAltitudeM ?? finishElev,
      },
      course: {
        id: course.id,
        name: course.name,
        disciplines: course.disciplines,
        gender: course.gender,
        homologationTier: course.homologationTier,
        lengthM,
        startAltitudeM: startElev,
        finishAltitudeM: finishElev,
        verticalDropM: dropM,
        defaultSurface: course.defaultSurface || 'hard_packed',
        sectors: course.sectors || [],
        features: course.features || [],
      },
      totalLengthM: lengthM,
      stations: [
        { s: 0, z: startElev, elevationM: startElev },
        { s: lengthM, z: finishElev, elevationM: finishElev },
      ],
    },
  };
  courseGeometryCache.set(key, geom);
  return geom;
}

function getGeometryFromTerrain(terrain, coursePlan) {
  const stations = terrain?.stations || [];
  const rawLen = terrain?.course?.lengthM ?? terrain?.totalLengthM ?? (stations.length ? stations[stations.length - 1].s : 1500);
  const lengthM = Math.max(250, r2(rawLen));
  const startElev = r2(stations.length ? (stations[0].elevationM ?? stations[0].z ?? 1600) : 1600);
  const finishElev = r2(
    stations.length
      ? (stations[stations.length - 1].elevationM ?? stations[stations.length - 1].z ?? (startElev - 400))
      : (startElev - 400)
  );
  const dropM = Math.max(40, r2(startElev - finishElev));
  const avgGrade = clamp(dropM / lengthM, 0.12, 0.55);
  const wps = Array.isArray(terrain?.course?.waypoints) ? terrain.course.waypoints : [];
  const sampleElevAt = (sTarget, fallback) => {
    if (wps.length >= 2) {
      if (sTarget <= wps[0].s) return wps[0].elevationM ?? fallback;
      if (sTarget >= wps[wps.length - 1].s) return wps[wps.length - 1].elevationM ?? fallback;
      let i0 = 0;
      while (i0 < wps.length - 2 && wps[i0 + 1].s < sTarget) i0++;
      const a = wps[i0];
      const b = wps[i0 + 1];
      const u = clamp((sTarget - a.s) / Math.max(1e-6, b.s - a.s), 0, 1);
      return a.elevationM + (b.elevationM - a.elevationM) * u;
    }
    if (terrain && typeof terrain.sample === 'function') {
      const pt = terrain.sample(clamp(sTarget, 0, lengthM), 0);
      if (pt && Number.isFinite(pt.z)) return pt.z;
    }
    if (stations.length >= 2) {
      const stepM = terrain.stepM || (lengthM / Math.max(1, stations.length - 1));
      const f = clamp(sTarget / Math.max(0.5, stepM), 0, stations.length - 1);
      const lo = Math.floor(f);
      const hi = Math.min(stations.length - 1, lo + 1);
      const u = f - lo;
      const z0 = stations[lo].elevationM ?? stations[lo].z ?? fallback;
      const z1 = stations[hi].elevationM ?? stations[hi].z ?? fallback;
      return z0 + (z1 - z0) * u;
    }
    return fallback;
  };
  const terrainFeatures = Array.isArray(terrain?.course?.features) ? terrain.course.features : [];
  const rawSectors = (coursePlan?.sectors || terrain?.course?.sectors || []).filter(
    (sec) => (sec.endS ?? sec.s ?? 0) > 5
  );
  let prevEndS = 0;
  const rawSecProfiles = rawSectors.map((sec, i) => {
    const startS = Number.isFinite(sec.startS) ? clamp(sec.startS, 0, lengthM - 10) : prevEndS;
    const endS = Math.min(lengthM, sec.endS ?? sec.s ?? ((i + 1) * lengthM / Math.max(1, rawSectors.length)));
    prevEndS = Math.max(prevEndS, endS);
    const lenM = Math.max(25, r2(endS - startS));
    const e0 = sampleElevAt(startS, startElev);
    const e1 = sampleElevAt(endS, finishElev);
    const grade = clamp((e0 - e1) / lenM, 0.05, 0.65);
    const relGrade = clamp(grade / Math.max(0.12, avgGrade), 0.45, 1.85);
    const hasJump = terrainFeatures.some(
      (f) =>
        Number.isFinite(f?.centerS) &&
        (f.type === 'jump' || (f.type === 'roller' && (f.heightM ?? 0) >= 0.85)) &&
        f.centerS >= startS - 30 &&
        f.centerS <= endS + 30
    );
    const speedRel = Math.pow(clamp(relGrade, 0.55, 1.60), 0.24) * (i === 0 ? 0.90 : 1.0);
    const timeWeight = lenM / Math.max(0.45, speedRel);
    return {
      sectorId: sec.id || sec.sectorId || `sec_${i + 1}`,
      sectorName: sec.name || sec.sectorName || `Sector ${i + 1}`,
      startS: r2(startS),
      s: r2(endS),
      lenM,
      grade: r2(grade),
      relGrade: r2(relGrade),
      hasJump,
      timeWeight,
    };
  });
  const lastSecS = rawSecProfiles.length ? rawSecProfiles[rawSecProfiles.length - 1].s : 0;
  const tailLenM = Math.max(0, lengthM - lastSecS);
  const totalWeight = rawSecProfiles.reduce((acc, x) => acc + x.timeWeight, 0) + (tailLenM > 25 ? tailLenM : 0);
  let cumW = 0;
  const sectors = rawSecProfiles.map((p) => {
    cumW += p.timeWeight;
    const baseDurFrac = totalWeight > 0 ? p.timeWeight / totalWeight : (p.lenM / lengthM);
    return {
      sectorId: p.sectorId,
      sectorName: p.sectorName,
      startS: p.startS,
      s: p.s,
      lenM: p.lenM,
      grade: p.grade,
      relGrade: p.relGrade,
      hasJump: p.hasJump,
      baseDurFrac,
      frac: clamp(totalWeight > 0 ? cumW / totalWeight : p.s / lengthM, 0.04, 1.0),
    };
  });

  return {
    course: terrain?.course || {},
    venueId: terrain?.venue?.id || null,
    totalLengthM: lengthM,
    lengthM,
    dropM,
    avgGrade,
    defaultSurface: terrain?.course?.defaultSurface || 'hard_packed',
    sectors,
    terrainStub: terrain,
  };
}

export function computeDisciplineSkill01(athlete, discipline) {
  const inn = athlete?.intrinsic;
  const ext = athlete?.extrinsic;
  const isWomen = athlete?.gender === 'W';
  const refMassKg = isWomen ? 65 : 80;
  const massKg = ext && typeof ext.massKg === 'number' ? ext.massKg : refMassKg;
  const massBonus = clamp((massKg - refMassKg) * 0.0018, -0.032, 0.038);

  const glidingAero = (ext?.glidingAero ?? 65) * 0.01;
  const jumpTech = (ext?.jumpTerrainTech ?? 65) * 0.01;
  const carving = (ext?.carvingEdgeFeel ?? 65) * 0.01;
  const legStr = (ext?.legStrength ?? 65) * 0.01;
  const lineIQ = (ext?.courseLineIQ ?? 65) * 0.01;
  const core = (ext?.coreStability ?? 65) * 0.01;
  const quickFeet = (ext?.quickFeetRhythm ?? 65) * 0.01;
  const stamina = (ext?.stamina ?? 65) * 0.01;
  const composure = (ext?.raceComposure ?? 65) * 0.01;
  const consistency = (ext?.consistency ?? 65) * 0.01;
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
    // Trimmed SG mass edge (0.32x) so elite SG craft beats pure heavyweight gliders
    base =
      carving * 0.21 + glidingAero * 0.17 + lineIQ * 0.16 + jumpTech * 0.12 +
      legStr * 0.12 + speedNerve * 0.09 + core * 0.07 + composure * 0.06 + massBonus * 0.32;
  } else if (discipline === 'GS') {
    // Aligned with athlete.js GS OVR (removed stray fiberFast bias)
    base =
      carving * 0.30 + legStr * 0.19 + lineIQ * 0.15 + core * 0.13 +
      stamina * 0.07 + composure * 0.06 + consistency * 0.06 + quickFeet * 0.04;
  } else {
    base =
      quickFeet * 0.25 + reflex * 0.18 + carving * 0.16 + fiberFast * 0.12 +
      core * 0.10 + lineIQ * 0.09 + startPop * 0.05 + composure * 0.05;
  }

  // Blend real v2.0 disciplineCraft (38% weight) so real specialists separate cleanly
  const craftRaw = ext?.disciplineCraft?.[discipline.toLowerCase()];
  if (typeof craftRaw === 'number') {
    base = base * 0.62 + (craftRaw * 0.01) * 0.38;
  }
  return clamp(base, 0.15, 1.05);
}

/**
 * Evaluates "Your Character, Their Decision":
 * Strong Alpine Natures, high riskAppetite, or crashYips may push back on pre-run tactics.
 */
function resolveMacroAutonomy(athlete, preRunTactics, discipline, nD, rand) {
  const inn = athlete?.intrinsic;
  const cond = athlete?.condition;
  const plannedRisk = clamp(Number(preRunTactics?.riskLevel ?? 0.50), 0.15, 0.95);
  const lineChoice = preRunTactics?.lineChoice || 'balanced';
  let effectiveRisk = plannedRisk;
  const notes = [];
  let overrideTriggered = false;

  const isSpeed = discipline === 'DH' || discipline === 'SG';
  const riskApp = (inn?.riskAppetite ?? 55) * 0.01;
  const yips = clamp(cond?.crashYips ?? 0, 0, 100);

  // Aggressive natures resist overly conservative orders
  if (plannedRisk < 0.48 && (nD.attack >= 0.09 || riskApp >= 0.78)) {
    const push = clamp(0.07 + nD.attack * 0.45 + rand() * 0.05, 0.06, 0.16);
    effectiveRisk = clamp(plannedRisk + push, 0.18, 0.92);
    overrideTriggered = true;
    notes.push(`Aggressive instinct (${inn?.nature || 'fierce'}) pushed attack +${Math.round(push * 100)}% past conservative plan.`);
  } else if (plannedRisk > 0.72 && nD.composure >= 0.09) {
    const dial = clamp(0.06 + nD.composure * 0.40 + rand() * 0.04, 0.05, 0.14);
    effectiveRisk = clamp(plannedRisk - dial, 0.20, 0.90);
    overrideTriggered = true;
    notes.push(`Composed instinct (${inn?.nature || 'calculated'}) dialed back reckless risk -${Math.round(dial * 100)}%.`);
  } else if (isSpeed && yips >= 30 && plannedRisk > 0.55) {
    const pull = clamp((yips / 100) * 0.14, 0.04, 0.14);
    effectiveRisk = clamp(plannedRisk - pull, 0.22, 0.85);
    overrideTriggered = true;
    notes.push(`Post-crash hesitation eased speed commitment -${Math.round(pull * 100)}%.`);
  }

  return {
    overrideTriggered,
    plannedRisk: r2(plannedRisk),
    effectiveRisk: r2(effectiveRisk),
    lineChoice,
    notes,
  };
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

/**
 * Deterministic Mid-Run Weather Wave shared identically by solveMacroRace()
 * and bib-by-bib evaluateMacroBibRun(). Models correlated multi-bib wind gusts,
 * fog/sun visibility windows, and bib 1 -> 60 snow temperature/surface drift.
 */
function buildMidRunWeatherWave(weatherBundle, discipline) {
  const actual = weatherBundle?.actual || {};
  const wType = String(weatherBundle?.weatherType || 'high_clouds');
  const windMs = Number.isFinite(actual.windSpeedMs) ? actual.windSpeedMs : 3.0;
  const windHeadingDeg = Number.isFinite(actual.windHeadingDeg) ? actual.windHeadingDeg : 180;
  const baseVis = Number.isFinite(actual.visibility) ? actual.visibility : 0.90;
  const airTempC = Number.isFinite(actual.airTempC) ? actual.airTempC : -5.0;
  const snowTempC = Number.isFinite(actual.snowTempC) ? actual.snowTempC : -6.0;

  const waveSeed = `wave:${weatherBundle?.runNumber ?? 1}:${wType}:${airTempC}:${snowTempC}:${windMs}:${windHeadingDeg}:${baseVis}`;
  const wrand = makeRand(waveSeed);

  const windPhase1 = wrand() * Math.PI * 2;
  const windPhase2 = wrand() * Math.PI * 2;
  const visPhase = wrand() * Math.PI * 2;
  const visFreq = 1.6 + wrand() * 2.2; // 1-2 weather windows across 60 bibs
  const baseHeadTailSign = Math.cos((windHeadingDeg * Math.PI) / 180); // +1 headwind, -1 tailwind

  // Volatility scales with actual alpine weather archetype
  const visSwingAmp =
    wType === 'heavy_snow_wind' ? 0.24 :
    wType === 'light_snowfall' ? 0.20 :
    wType === 'flat_light_overcast' ? 0.18 :
    wType === 'high_clouds' ? 0.12 :
    wType === 'warm_foehn_spring' ? 0.10 : 0.04;

  // Warm days soften & turn stickier across 60 bibs; bitter cold/night stays firm or polishes slightly
  const snowTempDriftMaxC =
    wType === 'warm_foehn_spring' || airTempC >= 1.0 ? 1.8 :
    airTempC >= -1.5 || snowTempC >= -2.5 ? 1.0 :
    airTempC <= -7.0 ? -0.45 : 0.20;

  const windPaceScale =
    discipline === 'DH' ? 0.00038 :
    discipline === 'SG' ? 0.00028 :
    discipline === 'GS' ? 0.00012 : 0.00004;

  return {
    wType,
    windMs,
    baseVis,
    snowTempC,
    windPhase1,
    windPhase2,
    visPhase,
    visFreq,
    baseHeadTailSign,
    visSwingAmp,
    snowTempDriftMaxC,
    windPaceScale,
  };
}

function evalMidRunWeatherWave(wave, bibFrac, rand) {
  // 1. Correlated wind wave (multi-bib gusts) + small per-bib turbulence
  const wWave = 0.65 * Math.sin(bibFrac * 4.4 + wave.windPhase1) + 0.35 * Math.cos(bibFrac * 9.2 + wave.windPhase2);
  const gustMs = clamp(wave.windMs * (1.0 + wWave * 0.42 + (rand() - 0.5) * 0.22), 0, 22);
  // Effective headwind (+) slows skier; tailwind (-) gives slight push
  const directionalFlow = clamp(wave.baseHeadTailSign * 0.55 + wWave * 0.55, -1.0, 1.0);
  const windPacePct = clamp(directionalFlow * gustMs * wave.windPaceScale, -0.0042, 0.0045);
  const windDnfMult = gustMs > 7.5 ? clamp(1.0 + (gustMs - 7.5) * 0.025, 1.0, 1.24) : 1.0;

  // 2. Correlated visibility / fog-vs-sun window across bib groups
  const vWave = Math.sin(bibFrac * Math.PI * wave.visFreq + wave.visPhase);
  const effectiveVis = clamp(wave.baseVis + vWave * wave.visSwingAmp, 0.22, 1.0);
  const visDnfMult = 1.0 + Math.max(0, 0.85 - effectiveVis) * 0.55;
  // Flat light makes skiers check speed; sudden sun break restores crisp line confidence
  const visPacePct = clamp((0.82 - effectiveVis) * 0.0055, -0.0014, 0.0034);

  // 3. Progressive mid-run snow temp & drag drift (Bib 1 -> 60)
  const driftProg = clamp(bibFrac / 1.1, 0, 1.15);
  const snowTempDriftC = wave.snowTempDriftMaxC * driftProg;
  const effectiveSnowTempC = clamp(wave.snowTempC + snowTempDriftC, -24, -0.1);
  // Warming above -2.5C adds sticky drag + slight wax mismatch; freezing polish gives subtle speed
  const warmDragPct = snowTempDriftC > 0
    ? clamp(snowTempDriftC * 0.0021 * (effectiveSnowTempC > -2.5 ? 1.25 : 0.85), 0, 0.0042)
    : clamp(snowTempDriftC * 0.0018, -0.0012, 0);
  const waxDriftPenalty = snowTempDriftC > 0.35 ? clamp((snowTempDriftC - 0.35) * 0.028, 0, 0.045) : 0;

  return {
    gustMs: r2(gustMs),
    effectiveVis: r2(effectiveVis),
    snowTempDriftC: r2(snowTempDriftC),
    windPacePct,
    visPacePct,
    warmDragPct,
    waxDriftPenalty,
    visDnfMult,
    windDnfMult,
    windowDeltaPct: r2((windPacePct + visPacePct + warmDragPct) * 100), // in %
  };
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
  const isClassicVenue = Boolean(geom.venueId && CLASSIC_VENUE_IDS.has(String(geom.venueId).toLowerCase()));

  return {
    cal,
    geom,
    discipline,
    surface,
    isIce,
    isSoft,
    isClassicVenue,
    baseTimeSec,
    rutMult: actual.rutMultiplier ?? 1.0,
    visPenalty: 1.0 + Math.max(0, 0.85 - (actual.visibility ?? 0.9)) * 0.55,
    waxPenaltyWeight: discipline === 'DH' ? 0.030 : discipline === 'SG' ? 0.024 : 0.016,
    edgePenaltyWeight: isIce ? 0.032 : 0.018,
    waxTable: buildRunWaxTable(weatherBundle, surface),
    weatherBundle,
    weatherWave: buildMidRunWeatherWave(weatherBundle, discipline),
    includeSplits,
  };
}

const FORWARD_CARRY_RHO = 0.24;

function getForwardSectorModel(ctx) {
  if (ctx._forwardModel) return ctx._forwardModel;

  const secs = ctx.geom?.sectors || [];
  const totalLen = Math.max(100, ctx.geom?.lengthM || 1200);
  const rawSegments = [];
  let hasRealSectors = false;
  let reachesFinish = true;

  if (secs.length > 0) {
    hasRealSectors = true;
    reachesFinish = Math.abs(secs[secs.length - 1].s - totalLen) < 25;
    for (let idx = 0; idx < secs.length; idx++) {
      const sec = secs[idx];
      const prevS = idx === 0 ? 0 : secs[idx - 1].s;
      const prevFrac = idx === 0 ? 0 : secs[idx - 1].frac;
      rawSegments.push({
        sectorId: sec.sectorId,
        sectorName: sec.sectorName,
        startS: sec.startS ?? prevS,
        s: sec.s,
        lenM: sec.lenM ?? Math.max(25, sec.s - prevS),
        relGrade: sec.relGrade ?? 1.0,
        hasJump: Boolean(sec.hasJump),
        baseDurFrac: Math.max(0.04, sec.baseDurFrac ?? Math.max(0.05, sec.frac - prevFrac)),
        isSyntheticTail: false,
      });
    }
    if (!reachesFinish) {
      const usedFrac = rawSegments.reduce((acc, g) => acc + g.baseDurFrac, 0);
      const lastS = secs[secs.length - 1].s;
      rawSegments.push({
        sectorId: '_tail',
        sectorName: 'Finish',
        startS: lastS,
        s: totalLen,
        lenM: Math.max(25, totalLen - lastS),
        relGrade: 1.0,
        hasJump: false,
        baseDurFrac: Math.max(0.05, 1.0 - usedFrac),
        isSyntheticTail: true,
      });
    }
  } else {
    const n = 4;
    const stepM = totalLen / n;
    for (let i = 0; i < n; i++) {
      rawSegments.push({
        sectorId: `_seg_${i + 1}`,
        sectorName: `Sector ${i + 1}`,
        startS: r2(i * stepM),
        s: r2((i + 1) * stepM),
        lenM: r2(stepM),
        relGrade: 1.0,
        hasJump: false,
        baseDurFrac: 1 / n,
        isSyntheticTail: true,
      });
    }
  }

  const segCount = rawSegments.length;
  const fracSum = rawSegments.reduce((acc, g) => acc + g.baseDurFrac, 0) || 1;
  let dnfWSum = 0;
  let misWSum = 0;
  const segments = rawSegments.map((seg, i) => {
    const f = seg.baseDurFrac / fracSum;
    const posFrac = (i + 1) / segCount;
    const steepness = clamp((seg.relGrade - 1.0) * 2.4, -1, 1);
    const dnfW = f * clamp(seg.relGrade, 0.55, 1.65) * (seg.hasJump ? 1.18 : 1.0) * (0.82 + posFrac * 0.36);
    const misW = Math.max(0.45, seg.relGrade) * (i === 0 ? 0.55 : (0.85 + posFrac * 0.65));
    dnfWSum += dnfW;
    misWSum += misW;
    return { ...seg, baseDurFrac: f, posFrac, steepness, dnfW, misW };
  });

  // Normalize hazard weights & compute exact AR(1) run-variance norm
  let sumSqImpulse = 0;
  for (let j = 0; j < segCount; j++) {
    segments[j].dnfW /= dnfWSum || 1;
    segments[j].misW /= misWSum || 1;
    let cJ = 0;
    let rhoPow = 1.0;
    for (let i = j; i < segCount; i++) {
      cJ += segments[i].baseDurFrac * rhoPow;
      rhoPow *= FORWARD_CARRY_RHO;
    }
    sumSqImpulse += cJ * cJ;
  }

  const model = {
    segments,
    segCount,
    hasRealSectors,
    reachesFinish,
    effNoiseNorm: Math.max(0.15, Math.sqrt(sumSqImpulse)),
  };
  ctx._forwardModel = model;
  return model;
}

function simSingleFast(comp, ctx, runStartOrder, tacticsRisk, familiarityBonus, rand, opts = null) {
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

  // Explicit wax override (for interactive Race Weekend / player picks) or fast cached waxTable
  let waxId;
  let waxCostEur;
  let waxMatch;
  let waxReport = null;
  if (opts?.waxId) {
    const actual = ctx.weatherBundle?.actual || {};
    const wm = computeWaxMatch(
      opts.waxId,
      {
        snowTempC: Number.isFinite(actual.snowTempC) ? actual.snowTempC : -4,
        snowMoisture: ctx.weatherBundle?.snowMoisture ?? 'dry',
        surface: ctx.surface,
      },
      { skiTechTier: comp.skiTechTier }
    );
    waxId = wm.waxId;
    waxCostEur = wm.costEur ?? (WAX_BY_ID.get(opts.waxId)?.costPerRaceEur ?? 12);
    waxMatch = clamp(wm.waxMatch ?? 0.82, 0.45, 1.0);
    waxReport = wm;
  } else {
    const waxInfo = ctx.waxTable[comp.skiTechTier] || ctx.waxTable.club_tech;
    waxId = waxInfo.waxId;
    waxCostEur = waxInfo.costEur;
    waxMatch = clamp(waxInfo.baseMatch - rand() * waxInfo.jitterScale, 0.45, 1.0);
  }
  const bibFrac = clamp((runStartOrder - 1) / 55, 0, 1.25);
  const weatherWindow = evalMidRunWeatherWave(ctx.weatherWave, bibFrac, rand);
  const effWaxMatch = clamp(waxMatch - weatherWindow.waxDriftPenalty, 0.40, 1.0);
  const waxPenaltyPct = (1.0 - effWaxMatch) * ctx.waxPenaltyWeight;
  const rut01 = (ext?.rutRoughHandling ?? 65) * 0.01;
  const rutPenaltyPct = bibFrac * cal.maxRutPenaltyPct * ctx.rutMult * (1.18 - rut01 * 0.58);

  const nD = comp.natureDeltas || { attack: 0, composure: 0, nerve: 0, drive: 0 };
  const isSpeedEvent = ctx.discipline === 'DH' || ctx.discipline === 'SG';
  const fatiguePct = clamp(cond?.acuteFatigue ?? cond?.fatigue ?? 8, 0, 100) * 0.00036 * (1 - nD.drive * 0.60);
  const chronicOverload = Math.max(0, clamp(cond?.chronicLoad ?? 25, 0, 100) - 60);
  const chronicPacePct = chronicOverload * 0.00018 * (1 - nD.drive * 0.50);
  const chronicDnfMult = 1.0 + chronicOverload * 0.0045;

  const wear = athlete?.health?.wear;
  const kneeWearDef = wear && typeof wear.knees === 'number' && wear.knees < 75 ? (75 - Math.max(0, wear.knees)) / 75 : 0;
  const backWearDef = wear && typeof wear.back === 'number' && wear.back < 75 ? (75 - Math.max(0, wear.back)) / 75 : 0;
  const upperWearDef = wear && typeof wear.upperBody === 'number' && wear.upperBody < 75 ? (75 - Math.max(0, wear.upperBody)) / 75 : 0;
  const headWearDef = wear && typeof wear.head === 'number' && wear.head < 75 ? (75 - Math.max(0, wear.head)) / 75 : 0;
  const wearPacePct = kneeWearDef * 0.0110 + backWearDef * 0.0075 + upperWearDef * 0.0035 + headWearDef * 0.0040;
  const wearDnfMult = 1.0 + kneeWearDef * 0.22 + backWearDef * 0.14 + headWearDef * 0.25 + upperWearDef * 0.06;

  const equipPrep = clamp(cond?.equipmentPrep ?? 0, 0, 2);
  const equipPrepPct = -(equipPrep * 0.0018);
  const equipPrepDnfMult = 1.0 - equipPrep * 0.04;

  // Symmetrical Feature 2: Supercompensation Taper & Winter Flu
  const supercompPct = -(clamp(cond?.supercompBonus ?? 0, 0, 1) * 0.0038);
  const illObj = athlete?.health?.illness;
  const fluSev = (illObj?.active && (illObj.daysRemaining || 0) > 0) ? clamp(illObj.severity ?? 0.65, 0.3, 1.0) : 0;
  const fluPacePct = fluSev * 0.0085;
  const fluDnfMult = 1.0 + fluSev * 0.14;

  // Symmetrical Feature 4: Career Venue Familiarity (0..10 starts -> log mastery)
  const venueKey = ctx.geom?.venueId ? String(ctx.geom.venueId).toLowerCase() : null;
  const careerVenueExp = venueKey ? clamp(athlete?.venueFamiliarity?.[venueKey] ?? 0, 0, 10) : 0;
  const venueMastery01 = careerVenueExp > 0 ? Math.log1p(careerVenueExp) / Math.log1p(10) : 0;
  const careerVenuePct = -(venueMastery01 * (isSpeedEvent ? 0.0032 : 0.0020));
  const careerVenueDnfMult = 1.0 - venueMastery01 * (isSpeedEvent ? 0.09 : 0.05);

  // Symmetrical Feature 5: Racing Hurt / Painkiller Gamble
  const isPainkillerHurt = Boolean(cond?.painkillerActive && athlete?.health?.injury?.active);
  const painkillerPacePct = isPainkillerHurt ? 0.0048 : 0;
  const painkillerDnfMult = isPainkillerHurt ? 1.14 : 1.0;

  // Symmetrical Feature 6: Hot/Cold Momentum Streaks (-5..+5)
  const streakVal = clamp(cond?.momentumStreak ?? 0, -5, 5);
  const streakPacePct = -(streakVal * 0.00075);
  const streakDnfMult = clamp(1.0 - streakVal * 0.022, 0.88, 1.14);
  const sharpnessPct = (64 - clamp(cond?.sharpness ?? 64, 0, 100)) * 0.00010;
  const neutralForm = (athlete?.schemaVersion ?? 1) >= 2 ? 50 : 65;
  const formDeltaPct = (neutralForm - clamp(cond?.form ?? neutralForm, 0, 100)) * 0.00016;
  const moralePct = clamp((60 - clamp(cond?.morale ?? 60, 0, 100)) * 0.000045, -0.0020, 0.0020);
  const yipsPct = clamp(cond?.crashYips ?? 0, 0, 100) * 0.00018 * (isSpeedEvent ? 1.25 : 0.75) * clamp(1 - nD.nerve * 1.4, 0.55, 1.35);
  const naturePacePct = -(isSpeedEvent ? nD.nerve * 0.009 : nD.composure * 0.005);

  // Bounded hidden bigStageNerve (±0.24% max) on Classics, Run 2 Top-5 leads, WSC, or OWG
  const isBigStage = Boolean(
    ctx.isClassicVenue ||
    opts?.isBigStage ||
    (opts?.runNumber === 2 && Number(opts?.run1Rank ?? 99) <= 5) ||
    opts?.tier === 'WSC' ||
    opts?.tier === 'OWG'
  );
  const bigStageNerve = inn?.careerDna?.bigStageNerve;
  const bigStagePct = (isBigStage && typeof bigStageNerve === 'number')
    ? clamp(((58 - bigStageNerve) / 50) * 0.0024, -0.0024, 0.0024)
    : 0;

  const familiaritySpeedupPct = ctx.discipline === 'DH' ? -(familiarityBonus * 0.13) : 0;

  // Risk & "Your Character, Their Decision" autonomous override
  const speedNerve01 = (inn?.speedNerve ?? inn?.fearThreshold ?? 65) * 0.01;
  const yips01 = clamp((cond?.crashYips ?? 0) / 100, 0, 1);
  let risk;
  let autonomyReport = null;
  if (opts?.preRunTactics) {
    autonomyReport = resolveMacroAutonomy(athlete, opts.preRunTactics, ctx.discipline, nD, rand);
    risk = autonomyReport.effectiveRisk;
  } else if (tacticsRisk !== null) {
    risk = tacticsRisk;
  } else {
    risk = clamp(
      0.46 +
        (((inn?.riskAppetite ?? 55) * 0.01) - 0.5) * 0.30 +
        nD.attack * 0.22 -
        nD.composure * 0.14 +
        (isSpeedEvent ? (speedNerve01 - 0.65) * 0.12 - yips01 * 0.12 : 0) +
        (rand() - 0.5) * 0.12,
      0.22,
      0.90
    );
  }

  // Skill-gated risk/reward & survival envelope
  const recovery01 = (ext?.recoverySave ?? 65) * 0.01;
  const reflex01 = (inn?.reflexProprioception ?? 65) * 0.01;
  const consistency01 = (ext?.consistency ?? 68) * 0.01;
  const saveControl01 = clamp(
    recovery01 * 0.45 + reflex01 * 0.35 + (isSpeedEvent ? speedNerve01 : consistency01) * 0.20,
    0.15,
    1.0
  );
  const riskDelta = risk - 0.50;
  const riskExcess = Math.max(0, riskDelta);
  const riskAboveFloor = Math.max(0, risk - 0.25);
  const riskSpeedupPct = riskDelta >= 0 ? -(riskDelta * 0.0056) : -(riskDelta * 0.0046);
  const riskNoiseMult = 1.0 + riskExcess * 0.65 - Math.max(0, -riskDelta) * 0.22;

  const riskControlRelief = clamp(1.22 - saveControl01 * 0.48, 0.72, 1.15);
  const dnfRiskMult = 0.74 + risk * 0.52 + riskExcess * riskExcess * 3.8 * riskControlRelief;

  let dnfProb = cal.baseDnfRate *
    dnfRiskMult *
    (1.32 - (recovery01 * 0.42 + reflex01 * 0.25 + consistency01 * 0.18)) *
    clamp(1.0 - nD.composure * 0.45 + nD.attack * 0.30 - (isSpeedEvent ? nD.nerve * 0.25 : 0), 0.72, 1.35) *
    (1.0 + bibFrac * 0.36 * ctx.rutMult) *
    weatherWindow.visDnfMult *
    weatherWindow.windDnfMult *
    comp.edgeDnfMult *
    chronicDnfMult *
    wearDnfMult *
    equipPrepDnfMult *
    fluDnfMult *
    careerVenueDnfMult *
    painkillerDnfMult *
    streakDnfMult;

  if (ctx.discipline === 'DH' && familiarityBonus > 0) {
    dnfProb *= Math.max(0.62, 1.0 - familiarityBonus * 2.5);
  }
  dnfProb = clamp(dnfProb, 0.012, 0.58);

  const baseMult =
    1.0 +
    skillDeltaPct +
    snowMasteryDeltaPct +
    comp.gearPenaltyPct +
    comp.edgeDeficit * ctx.edgePenaltyWeight +
    waxPenaltyPct +
    rutPenaltyPct +
    weatherWindow.windPacePct +
    weatherWindow.visPacePct +
    weatherWindow.warmDragPct +
    fatiguePct +
    chronicPacePct +
    wearPacePct +
    equipPrepPct +
    supercompPct +
    fluPacePct +
    careerVenuePct +
    painkillerPacePct +
    streakPacePct +
    sharpnessPct +
    formDeltaPct +
    moralePct +
    yipsPct +
    naturePacePct +
    bigStagePct +
    familiaritySpeedupPct +
    riskSpeedupPct;

  const model = getForwardSectorModel(ctx);
  const { segments, segCount, hasRealSectors, reachesFinish, effNoiseNorm } = model;

  const sigmaRun = cal.noiseSigmaPct * (1.35 - consistency01 * 0.70) * riskNoiseMult * clamp(1 - nD.composure * 0.35, 0.78, 1.25);
  const sigmaSec = sigmaRun / effNoiseNorm;

  const mistakeProb = clamp(
    riskAboveFloor * (0.68 - saveControl01 * 0.26) + riskExcess * riskExcess * 1.6,
    0.01,
    0.60
  );
  const expectedMistakeCount = -Math.log(1 - mistakeProb);
  const mistakeParityScale = mistakeProb / Math.max(mistakeProb, expectedMistakeCount);

  // Deterministic terrain-affinity profile from course inspection (zero random peeking)
  const start01 = (ext?.startPush ?? 65) * 0.01;
  const glide01 = (ext?.glidingAero ?? 65) * 0.01;
  const carve01 = (ext?.carvingEdgeFeel ?? 65) * 0.01;
  const quick01 = (ext?.quickFeetRhythm ?? 65) * 0.01;
  const jump01 = (ext?.jumpTerrainTech ?? 65) * 0.01;
  const stamina01 = (ext?.stamina ?? 65) * 0.01;
  const ice01 = (ext?.iceGrip ?? 65) * 0.01;
  const lineIQ01 = (ext?.courseLineIQ ?? 65) * 0.01;
  const refMassKg = athlete?.gender === 'W' ? 65 : 80;
  const massRel = clamp((((ext?.massKg ?? refMassKg) - refMassKg) / 14), -1, 1);
  const tuck01 = clamp(opts?.preRunTactics?.tuckAggression ?? 0.72, 0.1, 1.0);
  const lineChoice = opts?.preRunTactics?.lineChoice || 'balanced';
  const lineTight = lineChoice === 'tight' ? 1 : lineChoice === 'round' ? -1 : 0;

  const terrainRel = new Float64Array(segCount);
  let weightedTerrainMean = 0;
  for (let i = 0; i < segCount; i++) {
    const seg = segments[i];
    const startBias = i === 0
      ? -(start01 - 0.65) * 0.075 - (risk - 0.50) * 0.028 - nD.attack * 0.018
      : 0;
    const steepBias = seg.steepness > 0
      ? seg.steepness * (
          -(carve01 - 0.65) * 0.070 -
          ((isSpeedEvent ? lineIQ01 : quick01) - 0.65) * 0.052 -
          (ice01 - 0.65) * 0.036 -
          lineTight * 0.018
        )
      : 0;
    const flatBias = seg.steepness < 0
      ? (-seg.steepness) * (
          -(glide01 - 0.65) * 0.088 -
          massRel * (isSpeedEvent ? 0.024 : 0.010) -
          (tuck01 - 0.70) * (isSpeedEvent ? 0.055 : 0.018) +
          (1.0 - effWaxMatch) * 0.085
        )
      : 0;
    const jumpBias = seg.hasJump
      ? -(jump01 - 0.65) * 0.055 - (speedNerve01 - 0.65) * 0.030
      : 0;
    const lateBias = (seg.posFrac - 0.45) * (
      -(stamina01 - 0.65) * 0.078 +
      fatiguePct * 2.8 +
      bibFrac * ctx.rutMult * (0.68 - rut01) * 0.055 -
      nD.drive * 0.028
    );
    const rVal = startBias + steepBias + flatBias + jumpBias + lateBias;
    terrainRel[i] = rVal;
    weightedTerrainMean += seg.baseDurFrac * rVal;
  }

  // Forward sector-by-sector simulation (true causal clock, momentum, mistakes & DNF survival)
  let cumT = 0;
  let flowState = 0;
  let mistakeCarry = 0;
  let mistakeSector = null;
  let worstMistakeLoss = 0;
  const splits = (ctx.includeSplits && hasRealSectors) ? [] : null;

  for (let i = 0; i < segCount; i++) {
    const seg = segments[i];
    const tRel = clamp(terrainRel[i] - weightedTerrainMean, -0.11, 0.11);

    // 1) Forward sector execution shock with AR(1) momentum carryover
    const zSec = (rand() + rand() + rand() - 1.5) * 2.0;
    const prevFlow = flowState;
    flowState = clamp(FORWARD_CARRY_RHO * flowState + zSec * sigmaSec, -0.095, 0.115);

    // 2) Forward sector DNF hazard (modulated by entry sketchiness from prior sector)
    const pDnfBase = 1 - Math.pow(1 - dnfProb, seg.dnfW);
    const sketchMult = clamp(1.0 + prevFlow * 5.0 + mistakeCarry * 1.6, 0.85, 1.28);
    const pDnfSec = clamp(pDnfBase * sketchMult, 0.0005, 0.45);

    if (rand() < pDnfSec) {
      const crashShare =
        ctx.discipline === 'DH' ? 0.30 :
        ctx.discipline === 'SG' ? 0.20 :
        ctx.discipline === 'GS' ? 0.12 : 0.05;
      const isCrash = rand() < crashShare;
      const reason = isCrash
        ? 'CRASH'
        : (ctx.discipline === 'SL' ? (rand() < 0.70 ? 'STRADDLE' : 'MISSED_GATE') : 'MISSED_GATE');
      const fracInSeg = 0.15 + rand() * 0.75;
      const dnfS = r2(clamp(seg.startS + fracInSeg * seg.lenM, 18, Math.max(25, ctx.geom.lengthM - 15)));
      const partialDur = Math.max(0.4, ctx.baseTimeSec * seg.baseDurFrac * Math.max(0.65, baseMult) * fracInSeg);
      const impactSpeedMs = r2(cal.refSpeedMs * (0.72 + rand() * 0.34));
      const impactGLoad = isCrash ? r2(2.3 + rand() * 3.6) : r2(1.6 + rand() * 1.2);
      const maxSpeedKmh = r2(impactSpeedMs * 3.6);
      const telemetrySummary = {
        maxSpeedKmh,
        peakGLoad: impactGLoad,
        maxGLoad: impactGLoad,
        avgSpeedKmh: r2(cal.refSpeedMs * 3.2),
        longestJumpM: 0,
        avgSkidRatio: 0.48,
      };
      let injuryReport = null;
      if (isCrash) {
        try {
          const baseSev = impactGLoad >= 5.1 ? 'severe' : impactGLoad >= 3.9 ? 'moderate' : 'minor';
          const pseudoSim = {
            status: 'DNF',
            dnf: { reason: 'CRASH', injury: { severity: baseSev } },
            telemetrySummary,
          };
          injuryReport = evaluatePostRunInjury(pseudoSim, comp.athlete, {
            discipline: ctx.discipline,
            seed: `${ctx.discipline}:${Math.floor(rand() * 1e9)}:inj:${comp.athleteId}`,
          });
        } catch {
          injuryReport = null;
        }
      }
      return {
        status: 'DNF',
        timeSec: null,
        splits: [],
        dnf: {
          reason,
          s: dnfS,
          sectorId: seg.sectorId,
          sectorName: seg.sectorName,
          elapsedSec: r2(cumT + partialDur),
          speedMs: impactSpeedMs,
          gLoad: impactGLoad,
          injury: injuryReport,
        },
        injury: injuryReport,
        telemetrySummary,
        waxId,
        waxCostEur,
        waxMatch,
        waxReport,
        autonomyReport,
        weatherWindow,
      };
    }

    // 3) Forward non-DNF mistake roll inside this sector (bleeds exit speed into next sector)
    const pMisSec = 1 - Math.pow(1 - mistakeProb, seg.misW);
    let segMistakePct = 0;
    let segLossSec = 0;
    if (rand() < pMisSec) {
      const scrubSev = (0.45 + rand() * 0.75) * (1.38 - saveControl01 * 0.72);
      const runLossFrac = clamp((0.0022 + riskAboveFloor * 0.014) * scrubSev * mistakeParityScale, 0.0004, 0.0115);
      const bleedWeight = seg.baseDurFrac + (i + 1 < segCount ? FORWARD_CARRY_RHO * segments[i + 1].baseDurFrac : 0);
      segMistakePct = clamp(runLossFrac / Math.max(0.10, bleedWeight), 0.008, 0.115);
      segLossSec = r2(Math.max(0.08, ctx.baseTimeSec * bleedWeight * segMistakePct));
      if (segLossSec > worstMistakeLoss) {
        worstMistakeLoss = segLossSec;
        mistakeSector = {
          index: i,
          sectorId: seg.sectorId,
          sectorName: seg.sectorName,
          sStart: seg.startS,
          sEnd: seg.s,
          lossSec: segLossSec,
        };
      }
    }

    // 4) Accumulate actual sector duration forward (zero backward renormalization)
    const secMult = Math.max(0.62, baseMult * (1.0 + tRel) + flowState + mistakeCarry + segMistakePct);
    const segDur = Math.max(0.55, ctx.baseTimeSec * seg.baseDurFrac * secMult);
    cumT += segDur;

    // Exit-speed bleed into the very next sector only
    mistakeCarry = segMistakePct > 0 ? clamp(segMistakePct * FORWARD_CARRY_RHO, 0, 0.032) : 0;

    if (splits && !seg.isSyntheticTail) {
      const secRel = clamp((secMult / Math.max(0.5, baseMult)) - 1.0, -0.14, 0.18);
      const secSpeedKmh = r2(clamp((seg.lenM / Math.max(0.4, segDur)) * 3.6, 18, 162));
      splits.push({
        sectorId: seg.sectorId,
        sectorName: seg.sectorName,
        s: seg.s,
        timeSec: r2(cumT),
        speedKmh: secSpeedKmh,
        sectorPaceRel: r2(secRel),
        isMistakeSector: segMistakePct > 0,
      });
    }
  }

  const timeSec = r2(Math.max(12.0, cumT));
  if (splits && splits.length > 0) {
    let prevSplitT = 0;
    for (let i = 0; i < splits.length; i++) {
      const isFinalFinish = i === splits.length - 1 && reachesFinish;
      const clampedT = isFinalFinish
        ? timeSec
        : r2(clamp(Math.max(prevSplitT + 0.05, splits[i].timeSec), 0.4, timeSec - 0.12));
      splits[i].timeSec = clampedT;
      prevSplitT = clampedT;
    }
  }

  const avgMs = ctx.geom.lengthM / timeSec;
  const avgKmh = r2(avgMs * 3.6);
  const maxSpeedKmh = r2(avgKmh * cal.peakSpeedMult);

  return {
    status: 'FINISHED',
    timeSec,
    splits: splits || [],
    mistakeSector,
    dnf: null,
    telemetrySummary: {
      maxSpeedKmh,
      avgSpeedKmh: avgKmh,
      longestJumpM: isSpeedEvent ? r2(18 + rand() * 24) : 0,
      avgSkidRatio: r2(clamp(0.32 - ((ext?.carvingEdgeFeel ?? 65) * 0.002) + bibFrac * 0.08, 0.08, 0.55)),
    },
    waxId,
    waxCostEur,
    waxMatch,
    waxReport,
    autonomyReport,
    weatherWindow,
  };
}
function refreshCompEdge(comp) {
  const edgeSharpness = comp.ski?.edgeSharpness ?? (GEAR_TIER_SPECS[comp.gearTier]?.maxEdgeSharpness ?? 0.92);
  comp.edgeDeficit = Math.max(0, 0.92 - edgeSharpness);
  comp.edgeDnfMult = 1.0 + Math.max(0, 0.85 - edgeSharpness) * 0.45;
}

function applyMacroPostRunState(comp, discipline, surface, isTraining, effortSpec, mutateAthletes) {
  if (!mutateAthletes) return;
  const athlete = comp.athlete;
  const ski = comp.ski;

  if (ski) {
    const wearRuns = isTraining && effortSpec && effortSpec.wearMultiplier >= 1.1 ? 2 : 1;
    for (let i = 0; i < wearRuns; i++) {
      const updated = applyRunWear(ski, { surface, discipline });
      if (updated && updated !== ski) Object.assign(ski, updated);
    }
    refreshCompEdge(comp);
  }

  const baseFatigue = isTraining
    ? (effortSpec?.fatigueGain ?? 7.5)
    : discipline === 'DH'
      ? 12.0
      : discipline === 'SG'
        ? 9.5
        : discipline === 'GS'
          ? 8.5
          : 7.5;
  const staminaFactor = 1.15 - ((athlete?.extrinsic?.stamina ?? 65) / 100) * 0.35;
  const fatigueDelta = r2(baseFatigue * staminaFactor);
  if (athlete?.condition && typeof (athlete.condition.acuteFatigue ?? athlete.condition.fatigue) === 'number') {
    const fk = typeof athlete.condition.acuteFatigue === 'number' ? 'acuteFatigue' : 'fatigue';
    athlete.condition[fk] = r2(clamp(athlete.condition[fk] + fatigueDelta, 0, 100));
    if (typeof athlete.condition.chronicLoad === 'number') {
      athlete.condition.chronicLoad = r2(clamp(athlete.condition.chronicLoad + fatigueDelta * 0.35, 0, 100));
    }
  }
}

function inferMacroComp(entry, discipline, isPlayer, isDh) {
  const athlete = entry.athlete;
  const raw = entry.rawEntry;
  let quiver = raw?.quiver || athlete?.quiver || null;
  let existingSki = raw?.ski || quiver?.skis?.[discipline] || athlete?.equipmentSlots?.quiverByDiscipline?.[discipline] || null;
  let existingTech = raw?.skiTechTier || quiver?.skiTechTier || athlete?.equipmentSlots?.skiTechTier || null;
  if (!existingSki && athlete) {
    quiver = createStarterQuiver(athlete);
    existingSki = quiver?.skis?.[discipline] || null;
    if (!existingTech) existingTech = quiver?.skiTechTier || null;
  }

  const funding = athlete?.finances?.fundingTier;
  let gearTier = existingSki?.tier;
  if (!gearTier) {
    gearTier =
      funding === 'national_a_team'
        ? 'wc_service_course'
        : funding === 'national_b_team'
          ? 'fis_race_stock'
          : funding === 'regional_squad'
            ? 'retail_race'
            : entry.fisPoints <= 12
              ? 'wc_service_course'
              : entry.fisPoints <= 35
                ? 'fis_race_stock'
                : 'retail_race';
  }
  const skiTechTier = existingTech || (
    gearTier === 'wc_service_course'
      ? 'dedicated_wc_serviceman'
      : gearTier === 'fis_race_stock'
        ? 'national_pool_tech'
        : gearTier === 'retail_race'
          ? 'club_tech'
          : 'self_tuned'
  );
  const edgeSharpness = existingSki?.edgeSharpness ?? (GEAR_TIER_SPECS[gearTier]?.maxEdgeSharpness ?? 0.92);

  return {
    athleteId: entry.athleteId,
    name: entry.name,
    country: entry.country,
    bibNumber: entry.bibNumber,
    seedGroup: entry.seedGroup,
    fisPoints: entry.fisPoints,
    athlete,
    ski: existingSki,
    isPlayer,
    skill01: computeDisciplineSkill01(athlete, discipline),
    natureDeltas: athlete?.intrinsic?.nature
      ? getNatureModifiers(athlete.intrinsic.nature, athlete.intrinsic.natureTier ?? 1).deltas
      : { attack: 0, composure: 0, nerve: 0, drive: 0 },
    gearTier,
    gearPenaltyPct: GEAR_TIME_PENALTY[gearTier] ?? 0.011,
    edgeDeficit: Math.max(0, 0.92 - edgeSharpness),
    edgeDnfMult: 1.0 + Math.max(0, 0.85 - edgeSharpness) * 0.45,
    skiTechTier,
    dhTrainingCompleted: 0,
    dhFamiliarityBonus: 0,
    dhEligible: !isDh,
    waxSpentEur: 0,
    injuredOut: Boolean(athlete?.health?.injury?.active ?? athlete?.injury?.active),
  };
}

/**
 * Shared single-bib Macro runner called by raceWeekend.js (DH Training, Run 1, Run 2, and On-Demand Replay).
 * Guarantees 100% parity between interactive Race Weekends and background solveMacroRace().
 */
export function evaluateMacroBibRun({
  terrain,
  coursePlan,
  weatherBundle,
  athlete,
  discipline,
  bibNumber,
  runStartOrder,
  runNumber = 1,
  ski = null,
  waxId = null,
  skiTechTier = null,
  preRunTactics = null,
  tacticsRisk = null,
  familiarityBonus = 0,
  raceConditions = null,
  raceContext = null,
  seed = 'macro-bib',
  recordTrace = false,
  traceHz = 5,
}) {
  const d = assertDiscipline(discipline);
  const geom = getGeometryFromTerrain(terrain, coursePlan);
  const setterProfile = coursePlan?.setterProfile || 'classic';
  const ctx = buildRunContext(geom, d, weatherBundle, setterProfile, true);

  const comp = inferMacroComp(
    {
      athleteId: athlete?.id || 'skier',
      name: athlete?.name || 'Skier',
      country: athlete?.nationality || athlete?.country || 'FIS',
      bibNumber,
      seedGroup: 1,
      fisPoints: athlete?.fis?.points?.[d] ?? 25,
      athlete,
      rawEntry: { ski, skiTechTier },
    },
    d,
    false,
    d === 'DH'
  );

  const rand = makeRand(`${seed}:macro`);
  const effectiveStartOrder = runNumber === 2 ? runStartOrder : bibNumber;
  const res = simSingleFast(comp, ctx, effectiveStartOrder, tacticsRisk, familiarityBonus, rand, {
    waxId,
    preRunTactics,
    runNumber,
    run1Rank: raceContext?.run1Rank ?? null,
    tier: raceContext?.tier ?? null,
    isBigStage: raceContext?.isBigStage ?? false,
  });

  const sim = {
    status: res.status,
    timeSec: res.timeSec,
    splits: res.splits || [],
    mistakeSector: res.mistakeSector || null,
    dnf: res.dnf || null,
    injury: res.injury || null,
    waxId: res.waxId,
    waxMatch: res.waxMatch,
    waxCostEur: res.waxCostEur,
    telemetrySummary: res.telemetrySummary,
    weatherWindow: res.weatherWindow,
  };

  if (recordTrace) {
    const synth = synthesizeMacroReplay({
      terrain,
      coursePlan,
      macroSim: sim,
      discipline: d,
      athlete,
      bibNumber: effectiveStartOrder,
      raceConditions,
      preRunTactics,
      seed: `${seed}:replay`,
      traceHz,
    });
    sim.trace = synth.trace;
    sim.events = synth.events || [];
    sim.telemetrySummary = synth.telemetrySummary;
  }

  const waxReport = res.waxReport || {
    waxId: res.waxId,
    waxMatch: res.waxMatch,
    costEur: res.waxCostEur,
    diagnosis: res.waxMatch >= 0.88 ? 'Dialed fluoro-free glide' : 'Solid race wax match',
  };

  const autonomyReport = res.autonomyReport || {
    overrideTriggered: false,
    plannedRisk: preRunTactics?.riskLevel ?? 0.50,
    effectiveRisk: preRunTactics?.riskLevel ?? 0.50,
    lineChoice: preRunTactics?.lineChoice || 'balanced',
    notes: [],
  };

  return { sim, built: { waxReport, autonomyReport } };
}

function applyMacroCrashMutation(athlete, injuryReport, discipline, isTraining = false) {
  if (!athlete || !injuryReport) return;
  if (injuryReport.yipsDelta && athlete.condition && typeof athlete.condition.crashYips === 'number') {
    athlete.condition.crashYips = clamp(athlete.condition.crashYips + injuryReport.yipsDelta, 0, 100);
  }
  if (!injuryReport.injured) return;
  const wearZone = injuryReport.wearZone;
  if (wearZone && injuryReport.wearDelta && athlete.health?.wear && typeof athlete.health.wear[wearZone] === 'number') {
    athlete.health.wear[wearZone] = clamp(athlete.health.wear[wearZone] + injuryReport.wearDelta, 0, 100);
  }
  const injT = athlete.health?.injury || athlete.injury;
  if (injT) {
    injT.active = true;
    injT.bodyPart = injuryReport.bodyPart ?? 'knee';
    injT.severity = injuryReport.severity ?? 'moderate';
    injT.recoveryDays = injuryReport.recoveryDays ?? 14;
    if (Array.isArray(injT.history)) {
      injT.history.push({
        discipline,
        bodyPart: injT.bodyPart,
        severity: injT.severity,
        recoveryDays: injT.recoveryDays,
        isTraining,
      });
    }
  }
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
  run2Format = null,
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

  const pickSetter = (explicit, salt) => {
    if (explicit) return explicit;
    const r = makeRand(`${seed}:setter:${salt}`);
    return SETTER_KEYS[Math.floor(r() * SETTER_KEYS.length)] || 'classic';
  };
  const r1Setter = pickSetter(setterProfileRun1, 'r1');
  const r2Setter = isTwoRun ? pickSetter(setterProfileRun2, 'r2') : null;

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
        weatherPreset,
        forceSurfaceOverride,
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
      const tCtx = buildRunContext(trainGeom, 'DH', trainJury.effectiveWeather, r1Setter, false);
      const effortKeys = Object.keys(DH_TRAINING_EFFORTS);
      let fastest = Infinity;

      for (let i = 0; i < n; i++) {
        const comp = comps[i];
        if (comp.injuredOut) continue;
        let effortId;
        if (comp.isPlayer) {
          effortId = Array.isArray(playerDhTrainingEffort) ? (playerDhTrainingEffort[sNum - 1] ?? 'test_gear') : playerDhTrainingEffort;
        } else {
          const effRand = makeRand(`${seed}:dh_train_${sNum}:effort:${comp.athleteId}`);
          effortId = sNum === 1
            ? (effRand() < 0.35 ? 'cruise_learn' : effRand() < 0.80 ? 'test_gear' : 'push_lines')
            : (effRand() < 0.25 ? 'skip' : effortKeys[Math.floor(effRand() * effortKeys.length)]);
        }
        if (effortId === 'skip') continue;

        const effortSpec = DH_TRAINING_EFFORTS[effortId] || DH_TRAINING_EFFORTS.test_gear;
        const bibRand = makeRand(`${seed}:dh_train_${sNum}:run:${comp.athleteId}:macro`);
        const sim = simSingleFast(comp, tCtx, comp.bibNumber, effortSpec.tactics.riskLevel, comp.dhFamiliarityBonus, bibRand, {
          runNumber: 1,
          tier: tierId,
        });
        applyMacroPostRunState(comp, 'DH', trainJury.effectiveWeather.dominantSurface || 'hard_packed', true, effortSpec, mutateAthletes);
        if (mutateAthletes && comp.ski) {
          const tuned = tuneSki(comp.ski, comp.skiTechTier);
          if (tuned && tuned !== comp.ski) Object.assign(comp.ski, tuned);
          refreshCompEdge(comp);
        }
        if (sim.status === 'DNF' && sim.injury) {
          if (mutateAthletes) applyMacroCrashMutation(comp.athlete, sim.injury, 'DH', true);
          if (sim.injury.injured || (sim.injury.recoveryDays ?? 0) > 0) comp.injuredOut = true;
        }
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

  // r1Setter already resolved deterministically via pickSetter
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

    const bibRand = makeRand(`${seed}:r1:run:${comp.athleteId}:macro`);
    const sim = simSingleFast(comp, r1Ctx, comp.bibNumber, null, isDh ? comp.dhFamiliarityBonus : 0, bibRand, {
      runNumber: 1,
      tier: tierId,
    });
    applyMacroPostRunState(comp, d, juryRun1.effectiveWeather.dominantSurface || 'hard_packed', false, null, mutateAthletes);
    if (sim.status === 'DNF' && sim.injury) {
      if (mutateAthletes) applyMacroCrashMutation(comp.athlete, sim.injury, d, false);
      if (sim.injury.injured || (sim.injury.recoveryDays ?? 0) > 0) comp.injuredOut = true;
    }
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
    const r2Meta = buildRun2StartList(run1Results, run2Format ? { run2Format } : undefined);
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
    // r2Setter already resolved deterministically via pickSetter
    const r2Ctx = buildRunContext(r2Geom, d, juryRun2.effectiveWeather, r2Setter, includeSplits);

    const r2ById = Object.create(null);
    const qList = r2Meta.startList;
    for (let i = 0; i < qList.length; i++) {
      const q = qList[i];
      const comp = compById[q.athleteId];
      if (mutateAthletes && comp.ski && comp.skiTechTier !== 'self_tuned') {
        const tuned = tuneSki(comp.ski, comp.skiTechTier);
        if (tuned && tuned !== comp.ski) Object.assign(comp.ski, tuned);
        refreshCompEdge(comp);
      }
      const bibRand = makeRand(`${seed}:r2:run:${comp.athleteId}:macro`);
      const sim = simSingleFast(comp, r2Ctx, q.run2StartOrder, null, 0, bibRand, {
        runNumber: 2,
        run1Rank: q.run1Rank,
        tier: tierId,
      });
      applyMacroPostRunState(comp, d, juryRun2.effectiveWeather.dominantSurface || 'hard_packed', false, null, mutateAthletes);
      if (sim.status === 'DNF' && sim.injury) {
        if (mutateAthletes) applyMacroCrashMutation(comp.athlete, sim.injury, d, false);
        if (sim.injury.injured || (sim.injury.recoveryDays ?? 0) > 0) comp.injuredOut = true;
      }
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
