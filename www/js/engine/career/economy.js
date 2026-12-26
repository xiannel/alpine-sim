/**
 * Career Mode Economy, 3 Gear Sponsor Slots (headgear / skis / apparel) +
 * Capped Multi-Slot `other` Commercial Sponsors (with conflictGroup exclusivity),
 * Dynamic Athlete Prestige (0-100, computed live for all 5,001 skiers),
 * Sponsor-Driven Equipment Program (Option B), Federation vs. Privateer Splits &
 * -€5,000 Bankruptcy Guardrail.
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
import { getFundingPolicy, getFederationTier } from './federations.js';
import { getPublishedFisPoints, getPublishedWcslOverall } from './fisRegistry.js';
import {
  SPONSOR_BRAND_POOLS,
  OTHER_SPONSORS,
  OTHER_SLOT_CAP_BY_TIER,
  getMaxOtherSponsorSlots,
  getBrandById,
} from './brands.js';

export {
  SPONSOR_BRAND_POOLS,
  OTHER_SPONSORS,
  OTHER_SLOT_CAP_BY_TIER,
  getMaxOtherSponsorSlots,
  getBrandById,
};

/** 3 Race-Gear Sponsor Slots (1 each) + separate multi-slot `other` commercial backers. */
export const SPONSOR_SLOTS = Object.freeze(['headgear', 'skis', 'apparel']);
export const ALL_SPONSOR_SLOTS = Object.freeze(['headgear', 'skis', 'apparel', 'other']);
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
// Dynamic Athlete Prestige (0–100) — Computed Live Across All 5,001 Athletes
// ─────────────────────────────────────────────────────────────────────────────

function readLiveWcslOverall(athlete, registry = null) {
  if (registry) {
    return getPublishedWcslOverall(registry, athlete.id);
  }
  if (typeof athlete?.fis?.wcslOverall === 'number') {
    return athlete.fis.wcslOverall;
  }
  const wp = athlete?.fis?.wcslPoints;
  if (wp && typeof wp === 'object') {
    return VALID_DISCIPLINES.reduce((sum, d) => sum + (Number(wp[d]) || 0), 0);
  }
  return 0;
}

function readBestFisPoints(athlete, registry = null) {
  if (registry) {
    return Math.min(...VALID_DISCIPLINES.map((d) => getPublishedFisPoints(registry, athlete.id, d)));
  }
  return Math.min(...VALID_DISCIPLINES.map((d) => athlete?.fis?.points?.[d] ?? 999.99));
}

/**
 * Computes live commercial Prestige (0..100) directly from existing athlete fields
 * (WCSL, FIS points, career wins/podiums, globes, medals, prodigy buzz, momentum, nation market).
 * Identical formula for Player & all 5,000 AI skiers — zero roster re-coding required.
 */
