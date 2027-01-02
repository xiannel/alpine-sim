// Lightweight Lore JSON Exporter for alpine-sim
// Produces compact, LLM-readable Race & Season JSON payloads without dumping
// the 5,001-athlete roster. Android WebView-safe (no node: imports, safe copy/share).

import { getPlayerAthlete } from '../engine/career/careerState.js';
import {
  getPublishedFisPoints,
  getPublishedWcslOverall,
  getPublishedWcslPoints,
  getWcStandings,
  getWcslStandings,
} from '../engine/career/fisRegistry.js';
import * as economyMod from '../engine/career/economy.js';

const DISCIPLINES = ['DH', 'SG', 'GS', 'SL'];
const MAJOR_CATEGORIES = new Set(['WC', 'WC_FINALS', 'WCF', 'WSC', 'OWG', 'WJC', 'JWSC']);
const MAX_NEWS_ITEMS = 80;

function finiteOrNull(val) {
  if (val == null || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function round1(val) {
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n * 10) / 10 : 0;
}

function round2(val) {
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function sanitizeSlug(raw, fallback = 'export') {
  const s = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return s || fallback;
}

function resolveSeasonLabel(state) {
  if (state?.calendar?.seasonLabel) return state.calendar.seasonLabel;
  const y = Number(state?.seasonYear);
  if (Number.isFinite(y) && y > 0) {
    return `${y}/${String(y + 1).slice(-2)}`;
  }
  return null;
}

function summarizeInjury(health) {
  const inj = health?.injury;
  if (!inj || !inj.active || !(Number(inj.recoveryDays) > 0)) return null;
  return {
    type: inj.name || inj.type || inj.label || 'Injury',
    zone: inj.zone || inj.bodyPart || null,
    severity: inj.severity ?? null,
    recoveryDays: Math.ceil(Number(inj.recoveryDays)),
  };
}

function summarizeIllness(health) {
  const ill = health?.illness;
  if (!ill || !ill.active || !(Number(ill.recoveryDays) > 0)) return null;
  return {
    type: ill.name || ill.type || ill.label || 'Illness',
    severity: ill.severity ?? null,
    recoveryDays: Math.ceil(Number(ill.recoveryDays)),
  };
}

function summarizeCondition(condition) {
  const c = condition || {};
  return {
    acuteFatigue: round1(c.acuteFatigue ?? 0),
    chronicLoad: round1(c.chronicLoad ?? 0),
    sharpness: round1(c.sharpness ?? 50),
    form: round1(c.form ?? 50),
    morale: round1(c.morale ?? 50),
    supercompPct: Math.round(Math.max(0, Math.min(1, Number(c.supercompBonus ?? 0))) * 100),
    momentumStreak: Math.round(Number(c.momentumStreak ?? 0)),
    crashYips: round1(c.crashYips ?? 0),
    painkillerActive: Boolean(c.painkillerActive),
  };
}

function summarizeWear(health) {
  const w = health?.wear || {};
  return {
    knees: round1(w.knees ?? 100),
    back: round1(w.back ?? 100),
    upperBody: round1(w.upperBody ?? 100),
    head: round1(w.head ?? 100),
  };
}

function readFisPointsMap(registry, athleteId) {
  const out = {};
  for (const d of DISCIPLINES) {
    const v = registry && athleteId ? getPublishedFisPoints(registry, athleteId, d) : null;
    out[d] = Number.isFinite(v) ? round2(v) : null;
  }
  return out;
}

function readActiveSponsors(economyState) {
  if (typeof economyMod.getActiveSponsorsList !== 'function' || !economyState) return [];
  try {
    return economyMod.getActiveSponsorsList(economyState).map((s) => ({
      slot: s.slot || s.category || null,
      brandName: s.brandName || s.name || s.id || 'Sponsor',
      tier: s.tier || null,
    }));
  } catch {
    return [];
  }
}

function readPrestigeTotal(player, state) {
  if (!player) return null;
  if (typeof economyMod.computePrestigeBreakdown === 'function' && state?.fisRegistry) {
    try {
      const bd = economyMod.computePrestigeBreakdown(player, state.fisRegistry, {
        economyState: state.economy,
      });
      if (bd && Number.isFinite(Number(bd.total))) {
        return Math.round(Number(bd.total) * 10) / 10;
      }
    } catch {
      // Fall through to cached field
    }
  }
  const raw = player.prestige ?? state?.economy?.prestige ?? null;
  return Number.isFinite(Number(raw)) ? round1(raw) : null;
}

function buildAthleteLookup(state) {
  const map = new Map();
  for (const a of (state?.athletes || [])) {
    if (a?.id) map.set(a.id, a);
  }
  return map;
}

function buildStandingsSummaryForPlayer(state, player) {
  if (!state?.fisRegistry || !player) return null;
  const reg = state.fisRegistry;
  const gender = player.gender || 'M';
  const wcslOverallPts = getPublishedWcslOverall(reg, player.id);
  const wcslOverallList = getWcslStandings(reg, gender, 'overall');
  const wcslRow = wcslOverallList.find((r) => r.athleteId === player.id) || null;

  const wcOverallList = getWcStandings(reg, gender, 'overall');
  const wcOverallRow = wcOverallList.find((r) => r.athleteId === player.id) || null;

  const wcByDisc = {};
  for (const d of DISCIPLINES) {
    const dList = getWcStandings(reg, gender, d);
    const dRow = dList.find((r) => r.athleteId === player.id) || null;
    wcByDisc[d] = {
      wcPoints: dRow?.points ?? 0,
      wcRank: dRow?.rank ?? null,
      wcslPoints: round1(getPublishedWcslPoints(reg, player.id, d)),
    };
  }

  return {
    wcslOverallPoints: round1(wcslOverallPts ?? 0),
    wcslOverallRank: wcslRow?.rank ?? null,
    wcOverallPoints: wcOverallRow?.points ?? 0,
    wcOverallRank: wcOverallRow?.rank ?? null,
    wcByDisc,
  };
}

function buildPlayerContext(state, snapshot, playerOutcome) {
  if (!state) return null;
  const player = getPlayerAthlete(state);
  if (!player) return null;

  const eventId = snapshot?.eventId ?? null;
  const archivedOutcome = playerOutcome
    || (eventId
      ? (state.playerSchedule?.completedPlayerEvents || []).find((e) => e.eventId === eventId)
      : null)
    || null;

  const snapRows = Array.isArray(snapshot?.rows) ? snapshot.rows : [];
  const playerSnapRow = snapRows.find((r) => r.p === 1 || r.id === player.id) || null;
  const winnerRow = snapRows.find((r) => r.s === 'FINISHED' && Number.isFinite(r.t)) || null;

  let outcome = null;
  if (archivedOutcome || playerSnapRow) {
    const status = archivedOutcome?.status || playerSnapRow?.s || 'DNS';
    const timeSec = finiteOrNull(archivedOutcome?.timeSec ?? playerSnapRow?.t);
    const gapSec = archivedOutcome?.gapSec != null
      ? finiteOrNull(archivedOutcome.gapSec)
      : (status === 'FINISHED' && winnerRow && timeSec != null
        ? round2(timeSec - winnerRow.t)
        : null);
    outcome = {
      status,
      rank: status === 'FINISHED' ? (archivedOutcome?.rank ?? playerSnapRow?.r ?? null) : null,
      bib: playerSnapRow?.b ?? null,
      timeSec,
      gapSec,
      movement: Number.isFinite(playerSnapRow?.m) ? playerSnapRow.m : null,
      cupPoints: Number(playerSnapRow?.cp || 0),
      fisPoints: finiteOrNull(archivedOutcome?.fisPoints ?? playerSnapRow?.fp),
      prizeEur: Math.round(Number(archivedOutcome?.prizeEur || 0)),
      sponsorBonusEur: Math.round(Number(archivedOutcome?.sponsorBonusEur || 0)),
    };
  }

  const disc = snapshot?.discipline;
  const standings = buildStandingsSummaryForPlayer(state, player);
  const discStanding = disc && standings?.wcByDisc?.[disc] ? standings.wcByDisc[disc] : null;
  const cond = summarizeCondition(player.condition);

  return {
    id: player.id,
    name: player.name,
    nation: player.nationality,
    gender: player.gender,
    age: player.age,
    tier: player.tier || null,
    fundingTier: player.finances?.fundingTier || 'self_funded',
    outcome,
    fisPoints: readFisPointsMap(state.fisRegistry, player.id),
    wcslOverallPoints: standings?.wcslOverallPoints ?? 0,
    wcslOverallRank: standings?.wcslOverallRank ?? null,
    wcOverallPoints: standings?.wcOverallPoints ?? 0,
    wcOverallRank: standings?.wcOverallRank ?? null,
    disciplineStanding: disc ? { discipline: disc, ...discStanding } : null,
    prestige: readPrestigeTotal(player, state),
    momentumStreak: cond.momentumStreak,
    condition: cond,
    health: {
      injury: summarizeInjury(player.health),
      illness: summarizeIllness(player.health),
      wear: summarizeWear(player.health),
    },
    activeSponsors: readActiveSponsors(state.economy),
    balanceEur: Math.round(Number(player.finances?.balanceEur || 0)),
  };
}

function findCalendarEvent(state, eventId) {
  if (!state?.calendar?.events || !eventId) return null;
  return state.calendar.events.find((e) => e.id === eventId) || null;
}

export function buildRaceLoreJson(state, snapshot, { playerOutcome = null } = {}) {
  if (!snapshot) return null;
  const calEvt = findCalendarEvent(state, snapshot.eventId);
  const rows = Array.isArray(snapshot.rows) ? snapshot.rows : [];
  const playerId = snapshot.playerId || state?.playerId || null;

  const leaderRow = rows.find((r) => r.s === 'FINISHED' && Number.isFinite(r.t)) || null;
  const leaderTime = leaderRow ? leaderRow.t : null;

  const starterCount = Number.isFinite(snapshot.starterCount)
    ? snapshot.starterCount
    : rows.filter((r) => r.s !== 'DNS').length;
  const finisherCount = Number.isFinite(snapshot.finisherCount)
    ? snapshot.finisherCount
    : rows.filter((r) => r.s === 'FINISHED').length;
  const dnqCount = Number.isFinite(snapshot.dnqCount)
    ? snapshot.dnqCount
    : rows.filter((r) => r.s === 'DNQ').length;
  const dnfCount = Number.isFinite(snapshot.dnfCount)
    ? snapshot.dnfCount
    : rows.filter((r) => r.s === 'DNF' || r.s === 'DNF1' || r.s === 'DNF2' || r.s === 'DSQ').length;

  const eventBlock = {
    eventId: snapshot.eventId ?? null,
    name: snapshot.name ?? calEvt?.name ?? null,
    date: snapshot.date ?? calEvt?.date ?? null,
    venue: snapshot.venueName || calEvt?.venueName || snapshot.name || null,
    venueId: snapshot.venueId ?? calEvt?.venueId ?? null,
    country: snapshot.country ?? calEvt?.country ?? null,
    course: snapshot.courseName || snapshot.course || calEvt?.courseName || calEvt?.courseId || null,
    tour: snapshot.tour ?? calEvt?.tour ?? null,
    category: snapshot.category ?? calEvt?.category ?? null,
    discipline: snapshot.discipline ?? calEvt?.discipline ?? null,
    gender: snapshot.gender ?? calEvt?.gender ?? null,
    isTwoRun: Boolean(snapshot.isTwoRun),
    nightRace: Boolean(snapshot.nightRace ?? calEvt?.nightRace),
    cancelled: Boolean(snapshot.cancelled),
    penalty: finiteOrNull(snapshot.penalty),
    counts: {
      starters: starterCount,
      finishers: finisherCount,
      dnq: dnqCount,
      dnfOrDsq: dnfCount,
    },
  };

  if (snapshot.weather != null) eventBlock.weather = snapshot.weather;
  if (snapshot.jury != null) eventBlock.jury = snapshot.jury;
  if (snapshot.conditions != null) eventBlock.conditions = snapshot.conditions;

  const results = rows.map((r) => {
    const status = r.s || 'DNS';
    const totalTime = status === 'FINISHED' ? finiteOrNull(r.t) : null;
    const diff = status === 'FINISHED' && leaderTime != null && totalTime != null
      ? round2(totalTime - leaderTime)
      : null;
    return {
      rank: status === 'FINISHED' ? (r.r ?? null) : null,
      bib: r.b ?? null,
      name: r.n || r.id || 'Athlete',
      nation: r.c || null,
      run1: finiteOrNull(r.r1),
      run2: finiteOrNull(r.r2),
      run1Rank: finiteOrNull(r.r1r),
      totalTime,
      diff,
      movement: Number.isFinite(r.m) ? r.m : null,
      status,
      cupPoints: Number(r.cp || 0),
      fisPoints: finiteOrNull(r.fp),
      isPlayer: Boolean(r.p === 1 || (playerId && r.id === playerId)),
    };
  });

  const payload = {
    schema: 'alpine-sim-race-lore-v1',
    exportedAt: new Date().toISOString(),
    seasonLabel: resolveSeasonLabel(state),
    event: eventBlock,
    results,
  };

  const playerContext = buildPlayerContext(state, snapshot, playerOutcome);
  if (playerContext) payload.playerContext = playerContext;

  return payload;
}

function buildCompactPodium(snapshot, playerId) {
  const rows = Array.isArray(snapshot?.rows) ? snapshot.rows : [];
  const finishers = rows.filter((r) => r.s === 'FINISHED' && Number.isFinite(r.t));
  const leaderTime = finishers[0]?.t ?? null;
  return finishers.slice(0, 3).map((r) => ({
    rank: r.r ?? null,
    bib: r.b ?? null,
    name: r.n || r.id || 'Athlete',
    nation: r.c || null,
    timeSec: round2(r.t),
    diff: leaderTime != null ? round2(r.t - leaderTime) : null,
    isPlayer: Boolean(r.p === 1 || (playerId && r.id === playerId)),
  }));
}

function compactCareerStats(cs) {
  if (!cs) return null;
  return {
    racesStarted: Number(cs.racesStarted || 0),
    wins: Number(cs.wins || 0),
    podiums: Number(cs.podiums || 0),
    wcStarts: Number(cs.wcStarts || 0),
    wcWins: Number(cs.wcWins || 0),
    wcPodiums: Number(cs.wcPodiums || 0),
    dnfs: Number(cs.dnfs || 0),
    dnqs: Number(cs.dnqs || 0),
    prizeEur: Math.round(Number(cs.prizeEur || 0)),
    bestFisByDisc: cs.bestFisByDisc ? { ...cs.bestFisByDisc } : null,
    globesWon: Array.isArray(cs.globesWon) ? cs.globesWon.map((g) => ({ ...g })) : [],
    medals: Array.isArray(cs.medals) ? cs.medals.map((m) => ({ ...m })) : [],
    cocTitles: Array.isArray(cs.cocTitles) ? cs.cocTitles.map((t) => ({ ...t })) : [],
  };
}

function enrichStandingRow(row, athleteMap, playerId, pointsKey) {
  const ath = athleteMap.get(row.athleteId);
  return {
    rank: row.rank,
    name: ath?.name || row.athleteId,
    nation: row.nationality || ath?.nationality || null,
    points: round1(row[pointsKey] ?? 0),
    ...(pointsKey === 'points' && row.wcsl != null ? { wcsl: round1(row.wcsl) } : {}),
    isPlayer: row.athleteId === playerId,
  };
}

export function buildSeasonLoreJson(state) {
  if (!state) return null;
  const player = getPlayerAthlete(state);
  const playerId = player?.id || state.playerId || null;
  const gender = player?.gender || 'M';
  const seasonLabel = resolveSeasonLabel(state);
  const athleteMap = buildAthleteLookup(state);

  // Player summary (compact; never dumps full roster)
  let playerBlock = null;
  if (player) {
    const cond = summarizeCondition(player.condition);
    const body = player.intrinsic || {};
    const ext = player.extrinsic || {};
    playerBlock = {
      bio: {
        id: player.id,
        name: player.name,
        gender: player.gender,
        nationality: player.nationality,
        age: player.age,
        birthDate: player.birthDate ?? null,
        heightM: finiteOrNull(body.currentHeightM ?? body.adultHeightM ?? player.heightM),
        massKg: finiteOrNull(ext.massKg ?? player.massKg),
        skeletalFrame: body.skeletalFrame ?? player.skeletalFrame ?? null,
        disciplineBias: player.disciplineBias ?? null,
        club: player.club ?? null,
      },
      nature: {
        name: body.nature ?? player.nature ?? null,
        tier: body.natureTier ?? player.natureTier ?? null,
        agingCurve: body.agingCurve ?? player.agingCurve ?? null,
      },
      tier: player.tier || null,
      fundingTier: player.finances?.fundingTier || 'self_funded',
      balanceEur: Math.round(Number(player.finances?.balanceEur || 0)),
      prestige: readPrestigeTotal(player, state),
      momentumStreak: cond.momentumStreak,
      condition: cond,
      wear: summarizeWear(player.health),
      injury: summarizeInjury(player.health),
      illness: summarizeIllness(player.health),
      fisPoints: readFisPointsMap(state.fisRegistry, player.id),
      standings: buildStandingsSummaryForPlayer(state, player),
      activeSponsors: readActiveSponsors(state.economy),
      currentSeasonStats: state.currentSeasonStats ? { ...state.currentSeasonStats } : null,
      careerStats: compactCareerStats(state.careerStats || player.careerStats),
    };
  }

  // Completed player races enriched with podium/winner from archived snapshots
  const completedPlayerEvents = Array.isArray(state.playerSchedule?.completedPlayerEvents)
    ? state.playerSchedule.completedPlayerEvents
    : [];
  const resultsMap = state.raceResultsByEventId || {};

  const playerRaces = completedPlayerEvents.map((ev) => {
    const snap = ev?.eventId ? resultsMap[ev.eventId] : null;
    const podium = snap ? buildCompactPodium(snap, playerId) : [];
    const win = podium[0] || (ev?.winnerName ? {
      rank: 1,
      name: ev.winnerName,
      nation: ev.winnerCountry ?? null,
      timeSec: finiteOrNull(ev.winnerTimeSec),
    } : null);
    return {
      eventId: ev.eventId ?? null,
      date: ev.date ?? snap?.date ?? null,
      name: ev.name ?? snap?.name ?? null,
      venue: snap?.venueName || ev.name || null,
      country: snap?.country ?? null,
      category: ev.category ?? snap?.category ?? null,
      tour: snap?.tour ?? null,
      discipline: ev.discipline ?? snap?.discipline ?? null,
      status: ev.status ?? 'DNS',
      rank: ev.status === 'FINISHED' ? (ev.rank ?? null) : null,
      timeSec: finiteOrNull(ev.timeSec),
      gapSec: finiteOrNull(ev.gapSec),
      fisPoints: finiteOrNull(ev.fisPoints),
      prizeEur: Math.round(Number(ev.prizeEur || 0)),
      sponsorBonusEur: Math.round(Number(ev.sponsorBonusEur || 0)),
      winner: win,
      podium,
    };
  });

  // Compact Top-3 podiums for major tours this season
  const majorTourPodiums = Object.values(resultsMap)
    .filter((snap) => snap && !snap.cancelled && MAJOR_CATEGORIES.has(String(snap.category || '').toUpperCase()))
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || String(a.eventId || '').localeCompare(String(b.eventId || '')))
    .map((snap) => {
      const podium = buildCompactPodium(snap, playerId);
      const pRow = playerId ? (snap.rows || []).find((r) => r.p === 1 || r.id === playerId) : null;
      const entry = {
        eventId: snap.eventId ?? null,
        date: snap.date ?? null,
        name: snap.name ?? null,
        venue: snap.venueName || snap.name || null,
        country: snap.country ?? null,
        category: snap.category ?? null,
        discipline: snap.discipline ?? null,
        gender: snap.gender ?? null,
        penalty: finiteOrNull(snap.penalty),
        starters: snap.starterCount ?? null,
        finishers: snap.finisherCount ?? null,
        podium,
      };
      if (pRow) {
        entry.playerResult = {
          status: pRow.s || 'DNS',
          rank: pRow.s === 'FINISHED' ? (pRow.r ?? null) : null,
          timeSec: pRow.s === 'FINISHED' ? finiteOrNull(pRow.t) : null,
          fisPoints: finiteOrNull(pRow.fp),
        };
      }
      return entry;
    });

  // Standings: Top 15 WC Overall + Top 15 WCSL Overall + WC discipline leaders (+ player row if outside)
  let standingsBlock = null;
  if (state.fisRegistry) {
    const wcAll = getWcStandings(state.fisRegistry, gender, 'overall');
    const wcTop15 = wcAll.slice(0, 15).map((r) => enrichStandingRow(r, athleteMap, playerId, 'points'));
    const pWcRow = playerId ? wcAll.find((r) => r.athleteId === playerId) : null;

    const wcslAll = getWcslStandings(state.fisRegistry, gender, 'overall');
    const wcslTop15 = wcslAll.slice(0, 15).map((r) => enrichStandingRow(r, athleteMap, playerId, 'wcslPoints'));
    const pWcslRow = playerId ? wcslAll.find((r) => r.athleteId === playerId) : null;

    const wcDisciplineLeaders = {};
    for (const d of DISCIPLINES) {
      const list = getWcStandings(state.fisRegistry, gender, d);
      const pRow = playerId ? list.find((r) => r.athleteId === playerId) : null;
      wcDisciplineLeaders[d] = {
        leaders: list.slice(0, 3).map((r) => enrichStandingRow(r, athleteMap, playerId, 'points')),
        playerRow: pRow && pRow.rank > 3 ? enrichStandingRow(pRow, athleteMap, playerId, 'points') : null,
      };
    }

    standingsBlock = {
      gender,
      wcOverallTop15: wcTop15,
      playerWcOverall: pWcRow && pWcRow.rank > 15 ? enrichStandingRow(pWcRow, athleteMap, playerId, 'points') : null,
      wcslOverallTop15: wcslTop15,
      playerWcslOverall: pWcslRow && pWcslRow.rank > 15 ? enrichStandingRow(pWcslRow, athleteMap, playerId, 'wcslPoints') : null,
      wcDisciplineLeaders,
    };
  }

  // Recent news feed (most recent MAX_NEWS_ITEMS)
  const rawNews = Array.isArray(state.newsFeed) ? state.newsFeed : [];
  const newsFeed = rawNews
    .slice(-MAX_NEWS_ITEMS)
    .reverse()
    .map((n) => ({
      date: n.date ?? null,
      type: n.type ?? 'FIS_WIRE',
      headline: n.headline ?? '',
      ...(n.eventId ? { eventId: n.eventId } : {}),
    }));

  // Compact Hall of Fame (strips heavy profileSnapshot blobs)
  const hallOfFame = (Array.isArray(state.hallOfFame) ? state.hallOfFame : []).map((h) => {
    const cs = h?.careerStats || {};
    return {
      id: h.id ?? null,
      name: h.name ?? null,
      gender: h.gender ?? null,
      nationality: h.nationality ?? null,
      retiredSeason: h.retiredSeason ?? null,
      retirementReason: h.retirementReason ?? null,
      age: h.age ?? null,
      finalWcsl: round1(h.finalWcsl ?? 0),
      tier: h.tier ?? null,
      club: h.club ?? null,
      wins: Number(cs.wins || 0),
      podiums: Number(cs.podiums || 0),
      wcWins: Number(cs.wcWins || 0),
      wcPodiums: Number(cs.wcPodiums || 0),
      globesWon: Array.isArray(cs.globesWon) ? cs.globesWon.length : 0,
      medals: Array.isArray(cs.medals) ? cs.medals.length : 0,
      globeList: Array.isArray(cs.globesWon)
        ? cs.globesWon.map((g) => `${g.seasonYear || ''} ${g.discipline || 'overall'}`.trim())
        : [],
      medalList: Array.isArray(cs.medals)
        ? cs.medals.map((m) => `${m.seasonYear || ''} ${m.category || ''} ${m.discipline || ''} ${m.medal || ''}`.trim())
        : [],
    };
  });

  return {
    schema: 'alpine-sim-season-lore-v1',
    exportedAt: new Date().toISOString(),
    career: {
      careerName: state.careerName ?? null,
      seasonYear: state.seasonYear ?? null,
      seasonLabel,
      currentDate: state.currentDate ?? null,
      phase: state.phase ?? 'IN_SEASON',
      seasonsCompleted: Array.isArray(state.seasonArchives) ? state.seasonArchives.length : 0,
      completedEventsCount: Array.isArray(state.completedEventIds) ? state.completedEventIds.length : 0,
    },
    player: playerBlock,
    playerRaces,
    majorTourPodiums,
    standings: standingsBlock,
    newsFeed,
    hallOfFame,
  };
}

export function buildRaceExportFilename(snapshot) {
  const datePart = String(snapshot?.date || new Date().toISOString().slice(0, 10)).replace(/[^0-9-]/g, '');
  const cat = sanitizeSlug(snapshot?.category || 'fis', 'fis');
  const disc = sanitizeSlug(snapshot?.discipline || 'alpine', 'alpine');
  const venue = sanitizeSlug(snapshot?.venueName || snapshot?.name || snapshot?.eventId || 'race', 'race').slice(0, 32);
  return `alpine-race_${datePart}_${cat}_${disc}_${venue}.json`;
}

export function buildSeasonExportFilename(state) {
  const player = getPlayerAthlete(state);
  const season = sanitizeSlug(resolveSeasonLabel(state) || 'season', 'season');
  const name = sanitizeSlug(player?.name || state?.careerName || 'career', 'career').slice(0, 28);
  const datePart = String(state?.currentDate || new Date().toISOString().slice(0, 10)).replace(/[^0-9-]/g, '');
  return `alpine-season_${name}_${season}_${datePart}.json`;
}

export function estimateJsonBytes(jsonString) {
  const str = String(jsonString || '');
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).length;
  }
  return str.length;
}

