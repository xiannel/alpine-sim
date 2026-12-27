/**
 * Full Official 2026+ FIS Race Weekend Engine.
 * Supports:
 *  - 1-Run Speed events (DH, SG) & 2-Run Technical events (GS, SL) with Reverse-30 flip
 *  - Mandatory Interactive DH Training Runs (cruise_learn | test_gear | push_lines)
 *    granting measurable course familiarity at real fatigue/wear/injury cost
 *  - Full FIS Jury Weather Decisions (GREEN_LIGHT | DELAYED | LOWERED_RESERVE_START | CANCELLED)
 *  - Progressive bib-by-bib course wear & chunked step execution (zero WebView freeze)
 *  - Zero-RAM-bloat deterministic replay: stores seeds/snapshots only, reconstructs 5 Hz trace on demand
 *  - Post-run fatigue, ski wear, injury evaluation, and official EUR prize/expense settlement
 *
 * Pure headless ES Module (zero DOM dependencies).
 */

import { loadCourseTerrain } from '../physics/terrain.js';
import { generateCourse, SETTER_PROFILES } from '../physics/courseGenerator.js';
import { createRng } from '../physics/prng.js';
import {
  createStarterQuiver,
  applyRunWear,
  tuneSki,
  suggestRaceSetup,
  getWaxById,
} from '../models/equipment.js';
import {
  generateRaceWeather,
  evolveWeatherToRun2,
  buildRaceConditionsForBib,
} from '../models/weather.js';
import { evaluatePostRunInjury } from '../models/injury.js';
import {
  assertDiscipline,
  normalizeTier,
  round2,
  scoreOfficialRaceResults,
  settleRaceFinances,
} from './fisPoints.js';
import { generateStartList, buildRun2StartList } from './startList.js';
import { resolveJuryForSession, JURY_STATUS } from './jury.js';
import { evaluateMacroBibRun } from './macroSolver.js';

export const DH_TRAINING_EFFORTS = Object.freeze({
  cruise_learn: Object.freeze({
    id: 'cruise_learn',
    label: 'Cruise & Learn Lines',
    description: 'Controlled inspection pace. Low crash/wear risk, steady line familiarity.',
    tactics: Object.freeze({
      riskLevel: 0.28,
      lineChoice: 'round',
      tuckAggression: 0.45,
      jumpAbsorption: 0.88,
    }),
    familiarityGain: 0.045,
    fatigueGain: 5.5,
    wearMultiplier: 0.65,
    gearFeedbackBonus: 0.2,
  }),
  test_gear: Object.freeze({
    id: 'test_gear',
    label: 'Test Skis & Wax',
    description: 'Medium pace glide check. Strong wax/ski diagnostics and solid line familiarity.',
    tactics: Object.freeze({
      riskLevel: 0.48,
      lineChoice: 'balanced',
      tuckAggression: 0.68,
      jumpAbsorption: 0.72,
    }),
    familiarityGain: 0.062,
    fatigueGain: 8.5,
    wearMultiplier: 0.9,
    gearFeedbackBonus: 0.75,
  }),
  push_lines: Object.freeze({
    id: 'push_lines',
    label: 'Push Race Lines',
    description: 'Near-race pace. Maximum line & jump familiarity, higher fatigue, edge wear & crash risk.',
    tactics: Object.freeze({
      riskLevel: 0.72,
      lineChoice: 'tight',
      tuckAggression: 0.88,
      jumpAbsorption: 0.56,
    }),
    familiarityGain: 0.088,
    fatigueGain: 12.5,
    wearMultiplier: 1.2,
    gearFeedbackBonus: 0.45,
  }),
});

export const MAX_DH_FAMILIARITY_BONUS = 0.115;

const SETTER_PROFILE_KEYS = Object.keys(SETTER_PROFILES || {
  classic: 1,
  turny: 1,
  fast: 1,
  rhythmic_trap: 1,
});