export function computeAthletePrestige(athlete, registry = null) {
  if (!athlete) return 0;

  const wcsl = readLiveWcslOverall(athlete, registry);
  const bestFis = readBestFisPoints(athlete, registry);

  // 1. Current World Standing (0..45)
  const wcslScore = wcsl > 0 ? clamp(Math.sqrt(wcsl / 1200) * 32, 0, 32) : 0;
  const fisScore = bestFis <= 6 ? 13
    : bestFis <= 15 ? 10.5
    : bestFis <= 25 ? 8.0
    : bestFis <= 40 ? 5.5
    : bestFis <= 75 ? 3.0
    : 1.0;
  const standingPts = clamp(wcslScore + fisScore, 0, 45);

  // 2. Career Résumé & Trophies (0..35)
  const cs = athlete.careerStats || {};
  const careerWins = Math.max(Number(athlete.fis?.careerWins || 0), Number(cs.wcWins || 0), Number(cs.wins || 0));
  const careerPodiums = Math.max(Number(athlete.fis?.careerPodiums || 0), Number(cs.wcPodiums || 0), Number(cs.podiums || 0));
  const globesCount = Array.isArray(cs.globesWon) ? cs.globesWon.length : 0;
  const medalsCount = Array.isArray(cs.medals) ? cs.medals.length : 0;
  const resumePts = clamp(
    Math.min(16, careerWins * 1.6) +
    Math.min(10, careerPodiums * 0.45) +
    Math.min(16, globesCount * 7.5) +
    Math.min(12, medalsCount * 5.0),
    0,
    35
  );

  // 3. Prodigy Buzz + Hot Momentum Streak (0..10)
  const age = athlete.age ?? 22;
  let buzzPts = 0;
  if (age <= 21 && (wcsl >= 30 || bestFis <= 22)) buzzPts += 5.5;
  else if (age <= 19 && bestFis <= 45) buzzPts += 3.5;
  const streak = clamp(athlete.condition?.momentumStreak ?? 0, -5, 5);
  if (streak > 0) buzzPts += streak * 0.9;
  buzzPts = clamp(buzzPts, 0, 10);

  // 4. National Market Reach (0..10)
  const fedTier = getFederationTier(athlete.nationality);
  const marketPts = fedTier === 'powerhouse' ? 10 : fedTier === 'established' ? 6.5 : 3.5;

  return Math.round(clamp(standingPts + resumePts + buzzPts + marketPts, 0, 100) * 10) / 10;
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
      other: [],
    },
    equipmentProgramTier: defaultGearTier,
    ledger: [],
    lastSponsorMediaDate: null,
    bankruptcyRescuesCount: 0,
  };
}

export function getActiveSponsorsList(economyState) {
  const gearList = SPONSOR_SLOTS.map((slot) => economyState?.sponsorSlots?.[slot]).filter(Boolean);
  const otherList = Array.isArray(economyState?.sponsorSlots?.other)
    ? economyState.sponsorSlots.other.filter(Boolean)
    : [];
  return [...gearList, ...otherList];
}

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

export function buildRaceEquipmentForAthlete(athlete, economyState = null) {
  const gearTier = economyState
    ? resolveEffectiveGearTier(economyState, athlete)
    : (athlete?.equipmentSlots?.gearTier || GEAR_TIER_BY_COMPETITIVE_TIER[athlete?.tier] || 'retail_race');

  const quiver = createStarterQuiver(athlete, gearTier);
  const skiTechTier = athlete?.equipmentSlots?.skiTechTier || quiver.skiTechTier || 'self_tuned';
  quiver.skiTechTier = skiTechTier;

  if ((athlete?.condition?.equipmentPrep || 0) > 0 && quiver.skis) {
    const maxEdge = GEAR_TIER_SPECS[gearTier]?.maxEdgeSharpness ?? 0.92;
    for (const ski of Object.values(quiver.skis)) {
      if (ski) ski.edgeSharpness = Math.max(ski.edgeSharpness || 0, maxEdge);
    }
  }

  return quiver;
}

// ─────────────────────────────────────────────────────────────────────────────
// Sponsor Generation, Prestige Gating, Conflict Exclusivity & Bonus Settlement
// ─────────────────────────────────────────────────────────────────────────────

export function inferCommercialTier(athlete, registry = null) {
  const wcsl = readLiveWcslOverall(athlete, registry);
  const bestFis = readBestFisPoints(athlete, registry);

  if (wcsl >= 40 || bestFis <= 14.0) return 'wc';
  if (bestFis <= 28.0) return 'ec';
  if (bestFis <= 60.0) return 'fis';
  return 'entry';
}

