/**
 * alpine-sim — Step 2.1: Curated Intrinsic/Extrinsic Athlete Schema,
 * Realistic Genetic Ceilings, Fog of War Scouting & Generators.
 *
 * Pure headless ES Module (zero DOM dependencies).
 */

import { createRng } from '../physics/prng.js';

export const SKELETAL_FRAMES = Object.freeze(['compact', 'medium', 'heavy']);
export const TEMPERAMENTS = Object.freeze([
  'calculated',
  'aggressive',
  'ice_cold',
  'volatile',
  'grinder',
  'daredevil',
]);
export const ATHLETE_TIERS = Object.freeze(['entry', 'fis', 'ec', 'wc']);
export const ARCHETYPES = Object.freeze([
  'downhill_specialist',
  'speed',
  'all_rounder',
  'tech',
  'slalom_specialist',
  'balanced',
]);
export const FUNDING_TIERS = Object.freeze([
  'self_funded',
  'club_support',
  'regional_squad',
  'national_c_team',
  'national_b_team',
  'national_a_team',
  'wc_privateer',
]);

// 7 fixed 1–99 genetic ratings (+ skeletalFrame/height genetics + temperament = 8 intrinsic pillars)
export const INTRINSIC_RATING_KEYS = Object.freeze([
  'fastTwitch',
  'slowTwitch',
  'reflexProprioception',
  'structuralResilience',
  'fearThreshold',
  'trainability',
  'riskAppetite',
]);

// 15 trainable 1–99 ratings (+ massKg = 16 extrinsic attributes)
export const EXTRINSIC_RATING_KEYS = Object.freeze([
  // Physical (massKg + 3)
  'legStrength',
  'coreStability',
  'stamina',
  // Technical (6)
  'carvingEdgeFeel',
  'glidingAero',
  'quickFeetRhythm',
  'startPush',
  'jumpTerrainTech',
  'recoverySave',
  // Snow Mastery (3)
  'iceGrip',
  'softSlushFeel',
  'rutRoughHandling',
  // Mental / Racecraft (3)
  'courseLineIQ',
  'raceComposure',
  'consistency',
]);

export const EXTRINSIC_GROUPS = Object.freeze({
  physical: Object.freeze(['massKg', 'legStrength', 'coreStability', 'stamina']),
  technical: Object.freeze([
    'carvingEdgeFeel',
    'glidingAero',
    'quickFeetRhythm',
    'startPush',
    'jumpTerrainTech',
    'recoverySave',
  ]),
  snowMastery: Object.freeze(['iceGrip', 'softSlushFeel', 'rutRoughHandling']),
  mental: Object.freeze(['courseLineIQ', 'raceComposure', 'consistency']),
});

const TIER_CONFIG = Object.freeze({
  entry: {
    intrinsicMean: 50,
    intrinsicSd: 12,
    devMin: 0.34,
    devMax: 0.56,
    ageMin: 15,
    ageMax: 18,
    fisPtsRange: [115, 220],
    fundingTier: 'self_funded',
    balanceRange: [2500, 12000],
    monthlyExpense: 1800,
    baseScoutConf: 0.10,
  },
  fis: {
    intrinsicMean: 55,
    intrinsicSd: 12,
    devMin: 0.50,
    devMax: 0.72,
    ageMin: 17,
    ageMax: 24,
    fisPtsRange: [45, 115],
    fundingTier: 'regional_squad',
    balanceRange: [6000, 26000],
    monthlyExpense: 3200,
    baseScoutConf: 0.24,
  },
  ec: {
    intrinsicMean: 63,
    intrinsicSd: 11,
    devMin: 0.68,
    devMax: 0.86,
    ageMin: 19,
    ageMax: 28,
    fisPtsRange: [18, 46],
    fundingTier: 'national_b_team',
    balanceRange: [15000, 65000],
    monthlyExpense: 5400,
    baseScoutConf: 0.42,
  },
  wc: {
    intrinsicMean: 72,
    intrinsicSd: 10,
    devMin: 0.82,
    devMax: 0.98,
    ageMin: 21,
    ageMax: 35,
    fisPtsRange: [0, 19],
    fundingTier: 'national_a_team',
    balanceRange: [55000, 420000],
    monthlyExpense: 9500,
    baseScoutConf: 0.62,
  },
});

const NATIONS = Object.freeze([
  'AUT', 'SUI', 'ITA', 'NOR', 'FRA', 'USA', 'GER', 'CAN', 'SWE', 'SLO', 'CRO', 'JPN', 'GBR', 'NZL',
]);

const FIRST_NAMES_M = Object.freeze([
  'Lukas', 'Marco', 'Henrik', 'Aleksander', 'Clement', 'Stefan', 'Dominik',
  'Matteo', 'Loic', 'Bode', 'Manuel', 'Linus', 'Filip', 'Atle', 'Vincent',
  'Daniel', 'Nils', 'Tanguy', 'River', 'Sebastian',
]);

const FIRST_NAMES_W = Object.freeze([
  'Lara', 'Mikaela', 'Sofia', 'Federica', 'Petra', 'Sara', 'Cornelia',
  'Wendy', 'Alice', 'Paula', 'Lena', 'Marta', 'Kajsa', 'Zrinka', 'Corinne',
  'Katharina', 'Romane', 'Camille', 'Ragnhild', 'Emma',
]);

const LAST_NAMES = Object.freeze([
  'Gruber', 'Odermatt', 'Kristoffersen', 'Kilde', 'Noel', 'Paris', 'Meillard',
  'Feller', 'Strasser', 'Zubcic', 'Kriechmayr', 'Huetter', 'Brignone', 'Goggia',
  'Holdener', 'Hector', 'Duerr', 'Ljutic', 'Vlhova', 'Rast', 'Brennsteiner',
  'Cochran', 'Schwarz', 'McGrath', 'Baber', 'Albrecht', 'Moser', 'Strolz',
]);

// --- Internal Math & Deterministic PRNG Helpers ---

function clamp(v, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function clampRating(v) {
  return Math.round(clamp(v, 1, 99));
}

function roundTo(v, decimals = 2) {
  const p = 10 ** decimals;
  return Math.round(v * p) / p;
}

function makeRng(seed) {
  const raw = createRng(seed);
  const next =
    typeof raw === 'function'
      ? () => raw()
      : typeof raw?.next === 'function'
        ? () => raw.next()
        : typeof raw?.random === 'function'
          ? () => raw.random()
          : () => {
              throw new Error('createRng returned an unsupported PRNG shape');
            };

  return {
    next,
    range(min, max) {
      return min + next() * (max - min);
    },
    int(min, max) {
      return Math.floor(min + next() * (max - min + 1));
    },
    pick(arr) {
      return arr[Math.floor(next() * arr.length) % arr.length];
    },
    gaussian(mean = 0, sd = 1) {
      const u1 = Math.max(1e-12, next());
      const u2 = next();
      const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      return mean + z * sd;
    },
  };
}

function stableUnitHash(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h % 10000) / 10000;
}

