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
function countJwscAndMajorMedals(medals) {
  let majorMedals = 0;
  let jwscMedals = 0;
  if (!Array.isArray(medals)) return { majorMedals, jwscMedals };
  for (const m of medals) {
    const tag = String(m?.category || m?.event || m?.type || m?.label || '');
    if (/jwsc|junior/i.test(tag)) jwscMedals++;
    else majorMedals++;
  }
  return { majorMedals, jwscMedals };
}

/**
 * Nonlinear 3-pillar Prestige breakdown (0..100):
 *  - pedigree (0..65): WCSL, FIS craft, wins/podiums/globes/WSC-OWG medals
 *  - hype     (0..25): age-curve trajectory multiplier, JWSC medals, momentum, giant-killer spikes
 *  - market   (0..15): federation reach, emerging-nation Trailblazer bonus, media & privateer aura
 * Pure & symmetrical across Player and all 5,000 AI athletes.
 */
export function computePrestigeBreakdown(athlete, registry = null, { economyState = null } = {}) {
  if (!athlete) {
    return {
      total: 0,
      pedigree: 0,
      hype: 0,
      market: 0,
      isPrivateer: false,
      tags: [],
    };
  }

  const wcsl = readLiveWcslOverall(athlete, registry);
  const bestFis = readBestFisPoints(athlete, registry);
  const cs = athlete.careerStats || {};
  const age = athlete.age ?? 22;
  const isPrivateer = athlete?.finances?.fundingTier === 'privateer_pro';
  const tags = [];

  // ── 1. Career Pedigree (0..65) ─────────────────────────────────────────────
  const wcslBase = wcsl > 0 ? Math.pow(clamp(wcsl / 1500, 0, 1.3), 0.58) * 34 : 0;
  const wcslDominance = wcsl >= 1000 ? clamp((wcsl - 1000) / 600, 0, 1) * 7.5 : 0;
  const wcslPts = clamp(wcslBase + wcslDominance, 0, 41.5);

  let fisPts = 0.5;
  if (bestFis <= 6) fisPts = 16 + ((6 - bestFis) / 6) * 2.5;
  else if (bestFis <= 15) fisPts = 11.5 + ((15 - bestFis) / 9) * 4.5;
  else if (bestFis <= 28) fisPts = 7.5 + ((28 - bestFis) / 13) * 4.0;
  else if (bestFis <= 50) fisPts = 3.5 + ((50 - bestFis) / 22) * 4.0;
  else if (bestFis <= 100) fisPts = 1.0 + ((100 - bestFis) / 50) * 2.5;

  const wcWins = Math.max(Number(athlete.fis?.careerWins || 0), Number(cs.wcWins || 0));
  const wcPodiums = Math.max(Number(athlete.fis?.careerPodiums || 0), Number(cs.wcPodiums || 0));
  const lowerWins = Math.max(0, Number(cs.wins || 0) - wcWins);
  const globesCount = Array.isArray(cs.globesWon) ? cs.globesWon.length : 0;
  const { majorMedals, jwscMedals } = countJwscAndMajorMedals(cs.medals);

  const resumePts = clamp(
    Math.min(14, Math.sqrt(wcWins) * 3.2) +
    Math.min(8, Math.sqrt(wcPodiums) * 1.4) +
    Math.min(3, Math.sqrt(lowerWins) * 0.7) +
    Math.min(14, globesCount * 5.5) +
    Math.min(12, majorMedals * 4.5) +
    Math.min(3, jwscMedals * 1.5),
    0,
    28
  );
  const pedigree = clamp(wcslPts + fisPts + resumePts, 0, 65);

  // ── 2. Breakout Hype (0..25, nonlinear age-curve & volatile) ───────────────
  const ageMult = age <= 17 ? 2.0
    : age === 18 ? 1.85
    : age === 19 ? 1.65
    : age === 20 ? 1.45
    : age === 21 ? 1.20
    : age === 22 ? 0.85
    : 0.45;

  let rawPerf = 0;
  if (wcsl >= 150) rawPerf = 12.0;
  else if (wcsl >= 50) rawPerf = 10.0;
  else if (wcsl >= 15) rawPerf = 8.2;
  else if (wcsl >= 1) rawPerf = 6.8;
  else if (bestFis <= 15) rawPerf = 9.2;
  else if (bestFis <= 22) rawPerf = 7.4;
  else if (bestFis <= 32) rawPerf = 5.0;
  else if (bestFis <= 45) rawPerf = 3.0;
  else if (bestFis <= 65) rawPerf = 1.4;

  const ageHype = Math.min(18, rawPerf * ageMult);
  const dominanceBuzz = wcsl >= 700 ? clamp((wcsl - 700) / 900, 0, 1) * 3.2 : 0;
  const jwscHype = Math.min(8, jwscMedals * 5.0 + (age <= 20 && (cs.wins || 0) >= 2 ? 2.5 : 0));
  const streak = clamp(athlete.condition?.momentumStreak ?? 0, -5, 5);
  const streakHype = streak > 0 ? streak * 1.2 : 0;
  const eventHype = clamp(Number(economyState?.breakoutHypeBonus || 0), 0, 8);
  const hype = clamp(ageHype + dominanceBuzz + jwscHype + streakHype + eventHype, 0, 25);

  if (age <= 20 && hype >= 14) tags.push('PRODIGY_BUZZ');
  if (streak >= 2.5) tags.push('HOT_STREAK');

  // ── 3. Market & Story Appeal (0..15) ───────────────────────────────────────
  const fedTier = getFederationTier(athlete.nationality);
  const fedBase = fedTier === 'powerhouse' ? 8.0 : fedTier === 'established' ? 5.5 : 3.0;

  let trailblazerPts = 0;
  if (fedTier !== 'powerhouse') {
    if (fedTier === 'established') {
      if (wcsl >= 100 || bestFis <= 12) trailblazerPts = 3.5;
      else if (wcsl >= 1 || bestFis <= 22) trailblazerPts = 2.0;
    } else {
      if (wcsl >= 80 || bestFis <= 12) trailblazerPts = 7.0;
      else if (wcsl >= 1 || bestFis <= 22) trailblazerPts = 5.0;
      else if (bestFis <= 35) trailblazerPts = 2.5;
    }
  }
  if (trailblazerPts >= 4.5) tags.push('TRAILBLAZER');

  const activeSponsors = economyState ? getActiveSponsorsList(economyState) : [];
  const totalMediaDays = activeSponsors.reduce((sum, sp) => sum + (Number(sp?.completedMediaDays) || 0), 0);
  const mediaPts = Math.min(2.0, totalMediaDays * 0.4);

  const g = athlete.genetics || athlete.intrinsic || {};
  const dna = athlete.intrinsic?.careerDna || {};
  const bigStage = Number(dna.bigStageNerve ?? g.bigStageNerve ?? 55);
  const ambition = Number(dna.ambition ?? g.ambition ?? 55);
  const starAura = ((bigStage + ambition) / 2 - 60) / 20;
  const auraPts = clamp(starAura, 0, 2.0);
  const iconReachPts = pedigree >= 46 ? clamp((pedigree - 46) / 19, 0, 1) * 5.2 : 0;
  const privateerPts = isPrivateer && (wcsl >= 20 || bestFis <= 20) ? 1.5 : 0;
  if (privateerPts > 0) tags.push('PRIVATEER_SPOTLIGHT');

  const market = clamp(fedBase + trailblazerPts + iconReachPts + mediaPts + auraPts + privateerPts, 0, 15);
  const total = Math.round(clamp(pedigree + hype + market, 0, 100) * 10) / 10;

  if (pedigree >= 58) tags.push('HERITAGE_ICON');

  return {
    total,
    pedigree: Math.round(pedigree * 10) / 10,
    hype: Math.round(hype * 10) / 10,
    market: Math.round(market * 10) / 10,
    isPrivateer,
    tags,
  };
}

