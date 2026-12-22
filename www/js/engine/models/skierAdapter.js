/**
 * alpine-sim — Physics Adapter v2.0 (Step 4B.2)
 *
 * Maps Athlete v2.0 (7 Intrinsic ratings, 13-Value Alpine Nature + Tier,
 * 4 Hidden Career DNA ratings, 14 Extrinsic ratings + massKg + 4 Discipline Craft,
 * Condition + crashYips, 4-Zone Permanent Wear), Equipment, Fluoro-Free Wax,
 * Ski Tech, Weather, and Pre-Run Tactics strictly into Step 1's locked 10
 * `physicalSkier.skills` levers.
 *
 * Implements v2.0 Synergies:
 *  1. Body-to-Ski Stiffness Match (massKg + legStrength vs ski stiffness)
 *  2. Serviceman / Gear Feel ROI (carvingEdgeFeel + courseLineIQ scaling)
 *  3. Snow Mastery as Surface Retention Multipliers (iceGrip, softSlushFeel, rutRoughHandling)
 *  4. Alpine Nature autonomous tactical & mental overrides + crashYips + bigStageNerve
 *  5. Start push folded cleanly into legStrength + fiberBias
 *
 * Pure headless ES Module (zero DOM dependencies).
 */

import { createRng } from '../physics/prng.js';
import { getHealthyMassBounds, getNatureModifiers } from './athlete.js';
import {
  SUIT_TIER_SPECS,
  computeWaxMatch,
  createSkiPair,
  getRecommendedDin,
} from './equipment.js';

const LINE_CHOICES = Object.freeze(['round', 'balanced', 'tight']);

