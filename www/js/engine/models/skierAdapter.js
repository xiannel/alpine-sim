/**
 * alpine-sim — Step 2.3: Autonomous "Your Character, Their Decision" Physics Adapter.
 *
 * Maps the rich Step 2 Career/RPG models (8 Intrinsic + 16 Extrinsic attributes,
 * Ski Quiver, Fluoro-Free Wax, Ski Tech, Weather, Fatigue/Form, Pre-Run Tactics)
 * strictly into Step 1's locked `physicalSkier` contract — plus post-run
 * `structuralResilience` + DIN injury evaluation.
 *
 * Pure headless ES Module (zero DOM dependencies).
 */

import { createRng } from '../physics/prng.js';
import { getHealthyMassBounds } from './athlete.js';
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
  } else if (surface.includes('slush') || surface.includes('soft') || surface.includes('spring') || surface.includes('wet')) {
    iceWeight = 0.10;
    slushWeight = 0.92;
  } else if (surface.includes('fresh') || surface.includes('powder')) {
    iceWeight = 0.18;
    slushWeight = 0.70;
  } else {
    // hard_packed / compact_dry scales smoothly with snow temperature & moisture
    iceWeight = clamp(0.45 + (-snowTempC - 4) * 0.045 - moisture * 0.25, 0.12, 0.88);
    slushWeight = clamp(0.18 + moisture * 0.72 + Math.max(0, snowTempC + 3) * 0.06, 0.10, 0.90);
  }

  // Rut severity scales from 0.15 (fresh Bib 1) up to 1.0+ (late Bib 55+ in soft snow)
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
 * Computes autonomous tactical overrides ("Your Character, Their Decision").
 * Once out of the start wand, the skier's `riskAppetite`, `fearThreshold`,
 * `temperament`, `raceComposure`, fatigue, and race pressure subtly (or boldly)
 * bend the player's pre-run tactical instructions.
 */
