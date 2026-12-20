/**
 * Official 2026+ FIS Alpine Points, Field-Strength Penalty, WC/COC Scoring & Race Economy.
 * Pure headless ES Module (zero DOM dependencies).
 */

export const VALID_DISCIPLINES = Object.freeze(['DH', 'SG', 'GS', 'SL']);

/** Official 2026+ FIS F-Values by discipline. */
export const FIS_F_VALUES = Object.freeze({
  SL: 730,
  GS: 1010,
  SG: 1190,
  DH: 1250,
});

/** Official World Cup 8% time-limit rule (FIS WC Rules Art. 3.3). */
export const WC_TIME_LIMIT_PCT = 0.08;

/** Official Top-30 World Cup & Continental Cup points table. */
export const CUP_POINTS_TABLE = Object.freeze([
  100, 80, 60, 50, 45, 40, 36, 32, 29, 26,
  24, 22, 20, 18, 16, 15, 14, 13, 12, 11,
  10, 9, 8, 7, 6, 5, 4, 3, 2, 1,
]);

/**
 * Official FIS Race Tier specifications (2026+ rules).
 * - Category 1 (WC/WSC/OWG): fixed 0.00 race penalty (min 0, max 0), 0 adder.
 * - Category 2 (COC: EC/NAC/FEC/SAC): min penalty 15.00, 0 adder.
 * - Category 3 (FIS): min penalty 23.00, category adder +3.00.
 * - Category 4 (ENL): min penalty 60.00, category adder +5.00.
 */
export const FIS_TIER_SPECS = Object.freeze({
  OWG: Object.freeze({
    id: 'OWG',
    label: 'Olympic Winter Games',
    category: 1,
    minPenalty: 0,
    maxPenalty: 0,
    categoryAdder: 0,
    maxSeedPointsForCalc: 165,
    maxResultPoints: 999.99,
    cupSeries: null,
    enforceEightPercentRule: false,
    entryFeeEur: 0,
    dhTrainingFeeEur: 0,
  }),
  WSC: Object.freeze({
    id: 'WSC',
    label: 'FIS Alpine World Ski Championships',
    category: 1,
    minPenalty: 0,
    maxPenalty: 0,
    categoryAdder: 0,
    maxSeedPointsForCalc: 165,
    maxResultPoints: 999.99,
    cupSeries: null,
    enforceEightPercentRule: false,
    entryFeeEur: 0,
    dhTrainingFeeEur: 0,
  }),
  WC: Object.freeze({
    id: 'WC',
    label: 'FIS Alpine Ski World Cup',
    category: 1,
    minPenalty: 0,
    maxPenalty: 0,
    categoryAdder: 0,
    maxSeedPointsForCalc: 165,
    maxResultPoints: 999.99,
    cupSeries: 'WC',
    enforceEightPercentRule: true,
    entryFeeEur: 0,
    dhTrainingFeeEur: 0,
  }),
  COC: Object.freeze({
    id: 'COC',
    label: 'Continental Cup (EC / Nor-Am / FEC / SAC)',
    category: 2,
    minPenalty: 15,
    maxPenalty: 999,
    categoryAdder: 0,
    maxSeedPointsForCalc: 165,
    maxResultPoints: 999.99,
    cupSeries: 'COC',
    enforceEightPercentRule: false,
    entryFeeEur: 85,
    dhTrainingFeeEur: 45,
  }),
  FIS: Object.freeze({
    id: 'FIS',
    label: 'FIS International Race',
    category: 3,
    minPenalty: 23,
    maxPenalty: 999,
    categoryAdder: 3,
    maxSeedPointsForCalc: 165,
    maxResultPoints: 999.99,
    cupSeries: null,
    enforceEightPercentRule: false,
    entryFeeEur: 55,
    dhTrainingFeeEur: 35,
  }),
  ENL: Object.freeze({
    id: 'ENL',
    label: 'Entry League (ENL)',
    category: 4,
    minPenalty: 60,
    maxPenalty: 999,
    categoryAdder: 5,
    maxSeedPointsForCalc: 200,
    maxResultPoints: 999.99,
    cupSeries: null,
    enforceEightPercentRule: false,
    entryFeeEur: 35,
    dhTrainingFeeEur: 25,
  }),
});