export function formatCompactBytes(bytes) {
  const b = Math.max(0, Number(bytes) || 0);
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(b < 10 * 1024 ? 1 : 0)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

function showSelectableCopyModal(jsonString, { hostEl = null, title = 'Copy JSON' } = {}) {
  if (typeof document === 'undefined') return;
  const mount = hostEl || document.body;
  if (!mount) return;

  const existing = mount.querySelector('[data-lore-copy-fallback="1"]');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.setAttribute('data-lore-copy-fallback', '1');
  overlay.className = 'fis-modal-backdrop';
  overlay.style.zIndex = '9999';

  const box = document.createElement('div');
  box.className = 'fis-modal fis-panel-strong fis-panel-dual';
  box.style.maxWidth = '560px';
  box.style.width = '92vw';

  const head = document.createElement('div');
  head.className = 'fis-modal-head fis-navy-bar';
  const hTitle = document.createElement('div');
  hTitle.className = 'fis-display';
  hTitle.style.fontWeight = '800';
  hTitle.style.fontSize = '15px';
  hTitle.textContent = title;
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'fis-btn fis-btn-sm';
  closeBtn.textContent = 'Close';
  head.appendChild(hTitle);
  head.appendChild(closeBtn);

  const body = document.createElement('div');
  body.style.padding = '12px';
  body.style.display = 'flex';
  body.style.flexDirection = 'column';
  body.style.gap = '8px';

  const hint = document.createElement('div');
  hint.style.fontSize = '12px';
  hint.style.color = 'var(--fis-ink-muted, #475569)';
  hint.textContent = 'Clipboard access was blocked by WebView. Tap Select All, then long-press → Copy.';

  const ta = document.createElement('textarea');
  ta.readOnly = true;
  ta.value = jsonString;
  ta.style.width = '100%';
  ta.style.height = '180px';
  ta.style.fontFamily = 'monospace';
  ta.style.fontSize = '11px';
  ta.style.padding = '8px';
  ta.style.borderRadius = '4px';
  ta.style.border = '1px solid rgba(10, 22, 40, 0.25)';

  const selBtn = document.createElement('button');
  selBtn.type = 'button';
  selBtn.className = 'fis-btn fis-btn-primary fis-btn-sm';
  selBtn.textContent = 'Select All';
  selBtn.addEventListener('click', () => {
    ta.focus();
    ta.select();
    try { ta.setSelectionRange(0, ta.value.length); } catch {}
  });

  const cleanup = () => overlay.remove();
  closeBtn.addEventListener('click', cleanup);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) cleanup();
  });

  body.appendChild(hint);
  body.appendChild(ta);
  body.appendChild(selBtn);
  box.appendChild(head);
  box.appendChild(body);
  overlay.appendChild(box);
  mount.appendChild(overlay);

  setTimeout(() => {
    ta.focus();
    ta.select();
    try { ta.setSelectionRange(0, ta.value.length); } catch {}
  }, 30);
}