function clamp(v, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function roundTo(v, decimals = 3) {
  const p = 10 ** decimals;
  return Math.round(v * p) / p;
}

/**
 * Converts a 1–99 RPG rating to Step 1's normalized [0.10, 1.00] scale.
 */
export function ratingToUnit(rating) {
  return 0.10 + ((clamp(rating, 1, 99) - 1) / 98) * 0.90;
}

function makeRng(seed) {
  const raw = createRng(seed);
  const next =
    typeof raw === 'function'
      ? () => raw()
      : typeof raw?.next === 'function'
        ? () => raw.next()
        : () => raw.random();
  return {
    next,
    gaussian(mean = 0, sd = 1) {
      const u1 = Math.max(1e-12, next());
      const u2 = next();
      const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      return mean + z * sd;
    },
    int(min, max) {
      return Math.floor(min + next() * (max - min + 1));
    },
  };
}

/**
 * Infers snow surface weights (ice vs soft/slush vs rut severity)
 * from Step 1 `raceConditions` and optional Step 2 weather metadata.
 */
export function analyzeSnowProfile(raceConditions = {}, weatherMeta = {}) {
  const surface = String(
    raceConditions.surfaceOverride || weatherMeta.dominantSurface || 'hard_packed'
  ).toLowerCase();
  const snowTempC = Number(raceConditions.snowTempC ?? -5);
  const moisture = Number.isFinite(weatherMeta.snowMoisture)
    ? clamp(weatherMeta.snowMoisture, 0, 1)
    : snowTempC > -1.5
      ? 0.78
      : snowTempC > -4.5
        ? 0.42
        : 0.20;
  const bibNumber = Math.max(1, Number(raceConditions.bibNumber ?? 1));
  const rutMult = clamp(raceConditions.rutMultiplier ?? 1.0, 0.4, 3.0);

  let iceWeight = 0.35;
  let slushWeight = 0.25;

  if (surface.includes('ice') || surface.includes('icy')) {
    iceWeight = 0.92;
    slushWeight = 0.08;
  } else if (
    surface.includes('slush') ||
    surface.includes('soft') ||
    surface.includes('spring') ||
    surface.includes('wet')
  ) {
    iceWeight = 0.10;
    slushWeight = 0.92;
  } else if (surface.includes('fresh') || surface.includes('powder')) {
    iceWeight = 0.18;
    slushWeight = 0.70;
  } else {
    iceWeight = clamp(0.45 + (-snowTempC - 4) * 0.045 - moisture * 0.25, 0.12, 0.88);
    slushWeight = clamp(0.18 + moisture * 0.72 + Math.max(0, snowTempC + 3) * 0.06, 0.10, 0.90);
  }

  const rutSeverity = clamp(((bibNumber - 1) / 50) * rutMult, 0, 1.8);
  const rutWeight = roundTo(clamp(0.14 + rutSeverity * 0.62, 0.14, 1.0), 3);

  return {
    surface,
    snowTempC,
    snowMoisture: roundTo(moisture, 2),
    iceWeight: roundTo(iceWeight, 3),
    slushWeight: roundTo(slushWeight, 3),
    rutSeverity: roundTo(rutSeverity, 3),
    rutWeight,
  };
}

/**
 * Synergy 1: Body-to-Ski Stiffness Match.
 * Compares athlete flex-force (derived from massKg + legStrength) against ski stiffness.
 *  - Sweet spot: full grip & energy transfer
 *  - Too stiff:  cannot bend the ski into the arc -> carving penalty + edge-catch/balance risk
 *  - Too soft:   chatter & washout on ice/hardpack at speed
 */
export function evaluateSkiStiffnessMatch({
  massKg,
  legStrength,
  gender = 'M',
  skiStiffness = 0.75,
  discipline = 'GS',
  snowProfile = { iceWeight: 0.45 },
}) {
  const isW = gender === 'W';
  const refMinMass = isW ? 52 : 64;
  const refSpanMass = isW ? 30 : 38;
  const massNorm = clamp((massKg - refMinMass) / refSpanMass, 0, 1);
  const legNorm = ratingToUnit(legStrength);

  // Athlete's optimal bendable ski stiffness in [0.38, 0.96]
  const flexForce = roundTo(clamp(0.38 + massNorm * 0.34 + legNorm * 0.24, 0.35, 0.98), 3);
  const stiff = clamp(skiStiffness, 0.25, 1.0);
  const diff = roundTo(stiff - flexForce, 3); // positive = ski too stiff; negative = ski too soft

  const sweetBand = 0.08;
  const speedWeight = discipline === 'DH' ? 1.25 : discipline === 'SG' ? 1.10 : discipline === 'GS' ? 0.95 : 0.80;
  const iceFactor = 0.65 + (snowProfile?.iceWeight ?? 0.45) * 0.65;

  let status = 'sweet_spot';
  let carvingDelta = 0;
  let balanceDelta = 0;
  let glidingDelta = 0;

  if (Math.abs(diff) <= sweetBand) {
    const closeness = 1 - Math.abs(diff) / sweetBand;
    carvingDelta = 0.014 * closeness;
    balanceDelta = 0.008 * closeness;
    glidingDelta = 0.006 * closeness;
  } else if (diff > sweetBand) {
    status = 'too_stiff';
    const excess = clamp(diff - sweetBand, 0, 0.45);
    carvingDelta = -excess * 0.28;
    balanceDelta = -excess * 0.24; // higher edge-catch / hook risk in Step 1 physics
    glidingDelta = -excess * 0.04;
  } else {
    status = 'too_soft';
    const deficit = clamp(-diff - sweetBand, 0, 0.45);
    carvingDelta = -deficit * 0.22 * iceFactor * speedWeight;
    balanceDelta = -deficit * 0.14 * iceFactor;
    glidingDelta = -deficit * 0.12 * speedWeight;
  }

  return {
    flexForce,
    skiStiffness: roundTo(stiff, 3),
    mismatch: diff,
    status,
    carvingDelta: roundTo(carvingDelta, 4),
    balanceDelta: roundTo(balanceDelta, 4),
    glidingDelta: roundTo(glidingDelta, 4),
  };
}

/**
 * Synergy 2: Serviceman / Gear Feel ROI.
 * Scales serviceman tuning gains off `carvingEdgeFeel` (+ `courseLineIQ`):
 *  - Raw skiers extract partial ROI from WC servicemen
 *  - Elite-feel skiers unlock 100% of WC serviceman gains AND suffer sharper drops on dull self-tuned skis
 */
export function evaluateServicemanFeelRoi({
  skiTechTier = 'club_tech',
  carvingEdgeFeel = 60,
  courseLineIQ = 60,
  edgeSharpness = 0.80,
}) {
  const feelUnit = roundTo(
    clamp(ratingToUnit(carvingEdgeFeel) * 0.72 + ratingToUnit(courseLineIQ) * 0.28, 0.10, 1.00),
    3
  );

  // Extraction ratio [0.45 .. 1.00]: raw skiers (~0.30 feel) extract ~62%, elite (~0.95) unlock ~97-100%
  const extractionRatio = roundTo(0.45 + 0.55 * feelUnit, 3);

  let carvingDelta = 0;
  let edgeEffectiveDelta = 0;
  let waxPrecisionBonus = 0;

  if (skiTechTier === 'dedicated_wc_serviceman') {
    carvingDelta = +0.034 * extractionRatio;
    edgeEffectiveDelta = +0.045 * extractionRatio;
    waxPrecisionBonus = +0.020 * extractionRatio;
  } else if (skiTechTier === 'national_pool_tech') {
    carvingDelta = +0.016 * extractionRatio;
    edgeEffectiveDelta = +0.022 * extractionRatio;
    waxPrecisionBonus = +0.008 * extractionRatio;
  } else if (skiTechTier === 'club_tech') {
    carvingDelta = -0.004 * feelUnit;
    edgeEffectiveDelta = -0.006 * feelUnit;
  } else {
    // self_tuned: elite-feel skiers lose noticeably more feel & edge precision on dull hand-tuned skis
    const dullness = clamp(1.05 - edgeSharpness, 0.05, 0.75);
    carvingDelta = -(0.010 + 0.032 * feelUnit + dullness * 0.022 * feelUnit);
    edgeEffectiveDelta = -(0.015 + 0.045 * feelUnit);
  }

  return {
    skiTechTier,
    feelUnit,
    extractionRatio,
    carvingDelta: roundTo(carvingDelta, 4),
    edgeEffectiveDelta: roundTo(edgeEffectiveDelta, 4),
    waxPrecisionBonus: roundTo(waxPrecisionBonus, 4),
  };
}

/**
 * Computes autonomous tactical overrides ("Your Character, Their Decision").
 * Driven by v2.0 `riskAppetite`, effective `speedNerve` (after `crashYips`),
 * hard-locked Alpine `nature` + `natureTier`, `raceComposure`, `bigStageNerve`,
 * acute fatigue, and race pressure.
 */
function resolveAutonomousTactics({
  athlete,
  discipline = 'GS',
  preRunTactics = {},
  raceConditions = {},
  raceContext = {},
  effectiveSpeedNerve = 60,
  natureMods,
}) {
  const i = athlete.intrinsic;
  const e = athlete.extrinsic;
  const cond = athlete.condition || {};

  const planned = {
    riskLevel: clamp(preRunTactics.riskLevel ?? 0.55, 0, 1),
    lineChoice: LINE_CHOICES.includes(preRunTactics.lineChoice)
      ? preRunTactics.lineChoice
      : 'balanced',
    tuckAggression: clamp(preRunTactics.tuckAggression ?? 0.65, 0, 1),
    jumpAbsorption: clamp(preRunTactics.jumpAbsorption ?? 0.65, 0, 1),
  };

  const isSpeed = discipline === 'DH' || discipline === 'SG';
  const riskUnit = ratingToUnit(i.riskAppetite);
  const nerveUnit = ratingToUnit(effectiveSpeedNerve);
  const composureUnit = ratingToUnit(e.raceComposure);
  const jumpTechUnit = ratingToUnit(e.jumpTerrainTech);
  const fatigue = clamp(cond.acuteFatigue ?? cond.fatigue ?? 10, 0, 100);
  const visibility = clamp(raceConditions.visibility ?? 1.0, 0.25, 1.0);
  const stakesPressure = clamp(raceContext.stakesPressure ?? 0.35, 0, 1);

  // Alpine Nature axes drive obedience & tactical attack instincts
  const compAxisDelta = natureMods.deltas.composure; // -0.15 .. +0.15
  const atkAxisDelta = natureMods.deltas.attack;
  const nerveAxisDelta = natureMods.deltas.nerve;

  const obedience = clamp(
    0.28 +
      composureUnit * 0.56 +
      compAxisDelta * 0.55 -
      atkAxisDelta * 0.30 -
      stakesPressure * (1 - composureUnit) * 0.24,
    0.16,
    0.92
  );
  const autonomyWeight = 1 - obedience;

  // Nature risk shift: attack/nerve push higher risk; composure pulls cleaner
  const natureRiskBias = atkAxisDelta * 0.95 + (isSpeed ? nerveAxisDelta * 0.65 : nerveAxisDelta * 0.25) - compAxisDelta * 0.70;

  const instinctRisk = clamp(
    riskUnit * 0.70 + (isSpeed ? nerveUnit * 0.28 : 0.14) + natureRiskBias - (1 - visibility) * 0.12,
    0.06,
    0.98
  );

  let effectiveRisk = planned.riskLevel * obedience + instinctRisk * autonomyWeight;

  // Low effective speedNerve (including crashYips!) caps speed-discipline full-send
  if (isSpeed && nerveUnit < 0.65) {
    const speedFearPenalty = (0.65 - nerveUnit) * 0.42;
    effectiveRisk -= speedFearPenalty;
  }
  effectiveRisk = roundTo(clamp(effectiveRisk, 0.05, 0.99), 3);

  // Tuck aggression: speed-shy, yips-affected, or fatigued skiers pop out of tuck early
  const naturalTuck = clamp(
    0.30 +
      nerveUnit * 0.54 +
      riskUnit * 0.18 +
      nerveAxisDelta * 0.40 -
      (fatigue / 100) * 0.18 -
      (1 - visibility) * 0.15,
    0.15,
    0.98
  );
  const effectiveTuck = roundTo(
    clamp(
      planned.tuckAggression * (0.45 + obedience * 0.40) + naturalTuck * (0.55 - obedience * 0.40),
      0.10,
      0.99
    ),
    3
  );

  // Jump absorption: high-nerve/high-attack racers launch bigger; calculated skiers pre-jump cleanly
  const launchBias = -(atkAxisDelta * 0.55 + nerveAxisDelta * 0.45) - (riskUnit - 0.55) * 0.12;
  const effectiveJumpAbs = roundTo(
    clamp(
      planned.jumpAbsorption * 0.72 + jumpTechUnit * 0.28 + launchBias * autonomyWeight,
      0.10,
      0.99
    ),
    3
  );

  let lineIdx = LINE_CHOICES.indexOf(planned.lineChoice);
  const riskDelta = effectiveRisk - planned.riskLevel;
  if (riskDelta >= 0.13 && (i.riskAppetite >= 76 || atkAxisDelta >= 0.10 || nerveAxisDelta >= 0.10) && lineIdx < 2) {
    lineIdx += 1;
  } else if (
    riskDelta <= -0.13 &&
    (i.riskAppetite <= 44 || (isSpeed && effectiveSpeedNerve <= 46) || compAxisDelta >= 0.10) &&
    lineIdx > 0
  ) {
    lineIdx -= 1;
  }
  const effectiveLine = LINE_CHOICES[lineIdx];

  const overrideNotes = [];
  if (effectiveRisk - planned.riskLevel >= 0.08) {
    overrideNotes.push(
      `${athlete.name} pushed harder than instructed (+${Math.round((effectiveRisk - planned.riskLevel) * 100)}% risk).`
    );
  } else if (planned.riskLevel - effectiveRisk >= 0.08) {
    overrideNotes.push(
      `${athlete.name} backed off the attack plan (-${Math.round((planned.riskLevel - effectiveRisk) * 100)}% risk).`
    );
  }
  if (effectiveLine !== planned.lineChoice) {
    overrideNotes.push(`Line shifted autonomously: ${planned.lineChoice} -> ${effectiveLine}.`);
  }
  if (isSpeed && planned.tuckAggression - effectiveTuck >= 0.08) {
    overrideNotes.push('Broke aero tuck early on high-speed pitches due to nerve/fatigue.');
  }

  return {
    planned,
    effective: {
      riskLevel: effectiveRisk,
      lineChoice: effectiveLine,
      tuckAggression: effectiveTuck,
      jumpAbsorption: effectiveJumpAbs,
    },
    overrode: overrideNotes.length > 0,
    summary: overrideNotes[0] || null,
    obedience: roundTo(obedience, 3),
    riskDelta: roundTo(riskDelta, 3),
    overrideNotes,
  };
}

/**
 * Core Physics Adapter v2.0: builds Step 1's exact `physicalSkier` object plus
 * transparent diagnostic reports (wax, snow retention, stiffness match, serviceman ROI,
 * tactical autonomy, big-stage nerve, and body wear impact).
 */
export function buildPhysicalSkier({
  athlete,
  discipline = 'GS',
  ski = null,
  suit = null,
  waxId = 'ff_mid_glacier_pro',
  skiTechTier = null,
  raceConditions = {},
  weatherMeta = {},
  preRunTactics = {},
  raceContext = {},
  seed = 'adapter-seed-1',
} = {}) {
  if (!athlete || !athlete.intrinsic || !athlete.extrinsic) {
    throw new Error('buildPhysicalSkier requires a valid Athlete v2.0 object');
  }

  const i = athlete.intrinsic;
  const e = athlete.extrinsic;
  const cond = athlete.condition || {
    acuteFatigue: 8,
    chronicLoad: 25,
    sharpness: 60,
    form: 50,
    morale: 60,
    crashYips: 0,
  };
  const resolvedTechTier = skiTechTier || athlete.equipmentSlots?.skiTechTier || 'club_tech';
  const discKey = String(discipline || 'GS').toLowerCase();

  const resolvedSki =
    ski ||
    createSkiPair({
      discipline,
      gender: athlete.gender,
      tier:
        athlete.tier === 'wc'
          ? 'wc_service_course'
          : athlete.tier === 'ec'
            ? 'fis_race_stock'
            : 'retail_race',
      athleteMassKg: e.massKg,
    });

  const resolvedSuit =
    suit ||
    (athlete.tier === 'wc'
      ? SUIT_TIER_SPECS.custom_windtunnel_suit
      : athlete.tier === 'entry'
        ? SUIT_TIER_SPECS.club_fleece_suit
        : SUIT_TIER_SPECS.fis_certified_suit);

  // 1. Snow Profile & Wax Match
  const snowProfile = analyzeSnowProfile(raceConditions, weatherMeta);
  const waxReport = computeWaxMatch(
    waxId,
    {
      snowTempC: snowProfile.snowTempC,
      snowMoisture: snowProfile.snowMoisture,
      surface: snowProfile.surface,
    },
    { skiTechTier: resolvedTechTier, ski: resolvedSki }
  );

  // 2. Alpine Nature Modifiers & Crash Yips
  const natureMods = getNatureModifiers(i.nature || 'composed', i.natureTier ?? 1);
  const crashYips = clamp(cond.crashYips ?? 0, 0, 100);
  const baseSpeedNerve = i.speedNerve ?? i.fearThreshold ?? 60;
  // crashYips applies a temporary dip to effective speedNerve
  const effectiveSpeedNerve = clamp(
    baseSpeedNerve * natureMods.multipliers.nerve - crashYips * 0.38,
    1,
    99
  );

  // 3. Body-to-Ski Stiffness Match & Serviceman Feel ROI
  const stiffnessReport = evaluateSkiStiffnessMatch({
    massKg: e.massKg,
    legStrength: e.legStrength,
    gender: athlete.gender,
    skiStiffness: resolvedSki.stiffness,
    discipline,
    snowProfile,
  });

  const servicemanReport = evaluateServicemanFeelRoi({
    skiTechTier: resolvedTechTier,
    carvingEdgeFeel: e.carvingEdgeFeel,
    courseLineIQ: e.courseLineIQ,
    edgeSharpness: resolvedSki.edgeSharpness,
  });

  // 4. Skeletal Frame, Healthy Mass & 4-Zone Permanent Body Wear
  const massBounds = getHealthyMassBounds(i.currentHeightM, i.skeletalFrame, athlete.gender);
  let massHealthPenalty = 0;
  if (e.massKg < massBounds.minKg) {
    massHealthPenalty = clamp((massBounds.minKg - e.massKg) * 0.008, 0, 0.12);
  } else if (e.massKg > massBounds.maxKg) {
    massHealthPenalty = clamp((e.massKg - massBounds.maxKg) * 0.006, 0, 0.10);
  }

  const frameAgilityDelta =
    i.skeletalFrame === 'compact' ? +0.024 : i.skeletalFrame === 'heavy' ? -0.018 : 0;
  const frameStabilityDelta =
    i.skeletalFrame === 'heavy' ? +0.022 : i.skeletalFrame === 'compact' ? -0.012 : 0;

  const wear = athlete.health?.wear || { knees: 95, back: 95, upperBody: 95, head: 95 };
  // Tissue health below 75 gradually degrades peak leg/back stability
  const kneeWearPenalty = wear.knees < 75 ? ((75 - wear.knees) / 75) * 0.055 : 0;
  const backWearPenalty = wear.back < 75 ? ((75 - wear.back) / 75) * 0.040 : 0;

  // 5. Condition, Muscle Fiber Composition & Consistency Daily Execution Variance
  const acuteFatigue = clamp(cond.acuteFatigue ?? cond.fatigue ?? 8, 0, 100);
  const chronicLoad = clamp(cond.chronicLoad ?? 25, 0, 100);
  const form = clamp(cond.form ?? 50, 0, 100);
  const morale = clamp(cond.morale ?? 60, 0, 100);
  const sharpness = clamp(cond.sharpness ?? 60, 0, 100);

  const fiberRatio = clamp(i.fiberBias ?? 50, 0, 100) / 100; // 0=slow-twitch, 1=fast-twitch
  const fastTwitchEff = clamp(0.22 + fiberRatio * 0.78, 0.10, 1.00);
  const slowTwitchEff = clamp(0.22 + (1 - fiberRatio) * 0.78, 0.10, 1.00);
  const aeroUnit = ratingToUnit(i.aerobicCeiling ?? 60);

  const driveResist = 1 - natureMods.deltas.drive * 0.5;
  const fatiguePenalty =
    ((acuteFatigue / 100) * (0.19 - (aeroUnit * 0.55 + slowTwitchEff * 0.45) * 0.06) +
      Math.max(0, chronicLoad - 60) * 0.0008) *
    driveResist;
  const formDelta = ((form - 50) / 50) * 0.045;
  const moraleDelta = ((morale - 55) / 50) * 0.025;
  const sharpnessDelta = ((sharpness - 55) / 50) * 0.022;

  const consistencyUnit = ratingToUnit(e.consistency);
  const dayRng = makeRng(`dayform:${seed}:${athlete.id}`);
  const daySwingSd = 0.042 * (1.12 - consistencyUnit) * (1 - natureMods.deltas.composure * 0.5);
  const dailyExecutionSwing = clamp(dayRng.gaussian(0, Math.max(0.003, daySwingSd)), -0.08, 0.08);

  // 6. Snow Mastery — Surface Retention Multipliers
  // Governs how much base skill is retained on harsh snow rather than duplicating carvingEdgeFeel
  const iceUnit = ratingToUnit(e.iceGrip);
  const slushUnit = ratingToUnit(e.softSlushFeel);
  const rutUnit = ratingToUnit(e.rutRoughHandling);

  // Neutral baseline (~0.62) has ~0 net delta; low retention loses heavily on harsh snow, high retention preserves full grip
  const iceRetentionFactor = 0.66 + 0.38 * iceUnit; // ~0.70 at 10 -> ~1.04 at 99
  const slushRetentionFactor = 0.66 + 0.38 * slushUnit;
  const rutRetentionFactor = 0.68 + 0.36 * rutUnit;

  const baseCarveUnit = ratingToUnit(e.carvingEdgeFeel);
  const baseGlideUnit = ratingToUnit(e.glidingAero);
  const baseBalanceProxy = ratingToUnit((e.coreStability + e.recoverySave) * 0.5);

  const iceRetentionDelta = baseCarveUnit * (iceRetentionFactor - 0.90) * snowProfile.iceWeight * 0.92;
  const slushRetentionDelta =
    (baseCarveUnit * 0.6 + baseGlideUnit * 0.4) * (slushRetentionFactor - 0.90) * snowProfile.slushWeight * 0.92;
  const rutRetentionDelta = baseBalanceProxy * (rutRetentionFactor - 0.90) * snowProfile.rutWeight * 0.85;

  // 7. Discipline Craft Efficiency (0–99 per discipline)
  const craftRating = e.disciplineCraft?.[discKey] ?? 65;
  const craftUnit = 0.10 + (clamp(craftRating, 0, 99) / 99) * 0.90;
  const craftDelta = (craftUnit - 0.65) * 0.11;

  // 8. Big-Stage Nerve (activates on high-stakes runs: Run 2 Top-5, Classics, WSC, OWG)
  const stakesPressure = clamp(raceContext.stakesPressure ?? 0.35, 0, 1);
  const isBigStage = Boolean(raceContext.isBigStage) || stakesPressure >= 0.65;
  const bigStageNerveVal = i.careerDna?.bigStageNerve ?? 60;
  const bigStageDelta = isBigStage
    ? (ratingToUnit(bigStageNerveVal) - 0.55) * 0.085 * clamp(stakesPressure, 0.5, 1.0)
    : 0;

  // 9. Trainability Inspection Bonus
  const runNum = Number(raceContext.runNumber ?? 1);
  const inspectionBonus = (ratingToUnit(i.trainability) - 0.50) * (runNum >= 2 ? 0.07 : 0.04);

  // 10. Map strictly into Step 1's 10 physicalSkier.skills levers [0.10, 1.00]
  const u = {
    ft: fastTwitchEff,
    st: slowTwitchEff,
    aero: aeroUnit,
    rp: ratingToUnit(i.reflexProprioception),
    sr: ratingToUnit(i.structuralResilience),
    nerve: ratingToUnit(effectiveSpeedNerve),
    leg: ratingToUnit(e.legStrength),
    core: ratingToUnit(e.coreStability),
    stam: ratingToUnit(e.stamina),
    carve: baseCarveUnit,
    glide: baseGlideUnit,
    quick: ratingToUnit(e.quickFeetRhythm),
    jump: ratingToUnit(e.jumpTerrainTech),
    save: ratingToUnit(e.recoverySave),
    iq: ratingToUnit(e.courseLineIQ),
    comp: ratingToUnit(e.raceComposure),
    cons: consistencyUnit,
  };

  const normSkill = (v) => roundTo(clamp(v, 0.10, 1.00), 4);
  const skiGlideDelta = ((resolvedSki.baseGlideFactor ?? 0.96) - 0.96) * 0.35 - (resolvedSki.baseWear ?? 0) * 0.05;
  const isTech = discipline === 'SL' || discipline === 'GS';

  const skills = {
    carving: normSkill(
      u.carve * 0.56 +
        u.leg * 0.16 +
        u.core * 0.12 +
        u.rp * 0.16 +
        iceRetentionDelta * 0.95 +
        slushRetentionDelta * 0.80 +
        rutRetentionDelta * 0.45 +
        stiffnessReport.carvingDelta +
        servicemanReport.carvingDelta +
        craftDelta * (isTech ? 1.0 : 0.65) +
        formDelta +
        dailyExecutionSwing -
        fatiguePenalty * 0.55 -
        massHealthPenalty * 0.5 -
        kneeWearPenalty * 0.6
    ),

    gliding: normSkill(
      u.glide * 0.72 +
        u.core * 0.12 +
        u.nerve * 0.16 +
        slushRetentionDelta * 0.65 +
        iceRetentionDelta * 0.15 +
        skiGlideDelta +
        stiffnessReport.glidingDelta +
        craftDelta * (isTech ? 0.40 : 1.05) +
        frameStabilityDelta * 0.6 +
        formDelta * 0.7 +
        dailyExecutionSwing * 0.5 -
        fatiguePenalty * 0.30
    ),

    agility: normSkill(
      u.quick * 0.56 +
        u.rp * 0.20 +
        u.ft * 0.14 +
        u.save * 0.10 +
        frameAgilityDelta +
        rutRetentionDelta * 0.45 +
        craftDelta * (discipline === 'SL' ? 1.15 : discipline === 'GS' ? 0.75 : 0.35) +
        formDelta +
        sharpnessDelta +
        dailyExecutionSwing -
        fatiguePenalty * 0.65 -
        massHealthPenalty * 0.6 -
        kneeWearPenalty * 0.4
    ),

    strength: normSkill(
      u.leg * 0.66 +
        u.ft * 0.18 +
        u.core * 0.16 +
        frameStabilityDelta * 0.8 +
        natureMods.deltas.drive * 0.14 +
        formDelta * 0.6 -
        fatiguePenalty * 0.85 -
        massHealthPenalty -
        kneeWearPenalty -
        backWearPenalty * 0.5
    ),

    endurance: normSkill(
      u.stam * 0.54 +
        u.aero * 0.28 +
        u.st * 0.18 +
        natureMods.deltas.drive * 0.18 +
        formDelta * 0.5 -
        fatiguePenalty * 1.15 -
        massHealthPenalty * 0.6
    ),

    balance: normSkill(
      u.rp * 0.26 +
        u.core * 0.26 +
        u.save * 0.28 +
        u.sr * 0.08 +
        u.cons * 0.12 +
        frameStabilityDelta +
        iceRetentionDelta * 0.50 +
        rutRetentionDelta * 0.90 +
        stiffnessReport.balanceDelta +
        formDelta * 0.6 +
        dailyExecutionSwing * 0.8 -
        fatiguePenalty * 0.70 -
        backWearPenalty * 0.7
    ),

    airSense: normSkill(
      u.jump * 0.58 +
        u.rp * 0.22 +
        u.nerve * 0.20 +
        craftDelta * (isTech ? 0.25 : 0.95) +
        formDelta * 0.5 +
        dailyExecutionSwing * 0.5 -
        fatiguePenalty * 0.40
    ),

    lineIQ: normSkill(
      u.iq * 0.78 +
        u.cons * 0.11 +
        u.comp * 0.11 +
        craftDelta * 0.85 +
        inspectionBonus +
        bigStageDelta * 0.65 +
        formDelta * 0.4 -
        fatiguePenalty * 0.25
    ),

    composure: normSkill(
      u.comp * 0.60 +
        u.nerve * 0.22 +
        u.cons * 0.18 +
        natureMods.deltas.composure * 0.24 +
        bigStageDelta +
        moraleDelta +
        formDelta * 0.5 -
        fatiguePenalty * 0.35
    ),

    // startPush folded cleanly into legStrength + fiberBias
    startExplosiveness: normSkill(
      u.leg * 0.54 +
        u.ft * 0.46 +
        natureMods.deltas.attack * 0.14 +
        sharpnessDelta +
        formDelta * 0.6 -
        fatiguePenalty * 0.45 -
        massHealthPenalty * 0.4
    ),
  };

  // 11. Autonomous Tactical Resolution
  const autonomyReport = resolveAutonomousTactics({
    athlete,
    discipline,
    preRunTactics,
    raceConditions,
    raceContext,
    effectiveSpeedNerve,
    natureMods,
  });

  // 12. Final Step 1 Contract Object (`physicalSkier`)
  const effectiveEdge = clamp(resolvedSki.edgeSharpness + servicemanReport.edgeEffectiveDelta, 0.10, 1.00);
  const effectiveWax = clamp(waxReport.waxMatch + servicemanReport.waxPrecisionBonus, 0.10, 1.00);

  const physicalSkier = {
    id: athlete.id,
    name: athlete.name,
    gender: athlete.gender,
    massKg: roundTo(clamp(e.massKg, 45, 115), 1),
    heightM: roundTo(clamp(i.currentHeightM, 1.45, 2.08), 3),
    skills,
    equipment: {
      skiLengthM: resolvedSki.skiLengthM,
      skiRadiusM: resolvedSki.skiRadiusM,
      stiffness: roundTo(clamp(resolvedSki.stiffness, 0.10, 1.00), 3),
      edgeSharpness: roundTo(effectiveEdge, 3),
      waxMatch: roundTo(effectiveWax, 3),
      suitAero: roundTo(clamp(resolvedSuit.suitAero, 0.10, 1.00), 3),
      dinSetting: resolvedSki.dinSetting,
    },
    tactics: autonomyReport.effective,
  };

  return {
    physicalSkier,
    waxReport,
    snowProfile,
    stiffnessReport,
    servicemanReport,
    autonomyReport,
    diagnostics: {
      dailyExecutionSwing: roundTo(dailyExecutionSwing, 4),
      fatiguePenalty: roundTo(fatiguePenalty, 4),
      iceRetentionDelta: roundTo(iceRetentionDelta, 4),
      slushRetentionDelta: roundTo(slushRetentionDelta, 4),
      rutRetentionDelta: roundTo(rutRetentionDelta, 4),
      craftDelta: roundTo(craftDelta, 4),
      effectiveSpeedNerve: roundTo(effectiveSpeedNerve, 2),
      bigStageDelta: roundTo(bigStageDelta, 4),
      inspectionBonus: roundTo(inspectionBonus, 4),
      massHealthPenalty: roundTo(massHealthPenalty, 4),
      kneeWearPenalty: roundTo(kneeWearPenalty, 4),
      backWearPenalty: roundTo(backWearPenalty, 4),
      natureMods,
    },
  };
}

/**
 * Evaluates career-grade injury consequences after a Step 1 `simulateRun()` result,
 * modulated by fixed genetic `structuralResilience`, permanent 4-zone `health.wear`,
 * and binding DIN safety margin. Returns Step 5 wear/yips hooks cleanly.
 */
export function evaluatePostRunInjury(
  simResult,
  athlete,
  { ski = null, discipline = 'GS', seed = 'injury-eval-1' } = {}
) {
  const rng = makeRng(`injury:${seed}:${athlete.id}`);
  const resilience = clamp(athlete.intrinsic.structuralResilience ?? 55, 1, 99);
  const fragility = (100 - resilience) / 99;

  const kneeHealth = clamp(athlete.health?.wear?.knees ?? 95, 0, 100);
  const wearFragilityBoost = kneeHealth < 75 ? ((75 - kneeHealth) / 75) * 0.18 : 0;

  const skillAvg = (athlete.extrinsic.carvingEdgeFeel + athlete.extrinsic.legStrength) * 0.5;
  const recommendedDin = getRecommendedDin(athlete.extrinsic.massKg, skillAvg, discipline);
  const actualDin = ski?.dinSetting ?? recommendedDin;
  const dinOverload = clamp((actualDin - recommendedDin) / 4.0, 0, 1.2);

  const peakG = Number(simResult?.telemetrySummary?.peakGLoad ?? simResult?.telemetrySummary?.maxGLoad ?? 2.5);
  const dnf = simResult?.dnf || null;
  const reason = String(dnf?.reason || '').toLowerCase();
  const baseInjury = dnf?.injury || null;

  const isNonImpactDnf =
    simResult?.status === 'DNF' &&
    !baseInjury &&
    (reason.includes('miss') || reason.includes('straddle') || reason.includes('gate')) &&
    !reason.includes('crash') &&
    !reason.includes('fall');

  if (simResult?.status === 'FINISHED' || isNonImpactDnf) {
    if (simResult?.status === 'FINISHED' && peakG > 3.8 && fragility > 0.65) {
      const tweakChance = (peakG - 3.8) * (fragility + wearFragilityBoost) * 0.12;
      if (rng.next() < tweakChance) {
        return {
          injured: true,
          severity: 'minor_strain',
          bodyPart: 'knee_mcl',
          wearZone: 'knees',
          wearDelta: -2,
          yipsDelta: 4,
          recoveryDays: rng.int(5, 14),
          scoutingEvent: 'injury_suffered',
          summary: `High-G compression (${peakG.toFixed(1)}G) strained fragile knee tissues.`,
        };
      }
    }
    return {
      injured: false,
      severity: 'none',
      bodyPart: null,
      wearZone: null,
      wearDelta: 0,
      yipsDelta: 0,
      recoveryDays: 0,
      scoutingEvent: null,
      summary: 'No injury sustained.',
    };
  }

  const rawBaseSev = String(baseInjury?.severity || '').toLowerCase();
  let impactBase = 0.42;
  if (rawBaseSev.includes('severe') || rawBaseSev.includes('critical') || rawBaseSev.includes('major')) {
    impactBase = 0.85;
  } else if (rawBaseSev.includes('moderate') || rawBaseSev.includes('medium')) {
    impactBase = 0.62;
  } else if (rawBaseSev.includes('minor') || rawBaseSev.includes('light')) {
    impactBase = 0.36;
  } else if (discipline === 'DH' || discipline === 'SG') {
    impactBase = 0.68;
  }

  const speedImpactBoost = Number(simResult?.telemetrySummary?.maxSpeedKmh ?? 70) > 105 ? 0.14 : 0;
  const gBoost = clamp((peakG - 2.6) * 0.08, 0, 0.22);

  const injuryScore =
    impactBase * (0.42 + (fragility + wearFragilityBoost) * 0.88) +
    dinOverload * 0.24 +
    speedImpactBoost +
    gBoost +
    rng.gaussian(0, 0.10);

  if (injuryScore < 0.30) {
    return {
      injured: false,
      severity: 'none',
      bodyPart: null,
      wearZone: null,
      wearDelta: 0,
      yipsDelta: discipline === 'DH' || discipline === 'SG' ? 6 : 2,
      recoveryDays: 0,
      scoutingEvent: 'crash_survived',
      summary: `${athlete.name} walked away from the crash unscathed.`,
    };
  }

  if (injuryScore < 0.50) {
    const days = rng.int(2, 7);
    const isShoulder = rng.next() < 0.5;
    return {
      injured: true,
      severity: 'bruise_contusion',
      bodyPart: isShoulder ? 'shoulder' : 'rib_back',
      wearZone: isShoulder ? 'upperBody' : 'back',
      wearDelta: -1,
      yipsDelta: 8,
      recoveryDays: days,
      scoutingEvent: 'crash_survived',
      summary: `Battered contusion after crash (${days} days recovery).`,
    };
  }

  if (injuryScore < 0.72) {
    const days = rng.int(10, 26);
    const isKnee = dinOverload > 0.2 || rng.next() < 0.55;
    return {
      injured: true,
      severity: 'minor_strain',
      bodyPart: isKnee ? 'knee_mcl' : 'back_lumbar',
      wearZone: isKnee ? 'knees' : 'back',
      wearDelta: -3,
      yipsDelta: 12,
      recoveryDays: days,
      scoutingEvent: 'injury_suffered',
      summary: `Moderate ligament strain (${days} days out).`,
    };
  }

  if (injuryScore < 0.94) {
    const days = rng.int(35, 75);
    const isKnee = dinOverload > 0.15 || rng.next() < 0.6;
    return {
      injured: true,
      severity: 'moderate_sprain',
      bodyPart: isKnee ? 'knee_mcl' : 'shoulder',
      wearZone: isKnee ? 'knees' : 'upperBody',
      wearDelta: -6,
      yipsDelta: 18,
      recoveryDays: days,
      scoutingEvent: 'injury_suffered',
      summary: `Significant joint sprain / partial tear (${days} days out).`,
    };
  }

  if (injuryScore < 1.14) {
    const days = rng.int(120, 210);
    return {
      injured: true,
      severity: 'severe_ligament',
      bodyPart: 'knee_acl',
      wearZone: 'knees',
      wearDelta: -12,
      yipsDelta: 26,
      recoveryDays: days,
      scoutingEvent: 'injury_suffered',
      summary: `Severe knee ligament injury — months of rehab (${days} days out).`,
    };
  }

  const days = rng.int(240, 330);
  return {
    injured: true,
    severity: 'season_ending_acl',
    bodyPart: 'knee_acl',
    wearZone: 'knees',
    wearDelta: -18,
    yipsDelta: 35,
    recoveryDays: days,
    scoutingEvent: 'injury_suffered',
    summary: `Season-ending ACL rupture (${days} days out)${dinOverload > 0.25 ? ' — aggravated by over-tight DIN bindings' : ''}.`,
  };
}
