/**
 * Career Mode Economy, 3-Slot Sponsor System (headgear / skis / apparel),
 * Sponsor-Driven Equipment Program (Option B — zero per-ski shop or wear micromanagement),
 * Federation vs. Privateer Splits & -€5,000 Bankruptcy Guardrail.
 *
 * Pure headless ES Module (zero DOM dependencies).
 */

import {
  GEAR_TIERS,
  GEAR_TIER_SPECS,
  SKI_TECH_TIERS,
  SKI_TECH_SPECS,
  createStarterQuiver,
} from '../models/equipment.js';
import { VALID_DISCIPLINES } from '../race/fisPoints.js';
import { getFundingPolicy } from './federations.js';
import { getPublishedFisPoints, getPublishedWcslOverall } from './fisRegistry.js';

/**
 * 3 clean sponsor slots:
 * - headgear: Helmet, Goggles & Headwear Partner
 * - skis: Skis, Boots & Bindings Race Department (automatically sets race-ready gearTier)
 * - apparel: Race Suit & Outerwear Partner
 */
export const SPONSOR_SLOTS = Object.freeze(['headgear', 'skis', 'apparel']);
export const BANKRUPTCY_FLOOR_EUR = -5000;
export const EMERGENCY_RESCUE_TARGET_EUR = -1500;

/** Canonical mapping from competitive tier -> equipment.js GEAR_TIERS key. */
export const GEAR_TIER_BY_COMPETITIVE_TIER = Object.freeze({
  entry: 'used_club',
  fis: 'retail_race',
  ec: 'fis_race_stock',
  wc: 'wc_service_course',
});

export const GEAR_TIER_RANK = Object.freeze({
  used_club: 1,
  retail_race: 2,
  fis_race_stock: 3,
  wc_service_course: 4,
});

/** Minimum gear tier supplied automatically by National Squad funding tiers. */
export const SQUAD_SUPPLIED_GEAR_TIER = Object.freeze({
  national_a_team: 'wc_service_course',
  national_b_team: 'fis_race_stock',
  national_c_team: 'retail_race',
});

/**
 * Flat monthly equipment lease fee (EUR/mo) ONLY if an athlete has no `skis` sponsor
 * and upgrades above their squad-supplied gear tier out-of-pocket.
 */
export const SELF_FUNDED_GEAR_MONTHLY_EUR = Object.freeze({
  used_club: 0,
  retail_race: 160,
  fis_race_stock: 380,
  wc_service_course: 750,
});

/** Canonical monthly Ski Tech retainer fees (EUR/month) when paying out-of-pocket. */
export const SKI_TECH_MONTHLY_COST_EUR = Object.freeze({
  self_tuned: 0,
  club_tech: 450,
  national_pool_tech: 1450,
  dedicated_wc_serviceman: 4200,
});

/** Base living & training overhead by athlete competitive tier (EUR/month before coverage). */
export const BASE_MONTHLY_LIVING_COST_EUR = Object.freeze({
  entry: 950,
  fis: 1450,
  ec: 2600,
  wc: 4500,
});

/**
 * Placeholder brand pools cleanly structured so real brands (Atomic, Head, Fischer,
 * Stöckli, Rossignol, POC, Red Bull, Helvetia, etc.) can be swapped in during UI polish.
 */