export async function copyJsonToClipboard(jsonString, { hostEl = null, title = 'Copy JSON' } = {}) {
  const text = String(jsonString ?? '');
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return { ok: true, method: 'clipboard' };
    } catch {
      // Fall through to execCommand fallback
    }
  }

  if (typeof document !== 'undefined' && document.body) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      ta.style.left = '-9999px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      try { ta.setSelectionRange(0, text.length); } catch {}
      const copied = typeof document.execCommand === 'function' ? document.execCommand('copy') : false;
      ta.remove();
      if (copied) return { ok: true, method: 'execCommand' };
    } catch {
      // Fall through to selectable modal
    }

    showSelectableCopyModal(text, { hostEl, title });
    return { ok: false, method: 'manual_modal' };
  }

  return { ok: false, method: 'unsupported' };
}

export async function exportJsonFile(filename, jsonString) {
  const safeName = filename || 'alpine-lore.json';
  const text = String(jsonString ?? '');

  // Prefer Android/WebView native share sheet when file sharing is supported
  if (
    typeof File === 'function' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function'
  ) {
    try {
      const file = new File([text], safeName, { type: 'application/json' });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: safeName });
        return { ok: true, method: 'share', filename: safeName };
      }
    } catch (err) {
      if (err && err.name === 'AbortError') {
        return { ok: false, cancelled: true, method: 'share', filename: safeName };
      }
      // Fall through to Blob download fallback
    }
  }

  // Fallback: Blob <a download> (matches saveManagerModal.js)
  if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof document !== 'undefined' && document.body) {
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = safeName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return { ok: true, method: 'download', filename: safeName };
  }

  return { ok: false, method: 'unsupported', filename: safeName };
}
