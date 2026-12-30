/**
 * Career Mode State Factory, Custom Player Creation & Pure Selectors.
 * All state properties are plain JSON-serializable objects/arrays for seamless
 * IndexedDB persistence via saveStore.js.
 *
 * Pure headless ES Module (zero DOM dependencies).
 */

import { HISTORICAL_PALMARES } from '../../../data/career/historicalPalmares.js';
import { createPlayerAthlete } from '../models/athlete.js';
import { VALID_DISCIPLINES } from '../race/fisPoints.js';
import {
  createFisRegistry,
  syncPublishedListToAthletes,
  getPublishedFisPoints,
  getPublishedWcslOverall,
} from './fisRegistry.js';
import { assignNationalSquads, getFundingPolicy, isActionableSquadOffer } from './federations.js';
import { generateSeasonCalendar } from './calendarGenerator.js';
import {
  createPlayerEconomyState,
  generateSponsorOffers,
  resolveEffectiveGearTier,
  GEAR_TIER_BY_COMPETITIVE_TIER,
} from './economy.js';

export const CAREER_SCHEMA_VERSION = 1;

export function createEmptySeasonStats() {
  return {
    racesStarted: 0,
    wins: 0,
    podiums: 0,
    wcStarts: 0,
    wcWins: 0,
    wcPodiums: 0,
    dnfs: 0,
    dnqs: 0,
    prizeEur: 0,
  };
}

export function createEmptyCareerStats(fisRegistry = null, athleteId = null) {
  const bestFisByDisc = {};
  for (const d of VALID_DISCIPLINES) {
    bestFisByDisc[d] = (fisRegistry && athleteId)
      ? getPublishedFisPoints(fisRegistry, athleteId, d)
      : 999.99;
  }
  return {
    racesStarted: 0,
    wins: 0,
    podiums: 0,
    wcStarts: 0,
    wcWins: 0,
    wcPodiums: 0,
    dnfs: 0,
    dnqs: 0,
    prizeEur: 0,
    globesWon: [],
    medals: [],
    cocTitles: [],
    bestFisByDisc,
  };
}

export function ensureAthleteCareerStats(athlete, fisRegistry = null) {
  if (!athlete) return null;
  if (!athlete.careerStats) {
    athlete.careerStats = createEmptyCareerStats(fisRegistry, athlete.id);
  } else {
    const cs = athlete.careerStats;
    if (typeof cs.wcStarts !== "number") cs.wcStarts = 0;
    if (typeof cs.dnqs !== "number") cs.dnqs = 0;
    if (!Array.isArray(cs.globesWon)) cs.globesWon = [];
    if (!Array.isArray(cs.medals)) cs.medals = [];
    if (!Array.isArray(cs.cocTitles)) cs.cocTitles = [];
    if (!cs.bestFisByDisc) cs.bestFisByDisc = createEmptyCareerStats(fisRegistry, athlete.id).bestFisByDisc;
  }
  return athlete.careerStats;
}


function mergeUniqueRecords(existing = [], incoming = [], keyFn) {
  const out = [];
  const seen = new Set();
  for (const item of [...(Array.isArray(incoming) ? incoming : []), ...(Array.isArray(existing) ? existing : [])]) {
    if (!item) continue;
    const k = keyFn(item);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ ...item });
  }
  return out;
}

