/**
 * National Ski Federations, Squad Selection, Official FIS/IOC Quotas
 * & Player-Only Privateering Policy.
 *
 * Pure headless ES Module (zero DOM dependencies).
 */

import { VALID_DISCIPLINES, assertDiscipline } from '../race/fisPoints.js';
import {
  getPublishedFisPoints,
  getPublishedWcslPoints,
  getPublishedWcslOverall,
  getWcFinalsEligibleIds,
  COC_TOURS,
} from './fisRegistry.js';

export const POWERHOUSE_NATIONS = Object.freeze(['AUT', 'SUI', 'ITA', 'FRA', 'NOR', 'USA']);
export const ESTABLISHED_NATIONS = Object.freeze([
  'GER', 'CAN', 'SWE', 'SLO', 'CRO', 'JPN', 'FIN', 'CZE', 'GBR', 'NZL', 'POL', 'SVK',
]);

export const FEDERATION_TIER_SPECS = Object.freeze({
  powerhouse: Object.freeze({
    id: 'powerhouse',
    label: 'Powerhouse Federation',
    squadCaps: Object.freeze({ A: 14, B: 22, C: 30 }),
    monthlyStipendsEur: Object.freeze({
      national_a_team: 3200,
      national_b_team: 1400,
      national_c_team: 550,
    }),
    wcProvenRequiredForGrant: false,
  }),
  established: Object.freeze({
    id: 'established',
    label: 'Established Federation',
    squadCaps: Object.freeze({ A: 8, B: 14, C: 18 }),
    monthlyStipendsEur: Object.freeze({
      national_a_team: 2000,
      national_b_team: 850,
      national_c_team: 300,
    }),
    wcProvenRequiredForGrant: false,
  }),
  small_emerging: Object.freeze({
    id: 'small_emerging',
    label: 'Small / Emerging Federation',
    squadCaps: Object.freeze({ A: 4, B: 6, C: 10 }),
    monthlyStipendsEur: Object.freeze({
      national_a_team: 1200,
      national_b_team: 450,
      national_c_team: 0,
    }),
    wcProvenRequiredForGrant: true,
  }),
});

/**
 * Funding & Privateering Policy table.
 * - Unfunded AI simply hold `self_funded`.
 * - Only the player can select `privateer_pro`: 0% Fed sponsor cut, 100% calendar/tech freedom,
 *   pays 100% of own costs; quotas remain strictly merit-based by nationality.
 */
export const FUNDING_POLICIES = Object.freeze({
  national_a_team: Object.freeze({
    tier: 'national_a_team',
    fedSponsorCutPct: 0.25,
    costCoveragePct: 1.0,
    techFreedom: false,
    calendarFreedom: false,
    defaultSkiTechTier: 'dedicated_wc_serviceman',
  }),
  national_b_team: Object.freeze({
    tier: 'national_b_team',
    fedSponsorCutPct: 0.25,
    costCoveragePct: 0.70,
    techFreedom: false,
    calendarFreedom: false,
    defaultSkiTechTier: 'national_pool_tech',
  }),
  national_c_team: Object.freeze({
    tier: 'national_c_team',
    fedSponsorCutPct: 0.20,
    costCoveragePct: 0.40,
    techFreedom: false,
    calendarFreedom: true,
    defaultSkiTechTier: 'club_tech',
  }),
  privateer_pro: Object.freeze({
    tier: 'privateer_pro',
    fedSponsorCutPct: 0.0,
    costCoveragePct: 0.0,
    techFreedom: true,
    calendarFreedom: true,
    defaultSkiTechTier: 'club_tech',
  }),
  self_funded: Object.freeze({
    tier: 'self_funded',
    fedSponsorCutPct: 0.0,
    costCoveragePct: 0.0,
    techFreedom: true,
    calendarFreedom: true,
    defaultSkiTechTier: 'self_tuned',
  }),
});

export const WC_POINT_GATES = Object.freeze({
  SL: 140.0,
  GS: 140.0,
  SG: 80.0,
  DH: 80.0,
});

export const CHAMPIONSHIP_POINT_GATES = Object.freeze({
  SPEED_MAX_FIS: 80.0,
  TECH_B_QUOTA_MAX_FIS: 160.0,
  IOC_MAX_ATHLETES_PER_GENDER_NATION: 11,
  MAX_STARTERS_PER_EVENT_NATION: 4,
});

export const COC_HOME_NATIONS = Object.freeze({
  EC: new Set([
    'AUT', 'SUI', 'ITA', 'FRA', 'NOR', 'GER', 'SWE', 'SLO', 'CRO', 'FIN', 'CZE', 'GBR',
    'POL', 'SVK', 'AND', 'ESP', 'LIE', 'BUL', 'ROU', 'BIH', 'SRB', 'GRE', 'ISL', 'BEL',
    'NED', 'ALB', 'MKD', 'UKR', 'EST', 'LAT', 'LTU', 'DEN', 'HUN', 'IRL', 'POR', 'TUR', 'GEO',
  ]),
  NAC: new Set(['USA', 'CAN', 'MEX']),
  FEC: new Set(['JPN', 'KOR', 'CHN', 'KAZ', 'UZB', 'IND', 'MGL', 'TPE']),
  SAC: new Set(['CHI', 'ARG', 'BRA', 'BOL', 'PER', 'URU', 'COL', 'VEN']),
  ANC: new Set(['NZL', 'AUS']),
});

// ─────────────────────────────────────────────────────────────────────────────
// Federation Tier & Funding Policy Helpers
// ─────────────────────────────────────────────────────────────────────────────

export function getFederationTier(nationCode) {
  const code = String(nationCode || '').trim().toUpperCase();
  if (POWERHOUSE_NATIONS.includes(code)) return 'powerhouse';
  if (ESTABLISHED_NATIONS.includes(code)) return 'established';
  return 'small_emerging';
}

export function getFederationSpec(nationCode) {
  return FEDERATION_TIER_SPECS[getFederationTier(nationCode)];
}

export function getFundingPolicy(fundingTier = 'self_funded', nationCode = 'AUT') {
  const base = FUNDING_POLICIES[fundingTier] || FUNDING_POLICIES.self_funded;
  const fed = getFederationSpec(nationCode);
  const monthlyStipendEur = fed.monthlyStipendsEur[base.tier] ?? 0;
  return {
    ...base,
    federationTier: fed.id,
    monthlyStipendEur,
  };
}

export function isSmallNationWcProven(athlete, registry) {
  const entry = registry?.entries?.[athlete.id];
  const wcslOverall = entry ? entry.publishedWcsl.overall : getPublishedWcslOverall(registry, athlete.id);
  const seasonWc = entry?.seasonWcPoints?.overall || 0;
  const bestFis = Math.min(
    ...VALID_DISCIPLINES.map((d) => getPublishedFisPoints(registry, athlete.id, d))
  );
  return wcslOverall > 0 || seasonWc > 0 || bestFis <= 25.0;
}

export function getBirthYear(athlete) {
  if (athlete?.birthDate && typeof athlete.birthDate === 'string') {
    const y = Number(athlete.birthDate.slice(0, 4));
    if (Number.isFinite(y) && y > 1950) return y;
  }
  return 2026 - (athlete?.age ?? 22);
}

export function isU21Eligible(athlete, seasonStartYear) {
  const birthYear = getBirthYear(athlete);
  const ageOffset = seasonStartYear - birthYear;
  return ageOffset <= 20 && ageOffset >= 15;
}

// ─────────────────────────────────────────────────────────────────────────────
// National Squad Selection & Player-Only Privateering
// ─────────────────────────────────────────────────────────────────────────────

function computeSquadMeritScore(athlete, registry, seasonYear) {
  const wcslOverall = getPublishedWcslOverall(registry, athlete.id);
  const bestFis = Math.min(
    ...VALID_DISCIPLINES.map((d) => getPublishedFisPoints(registry, athlete.id, d))
  );
  const secondBestFis = VALID_DISCIPLINES
    .map((d) => getPublishedFisPoints(registry, athlete.id, d))
    .sort((a, b) => a - b)[1] ?? 999.99;

  // Higher score = stronger selection priority
  const fisComponent = Math.max(0, 220 - bestFis) * 2.5 + Math.max(0, 180 - secondBestFis) * 0.6;
  const wcslComponent = wcslOverall * 1.8;
  const youthBonus = isU21Eligible(athlete, seasonYear) ? 28 : 0;
  return wcslComponent + fisComponent + youthBonus;
}

