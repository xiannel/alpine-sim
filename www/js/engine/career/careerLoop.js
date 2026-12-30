/**
 * Career Mode Day-by-Day Clock, 4 Fast-Forward Modes, Player Scheduling,
 * Background Macro Simulation & Interactive raceWeekend.js Handoff.
 *
 * Pure headless ES Module (zero DOM dependencies).
 */

import {
  loadVenue } from '../data/venueRegistry.js';
import { solveMacroRace } from '../race/macroSolver.js';
import {
  createRaceWeekend,
  simulateRaceWeekend,
  finalizeRaceWeekend,
  } from '../race/raceWeekend.js';
import { revealScoutingIntel } from '../models/athlete.js';
import { VALID_DISCIPLINES } from '../race/fisPoints.js';
import {
  addDaysIso,
  diffDaysIso,
  getDayOfWeekIso,
  recordRaceResults,
  publishWeeklyList,
  recordMissedInjuryDay,
  getPublishedFisPoints,
  getPublishedWcslOverall,
  } from './fisRegistry.js';
import {
  selectRaceStartField,
  selectOlympicDelegations,
  getFundingPolicy,
  evaluatePlayerEventEligibility,
} from './federations.js';
import {
  computeTravelPlan,
  executeDailyAction,
  chooseAutoDailyAction,
  isAthleteInjured,
  isAthleteIll,
  canRaceHurt,
  applyPainkillerRaceDecision,
  tickAiDailyCondition,
  } from './dailyActions.js';
import {
  buildRaceEquipmentForAthlete,
  settleMonthlyFinances,
  settleSponsorRaceBonuses,
  recordBreakoutHighlight,
  getActiveSponsorsList,
  } from './economy.js';
import { runCompleteOffSeason } from './offSeason.js';
import {
  getPlayerAthlete,
  getActiveAthletes,
  getEventsOnDate,
  getEventById,
  addNewsItem,
  recordStandingsCareerStats,
  syncBestFisForAllAthletes,
} from './careerState.js';