// --- Biological & Genetic Helpers ---

/**
 * Computes current stature along the realistic age 15–19 growth curve.
 * Locks permanently at adultHeightM once growth completes.
 */
export function computeCurrentHeight(adultHeightM, age, gender = 'M') {
  const adult = clamp(adultHeightM, 1.48, 2.08);
  const matureAge = gender === 'W' ? 18 : 19;
  const a = clamp(age, 14, 50);

  if (a >= matureAge) return roundTo(adult, 3);

  const yearsRemaining = matureAge - a;
  // ~1.35% per year remaining for males, ~0.95% for females
  const shrinkPerYear = gender === 'W' ? 0.0095 : 0.0135;
  const factor = Math.max(0.90, 1 - yearsRemaining * shrinkPerYear);
  return roundTo(clamp(adult * factor, 1.45, adult), 3);
}

/**
 * Returns healthy athletic mass window (kg) for a given stature, frame & gender,
 * strictly bounded within Step 1 physics contract [45, 115] kg.
 */
export function getHealthyMassBounds(heightM, skeletalFrame = 'medium', gender = 'M') {
  const h = clamp(heightM, 1.45, 2.08);
  const bmiBands =
    gender === 'W'
      ? {
          compact: [19.4, 21.1, 22.8],
          medium: [21.2, 23.0, 24.8],
          heavy: [23.2, 25.3, 27.5],
        }
      : {
          compact: [21.0, 22.8, 24.6],
          medium: [23.2, 25.1, 27.2],
          heavy: [25.6, 27.8, 30.2],
        };

  const [minBmi, idealBmi, maxBmi] = bmiBands[skeletalFrame] || bmiBands.medium;
  const h2 = h * h;

  const minKg = roundTo(clamp(minBmi * h2, 45, 108), 1);
  const idealKg = roundTo(clamp(idealBmi * h2, minKg + 1, 112), 1);
  const maxKg = roundTo(clamp(maxBmi * h2, idealKg + 1, 115), 1);

  return { minKg, idealKg, maxKg };
}

export function deriveTemperament(intrinsic) {
  const fear = intrinsic.fearThreshold ?? 55;
  const risk = intrinsic.riskAppetite ?? 55;
  const reflex = intrinsic.reflexProprioception ?? 55;
  const slow = intrinsic.slowTwitch ?? 55;

  if (fear >= 78 && risk >= 76) return 'daredevil';
  if (fear >= 72 && risk <= 46) return 'ice_cold';
  if (risk >= 74 && fear < 62) return 'volatile';
  if (risk >= 66 && reflex >= 64) return 'aggressive';
  if (slow >= 68 && risk <= 55) return 'grinder';
  return 'calculated';
}

/**
 * Hard genetic ceilings for every trainable Extrinsic rating.
 * Used to enforce realistic limits on AI athletes and career training progression.
 * (Player character creation remains unrestricted and can bypass ceilings if desired.)
 */
export function computeExtrinsicCeilings(intrinsic, gender = 'M') {
  const h = intrinsic.adultHeightM ?? (gender === 'W' ? 1.70 : 1.81);
  const avgH = gender === 'W' ? 1.69 : 1.81;
  const heightDelta = h - avgH; // positive = taller than average

  const frame = intrinsic.skeletalFrame || 'medium';
  const frameHeavyBonus = frame === 'heavy' ? 6 : frame === 'medium' ? 1 : -5;
  const frameCompactBonus = frame === 'compact' ? 6 : frame === 'medium' ? 1 : -6;

  const ft = intrinsic.fastTwitch;
  const st = intrinsic.slowTwitch;
  const rp = intrinsic.reflexProprioception;
  const sr = intrinsic.structuralResilience;
  const fear = intrinsic.fearThreshold;
  const tr = intrinsic.trainability;
  const risk = intrinsic.riskAppetite;

  // Trainability lifts ceilings broadly but cannot override structural/neurological limits
  const trLift = (tr - 55) * 0.28;
  const cap = (v) => clampRating(clamp(v, 28, 99));

  return {
    legStrength: cap(48 + ft * 0.34 + st * 0.14 + frameHeavyBonus * 1.1 + trLift),
    coreStability: cap(46 + rp * 0.28 + sr * 0.24 + frameHeavyBonus * 0.4 + trLift),
    stamina: cap(40 + st * 0.56 - ft * 0.08 + trLift),

    carvingEdgeFeel: cap(42 + rp * 0.40 + tr * 0.26 + frameCompactBonus * 0.3),
    glidingAero: cap(44 + fear * 0.24 + tr * 0.24 + frameHeavyBonus * 0.9 + heightDelta * 28),
    quickFeetRhythm: cap(
      40 + rp * 0.36 + ft * 0.24 + frameCompactBonus * 1.15 - heightDelta * 34 + trLift * 0.7
    ),
    startPush: cap(38 + ft * 0.52 + frameHeavyBonus * 0.4 + trLift * 0.8),
    jumpTerrainTech: cap(38 + rp * 0.34 + fear * 0.28 + sr * 0.08 + trLift * 0.8),
    recoverySave: cap(36 + rp * 0.46 + ft * 0.18 + sr * 0.12 + trLift * 0.6),

    iceGrip: cap(42 + rp * 0.30 + ft * 0.18 + tr * 0.24),
    softSlushFeel: cap(42 + rp * 0.26 + st * 0.20 + tr * 0.24),
    rutRoughHandling: cap(40 + sr * 0.24 + rp * 0.24 + st * 0.18 + frameHeavyBonus * 0.6 + trLift),

    courseLineIQ: cap(44 + tr * 0.44 + rp * 0.16),
    raceComposure: cap(44 + fear * 0.32 + tr * 0.24 - Math.max(0, risk - 78) * 0.35),
    consistency: cap(46 + rp * 0.24 + tr * 0.26 - Math.max(0, risk - 72) * 0.45),
  };
}

/**
 * Computes intuitive 1–99 discipline overview ratings for UI cards & sorting.
 */