/**
 * Standard EUR prize money tables (2026+ FIS minimum purses).
 * - WC: ~€150,000 standard Top-30 purse (scaled by venue prizeMultiplier, e.g. 2.0x Kitzbühel).
 * - WSC: ~€140,000 Top-6 purse.
 * - COC: ~€5,000 Top-10 purse.
 */
export const PRIZE_MONEY_TABLES_EUR = Object.freeze({
  WC: Object.freeze([
    47000, 23000, 13000, 9500, 7500, 6000, 5000, 4200, 3600, 3100,
    2600, 2400, 2200, 2000, 1800, 1600, 1500, 1400, 1300, 1200,
    1100, 1050, 1000, 920, 850, 800, 750, 700, 650, 600,
  ]),
  WSC: Object.freeze([55000, 33000, 22000, 13000, 9000, 8000]),
  COC: Object.freeze([1500, 1000, 700, 500, 400, 300, 220, 160, 120, 100]),
  FIS: Object.freeze([]),
  ENL: Object.freeze([]),
  OWG: Object.freeze([]),
});

/** Race-day ski prep / edge-tune consumable costs by Ski Tech tier (EUR per race day). */
export const RACE_DAY_TUNE_COST_EUR = Object.freeze({
  self_tuned: 8,
  club_tech: 25,
  national_pool_tech: 45,
  dedicated_wc_serviceman: 90,
});

export function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export function normalizeTier(tier) {
  const raw = String(tier || 'FIS').trim().toUpperCase();
  if (raw === 'EC' || raw === 'NAC' || raw === 'NORAM' || raw === 'FEC' || raw === 'SAC') {
    return 'COC';
  }
  if (raw === 'ENTRY') return 'ENL';
  if (!FIS_TIER_SPECS[raw]) {
    throw new Error(`Unknown FIS race tier: ${tier}`);
  }
  return raw;
}

export function getTierSpec(tier) {
  return FIS_TIER_SPECS[normalizeTier(tier)];
}

export function assertDiscipline(discipline) {
  const d = String(discipline || '').trim().toUpperCase();
  if (!FIS_F_VALUES[d]) {
    throw new Error(`Invalid alpine discipline: ${discipline}. Must be one of DH, SG, GS, SL.`);
  }
  return d;
}

/**
 * Safely extracts an athlete's FIS points for a given discipline across Step 2 & Step 3 shapes.
 */
export function getAthleteFisPoints(entry, discipline, fallback = 999.99) {
  const d = assertDiscipline(discipline);
  const src = entry?.athlete ?? entry;
  const candidates = [
    entry?.fisPoints,
    typeof entry?.fisPoints === 'object' ? entry.fisPoints?.[d] : undefined,
    src?.fis?.points?.[d],
    src?.fis?.fisPoints?.[d],
    src?.fis?.[d],
    src?.fisPoints?.[d],
  ];
  for (const val of candidates) {
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      return round2(val);
    }
  }
  return fallback;
}

/**
 * Safely extracts an athlete's discipline WCSL points.
 */
export function getAthleteWcslPoints(entry, discipline) {
  const d = assertDiscipline(discipline);
  const src = entry?.athlete ?? entry;
  const candidates = [
    typeof entry?.wcslPoints === 'number' ? entry.wcslPoints : undefined,
    entry?.wcslPoints?.[d],
    src?.fis?.wcsl?.[d],
    src?.fis?.wcslPoints?.[d],
    src?.wcsl?.[d],
  ];
  for (const val of candidates) {
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      return Math.round(val);
    }
  }
  return 0;
}

/**
 * Safely extracts an athlete's Overall WCSL points (used for the 500-pt WC seeding rule).
 */
