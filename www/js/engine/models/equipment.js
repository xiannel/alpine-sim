/**
 * alpine-sim — Step 2.2: Deep Equipment, 2026+ Fluoro-Free Wax,
 * Ski Tech / Serviceman Tiers & Real Money Economics.
 *
 * Pure headless ES Module (zero DOM dependencies).
 */

import { DISCIPLINE_RULES, SNOW_SURFACES } from '../physics/constants.js';
import { createRng } from '../physics/prng.js';

export const GEAR_TIERS = Object.freeze([
  'used_club',
  'retail_race',
  'fis_race_stock',
  'wc_service_course',
]);

export const SKI_TECH_TIERS = Object.freeze([
  'self_tuned',
  'club_tech',
  'national_pool_tech',
  'dedicated_wc_serviceman',
]);

export const SUIT_TIERS = Object.freeze([
  'club_fleece_suit',
  'fis_certified_suit',
  'custom_windtunnel_suit',
]);

function clamp(v, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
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
    gaussian(mean = 0, sd = 1) {
      const u1 = Math.max(1e-12, next());
      const u2 = next();
      const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      return mean + z * sd;
    },
  };
}

// --- Gear Quality Tiers (Real 2026+ Alpine Economics in EUR) ---

export const GEAR_TIER_SPECS = Object.freeze({
  used_club: {
    id: 'used_club',
    label: 'Used Club Hand-Me-Downs',
    priceEur: { DH: 380, SG: 360, GS: 320, SL: 290 },
    baseStiffness: 0.56,
    maxEdgeSharpness: 0.78,
    baseGlideFactor: 0.90, // older p-tex base & grind
    wearRateMult: 1.30,
    maxFreshRuns: 28,
    bindingMaxDin: 14,
  },
  retail_race: {
    id: 'retail_race',
    label: 'Retail Race Department',
    priceEur: { DH: 1050, SG: 980, GS: 880, SL: 820 },
    baseStiffness: 0.72,
    maxEdgeSharpness: 0.88,
    baseGlideFactor: 0.95,
    wearRateMult: 1.05,
    maxFreshRuns: 45,
    bindingMaxDin: 16,
  },
  fis_race_stock: {
    id: 'fis_race_stock',
    label: 'FIS Race Stock (Factory)',
    priceEur: { DH: 1750, SG: 1620, GS: 1450, SL: 1350 },
    baseStiffness: 0.84,
    maxEdgeSharpness: 0.95,
    baseGlideFactor: 0.985,
    wearRateMult: 0.90,
    maxFreshRuns: 60,
    bindingMaxDin: 18,
  },
  wc_service_course: {
    id: 'wc_service_course',
    label: 'World Cup Service Course (Hand-Selected)',
    priceEur: { DH: 3400, SG: 3200, GS: 2900, SL: 2700 },
    baseStiffness: 0.93,
    maxEdgeSharpness: 1.00,
    baseGlideFactor: 1.02, // custom stone-grind & matched flex
    wearRateMult: 0.82,
    maxFreshRuns: 70,
    bindingMaxDin: 20,
  },
});

export const SUIT_TIER_SPECS = Object.freeze({
  club_fleece_suit: {
    id: 'club_fleece_suit',
    label: 'Club GS Suit (Non-Plumbed)',
    priceEur: 320,
    suitAero: 0.62,
    fisLegalForSpeed: false,
  },
  fis_certified_suit: {
    id: 'fis_certified_suit',
    label: 'FIS 30ml Plumb-Certified Race Suit',
    priceEur: 780,
    suitAero: 0.84,
    fisLegalForSpeed: true,
  },
  custom_windtunnel_suit: {
    id: 'custom_windtunnel_suit',
    label: 'WC Custom Wind-Tunnel Race Suit',
    priceEur: 1850,
    suitAero: 0.97,
    fisLegalForSpeed: true,
  },
});

// --- Ski Tech / Serviceman Tiers ---