export function computeAthletePrestige(athlete, registry = null, opts = {}) {
  return computePrestigeBreakdown(athlete, registry, opts).total;
}

/**
 * Records a transient breakout moment (giant-killer high-bib run, maiden WC points,
 * JWSC medal, surprise podium) that spikes Breakout Hype immediately and decays at season end.
 */
export function recordBreakoutHighlight(economyState, athlete, {
  type = 'BREAKOUT',
  rank = null,
  bib = null,
  category = 'FIS',
  date = null,
} = {}) {
  if (!economyState) return 0;
  const age = athlete?.age ?? 22;
  const youthMult = age <= 20 ? 1.25 : 0.85;
  let delta = 0;

  if (type === 'JWSC_MEDAL' || (category === 'JWSC' && rank != null && rank <= 3)) {
    delta = rank === 1 ? 5.5 : 3.5;
  } else if (type === 'FIRST_WC_POINTS') {
    delta = 4.5 * youthMult;
  } else if (type === 'GIANT_KILLER' || (bib != null && bib >= 45 && rank != null && rank <= 15)) {
    delta = (rank <= 5 ? 5.0 : rank <= 10 ? 3.5 : 2.2) * youthMult;
  } else if ((category === 'WC' || category === 'WSC' || category === 'OWG') && rank != null && rank <= 3) {
    delta = (rank === 1 ? 4.0 : 2.8) * youthMult;
  } else if (category === 'COC' && rank != null && rank <= 3 && age <= 20) {
    delta = 2.2;
  }

  delta = Math.round(delta * 10) / 10;
  if (delta > 0) {
    economyState.breakoutHypeBonus = Math.round(
      clamp((economyState.breakoutHypeBonus || 0) + delta, 0, 8) * 10
    ) / 10;
    if (!Array.isArray(economyState.breakoutHighlights)) {
      economyState.breakoutHighlights = [];
    }
    economyState.breakoutHighlights.push({ date, type, category, rank, bib, delta });
  }
  return delta;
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
    breakoutHypeBonus: 0,
    breakoutHighlights: [],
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

  const starter = createStarterQuiver(athlete, gearTier);
  const skiTechTier = athlete?.equipmentSlots?.skiTechTier || starter.skiTechTier || 'self_tuned';
  const skiBrand = economyState?.sponsorSlots?.skis?.brandName || null;
  const spec = GEAR_TIER_SPECS[gearTier] || GEAR_TIER_SPECS.retail_race;

  if (athlete) {
    if (!athlete.equipmentSlots) {
      athlete.equipmentSlots = {
        quiverIds: [],
        activeByDiscipline: { DH: null, SG: null, GS: null, SL: null },
        skiTechTier,
        gearTier,
      };
    }
    athlete.equipmentSlots.gearTier = gearTier;
    athlete.equipmentSlots.skiTechTier = skiTechTier;

    if (!athlete.equipmentSlots.quiverByDiscipline) {
      athlete.equipmentSlots.quiverByDiscipline = {};
    }
    const q = athlete.equipmentSlots.quiverByDiscipline;
    for (const d of ['DH', 'SG', 'GS', 'SL']) {
      const fresh = starter.skis?.[d];
      if (!q[d] && fresh) {
        q[d] = { ...fresh, brand: skiBrand || fresh.brand || 'Atomic' };
      } else if (q[d]) {
        if (q[d].tier !== gearTier) {
          q[d].tier = gearTier;
          q[d].tierLabel = spec.label;
          q[d].stiffness = spec.baseStiffness;
          q[d].baseGlideFactor = spec.baseGlideFactor;
          q[d].edgeSharpness = Math.max(q[d].edgeSharpness || 0.8, spec.maxEdgeSharpness - 0.03);
          q[d].baseWear = 0;
          q[d].runsLogged = 0;
          if (fresh) {
            q[d].skiLengthM = fresh.skiLengthM;
            q[d].skiRadiusM = fresh.skiRadiusM;
            q[d].dinSetting = fresh.dinSetting;
          }
        }
        if (skiBrand) q[d].brand = skiBrand;
      }
    }

    if ((athlete?.condition?.equipmentPrep || 0) > 0) {
      const maxEdge = spec.maxEdgeSharpness ?? 0.92;
      for (const ski of Object.values(q)) {
        if (ski) ski.edgeSharpness = Math.max(ski.edgeSharpness || 0, maxEdge);
      }
    }

    const quiver = {
      ...starter,
      gearTier,
      skiTechTier,
      skis: q,
    };
    athlete.quiver = quiver;
    return quiver;
  }

  starter.skiTechTier = skiTechTier;
  return starter;
}