export function getAthleteWcslOverall(entry) {
  const src = entry?.athlete ?? entry;
  const direct = [
    entry?.wcslOverall,
    src?.fis?.wcslOverall,
    src?.fis?.wcsl?.overall,
    src?.fis?.wcsl?.OVERALL,
    src?.wcslOverall,
    src?.wcsl?.overall,
  ];
  for (const val of direct) {
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      return Math.round(val);
    }
  }
  // Fallback: sum the 4 discipline WCSL point pools if present
  const wcslObj = src?.fis?.wcsl || src?.wcsl || entry?.wcslPoints;
  if (wcslObj && typeof wcslObj === 'object') {
    let total = 0;
    for (const d of VALID_DISCIPLINES) {
      if (typeof wcslObj[d] === 'number' && Number.isFinite(wcslObj[d])) {
        total += wcslObj[d];
      }
    }
    return Math.round(total);
  }
  return 0;
}

/**
 * Official FIS Race Points formula:
 *   P = ((Tx / To) - 1) * F
 * Times are evaluated at official 0.01s FIS timing precision.
 */
export function computeRacePoints(timeSec, winnerTimeSec, discipline) {
  const d = assertDiscipline(discipline);
  if (!Number.isFinite(timeSec) || !Number.isFinite(winnerTimeSec) || winnerTimeSec <= 0) {
    return null;
  }
  const tx = round2(timeSec);
  const to = round2(winnerTimeSec);
  if (tx <= to) return 0;
  const fValue = FIS_F_VALUES[d];
  return round2(((tx / to) - 1) * fValue);
}

/**
 * Official FIS Field-Strength Race Penalty Calculation:
 *   rawPenalty = (A + B - C) / 10
 *   A = sum of 5 lowest FIS points among all starters (non-DNS), capped at maxSeedPointsForCalc
 *   B = sum of 5 lowest FIS points among Top 10 finishers (incl. ties for 10th), capped
 *   C = sum of Race Points (P) of those exact 5 finishers selected for B
 *   finalPenalty = clamp(max(0, rawPenalty) + categoryAdder, minPenalty, maxPenalty)
 */