export const SKI_TECH_SPECS = Object.freeze({
  self_tuned: {
    id: 'self_tuned',
    label: 'Self-Tuned (Hotel Basement Iron)',
    monthlyCostEur: 0,
    perRaceTuneCostEur: 12, // files, diamond stones, solvent
    tuneSharpnessBonus: -0.06,
    waxExecutionEfficiency: 0.84, // uneven scrape/brush loses glide
    tempReadErrorSdC: 3.4, // bad snow temp guessing
    moistureReadErrorSd: 0.28,
    dinErrorSd: 1.2,
    advisorConfidence: 0.35,
  },
  club_tech: {
    id: 'club_tech',
    label: 'Shared Club Wax Tech',
    monthlyCostEur: 450,
    perRaceTuneCostEur: 35,
    tuneSharpnessBonus: 0.00,
    waxExecutionEfficiency: 0.92,
    tempReadErrorSdC: 2.1,
    moistureReadErrorSd: 0.18,
    dinErrorSd: 0.6,
    advisorConfidence: 0.60,
  },
  national_pool_tech: {
    id: 'national_pool_tech',
    label: 'National Team Pool Serviceman',
    monthlyCostEur: 1650,
    perRaceTuneCostEur: 65,
    tuneSharpnessBonus: 0.04,
    waxExecutionEfficiency: 0.97,
    tempReadErrorSdC: 1.0,
    moistureReadErrorSd: 0.09,
    dinErrorSd: 0.25,
    advisorConfidence: 0.82,
  },
  dedicated_wc_serviceman: {
    id: 'dedicated_wc_serviceman',
    label: 'Dedicated World Cup Serviceman',
    monthlyCostEur: 4800,
    perRaceTuneCostEur: 110,
    tuneSharpnessBonus: 0.08,
    waxExecutionEfficiency: 1.01, // micro-structure brushing + cold/warm topcoat synergy
    tempReadErrorSdC: 0.35,
    moistureReadErrorSd: 0.04,
    dinErrorSd: 0.05,
    advisorConfidence: 0.96,
  },
});

// --- Modern 2026+ Fluoro-Free Race Wax Catalog ---
// moisture: 0.0 (bone dry squeaky cold crystal) -> 1.0 (saturated spring wet slush)