/**
 * Evaluates National Federation A/B/C squad selections per nation & gender.
 * - Updates AI athletes' `finances.fundingTier` directly (`national_a_team` | `national_b_team` | `national_c_team` | `self_funded`).
 * - Returns a structured `playerOffer` if a player athlete is present (so the player can accept OR toggle `privateer_pro`).
 */
export function isActionableSquadOffer(offer) {
  if (!offer || typeof offer !== 'object') return false;
  return offer.offeredTier !== 'self_funded' || Boolean(offer.canTogglePrivateer);
}

export function assignNationalSquads(athletes, registry, {
  seasonYear = 2026,
  playerId = null,
  applyToAi = true,
} = {}) {
  const byNationGender = new Map();
  for (const a of athletes) {
    if (!a || a.health?.retired) continue;
    const key = `${a.nationality}:${a.gender}`;
    if (!byNationGender.has(key)) byNationGender.set(key, []);
    byNationGender.get(key).push(a);
  }

  const rosters = {};
  let playerOffer = null;
  let playerSquadStatus = null;

  for (const [key, group] of byNationGender.entries()) {
    const [nation] = key.split(':');
    const fedSpec = getFederationSpec(nation);
    const { A, B, C } = fedSpec.squadCaps;

    const ranked = group
      .map((athlete) => ({
        athlete,
        score: computeSquadMeritScore(athlete, registry, seasonYear),
        bestFis: Math.min(...VALID_DISCIPLINES.map((d) => getPublishedFisPoints(registry, athlete.id, d))),
        wcProven: isSmallNationWcProven(athlete, registry),
      }))
      .sort((a, b) => (b.score - a.score) || (a.bestFis - b.bestFis) || a.athlete.id.localeCompare(b.athlete.id));

    const squadA = [];
    const squadB = [];
    const squadC = [];

    for (const item of ranked) {
      const a = item.athlete;
      let offeredTier = 'self_funded';

      if (fedSpec.wcProvenRequiredForGrant) {
        // Small / emerging nations only award national grants once WC/WSC-proven
        if (item.wcProven && squadA.length < A) {
          offeredTier = 'national_a_team';
          squadA.push(a.id);
        } else if (item.bestFis <= 45 && squadB.length < B) {
          offeredTier = 'national_b_team';
          squadB.push(a.id);
        }
      } else {
        if (squadA.length < A && item.bestFis <= 32) {
          offeredTier = 'national_a_team';
          squadA.push(a.id);
        } else if (squadB.length < B && item.bestFis <= 55) {
          offeredTier = 'national_b_team';
          squadB.push(a.id);
        } else if (squadC.length < C && (item.bestFis <= 95 || isU21Eligible(a, seasonYear))) {
          offeredTier = 'national_c_team';
          squadC.push(a.id);
        }
      }

      if (playerId && a.id === playerId) {
        const policy = getFundingPolicy(offeredTier, nation);
        const canTogglePrivateer = offeredTier !== 'self_funded' || item.bestFis <= 60;
        const isActionable = offeredTier !== 'self_funded' || canTogglePrivateer;
        const statusObj = {
          athleteId: a.id,
          nation,
          federationTier: fedSpec.id,
          offeredTier,
          canTogglePrivateer,
          isActionable,
          nationRank: ranked.indexOf(item) + 1,
          nationTotal: ranked.length,
          squadCaps: { ...fedSpec.squadCaps },
          bestFis: item.bestFis,
          squadPolicy: policy,
          privateerPolicy: getFundingPolicy('privateer_pro', nation),
        };
        playerSquadStatus = statusObj;
        playerOffer = statusObj;
        if (!isActionable && applyToAi) {
          if (!a.finances) a.finances = { balanceEur: 10000, monthlyExpenseEur: 2000, fundingTier: 'self_funded', sponsors: [] };
          a.finances.fundingTier = 'self_funded';
        }
      } else if (applyToAi) {
        // Unfunded AI simply hold 'self_funded' (never 'privateer_pro')
        if (!a.finances) a.finances = { balanceEur: 15000, monthlyExpenseEur: 2500, fundingTier: 'self_funded', sponsors: [] };
        a.finances.fundingTier = offeredTier;
      }
    }

    rosters[key] = { nation, federationTier: fedSpec.id, A: squadA, B: squadB, C: squadC };
  }

  return { rosters, playerOffer, playerSquadStatus };
}

/**
 * Applies the player's squad offer decision: accept offered National Squad OR go `privateer_pro`.
 */