export function computeDisciplineRatings(athlete) {
  const e = athlete.extrinsic;
  const i = athlete.intrinsic;

  const DH = clampRating(
    e.glidingAero * 0.22 +
      e.jumpTerrainTech * 0.17 +
      e.carvingEdgeFeel * 0.13 +
      e.legStrength * 0.11 +
      e.stamina * 0.10 +
      e.courseLineIQ * 0.09 +
      e.rutRoughHandling * 0.08 +
      i.fearThreshold * 0.10
  );

  const SG = clampRating(
    e.glidingAero * 0.17 +
      e.carvingEdgeFeel * 0.17 +
      e.courseLineIQ * 0.15 +
      e.jumpTerrainTech * 0.14 +
      e.legStrength * 0.11 +
      e.rutRoughHandling * 0.09 +
      e.raceComposure * 0.08 +
      i.fearThreshold * 0.09
  );

  const GS = clampRating(
    e.carvingEdgeFeel * 0.24 +
      e.legStrength * 0.15 +
      e.coreStability * 0.12 +
      e.iceGrip * 0.12 +
      e.quickFeetRhythm * 0.11 +
      e.courseLineIQ * 0.10 +
      e.rutRoughHandling * 0.08 +
      e.consistency * 0.08
  );

  const SL = clampRating(
    e.quickFeetRhythm * 0.26 +
      e.recoverySave * 0.15 +
      e.carvingEdgeFeel * 0.14 +
      e.iceGrip * 0.11 +
      e.startPush * 0.09 +
      e.coreStability * 0.09 +
      e.raceComposure * 0.08 +
      e.consistency * 0.08
  );

  const sorted = [DH, SG, GS, SL].sort((a, b) => b - a);
  const overall = clampRating(sorted[0] * 0.48 + sorted[1] * 0.30 + sorted[2] * 0.14 + sorted[3] * 0.08);

  return { DH, SG, GS, SL, overall };
}

// --- Fog of War Scouting System ---

const TRAIT_TAGS = Object.freeze({
  fastTwitch: [
    [35, 'Sluggish Launch'],
    [52, 'Modest Snap'],
    [68, 'Quick Twitch'],
    [82, 'Explosive Fibers'],
    [99, 'Freak Ignition'],
  ],
  slowTwitch: [
    [35, 'Fades Late'],
    [52, 'Average Engine'],
    [68, 'Good Stamina Base'],
    [82, 'Deep Aerobic Engine'],
    [99, 'Iron Diesel'],
  ],
  reflexProprioception: [
    [35, 'Heavy Hands'],
    [52, 'Steady Balance'],
    [68, 'Sharp Balance'],
    [82, 'Cat-Like Reflexes'],
    [99, 'Spatial Prodigy'],
  ],
  structuralResilience: [
    [32, 'Fragile Knees'],
    [48, 'Injury Prone'],
    [66, 'Average Durability'],
    [82, 'Tough Joints'],
    [99, 'Iron Ligaments'],
  ],
  fearThreshold: [
    [35, 'Speed Shy'],
    [52, 'Cautious Nerve'],
    [68, 'Composed At Speed'],
    [82, 'Ice-Cold Nerves'],
    [99, 'Fearless'],
  ],
  trainability: [
    [35, 'Hard Ceiling'],
    [52, 'Slow Builder'],
    [68, 'Solid Upside'],
    [82, 'High Ceiling'],
    [99, 'Generational Upside'],
  ],
  riskAppetite: [
    [35, 'Conservative'],
    [52, 'Measured'],
    [68, 'Attacking'],
    [82, 'Aggressive'],
    [99, 'Full-Send Gambler'],
  ],
});

function lookupTraitTag(traitKey, trueVal) {
  const tiers = TRAIT_TAGS[traitKey];
  if (!tiers) return 'Observed';
  for (const [maxVal, label] of tiers) {
    if (trueVal <= maxVal) return label;
  }
  return tiers[tiers.length - 1][1];
}

export function createInitialScoutingIntel({
  isPlayer = false,
  tier = 'entry',
  revealAll = false,
} = {}) {
  const baseConf = revealAll
    ? 1.0
    : isPlayer
      ? 0.25
      : TIER_CONFIG[tier]?.baseScoutConf ?? 0.15;

  const traits = {};
  for (const key of INTRINSIC_RATING_KEYS) {
    let conf = baseConf;
    if (!revealAll && isPlayer) {
      // A young skier knows roughly how explosive/tired they feel,
      // but doesn't truly know their knee durability, fear threshold, or hard ceiling yet.
      if (key === 'fastTwitch' || key === 'slowTwitch') conf = 0.38;
      else if (key === 'reflexProprioception' || key === 'riskAppetite') conf = 0.30;
      else if (key === 'fearThreshold') conf = 0.22;
      else if (key === 'trainability') conf = 0.18;
      else if (key === 'structuralResilience') conf = 0.12;
    }
    traits[key] = roundTo(clamp(conf, 0, 1), 3);
  }

  return {
    traits,
    temperamentKnown: revealAll || baseConf >= 0.40,
    eventsObserved: 0,
    notes: [],
  };
}

/**
 * Directly adjusts scouting confidence on one or more intrinsic traits.
 */
export function revealScoutingIntel(athlete, traitDeltas = {}, note = null) {
  if (!athlete.scoutingIntel) {
    athlete.scoutingIntel = createInitialScoutingIntel({
      isPlayer: athlete.isPlayer,
      tier: athlete.tier,
    });
  }
  for (const [key, delta] of Object.entries(traitDeltas)) {
    if (key in athlete.scoutingIntel.traits) {
      athlete.scoutingIntel.traits[key] = roundTo(
        clamp(athlete.scoutingIntel.traits[key] + delta, 0, 1),
        3
      );
    }
  }
  const fearC = athlete.scoutingIntel.traits.fearThreshold ?? 0;
  const riskC = athlete.scoutingIntel.traits.riskAppetite ?? 0;
  if ((fearC + riskC) * 0.5 >= 0.45) {
    athlete.scoutingIntel.temperamentKnown = true;
  }
  athlete.scoutingIntel.eventsObserved += 1;
  if (note) {
    athlete.scoutingIntel.notes.push(note);
    if (athlete.scoutingIntel.notes.length > 25) {
      athlete.scoutingIntel.notes.shift();
    }
  }
  return athlete.scoutingIntel;
}

/**
 * Career/race event hook that organically lifts Fog of War over time.
 */
export function recordScoutingEvent(athlete, eventType, detail = '') {
  const eventMap = {
    training_camp: {
      deltas: { trainability: 0.16, fastTwitch: 0.12, slowTwitch: 0.12 },
      note: 'Training block exposed physiological response and learning rate.',
    },
    speed_race: {
      deltas: { fearThreshold: 0.18, riskAppetite: 0.14, slowTwitch: 0.08 },
      note: 'High-speed run tested nerve and tuck commitment.',
    },
    tech_race: {
      deltas: { reflexProprioception: 0.16, fastTwitch: 0.10, riskAppetite: 0.10 },
      note: 'Technical race revealed edge-to-edge reaction ceiling.',
    },
    crash_survived: {
      deltas: { structuralResilience: 0.24, fearThreshold: 0.12 },
      note: 'High-G crash impact tested joint and ligament resilience.',
    },
    injury_suffered: {
      deltas: { structuralResilience: 0.35 },
      note: 'Medical imaging clarified structural tissue durability.',
    },
    start_split_check: {
      deltas: { fastTwitch: 0.18 },
      note: 'Start-wand acceleration data narrowed fast-twitch estimate.',
    },
    late_run_fade: {
      deltas: { slowTwitch: 0.18 },
      note: 'Final-sector fatigue telemetry clarified aerobic fiber ratio.',
    },
    medical_combine: {
      deltas: {
        fastTwitch: 0.30,
        slowTwitch: 0.30,
        reflexProprioception: 0.25,
        structuralResilience: 0.25,
        trainability: 0.20,
      },
      note: 'National lab combine produced high-confidence physiological report.',
    },
  };

  const spec = eventMap[eventType];
  if (!spec) {
    throw new Error(`Unknown scouting eventType: ${eventType}`);
  }
  const msg = detail ? `${spec.note} (${detail})` : spec.note;
  return revealScoutingIntel(athlete, spec.deltas, msg);
}