export function computeFisPenalty({
  starters = [],
  rankedFinishers = [],
  discipline,
  tier = 'FIS',
}) {
  const d = assertDiscipline(discipline);
  const tierSpec = getTierSpec(tier);
  const maxSeed = tierSpec.maxSeedPointsForCalc;

  // All competitors who actually started Run 1 (exclude DNS)
  const validStarters = starters.filter((s) => s && s.status !== 'DNS');
  const starterSeedList = validStarters
    .map((s) => ({
      id: s.athleteId ?? s.id ?? s.athlete?.id,
      rawFis: getAthleteFisPoints(s, d, maxSeed),
      cappedFis: Math.min(maxSeed, getAthleteFisPoints(s, d, maxSeed)),
    }))
    .sort((a, b) => a.cappedFis - b.cappedFis);

  const top5Start = starterSeedList.slice(0, 5);
  while (top5Start.length < 5) {
    top5Start.push({ id: null, rawFis: maxSeed, cappedFis: maxSeed, padded: true });
  }
  const sumA = round2(top5Start.reduce((acc, x) => acc + x.cappedFis, 0));

  // Top 10 finishers (include exact ties for 10th place per FIS ICR)
  const finishers = rankedFinishers.filter(
    (r) => r && r.status === 'FINISHED' && Number.isFinite(r.timeSec)
  );
  const validForFisPoints = finishers.length >= 3;

  const top10Finishers = finishers.filter((r) => (r.rank ?? 999) <= 10);
  const top10Candidates = top10Finishers
    .map((r) => ({
      id: r.athleteId ?? r.id ?? r.athlete?.id,
      rank: r.rank,
      cappedFis: Math.min(maxSeed, getAthleteFisPoints(r, d, maxSeed)),
      racePoints: Number.isFinite(r.racePoints) ? round2(r.racePoints) : 0,
    }))
    // Lowest FIS points first; tie-breaker: lower race points (better finish)
    .sort((a, b) => (a.cappedFis - b.cappedFis) || (a.racePoints - b.racePoints));

  const best5InTop10 = top10Candidates.slice(0, 5);
  const paddedBCount = Math.max(0, 5 - best5InTop10.length);
  for (let i = 0; i < paddedBCount; i++) {
    best5InTop10.push({ id: null, rank: null, cappedFis: maxSeed, racePoints: 0, padded: true });
  }

  const sumB = round2(best5InTop10.reduce((acc, x) => acc + x.cappedFis, 0));
  const sumC = round2(best5InTop10.reduce((acc, x) => acc + x.racePoints, 0));

  const rawFormulaPenalty = round2((sumA + sumB - sumC) / 10);
  const clampedFormula = Math.max(0, rawFormulaPenalty);
  const withAdder = round2(clampedFormula + tierSpec.categoryAdder);

  let finalPenalty = withAdder;
  let floorApplied = false;
  let capApplied = false;

  if (finalPenalty < tierSpec.minPenalty) {
    finalPenalty = tierSpec.minPenalty;
    floorApplied = true;
  }
  if (finalPenalty > tierSpec.maxPenalty) {
    finalPenalty = tierSpec.maxPenalty;
    capApplied = true;
  }
  finalPenalty = round2(finalPenalty);

  return {
    discipline: d,
    tier: tierSpec.id,
    category: tierSpec.category,
    validForFisPoints,
    finisherCount: finishers.length,
    starterCount: validStarters.length,
    sumA,
    sumB,
    sumC,
    rawFormulaPenalty,
    categoryAdder: tierSpec.categoryAdder,
    minPenaltyFloor: tierSpec.minPenalty,
    maxPenaltyCap: tierSpec.maxPenalty,
    floorApplied,
    capApplied,
    finalPenalty,
    top5StartIds: top5Start.map((x) => x.id),
    best5Top10Ids: best5InTop10.map((x) => x.id),
  };
}

/**
 * Computes World Cup / Continental Cup points for a finished result,
 * strictly enforcing ties and the official 8% World Cup time-limit rule.
 */
export function computeCupPoints({
  rank,
  timeSec,
  winnerTimeSec,
  tier = 'WC',
}) {
  const tierSpec = getTierSpec(tier);
  if (!tierSpec.cupSeries || !Number.isInteger(rank) || rank < 1 || rank > 30) {
    return {
      series: tierSpec.cupSeries,
      points: 0,
      pctBehindWinner: Number.isFinite(timeSec) && Number.isFinite(winnerTimeSec) && winnerTimeSec > 0
        ? round2(((round2(timeSec) / round2(winnerTimeSec)) - 1) * 100)
        : null,
      exceededEightPercentLimit: false,
    };
  }

  const tx = round2(timeSec);
  const to = round2(winnerTimeSec);
  const ratioBehind = to > 0 ? (tx - to) / to : 0;
  const pctBehindWinner = round2(ratioBehind * 100);
  const exceededEightPercentLimit =
    tierSpec.enforceEightPercentRule && ratioBehind > WC_TIME_LIMIT_PCT + 1e-9;

  const basePoints = CUP_POINTS_TABLE[rank - 1] ?? 0;
  return {
    series: tierSpec.cupSeries,
    points: exceededEightPercentLimit ? 0 : basePoints,
    pctBehindWinner,
    exceededEightPercentLimit,
  };
}

/**
 * Computes realistic EUR prize money payout for a given rank and tie count.
 * Under FIS rules, tied athletes split the combined prize slots evenly.
 */
export function computePrizeMoneyEur(
  rank,
  { tier = 'WC', tieCount = 1, prizeMultiplier = 1.0 } = {}
) {
  const tierId = normalizeTier(tier);
  const table = PRIZE_MONEY_TABLES_EUR[tierId] || [];
  if (!Number.isInteger(rank) || rank < 1 || table.length === 0) return 0;
  const count = Math.max(1, Math.floor(tieCount));
  let pool = 0;
  for (let i = 0; i < count; i++) {
    const slotIdx = (rank - 1) + i;
    if (slotIdx < table.length) {
      pool += table[slotIdx];
    }
  }
  return Math.round((pool / count) * prizeMultiplier);
}