export const FLUORO_FREE_WAX_CATALOG = Object.freeze([
  {
    id: 'ff_universal_bulk',
    name: 'All-Temp Hydrocarbon Bulk (Fluoro-Free)',
    tier: 'club',
    costPerRaceEur: 6,
    minSnowTempC: -16,
    maxSnowTempC: 1,
    optimalTempC: -6,
    optimalMoisture: 0.35,
    moistureTolerance: 0.45,
    peakGlideScore: 0.78, // cheap bulk never matches race nano-wax peak
    preferredSurfaces: ['hard_packed', 'compact_dry', 'packed_powder'],
    notes: 'Cheap forgiving universal wax; safe floor, low top-end glide.',
  },
  {
    id: 'ff_arctic_polar',
    name: 'Polar Silicon-Hard NF (-22°C to -11°C)',
    tier: 'race',
    costPerRaceEur: 28,
    minSnowTempC: -24,
    maxSnowTempC: -10,
    optimalTempC: -15.5,
    optimalMoisture: 0.08,
    moistureTolerance: 0.22,
    peakGlideScore: 0.96,
    preferredSurfaces: ['injected_ice', 'hard_packed', 'compact_dry'],
    notes: 'Hard cold-crystal formula resists abrasive dry friction.',
  },
  {
    id: 'ff_cold_ice_pro',
    name: 'Race Cold Ceramic NF (-12°C to -5°C)',
    tier: 'race',
    costPerRaceEur: 38,
    minSnowTempC: -13,
    maxSnowTempC: -4.5,
    optimalTempC: -8.5,
    optimalMoisture: 0.18,
    moistureTolerance: 0.24,
    peakGlideScore: 0.98,
    preferredSurfaces: ['injected_ice', 'hard_packed'],
    notes: 'Go-to injected World Cup cold ice base + top-coat.',
  },
  {
    id: 'ff_mid_glacier_pro',
    name: 'Mid-Range Nano-Graphite NF (-7°C to -1.5°C)',
    tier: 'race',
    costPerRaceEur: 42,
    minSnowTempC: -8,
    maxSnowTempC: -1,
    optimalTempC: -4.2,
    optimalMoisture: 0.36,
    moistureTolerance: 0.26,
    peakGlideScore: 0.98,
    preferredSurfaces: ['hard_packed', 'injected_ice', 'grippy_winter'],
    notes: 'Versatile mid-winter alpine race blend for aggressive snow.',
  },
  {
    id: 'ff_warm_wet_liquid',
    name: 'Warm Hydrophobic Liquid NF (-2.5°C to +3°C)',
    tier: 'race',
    costPerRaceEur: 48,
    minSnowTempC: -3,
    maxSnowTempC: 3,
    optimalTempC: -0.6,
    optimalMoisture: 0.72,
    moistureTolerance: 0.26,
    peakGlideScore: 0.97,
    preferredSurfaces: ['soft_spring', 'wet_slush', 'salted_spring', 'hard_packed'],
    notes: 'Repels free water suction in warm or salted race snow.',
  },
  {
    id: 'ff_wc_powder_cold',
    name: 'WC Service Pure NF Top-Powder Cold (-14°C to -4°C)',
    tier: 'wc',
    costPerRaceEur: 115,
    minSnowTempC: -15,
    maxSnowTempC: -3.5,
    optimalTempC: -8.5,
    optimalMoisture: 0.20,
    moistureTolerance: 0.25,
    peakGlideScore: 1.00,
    preferredSurfaces: ['injected_ice', 'hard_packed'],
    notes: 'Expensive World Cup NF powder overlay; razor-thin speed margin on cold ice.',
  },
  {
    id: 'ff_wc_powder_warm',
    name: 'WC Service Pure NF Top-Powder Wet (-3°C to +2°C)',
    tier: 'wc',
    costPerRaceEur: 125,
    minSnowTempC: -3.5,
    maxSnowTempC: 2.5,
    optimalTempC: -0.8,
    optimalMoisture: 0.76,
    moistureTolerance: 0.25,
    peakGlideScore: 1.00,
    preferredSurfaces: ['soft_spring', 'wet_slush', 'salted_spring'],
    notes: 'World Cup warm NF overlay engineered to break capillary water drag.',
  },
]);

export function getWaxById(waxId) {
  return FLUORO_FREE_WAX_CATALOG.find((w) => w.id === waxId) || FLUORO_FREE_WAX_CATALOG[0];
}

export function getFisSkiRegulation(discipline = 'GS', gender = 'M') {
  const g = gender === 'W' ? 'W' : 'M';
  const fallback = {
    DH: { minLengthM: g === 'W' ? 2.10 : 2.18, minRadiusM: 50 },
    SG: { minLengthM: g === 'W' ? 2.05 : 2.12, minRadiusM: 45 },
    GS: { minLengthM: g === 'W' ? 1.88 : 1.93, minRadiusM: 30 },
    SL: { minLengthM: g === 'W' ? 1.55 : 1.65, minRadiusM: 12.5 },
  };
  const fromEngine = DISCIPLINE_RULES?.[discipline]?.skiRegulations?.[g];
  return fromEngine || fallback[discipline] || fallback.GS;
}

export function getRecommendedDin(massKg, skillAvg = 70, discipline = 'GS') {
  const base = clamp(Number(massKg) / 6.2, 6.5, 18.5);
  const skillBoost = ((clamp(skillAvg, 1, 99) - 65) / 35) * 1.5;
  const discBoost = discipline === 'DH' ? 1.0 : discipline === 'SG' ? 0.5 : 0;
  return roundTo(clamp(Math.round((base + skillBoost + discBoost) * 2) / 2, 6, 20), 1);
}

// --- Ski Construction, Quiver, Tuning & Wear ---