export function generateSponsorOffers(athlete, registry, {
  seasonYear = 2026,
  seed = 'sponsor-offers',
  economyState = null,
} = {}) {
  const rand = createRng(`${seed}:${athlete.id}:${seasonYear}`);
  const marketTier = inferCommercialTier(athlete, registry);
  const rank = TIER_RANK[marketTier] || 1;
  const wcsl = readLiveWcslOverall(athlete, registry);
  const prestige = computeAthletePrestige(athlete, registry);
  const maxOtherSlots = getMaxOtherSponsorSlots(marketTier, prestige);
  const starMult = 1 + Math.min(1.8, wcsl / 600 + Math.max(0, prestige - 50) / 140);

  const activeOthers = Array.isArray(economyState?.sponsorSlots?.other)
    ? economyState.sponsorSlots.other
    : [];

  const offersBySlot = {};
  for (const slot of ALL_SPONSOR_SLOTS) {
    const allPool = SPONSOR_BRAND_POOLS[slot] || [];
    let eligible = allPool.filter(
      (b) => (TIER_RANK[b.minTier] || 1) <= rank && prestige >= (b.minPrestige ?? 0)
    );
    if (eligible.length === 0) {
      eligible = allPool.filter((b) => (TIER_RANK[b.minTier] || 1) <= rank);
    }
    if (eligible.length === 0 && allPool.length > 0) {
      eligible = [allPool[allPool.length - 1]];
    }

    const scored = eligible.map((brand) => {
      const tierFit = (TIER_RANK[brand.minTier] || 1) * 18;
      const prestigeFit = (brand.minPrestige ?? 0) * 0.35;
      const homeBonus = Array.isArray(brand.homeNations) && brand.homeNations.includes(athlete.nationality) ? 12 : 0;
      return { brand, score: tierFit + prestigeFit + homeBonus + rand() * 14 };
    }).sort((a, b) => b.score - a.score);

    const pickCount = slot === 'other' ? 4 : 3;
    const chosen = scored.slice(0, pickCount).map(({ brand }, idx) => {
      const variance = 0.90 + rand() * 0.24;
      const annualEur = Math.round(brand.baseAnnual * starMult * variance);
      const durationSeasons = brand.minTier === 'wc' ? 2 : 1;
      const conflictingActive = slot === 'other' && brand.conflictGroup
        ? activeOthers.find((sp) => sp.conflictGroup && sp.conflictGroup === brand.conflictGroup && sp.brandId !== brand.id)
        : null;

      return {
        id: `sp_${seasonYear}_${slot}_${brand.id}_${idx}`,
        slot,
        brandId: brand.id,
        brandName: brand.name,
        tier: brand.minTier,
        minPrestige: brand.minPrestige ?? 0,
        conflictGroup: brand.conflictGroup || null,
        replacesBrandId: conflictingActive ? conflictingActive.brandId : null,
        suppliedGearTier: brand.suppliedGearTier || null,
        annualEur,
        monthlyRetainerEur: Math.round(annualEur / 12),
        podiumBonusEur: Math.round(brand.podium * starMult),
        winBonusEur: Math.round(brand.win * starMult),
        medalBonusEur: Math.round((brand.medalBonus || brand.win * 1.6) * starMult),
        minMediaDaysPerSeason: brand.minTier === 'wc' ? 4 : (brand.minTier === 'ec' ? 3 : 2),
        completedMediaDays: 0,
        satisfaction: 74,
        startSeason: seasonYear,
        endSeason: seasonYear + durationSeasons - 1,
      };
    });
    offersBySlot[slot] = chosen;
  }

  return { marketTier, prestige, maxOtherSlots, offersBySlot };
}