export function applyPlayerSquadDecision(playerAthlete, offer, { goPrivateer = false } = {}) {
  if (!playerAthlete) throw new Error('playerAthlete is required');
  if (!playerAthlete.finances) {
    playerAthlete.finances = { balanceEur: 10000, monthlyExpenseEur: 2000, fundingTier: 'self_funded', sponsors: [] };
  }
  const nextTier = goPrivateer ? 'privateer_pro' : (offer?.offeredTier || 'self_funded');
  playerAthlete.finances.fundingTier = nextTier;
  const policy = getFundingPolicy(nextTier, playerAthlete.nationality);
  if (!playerAthlete.equipmentSlots) {
    playerAthlete.equipmentSlots = {
      quiverIds: [],
      activeByDiscipline: { DH: null, SG: null, GS: null, SL: null },
      skiTechTier: policy.defaultSkiTechTier || 'self_tuned',
      gearTier: 'used_club',
    };
  }
  if (!policy.techFreedom) {
    playerAthlete.equipmentSlots.skiTechTier = policy.defaultSkiTechTier;
  } else if (!playerAthlete.equipmentSlots.skiTechTier) {
    playerAthlete.equipmentSlots.skiTechTier = policy.defaultSkiTechTier;
  }
  if (playerAthlete.quiver) {
    playerAthlete.quiver.skiTechTier = playerAthlete.equipmentSlots.skiTechTier;
  }
  return {
    athleteId: playerAthlete.id,
    fundingTier: nextTier,
    policy,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Official Race Quota Calculators (WC, WC Finals, COC, WSC, OWG, JWSC, NC, FIS, ENL)
// ─────────────────────────────────────────────────────────────────────────────

function getPersonalCocSpotIds(registry, gender, discipline) {
  const prev = registry?.honors?.prevSeasonCocTop?.[gender] || {};
  const set = new Set();
  for (const tour of COC_TOURS) {
    const ids = prev?.[tour]?.[discipline] || [];
    for (const id of ids) set.add(id);
  }
  return set;
}

/**
 * Computes World Cup nation quotas for a given gender & discipline:
 * - 1 Basic Quota (for nations with at least 1 gate-eligible racer)
 * - + Top-60 WCSL count (up to 8 nation spots)
 * - + Personal COC spots (EC Top-3, NAC Top-2, FEC/SAC/ANC #1) up to max 9 total per nation.
 */
export function computeWcNationQuotas(athletes, registry, gender, discipline) {
  const d = assertDiscipline(discipline);
  const gate = WC_POINT_GATES[d];

  // Top-60 WCSL in this discipline & gender
  const wcslTop60 = Object.values(registry.entries)
    .filter((e) => e.gender === gender && (e.publishedWcsl[d] || 0) > 0)
    .sort((a, b) => (b.publishedWcsl[d] - a.publishedWcsl[d]) || (a.publishedPoints[d] - b.publishedPoints[d]))
    .slice(0, 60);

  const top60CountByNation = new Map();
  for (const e of wcslTop60) {
    top60CountByNation.set(e.nationality, (top60CountByNation.get(e.nationality) || 0) + 1);
  }

  const personalIds = getPersonalCocSpotIds(registry, gender, d);
  const personalByNation = new Map();
  for (const id of personalIds) {
    const e = registry.entries[id];
    if (!e || e.gender !== gender) continue;
    if (!personalByNation.has(e.nationality)) personalByNation.set(e.nationality, new Set());
    personalByNation.get(e.nationality).add(id);
  }

  const nations = new Set(
    athletes
      .filter((a) => a && !a.health?.retired && a.gender === gender && getPublishedFisPoints(registry, a.id, d) <= gate)
      .map((a) => a.nationality)
  );

  const quotas = {};
  for (const nation of nations) {
    const top60Count = top60CountByNation.get(nation) || 0;
    const baseAndWcsl = Math.min(8, Math.max(1, top60Count + (top60Count > 0 ? 1 : 0)));
    const personalSet = personalByNation.get(nation) || new Set();
    const maxTotal = Math.min(9, baseAndWcsl + personalSet.size);
    quotas[nation] = {
      nation,
      basicQuota: 1,
      top60WcslCount: top60Count,
      nationQuota: baseAndWcsl,
      personalSpotIds: [...personalSet],
      maxTotal,
    };
  }

  return quotas;
}

/**
 * Selects Olympic Winter Games (OWG) national delegations enforcing:
 * - IOC max 11 athletes per gender per nation across ALL 4 alpine disciplines.
 * - Speed gate < 80.00 FIS points, Tech < 160.00 (with 1 universal basic slot for emerging nations).
 */
export function selectOlympicDelegations(athletes, registry, gender) {
  const byNation = new Map();
  for (const a of athletes) {
    if (!a || a.health?.retired || a.gender !== gender) continue;
    if (!byNation.has(a.nationality)) byNation.set(a.nationality, []);
    byNation.get(a.nationality).push(a);
  }

  const delegations = {};
  for (const [nation, pool] of byNation.entries()) {
    const scored = pool
      .map((a) => {
        const bestSpeed = Math.min(
          getPublishedFisPoints(registry, a.id, 'DH'),
          getPublishedFisPoints(registry, a.id, 'SG')
        );
        const bestTech = Math.min(
          getPublishedFisPoints(registry, a.id, 'GS'),
          getPublishedFisPoints(registry, a.id, 'SL')
        );
        const eligibleSpeed = bestSpeed < CHAMPIONSHIP_POINT_GATES.SPEED_MAX_FIS;
        const eligibleTech = bestTech < CHAMPIONSHIP_POINT_GATES.TECH_B_QUOTA_MAX_FIS;
        const bestOverall = Math.min(bestSpeed, bestTech);
        const wcsl = getPublishedWcslOverall(registry, a.id);
        return {
          athlete: a,
          eligibleSpeed,
          eligibleTech,
          bestOverall,
          score: wcsl * 2 + Math.max(0, 200 - bestOverall) * 3,
        };
      })
      .sort((a, b) => (b.score - a.score) || (a.bestOverall - b.bestOverall));

    const qualified = scored.filter((s) => s.eligibleSpeed || s.eligibleTech);
    const chosen = (qualified.length > 0 ? qualified : scored.slice(0, 1))
      .slice(0, CHAMPIONSHIP_POINT_GATES.IOC_MAX_ATHLETES_PER_GENDER_NATION)
      .map((s) => s.athlete.id);

    delegations[nation] = new Set(chosen);
  }

  return delegations;
}

/**
 * Builds the official start field for ANY career race category strictly from
 * the active published FIS list and real national/IOC/championship quotas.
 */
/**
 * Structural promotional ladder ratios for AI start-field composition.
 * Lower tiers earn meaningful 1-tier-up starts; upper tiers get conservative 1-tier-down drop-ins.
 */
export const PROMOTIONAL_LADDER_SHARES = Object.freeze({
  WC: Object.freeze({ core: 'wc', up: 'ec', upPct: 0.18 }),
  COC: Object.freeze({ core: 'ec', up: 'fis', upPct: 0.25, down: 'wc', downPct: 0.10, downPctSummer: 0.20 }),
  FIS: Object.freeze({ core: 'fis', up: 'entry', upPct: 0.25, down: 'ec', downPct: 0.10 }),
  ENL: Object.freeze({ core: 'entry', down: 'fis', downPct: 0.08 }),
});

export function selectRaceStartField({
  athletes = [],
  registry,
  category = 'FIS',
  discipline,
  gender = 'M',
  tour = null,
  hostCountry = null,
  seasonYear = 2026,
  isFinals = false,
  maxFieldSize = null,
  olympicDelegations = null,
  includePlayerId = null,
  excludeAthleteIds = null,

  eventId = null,
  macroRegion = null,
}) {
  // Deterministic 0..1 hash for per-event regional & full-roster field rotation
  const eventSeedKey = String(eventId || `${seasonYear}_${category}_${discipline}_${gender}_${tour || ''}_${hostCountry || ''}`);
  const seededUnit = (athleteId) => {
    const str = `${eventSeedKey}|${athleteId}`;
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    h ^= h >>> 13;
    h = Math.imul(h, 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
  const MACRO_NATIONS = {
    ALPS: new Set(['AUT', 'SUI', 'ITA', 'FRA', 'GER', 'SLO', 'LIE', 'AND']),
    SCANDINAVIA: new Set(['NOR', 'SWE', 'FIN', 'DEN', 'ISL']),
    NORTH_AMERICA: new Set(['USA', 'CAN', 'MEX']),
    EASTERN_EUROPE: new Set(['CZE', 'SVK', 'POL', 'CRO', 'BUL', 'ROU', 'HUN', 'SRB', 'BIH', 'UKR', 'LAT', 'LTU', 'EST', 'GRE']),
    ASIA: new Set(['JPN', 'KOR', 'CHN', 'KAZ', 'UZB', 'IND', 'IRN', 'LBN', 'IRI', 'SGP', 'MGL', 'KSA', 'UAE']),
    SOUTH_AMERICA: new Set(['CHI', 'ARG', 'BRA']),
    OCEANIA: new Set(['NZL', 'AUS']),
    PYRENEES: new Set(['ESP', 'AND', 'FRA', 'POR']),
    WESTERN_EUROPE: new Set(['GBR', 'NED', 'BEL', 'IRL', 'FRA', 'GER']),
  };
  const regionSet = (macroRegion && MACRO_NATIONS[macroRegion]) ? MACRO_NATIONS[macroRegion] : null;
  const paceCache = new Map();
  const paceDiscKey = String(discipline || 'GS').toLowerCase();
  const getDiscPace = (a) => {
    if (!a) return 50;
    const cached = paceCache.get(a.id);
    if (cached !== undefined) return cached;
    const ext = a.extrinsic;
    const craft = ext?.disciplineCraft?.[paceDiscKey];
    let sum = 0;
    let cnt = 0;
    if (ext) {
      for (const [k, v] of Object.entries(ext)) {
        if (k !== 'massKg' && typeof v === 'number' && Number.isFinite(v)) {
          sum += v;
          cnt += 1;
        }
      }
    }
    const avgExt = cnt > 0 ? (sum / cnt) : 55;
    const pace = (typeof craft === 'number' && Number.isFinite(craft))
      ? (avgExt * 0.65 + craft * 0.35)
      : avgExt;
    paceCache.set(a.id, pace);
    return pace;
  };
  const d = assertDiscipline(discipline);
  const cat = String(category || 'FIS').toUpperCase();
  const isSpeed = d === 'DH' || d === 'SG';
  const excluded = excludeAthleteIds instanceof Set ? excludeAthleteIds : new Set(excludeAthleteIds || []);

  const activePool = athletes.filter((a) => {
    if (!a || a.health?.retired || a.gender !== gender) return false;
    if (excluded.has(a.id)) return false;
    if (a.health?.injury?.active && (a.health.injury.recoveryDays || 0) > 0) return false;
    return true;
  });

  const sortByDisciplineStrength = (list) => [...list].sort((a, b) => {
    const wa = getPublishedWcslPoints(registry, a.id, d);
    const wb = getPublishedWcslPoints(registry, b.id, d);
    if (wb !== wa) return wb - wa;
    const fa = getPublishedFisPoints(registry, a.id, d);
    const fb = getPublishedFisPoints(registry, b.id, d);
    if (fa !== fb) return fa - fb;
    return a.id.localeCompare(b.id);
  });

  // 1. WC FINALS — strictly Top-25 + >=500 Overall + reigning JWSC champ
  if (cat === 'WC_FINALS' || (cat === 'WC' && isFinals)) {
    const eligibleIds = getWcFinalsEligibleIds(registry, gender, d);
    const field = sortByDisciplineStrength(activePool.filter((a) => eligibleIds.has(a.id)));
    return {
      category: 'WC_FINALS',
      discipline: d,
      gender,
      field,
      playerQualified: includePlayerId ? field.some((a) => a.id === includePlayerId) : false,
      quotaReport: { rule: 'WC_FINALS_TOP25_500_JWSC', count: field.length },
    };
  }

  // 2. WORLD CUP
  if (cat === 'WC') {
    const gate = WC_POINT_GATES[d];
    const quotas = computeWcNationQuotas(activePool, registry, gender, d);
    const byNation = new Map();
    for (const a of activePool) {
      if (getPublishedFisPoints(registry, a.id, d) > gate) continue;
      if (!byNation.has(a.nationality)) byNation.set(a.nationality, []);
      byNation.get(a.nationality).push(a);
    }

    const selected = [];
    for (const [nation, q] of Object.entries(quotas)) {
      const pool = sortByDisciplineStrength(byNation.get(nation) || []);
      const personalSet = new Set(q.personalSpotIds);
      const picked = [];
      const pickedIds = new Set();

      // First allocate standard nation quota spots strictly by merit
      for (const a of pool) {
        if (picked.length >= q.nationQuota) break;
        picked.push(a);
        pickedIds.add(a.id);
      }
      // Then add personal COC spot holders not already picked (up to max 9/nation)
      for (const a of pool) {
        if (picked.length >= q.maxTotal) break;
        if (personalSet.has(a.id) && !pickedIds.has(a.id)) {
          picked.push(a);
          pickedIds.add(a.id);
        }
      }
      selected.push(...picked);
    }

    const limit = maxFieldSize ?? 70;
    const sorted = sortByDisciplineStrength(selected);
    const allPersonalSpotIds = new Set();
    for (const q of Object.values(quotas)) {
      for (const id of (q.personalSpotIds || [])) allPersonalSpotIds.add(id);
    }

    let field;
    if (sorted.length <= limit) {
      field = sorted;
    } else {
      const pickedIds = new Set();
      const chosen = [];
      const addWc = (a) => {
        if (!a || pickedIds.has(a.id) || chosen.length >= limit) return false;
        pickedIds.add(a.id);
        chosen.push(a);
        return true;
      };

      if (includePlayerId) {
        const p = sorted.find((a) => a.id === includePlayerId);
        if (p) addWc(p);
      }

      // Reserve up to ~18% of WC starts for quota-eligible EC/lower-tier qualifiers & COC personal-spot holders
      const upTarget = Math.min(Math.round(limit * PROMOTIONAL_LADDER_SHARES.WC.upPct), limit - chosen.length);
      const upCandidates = sorted.filter((a) => !pickedIds.has(a.id) && (a.tier || 'entry') !== 'wc');
      upCandidates.sort((a, b) => {
        const aPers = allPersonalSpotIds.has(a.id) ? 0 : 1;
        const bPers = allPersonalSpotIds.has(b.id) ? 0 : 1;
        if (aPers !== bPers) return aPers - bPers;
        const aEc = a.tier === 'ec' ? 0 : 1;
        const bEc = b.tier === 'ec' ? 0 : 1;
        if (aEc !== bEc) return aEc - bEc;
        const aFis = getPublishedFisPoints(registry, a.id, d);
        const bFis = getPublishedFisPoints(registry, b.id, d);
        const aPaceBonus = Math.max(0, getDiscPace(a) - 80) * 1.4;
        const bPaceBonus = Math.max(0, getDiscPace(b) - 80) * 1.4;
        return (aFis - aPaceBonus + seededUnit(a.id) * 18) - (bFis - bPaceBonus + seededUnit(b.id) * 18);
      });
      let upAdded = 0;
      for (const a of upCandidates) {
        if (upAdded >= upTarget) break;
        if (addWc(a)) upAdded += 1;
      }

      // Fill remaining ~82% strictly by top discipline strength
      for (const a of sorted) {
        if (chosen.length >= limit) break;
        addWc(a);
      }
      field = sortByDisciplineStrength(chosen);
    }

    const tierMix = { wc: 0, ec: 0, fis: 0, entry: 0 };
    for (const a of field) {
      const t = a.tier || 'entry';
      if (tierMix[t] !== undefined) tierMix[t] += 1;
    }

    return {
      category: 'WC',
      discipline: d,
      gender,
      field,
      playerQualified: includePlayerId ? field.some((a) => a.id === includePlayerId) : false,
      quotaReport: { ...quotas, tierMix },
    };
  }

  // 3. WORLD SKI CHAMPIONSHIPS (WSC) — Max 4/nation + 5th defending champ, <80 speed gate, <160 tech B-quota
  if (cat === 'WSC') {
    const defendingId = registry?.honors?.defendingWscChamps?.[gender]?.[d] || null;
    const byNation = new Map();
    for (const a of activePool) {
      const fisPts = getPublishedFisPoints(registry, a.id, d);
      if (isSpeed && fisPts >= CHAMPIONSHIP_POINT_GATES.SPEED_MAX_FIS) continue;
      if (!isSpeed && fisPts >= CHAMPIONSHIP_POINT_GATES.TECH_B_QUOTA_MAX_FIS && getFederationTier(a.nationality) !== 'small_emerging') {
        continue;
      }
      if (!byNation.has(a.nationality)) byNation.set(a.nationality, []);
      byNation.get(a.nationality).push(a);
    }

    const selected = [];
    const nationCounts = {};
    for (const [nation, pool] of byNation.entries()) {
      const ranked = sortByDisciplineStrength(pool);
      const cap = CHAMPIONSHIP_POINT_GATES.MAX_STARTERS_PER_EVENT_NATION;
      const picked = [];
      const pickedIds = new Set();

      // Defending champion gets guaranteed entry (+ unlocks 5th spot if 4 others also qualify)
      const def = defendingId ? ranked.find((a) => a.id === defendingId) : null;
      if (def) {
        picked.push(def);
        pickedIds.add(def.id);
      }

      const maxForNation = def ? cap + 1 : cap;
      for (const a of ranked) {
        if (picked.length >= maxForNation) break;
        if (pickedIds.has(a.id)) continue;
        // Small nations: at most 1 basic slot if athlete is above 160 in Tech
        const fisPts = getPublishedFisPoints(registry, a.id, d);
        if (!isSpeed && fisPts >= CHAMPIONSHIP_POINT_GATES.TECH_B_QUOTA_MAX_FIS && picked.length >= 1) {
          continue;
        }
        picked.push(a);
        pickedIds.add(a.id);
      }
      nationCounts[nation] = picked.length;
      selected.push(...picked);
    }

    const limit = maxFieldSize ?? (isSpeed ? 55 : 95);
    const field = sortByDisciplineStrength(selected).slice(0, limit);
    return {
      category: 'WSC',
      discipline: d,
      gender,
      field,
      playerQualified: includePlayerId ? field.some((a) => a.id === includePlayerId) : false,
      quotaReport: { defendingId, nationCounts },
    };
  }

  // 4. OLYMPIC WINTER GAMES (OWG) — Strict max 4/event, NO 5th spot, IOC max 11/gender/nation
  if (cat === 'OWG') {
    const delegations = olympicDelegations || selectOlympicDelegations(activePool, registry, gender);
    const byNation = new Map();
    for (const a of activePool) {
      const del = delegations[a.nationality];
      if (!del || !del.has(a.id)) continue;
      const fisPts = getPublishedFisPoints(registry, a.id, d);
      if (isSpeed && fisPts >= CHAMPIONSHIP_POINT_GATES.SPEED_MAX_FIS) continue;
      if (!byNation.has(a.nationality)) byNation.set(a.nationality, []);
      byNation.get(a.nationality).push(a);
    }

    const selected = [];
    const nationCounts = {};
    for (const [nation, pool] of byNation.entries()) {
      const picked = sortByDisciplineStrength(pool).slice(0, CHAMPIONSHIP_POINT_GATES.MAX_STARTERS_PER_EVENT_NATION);
      nationCounts[nation] = picked.length;
      selected.push(...picked);
    }

    const limit = maxFieldSize ?? (isSpeed ? 50 : 85);
    const field = sortByDisciplineStrength(selected).slice(0, limit);
    return {
      category: 'OWG',
      discipline: d,
      gender,
      field,
      playerQualified: includePlayerId ? field.some((a) => a.id === includePlayerId) : false,
      quotaReport: { iocCapPerGenderNation: CHAMPIONSHIP_POINT_GATES.IOC_MAX_ATHLETES_PER_GENDER_NATION, nationCounts },
    };
  }

  // 5. JUNIOR WORLD SKI CHAMPIONSHIPS (JWSC) — Strict U21, max 4/nation
  if (cat === 'JWSC' || cat === 'WJC') {
    const byNation = new Map();
    for (const a of activePool) {
      if (!isU21Eligible(a, seasonYear)) continue;
      if (!byNation.has(a.nationality)) byNation.set(a.nationality, []);
      byNation.get(a.nationality).push(a);
    }
    const selected = [];
    for (const pool of byNation.values()) {
      selected.push(...sortByDisciplineStrength(pool).slice(0, 4));
    }
    const field = sortByDisciplineStrength(selected).slice(0, maxFieldSize ?? 70);
    return {
      category: 'JWSC',
      discipline: d,
      gender,
      field,
      playerQualified: includePlayerId ? field.some((a) => a.id === includePlayerId) : false,
      quotaReport: { rule: 'JWSC_U21_MAX4', count: field.length },
    };
  }

  // 6. CONTINENTAL CUP (EC / NAC / FEC / SAC / ANC) — Nation caps + structural ladder (65% EC / 25% FIS / 10% WC)
  if (cat === 'COC' || COC_TOURS.includes(cat)) {
    const activeTour = COC_TOURS.includes(cat) ? cat : (tour || 'EC');
    const homeSet = COC_HOME_NATIONS[activeTour] || COC_HOME_NATIONS.EC;
    const isSouthern = activeTour === 'SAC' || activeTour === 'ANC';

    const eligible = activePool.filter((a) => {
      const fis = getPublishedFisPoints(registry, a.id, d);
      if (a.id === includePlayerId) return true;
      if (!isSouthern) {
        const wcslDisc = getPublishedWcslPoints(registry, a.id, d);
        const wcslOverall = getPublishedWcslOverall(registry, a.id);
        if (wcslDisc >= 45 || wcslOverall >= 200 || fis < 10) return false;
      }
      return fis <= (isSpeed ? 140 : 180);
    });

    const getCocCap = (nation) => {
      const isHost = Boolean(hostCountry && nation === hostCountry);
      const isHomeRegion = homeSet.has(nation);
      const fedTier = getFederationTier(nation);
      let cap = isHomeRegion ? (fedTier === 'powerhouse' ? 10 : 8) : 4;
      if (isHost) cap += 4;
      return cap;
    };

    const limit = maxFieldSize ?? 65;
    const pickedIds = new Set();
    const nationCounts = {};
    const chosen = [];

    const addCoc = (a, bypassCap = false) => {
      if (!a || pickedIds.has(a.id) || chosen.length >= limit) return false;
      const curNat = nationCounts[a.nationality] || 0;
      if (!bypassCap && curNat >= getCocCap(a.nationality)) return false;
      pickedIds.add(a.id);
      nationCounts[a.nationality] = curNat + 1;
      chosen.push(a);
      return true;
    };

    if (includePlayerId) {
      const p = eligible.find((x) => x.id === includePlayerId);
      if (p) addCoc(p, true);
    }

    const cocOrder = (pool, anchorCount, meritWindow, { preferPaceMin = null, maxDownPace = null } = {}) => {
      let working = pool;
      let overflow = [];
      if (maxDownPace != null) {
        working = [];
        for (const a of pool) {
          if (getDiscPace(a) <= maxDownPace) working.push(a);
          else overflow.push(a);
        }
        if (working.length === 0) {
          working = pool;
          overflow = [];
        }
      }
      const ranked = sortByDisciplineStrength(working);
      const anchors = ranked.slice(0, Math.min(anchorCount, ranked.length));
      const bandEnd = Math.min(ranked.length, Math.max(meritWindow, anchors.length));
      const band = ranked.slice(anchors.length, bandEnd);
      const rawTail = ranked.slice(bandEnd);
      const tail = [];
      if (preferPaceMin != null) {
        for (const a of rawTail) {
          if (getDiscPace(a) >= preferPaceMin) band.push(a);
          else tail.push(a);
        }
      } else {
        tail.push(...rawTail);
      }
      band.sort((a, b) => {
        const aHome = (hostCountry && a.nationality === hostCountry) ? -0.35 : (homeSet.has(a.nationality) ? -0.18 : 0);
        const bHome = (hostCountry && b.nationality === hostCountry) ? -0.35 : (homeSet.has(b.nationality) ? -0.18 : 0);
        const aPace = preferPaceMin != null ? -Math.min(0.48, Math.max(0, getDiscPace(a) - preferPaceMin) * 0.045) : 0;
        const bPace = preferPaceMin != null ? -Math.min(0.48, Math.max(0, getDiscPace(b) - preferPaceMin) * 0.045) : 0;
        return (seededUnit(a.id) + aHome + aPace) - (seededUnit(b.id) + bHome + bPace);
      });
      const orderedOverflow = overflow.length > 0 ? sortByDisciplineStrength(overflow) : [];
      return [...anchors, ...band, ...tail, ...orderedOverflow];
    };

    const fillCocBucket = (orderedPool, targetCount) => {
      let added = 0;
      for (const a of orderedPool) {
        if (added >= targetCount || chosen.length >= limit) break;
        if (addCoc(a)) added += 1;
      }
      return added;
    };

    const cfg = PROMOTIONAL_LADDER_SHARES.COC;
    const downPct = isSouthern ? cfg.downPctSummer : cfg.downPct;
    const downTarget = Math.round(limit * downPct);
    const upTarget = Math.round(limit * cfg.upPct);
    const coreTarget = Math.max(0, limit - chosen.length - downTarget - upTarget);

    const wcPool = cocOrder(eligible.filter((a) => a.tier === 'wc'), isSouthern ? 4 : 1, Math.max(downTarget * 5, 45), { maxDownPace: 86 });
    const ecPool = cocOrder(eligible.filter((a) => a.tier === 'ec'), 16, Math.max(coreTarget * 3, 140), { preferPaceMin: 79 });
    const fisPool = cocOrder(eligible.filter((a) => a.tier === 'fis'), 5, Math.max(upTarget * 5, 90), { preferPaceMin: 76 });
    const entryPool = cocOrder(eligible.filter((a) => (a.tier || 'entry') === 'entry'), 2, 60, { preferPaceMin: 74 });

    // 1) Core EC (~65%), 2) Promoted FIS (~25%), 3) Conservative WC drop-ins (~10% NH / ~20% SH)
    fillCocBucket(ecPool, coreTarget);
    fillCocBucket(fisPool, upTarget);
    fillCocBucket(wcPool, downTarget);

    // 4) Backfill any shortfall cleanly (EC -> FIS -> WC -> ENTRY) while honoring nation caps
    if (chosen.length < limit) fillCocBucket(ecPool, limit - chosen.length);
    if (chosen.length < limit) fillCocBucket(fisPool, limit - chosen.length);
    if (chosen.length < limit) fillCocBucket(wcPool, limit - chosen.length);
    if (chosen.length < limit) fillCocBucket(entryPool, limit - chosen.length);

    const field = sortByDisciplineStrength(chosen);
    const tierMix = { wc: 0, ec: 0, fis: 0, entry: 0 };
    for (const a of field) {
      const t = a.tier || 'entry';
      if (tierMix[t] !== undefined) tierMix[t] += 1;
    }

    return {
      category: 'COC',
      tour: activeTour,
      discipline: d,
      gender,
      field,
      playerQualified: includePlayerId ? field.some((a) => a.id === includePlayerId) : false,
      quotaReport: { tour: activeTour, hostCountry, nationCounts, tierMix },
    };
  }

  // 7. NATIONAL CHAMPIONSHIPS (NC) — Home nation + small guest contingent
  if (cat === 'NC') {
    const primary = sortByDisciplineStrength(
      activePool.filter((a) => a.nationality === hostCountry)
    );
    const guests = sortByDisciplineStrength(
      activePool.filter((a) => a.nationality !== hostCountry && getPublishedFisPoints(registry, a.id, d) <= 85)
    ).slice(0, 15);
    const combined = [...primary, ...guests];
    const field = combined.slice(0, maxFieldSize ?? 60);
    return {
      category: 'NC',
      discipline: d,
      gender,
      field,
      playerQualified: includePlayerId ? field.some((a) => a.id === includePlayerId) : false,
      quotaReport: { hostCountry, primaryCount: primary.length, guestCount: guests.length },
    };
  }

  // 8. NJC / NJR (U21 junior circuit), UNI, CIT, FIS, ENL — Regional rotation + structural ladder
  const isJunior = cat === 'NJC' || cat === 'NJR';
  const isEnl = cat === 'ENL';
  const filtered = activePool.filter((a) => {
    if (isJunior && !isU21Eligible(a, seasonYear)) return false;
    if (a.id === includePlayerId) return true;
    const fis = getPublishedFisPoints(registry, a.id, d);
    const wcslOverall = getPublishedWcslOverall(registry, a.id);
    const wcslDisc = getPublishedWcslPoints(registry, a.id, d);
    if (isEnl) {
      // ENL is strictly developing racers (>= 45 FIS pts, no WC/EC-tier or active WCSL skiers)
      if (a.tier === 'wc' || a.tier === 'ec' || wcslOverall > 0 || wcslDisc > 0) return false;
      return fis >= 45;
    }
    // FIS / UNI / CIT / NJC / NJR: exclude WC-tier & active WC regulars (and sub-20pt specialists
    // who gain zero upside from a 23.00 min penalty floor) so AI fields stay realistic
    if (a.tier === 'wc' || wcslOverall >= 100 || wcslDisc >= 20) return false;
    if (!isJunior && fis < 20) return false;
    return true;
  });

  const sortFisAsc = (list) => [...list].sort((a, b) =>
    (getPublishedFisPoints(registry, a.id, d) - getPublishedFisPoints(registry, b.id, d)) || a.id.localeCompare(b.id)
  );
  const limit = maxFieldSize ?? (isEnl ? 58 : 68);
  const pickedIds = new Set();
  const chosen = [];
  const addSkier = (a) => {
    if (!a || pickedIds.has(a.id) || chosen.length >= limit) return false;
    pickedIds.add(a.id);
    chosen.push(a);
    return true;
  };

  if (includePlayerId) {
    const p = filtered.find((a) => a.id === includePlayerId);
    if (p) addSkier(p);
  }

  // Regional + rotated slice selector within a single tier bucket
  const pickBucket = (tierPool, targetCount, { anchorCount = 0, meritCap = null, preferPaceMin = null, maxPace = null } = {}) => {
    if (targetCount <= 0 || tierPool.length === 0 || chosen.length >= limit) return 0;
    const candidates = tierPool.filter((a) => !pickedIds.has(a.id) && (maxPace == null || getDiscPace(a) <= maxPace));
    if (candidates.length === 0) return 0;

    const ranked = preferPaceMin != null
      ? [...candidates].sort((a, b) => {
          const aScore = getPublishedFisPoints(registry, a.id, d) - Math.max(0, getDiscPace(a) - preferPaceMin) * 4.5;
          const bScore = getPublishedFisPoints(registry, b.id, d) - Math.max(0, getDiscPace(b) - preferPaceMin) * 4.5;
          return (aScore - bScore) || a.id.localeCompare(b.id);
        })
      : sortFisAsc(candidates);

    const rotKey = (a) => {
      const paceNudge = preferPaceMin != null
        ? -Math.min(0.45, Math.max(0, getDiscPace(a) - preferPaceMin) * 0.04)
        : 0;
      return seededUnit(a.id) + paceNudge;
    };

    let added = 0;
    const take = (a) => {
      if (added >= targetCount || chosen.length >= limit) return false;
      if (addSkier(a)) {
        added += 1;
        return true;
      }
      return false;
    };

    // A) Top seed anchors to preserve realistic field penalties
    if (anchorCount > 0) {
      const topWindow = ranked.slice(0, Math.min(ranked.length, Math.max(anchorCount * 4, 24))).sort((a, b) => {
        const aBonus = (hostCountry && a.nationality === hostCountry ? -0.35 : (regionSet?.has(a.nationality) ? -0.15 : 0));
        const bBonus = (hostCountry && b.nationality === hostCountry ? -0.35 : (regionSet?.has(b.nationality) ? -0.15 : 0));
        return (rotKey(a) + aBonus) - (rotKey(b) + bBonus);
      });
      let aTaken = 0;
      for (const a of topWindow) {
        if (aTaken >= anchorCount || added >= targetCount) break;
        if (take(a)) aTaken += 1;
      }
    }

    const activeBand = meritCap ? ranked.slice(0, Math.min(ranked.length, meritCap)) : ranked;
    const avail = activeBand.filter((a) => !pickedIds.has(a.id));

    // B) Host-nation share (~30% of bucket)
    if (hostCountry && added < targetCount) {
      const hostPool = avail
        .filter((a) => a.nationality === hostCountry)
        .sort((a, b) => rotKey(a) - rotKey(b));
      const hostQuota = Math.min(Math.round(targetCount * 0.30), hostPool.length);
      for (let i = 0; i < hostQuota && added < targetCount; i++) take(hostPool[i]);
    }

    // C) Regional-neighbor share (~35% of bucket)
    if (regionSet && added < targetCount) {
      const regPool = avail
        .filter((a) => !pickedIds.has(a.id) && regionSet.has(a.nationality))
        .sort((a, b) => rotKey(a) - rotKey(b));
      const regQuota = Math.min(Math.round(targetCount * 0.35), regPool.length);
      for (let i = 0; i < regQuota && added < targetCount; i++) take(regPool[i]);
    }

    // D) Broad rotated fill across remaining bucket
    const restPool = avail
      .filter((a) => !pickedIds.has(a.id))
      .sort((a, b) => rotKey(a) - rotKey(b));
    for (const a of restPool) {
      if (added >= targetCount) break;
      take(a);
    }

    // E) If meritCap left the bucket slightly short, top up from full tierPool
    if (added < targetCount && meritCap && ranked.length > meritCap) {
      const extra = ranked.slice(meritCap)
        .filter((a) => !pickedIds.has(a.id))
        .sort((a, b) => rotKey(a) - rotKey(b));
      for (const a of extra) {
        if (added >= targetCount) break;
        take(a);
      }
    }
    return added;
  };

  if (isEnl) {
    const downTarget = Math.round(limit * PROMOTIONAL_LADDER_SHARES.ENL.downPct);
    const coreTarget = Math.max(0, limit - chosen.length - downTarget);
    const entryPool = filtered.filter((a) => (a.tier || 'entry') === 'entry');
    const fisDownPool = filtered.filter((a) => a.tier === 'fis');

    // Keep ENL for true developing skiers (surging 74+ OVR prospects race upward in FIS instead)
    pickBucket(entryPool, coreTarget, { anchorCount: 4, maxPace: 73 });
    pickBucket(fisDownPool, downTarget, { anchorCount: 0, maxPace: 72 });
    if (chosen.length < limit) pickBucket(entryPool, limit - chosen.length);
    if (chosen.length < limit) pickBucket(fisDownPool, limit - chosen.length);
  } else {
    const cfg = PROMOTIONAL_LADDER_SHARES.FIS;
    const downTarget = Math.round(limit * cfg.downPct);
    const upTarget = Math.round(limit * cfg.upPct);
    const coreTarget = Math.max(0, limit - chosen.length - downTarget - upTarget);

    const ecDownPool = filtered.filter((a) => a.tier === 'ec');
    const fisCorePool = filtered.filter((a) => a.tier === 'fis');
    const entryUpPool = filtered.filter((a) => (a.tier || 'entry') === 'entry');

    // 1) Fringe EC drop-ins (~10% — cap pace <= 78 so COC/WC phenoms don't smurf FIS/NJR)
    pickBucket(ecDownPool, downTarget, { anchorCount: 1, maxPace: 78 });
    // 2) Core FIS (~65% — let 82+ OVR studs chase COC instead of farming FIS)
    pickBucket(fisCorePool, coreTarget, { anchorCount: 5, maxPace: 81 });
    // 3) Promoted Entry prospects (~25% — prioritize surging 70+ OVR rookies to race upward)
    pickBucket(entryUpPool, upTarget, { anchorCount: 2, meritCap: Math.max(upTarget * 12, 240), preferPaceMin: 70 });

    // 4) Backfill any shortfall (especially U21 NJC/NJR) cleanly: FIS -> ENTRY -> EC
    if (chosen.length < limit) pickBucket(fisCorePool, limit - chosen.length);
    if (chosen.length < limit) pickBucket(entryUpPool, limit - chosen.length);
    if (chosen.length < limit) pickBucket(ecDownPool, limit - chosen.length);
  }

  let field = sortByDisciplineStrength(chosen);
  const tierMix = { wc: 0, ec: 0, fis: 0, entry: 0 };
  for (const a of field) {
    const t = a.tier || 'entry';
    if (tierMix[t] !== undefined) tierMix[t] += 1;
  }

  return {
    category: cat,
    discipline: d,
    gender,
    field,
    playerQualified: includePlayerId ? field.some((a) => a.id === includePlayerId) : false,
    quotaReport: { hostCountry, count: field.length, tierMix },
  };
}


/**
 * Canonical player eligibility evaluator for any calendar event.
 * Enforces official FIS point gates, U21 age limits, WC Finals, WSC/OWG selection,
 * and National Quotas (WC & COC) so Calendar UI, Auto-Plan, and enterPlayerInEvent
 * all share a single source of truth.
 */
export function evaluatePlayerEventEligibility({
  athletes = [],
  registry,
  player,
  event,
  seasonYear = 2026,
  olympicDelegations = null,
  cache = null,
} = {}) {
  if (!player || !event) {
    return { eligible: false, code: 'INVALID', reason: 'Invalid player or event.' };
  }
  if (event.gender && player.gender && event.gender !== player.gender) {
    return { eligible: false, code: 'GENDER', reason: 'Different gender event' };
  }

  const d = assertDiscipline(event.discipline);
  const gender = player.gender === 'W' ? 'W' : 'M';
  const nat = (player.nationality || 'AUT').toUpperCase();
  const cat = String(event.category || 'FIS').toUpperCase();
  const isSpeed = d === 'DH' || d === 'SG';
  const fisPts = getPublishedFisPoints(registry, player.id, d);
  const fisLabel = fisPts >= 999 ? '999.0' : fisPts.toFixed(1);
  const wcslOverall = getPublishedWcslOverall(registry, player.id);
  const wcslDisc = getPublishedWcslPoints(registry, player.id, d);
  const isWcRacer = player.tier === 'wc' || wcslOverall > 0 || wcslDisc > 0;
  const wcslBlockReason = player.tier === 'wc'
    ? 'WC-tier racers cannot enter'
    : `Active WCSL skiers (${Math.round(Math.max(wcslOverall, wcslDisc))} pts) cannot enter`;

  const getCached = (key, builder) => {
    if (cache && cache.has(key)) return cache.get(key);
    const val = builder();
    if (cache) cache.set(key, val);
    return val;
  };

  const activePool = getCached(`pool:${gender}`, () =>
    athletes.filter((a) => a && a.gender === gender && !a.health?.retired)
  );

  const sortStrength = (list) =>
    [...list].sort((a, b) => {
      const wb = getPublishedWcslPoints(registry, b.id, d) - getPublishedWcslPoints(registry, a.id, d);
      if (wb !== 0) return wb;
      const fb = getPublishedFisPoints(registry, a.id, d) - getPublishedFisPoints(registry, b.id, d);
      if (fb !== 0) return fb;
      return String(a.id).localeCompare(String(b.id));
    });

  // 1. National Championships
  if (cat === 'NC') {
    if (event.nationalTitleCountry && event.nationalTitleCountry !== nat) {
      return {
        eligible: false,
        code: 'NC_NATION',
        reason: `Restricted to ${event.nationalTitleCountry} nationals`,
      };
    }
    return { eligible: true, code: 'OK', reason: `Eligible · ${nat} National Champs (${d} FIS: ${fisLabel})` };
  }

  // 2. U21 Junior events (JWSC / NJC / NJR)
  if (cat === 'JWSC' || cat === 'WJC' || cat === 'NJC' || cat === 'NJR') {
    if (!isU21Eligible(player, seasonYear)) {
      return {
        eligible: false,
        code: 'AGE_U21',
        reason: `U21 only (must be ≤20 for ${seasonYear}/${String(seasonYear + 1).slice(-2)} season)`,
      };
    }
    if (cat === 'JWSC' || cat === 'WJC') {
      const rankedU21 = getCached(`jwsc:${gender}:${d}:${nat}:${seasonYear}`, () =>
        sortStrength(activePool.filter((a) => a.nationality === nat && isU21Eligible(a, seasonYear)))
      );
      const rank = rankedU21.findIndex((a) => a.id === player.id) + 1;
      if (rank <= 0 || rank > 4) {
        return {
          eligible: false,
          code: 'JWSC_QUOTA',
          reason: `${nat} JWSC Quota: Top 4 U21 in ${d} (you are #${rank || '—'} in ${nat})`,
        };
      }
      return { eligible: true, code: 'OK', reason: `Qualified · ${nat} U21 #${rank} of 4 (${d} FIS: ${fisLabel})` };
    }
    return { eligible: true, code: 'OK', reason: `Eligible · U21 Junior (${d} FIS: ${fisLabel})` };
  }

  // 3. World Cup Finals
  if (cat === 'WC_FINALS' || event.isFinals) {
    const eligSet = getCached(`wc_finals:${gender}:${d}`, () =>
      getWcFinalsEligibleIds(registry, gender, d)
    );
    if (!eligSet.has(player.id)) {
      return {
        eligible: false,
        code: 'WC_FINALS',
        reason: `WC Finals: Top-25 ${d} WCSL, ≥500 Overall WCSL, or reigning JWSC champ required`,
      };
    }
    return { eligible: true, code: 'OK', reason: `Qualified for WC Finals (${d} FIS: ${fisLabel})` };
  }

  // 4. World Cup (FIS Gate + National Quota)
  if (cat === 'WC') {
    const gate = WC_POINT_GATES[d] ?? 140;
    if (fisPts > gate) {
      return {
        eligible: false,
        code: 'WC_FIS_GATE',
        reason: `WC FIS Gate: Need ≤ ${gate} ${d} FIS pts (currently ${fisLabel})`,
      };
    }
    const wcInfo = getCached(`wc_quota:${gender}:${d}:${nat}`, () => {
      const quotas = computeWcNationQuotas(activePool, registry, gender, d);
      const q = quotas[nat] || { nationQuota: 0, personalSpotIds: [], totalQuota: 0 };
      const personalSet = new Set(q.personalSpotIds || []);
      const gateEligible = sortStrength(
        activePool.filter((a) => a.nationality === nat && getPublishedFisPoints(registry, a.id, d) <= gate)
      );
      const nonPersonal = gateEligible.filter((a) => !personalSet.has(a.id));
      return { q, personalSet, gateEligible, nonPersonal };
    });

    if (wcInfo.personalSet.has(player.id)) {
      return { eligible: true, code: 'OK', reason: `Qualified · Personal COC World Cup spot (${d} FIS: ${fisLabel})` };
    }
    const natRank = wcInfo.nonPersonal.findIndex((a) => a.id === player.id) + 1;
    const cap = wcInfo.q.nationQuota || 0;
    if (cap <= 0 || natRank <= 0 || natRank > cap) {
      const fullRank = wcInfo.gateEligible.findIndex((a) => a.id === player.id) + 1;
      return {
        eligible: false,
        code: 'WC_QUOTA',
        reason: `${nat} WC Quota: Top ${cap} in ${d} (you are #${fullRank || natRank || '—'} in ${nat})`,
      };
    }
    return {
      eligible: true,
      code: 'OK',
      reason: `Qualified · ${nat} WC Quota #${natRank}/${cap} (${d} FIS: ${fisLabel})`,
    };
  }

  // 5. World Ski Championships (WSC)
  if (cat === 'WSC') {
    if (isSpeed && fisPts >= CHAMPIONSHIP_POINT_GATES.SPEED_MAX_FIS) {
      return {
        eligible: false,
        code: 'WSC_GATE',
        reason: `WSC Speed Gate: Need < ${CHAMPIONSHIP_POINT_GATES.SPEED_MAX_FIS} ${d} FIS pts (currently ${fisLabel})`,
      };
    }
    const wscInfo = getCached(`wsc:${gender}:${d}:${nat}`, () => {
      const defendingId = registry?.honors?.defendingWscChampions?.[gender]?.[d] || null;
      const cap = CHAMPIONSHIP_POINT_GATES.MAX_STARTERS_PER_EVENT_NATION;
      const pool = activePool.filter((a) => {
        if (a.nationality !== nat) return false;
        const fp = getPublishedFisPoints(registry, a.id, d);
        if (isSpeed && fp >= CHAMPIONSHIP_POINT_GATES.SPEED_MAX_FIS) return false;
        return true;
      });
      const ranked = sortStrength(pool);
      const picked = [];
      const pickedIds = new Set();
      const def = defendingId ? ranked.find((a) => a.id === defendingId) : null;
      if (def) {
        picked.push(def);
        pickedIds.add(def.id);
      }
      const maxForNation = def ? cap + 1 : cap;
      for (const a of ranked) {
        if (picked.length >= maxForNation) break;
        if (pickedIds.has(a.id)) continue;
        const fp = getPublishedFisPoints(registry, a.id, d);
        if (!isSpeed && fp >= CHAMPIONSHIP_POINT_GATES.TECH_B_QUOTA_MAX_FIS && picked.length >= 1) continue;
        picked.push(a);
        pickedIds.add(a.id);
      }
      return { ranked, pickedIds, maxForNation };
    });

    if (!wscInfo.pickedIds.has(player.id)) {
      const rank = wscInfo.ranked.findIndex((a) => a.id === player.id) + 1;
      if (!isSpeed && fisPts >= CHAMPIONSHIP_POINT_GATES.TECH_B_QUOTA_MAX_FIS && rank > 1) {
        return {
          eligible: false,
          code: 'WSC_GATE',
          reason: `WSC Tech Gate: Need < ${CHAMPIONSHIP_POINT_GATES.TECH_B_QUOTA_MAX_FIS} ${d} FIS pts or #1 in ${nat}`,
        };
      }
      return {
        eligible: false,
        code: 'WSC_QUOTA',
        reason: `${nat} WSC Selection: Top ${wscInfo.maxForNation} in ${d} (you are #${rank || '—'} in ${nat})`,
      };
    }
    return { eligible: true, code: 'OK', reason: `Selected for ${nat} WSC ${d} Team (${d} FIS: ${fisLabel})` };
  }

  // 6. Olympic Winter Games (OWG)
  if (cat === 'OWG') {
    if (isSpeed && fisPts >= CHAMPIONSHIP_POINT_GATES.SPEED_MAX_FIS) {
      return {
        eligible: false,
        code: 'OWG_GATE',
        reason: `OWG Speed Gate: Need < ${CHAMPIONSHIP_POINT_GATES.SPEED_MAX_FIS} ${d} FIS pts (currently ${fisLabel})`,
      };
    }
    const owgInfo = getCached(`owg:${gender}:${d}:${nat}`, () => {
      const delegations = olympicDelegations || getCached(`owg_del:${gender}`, () =>
        selectOlympicDelegations(activePool, registry, gender)
      );
      const del = delegations[nat] || new Set();
      const natPool = activePool.filter((a) => {
        if (a.nationality !== nat || !del.has(a.id)) return false;
        const fp = getPublishedFisPoints(registry, a.id, d);
        if (isSpeed && fp >= CHAMPIONSHIP_POINT_GATES.SPEED_MAX_FIS) return false;
        return true;
      });
      const picked = sortStrength(natPool).slice(0, CHAMPIONSHIP_POINT_GATES.MAX_STARTERS_PER_EVENT_NATION);
      return { del, pickedIds: new Set(picked.map((a) => a.id)) };
    });

    if (!owgInfo.del.has(player.id)) {
      return {
        eligible: false,
        code: 'OWG_DELEGATION',
        reason: `${nat} Olympic Team: Not selected in ${nat}'s IOC 11-skier delegation`,
      };
    }
    if (!owgInfo.pickedIds.has(player.id)) {
      return {
        eligible: false,
        code: 'OWG_QUOTA',
        reason: `${nat} Olympic ${d} Quota: Top 4 of ${nat} delegation required`,
      };
    }
    return { eligible: true, code: 'OK', reason: `Selected for ${nat} Olympic ${d} Team (${d} FIS: ${fisLabel})` };
  }

  // 7. Continental Cup (EC / NAC / FEC / SAC / ANC)
  if (cat === 'COC' || COC_TOURS.includes(cat)) {
    const activeTour = COC_TOURS.includes(cat) ? cat : (event.tour || 'EC');
    const cocGate = isSpeed ? 140 : 180;
    if (fisPts > cocGate) {
      return {
        eligible: false,
        code: 'COC_FIS_GATE',
        reason: `${activeTour} FIS Gate: Need ≤ ${cocGate} ${d} FIS pts (currently ${fisLabel})`,
      };
    }
    const isHost = Boolean(event.hostCountry && nat === event.hostCountry);
    const homeSet = COC_HOME_NATIONS[activeTour] || COC_HOME_NATIONS.EC;
    const isHomeRegion = homeSet.has(nat);
    const fedTier = getFederationTier(nat);
    let cap = isHomeRegion ? (fedTier === 'powerhouse' ? 10 : 8) : 4;
    if (isHost) cap += 4;
    const isSouthern = activeTour === 'SAC' || activeTour === 'ANC';

    const rankedCoc = getCached(`coc:${gender}:${d}:${nat}:${isSouthern ? 'SH' : 'NH'}`, () =>
      sortStrength(
        activePool.filter((a) => {
          if (a.nationality !== nat) return false;
          const wcsl = getPublishedWcslPoints(registry, a.id, d);
          if (!isSouthern && wcsl >= 160 && a.id !== player.id) return false;
          return getPublishedFisPoints(registry, a.id, d) <= cocGate;
        })
      )
    );
    const rank = rankedCoc.findIndex((a) => a.id === player.id) + 1;
    if (rank <= 0 || rank > cap) {
      return {
        eligible: false,
        code: 'COC_QUOTA',
        reason: `${nat} ${activeTour} Quota: Top ${cap} eligible in ${d} (you are #${rank || '—'} in ${nat})`,
      };
    }
    return {
      eligible: true,
      code: 'OK',
      reason: `Qualified · ${nat} ${activeTour} Quota #${rank}/${cap} (${d} FIS: ${fisLabel})`,
    };
  }

  // 8. Entry League (ENL)
  if (cat === 'ENL') {
    if (isWcRacer) {
      return {
        eligible: false,
        code: 'WC_BLOCKED_ENL',
        reason: `${wcslBlockReason} ENL events`,
      };
    }
    if (fisPts < 45) {
      return {
        eligible: false,
        code: 'ENL_CAP',
        reason: `ENL is for developing racers (≥ 45 ${d} FIS pts; yours: ${fisLabel})`,
      };
    }
    return { eligible: true, code: 'OK', reason: `Eligible · Entry League (${d} FIS: ${fisLabel})` };
  }

  // 9. Standard Open FIS / UNI / CIT (open to all licensed FIS racers per real FIS rules)
  return { eligible: true, code: 'OK', reason: `Eligible · Open FIS (${d} FIS: ${fisLabel})` };
}