export function createSkiPair({
  id = null,
  discipline = 'GS',
  gender = 'M',
  tier = 'retail_race',
  brand = 'Atomic',
  lengthM = null,
  radiusM = null,
  stiffness = null,
  edgeSharpness = null,
  dinSetting = null,
  baseWear = 0, // 0 (brand new) -> 1 (dead camber)
  athleteMassKg = 80,
} = {}) {
  const spec = GEAR_TIER_SPECS[tier] || GEAR_TIER_SPECS.retail_race;
  const reg = getFisSkiRegulation(discipline, gender);

  const resolvedLength = roundTo(clamp(lengthM ?? reg.minLengthM, 1.40, 2.30), 2);
  const resolvedRadius = roundTo(clamp(radiusM ?? reg.minRadiusM, 10, 60), 1);
  const resolvedStiff = roundTo(clamp(stiffness ?? spec.baseStiffness, 0.25, 1.0), 3);
  const resolvedEdge = roundTo(clamp(edgeSharpness ?? spec.maxEdgeSharpness, 0.20, 1.0), 3);
  const resolvedDin = roundTo(
    clamp(dinSetting ?? getRecommendedDin(athleteMassKg, 75, discipline), 6, spec.bindingMaxDin),
    1
  );

  return {
    id: id || `ski_${discipline.toLowerCase()}_${tier}`,
    discipline,
    gender: gender === 'W' ? 'W' : 'M',
    tier,
    tierLabel: spec.label,
    brand,
    purchasePriceEur: spec.priceEur[discipline] ?? 900,
    skiLengthM: resolvedLength,
    skiRadiusM: resolvedRadius,
    stiffness: resolvedStiff,
    edgeSharpness: resolvedEdge,
    baseGlideFactor: spec.baseGlideFactor,
    baseWear: roundTo(clamp(baseWear, 0, 1), 3),
    runsLogged: Math.round(clamp(baseWear, 0, 1) * spec.maxFreshRuns),
    dinSetting: resolvedDin,
    fisLegal: resolvedLength >= reg.minLengthM - 0.005 && resolvedRadius >= reg.minRadiusM - 0.2,
  };
}

export function createStarterQuiver(athlete, tierOverride = null) {
  const defaultTierByAthlete = {
    entry: 'used_club',
    fis: 'retail_race',
    ec: 'fis_race_stock',
    wc: 'wc_service_course',
  };
  const tier = tierOverride || defaultTierByAthlete[athlete.tier] || 'retail_race';
  const suitTier =
    tier === 'wc_service_course'
      ? 'custom_windtunnel_suit'
      : tier === 'used_club'
        ? 'club_fleece_suit'
        : 'fis_certified_suit';

  const brands = ['Head', 'Atomic', 'Fischer', 'Rossignol', 'Stoekli', 'Salomon'];
  const brand = brands[(athlete.name?.length || 0) % brands.length];

  const skis = {
    DH: createSkiPair({
      id: `${athlete.id}_dh_${tier}`,
      discipline: 'DH',
      gender: athlete.gender,
      tier,
      brand,
      athleteMassKg: athlete.extrinsic.massKg,
    }),
    SG: createSkiPair({
      id: `${athlete.id}_sg_${tier}`,
      discipline: 'SG',
      gender: athlete.gender,
      tier,
      brand,
      athleteMassKg: athlete.extrinsic.massKg,
    }),
    GS: createSkiPair({
      id: `${athlete.id}_gs_${tier}`,
      discipline: 'GS',
      gender: athlete.gender,
      tier,
      brand,
      athleteMassKg: athlete.extrinsic.massKg,
    }),
    SL: createSkiPair({
      id: `${athlete.id}_sl_${tier}`,
      discipline: 'SL',
      gender: athlete.gender,
      tier,
      brand,
      athleteMassKg: athlete.extrinsic.massKg,
    }),
  };

  return {
    skis,
    suit: { ...SUIT_TIER_SPECS[suitTier] },
    skiTechTier: athlete.equipmentSlots?.skiTechTier || 'self_tuned',
  };
}

/**
 * Tunes a ski pair using the chosen Ski Tech tier.
 * Returns { ski, costEur, sharpnessGain }.
 */