/**
 * Computes official standings, tie-aware ranks, gaps, Race Points, FIS Penalty,
 * FIS Result Points, WC/COC points (with 8% rule), and EUR prize money for a full race field.
 *
 * Accepts entries with:
 *   { athleteId, id, name, bibNumber, status, timeSec, run1TimeSec, run2TimeSec, fisPoints, athlete, ... }
 * Supported statuses: 'FINISHED' | 'DNQ' | 'DNF2' | 'DNF1' | 'DNF' | 'DSQ' | 'DNS'
 */
export function scoreOfficialRaceResults({
  entries = [],
  discipline,
  tier = 'FIS',
  prizeMultiplier = 1.0,
}) {
  const d = assertDiscipline(discipline);
  const tierSpec = getTierSpec(tier);

  const normalized = entries.map((e) => {
    const status = e.status === 'DNF' ? 'DNF1' : (e.status || 'DNS');
    const timeSec = status === 'FINISHED' && Number.isFinite(e.timeSec)
      ? round2(e.timeSec)
      : null;
    return {
      ...e,
      athleteId: e.athleteId ?? e.id ?? e.athlete?.id,
      status,
      timeSec,
      seedFisPoints: getAthleteFisPoints(e, d, 999.99),
    };
  });

  // Sort finishers by official 0.01s time ascending, then original bib ascending
  const finishers = normalized
    .filter((e) => e.status === 'FINISHED' && Number.isFinite(e.timeSec))
    .sort((a, b) => (a.timeSec - b.timeSec) || ((a.bibNumber ?? 999) - (b.bibNumber ?? 999)));

  const winnerTimeSec = finishers.length > 0 ? finishers[0].timeSec : null;

  // Assign official tie-aware ranks (1, 2, 2, 4...)
  const rankCounts = new Map();
  for (let i = 0; i < finishers.length; i++) {
    if (i > 0 && finishers[i].timeSec === finishers[i - 1].timeSec) {
      finishers[i].rank = finishers[i - 1].rank;
    } else {
      finishers[i].rank = i + 1;
    }
    rankCounts.set(finishers[i].rank, (rankCounts.get(finishers[i].rank) || 0) + 1);
  }

  // Compute gaps & Race Points P before penalty calculation
  for (const f of finishers) {
    f.gapSec = round2(f.timeSec - winnerTimeSec);
    f.racePoints = computeRacePoints(f.timeSec, winnerTimeSec, d);
    f.tieCount = rankCounts.get(f.rank) || 1;
  }

  // Compute FIS field-strength penalty
  const penalty = computeFisPenalty({
    starters: normalized,
    rankedFinishers: finishers,
    discipline: d,
    tier: tierSpec.id,
  });

  // Attach final FIS result points, WC/COC cup points (with 8% rule), and prize money
  for (const f of finishers) {
    f.fisResultPoints = penalty.validForFisPoints
      ? Math.min(tierSpec.maxResultPoints, round2(f.racePoints + penalty.finalPenalty))
      : null;

    const cup = computeCupPoints({
      rank: f.rank,
      timeSec: f.timeSec,
      winnerTimeSec,
      tier: tierSpec.id,
    });
    f.cupSeries = cup.series;
    f.cupPoints = cup.points;
    f.wcPoints = cup.series === 'WC' ? cup.points : 0;
    f.cocPoints = cup.series === 'COC' ? cup.points : 0;
    f.pctBehindWinner = cup.pctBehindWinner;
    f.exceededEightPercentLimit = cup.exceededEightPercentLimit;
    f.prizeMoneyEur = computePrizeMoneyEur(f.rank, {
      tier: tierSpec.id,
      tieCount: f.tieCount,
      prizeMultiplier,
    });
  }

  // Order non-finishers cleanly: DNQ (by Run 1 time) -> DNF2 -> DNF1 -> DSQ -> DNS
  const statusOrder = { DNQ: 1, DNF2: 2, DNF1: 3, DSQ: 4, DNS: 5 };
  const nonFinishers = normalized
    .filter((e) => e.status !== 'FINISHED')
    .sort((a, b) => {
      const sa = statusOrder[a.status] ?? 9;
      const sb = statusOrder[b.status] ?? 9;
      if (sa !== sb) return sa - sb;
      if (a.status === 'DNQ' && Number.isFinite(a.run1TimeSec) && Number.isFinite(b.run1TimeSec)) {
        return a.run1TimeSec - b.run1TimeSec;
      }
      return (a.bibNumber ?? 999) - (b.bibNumber ?? 999);
    })
    .map((e) => ({
      ...e,
      rank: null,
      gapSec: null,
      racePoints: null,
      fisResultPoints: null,
      cupSeries: tierSpec.cupSeries,
      cupPoints: 0,
      wcPoints: 0,
      cocPoints: 0,
      pctBehindWinner: null,
      exceededEightPercentLimit: false,
      prizeMoneyEur: 0,
    }));

  const standings = [...finishers, ...nonFinishers];

  return {
    discipline: d,
    tier: tierSpec.id,
    winnerTimeSec,
    eightPercentCutoffSec: winnerTimeSec != null ? round2(winnerTimeSec * (1 + WC_TIME_LIMIT_PCT)) : null,
    finisherCount: finishers.length,
    totalCount: standings.length,
    penalty,
    standings,
  };
}