/**
 * Returns the player-facing / scouted view of an athlete without leaking
 * obscured intrinsic numbers unless revealAll === true or confidence >= 0.95.
 */
export function getPublicProfile(athlete, { revealAll = false } = {}) {
  const intel = athlete.scoutingIntel || createInitialScoutingIntel({ isPlayer: athlete.isPlayer });
  const intrinsicView = {};

  for (const key of INTRINSIC_RATING_KEYS) {
    const trueVal = athlete.intrinsic[key];
    const conf = revealAll ? 1.0 : clamp(intel.traits[key] ?? 0, 0, 1);

    if (revealAll || conf >= 0.95) {
      intrinsicView[key] = {
        status: 'confirmed',
        confidence: roundTo(conf, 2),
        tag: lookupTraitTag(key, trueVal),
        range: [trueVal, trueVal],
        label: `${trueVal} (${lookupTraitTag(key, trueVal)})`,
        exact: trueVal,
      };
      continue;
    }

    if (conf < 0.20) {
      intrinsicView[key] = {
        status: 'unknown',
        confidence: roundTo(conf, 2),
        tag: null,
        range: null,
        label: 'Unknown',
        exact: null,
      };
      continue;
    }

    // Deterministic per-athlete, per-trait estimation bias so bands tighten smoothly without jitter
    const biasUnit = stableUnitHash(`${athlete.id}:${key}`) * 2 - 1; // [-1, +1]
    const halfWidth = Math.max(2, Math.round((1 - conf) * 24));
    const biasShift = Math.round(biasUnit * halfWidth * 0.45);
    const estCenter = clamp(trueVal + biasShift, 1, 99);
    let low = clampRating(estCenter - halfWidth);
    let high = clampRating(estCenter + halfWidth);

    // Guarantee the true value always sits within the scouted interval once scouted (>= 0.50)
    if (conf >= 0.50) {
      if (trueVal < low) low = trueVal;
      if (trueVal > high) high = trueVal;
    }

    const tag = lookupTraitTag(key, clampRating(estCenter));
    if (conf < 0.50) {
      intrinsicView[key] = {
        status: 'rumor',
        confidence: roundTo(conf, 2),
        tag,
        range: [low, high],
        label: `${tag} (~${low}–${high})`,
        exact: null,
      };
    } else if (conf < 0.85) {
      intrinsicView[key] = {
        status: 'scouted',
        confidence: roundTo(conf, 2),
        tag,
        range: [low, high],
        label: `${low}–${high} (${tag})`,
        exact: null,
      };
    } else {
      intrinsicView[key] = {
        status: 'high_confidence',
        confidence: roundTo(conf, 2),
        tag,
        range: [low, high],
        label: `${low}–${high} (${tag})`,
        exact: null,
      };
    }
  }

  const matureAge = athlete.gender === 'W' ? 18 : 19;
  const heightMatured = athlete.age >= matureAge;
  const adultHeightView =
    revealAll || heightMatured
      ? { known: true, exactM: athlete.intrinsic.adultHeightM, label: `${athlete.intrinsic.adultHeightM.toFixed(2)} m` }
      : {
          known: false,
          exactM: null,
          label: `Est. ${(athlete.intrinsic.currentHeightM + 0.02).toFixed(2)}–${Math.min(2.08, athlete.intrinsic.currentHeightM + 0.08).toFixed(2)} m`,
        };

  const temperamentVisible = revealAll || Boolean(intel.temperamentKnown);
  const ceilingsVisible = revealAll || (intel.traits.trainability ?? 0) >= 0.90;

  return {
    id: athlete.id,
    name: athlete.name,
    gender: athlete.gender,
    nationality: athlete.nationality,
    birthDate: athlete.birthDate,
    age: athlete.age,
    isPlayer: athlete.isPlayer,
    tier: athlete.tier,
    archetype: athlete.archetype,
    body: {
      currentHeightM: athlete.intrinsic.currentHeightM,
      skeletalFrame: athlete.intrinsic.skeletalFrame,
      massKg: athlete.extrinsic.massKg,
      healthyMassBounds: getHealthyMassBounds(
        athlete.intrinsic.currentHeightM,
        athlete.intrinsic.skeletalFrame,
        athlete.gender
      ),
      adultHeight: adultHeightView,
    },
    intrinsicView,
    temperament: temperamentVisible ? athlete.intrinsic.temperament : 'Unknown',
    extrinsic: { ...athlete.extrinsic },
    extrinsicCeilings: ceilingsVisible
      ? computeExtrinsicCeilings(athlete.intrinsic, athlete.gender)
      : null,
    disciplineRatings: computeDisciplineRatings(athlete),
    condition: { ...athlete.condition },
    injury: { ...athlete.injury, history: [...athlete.injury.history] },
    finances: {
      ...athlete.finances,
      sponsors: athlete.finances.sponsors.map((s) => ({ ...s })),
    },
    fis: {
      fisCode: athlete.fis.fisCode,
      points: { ...athlete.fis.points },
      wcslPoints: { ...athlete.fis.wcslPoints },
      wcPoints: { ...athlete.fis.wcPoints },
      careerStarts: athlete.fis.careerStarts,
      careerWins: athlete.fis.careerWins,
      careerPodiums: athlete.fis.careerPodiums,
      careerDnfs: athlete.fis.careerDnfs,
    },
    scoutingSummary: {
      avgConfidence: roundTo(
        INTRINSIC_RATING_KEYS.reduce((acc, k) => acc + (revealAll ? 1 : intel.traits[k] ?? 0), 0) /
          INTRINSIC_RATING_KEYS.length,
        2
      ),
      eventsObserved: intel.eventsObserved,
      recentNotes: intel.notes.slice(-5),
    },
  };
}

// --- Archetype Weight Biases ---

const ARCHETYPE_EXTRINSIC_BIAS = Object.freeze({
  downhill_specialist: {
    glidingAero: +11, jumpTerrainTech: +10, legStrength: +6, stamina: +6,
    rutRoughHandling: +5, courseLineIQ: +4, quickFeetRhythm: -10, recoverySave: -5,
  },
  speed: {
    glidingAero: +8, jumpTerrainTech: +8, legStrength: +5, courseLineIQ: +5,
    carvingEdgeFeel: +3, quickFeetRhythm: -6,
  },
  all_rounder: {
    carvingEdgeFeel: +4, glidingAero: +3, quickFeetRhythm: +3, courseLineIQ: +5,
    stamina: +4, coreStability: +4,
  },
  tech: {
    carvingEdgeFeel: +8, quickFeetRhythm: +7, iceGrip: +6, coreStability: +5,
    startPush: +4, glidingAero: -6, jumpTerrainTech: -6,
  },
  slalom_specialist: {
    quickFeetRhythm: +12, recoverySave: +9, startPush: +8, iceGrip: +7,
    carvingEdgeFeel: +5, glidingAero: -12, jumpTerrainTech: -11,
  },
  balanced: {},
});