export function tuneSki(ski, skiTechTier = 'self_tuned') {
  const gearSpec = GEAR_TIER_SPECS[ski.tier] || GEAR_TIER_SPECS.retail_race;
  const techSpec = SKI_TECH_SPECS[skiTechTier] || SKI_TECH_SPECS.self_tuned;

  // Heavy baseWear reduces maximum recoverable sharpness slightly
  const wearCapPenalty = ski.baseWear * 0.08;
  const targetSharpness = clamp(
    gearSpec.maxEdgeSharpness + techSpec.tuneSharpnessBonus - wearCapPenalty,
    0.55,
    1.0
  );
  const before = ski.edgeSharpness;
  const after = roundTo(Math.max(before, targetSharpness), 3);

  return {
    ski: { ...ski, edgeSharpness: after },
    costEur: techSpec.perRaceTuneCostEur,
    sharpnessGain: roundTo(after - before, 3),
  };
}

/**
 * Applies realistic edge dulling & camber wear after a race run.
 * Injected ice dulls edges far faster than soft spring snow.
 */
export function applyRunWear(ski, { surface = 'hard_packed', discipline = 'GS' } = {}) {
  const gearSpec = GEAR_TIER_SPECS[ski.tier] || GEAR_TIER_SPECS.retail_race;
  const surfObj = SNOW_SURFACES?.[surface];
  const hardness = surfObj?.hardness ?? (surface.includes('ice') ? 0.96 : 0.72);

  const discEdgeWear = discipline === 'SL' ? 0.085 : discipline === 'GS' ? 0.070 : 0.050;
  const edgeLoss = discEdgeWear * (0.55 + hardness * 0.80) * gearSpec.wearRateMult;
  const camberLoss = (1 / gearSpec.maxFreshRuns) * (0.7 + hardness * 0.4);

  const nextEdge = roundTo(clamp(ski.edgeSharpness - edgeLoss, 0.25, 1.0), 3);
  const nextWear = roundTo(clamp(ski.baseWear + camberLoss, 0, 1.0), 3);
  // Worn-out ski loses subtle torsional snap
  const effectiveStiff = roundTo(
    clamp(gearSpec.baseStiffness * (1 - nextWear * 0.14), 0.25, 1.0),
    3
  );

  return {
    ...ski,
    edgeSharpness: nextEdge,
    baseWear: nextWear,
    stiffness: effectiveStiff,
    runsLogged: (ski.runsLogged || 0) + 1,
  };
}

// --- Fluoro-Free Wax Match Calculator ---

function inferSnowMoisture(snowConditions = {}) {
  if (Number.isFinite(snowConditions.snowMoisture)) {
    return clamp(snowConditions.snowMoisture, 0, 1);
  }
  const t = Number(snowConditions.snowTempC ?? -5);
  const surf = String(snowConditions.surface || snowConditions.surfaceOverride || '').toLowerCase();
  if (surf.includes('slush') || surf.includes('wet') || surf.includes('spring')) return 0.78;
  if (surf.includes('ice')) return t > -3 ? 0.35 : 0.16;
  if (t >= -1.5) return 0.72;
  if (t >= -4.5) return 0.42;
  if (t >= -10) return 0.22;
  return 0.10;
}

/**
 * Evaluates how well a fluoro-free wax + ski base + tech application matches actual snow.
 * Output `waxMatch` maps directly into Step 1's `physicalSkier.equipment.waxMatch` [0.10, 1.00].
 */