function makeRand(seed) {
  const rng = createRng(seed);
  if (typeof rng === 'function') return rng;
  if (rng && typeof rng.next === 'function') return () => rng.next();
  if (rng && typeof rng.float === 'function') return () => rng.float();
  if (rng && typeof rng.random === 'function') return () => rng.random();
  throw new Error('Unsupported PRNG returned by createRng');
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function cloneJson(obj) {
  return obj == null ? obj : JSON.parse(JSON.stringify(obj));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Slices a venueJson course starting at `reserveStartS` (meters down from full start)
 * so Step 1's `loadCourseTerrain` + `generateCourse` + `simulateRun` natively race
 * from an official FIS Lowered Reserve Start without mutating Step 1 physics.
 */
export function buildReserveStartVenue(venueJson, courseId, reserveStartS) {
  if (!Number.isFinite(reserveStartS) || reserveStartS <= 10) {
    return { venueJson, reserveStartS: 0 };
  }

  const venueCopy = cloneJson(venueJson);
  const courseIdx = venueCopy.courses.findIndex((c) => c.id === courseId);
  if (courseIdx === -1) {
    throw new Error(`Course ${courseId} not found in venue ${venueJson?.id}`);
  }
  const course = venueCopy.courses[courseIdx];
  const wps = course.waypoints || [];
  if (wps.length < 2) return { venueJson: venueCopy, reserveStartS: 0 };

  const totalLen = wps[wps.length - 1].s;
  const cutS = Math.min(Math.max(0, Math.round(reserveStartS)), Math.floor(totalLen * 0.45));
  if (cutS <= 10) return { venueJson: venueCopy, reserveStartS: 0 };

  // Find bracketing waypoints and interpolate exact start waypoint at cutS
  let idx = 0;
  while (idx < wps.length - 2 && wps[idx + 1].s < cutS) idx++;
  const w0 = wps[idx];
  const w1 = wps[idx + 1];
  const span = Math.max(1e-6, w1.s - w0.s);
  const t = clamp((cutS - w0.s) / span, 0, 1);

  const startWp = {
    ...w0,
    s: 0,
    elevationM: round2(lerp(w0.elevationM, w1.elevationM, t)),
    headingDeg: round2(lerp(w0.headingDeg ?? 0, w1.headingDeg ?? 0, t)),
    widthLeftM: round2(lerp(w0.widthLeftM ?? 16, w1.widthLeftM ?? 16, t)),
    widthRightM: round2(lerp(w0.widthRightM ?? 16, w1.widthRightM ?? 16, t)),
    camberDeg: round2(lerp(w0.camberDeg ?? 0, w1.camberDeg ?? 0, t)),
  };

  const shiftedWps = [startWp];
  for (const wp of wps) {
    if (wp.s > cutS + 1) {
      shiftedWps.push({ ...wp, s: round2(wp.s - cutS) });
    }
  }
  course.waypoints = shiftedWps;

  // Shift sectors
  if (Array.isArray(course.sectors)) {
    course.sectors = course.sectors
      .filter((sec) => sec.endS > cutS + 5)
      .map((sec) => ({
        ...sec,
        startS: Math.max(0, round2(sec.startS - cutS)),
        endS: round2(sec.endS - cutS),
      }));
  }

  // Shift terrain features (jumps/rollers/compressions)
  if (Array.isArray(course.features)) {
    course.features = course.features
      .filter((f) => (f.centerS + (f.lengthM || 0) * 0.5) > cutS + 15)
      .map((f) => ({
        ...f,
        centerS: Math.max(20, round2(f.centerS - cutS)),
      }));
  }

  // Shift snow zones
  if (Array.isArray(course.snowZones)) {
    course.snowZones = course.snowZones
      .filter((z) => z.endS > cutS)
      .map((z) => ({
        ...z,
        startS: Math.max(0, round2(z.startS - cutS)),
        endS: round2(z.endS - cutS),
      }));
  }

  return { venueJson: venueCopy, reserveStartS: cutS };
}

/**
 * Resolves an athlete's quiver & discipline ski (creating a starter quiver if absent).
 */
function resolveCompetitorEquipment(competitor, discipline) {
  const athlete = competitor.athlete;
  let quiver = competitor.quiver || athlete.quiver;
  if (!quiver || !quiver.skis || !quiver.skis[discipline]) {
    quiver = createStarterQuiver(athlete);
  }
  const ski = competitor.ski || quiver.skis[discipline];
  const suit = competitor.suit || quiver.suit;
  const skiTechTier = competitor.skiTechTier || quiver.skiTechTier || 'club_tech';
  return { quiver, ski, suit, skiTechTier };
}

/**
 * Chooses wax and tactics for an AI skier using Step 2's imperfect Ski Tech advisor.
 */
function pickAiSetup({
  competitor,
  discipline,
  weatherBundle,
  runNumber,
  seed,
  defaultTactics = null,
}) {
  const { athlete, ski, skiTechTier } = competitor;
  const rand = makeRand(`${seed}:setup:${athlete.id}:r${runNumber}`);

  let waxId = competitor.waxId || null;
  let advice = null;
  if (!waxId) {
    try {
      advice = suggestRaceSetup({
        skiTechTier,
        forecast: weatherBundle.forecast ?? weatherBundle.actual,
        discipline,
        athlete,
        ski,
        budgetEur: Math.max(20, Math.min(200, athlete?.finances?.balanceEur ?? 500)),
        seed: `${seed}:advisor:${athlete.id}:r${runNumber}`,
      });
      waxId = advice?.recommendedWaxId || advice?.waxId || advice?.wax?.id || 'nf_universal';
    } catch {
      waxId = 'nf_universal';
    }
  }

  const inn = athlete?.intrinsic || {};
  const ext = athlete?.extrinsic || {};
  const riskApp = inn.riskAppetite ?? 55;
  const nerve = inn.speedNerve ?? inn.fearThreshold ?? 62;
  const nature = String(inn.nature || inn.temperament || '').toLowerCase();
  const isSpeed = discipline === 'DH' || discipline === 'SG';
  const surface = String(weatherBundle?.actual?.snowSurface || weatherBundle?.forecast?.snowSurface || 'hard_packed');
  const lineIQ = ext.courseLineIQ ?? 65;
  const glide = ext.glidingAero ?? 65;
  const jumpTech = ext.jumpTerrainTech ?? 65;
  const carving = ext.carvingEdgeFeel ?? 65;
  const iceGrip = ext.iceGrip ?? 65;
  const rutSkill = ext.rutRoughHandling ?? 65;

  let natureRiskDelta = 0;
  if (nature.includes('daredevil') || nature.includes('hothead') || nature.includes('aggressive') || nature.includes('charger')) {
    natureRiskDelta = +0.085;
  } else if (nature.includes('ice_cold') || nature.includes('calculated') || nature.includes('technician')) {
    natureRiskDelta = -0.045;
  } else if (nature.includes('volatile') || nature.includes('gambler')) {
    natureRiskDelta = (rand() - 0.42) * 0.22;
  }

  const run2Delta = runNumber === 2 ? ((rand() - 0.36) * 0.14) : 0;
  const surfaceRiskAdj =
    (surface === 'injected_ice' || surface === 'glazed_ice') && iceGrip < 68 && lineIQ > 65 ? -0.045 :
    (surface === 'slush' || surface === 'soft_spring') && rutSkill < 68 && lineIQ > 65 ? -0.040 : 0;

  const baseRisk = clamp(
    0.53 + (riskApp - 55) * 0.0038 + natureRiskDelta + run2Delta + surfaceRiskAdj + (rand() - 0.5) * 0.12,
    0.32,
    0.89
  );

  const lineScore = baseRisk + (carving - 65) * 0.0020 - (surface === 'injected_ice' && iceGrip < 65 ? 0.06 : 0);
  const lineChoice = lineScore > 0.64 ? 'tight' : lineScore < 0.45 ? 'round' : 'balanced';

  const preRunTactics = defaultTactics || competitor.preRunTactics || {
    riskLevel: round2(baseRisk),
    lineChoice,
    tuckAggression: round2(clamp(
      (isSpeed ? 0.76 : 0.62) + (nerve - 60) * 0.0038 + (glide - 65) * 0.0032 + (rand() - 0.5) * 0.10,
      0.42,
      0.97
    )),
    jumpAbsorption: round2(clamp(
      0.66 + (jumpTech - 65) * 0.0040 + (rand() - 0.5) * 0.14,
      0.38,
      0.94
    )),
  };

  return { waxId, preRunTactics, advice };
}

/**
 * Applies DH Training familiarity bonus cleanly onto Step 1 physicalSkier skills.
 */
function applyFamiliarityToPhysicalSkier(physicalSkier, familiarityBonus) {
  if (!familiarityBonus || familiarityBonus <= 0) return physicalSkier;
  const next = {
    ...physicalSkier,
    skills: { ...physicalSkier.skills },
  };
  next.skills.lineIQ = round2(clamp((next.skills.lineIQ ?? 0.5) + familiarityBonus, 0.10, 1.0));
  next.skills.airSense = round2(clamp((next.skills.airSense ?? 0.5) + familiarityBonus * 0.85, 0.10, 1.0));
  next.skills.composure = round2(clamp((next.skills.composure ?? 0.5) + familiarityBonus * 0.55, 0.10, 1.0));
  next.skills.carving = round2(clamp((next.skills.carving ?? 0.5) + familiarityBonus * 0.35, 0.10, 1.0));
  return next;
}

/**
 * Applies post-run wear to a ski (handling both mutate-in-place and return-new implementations)
 * and updates athlete fatigue/condition safely.
 */
function applyPostRunEffects({
  competitor,
  simResult,
  discipline,
  surface,
  isTraining = false,
  effortSpec = null,
  seed = 'post-run',
  mutateAthletes = true,
}) {
  const athlete = competitor.athlete;
  const ski = competitor.ski;

  // 1. Ski wear
  if (ski && mutateAthletes) {
    const wearRuns = isTraining && effortSpec && effortSpec.wearMultiplier >= 1.1 ? 2 : 1;
    for (let i = 0; i < wearRuns; i++) {
      const updated = applyRunWear(ski, { surface, discipline });
      if (updated && updated !== ski) {
        Object.assign(ski, updated);
      }
    }
  }

  // 2. Fatigue update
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
  const fatigueDelta = round2(baseFatigue * staminaFactor);
  if (mutateAthletes && athlete?.condition && typeof (athlete.condition.acuteFatigue ?? athlete.condition.fatigue) === "number") {
    const fk=typeof athlete.condition.acuteFatigue==="number"?"acuteFatigue":"fatigue";athlete.condition[fk]=round2(clamp(athlete.condition[fk]+fatigueDelta,0,100));if(typeof athlete.condition.chronicLoad==="number")athlete.condition.chronicLoad=round2(clamp(athlete.condition.chronicLoad+fatigueDelta*0.35,0,100));
  }

  // 3. Post-crash injury evaluation (reuse macroSolver crash injury for 1:1 twin parity)
  let injuryReport = null;
  if (simResult?.status === 'DNF' && simResult?.dnf) {
    if (simResult.injury !== undefined || simResult.dnf.injury !== undefined) {
      injuryReport = simResult.injury ?? simResult.dnf.injury ?? null;
    } else if (simResult.dnf.reason === 'CRASH') {
      try {
        injuryReport = evaluatePostRunInjury(simResult, athlete, {
          ski,
          discipline,
          seed: `${seed}:inj:${athlete.id}`,
        });
      } catch {
        injuryReport = null;
      }
    }

    const sufferedInjury = Boolean(
      injuryReport &&
      (injuryReport.injured || injuryReport.active || (injuryReport.recoveryDays ?? 0) > 0)
    );
    const injT=athlete?.health?.injury||athlete?.injury;if(sufferedInjury&&mutateAthletes&&injT){
      injT.active = true;
      injT.bodyPart = injuryReport.bodyPart ?? injuryReport.location ?? 'knee';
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

  return { fatigueDelta, injuryReport };
}

/**
 * Deterministic single-skier execution helper used for both live weekend stepping
 * and zero-RAM-bloat on-demand 2D Canvas replays.
 */
function executeDeterministicBibRun({
  terrain,
  coursePlan,
  weatherBundle,
  competitor,
  discipline,
  bibNumber,
  runStartOrder,
  runNumber,
  waxId,
  skiTechTier,
  preRunTactics,
  tacticsRisk = null,
  familiarityBonus = 0,
  raceContext = null,
  skiSnapshot = null,
  conditionSnapshot = null,
  seed,
  recordTrace = false,
  traceHz = 5,
}) {
  const effectiveBibForRuts = runNumber === 2 ? runStartOrder : bibNumber;
  const raceConditions = buildRaceConditionsForBib(weatherBundle, effectiveBibForRuts);
  const skiToUse = skiSnapshot || competitor.ski;

  const athleteForRun = conditionSnapshot
    ? {
        ...competitor.athlete,
        condition: conditionSnapshot,
        health: {
          ...(competitor.athlete.health || {}),
          injury: { active: null, bodyPart: null, severity: null, recoveryDays: 0, history: [] },
        },
      }
    : competitor.athlete;

  const { sim, built } = evaluateMacroBibRun({
    terrain,
    coursePlan,
    weatherBundle,
    athlete: athleteForRun,
    discipline,
    bibNumber,
    runStartOrder,
    runNumber,
    ski: skiToUse,
    waxId,
    skiTechTier,
    preRunTactics,
    tacticsRisk,
    familiarityBonus,
    raceContext,
    raceConditions,
    raceContext: {
      runNumber,
      bibNumber,
      runStartOrder,
      dhFamiliarityBonus: familiarityBonus,
    },
    seed,
    recordTrace,
    traceHz,
  });

  return { sim, built, raceConditions, physicalSkier: null };
}

/**
 * Creates a Race Weekend state machine instance.
 * Can be stepped incrementally for responsive Mobile UI (no WebView freezes)
 * or executed in one shot via `simulateRaceWeekend()`.
 */
export function createRaceWeekend({
  venueJson,
  courseId,
  discipline,
  tier = 'WC',
  athletes = [],
  playerAthleteId = null,
  seed = 'alpine-weekend-2026',
  weatherPreset = null,
  forceSurfaceOverride = null,
  isNightRace = false,
  setterProfileRun1 = null,
  setterProfileRun2 = null,
  dhTrainingSessionsPlanned = 1, // 1 or 2 for DH; ignored for SG/GS/SL
  prizeMultiplier = null,
  run2Format = null,
  skipJuryCancel = false, // Optional deterministic test flag
  forceJuryDecision = null, // Optional test override ('GREEN_LIGHT'|'DELAYED'|'LOWERED_RESERVE_START'|'CANCELLED')
  mutateAthletes = true,
}) {
  const d = assertDiscipline(discipline);
  const tierId = normalizeTier(tier);
  const isTwoRun = d === 'SL' || d === 'GS';
  const isDh = d === 'DH';
  const rand = makeRand(`${seed}:weekend-init`);

  // Load full-length base terrain
  const baseTerrain = loadCourseTerrain(venueJson, courseId);
  const effectivePrizeMult = prizeMultiplier ??
    (venueJson?.id === 'kitzbuehel' && tierId === 'WC' ? 2.0 : 1.0);

  // Build official Run 1 Start List
  const startList = generateStartList({
    athletes,
    discipline: d,
    run2Format: run2Format || null,
    tier: tierId,
    seed: `${seed}:startlist`,
  });

  // Map competitor registry keyed by athleteId
  const competitors = new Map();
  for (const entry of startList.entries) {
    const raw = entry.rawEntry || {};
    const comp = {
      athleteId: entry.athleteId,
      name: entry.name,
      country: entry.country,
      bibNumber: entry.bibNumber,
      seedGroup: entry.seedGroup,
      fisPoints: entry.fisPoints,
      wcslPoints: entry.wcslPoints,
      wcslOverall: entry.wcslOverall,
      athlete: entry.athlete,
      isPlayer: playerAthleteId != null && entry.athleteId === playerAthleteId,
      quiver: raw.quiver || entry.athlete?.quiver || null,
      ski: raw.ski || null,
      suit: raw.suit || null,
      skiTechTier: raw.skiTechTier || null,
      waxId: raw.waxId || null,
      preRunTactics: raw.preRunTactics || null,
      dhTrainingCompleted: 0,
      dhFamiliarityBonus: 0,
      dhTrainingTimes: [],
      dhEligible: !isDh, // DH requires >= 1 completed training run!
      waxSpentEur: 0,
      injuredOut: Boolean((entry.athlete?.health?.injury?.active ?? entry.athlete?.injury?.active)),
    };
    const eq = resolveCompetitorEquipment(comp, d);
    comp.quiver = eq.quiver;
    comp.ski = eq.ski;
    comp.suit = eq.suit;
    comp.skiTechTier = eq.skiTechTier;
    competitors.set(comp.athleteId, comp);
  }

  // Generate Run 1 base weather
  const run1BaseWeather = generateRaceWeather({
    terrain: baseTerrain,
    venueClimate: venueJson?.climate,
    discipline: d,
    bibNumber: 1,
    seed: `${seed}:weather:r1`,
    weatherPreset,
    isWorldCup: tierId === 'WC' || tierId === 'WSC' || tierId === 'OWG',
    forceSurfaceOverride,
  });

  const pickSetter = (explicit, salt) => {
    if (explicit) return explicit;
    const r = makeRand(`${seed}:setter:${salt}`);
    return SETTER_PROFILE_KEYS[Math.floor(r() * SETTER_PROFILE_KEYS.length)] || 'classic';
  };

  return {
    id: `${venueJson?.id || 'venue'}_${d}_${tierId}_${seed}`,
    seed,
    discipline: d,
    tier: tierId,
    isTwoRun,
    isDh,
    isNightRace,
    prizeMultiplier: effectivePrizeMult,
    mutateAthletes,
    skipJuryCancel,
    forceJuryDecision,
    venueJson,
    courseId,
    playerAthleteId,
    baseTerrain,

    // Lifecycle phase:
    // 'PRE_WEEKEND' -> 'DH_TRAINING' (if DH) -> 'RUN1_READY' -> 'RUN1_ACTIVE'
    // -> 'RUN2_READY' (if SL/GS) -> 'RUN2_ACTIVE' -> 'OFFICIAL' | 'CANCELLED'
    phase: isDh && dhTrainingSessionsPlanned > 0 ? 'DH_TRAINING' : 'RUN1_READY',

    startList,
    competitors,

    // DH Training state
    dhTrainingPlanned: isDh ? Math.max(1, Math.min(2, dhTrainingSessionsPlanned)) : 0,
    dhTrainingSessions: [],

    // Run 1 state
    run1: {
      setterProfile: pickSetter(setterProfileRun1, 'r1'),
      baseWeather: run1BaseWeather,
      weather: run1BaseWeather,
      jury: null,
      reserveStartS: 0,
      terrain: baseTerrain,
      coursePlan: null,
      nextIndex: 0,
      results: [], // Lightweight summaries + replaySpec (NO trace[] stored!)
    },

    // Run 2 state (SL / GS only)
    run2: isTwoRun
      ? {
          setterProfile: pickSetter(setterProfileRun2, 'r2'),
          weather: null,
          jury: null,
          reserveStartS: 0,
          terrain: baseTerrain,
          coursePlan: null,
          startListMeta: null,
          nextIndex: 0,
          results: [],
        }
      : null,

    // Official settled outcome
    cancelled: false,
    cancellationReason: null,
    officialResults: null,
    playerFinanceLedger: null,
    financesByAthlete: {},
    initRoll: rand(),
  };
}

/**
 * Runs 1 official DH Training Session (sessionNumber = 1 or 2).
 * - Mandatory rule: completing at least 1 DH training run makes an athlete eligible to start the DH race.
 * - Grants course familiarity bonus (`lineIQ`, `airSense`, `composure`) at the cost of fatigue, edge wear & injury risk.
 * - Player chooses effort: 'cruise_learn' | 'test_gear' | 'push_lines' (or 'skip' to sit out).
 */
export function runDhTrainingSession(state, {
  playerEffort = 'test_gear', // 'cruise_learn' | 'test_gear' | 'push_lines' | 'skip'
  playerWaxId = null,
  playerTuneAfter = true,
  aiEffortPolicy = 'auto',
} = {}) {
  if (!state.isDh) {
    throw new Error(`DH Training is only valid for DH races (got ${state.discipline}).`);
  }
  const sessionNumber = state.dhTrainingSessions.length + 1;
  const sessionSeed = `${state.seed}:dh_train_${sessionNumber}`;

  // Weather & Jury check for training day
  const trainWeather = generateRaceWeather({
    terrain: state.baseTerrain,
    venueClimate: state.venueJson?.climate,
    discipline: 'DH',
    bibNumber: 1,
    seed: `${sessionSeed}:weather`,
    isWorldCup: state.tier === 'WC' || state.tier === 'WSC' || state.tier === 'OWG',
  });

  let jury = resolveJuryForSession({
    weather: trainWeather,
    discipline: 'DH',
    terrain: state.baseTerrain,
    venue: state.venueJson,
    runNumber: sessionNumber,
    sessionType: 'DH_TRAINING',
    isNightRace: false,
    seed: `${sessionSeed}:jury`,
  });

  if (state.skipJuryCancel && !jury.canStart) {
    jury = {
      ...jury,
      canStart: true,
      finalDecision: {
        ...jury.finalDecision,
        status: JURY_STATUS.GREEN_LIGHT,
        headline: `FIS Jury: DH Training ${sessionNumber} cleared.`,
      },
    };
  }

  if (!jury.canStart) {
    const cancelledSession = {
      sessionNumber,
      cancelled: true,
      jury,
      weather: jury.effectiveWeather,
      results: [],
    };
    state.dhTrainingSessions.push(cancelledSession);
    // If all planned training runs were cancelled by Jury, race cannot safely happen (FIS ICR 704)
    if (state.dhTrainingSessions.length >= state.dhTrainingPlanned) {
      const anyCompletedSession = state.dhTrainingSessions.some((s) => !s.cancelled);
      if (!anyCompletedSession) {
        state.cancelled = true;
        state.cancellationReason = 'All official DH training runs cancelled by FIS Jury (ICR 704).';
        state.phase = 'CANCELLED';
      } else {
        state.phase = 'RUN1_READY';
      }
    }
    return cancelledSession;
  }

  // Training terrain (supports lowered reserve start if Jury called it)
  const { venueJson: activeVenue, reserveStartS } = buildReserveStartVenue(
    state.venueJson,
    state.courseId,
    jury.reserveStartS
  );
  const trainTerrain = reserveStartS > 0
    ? loadCourseTerrain(activeVenue, state.courseId)
    : state.baseTerrain;
  const trainCourse = generateCourse(trainTerrain, {
    discipline: 'DH',
    seed: `${state.seed}:dh_course_base`,
    setterProfile: state.run1.setterProfile,
    runNumber: 1,
  });

  const results = [];
  const effortKeys = Object.keys(DH_TRAINING_EFFORTS);

  for (const entry of state.startList.entries) {
    const comp = state.competitors.get(entry.athleteId);
    if (!comp) continue;

    // Choose effort
    let chosenEffortId;
    if (comp.isPlayer) {
      chosenEffortId = playerEffort;
    } else if (aiEffortPolicy !== 'auto' && DH_TRAINING_EFFORTS[aiEffortPolicy]) {
      chosenEffortId = aiEffortPolicy;
    } else {
      const r = makeRand(`${sessionSeed}:effort:${comp.athleteId}`);
      // AI always completes at least 1 training run so the DH field is full; mixes efforts realistically
      chosenEffortId = sessionNumber === 1
        ? (r() < 0.35 ? 'cruise_learn' : r() < 0.80 ? 'test_gear' : 'push_lines')
        : (r() < 0.25 ? 'skip' : effortKeys[Math.floor(r() * effortKeys.length)]);
    }

    if (chosenEffortId === 'skip' || comp.injuredOut) {
      results.push({
        athleteId: comp.athleteId,
        name: comp.name,
        bibNumber: comp.bibNumber,
        effort: 'skip',
        status: 'DNS',
        timeSec: null,
        familiarityGained: 0,
        totalFamiliarityBonus: comp.dhFamiliarityBonus,
      });
      continue;
    }

    const effortSpec = DH_TRAINING_EFFORTS[chosenEffortId] || DH_TRAINING_EFFORTS.test_gear;
    const explicitWaxId = (comp.isPlayer && playerWaxId) || comp.waxId || null;
    const raceContext = { tier: state.tier, runNumber: 1 };
    const skiSnapshot = cloneJson(comp.ski);
    const conditionSnapshot = cloneJson(comp.athlete?.condition || null);
    const runSeed = `${sessionSeed}:run:${comp.athleteId}`;

    const { sim, built } = executeDeterministicBibRun({
      terrain: trainTerrain,
      coursePlan: trainCourse,
      weatherBundle: jury.effectiveWeather,
      competitor: comp,
      discipline: 'DH',
      bibNumber: comp.bibNumber,
      runStartOrder: comp.bibNumber,
      runNumber: 1,
      waxId: explicitWaxId,
      skiTechTier: comp.skiTechTier,
      preRunTactics: null,
      tacticsRisk: effortSpec.tactics.riskLevel,
      familiarityBonus: comp.dhFamiliarityBonus,
      raceContext,
      skiSnapshot,
      conditionSnapshot,
      seed: runSeed,
      recordTrace: false,
    });
    const waxId = explicitWaxId || built.waxReport?.waxId || sim.waxId || 'nf_universal';

    const post = applyPostRunEffects({
      competitor: comp,
      simResult: sim,
      discipline: 'DH',
      surface: jury.effectiveWeather.dominantSurface || 'hard_packed',
      isTraining: true,
      effortSpec,
      seed: runSeed,
      mutateAthletes: state.mutateAthletes,
    });

    // Re-tune edges after training if athlete/tech tunes between sessions
    if (state.mutateAthletes && comp.ski && (!comp.isPlayer || playerTuneAfter)) {
      const tuned = tuneSki(comp.ski, comp.skiTechTier);
      if (tuned && tuned !== comp.ski) Object.assign(comp.ski, tuned);
    }

    let familiarityGained = 0;
    if (sim.status === 'FINISHED') {
      comp.dhTrainingCompleted += 1;
      comp.dhEligible = true;
      // Diminishing returns on 2nd training session
      const decay = comp.dhTrainingCompleted === 1 ? 1.0 : 0.45;
      const before = comp.dhFamiliarityBonus;
      comp.dhFamiliarityBonus = round2(
        Math.min(MAX_DH_FAMILIARITY_BONUS, before + effortSpec.familiarityGain * decay)
      );
      familiarityGained = round2(comp.dhFamiliarityBonus - before);
      comp.dhTrainingTimes.push(round2(sim.timeSec));
    } else if (post.injuryReport && (post.injuryReport.injured || (post.injuryReport.recoveryDays ?? 0) > 0)) {
      comp.injuredOut = true;
      comp.dhEligible = false;
    }

    results.push({
      athleteId: comp.athleteId,
      name: comp.name,
      bibNumber: comp.bibNumber,
      isPlayer: comp.isPlayer,
      effort: effortSpec.id,
      status: sim.status,
      timeSec: sim.status === 'FINISHED' ? round2(sim.timeSec) : null,
      splits: sim.splits || [],
      dnf: sim.dnf || null,
      topSpeedKmh: sim.telemetrySummary?.maxSpeedKmh ?? null,
      waxMatch: built.waxReport?.waxMatch ?? null,
      familiarityGained,
      totalFamiliarityBonus: comp.dhFamiliarityBonus,
      fatigueDelta: post.fatigueDelta,
      injury: post.injuryReport,
      replaySpec: {
        sessionType: 'DH_TRAINING',
        sessionNumber,
        seed: runSeed,
        bibNumber: comp.bibNumber,
        runStartOrder: comp.bibNumber,
        runNumber: 1,
        waxId: explicitWaxId,
        skiTechTier: comp.skiTechTier,
        preRunTactics: null,
        tacticsRisk: effortSpec.tactics.riskLevel,
        raceContext,
        familiarityBonus: round2(comp.dhFamiliarityBonus - familiarityGained),
        skiSnapshot,
        conditionSnapshot,
      },
    });
  }

  // Rank training times for display
  const finishedTimes = results
    .filter((r) => r.status === 'FINISHED' && Number.isFinite(r.timeSec))
    .sort((a, b) => a.timeSec - b.timeSec);
  const fastest = finishedTimes[0]?.timeSec ?? null;
  finishedTimes.forEach((r, idx) => {
    r.trainingRank = idx + 1;
    r.gapSec = fastest != null ? round2(r.timeSec - fastest) : null;
  });

  const sessionSummary = {
    sessionNumber,
    cancelled: false,
    jury,
    reserveStartS,
    weather: jury.effectiveWeather,
    terrain: trainTerrain,
    coursePlan: trainCourse,
    fastestTimeSec: fastest,
    results,
  };
  state.dhTrainingSessions.push(sessionSummary);

  if (state.dhTrainingSessions.length >= state.dhTrainingPlanned) {
    state.phase = 'RUN1_READY';
  }
  return sessionSummary;
}

/**
 * Evaluates Run 1 FIS Jury decision, applies Reserve Start terrain slicing if ordered,
 * and generates the official Run 1 FIS gate course.
 */
export function prepareRun1(state) {
  if (state.cancelled) {
    return { canStart: false, cancelled: true, reason: state.cancellationReason };
  }

  // Enforce DH mandatory training rule: if DH and player skipped all training without calling runDhTrainingSession,
  // allow caller to advance to race day where anyone with dhEligible === false receives DNS.
  let jury = resolveJuryForSession({
    weather: state.run1.baseWeather,
    discipline: state.discipline,
    terrain: state.baseTerrain,
    venue: state.venueJson,
    runNumber: 1,
    sessionType: 'RACE',
    isNightRace: state.isNightRace,
    seed: `${state.seed}:r1:jury`,
  });

  // Optional deterministic test overrides
  if (state.forceJuryDecision && JURY_STATUS[state.forceJuryDecision]) {
    const forced = state.forceJuryDecision;
    const forcedReserveS = forced === JURY_STATUS.LOWERED_RESERVE_START
      ? Math.round((state.baseTerrain.stations?.[state.baseTerrain.stations.length - 1]?.s || 2200) * 0.22)
      : 0;
    jury = {
      ...jury,
      canStart: forced !== JURY_STATUS.CANCELLED,
      reserveStartS: forcedReserveS,
      finalDecision: {
        ...jury.finalDecision,
        status: forced,
        reserveStartS: forcedReserveS,
        headline: `FIS Jury (forced): ${forced}`,
      },
    };
  } else if (state.skipJuryCancel && !jury.canStart) {
    jury = {
      ...jury,
      canStart: true,
      finalDecision: {
        ...jury.finalDecision,
        status: JURY_STATUS.GREEN_LIGHT,
        headline: `FIS Jury: Green light for ${state.discipline} Run 1.`,
      },
    };
  }

  state.run1.jury = jury;
  state.run1.weather = jury.effectiveWeather;

  if (!jury.canStart) {
    state.cancelled = true;
    state.cancellationReason = jury.finalDecision.headline;
    state.phase = 'CANCELLED';
    return { canStart: false, cancelled: true, jury };
  }

  const { venueJson: r1Venue, reserveStartS } = buildReserveStartVenue(
    state.venueJson,
    state.courseId,
    jury.reserveStartS
  );
  state.run1.reserveStartS = reserveStartS;
  state.run1.terrain = reserveStartS > 0
    ? loadCourseTerrain(r1Venue, state.courseId)
    : state.baseTerrain;
  state.run1.coursePlan = generateCourse(state.run1.terrain, {
    discipline: state.discipline,
    seed: `${state.seed}:course:r1`,
    setterProfile: state.run1.setterProfile,
    runNumber: 1,
  });

  state.run1.nextIndex = 0;
  state.run1.results = [];
  state.phase = 'RUN1_ACTIVE';

  return {
    canStart: true,
    cancelled: false,
    jury,
    reserveStartS,
    weather: state.run1.weather,
    coursePlan: state.run1.coursePlan,
  };
}

/**
 * Steps Run 1 forward by `count` bibs (ideal for chunked Mobile WebView updates).
 * Pass `stopBeforePlayer: true` to fast-sim up to the player's bib, then let the UI run the player live.
 */
export function stepRun1Next(state, {
  count = 1,
  stopBeforePlayer = false,
  playerConfig = null, // { waxId, preRunTactics, skiTechTier }
} = {}) {
  if (state.phase === 'RUN1_READY' || (state.phase === 'DH_TRAINING' && !state.run1.coursePlan)) {
    const prep = prepareRun1(state);
    if (!prep.canStart) return { done: true, cancelled: true, newlySimulated: [] };
  }
  if (state.phase !== 'RUN1_ACTIVE') {
    return { done: true, cancelled: state.cancelled, newlySimulated: [] };
  }

  const entries = state.startList.entries;
  const newlySimulated = [];
  let stepped = 0;

  while (state.run1.nextIndex < entries.length && stepped < count) {
    const entry = entries[state.run1.nextIndex];
    const comp = state.competitors.get(entry.athleteId);

    if (stopBeforePlayer && comp?.isPlayer) {
      break;
    }

    state.run1.nextIndex += 1;
    stepped += 1;

    // Check DH mandatory training eligibility & injury status
    if (!comp || comp.injuredOut || (state.isDh && !comp.dhEligible)) {
      const dnsReason = comp?.injuredOut
        ? 'INJURED_DNS'
        : 'DH_NO_TRAINING_RUN_DNS';
      const dnsRecord = {
        athleteId: entry.athleteId,
        name: entry.name,
        country: entry.country,
        bibNumber: entry.bibNumber,
        seedGroup: entry.seedGroup,
        isPlayer: Boolean(comp?.isPlayer),
        fisPoints: entry.fisPoints,
        status: 'DNS',
        dnsReason,
        timeSec: null,
        splits: [],
        dnf: null,
        replaySpec: null,
      };
      state.run1.results.push(dnsRecord);
      newlySimulated.push(dnsRecord);
      continue;
    }

    const explicitWaxId = (comp.isPlayer && playerConfig?.waxId) || comp.waxId || null;
    const explicitTactics = (comp.isPlayer && playerConfig?.preRunTactics) || comp.preRunTactics || null;
    const skiTechTier = (comp.isPlayer && playerConfig?.skiTechTier) || comp.skiTechTier;
    const raceContext = { tier: state.tier, runNumber: 1 };

    const skiSnapshot = cloneJson(comp.ski);
    const conditionSnapshot = cloneJson(comp.athlete?.condition || null);
    const runSeed = `${state.seed}:r1:run:${comp.athleteId}`;

    const { sim, built } = executeDeterministicBibRun({
      terrain: state.run1.terrain,
      coursePlan: state.run1.coursePlan,
      weatherBundle: state.run1.weather,
      competitor: comp,
      discipline: state.discipline,
      bibNumber: entry.bibNumber,
      runStartOrder: entry.bibNumber,
      runNumber: 1,
      waxId: explicitWaxId,
      skiTechTier,
      preRunTactics: explicitTactics,
      tacticsRisk: null,
      familiarityBonus: state.isDh ? comp.dhFamiliarityBonus : 0,
      raceContext,
      skiSnapshot,
      conditionSnapshot,
      seed: runSeed,
      recordTrace: false,
    });
    const waxId = explicitWaxId || built.waxReport?.waxId || sim.waxId || 'nf_universal';
    const waxCost = built.waxReport?.costEur ?? sim.waxCostEur ?? (getWaxById(waxId)?.costPerRunEur ?? 15);
    comp.waxSpentEur += waxCost;

    const post = applyPostRunEffects({
      competitor: comp,
      simResult: sim,
      discipline: state.discipline,
      surface: state.run1.weather.dominantSurface || 'hard_packed',
      isTraining: false,
      seed: runSeed,
      mutateAthletes: state.mutateAthletes,
    });

    const record = {
      athleteId: comp.athleteId,
      name: comp.name,
      country: comp.country,
      bibNumber: entry.bibNumber,
      seedGroup: entry.seedGroup,
      isPlayer: comp.isPlayer,
      fisPoints: entry.fisPoints,
      status: sim.status === 'FINISHED' ? 'FINISHED' : 'DNF1',
      timeSec: sim.status === 'FINISHED' ? round2(sim.timeSec) : null,
      splits: sim.splits || [],
      dnf: sim.dnf || null,
      topSpeedKmh: sim.telemetrySummary?.maxSpeedKmh ?? null,
      avgSpeedKmh: sim.telemetrySummary?.avgSpeedKmh ?? null,
      longestJumpM: sim.telemetrySummary?.longestJumpM ?? 0,
      waxId,
      waxMatch: built.waxReport?.waxMatch ?? null,
      autonomyOverride: built.autonomyReport?.overrideTriggered ?? false,
      familiarityBonus: state.isDh ? comp.dhFamiliarityBonus : 0,
      fatigueDelta: post.fatigueDelta,
      injury: post.injuryReport,
      replaySpec: {
        sessionType: 'RACE',
        runNumber: 1,
        seed: runSeed,
        bibNumber: entry.bibNumber,
        runStartOrder: entry.bibNumber,
        waxId: explicitWaxId,
        skiTechTier,
        preRunTactics: explicitTactics,
        tacticsRisk: null,
        raceContext,
        familiarityBonus: state.isDh ? comp.dhFamiliarityBonus : 0,
        skiSnapshot,
        conditionSnapshot,
      },
    };

    state.run1.results.push(record);
    newlySimulated.push(record);
  }

  const run1Complete = state.run1.nextIndex >= entries.length;
  if (run1Complete) {
    state.phase = state.isTwoRun ? 'RUN2_READY' : 'READY_TO_FINALIZE';
  }

  return {
    done: run1Complete,
    cancelled: false,
    nextBib: entries[state.run1.nextIndex]?.bibNumber ?? null,
    waitingOnPlayer:
      !run1Complete &&
      stopBeforePlayer &&
      state.competitors.get(entries[state.run1.nextIndex]?.athleteId)?.isPlayer === true,
    completedCount: state.run1.nextIndex,
    totalCount: entries.length,
    newlySimulated,
  };
}

/**
 * Prepares Run 2 for Technical events (SL / GS):
 * - Builds Reverse-30 start list (+ ties for 30th)
 * - Evolves weather via Step 2 `evolveWeatherToRun2`
 * - Runs Run 2 FIS Jury inspection
 * - Generates a fresh Run 2 course set with a new setter profile
 */
export function prepareRun2(state) {
  if (!state.isTwoRun) {
    throw new Error(`Run 2 is only valid for Technical disciplines (SL/GS), got ${state.discipline}.`);
  }
  if (state.cancelled) {
    return { canStart: false, cancelled: true, reason: state.cancellationReason };
  }

  const startListMeta = buildRun2StartList(state.run1.results, state.run2Format ? { run2Format: state.run2Format } : undefined);
  state.run2.startListMeta = startListMeta;

  // Evolve Run 1 weather -> Run 2 weather
  const evolvedWeather = evolveWeatherToRun2(state.run1.weather, {
    seed: `${state.seed}:weather:r2`,
    hoursLater: 3.0,
    discipline: state.discipline,
    isNightRace: state.isNightRace,
  });

  let jury = resolveJuryForSession({
    weather: evolvedWeather,
    discipline: state.discipline,
    terrain: state.baseTerrain,
    venue: state.venueJson,
    runNumber: 2,
    sessionType: 'RACE',
    isNightRace: state.isNightRace,
    seed: `${state.seed}:r2:jury`,
  });

  if (state.forceJuryDecision && JURY_STATUS[state.forceJuryDecision]) {
    const f = state.forceJuryDecision;
    const rS = f === JURY_STATUS.LOWERED_RESERVE_START ? Math.round((state.baseTerrain.stations?.[state.baseTerrain.stations.length - 1]?.s || 1500) * 0.22) : 0;
    jury = { ...jury, canStart: f !== JURY_STATUS.CANCELLED, reserveStartS: rS, finalDecision: { ...jury.finalDecision, status: f, reserveStartS: rS } };
  } else if (state.skipJuryCancel && !jury.canStart) {
    jury = { ...jury, canStart: true, finalDecision: { ...jury.finalDecision, status: JURY_STATUS.GREEN_LIGHT, headline: `FIS Jury: Green light for ${state.discipline} Run 2.` } };
  }

  state.run2.jury = jury;
  state.run2.weather = jury.effectiveWeather;

  if (!jury.canStart) {
    // FIS ICR: if Run 2 of a 2-run event cannot be held, the race is cancelled (no 1-run WC SL/GS)
    state.cancelled = true;
    state.cancellationReason = jury.finalDecision.headline;
    state.phase = 'CANCELLED';
    return { canStart: false, cancelled: true, jury, startListMeta };
  }

  // Reserve start for Run 2 (or inherit Run 1 lowered start if still needed)
  const effectiveReserveS = Math.max(state.run1.reserveStartS, jury.reserveStartS);
  const { venueJson: r2Venue, reserveStartS } = buildReserveStartVenue(
    state.venueJson,
    state.courseId,
    effectiveReserveS
  );
  state.run2.reserveStartS = reserveStartS;
  state.run2.terrain = reserveStartS > 0
    ? loadCourseTerrain(r2Venue, state.courseId)
    : state.baseTerrain;

  // New Run 2 course set by a different setter!
  state.run2.coursePlan = generateCourse(state.run2.terrain, {
    discipline: state.discipline,
    seed: `${state.seed}:course:r2`,
    setterProfile: state.run2.setterProfile,
    runNumber: 2,
  });

  state.run2.nextIndex = 0;
  state.run2.results = [];
  state.phase = 'RUN2_ACTIVE';

  return {
    canStart: true,
    cancelled: false,
    jury,
    reserveStartS,
    weather: state.run2.weather,
    coursePlan: state.run2.coursePlan,
    startListMeta,
  };
}

/**
 * Steps Run 2 forward by `count` starters in official Reverse-30 order.
 * Supports `stopBeforePlayer` and `stopBeforeFinalN` (e.g. "Watch Final 5" podium drama!).
 */
export function stepRun2Next(state, {
  count = 1,
  stopBeforePlayer = false,
  stopBeforeFinalN = 0,
  playerConfig = null,
} = {}) {
  if (!state.isTwoRun) {
    return { done: true, cancelled: state.cancelled, newlySimulated: [] };
  }
  if (state.phase === 'RUN2_READY') {
    const prep = prepareRun2(state);
    if (!prep.canStart) return { done: true, cancelled: true, newlySimulated: [] };
  }
  if (state.phase !== 'RUN2_ACTIVE') {
    return { done: true, cancelled: state.cancelled, newlySimulated: [] };
  }

  const startList = state.run2.startListMeta.startList;
  const total = startList.length;
  const finalNIndex = stopBeforeFinalN > 0 ? Math.max(0, total - stopBeforeFinalN) : total + 1;
  const newlySimulated = [];
  let stepped = 0;

  while (state.run2.nextIndex < total && stepped < count) {
    if (stopBeforeFinalN > 0 && state.run2.nextIndex >= finalNIndex) {
      break;
    }
    const r1Entry = startList[state.run2.nextIndex];
    const comp = state.competitors.get(r1Entry.athleteId);

    if (stopBeforePlayer && comp?.isPlayer) {
      break;
    }

    state.run2.nextIndex += 1;
    stepped += 1;

    // Re-tune edges between runs if athlete has a ski tech (club/national/WC)
    if (state.mutateAthletes && comp?.ski && comp.skiTechTier !== 'self_tuned') {
      const tuned = tuneSki(comp.ski, comp.skiTechTier);
      if (tuned && tuned !== comp.ski) Object.assign(comp.ski, tuned);
    }

    const explicitWaxId = (comp.isPlayer && playerConfig?.waxId) || comp.waxId || null;
    const explicitTactics = (comp.isPlayer && playerConfig?.preRunTactics) || comp.preRunTactics || null;
    const skiTechTier = (comp.isPlayer && playerConfig?.skiTechTier) || comp.skiTechTier;
    const raceContext = { tier: state.tier, runNumber: 2, run1Rank: r1Entry.run1Rank };

    const skiSnapshot = cloneJson(comp.ski);
    const conditionSnapshot = cloneJson(comp.athlete?.condition || null);
    const runSeed = `${state.seed}:r2:run:${comp.athleteId}`;

    const { sim, built } = executeDeterministicBibRun({
      terrain: state.run2.terrain,
      coursePlan: state.run2.coursePlan,
      weatherBundle: state.run2.weather,
      competitor: comp,
      discipline: state.discipline,
      bibNumber: r1Entry.bibNumber,
      runStartOrder: r1Entry.run2StartOrder,
      runNumber: 2,
      waxId: explicitWaxId,
      skiTechTier,
      preRunTactics: explicitTactics,
      tacticsRisk: null,
      familiarityBonus: 0,
      raceContext,
      skiSnapshot,
      conditionSnapshot,
      seed: runSeed,
      recordTrace: false,
    });
    const waxId = explicitWaxId || built.waxReport?.waxId || sim.waxId || 'nf_universal';
    const waxCost = built.waxReport?.costEur ?? sim.waxCostEur ?? (getWaxById(waxId)?.costPerRunEur ?? 15);
    comp.waxSpentEur += waxCost;

    const post = applyPostRunEffects({
      competitor: comp,
      simResult: sim,
      discipline: state.discipline,
      surface: state.run2.weather.dominantSurface || 'hard_packed',
      isTraining: false,
      seed: runSeed,
      mutateAthletes: state.mutateAthletes,
    });

    const run2TimeSec = sim.status === 'FINISHED' ? round2(sim.timeSec) : null;
    const combinedTimeSec = sim.status === 'FINISHED'
      ? round2(r1Entry.run1TimeSec + run2TimeSec)
      : null;

    const record = {
      athleteId: comp.athleteId,
      name: comp.name,
      country: comp.country,
      bibNumber: r1Entry.bibNumber,
      run1Rank: r1Entry.run1Rank,
      run1TimeSec: r1Entry.run1TimeSec,
      run2StartOrder: r1Entry.run2StartOrder,
      isPlayer: comp.isPlayer,
      fisPoints: r1Entry.fisPoints,
      status: sim.status === 'FINISHED' ? 'FINISHED' : 'DNF2',
      run2TimeSec,
      timeSec: combinedTimeSec,
      splits: sim.splits || [],
      dnf: sim.dnf || null,
      topSpeedKmh: sim.telemetrySummary?.maxSpeedKmh ?? null,
      waxId,
      waxMatch: built.waxReport?.waxMatch ?? null,
      fatigueDelta: post.fatigueDelta,
      injury: post.injuryReport,
      replaySpec: {
        sessionType: 'RACE',
        runNumber: 2,
        seed: runSeed,
        bibNumber: r1Entry.bibNumber,
        runStartOrder: r1Entry.run2StartOrder,
        waxId: explicitWaxId,
        skiTechTier,
        preRunTactics: explicitTactics,
        tacticsRisk: null,
        raceContext,
        familiarityBonus: 0,
        skiSnapshot,
        conditionSnapshot,
      },
    };

    state.run2.results.push(record);
    newlySimulated.push(record);
  }

  const run2Complete = state.run2.nextIndex >= total;
  if (run2Complete) {
    state.phase = 'READY_TO_FINALIZE';
  }

  return {
    done: run2Complete,
    cancelled: false,
    completedCount: state.run2.nextIndex,
    totalCount: total,
    waitingOnPlayer:
      !run2Complete &&
      stopBeforePlayer &&
      state.competitors.get(startList[state.run2.nextIndex]?.athleteId)?.isPlayer === true,
    waitingOnFinalN:
      !run2Complete &&
      stopBeforeFinalN > 0 &&
      state.run2.nextIndex >= finalNIndex,
    newlySimulated,
  };
}

/**
 * Finalizes official FIS standings, Race Points, Penalty, WC/COC Cup Points (8% rule),
 * career stat counters, and EUR Prize/Expense financial settlement.
 */
export function finalizeRaceWeekend(state) {
  if (state.cancelled) {
    state.phase = 'CANCELLED';
    return {
      cancelled: true,
      cancellationReason: state.cancellationReason,
      officialResults: null,
      financesByAthlete: {},
    };
  }

  let rawEntries = [];
  if (!state.isTwoRun) {
    rawEntries = state.run1.results.map((r) => ({
      ...r,
      run1TimeSec: r.timeSec,
      run2TimeSec: null,
      athlete: state.competitors.get(r.athleteId)?.athlete,
    }));
  } else {
    const r2ById = new Map(state.run2.results.map((r) => [r.athleteId, r]));
    const dnqIds = new Set((state.run2.startListMeta?.dnq || []).map((d) => d.athleteId));

    rawEntries = state.run1.results.map((r1) => {
      const comp = state.competitors.get(r1.athleteId);
      const r2 = r2ById.get(r1.athleteId);
      if (r2) {
        return {
          athleteId: r1.athleteId,
          name: r1.name,
          country: r1.country,
          bibNumber: r1.bibNumber,
          seedGroup: r1.seedGroup,
          isPlayer: r1.isPlayer,
          fisPoints: r1.fisPoints,
          status: r2.status,
          run1Rank: r2.run1Rank,
          run1TimeSec: r1.timeSec,
          run2StartOrder: r2.run2StartOrder,
          run2TimeSec: r2.run2TimeSec,
          timeSec: r2.timeSec,
          run1Splits: r1.splits,
          splits: r2.splits,
          dnf: r2.dnf,
          run1ReplaySpec: r1.replaySpec,
          run2ReplaySpec: r2.replaySpec,
          replaySpec: r2.replaySpec,
          athlete: comp?.athlete,
        };
      }
      const status = dnqIds.has(r1.athleteId) ? 'DNQ' : r1.status;
      return {
        ...r1,
        status,
        run1TimeSec: r1.timeSec,
        run2TimeSec: null,
        timeSec: null,
        run1ReplaySpec: r1.replaySpec,
        run2ReplaySpec: null,
        athlete: comp?.athlete,
      };
    });
  }

  const official = scoreOfficialRaceResults({
    entries: rawEntries,
    discipline: state.discipline,
    tier: state.tier,
    prizeMultiplier: state.prizeMultiplier,
  });

  // Settle race-day economy & update athlete career stats
  const financesByAthlete = {};
  for (const row of official.standings) {
    const comp = state.competitors.get(row.athleteId);
    const athlete = comp?.athlete;
    const didStart = row.status !== 'DNS';
    const ledger = settleRaceFinances({
      athlete,
      tier: state.tier,
      rank: row.rank,
      tieCount: row.tieCount || 1,
      prizeMultiplier: state.prizeMultiplier,
      waxCostEur: comp?.waxSpentEur ?? 0,
      skiTechTier: comp?.skiTechTier ?? 'self_tuned',
      trainingRunsCount: comp?.dhTrainingCompleted ?? 0,
      didStart,
      applyToAthlete: state.mutateAthletes,
    });
    financesByAthlete[row.athleteId] = ledger;
    row.financeLedger = ledger;

    if (state.mutateAthletes && athlete?.fis) {
      if (didStart) {
        athlete.fis.careerStarts = (athlete.fis.careerStarts || 0) + 1;
      }
      if (row.status === 'FINISHED') {
        if (row.rank === 1) athlete.fis.careerWins = (athlete.fis.careerWins || 0) + 1;
        if (row.rank != null && row.rank <= 3) {
          athlete.fis.careerPodiums = (athlete.fis.careerPodiums || 0) + 1;
        }
        if (row.wcPoints > 0 && athlete.fis.wcPoints) {
          athlete.fis.wcPoints[state.discipline] = (athlete.fis.wcPoints[state.discipline] || 0) + row.wcPoints;
          athlete.fis.wcPoints.overall = (athlete.fis.wcPoints.overall || 0) + row.wcPoints;
        }
      } else if (row.status === 'DNF1' || row.status === 'DNF2') {
        athlete.fis.careerDnfs = (athlete.fis.careerDnfs || 0) + 1;
      }
    }

    // Strip heavy circular athlete reference from standing row to keep result payloads clean
    delete row.athlete;
  }

  state.officialResults = official;
  state.financesByAthlete = financesByAthlete;
  state.playerFinanceLedger = state.playerAthleteId
    ? financesByAthlete[state.playerAthleteId] || null
    : null;
  state.phase = 'OFFICIAL';

  return {
    cancelled: false,
    discipline: state.discipline,
    tier: state.tier,
    venueId: state.venueJson?.id,
    courseId: state.courseId,
    isTwoRun: state.isTwoRun,
    juryRun1: state.run1.jury,
    juryRun2: state.run2?.jury ?? null,
    reserveStartRun1S: state.run1.reserveStartS,
    reserveStartRun2S: state.run2?.reserveStartS ?? 0,
    dhTrainingSessions: state.dhTrainingSessions.map((s) => ({
      sessionNumber: s.sessionNumber,
      cancelled: s.cancelled,
      fastestTimeSec: s.fastestTimeSec ?? null,
      juryStatus: s.jury?.finalDecision?.status,
    })),
    officialResults: official,
    financesByAthlete,
    playerFinanceLedger: state.playerFinanceLedger,
  };
}

/**
 * Zero-RAM-bloat on-demand 2D replay generator!
 * Re-simulates any skier's exact Run 1, Run 2, or DH Training run with `recordTrace: true`
 * using their saved deterministic `replaySpec` (seed + ski snapshot + weather + course).
 */
export function replayRunFromState(state, {
  athleteId,
  runNumber = 1, // 1 or 2
  sessionType = 'RACE', // 'RACE' | 'DH_TRAINING'
  trainingSessionNumber = 1,
  traceHz = 5,
}) {
  const comp = state.competitors.get(athleteId);
  if (!comp) {
    throw new Error(`Competitor ${athleteId} not found in race weekend state.`);
  }

  let record = null;
  let terrain = null;
  let coursePlan = null;
  let weatherBundle = null;

  if (sessionType === 'DH_TRAINING') {
    const sess = state.dhTrainingSessions.find((s) => s.sessionNumber === trainingSessionNumber);
    if (!sess || sess.cancelled) throw new Error(`DH Training session ${trainingSessionNumber} unavailable.`);
    record = sess.results.find((r) => r.athleteId === athleteId);
    terrain = sess.terrain;
    coursePlan = sess.coursePlan;
    weatherBundle = sess.weather;
  } else if (runNumber === 2) {
    record = state.run2?.results.find((r) => r.athleteId === athleteId);
    terrain = state.run2?.terrain;
    coursePlan = state.run2?.coursePlan;
    weatherBundle = state.run2?.weather;
  } else {
    record = state.run1.results.find((r) => r.athleteId === athleteId);
    terrain = state.run1.terrain;
    coursePlan = state.run1.coursePlan;
    weatherBundle = state.run1.weather;
  }

  if (!record || !record.replaySpec) {
    throw new Error(`No replayable run found for ${athleteId} (${sessionType} run ${runNumber}).`);
  }

  const spec = record.replaySpec;
  const { sim, built, raceConditions } = executeDeterministicBibRun({
    terrain,
    coursePlan,
    weatherBundle,
    competitor: comp,
    discipline: state.discipline,
    bibNumber: spec.bibNumber,
    runStartOrder: spec.runStartOrder,
    runNumber: spec.runNumber,
    waxId: spec.waxId,
    skiTechTier: spec.skiTechTier,
    preRunTactics: spec.preRunTactics,
    tacticsRisk: spec.tacticsRisk ?? null,
    raceContext: spec.raceContext ?? null,
    familiarityBonus: spec.familiarityBonus,
    skiSnapshot: spec.skiSnapshot,
    conditionSnapshot: spec.conditionSnapshot || null,
    seed: spec.seed,
    recordTrace: true,
    traceHz,
  });

  return {
    athleteId,
    name: comp.name,
    bibNumber: spec.bibNumber,
    runNumber: spec.runNumber,
    sessionType,
    terrain,
    coursePlan,
    weather: weatherBundle,
    raceConditions,
    simResult: sim,
    waxReport: built.waxReport,
    autonomyReport: built.autonomyReport,
  };
}

/**
 * Convenience synchronous one-shot runner for tests, benchmarks, and Step 5 Career Mode.
 */
export function simulateRaceWeekend(config) {
  const {
    playerDhTrainingEffort = 'test_gear',
    playerRun1Config = null,
    playerRun2Config = null,
  } = config;

  const state = createRaceWeekend(config);

  // Run DH training sessions if DH
  if (state.isDh && state.dhTrainingPlanned > 0) {
    for (let i = 0; i < state.dhTrainingPlanned; i++) {
      if (state.cancelled) break;
      const effort = Array.isArray(playerDhTrainingEffort)
        ? (playerDhTrainingEffort[i] ?? 'test_gear')
        : playerDhTrainingEffort;
      runDhTrainingSession(state, { playerEffort: effort });
    }
  }

  if (!state.cancelled) {
    const prep1 = prepareRun1(state);
    if (prep1.canStart) {
      stepRun1Next(state, {
        count: state.startList.entries.length,
        playerConfig: playerRun1Config,
      });
    }
  }

  if (!state.cancelled && state.isTwoRun) {
    const prep2 = prepareRun2(state);
    if (prep2.canStart) {
      stepRun2Next(state, {
        count: state.run2.startListMeta.startList.length,
        playerConfig: playerRun2Config || playerRun1Config,
      });
    }
  }

  const summary = finalizeRaceWeekend(state);
  return { state, summary };
}
