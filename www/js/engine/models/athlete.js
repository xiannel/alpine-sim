/**
 * alpine-sim — Athlete Model v2.0 (Step 4B.2)
 *
 * Implements the locked Athlete Design Spec v2.0:
 *  - Area 1: Intrinsic Genetics (Body + 7 Physical/Wiring Ratings),
 *            Extrinsic Skills (Physical, Technical, Snow Mastery Retention,
 *            Racecraft, 4 Discipline Craft ratings) + lightweight disciplineBias
 *  - Area 2: 13-Value Hard-Locked Alpine Nature (+ Tier 1/2/3), 4 Hidden Career DNA
 *            Ratings, and 3-mode Fog of War ('authentic' | 'balanced' | 'open_sheet')
 *  - Area 3: Condition (acuteFatigue, chronicLoad, sharpness, form, morale, crashYips),
 *            Symmetrical Aging Curve (3 split clocks), 4-Zone Permanent Wear & Health
 *
 * Pure headless ES Module (zero DOM dependencies).
 */

import { createRng } from '../physics/prng.js';

export const ATHLETE_SCHEMA_VERSION = '2.0';

export const SKELETAL_FRAMES = Object.freeze(['compact', 'medium', 'heavy']);
export const ATHLETE_TIERS = Object.freeze(['entry', 'fis', 'ec', 'wc']);
const DISCIPLINES = Object.freeze(['DH', 'SG', 'GS', 'SL']);
export const DISCIPLINE_CRAFT_KEYS = Object.freeze(['sl', 'gs', 'sg', 'dh']);
export const DISCIPLINE_BIASES = Object.freeze([
  'sl',
  'gs',
  'tech',
  'all_round',
  'speed',
  'sg',
  'dh',
]);

// Legacy archetype list preserved for backward compatibility with Step 2/3 callers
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

// --- Area 2: 13-Value Hard-Locked Alpine Nature Grid ---

export const NATURE_AXES = Object.freeze(['attack', 'composure', 'drive', 'nerve']);
export const NATURE_TIERS = Object.freeze([1, 2, 3]);
export const NATURE_TIER_MAGNITUDES = Object.freeze({ 1: 0.05, 2: 0.10, 3: 0.15 });

export const NATURE_SPECS = Object.freeze({
  fierce: Object.freeze({ id: 'fierce', label: 'Fierce', boost: 'attack', penalty: 'composure' }),
  relentless: Object.freeze({ id: 'relentless', label: 'Relentless', boost: 'attack', penalty: 'nerve' }),
  wild: Object.freeze({ id: 'wild', label: 'Wild', boost: 'attack', penalty: 'drive' }),
  calculated: Object.freeze({ id: 'calculated', label: 'Calculated', boost: 'composure', penalty: 'attack' }),
  stoic: Object.freeze({ id: 'stoic', label: 'Stoic', boost: 'composure', penalty: 'drive' }),
  clinical: Object.freeze({ id: 'clinical', label: 'Clinical', boost: 'composure', penalty: 'nerve' }),
  obsessive: Object.freeze({ id: 'obsessive', label: 'Obsessive', boost: 'drive', penalty: 'composure' }),
  grinder: Object.freeze({ id: 'grinder', label: 'Grinder', boost: 'drive', penalty: 'attack' }),
  monastic: Object.freeze({ id: 'monastic', label: 'Monastic', boost: 'drive', penalty: 'nerve' }),
  fearless: Object.freeze({ id: 'fearless', label: 'Fearless', boost: 'nerve', penalty: 'composure' }),
  clutch: Object.freeze({ id: 'clutch', label: 'Clutch', boost: 'nerve', penalty: 'drive' }),
  steadfast: Object.freeze({ id: 'steadfast', label: 'Steadfast', boost: 'nerve', penalty: 'attack' }),
  composed: Object.freeze({ id: 'composed', label: 'Composed', boost: null, penalty: null }),
});

export const ALPINE_NATURES = Object.freeze(Object.keys(NATURE_SPECS));
// Backward-compatible export alias for any Step 2 callers
export const TEMPERAMENTS = ALPINE_NATURES;

export const VISIBILITY_MODES = Object.freeze(['authentic', 'balanced', 'open_sheet']);
export const AGING_CURVES = Object.freeze(['early_bloomer', 'normal', 'late_bloomer']);
export const HEALTH_WEAR_ZONES = Object.freeze(['knees', 'back', 'upperBody', 'head']);

// 7 fixed core physical & wiring genetic ratings
// Note: fiberBias is 0–100 (0=slow-twitch endurance, 100=fast-twitch explosiveness); all others 1–99
export const INTRINSIC_RATING_KEYS = Object.freeze([
  'fiberBias',
  'aerobicCeiling',
  'reflexProprioception',
  'structuralResilience',
  'speedNerve',
  'riskAppetite',
  'trainability',
]);

// 4 hidden Career DNA intrinsic ratings (1–99)
export const CAREER_DNA_KEYS = Object.freeze([
  'workEthic',
  'bigStageNerve',
  'mentalResilience',
  'ambition',
]);

// 14 trainable 1–99 core extrinsic ratings (+ massKg + 4 disciplineCraft ratings)
export const EXTRINSIC_RATING_KEYS = Object.freeze([
  // Physical (massKg + 3)
  'legStrength',
  'coreStability',
  'stamina',
  // Technical (5; startPush folded into legStrength + fiberBias)
  'carvingEdgeFeel',
  'glidingAero',
  'quickFeetRhythm',
  'jumpTerrainTech',
  'recoverySave',
  // Snow Mastery — Surface Retention Multipliers (3)
  'iceGrip',
  'softSlushFeel',
  'rutRoughHandling',
  // Racecraft (3)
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
    'jumpTerrainTech',
    'recoverySave',
  ]),
  snowMastery: Object.freeze(['iceGrip', 'softSlushFeel', 'rutRoughHandling']),
  racecraft: Object.freeze(['courseLineIQ', 'raceComposure', 'consistency']),
  mental: Object.freeze(['courseLineIQ', 'raceComposure', 'consistency']),
  disciplineCraft: DISCIPLINE_CRAFT_KEYS,
});

const LEGACY_TEMPERAMENT_MAP = Object.freeze({
  daredevil: { nature: 'fearless', tier: 3 },
  aggressive: { nature: 'fierce', tier: 2 },
  volatile: { nature: 'wild', tier: 2 },
  ice_cold: { nature: 'clinical', tier: 2 },
  calculated: { nature: 'calculated', tier: 2 },
  grinder: { nature: 'grinder', tier: 2 },
});

const ARCHETYPE_TO_BIAS = Object.freeze({
  downhill_specialist: 'dh',
  speed: 'speed',
  all_rounder: 'all_round',
  tech: 'tech',
  slalom_specialist: 'sl',
  balanced: 'all_round',
});

const BIAS_TO_ARCHETYPE = Object.freeze({
  dh: 'downhill_specialist',
  sg: 'speed',
  speed: 'speed',
  all_round: 'all_rounder',
  tech: 'tech',
  gs: 'tech',
  sl: 'slalom_specialist',
});

const TIER_CONFIG = Object.freeze({
  entry: {
    intrinsicMean: 50,
    intrinsicSd: 11,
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
    intrinsicMean: 56,
    intrinsicSd: 11,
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
    intrinsicMean: 65,
    intrinsicSd: 10,
    devMin: 0.68,
    devMax: 0.86,
    ageMin: 19,
    ageMax: 28,
    fisPtsRange: [18, 46],
    fundingTier: 'national_b_team',
    balanceRange: [18000, 65000],
    monthlyExpense: 6200,
    baseScoutConf: 0.44,
  },
  wc: {
    intrinsicMean: 76,
    intrinsicSd: 9,
    devMin: 0.82,
    devMax: 0.97,
    ageMin: 21,
    ageMax: 34,
    fisPtsRange: [0.5, 18],
    fundingTier: 'national_a_team',
    balanceRange: [65000, 320000],
    monthlyExpense: 14500,
    baseScoutConf: 0.68,
  },
});

const NATIONS = Object.freeze([
  'AUT', 'SUI', 'NOR', 'ITA', 'FRA', 'USA', 'GER', 'SWE', 'CAN', 'SLO', 'CRO', 'JPN', 'FIN', 'CZE', 'GBR', 'AND', 'POL',
]);

const FIRST_NAMES_M = Object.freeze([
  'Lukas', 'Marco', 'Henrik', 'Matteo', 'Clement', 'River', 'Linus', 'Filip', 'Alexis', 'Dominik',
  'Stefan', 'Atle', 'Loic', 'Manuel', 'Vincent', 'Daniel', 'Fabian', 'Johannes', 'Adrian', 'Tobias',
]);

const FIRST_NAMES_W = Object.freeze([
  'Lena', 'Lara', 'Mikaela', 'Sofia', 'Federica', 'Sara', 'Katharina', 'Wendy', 'Corinne', 'Marta',
  'Alice', 'Paula', 'Petra', 'Emma', 'Zrinka', 'Kajsa', 'Camille', 'Cornelia', 'Stephanie', 'Clara',
]);

const LAST_NAMES = Object.freeze([
  'Gruber', 'Meillard', 'Kristoffersen', 'Paris', 'Noel', 'Radamus', 'Strasser', 'Zubcic', 'Pinturault', 'Bauer',
  'Hofer', 'Solberg', 'Feller', 'Kriechmayr', 'Schwarz', 'Caviezel', 'Haugan', 'Vogt', 'Keller', 'Steiner',
  'Goggia', 'Brignone', 'Hector', 'Holdener', 'Suter', 'Gut', 'Liensberger', 'Rast', 'Aicher', 'Moltzan',
]);

// --- Utility Helpers ---