export function computeWaxMatch(
  waxOrId,
  snowConditions = {},
  { skiTechTier = 'club_tech', ski = null } = {}
) {
  const wax = typeof waxOrId === 'string' ? getWaxById(waxOrId) : waxOrId || FLUORO_FREE_WAX_CATALOG[0];
  const techSpec = SKI_TECH_SPECS[skiTechTier] || SKI_TECH_SPECS.club_tech;

  const snowTempC = Number(snowConditions.snowTempC ?? -6);
  const moisture = inferSnowMoisture(snowConditions);
  const surface = String(snowConditions.surface || snowConditions.surfaceOverride || 'hard_packed');

  // 1. Temperature band fit
  let tempPenalty = 0;
  if (snowTempC < wax.minSnowTempC) {
    // Wax too soft/warm for cold snow -> abrasive cold crystals drag heavily
    tempPenalty = (wax.minSnowTempC - snowTempC) * 0.048;
  } else if (snowTempC > wax.maxSnowTempC) {
    // Wax too hard/cold for warm wet snow -> suction drag (even harsher!)
    tempPenalty = (snowTempC - wax.maxSnowTempC) * 0.068;
  } else {
    const distFromOpt = Math.abs(snowTempC - wax.optimalTempC);
    const halfSpan = Math.max(1.5, (wax.maxSnowTempC - wax.minSnowTempC) * 0.5);
    tempPenalty = (distFromOpt / halfSpan) * 0.055;
  }
  const tempFit = roundTo(clamp(1 - tempPenalty, 0.22, 1.0), 3);

  // 2. Moisture / water-film fit
  const moistureDiff = Math.abs(moisture - wax.optimalMoisture);
  const moistureExcess = Math.max(0, moistureDiff - wax.moistureTolerance * 0.55);
  const moistureFit = roundTo(clamp(1 - moistureExcess * 0.65, 0.35, 1.0), 3);

  // 3. Surface synergy
  const surfaceHit = wax.preferredSurfaces.includes(surface);
  const surfaceFit = surfaceHit ? 1.0 : 0.94;

  // 4. Ski base structure & tech scraping/brushing execution
  const baseFactor = ski ? clamp(ski.baseGlideFactor - ski.baseWear * 0.07, 0.78, 1.04) : 0.96;
  const rawScore =
    wax.peakGlideScore *
    (tempFit * 0.58 + moistureFit * 0.32 + surfaceFit * 0.10) *
    techSpec.waxExecutionEfficiency *
    baseFactor;

  const waxMatch = roundTo(clamp(rawScore, 0.18, 1.0), 3);

  let diagnosis = 'Optimal glide match';
  if (waxMatch < 0.58) {
    diagnosis =
      snowTempC > wax.maxSnowTempC
        ? 'Severe suction drag (wax way too cold/hard for wet snow)'
        : 'Severe dry-friction drag (wax way too warm/soft for cold snow)';
  } else if (waxMatch < 0.78) {
    diagnosis = 'Sub-optimal wax window (noticeable flat-section time loss)';
  } else if (waxMatch < 0.90) {
    diagnosis = 'Solid serviceable glide';
  }

  return {
    waxId: wax.id,
    waxName: wax.name,
    waxMatch,
    tempFit,
    moistureFit,
    surfaceFit,
    costEur: wax.costPerRaceEur,
    diagnosis,
  };
}

// --- Imperfect "Tech Suggest" Pre-Run Advisor ---

/**
 * Ski Tech advisor recommends wax, DIN, and whether to re-tune edges
 * based on the pre-run forecast + the tech's real-world competence.
 * Cheap techs misread snow temp/moisture and pick suboptimal wax or budget bulk wax.
 */