// ─────────────────────────────────────────────────────────────────────────────
// Sponsor Generation, Nonlinear Prestige Gating, Prospect Deals & Exclusivity
// ─────────────────────────────────────────────────────────────────────────────

export function inferCommercialTier(athlete, registry = null) {
  const wcsl = readLiveWcslOverall(athlete, registry);
  const bestFis = readBestFisPoints(athlete, registry);

  if (wcsl >= 40 || bestFis <= 14.0) return 'wc';
  if (bestFis <= 28.0) return 'ec';
  if (bestFis <= 60.0) return 'fis';
  return 'entry';
}

function evaluateBrandEligibility(brand, { athlete, rank, breakdown }) {
  const isHome = Array.isArray(brand.homeNations) && brand.homeNations.includes(athlete.nationality);
  const profile = brand.scoutingProfile || 'commercial_mainstream';
  const tierRank = TIER_RANK[brand.minTier] || 1;

  // 1. Standard Contract Check
  const homeDiscount = profile === 'home_champion' && isHome ? (brand.homeDiscount || 10) : 0;
  const effectiveMinPrestige = Math.max(0, (brand.minPrestige ?? 0) - homeDiscount);
  const pedigreeReq = profile === 'heritage_luxury'
    ? (brand.minPedigree ?? Math.round((brand.minPrestige ?? 0) * 0.72))
    : 0;

  if (
    tierRank <= rank &&
    breakdown.total >= effectiveMinPrestige &&
    breakdown.pedigree >= pedigreeReq
  ) {
    return { eligible: true, contractType: 'standard', isHome, retainerScale: 1.0, bonusScale: 1.0 };
  }

  // 2. Prodigy Prospect Deal Check (bypasses minTier & full minPrestige for young phenoms)
  const gate = brand.prospectGate;
  if (
    profile === 'prodigy_hunter' &&
    gate &&
    rank >= 2 &&
    (athlete.age ?? 22) <= gate.maxAge &&
    breakdown.hype >= gate.minHype &&
    breakdown.total >= gate.minTotalPrestige
  ) {
    return {
      eligible: true,
      contractType: 'prospect',
      isHome,
      retainerScale: Math.round(((gate.retainerScale ?? 0.35) * 0.72) * 100) / 100,
      bonusScale: gate.bonusScale ?? 0.90,
    };
  }

  return { eligible: false, contractType: null, isHome, retainerScale: 1.0, bonusScale: 1.0 };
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
  const prestigeBreakdown = computePrestigeBreakdown(athlete, registry, { economyState });
  const prestige = prestigeBreakdown.total;
  const maxOtherSlots = getMaxOtherSponsorSlots(marketTier, prestige, {
    isPrivateer: prestigeBreakdown.isPrivateer,
  });

  // Nonlinear payout multiplier (0.85x rookie -> ~1.35x mid -> ~2.20x icon) + 12% privateer clean-gear bonus
  const prestigeMult = 0.85 + Math.pow(clamp(prestige / 100, 0, 1), 1.45) * 1.35;
  const wcslKick = Math.min(0.45, wcsl / 1800);
  const privateerMult = prestigeBreakdown.isPrivateer ? 1.12 : 1.0;
  const starMult = (prestigeMult + wcslKick) * privateerMult;

  const activeOthers = Array.isArray(economyState?.sponsorSlots?.other)
    ? economyState.sponsorSlots.other
    : [];

  const offersBySlot = {};
  for (const slot of ALL_SPONSOR_SLOTS) {
    const allPool = SPONSOR_BRAND_POOLS[slot] || [];
    let candidates = [];
    for (const brand of allPool) {
      const ev = evaluateBrandEligibility(brand, { athlete, rank, breakdown: prestigeBreakdown });
      if (ev.eligible) candidates.push({ brand, ...ev });
    }

    if (candidates.length === 0) {
      candidates = allPool
        .filter((b) => (TIER_RANK[b.minTier] || 1) <= rank && b.scoutingProfile !== 'heritage_luxury')
        .map((brand) => ({
          brand,
          eligible: true,
          contractType: 'standard',
          isHome: Array.isArray(brand.homeNations) && brand.homeNations.includes(athlete.nationality),
          retainerScale: 1.0,
          bonusScale: 1.0,
        }));
    }
    if (candidates.length === 0 && allPool.length > 0) {
      const fb = allPool[allPool.length - 1];
      candidates = [{ brand: fb, eligible: true, contractType: 'standard', isHome: false, retainerScale: 1.0, bonusScale: 1.0 }];
    }

    const scored = candidates.map((c) => {
      const { brand, contractType, isHome } = c;
      const tierFit = (TIER_RANK[brand.minTier] || 1) * 18;
      const prestigeFit = (brand.minPrestige ?? 0) * 0.35;
      const homeBonus = isHome ? (brand.scoutingProfile === 'home_champion' ? 26 : 18) : 0;
      const foreignLocalPenalty = !isHome && brand.global === false ? -22 : 0;
      const prospectBoost = contractType === 'prospect' ? 8 : 0;
      return { ...c, score: tierFit + prestigeFit + homeBonus + foreignLocalPenalty + prospectBoost + rand() * 12 };
    }).sort((a, b) => b.score - a.score);

    const pickCount = slot === 'other' ? 4 : 3;
    const maxProspects = slot === 'other' ? 2 : 1;
    const picked = [];
    let prospectCount = 0;

    for (const item of scored) {
      if (picked.length >= pickCount) break;
      if (item.contractType === 'prospect') {
        if (prospectCount >= maxProspects) continue;
        prospectCount++;
      }
      picked.push(item);
    }
    if (picked.length < pickCount) {
      for (const item of scored) {
        if (picked.length >= pickCount) break;
        if (!picked.includes(item)) picked.push(item);
      }
    }

    // Guarantee at least 1 Prospect Deal surfaces if the skier earned one
    if (prospectCount === 0) {
      const bestProspect = scored.find((p) => p.contractType === 'prospect');
      if (bestProspect && picked.length > 0) {
        picked[picked.length - 1] = bestProspect;
      }
    }

    const chosen = picked.map((entry, idx) => {
      const { brand, contractType, retainerScale, bonusScale } = entry;
      const variance = 0.90 + rand() * 0.24;
      const annualEur = Math.round(brand.baseAnnual * starMult * retainerScale * variance);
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
        scoutingProfile: brand.scoutingProfile || 'commercial_mainstream',
        contractType,
        conflictGroup: brand.conflictGroup || null,
        replacesBrandId: conflictingActive ? conflictingActive.brandId : null,
        suppliedGearTier: brand.suppliedGearTier || null,
        brandColor: brand.brandColor || null,
        logoFile: brand.logoFile || null,
        wordmarkStyle: brand.wordmarkStyle || null,
        annualEur,
        monthlyRetainerEur: Math.round(annualEur / 12),
        podiumBonusEur: Math.round(brand.podium * starMult * bonusScale),
        winBonusEur: Math.round(brand.win * starMult * bonusScale),
        medalBonusEur: Math.round((brand.medalBonus || brand.win * 1.6) * starMult * bonusScale),
        minMediaDaysPerSeason: brand.minTier === 'wc' ? (contractType === 'prospect' ? 3 : 4) : (brand.minTier === 'ec' ? 3 : 2),
        completedMediaDays: 0,
        satisfaction: 74,
        startSeason: seasonYear,
        endSeason: seasonYear + durationSeasons - 1,
      };
    });
    offersBySlot[slot] = chosen;
  }

  return { marketTier, prestige, prestigeBreakdown, maxOtherSlots, offersBySlot };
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
    const breakdown = computePrestigeBreakdown(athlete, registry, { economyState });
    const maxCap = getMaxOtherSponsorSlots(marketTier, breakdown.total, {
      isPrivateer: breakdown.isPrivateer,
    });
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