export function seedHistoricalPalmares(athlete) {
  if (!athlete || athlete.isPlayer) return false;
  const hist = HISTORICAL_PALMARES[athlete.id];
  if (!hist) return false;
  const cs = ensureAthleteCareerStats(athlete);
  if (!cs || cs._palmaresSeeded) return false;

  const wcStarts = Number(hist.wcStarts || 0);
  const wcWins = Number(hist.wcWins || 0);
  const wcPodiums = Number(hist.wcPodiums || 0);

  // Additive so in-progress pre-palmarès saves keep races already simulated this season.
  // On brand new careers all existing counts are 0 so 0 + hist === hist.
  cs.wcStarts = Number(cs.wcStarts || 0) + wcStarts;
  cs.wcWins = Number(cs.wcWins || 0) + wcWins;
  cs.wcPodiums = Number(cs.wcPodiums || 0) + wcPodiums;
  cs.racesStarted = Math.max(Number(cs.racesStarted || 0) + wcStarts, cs.wcStarts);
  cs.wins = Math.max(Number(cs.wins || 0) + wcWins, cs.wcWins);
  cs.podiums = Math.max(Number(cs.podiums || 0) + wcPodiums, cs.wcPodiums);

  if (Array.isArray(hist.globesWon) && hist.globesWon.length) {
    cs.globesWon = mergeUniqueRecords(
      cs.globesWon,
      hist.globesWon,
      (g) => `${g.seasonYear}:${String(g.discipline || '').toLowerCase()}`
    );
  }
  if (Array.isArray(hist.medals) && hist.medals.length) {
    cs.medals = mergeUniqueRecords(
      cs.medals,
      hist.medals,
      (m) => `${m.seasonYear ?? m.year}:${String(m.category || '').toUpperCase()}:${String(m.discipline || '').toUpperCase()}:${String(m.medal || '').toUpperCase()}`
    );
  }
  if (Array.isArray(hist.cocTitles) && hist.cocTitles.length) {
    cs.cocTitles = mergeUniqueRecords(
      cs.cocTitles,
      hist.cocTitles,
      (c) => `${c.seasonYear}:${String(c.tour || '').toUpperCase()}:${String(c.discipline || '').toLowerCase()}`
    );
  }
  cs._palmaresSeeded = true;
  return true;
}

export function migrateCareerPalmares(state) {
  if (!state || !Array.isArray(state.athletes)) return 0;
  let migrated = 0;
  for (const a of state.athletes) {
    if (!a || a.isPlayer) continue;
    if (seedHistoricalPalmares(a)) migrated += 1;
  }
  return migrated;
}

export function syncBestFisForAllAthletes(state) {
  if (!state?.athletes || !state?.fisRegistry) return;
  for (const athlete of state.athletes) {
    if (athlete.health?.retired) continue;
    const cs = ensureAthleteCareerStats(athlete, state.fisRegistry);
    for (const d of VALID_DISCIPLINES) {
      const liveFis = getPublishedFisPoints(state.fisRegistry, athlete.id, d);
      if (liveFis < (cs.bestFisByDisc[d] ?? 999.99)) {
        cs.bestFisByDisc[d] = liveFis;
      }
    }
    if (athlete.id === state.playerId && state.careerStats) {
      state.careerStats.bestFisByDisc = { ...cs.bestFisByDisc };
    }
  }
}