export const FAST_FORWARD_MODES = Object.freeze([
  'ONE_DAY',
  'NEXT_RACE',
  'NEXT_MONDAY',
  'SEASON_END',
]);

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function round2(v) {
  return Math.round((Number(v) + Number.EPSILON) * 100) / 100;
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

function resolveMacroTier(event) {
  if (event.homologationTier) return event.homologationTier;
  if (event.tier === 'COC') return 'EC';
  if (event.tier === 'ENL') return 'ENTRY';
  return event.tier || 'FIS';
}

function getFisPublishEntryForDate(calendar, dateIso) {
  const raw = calendar?.fisListSchedule;
  if (!raw) return null;
  if (!Array.isArray(raw) && typeof raw === "object" && raw[dateIso]) {
    const hit = raw[dateIso];
    return typeof hit === "string"
      ? { publishDate: dateIso, cutoffDate: hit }
      : {
          publishDate: hit.publishedDate || hit.publishDate || hit.listDate || hit.date || dateIso,
          cutoffDate: hit.cutoffDate || addDaysIso(dateIso, -3),
        };
  }
  const schedule = Array.isArray(raw)
    ? raw
    : (raw.inSeasonWeeklyLists || raw.lists || raw.entries || raw.weeklyLists || raw.publishDates || raw.dates || Object.values(raw).find(Array.isArray) || []);
  for (const item of schedule) {
    if (typeof item === "string" && item === dateIso) {
      return { publishDate: item, cutoffDate: addDaysIso(item, -3) };
    }
    const itemDate = item && (item.publishedDate || item.publishDate || item.listDate || item.date);
    if (itemDate === dateIso) {
      return {
        publishDate: itemDate,
        cutoffDate: item.cutoffDate || addDaysIso(itemDate, -3),
      };
    }
  }
  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Player Eligibility & Race Entry Scheduling
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Lists upcoming in-season events eligible for the player (matching gender & tier/FIS gates).
 */
export function getEligibleEventsForPlayer(state, {
  fromDate = null,
  toDate = null,
  maxCount = 40,
} = {}) {
  const player = getPlayerAthlete(state);
  if (!player) return [];
  const start = fromDate || state.currentDate;
  const end = toDate || state.calendar?.inSeasonEndDate || `${state.seasonYear + 1}-04-15`;
  const all = state.calendar?.inSeasonEvents || [];

  const completedSet = new Set(state.completedEventIds || []);
  const eligCache = new Map();
  const eligible = [];
  for (const evt of all) {
    if (evt.date < start || evt.date > end) continue;
    if (evt.gender !== player.gender) continue;
    if (completedSet.has(evt.id)) continue;

    const elig = evaluatePlayerEventEligibility({
      athletes: state.athletes,
      registry: state.fisRegistry,
      player,
      event: evt,
      seasonYear: state.seasonYear,
      olympicDelegations: state.olympicDelegationsByGender?.[evt.gender] || state.olympicDelegations || null,
      cache: eligCache,
    });
    if (!elig.eligible) continue;

    eligible.push(evt);
    if (eligible.length >= maxCount) break;
  }
  return eligible;
}

/**
 * Enters the player into a scheduled event, calculating travel cost & travel days if changing region.
 */
/**
 * Single source of truth for travel origin, travel days, and net player travel deposit.
 * Shared by enterPlayerInEvent() and HubCalendarTab so previewed euros always match charges.
 */
export function previewEventTravelCost(state, evt) {
  const player = getPlayerAthlete(state);
  const completedSet = new Set(state?.completedEventIds || []);
  const priorEvt = (state?.playerSchedule?.enteredEventIds || [])
    .map((id) => getEventById(state, id))
    .filter((e) => e && e.id !== evt?.id && !completedSet.has(e.id) && e.date < evt.date)
    .sort((a, b) => b.date.localeCompare(a.date))[0] || null;
  const fromRegion = priorEvt?.macroRegion || state?.travel?.currentRegion || 'ALPS';
  const toRegion = evt?.macroRegion || 'ALPS';
  const travelPlan = computeTravelPlan(fromRegion, toRegion);
  const policy = getFundingPolicy(player?.finances?.fundingTier, player?.nationality);
  const covPct = clamp(policy?.costCoveragePct || 0, 0, 1);
  const playerTravelCostEur = Math.round((travelPlan.grossCostEur || 0) * (1 - covPct));
  const paidMap = state?.playerSchedule?.paidTravelByEventId || {};
  const hasPaidRecord = Boolean(evt?.id && Object.prototype.hasOwnProperty.call(paidMap, evt.id));
  const paidDepositEur = hasPaidRecord ? Number(paidMap[evt.id] || 0) : null;
  return {
    fromRegion,
    toRegion,
    priorEvent: priorEvt,
    travelPlan,
    covPct,
    playerTravelCostEur,
    paidDepositEur,
  };
}

export function enterPlayerInEvent(state, eventId) {
  const player = getPlayerAthlete(state);
  const evt = getEventById(state, eventId);
  if (!player || !evt) {
    return { entered: false, reason: 'Invalid player or eventId.' };
  }
  if (evt.gender !== player.gender) {
    return { entered: false, reason: 'Event gender does not match player.' };
  }
  if (state.completedEventIds?.includes(eventId) || (state.currentDate && evt.date < state.currentDate)) {
    return { entered: false, reason: 'Cannot enter a past or already completed event.' };
  }
  if (state.playerSchedule.enteredEventIds.includes(eventId)) {
    return { entered: true, alreadyEntered: true, event: evt };
  }

  // Prevent double-booking on the exact same date
  const conflict = state.playerSchedule.enteredEventIds
    .map((id) => getEventById(state, id))
    .find((other) => other && other.date === evt.date);
  if (conflict) {
    return { entered: false, reason: `Schedule conflict with ${conflict.name} on ${evt.date}.` };
  }

  const elig = evaluatePlayerEventEligibility({
    athletes: state.athletes,
    registry: state.fisRegistry,
    player,
    event: evt,
    seasonYear: state.seasonYear,
    olympicDelegations: state.olympicDelegationsByGender?.[evt.gender] || state.olympicDelegations || null,
  });
  if (!elig.eligible) {
    return { entered: false, reason: elig.reason || "Not eligible for this event.", code: elig.code };
  }

  const { travelPlan, playerTravelCostEur } = previewEventTravelCost(state, evt);

  state.playerSchedule.enteredEventIds.push(eventId);
  if (!state.playerSchedule.paidTravelByEventId) {
    state.playerSchedule.paidTravelByEventId = {};
  }
  state.playerSchedule.paidTravelByEventId[eventId] = playerTravelCostEur;
  if (player.finances && playerTravelCostEur > 0) {
    player.finances.balanceEur = Math.round((player.finances.balanceEur || 0) - playerTravelCostEur);
  }

  return {
    entered: true,
    event: evt,
    travelPlan,
    playerTravelCostEur,
  };
}

/**
 * Auto-enters the player into a sensible slate of upcoming races for their current tier
 * (used by fast-forward testing or assistant-managed scheduling).
 */
/**
 * Withdraws the player from an entered upcoming event.
 */
export function withdrawPlayerFromEvent(state, eventId) {
  const evt = getEventById(state, eventId);
  if (!evt) return { withdrawn: false, reason: 'Event not found.' };
  if (state.completedEventIds.includes(eventId)) {
    return { withdrawn: false, reason: 'Cannot withdraw from a completed event.' };
  }
  const entered = state.playerSchedule?.enteredEventIds || [];
  if (!entered.includes(eventId)) {
    return { withdrawn: false, reason: 'Player is not entered in this event.' };
  }
  state.playerSchedule.enteredEventIds = entered.filter((id) => id !== eventId);
  if (Array.isArray(state.playerSchedule.painkillerEventIds)) {
    state.playerSchedule.painkillerEventIds = state.playerSchedule.painkillerEventIds.filter((id) => id !== eventId);
  }
  const paidMap = state.playerSchedule.paidTravelByEventId || {};
  const refundedEur = Number(paidMap[eventId] || 0);
  const player = getPlayerAthlete(state);
  if (refundedEur > 0 && player?.finances) {
    player.finances.balanceEur = Math.round((player.finances.balanceEur || 0) + refundedEur);
  }
  if (Object.prototype.hasOwnProperty.call(paidMap, eventId)) {
    delete paidMap[eventId];
  }
  if (state.activeRaceEventId === eventId) {
    state.activeRaceEventId = null;
    state.activeRaceWeekend = null;
  }
  return { withdrawn: true, event: evt, refundedEur };
}

export function autoPlanPlayerSchedule(state, { maxEvents = 18 } = {}) {
  const player = getPlayerAthlete(state);
  if (!player) return [];
  const candidates = getEligibleEventsForPlayer(state, { maxCount: 160 });

  const tierPreference = {
    entry: ['ENL', 'FIS', 'NC', 'WJC'],
    fis: ['FIS', 'COC', 'NC', 'WJC', 'ENL'],
    ec: ['COC', 'WC', 'NC', 'WSC', 'OWG', 'FIS'],
    wc: ['WC', 'WC_FINALS', 'WSC', 'OWG', 'NC', 'COC'],
  }[player.tier] || ['FIS', 'COC', 'WC'];

  const completedSet = new Set(state.completedEventIds || []);
  const today = state.currentDate || '2026-10-01';
  const upcomingBookedDates = state.playerSchedule.enteredEventIds
    .map((id) => getEventById(state, id))
    .filter((e) => e && !completedSet.has(e.id) && e.date >= today)
    .map((e) => e.date);
  let upcomingCount = upcomingBookedDates.length;
  const bookedDates = new Set(upcomingBookedDates);

  const isLowerTier = player.tier === 'entry' || player.tier === 'fis';
  const newlyEntered = [];

  for (const evt of candidates) {
    if (upcomingCount >= maxEvents) break;
    if (bookedDates.has(evt.date)) continue;
    if (!tierPreference.includes(evt.category)) continue;
    // Keep at least 5 days between booked upcoming races (existing or newly added)
    let tooClose = false;
    for (const bd of bookedDates) {
      if (Math.abs(diffDaysIso(bd, evt.date)) < 5) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    const preview = previewEventTravelCost(state, evt);
    const estCost = preview.playerTravelCostEur;
    const bal = Number(player.finances?.balanceEur || 0);

    // Keep entry/FIS skiers regional instead of flying across oceans every week
    if (isLowerTier && preview.travelPlan.interContinental && estCost > 350) continue;
    // Never let Coach Auto-Plan spend below a sensible cash reserve
    if (estCost > 0 && (bal - estCost) < 1500) continue;

    const res = enterPlayerInEvent(state, evt.id);
    if (res.entered && !res.alreadyEntered) {
      bookedDates.add(evt.date);
      upcomingCount += 1;
      newlyEntered.push(evt);
    }
  }
  return newlyEntered;
}

// ─────────────────────────────────────────────────────────────────────────────
// Race Start-Field Selection, Background Sim & Interactive raceWeekend Handoff
// ─────────────────────────────────────────────────────────────────────────────

const CLASSIC_VENUE_SET = new Set(['kitzbuehel', 'wengen', 'bormio', 'schladming', 'adelboden', 'val_gardena', 'cortina', 'soelden', 'garmisch', 'kranjska_gora']);

function fastLoopHash01(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

function getDaysUntilNextMajor(state, gender, dateIso) {
  const events = state.calendar?.events || [];
  let minDays = 999;
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.gender !== gender) continue;
    if (e.category !== 'OWG' && e.category !== 'WSC') continue;
    if (e.date < dateIso) continue;
    const d = diffDaysIso(dateIso, e.date);
    if (d >= 0 && d < minDays) minDays = d;
  }
  return minDays;
}

export function setPlayerPainkillerGamble(state, eventId, enabled = true) {
  const player = getPlayerAthlete(state);
  if (!Array.isArray(state.playerSchedule.painkillerEventIds)) {
    state.playerSchedule.painkillerEventIds = [];
  }
  if (!enabled) {
    state.playerSchedule.painkillerEventIds = state.playerSchedule.painkillerEventIds.filter((id) => id !== eventId);
    return { allowed: true, enabled: false, eventId };
  }
  if (!canRaceHurt(player)) {
    return {
      allowed: false,
      enabled: false,
      eventId,
      reason: 'Painkiller gambles are only permitted for minor non-head injuries (<= 10 days recovery).',
    };
  }
  if (!state.playerSchedule.painkillerEventIds.includes(eventId)) {
    state.playerSchedule.painkillerEventIds.push(eventId);
  }
  return { allowed: true, enabled: true, eventId, bodyPart: player.health.injury.bodyPart };
}

function shouldAiRaceHurt(athlete, event, state) {
  if (!canRaceHurt(athlete)) return false;
  const isMajor = event.category === 'OWG' || event.category === 'WSC' || Boolean(event.isFinals);
  const isClassic = CLASSIC_VENUE_SET.has(String(event.venueId || '').toLowerCase());
  const wcsl = getPublishedWcslOverall(state.fisRegistry, athlete.id);
  const drive = athlete.intrinsic?.careerDna?.drive ?? 55;
  if (isMajor) return drive >= 40;
  if (isClassic && wcsl >= 150) return drive >= 62;
  if (event.category === 'WC' && wcsl >= 450 && drive >= 72) return true;
  return false;
}

function shouldAiSkipForLoadManagement(athlete, event, state, daysToMajor) {
  if (athlete.id === state.playerId) return false;
  const isMajor = event.category === 'OWG' || event.category === 'WSC' || Boolean(event.isFinals);
  if (isMajor) return false;

  const c = athlete.condition || {};
  const fatigue = c.acuteFatigue ?? 10;
  const load = c.chronicLoad ?? 30;
  const isClassic = CLASSIC_VENUE_SET.has(String(event.venueId || '').toLowerCase());

  if (isAthleteIll(athlete) && (athlete.health.illness.severity || 0) >= 0.72 && !isClassic) {
    return true;
  }
  if (fatigue >= 68 || load >= 78) {
    if (!isClassic) return true;
  }
  if (daysToMajor >= 1 && daysToMajor <= 10) {
    const wcsl = getPublishedWcslOverall(state.fisRegistry, athlete.id);
    if (wcsl >= 180 && (fatigue >= 32 || load >= 56)) {
      return true;
    }
  }
  return false;
}

function buildEventStartField(state, event, { includePlayer = false } = {}) {
  const genderAthletes = getActiveAthletes(state, event.gender);
  const daysToMajor = getDaysUntilNextMajor(state, event.gender, event.date);
  const painkillerIds = state.playerSchedule?.painkillerEventIds || [];
  const excludedIds = [];

  for (let i = 0; i < genderAthletes.length; i++) {
    const a = genderAthletes[i];
    if (isAthleteInjured(a)) {
      if (a.id === state.playerId) {
        if (includePlayer && canRaceHurt(a) && painkillerIds.includes(event.id)) {
          applyPainkillerRaceDecision(a, { eventId: event.id, date: event.date });
          continue;
        }
        excludedIds.push(a.id);
        continue;
      }
      if (shouldAiRaceHurt(a, event, state)) {
        applyPainkillerRaceDecision(a, { eventId: event.id, date: event.date });
        continue;
      }
      excludedIds.push(a.id);
      continue;
    }
    if (shouldAiSkipForLoadManagement(a, event, state, daysToMajor)) {
      excludedIds.push(a.id);
    }
  }

  let olympicDelegations = null;
  if (event.category === 'OWG') {
    if (!state.olympicDelegationsByGender[event.gender]) {
      state.olympicDelegationsByGender[event.gender] = selectOlympicDelegations(
        genderAthletes,
        state.fisRegistry,
        event.gender
      );
    }
    olympicDelegations = state.olympicDelegationsByGender[event.gender];
  }

  const sel = selectRaceStartField({
    athletes: genderAthletes,
    registry: state.fisRegistry,
    category: event.category,
    discipline: event.discipline,
    gender: event.gender,
    tour: event.tour,
    hostCountry: event.nationalTitleCountry || event.country,
    seasonYear: state.seasonYear,
    isFinals: Boolean(event.isFinals),
    olympicDelegations,
    includePlayerId: includePlayer ? state.playerId : null,
    excludeAthleteIds: excludedIds,
    eventId: event.id,
    macroRegion: event.macroRegion || null,
  });

  const field = extractFieldArray(sel);
  // Guarantee player is present in the field when explicitly included & medically cleared
  if (includePlayer && !excludedIds.includes(state.playerId)) {
    const player = getPlayerAthlete(state);
    if (player && !field.some((a) => a.id === player.id)) {
      field.push(player);
    }
  }
  return field;
}

/**
 * Prepares an interactive raceWeekend.js state object for a player-entered race.
 * Equips the player identically to AI via buildRaceEquipmentForAthlete() (Option B parity)
 * and passes `run2Format` (supporting WSC/OWG 31st+ runners).
 */
export async function preparePlayerRaceWeekend(state, event, { venueLoader = loadVenue } = {}) {
  const player = getPlayerAthlete(state);
  const field = buildEventStartField(state, event, { includePlayer: true });
  const venueJson = await venueLoader(event.venueId);

  // Sync Option B race-ready equipment spec onto player before weekend starts
  const playerEquip = buildRaceEquipmentForAthlete(player, state.economy);

  const weekend = createRaceWeekend({
    venueJson,
    courseId: event.courseId,
    discipline: event.discipline,
    tier: resolveMacroTier(event),
    athletes: field,
    playerAthleteId: player.id,
    seed: `${state.seed}:${event.id}`,
    isNightRace: Boolean(event.nightRace),
    run2Format: event.run2Format || 'STANDARD_30',
  });

  state.activeRaceEventId = event.id;
  state.activeRaceWeekend = weekend;

  return { event, weekend, fieldSize: field.length, playerEquip };
}

/**
 * Commits a completed race (either background macro race or finalized player raceWeekend)
 * into fisRegistry, economy, athlete condition/wear/scouting, and career stats.
 */
export 
function round2OrNull(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function roundTimeOrNull(v) {
  const n = round2OrNull(v);
  return n != null && n > 0 ? n : null;
}

function resolveSnapshotStatus(rawStatus, normStatus, hasR1, isTwoRun) {
  const s = String(rawStatus || normStatus || 'DNS').toUpperCase();
  if (s === 'FINISHED' || s === 'DNQ' || s === 'DNF1' || s === 'DNF2' || s === 'DSQ' || s === 'DNS') return s;
  if (s === 'DNF') {
    if (isTwoRun) return hasR1 ? 'DNF2' : 'DNF1';
    return 'DNF';
  }
  return s;
}

function buildOfficialRaceResultSnapshot(state, event, rawRows = [], standings = [], raceResult = null, fisUpdate = null, includesPlayer = false) {
  const isTwoRun = event.discipline === 'GS' || event.discipline === 'SL';
  const cancelled = Boolean(raceResult?.cancelled || raceResult?.status === 'CANCELLED');
  const player = includesPlayer ? getPlayerAthlete(state) : null;
  const playerId = player?.id || null;

  const athMap = new Map();
  for (const a of (state.athletes || [])) athMap.set(a.id, a);

  const rawById = new Map();
  for (const r of (Array.isArray(rawRows) ? rawRows : [])) {
    const id = r?.athleteId || r?.id;
    if (id && !rawById.has(id)) rawById.set(id, r);
  }

  // Pull official FIS & Cup points awarded by fisRegistry if present
  const fisById = new Map();
  const cupById = new Map();
  const scoredList = fisUpdate?.scoredStandings || fisUpdate?.standings || fisUpdate?.results || [];
  if (Array.isArray(scoredList)) {
    for (const s of scoredList) {
      const id = s?.athleteId || s?.id;
      if (!id) continue;
      const fp = s?.fisResultPoints ?? s?.raceFisPoints ?? s?.fisRacePoints ?? s?.resultFisPoints ?? s?.earnedFisPoints ?? s?.racePoints;
      if (fp != null && fp !== '' && Number.isFinite(Number(fp))) fisById.set(id, round2OrNull(fp));
      const cp = s?.wcPoints ?? s?.cocPoints ?? s?.cupPoints ?? s?.pointsAwarded ?? s?.points;
      if (cp != null && cp !== '' && Number.isFinite(Number(cp)) && Number(cp) > 0) cupById.set(id, Math.round(Number(cp)));
    }
  }

  const official = raceResult?.officialResults || raceResult || {};
  const penObj = (fisUpdate?.penalty && typeof fisUpdate.penalty === 'object')
    ? fisUpdate.penalty
    : ((official?.penalty && typeof official.penalty === 'object') ? official.penalty : null);
  const penaltyRaw = penObj
    ? (penObj.validForFisPoints === false ? null : (penObj.finalPenalty ?? penObj.penalty ?? null))
    : (fisUpdate?.penalty ?? fisUpdate?.racePenalty ?? official?.racePenalty ?? official?.penalty ?? null);
  const penalty = round2OrNull(penaltyRaw);

  const merged = [];
  const seen = new Set();
  const baseRows = standings.length > 0 ? standings : (Array.isArray(rawRows) ? rawRows : []);

  for (const st of baseRows) {
    const id = st?.athleteId || st?.id;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const raw = rawById.get(id) || {};
    const ath = athMap.get(id);

    const r1 = roundTimeOrNull(raw.run1TimeSec ?? raw.run1Time ?? st.run1TimeSec ?? null);
    const r2Raw = roundTimeOrNull(raw.run2TimeSec ?? raw.run2Time ?? st.run2TimeSec ?? null);
    const total = roundTimeOrNull(st.timeSec ?? raw.timeSec ?? raw.totalTimeSec ?? (r1 != null && r2Raw != null ? r1 + r2Raw : null));
    const status = resolveSnapshotStatus(raw.status, st.status, r1 != null, isTwoRun);
    const r2 = (isTwoRun && (status === 'FINISHED' || status === 'DSQ')) ? r2Raw : null;

    const bibRaw = raw.bibNumber ?? raw.bib ?? st.bibNumber ?? st.bib;
    const bib = (bibRaw != null && bibRaw !== '' && Number.isFinite(Number(bibRaw)) && Number(bibRaw) > 0)
      ? Number(bibRaw)
      : null;

    const rankRaw = st.rank ?? raw.rank;
    const rank = (status === 'FINISHED' && rankRaw != null && rankRaw !== '' && Number.isFinite(Number(rankRaw)) && Number(rankRaw) > 0)
      ? Number(rankRaw)
      : null;

    const r1rRaw = raw.run1Rank ?? st.run1Rank;
    const r1r = (r1rRaw != null && r1rRaw !== '' && Number.isFinite(Number(r1rRaw)) && Number(r1rRaw) > 0)
      ? Number(r1rRaw)
      : null;

    const rawFp = fisById.get(id)
      ?? round2OrNull(raw.fisResultPoints ?? st.fisResultPoints ?? raw.raceFisPoints ?? raw.fisRacePoints ?? raw.resultFisPoints ?? raw.racePoints ?? st.raceFisPoints ?? st.fisRacePoints ?? st.racePoints);
    const rawCp = cupById.get(id)
      ?? Math.round(Number(raw.wcPoints ?? raw.cocPoints ?? raw.cupPoints ?? st.wcPoints ?? st.cocPoints ?? st.cupPoints ?? 0) || 0);

    const entry = {
      id,
      n: raw.name || st.name || ath?.name || id,
      c: String(raw.country || raw.nationality || st.country || st.nationality || ath?.nationality || 'FIS').toUpperCase(),
      b: bib,
      r: rank,
      s: status,
      t: status === 'FINISHED' ? total : null,
      r1,
      r2,
      r1r,
      fp: status === 'FINISHED' ? rawFp : null,
      cp: (status === 'FINISHED' && ['WC', 'WC_FINALS', 'COC'].includes(String(event?.category || '').toUpperCase())) ? rawCp : 0,
    };
    if (id === playerId || raw.isPlayer || st.isPlayer) entry.p = 1;
    merged.push(entry);
  }

  // Compute Run 1 rank (if missing) & Run 1 -> Final climb delta for two-run tech events
  if (isTwoRun) {
    const r1List = merged.filter((x) => Number.isFinite(x.r1)).sort((a, b) => a.r1 - b.r1 || (a.b || 999) - (b.b || 999));
    let prevT = null;
    let prevRank = 0;
    r1List.forEach((row, idx) => {
      const t = Math.round(row.r1 * 100);
      const rk = (prevT !== null && t === prevT) ? prevRank : (idx + 1);
      prevT = t;
      prevRank = rk;
      if (row.r1r == null) row.r1r = rk;
    });
    for (const row of merged) {
      if (row.s === 'FINISHED' && row.r != null && row.r1r != null) {
        row.m = row.r1r - row.r;
      }
    }
  }

  // Clean official FIS ordering: FINISHED (by rank/time) -> DNQ (by r1) -> DNF2 (by r1) -> DNF1/DNF -> DSQ -> DNS
  const STATUS_ORDER = { FINISHED: 0, DNQ: 1, DNF2: 2, DNF1: 3, DNF: 3, DSQ: 4, DNS: 5 };
  merged.sort((a, b) => {
    const oa = STATUS_ORDER[a.s] ?? 6;
    const ob = STATUS_ORDER[b.s] ?? 6;
    if (oa !== ob) return oa - ob;
    if (oa === 0) return (a.r ?? 9999) - (b.r ?? 9999) || (a.t ?? 9999) - (b.t ?? 9999);
    if (oa === 1 || oa === 2) return (a.r1 ?? 9999) - (b.r1 ?? 9999) || (a.b ?? 9999) - (b.b ?? 9999);
    return (a.b ?? 9999) - (b.b ?? 9999);
  });

  const finishers = merged.filter((x) => x.s === 'FINISHED');
  const dnqCount = merged.filter((x) => x.s === 'DNQ').length;
  const dnfCount = merged.filter((x) => x.s === 'DNF' || x.s === 'DNF1' || x.s === 'DNF2' || x.s === 'DSQ').length;

  return {
    eventId: event.id,
    name: event.name,
    venueName: event.venueName || event.name,
    venueId: event.venueId || null,
    country: String(event.country || raceResult?.country || 'SUI').toUpperCase(),
    date: event.date,
    category: event.category,
    tour: event.tour || null,
    discipline: event.discipline,
    gender: event.gender,
    isTwoRun,
    nightRace: Boolean(event.nightRace),
    cancelled,
    penalty,
    includesPlayer: Boolean(includesPlayer),
    playerId,
    starterCount: merged.filter((x) => x.s !== 'DNS').length,
    finisherCount: finishers.length,
    dnqCount,
    dnfCount,
    rows: merged,
  };
}

function commitRaceOutcome(state, event, raceResult, { includesPlayer = false } = {}) {
  const rawStandingsRows = extractStandingsArray(raceResult);
  const standings = normalizeStandingRows(rawStandingsRows, raceResult);

  const fisUpdate = recordRaceResults(state.fisRegistry, {
    raceId: event.id,
    date: event.date,
    discipline: event.discipline,
    gender: event.gender,
    category: event.category,
    isFinals: Boolean(event.isFinals),
    tour: event.tour,
    standings,
    seasonYear: state.seasonYear,
  });

  // Update full careerStats for ALL participating athletes (AI + Player) with distinct DNF vs DNQ
  recordStandingsCareerStats(state, event, standings, {
    seasonYear: state.seasonYear,
    updateCurrentSeasonStats: true,
  });

  // Symmetrical Post-Race Physiological, Venue Familiarity, Momentum Streak & Painkiller Resolution
  const starterIds = new Set(standings.map((r) => r.athleteId).filter(Boolean));
  const starterMap = new Map();
  for (let i = 0; i < state.athletes.length; i++) {
    const a = state.athletes[i];
    if (starterIds.has(a.id)) starterMap.set(a.id, a);
  }
  const venueKey = event.venueId ? String(event.venueId).toLowerCase() : null;
  const isSpeed = event.discipline === 'DH' || event.discipline === 'SG';
  const fieldFinishers = standings.filter((r) => r.status === 'FINISHED').length || 30;

  for (let i = 0; i < standings.length; i++) {
    const row = standings[i];
    if (!row?.athleteId || row.status === 'DNS') continue;
    const ath = starterMap.get(row.athleteId);
    if (!ath) continue;

    if (ath.condition) {
      ath.condition.acuteFatigue = round2(clamp((ath.condition.acuteFatigue || 15) + (isSpeed ? 16 : 18), 0, 100));
      ath.condition.chronicLoad = round2(clamp((ath.condition.chronicLoad || 30) + (isSpeed ? 4.2 : 4.5), 0, 100));
      ath.condition.equipmentPrep = 0;
      const prevStreak = clamp(ath.condition.momentumStreak ?? 0, -5, 5);

      if (row.status === 'DNF' || row.status === 'DSQ') {
        ath.condition.crashYips = round2(clamp((ath.condition.crashYips || 0) + 12, 0, 100));
        ath.condition.morale = round2(clamp((ath.condition.morale || 55) - 6, 0, 100));
        ath.condition.momentumStreak = round2(clamp(Math.min(-0.8, prevStreak - 1.4), -5, 5));
      } else if (row.status === 'DNQ') {
        ath.condition.morale = round2(clamp((ath.condition.morale || 55) - 2.5, 0, 100));
        ath.condition.momentumStreak = round2(clamp(prevStreak - 0.7, -5, 5));
      } else if (row.rank != null && row.rank <= 3) {
        ath.condition.morale = round2(clamp((ath.condition.morale || 55) + 10, 0, 100));
        ath.condition.form = round2(clamp((ath.condition.form || 50) + 4, 0, 100));
        ath.condition.momentumStreak = round2(clamp(Math.max(1.0, prevStreak + (row.rank === 1 ? 1.8 : 1.3)), -5, 5));
      } else if (row.rank != null && row.rank <= 15) {
        ath.condition.morale = round2(clamp((ath.condition.morale || 55) + 3, 0, 100));
        ath.condition.momentumStreak = round2(clamp(prevStreak + (row.rank <= 10 ? 0.8 : 0.4), -5, 5));
      } else if (row.rank != null && row.rank > Math.max(25, Math.round(fieldFinishers * 0.72))) {
        ath.condition.momentumStreak = round2(clamp(prevStreak - 0.5, -5, 5));
      } else {
        ath.condition.momentumStreak = round2(prevStreak * 0.85);
      }

      if (ath.condition.painkillerActive) {
        ath.condition.painkillerActive = false;
        const inj = ath.health?.injury;
        if (inj?.active) {
          const bp = inj.bodyPart || 'knees';
          if (ath.health?.wear && typeof ath.health.wear[bp] === 'number') {
            ath.health.wear[bp] = round2(clamp(ath.health.wear[bp] - 3.2, 25, 100));
          }
          inj.recoveryDays = (inj.recoveryDays || 0) + 3;
          const aggRoll = fastLoopHash01(`${state.seed}:pk_agg:${event.id}:${ath.id}`);
          if (aggRoll < 0.28) {
            inj.severity = 'moderate';
            inj.recoveryDays += 16;
            if (ath.isPlayer || getPublishedWcslOverall(state.fisRegistry, ath.id) >= 350) {
              addNewsItem(state, {
                date: event.date,
                type: 'INJURY_AGGRAVATED',
                headline: `${ath.name} aggravated their ${bp} injury racing through pain at ${event.venueName} (out ${inj.recoveryDays}d).`,
              });
            }
          }
        }
      }
    }

    if (ath.health?.wear) {
      ath.health.wear.knees = round2(clamp((ath.health.wear.knees ?? 90) - 0.35, 25, 100));
      ath.health.wear.back = round2(clamp((ath.health.wear.back ?? 90) - 0.22, 25, 100));
    }

    if (venueKey) {
      if (!ath.venueFamiliarity) ath.venueFamiliarity = {};
      const prevExp = ath.venueFamiliarity[venueKey] || 0;
      const gain = row.status === 'FINISHED' ? 1.0 : 0.4;
      ath.venueFamiliarity[venueKey] = round2(clamp(prevExp + gain, 0, 10));
    }
  }

  if (!state.completedEventIds.includes(event.id)) {
    state.completedEventIds.push(event.id);
  }

  let playerOutcome = null;
  if (includesPlayer) {
    const player = getPlayerAthlete(state);
    const pRow = standings.find((r) => r.athleteId === player.id) || null;
    if (Array.isArray(state.playerSchedule?.painkillerEventIds)) {
      state.playerSchedule.painkillerEventIds = state.playerSchedule.painkillerEventIds.filter((id) => id !== event.id);
    }

    // 1. Prize money + Sponsor race bonuses (with Fed cut vs Privateer 0%)
    const prizeEur = Math.round(pRow?.prizeEur || 0);
    if (prizeEur > 0 && player.finances) {
      player.finances.balanceEur = Math.round((player.finances.balanceEur || 0) + prizeEur);
    }
    const bonusRes = settleSponsorRaceBonuses(state.economy, player, {
      rank: pRow?.status === "FINISHED" ? pRow.rank : null,
      category: event.category,
      date: event.date,
    });

    // 2. Breakout Hype highlights (giant-killer high-bib runs, maiden WC points, JWSC medals, podiums)
    if (pRow?.status === "FINISHED" && pRow.rank != null) {
      const pBib = pRow.bib ?? pRow.bibNumber ?? null;
      const isJwsc = event.category === 'WJC' || event.category === 'JWSC';
      const isWcPts = (event.category === 'WC' || event.category === 'WC_FINALS') && pRow.rank <= 30;
      const prevWcPts = Number(player.careerStats?.wcPoints || 0);
      const bType = isJwsc && pRow.rank <= 3
        ? 'JWSC_MEDAL'
        : (isWcPts && prevWcPts <= 100 && Number(state.currentSeasonStats?.wcPoints || 0) <= 100 && (player.careerStats?.wcStarts || 0) <= 5)
          ? 'FIRST_WC_POINTS'
          : (pBib != null && pBib >= 45 && pRow.rank <= 15)
            ? 'GIANT_KILLER'
            : 'BREAKOUT';
      const hypeDelta = recordBreakoutHighlight(state.economy, player, {
        type: bType,
        rank: pRow.rank,
        bib: pBib,
        category: isJwsc ? 'JWSC' : event.category,
        date: event.date,
      });
      if (hypeDelta >= 3.0) {
        const bibTag = pBib ? (' from Bib ' + pBib) : '';
        const venueLabel = event.venueName || event.name;
        addNewsItem(state, {
          date: event.date,
          type: 'BREAKOUT_BUZZ',
          eventId: event.id,
          headline: player.name + ' turns heads with P' + pRow.rank + bibTag + ' at ' + venueLabel + ' (+' + hypeDelta.toFixed(1) + ' Hype)!',
        });
      }
    }

    // 3. Fog-of-War rival scouting exposure from racing head-to-head against top-5 finishers
    for (const topRow of standings.slice(0, 5)) {
      if (!topRow.athleteId || topRow.athleteId === player.id) continue;
      const rival = state.athletes.find((a) => a.id === topRow.athleteId);
      if (rival) {
        revealScoutingIntel(
          rival,
          { speedNerve: 0.06, riskAppetite: 0.06, bigStageNerve: 0.06 },
          `Raced head-to-head at ${event.venueName} (${event.date})`
        );
      }
    }

    // 4. Podium news headline
    if (pRow?.status === "FINISHED" && pRow.rank != null && pRow.rank <= 3) {
      addNewsItem(state, {
        date: event.date,
        type: "PLAYER_PODIUM",
        eventId: event.id,
        headline: `${player.name} finishes P${pRow.rank} in ${event.name}!`,
      });
    }

    // Move player region to venue region
    if (event.macroRegion) {
      state.travel.currentRegion = event.macroRegion;
    }

    playerOutcome = {
      eventId: event.id,
      name: event.name,
      date: event.date,
      category: event.category,
      discipline: event.discipline,
      rank: pRow?.rank ?? null,
      status: pRow?.status ?? "DNS",
      prizeEur,
      sponsorBonusEur: bonusRes.netBonusEur,
    };
    state.playerSchedule.completedPlayerEvents.push(playerOutcome);
    state.activeRaceEventId = null;
    state.activeRaceWeekend = null;
  }

  if (!state.raceResultsByEventId) state.raceResultsByEventId = {};
  const resultSnapshot = buildOfficialRaceResultSnapshot(
    state,
    event,
    rawStandingsRows,
    standings,
    raceResult,
    fisUpdate,
    includesPlayer
  );
  state.raceResultsByEventId[event.id] = resultSnapshot;

  if (playerOutcome && resultSnapshot) {
    const winRow = resultSnapshot.rows.find((r) => r.s === 'FINISHED');
    const pSnapRow = resultSnapshot.rows.find((r) => r.p === 1);
    if (winRow) {
      playerOutcome.winnerName = winRow.n;
      playerOutcome.winnerCountry = winRow.c;
      playerOutcome.winnerTimeSec = winRow.t;
    }
    if (pSnapRow) {
      playerOutcome.timeSec = pSnapRow.t;
      playerOutcome.gapSec = (pSnapRow.s === 'FINISHED' && winRow?.t != null && pSnapRow.t != null)
        ? round2OrNull(pSnapRow.t - winRow.t)
        : null;
      playerOutcome.fisPoints = pSnapRow.fp;
      playerOutcome.cupPoints = pSnapRow.cp || 0;
    }
  }

  return {
    eventId: event.id,
    standingsCount: standings.length,
    fisUpdate,
    playerOutcome,
    resultSnapshot,
  };
}

/**
 * Commits a finalized interactive raceWeekend.js session back into the career state
 * and resumes the calendar clock.
 */
export function commitCompletedPlayerRace(state, finalizedOrActiveWeekend = null) {
  const event = getEventById(state, state.activeRaceEventId);
  if (!event) {
    throw new Error('No active player race event to commit.');
  }
  const wk = finalizedOrActiveWeekend || state.activeRaceWeekend;
  const isAlreadyFinalized = Boolean(
    wk?.status === 'FINALIZED' || wk?.officialResults || wk?.standings || wk?.finalStandings || wk?.finalResults || wk?.results || wk?.classification || !wk?.run1
  );
  const finalResult = isAlreadyFinalized ? wk : finalizeRaceWeekend(wk);

  const out = commitRaceOutcome(state, event, finalResult, { includesPlayer: true });
  // Advance past the completed interactive race day so the clock moves cleanly to tomorrow
  if (state.currentDate === event.date) {
    const nextDate = addDaysIso(state.currentDate, 1);
    state.currentDate = nextDate;
    const inSeasonEnd = state.calendar?.inSeasonEndDate || `${state.seasonYear + 1}-04-15`;
    if (nextDate > inSeasonEnd) state.phase = "OFF_SEASON_PHASE_1";
  }
  state.updatedAt = new Date().toISOString();
  return out;
}

/**
 * Simulates a single background (or auto-resolved) calendar event via macroSolver.js.
 */
export async function simulateCalendarEvent(state, event, {
  includePlayer = false,
  venueLoader = loadVenue,
  useRaceWeekendForPlayer = false,
} = {}) {
  const field = buildEventStartField(state, event, { includePlayer });
  if (field.length < 3) {
    if (!state.completedEventIds.includes(event.id)) state.completedEventIds.push(event.id);
    return { eventId: event.id, skipped: true, reason: 'INSUFFICIENT_FIELD' };
  }

  const venueJson = await venueLoader(event.venueId);
  const resolvedTier = resolveMacroTier(event);

  let result;
  if (includePlayer && useRaceWeekendForPlayer) {
    const player = getPlayerAthlete(state);
    buildRaceEquipmentForAthlete(player, state.economy);
    result = simulateRaceWeekend({
      venueJson,
      courseId: event.courseId,
      discipline: event.discipline,
      tier: resolvedTier,
      athletes: field,
      playerAthleteId: player.id,
      seed: `${state.seed}:${event.id}`,
      isNightRace: Boolean(event.nightRace),
      run2Format: event.run2Format || 'STANDARD_30',
    });
  } else {
    result = solveMacroRace({
      venueJson,
      courseId: event.courseId,
      discipline: event.discipline,
      tier: resolvedTier,
      athletes: field,
      playerAthleteId: includePlayer ? state.playerId : null,
      seed: `${state.seed}:${event.id}`,
      isNightRace: Boolean(event.nightRace),
      run2Format: event.run2Format || 'STANDARD_30',
    });
  }

  return commitRaceOutcome(state, event, result, { includesPlayer: includePlayer });
}

// ─────────────────────────────────────────────────────────────────────────────
// Day-by-Day Clock & 4 Fast-Forward Modes
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Advances the career simulation by 1 calendar day during IN_SEASON.
 * Handles monthly financial settlement, weekly Wednesday FIS list publication,
 * background events, player race handoff/execution, and player daily action cards.
 */
export async function advanceOneDay(state, {
  actionId = null,
  actionDiscipline = 'GS',
  scoutTargets = [],
  interactivePlayerRaces = true,
  venueLoader = loadVenue,
} = {}) {
  if (state.phase !== 'IN_SEASON') {
    return {
      status: 'IN_OFF_SEASON',
      date: state.currentDate,
      phase: state.phase,
    };
  }

  if (state.activeRaceEventId && state.activeRaceWeekend) {
    return {
      status: 'PLAYER_RACE_READY',
      date: state.currentDate,
      event: getEventById(state, state.activeRaceEventId),
      weekend: state.activeRaceWeekend,
    };
  }

  const date = state.currentDate;
  const player = getPlayerAthlete(state);
  const policy = getFundingPolicy(player.finances?.fundingTier, player.nationality);
  const report = {
    status: 'DAY_COMPLETED',
    date,
    monthlySettlement: null,
    fisListPublished: null,
    backgroundRacesSimulated: 0,
    playerRaceOutcome: null,
    dailyAction: null,
  };

  // 1. Monthly settlement on the 1st of each month (deduplicated via settledMonths)
  const monthKey = date.slice(0, 7);
  if (date.endsWith('-01') && !state.settledMonths.includes(monthKey)) {
    report.monthlySettlement = settleMonthlyFinances(state.economy, player, {
      date,
      registry: state.fisRegistry,
    });
    state.settledMonths.push(monthKey);
  }

  // 2. Weekly FIS Points List publication (Wednesdays)
  const pubEntry = getFisPublishEntryForDate(state.calendar, date);
  if (pubEntry && !state.publishedListDates.includes(date)) {
    report.fisListPublished = publishWeeklyList(state.fisRegistry, date, {
      cutoffDateIso: pubEntry.cutoffDate,
      athletes: state.athletes,
    });
  syncBestFisForAllAthletes(state);
    state.publishedListDates.push(date);
  }

  // 3. Track injury missed days for Injury Protection eligibility
  if (isAthleteInjured(player)) {
    recordMissedInjuryDay(state.fisRegistry, player.id, 1);
  }

  // 4. Process all events scheduled on `date`
  const todaysEvents = getEventsOnDate(state, date);
  let playerEventToday = null;

  for (const evt of todaysEvents) {
    if (state.completedEventIds.includes(evt.id)) continue;

    const playerCanStart = !isAthleteInjured(player) || (
      canRaceHurt(player) && Boolean(state.playerSchedule.painkillerEventIds?.includes(evt.id))
    );
    const playerEntered = state.playerSchedule.enteredEventIds.includes(evt.id) && playerCanStart;
    if (playerEntered) {
      playerEventToday = evt;
      continue;
    }

    await simulateCalendarEvent(state, evt, { includePlayer: false, venueLoader });
    report.backgroundRacesSimulated += 1;
  }

  // 5. Handle Player Race Day (Interactive Pause OR Auto-Sim)
  if (playerEventToday) {
    // Update region & apply jet lag if inter-continental
    const tp = computeTravelPlan(state.travel?.currentRegion || 'ALPS', playerEventToday.macroRegion || 'ALPS');
    if (tp.interContinental && state.travel.currentRegion !== playerEventToday.macroRegion) {
      state.travel.jetLagDays = Math.max(state.travel.jetLagDays || 0, tp.jetLagDays);
    }
    state.travel.currentRegion = playerEventToday.macroRegion || state.travel.currentRegion;

    if (interactivePlayerRaces) {
      const prepared = await preparePlayerRaceWeekend(state, playerEventToday, { venueLoader });
      state.updatedAt = new Date().toISOString();
      return {
        ...report,
        status: 'PLAYER_RACE_READY',
        event: prepared.event,
        weekend: prepared.weekend,
        fieldSize: prepared.fieldSize,
      };
    }

    const simRes = await simulateCalendarEvent(state, playerEventToday, {
      includePlayer: true,
      venueLoader,
      useRaceWeekendForPlayer: false,
    });
    report.playerRaceOutcome = simRes.playerOutcome;
  } else {
    // 6. Non-race day: check if player is traveling toward an upcoming entered race
    const upcomingEntered = state.playerSchedule.enteredEventIds
      .map((id) => getEventById(state, id))
      .filter((e) => e && e.date > date)
      .sort((a, b) => a.date.localeCompare(b.date));
    const nextRace = upcomingEntered[0] || null;
    const daysUntilNextRace = nextRace ? diffDaysIso(date, nextRace.date) : 99;

    let isTravelDay = (state.travel?.travelDaysRemaining || 0) > 0;
    if (!isTravelDay && nextRace && nextRace.macroRegion && nextRace.macroRegion !== state.travel.currentRegion) {
      const tp = computeTravelPlan(state.travel.currentRegion, nextRace.macroRegion);
      if (tp.travelDays > 0 && daysUntilNextRace <= tp.travelDays + 1) {
        state.travel.travelDaysRemaining = tp.travelDays;
        state.travel.targetRegion = nextRace.macroRegion;
        if (tp.interContinental) {
          state.travel.jetLagDays = Math.max(state.travel.jetLagDays || 0, tp.jetLagDays);
        }
        isTravelDay = true;
      }
    }

    const chosenActionId = actionId || chooseAutoDailyAction(player, {
      currentDate: date,
      isTravelDay,
      lastSponsorMediaDate: state.economy.lastSponsorMediaDate,
      daysUntilNextRace,
    });

    const actionRes = executeDailyAction(player, {
      actionId: chosenActionId,
      discipline: actionDiscipline,
      currentDate: date,
      isTravelDay,
      jetLagDays: state.travel.jetLagDays || 0,
      lastSponsorMediaDate: state.economy.lastSponsorMediaDate,
      costCoveragePct: policy.costCoveragePct || 0,
      scoutTargets,
      sponsorContext: {
        activeSponsors: getActiveSponsorsList(state.economy),
        fedSponsorCutPct: policy.fedSponsorCutPct || 0,
      },
      applyBaselineTick: true,
    });

    if (actionRes.mediaDayExecuted) {
      state.economy.lastSponsorMediaDate = date;
    }
    state.travel.jetLagDays = actionRes.remainingJetLagDays;
    if (isTravelDay) {
      state.travel.travelDaysRemaining = Math.max(0, (state.travel.travelDaysRemaining || 1) - 1);
      if (state.travel.travelDaysRemaining === 0 && state.travel.targetRegion) {
        state.travel.currentRegion = state.travel.targetRegion;
      }
    }

    report.dailyAction = actionRes;
    state.dailyLog.push({
      date,
      actionId: actionRes.actionId,
      netEur: actionRes.netEur,
    });
    if (state.dailyLog.length > 120) state.dailyLog.splice(0, state.dailyLog.length - 120);
  }

  // 6b. Symmetrical Daily World Tick for all active AI athletes (sleep, training load, taper, injuries, winter flu)
  const daysToMajorM = getDaysUntilNextMajor(state, 'M', date);
  const daysToMajorW = getDaysUntilNextMajor(state, 'W', date);
  for (let i = 0; i < state.athletes.length; i++) {
    const a = state.athletes[i];
    if (!a || a.isPlayer || a.health?.retired) continue;
    if (isAthleteInjured(a)) {
      recordMissedInjuryDay(state.fisRegistry, a.id, 1);
    }
    const dMajor = a.gender === 'W' ? daysToMajorW : daysToMajorM;
    const isPeaking = dMajor >= 1 && dMajor <= 10 && a.tier === 'wc';
    tickAiDailyCondition(a, { dateIso: date, seed: state.seed, isPeaking });
  }
  if (playerEventToday && isAthleteIll(player)) {
    player.health.illness.daysRemaining = Math.max(0, player.health.illness.daysRemaining - 1);
    if (player.health.illness.daysRemaining === 0) {
      player.health.illness.active = null;
      player.health.illness.severity = 0;
    }
  }

  // 7. Advance clock to next calendar day & detect Apr 15 -> Apr 16 Off-Season transition
  const nextDate = addDaysIso(date, 1);
  state.currentDate = nextDate;
  state.updatedAt = new Date().toISOString();

  const inSeasonEnd = state.calendar?.inSeasonEndDate || `${state.seasonYear + 1}-04-15`;
  if (nextDate > inSeasonEnd) {
    state.phase = 'OFF_SEASON_PHASE_1';
    report.status = 'OFF_SEASON_STARTED';
  }

  return report;
}

/**
 * Executes one of the 4 Fast-Forward modes:
 * - 'ONE_DAY' (+1d)
 * - 'NEXT_RACE' (To Next Entered Player Race)
 * - 'NEXT_MONDAY' (To Next Monday)
 * - 'SEASON_END' (Through Apr 15, optionally running all 4 Off-Season phases)
 */
export async function fastForward(state, mode = 'ONE_DAY', {
  interactivePlayerRaces = true,
  venueLoader = loadVenue,
  venueIndex = null,
  autoRunOffSeason = false,
  offSeasonOptions = {},
  maxSafetyDays = 240,
} = {}) {
  if (!FAST_FORWARD_MODES.includes(mode)) {
    throw new Error(`Unknown fast-forward mode: ${mode}`);
  }

  const startDate = state.currentDate;
  let daysAdvanced = 0;
  let racesSimulated = 0;
  let playerRacesCompleted = 0;
  let lastStep = null;

  const limit = mode === 'ONE_DAY' ? 1 : maxSafetyDays;

  for (let i = 0; i < limit; i++) {
    if (state.phase !== 'IN_SEASON') break;

    lastStep = await advanceOneDay(state, {
      interactivePlayerRaces,
      venueLoader,
    });

    if (lastStep.status === 'PLAYER_RACE_READY') {
      return {
        mode,
        stopReason: 'PLAYER_RACE_READY',
        startDate,
        endDate: state.currentDate,
        daysAdvanced,
        racesSimulated,
        playerRacesCompleted,
        pendingRace: {
          event: lastStep.event,
          weekend: lastStep.weekend,
          fieldSize: lastStep.fieldSize,
        },
      };
    }

    daysAdvanced += 1;
    racesSimulated += lastStep.backgroundRacesSimulated || 0;
    if (lastStep.playerRaceOutcome) playerRacesCompleted += 1;

    if (lastStep.status === 'OFF_SEASON_STARTED') {
      let offSeasonSummary = null;
      if (mode === 'SEASON_END' && autoRunOffSeason && venueIndex) {
        offSeasonSummary = await runCompleteOffSeason(state, {
          venueIndex,
          venueLoader,
          ...offSeasonOptions,
        });
      }
      return {
        mode,
        stopReason: offSeasonSummary ? 'NEXT_SEASON_LAUNCHED' : 'OFF_SEASON_STARTED',
        startDate,
        endDate: state.currentDate,
        daysAdvanced,
        racesSimulated,
        playerRacesCompleted,
        offSeasonSummary,
      };
    }

    if (mode === 'NEXT_MONDAY' && getDayOfWeekIso(state.currentDate) === 1) {
      return {
        mode,
        stopReason: 'REACHED_MONDAY',
        startDate,
        endDate: state.currentDate,
        daysAdvanced,
        racesSimulated,
        playerRacesCompleted,
      };
    }

    if (mode === 'NEXT_RACE' && lastStep.playerRaceOutcome) {
      return {
        mode,
        stopReason: 'PLAYER_RACE_COMPLETED',
        startDate,
        endDate: state.currentDate,
        daysAdvanced,
        racesSimulated,
        playerRacesCompleted,
        lastPlayerRace: lastStep.playerRaceOutcome,
      };
    }
  }

  return {
    mode,
    stopReason: mode === 'ONE_DAY' ? 'ONE_DAY_DONE' : 'LIMIT_REACHED',
    startDate,
    endDate: state.currentDate,
    daysAdvanced,
    racesSimulated,
    playerRacesCompleted,
  };
}