export function computeMonthlyCashflowProjection(economyState, athlete, { registry = null } = {}) {
  const fundingTier = athlete?.finances?.fundingTier || 'self_funded';
  const policy = getFundingPolicy(fundingTier, athlete?.nationality);
  const marketTier = inferCommercialTier(athlete, registry);

  const stipendEur = policy.monthlyStipendEur || 0;
  const activeSponsors = getActiveSponsorsList(economyState);
  let grossSponsorRetainerEur = 0;
  let lowSatSponsorsCount = 0;
  for (const sp of activeSponsors) {
    const lowSat = (sp.satisfaction ?? 70) < 35;
    if (lowSat) lowSatSponsorsCount++;
    const satMult = lowSat ? 0.75 : 1.0;
    grossSponsorRetainerEur += Math.round((sp.monthlyRetainerEur || Math.round((sp.annualEur || 0) / 12)) * satMult);
  }
  const fedSponsorCutPct = policy.fedSponsorCutPct || 0;
  const fedSponsorCutEur = Math.round(grossSponsorRetainerEur * fedSponsorCutPct);
  const netSponsorRetainerEur = grossSponsorRetainerEur - fedSponsorCutEur;

  const skiTechTier = athlete?.equipmentSlots?.skiTechTier || policy.defaultSkiTechTier || 'self_tuned';
  const grossLivingEur = BASE_MONTHLY_LIVING_COST_EUR[marketTier] ?? 1450;
  const grossTechEur = SKI_TECH_MONTHLY_COST_EUR[skiTechTier] ?? 0;
  const grossGearProgramEur = computeOutOfPocketGearMonthlyEur(economyState, athlete);
  const grossExpensesEur = grossLivingEur + grossTechEur + grossGearProgramEur;
  const costCoveragePct = policy.costCoveragePct || 0;
  const coveredExpensesEur = Math.round(grossExpensesEur * costCoveragePct);
  const playerExpensesEur = grossExpensesEur - coveredExpensesEur;

  const netMonthlyEur = stipendEur + netSponsorRetainerEur - playerExpensesEur;
  return {
    fundingTier,
    marketTier,
    effectiveGearTier: resolveEffectiveGearTier(economyState, athlete),
    skiTechTier,
    stipendEur,
    grossSponsorRetainerEur,
    fedSponsorCutPct,
    fedSponsorCutEur,
    netSponsorRetainerEur,
    lowSatSponsorsCount,
    grossLivingEur,
    grossTechEur,
    grossGearProgramEur,
    grossExpensesEur,
    costCoveragePct,
    coveredExpensesEur,
    playerExpensesEur,
    netMonthlyEur,
  };
}

