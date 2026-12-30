/**
 * Official 2026/27 FIS Alpine Points Registry, Weekly List Publisher,
 * Base List Rollover, Injury Status Protection & Rolling 12-Month WCSL.
 *
 * Pure headless ES Module (zero DOM dependencies).
 */

import {
  VALID_DISCIPLINES,
  WC_TIME_LIMIT_PCT,
  CUP_POINTS_TABLE,
  round2,
  assertDiscipline,
  getAthleteFisPoints,
  computeRacePoints,
  computeFisPenalty,
} from '../race/fisPoints.js';

export const TECH_DISCIPLINES = Object.freeze(['SL', 'GS']);
export const SPEED_DISCIPLINES = Object.freeze(['DH', 'SG']);
export const COC_TOURS = Object.freeze(['EC', 'NAC', 'FEC', 'SAC', 'ANC']);
export const MAX_FIS_POINTS = 999.99;
export const WCSL_OVERALL_500_THRESHOLD = 500;
export const INJURY_MIN_MISSED_DAYS = 120;
export const INJURY_MAX_STARTS = 5;
export const INJURY_BL_MULTIPLIER = 1.10;
export const INACTIVE_BL_MULTIPLIER = 1.25;

/**
 * Official 2026/27 FIS Category Penalty Floors, +8 Adders & Cup Scoring Rules.
 * - OWG / WSC: Cat 1, min 0, max 0, adder 0, awards 0 WC / 0 WCSL points
 * - WC: Cat 1, min 0, max 0, adder 0, Top-30 WC & WCSL points (8% rule)
 * - WC_FINALS: Cat 1, min 0, max 0, adder 0, Top-15 ONLY WC & WCSL points (8% rule)
 * - COC (EC/NAC/FEC/SAC/ANC): Cat 2, min 15, adder 0, Top-30 COC points
 * - NC: min 20, adder +8
 * - JWSC: min 23, adder 0
 * - FIS / NJC / NJR / UNI: min 23, adder +8
 * - ENL: min 60, adder +8
 */
export const FIS_CATEGORY_SPECS = Object.freeze({
  OWG: Object.freeze({
    id: 'OWG',
    baseTier: 'OWG',
    label: 'Olympic Winter Games',
    minPenalty: 0,
    maxPenalty: 0,
    categoryAdder: 0,
    maxSeedPointsForCalc: 165,
    awardsWcPoints: false,
    awardsWcslPoints: false,
    awardsCocPoints: false,
    wcScoringPlaces: 0,
    enforceEightPercentRule: false,
  }),
  WSC: Object.freeze({
    id: 'WSC',
    baseTier: 'WSC',
    label: 'FIS Alpine World Ski Championships',
    minPenalty: 0,
    maxPenalty: 0,
    categoryAdder: 0,
    maxSeedPointsForCalc: 165,
    awardsWcPoints: false,
    awardsWcslPoints: false,
    awardsCocPoints: false,
    wcScoringPlaces: 0,
    enforceEightPercentRule: false,
  }),
  WC: Object.freeze({
    id: 'WC',
    baseTier: 'WC',
    label: 'FIS Alpine Ski World Cup',
    minPenalty: 0,
    maxPenalty: 0,
    categoryAdder: 0,
    maxSeedPointsForCalc: 165,
    awardsWcPoints: true,
    awardsWcslPoints: true,
    awardsCocPoints: false,
    wcScoringPlaces: 30,
    enforceEightPercentRule: true,
  }),
  WC_FINALS: Object.freeze({
    id: 'WC_FINALS',
    baseTier: 'WC',
    label: 'FIS World Cup Finals',
    minPenalty: 0,
    maxPenalty: 0,
    categoryAdder: 0,
    maxSeedPointsForCalc: 165,
    awardsWcPoints: true,
    awardsWcslPoints: true,
    awardsCocPoints: false,
    wcScoringPlaces: 15,
    enforceEightPercentRule: true,
  }),
  COC: Object.freeze({
    id: 'COC',
    baseTier: 'COC',
    label: 'Continental Cup',
    minPenalty: 15,
    maxPenalty: 999,
    categoryAdder: 0,
    maxSeedPointsForCalc: 165,
    awardsWcPoints: false,
    awardsWcslPoints: false,
    awardsCocPoints: true,
    wcScoringPlaces: 0,
    enforceEightPercentRule: false,
  }),
  NC: Object.freeze({
    id: 'NC',
    baseTier: 'FIS',
    label: 'National Championships',
    minPenalty: 20,
    maxPenalty: 999,
    categoryAdder: 8,
    maxSeedPointsForCalc: 165,
    awardsWcPoints: false,
    awardsWcslPoints: false,
    awardsCocPoints: false,
    wcScoringPlaces: 0,
    enforceEightPercentRule: false,
  }),
  JWSC: Object.freeze({
    id: 'JWSC',
    baseTier: 'FIS',
    label: 'FIS Junior World Ski Championships',
    minPenalty: 23,
    maxPenalty: 999,
    categoryAdder: 0,
    maxSeedPointsForCalc: 165,
    awardsWcPoints: false,
    awardsWcslPoints: false,
    awardsCocPoints: false,
    wcScoringPlaces: 0,
    enforceEightPercentRule: false,
  }),
  FIS: Object.freeze({
    id: 'FIS',
    baseTier: 'FIS',
    label: 'FIS International Race',
    minPenalty: 23,
    maxPenalty: 999,
    categoryAdder: 8,
    maxSeedPointsForCalc: 165,
    awardsWcPoints: false,
    awardsWcslPoints: false,
    awardsCocPoints: false,
    wcScoringPlaces: 0,
    enforceEightPercentRule: false,
  }),
  NJC: Object.freeze({
    id: 'NJC',
    baseTier: 'FIS',
    label: 'National Junior Championships',
    minPenalty: 23,
    maxPenalty: 999,
    categoryAdder: 8,
    maxSeedPointsForCalc: 165,
    awardsWcPoints: false,
    awardsWcslPoints: false,
    awardsCocPoints: false,
    wcScoringPlaces: 0,
    enforceEightPercentRule: false,
  }),
  NJR: Object.freeze({
    id: 'NJR',
    baseTier: 'FIS',
    label: 'National Junior Race',
    minPenalty: 23,
    maxPenalty: 999,
    categoryAdder: 8,
    maxSeedPointsForCalc: 165,
    awardsWcPoints: false,
    awardsWcslPoints: false,
    awardsCocPoints: false,
    wcScoringPlaces: 0,
    enforceEightPercentRule: false,
  }),
  UNI: Object.freeze({
    id: 'UNI',
    baseTier: 'FIS',
    label: 'University / FIS Student Race',
    minPenalty: 23,
    maxPenalty: 999,
    categoryAdder: 8,
    maxSeedPointsForCalc: 165,
    awardsWcPoints: false,
    awardsWcslPoints: false,
    awardsCocPoints: false,
    wcScoringPlaces: 0,
    enforceEightPercentRule: false,
  }),
  ENL: Object.freeze({
    id: 'ENL',
    baseTier: 'ENL',
    label: 'Entry League (ENL)',
    minPenalty: 60,
    maxPenalty: 999,
    categoryAdder: 8,
    maxSeedPointsForCalc: 200,
    awardsWcPoints: false,
    awardsWcslPoints: false,
    awardsCocPoints: false,
    wcScoringPlaces: 0,
    enforceEightPercentRule: false,
  }),
});