export function suggestRaceSetup({
  skiTechTier = 'self_tuned',
  forecast,
  discipline = 'GS',
  athlete,
  ski,
  budgetEur = Infinity,
  seed = 'tech-suggest-1',
} = {}) {
  const tech = SKI_TECH_SPECS[skiTechTier] || SKI_TECH_SPECS.self_tuned;
  const rng = makeRng(`suggest:${seed}:${skiTechTier}`);

  // Tech reads forecast with skill-dependent thermometer/hygrometer error
  const baseSnowTemp = Number(forecast?.predictedSnowTempC ?? forecast?.snowTempC ?? -6);
  const baseMoisture = Number(forecast?.predictedMoisture ?? 0.30);
  const surface = forecast?.predictedSurface || forecast?.dominantSurface || 'hard_packed';

  const perceivedSnowTempC = roundTo(
    baseSnowTemp + rng.gaussian(0, tech.tempReadErrorSdC),
    1
  );
  const perceivedMoisture = roundTo(
    clamp(baseMoisture + rng.gaussian(0, tech.moistureReadErrorSd), 0.04, 0.96),
    2
  );

  // Filter waxes affordable within budget and accessible to tech tier
  const allowedWaxTiers =
    skiTechTier === 'dedicated_wc_serviceman'
      ? ['wc', 'race', 'club']
      : skiTechTier === 'national_pool_tech'
        ? ['wc', 'race', 'club']
        : skiTechTier === 'club_tech'
          ? ['race', 'club']
          : ['race', 'club'];

  const candidates = FLUORO_FREE_WAX_CATALOG.filter(
    (w) => allowedWaxTiers.includes(w.tier) && w.costPerRaceEur <= budgetEur
  );
  const pool = candidates.length > 0 ? candidates : [FLUORO_FREE_WAX_CATALOG[0]];

  let bestWax = pool[0];
  let bestScore = -1;
  for (const wax of pool) {
    const evalRes = computeWaxMatch(
      wax,
      { snowTempC: perceivedSnowTempC, snowMoisture: perceivedMoisture, surface },
      { skiTechTier, ski }
    );
    // Self-tuned skiers also under-index on expensive wax unless clearly needed
    const costBias = skiTechTier === 'self_tuned' && wax.costPerRaceEur > 35 ? -0.05 : 0;
    const score = evalRes.waxMatch + costBias;
    if (score > bestScore) {
      bestScore = score;
      bestWax = wax;
    }
  }

  const skillAvg = athlete
    ? (athlete.extrinsic.carvingEdgeFeel + athlete.extrinsic.legStrength) * 0.5
    : 70;
  const idealDin = getRecommendedDin(athlete?.extrinsic?.massKg ?? 80, skillAvg, discipline);
  const gearSpec = GEAR_TIER_SPECS[ski?.tier] || GEAR_TIER_SPECS.retail_race;
  const suggestedDin = roundTo(
    clamp(
      Math.round((idealDin + rng.gaussian(0, tech.dinErrorSd)) * 2) / 2,
      6,
      gearSpec.bindingMaxDin
    ),
    1
  );

  const recommendTune = ski ? ski.edgeSharpness < 0.86 : true;
  const estimatedRaceCostEur =
    bestWax.costPerRaceEur + (recommendTune ? tech.perRaceTuneCostEur : 0);

  return {
    skiTechTier,
    techLabel: tech.label,
    advisorConfidence: tech.advisorConfidence,
    perceivedSnowTempC,
    perceivedMoisture,
    recommendedWaxId: bestWax.id,
    recommendedWaxName: bestWax.name,
    recommendedDin: suggestedDin,
    recommendTune,
    estimatedRaceCostEur,
    rationale: `${tech.label} reads snow at ${perceivedSnowTempC.toFixed(1)}°C (${Math.round(
      perceivedMoisture * 100
    )}% moisture) and recommends ${bestWax.name} with DIN ${suggestedDin}.`,
  };
}

export function validateSki(ski) {
  const errors = [];
  if (!ski || typeof ski !== 'object') return { valid: false, errors: ['Ski must be object'] };
  if (!['DH', 'SG', 'GS', 'SL'].includes(ski.discipline)) errors.push(`Invalid discipline ${ski.discipline}`);
  if (!GEAR_TIER_SPECS[ski.tier]) errors.push(`Invalid gear tier ${ski.tier}`);
  if (!Number.isFinite(ski.skiLengthM) || ski.skiLengthM < 1.4 || ski.skiLengthM > 2.3) {
    errors.push(`skiLengthM out of bounds: ${ski.skiLengthM}`);
  }
  if (!Number.isFinite(ski.edgeSharpness) || ski.edgeSharpness < 0.1 || ski.edgeSharpness > 1.0) {
    errors.push(`edgeSharpness out of bounds: ${ski.edgeSharpness}`);
  }
  if (!Number.isFinite(ski.dinSetting) || ski.dinSetting < 6 || ski.dinSetting > 22) {
    errors.push(`dinSetting out of bounds: ${ski.dinSetting}`);
  }
  return { valid: errors.length === 0, errors };
}