function resolveAutonomousTactics({
  athlete,
  discipline = 'GS',
  preRunTactics = {},
  raceConditions = {},
  raceContext = {},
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
  const riskUnit = ratingToUnit(i.riskAppetite); // 0.10..1.00
  const fearUnit = ratingToUnit(i.fearThreshold);
  const composureUnit = ratingToUnit(e.raceComposure);
  const jumpTechUnit = ratingToUnit(e.jumpTerrainTech);
  const fatigue = clamp(cond.fatigue ?? 10, 0, 100);
  const visibility = clamp(raceConditions.visibility ?? 1.0, 0.25, 1.0);
  const stakesPressure = clamp(raceContext.stakesPressure ?? 0.35, 0, 1); // 0=local, 1=WC/Olympics

  // Low composure means the athlete's natural instincts override coaching instructions more strongly
  const obedience = clamp(0.28 + composureUnit * 0.58 - stakesPressure * (1 - composureUnit) * 0.25, 0.18, 0.90);
  const autonomyWeight = 1 - obedience;

  const tempRiskBias =
    i.temperament === 'daredevil'
      ? +0.16
      : i.temperament === 'volatile'
        ? +0.11
        : i.temperament === 'aggressive'
          ? +0.08
          : i.temperament === 'ice_cold'
            ? -0.09
            : i.temperament === 'calculated'
              ? -0.05
              : 0;

  // Athlete's natural instinctual risk target
  const instinctRisk = clamp(
    riskUnit * 0.72 + (isSpeed ? fearUnit * 0.28 : 0.15) + tempRiskBias - (1 - visibility) * 0.12,
    0.08,
    0.98
  );

  // Blend planned risk with autonomous instinct
  let effectiveRisk = planned.riskLevel * obedience + instinctRisk * autonomyWeight;

  // Fear threshold caps speed-discipline full-send if athlete is speed-shy
  if (isSpeed && fearUnit < 0.65) {
    const speedFearPenalty = (0.65 - fearUnit) * 0.42;
    effectiveRisk -= speedFearPenalty;
  }
  effectiveRisk = roundTo(clamp(effectiveRisk, 0.05, 0.99), 3);

  // Tuck aggression: speed-shy or exhausted skiers pop up out of tuck early
  const naturalTuck = clamp(
    0.30 + fearUnit * 0.55 + riskUnit * 0.20 - (fatigue / 100) * 0.18 - (1 - visibility) * 0.15,
    0.15,
    0.98
  );
  const effectiveTuck = roundTo(
    clamp(planned.tuckAggression * (0.45 + obedience * 0.40) + naturalTuck * (0.55 - obedience * 0.40), 0.10, 0.99),
    3
  );

  // Jump absorption: daredevils launch big (less absorption), technical jumpers pre-jump cleanly
  const daredevilLaunchBias = i.temperament === 'daredevil' ? -0.14 : (riskUnit - 0.55) * -0.12;
  const effectiveJumpAbs = roundTo(
    clamp(
      planned.jumpAbsorption * 0.72 + jumpTechUnit * 0.28 + daredevilLaunchBias * autonomyWeight,
      0.10,
      0.99
    ),
    3
  );

  // Autonomous line choice shift if instinct strongly disagrees with plan
  let lineIdx = LINE_CHOICES.indexOf(planned.lineChoice);
  const riskDelta = effectiveRisk - planned.riskLevel;
  if (riskDelta >= 0.14 && i.riskAppetite >= 78 && lineIdx < 2) {
    lineIdx += 1; // athlete attacks tighter inside line
  } else if (riskDelta <= -0.14 && (i.riskAppetite <= 42 || (isSpeed && i.fearThreshold <= 45)) && lineIdx > 0) {
    lineIdx -= 1; // athlete plays it rounder/safer
  }
  const effectiveLine = LINE_CHOICES[lineIdx];

  const overrideNotes = [];
  if (effectiveRisk - planned.riskLevel >= 0.08) {
    overrideNotes.push(`${athlete.name} pushed harder than instructed (+${Math.round((effectiveRisk - planned.riskLevel) * 100)}% risk).`);
  } else if (planned.riskLevel - effectiveRisk >= 0.08) {
    overrideNotes.push(`${athlete.name} backed off the attack plan (-${Math.round((planned.riskLevel - effectiveRisk) * 100)}% risk).`);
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
    obedience: roundTo(obedience, 3),
    riskDelta: roundTo(riskDelta, 3),
    overrideNotes,
  };
}

/**
 * Core Physics Adapter: builds Step 1's exact `physicalSkier` object plus
 * transparent diagnostic reports (wax, snow matchup, tactical autonomy).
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
    throw new Error('buildPhysicalSkier requires a valid Step 2 athlete object');
  }

  const i = athlete.intrinsic;
  const e = athlete.extrinsic;
  const cond = athlete.condition || { fatigue: 8, form: 50, morale: 60, sharpness: 60 };
  const resolvedTechTier = skiTechTier || athlete.equipmentSlots?.skiTechTier || 'club_tech';

  const resolvedSki =
    ski ||
    createSkiPair({
      discipline,
      gender: athlete.gender,
      tier: athlete.tier === 'wc' ? 'wc_service_course' : athlete.tier === 'ec' ? 'fis_race_stock' : 'retail_race',
      athleteMassKg: e.massKg,
    });

  const resolvedSuit =
    suit ||
    (athlete.tier === 'wc'
      ? SUIT_TIER_SPECS.custom_windtunnel_suit
      : athlete.tier === 'entry'
        ? SUIT_TIER_SPECS.club_fleece_suit
        : SUIT_TIER_SPECS.fis_certified_suit);

  // 1. Snow & Wax Match Evaluation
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

  // 2. Skeletal Frame & Healthy Mass Biomechanics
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

  // 3. Condition (Fatigue, Form, Morale, Sharpness) & Consistency Daily Variance
  const fatigue = clamp(cond.fatigue ?? 8, 0, 100);
  const form = clamp(cond.form ?? 50, 0, 100);
  const morale = clamp(cond.morale ?? 60, 0, 100);
  const sharpness = clamp(cond.sharpness ?? 60, 0, 100);

  // Slow-twitch athletes resist pre-race fatigue better
  const slowTwitchUnit = ratingToUnit(i.slowTwitch);
  const fatiguePenalty = (fatigue / 100) * (0.19 - slowTwitchUnit * 0.06);
  const formDelta = ((form - 50) / 50) * 0.045;
  const moraleDelta = ((morale - 55) / 50) * 0.025;
  const sharpnessDelta = ((sharpness - 55) / 50) * 0.022;

  // Consistency narrows seeded race-day execution variance
  const consistencyUnit = ratingToUnit(e.consistency);
  const dayRng = makeRng(`dayform:${seed}:${athlete.id}`);
  const daySwingSd = 0.042 * (1.12 - consistencyUnit); // ~0.005 for 95 consistency, ~0.038 for 25
  const dailyExecutionSwing = clamp(dayRng.gaussian(0, daySwingSd), -0.08, 0.08);

  // 4. Snow Mastery & Rut Survival Modifiers
  const iceDelta = (ratingToUnit(e.iceGrip) - 0.62) * 0.26 * snowProfile.iceWeight;
  const slushDelta = (ratingToUnit(e.softSlushFeel) - 0.62) * 0.26 * snowProfile.slushWeight;
  const rutDelta = (ratingToUnit(e.rutRoughHandling) - 0.62) * 0.22 * snowProfile.rutWeight;

  // 5. Trainability Inspection Bonus (Run 2 or familiar venues reward fast learners)
  const runNum = Number(raceContext.runNumber ?? 1);
  const inspectionBonus = (ratingToUnit(i.trainability) - 0.50) * (runNum >= 2 ? 0.07 : 0.04);

  // 6. Map all 10 Step 1 Skills strictly within [0.10, 1.00]
  const u = {
    ft: ratingToUnit(i.fastTwitch),
    st: slowTwitchUnit,
    rp: ratingToUnit(i.reflexProprioception),
    sr: ratingToUnit(i.structuralResilience),
    fear: ratingToUnit(i.fearThreshold),
    leg: ratingToUnit(e.legStrength),
    core: ratingToUnit(e.coreStability),
    stam: ratingToUnit(e.stamina),
    carve: ratingToUnit(e.carvingEdgeFeel),
    glide: ratingToUnit(e.glidingAero),
    quick: ratingToUnit(e.quickFeetRhythm),
    start: ratingToUnit(e.startPush),
    jump: ratingToUnit(e.jumpTerrainTech),
    save: ratingToUnit(e.recoverySave),
    iq: ratingToUnit(e.courseLineIQ),
    comp: ratingToUnit(e.raceComposure),
    cons: consistencyUnit,
  };

  const normSkill = (v) => roundTo(clamp(v, 0.10, 1.00), 4);

  // Note: Ski baseGlideFactor & baseWear softly modulate gliding skill on top of waxMatch
  const skiGlideDelta = (resolvedSki.baseGlideFactor - 0.96) * 0.35 - resolvedSki.baseWear * 0.05;

  const skills = {
    carving: normSkill(
      u.carve * 0.56 +
        u.leg * 0.16 +
        u.core * 0.12 +
        u.rp * 0.16 +
        iceDelta * 0.85 +
        slushDelta * 0.70 +
        rutDelta * 0.45 +
        formDelta +
        dailyExecutionSwing -
        fatiguePenalty * 0.55 -
        massHealthPenalty * 0.5
    ),

    gliding: normSkill(
      u.glide * 0.74 +
        u.core * 0.12 +
        u.fear * 0.14 +
        slushDelta * 0.55 +
        iceDelta * 0.15 +
        skiGlideDelta +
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
        rutDelta * 0.40 +
        formDelta +
        sharpnessDelta +
        dailyExecutionSwing -
        fatiguePenalty * 0.65 -
        massHealthPenalty * 0.6
    ),

    strength: normSkill(
      u.leg * 0.66 +
        u.ft * 0.18 +
        u.core * 0.16 +
        frameStabilityDelta * 0.8 +
        formDelta * 0.6 -
        fatiguePenalty * 0.85 -
        massHealthPenalty
    ),

    endurance: normSkill(
      u.stam * 0.64 +
        u.st * 0.36 +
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
        iceDelta * 0.45 +
        rutDelta * 0.85 +
        formDelta * 0.6 +
        dailyExecutionSwing * 0.8 -
        fatiguePenalty * 0.70
    ),

    airSense: normSkill(
      u.jump * 0.58 +
        u.rp * 0.22 +
        u.fear * 0.20 +
        formDelta * 0.5 +
        dailyExecutionSwing * 0.5 -
        fatiguePenalty * 0.40
    ),

    lineIQ: normSkill(
      u.iq * 0.80 +
        u.cons * 0.10 +
        u.comp * 0.10 +
        inspectionBonus +
        formDelta * 0.4 -
        fatiguePenalty * 0.25
    ),

    composure: normSkill(
      u.comp * 0.62 +
        u.fear * 0.20 +
        u.cons * 0.18 +
        moraleDelta +
        formDelta * 0.5 -
        fatiguePenalty * 0.35
    ),

    startExplosiveness: normSkill(
      u.start * 0.62 +
        u.ft * 0.38 +
        sharpnessDelta +
        formDelta * 0.6 -
        fatiguePenalty * 0.45 -
        massHealthPenalty * 0.4
    ),
  };

  // 7. Autonomous Tactical Resolution
  const autonomyReport = resolveAutonomousTactics({
    athlete,
    discipline,
    preRunTactics,
    raceConditions,
    raceContext,
  });

  // 8. Final Step 1 Contract Object (`physicalSkier`)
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
      edgeSharpness: roundTo(clamp(resolvedSki.edgeSharpness, 0.10, 1.00), 3),
      waxMatch: roundTo(clamp(waxReport.waxMatch, 0.10, 1.00), 3),
      suitAero: roundTo(clamp(resolvedSuit.suitAero, 0.10, 1.00), 3),
      dinSetting: resolvedSki.dinSetting,
    },
    tactics: autonomyReport.effective,
  };

  return {
    physicalSkier,
    waxReport,
    snowProfile,
    autonomyReport,
    diagnostics: {
      dailyExecutionSwing: roundTo(dailyExecutionSwing, 4),
      fatiguePenalty: roundTo(fatiguePenalty, 4),
      iceDelta: roundTo(iceDelta, 4),
      slushDelta: roundTo(slushDelta, 4),
      rutDelta: roundTo(rutDelta, 4),
      inspectionBonus: roundTo(inspectionBonus, 4),
      massHealthPenalty: roundTo(massHealthPenalty, 4),
    },
  };
}

/**
 * Evaluates career-grade injury consequences after a Step 1 `simulateRun()` result,
 * heavily modulated by the athlete's fixed genetic `structuralResilience` and
 * binding DIN safety margin (cranked DIN + glass knees = ACL nightmare).
 */
export function evaluatePostRunInjury(
  simResult,
  athlete,
  { ski = null, discipline = 'GS', seed = 'injury-eval-1' } = {}
) {
  const rng = makeRng(`injury:${seed}:${athlete.id}`);
  const resilience = clamp(athlete.intrinsic.structuralResilience ?? 55, 1, 99);
  const fragility = (100 - resilience) / 99; // ~0.83 for Glass Knees (18), ~0.04 for Iron Knees (96)

  const skillAvg = (athlete.extrinsic.carvingEdgeFeel + athlete.extrinsic.legStrength) * 0.5;
  const recommendedDin = getRecommendedDin(athlete.extrinsic.massKg, skillAvg, discipline);
  const actualDin = ski?.dinSetting ?? recommendedDin;
  // Over-cranked bindings fail to release in twisting crashes -> spikes knee ligament torque
  const dinOverload = clamp((actualDin - recommendedDin) / 4.0, 0, 1.2);

  const peakG = Number(simResult?.telemetrySummary?.peakGLoad ?? simResult?.telemetrySummary?.maxGLoad ?? 2.5);
  const dnf = simResult?.dnf || null;
  const reason = String(dnf?.reason || '').toLowerCase();
  const baseInjury = dnf?.injury || null;

  // Non-impact DNF (clean missed gate / straddle with no crash injury)
  const isNonImpactDnf =
    simResult?.status === 'DNF' &&
    !baseInjury &&
    (reason.includes('miss') || reason.includes('straddle') || reason.includes('gate')) &&
    !reason.includes('crash') &&
    !reason.includes('fall');

  if (simResult?.status === 'FINISHED' || isNonImpactDnf) {
    // Rare overuse/compression tweak on extreme G-loads for very fragile athletes
    if (simResult?.status === 'FINISHED' && peakG > 3.8 && fragility > 0.65) {
      const tweakChance = (peakG - 3.8) * fragility * 0.12;
      if (rng.next() < tweakChance) {
        return {
          injured: true,
          severity: 'minor_strain',
          bodyPart: 'knee_mcl',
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
      recoveryDays: 0,
      scoutingEvent: null,
      summary: 'No injury sustained.',
    };
  }

  // Impact crash DNF: compute physical impact severity score [0..1.5]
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

  // Combine crash force with genetic fragility & DIN non-release risk
  const injuryScore =
    impactBase * (0.42 + fragility * 0.88) +
    dinOverload * 0.24 +
    speedImpactBoost +
    gBoost +
    rng.gaussian(0, 0.10);

  if (injuryScore < 0.30) {
    return {
      injured: false,
      severity: 'none',
      bodyPart: null,
      recoveryDays: 0,
      scoutingEvent: 'crash_survived',
      summary: `${athlete.name} walked away from the crash unscathed.`,
    };
  }

  if (injuryScore < 0.50) {
    const days = rng.int(2, 7);
    return {
      injured: true,
      severity: 'bruise_contusion',
      bodyPart: rng.next() < 0.5 ? 'shoulder' : 'rib_back',
      recoveryDays: days,
      scoutingEvent: 'crash_survived',
      summary: `Battered contusion after crash (${days} days recovery).`,
    };
  }

  if (injuryScore < 0.72) {
    const days = rng.int(10, 26);
    return {
      injured: true,
      severity: 'minor_strain',
      bodyPart: dinOverload > 0.2 ? 'knee_mcl' : 'ankle',
      recoveryDays: days,
      scoutingEvent: 'injury_suffered',
      summary: `Moderate ligament strain (${days} days out).`,
    };
  }

  if (injuryScore < 0.94) {
    const days = rng.int(35, 75);
    return {
      injured: true,
      severity: 'moderate_sprain',
      bodyPart: dinOverload > 0.15 ? 'knee_mcl' : 'shoulder',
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
    recoveryDays: days,
    scoutingEvent: 'injury_suffered',
    summary: `Season-ending ACL rupture (${days} days out)${dinOverload > 0.25 ? ' — aggravated by over-tight DIN bindings' : ''}.`,
  };
}