// --- AI Generator (Strict Realistic Genetics & Hard Ceilings) ---

export function generateAiAthlete({
  seed = 'ai-athlete-1',
  tier = 'fis',
  gender = 'M',
  age = null,
  archetype = 'auto',
  nationality = null,
  name = null,
  id = null,
  seasonYear = 2026,
} = {}) {
  if (!TIER_CONFIG[tier]) {
    throw new Error(`Invalid tier "${tier}". Expected one of: ${ATHLETE_TIERS.join(', ')}`);
  }
  const cfg = TIER_CONFIG[tier];
  const rng = makeRng(`athlete:${seed}`);
  const g = gender === 'W' ? 'W' : 'M';

  const resolvedAge = age != null ? clamp(Math.round(age), 15, 42) : rng.int(cfg.ageMin, cfg.ageMax);
  const birthYear = seasonYear - resolvedAge;
  const birthMonth = String(rng.int(1, 12)).padStart(2, '0');
  const birthDay = String(rng.int(1, 28)).padStart(2, '0');
  const birthDate = `${birthYear}-${birthMonth}-${birthDay}`;

  // Stature & frame distribution (realistic alpine body types)
  const heightMean = g === 'W' ? 1.69 : 1.81;
  const adultHeightM = roundTo(clamp(rng.gaussian(heightMean, 0.062), 1.54, 2.02), 3);
  const currentHeightM = computeCurrentHeight(adultHeightM, resolvedAge, g);

  const frameRoll = rng.next() + (adultHeightM - heightMean) * 2.2;
  const skeletalFrame = frameRoll < 0.32 ? 'compact' : frameRoll < 0.72 ? 'medium' : 'heavy';

  // Choose archetype organically from body if 'auto'
  let resolvedArchetype = archetype;
  if (resolvedArchetype === 'auto') {
    const r = rng.next();
    if (skeletalFrame === 'heavy' && adultHeightM >= heightMean) {
      resolvedArchetype = r < 0.42 ? 'downhill_specialist' : r < 0.78 ? 'speed' : 'all_rounder';
    } else if (skeletalFrame === 'compact' && adultHeightM <= heightMean) {
      resolvedArchetype = r < 0.42 ? 'slalom_specialist' : r < 0.78 ? 'tech' : 'all_rounder';
    } else {
      resolvedArchetype = rng.pick(['speed', 'tech', 'all_rounder', 'balanced']);
    }
  }

  // Generate fixed genetic Intrinsic ratings with realistic distributions & fiber trade-off
  const drawGenetic = (meanShift = 0, sdScale = 1) =>
    clampRating(rng.gaussian(cfg.intrinsicMean + meanShift, cfg.intrinsicSd * sdScale));

  const speedBias =
    resolvedArchetype === 'downhill_specialist' ? 5 : resolvedArchetype === 'speed' ? 3 : 0;
  const techBias =
    resolvedArchetype === 'slalom_specialist' ? 5 : resolvedArchetype === 'tech' ? 3 : 0;

  // Muscle fiber composition trade-off: fastTwitch and slowTwitch negatively correlated (~ -0.35)
  const fastTwitch = drawGenetic(techBias * 0.6);
  const fiberOffset = (58 - fastTwitch) * 0.35;
  const slowTwitch = clampRating(
    rng.gaussian(cfg.intrinsicMean + fiberOffset + speedBias * 0.4, cfg.intrinsicSd * 0.92)
  );
  const reflexProprioception = drawGenetic(techBias * 0.5);
  // Structural resilience is cruel: mostly independent of tier (even WC stars can have glass knees)
  const structuralResilience = clampRating(rng.gaussian(56 + (tier === 'wc' ? 4 : 0), 16));
  const fearThreshold = drawGenetic(speedBias * 0.9 - techBias * 0.3);
  const trainability = drawGenetic(tier === 'wc' ? 2 : -1, 0.95);
  const riskAppetite = clampRating(rng.gaussian(54 + speedBias * 0.5, 16));

  const intrinsic = {
    adultHeightM,
    currentHeightM,
    skeletalFrame,
    fastTwitch,
    slowTwitch,
    reflexProprioception,
    structuralResilience,
    fearThreshold,
    trainability,
    riskAppetite,
    temperament: 'calculated',
  };
  intrinsic.temperament = deriveTemperament(intrinsic);

  // Compute strict hard genetic ceilings for Extrinsic ratings
  const ceilings = computeExtrinsicCeilings(intrinsic, g);

  // Age development factor (15yo is far from peak; 24–29 near peak; 33+ slight physical decline)
  const ageCurve =
    resolvedAge <= 16
      ? 0.66
      : resolvedAge <= 18
        ? 0.78
        : resolvedAge <= 21
          ? 0.89
          : resolvedAge <= 30
            ? 1.0
            : Math.max(0.84, 1.0 - (resolvedAge - 30) * 0.022);

  const tierDev = rng.range(cfg.devMin, cfg.devMax);
  const devProgress = clamp(tierDev * ageCurve, 0.30, 0.99);

  // Healthy athletic mass chosen inside frame window (speed skis heavier, slalom skis leaner)
  const massBounds = getHealthyMassBounds(currentHeightM, skeletalFrame, g);
  const massBias =
    resolvedArchetype === 'downhill_specialist'
      ? 0.78
      : resolvedArchetype === 'speed'
        ? 0.65
        : resolvedArchetype === 'slalom_specialist'
          ? 0.26
          : resolvedArchetype === 'tech'
            ? 0.38
            : 0.50;
  const massKg = roundTo(
    clamp(
      massBounds.minKg + (massBounds.maxKg - massBounds.minKg) * clamp(massBias + rng.gaussian(0, 0.14), 0.05, 0.95),
      massBounds.minKg,
      massBounds.maxKg
    ),
    1
  );

  const biasMap = ARCHETYPE_EXTRINSIC_BIAS[resolvedArchetype] || {};
  const extrinsic = { massKg };

  for (const key of EXTRINSIC_RATING_KEYS) {
    const ceiling = ceilings[key];
    const archShift = biasMap[key] || 0;
    const rawTarget = ceiling * devProgress + archShift * 0.55 + rng.gaussian(0, 4.5);
    // HARD CEILING ENFORCED FOR AI
    extrinsic[key] = clampRating(Math.min(ceiling, Math.max(12, rawTarget)));
  }

  // FIS points seeded realistically by tier & archetype specialization
  const [minPts, maxPts] = cfg.fisPtsRange;
  const makeFisPts = (disc) => {
    const isSpec =
      (disc === 'DH' && (resolvedArchetype === 'downhill_specialist' || resolvedArchetype === 'speed')) ||
      (disc === 'SG' && (resolvedArchetype === 'downhill_specialist' || resolvedArchetype === 'speed' || resolvedArchetype === 'all_rounder')) ||
      (disc === 'GS' && (resolvedArchetype === 'tech' || resolvedArchetype === 'all_rounder')) ||
      (disc === 'SL' && (resolvedArchetype === 'slalom_specialist' || resolvedArchetype === 'tech'));
    const base = rng.range(minPts, maxPts);
    const pts = isSpec ? base : base + rng.range(18, 65);
    return roundTo(clamp(pts, 0, 990), 2);
  };

  const resolvedNation = nationality || rng.pick(NATIONS);
  const firstPool = g === 'W' ? FIRST_NAMES_W : FIRST_NAMES_M;
  const resolvedName = name || `${rng.pick(firstPool)} ${rng.pick(LAST_NAMES)}`;
  const resolvedId = id || `ai_${tier}_${Math.floor(stableUnitHash(`${seed}:${resolvedName}`) * 1e6)}`;

  const athlete = {
    id: resolvedId,
    name: resolvedName,
    gender: g,
    nationality: resolvedNation,
    birthDate,
    age: resolvedAge,
    isPlayer: false,
    tier,
    archetype: resolvedArchetype,
    intrinsic,
    extrinsic,
    condition: {
      fatigue: roundTo(rng.range(4, 18), 1),
      form: roundTo(rng.range(42, 62), 1), // 0–100 (50 neutral)
      morale: roundTo(rng.range(48, 72), 1),
      sharpness: roundTo(rng.range(50, 75), 1),
    },
    injury: {
      active: false,
      bodyPart: null,
      severity: null,
      recoveryDays: 0,
      history: [],
    },
    finances: {
      balanceEur: Math.round(rng.range(cfg.balanceRange[0], cfg.balanceRange[1])),
      monthlyExpenseEur: cfg.monthlyExpense,
      fundingTier: cfg.fundingTier,
      sponsors:
        tier === 'wc'
          ? [{ name: 'Alpine Ski Brand Pool', annualEur: Math.round(rng.range(35000, 180000)) }]
          : tier === 'ec'
            ? [{ name: 'Regional Equipment Bonus', annualEur: Math.round(rng.range(4000, 16000)) }]
            : [],
    },
    fis: {
      fisCode: `${100000 + Math.floor(stableUnitHash(`fis:${resolvedId}`) * 899999)}`,
      points: {
        DH: makeFisPts('DH'),
        SG: makeFisPts('SG'),
        GS: makeFisPts('GS'),
        SL: makeFisPts('SL'),
      },
      wcslPoints: { DH: 0, SG: 0, GS: 0, SL: 0 },
      wcPoints: { DH: 0, SG: 0, GS: 0, SL: 0, overall: 0 },
      careerStarts: tier === 'entry' ? rng.int(0, 12) : tier === 'fis' ? rng.int(15, 70) : rng.int(60, 220),
      careerWins: tier === 'wc' ? rng.int(0, 14) : 0,
      careerPodiums: tier === 'wc' ? rng.int(0, 32) : 0,
      careerDnfs: rng.int(2, 28),
    },
    equipmentSlots: {
      quiverIds: [],
      activeByDiscipline: { DH: null, SG: null, GS: null, SL: null },
      skiTechTier:
        tier === 'wc'
          ? 'dedicated_wc_serviceman'
          : tier === 'ec'
            ? 'national_pool_tech'
            : tier === 'fis'
              ? 'club_tech'
              : 'self_tuned',
    },
    scoutingIntel: createInitialScoutingIntel({ isPlayer: false, tier }),
  };

  return athlete;
}