function clamp(v, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function clampRating(v) {
  return Math.round(clamp(v, 1, 99));
}

function clampPct(v) {
  return Math.round(clamp(v, 0, 100));
}

function clampCraft(v) {
  return Math.round(clamp(v, 0, 99));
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
        : () => raw.random();

  return {
    next,
    range(min, max) {
      return min + next() * (max - min);
    },
    int(min, max) {
      return Math.floor(min + next() * (max - min + 1));
    },
    pick(arr) {
      return arr[Math.floor(next() * arr.length)];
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
  let h = 2166136261;
  const s = String(str);
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100000) / 100000;
}

// --- Area 1: Body Growth & Healthy Mass Bounds ---

/**
 * Computes current stature from fixed adult genetic height and age.
 * Matures ages 15–19, then locks permanently.
 */
export function computeCurrentHeight(adultHeightM, age, gender = 'M') {
  const adult = clamp(adultHeightM, 1.50, 2.08);
  const a = clamp(age, 14, 50);
  if (a >= 19) return roundTo(adult, 3);
  if (gender === 'W') {
    const frac = a <= 15 ? 0.978 : a <= 16 ? 0.988 : a <= 17 ? 0.995 : 0.999;
    return roundTo(adult * frac, 3);
  }
  const frac = a <= 15 ? 0.945 : a <= 16 ? 0.968 : a <= 17 ? 0.985 : 0.995;
  return roundTo(adult * frac, 3);
}

/**
 * Computes healthy athletic weight bounds (kg) from current height, skeletalFrame, and gender.
 */
export function getHealthyMassBounds(heightM, skeletalFrame = 'medium', gender = 'M') {
  const h = clamp(heightM, 1.45, 2.08);
  const h2 = h * h;
  const isW = gender === 'W';

  const bmiTable = isW
    ? {
        compact: [19.4, 22.8],
        medium: [21.2, 24.8],
        heavy: [23.2, 27.2],
      }
    : {
        compact: [21.4, 24.8],
        medium: [23.4, 27.2],
        heavy: [25.6, 29.8],
      };

  const [minBmi, maxBmi] = bmiTable[skeletalFrame] || bmiTable.medium;
  return {
    minKg: roundTo(minBmi * h2, 1),
    maxKg: roundTo(maxBmi * h2, 1),
    idealKg: roundTo(((minBmi + maxBmi) * 0.5) * h2, 1),
  };
}

// --- Area 2: Alpine Nature Modifiers & Formatting ---

/**
 * Returns the 4-axis effective modifiers (`attack`, `composure`, `drive`, `nerve`)
 * for a given hard-locked Alpine Nature and Tier (1/2/3 => ±5% / ±10% / ±15%).
 */
export function getNatureModifiers(nature = 'composed', natureTier = 1) {
  const spec = NATURE_SPECS[nature] || NATURE_SPECS.composed;
  const tier = NATURE_TIERS.includes(Number(natureTier)) ? Number(natureTier) : 1;
  const mag = spec.boost ? (NATURE_TIER_MAGNITUDES[tier] ?? 0.05) : 0;

  const deltas = { attack: 0, composure: 0, drive: 0, nerve: 0 };
  if (spec.boost) deltas[spec.boost] = +mag;
  if (spec.penalty) deltas[spec.penalty] = -mag;

  return {
    nature: spec.id,
    label: spec.label,
    tier,
    magnitude: mag,
    boostAxis: spec.boost,
    penaltyAxis: spec.penalty,
    deltas,
    multipliers: {
      attack: roundTo(1 + deltas.attack, 3),
      composure: roundTo(1 + deltas.composure, 3),
      drive: roundTo(1 + deltas.drive, 3),
      nerve: roundTo(1 + deltas.nerve, 3),
    },
  };
}

/**
 * Formats an Alpine Nature cleanly for UI display, e.g.:
 *  - style 'roman': 'Fierce II' (or 'Composed')
 *  - style 'dots':  'Fierce ●●○' (or 'Composed')
 */
export function formatNatureLabel(nature = 'composed', natureTier = 1, style = 'roman') {
  const spec = NATURE_SPECS[nature] || NATURE_SPECS.composed;
  if (spec.id === 'composed') return spec.label;
  const tier = NATURE_TIERS.includes(Number(natureTier)) ? Number(natureTier) : 1;
  if (style === 'dots') {
    const dots = '●'.repeat(tier) + '○'.repeat(3 - tier);
    return `${spec.label} ${dots}`;
  }
  const roman = tier === 1 ? 'I' : tier === 2 ? 'II' : 'III';
  return `${spec.label} ${roman}`;
}

/**
 * Deterministically derives an Alpine Nature & Tier from intrinsic personality cues
 * when not explicitly specified.
 */
export function deriveNature(intrinsic = {}, careerDna = {}) {
  const attack = intrinsic.riskAppetite ?? 55;
  const nerve = intrinsic.speedNerve ?? 55;
  const drive = careerDna.workEthic ?? intrinsic.trainability ?? 55;
  const composure = 100 - Math.abs(attack - 55) * 0.65 + (careerDna.mentalResilience ?? 55) * 0.45 - 20;

  const scores = [
    { axis: 'attack', val: attack },
    { axis: 'nerve', val: nerve },
    { axis: 'drive', val: drive },
    { axis: 'composure', val: composure },
  ].sort((a, b) => b.val - a.val);

  const spread = scores[0].val - scores[3].val;
  if (spread < 9) {
    return { nature: 'composed', natureTier: 1 };
  }

  const boost = scores[0].axis;
  const penalty = scores[3].axis;
  const matched = Object.values(NATURE_SPECS).find(
    (s) => s.boost === boost && s.penalty === penalty
  );
  const tier = spread >= 28 ? 3 : spread >= 17 ? 2 : 1;
  return {
    nature: matched ? matched.id : 'composed',
    natureTier: tier,
  };
}

// Backward-compatible alias
export function deriveTemperament(intrinsic = {}, careerDna = {}) {
  return deriveNature(intrinsic, careerDna).nature;
}

// --- Area 3: Symmetrical Aging Curve (3 Split Clocks) ---

/**
 * Pure window shift (±2.5 yrs) on 3 split physiological clocks:
 *  - quickness: reflexes / quick feet / fast-twitch peak early
 *  - strength:  leg strength / power / gliding peak mid-career
 *  - racecraft: courseLineIQ / snow mastery / composure peak latest
 * Never inflates maximum ceiling above genetic `trainability`.
 */
export function getAgingCurvePhase(age, agingCurve = 'normal') {
  const a = clamp(age, 15, 45);
  const shift = agingCurve === 'early_bloomer' ? -2.5 : agingCurve === 'late_bloomer' ? +2.5 : 0;

  const clockFactor = (peakStart, peakEnd, risePerYr, decayPerYr) => {
    const ps = peakStart + shift;
    const pe = peakEnd + shift;
    if (a < ps) {
      return roundTo(clamp(1.0 - (ps - a) * risePerYr, 0.52, 1.0), 3);
    }
    if (a <= pe) return 1.0;
    return roundTo(clamp(1.0 - (a - pe) * decayPerYr, 0.68, 1.0), 3);
  };

  return {
    agingCurve,
    shiftYears: shift,
    quickness: clockFactor(21, 27, 0.050, 0.028),
    strength: clockFactor(23, 30, 0.048, 0.022),
    racecraft: clockFactor(25, 34, 0.042, 0.012),
  };
}

// --- Genetic Ceilings & Discipline Ratings ---

/**
 * Computes hard genetic ceilings (1–99) for every Extrinsic skill from fixed v2.0 genetics.
 * Aging curve NEVER inflates these ceilings.
 */
export function computeExtrinsicCeilings(intrinsic, gender = 'M') {
  const fiber = clamp(intrinsic.fiberBias ?? 50, 0, 100);
  const aero = clampRating(intrinsic.aerobicCeiling ?? 55);
  const rp = clampRating(intrinsic.reflexProprioception ?? 55);
  const sr = clampRating(intrinsic.structuralResilience ?? 55);
  const nerve = clampRating(intrinsic.speedNerve ?? 55);
  const risk = clampRating(intrinsic.riskAppetite ?? 55);
  const tr = clampRating(intrinsic.trainability ?? 55);
  const h = clamp(intrinsic.adultHeightM ?? (gender === 'W' ? 1.70 : 1.81), 1.50, 2.08);
  const frame = intrinsic.skeletalFrame || 'medium';

  const natureMods = getNatureModifiers(intrinsic.nature, intrinsic.natureTier);
  const trLift = (tr - 50) * 0.24;
  const frameHeavyBonus = frame === 'heavy' ? 6 : frame === 'compact' ? -4 : 0;
  const frameCompactBonus = frame === 'compact' ? 5 : frame === 'heavy' ? -4 : 0;
  const heightNorm = (h - (gender === 'W' ? 1.69 : 1.80)) * 42;

  const fastComp = fiber; // 0..100
  const slowComp = 100 - fiber; // 0..100
  const nerveMod = natureMods.deltas.nerve * 36;
  const compMod = natureMods.deltas.composure * 36;
  const driveMod = natureMods.deltas.drive * 32;
  const atkMod = natureMods.deltas.attack * 24;

  const cap = (v) => clampRating(v);

  return {
    // Physical
    legStrength: cap(42 + fastComp * 0.28 + sr * 0.22 + frameHeavyBonus + trLift + driveMod * 0.5),
    coreStability: cap(40 + sr * 0.26 + rp * 0.22 + aero * 0.14 + trLift),
    stamina: cap(36 + aero * 0.42 + slowComp * 0.22 + trLift + driveMod * 0.6),

    // Technical
    carvingEdgeFeel: cap(38 + rp * 0.36 + fastComp * 0.14 + tr * 0.18 + trLift * 0.6),
    glidingAero: cap(38 + nerve * 0.22 + rp * 0.18 + frameHeavyBonus * 0.8 + heightNorm * 0.5 + trLift + nerveMod * 0.4),
    quickFeetRhythm: cap(36 + rp * 0.36 + fastComp * 0.28 + frameCompactBonus + trLift * 0.7),
    jumpTerrainTech: cap(36 + rp * 0.30 + nerve * 0.28 + sr * 0.10 + trLift * 0.6 + nerveMod * 0.5),
    recoverySave: cap(38 + rp * 0.38 + sr * 0.20 + fastComp * 0.08 + trLift * 0.6),

    // Snow Mastery (Surface Retention Multipliers)
    iceGrip: cap(38 + rp * 0.30 + tr * 0.24 + fastComp * 0.10 + trLift * 0.7),
    softSlushFeel: cap(38 + rp * 0.28 + aero * 0.18 + tr * 0.22 + trLift * 0.7),
    rutRoughHandling: cap(38 + sr * 0.24 + rp * 0.28 + tr * 0.18 + trLift * 0.7),

    // Racecraft
    courseLineIQ: cap(40 + tr * 0.36 + rp * 0.16 + trLift + compMod * 0.3),
    raceComposure: cap(40 + nerve * 0.22 + tr * 0.24 + (100 - Math.abs(risk - 55)) * 0.14 + trLift * 0.6 + compMod),
    consistency: cap(40 + tr * 0.28 + rp * 0.18 + (100 - risk) * 0.14 + trLift * 0.7 + compMod * 0.6 - atkMod * 0.35),

    // Discipline Craft
    disciplineCraft: {
      sl: cap(38 + rp * 0.28 + fastComp * 0.22 + tr * 0.20 + frameCompactBonus * 0.6 + trLift * 0.6),
      gs: cap(40 + rp * 0.26 + fastComp * 0.14 + aero * 0.12 + tr * 0.20 + trLift * 0.6),
      sg: cap(38 + nerve * 0.24 + rp * 0.22 + tr * 0.20 + frameHeavyBonus * 0.5 + trLift * 0.6),
      dh: cap(36 + nerve * 0.30 + sr * 0.18 + tr * 0.18 + frameHeavyBonus * 0.8 + trLift * 0.6),
    },
  };
}

/**
 * Computes transparent 1–99 overall discipline scores (DH, SG, GS, SL)
 * for UI cards, AI seeding, and scouting views.
 */
export function computeDisciplineRatings(athlete) {
  const e = athlete.extrinsic;
  const i = athlete.intrinsic;
  const craft = e.disciplineCraft || { sl: 60, gs: 60, sg: 60, dh: 60 };
  const fastProxy = clamp(i.fiberBias ?? 50, 0, 100);

  // Aligned 72/28 base-to-disciplineCraft blend matching macroSolver.js
  const dhBase =
    (e.glidingAero * 0.22 +
      e.jumpTerrainTech * 0.14 +
      e.carvingEdgeFeel * 0.12 +
      e.legStrength * 0.10 +
      e.coreStability * 0.07 +
      e.courseLineIQ * 0.08 +
      i.speedNerve * 0.11) /
    0.84;
  const dh = clampRating(dhBase * 0.72 + craft.dh * 0.28);

  const sgBase =
    (e.carvingEdgeFeel * 0.18 +
      e.glidingAero * 0.17 +
      e.courseLineIQ * 0.12 +
      e.jumpTerrainTech * 0.10 +
      e.legStrength * 0.09 +
      e.coreStability * 0.07 +
      i.speedNerve * 0.09 +
      e.raceComposure * 0.04) /
    0.86;
  const sg = clampRating(sgBase * 0.72 + craft.sg * 0.28);

  const gsBase =
    (e.carvingEdgeFeel * 0.23 +
      e.legStrength * 0.13 +
      e.coreStability * 0.10 +
      e.quickFeetRhythm * 0.08 +
      e.courseLineIQ * 0.10 +
      e.iceGrip * 0.07 +
      e.stamina * 0.06 +
      e.consistency * 0.07) /
    0.84;
  const gs = clampRating(gsBase * 0.72 + craft.gs * 0.28);

  const slBase =
    (e.quickFeetRhythm * 0.22 +
      e.carvingEdgeFeel * 0.14 +
      i.reflexProprioception * 0.12 +
      e.recoverySave * 0.09 +
      e.rutRoughHandling * 0.07 +
      fastProxy * 0.06 +
      e.courseLineIQ * 0.07 +
      e.raceComposure * 0.06) /
    0.83;
  const sl = clampRating(slBase * 0.72 + craft.sl * 0.28);

  return { DH: dh, SG: sg, GS: gs, SL: sl };
}

// --- Area 2: Fog of War & Scouting Intel ---

const TRAIT_QUALITATIVE_BANDS = Object.freeze({
  fiberBias: [
    [25, 'Endurance Dominant'],
    [44, 'Slow-Twitch Leaning'],
    [56, 'Balanced Fiber Profile'],
    [75, 'Fast-Twitch Leaning'],
    [100, 'Explosive Fast-Twitch'],
  ],
  aerobicCeiling: [
    [35, 'Shallow Engine'],
    [55, 'Solid Aerobic Base'],
    [74, 'High Endurance Ceiling'],
    [88, 'Elite VO2 Engine'],
    [99, 'World-Class Engine'],
  ],
  reflexProprioception: [
    [35, 'Heavy-Footed'],
    [55, 'Steady Balance'],
    [74, 'Sharp Edge Reflexes'],
    [88, 'Cat-Like Balance'],
    [99, 'Generational Feel'],
  ],
  structuralResilience: [
    [35, 'Injury-Prone Frame'],
    [55, 'Average Durability'],
    [74, 'Durable Joints'],
    [88, 'Iron-Kneed'],
    [99, 'Indestructible Build'],
  ],
  speedNerve: [
    [35, 'Speed-Cautious'],
    [55, 'Composed on Flats'],
    [74, 'Bold at 120 km/h'],
    [88, 'Streif-Ready Nerve'],
    [99, 'Ice-Cold Fearless'],
  ],
  riskAppetite: [
    [35, 'Ultra-Safe Tactician'],
    [55, 'Measured Attacker'],
    [74, 'Aggressive Racer'],
    [88, 'Full-Send Gambler'],
    [99, 'Zero-Margin Daredevil'],
  ],
  trainability: [
    [35, 'Slow Adapter'],
    [55, 'Steady Learner'],
    [74, 'Quick Study'],
    [88, 'Rapid Developer'],
    [99, 'Sponge / Prodigy'],
  ],
  workEthic: [
    [35, 'Coasts on Talent'],
    [55, 'Steady Trainer'],
    [74, 'Dedicated Gym Rat'],
    [88, 'Relentless Worker'],
    [99, 'Obsessive Professional'],
  ],
  bigStageNerve: [
    [35, 'Tightens Under Lights'],
    [55, 'Steady Under Pressure'],
    [74, 'Rises in Classics'],
    [88, 'Clutch Performer'],
    [99, 'Born for Championships'],
  ],
  mentalResilience: [
    [35, 'Fragile Confidence'],
    [55, 'Recovers Normally'],
    [74, 'Quick Bounce-Back'],
    [88, 'Teflon Mentality'],
    [99, 'Unshakeable Mind'],
  ],
  ambition: [
    [35, 'Content on Tour'],
    [55, 'Driven Competitor'],
    [74, 'Podium Hunter'],
    [88, 'Crystal Globe Chaser'],
    [99, 'All-Time Great Hunger'],
  ],
});

function getBandLabel(key, val) {
  const bands = TRAIT_QUALITATIVE_BANDS[key];
  if (!bands) return 'Rated';
  for (const [maxVal, label] of bands) {
    if (val <= maxVal) return label;
  }
  return bands[bands.length - 1][1];
}

export function createInitialScoutingIntel({ isPlayer = false, tier = 'entry', revealAll = false } = {}) {
  const cfg = TIER_CONFIG[tier] || TIER_CONFIG.entry;
  const baseConf = revealAll ? 1.0 : isPlayer ? 0.14 : cfg.baseScoutConf;

  const traits = {};
  for (const key of INTRINSIC_RATING_KEYS) {
    let conf = baseConf;
    if (!revealAll && isPlayer) {
      if (key === 'fiberBias' || key === 'aerobicCeiling') conf = 0.36;
      else if (key === 'reflexProprioception' || key === 'riskAppetite') conf = 0.30;
      else if (key === 'speedNerve') conf = 0.22;
      else if (key === 'structuralResilience') conf = 0.08;
      else if (key === 'trainability') conf = 0.18;
    }
    traits[key] = roundTo(clamp(conf, 0, 1), 2);
  }

  for (const key of CAREER_DNA_KEYS) {
    const dnaConf = revealAll ? 1.0 : roundTo(clamp(baseConf * 0.55, 0.04, 0.72), 2);
    traits[key] = dnaConf;
  }

  return {
    isPlayer,
    baseConfidence: roundTo(baseConf, 2),
    traits,
    natureKnown: revealAll || baseConf >= 0.42,
    natureTierKnown: revealAll || baseConf >= 0.65,
    agingCurveKnown: revealAll || baseConf >= 0.78,
    // Compat alias
    temperamentKnown: revealAll || baseConf >= 0.42,
    notes: [],
  };
}

export function revealScoutingIntel(athlete, traitDeltas = {}, note = null) {
  if (!athlete.scoutingIntel) {
    athlete.scoutingIntel = createInitialScoutingIntel({ isPlayer: athlete.isPlayer, tier: athlete.tier });
  }
  const t = athlete.scoutingIntel.traits;
  for (const [key, delta] of Object.entries(traitDeltas)) {
    if (key in t) {
      t[key] = roundTo(clamp((t[key] ?? 0) + Number(delta || 0), 0, 1), 2);
    }
  }
  const riskC = t.riskAppetite ?? 0;
  const nerveC = t.speedNerve ?? 0;
  if (riskC >= 0.45 && nerveC >= 0.40) {
    athlete.scoutingIntel.natureKnown = true;
    athlete.scoutingIntel.temperamentKnown = true;
  }
  if (riskC >= 0.68 && nerveC >= 0.60) {
    athlete.scoutingIntel.natureTierKnown = true;
  }
  if (note) {
    athlete.scoutingIntel.notes.push(String(note));
    if (athlete.scoutingIntel.notes.length > 20) {
      athlete.scoutingIntel.notes.shift();
    }
  }
  return athlete.scoutingIntel;
}

export function recordScoutingEvent(athlete, eventType, detail = '') {
  const events = {
    season_block: {
      deltas: { trainability: 0.16, fiberBias: 0.12, aerobicCeiling: 0.12, workEthic: 0.14 },
      note: 'Training block progress clarified physical ceiling and work ethic.',
    },
    speed_race: {
      deltas: { speedNerve: 0.18, riskAppetite: 0.14, aerobicCeiling: 0.08 },
      note: 'High-speed race run revealed nerve at terminal velocity.',
    },
    tech_race: {
      deltas: { reflexProprioception: 0.16, fiberBias: 0.10, riskAppetite: 0.10 },
      note: 'Technical race highlighted balance reflexes and attack instincts.',
    },
    big_stage_race: {
      deltas: { bigStageNerve: 0.24, mentalResilience: 0.14, speedNerve: 0.08 },
      note: 'High-stakes run revealed true big-stage composure.',
    },
    crash_survived: {
      deltas: { structuralResilience: 0.26, speedNerve: 0.12, mentalResilience: 0.12 },
      note: 'Heavy fall tested joint resilience and mental rebound.',
    },
    injury_suffered: {
      deltas: { structuralResilience: 0.48, mentalResilience: 0.14 },
      note: 'Medical scan after injury exposed true ligament durability.',
    },
    combine_test_sprint: {
      deltas: { fiberBias: 0.22 },
      note: 'Jump/sprint lab profile mapped fast- vs slow-twitch fiber bias.',
    },
    combine_test_vo2: {
      deltas: { aerobicCeiling: 0.24 },
      note: 'VO2 max endurance test measured aerobic ceiling.',
    },
    combine_test_full: {
      deltas: {
        fiberBias: 0.30,
        aerobicCeiling: 0.30,
        reflexProprioception: 0.25,
        structuralResilience: 0.18,
        speedNerve: 0.14,
        riskAppetite: 0.14,
        trainability: 0.18,
      },
      note: 'National sports science lab combine narrowed genetic profile.',
    },
  };

  const spec = events[eventType];
  if (!spec) return athlete.scoutingIntel;
  const fullNote = detail ? `${spec.note} (${detail})` : spec.note;
  return revealScoutingIntel(athlete, spec.deltas, fullNote);
}

function buildTraitViewEntry(key, trueVal, conf, visibilityMode, revealAll, athleteId) {
  const isFiber = key === 'fiberBias';
  const minBound = isFiber ? 0 : 1;
  const maxBound = isFiber ? 100 : 99;

  if (revealAll || visibilityMode === 'open_sheet') {
    return {
      status: 'exact',
      confidence: 1.0,
      value: trueVal,
      range: [trueVal, trueVal],
      label: getBandLabel(key, trueVal),
      display: `${trueVal} (${getBandLabel(key, trueVal)})`,
    };
  }

  const effConf = visibilityMode === 'balanced' ? clamp(conf + 0.30, 0, 0.92) : conf;

  if (effConf < 0.25) {
    return {
      status: 'unknown',
      confidence: roundTo(conf, 2),
      value: null,
      range: null,
      label: 'Unknown',
      display: '???',
    };
  }

  if (effConf < 0.55) {
    return {
      status: 'qualitative',
      confidence: roundTo(conf, 2),
      value: null,
      range: null,
      label: getBandLabel(key, trueVal),
      display: getBandLabel(key, trueVal),
    };
  }

  if (effConf < 0.80) {
    const halfWidth = Math.max(3, Math.round((0.85 - effConf) * 28));
    const jitter = Math.round((stableUnitHash(`${athleteId}:${key}:fog`) - 0.5) * halfWidth * 0.6);
    const low = clamp(Math.round(trueVal - halfWidth + jitter), minBound, maxBound);
    const high = clamp(Math.round(trueVal + halfWidth + jitter), low, maxBound);
    return {
      status: 'range',
      confidence: roundTo(conf, 2),
      value: null,
      range: [low, high],
      label: getBandLabel(key, trueVal),
      display: `${low}–${high}`,
    };
  }

  return {
    status: 'exact',
    confidence: roundTo(conf, 2),
    value: trueVal,
    range: [trueVal, trueVal],
    label: getBandLabel(key, trueVal),
    display: `${trueVal}`,
  };
}

/**
 * Returns the UI-safe public profile respecting Fog of War visibility mode:
 *  - 'authentic': strict scouting fog (unknown -> qualitative -> range -> exact)
 *  - 'balanced':  softened scouting fog (+0.30 confidence lift, nature name shown)
 *  - 'open_sheet': full transparent RPG sheet (all genetics, DNA, ceilings visible)
 */
export function getPublicProfile(athlete, { visibilityMode = 'authentic', revealAll = false } = {}) {
  const mode = revealAll
    ? 'open_sheet'
    : VISIBILITY_MODES.includes(visibilityMode)
      ? visibilityMode
      : 'authentic';
  const intel = athlete.scoutingIntel || createInitialScoutingIntel({ isPlayer: athlete.isPlayer, tier: athlete.tier });

  const intrinsicView = {};
  for (const key of INTRINSIC_RATING_KEYS) {
    const conf = intel.traits?.[key] ?? 0;
    intrinsicView[key] = buildTraitViewEntry(key, athlete.intrinsic[key], conf, mode, revealAll, athlete.id);
  }

  const careerDnaView = {};
  const dna = athlete.intrinsic.careerDna || {};
  for (const key of CAREER_DNA_KEYS) {
    const conf = intel.traits?.[key] ?? 0;
    careerDnaView[key] = buildTraitViewEntry(key, dna[key] ?? 55, conf, mode, revealAll, athlete.id);
  }

  const natureVisible = mode === 'open_sheet' || mode === 'balanced' || Boolean(intel.natureKnown);
  const tierVisible = mode === 'open_sheet' || Boolean(intel.natureTierKnown);
  const agingVisible = mode === 'open_sheet' || Boolean(intel.agingCurveKnown);

  const natureLabel = !natureVisible
    ? 'Unknown'
    : tierVisible
      ? formatNatureLabel(athlete.intrinsic.nature, athlete.intrinsic.natureTier, 'roman')
      : (NATURE_SPECS[athlete.intrinsic.nature]?.label || 'Composed');

  const natureDots = !natureVisible
    ? '???'
    : tierVisible
      ? formatNatureLabel(athlete.intrinsic.nature, athlete.intrinsic.natureTier, 'dots')
      : (NATURE_SPECS[athlete.intrinsic.nature]?.label || 'Composed');

  return {
    id: athlete.id,
    name: athlete.name,
    gender: athlete.gender,
    nationality: athlete.nationality,
    club: athlete.club || null,
    age: athlete.age,
    birthDate: athlete.birthDate,
    tier: athlete.tier,
    disciplineBias: athlete.disciplineBias,
    archetype: athlete.archetype,
    isPlayer: athlete.isPlayer,
    visibilityMode: mode,
    body: {
      currentHeightM: athlete.intrinsic.currentHeightM,
      adultHeightM: mode === 'open_sheet' || athlete.age >= 19 ? athlete.intrinsic.adultHeightM : null,
      skeletalFrame: athlete.intrinsic.skeletalFrame,
      massKg: athlete.extrinsic.massKg,
      healthyMassBounds: getHealthyMassBounds(
        athlete.intrinsic.currentHeightM,
        athlete.intrinsic.skeletalFrame,
        athlete.gender
      ),
    },
    nature: natureVisible ? athlete.intrinsic.nature : 'unknown',
    natureTier: natureVisible && tierVisible ? athlete.intrinsic.natureTier : null,
    natureLabel,
    natureDots,
    // Backward-compatible alias for Step 2 Sandbox UI
    temperament: natureLabel,
    agingCurve: agingVisible ? athlete.intrinsic.agingCurve : 'unknown',
    intrinsicView,
    careerDnaView,
    extrinsic: structuredClone(athlete.extrinsic),
    disciplineRatings: computeDisciplineRatings(athlete),
    condition: structuredClone(athlete.condition),
    health: structuredClone(athlete.health),
    finances: structuredClone(athlete.finances),
    fis: structuredClone(athlete.fis),
    equipmentSlots: structuredClone(athlete.equipmentSlots),
    scoutingNotes: [...(intel.notes || [])],
  };
}

// --- AI & Player Generators ---

const BIAS_EXTRINSIC_SHIFT = Object.freeze({
  dh: {
    glidingAero: +11, jumpTerrainTech: +10, legStrength: +6, coreStability: +5,
    quickFeetRhythm: -8, softSlushFeel: +3,
  },
  sg: {
    glidingAero: +9, jumpTerrainTech: +7, carvingEdgeFeel: +4, courseLineIQ: +5,
    quickFeetRhythm: -5,
  },
  speed: {
    glidingAero: +9, jumpTerrainTech: +8, legStrength: +5, coreStability: +4,
    quickFeetRhythm: -6,
  },
  all_round: {
    carvingEdgeFeel: +5, courseLineIQ: +6, stamina: +5, consistency: +4,
    glidingAero: +3, quickFeetRhythm: +3,
  },
  tech: {
    carvingEdgeFeel: +9, quickFeetRhythm: +8, iceGrip: +6, rutRoughHandling: +5,
    glidingAero: -6, jumpTerrainTech: -6,
  },
  gs: {
    carvingEdgeFeel: +10, legStrength: +6, coreStability: +5, iceGrip: +5,
    glidingAero: -4, jumpTerrainTech: -5,
  },
  sl: {
    quickFeetRhythm: +12, recoverySave: +9, iceGrip: +7, rutRoughHandling: +8,
    glidingAero: -10, jumpTerrainTech: -10,
  },
});

const BIAS_CRAFT_TARGET = Object.freeze({
  dh: { dh: 1.00, sg: 0.86, gs: 0.45, sl: 0.24 },
  sg: { dh: 0.88, sg: 1.00, gs: 0.62, sl: 0.30 },
  speed: { dh: 0.96, sg: 0.96, gs: 0.54, sl: 0.28 },
  all_round: { dh: 0.78, sg: 0.88, gs: 0.94, sl: 0.80 },
  tech: { dh: 0.30, sg: 0.50, gs: 0.96, sl: 0.94 },
  gs: { dh: 0.36, sg: 0.62, gs: 1.00, sl: 0.76 },
  sl: { dh: 0.22, sg: 0.30, gs: 0.78, sl: 1.00 },
});

function resolveBias(disciplineBias, archetype, rng) {
  if (disciplineBias && DISCIPLINE_BIASES.includes(disciplineBias)) return disciplineBias;
  if (archetype && ARCHETYPE_TO_BIAS[archetype]) return ARCHETYPE_TO_BIAS[archetype];
  return rng.pick(DISCIPLINE_BIASES);
}

/**
 * Generates a realistic, genetically bounded v2.0 AI athlete.
 * Deterministically seeded; enforces hard genetic ceilings on all AI extrinsic stats.
 */
export function generateAiAthlete({
  seed = 'ai-seed-1',
  tier = 'fis',
  gender = 'M',
  age = null,
  disciplineBias = null,
  archetype = null,
  nationality = null,
  name = null,
  id = null,
  seasonYear = 2026,
} = {}) {
  const rng = makeRng(seed);
  const cfg = TIER_CONFIG[tier] || TIER_CONFIG.fis;
  const g = gender === 'W' ? 'W' : 'M';
  const resolvedBias = resolveBias(disciplineBias, archetype, rng);
  const resolvedArchetype = BIAS_TO_ARCHETYPE[resolvedBias] || 'all_rounder';
  const resolvedAge = age != null ? clamp(Math.round(age), 15, 42) : rng.int(cfg.ageMin, cfg.ageMax);

  const birthYear = seasonYear - resolvedAge;
  const birthMonth = String(rng.int(1, 12)).padStart(2, '0');
  const birthDay = String(rng.int(1, 28)).padStart(2, '0');
  const birthDate = `${birthYear}-${birthMonth}-${birthDay}`;

  const isSpeedBias = resolvedBias === 'dh' || resolvedBias === 'sg' || resolvedBias === 'speed';
  const isTechBias = resolvedBias === 'sl' || resolvedBias === 'gs' || resolvedBias === 'tech';

  // Height & frame correlate subtly with discipline bias
  const baseHeight = g === 'W' ? 1.69 : 1.81;
  const heightShift =
    resolvedBias === 'dh' ? +0.035 : resolvedBias === 'speed' || resolvedBias === 'sg' ? +0.022 : resolvedBias === 'sl' ? -0.022 : 0;
  const adultHeightM = roundTo(clamp(rng.gaussian(baseHeight + heightShift, 0.052), g === 'W' ? 1.54 : 1.66, g === 'W' ? 1.86 : 1.98), 3);
  const currentHeightM = computeCurrentHeight(adultHeightM, resolvedAge, g);

  const frameRoll = rng.next() + (isSpeedBias ? 0.18 : isTechBias ? -0.14 : 0);
  const skeletalFrame = frameRoll < 0.30 ? 'compact' : frameRoll > 0.70 ? 'heavy' : 'medium';

  // Pick Alpine Nature + Tier first so it subtly biases starting genetic rolls
  const natureRoll = rng.next();
  const nature = natureRoll < 0.12 ? 'composed' : rng.pick(ALPINE_NATURES);
  const tierRoll = rng.next();
  const natureTier = nature === 'composed' ? 1 : tierRoll < 0.50 ? 1 : tierRoll < 0.84 ? 2 : 3;
  const nMods = getNatureModifiers(nature, natureTier);

  const drawGenetic = (bias = 0) => clampRating(rng.gaussian(cfg.intrinsicMean + bias, cfg.intrinsicSd));

  const speedDelta = isSpeedBias ? +8 : isTechBias ? -4 : 0;
  const techDelta = isTechBias ? +7 : isSpeedBias ? -4 : 0;

  // fiberBias (0..100): SL/GS lean fast-twitch, speed/all-round lean balanced-to-endurance
  const fiberMean =
    resolvedBias === 'sl' ? 68 : resolvedBias === 'tech' ? 62 : resolvedBias === 'gs' ? 58 : resolvedBias === 'dh' ? 44 : 52;
  const fiberBias = clampPct(rng.gaussian(fiberMean, 15));

  const aerobicCeiling = drawGenetic((resolvedBias === 'dh' || resolvedBias === 'all_round' ? +4 : 0) + nMods.deltas.drive * 40);
  const reflexProprioception = drawGenetic(techDelta * 0.85);
  const structuralResilience = drawGenetic(isSpeedBias ? +4 : 0);
  const speedNerve = drawGenetic(speedDelta * 1.0 + nMods.deltas.nerve * 65);
  const riskAppetite = clampRating(rng.gaussian(54 + (isSpeedBias ? 7 : 0) + nMods.deltas.attack * 85 - nMods.deltas.composure * 35, 16));
  const trainability = drawGenetic(nMods.deltas.drive * 30);

  const careerDna = {
    workEthic: clampRating(rng.gaussian(cfg.intrinsicMean + nMods.deltas.drive * 85, 14)),
    bigStageNerve: clampRating(rng.gaussian(cfg.intrinsicMean + nMods.deltas.nerve * 45 + nMods.deltas.composure * 45, 15)),
    mentalResilience: clampRating(rng.gaussian(cfg.intrinsicMean + nMods.deltas.composure * 60, 14)),
    ambition: clampRating(rng.gaussian(cfg.intrinsicMean + 4, 16)),
  };

  const curveRoll = rng.next();
  const agingCurve = curveRoll < 0.22 ? 'early_bloomer' : curveRoll > 0.78 ? 'late_bloomer' : 'normal';

  const intrinsic = {
    adultHeightM,
    currentHeightM,
    skeletalFrame,
    fiberBias,
    aerobicCeiling,
    reflexProprioception,
    structuralResilience,
    speedNerve,
    riskAppetite,
    trainability,
    nature,
    natureTier,
    careerDna,
    agingCurve,
  };

  const ceilings = computeExtrinsicCeilings(intrinsic, g);
  const clock = getAgingCurvePhase(resolvedAge, agingCurve);
  const tierDev = rng.range(cfg.devMin, cfg.devMax);

  // Healthy athletic mass inside frame window
  const massBounds = getHealthyMassBounds(currentHeightM, skeletalFrame, g);
  const massBias =
    resolvedBias === 'dh' ? 0.78 : resolvedBias === 'speed' || resolvedBias === 'sg' ? 0.65 : resolvedBias === 'sl' ? 0.26 : resolvedBias === 'tech' ? 0.38 : 0.50;
  const massKg = roundTo(
    clamp(
      massBounds.minKg + (massBounds.maxKg - massBounds.minKg) * clamp(massBias + rng.gaussian(0, 0.14), 0.05, 0.95),
      massBounds.minKg,
      massBounds.maxKg
    ),
    1
  );

  const shiftMap = BIAS_EXTRINSIC_SHIFT[resolvedBias] || {};
  const extrinsic = { massKg };

  const clockForKey = (k) => {
    if (k === 'quickFeetRhythm' || k === 'recoverySave') return clock.quickness;
    if (k === 'courseLineIQ' || k === 'raceComposure' || k === 'consistency' || k === 'iceGrip' || k === 'softSlushFeel' || k === 'rutRoughHandling') {
      return clock.racecraft;
    }
    return clock.strength;
  };

  for (const key of EXTRINSIC_RATING_KEYS) {
    const ceiling = ceilings[key];
    const devProgress = clamp(tierDev * clockForKey(key), 0.30, 0.99);
    const biasShift = shiftMap[key] || 0;
    const rawTarget = ceiling * devProgress + biasShift * 0.50 + rng.gaussian(0, 4.2);
    // HARD CEILING ENFORCED FOR AI
    extrinsic[key] = clampRating(Math.min(ceiling, Math.max(12, rawTarget)));
  }

  const craftMults = BIAS_CRAFT_TARGET[resolvedBias] || BIAS_CRAFT_TARGET.all_round;
  extrinsic.disciplineCraft = {};
  for (const ck of DISCIPLINE_CRAFT_KEYS) {
    const cCeil = ceilings.disciplineCraft[ck];
    const target = cCeil * clamp(tierDev * clock.racecraft, 0.32, 0.98) * craftMults[ck] + rng.gaussian(0, 3.5);
    extrinsic.disciplineCraft[ck] = clampCraft(Math.min(cCeil, Math.max(15, target)));
  }

  // FIS points seeded realistically by tier & bias
  const [minPts, maxPts] = cfg.fisPtsRange;
  const makeFisPts = (disc) => {
    const ck = disc.toLowerCase();
    const isPrimary = (craftMults[ck] ?? 0.5) >= 0.78;
    const base = rng.range(minPts, maxPts);
    const pts = isPrimary ? base : base + rng.range(20, 75);
    return roundTo(clamp(pts, 0, 990), 2);
  };

  // Realistic starting 4-zone permanent wear scaled by age & speed exposure
  const ageYears = Math.max(0, resolvedAge - 16);
  const speedWear = isSpeedBias ? 1.15 : 0.95;
  const resProtect = 1.15 - (structuralResilience / 100) * 0.55;
  const makeWear = (baseRate) =>
    clampPct(100 - ageYears * baseRate * speedWear * resProtect - rng.range(0, 4));

  const resolvedNation = nationality || rng.pick(NATIONS);
  const firstPool = g === 'W' ? FIRST_NAMES_W : FIRST_NAMES_M;
  const resolvedName = name || `${rng.pick(firstPool)} ${rng.pick(LAST_NAMES)}`;
  const resolvedId = id || `ai_${tier}_${Math.floor(stableUnitHash(`${seed}:${resolvedName}`) * 1e6)}`;

  return {
    schemaVersion: ATHLETE_SCHEMA_VERSION,
    id: resolvedId,
    name: resolvedName,
    gender: g,
    nationality: resolvedNation,
    club: null,
    birthDate,
    age: resolvedAge,
    isPlayer: false,
    tier,
    disciplineBias: resolvedBias,
    archetype: resolvedArchetype,
    intrinsic,
    extrinsic,
    condition: {
      acuteFatigue: roundTo(rng.range(4, 16), 1),
      chronicLoad: roundTo(rng.range(18, 42), 1),
      sharpness: roundTo(rng.range(52, 76), 1),
      form: roundTo(rng.range(44, 62), 1),
      morale: roundTo(rng.range(50, 72), 1),
      crashYips: 0,
    },
    health: {
      wear: {
        knees: makeWear(1.05),
        back: makeWear(0.80),
        upperBody: makeWear(0.55),
        head: makeWear(0.35),
      },
      injury: {
        active: null,
        bodyPart: null,
        severity: null,
        recoveryDays: 0,
        history: [],
      },
      retired: false,
      retirementReason: null,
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
      cocPoints: { DH: 0, SG: 0, GS: 0, SL: 0, overall: 0 },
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
}

// --- Dedicated Junior Intake Generator (Step 4B / Step 5-Ready) ---

const ROOKIE_NATION_WEIGHTS = Object.freeze([
  // Powerhouse (~48%)
  ['AUT', 9.5], ['SUI', 9.0], ['ITA', 9.0], ['FRA', 8.0], ['USA', 7.5], ['NOR', 5.5],
  // Established (~36%)
  ['GER', 6.0], ['CAN', 5.0], ['SWE', 4.5], ['SLO', 3.5], ['JPN', 3.5], ['FIN', 2.8],
  ['CZE', 2.5], ['POL', 2.2], ['CRO', 1.8], ['GBR', 1.8], ['SVK', 1.6], ['NZL', 1.3],
  // Small & Emerging (~16% across global FIS circuit)
  ['ESP', 1.2], ['AUS', 1.1], ['AND', 0.9], ['BUL', 0.9], ['CHI', 0.8], ['ARG', 0.8],
  ['KOR', 0.8], ['CHN', 0.8], ['LIE', 0.6], ['BEL', 0.6], ['NED', 0.6], ['LAT', 0.6],
  ['EST', 0.5], ['LTU', 0.5], ['UKR', 0.6], ['ROU', 0.6], ['HUN', 0.5], ['SRB', 0.5],
  ['BIH', 0.5], ['GRE', 0.5], ['ISL', 0.5], ['DEN', 0.5], ['IRL', 0.4], ['KAZ', 0.5],
  ['TUR', 0.5], ['IRN', 0.4], ['LBN', 0.4], ['GEO', 0.4], ['BRA', 0.4], ['MEX', 0.4],
  ['ALB', 0.3], ['MNE', 0.3], ['MKD', 0.3], ['CYP', 0.3], ['POR', 0.3], ['IND', 0.3],
  ['MAR', 0.3], ['RSA', 0.3], ['UZB', 0.3], ['ARM', 0.3], ['LUX', 0.3], ['ISR', 0.3],
]);

const ROOKIE_NATION_TOTAL_W = ROOKIE_NATION_WEIGHTS.reduce((acc, [, w]) => acc + w, 0);
const ROOKIE_BIG_NATIONS = new Set(['AUT', 'SUI', 'NOR', 'ITA', 'FRA', 'USA', 'GER', 'SWE', 'CAN']);

const ROOKIE_NAME_POOLS = Object.freeze({
  dach: Object.freeze({
    M: ['Lukas', 'Fabian', 'Tobias', 'Florian', 'Moritz', 'Simon', 'Jonas', 'Kilian', 'Valentin', 'Jakob', 'Philipp', 'Maximilian', 'Niklas', 'Elias', 'Paul', 'Matthias', 'Sebastian', 'David', 'Christoph', 'Stefan'],
    W: ['Lena', 'Lara', 'Katharina', 'Hannah', 'Anna', 'Leonie', 'Elena', 'Sophia', 'Sarah', 'Laura', 'Marie', 'Lisa', 'Julia', 'Nina', 'Celine', 'Alina', 'Theresa', 'Magdalena', 'Selina', 'Viktoria'],
    L: ['Gruber', 'Hofer', 'Steiner', 'Bauer', 'Moser', 'Wagner', 'Pichler', 'Mayer', 'Huber', 'Winkler', 'Brunner', 'Keller', 'Suter', 'Vogt', 'Baumann', 'Frei', 'Schmid', 'Weber', 'Egger', 'Berger', 'Zeller', 'Gasser', 'Kaufmann', 'Auer', 'Hauser'],
  }),
  nordic: Object.freeze({
    M: ['Henrik', 'Atle', 'Sander', 'Kasper', 'Oskar', 'Emil', 'Filip', 'Mikkel', 'Tobias', 'Aksel', 'Isak', 'Noah', 'Viktor', 'Eirik', 'Hakon', 'Ludvig', 'Gustav', 'Elias', 'Anton', 'Marius'],
    W: ['Astrid', 'Maja', 'Ingrid', 'Nora', 'Thea', 'Linnea', 'Freja', 'Alma', 'Ebba', 'Klara', 'Hanna', 'Sara', 'Kajsa', 'Emilie', 'Sofie', 'Ella', 'Aino', 'Venla', 'Ida', 'Moa'],
    L: ['Solberg', 'Haugan', 'Bakken', 'Dahl', 'Lund', 'Berg', 'Lindholm', 'Nystrom', 'Holm', 'Svensson', 'Johansson', 'Karlsen', 'Eriksen', 'Nilsen', 'Olsen', 'Korhonen', 'Makinen', 'Virtanen', 'Laine', 'Sandvik'],
  }),
  italian: Object.freeze({
    M: ['Matteo', 'Lorenzo', 'Alessandro', 'Luca', 'Federico', 'Davide', 'Andrea', 'Marco', 'Tommaso', 'Nicolo', 'Pietro', 'Filippo', 'Edoardo', 'Giacomo', 'Simone', 'Riccardo'],
    W: ['Sofia', 'Giulia', 'Chiara', 'Martina', 'Giorgia', 'Elena', 'Federica', 'Beatrice', 'Alessia', 'Camilla', 'Vittoria', 'Carlotta', 'Marta', 'Francesca', 'Emma', 'Greta'],
    L: ['Rossi', 'Ferrari', 'Bianchi', 'Conti', 'Moretti', 'De Luca', 'Rinaldi', 'Lombardi', 'Fontana', 'Galli', 'Marchetti', 'Cattaneo', 'Bernardi', 'Riva', 'Bellini', 'Colombo'],
  }),
  french: Object.freeze({
    M: ['Clement', 'Lucas', 'Hugo', 'Leo', 'Gabriel', 'Raphael', 'Arthur', 'Louis', 'Jules', 'Nathan', 'Theo', 'Baptiste', 'Maxime', 'Romain', 'Adrien', 'Bastien'],
    W: ['Camille', 'Chloe', 'Manon', 'Ines', 'Lea', 'Clara', 'Jade', 'Louise', 'Alice', 'Juliette', 'Margaux', 'Pauline', 'Oceane', 'Romane', 'Lucie', 'Zoe'],
    L: ['Moreau', 'Laurent', 'Lefevre', 'Roux', 'Fournier', 'Girard', 'Mercier', 'Blanc', 'Garnier', 'Faure', 'Chevalier', 'Perrin', 'Marchand', 'Gauthier', 'Dumont', 'Vidal'],
  }),
  anglo: Object.freeze({
    M: ['Liam', 'Noah', 'Ethan', 'Owen', 'Caleb', 'Wyatt', 'Jack', 'Henry', 'Cole', 'Sawyer', 'Bode', 'River', 'Hunter', 'Cameron', 'Dylan', 'Logan'],
    W: ['Emma', 'Olivia', 'Avery', 'Harper', 'Riley', 'Mackenzie', 'Chloe', 'Madison', 'Lauren', 'Hannah', 'Grace', 'Peyton', 'Claire', 'Sydney', 'Zoe', 'Paige'],
    L: ['Miller', 'Anderson', 'Taylor', 'Bennett', 'Campbell', 'Walker', 'Morgan', 'Brooks', 'Hayes', 'Foster', 'Sullivan', 'Cooper', 'Reed', 'Parker', 'Kelly', 'Fraser'],
  }),
  slavic: Object.freeze({
    M: ['Luka', 'Jan', 'Filip', 'Jakub', 'Matej', 'Zan', 'Rok', 'Matic', 'Tomas', 'Adam', 'Kacper', 'Piotr', 'Ivan', 'Marko', 'Martin', 'Dominik'],
    W: ['Nika', 'Ema', 'Lana', 'Zala', 'Eva', 'Klara', 'Tereza', 'Adela', 'Petra', 'Zuzana', 'Maja', 'Zofia', 'Hanna', 'Nina', 'Ana', 'Sara'],
    L: ['Novak', 'Kovac', 'Horvat', 'Kralj', 'Vidmar', 'Zupan', 'Dvorak', 'Svoboda', 'Prochazka', 'Kowalski', 'Wisniewski', 'Babic', 'Vukovic', 'Kolar', 'Marek', 'Polak'],
  }),
  japanese: Object.freeze({
    M: ['Haruto', 'Ren', 'Yuto', 'Sota', 'Riku', 'Kaito', 'Yuki', 'Takumi', 'Daiki', 'Shota', 'Kenta', 'Ryota'],
    W: ['Yui', 'Hina', 'Aoi', 'Sakura', 'Mei', 'Rin', 'Mio', 'Yuna', 'Haruka', 'Kana', 'Saki', 'Ayaka'],
    L: ['Sato', 'Suzuki', 'Takahashi', 'Tanaka', 'Watanabe', 'Ito', 'Yamamoto', 'Nakamura', 'Kobayashi', 'Kato', 'Yoshida', 'Sasaki'],
  }),
  iberian: Object.freeze({
    M: ['Marc', 'Alex', 'Pol', 'Hugo', 'Daniel', 'Mateo', 'Lucas', 'Adrian', 'Iker', 'Joan', 'Tiago', 'Diogo'],
    W: ['Lucia', 'Sofia', 'Martina', 'Paula', 'Julia', 'Carla', 'Alba', 'Laia', 'Noa', 'Emma', 'Ines', 'Beatriz'],
    L: ['Garcia', 'Martinez', 'Lopez', 'Sanchez', 'Torres', 'Vidal', 'Serra', 'Soler', 'Roca', 'Navarro', 'Silva', 'Costa'],
  }),
  latin: Object.freeze({
    M: ['Santiago', 'Mateo', 'Nicolas', 'Tomas', 'Joaquin', 'Matias', 'Benjamin', 'Lucas', 'Diego', 'Gabriel', 'Rafael', 'Bruno'],
    W: ['Valentina', 'Camila', 'Martina', 'Sofia', 'Florencia', 'Isidora', 'Catalina', 'Antonia', 'Juliana', 'Mariana', 'Luciana', 'Elena'],
    L: ['Gonzalez', 'Rodriguez', 'Fernandez', 'Morales', 'Rojas', 'Castro', 'Herrera', 'Vargas', 'Mendoza', 'Pereira', 'Oliveira', 'Alvarez'],
  }),
  east_asian: Object.freeze({
    M: ['Minjun', 'Seojun', 'Jiwon', 'Hyunwoo', 'Dohyun', 'Wei', 'Hao', 'Chen', 'Jun', 'Yifan', 'Zihan', 'Taeyang'],
    W: ['Seoyeon', 'Jimin', 'Haeun', 'Sujin', 'Yuna', 'Mei', 'Lin', 'Yuxin', 'Ziyi', 'Xinyi', 'Soojin', 'Eunji'],
    L: ['Kim', 'Lee', 'Park', 'Choi', 'Jung', 'Kang', 'Wang', 'Li', 'Zhang', 'Liu', 'Chen', 'Yang'],
  }),
  balkan: Object.freeze({
    M: ['Nikola', 'Stefan', 'Aleksandar', 'Dimitris', 'Giorgos', 'Kostas', 'Andrei', 'Mihai', 'Emre', 'Kerem', 'Ardit', 'Luka'],
    W: ['Elena', 'Maria', 'Eleni', 'Sofia', 'Ioana', 'Andreea', 'Milica', 'Jovana', 'Zeynep', 'Elif', 'Sara', 'Ana'],
    L: ['Petrovic', 'Jovanovic', 'Papadopoulos', 'Georgiou', 'Popescu', 'Ionescu', 'Yilmaz', 'Kaya', 'Krasniqi', 'Markovic', 'Stojanovic', 'Nikolic'],
  }),
  baltic_east: Object.freeze({
    M: ['Janis', 'Roberts', 'Mikus', 'Lukas', 'Matas', 'Kaspar', 'Rasmus', 'Oleksandr', 'Maksym', 'Bence', 'Levente', 'Timur'],
    W: ['Anna', 'Elina', 'Laura', 'Gabija', 'Emilija', 'Katriin', 'Sofiia', 'Anastasiia', 'Hanna', 'Lili', 'Nino', 'Aruzhan'],
    L: ['Berzins', 'Ozols', 'Kalnins', 'Kazlauskas', 'Tamm', 'Saar', 'Kovalenko', 'Bondarenko', 'Nagy', 'Szabo', 'Beridze', 'Nurlanov'],
  }),
  benelux: Object.freeze({
    M: ['Daan', 'Sem', 'Milan', 'Bram', 'Stijn', 'Wout', 'Thibault', 'Maxime', 'Mikkel', 'Frederik', 'Aron', 'Viktor'],
    W: ['Emma', 'Sophie', 'Lotte', 'Fleur', 'Mila', 'Noor', 'Julie', 'Charlotte', 'Freja', 'Alma', 'Katrin', 'Sara'],
    L: ['De Vries', 'Van Dijk', 'Bakker', 'Janssen', 'Peeters', 'Maes', 'Claes', 'Willems', 'Nielsen', 'Jensen', 'Jonsson', 'Sigurdsson'],
  }),
  mena_south: Object.freeze({
    M: ['Karim', 'Rami', 'Tarek', 'Ali', 'Reza', 'Amir', 'Sami', 'Youssef', 'Aarav', 'Rohan', 'Noam', 'Daniel'],
    W: ['Nour', 'Maya', 'Leila', 'Sara', 'Yasmine', 'Darya', 'Mina', 'Salma', 'Ananya', 'Priya', 'Maya', 'Tamar'],
    L: ['Haddad', 'Khoury', 'Mansour', 'Hosseini', 'Moradi', 'Rahimi', 'Benali', 'El Idrissi', 'Sharma', 'Patel', 'Cohen', 'Levy'],
  }),
});

const NATION_TO_POOL = Object.freeze({
  AUT: 'dach', SUI: 'dach', GER: 'dach', LIE: 'dach',
  NOR: 'nordic', SWE: 'nordic', FIN: 'nordic', ISL: 'benelux', DEN: 'benelux',
  ITA: 'italian', SMR: 'italian',
  FRA: 'french', MON: 'french',
  USA: 'anglo', CAN: 'anglo', GBR: 'anglo', NZL: 'anglo', AUS: 'anglo', IRL: 'anglo', RSA: 'anglo',
  SLO: 'slavic', CRO: 'slavic', CZE: 'slavic', SVK: 'slavic', POL: 'slavic', BUL: 'slavic',
  JPN: 'japanese',
  ESP: 'iberian', AND: 'iberian', POR: 'iberian',
  ARG: 'latin', CHI: 'latin', BRA: 'latin', MEX: 'latin', COL: 'latin', PER: 'latin', BOL: 'latin', ECU: 'latin', VEN: 'latin', URU: 'latin',
  KOR: 'east_asian', CHN: 'east_asian', TPE: 'east_asian', HKG: 'east_asian', THA: 'east_asian', PHI: 'east_asian', MAS: 'east_asian',
  GRE: 'balkan', SRB: 'balkan', BIH: 'balkan', MNE: 'balkan', MKD: 'balkan', ALB: 'balkan', KOS: 'balkan', ROU: 'balkan', CYP: 'balkan', TUR: 'balkan',
  LAT: 'baltic_east', LTU: 'baltic_east', EST: 'baltic_east', UKR: 'baltic_east', HUN: 'baltic_east', GEO: 'baltic_east', ARM: 'baltic_east', KAZ: 'baltic_east', UZB: 'baltic_east', KGZ: 'baltic_east', AZE: 'baltic_east', MDA: 'baltic_east',
  NED: 'benelux', BEL: 'benelux', LUX: 'benelux',
  IRN: 'mena_south', LBN: 'mena_south', MAR: 'mena_south', ALG: 'mena_south', IND: 'mena_south', PAK: 'mena_south', ISR: 'mena_south',
  IRI: 'mena_south', KSA: 'mena_south', UAE: 'mena_south', FRT: 'mena_south',
  SGP: 'east_asian', MGL: 'east_asian',
  BLR: 'baltic_east', RUS: 'baltic_east',
  BEN: 'french', HAI: 'french', MAD: 'french',
  ISV: 'anglo', JAM: 'anglo', TTO: 'anglo',
});

const ROOKIE_BIAS_WEIGHTS = Object.freeze([
  ['tech', 0.26],
  ['gs', 0.20],
  ['sl', 0.18],
  ['all_round', 0.18],
  ['sg', 0.07],
  ['speed', 0.07],
  ['dh', 0.04],
]);

export const ROOKIE_POTENTIAL_TIERS = Object.freeze([
  'ordinary',
  'solid',
  'blue_chip',
  'generational',
]);

const ROOKIE_POTENTIAL_SPECS = Object.freeze({
  ordinary: Object.freeze({
    weight: 0.68,
    genMin: 56,
    genMax: 68,
    paceMean: 55.2,
    paceSd: 3.1,
    trainBonus: 0,
    dnaBonus: 0,
    t3Rate: 0.008,
  }),
  solid: Object.freeze({
    weight: 0.22,
    genMin: 68,
    genMax: 79,
    paceMean: 58.2,
    paceSd: 2.8,
    trainBonus: 3,
    dnaBonus: 3,
    t3Rate: 0.018,
  }),
  blue_chip: Object.freeze({
    weight: 0.085,
    genMin: 79,
    genMax: 88,
    paceMean: 60.8,
    paceSd: 2.4,
    trainBonus: 6,
    dnaBonus: 6,
    t3Rate: 0.04,
  }),
  generational: Object.freeze({
    weight: 0.015,
    genMin: 88,
    genMax: 96,
    paceMean: 63.0,
    paceSd: 2.0,
    trainBonus: 9,
    dnaBonus: 9,
    t3Rate: 0.08,
  }),
});

function pickWeighted(entries, rng) {
  let total = 0;
  for (let i = 0; i < entries.length; i += 1) total += entries[i][1];
  let r = rng.next() * total;
  for (let i = 0; i < entries.length; i += 1) {
    r -= entries[i][1];
    if (r <= 0) return entries[i][0];
  }
  return entries[entries.length - 1][0];
}

/**
 * Generates a single 15–17yo junior intake rookie tuned to match the real Oct 1, 2026
 * Entry League cohort (~57.6 OVR, 45–66 range), with build-roster.js non-WC body/BMI
 * guardrails, teen growth curve via computeCurrentHeight(), rare natureTier: 3, and
 * a realistic hidden genetic upside tail (~1.5% generational phenoms).
 *
 * Pure "HOW" generator (no dependency on season loops or retirement calendars).
 * Leaves legacy generateAiAthlete() untouched.
 */
export function generateRookie({
  seed = 'rookie-seed-1',
  gender = null,
  nationality = null,
  nationWeights = null,
  age = null,
  birthYear = null,
  seasonYear = 2027,
  disciplineBias = null,
  potentialTier = null,
  name = null,
  id = null,
} = {}) {
  const rng = makeRng(seed);
  const g = gender === 'W' || gender === 'M' ? gender : rng.next() < 0.5 ? 'M' : 'W';

  // 1. Age (15–17 fresh FIS intake) & Birth Date
  let resolvedAge;
  if (age != null) {
    resolvedAge = clamp(Math.round(age), 15, 18);
  } else if (birthYear != null) {
    resolvedAge = clamp(Math.round(seasonYear - birthYear), 15, 18);
  } else {
    const aRoll = rng.next();
    resolvedAge = aRoll < 0.50 ? 15 : aRoll < 0.85 ? 16 : 17;
  }
  const resolvedBirthYear = birthYear != null ? Math.round(birthYear) : seasonYear - resolvedAge;
  const birthMonth = String(rng.int(1, 12)).padStart(2, '0');
  const birthDay = String(rng.int(1, 28)).padStart(2, '0');
  const birthDate = `${resolvedBirthYear}-${birthMonth}-${birthDay}`;

  // 2. Nationality, Name & Discipline Bias
  let resolvedNation = nationality;
  if (!resolvedNation) {
    const activeWeights = Array.isArray(nationWeights) && nationWeights.length > 0
      ? nationWeights
      : ROOKIE_NATION_WEIGHTS;
    resolvedNation = pickWeighted(activeWeights, rng) || 'AUT';
  }
  const poolKey = NATION_TO_POOL[resolvedNation] || 'dach';
  const namePool = ROOKIE_NAME_POOLS[poolKey];
  const resolvedName = name || `${rng.pick(namePool[g])} ${rng.pick(namePool.L)}`;

  const resolvedBias =
    disciplineBias && DISCIPLINE_BIASES.includes(disciplineBias)
      ? disciplineBias
      : pickWeighted(ROOKIE_BIAS_WEIGHTS, rng);
  const resolvedArchetype = BIAS_TO_ARCHETYPE[resolvedBias] || 'all_rounder';
  const isSpeed = resolvedBias === 'dh' || resolvedBias === 'sg' || resolvedBias === 'speed';
  const isTech = resolvedBias === 'sl' || resolvedBias === 'gs' || resolvedBias === 'tech';

  // 3. Hidden Genetic Potential Tier (ordinary / solid / blue_chip / generational)
  const resolvedPot =
    potentialTier && ROOKIE_POTENTIAL_SPECS[potentialTier]
      ? potentialTier
      : pickWeighted(
          ROOKIE_POTENTIAL_TIERS.map((k) => [k, ROOKIE_POTENTIAL_SPECS[k].weight]),
          rng
        );
  const potSpec = ROOKIE_POTENTIAL_SPECS[resolvedPot];

  // Starting current pace calibrated to Oct 1 Entry cohort (~57.6 avg, ~45–66 range)
  const agePaceLift = (resolvedAge - 15) * 1.35;
  const targetPace = clamp(
    rng.gaussian(potSpec.paceMean + agePaceLift, potSpec.paceSd),
    45,
    66
  );

  // Genetic base sits strictly above targetPace so upside headroom is preserved
  const geneticBase = clamp(
    Math.max(targetPace + 7.5, rng.range(potSpec.genMin, potSpec.genMax)),
    56,
    97
  );

  // 4. Body, Frame & Mass (mirrors build-roster.js non-WC guardrails + teen growth curve)
  const baseH = g === 'W' ? 1.69 : 1.81;
  const hShift =
    resolvedBias === 'dh'
      ? +0.036
      : resolvedBias === 'speed' || resolvedBias === 'sg'
        ? +0.022
        : resolvedBias === 'sl'
          ? -0.020
          : 0;
  const adultHeightM = roundTo(
    clamp(
      rng.gaussian(baseH + hShift, 0.036),
      g === 'W' ? 1.58 : 1.70,
      g === 'W' ? 1.80 : 1.93
    ),
    3
  );
  const currentHeightM = computeCurrentHeight(adultHeightM, resolvedAge, g);

  const fRaw = rng.next();
  let skeletalFrame;
  if (isTech) {
    const compactCut = resolvedBias === 'sl' ? 0.48 : 0.34;
    const heavyCut = g === 'W' ? 1.01 : 0.98;
    skeletalFrame = fRaw < compactCut ? 'compact' : fRaw >= heavyCut ? 'heavy' : 'medium';
  } else if (isSpeed) {
    const compactCut = g === 'W' ? 0.16 : 0.10;
    const heavyCut = g === 'W' ? 0.88 : 0.72;
    skeletalFrame = fRaw < compactCut ? 'compact' : fRaw >= heavyCut ? 'heavy' : 'medium';
  } else {
    const heavyCut = g === 'W' ? 0.94 : 0.85;
    skeletalFrame = fRaw < 0.28 ? 'compact' : fRaw >= heavyCut ? 'heavy' : 'medium';
  }

  const massBounds = getHealthyMassBounds(currentHeightM, skeletalFrame, g);
  const massBias =
    resolvedBias === 'dh'
      ? 0.66
      : resolvedBias === 'speed' || resolvedBias === 'sg'
        ? 0.58
        : resolvedBias === 'sl'
          ? 0.42
          : resolvedBias === 'tech'
            ? 0.46
            : 0.50;
  const massFactor = clamp(
    massBias + rng.gaussian(0, 0.10),
    0.24,
    skeletalFrame === 'heavy' ? (g === 'W' ? 0.42 : 0.54) : 0.78
  );
  const massKg = roundTo(
    clamp(
      massBounds.minKg + (massBounds.maxKg - massBounds.minKg) * massFactor,
      massBounds.minKg,
      massBounds.maxKg
    ),
    1
  );

  // 5. Alpine Nature + Tier & Aging Curve
  const nature = rng.next() < 0.14 ? 'composed' : rng.pick(ALPINE_NATURES);
  const tRoll = rng.next();
  const natureTier =
    nature === 'composed'
      ? 1
      : tRoll < 0.62
        ? 1
        : tRoll < 1.0 - potSpec.t3Rate
          ? 2
          : 3;
  const nMods = getNatureModifiers(nature, natureTier);

  const curveRoll = rng.next();
  const agingCurve =
    curveRoll < 0.18 ? 'early_bloomer' : curveRoll < 0.88 ? 'normal' : 'late_bloomer';

  // 6. Intrinsic Genetics & Career DNA
  const fiberCenter =
    resolvedBias === 'sl'
      ? 74
      : resolvedBias === 'gs' || resolvedBias === 'tech'
        ? 63
        : resolvedBias === 'sg'
          ? 54
          : resolvedBias === 'dh' || resolvedBias === 'speed'
            ? 49
            : 58;
  const fiberBias = clampPct(clamp(rng.gaussian(fiberCenter + 2, 7.5), 32, 90));

  const speedBonus = isSpeed ? +6 : isTech ? -4 : 0;
  const techBonus = isTech ? +6 : isSpeed ? -3 : 0;
  const multiBonus = resolvedBias === 'all_round' ? +3.5 : 0;
  const dnaCap = resolvedPot === 'generational' ? 98 : resolvedPot === 'blue_chip' ? 95 : 90;
  const dnaFloor = 50;
  const persBase = geneticBase * 0.45 + 68 * 0.55 + potSpec.dnaBonus * 0.4;

  const intrinsic = {
    adultHeightM,
    currentHeightM,
    skeletalFrame,
    fiberBias,
    aerobicCeiling: clampRating(geneticBase + (isSpeed || resolvedBias === 'all_round' ? +3 : 0) + nMods.deltas.drive * 28 + rng.gaussian(0, 4.2)),
    reflexProprioception: clampRating(geneticBase + techBonus * 0.7 + multiBonus * 0.5 + rng.gaussian(0, 4.0)),
    structuralResilience: clampRating(clamp(68 + (targetPace - 50) * 0.25 + (isSpeed ? +3 : 0) + potSpec.dnaBonus * 0.4 + rng.gaussian(0, 6.5), 54, dnaCap)),
    speedNerve: clampRating(geneticBase + speedBonus + nMods.deltas.nerve * 45 + rng.gaussian(0, 5.2)),
    riskAppetite: clampRating(clamp(58 + (isSpeed ? +5 : 0) + nMods.deltas.attack * 55 - nMods.deltas.composure * 15 + rng.gaussian(0, 7.5), 44, 88)),
    trainability: clampRating(geneticBase + potSpec.trainBonus + multiBonus + nMods.deltas.drive * 20 + rng.gaussian(0, 4.5)),
    nature,
    natureTier,
    careerDna: {
      workEthic: clampRating(clamp(persBase + nMods.deltas.drive * 42 + rng.gaussian(0, 6.0), dnaFloor, dnaCap)),
      bigStageNerve: clampRating(clamp(persBase - 2 + (nMods.deltas.nerve + nMods.deltas.composure) * 28 + rng.gaussian(0, 6.5), dnaFloor, dnaCap)),
      mentalResilience: clampRating(clamp(persBase + nMods.deltas.composure * 34 + rng.gaussian(0, 6.0), dnaFloor, dnaCap)),
      ambition: clampRating(clamp(persBase + 4 + rng.gaussian(0, 6.5), dnaFloor, dnaCap)),
    },
    agingCurve,
  };

  // 7. Extrinsic Skills (bounded strictly below genetic ceilings; raw racecraft, lively quickness)
  const ceilings = computeExtrinsicCeilings(intrinsic, g);
  const shiftMap = BIAS_EXTRINSIC_SHIFT[resolvedBias] || {};

  // Zero-sum paired flavor so rookies with the same OVR ski distinctly on snow
  const zIceVsSlush = clamp(rng.gaussian(0, 5.0), -8, 8);
  const zCarveVsGlide = clamp(rng.gaussian(0, 3.8), -6.5, 6.5);
  const zIqVsQuick = clamp(rng.gaussian(0, 3.6), -6, 6);
  const zRutFlavor = clamp(rng.gaussian(0, 4.2), -7, 7);

  const bounded = (key, rawVal) => clampRating(Math.min(ceilings[key], Math.max(18, rawVal)));

  const extrinsic = {
    massKg,
    legStrength: bounded('legStrength', targetPace * 0.96 + (shiftMap.legStrength || 0) * 0.45 + rng.gaussian(0, 2.6)),
    coreStability: bounded('coreStability', targetPace * 0.96 + (shiftMap.coreStability || 0) * 0.45 + rng.gaussian(0, 2.5)),
    stamina: bounded('stamina', targetPace * 0.95 + (shiftMap.stamina || 0) * 0.45 + rng.gaussian(0, 2.6)),

    carvingEdgeFeel: bounded('carvingEdgeFeel', targetPace * 1.00 + (shiftMap.carvingEdgeFeel || 0) * 0.55 + zCarveVsGlide * 0.5 + rng.gaussian(0, 2.4)),
    glidingAero: bounded('glidingAero', targetPace * 0.96 + (shiftMap.glidingAero || 0) * 0.55 - zCarveVsGlide * 0.5 + rng.gaussian(0, 2.4)),
    quickFeetRhythm: bounded('quickFeetRhythm', targetPace * 1.01 + (shiftMap.quickFeetRhythm || 0) * 0.55 - zIqVsQuick * 0.5 + rng.gaussian(0, 2.5)),
    jumpTerrainTech: bounded('jumpTerrainTech', targetPace * 0.94 + (shiftMap.jumpTerrainTech || 0) * 0.55 + rng.gaussian(0, 2.6)),
    recoverySave: bounded('recoverySave', targetPace * 0.99 + (shiftMap.recoverySave || 0) * 0.50 + rng.gaussian(0, 2.6)),

    iceGrip: bounded('iceGrip', targetPace * 0.96 + (shiftMap.iceGrip || 0) * 0.45 + zIceVsSlush * 0.65 + rng.gaussian(0, 2.4)),
    softSlushFeel: bounded('softSlushFeel', targetPace * 0.96 + (shiftMap.softSlushFeel || 0) * 0.45 - zIceVsSlush * 0.65 + rng.gaussian(0, 2.4)),
    rutRoughHandling: bounded('rutRoughHandling', targetPace * 0.95 + (shiftMap.rutRoughHandling || 0) * 0.45 + zRutFlavor * 0.5 + rng.gaussian(0, 2.5)),

    // Teens start slightly rawer in racecraft/consistency than vets
    courseLineIQ: bounded('courseLineIQ', targetPace * 0.92 + (shiftMap.courseLineIQ || 0) * 0.40 + zIqVsQuick * 0.5 + rng.gaussian(0, 2.5)),
    raceComposure: bounded('raceComposure', targetPace * 0.91 + nMods.deltas.composure * 24 + rng.gaussian(0, 2.7)),
    consistency: bounded('consistency', targetPace * 0.90 + nMods.deltas.composure * 18 - nMods.deltas.attack * 10 + rng.gaussian(0, 2.8)),
    disciplineCraft: {},
  };

  const craftMults = BIAS_CRAFT_TARGET[resolvedBias] || BIAS_CRAFT_TARGET.all_round;
  for (const ck of DISCIPLINE_CRAFT_KEYS) {
    const cCeil = ceilings.disciplineCraft[ck];
    const mult = craftMults[ck] ?? 0.4;
    // Primary/secondary disciplines track targetPace; unraced disciplines get 18–26 floor
    const rawCraft =
      mult >= 0.72
        ? targetPace * (0.92 + (mult - 0.72) * 0.35) + rng.gaussian(0, 2.2)
        : mult >= 0.45
          ? targetPace * (0.68 + (mult - 0.45) * 0.75) + rng.gaussian(0, 2.6)
          : rng.range(18, 26);
    extrinsic.disciplineCraft[ck] = clampCraft(Math.min(cCeil, Math.max(18, rawCraft)));
  }

  // 8. FIS Entry Points, Finances & Fresh Health
  const makeRookieFisPts = (disc) => {
    const mult = craftMults[disc.toLowerCase()] ?? 0.4;
    if (mult < 0.42) return 990.0;
    const basePts = clamp(188 - (targetPace - 45) * 3.6 + rng.gaussian(0, 14), 88, 245);
    const penalty = mult >= 0.85 ? 0 : (1.0 - mult) * rng.range(45, 115);
    return roundTo(clamp(basePts + penalty, 85, 990), 2);
  };

  const isBigNat = ROOKIE_BIG_NATIONS.has(resolvedNation);
  const hasClubBacking = isBigNat && (resolvedPot === 'blue_chip' || resolvedPot === 'generational');
  const fundingTier = hasClubBacking ? 'club_support' : 'self_funded';
  const skiTechTier = hasClubBacking ? 'club_tech' : 'self_tuned';

  const hashNum = Math.floor(stableUnitHash(`rookie:${seasonYear}:${seed}:${resolvedName}`) * 1e7);
  const resolvedId = id || `rookie_${seasonYear}_${String(hashNum).padStart(7, '0')}`;
  const fisCode = `9${String(100000 + (hashNum % 899999))}`;

  return {
    schemaVersion: ATHLETE_SCHEMA_VERSION,
    id: resolvedId,
    name: resolvedName,
    gender: g,
    nationality: resolvedNation,
    club: null,
    birthDate,
    age: resolvedAge,
    isPlayer: false,
    tier: 'entry',
    disciplineBias: resolvedBias,
    archetype: resolvedArchetype,
    bioSource: 'generated_rookie',
    intrinsic,
    extrinsic,
    condition: {
      acuteFatigue: roundTo(rng.range(3, 10), 1),
      chronicLoad: roundTo(rng.range(12, 28), 1),
      sharpness: roundTo(rng.range(52, 70), 1),
      form: roundTo(rng.range(46, 58), 1),
      morale: roundTo(rng.range(58, 78), 1),
      crashYips: 0,
    },
    health: {
      wear: {
        knees: clampPct(100 - rng.range(0, 3.0)),
        back: clampPct(100 - rng.range(0, 2.5)),
        upperBody: clampPct(100 - rng.range(0, 2.0)),
        head: clampPct(100 - rng.range(0, 1.0)),
      },
      injury: {
        active: null,
        bodyPart: null,
        severity: null,
        recoveryDays: 0,
        history: [],
      },
      retired: false,
      retirementReason: null,
    },
    finances: {
      balanceEur: Math.round(hasClubBacking ? rng.range(4500, 14000) : rng.range(2200, 11000)),
      monthlyExpenseEur: 1700,
      fundingTier,
      sponsors: [],
    },
    fis: {
      fisCode,
      points: {
        DH: makeRookieFisPts('DH'),
        SG: makeRookieFisPts('SG'),
        GS: makeRookieFisPts('GS'),
        SL: makeRookieFisPts('SL'),
      },
      wcslPoints: { DH: 0, SG: 0, GS: 0, SL: 0 },
      wcPoints: { DH: 0, SG: 0, GS: 0, SL: 0, overall: 0 },
      cocPoints: { DH: 0, SG: 0, GS: 0, SL: 0, overall: 0 },
      careerStarts: rng.int(0, resolvedAge === 15 ? 3 : 10),
      careerWins: 0,
      careerPodiums: 0,
      careerDnfs: rng.int(0, 3),
    },
    equipmentSlots: {
      quiverIds: [],
      activeByDiscipline: { DH: null, SG: null, GS: null, SL: null },
      skiTechTier,
    },
    scoutingIntel: createInitialScoutingIntel({ isPlayer: false, tier: 'entry' }),
  };
}

/**
 * Convenience batch helper: generates a deterministic cohort of junior intake rookies.
 * Pure headless helper ready for Step 5's off-season intake loop.
 */
export function generateRookieClass({
  seed = 'rookie-class-2027',
  count = 60,
  seasonYear = 2027,
  gender = null,
  nationality = null,
  nationWeights = null,
} = {}) {
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const g = gender || (i % 2 === 0 ? 'M' : 'W');
    out.push(
      generateRookie({
        seed: `${seed}:idx_${i}`,
        gender: g,
        nationality,
        nationWeights,
        seasonYear,
      })
    );
  }
  return out;
}

// --- Unrestricted Player Builder ---

/**
 * Creates a player career athlete.
 * Can roll realistic starting genetics from seed+tier OR freely override ANY
 * Intrinsic, Career DNA, Nature, Aging Curve, Extrinsic, or Discipline Craft rating
 * (no AI ceiling caps enforced on player customization).
 */
export function createPlayerAthlete({
  id = 'player_main',
  name = 'Alex Mercer',
  gender = 'M',
  nationality = 'AUT',
  club = null,
  age = 16,
  birthDate = null,
  seasonYear = 2026,
  tier = 'entry',
  disciplineBias = null,
  archetype = 'balanced',
  seed = 'player-seed-1',
  intrinsic = {},
  careerDna = {},
  extrinsic = {},
  disciplineCraft = null,
  condition = {},
  health = {},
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
    disciplineBias,
    archetype,
    nationality,
    name,
    id,
    seasonYear,
  });

  const g = gender === 'W' ? 'W' : 'M';
  const resolvedAge = clamp(Math.round(age), 15, 45);
  const adultHeightM = roundTo(
    clamp(intrinsic.adultHeightM ?? base.intrinsic.adultHeightM, 1.45, 2.08),
    3
  );
  const currentHeightM =
    intrinsic.currentHeightM != null
      ? roundTo(clamp(intrinsic.currentHeightM, 1.45, 2.08), 3)
      : computeCurrentHeight(adultHeightM, resolvedAge, g);

  // Support legacy overrides (fastTwitch/slowTwitch -> fiberBias, fearThreshold -> speedNerve, temperament -> nature)
  let resolvedFiber = base.intrinsic.fiberBias;
  if (intrinsic.fiberBias != null) {
    resolvedFiber = clampPct(intrinsic.fiberBias);
  } else if (intrinsic.fastTwitch != null || intrinsic.slowTwitch != null) {
    const ft = intrinsic.fastTwitch ?? 55;
    const st = intrinsic.slowTwitch ?? 55;
    resolvedFiber = clampPct(50 + (ft - st) * 0.75);
  }

  let resolvedSpeedNerve = base.intrinsic.speedNerve;
  if (intrinsic.speedNerve != null) resolvedSpeedNerve = clampRating(intrinsic.speedNerve);
  else if (intrinsic.fearThreshold != null) resolvedSpeedNerve = clampRating(intrinsic.fearThreshold);

  let resolvedNature = base.intrinsic.nature;
  let resolvedNatureTier = base.intrinsic.natureTier;
  if (intrinsic.nature && ALPINE_NATURES.includes(intrinsic.nature)) {
    resolvedNature = intrinsic.nature;
    resolvedNatureTier =
      resolvedNature === 'composed'
        ? 1
        : NATURE_TIERS.includes(Number(intrinsic.natureTier))
          ? Number(intrinsic.natureTier)
          : 2;
  } else if (intrinsic.temperament && LEGACY_TEMPERAMENT_MAP[intrinsic.temperament]) {
    resolvedNature = LEGACY_TEMPERAMENT_MAP[intrinsic.temperament].nature;
    resolvedNatureTier = intrinsic.natureTier ?? LEGACY_TEMPERAMENT_MAP[intrinsic.temperament].tier;
  } else if (intrinsic.natureTier != null && NATURE_TIERS.includes(Number(intrinsic.natureTier))) {
    resolvedNatureTier = resolvedNature === 'composed' ? 1 : Number(intrinsic.natureTier);
  }

  const rawDna = { ...(intrinsic.careerDna || {}), ...(careerDna || {}) };
  const mergedCareerDna = {
    workEthic: rawDna.workEthic != null ? clampRating(rawDna.workEthic) : base.intrinsic.careerDna.workEthic,
    bigStageNerve: rawDna.bigStageNerve != null ? clampRating(rawDna.bigStageNerve) : base.intrinsic.careerDna.bigStageNerve,
    mentalResilience: rawDna.mentalResilience != null ? clampRating(rawDna.mentalResilience) : base.intrinsic.careerDna.mentalResilience,
    ambition: rawDna.ambition != null ? clampRating(rawDna.ambition) : base.intrinsic.careerDna.ambition,
  };

  const mergedIntrinsic = {
    adultHeightM,
    currentHeightM,
    skeletalFrame: SKELETAL_FRAMES.includes(intrinsic.skeletalFrame)
      ? intrinsic.skeletalFrame
      : base.intrinsic.skeletalFrame,
    fiberBias: resolvedFiber,
    aerobicCeiling:
      intrinsic.aerobicCeiling != null
        ? clampRating(intrinsic.aerobicCeiling)
        : intrinsic.slowTwitch != null
          ? clampRating(intrinsic.slowTwitch)
          : base.intrinsic.aerobicCeiling,
    reflexProprioception:
      intrinsic.reflexProprioception != null
        ? clampRating(intrinsic.reflexProprioception)
        : base.intrinsic.reflexProprioception,
    structuralResilience:
      intrinsic.structuralResilience != null
        ? clampRating(intrinsic.structuralResilience)
        : base.intrinsic.structuralResilience,
    speedNerve: resolvedSpeedNerve,
    riskAppetite:
      intrinsic.riskAppetite != null ? clampRating(intrinsic.riskAppetite) : base.intrinsic.riskAppetite,
    trainability:
      intrinsic.trainability != null ? clampRating(intrinsic.trainability) : base.intrinsic.trainability,
    nature: resolvedNature,
    natureTier: resolvedNatureTier,
    careerDna: mergedCareerDna,
    agingCurve: AGING_CURVES.includes(intrinsic.agingCurve)
      ? intrinsic.agingCurve
      : base.intrinsic.agingCurve,
  };

  // Unrestricted extrinsic overrides (player can freely customize any rating)
  const mergedExtrinsic = {
    ...base.extrinsic,
    massKg: extrinsic.massKg != null ? roundTo(clamp(extrinsic.massKg, 42, 120), 1) : base.extrinsic.massKg,
  };
  for (const key of EXTRINSIC_RATING_KEYS) {
    if (extrinsic[key] != null) {
      mergedExtrinsic[key] = clampRating(extrinsic[key]);
    }
  }
  const rawCraft = { ...(extrinsic.disciplineCraft || {}), ...(disciplineCraft || {}) };
  mergedExtrinsic.disciplineCraft = {
    sl: rawCraft.sl != null ? clampCraft(rawCraft.sl) : base.extrinsic.disciplineCraft.sl,
    gs: rawCraft.gs != null ? clampCraft(rawCraft.gs) : base.extrinsic.disciplineCraft.gs,
    sg: rawCraft.sg != null ? clampCraft(rawCraft.sg) : base.extrinsic.disciplineCraft.sg,
    dh: rawCraft.dh != null ? clampCraft(rawCraft.dh) : base.extrinsic.disciplineCraft.dh,
  };

  const mergedCondition = {
    ...base.condition,
    ...condition,
  };
  if (condition.fatigue != null && condition.acuteFatigue == null) {
    mergedCondition.acuteFatigue = condition.fatigue;
  }
  delete mergedCondition.fatigue;

  const mergedHealth = {
    wear: {
      ...base.health.wear,
      ...(health.wear || {}),
    },
    injury: {
      ...base.health.injury,
      ...(health.injury || {}),
      history: [...(health.injury?.history || base.health.injury.history || [])],
    },
    retired: Boolean(health.retired ?? base.health.retired),
    retirementReason: health.retirementReason ?? base.health.retirementReason ?? null,
  };

  return {
    ...base,
    id,
    name,
    gender: g,
    nationality,
    club: club ?? base.club,
    age: resolvedAge,
    birthDate: birthDate || base.birthDate,
    isPlayer: true,
    tier,
    intrinsic: mergedIntrinsic,
    extrinsic: mergedExtrinsic,
    condition: mergedCondition,
    health: mergedHealth,
    finances: {
      ...base.finances,
      ...finances,
    },
    fis: {
      ...base.fis,
      ...fis,
      points: { ...base.fis.points, ...(fis.points || {}) },
      wcslPoints: { ...base.fis.wcslPoints, ...(fis.wcslPoints || {}) },
      wcPoints: { ...base.fis.wcPoints, ...(fis.wcPoints || {}) },
      cocPoints: { ...base.fis.cocPoints, ...(fis.cocPoints || {}) },
    },
    equipmentSlots: {
      ...base.equipmentSlots,
      skiTechTier: skiTechTier || base.equipmentSlots.skiTechTier,
    },
    scoutingIntel: createInitialScoutingIntel({ isPlayer: true, tier, revealAll }),
  };
}

// --- Curated v2.0 Test / Sandbox Presets ---

export const PRESET_ATHLETE_IDS = Object.freeze([
  'wc_ice_specialist',
  'wc_slush_bruiser',
  'wc_speed_daredevil',
  'wc_composed_technician',
  'glass_knees_phenom',
  'iron_knees_grinder',
  'entry_rookie_15',
]);

const PRESET_ALIASES = Object.freeze({
  wc_slalom_ace: 'wc_ice_specialist',
  wc_all_rounder: 'wc_slush_bruiser',
});

export function createPresetAthlete(presetId) {
  const resolvedPreset = PRESET_ALIASES[presetId] || presetId;

  switch (resolvedPreset) {
    case 'wc_ice_specialist':
      return createPlayerAthlete({
        id: 'preset_wc_ice_specialist',
        name: 'Lukas Brenner',
        gender: 'M',
        nationality: 'AUT',
        age: 26,
        tier: 'wc',
        disciplineBias: 'tech',
        seed: 'preset-ice',
        intrinsic: {
          adultHeightM: 1.78,
          skeletalFrame: 'compact',
          fiberBias: 78,
          aerobicCeiling: 74,
          reflexProprioception: 92,
          structuralResilience: 78,
          speedNerve: 70,
          riskAppetite: 64,
          trainability: 84,
          nature: 'clinical',
          natureTier: 2,
          agingCurve: 'normal',
          careerDna: { workEthic: 84, bigStageNerve: 86, mentalResilience: 82, ambition: 88 },
        },
        extrinsic: {
          massKg: 77.5,
          legStrength: 86,
          coreStability: 88,
          stamina: 80,
          carvingEdgeFeel: 94,
          glidingAero: 76,
          quickFeetRhythm: 93,
          jumpTerrainTech: 74,
          recoverySave: 91,
          iceGrip: 97,
          softSlushFeel: 54,
          rutRoughHandling: 82,
          courseLineIQ: 90,
          raceComposure: 88,
          consistency: 89,
          disciplineCraft: { sl: 95, gs: 90, sg: 64, dh: 42 },
        },
        fis: {
          points: { DH: 48.0, SG: 26.0, GS: 4.8, SL: 1.9 },
          wcslPoints: { DH: 0, SG: 40, GS: 360, SL: 540 },
        },
        skiTechTier: 'dedicated_wc_serviceman',
      });

    case 'wc_slush_bruiser':
      return createPlayerAthlete({
        id: 'preset_wc_slush_bruiser',
        name: 'Henrik Solberg',
        gender: 'M',
        nationality: 'NOR',
        age: 27,
        tier: 'wc',
        disciplineBias: 'all_round',
        seed: 'preset-slush',
        intrinsic: {
          adultHeightM: 1.85,
          skeletalFrame: 'heavy',
          fiberBias: 56,
          aerobicCeiling: 88,
          reflexProprioception: 84,
          structuralResilience: 86,
          speedNerve: 84,
          riskAppetite: 68,
          trainability: 82,
          nature: 'grinder',
          natureTier: 2,
          agingCurve: 'normal',
          careerDna: { workEthic: 91, bigStageNerve: 82, mentalResilience: 86, ambition: 85 },
        },
        extrinsic: {
          massKg: 91.5,
          legStrength: 92,
          coreStability: 90,
          stamina: 91,
          carvingEdgeFeel: 86,
          glidingAero: 87,
          quickFeetRhythm: 80,
          jumpTerrainTech: 84,
          recoverySave: 84,
          iceGrip: 56,
          softSlushFeel: 96,
          rutRoughHandling: 94,
          courseLineIQ: 85,
          raceComposure: 84,
          consistency: 86,
          disciplineCraft: { sl: 74, gs: 92, sg: 88, dh: 82 },
        },
        fis: {
          points: { DH: 8.5, SG: 4.2, GS: 3.6, SL: 15.2 },
          wcslPoints: { DH: 260, SG: 420, GS: 480, SL: 120 },
        },
        skiTechTier: 'dedicated_wc_serviceman',
      });

    case 'wc_speed_daredevil':
      return createPlayerAthlete({
        id: 'preset_wc_speed_daredevil',
        name: 'Matteo Bellini',
        gender: 'M',
        nationality: 'ITA',
        age: 28,
        tier: 'wc',
        disciplineBias: 'dh',
        seed: 'preset-daredevil',
        intrinsic: {
          adultHeightM: 1.87,
          skeletalFrame: 'heavy',
          fiberBias: 48,
          aerobicCeiling: 84,
          reflexProprioception: 84,
          structuralResilience: 82,
          speedNerve: 96,
          riskAppetite: 95,
          trainability: 78,
          nature: 'fearless',
          natureTier: 3,
          agingCurve: 'normal',
          careerDna: { workEthic: 76, bigStageNerve: 92, mentalResilience: 78, ambition: 91 },
        },
        extrinsic: {
          massKg: 95.0,
          legStrength: 92,
          coreStability: 88,
          stamina: 85,
          carvingEdgeFeel: 84,
          glidingAero: 96,
          quickFeetRhythm: 71,
          jumpTerrainTech: 95,
          recoverySave: 85,
          iceGrip: 86,
          softSlushFeel: 82,
          rutRoughHandling: 84,
          courseLineIQ: 86,
          raceComposure: 54,
          consistency: 68,
          disciplineCraft: { sl: 28, gs: 62, sg: 93, dh: 97 },
        },
        fis: {
          points: { DH: 1.2, SG: 3.1, GS: 24.0, SL: 88.0 },
          wcslPoints: { DH: 620, SG: 450, GS: 45, SL: 0 },
        },
        skiTechTier: 'dedicated_wc_serviceman',
      });

    case 'wc_composed_technician':
      return createPlayerAthlete({
        id: 'preset_wc_composed_technician',
        name: 'Elena Lindqvist',
        gender: 'W',
        nationality: 'SUI',
        age: 26,
        tier: 'wc',
        disciplineBias: 'all_round',
        seed: 'preset-composed',
        intrinsic: {
          adultHeightM: 1.71,
          skeletalFrame: 'medium',
          fiberBias: 64,
          aerobicCeiling: 82,
          reflexProprioception: 91,
          structuralResilience: 84,
          speedNerve: 82,
          riskAppetite: 36,
          trainability: 90,
          nature: 'calculated',
          natureTier: 3,
          agingCurve: 'normal',
          careerDna: { workEthic: 92, bigStageNerve: 94, mentalResilience: 93, ambition: 90 },
        },
        extrinsic: {
          massKg: 67.5,
          legStrength: 86,
          coreStability: 91,
          stamina: 85,
          carvingEdgeFeel: 95,
          glidingAero: 88,
          quickFeetRhythm: 90,
          jumpTerrainTech: 85,
          recoverySave: 91,
          iceGrip: 93,
          softSlushFeel: 86,
          rutRoughHandling: 89,
          courseLineIQ: 96,
          raceComposure: 96,
          consistency: 96,
          disciplineCraft: { sl: 92, gs: 96, sg: 88, dh: 84 },
        },
        fis: {
          points: { DH: 7.4, SG: 4.5, GS: 1.1, SL: 2.3 },
          wcslPoints: { DH: 280, SG: 410, GS: 680, SL: 520 },
        },
        skiTechTier: 'dedicated_wc_serviceman',
      });

    case 'glass_knees_phenom':
      return createPlayerAthlete({
        id: 'preset_glass_knees_phenom',
        name: 'Julien Valois',
        gender: 'M',
        nationality: 'FRA',
        age: 22,
        tier: 'wc',
        disciplineBias: 'gs',
        seed: 'preset-glass',
        intrinsic: {
          adultHeightM: 1.82,
          skeletalFrame: 'medium',
          fiberBias: 84,
          aerobicCeiling: 78,
          reflexProprioception: 96,
          structuralResilience: 18,
          speedNerve: 89,
          riskAppetite: 86,
          trainability: 94,
          nature: 'fierce',
          natureTier: 3,
          agingCurve: 'early_bloomer',
          careerDna: { workEthic: 82, bigStageNerve: 88, mentalResilience: 62, ambition: 95 },
        },
        extrinsic: {
          massKg: 83.0,
          legStrength: 91,
          coreStability: 84,
          stamina: 82,
          carvingEdgeFeel: 95,
          glidingAero: 88,
          quickFeetRhythm: 94,
          jumpTerrainTech: 90,
          recoverySave: 92,
          iceGrip: 92,
          softSlushFeel: 86,
          rutRoughHandling: 84,
          courseLineIQ: 90,
          raceComposure: 74,
          consistency: 78,
          disciplineCraft: { sl: 88, gs: 95, sg: 82, dh: 70 },
        },
        health: {
          wear: { knees: 58, back: 84, upperBody: 90, head: 95 },
        },
        fis: {
          points: { DH: 22.0, SG: 11.5, GS: 2.4, SL: 6.1 },
          wcslPoints: { DH: 40, SG: 180, GS: 520, SL: 290 },
        },
        skiTechTier: 'dedicated_wc_serviceman',
      });

    case 'iron_knees_grinder':
      return createPlayerAthlete({
        id: 'preset_iron_knees_grinder',
        name: 'Stefan Hofer',
        gender: 'M',
        nationality: 'AUT',
        age: 29,
        tier: 'ec',
        disciplineBias: 'speed',
        seed: 'preset-iron',
        intrinsic: {
          adultHeightM: 1.84,
          skeletalFrame: 'heavy',
          fiberBias: 36,
          aerobicCeiling: 91,
          reflexProprioception: 72,
          structuralResilience: 96,
          speedNerve: 78,
          riskAppetite: 52,
          trainability: 74,
          nature: 'steadfast',
          natureTier: 2,
          agingCurve: 'late_bloomer',
          careerDna: { workEthic: 94, bigStageNerve: 76, mentalResilience: 92, ambition: 74 },
        },
        extrinsic: {
          massKg: 91.0,
          legStrength: 86,
          coreStability: 89,
          stamina: 92,
          carvingEdgeFeel: 74,
          glidingAero: 82,
          quickFeetRhythm: 66,
          jumpTerrainTech: 78,
          recoverySave: 82,
          iceGrip: 76,
          softSlushFeel: 82,
          rutRoughHandling: 86,
          courseLineIQ: 80,
          raceComposure: 84,
          consistency: 88,
          disciplineCraft: { sl: 35, gs: 68, sg: 84, dh: 86 },
        },
        health: {
          wear: { knees: 94, back: 91, upperBody: 93, head: 96 },
        },
        fis: {
          points: { DH: 19.5, SG: 21.0, GS: 32.0, SL: 64.0 },
          wcslPoints: { DH: 32, SG: 20, GS: 0, SL: 0 },
        },
        skiTechTier: 'national_pool_tech',
      });

    case 'entry_rookie_15':
      return createPlayerAthlete({
        id: 'preset_entry_rookie_15',
        name: 'Clara Vogt',
        gender: 'W',
        nationality: 'GER',
        age: 15,
        tier: 'entry',
        disciplineBias: 'tech',
        seed: 'preset-rookie',
        intrinsic: {
          adultHeightM: 1.72,
          skeletalFrame: 'medium',
          fiberBias: 62,
          aerobicCeiling: 68,
          reflexProprioception: 76,
          structuralResilience: 74,
          speedNerve: 71,
          riskAppetite: 58,
          trainability: 88,
          nature: 'obsessive',
          natureTier: 2,
          agingCurve: 'normal',
          careerDna: { workEthic: 88, bigStageNerve: 74, mentalResilience: 76, ambition: 92 },
        },
        extrinsic: {
          massKg: 59.5,
          legStrength: 46,
          coreStability: 49,
          stamina: 52,
          carvingEdgeFeel: 54,
          glidingAero: 44,
          quickFeetRhythm: 56,
          jumpTerrainTech: 42,
          recoverySave: 50,
          iceGrip: 48,
          softSlushFeel: 46,
          rutRoughHandling: 44,
          courseLineIQ: 48,
          raceComposure: 50,
          consistency: 47,
          disciplineCraft: { sl: 54, gs: 52, sg: 30, dh: 20 },
        },
        health: {
          wear: { knees: 100, back: 100, upperBody: 100, head: 100 },
        },
        fis: {
          points: { DH: 220.0, SG: 185.0, GS: 142.0, SL: 130.0 },
          wcslPoints: { DH: 0, SG: 0, GS: 0, SL: 0 },
        },
        skiTechTier: 'self_tuned',
      });

    default:
      throw new Error(`Unknown presetId "${presetId}". Valid: ${PRESET_ATHLETE_IDS.join(', ')}`);
  }
}

// --- Validator ---

export function validateAthlete(athlete) {
  const errors = [];
  if (!athlete || typeof athlete !== 'object') {
    return { valid: false, errors: ['Athlete must be an object'] };
  }
  if (!athlete.id) errors.push('Missing athlete.id');
  if (!athlete.name) errors.push('Missing athlete.name');
  if (athlete.gender !== 'M' && athlete.gender !== 'W') errors.push(`Invalid gender: ${athlete.gender}`);
  if (!ATHLETE_TIERS.includes(athlete.tier)) errors.push(`Invalid tier: ${athlete.tier}`);
  if (!DISCIPLINE_BIASES.includes(athlete.disciplineBias)) {
    errors.push(`Invalid disciplineBias: ${athlete.disciplineBias}`);
  }

  const i = athlete.intrinsic;
  if (!i) {
    errors.push('Missing athlete.intrinsic');
  } else {
    if (!SKELETAL_FRAMES.includes(i.skeletalFrame)) {
      errors.push(`Invalid skeletalFrame: ${i.skeletalFrame}`);
    }
    if (!ALPINE_NATURES.includes(i.nature)) {
      errors.push(`Invalid nature: ${i.nature}`);
    }
    if (!NATURE_TIERS.includes(Number(i.natureTier))) {
      errors.push(`Invalid natureTier: ${i.natureTier}`);
    }
    if (!AGING_CURVES.includes(i.agingCurve)) {
      errors.push(`Invalid agingCurve: ${i.agingCurve}`);
    }
    if (!(i.adultHeightM >= 1.40 && i.adultHeightM <= 2.15)) {
      errors.push(`Out-of-bounds adultHeightM: ${i.adultHeightM}`);
    }
    if (!(i.currentHeightM >= 1.35 && i.currentHeightM <= 2.15)) {
      errors.push(`Out-of-bounds currentHeightM: ${i.currentHeightM}`);
    }
    if (!(typeof i.fiberBias === 'number' && i.fiberBias >= 0 && i.fiberBias <= 100)) {
      errors.push(`Out-of-bounds intrinsic.fiberBias: ${i.fiberBias}`);
    }
    for (const key of INTRINSIC_RATING_KEYS) {
      if (key === 'fiberBias') continue;
      const v = i[key];
      if (!(typeof v === 'number' && v >= 1 && v <= 99)) {
        errors.push(`Out-of-bounds intrinsic.${key}: ${v}`);
      }
    }
    if (!i.careerDna || typeof i.careerDna !== 'object') {
      errors.push('Missing intrinsic.careerDna');
    } else {
      for (const dk of CAREER_DNA_KEYS) {
        const v = i.careerDna[dk];
        if (!(typeof v === 'number' && v >= 1 && v <= 99)) {
          errors.push(`Out-of-bounds intrinsic.careerDna.${dk}: ${v}`);
        }
      }
    }
  }

  const e = athlete.extrinsic;
  if (!e) {
    errors.push('Missing athlete.extrinsic');
  } else {
    if (!(typeof e.massKg === 'number' && e.massKg >= 40 && e.massKg <= 130)) {
      errors.push(`Out-of-bounds extrinsic.massKg: ${e.massKg}`);
    }
    for (const key of EXTRINSIC_RATING_KEYS) {
      const v = e[key];
      if (!(typeof v === 'number' && v >= 1 && v <= 99)) {
        errors.push(`Out-of-bounds extrinsic.${key}: ${v}`);
      }
    }
    if (!e.disciplineCraft || typeof e.disciplineCraft !== 'object') {
      errors.push('Missing extrinsic.disciplineCraft');
    } else {
      for (const ck of DISCIPLINE_CRAFT_KEYS) {
        const v = e.disciplineCraft[ck];
        if (!(typeof v === 'number' && v >= 0 && v <= 99)) {
          errors.push(`Out-of-bounds extrinsic.disciplineCraft.${ck}: ${v}`);
        }
      }
    }
  }

  const cond = athlete.condition;
  if (!cond) {
    errors.push('Missing athlete.condition');
  } else {
    for (const ck of ['acuteFatigue', 'chronicLoad', 'sharpness', 'form', 'morale', 'crashYips']) {
      const v = cond[ck];
      if (!(typeof v === 'number' && v >= 0 && v <= 100)) {
        errors.push(`Out-of-bounds condition.${ck}: ${v}`);
      }
    }
  }

  const h = athlete.health;
  if (!h || !h.wear || !h.injury) {
    errors.push('Missing athlete.health (wear + injury)');
  } else {
    for (const z of HEALTH_WEAR_ZONES) {
      const v = h.wear[z];
      if (!(typeof v === 'number' && v >= 0 && v <= 100)) {
        errors.push(`Out-of-bounds health.wear.${z}: ${v}`);
      }
    }
    if (!Array.isArray(h.injury.history)) {
      errors.push('health.injury.history must be an array');
    }
  }

  return { valid: errors.length === 0, errors };
}
