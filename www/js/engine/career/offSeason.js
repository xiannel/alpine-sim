/**
 * 4-Phase Off-Season Engine (Apr 16 – Sep 30) & Living-World Annual Lifecycle:
 * - Phase 1 (Apr 16 – May 15): Season Wrap, Archives, Base List Rollover, Squad Offers,
 *                              Teen Height Growth, 3-Clock Aging, Retirements & Rookie Intake
 * - Phase 2 (May 16 – Jul 31): Structured Dryland & Physical Block + Rehab
 * - Phase 3 (Aug 01 – Sep 15): Optional Playable Southern Hemisphere SAC/ANC Snow Races
 * - Phase 4 (Sep 16 – Sep 30): Pre-Season Launch, New Calendar, Oct 1 FIS List Publication
 *
 * Pure headless ES Module (zero DOM dependencies).
 */

import {
  computeCurrentHeight,
  getHealthyMassBounds,
  getAgingCurvePhase,
  computeExtrinsicCeilings,
  computeDisciplineRatings,
  generateRookieClass,
  HEALTH_WEAR_ZONES,
} from '../models/athlete.js';
import { loadVenue } from '../data/venueRegistry.js';
import { solveMacroRace } from '../race/macroSolver.js';
import { VALID_DISCIPLINES } from '../race/fisPoints.js';
import {
  COC_TOURS,
  rolloverBaseList,
  registerAthleteInRegistry,
  removeAthleteFromRegistry,
  publishWeeklyList,
  syncPublishedListToAthletes,
  recordRaceResults,
  getWcStandings,
  getCocStandings,
  getPublishedFisPoints,
  getPublishedWcslOverall,
} from './fisRegistry.js';
import {
  assignNationalSquads,
  isActionableSquadOffer,
  applyPlayerSquadDecision,
  selectRaceStartField,
  getFundingPolicy,
} from './federations.js';
import { generateSeasonCalendar } from './calendarGenerator.js';
import {
  reviewSeasonEndSponsors,
  generateSponsorOffers,
  settleMonthlyFinances,
  resolveEffectiveGearTier,
  GEAR_TIER_BY_COMPETITIVE_TIER,
} from './economy.js';
import { createEmptySeasonStats, ensureAthleteCareerStats, recordStandingsCareerStats, syncBestFisForAllAthletes } from './careerState.js';

export const DRYLAND_FOCUSES = Object.freeze([
  'balanced',
  'strength_power',
  'aerobic_base',
  'agility_tech',
  'rehab_longevity',
]);

export const PHASE3_CAMP_MODES = Object.freeze([
  'glacier_camp',
  'sac_tour',
  'anc_tour',
]);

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

function round2(v) {
  return Math.round((Number(v) + Number.EPSILON) * 100) / 100;
}

function round3(v) {
  return Math.round((Number(v) + Number.EPSILON) * 1000) / 1000;
}

function extractFieldArray(sel) {
  const arr = Array.isArray(sel)
    ? sel
    : (sel?.field || sel?.athletes || sel?.startList || sel?.entries || []);
  return arr.map((item) => (item && item.athlete ? item.athlete : item)).filter(Boolean);
}

function unwrapResultsCandidate(val) {
  if (!val) return null;
  if (Array.isArray(val)) return val;
  if (typeof val === "object") {
    for (const key of ["all", "full", "rows", "standings", "classification", "entries", "combined", "results", "final", "finalStandings", "finalResults", "list", "ordered"]) {
      if (Array.isArray(val[key])) return val[key];
    }
    const skipKeys = new Set(["podium", "top3", "top10", "top30", "medals", "run1", "run2", "splits", "sectors", "warnings"]);
    const preferredOrder = ["finished", "finishers", "ranked", "dnq", "dnfRun2", "dnfRun1", "dnf", "dnfs", "dsq", "dsqs", "dns", "dnss", "nonFinishers", "didNotFinish"];
    const keys = [
      ...preferredOrder.filter((k) => Array.isArray(val[k])),
      ...Object.keys(val).filter((k) => !preferredOrder.includes(k) && !skipKeys.has(k) && Array.isArray(val[k])),
    ];
    if (keys.length > 0) {
      const merged = [];
      const seen = new Set();
      for (const k of keys) {
        const lk = k.toLowerCase();
        const fallbackStatus = lk.includes("dnf") ? "DNF"
          : lk.includes("dsq") ? "DSQ"
          : lk.includes("dns") ? "DNS"
          : lk.includes("dnq") ? "DNQ"
          : (lk === "finished" || lk === "finishers" || lk === "ranked") ? "FINISHED"
          : null;
        for (const row of val[k]) {
          if (!row || typeof row !== "object") continue;
          const id = row.athleteId || row.id;
          if (id && seen.has(id)) continue;
          if (id) seen.add(id);
          merged.push(fallbackStatus && !row.status ? { ...row, status: fallbackStatus } : row);
        }
      }
      if (merged.length > 0) return merged;
    }
    const vals = Object.values(val);
    if (vals.length > 0 && vals.every((v) => v && typeof v === "object" && (v.athleteId || v.id))) {
      return vals;
    }
  }
  return null;
}

function extractStandingsArray(res) {
  if (Array.isArray(res)) return res;
  if (!res || typeof res !== "object") return [];
  for (const key of ["officialResults", "standings", "finalStandings", "finalResults", "classification", "results"]) {
    const arr = unwrapResultsCandidate(res[key]);
    if (arr && arr.length > 0) return arr;
  }
  return [];
}

function normalizeStandingRows(rows = [], raceResult = null) {
  const arr = Array.isArray(rows) ? rows : (unwrapResultsCandidate(rows) || []);
  const finMap = raceResult?.financesByAthlete || {};
  return arr.map((r, idx) => {
    const id = r.athleteId || r.id;
    const rawStatus = String(r.status || (r.dnf ? "DNF" : r.dsq ? "DSQ" : r.dns ? "DNS" : "FINISHED")).toUpperCase();
    let status = "FINISHED";
    if (rawStatus.startsWith("DNF")) status = "DNF";
    else if (rawStatus.startsWith("DSQ")) status = "DSQ";
    else if (rawStatus.startsWith("DNS")) status = "DNS";
    else if (rawStatus === "OK" || rawStatus === "FIN" || rawStatus === "FINISHED") status = "FINISHED";
    else status = rawStatus;

    const finEntry = id ? finMap[id] : null;
    const prizeEur = r.prizeEur ?? r.prizeMoneyEur ?? finEntry?.prizeEur ?? finEntry?.prizeMoneyEur ?? 0;
    const totalTimeS = r.totalTimeS ?? r.combinedTimeS ?? r.timeS ?? null;

    return {
      ...r,
      athleteId: id,
      rank: status === "FINISHED" ? (r.rank ?? r.position ?? idx + 1) : null,
      status,
      totalTimeS,
      timeS: r.timeS ?? totalTimeS,
      diffS: r.diffS ?? r.timeDiffS ?? r.gapS ?? null,
      prizeEur,
    };
  });
}