export const SPONSOR_BRAND_POOLS = Object.freeze({
  headgear: Object.freeze([
    { id: 'alpine_crest_energy', name: 'Alpine Crest Energy', minTier: 'wc', baseAnnual: 95000, podium: 6000, win: 14000 },
    { id: 'helvetia_alpine_bank', name: 'Helvetia Alpine Bank', minTier: 'wc', baseAnnual: 78000, podium: 4500, win: 10000 },
    { id: 'nordic_peak_optics', name: 'Nordic Peak Optics', minTier: 'ec', baseAnnual: 28000, podium: 1800, win: 4000 },
    { id: 'tirol_helmets', name: 'Tirol Helmets & Goggles', minTier: 'fis', baseAnnual: 9500, podium: 600, win: 1500 },
    { id: 'valley_credit_union', name: 'Local Valley Credit Union', minTier: 'entry', baseAnnual: 3600, podium: 250, win: 600 },
  ]),
  skis: Object.freeze([
    { id: 'alpenwerks_race_dept', name: 'AlpenWerks Race Dept', minTier: 'wc', suppliedGearTier: 'wc_service_course', baseAnnual: 85000, podium: 5500, win: 12000 },
    { id: 'dolomite_carbon_skis', name: 'Dolomite Race Skis', minTier: 'ec', suppliedGearTier: 'fis_race_stock', baseAnnual: 26000, podium: 1600, win: 3500 },
    { id: 'glacier_edge_factory', name: 'Glacier Edge Skis', minTier: 'fis', suppliedGearTier: 'retail_race', baseAnnual: 8800, podium: 500, win: 1200 },
    { id: 'mountain_pro_club_skis', name: 'Mountain Pro Ski Program', minTier: 'entry', suppliedGearTier: 'used_club', baseAnnual: 3200, podium: 200, win: 500 },
  ]),
  apparel: Object.freeze([
    { id: 'summit_alpine_shell', name: 'Summit Alpine Techwear', minTier: 'wc', baseAnnual: 68000, podium: 4000, win: 9000 },
    { id: 'fjordline_race_suits', name: 'FjordLine Race Suits', minTier: 'ec', baseAnnual: 22000, podium: 1400, win: 3000 },
    { id: 'alpenknit_performance', name: 'AlpenKnit Performance', minTier: 'fis', baseAnnual: 7600, podium: 450, win: 1000 },
    { id: 'regional_winter_gear', name: 'Regional Winter Outfitters', minTier: 'entry', baseAnnual: 2800, podium: 150, win: 400 },
  ]),
});

const TIER_RANK = Object.freeze({ entry: 1, fis: 2, ec: 3, wc: 4 });