/** Default WC race counts per discipline used for proportional injury WCSL decay. */
export const DEFAULT_WCSL_DECAY_RACES = Object.freeze({
  DH: 8,
  SG: 7,
  GS: 9,
  SL: 10,
});

// ─────────────────────────────────────────────────────────────────────────────
// UTC ISO Date Utilities (strictly timezone-independent)
// ─────────────────────────────────────────────────────────────────────────────

export function parseIsoDate(iso) {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

export function formatIsoDate(utcMs) {
  const dt = new Date(utcMs);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(iso, days) {
  return formatIsoDate(parseIsoDate(iso) + Math.round(days) * 86400000);
}

export function diffDaysIso(fromIso, toIso) {
  return Math.round((parseIsoDate(toIso) - parseIsoDate(fromIso)) / 86400000);
}

/** 0 = Sunday, 1 = Monday, ..., 4 = Thursday, 6 = Saturday */
export function getDayOfWeekIso(iso) {
  return new Date(parseIsoDate(iso)).getUTCDay();
}

// ─────────────────────────────────────────────────────────────────────────────
// Category Helpers & Official 2026/27 Penalty Calculator
// ─────────────────────────────────────────────────────────────────────────────

export function normalizeFisCategory(category, { isFinals = false } = {}) {
  const raw = String(category || 'FIS').trim().toUpperCase();
  if (raw === 'WC' && isFinals) return 'WC_FINALS';
  if (raw === 'EC' || raw === 'NAC' || raw === 'NORAM' || raw === 'FEC' || raw === 'SAC' || raw === 'ANC') {
    return 'COC';
  }
  if (raw === 'ENTRY') return 'ENL';
  if (FIS_CATEGORY_SPECS[raw]) return raw;
  throw new Error(`Unknown FIS category: ${category}`);
}

export function getFisCategorySpec(category, options = {}) {
  return FIS_CATEGORY_SPECS[normalizeFisCategory(category, options)];
}

export function isTechDiscipline(discipline) {
  const d = assertDiscipline(discipline);
  return d === 'SL' || d === 'GS';
}

/**
 * Official 2026/27 FIS Points average calculation for a single discipline:
 * - Tech (SL/GS): Best-3 results (2 results -> +10%, 1 result -> +20%)
 * - Speed (DH/SG): Best-2 results (1 result -> +20%)
 */
export function computeDisciplineFisPoints(resultValues = [], discipline) {
  const d = assertDiscipline(discipline);
  const valid = resultValues
    .filter((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0)
    .sort((a, b) => a - b);

  if (valid.length === 0) {
    return {
      points: MAX_FIS_POINTS,
      usedCount: 0,
      requiredCount: isTechDiscipline(d) ? 3 : 2,
      surchargePct: 0,
      usedValues: [],
    };
  }

  if (isTechDiscipline(d)) {
    if (valid.length >= 3) {
      const top3 = valid.slice(0, 3);
      const avg = (top3[0] + top3[1] + top3[2]) / 3;
      return {
        points: Math.min(MAX_FIS_POINTS, round2(avg)),
        usedCount: 3,
        requiredCount: 3,
        surchargePct: 0,
        usedValues: top3,
      };
    }
    if (valid.length === 2) {
      const avg = ((valid[0] + valid[1]) / 2) * 1.10;
      return {
        points: Math.min(MAX_FIS_POINTS, round2(avg)),
        usedCount: 2,
        requiredCount: 3,
        surchargePct: 10,
        usedValues: valid,
      };
    }
    // Single result (+20% surcharge)
    return {
      points: Math.min(MAX_FIS_POINTS, round2(valid[0] * 1.20)),
      usedCount: 1,
      requiredCount: 3,
      surchargePct: 20,
      usedValues: valid,
    };
  }

  // Speed (DH / SG): Best-2
  if (valid.length >= 2) {
    const top2 = valid.slice(0, 2);
    const avg = (top2[0] + top2[1]) / 2;
    return {
      points: Math.min(MAX_FIS_POINTS, round2(avg)),
      usedCount: 2,
      requiredCount: 2,
      surchargePct: 0,
      usedValues: top2,
    };
  }
  return {
    points: Math.min(MAX_FIS_POINTS, round2(valid[0] * 1.20)),
    usedCount: 1,
    requiredCount: 2,
    surchargePct: 20,
    usedValues: valid,
  };
}

/**
 * Re-applies official 2026/27 FIS category penalty floors, +8 adders,
 * WSC/OWG 0-WC rule, and WC Finals Top-15-only scoring using fisPoints.js hooks.
 */
export function applyOfficialCategoryScoring({
  standings = [],
  discipline,
  category = 'FIS',
  isFinals = false,
  tour = null,
  publishedPointsLookup = null,
}) {
  const d = assertDiscipline(discipline);
  const spec = getFisCategorySpec(category, { isFinals });

  const enriched = standings.map((row) => {
    const athleteId = row.athleteId ?? row.id ?? row.athlete?.id;
    const publishedFis = publishedPointsLookup
      ? publishedPointsLookup(athleteId, d)
      : getAthleteFisPoints(row, d, spec.maxSeedPointsForCalc);
    return {
      ...row,
      athleteId,
      fisPoints: publishedFis,
    };
  });

  const finishers = enriched.filter(
    (r) => r.status === 'FINISHED' && Number.isFinite(r.timeSec)
  );
  const winnerTimeSec = finishers.length > 0 ? round2(finishers[0].timeSec) : null;

  for (const f of finishers) {
    if (!Number.isFinite(f.racePoints) && winnerTimeSec != null) {
      f.racePoints = computeRacePoints(f.timeSec, winnerTimeSec, d);
    }
  }

  // Delegate base A/B/C formula to locked fisPoints.js hook, then apply exact 2026/27 category spec
  const basePen = computeFisPenalty({
    starters: enriched,
    rankedFinishers: finishers,
    discipline: d,
    tier: spec.baseTier,
  });

  const clampedFormula = Math.max(0, basePen.rawFormulaPenalty);
  let finalPenalty = round2(clampedFormula + spec.categoryAdder);
  let floorApplied = false;
  let capApplied = false;

  if (finalPenalty < spec.minPenalty) {
    finalPenalty = spec.minPenalty;
    floorApplied = true;
  }
  if (finalPenalty > spec.maxPenalty) {
    finalPenalty = spec.maxPenalty;
    capApplied = true;
  }
  finalPenalty = round2(finalPenalty);

  const penalty = {
    ...basePen,
    categoryId: spec.id,
    categoryAdder: spec.categoryAdder,
    minPenaltyFloor: spec.minPenalty,
    maxPenaltyCap: spec.maxPenalty,
    floorApplied,
    capApplied,
    finalPenalty,
  };

  const scoredStandings = enriched.map((row) => {
    if (row.status !== 'FINISHED' || !Number.isFinite(row.timeSec)) {
      return {
        ...row,
        fisResultPoints: null,
        wcPoints: 0,
        wcslPointsAwarded: 0,
        cocPoints: 0,
        cocTour: spec.awardsCocPoints ? (tour || 'EC') : null,
      };
    }

    const fisResultPoints = penalty.validForFisPoints
      ? Math.min(MAX_FIS_POINTS, round2((row.racePoints ?? 0) + finalPenalty))
      : null;

    const ratioBehind = winnerTimeSec > 0 ? (round2(row.timeSec) - winnerTimeSec) / winnerTimeSec : 0;
    const exceededEightPct = spec.enforceEightPercentRule && ratioBehind > WC_TIME_LIMIT_PCT + 1e-9;

    let wcPoints = 0;
    if (spec.awardsWcPoints && !exceededEightPct && Number.isInteger(row.rank) && row.rank >= 1 && row.rank <= spec.wcScoringPlaces) {
      wcPoints = CUP_POINTS_TABLE[row.rank - 1] ?? 0;
    }

    let cocPoints = 0;
    if (spec.awardsCocPoints && Number.isInteger(row.rank) && row.rank >= 1 && row.rank <= 30) {
      cocPoints = CUP_POINTS_TABLE[row.rank - 1] ?? 0;
    }

    return {
      ...row,
      fisResultPoints,
      wcPoints,
      wcslPointsAwarded: spec.awardsWcslPoints ? wcPoints : 0,
      cocPoints,
      cocTour: spec.awardsCocPoints ? (tour || 'EC') : null,
      exceededEightPercentLimit: exceededEightPct,
    };
  });

  return {
    category: spec.id,
    discipline: d,
    tour: spec.awardsCocPoints ? (tour || 'EC') : null,
    winnerTimeSec,
    penalty,
    standings: scoredStandings,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Registry Construction & Serialization
// ─────────────────────────────────────────────────────────────────────────────

function emptyDisciplinePoints(fill = MAX_FIS_POINTS) {
  return { DH: fill, SG: fill, GS: fill, SL: fill };
}

function emptyDisciplineArrays() {
  return { DH: [], SG: [], GS: [], SL: [] };
}

function emptyCupMap() {
  return { DH: 0, SG: 0, GS: 0, SL: 0, overall: 0 };
}

function createEmptyCocMap() {
  const out = {};
  for (const tour of COC_TOURS) out[tour] = emptyCupMap();
  return out;
}

export function createAthleteRegistryEntry(athlete, anchorDate = '2026-10-01') {
  const pts = {};
  const wcsl = {};
  const seedWcslLedger = [];
  const seedDate = addDaysIso(anchorDate, -180);

  for (const d of VALID_DISCIPLINES) {
    const rawPts = athlete?.fis?.points?.[d];
    pts[d] = typeof rawPts === 'number' && Number.isFinite(rawPts)
      ? Math.min(MAX_FIS_POINTS, round2(rawPts))
      : MAX_FIS_POINTS;

    const rawWcsl = athlete?.fis?.wcslPoints?.[d] ?? athlete?.fis?.wcsl?.[d] ?? 0;
    wcsl[d] = Math.max(0, Math.round(Number(rawWcsl) || 0));

    // Seed synthetic rolling 12-month anchor entries so initial WCSL decays naturally over the first season
    if (wcsl[d] > 0) {
      const slices = 4;
      const baseSlice = Math.floor(wcsl[d] / slices);
      let rem = wcsl[d] - baseSlice * slices;
      for (let i = 0; i < slices; i++) {
        const val = baseSlice + (rem > 0 ? 1 : 0);
        if (rem > 0) rem -= 1;
        if (val > 0) {
          seedWcslLedger.push({
            date: addDaysIso(seedDate, -i * 25),
            seasonYear: Number(anchorDate.slice(0, 4)) - 1,
            discipline: d,
            points: val,
            raceId: `seed_wcsl_${d}_${i}`,
          });
        }
      }
    }
  }

  const wcslOverall = wcsl.DH + wcsl.SG + wcsl.GS + wcsl.SL;

  return {
    id: athlete.id,
    gender: athlete.gender || 'M',
    nationality: athlete.nationality || 'AUT',
    baseListPoints: { ...pts },
    publishedPoints: { ...pts },
    prevPublishedPoints: { ...pts },
    publishedRanks: {
      DH: athlete?.fis?.ranks?.DH ?? 9999,
      SG: athlete?.fis?.ranks?.SG ?? 9999,
      GS: athlete?.fis?.ranks?.GS ?? 9999,
      SL: athlete?.fis?.ranks?.SL ?? 9999,
    },
    prevPublishedRanks: {
      DH: athlete?.fis?.ranks?.DH ?? 9999,
      SG: athlete?.fis?.ranks?.SG ?? 9999,
      GS: athlete?.fis?.ranks?.GS ?? 9999,
      SL: athlete?.fis?.ranks?.SL ?? 9999,
    },
    seasonStartRanks: null,
    publishedWcsl: { ...wcsl, overall: wcslOverall },
    seasonResults: emptyDisciplineArrays(),
    wcslLedger: seedWcslLedger,
    seasonWcPoints: emptyCupMap(),
    seasonCocPoints: createEmptyCocMap(),
    seasonStarts: 0,
    seasonStartsByDiscipline: emptyDisciplinePoints(0),
    missedDaysThisSeason: 0,
    injuryProtection: null, // { active, seasonGranted, frozenBaseList, frozenWcsl, decayDivisor, returnStarts }
  };
}

/**
 * Initializes the Career FIS Registry from the active athlete array (e.g. Oct 1, 2026 5,000-skier roster).
 */
export function createFisRegistry(athletes = [], {
  seasonYear = 2026,
  anchorDate = '2026-10-01',
  listId = 466,
} = {}) {
  const entries = Object.create(null);
  for (const a of athletes) {
    if (!a || !a.id) continue;
    entries[a.id] = createAthleteRegistryEntry(a, anchorDate);
  }

  const registry = {
    schemaVersion: 1,
    seasonYear,
    currentListId: listId,
    activeListDate: anchorDate,
    activeListCutoffDate: anchorDate,
    entries,
    publishedHistory: [
      {
        listId,
        type: 'BASE_LIST',
        publishedDate: anchorDate,
        cutoffDate: anchorDate,
        seasonYear,
      },
    ],
    // Previous season honours used for quotas (personal COC spots, defending WSC, reigning JWSC)
    honors: {
      prevSeasonCocTop: { M: {}, W: {} }, // { M: { EC: { SL: [ids...] }, ... } }
      defendingWscChamps: { M: {}, W: {} }, // { M: { DH: id, SG: id, GS: id, SL: id } }
      reigningJwscChamps: { M: {}, W: {} }, // { M: { DH: id, SG: id, GS: id, SL: id } }
    },
  };

  recomputePublishedRanks(registry);
  for (const entry of Object.values(registry.entries)) {
    entry.prevPublishedRanks = { ...entry.publishedRanks };
    entry.seasonStartRanks = { ...entry.publishedRanks };
  }
  return registry;
}

export function registerAthleteInRegistry(registry, athlete, dateIso = null) {
  if (!athlete || !athlete.id) return null;
  if (registry.entries[athlete.id]) return registry.entries[athlete.id];
  const entry = createAthleteRegistryEntry(athlete, dateIso || registry.activeListDate);
  registry.entries[athlete.id] = entry;
  return entry;
}

export function removeAthleteFromRegistry(registry, athleteId) {
  delete registry.entries[athleteId];
}

// ─────────────────────────────────────────────────────────────────────────────
// Read Accessors (Strictly Active Published List)
// ─────────────────────────────────────────────────────────────────────────────

export function getPublishedFisPoints(registry, athleteId, discipline) {
  const d = assertDiscipline(discipline);
  const entry = registry?.entries?.[athleteId];
  if (!entry) return MAX_FIS_POINTS;
  const val = entry.publishedPoints?.[d];
  return typeof val === 'number' && Number.isFinite(val) ? val : MAX_FIS_POINTS;
}

export function getPublishedWcslPoints(registry, athleteId, discipline) {
  const d = assertDiscipline(discipline);
  const entry = registry?.entries?.[athleteId];
  if (!entry) return 0;
  return entry.publishedWcsl?.[d] ?? 0;
}

export function getPublishedWcslOverall(registry, athleteId) {
  const entry = registry?.entries?.[athleteId];
  if (!entry) return 0;
  return entry.publishedWcsl?.overall ?? 0;
}

export function qualifiesFor500PtOverallRule(registry, athleteId) {
  return getPublishedWcslOverall(registry, athleteId) >= WCSL_OVERALL_500_THRESHOLD;
}

// ─────────────────────────────────────────────────────────────────────────────
// Rolling 12-Month WCSL & Proportional Injury Return Decay
// ─────────────────────────────────────────────────────────────────────────────

export function computeRollingWcslForEntry(entry, asOfDateIso) {
  const cutoffMs = parseIsoDate(asOfDateIso) - 365 * 86400000;
  const rolling = { DH: 0, SG: 0, GS: 0, SL: 0 };

  for (const rec of entry.wcslLedger) {
    if (parseIsoDate(rec.date) > cutoffMs && rec.points > 0) {
      rolling[rec.discipline] = (rolling[rec.discipline] || 0) + rec.points;
    }
  }

  // Apply active injury-protected frozen WCSL with proportional per-race decay upon return
  const prot = entry.injuryProtection;
  const effective = { DH: 0, SG: 0, GS: 0, SL: 0 };
  for (const d of VALID_DISCIPLINES) {
    let val = Math.round(rolling[d]);
    if (prot && prot.active && (prot.frozenWcsl?.[d] || 0) > 0) {
      const divisor = Math.max(1, prot.decayDivisor?.[d] || DEFAULT_WCSL_DECAY_RACES[d]);
      const started = prot.returnStarts?.[d] || 0;
      const retainRatio = Math.max(0, 1 - started / divisor);
      const frozenRemaining = Math.round(prot.frozenWcsl[d] * retainRatio);
      val = Math.max(val, frozenRemaining + val);
      // Cap combined at max(actual rolling, frozen + earned since return) without exceeding frozen + earned
      val = Math.max(Math.round(rolling[d]), frozenRemaining + Math.round(entry.seasonWcPoints?.[d] || 0));
    }
    effective[d] = Math.round(val);
  }
  effective.overall = effective.DH + effective.SG + effective.GS + effective.SL;
  return effective;
}

export function pruneExpiredWcslLedger(entry, asOfDateIso) {
  const cutoffMs = parseIsoDate(asOfDateIso) - 365 * 86400000;
  entry.wcslLedger = entry.wcslLedger.filter((rec) => parseIsoDate(rec.date) > cutoffMs);
}

// ─────────────────────────────────────────────────────────────────────────────
// Recording Official Race Results
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Records a completed race into the FIS Registry.
 * NOTE: Published FIS Points do NOT mutate mid-week! They update only when
 * `publishWeeklyList()` runs on Thursday (closing Sunday's results).
 * Season WC/COC standings and rolling WCSL update immediately upon race completion.
 */
export function recordRaceResults(registry, {
  raceId,
  date,
  discipline,
  gender = 'M',
  category = 'FIS',
  isFinals = false,
  tour = null,
  standings = [],
  seasonYear = null,
}) {
  const d = assertDiscipline(discipline);
  const spec = getFisCategorySpec(category, { isFinals });
  const yr = seasonYear ?? registry.seasonYear;

  const scored = applyOfficialCategoryScoring({
    standings,
    discipline: d,
    category: spec.id,
    isFinals,
    tour,
    publishedPointsLookup: (id, disc) => getPublishedFisPoints(registry, id, disc),
  });

  const winnerRow = scored.standings.find((r) => r.status === 'FINISHED' && r.rank === 1);

  // Track Championship Honours (Defending WSC & Reigning JWSC champions)
  if (winnerRow && winnerRow.athleteId) {
    if (spec.id === 'WSC') {
      registry.honors.defendingWscChamps[gender][d] = winnerRow.athleteId;
    } else if (spec.id === 'JWSC') {
      registry.honors.reigningJwscChamps[gender][d] = winnerRow.athleteId;
    }
  }

  for (const row of scored.standings) {
    const id = row.athleteId;
    if (!id) continue;
    const entry = registry.entries[id];
    if (!entry) continue;

    // Count started races (everything except DNS)
    if (row.status !== 'DNS') {
      entry.seasonStarts += 1;
      entry.seasonStartsByDiscipline[d] = (entry.seasonStartsByDiscipline[d] || 0) + 1;

      // Proportional WCSL decay for returning injury-protected athletes on WC starts
      if ((spec.id === 'WC' || spec.id === 'WC_FINALS') && entry.injuryProtection?.active) {
        entry.injuryProtection.returnStarts[d] = (entry.injuryProtection.returnStarts[d] || 0) + 1;
      }
    }

    // Store valid FIS result points for the weekly Sunday close
    if (row.status === 'FINISHED' && Number.isFinite(row.fisResultPoints)) {
      entry.seasonResults[d].push({
        date,
        raceId,
        category: spec.id,
        points: row.fisResultPoints,
        rank: row.rank,
      });
    }

    // Record WC & rolling WCSL points (strictly WC and WC_FINALS; NEVER WSC/OWG)
    if (row.wcPoints > 0) {
      entry.seasonWcPoints[d] += row.wcPoints;
      entry.seasonWcPoints.overall += row.wcPoints;
      if (row.wcslPointsAwarded > 0) {
        entry.wcslLedger.push({
          date,
          seasonYear: yr,
          discipline: d,
          points: row.wcslPointsAwarded,
          raceId,
        });
      }
    }

    // Record Continental Cup points by tour
    if (row.cocPoints > 0 && row.cocTour) {
      if (!entry.seasonCocPoints[row.cocTour]) {
        entry.seasonCocPoints[row.cocTour] = emptyCupMap();
      }
      entry.seasonCocPoints[row.cocTour][d] += row.cocPoints;
      entry.seasonCocPoints[row.cocTour].overall += row.cocPoints;
    }

    // Refresh rolling WCSL for this athlete as of race date
    if (spec.awardsWcslPoints || (entry.injuryProtection?.active && (spec.id === 'WC' || spec.id === 'WC_FINALS'))) {
      entry.publishedWcsl = computeRollingWcslForEntry(entry, date);
    }
  }

  return scored;
}

// ─────────────────────────────────────────────────────────────────────────────
// Weekly FIS List Publication (Closes Sunday, Valid Thursday)
// ─────────────────────────────────────────────────────────────────────────────

export function recomputePublishedRanks(registry) {
  for (const gender of ['M', 'W']) {
    const list = Object.values(registry.entries).filter((e) => e.gender === gender);
    for (const d of VALID_DISCIPLINES) {
      list.sort((a, b) => (a.publishedPoints[d] - b.publishedPoints[d]) || a.id.localeCompare(b.id));
      let rank = 1;
      for (let i = 0; i < list.length; i++) {
        if (i > 0 && list[i].publishedPoints[d] > list[i - 1].publishedPoints[d]) {
          rank = i + 1;
        }
        list[i].publishedRanks[d] = rank;
      }
    }
  }
}

/**
 * Publishes an official mid-season Weekly FIS Points List.
 * - Closes Sunday (`cutoffDateIso`, defaults to 4 days prior to Thursday `publishDateIso`).
 * - Applies 2026/27 Best-3 Tech / Best-2 Speed averaging with +10%/+20% surcharges.
 * - Strictly enforces mid-season ratchet: published points ONLY improve, NEVER worsen until BL rollover.
 */
export function publishWeeklyList(registry, publishDateIso, {
  cutoffDateIso = null,
  athletes = null,
} = {}) {
  const cutoff = cutoffDateIso || addDaysIso(publishDateIso, -4);
  const cutoffMs = parseIsoDate(cutoff);
  let improvedCount = 0;

  for (const entry of Object.values(registry.entries)) {
    entry.prevPublishedPoints = { ...entry.publishedPoints };
    entry.prevPublishedRanks = { ...entry.publishedRanks };
    if (!entry.seasonStartRanks) entry.seasonStartRanks = { ...entry.publishedRanks };
    for (const d of VALID_DISCIPLINES) {
      const eligible = entry.seasonResults[d]
        .filter((r) => parseIsoDate(r.date) <= cutoffMs)
        .map((r) => r.points);

      if (eligible.length > 0) {
        const calc = computeDisciplineFisPoints(eligible, d);
        if (calc.points < entry.publishedPoints[d]) {
          entry.publishedPoints[d] = calc.points;
          improvedCount += 1;
        }
      }
    }
    // Keep rolling 12-month WCSL fresh on list publication
    pruneExpiredWcslLedger(entry, publishDateIso);
    entry.publishedWcsl = computeRollingWcslForEntry(entry, publishDateIso);
  }

  registry.currentListId += 1;
  registry.activeListDate = publishDateIso;
  registry.activeListCutoffDate = cutoff;
  recomputePublishedRanks(registry);

  const meta = {
    listId: registry.currentListId,
    type: 'WEEKLY_LIST',
    publishedDate: publishDateIso,
    cutoffDate: cutoff,
    seasonYear: registry.seasonYear,
    improvedCount,
  };
  registry.publishedHistory.push(meta);

  if (Array.isArray(athletes)) {
    syncPublishedListToAthletes(registry, athletes);
  }

  return meta;
}

// ─────────────────────────────────────────────────────────────────────────────
// Off-Season Base List (BL) Rollover & Injury Status Protection
// ─────────────────────────────────────────────────────────────────────────────

export function recordMissedInjuryDay(registry, athleteId, days = 1) {
  const entry = registry?.entries?.[athleteId];
  if (entry) entry.missedDaysThisSeason += Math.max(0, days);
}

export function isEligibleForInjuryProtection(entry) {
  return (
    entry.missedDaysThisSeason >= INJURY_MIN_MISSED_DAYS &&
    entry.seasonStarts <= INJURY_MAX_STARTS
  );
}

/**
 * Snapshot top Continental Cup standings for personal next-season WC quotas:
 * - EC Top 3, NAC Top 2, FEC/SAC/ANC #1 per discipline & gender.
 */
export function snapshotCocPersonalSpots(registry) {
  const limits = { EC: 3, NAC: 2, FEC: 1, SAC: 1, ANC: 1 };
  const result = { M: {}, W: {} };

  for (const gender of ['M', 'W']) {
    const genderEntries = Object.values(registry.entries).filter((e) => e.gender === gender);
    for (const tour of COC_TOURS) {
      result[gender][tour] = {};
      for (const d of VALID_DISCIPLINES) {
        const ranked = genderEntries
          .filter((e) => (e.seasonCocPoints?.[tour]?.[d] || 0) > 0)
          .sort((a, b) =>
            (b.seasonCocPoints[tour][d] - a.seasonCocPoints[tour][d]) ||
            (a.publishedPoints[d] - b.publishedPoints[d])
          )
          .slice(0, limits[tour])
          .map((e) => e.id);
        result[gender][tour][d] = ranked;
      }
    }
  }

  registry.honors.prevSeasonCocTop = result;
  return result;
}

/**
 * Performs official Off-Season Base List (BL) Rollover:
 * - Snapshots COC personal spots & clears seasonal WC/COC tables for the new season.
 * - Evaluates Injury Status Protection (>= 120 missed days & <= 5 starts):
 *   freezes BL at oldBL * 1.10 and freezes pre-injury WCSL for proportional return decay.
 * - Recalculates every other athlete's BL fresh from the completed season's Best-3 Tech / Best-2 Speed.
 */
export function rolloverBaseList(registry, rolloverDateIso, {
  nextSeasonYear = null,
  athletes = null,
} = {}) {
  snapshotCocPersonalSpots(registry);

  const newSeasonYear = nextSeasonYear ?? (registry.seasonYear + 1);
  let protectedCount = 0;
  let improvedCount = 0;
  let regressedCount = 0;

  for (const entry of Object.values(registry.entries)) {
    entry.prevPublishedPoints = { ...entry.publishedPoints };
    entry.prevPublishedRanks = { ...entry.publishedRanks };
    const oldBL = { ...entry.baseListPoints };
    const preRolloverWcsl = { ...entry.publishedWcsl };
    const grantedProtection = isEligibleForInjuryProtection(entry);

    if (grantedProtection) {
      protectedCount += 1;
      const frozenBL = {};
      for (const d of VALID_DISCIPLINES) {
        const vals = entry.seasonResults[d].map((r) => r.points);
        const calc = computeDisciplineFisPoints(vals, d);
        const cap = oldBL[d] < MAX_FIS_POINTS
          ? Math.min(MAX_FIS_POINTS, round2(oldBL[d] * INJURY_BL_MULTIPLIER))
          : MAX_FIS_POINTS;
        frozenBL[d] = Math.min(cap, calc.points);
        entry.baseListPoints[d] = frozenBL[d];
        entry.publishedPoints[d] = frozenBL[d];
      }
      entry.injuryProtection = {
        active: true,
        seasonGranted: registry.seasonYear,
        frozenBaseList: frozenBL,
        frozenWcsl: {
          DH: preRolloverWcsl.DH || 0,
          SG: preRolloverWcsl.SG || 0,
          GS: preRolloverWcsl.GS || 0,
          SL: preRolloverWcsl.SL || 0,
        },
        decayDivisor: { ...DEFAULT_WCSL_DECAY_RACES },
        returnStarts: emptyDisciplinePoints(0),
      };
    } else {
      // Clear any previous season's injury protection once they complete a normal season
      if (entry.injuryProtection?.active && entry.seasonStarts > INJURY_MAX_STARTS) {
        entry.injuryProtection = null;
      }

      for (const d of VALID_DISCIPLINES) {
        const vals = entry.seasonResults[d].map((r) => r.points);
        let nextBL;
        if (vals.length > 0) {
          nextBL = computeDisciplineFisPoints(vals, d).points;
        } else if (oldBL[d] < MAX_FIS_POINTS) {
          // Inactive discipline penalty on BL rollover
          nextBL = Math.min(MAX_FIS_POINTS, round2(oldBL[d] * INACTIVE_BL_MULTIPLIER));
        } else {
          nextBL = MAX_FIS_POINTS;
        }

        if (nextBL < oldBL[d]) improvedCount += 1;
        else if (nextBL > oldBL[d]) regressedCount += 1;

        entry.baseListPoints[d] = nextBL;
        entry.publishedPoints[d] = nextBL;
      }
    }

    // Reset seasonal accumulators for the new season
    entry.seasonResults = emptyDisciplineArrays();
    entry.seasonWcPoints = emptyCupMap();
    entry.seasonCocPoints = createEmptyCocMap();
    entry.seasonStarts = 0;
    entry.seasonStartsByDiscipline = emptyDisciplinePoints(0);
    entry.missedDaysThisSeason = 0;

    pruneExpiredWcslLedger(entry, rolloverDateIso);
    entry.publishedWcsl = computeRollingWcslForEntry(entry, rolloverDateIso);
  }

  registry.seasonYear = newSeasonYear;
  registry.currentListId += 1;
  registry.activeListDate = rolloverDateIso;
  registry.activeListCutoffDate = rolloverDateIso;
  recomputePublishedRanks(registry);

  for (const entry of Object.values(registry.entries)) {
    entry.seasonStartRanks = { ...entry.publishedRanks };
  }

  const meta = {
    listId: registry.currentListId,
    type: 'BASE_LIST',
    publishedDate: rolloverDateIso,
    cutoffDate: rolloverDateIso,
    seasonYear: newSeasonYear,
    protectedCount,
    improvedCount,
    regressedCount,
  };
  registry.publishedHistory.push(meta);

  if (Array.isArray(athletes)) {
    syncPublishedListToAthletes(registry, athletes);
  }

  return meta;
}

// ─────────────────────────────────────────────────────────────────────────────
// Standings Queries & Athlete Synchronization
// ─────────────────────────────────────────────────────────────────────────────

export function getWcStandings(registry, gender = 'M', discipline = 'overall') {
  const key = discipline === 'overall' ? 'overall' : assertDiscipline(discipline);
  return Object.values(registry.entries)
    .filter((e) => e.gender === gender && (e.seasonWcPoints[key] || 0) > 0)
    .sort((a, b) =>
      (b.seasonWcPoints[key] - a.seasonWcPoints[key]) ||
      (b.publishedWcsl.overall - a.publishedWcsl.overall) ||
      a.id.localeCompare(b.id)
    )
    .map((e, idx) => ({
      rank: idx + 1,
      athleteId: e.id,
      nationality: e.nationality,
      points: e.seasonWcPoints[key],
      overallPoints: e.seasonWcPoints.overall,
      wcsl: e.publishedWcsl[key === 'overall' ? 'overall' : key],
    }));
}

export function getWcslStandings(registry, gender = 'M', discipline = 'overall') {
  const key = discipline === 'overall' ? 'overall' : assertDiscipline(discipline);
  return Object.values(registry.entries)
    .filter((e) => e.gender === gender && (e.publishedWcsl[key] || 0) > 0)
    .sort((a, b) =>
      (b.publishedWcsl[key] - a.publishedWcsl[key]) ||
      (a.publishedPoints[key === 'overall' ? 'GS' : key] - b.publishedPoints[key === 'overall' ? 'GS' : key]) ||
      a.id.localeCompare(b.id)
    )
    .map((e, idx) => ({
      rank: idx + 1,
      athleteId: e.id,
      nationality: e.nationality,
      wcslPoints: e.publishedWcsl[key],
    }));
}

export function getCocStandings(registry, tour = 'EC', gender = 'M', discipline = 'overall') {
  const key = discipline === 'overall' ? 'overall' : assertDiscipline(discipline);
  return Object.values(registry.entries)
    .filter((e) => e.gender === gender && (e.seasonCocPoints?.[tour]?.[key] || 0) > 0)
    .sort((a, b) =>
      (b.seasonCocPoints[tour][key] - a.seasonCocPoints[tour][key]) ||
      a.id.localeCompare(b.id)
    )
    .map((e, idx) => ({
      rank: idx + 1,
      athleteId: e.id,
      nationality: e.nationality,
      points: e.seasonCocPoints[tour][key],
    }));
}

/**
 * Official WC Finals eligibility:
 * - Strictly Top 25 in current-season discipline WC standings (fallback to WCSL Top 25 if early test)
 * - Athletes with >= 500 Overall WC points (or >= 500 WCSL overall)
 * - Reigning JWSC champion in that discipline
 */
export function getWcFinalsEligibleIds(registry, gender, discipline) {
  const d = assertDiscipline(discipline);
  const eligible = new Set();

  const discStandings = getWcStandings(registry, gender, d);
  const top25Source = discStandings.length >= 25
    ? discStandings.slice(0, 25)
    : (discStandings.length > 0 ? discStandings : getWcslStandings(registry, gender, d).slice(0, 25));

  for (const row of top25Source) eligible.add(row.athleteId);

  for (const entry of Object.values(registry.entries)) {
    if (entry.gender !== gender) continue;
    if (entry.seasonWcPoints.overall >= WCSL_OVERALL_500_THRESHOLD) {
      eligible.add(entry.id);
    }
  }

  const jwscChampId = registry.honors?.reigningJwscChamps?.[gender]?.[d];
  if (jwscChampId && registry.entries[jwscChampId]) {
    eligible.add(jwscChampId);
  }

  return eligible;
}

/**
 * Writes the active published FIS points, ranks, WCSL, and Cup standings
 * back onto the live Athlete v2.0 objects so startList.js & macroSolver.js
 * consume strictly the published list.
 */
export function syncPublishedListToAthletes(registry, athletes = []) {
  for (const athlete of athletes) {
    if (!athlete || !athlete.id) continue;
    const entry = registry.entries[athlete.id];
    if (!entry) continue;

    if (!athlete.fis) athlete.fis = {};
    athlete.fis.listId = registry.currentListId;
    athlete.fis.anchorDate = registry.activeListDate;
    athlete.fis.points = { ...entry.publishedPoints };
    athlete.fis.ranks = { ...entry.publishedRanks };
    athlete.fis.wcslPoints = {
      DH: entry.publishedWcsl.DH,
      SG: entry.publishedWcsl.SG,
      GS: entry.publishedWcsl.GS,
      SL: entry.publishedWcsl.SL,
    };
    athlete.fis.wcslOverall = entry.publishedWcsl.overall;
    athlete.fis.wcPoints = { ...entry.seasonWcPoints };

    // Aggregate primary COC points onto athlete.fis.cocPoints for quick inspection
    const aggCoc = emptyCupMap();
    for (const tour of COC_TOURS) {
      const t = entry.seasonCocPoints[tour];
      if (!t) continue;
      for (const d of VALID_DISCIPLINES) aggCoc[d] += t[d] || 0;
      aggCoc.overall += t.overall || 0;
    }
    athlete.fis.cocPoints = aggCoc;
  }
}