export function signSponsorContract(economyState, athlete, offer, {
  replaceBrandId = null,
  registry = null,
} = {}) {
  if (!offer || !ALL_SPONSOR_SLOTS.includes(offer.slot)) {
    throw new Error(`Invalid sponsor slot: ${offer?.slot}`);
  }

  if (offer.slot === 'other') {
    if (!Array.isArray(economyState.sponsorSlots.other)) {
      economyState.sponsorSlots.other = [];
    }
    const list = economyState.sponsorSlots.other;
    const marketTier = inferCommercialTier(athlete, registry);
    const prestige = computeAthletePrestige(athlete, registry);
    const maxCap = getMaxOtherSponsorSlots(marketTier, prestige);
    const signed = { ...offer };

    const conflictIdx = list.findIndex((sp) =>
      sp.brandId === signed.brandId ||
      (signed.conflictGroup && sp.conflictGroup && sp.conflictGroup === signed.conflictGroup)
    );
    if (conflictIdx >= 0) {
      list[conflictIdx] = signed;
    } else if (list.length < maxCap) {
      list.push(signed);
    } else {
      let idx = replaceBrandId ? list.findIndex((sp) => sp.brandId === replaceBrandId) : -1;
      if (idx < 0) {
        let lowestAnnual = Infinity;
        idx = 0;
        for (let i = 0; i < list.length; i++) {
          if ((list[i].annualEur || 0) < lowestAnnual) {
            lowestAnnual = list[i].annualEur || 0;
            idx = i;
          }
        }
      }
      list[idx] = signed;
    }
    syncSponsorsToAthlete(economyState, athlete);
    return signed;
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
    brandId: sp.brandId,
    name: sp.brandName,
    conflictGroup: sp.conflictGroup || null,
    annualEur: sp.annualEur,
    suppliedGearTier: sp.suppliedGearTier || null,
    satisfaction: sp.satisfaction,
  }));
}

export function settleSponsorRaceBonuses(economyState, athlete, {
  rank = null,
  category = 'FIS',
  date = null,
} = {}) {
  const policy = getFundingPolicy(athlete.finances?.fundingTier, athlete.nationality);
  const active = getActiveSponsorsList(economyState);
  const isMajor = category === 'WSC' || category === 'OWG';
  const tierScale = category === 'WC' || category === 'WC_FINALS' || isMajor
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

    if (isMajor && rank != null && rank <= 3 && (sp.medalBonusEur || 0) > 0) {
      const medalMult = rank === 1 ? 1.0 : rank === 2 ? 0.65 : 0.45;
      grossBonusEur += Math.round(sp.medalBonusEur * medalMult);
      sp.satisfaction = clamp((sp.satisfaction ?? 70) + 6, 0, 100);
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

export function settleMonthlyFinances(economyState, athlete, {
  date = '2026-11-01',
  registry = null,
} = {}) {
  const fundingTier = athlete.finances?.fundingTier || 'self_funded';
  const policy = getFundingPolicy(fundingTier, athlete.nationality);
  const marketTier = inferCommercialTier(athlete, registry);

  const stipendEur = policy.monthlyStipendEur || 0;
  const activeSponsors = getActiveSponsorsList(economyState);
  let grossSponsorRetainerEur = 0;
  for (const sp of activeSponsors) {
    const satMult = (sp.satisfaction ?? 70) < 35 ? 0.75 : 1.0;
    grossSponsorRetainerEur += Math.round((sp.monthlyRetainerEur || Math.round((sp.annualEur || 0) / 12)) * satMult);
  }
  const fedSponsorCutEur = Math.round(grossSponsorRetainerEur * policy.fedSponsorCutPct);
  const netSponsorRetainerEur = grossSponsorRetainerEur - fedSponsorCutEur;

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

  if (Array.isArray(economyState.sponsorSlots.other)) {
    const keptOthers = [];
    for (const sp of economyState.sponsorSlots.other) {
      if (!sp) continue;
      if ((sp.completedMediaDays || 0) < (sp.minMediaDaysPerSeason || 2)) {
        sp.satisfaction = clamp((sp.satisfaction ?? 70) - 18, 0, 100);
      }
      if (completedSeasonYear >= sp.endSeason || sp.satisfaction < 30) {
        expired.push({ ...sp, reason: sp.satisfaction < 30 ? 'LOW_SATISFACTION' : 'CONTRACT_ENDED' });
      } else {
        sp.completedMediaDays = 0;
        keptOthers.push(sp);
        retained.push(sp);
      }
    }
    economyState.sponsorSlots.other = keptOthers;
  }

  resolveEffectiveGearTier(economyState, athlete);
  syncSponsorsToAthlete(economyState, athlete);
  return { expired, retained };
}