function createRng(seedStr) {
  let h = 2166136261 >>> 0;
  const s = String(seedStr);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let state = h >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function highestGearTier(...tiers) {
  let best = 'used_club';
  let bestRank = 0;
  for (const t of tiers) {
    const r = GEAR_TIER_RANK[t] || 0;
    if (r > bestRank) {
      best = t;
      bestRank = r;
    }
  }
  return best;
}

// ─────────────────────────────────────────────────────────────────────────────
// Economy State Initialization & Effective Gear Tier Resolution
// ─────────────────────────────────────────────────────────────────────────────

export function createPlayerEconomyState(athlete, { seasonYear = 2026 } = {}) {
  const defaultGearTier = GEAR_TIER_BY_COMPETITIVE_TIER[athlete?.tier] || 'used_club';

  if (!athlete.equipmentSlots) {
    athlete.equipmentSlots = {
      quiverIds: [],
      activeByDiscipline: { DH: null, SG: null, GS: null, SL: null },
      skiTechTier: 'self_tuned',
      gearTier: defaultGearTier,
    };
  } else {
    athlete.equipmentSlots.gearTier = athlete.equipmentSlots.gearTier || defaultGearTier;
  }

  return {
    seasonYear,
    sponsorSlots: {
      headgear: null,
      skis: null,
      apparel: null,
    },
    equipmentProgramTier: defaultGearTier,
    ledger: [],
    lastSponsorMediaDate: null,
    bankruptcyRescuesCount: 0,
  };
}

export function getActiveSponsorsList(economyState) {
  return SPONSOR_SLOTS.map((slot) => economyState?.sponsorSlots?.[slot]).filter(Boolean);
}

/**
 * Resolves the athlete's active race-day Gear Tier from:
 * 1) Active `skis` sponsor contract (free hardware package),
 * 2) National Squad supplied tier (if on A/B/C team),
 * 3) Self-funded equipment program tier.
 */
export function resolveEffectiveGearTier(economyState, athlete) {
  const sponsorGear = economyState?.sponsorSlots?.skis?.suppliedGearTier || null;
  const squadGear = SQUAD_SUPPLIED_GEAR_TIER[athlete?.finances?.fundingTier] || null;
  const programGear = economyState?.equipmentProgramTier
    || GEAR_TIER_BY_COMPETITIVE_TIER[athlete?.tier]
    || 'used_club';

  const resolved = highestGearTier(sponsorGear, squadGear, programGear);
  if (athlete?.equipmentSlots) {
    athlete.equipmentSlots.gearTier = resolved;
  }
  return resolved;
}

/**
 * Builds fresh, regulation-compliant race-day equipment for the player (or any athlete)
 * using the exact same `createStarterQuiver()` pipeline as all 5,000 AI athletes.
 * Preserves 100% macroSolver.js / raceWeekend.js physics parity with zero wear micromanagement.
 */
export function buildRaceEquipmentForAthlete(athlete, economyState = null) {
  const gearTier = economyState
    ? resolveEffectiveGearTier(economyState, athlete)
    : (athlete?.equipmentSlots?.gearTier || GEAR_TIER_BY_COMPETITIVE_TIER[athlete?.tier] || 'retail_race');

  const quiver = createStarterQuiver(athlete, gearTier);
  const skiTechTier = athlete?.equipmentSlots?.skiTechTier || quiver.skiTechTier || 'self_tuned';
  quiver.skiTechTier = skiTechTier;

  // If the athlete banked Ski Testing & Tuning prep, ensure factory-fresh max edge sharpness
  if ((athlete?.condition?.equipmentPrep || 0) > 0 && quiver.skis) {
    const maxEdge = GEAR_TIER_SPECS[gearTier]?.maxEdgeSharpness ?? 0.92;
    for (const ski of Object.values(quiver.skis)) {
      if (ski) ski.edgeSharpness = Math.max(ski.edgeSharpness || 0, maxEdge);
    }
  }

  return quiver;
}

// ─────────────────────────────────────────────────────────────────────────────
// 3-Slot Sponsor Generation, Signing & Bonus Settlement
// ─────────────────────────────────────────────────────────────────────────────

export function inferCommercialTier(athlete, registry = null) {
  const wcsl = registry
    ? getPublishedWcslOverall(registry, athlete.id)
    : (athlete?.fis?.wcslOverall || 0);
  const bestFis = registry
    ? Math.min(...VALID_DISCIPLINES.map((d) => getPublishedFisPoints(registry, athlete.id, d)))
    : Math.min(...VALID_DISCIPLINES.map((d) => athlete?.fis?.points?.[d] ?? 999.99));

  if (wcsl >= 40 || bestFis <= 14.0) return 'wc';
  if (bestFis <= 28.0) return 'ec';
  if (bestFis <= 60.0) return 'fis';
  return 'entry';
}

export function generateSponsorOffers(athlete, registry, {
  seasonYear = 2026,
  seed = 'sponsor-offers',
} = {}) {
  const rand = createRng(`${seed}:${athlete.id}:${seasonYear}`);
  const marketTier = inferCommercialTier(athlete, registry);
  const rank = TIER_RANK[marketTier] || 1;
  const wcsl = registry ? getPublishedWcslOverall(registry, athlete.id) : 0;
  const starMult = 1 + Math.min(1.6, wcsl / 600);

  const offersBySlot = {};
  for (const slot of SPONSOR_SLOTS) {
    const pool = SPONSOR_BRAND_POOLS[slot].filter((b) => (TIER_RANK[b.minTier] || 1) <= rank);
    const chosen = pool.slice(0, 2).map((brand, idx) => {
      const variance = 0.90 + rand() * 0.25;
      const annualEur = Math.round(brand.baseAnnual * starMult * variance);
      const durationSeasons = brand.minTier === 'wc' ? 2 : 1;
      return {
        id: `sp_${seasonYear}_${slot}_${brand.id}_${idx}`,
        slot,
        brandId: brand.id,
        brandName: brand.name,
        tier: brand.minTier,
        suppliedGearTier: brand.suppliedGearTier || null,
        annualEur,
        monthlyRetainerEur: Math.round(annualEur / 12),
        podiumBonusEur: Math.round(brand.podium * starMult),
        winBonusEur: Math.round(brand.win * starMult),
        minMediaDaysPerSeason: brand.minTier === 'wc' ? 4 : (brand.minTier === 'ec' ? 3 : 2),
        completedMediaDays: 0,
        satisfaction: 72,
        startSeason: seasonYear,
        endSeason: seasonYear + durationSeasons - 1,
      };
    });
    offersBySlot[slot] = chosen;
  }

  return { marketTier, offersBySlot };
}

export function signSponsorContract(economyState, athlete, offer) {
  if (!offer || !SPONSOR_SLOTS.includes(offer.slot)) {
    throw new Error(`Invalid sponsor slot: ${offer?.slot}`);
  }
  economyState.sponsorSlots[offer.slot] = { ...offer };
  resolveEffectiveGearTier(economyState, athlete);
  syncSponsorsToAthlete(economyState, athlete);
  return economyState.sponsorSlots[offer.slot];
}

export function syncSponsorsToAthlete(economyState, athlete) {
  if (!athlete.finances) {
    athlete.finances = { balanceEur: 10000, monthlyExpenseEur: 1500, fundingTier: 'self_funded', sponsors: [] };
  }
  athlete.finances.sponsors = getActiveSponsorsList(economyState).map((sp) => ({
    slot: sp.slot,
    name: sp.brandName,
    annualEur: sp.annualEur,
    suppliedGearTier: sp.suppliedGearTier || null,
    satisfaction: sp.satisfaction,
  }));
}

/**
 * Settles race-result sponsor bonuses (podium/win) and updates sponsor satisfaction.
 * Applies exact Federation sponsor cut (25% on A/B team, 20% C team, 0% on privateer_pro/self_funded).
 */
export function settleSponsorRaceBonuses(economyState, athlete, {
  rank = null,
  category = 'FIS',
  date = null,
} = {}) {
  const policy = getFundingPolicy(athlete.finances?.fundingTier, athlete.nationality);
  const active = getActiveSponsorsList(economyState);
  const tierScale = category === 'WC' || category === 'WC_FINALS' || category === 'WSC' || category === 'OWG'
    ? 1.0
    : (category === 'COC' ? 0.35 : 0.15);

  let grossBonusEur = 0;
  for (const sp of active) {
    if (rank === 1) {
      grossBonusEur += Math.round((sp.winBonusEur || 0) * tierScale);
      sp.satisfaction = clamp((sp.satisfaction ?? 70) + 8, 0, 100);
    } else if (rank != null && rank <= 3) {
      grossBonusEur += Math.round((sp.podiumBonusEur || 0) * tierScale);
      sp.satisfaction = clamp((sp.satisfaction ?? 70) + 5, 0, 100);
    } else if (rank != null && rank <= 15) {
      sp.satisfaction = clamp((sp.satisfaction ?? 70) + 1.5, 0, 100);
    }
  }

  const fedCutEur = Math.round(grossBonusEur * policy.fedSponsorCutPct);
  const netBonusEur = grossBonusEur - fedCutEur;

  if (netBonusEur > 0 && athlete.finances) {
    athlete.finances.balanceEur = Math.round((athlete.finances.balanceEur || 0) + netBonusEur);
    economyState.ledger.push({
      date,
      type: 'SPONSOR_RACE_BONUS',
      grossEur: grossBonusEur,
      fedCutEur,
      netEur: netBonusEur,
      rank,
      category,
    });
  }

  syncSponsorsToAthlete(economyState, athlete);
  return { grossBonusEur, fedCutEur, netBonusEur, fedSponsorCutPct: policy.fedSponsorCutPct };
}

// ─────────────────────────────────────────────────────────────────────────────
// Equipment Program & Ski Tech Selection (Streamlined Option B)
// ─────────────────────────────────────────────────────────────────────────────

export function getEquipmentProgramCatalog() {
  const gearPrograms = GEAR_TIERS.map((tierId) => {
    const spec = GEAR_TIER_SPECS[tierId] || {};
    return {
      gearTier: tierId,
      label: spec.label || tierId,
      monthlySelfFundedEur: SELF_FUNDED_GEAR_MONTHLY_EUR[tierId] ?? 0,
      baseGlideFactor: spec.baseGlideFactor,
      maxEdgeSharpness: spec.maxEdgeSharpness,
    };
  });

  const skiTechs = SKI_TECH_TIERS.map((tierId) => {
    const spec = SKI_TECH_SPECS[tierId] || {};
    return {
      skiTechTier: tierId,
      label: spec.label || tierId,
      monthlyCostEur: SKI_TECH_MONTHLY_COST_EUR[tierId] ?? 0,
      spec,
    };
  });

  return { gearPrograms, skiTechs };
}

/**
 * Lets a self-funded or privateer athlete select their out-of-pocket equipment program tier.
 * If an active `skis` sponsor or National Squad already supplies an equal or higher tier,
 * no extra monthly fee is charged.
 */
export function setEquipmentProgramTier(economyState, athlete, gearTier) {
  if (!GEAR_TIERS.includes(gearTier)) {
    throw new Error(`Unknown gearTier: ${gearTier}`);
  }
  economyState.equipmentProgramTier = gearTier;
  const effectiveGearTier = resolveEffectiveGearTier(economyState, athlete);
  return {
    changed: true,
    requestedTier: gearTier,
    effectiveGearTier,
    monthlySelfFundedEur: computeOutOfPocketGearMonthlyEur(economyState, athlete),
  };
}

export function computeOutOfPocketGearMonthlyEur(economyState, athlete) {
  const sponsorGear = economyState?.sponsorSlots?.skis?.suppliedGearTier || null;
  const squadGear = SQUAD_SUPPLIED_GEAR_TIER[athlete?.finances?.fundingTier] || null;
  const freeTier = highestGearTier(sponsorGear, squadGear);
  const programTier = economyState?.equipmentProgramTier || 'used_club';

  if ((GEAR_TIER_RANK[programTier] || 1) <= (GEAR_TIER_RANK[freeTier] || 1)) {
    return 0;
  }
  return SELF_FUNDED_GEAR_MONTHLY_EUR[programTier] ?? 0;
}

export function setAthleteSkiTech(economyState, athlete, skiTechTier) {
  if (!SKI_TECH_TIERS.includes(skiTechTier)) {
    throw new Error(`Unknown skiTechTier: ${skiTechTier}`);
  }
  const policy = getFundingPolicy(athlete.finances?.fundingTier, athlete.nationality);
  if (!policy.techFreedom && skiTechTier !== policy.defaultSkiTechTier) {
    return {
      changed: false,
      reason: `National squad athletes (${policy.tier}) use federation-assigned tech (${policy.defaultSkiTechTier}). Go privateer_pro for full tech freedom.`,
      skiTechTier: athlete.equipmentSlots?.skiTechTier,
    };
  }
  athlete.equipmentSlots.skiTechTier = skiTechTier;
  return {
    changed: true,
    skiTechTier,
    monthlyCostEur: SKI_TECH_MONTHLY_COST_EUR[skiTechTier] ?? 0,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Monthly Settlement & -€5,000 Bankruptcy Guardrail
// ─────────────────────────────────────────────────────────────────────────────

export function applyBankruptcyGuardrail(economyState, athlete, date = null) {
  if (!athlete?.finances || typeof athlete.finances.balanceEur !== 'number') {
    return { triggered: false };
  }
  if (athlete.finances.balanceEur >= BANKRUPTCY_FLOOR_EUR) {
    return { triggered: false, balanceEur: athlete.finances.balanceEur };
  }

  const beforeEur = athlete.finances.balanceEur;
  const rescueGrantEur = Math.max(0, EMERGENCY_RESCUE_TARGET_EUR - beforeEur);
  athlete.finances.balanceEur = EMERGENCY_RESCUE_TARGET_EUR;

  // Trim out-of-pocket retainers so player isn't trapped in an immediate deficit loop
  const policy = getFundingPolicy(athlete.finances.fundingTier, athlete.nationality);
  if (policy.costCoveragePct < 0.7) {
    if (athlete.equipmentSlots && athlete.equipmentSlots.skiTechTier !== 'self_tuned') {
      athlete.equipmentSlots.skiTechTier = 'self_tuned';
    }
    economyState.equipmentProgramTier = 'used_club';
    resolveEffectiveGearTier(economyState, athlete);
  }

  economyState.bankruptcyRescuesCount = (economyState.bankruptcyRescuesCount || 0) + 1;
  economyState.ledger.push({
    date,
    type: 'BANKRUPTCY_BRIDGE_GRANT',
    beforeEur,
    rescueGrantEur,
    afterEur: athlete.finances.balanceEur,
  });

  return {
    triggered: true,
    beforeEur,
    rescueGrantEur,
    balanceEur: athlete.finances.balanceEur,
    message: `Emergency Alpine Club bridge grant (+€${rescueGrantEur}) activated to prevent insolvency.`,
  };
}

/**
 * Settles monthly retainers, Federation stipends, Sponsor retainers (with Fed cut vs. 0% Privateer),
 * ski-tech retainer, equipment lease (if self-funded above sponsor/squad tier), and living/training overhead.
 */
export function settleMonthlyFinances(economyState, athlete, {
  date = '2026-11-01',
  registry = null,
} = {}) {
  const fundingTier = athlete.finances?.fundingTier || 'self_funded';
  const policy = getFundingPolicy(fundingTier, athlete.nationality);
  const marketTier = inferCommercialTier(athlete, registry);

  // 1. Income
  const stipendEur = policy.monthlyStipendEur || 0;
  const activeSponsors = getActiveSponsorsList(economyState);
  let grossSponsorRetainerEur = 0;
  for (const sp of activeSponsors) {
    const satMult = (sp.satisfaction ?? 70) < 35 ? 0.75 : 1.0;
    grossSponsorRetainerEur += Math.round((sp.monthlyRetainerEur || Math.round((sp.annualEur || 0) / 12)) * satMult);
  }
  const fedSponsorCutEur = Math.round(grossSponsorRetainerEur * policy.fedSponsorCutPct);
  const netSponsorRetainerEur = grossSponsorRetainerEur - fedSponsorCutEur;

  // 2. Expenses
  const skiTechTier = athlete.equipmentSlots?.skiTechTier || policy.defaultSkiTechTier || 'self_tuned';
  const grossLivingEur = BASE_MONTHLY_LIVING_COST_EUR[marketTier] ?? 1450;
  const grossTechEur = SKI_TECH_MONTHLY_COST_EUR[skiTechTier] ?? 0;
  const grossGearProgramEur = computeOutOfPocketGearMonthlyEur(economyState, athlete);
  const grossExpensesEur = grossLivingEur + grossTechEur + grossGearProgramEur;
  const coveredExpensesEur = Math.round(grossExpensesEur * policy.costCoveragePct);
  const playerExpensesEur = grossExpensesEur - coveredExpensesEur;

  const netMonthlyEur = stipendEur + netSponsorRetainerEur - playerExpensesEur;
  if (!athlete.finances) {
    athlete.finances = { balanceEur: 10000, monthlyExpenseEur: playerExpensesEur, fundingTier, sponsors: [] };
  }
  athlete.finances.monthlyExpenseEur = playerExpensesEur;
  athlete.finances.balanceEur = Math.round((athlete.finances.balanceEur || 0) + netMonthlyEur);

  const entry = {
    date,
    type: 'MONTHLY_SETTLEMENT',
    fundingTier,
    effectiveGearTier: resolveEffectiveGearTier(economyState, athlete),
    stipendEur,
    grossSponsorRetainerEur,
    fedSponsorCutEur,
    netSponsorRetainerEur,
    grossExpensesEur,
    grossGearProgramEur,
    coveredExpensesEur,
    playerExpensesEur,
    netMonthlyEur,
    balanceAfterEur: athlete.finances.balanceEur,
  };
  economyState.ledger.push(entry);

  const guardrail = applyBankruptcyGuardrail(economyState, athlete, date);
  return { ...entry, guardrail };
}

export function reviewSeasonEndSponsors(economyState, athlete, { completedSeasonYear }) {
  const expired = [];
  const retained = [];

  for (const slot of SPONSOR_SLOTS) {
    const sp = economyState.sponsorSlots[slot];
    if (!sp) continue;

    if ((sp.completedMediaDays || 0) < (sp.minMediaDaysPerSeason || 2)) {
      sp.satisfaction = clamp((sp.satisfaction ?? 70) - 18, 0, 100);
    }

    if (completedSeasonYear >= sp.endSeason || sp.satisfaction < 30) {
      expired.push({ ...sp, reason: sp.satisfaction < 30 ? 'LOW_SATISFACTION' : 'CONTRACT_ENDED' });
      economyState.sponsorSlots[slot] = null;
    } else {
      sp.completedMediaDays = 0;
      retained.push(sp);
    }
  }

  resolveEffectiveGearTier(economyState, athlete);
  syncSponsorsToAthlete(economyState, athlete);
  return { expired, retained };
}