/**
 * Computes and optionally settles race-day finances for an athlete
 * (entry fees, DH training fees, wax & edge-tuning costs, and prize money).
 */
export function settleRaceFinances({
  athlete = null,
  tier = 'FIS',
  rank = null,
  tieCount = 1,
  prizeMultiplier = 1.0,
  waxCostEur = 0,
  skiTechTier = 'self_tuned',
  tuneCostEur = null,
  trainingRunsCount = 0,
  didStart = true,
  applyToAthlete = false,
} = {}) {
  const tierSpec = getTierSpec(tier);
  const entryFeeEur = tierSpec.entryFeeEur;
  const trainingFeeEur = Math.max(0, trainingRunsCount) * tierSpec.dhTrainingFeeEur;
  const effectiveTuneCost = tuneCostEur != null
    ? Math.max(0, Math.round(tuneCostEur))
    : (didStart ? (RACE_DAY_TUNE_COST_EUR[skiTechTier] ?? RACE_DAY_TUNE_COST_EUR.self_tuned) : 0);
  const effectiveWaxCost = didStart ? Math.max(0, Math.round(waxCostEur)) : 0;

  const totalExpensesEur = entryFeeEur + trainingFeeEur + effectiveTuneCost + effectiveWaxCost;
  const prizeMoneyEur = rank != null
    ? computePrizeMoneyEur(rank, { tier: tierSpec.id, tieCount, prizeMultiplier })
    : 0;
  const netEur = prizeMoneyEur - totalExpensesEur;

  let balanceBeforeEur = null;
  let balanceAfterEur = null;

  if (athlete && athlete.finances && typeof athlete.finances.balanceEur === 'number') {
    balanceBeforeEur = Math.round(athlete.finances.balanceEur);
    balanceAfterEur = balanceBeforeEur + netEur;
    if (applyToAthlete) {
      athlete.finances.balanceEur = balanceAfterEur;
    }
  }

  return {
    tier: tierSpec.id,
    entryFeeEur,
    trainingFeeEur,
    waxCostEur: effectiveWaxCost,
    tuneCostEur: effectiveTuneCost,
    totalExpensesEur,
    prizeMoneyEur,
    netEur,
    balanceBeforeEur,
    balanceAfterEur,
  };
}