// --- Unrestricted Player Builder ---

/**
 * Creates a player career athlete.
 * Can roll realistic starting genetics from seed+tier OR freely override ANY
 * Intrinsic or Extrinsic rating (no AI ceiling caps enforced on player customization).
 */
export function createPlayerAthlete({
  id = 'player_main',
  name = 'Alex Mercer',
  gender = 'M',
  nationality = 'AUT',
  age = 16,
  birthDate = null,
  seasonYear = 2026,
  tier = 'entry',
  archetype = 'balanced',
  seed = 'player-seed-1',
  intrinsic = {},
  extrinsic = {},
  condition = {},
  finances = {},
  fis = {},
  skiTechTier = null,
  revealAll = false,
} = {}) {
  const base = generateAiAthlete({
    seed,
    tier,
    gender,
    age,
    archetype,
    nationality,
    name,
    id,
    seasonYear,
  });

  const resolvedAge = clamp(Math.round(age), 15, 45);
  const g = gender === 'W' ? 'W' : 'M';

  // Apply unrestricted Intrinsic overrides (safe physics bounds only)
  const adultHeightM =
    intrinsic.adultHeightM != null
      ? roundTo(clamp(intrinsic.adultHeightM, 1.48, 2.08), 3)
      : base.intrinsic.adultHeightM;

  const currentHeightM =
    intrinsic.currentHeightM != null
      ? roundTo(clamp(intrinsic.currentHeightM, 1.45, 2.08), 3)
      : computeCurrentHeight(adultHeightM, resolvedAge, g);

  const skeletalFrame = SKELETAL_FRAMES.includes(intrinsic.skeletalFrame)
    ? intrinsic.skeletalFrame
    : base.intrinsic.skeletalFrame;

  const mergedIntrinsic = {
    adultHeightM,
    currentHeightM,
    skeletalFrame,
    fastTwitch: intrinsic.fastTwitch != null ? clampRating(intrinsic.fastTwitch) : base.intrinsic.fastTwitch,
    slowTwitch: intrinsic.slowTwitch != null ? clampRating(intrinsic.slowTwitch) : base.intrinsic.slowTwitch,
    reflexProprioception:
      intrinsic.reflexProprioception != null
        ? clampRating(intrinsic.reflexProprioception)
        : base.intrinsic.reflexProprioception,
    structuralResilience:
      intrinsic.structuralResilience != null
        ? clampRating(intrinsic.structuralResilience)
        : base.intrinsic.structuralResilience,
    fearThreshold:
      intrinsic.fearThreshold != null ? clampRating(intrinsic.fearThreshold) : base.intrinsic.fearThreshold,
    trainability:
      intrinsic.trainability != null ? clampRating(intrinsic.trainability) : base.intrinsic.trainability,
    riskAppetite:
      intrinsic.riskAppetite != null ? clampRating(intrinsic.riskAppetite) : base.intrinsic.riskAppetite,
    temperament: 'calculated',
  };

  mergedIntrinsic.temperament = TEMPERAMENTS.includes(intrinsic.temperament)
    ? intrinsic.temperament
    : deriveTemperament(mergedIntrinsic);

  // Apply unrestricted Extrinsic overrides (player can go 1–99 freely)
  const massBounds = getHealthyMassBounds(currentHeightM, skeletalFrame, g);
  const mergedExtrinsic = {
    massKg:
      extrinsic.massKg != null
        ? roundTo(clamp(extrinsic.massKg, 45, 115), 1)
        : roundTo(clamp(base.extrinsic.massKg, massBounds.minKg, massBounds.maxKg), 1),
  };

  for (const key of EXTRINSIC_RATING_KEYS) {
    mergedExtrinsic[key] =
      extrinsic[key] != null ? clampRating(extrinsic[key]) : base.extrinsic[key];
  }

  return {
    ...base,
    id,
    name,
    gender: g,
    nationality,
    age: resolvedAge,
    birthDate: birthDate || `${seasonYear - resolvedAge}-01-15`,
    isPlayer: true,
    tier,
    archetype,
    intrinsic: mergedIntrinsic,
    extrinsic: mergedExtrinsic,
    condition: {
      ...base.condition,
      ...condition,
    },
    finances: {
      ...base.finances,
      ...finances,
      sponsors: finances.sponsors ? finances.sponsors.map((s) => ({ ...s })) : base.finances.sponsors,
    },
    fis: {
      ...base.fis,
      ...fis,
      points: { ...base.fis.points, ...(fis.points || {}) },
      wcslPoints: { ...base.fis.wcslPoints, ...(fis.wcslPoints || {}) },
      wcPoints: { ...base.fis.wcPoints, ...(fis.wcPoints || {}) },
    },
    equipmentSlots: {
      ...base.equipmentSlots,
      skiTechTier: skiTechTier || base.equipmentSlots.skiTechTier,
    },
    scoutingIntel: createInitialScoutingIntel({ isPlayer: true, tier, revealAll }),
  };
}

