/**
 * Hands-On Daily Action Loop (7 Action Cards), Travel / Jet-Lag System,
 * Recovery, Injury Rehab & Fog-of-War Scouting Progression.
 *
 * Pure headless ES Module (zero DOM dependencies).
 */

import {
  computeExtrinsicCeilings,
  revealScoutingIntel,
  HEALTH_WEAR_ZONES,
} from '../models/athlete.js';
import { diffDaysIso } from './fisRegistry.js';

export const ACTION_IDS = Object.freeze([
  'active_rest',
  'on_snow',
  'gym_dryland',
  'film_mental',
  'ski_testing',
  'physio_rehab',
  'sponsor_media',
]);

export const TRAVEL_ALLOWED_ACTIONS = Object.freeze(['active_rest', 'film_mental']);
export const SPONSOR_MEDIA_COOLDOWN_DAYS = 14;

/**
 * Single source of truth for daily action workloads & overnight baseline recovery.
 * Consumed by applyDailyBaselineTick(), executeDailyAction(), and getDailyActionPreview().
 */
export const DAILY_ACTION_TUNING = Object.freeze({
  sleepRecoveryNormal: 5.0,
  sleepRecoveryJetLag: 2.5,
  illnessSleepMult: 0.55,
  chronicDecayMult: 0.985,
  active_rest: Object.freeze({
    fatigueDelta: -9.0,    // Net w/ normal sleep: -14.0%
    chronicDelta: -2.0,
    moraleDelta: 2.5,
    wearHeal: 0.35,
  }),
  on_snow: Object.freeze({
    fatigueDelta: 12.0,    // Net w/ normal sleep: +7.0%
    chronicDelta: 3.4,
    sharpnessDelta: 4.5,
    formDelta: 2.2,
    kneeWearDelta: -0.18,
    backWearDelta: -0.10,
  }),
  gym_dryland: Object.freeze({
    fatigueDelta: 10.5,    // Net w/ normal sleep: +5.5%
    chronicDelta: 4.2,
    sharpnessDelta: -0.8,
    moraleDelta: 0.6,
  }),
  film_mental: Object.freeze({
    fatigueDelta: 1.5,     // Net w/ normal sleep: -3.5% (light off-feet recovery only)
    chronicDelta: 0.0,
    moraleDelta: 3.0,
  }),
  ski_testing: Object.freeze({
    fatigueDelta: 7.5,     // Net w/ normal sleep: +2.5% (light on-snow test laps)
    chronicDelta: 1.4,
    sharpnessDelta: 3.2,
    formDelta: 1.8,
    prepDelta: 1,
    prepCap: 2,
  }),
  physio_rehab: Object.freeze({
    fatigueDelta: -6.0,    // Net w/ normal sleep: -11.0%
    chronicDelta: 0.0,
    moraleDelta: 1.5,
    wearHeal: 1.4,
  }),
  sponsor_media: Object.freeze({
    fatigueDelta: 7.0,     // Net w/ normal sleep: +2.0%
    chronicDelta: 0.0,
    sharpnessDelta: -1.5,
    moraleDelta: 1.0,
    satisfactionDelta: 12,
  }),
});

export const ACTION_CATALOG = Object.freeze({
  active_rest: Object.freeze({
    id: 'active_rest',
    label: 'Active Rest',
    allowedDuringTravel: true,
    allowedWhileInjured: true,
    baseCostEur: 0,
    description: 'Deep recovery from acute fatigue, light mobility, and morale restoration.',
  }),
  on_snow: Object.freeze({
    id: 'on_snow',
    label: 'On-Snow Session',
    allowedDuringTravel: false,
    allowedWhileInjured: false,
    requiresDiscipline: true,
    baseCostEur: 140,
    description: 'Focused gate training in SL, GS, SG, or DH; sharpens race form and discipline craft.',
  }),
  gym_dryland: Object.freeze({
    id: 'gym_dryland',
    label: 'Gym & Dryland',
    allowedDuringTravel: false,
    allowedWhileInjured: false,
    baseCostEur: 45,
    description: 'Builds leg strength, core stability, aerobic stamina, and athletic ceiling.',
  }),
  film_mental: Object.freeze({
    id: 'film_mental',
    label: 'Film & Mental Prep',
    allowedDuringTravel: true,
    allowedWhileInjured: true,
    baseCostEur: 30,
    description: 'Clears crashYips, sharpens course-line IQ, and boosts Fog-of-War rival scouting.',
  }),
  ski_testing: Object.freeze({
    id: 'ski_testing',
    label: 'Ski Testing & Tuning',
    allowedDuringTravel: false,
    allowedWhileInjured: true,
    baseCostEur: 95,
    description: 'Dial in race-day setup with your ski tech, bank setup prep, and refine edge feel & glide.',
  }),
  physio_rehab: Object.freeze({
    id: 'physio_rehab',
    label: 'Physio & Rehab',
    allowedDuringTravel: false,
    allowedWhileInjured: true,
    baseCostEur: 120,
    description: '2x injury recovery speed and active protection/recovery across all 4 wear zones.',
  }),
  sponsor_media: Object.freeze({
    id: 'sponsor_media',
    label: 'Sponsor & Media Day',
    allowedDuringTravel: false,
    allowedWhileInjured: true,
    cooldownDays: SPONSOR_MEDIA_COOLDOWN_DAYS,
    baseCostEur: 0,
    description: 'Fulfill sponsor media obligations, boost sponsor satisfaction, and earn appearance cash (14-day cooldown).',
  }),
});

