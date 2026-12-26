/**
 * alpine-sim — Post-Run & Post-Crash Injury Evaluator (extracted verbatim from skierAdapter.js)
 */

import { createRng } from '../physics/prng.js';
import { getRecommendedDin } from './equipment.js';

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function makeRng(seed) {
  const raw = createRng(seed);
  const next = typeof raw === 'function' ? raw : () => raw.next();
  return {
    next,
    int(min, max) {
      return Math.floor(next() * (max - min + 1)) + min;
    },
    pick(arr) {
      return arr[Math.floor(next() * arr.length)];
    },
    gaussian(mean = 0, sd = 1) {
      const u1 = Math.max(1e-9, next());
      const u2 = next();
      return mean + Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2) * sd;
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