/**
 * Updates a single athlete's annual biology:
 * +1 age, teen height growth, healthy mass tracking, 3-clock aging skill curve,
 * wear summer recovery, and AI tier/gear synchronization.
 */
function progressAthleteAnnualBiology(athlete, registry, rand) {
  const prevAge = athlete.age ?? 20;
  const nextAge = prevAge + 1;
  athlete.age = nextAge;

  const gender = athlete.gender === 'W' ? 'W' : 'M';
  const intrinsic = athlete.intrinsic || {};
  const extrinsic = athlete.extrinsic || {};

  // 1. Teen height growth & healthy mass bounds
  if (intrinsic.adultHeightM) {
    const newHeightM = computeCurrentHeight(intrinsic.adultHeightM, nextAge, gender);
    intrinsic.currentHeightM = round3(newHeightM);
    if (typeof extrinsic.massKg === 'number') {
      const bounds = getHealthyMassBounds(newHeightM, intrinsic.skeletalFrame || 'medium', gender);
      const minKg = bounds?.minKg ?? bounds?.min ?? 52;
      const maxKg = bounds?.maxKg ?? bounds?.max ?? 98;
      // Gentle natural muscle/growth fill toward healthy frame range
      const targetKg = nextAge <= 21
        ? clamp(extrinsic.massKg + (rand() * 1.4), minKg, maxKg)
        : clamp(extrinsic.massKg, minKg, maxKg);
      extrinsic.massKg = round2(targetKg);
    }
  }

  // 2. 3-Clock Aging Curve (quickness, strength/gliding, racecraft/snow mastery)
  const agingCurve = intrinsic.agingCurve || 'normal';
  const prevPhase = getAgingCurvePhase(prevAge, agingCurve);
  const nextPhase = getAgingCurvePhase(nextAge, agingCurve);
  const ceilings = computeExtrinsicCeilings(intrinsic, gender);
  const workEthic = intrinsic.careerDna?.workEthic ?? 62;
  const trainability = intrinsic.trainability ?? 62;
  const avgCoreGen = (
    (intrinsic.reflexProprioception ?? 62) +
    (intrinsic.aerobicCeiling ?? 62) +
    (intrinsic.speedNerve ?? 62) +
    (intrinsic.structuralResilience ?? 62)
  ) / 4;
  // Talent index separates club skiers from elite prospects without capping genuine phenoms in lower tiers
  const talentScore = trainability * 0.50 + avgCoreGen * 0.35 + workEthic * 0.15;
  const talent01 = clamp((talentScore - 58) / 32, 0, 1);
  const we01 = clamp((workEthic - 35) / 64, 0, 1);
  // Realization: ordinary/FIS/EC plateau stays tight (~74-83%); 88+ WC talent unlocks 97-100% ceiling
  const realization = clamp(0.72 + Math.pow(talent01, 2.0) * 0.28, 0.72, 1.0);
  // Growth speed: gentle for ordinary/FIS pack, fast for 87+ prospects so U24 elites reach 90-94 by 24-27
  const devRate = (0.12 + Math.pow(talent01, 2.15) * 1.95) * (0.76 + we01 * 0.38);
  const effAge = nextAge - (nextPhase.shiftYears || 0);

  const statClockMap = {
    // Quickness clock
    quickFeetRhythm: 'quickness',
    recoverySave: 'quickness',
    carvingEdgeFeel: 'quickness',
    // Strength & Gliding clock
    legStrength: 'strength',
    coreStability: 'strength',
    stamina: 'strength',
    jumpTerrainTech: 'strength',
    glidingAero: 'strength',
    // Racecraft & Snow Mastery clock
    courseLineIQ: 'racecraft',
    raceComposure: 'racecraft',
    consistency: 'racecraft',
    iceGrip: 'racecraft',
    rutRoughHandling: 'racecraft',
    softSlushFeel: 'racecraft',
  };

  for (const [key, clockName] of Object.entries(statClockMap)) {
    if (typeof extrinsic[key] !== 'number') continue;
    const rawCeiling = ceilings?.[key] ?? 95;
    const prevFactor = prevPhase[clockName] ?? 1.0;
    const nextFactor = nextPhase[clockName] ?? 1.0;
    const ageAdjCeiling = clamp(rawCeiling * nextFactor, 15, 99);
    const devTarget = athlete.isPlayer
      ? ageAdjCeiling
      : clamp(rawCeiling * realization * nextFactor, 15, ageAdjCeiling);
    const earlyPrimeEnd = clockName === 'quickness' ? 25.0 : clockName === 'strength' ? 27.5 : 29.0;
    const latePrimeEnd = clockName === 'racecraft' ? 31.5 : earlyPrimeEnd;

    if (nextFactor > prevFactor) {
      // Rising development window (capped per-year closure keeps growth smooth even for phenoms)
      const headroom = Math.max(0, devTarget - extrinsic[key]);
      const stepFrac = athlete.isPlayer
        ? 0.05 // Player grows mostly via daily actions & dryland block
        : clamp((0.23 + rand() * 0.10) * devRate, 0, 0.62);
      extrinsic[key] = round2(clamp(extrinsic[key] + headroom * stepFrac, 10, ageAdjCeiling));
    } else if (nextFactor === prevFactor) {
      // Plateau window: early-prime refinement tapers cleanly to zero in the 30s
      const headroom = Math.max(0, devTarget - extrinsic[key]);
      let baseRate = 0;
      if (effAge <= earlyPrimeEnd) {
        baseRate = athlete.isPlayer ? 0.025 : clamp((0.18 + rand() * 0.07) * devRate, 0, 0.48);
      } else if (effAge <= latePrimeEnd) {
        baseRate = athlete.isPlayer ? 0.01 : clamp((0.022 + rand() * 0.014) * devRate, 0, 0.08);
      }
      if (baseRate > 0 && headroom > 0) {
        extrinsic[key] = round2(clamp(extrinsic[key] + headroom * baseRate, 10, ageAdjCeiling));
      }
    } else {
      // Post-peak decline guided by biological clock (high workEthic gently cushions decline)
      const ratio = nextFactor / Math.max(0.5, prevFactor);
      const ethicShield = 1 + (we01 - 0.5) * 0.005;
      const decayNoise = 0.986 + rand() * 0.024;
      extrinsic[key] = round2(clamp(extrinsic[key] * ratio * ethicShield * decayNoise, 12, ageAdjCeiling));
    }
  }

  // Discipline craft maturation for AI athletes (realization-bound & discipline-identity aware)
  if (!athlete.isPlayer && extrinsic.disciplineCraft) {
    const craftFactor = nextPhase.racecraft ?? 1.0;
    const prevCraftFactor = prevPhase.racecraft ?? 1.0;
    const craftVals = ['sl', 'gs', 'sg', 'dh']
      .map((k) => extrinsic.disciplineCraft[k])
      .filter((v) => typeof v === 'number');
    const maxCraft = craftVals.length ? Math.max(...craftVals) : 60;
    for (const key of ['sl', 'gs', 'sg', 'dh']) {
      const cur = extrinsic.disciplineCraft[key];
      if (typeof cur !== 'number') continue;
      const rawDiscCeil = clamp((ceilings?.disciplineCraft?.[key] ?? 88) * craftFactor, 15, 99);
      const discTarget = clamp(rawDiscCeil * realization, 15, rawDiscCeil);
      if (effAge <= 28.5 && craftFactor >= prevCraftFactor) {
        // Practiced disciplines develop toward realized ceiling; unraced off-disciplines creep gently
        const isPracticed = cur >= 38 || (maxCraft - cur) <= 18;
        const discWeight = isPracticed ? 1.0 : 0.10;
        const phaseMult = effAge <= 26.0 ? 0.24 : 0.10;
        const headroom = Math.max(0, discTarget - cur);
        const craftFrac = clamp(phaseMult * devRate * discWeight * (0.75 + rand() * 0.5), 0, 0.58);
        extrinsic.disciplineCraft[key] = round2(clamp(cur + headroom * craftFrac, 15, rawDiscCeil));
      } else if (craftFactor < 0.94) {
        extrinsic.disciplineCraft[key] = round2(clamp(cur * 0.992, 15, 97));
      }
    }
  }

  // 3. Off-season tissue wear recovery (up to permanent scar cap) & condition reset
  if (athlete.health?.wear) {
    const scars = athlete.health.permanentScars || {};
    for (const zone of HEALTH_WEAR_ZONES) {
      const cap = 100 - (scars[zone] || 0);
      const cur = athlete.health.wear[zone] ?? cap;
      // Age gradually raises baseline chronic wear past 31
      const ageWear = nextAge >= 32 ? (nextAge - 31) * 0.85 : 0;
      const recovered = Math.min(cap, cur + 6.5 - ageWear);
      athlete.health.wear[zone] = round2(clamp(recovered, 25, cap));
    }
  }

  if (athlete.condition) {
    athlete.condition.acuteFatigue = round2(clamp((athlete.condition.acuteFatigue || 0) * 0.25, 0, 25));
    athlete.condition.chronicLoad = round2(clamp((athlete.condition.chronicLoad || 25) * 0.5, 10, 45));
    athlete.condition.crashYips = round2(Math.max(0, (athlete.condition.crashYips || 0) - 18));
    athlete.condition.equipmentPrep = 0;
    athlete.condition.supercompBonus = 0;
    athlete.condition.painkillerActive = false;
    athlete.condition.momentumStreak = round2((athlete.condition.momentumStreak || 0) * 0.35);
  }
  if (athlete.health?.illness) {
    athlete.health.illness = { active: null, daysRemaining: 0, severity: 0 };
  }

  // 4. Preserve earned AI gear tier (high-water mark — never downgrade hardware)
  if (!athlete.isPlayer && registry) {
    if (!athlete.equipmentSlots) {
      athlete.equipmentSlots = { quiverIds: [], activeByDiscipline: { DH: null, SG: null, GS: null, SL: null }, skiTechTier: 'self_tuned' };
    }
    const tierGear = GEAR_TIER_BY_COMPETITIVE_TIER[athlete.tier] || 'used_club';
    athlete.equipmentSlots.gearTier = promoteGearTierHighWater(athlete.equipmentSlots.gearTier, tierGear);
  }

  // Recompute summary ratings if supported
  try {
    const ratings = computeDisciplineRatings(athlete);
    if (ratings) athlete.disciplineRatings = ratings;
  } catch {
    // Non-fatal if athlete shape omits optional display fields
  }
}