// --- Curated Benchmark Presets (for Physics Testing & Step 2.4 Sandbox) ---

export const PRESET_ATHLETE_IDS = Object.freeze([
  'wc_ice_specialist',
  'wc_slush_bruiser',
  'wc_speed_daredevil',
  'wc_composed_technician',
  'glass_knees_phenom',
  'iron_knees_grinder',
  'entry_rookie_15',
]);

export function createPresetAthlete(presetId) {
  switch (presetId) {
    case 'wc_ice_specialist':
      return createPlayerAthlete({
        id: 'preset_ice_spec',
        name: 'Manuel Eisner',
        gender: 'M',
        nationality: 'AUT',
        age: 26,
        tier: 'wc',
        archetype: 'slalom_specialist',
        seed: 'preset-ice',
        intrinsic: {
          adultHeightM: 1.76,
          skeletalFrame: 'compact',
          fastTwitch: 90,
          slowTwitch: 64,
          reflexProprioception: 93,
          structuralResilience: 74,
          fearThreshold: 70,
          trainability: 84,
          riskAppetite: 64,
        },
        extrinsic: {
          massKg: 74,
          legStrength: 86,
          coreStability: 91,
          stamina: 78,
          carvingEdgeFeel: 94,
          glidingAero: 72,
          quickFeetRhythm: 95,
          startPush: 90,
          jumpTerrainTech: 74,
          recoverySave: 92,
          iceGrip: 97,
          softSlushFeel: 56,
          rutRoughHandling: 72,
          courseLineIQ: 90,
          raceComposure: 88,
          consistency: 86,
        },
        skiTechTier: 'dedicated_wc_serviceman',
      });

    case 'wc_slush_bruiser':
      return createPlayerAthlete({
        id: 'preset_slush_bruiser',
        name: 'Torstein Solbakken',
        gender: 'M',
        nationality: 'NOR',
        age: 27,
        tier: 'wc',
        archetype: 'all_rounder',
        seed: 'preset-slush',
        intrinsic: {
          adultHeightM: 1.87,
          skeletalFrame: 'heavy',
          fastTwitch: 74,
          slowTwitch: 89,
          reflexProprioception: 81,
          structuralResilience: 88,
          fearThreshold: 84,
          trainability: 82,
          riskAppetite: 62,
        },
        extrinsic: {
          massKg: 96,
          legStrength: 95,
          coreStability: 92,
          stamina: 93,
          carvingEdgeFeel: 84,
          glidingAero: 89,
          quickFeetRhythm: 76,
          startPush: 80,
          jumpTerrainTech: 88,
          recoverySave: 85,
          iceGrip: 60,
          softSlushFeel: 96,
          rutRoughHandling: 96,
          courseLineIQ: 86,
          raceComposure: 84,
          consistency: 87,
        },
        skiTechTier: 'dedicated_wc_serviceman',
      });

    case 'wc_speed_daredevil':
      return createPlayerAthlete({
        id: 'preset_daredevil',
        name: 'Beat Vonlanthen',
        gender: 'M',
        nationality: 'SUI',
        age: 28,
        tier: 'wc',
        archetype: 'downhill_specialist',
        seed: 'preset-daredevil',
        intrinsic: {
          adultHeightM: 1.89,
          skeletalFrame: 'heavy',
          fastTwitch: 82,
          slowTwitch: 84,
          reflexProprioception: 80,
          structuralResilience: 68,
          fearThreshold: 96,
          trainability: 80,
          riskAppetite: 95,
          temperament: 'daredevil',
        },
        extrinsic: {
          massKg: 98,
          legStrength: 93,
          coreStability: 86,
          stamina: 88,
          carvingEdgeFeel: 83,
          glidingAero: 96,
          quickFeetRhythm: 66,
          startPush: 84,
          jumpTerrainTech: 95,
          recoverySave: 78,
          iceGrip: 82,
          softSlushFeel: 80,
          rutRoughHandling: 86,
          courseLineIQ: 82,
          raceComposure: 66,
          consistency: 61,
        },
        skiTechTier: 'dedicated_wc_serviceman',
      });

    case 'wc_composed_technician':
      return createPlayerAthlete({
        id: 'preset_composed',
        name: 'Elena Cavalli',
        gender: 'W',
        nationality: 'ITA',
        age: 25,
        tier: 'wc',
        archetype: 'tech',
        seed: 'preset-composed',
        intrinsic: {
          adultHeightM: 1.71,
          skeletalFrame: 'medium',
          fastTwitch: 83,
          slowTwitch: 79,
          reflexProprioception: 90,
          structuralResilience: 80,
          fearThreshold: 80,
          trainability: 88,
          riskAppetite: 36,
          temperament: 'ice_cold',
        },
        extrinsic: {
          massKg: 67,
          legStrength: 86,
          coreStability: 90,
          stamina: 86,
          carvingEdgeFeel: 93,
          glidingAero: 82,
          quickFeetRhythm: 90,
          startPush: 82,
          jumpTerrainTech: 80,
          recoverySave: 88,
          iceGrip: 89,
          softSlushFeel: 84,
          rutRoughHandling: 84,
          courseLineIQ: 94,
          raceComposure: 95,
          consistency: 94,
        },
        skiTechTier: 'dedicated_wc_serviceman',
      });

    case 'glass_knees_phenom':
      return createPlayerAthlete({
        id: 'preset_glass_knees',
        name: 'Caleb Vance',
        gender: 'M',
        nationality: 'USA',
        age: 21,
        tier: 'wc',
        archetype: 'all_rounder',
        seed: 'preset-glass',
        intrinsic: {
          adultHeightM: 1.83,
          skeletalFrame: 'medium',
          fastTwitch: 95,
          slowTwitch: 80,
          reflexProprioception: 94,
          structuralResilience: 18, // Brutal genetic flaw
          fearThreshold: 89,
          trainability: 95,
          riskAppetite: 84,
        },
        extrinsic: {
          massKg: 84,
          legStrength: 90,
          coreStability: 84,
          stamina: 84,
          carvingEdgeFeel: 92,
          glidingAero: 90,
          quickFeetRhythm: 91,
          startPush: 94,
          jumpTerrainTech: 91,
          recoverySave: 89,
          iceGrip: 88,
          softSlushFeel: 84,
          rutRoughHandling: 76,
          courseLineIQ: 88,
          raceComposure: 80,
          consistency: 78,
        },
        skiTechTier: 'national_pool_tech',
      });

    case 'iron_knees_grinder':
      return createPlayerAthlete({
        id: 'preset_iron_knees',
        name: 'Stefan Lindner',
        gender: 'M',
        nationality: 'GER',
        age: 29,
        tier: 'ec',
        archetype: 'balanced',
        seed: 'preset-iron',
        intrinsic: {
          adultHeightM: 1.82,
          skeletalFrame: 'heavy',
          fastTwitch: 60,
          slowTwitch: 91,
          reflexProprioception: 72,
          structuralResilience: 96, // Indestructible
          fearThreshold: 76,
          trainability: 68,
          riskAppetite: 48,
          temperament: 'grinder',
        },
        extrinsic: {
          massKg: 91,
          legStrength: 85,
          coreStability: 88,
          stamina: 92,
          carvingEdgeFeel: 79,
          glidingAero: 82,
          quickFeetRhythm: 72,
          startPush: 68,
          jumpTerrainTech: 79,
          recoverySave: 80,
          iceGrip: 78,
          softSlushFeel: 82,
          rutRoughHandling: 90,
          courseLineIQ: 84,
          raceComposure: 86,
          consistency: 88,
        },
        skiTechTier: 'national_pool_tech',
      });

    case 'entry_rookie_15':
      return createPlayerAthlete({
        id: 'preset_rookie_15',
        name: 'Kai Delgado',
        gender: 'M',
        nationality: 'PHI',
        age: 15,
        tier: 'entry',
        archetype: 'balanced',
        seed: 'preset-rookie-15',
        intrinsic: {
          adultHeightM: 1.79,
          skeletalFrame: 'medium',
          fastTwitch: 74,
          slowTwitch: 68,
          reflexProprioception: 79,
          structuralResilience: 66,
          fearThreshold: 71,
          trainability: 84,
          riskAppetite: 68,
        },
        extrinsic: {
          massKg: 66,
          legStrength: 44,
          coreStability: 46,
          stamina: 48,
          carvingEdgeFeel: 47,
          glidingAero: 42,
          quickFeetRhythm: 51,
          startPush: 49,
          jumpTerrainTech: 38,
          recoverySave: 45,
          iceGrip: 41,
          softSlushFeel: 46,
          rutRoughHandling: 39,
          courseLineIQ: 44,
          raceComposure: 43,
          consistency: 42,
        },
        finances: {
          balanceEur: 4200,
          monthlyExpenseEur: 1650,
          fundingTier: 'self_funded',
          sponsors: [],
        },
        skiTechTier: 'self_tuned',
      });

    default:
      throw new Error(`Unknown presetId "${presetId}". Valid: ${PRESET_ATHLETE_IDS.join(', ')}`);
  }
}