export function settleMonthlyFinances(economyState, athlete, {
  date = '2026-11-01',
  registry = null,
} = {}) {
  const proj = computeMonthlyCashflowProjection(economyState, athlete, { registry });
  const {
    fundingTier,
    effectiveGearTier,
    stipendEur,
    grossSponsorRetainerEur,
    fedSponsorCutEur,
    netSponsorRetainerEur,
    grossExpensesEur,
    grossGearProgramEur,
    coveredExpensesEur,
    playerExpensesEur,
    netMonthlyEur,
  } = proj;

  if (!athlete.finances) {
    athlete.finances = { balanceEur: 10000, monthlyExpenseEur: playerExpensesEur, fundingTier, sponsors: [] };
  }
  athlete.finances.monthlyExpenseEur = playerExpensesEur;
  athlete.finances.balanceEur = Math.round((athlete.finances.balanceEur || 0) + netMonthlyEur);

  const entry = {
    date,
    type: 'MONTHLY_SETTLEMENT',
    fundingTier,
    effectiveGearTier,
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

export function reviewSeasonEndSponsors(economyState, athlete, { completedSeasonYear, registry = null }) {
  const expired = [];
  const retained = [];
  const upgraded = [];

  const breakdown = computePrestigeBreakdown(athlete, registry, { economyState });
  const isStar = breakdown.total >= 65;
  const isInjured = Boolean(athlete?.health?.injury?.active);
  const mediaPenalty = isStar && isInjured ? 8 : (isStar ? 12 : 18);
  const dropFloor = isStar ? 20 : 30;

  const processSponsor = (sp) => {
    if ((sp.completedMediaDays || 0) < (sp.minMediaDaysPerSeason || 2)) {
      sp.satisfaction = clamp((sp.satisfaction ?? 70) - mediaPenalty, 0, 100);
    }
    if (completedSeasonYear >= sp.endSeason || sp.satisfaction < dropFloor) {
      expired.push({ ...sp, reason: sp.satisfaction < dropFloor ? 'LOW_SATISFACTION' : 'CONTRACT_ENDED' });
      return false;
    }
    sp.completedMediaDays = 0;

    // Auto-upgrade retained Prospect Deal if the prodigy cleared the brand's full standard bar
    if (sp.contractType === 'prospect') {
      const brand = getBrandById(sp.brandId);
      if (brand && breakdown.total >= (brand.minPrestige ?? 0)) {
        const bumpedAnnual = Math.max(sp.annualEur, Math.round(brand.baseAnnual * 0.85));
        sp.contractType = 'standard';
        sp.annualEur = bumpedAnnual;
        sp.monthlyRetainerEur = Math.round(bumpedAnnual / 12);
        upgraded.push({ brandId: sp.brandId, brandName: sp.brandName, newAnnualEur: bumpedAnnual });
      }
    }

    retained.push(sp);
    return true;
  };

  for (const slot of SPONSOR_SLOTS) {
    const sp = economyState.sponsorSlots[slot];
    if (!sp) continue;
    if (!processSponsor(sp)) {
      economyState.sponsorSlots[slot] = null;
    }
  }

  if (Array.isArray(economyState.sponsorSlots.other)) {
    const keptOthers = [];
    for (const sp of economyState.sponsorSlots.other) {
      if (!sp) continue;
      if (processSponsor(sp)) keptOthers.push(sp);
    }
    economyState.sponsorSlots.other = keptOthers;
  }

  // Decay transient Breakout Hype (~35%/season) so hype must be sustained on snow
  if (typeof economyState.breakoutHypeBonus === 'number' && economyState.breakoutHypeBonus > 0) {
    economyState.breakoutHypeBonus = Math.round(economyState.breakoutHypeBonus * 0.65 * 10) / 10;
    if (economyState.breakoutHypeBonus < 0.4) economyState.breakoutHypeBonus = 0;
  }

  resolveEffectiveGearTier(economyState, athlete);
  syncSponsorsToAthlete(economyState, athlete);
  return { expired, retained, upgraded };
}