/** Macro-region -> Continent grouping for travel days & jet-lag calculation. */
export const MACRO_REGION_CONTINENT = Object.freeze({
  ALPS: 'EUROPE',
  SCANDINAVIA: 'EUROPE',
  EASTERN_EUROPE: 'EUROPE',
  PYRENEES: 'EUROPE',
  BALKANS: 'EUROPE',
  SOUTHERN_EUROPE: 'EUROPE',
  WESTERN_EUROPE: 'EUROPE',
  CAUCASUS: 'EUROPE',
  BRITISH_ISLES: 'EUROPE',
  NORTH_AMERICA: 'NORTH_AMERICA',
  EAST_ASIA: 'ASIA',
  CENTRAL_ASIA: 'ASIA',
  ASIA: 'ASIA',
  SOUTH_AMERICA: 'SOUTH_AMERICA',
  OCEANIA: 'OCEANIA',
});

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function round2(v) {
  return Math.round((Number(v) + Number.EPSILON) * 100) / 100;
}

export function getContinentForRegion(macroRegion) {
  const key = String(macroRegion || 'ALPS').trim().toUpperCase();
  return MACRO_REGION_CONTINENT[key] || 'EUROPE';
}

/**
 * Computes travel days, jet-lag duration, and gross travel cost between two macro-regions.
 * - Same macro-region: 0 travel days, 0 jet lag.
 * - Same continent (different macro-region): 1 travel day (light transit), 0 jet lag.
 * - Inter-continent hop: 1–2 travel days (restricted to Rest / Film) + jet-lag recovery window.
 */
export function computeTravelPlan(fromRegion = 'ALPS', toRegion = 'ALPS') {
  const src = String(fromRegion || 'ALPS').trim().toUpperCase();
  const dst = String(toRegion || 'ALPS').trim().toUpperCase();
  if (src === dst) {
    return {
      fromRegion: src,
      toRegion: dst,
      interContinental: false,
      travelDays: 0,
      jetLagDays: 0,
      grossCostEur: 120,
    };
  }

  const srcCont = getContinentForRegion(src);
  const dstCont = getContinentForRegion(dst);

  if (srcCont === dstCont) {
    return {
      fromRegion: src,
      toRegion: dst,
      interContinental: false,
      travelDays: 1,
      jetLagDays: 0,
      grossCostEur: 420,
    };
  }

  const pair = [srcCont, dstCont].sort().join(':');
  const isOneDayHop = pair === 'EUROPE:NORTH_AMERICA' || pair === 'NORTH_AMERICA:SOUTH_AMERICA';
  const travelDays = isOneDayHop ? 1 : 2;
  const jetLagDays = isOneDayHop ? 2 : 4;
  const grossCostEur = isOneDayHop ? 1350 : 2150;

  return {
    fromRegion: src,
    toRegion: dst,
    interContinental: true,
    travelDays,
    jetLagDays,
    grossCostEur,
  };
}

function ensureAthleteState(athlete) {
  if (!athlete.condition) {
    athlete.condition = { acuteFatigue: 10, chronicLoad: 30, sharpness: 50, form: 50, morale: 55, crashYips: 0 };
  }
  if (!athlete.health) {
    athlete.health = {
      wear: { knees: 95, back: 95, upperBody: 95, head: 98 },
      injury: { active: null, bodyPart: null, severity: null, recoveryDays: 0, history: [] },
      retired: false,
      retirementReason: null,
    };
  }
  if (!athlete.health.wear) {
    athlete.health.wear = { knees: 95, back: 95, upperBody: 95, head: 98 };
  }
  if (!athlete.health.injury) {
    athlete.health.injury = { active: null, bodyPart: null, severity: null, recoveryDays: 0, history: [] };
  }
  if (!athlete.health.permanentScars) {
    athlete.health.permanentScars = { knees: 0, back: 0, upperBody: 0, head: 0 };
  }
  if (!athlete.health.illness) {
    athlete.health.illness = { active: null, daysRemaining: 0, severity: 0 };
  }
  if (typeof athlete.condition.supercompBonus !== 'number') {
    athlete.condition.supercompBonus = 0;
  }
  if (typeof athlete.condition.momentumStreak !== 'number') {
    athlete.condition.momentumStreak = 0;
  }
}