/**
 * Evaluates whether an AI athlete retires at season's end based on age, wear,
 * active major injury, and stagnation at lower tiers.
 */
const AI_GEAR_TIER_ORDER = Object.freeze({
  used_club: 1,
  retail_race: 2,
  fis_race_stock: 3,
  wc_service_course: 4,
});

function promoteGearTierHighWater(currentTier, targetTier) {
  const cur = AI_GEAR_TIER_ORDER[currentTier] ? currentTier : 'used_club';
  const tgt = AI_GEAR_TIER_ORDER[targetTier] ? targetTier : 'used_club';
  return AI_GEAR_TIER_ORDER[tgt] > AI_GEAR_TIER_ORDER[cur] ? tgt : cur;
}

/**
 * Rebalances active AI competitive tier labels by per-gender rank bands
 * (top ~180 wc / next ~500 ec / next ~900 fis / rest entry) so the pyramid
 * stays stable under Base List point drift, while strictly preserving earned gear.
 */
function rebalanceCompetitiveTierBands(athletes, registry) {
  if (!registry || !Array.isArray(athletes)) return;

  for (const gender of ['M', 'W']) {
    const pool = athletes.filter((a) => a && !a.isPlayer && !a.health?.retired && a.gender === gender);
    if (pool.length === 0) continue;

    const scored = pool.map((a) => {
      const wcsl = getPublishedWcslOverall(registry, a.id);
      const bestFis = Math.min(...VALID_DISCIPLINES.map((d) => getPublishedFisPoints(registry, a.id, d)));
      return { athlete: a, wcsl, bestFis };
    });

    scored.sort((a, b) => {
      if (b.wcsl !== a.wcsl) return b.wcsl - a.wcsl;
      if (a.bestFis !== b.bestFis) return a.bestFis - b.bestFis;
      return a.athlete.id.localeCompare(b.athlete.id);
    });

    // Exact Day-1 bands on full 5,000-skier world; proportional fallback on tiny test rosters
    const isFullWorld = scored.length >= 1800;
    const wcCut = isFullWorld ? 180 : Math.max(1, Math.round(scored.length * 0.072));
    const ecCut = isFullWorld ? wcCut + 500 : wcCut + Math.max(1, Math.round(scored.length * 0.20));
    const fisCut = isFullWorld ? ecCut + 900 : ecCut + Math.max(1, Math.round(scored.length * 0.36));

    for (let i = 0; i < scored.length; i++) {
      const { athlete, wcsl } = scored[i];
      if (i < wcCut || wcsl >= 25) athlete.tier = 'wc';
      else if (i < ecCut) athlete.tier = 'ec';
      else if (i < fisCut) athlete.tier = 'fis';
      else athlete.tier = 'entry';

      if (!athlete.equipmentSlots) {
        athlete.equipmentSlots = { quiverIds: [], activeByDiscipline: { DH: null, SG: null, GS: null, SL: null }, skiTechTier: 'self_tuned' };
      }
      const tierGear = GEAR_TIER_BY_COMPETITIVE_TIER[athlete.tier] || 'used_club';
      athlete.equipmentSlots.gearTier = promoteGearTierHighWater(athlete.equipmentSlots.gearTier, tierGear);
    }
  }
}