export function recordStandingsCareerStats(state, event, standings = [], {
  seasonYear = null,
  updateCurrentSeasonStats = true,
} = {}) {
  if (!state || !event || !Array.isArray(standings) || standings.length === 0) return;

  const rowById = new Map();
  for (const row of standings) {
    if (row?.athleteId) rowById.set(row.athleteId, row);
  }
  if (rowById.size === 0) return;

  const isWc = event.category === "WC" || event.category === "WC_FINALS";
  const isJuniorMajor = event.category === "JWSC" || event.category === "WJC";
  const isMajor = event.category === "WSC" || event.category === "OWG" || isJuniorMajor;
  const year = seasonYear ?? state.seasonYear;

  if (state.currentSeasonStats) {
    if (typeof state.currentSeasonStats.wcStarts !== "number") state.currentSeasonStats.wcStarts = 0;
    if (typeof state.currentSeasonStats.dnqs !== "number") state.currentSeasonStats.dnqs = 0;
  }

  for (const athlete of state.athletes) {
    const row = rowById.get(athlete.id);
    if (!row) continue;

    const status = row.status || (row.rank != null ? "FINISHED" : "DNF");
    if (status === "DNS") continue;

    const cs = ensureAthleteCareerStats(athlete, state.fisRegistry);
    const isPlayer = athlete.id === state.playerId;
    const prize = Math.round(row.prizeEur || 0);

    cs.racesStarted += 1;
    if (isWc) cs.wcStarts += 1;
    cs.prizeEur += prize;

    if (isPlayer && updateCurrentSeasonStats && state.currentSeasonStats) {
      state.currentSeasonStats.racesStarted += 1;
      if (isWc) state.currentSeasonStats.wcStarts += 1;
      state.currentSeasonStats.prizeEur += prize;
    }

    if (status === "FINISHED" && row.rank != null) {
      if (row.rank === 1) {
        cs.wins += 1;
        if (isWc) cs.wcWins += 1;
        if (isPlayer && updateCurrentSeasonStats && state.currentSeasonStats) {
          state.currentSeasonStats.wins += 1;
          if (isWc) state.currentSeasonStats.wcWins += 1;
        }
      }
      if (row.rank <= 3) {
        cs.podiums += 1;
        if (isWc) cs.wcPodiums += 1;
        if (isPlayer && updateCurrentSeasonStats && state.currentSeasonStats) {
          state.currentSeasonStats.podiums += 1;
          if (isWc) state.currentSeasonStats.wcPodiums += 1;
        }
        if (isMajor) {
          cs.medals.push({
            seasonYear: year,
            category: isJuniorMajor ? "JWSC" : event.category,
            discipline: event.discipline,
            rank: row.rank,
            medal: row.rank === 1 ? "GOLD" : (row.rank === 2 ? "SILVER" : "BRONZE"),
            venue: event.venueName,
          });
        }
      }
    } else if (status === "DNQ") {
      cs.dnqs += 1;
      if (isPlayer && updateCurrentSeasonStats && state.currentSeasonStats) {
        state.currentSeasonStats.dnqs += 1;
      }
    } else if (status === "DNF" || status === "DSQ") {
      cs.dnfs += 1;
      if (isPlayer && updateCurrentSeasonStats && state.currentSeasonStats) {
        state.currentSeasonStats.dnfs += 1;
      }
    }

    if (event.discipline && VALID_DISCIPLINES.includes(event.discipline)) {
      const liveFis = getPublishedFisPoints(state.fisRegistry, athlete.id, event.discipline);
      if (liveFis < (cs.bestFisByDisc[event.discipline] ?? 999.99)) {
        cs.bestFisByDisc[event.discipline] = liveFis;
      }
    }

    if (isPlayer) {
      state.careerStats = {
        ...cs,
        globesWon: cs.globesWon.map((g) => ({ ...g })),
        medals: cs.medals.map((m) => ({ ...m })),
        cocTitles: (cs.cocTitles || []).map((c) => ({ ...c })),
        bestFisByDisc: { ...cs.bestFisByDisc },
      };
    }
  }
}

/**
 * Creates a brand-new Alpine Career Mode state starting on Oct 1 of `seasonYear` (default 2026).
 */