function fastHash01(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

export function isAthleteInjured(athlete) {
  return Boolean(athlete?.health?.injury?.active && (athlete.health.injury.recoveryDays || 0) > 0);
}

export function isAthleteIll(athlete) {
  return Boolean(athlete?.health?.illness?.active && (athlete.health.illness.daysRemaining || 0) > 0);
}

/**
 * Symmetrical Racing-Hurt rule (Player & AI):
 * Minor non-head injuries (<= 10d recovery) may be masked for a race via painkillers,
 * carrying race-day pace/DNF penalties and post-race aggravation risk.
 * Head injuries (concussion protocol) are strictly blocked.
 */
export function canRaceHurt(athlete) {
  if (!isAthleteInjured(athlete)) return false;
  const inj = athlete.health.injury;
  if (inj.bodyPart === 'head') return false;
  return inj.severity === 'minor' && (inj.recoveryDays || 0) <= 10;
}

export function applyPainkillerRaceDecision(athlete, { eventId = null, date = null } = {}) {
  ensureAthleteState(athlete);
  if (!canRaceHurt(athlete)) return { applied: false };
  athlete.condition.painkillerActive = true;
  athlete.condition.painkillerMeta = { eventId, date };
  return { applied: true, bodyPart: athlete.health.injury.bodyPart };
}

/**
 * Returns which of the 7 action cards are currently legal on a given day,
 * along with human-readable disabled reasons for UI/AI consumers.
 */
export function getAvailableDailyActions(athlete, {
  currentDate,
  isTravelDay = false,
  lastSponsorMediaDate = null,
} = {}) {
  const injured = isAthleteInjured(athlete);
  const daysSinceMedia = lastSponsorMediaDate && currentDate
    ? diffDaysIso(lastSponsorMediaDate, currentDate)
    : 999;

  return ACTION_IDS.map((id) => {
    const spec = ACTION_CATALOG[id];
    let allowed = true;
    let reason = null;

    if (isTravelDay && !spec.allowedDuringTravel) {
      allowed = false;
      reason = 'Inter-continental travel day: only Active Rest or Film & Mental Prep allowed.';
    } else if (injured && !spec.allowedWhileInjured) {
      allowed = false;
      reason = `Unavailable while recovering from ${athlete.health.injury.bodyPart || 'injury'} (${athlete.health.injury.recoveryDays}d left).`;
    } else if (id === 'sponsor_media' && daysSinceMedia < SPONSOR_MEDIA_COOLDOWN_DAYS) {
      allowed = false;
      reason = `Sponsor & Media Day on cooldown (${SPONSOR_MEDIA_COOLDOWN_DAYS - daysSinceMedia}d remaining).`;
    }

    return {
      ...spec,
      allowed,
      reason,
    };
  });
}

/**
 * Applies natural end-of-day physiological tick (sleep recovery, injury countdown, jet lag decay).
 */
export function applyDailyBaselineTick(athlete, { jetLagDays = 0, dateIso = null, seed = 'career' } = {}) {
  ensureAthleteState(athlete);
  const c = athlete.condition;
  const ill = athlete.health.illness;
  const illBefore = Boolean(ill?.active && (ill.daysRemaining || 0) > 0);

  let sleepRecovery = jetLagDays > 0
    ? DAILY_ACTION_TUNING.sleepRecoveryJetLag
    : DAILY_ACTION_TUNING.sleepRecoveryNormal;
  if (illBefore) sleepRecovery *= DAILY_ACTION_TUNING.illnessSleepMult;
  c.acuteFatigue = round2(clamp(c.acuteFatigue - sleepRecovery, 0, 100));
  c.chronicLoad = round2(clamp(c.chronicLoad * DAILY_ACTION_TUNING.chronicDecayMult, 0, 100));

  if (jetLagDays > 0) {
    c.sharpness = round2(clamp(c.sharpness - 1.2, 0, 100));
  }

  // Supercompensation Taper Window (symmetrical Player & AI)
  const prevSupercomp = c.supercompBonus || 0;
  if (!illBefore && !isAthleteInjured(athlete) && c.chronicLoad >= 42 && c.chronicLoad <= 74 && c.acuteFatigue <= 22) {
    c.supercompBonus = round2(clamp(prevSupercomp + 0.16, 0, 1.0));
  } else if (c.acuteFatigue > 36 || c.chronicLoad < 36 || illBefore) {
    c.supercompBonus = round2(clamp(prevSupercomp - 0.22, 0, 1.0));
  } else {
    c.supercompBonus = round2(clamp(prevSupercomp - 0.05, 0, 1.0));
  }

  let healedToday = false;
  if (isAthleteInjured(athlete)) {
    athlete.health.injury.recoveryDays = Math.max(0, athlete.health.injury.recoveryDays - 1);
    if (athlete.health.injury.recoveryDays === 0) {
      athlete.health.injury.active = null;
      athlete.health.injury.bodyPart = null;
      athlete.health.injury.severity = null;
      c.painkillerActive = false;
      healedToday = true;
    }
  }

  // Winter Flu countdown / contraction (Nov–Mar, symmetrical Player & AI)
  let fluContracted = false;
  let fluRecovered = false;
  if (illBefore) {
    ill.daysRemaining = Math.max(0, ill.daysRemaining - 1);
    c.form = round2(clamp((c.form ?? 50) - 0.6, 0, 100));
    if (ill.daysRemaining === 0) {
      ill.active = null;
      ill.severity = 0;
      fluRecovered = true;
    }
  } else if (dateIso) {
    const month = Number(dateIso.slice(5, 7));
    const isWinter = month >= 11 || month <= 3;
    if (isWinter) {
      const overloadBoost = Math.max(0, c.chronicLoad - 62) * 0.00025 + Math.max(0, c.acuteFatigue - 55) * 0.00022;
      const travelBoost = jetLagDays > 0 ? 0.0030 : 0;
      const fluProb = clamp(0.0018 + overloadBoost + travelBoost, 0.001, 0.018);
      const r = fastHash01(`${seed}:flu:${dateIso}:${athlete.id}`);
      if (r < fluProb) {
        const r2 = fastHash01(`${seed}:flusev:${dateIso}:${athlete.id}`);
        ill.active = 'winter_flu';
        ill.daysRemaining = 2 + Math.floor(r2 * 4);
        ill.severity = round2(0.45 + r2 * 0.50);
        c.supercompBonus = 0;
        fluContracted = true;
      }
    }
  }

  return {
    healedToday,
    fluContracted,
    fluRecovered,
    remainingJetLagDays: Math.max(0, jetLagDays - 1),
  };
}

export function tickAiDailyCondition(athlete, { dateIso, seed = 'career', isPeaking = false } = {}) {
  if (!athlete || athlete.isPlayer || athlete.health?.retired) return null;
  ensureAthleteState(athlete);
  const c = athlete.condition;

  if (!isAthleteInjured(athlete) && !isAthleteIll(athlete)) {
    if (isPeaking) {
      c.sharpness = round2(clamp((c.sharpness ?? 60) + 0.3, 0, 100));
    } else if (c.acuteFatigue < 34 && c.chronicLoad < 56) {
      c.acuteFatigue = round2(clamp(c.acuteFatigue + 7.5, 0, 100));
      c.chronicLoad = round2(clamp(c.chronicLoad + 1.45, 0, 100));
      c.sharpness = round2(clamp((c.sharpness ?? 60) + 0.35, 0, 100));
    }
  }

  return applyDailyBaselineTick(athlete, { jetLagDays: 0, dateIso, seed });
}

function trainExtrinsicStat(athlete, key, baseGain, ceilings) {
  if (!athlete.extrinsic || typeof athlete.extrinsic[key] !== 'number') return 0;
  const ceiling = ceilings?.[key] ?? 96;
  const current = athlete.extrinsic[key];
  if (current >= ceiling) return 0;
  const headroom = Math.max(0.08, (ceiling - current) / 40);
  const delta = round2(Math.min(ceiling - current, baseGain * headroom));
  athlete.extrinsic[key] = round2(clamp(current + delta, 10, ceiling));
  return delta;
}

/**
 * Executes one of the 7 Daily Action Cards for an athlete.
 * Returns a detailed structured report (deltas, costs, cash earned, scouting gains, rehab days).
 */
export function executeDailyAction(athlete, {
  actionId = 'active_rest',
  discipline = 'GS',
  currentDate = '2026-10-15',
  isTravelDay = false,
  jetLagDays = 0,
  lastSponsorMediaDate = null,
  costCoveragePct = 0,
  scoutTargets = [],
  sponsorContext = null, // { activeSponsors, fedSponsorCutPct }
  applyBaselineTick = true,
} = {}) {
  ensureAthleteState(athlete);

  const avail = getAvailableDailyActions(athlete, { currentDate, isTravelDay, lastSponsorMediaDate });
  const chosenSpec = avail.find((a) => a.id === actionId);
  if (!chosenSpec) {
    throw new Error(`Unknown daily action: ${actionId}`);
  }
  if (!chosenSpec.allowed) {
    throw new Error(`Daily action "${actionId}" is not allowed today: ${chosenSpec.reason}`);
  }

  const c = athlete.condition;
  const workEthic = athlete.intrinsic?.careerDna?.workEthic ?? 65;
  const resilience = athlete.intrinsic?.careerDna?.mentalResilience ?? 65;
  const trainability = athlete.intrinsic?.trainability ?? 65;
  const ceilings = computeExtrinsicCeilings(athlete.intrinsic || {}, athlete.gender || 'M');
  const age = athlete.age ?? 22;
  const youthMult = age <= 20 ? 1.28 : (age <= 24 ? 1.08 : (age <= 29 ? 0.92 : 0.72));
  const effortMult = (0.75 + (workEthic / 100) * 0.35) * (0.78 + (trainability / 100) * 0.32) * youthMult;
  const jetLagPenalty = jetLagDays > 0 ? 0.72 : 1.0;

  const grossCostEur = chosenSpec.baseCostEur || 0;
  const playerCostEur = Math.round(grossCostEur * (1 - clamp(costCoveragePct, 0, 1)));
  let cashEarnedEur = 0;
  let extraInjuryHealDays = 0;
  let sponsorSatisfactionDelta = 0;
  let mediaDayExecuted = false;
  let equipmentPrepDelta = 0;
  const statDeltas = {};
  const scoutedIds = [];

  switch (actionId) {
    case 'active_rest': {
      const t = DAILY_ACTION_TUNING.active_rest;
      c.acuteFatigue = round2(clamp(c.acuteFatigue + t.fatigueDelta, 0, 100));
      c.chronicLoad = round2(clamp(c.chronicLoad + t.chronicDelta, 0, 100));
      c.morale = round2(clamp(c.morale + t.moraleDelta, 0, 100));
      c.form = round2(clamp(c.form + (c.acuteFatigue < 25 ? 1.0 : 0.3), 0, 100));
      for (const zone of HEALTH_WEAR_ZONES) {
        const cap = 100 - (athlete.health.permanentScars?.[zone] || 0);
        athlete.health.wear[zone] = round2(Math.min(cap, (athlete.health.wear[zone] ?? cap) + t.wearHeal));
      }
      break;
    }

    case 'on_snow': {
      const d = String(discipline || 'GS').toUpperCase();
      const craftKey = d.toLowerCase();
      const fatigueDrag = c.acuteFatigue > 70 ? 0.55 : (c.acuteFatigue > 50 ? 0.8 : 1.0);
      const gainScale = effortMult * fatigueDrag * jetLagPenalty;

      if (athlete.extrinsic?.disciplineCraft && typeof athlete.extrinsic.disciplineCraft[craftKey] === 'number') {
        const cur = athlete.extrinsic.disciplineCraft[craftKey];
        const ceil = 97;
        const delta = round2(Math.min(ceil - cur, 0.42 * gainScale * Math.max(0.15, (ceil - cur) / 35)));
        athlete.extrinsic.disciplineCraft[craftKey] = round2(clamp(cur + delta, 10, ceil));
        statDeltas[`craft.${craftKey}`] = delta;
      }

      const discStats = {
        SL: ['quickFeetRhythm', 'carvingEdgeFeel', 'iceGrip', 'recoverySave'],
        GS: ['carvingEdgeFeel', 'courseLineIQ', 'iceGrip', 'rutRoughHandling'],
        SG: ['glidingAero', 'courseLineIQ', 'jumpTerrainTech', 'carvingEdgeFeel'],
        DH: ['glidingAero', 'jumpTerrainTech', 'rutRoughHandling', 'raceComposure'],
      }[d] || ['carvingEdgeFeel', 'courseLineIQ'];

      for (const k of discStats) {
        const delta = trainExtrinsicStat(athlete, k, 0.24 * gainScale, ceilings);
        if (delta > 0) statDeltas[k] = delta;
      }

      const t = DAILY_ACTION_TUNING.on_snow;
      c.acuteFatigue = round2(clamp(c.acuteFatigue + t.fatigueDelta, 0, 100));
      c.chronicLoad = round2(clamp(c.chronicLoad + t.chronicDelta, 0, 100));
      c.sharpness = round2(clamp(c.sharpness + t.sharpnessDelta * jetLagPenalty, 0, 100));
      c.form = round2(clamp(c.form + t.formDelta * fatigueDrag, 0, 100));
      athlete.health.wear.knees = round2(clamp((athlete.health.wear.knees ?? 90) + t.kneeWearDelta, 25, 100));
      athlete.health.wear.back = round2(clamp((athlete.health.wear.back ?? 90) + t.backWearDelta, 25, 100));
      break;
    }

    case 'gym_dryland': {
      const fatigueDrag = c.acuteFatigue > 75 ? 0.55 : 1.0;
      const gainScale = effortMult * fatigueDrag * jetLagPenalty;
      for (const k of ['legStrength', 'coreStability', 'stamina', 'recoverySave']) {
        const delta = trainExtrinsicStat(athlete, k, 0.30 * gainScale, ceilings);
        if (delta > 0) statDeltas[k] = delta;
      }
      const t = DAILY_ACTION_TUNING.gym_dryland;
      c.acuteFatigue = round2(clamp(c.acuteFatigue + t.fatigueDelta, 0, 100));
      c.chronicLoad = round2(clamp(c.chronicLoad + t.chronicDelta, 0, 100));
      c.sharpness = round2(clamp(c.sharpness + t.sharpnessDelta, 0, 100));
      c.morale = round2(clamp(c.morale + t.moraleDelta, 0, 100));
      break;
    }

    case 'film_mental': {
      const yipsClear = round2(18 + (resilience / 100) * 12);
      const prevYips = c.crashYips || 0;
      c.crashYips = round2(Math.max(0, prevYips - yipsClear));
      statDeltas.crashYipsCleared = round2(prevYips - c.crashYips);

      for (const k of ['courseLineIQ', 'raceComposure', 'consistency']) {
        const delta = trainExtrinsicStat(athlete, k, 0.18 * effortMult, ceilings);
        if (delta > 0) statDeltas[k] = delta;
      }

      const t = DAILY_ACTION_TUNING.film_mental;
      c.acuteFatigue = round2(clamp(c.acuteFatigue + t.fatigueDelta, 0, 100));
      c.morale = round2(clamp(c.morale + t.moraleDelta, 0, 100));

      const targets = Array.isArray(scoutTargets) ? scoutTargets.slice(0, 3) : [];
      for (const rival of targets) {
        if (!rival || rival.isPlayer) continue;
        revealScoutingIntel(
          rival,
          {
            speedNerve: 0.12,
            riskAppetite: 0.12,
            bigStageNerve: 0.10,
            workEthic: 0.08,
            mentalResilience: 0.10,
          },
          `Video scouted (${currentDate})`
        );
        scoutedIds.push(rival.id);
      }
      break;
    }

    case 'ski_testing': {
      // Option B streamlined setup: dials in next-race setup confidence & sharpens tech feel without per-ski wear tracking
      const t = DAILY_ACTION_TUNING.ski_testing;
      const prevPrep = c.equipmentPrep || 0;
      c.equipmentPrep = clamp(prevPrep + t.prepDelta, 0, t.prepCap);
      equipmentPrepDelta = c.equipmentPrep - prevPrep;
      if (equipmentPrepDelta > 0) statDeltas.equipmentPrep = equipmentPrepDelta;

      for (const k of ['carvingEdgeFeel', 'glidingAero', 'softSlushFeel']) {
        const delta = trainExtrinsicStat(athlete, k, 0.18 * effortMult, ceilings);
        if (delta > 0) statDeltas[k] = delta;
      }
      c.acuteFatigue = round2(clamp(c.acuteFatigue + t.fatigueDelta, 0, 100));
      c.chronicLoad = round2(clamp(c.chronicLoad + t.chronicDelta, 0, 100));
      c.sharpness = round2(clamp(c.sharpness + t.sharpnessDelta, 0, 100));
      c.form = round2(clamp(c.form + t.formDelta, 0, 100));
      break;
    }

    case 'physio_rehab': {
      if (isAthleteInjured(athlete)) {
        athlete.health.injury.recoveryDays = Math.max(0, athlete.health.injury.recoveryDays - 1);
        extraInjuryHealDays = 1;
        if (athlete.health.injury.recoveryDays === 0) {
          athlete.health.injury.active = null;
          athlete.health.injury.bodyPart = null;
          athlete.health.injury.severity = null;
        }
      }
      const t = DAILY_ACTION_TUNING.physio_rehab;
      for (const zone of HEALTH_WEAR_ZONES) {
        const cap = 100 - (athlete.health.permanentScars?.[zone] || 0);
        const before = athlete.health.wear[zone] ?? cap;
        const after = round2(Math.min(cap, before + t.wearHeal));
        athlete.health.wear[zone] = after;
        if (after > before) statDeltas[`wear.${zone}`] = round2(after - before);
      }
      c.acuteFatigue = round2(clamp(c.acuteFatigue + t.fatigueDelta, 0, 100));
      c.morale = round2(clamp(c.morale + t.moraleDelta, 0, 100));
      break;
    }

    case 'sponsor_media': {
      mediaDayExecuted = true;
      const t = DAILY_ACTION_TUNING.sponsor_media;
      sponsorSatisfactionDelta = t.satisfactionDelta;
      const activeSponsors = sponsorContext?.activeSponsors || [];
      const fedCutPct = sponsorContext?.fedSponsorCutPct ?? 0;

      let grossAppearance = 350;
      for (const sp of activeSponsors) {
        if (!sp) continue;
        grossAppearance += Math.round((sp.annualEur || 0) * 0.045);
        sp.completedMediaDays = (sp.completedMediaDays || 0) + 1;
        sp.satisfaction = clamp((sp.satisfaction ?? 70) + sponsorSatisfactionDelta, 0, 100);
      }

      cashEarnedEur = Math.round(grossAppearance * (1 - clamp(fedCutPct, 0, 0.5)));
      c.acuteFatigue = round2(clamp(c.acuteFatigue + t.fatigueDelta, 0, 100));
      c.sharpness = round2(clamp(c.sharpness + t.sharpnessDelta, 0, 100));
      c.morale = round2(clamp(c.morale + t.moraleDelta, 0, 100));
      break;
    }
  }

  if (athlete.finances && typeof athlete.finances.balanceEur === 'number') {
    athlete.finances.balanceEur = Math.round(athlete.finances.balanceEur - playerCostEur + cashEarnedEur);
  }

  let tickResult = { healedToday: false, remainingJetLagDays: Math.max(0, jetLagDays - 1) };
  if (applyBaselineTick) {
    tickResult = applyDailyBaselineTick(athlete, { jetLagDays, dateIso: currentDate });
  }

  return {
    actionId,
    date: currentDate,
    discipline: actionId === 'on_snow' ? String(discipline).toUpperCase() : null,
    grossCostEur,
    playerCostEur,
    cashEarnedEur,
    netEur: cashEarnedEur - playerCostEur,
    extraInjuryHealDays,
    totalInjuryHealDays: extraInjuryHealDays + (applyBaselineTick ? 1 : 0),
    healedToday: tickResult.healedToday || (!isAthleteInjured(athlete) && extraInjuryHealDays > 0),
    remainingJetLagDays: tickResult.remainingJetLagDays,
    sponsorSatisfactionDelta,
    mediaDayExecuted,
    equipmentPrepDelta,
    statDeltas,
    scoutedIds,
    conditionSnapshot: { ...athlete.condition },
  };
}

/**
 * Lightweight heuristic action picker used when fast-forwarding the player
 * across quiet days between races or camps.
 */
/**
 * Computes exact net end-of-day preview chips (action + overnight sleep/decay)
 * directly from DAILY_ACTION_TUNING so UI cards stay 100% synced with the engine.
 */
export function getDailyActionPreview(actionId, athlete = null, { jetLagDays = 0 } = {}) {
  const c = athlete?.condition || {};
  const illActive = Boolean(athlete?.health?.illness?.active && (athlete?.health?.illness?.daysRemaining || 0) > 0);
  let sleep = jetLagDays > 0 ? DAILY_ACTION_TUNING.sleepRecoveryJetLag : DAILY_ACTION_TUNING.sleepRecoveryNormal;
  if (illActive) sleep *= DAILY_ACTION_TUNING.illnessSleepMult;

  const curLoad = Number(c.chronicLoad ?? 45);
  const curFat = Number(c.acuteFatigue ?? 0);
  const jetPen = jetLagDays > 0 ? 0.72 : 1.0;
  const fmt1 = (n) => {
    const r = Math.round(n * 10) / 10;
    return `${r > 0 ? '+' : ''}${r.toFixed(1)}`;
  };
  const netFat = (actionDelta) => Math.round((actionDelta - sleep) * 10) / 10;
  const netLoad = (actionDelta) => {
    const next = clamp(curLoad + actionDelta, 0, 100) * DAILY_ACTION_TUNING.chronicDecayMult;
    return Math.round((next - curLoad) * 10) / 10;
  };
  const fatChip = (nf, tag = '') => ({
    text: `Fatigue ${fmt1(nf)}%${tag}`,
    cls: nf <= 0 ? 'pos' : 'neg',
  });

  switch (actionId) {
    case 'active_rest': {
      const t = DAILY_ACTION_TUNING.active_rest;
      const nf = netFat(t.fatigueDelta);
      const nl = netLoad(t.chronicDelta);
      return [
        fatChip(nf),
        { text: `Load ${fmt1(nl)} · Wear +${t.wearHeal.toFixed(1)}%`, cls: 'pos' },
        { text: `Morale ${fmt1(t.moraleDelta)} · Taper`, cls: 'pos' },
      ];
    }
    case 'on_snow': {
      const t = DAILY_ACTION_TUNING.on_snow;
      const fatigueDrag = curFat > 70 ? 0.55 : (curFat > 50 ? 0.8 : 1.0);
      const nf = netFat(t.fatigueDelta);
      const nl = netLoad(t.chronicDelta);
      const sharp = Math.round((t.sharpnessDelta * jetPen - (jetLagDays > 0 ? 1.2 : 0)) * 10) / 10;
      const form = Math.round(t.formDelta * fatigueDrag * 10) / 10;
      return [
        { text: `Sharp ${fmt1(sharp)} · Form ${fmt1(form)}`, cls: 'pos' },
        { text: `Craft + · Load ${fmt1(nl)}`, cls: 'pos' },
        fatChip(nf),
      ];
    }
    case 'gym_dryland': {
      const t = DAILY_ACTION_TUNING.gym_dryland;
      const nf = netFat(t.fatigueDelta);
      const nl = netLoad(t.chronicDelta);
      const sharp = Math.round((t.sharpnessDelta - (jetLagDays > 0 ? 1.2 : 0)) * 10) / 10;
      return [
        { text: `Load ${fmt1(nl)} · Phys +`, cls: 'pos' },
        { text: `Sharp ${fmt1(sharp)} · Morale ${fmt1(t.moraleDelta)}`, cls: 'neg' },
        fatChip(nf),
      ];
    }
    case 'film_mental': {
      const t = DAILY_ACTION_TUNING.film_mental;
      const resilience = athlete?.intrinsic?.careerDna?.mentalResilience ?? 65;
      const yipsClear = Math.round(18 + (resilience / 100) * 12);
      const nf = netFat(t.fatigueDelta);
      return [
        { text: `Yips -${yipsClear} · Scout 3`, cls: 'pos' },
        { text: `Morale ${fmt1(t.moraleDelta)} · IQ +`, cls: 'pos' },
        fatChip(nf, ' (off-feet)'),
      ];
    }
    case 'ski_testing': {
      const t = DAILY_ACTION_TUNING.ski_testing;
      const curPrep = Number(c.equipmentPrep || 0);
      const nextPrep = Math.min(t.prepCap, curPrep + t.prepDelta);
      const nf = netFat(t.fatigueDelta);
      const nl = netLoad(t.chronicDelta);
      const sharp = Math.round((t.sharpnessDelta - (jetLagDays > 0 ? 1.2 : 0)) * 10) / 10;
      return [
        {
          text: curPrep >= t.prepCap ? `Setup Prep MAX (${t.prepCap}/${t.prepCap})` : `Setup Prep +1 (${nextPrep}/${t.prepCap})`,
          cls: 'pos',
        },
        { text: `Sharp ${fmt1(sharp)} · Form ${fmt1(t.formDelta)}`, cls: 'pos' },
        { text: `Fatigue ${fmt1(nf)}% · Load ${fmt1(nl)}`, cls: nf > 0 ? 'neg' : 'pos' },
      ];
    }
    case 'physio_rehab': {
      const t = DAILY_ACTION_TUNING.physio_rehab;
      const nf = netFat(t.fatigueDelta);
      return [
        { text: '2x Injury Heal', cls: 'pos' },
        { text: `4-Zone Wear +${t.wearHeal.toFixed(1)}%`, cls: 'pos' },
        fatChip(nf),
      ];
    }
    case 'sponsor_media': {
      const t = DAILY_ACTION_TUNING.sponsor_media;
      const nf = netFat(t.fatigueDelta);
      const sharp = Math.round((t.sharpnessDelta - (jetLagDays > 0 ? 1.2 : 0)) * 10) / 10;
      return [
        { text: `Cash +€ · Sat +${t.satisfactionDelta}`, cls: 'pos' },
        { text: `Sharp ${fmt1(sharp)} · Morale ${fmt1(t.moraleDelta)}`, cls: 'neg' },
        fatChip(nf),
      ];
    }
    default:
      return [];
  }
}

export function chooseAutoDailyAction(athlete, {
  currentDate,
  isTravelDay = false,
  lastSponsorMediaDate = null,
  daysUntilNextRace = 7,
} = {}) {
  if (isTravelDay) {
    return (athlete?.condition?.crashYips || 0) >= 8 ? 'film_mental' : 'active_rest';
  }
  if (isAthleteInjured(athlete)) {
    return 'physio_rehab';
  }
  if (isAthleteIll(athlete)) {
    return 'active_rest';
  }
  const c = athlete?.condition || {};
  const fat = Number(c.acuteFatigue || 0);
  const load = Number(c.chronicLoad || 0);
  const prep = Number(c.equipmentPrep || 0);

  // Pre-race taper: arrive in the supercomp sweet spot (acuteFatigue <= 22, load 42–74)
  if (daysUntilNextRace === 1) {
    return 'active_rest';
  }
  if (daysUntilNextRace <= 3) {
    if (fat > 18 || load > 68) return 'active_rest';
    if (prep < 2 && fat <= 16) return 'ski_testing';
    return fat > 10 ? 'active_rest' : 'film_mental';
  }

  // Prevent chronic overload & runaway fatigue during multi-week fast-forwards
  if (fat >= 34 || load >= 66) {
    return 'active_rest';
  }
  if ((c.crashYips || 0) >= 12) {
    return 'film_mental';
  }
  const minWear = Math.min(
    athlete?.health?.wear?.knees ?? 90,
    athlete?.health?.wear?.back ?? 90
  );
  if (minWear < 78) {
    return 'physio_rehab';
  }
  const daysSinceMedia = lastSponsorMediaDate ? diffDaysIso(lastSponsorMediaDate, currentDate) : 99;
  if (daysSinceMedia >= SPONSOR_MEDIA_COOLDOWN_DAYS && (athlete?.finances?.balanceEur ?? 10000) < 3500) {
    return 'sponsor_media';
  }
  if (load >= 58) {
    if ((c.sharpness || 50) < 70 && fat <= 20) return 'on_snow';
    return prep < 2 && fat <= 18 ? 'ski_testing' : 'film_mental';
  }
  if ((c.sharpness || 50) < 64) {
    return 'on_snow';
  }
  return daysUntilNextRace <= 5 ? 'on_snow' : 'gym_dryland';
}