// --- Schema Validator ---

export function validateAthlete(athlete) {
  const errors = [];
  if (!athlete || typeof athlete !== 'object') {
    return { valid: false, errors: ['Athlete must be an object'] };
  }

  if (!athlete.id) errors.push('Missing id');
  if (!athlete.name) errors.push('Missing name');
  if (athlete.gender !== 'M' && athlete.gender !== 'W') errors.push(`Invalid gender: ${athlete.gender}`);
  if (!Number.isFinite(athlete.age) || athlete.age < 14 || athlete.age > 55) {
    errors.push(`Invalid age: ${athlete.age}`);
  }

  const i = athlete.intrinsic;
  if (!i) {
    errors.push('Missing intrinsic object');
  } else {
    if (!Number.isFinite(i.adultHeightM) || i.adultHeightM < 1.45 || i.adultHeightM > 2.08) {
      errors.push(`adultHeightM out of bounds: ${i.adultHeightM}`);
    }
    if (!Number.isFinite(i.currentHeightM) || i.currentHeightM < 1.45 || i.currentHeightM > 2.08) {
      errors.push(`currentHeightM out of bounds: ${i.currentHeightM}`);
    }
    if (!SKELETAL_FRAMES.includes(i.skeletalFrame)) {
      errors.push(`Invalid skeletalFrame: ${i.skeletalFrame}`);
    }
    if (!TEMPERAMENTS.includes(i.temperament)) {
      errors.push(`Invalid temperament: ${i.temperament}`);
    }
    for (const k of INTRINSIC_RATING_KEYS) {
      if (!Number.isFinite(i[k]) || i[k] < 1 || i[k] > 99) {
        errors.push(`Intrinsic ${k} out of [1, 99]: ${i[k]}`);
      }
    }
  }

  const e = athlete.extrinsic;
  if (!e) {
    errors.push('Missing extrinsic object');
  } else {
    if (!Number.isFinite(e.massKg) || e.massKg < 45 || e.massKg > 115) {
      errors.push(`massKg out of Step 1 bounds [45, 115]: ${e.massKg}`);
    }
    for (const k of EXTRINSIC_RATING_KEYS) {
      if (!Number.isFinite(e[k]) || e[k] < 1 || e[k] > 99) {
        errors.push(`Extrinsic ${k} out of [1, 99]: ${e[k]}`);
      }
    }
  }

  if (!athlete.finances || !Number.isFinite(athlete.finances.balanceEur)) {
    errors.push('Missing finances.balanceEur');
  }
  if (!athlete.condition || !Number.isFinite(athlete.condition.fatigue)) {
    errors.push('Missing condition.fatigue');
  }
  if (!athlete.scoutingIntel || !athlete.scoutingIntel.traits) {
    errors.push('Missing scoutingIntel.traits');
  }

  return { valid: errors.length === 0, errors };
}