export function createNewCareer({
  slotId = 'slot_1',
  careerName = 'Alpine Career',
  seasonYear = 2026,
  seed = 'alpine-career-2026',
  playerConfig = {},
  menRoster = [],
  womenRoster = [],
  venueIndex,
  startingBalanceEur = null,
  autoSignInitialSponsors = false,
} = {}) {
  if (!venueIndex) {
    throw new Error('createNewCareer requires venueIndex (call loadVenueIndex() first).');
  }

  // 1. Create custom player athlete
  const player = createPlayerAthlete({
    id: playerConfig.id || 'player_main',
    name: playerConfig.name || 'Alex Mercer',
    gender: playerConfig.gender === 'W' ? 'W' : 'M',
    nationality: (playerConfig.nationality || 'AUT').toUpperCase(),
    club: playerConfig.club || null,
    age: playerConfig.age ?? 17,
    birthDate: playerConfig.birthDate || null,
    seasonYear,
    tier: playerConfig.tier || 'entry',
    disciplineBias: playerConfig.disciplineBias || null,
    archetype: playerConfig.archetype || 'balanced',
    seed: playerConfig.seed || `${seed}:player`,
    intrinsic: playerConfig.intrinsic || {},
    careerDna: playerConfig.careerDna || {},
    extrinsic: playerConfig.extrinsic || {},
    disciplineCraft: playerConfig.disciplineCraft || null,
    condition: playerConfig.condition || {},
    health: playerConfig.health || {},
    finances: playerConfig.finances || {},
    fis: playerConfig.fis || {},
    skiTechTier: playerConfig.skiTechTier || null,
    revealAll: true,
  });
  player.isPlayer = true;

  if (startingBalanceEur != null && player.finances) {
    player.finances.balanceEur = Math.round(startingBalanceEur);
  } else if (player.finances && typeof player.finances.balanceEur !== 'number') {
    player.finances.balanceEur = 8500;
  }

  // 2. Clone active world roster (AI athletes) + inject player
  const athletes = [];
  for (const raw of [...menRoster, ...womenRoster]) {
    if (!raw || raw.id === player.id) continue;
    const copy = structuredClone(raw);
    copy.isPlayer = false;
    if (!copy.equipmentSlots) {
      copy.equipmentSlots = {
        quiverIds: [],
        activeByDiscipline: { DH: null, SG: null, GS: null, SL: null },
        skiTechTier: 'self_tuned',
      };
    }
    copy.equipmentSlots.gearTier = GEAR_TIER_BY_COMPETITIVE_TIER[copy.tier] || 'used_club';
    athletes.push(copy);
  }
  athletes.push(player);

  // 3. Build FIS Points & Rolling 12-Month WCSL Registry
  const anchorDate = `${seasonYear}-10-01`;
  const fisRegistry = createFisRegistry(athletes, {
    seasonYear,
    anchorDate,
  });
  syncPublishedListToAthletes(fisRegistry, athletes);
  for (const a of athletes) {
    ensureAthleteCareerStats(a, fisRegistry);
    seedHistoricalPalmares(a);
  }

  // 4. Initial National Squads (apply to AI immediately; capture offer for Player)
  const squadInit = assignNationalSquads(athletes, fisRegistry, {
    seasonYear,
    playerId: player.id,
    applyToAi: true,
  });
  const rawSquadOffer = squadInit?.playerOffer || squadInit?.offersByAthleteId?.[player.id] || null;
  const playerSquadStatus = squadInit?.playerSquadStatus || rawSquadOffer || null;
  const pendingSquadOffer = isActionableSquadOffer(rawSquadOffer) ? rawSquadOffer : null;

  // 5. Initialize Streamlined Option B Economy & 3-Slot Sponsor Offers
  const economy = createPlayerEconomyState(player, { seasonYear });
  const pendingSponsorOffers = generateSponsorOffers(player, fisRegistry, {
    seasonYear,
    seed: `${seed}:sp:${seasonYear}`,
  });
  if (autoSignInitialSponsors && pendingSponsorOffers?.offersBySlot) {
    for (const [slot, list] of Object.entries(pendingSponsorOffers.offersBySlot)) {
      if (list?.[0]) economy.sponsorSlots[slot] = { ...list[0] };
    }
  }
  resolveEffectiveGearTier(economy, player);

  // 6. Generate Full Season Calendar
  const calendar = generateSeasonCalendar(venueIndex, {
    seasonYear,
    seed: `${seed}:cal:${seasonYear}`,
  });

  const nowIso = new Date().toISOString();

  return {
    schemaVersion: CAREER_SCHEMA_VERSION,
    slotId,
    careerName,
    seed,
    createdAt: nowIso,
    updatedAt: nowIso,
    seasonYear,
    currentDate: calendar.seasonStartDate || anchorDate,
    phase: 'IN_SEASON', // 'IN_SEASON' | 'OFF_SEASON_PHASE_1' .. 'OFF_SEASON_PHASE_4'
    playerId: player.id,
    targetRosterSize: athletes.length,

    athletes,
    fisRegistry,
    economy,
    calendar,

    pendingSquadOffer,
    playerSquadStatus,
    pendingSponsorOffers,

    travel: {
      currentRegion: 'ALPS',
      targetRegion: 'ALPS',
      travelDaysRemaining: 0,
      jetLagDays: 0,
    },

    playerSchedule: {
      enteredEventIds: [],
      completedPlayerEvents: [],
    },

    completedEventIds: [],
    raceResultsByEventId: {},
    publishedListDates: [anchorDate],
    settledMonths: [`${seasonYear}-10`],
    olympicDelegationsByGender: {},

    activeRaceEventId: null,
    activeRaceWeekend: null,

    currentSeasonStats: createEmptySeasonStats(),

    careerStats: structuredClone(player.careerStats),

    seasonArchives: [],
    hallOfFame: [],
    dailyLog: [],
    newsFeed: [
      {
        date: anchorDate,
        type: 'CAREER_START',
        headline: `${player.name} (${player.nationality}) launches ${calendar.seasonLabel} alpine campaign.`,
      },
    ],
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Pure State Selectors & Utility Helpers
// ─────────────────────────────────────────────────────────────────────────────

export function getPlayerAthlete(state) {
  return state?.athletes?.find((a) => a.id === state.playerId) || null;
}

export function getAthleteById(state, athleteId) {
  return state?.athletes?.find((a) => a.id === athleteId) || null;
}

export function getActiveAthletes(state, gender = null) {
  return (state?.athletes || []).filter((a) => {
    if (a.health?.retired) return false;
    if (gender && a.gender !== gender) return false;
    return true;
  });
}

export function getEventsOnDate(state, dateIso) {
  const all = state?.calendar?.inSeasonEvents || state?.calendar?.events || [];
  return all.filter((e) => e.date === dateIso);
}

export function getEventById(state, eventId) {
  const all = state?.calendar?.events || [];
  return all.find((e) => e.id === eventId) || null;
}

export function addNewsItem(state, { date, type = 'INFO', headline }) {
  if (!state.newsFeed) state.newsFeed = [];
  state.newsFeed.push({ date: date || state.currentDate, type, headline });
  if (state.newsFeed.length > 250) {
    state.newsFeed.splice(0, state.newsFeed.length - 250);
  }
}

export function buildCareerSummary(state) {
  const player = getPlayerAthlete(state);
  const fisByDisc = {};
  for (const d of VALID_DISCIPLINES) {
    fisByDisc[d] = player ? getPublishedFisPoints(state.fisRegistry, player.id, d) : 999.99;
  }
  const policy = player ? getFundingPolicy(player.finances?.fundingTier, player.nationality) : null;

  return {
    slotId: state.slotId,
    careerName: state.careerName,
    seasonYear: state.seasonYear,
    seasonLabel: state.calendar?.seasonLabel || `${state.seasonYear}/${String(state.seasonYear + 1).slice(-2)}`,
    currentDate: state.currentDate,
    phase: state.phase,
    activeRosterCount: getActiveAthletes(state).length,
    seasonsCompleted: state.seasonArchives.length,
    player: player ? {
      id: player.id,
      name: player.name,
      gender: player.gender,
      nationality: player.nationality,
      age: player.age,
      tier: player.tier,
      fundingTier: player.finances?.fundingTier || 'self_funded',
      costCoveragePct: policy?.costCoveragePct ?? 0,
      balanceEur: player.finances?.balanceEur ?? 0,
      gearTier: resolveEffectiveGearTier(state.economy, player),
      skiTechTier: player.equipmentSlots?.skiTechTier || 'self_tuned',
      wcslOverall: getPublishedWcslOverall(state.fisRegistry, player.id),
      fisByDisc,
      condition: { ...(player.condition || {}) },
      injured: Boolean(player.health?.injury?.active && (player.health.injury.recoveryDays || 0) > 0),
    } : null,
    careerStats: { ...(state.careerStats || {}) },
  };
}