function evaluateAiRetirement(athlete, registry, rand) {
  if (athlete.isPlayer || athlete.health?.retired) return null;
  const age = athlete.age ?? 22;
  if (age < 18) return null;

  const wcsl = registry ? getPublishedWcslOverall(registry, athlete.id) : 0;
  const bestFis = registry
    ? Math.min(...VALID_DISCIPLINES.map((d) => getPublishedFisPoints(registry, athlete.id, d)))
    : 120;
  const minWear = Math.min(
    athlete.health?.wear?.knees ?? 90,
    athlete.health?.wear?.back ?? 90,
    athlete.health?.wear?.head ?? 95
  );
  const severeInjury = Boolean(athlete.health?.injury?.active && (athlete.health.injury.recoveryDays || 0) >= 120);
  const tier = athlete.tier || 'entry';
  const trainability = athlete.intrinsic?.trainability ?? 62;
  const ambition = athlete.intrinsic?.careerDna?.ambition ?? 65;
  const ambitionMult = clamp(1.30 - (ambition / 100) * 0.65, 0.65, 1.25);

  if (age >= 41) return 'AGE_CAP';
  if (minWear <= 32 && age >= 27) return 'CHRONIC_WEAR';

  let retireProb = 0;

  // Realistic U19-U22 club/ENL college & career-transition attrition (protects EC/WC & blue-chip prospects)
  const isProtectedProspect = tier === 'wc' || tier === 'ec' || wcsl > 0 || bestFis <= 62 || trainability >= 82;
  if (age >= 18 && age <= 22 && !isProtectedProspect) {
    if (age === 18 && tier === 'entry' && bestFis > 125 && trainability < 72) {
      retireProb += 0.08 * ambitionMult;
    } else if (age === 19 && tier === 'entry' && bestFis > 100 && trainability < 76) {
      retireProb += (bestFis > 135 ? 0.22 : 0.15) * ambitionMult;
    } else if (age === 20 && (tier === 'entry' || bestFis > 95) && trainability < 79) {
      retireProb += (bestFis > 125 ? 0.28 : 0.19) * ambitionMult;
    } else if (age === 21 && (tier === 'entry' || bestFis > 85)) {
      retireProb += (bestFis > 115 ? 0.32 : 0.22) * ambitionMult;
    } else if (age === 22 && (tier === 'entry' || bestFis > 78)) {
      retireProb += (bestFis > 105 ? 0.34 : 0.24) * ambitionMult;
    }
  }

  // Mid-20s stagnation attrition if never broke through FIS/EC ranks
  if (age >= 23 && age <= 28 && bestFis > 85 && wcsl === 0) {
    retireProb += (0.18 + (age - 23) * 0.04) * ambitionMult;
  } else if (age >= 26 && age <= 30 && bestFis > 42 && wcsl === 0) {
    retireProb += (0.10 + (age - 26) * 0.03) * ambitionMult;
  }

  // Standard veteran curve
  if (age >= 29) {
    const starRetention = wcsl >= 250 ? 0.45 : (wcsl >= 60 ? 0.65 : 1.0);
    retireProb += (0.04 + Math.pow(Math.max(0, age - 28), 1.65) * 0.018) * starRetention;
  }

  if (minWear < 55) retireProb += 0.14;
  if (severeInjury && age >= 28) retireProb += 0.30;

  if (rand() < clamp(retireProb, 0, 0.95)) {
    if (severeInjury || minWear < 50) return 'INJURY_WEAR';
    if (age >= 32) return 'VETERAN_RETIREMENT';
    return 'CAREER_TRANSITION';
  }
  return null;
}

/**
 * Captures end-of-season archive snapshot (Crystal Globes, COC winners, player summary).
 */
export function buildSeasonArchive(state, completedSeasonYear) {
  const registry = state.fisRegistry;
  const athleteById = new Map((state.athletes || []).map((a) => [a.id, a]));
  const player = athleteById.get(state.playerId) || null;
  const wcGlobes = { M: {}, W: {} };
  const cocTitles = { M: {}, W: {} };
  const cocDisciplineTitles = { M: {}, W: {} };

  const packWinner = (row) => {
    if (!row || !row.athleteId || !(Number(row.points) > 0)) return null;
    const ath = athleteById.get(row.athleteId);
    return {
      athleteId: row.athleteId,
      name: row.name || ath?.name || row.athleteId,
      nationality: row.nationality || ath?.nationality || 'FIS',
      points: Math.round(Number(row.points) || 0),
    };
  };

  for (const g of ['M', 'W']) {
    for (const disc of ['overall', ...VALID_DISCIPLINES]) {
      const rawWc = getWcStandings(registry, g, disc);
      const table = Array.isArray(rawWc) ? rawWc : (rawWc?.standings || rawWc?.rows || []);
      wcGlobes[g][disc] = packWinner(table[0]);
    }
    for (const tour of COC_TOURS) {
      const rawCoc = getCocStandings(registry, tour, g, 'overall');
      const table = Array.isArray(rawCoc) ? rawCoc : (rawCoc?.standings || rawCoc?.rows || []);
      cocTitles[g][tour] = packWinner(table[0]);

      cocDisciplineTitles[g][tour] = {};
      for (const disc of VALID_DISCIPLINES) {
        const rawDisc = getCocStandings(registry, tour, g, disc);
        const dTable = Array.isArray(rawDisc) ? rawDisc : (rawDisc?.standings || rawDisc?.rows || []);
        cocDisciplineTitles[g][tour][disc] = packWinner(dTable[0]);
      }
    }
  }

  const playerFis = {};
  if (player) {
    for (const d of VALID_DISCIPLINES) {
      playerFis[d] = getPublishedFisPoints(registry, player.id, d);
    }
  }

  return {
    seasonYear: completedSeasonYear,
    seasonLabel: `${completedSeasonYear}/${String(completedSeasonYear + 1).slice(-2)}`,
    championship: state.calendar?.championship || null,
    wcGlobes,
    cocTitles,
    cocDisciplineTitles,
    playerSnapshot: player ? {
      age: player.age,
      tier: player.tier,
      fundingTier: player.finances?.fundingTier,
      balanceEur: player.finances?.balanceEur,
      wcslOverall: getPublishedWcslOverall(registry, player.id),
      fisPoints: playerFis,
      seasonStats: { ...(state.currentSeasonStats || {}) },
    } : null,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Phase 1: Season Wrap, Base List Rollover, Squad Offers, Aging & Rookie Intake
// ─────────────────────────────────────────────────────────────────────────────

export function runOffSeasonPhase1(state, {
  targetActiveRosterSize = null,
  seed = null,
} = {}) {
  const completedSeasonYear = state.seasonYear;
  const nextSeasonYear = completedSeasonYear + 1;
  const rand = createRng(`${seed || state.seed}:off1:${nextSeasonYear}`);
  const player = state.athletes.find((a) => a.id === state.playerId);

  // 1. Archive completed season standings & trophies
  const archive = buildSeasonArchive(state, completedSeasonYear);
  state.seasonArchives.push(archive);

  // Credit WC Crystal Globes to ALL winning athletes (AI + Player)
  for (const g of ["M", "W"]) {
    const gGlobes = archive.wcGlobes?.[g] || {};
    for (const [disc, winner] of Object.entries(gGlobes)) {
      if (!winner?.athleteId) continue;
      const ath = state.athletes.find((a) => a.id === winner.athleteId);
      if (!ath) continue;
      const cs = ensureAthleteCareerStats(ath, state.fisRegistry);
      cs.globesWon.push({ seasonYear: completedSeasonYear, discipline: disc });
      if (ath.id === state.playerId && state.careerStats) {
        state.careerStats.globesWon.push({ seasonYear: completedSeasonYear, discipline: disc });
      }
    }
  }

  // Credit tour-specific COC Overall & Discipline titles to ALL winning athletes (AI + Player)
  const athleteMap = new Map(state.athletes.map((a) => [a.id, a]));
  const creditCocTitle = (winner, tour, discipline) => {
    if (!winner?.athleteId || !(Number(winner.points) > 0)) return;
    const ath = athleteMap.get(winner.athleteId);
    if (!ath) return;
    const cs = ensureAthleteCareerStats(ath, state.fisRegistry);
    const entry = {
      seasonYear: completedSeasonYear,
      tour,
      discipline,
      points: Math.round(Number(winner.points) || 0),
    };
    cs.cocTitles.push(entry);
    if (ath.id === state.playerId && state.careerStats) {
      if (!Array.isArray(state.careerStats.cocTitles)) state.careerStats.cocTitles = [];
      state.careerStats.cocTitles.push({ ...entry });
    }
  };

  for (const g of ["M", "W"]) {
    const gOverall = archive.cocTitles?.[g] || {};
    for (const [tour, winner] of Object.entries(gOverall)) {
      creditCocTitle(winner, tour, "overall");
    }
    const gDiscByTour = archive.cocDisciplineTitles?.[g] || {};
    for (const [tour, discMap] of Object.entries(gDiscByTour)) {
      for (const [disc, winner] of Object.entries(discMap || {})) {
        creditCocTitle(winner, tour, disc);
      }
    }
  }

  // 2. Roll over FIS Base List (Apr 16 – May 15 window -> May 1 official rollover)
  const rolloverDate = `${nextSeasonYear}-05-01`;
  const rolloverSummary = rolloverBaseList(state.fisRegistry, rolloverDate, {
    nextSeasonYear,
    athletes: state.athletes,
  });
  syncBestFisForAllAthletes(state);

  // 3. Review expiring sponsors & generate new 3-slot offers for open slots
  const sponsorReview = reviewSeasonEndSponsors(state.economy, player, { completedSeasonYear });
  state.pendingSponsorOffers = generateSponsorOffers(player, state.fisRegistry, {
    seasonYear: nextSeasonYear,
    seed: `${state.seed}:sp:${nextSeasonYear}`,
  });

  // 4. Rebalance per-gender rank bands & preserve earned gear, then run biology + retirements
  rebalanceCompetitiveTierBands(state.athletes, state.fisRegistry);

  const baselineTarget = targetActiveRosterSize || state.targetRosterSize || state.athletes.length;
  const retiredThisOffSeason = [];
  const activeSurvivors = [];

  for (const athlete of state.athletes) {
    if (athlete.health?.retired) continue;

    progressAthleteAnnualBiology(athlete, state.fisRegistry, rand);

    const retireReason = evaluateAiRetirement(athlete, state.fisRegistry, rand);
    if (retireReason) {
      athlete.health.retired = true;
      athlete.health.retirementReason = retireReason;
      athlete.health.retirementSeason = completedSeasonYear;
      const wcsl = getPublishedWcslOverall(state.fisRegistry, athlete.id);
      const cs = ensureAthleteCareerStats(athlete, state.fisRegistry);
      removeAthleteFromRegistry(state.fisRegistry, athlete.id);
      retiredThisOffSeason.push({
        id: athlete.id,
        name: athlete.name,
        gender: athlete.gender,
        nationality: athlete.nationality,
        age: athlete.age,
        reason: retireReason,
        finalWcsl: wcsl,
      });
      const seniorMedals = (cs.medals || []).filter((m) =>
        m && (m.category === 'OWG' || m.category === 'WSC')
      );
      const owgMedals = seniorMedals.filter((m) => m.category === 'OWG').length;
      const wscGolds = seniorMedals.filter((m) => m.category === 'WSC' && m.medal === 'GOLD').length;
      const isHofWorthy = (
        (cs.globesWon?.length || 0) >= 1 ||
        owgMedals >= 1 ||
        wscGolds >= 1 ||
        seniorMedals.length >= 2 ||
        (cs.wcWins || 0) >= 5 ||
        (cs.wcPodiums || 0) >= 15 ||
        ((cs.wcWins || 0) >= 1 && (cs.wcPodiums || 0) >= 8)
      );
      if (isHofWorthy) {
        state.hallOfFame.push({
          id: athlete.id,
          name: athlete.name,
          gender: athlete.gender,
          nationality: athlete.nationality,
          retiredSeason: completedSeasonYear,
          retirementReason: retireReason,
          age: athlete.age,
          finalWcsl: wcsl,
          tier: athlete.tier || 'wc',
          club: athlete.club || null,
          careerStats: structuredClone(cs),
          profileSnapshot: {
            nature: athlete.nature ?? null,
            natureTier: athlete.natureTier ?? null,
            agingCurve: athlete.agingCurve ?? null,
            body: athlete.body ? structuredClone(athlete.body) : null,
            intrinsic: athlete.intrinsic ? structuredClone(athlete.intrinsic) : null,
            extrinsic: athlete.extrinsic ? structuredClone(athlete.extrinsic) : null,
            careerDna: athlete.careerDna ? structuredClone(athlete.careerDna) : null,
            disciplineRatings: athlete.disciplineRatings ? structuredClone(athlete.disciplineRatings) : null,
            scoutingIntel: athlete.scoutingIntel ? structuredClone(athlete.scoutingIntel) : null,
          },
        });
      }
    } else {
      activeSurvivors.push(athlete);
    }
  }

  // 5. Generate new 16–18yo Rookie Class to hold exact roster equilibrium (e.g. 2501 + 2500 = 5001)
  const deficit = Math.max(0, baselineTarget - activeSurvivors.length);
  const rookiesAdded = [];

  if (deficit > 0) {
    const activeMenCount = activeSurvivors.filter((a) => a.gender === "M").length;
    const activeWomenCount = activeSurvivors.filter((a) => a.gender === "W").length;

    const aiTarget = Math.max(0, baselineTarget - (player ? 1 : 0));
    const otherTarget = Math.floor(aiTarget / 2);
    const playerGenderTarget = baselineTarget - otherTarget;
    const targetM = player?.gender === "W" ? otherTarget : playerGenderTarget;
    const targetW = player?.gender === "W" ? playerGenderTarget : otherTarget;

    let menNeeded = Math.max(0, targetM - activeMenCount);
    let womenNeeded = Math.max(0, targetW - activeWomenCount);

    const hasM = activeMenCount > 0 || player?.gender === "M";
    const hasW = activeWomenCount > 0 || player?.gender === "W";
    if (!hasW) {
      menNeeded = deficit;
      womenNeeded = 0;
    } else if (!hasM) {
      womenNeeded = deficit;
      menNeeded = 0;
    } else {
      if (menNeeded + womenNeeded > deficit) {
        const over = (menNeeded + womenNeeded) - deficit;
        const trimW = Math.min(womenNeeded, Math.ceil(over / 2));
        womenNeeded -= trimW;
        menNeeded = Math.max(0, menNeeded - (over - trimW));
      }
      if (menNeeded + womenNeeded < deficit) {
        const extra = deficit - (menNeeded + womenNeeded);
        menNeeded += Math.floor(extra / 2);
        womenNeeded += Math.ceil(extra / 2);
      }
    }

    // Preserve Day-1 global 87-nation distribution (with a small floor so emerging nations never go extinct)
    if (!Array.isArray(state.baselineNationWeights) || state.baselineNationWeights.length === 0) {
      const natCounts = new Map();
      for (const a of state.athletes) {
        if (!a || a.isPlayer || !a.nationality) continue;
        if (String(a.id || '').startsWith('rookie_')) continue;
        natCounts.set(a.nationality, (natCounts.get(a.nationality) || 0) + 1);
      }
      if (natCounts.size >= 15) {
        state.baselineNationWeights = [...natCounts.entries()]
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
          .map(([code, cnt]) => [code, Math.max(1.25, cnt)]);
      }
    }
    const rookieNationWeights = Array.isArray(state.baselineNationWeights) && state.baselineNationWeights.length > 0
      ? state.baselineNationWeights
      : null;

    if (menNeeded > 0) {
      const mClass = generateRookieClass({
        seed: `${state.seed}:rookies:M:${nextSeasonYear}`,
        count: menNeeded,
        seasonYear: nextSeasonYear,
        gender: "M",
        nationWeights: rookieNationWeights,
      });
      rookiesAdded.push(...(Array.isArray(mClass) ? mClass : (mClass?.rookies || mClass?.athletes || [])));
    }
    if (womenNeeded > 0) {
      const wClass = generateRookieClass({
        seed: `${state.seed}:rookies:W:${nextSeasonYear}`,
        count: womenNeeded,
        seasonYear: nextSeasonYear,
        gender: "W",
        nationWeights: rookieNationWeights,
      });
      rookiesAdded.push(...(Array.isArray(wClass) ? wClass : (wClass?.rookies || wClass?.athletes || [])));
    }

    for (const rookie of rookiesAdded) {
      if (!rookie.equipmentSlots) {
        rookie.equipmentSlots = { quiverIds: [], activeByDiscipline: { DH: null, SG: null, GS: null, SL: null }, skiTechTier: "self_tuned", gearTier: "used_club" };
      } else {
        rookie.equipmentSlots.gearTier = GEAR_TIER_BY_COMPETITIVE_TIER[rookie.tier] || "used_club";
      }
      activeSurvivors.push(rookie);
      registerAthleteInRegistry(state.fisRegistry, rookie, rolloverDate);
      ensureAthleteCareerStats(rookie, state.fisRegistry);
    }
  }

  state.athletes = activeSurvivors;

  // 6. National Squad Assignments (AI auto-applied; Player gets a decision offer)
  const squadResult = assignNationalSquads(state.athletes, state.fisRegistry, {
    seasonYear: nextSeasonYear,
    playerId: state.playerId,
    applyToAi: true,
  });
  const rawSquadOffer = squadResult?.playerOffer || squadResult?.offersByAthleteId?.[state.playerId] || null;
  state.playerSquadStatus = squadResult?.playerSquadStatus || rawSquadOffer || null;
  state.pendingSquadOffer = isActionableSquadOffer(rawSquadOffer) ? rawSquadOffer : null;

  // Keep player funding tier synced on May 1 settlement
  settleMonthlyFinances(state.economy, player, { date: rolloverDate, registry: state.fisRegistry });

  state.currentDate = `${nextSeasonYear}-05-15`;
  state.phase = "OFF_SEASON_PHASE_2";

  return {
    phase: "OFF_SEASON_PHASE_1",
    completedSeasonYear,
    nextSeasonYear,
    archive,
    rolloverSummary,
    sponsorReview,
    retiredCount: retiredThisOffSeason.length,
    rookiesAddedCount: rookiesAdded.length,
    activeRosterCount: state.athletes.length,
    pendingSquadOffer: state.pendingSquadOffer,
    pendingSponsorOffers: state.pendingSponsorOffers,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Phase 2: Dryland & Physical Block (May 16 – Jul 31)
// ─────────────────────────────────────────────────────────────────────────────

export function runOffSeasonPhase2(state, {
  focus = 'balanced',
} = {}) {
  const nextSeasonYear = state.seasonYear + 1;
  const resolvedFocus = DRYLAND_FOCUSES.includes(focus) ? focus : 'balanced';
  const player = state.athletes.find((a) => a.id === state.playerId);

  const ceilings = computeExtrinsicCeilings(player.intrinsic || {}, player.gender || 'M');
  const workEthic = player.intrinsic?.careerDna?.workEthic ?? 65;
  const trainability = player.intrinsic?.trainability ?? 65;
  const age = player.age ?? 20;
  const youthMult = age <= 21 ? 1.30 : (age <= 26 ? 1.05 : (age <= 31 ? 0.85 : 0.65));
  const scale = (0.75 + (workEthic / 100) * 0.35) * (0.78 + (trainability / 100) * 0.32) * youthMult;

  const focusWeights = {
    balanced: { legStrength: 1.0, coreStability: 1.0, stamina: 1.0, quickFeetRhythm: 0.9, recoverySave: 0.9, wearHeal: 5.5 },
    strength_power: { legStrength: 1.7, coreStability: 1.4, jumpTerrainTech: 1.1, stamina: 0.7, wearHeal: 3.5 },
    aerobic_base: { stamina: 1.8, consistency: 1.0, coreStability: 1.0, recoverySave: 0.8, wearHeal: 5.0 },
    agility_tech: { quickFeetRhythm: 1.7, recoverySave: 1.4, carvingEdgeFeel: 1.0, courseLineIQ: 0.9, wearHeal: 4.5 },
    rehab_longevity: { coreStability: 0.9, stamina: 0.8, recoverySave: 1.1, wearHeal: 12.0 },
  }[resolvedFocus];

  const statDeltas = {};
  for (const [key, weight] of Object.entries(focusWeights)) {
    if (key === 'wearHeal') continue;
    if (!player.extrinsic || typeof player.extrinsic[key] !== 'number') continue;
    const ceil = ceilings?.[key] ?? 96;
    const cur = player.extrinsic[key];
    if (cur >= ceil) continue;
    const delta = round2(Math.min(ceil - cur, 1.85 * weight * scale * Math.max(0.15, (ceil - cur) / 35)));
    player.extrinsic[key] = round2(clamp(cur + delta, 10, ceil));
    if (delta > 0) statDeltas[key] = delta;
  }

  // 76 days of off-season healing for active injuries (extra speed on rehab_longevity)
  const healDays = resolvedFocus === 'rehab_longevity' ? 115 : 76;
  for (const a of state.athletes) {
    if (a.health?.injury?.active && (a.health.injury.recoveryDays || 0) > 0) {
      a.health.injury.recoveryDays = Math.max(0, a.health.injury.recoveryDays - (a.isPlayer ? healDays : 76));
      if (a.health.injury.recoveryDays === 0) {
        a.health.injury.active = null;
        a.health.injury.bodyPart = null;
        a.health.injury.severity = null;
      }
    }
  }

  // Wear recovery for player
  if (player.health?.wear) {
    const scars = player.health.permanentScars || {};
    for (const zone of HEALTH_WEAR_ZONES) {
      const cap = 100 - (scars[zone] || 0);
      player.health.wear[zone] = round2(Math.min(cap, (player.health.wear[zone] ?? cap) + focusWeights.wearHeal));
    }
  }

  if (player.condition) {
    player.condition.acuteFatigue = 8;
    player.condition.chronicLoad = 38;
    player.condition.sharpness = round2(clamp((player.condition.sharpness || 45) + 6, 30, 80));
    player.condition.form = round2(clamp((player.condition.form || 50) + 5, 35, 85));
    player.condition.crashYips = 0;
  }

  // Settle June & July monthly finances
  const juneSettlement = settleMonthlyFinances(state.economy, player, {
    date: `${nextSeasonYear}-06-01`,
    registry: state.fisRegistry,
  });
  const julySettlement = settleMonthlyFinances(state.economy, player, {
    date: `${nextSeasonYear}-07-01`,
    registry: state.fisRegistry,
  });

  state.currentDate = `${nextSeasonYear}-07-31`;
  state.phase = 'OFF_SEASON_PHASE_3';

  return {
    phase: 'OFF_SEASON_PHASE_2',
    focus: resolvedFocus,
    statDeltas,
    settlements: [juneSettlement, julySettlement],
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Phase 3: Southern Hemisphere Summer Snow (Aug 01 – Sep 15) — SAC & ANC
// ─────────────────────────────────────────────────────────────────────────────

export async function runOffSeasonPhase3(state, {
  campMode = "glacier_camp",
  venueLoader = loadVenue,
  simulateEventFn = null,
} = {}) {
  const nextSeasonYear = state.seasonYear + 1;
  const resolvedMode = PHASE3_CAMP_MODES.includes(campMode) ? campMode : "glacier_camp";
  const player = state.athletes.find((a) => a.id === state.playerId);
  const policy = getFundingPolicy(player?.finances?.fundingTier, player?.nationality);

  const phase3Events = state.calendar?.offSeasonPhase3Events || [];
  const playerTargetTour = resolvedMode === "sac_tour" ? "SAC" : (resolvedMode === "anc_tour" ? "ANC" : null);

  let campCostEur = 0;
  if (playerTargetTour) {
    const grossTravel = playerTargetTour === "SAC" ? 2400 : 2850;
    campCostEur = Math.round(grossTravel * (1 - clamp(policy.costCoveragePct || 0, 0, 1)));
    if (player?.finances) {
      player.finances.balanceEur = Math.round((player.finances.balanceEur || 0) - campCostEur);
    }
    state.travel.currentRegion = playerTargetTour === "SAC" ? "SOUTH_AMERICA" : "OCEANIA";
  } else {
    campCostEur = Math.round(900 * (1 - clamp(policy.costCoveragePct || 0, 0, 1)));
    if (player?.finances) {
      player.finances.balanceEur = Math.round((player.finances.balanceEur || 0) - campCostEur);
    }
    if (player?.condition) {
      player.condition.sharpness = round2(clamp((player.condition.sharpness || 50) + 12, 0, 100));
      player.condition.form = round2(clamp((player.condition.form || 50) + 6, 0, 100));
    }
  }

  const playerResults = [];
  let simulatedEventsCount = 0;

  for (const evt of phase3Events) {
    if (state.completedEventIds.includes(evt.id)) continue;

    const includePlayer = Boolean(
      playerTargetTour &&
      evt.tour === playerTargetTour &&
      evt.gender === player?.gender &&
      !(player?.health?.injury?.active && (player.health.injury.recoveryDays || 0) > 0)
    );

    let outcome = null;
    if (typeof simulateEventFn === "function") {
      outcome = await simulateEventFn(state, evt, { includePlayer });
    } else {
      const genderAthletes = state.athletes.filter((a) => !a.health?.retired && a.gender === evt.gender);
      const injuredIds = genderAthletes
        .filter((a) => a.health?.injury?.active && (a.health.injury.recoveryDays || 0) > 0)
        .map((a) => a.id);

      const sel = selectRaceStartField({
        athletes: genderAthletes,
        registry: state.fisRegistry,
        category: evt.category,
        discipline: evt.discipline,
        gender: evt.gender,
        tour: evt.tour,
        hostCountry: evt.country,
        seasonYear: nextSeasonYear,
        isFinals: false,
        includePlayerId: includePlayer ? player.id : null,
        excludeAthleteIds: injuredIds,
      });
      const field = extractFieldArray(sel);
      if (includePlayer && player && !injuredIds.includes(player.id) && !field.some((a) => a.id === player.id)) {
        field.push(player);
      }
      if (field.length >= 3) {
        const venueJson = await venueLoader(evt.venueId);
        const solved = solveMacroRace({
          venueJson,
          courseId: evt.courseId,
          discipline: evt.discipline,
          tier: evt.homologationTier || "EC",
          athletes: field,
          playerAthleteId: includePlayer ? player.id : null,
          seed: `${state.seed}:${evt.id}`,
          isNightRace: Boolean(evt.nightRace),
          run2Format: evt.run2Format || "STANDARD_30",
        });
        const standings = normalizeStandingRows(extractStandingsArray(solved), solved);
        recordRaceResults(state.fisRegistry, {
          raceId: evt.id,
          date: evt.date,
          discipline: evt.discipline,
          gender: evt.gender,
          category: evt.category,
          isFinals: false,
          tour: evt.tour,
          standings,
          seasonYear: nextSeasonYear,
        });
        recordStandingsCareerStats(state, evt, standings, {
          seasonYear: nextSeasonYear,
          updateCurrentSeasonStats: false,
        });
        outcome = { eventId: evt.id, standings };
      }
      state.completedEventIds.push(evt.id);
    }

    simulatedEventsCount++;
    if (includePlayer && outcome?.standings) {
      const pRow = outcome.standings.find((r) => r.athleteId === player.id);
      if (pRow) {
        playerResults.push({
          eventId: evt.id,
          name: evt.name,
          date: evt.date,
          tour: evt.tour,
          discipline: evt.discipline,
          rank: pRow.rank,
          status: pRow.status,
        });
      }
    }
  }

  const augSettlement = settleMonthlyFinances(state.economy, player, {
    date: `${nextSeasonYear}-08-01`,
    registry: state.fisRegistry,
  });
  publishWeeklyList(state.fisRegistry, `${nextSeasonYear}-09-10`, { athletes: state.athletes });
  syncBestFisForAllAthletes(state);

  state.travel.currentRegion = "ALPS";
  state.currentDate = `${nextSeasonYear}-09-15`;
  state.phase = "OFF_SEASON_PHASE_4";

  return {
    phase: "OFF_SEASON_PHASE_3",
    campMode: resolvedMode,
    campCostEur,
    simulatedEventsCount,
    playerResults,
    settlements: [augSettlement],
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Phase 4: Pre-Season Launch (Sep 16 – Sep 30 -> Oct 1 Season Launch)
// ─────────────────────────────────────────────────────────────────────────────

export function runOffSeasonPhase4(state, {
  venueIndex,
  goPrivateer = false,
  autoSignBestSponsors = false,
} = {}) {
  const nextSeasonYear = state.seasonYear + 1;
  const player = state.athletes.find((a) => a.id === state.playerId);

  // 1. Apply pending National Squad offer if player hasn't decided yet
  if (state.pendingSquadOffer && player) {
    applyPlayerSquadDecision(player, state.pendingSquadOffer, { goPrivateer });
    state.pendingSquadOffer = null;
  }

  // 2. Optionally auto-fill empty sponsor slots (used in fast-forward / sim tests)
  if (autoSignBestSponsors && state.pendingSponsorOffers?.offersBySlot && player) {
    for (const [slot, offers] of Object.entries(state.pendingSponsorOffers.offersBySlot)) {
      if (!state.economy.sponsorSlots[slot] && offers?.length) {
        state.economy.sponsorSlots[slot] = { ...offers[0] };
      }
    }
  }
  resolveEffectiveGearTier(state.economy, player);

  // 3. Settle September monthly finances
  const sepSettlement = settleMonthlyFinances(state.economy, player, {
    date: `${nextSeasonYear}-09-01`,
    registry: state.fisRegistry,
  });

  // 4. Advance season year & build fresh season calendar
  state.seasonYear = nextSeasonYear;
  state.economy.seasonYear = nextSeasonYear;
  state.calendar = generateSeasonCalendar(venueIndex, {
    seasonYear: nextSeasonYear,
    seed: `${state.seed}:cal:${nextSeasonYear}`,
  });

  // 5. Publish Oct 1 pre-season FIS list & sync to athletes
  const launchDate = state.calendar.seasonStartDate || `${nextSeasonYear}-10-01`;
  publishWeeklyList(state.fisRegistry, launchDate, { athletes: state.athletes });
  syncPublishedListToAthletes(state.fisRegistry, state.athletes);

  // 6. Reset per-season trackers
  state.currentDate = launchDate;
  state.phase = 'IN_SEASON';
  state.completedEventIds = [];
  state.raceResultsByEventId = {};
  state.publishedListDates = [launchDate];
  state.olympicDelegationsByGender = {};
  state.playerSchedule = {
    enteredEventIds: [],
    completedPlayerEvents: [],
  };
  state.currentSeasonStats = createEmptySeasonStats();
  state.travel = {
    currentRegion: 'ALPS',
    targetRegion: 'ALPS',
    travelDaysRemaining: 0,
    jetLagDays: 0,
  };

  return {
    phase: 'OFF_SEASON_PHASE_4',
    launchedSeasonYear: nextSeasonYear,
    seasonLabel: state.calendar.seasonLabel,
    launchDate,
    championship: state.calendar.championship,
    effectiveGearTier: resolveEffectiveGearTier(state.economy, player),
    settlements: [sepSettlement],
  };
}

/**
 * Convenience helper to execute all 4 Off-Season phases end-to-end
 * (used by fast-forward SEASON_END and multi-season simulation tests).
 */
export async function runCompleteOffSeason(state, {
  venueIndex,
  venueLoader = loadVenue,
  drylandFocus = 'balanced',
  campMode = 'glacier_camp',
  goPrivateer = false,
  autoSignBestSponsors = true,
  simulateEventFn = null,
} = {}) {
  const p1 = runOffSeasonPhase1(state);
  const p2 = runOffSeasonPhase2(state, { focus: drylandFocus });
  const p3 = await runOffSeasonPhase3(state, { campMode, venueLoader, simulateEventFn });
  const p4 = runOffSeasonPhase4(state, { venueIndex, goPrivateer, autoSignBestSponsors });
  return { p1, p2, p3, p4 };
}
