/**
 * Official 2026+ FIS Start Lists, Seeding Draw Groups & Run 2 Reverse-30 Bib Flip.
 * Pure headless ES Module (zero DOM dependencies).
 */

import { createRng } from '../physics/prng.js';
import {
  assertDiscipline,
  normalizeTier,
  round2,
  getAthleteFisPoints,
  getAthleteWcslPoints,
  getAthleteWcslOverall,
} from './fisPoints.js';

export const WCSL_OVERALL_500_THRESHOLD = 500;
export const RUN2_QUALIFIER_LIMIT = 30;

export const RUN2_FORMATS = Object.freeze({
  STANDARD_30: 'STANDARD_30',
  WSC_60: 'WSC_60',
  OWG_ALL: 'OWG_ALL',
});

export function getRun2FormatForTier(tier) {
  const t = String(tier || '').trim().toUpperCase();
  if (t === 'WSC') return RUN2_FORMATS.WSC_60;
  if (t === 'OWG') return RUN2_FORMATS.OWG_ALL;
  return RUN2_FORMATS.STANDARD_30;
}

function makeRand(seed) {
  const rng = createRng(seed);
  if (typeof rng === 'function') return rng;
  if (rng && typeof rng.next === 'function') return () => rng.next();
  if (rng && typeof rng.float === 'function') return () => rng.float();
  if (rng && typeof rng.random === 'function') return () => rng.random();
  throw new Error('Unsupported PRNG returned by createRng');
}

function deterministicShuffle(items, rand) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function normalizeStartEntry(item, discipline, index, rand) {
  const athlete = item?.athlete ?? item;
  const athleteId = item?.athleteId ?? athlete?.id ?? `athlete_${index + 1}`;
  const name = item?.name ?? athlete?.name ?? athleteId;
  return {
    athleteId,
    name,
    country: item?.country ?? athlete?.nationality ?? athlete?.country ?? 'FIS',
    gender: item?.gender ?? athlete?.gender ?? 'M',
    fisPoints: getAthleteFisPoints(item, discipline, 999.99),
    wcslPoints: getAthleteWcslPoints(item, discipline),
    wcslOverall: getAthleteWcslOverall(item),
    tieKey: rand(),
    athlete,
    rawEntry: item,
  };
}

/**
 * Generates an official 2026+ FIS Run 1 Start List:
 * - WC / WSC / OWG Tech (SL / GS):
 *     Top 7 WCSL -> draw bibs 1-7
 *     8-15 WCSL  -> draw bibs 8-15
 *     16-30 WCSL -> strict WCSL order
 *     31+        -> 500-pt WCSL Overall hook first (by Overall WCSL desc), then FIS points asc
 * - WC / WSC / OWG Speed (DH / SG):
 *     Top 10 WCSL -> draw bibs 6-15
 *     11-20 WCSL  -> draw bibs 1-5 & 16-20
 *     21-30 WCSL  -> strict WCSL order
 *     31+         -> 500-pt WCSL Overall hook first (by Overall WCSL desc), then FIS points asc
 * - Lower Tiers (COC / FIS / ENL):
 *     Top 15 FIS  -> draw bibs 1-15
 *     16+         -> strict FIS points asc
 */
export function generateStartList({
  athletes = [],
  discipline,
  tier = 'FIS',
  seed = 'fis-startlist-2026',
}) {
  const d = assertDiscipline(discipline);
  const tierId = normalizeTier(tier);
  const rand = makeRand(`${seed}:${tierId}:${d}:draw`);

  const pool = athletes.map((a, idx) => normalizeStartEntry(a, d, idx, rand));
  const total = pool.length;
  if (total === 0) {
    return { discipline: d, tier: tierId, seed, entries: [] };
  }

  const isTopTier = tierId === 'WC' || tierId === 'WSC' || tierId === 'OWG';
  const isSpeed = d === 'DH' || d === 'SG';

  let assigned = [];

  if (!isTopTier) {
    // Lower tiers (COC / FIS / ENL): Top 15 FIS points draw bibs 1..15; 16+ sorted by FIS points
    const byFis = [...pool].sort(
      (a, b) => (a.fisPoints - b.fisPoints) || (a.tieKey - b.tieKey)
    );
    const drawCount = Math.min(15, total);
    const top15 = deterministicShuffle(byFis.slice(0, drawCount), rand);
    const rest = byFis.slice(drawCount);

    assigned = [
      ...top15.map((entry, idx) => ({
        ...entry,
        bibNumber: idx + 1,
        seedGroup: 'TOP_15_FIS',
      })),
      ...rest.map((entry, idx) => ({
        ...entry,
        bibNumber: drawCount + idx + 1,
        seedGroup: 'FIS_ORDER',
      })),
    ];
  } else {
    // Top tier (WC / WSC / OWG)
    const wcslRanked = [...pool].sort(
      (a, b) =>
        (b.wcslPoints - a.wcslPoints) ||
        (a.fisPoints - b.fisPoints) ||
        (a.tieKey - b.tieKey)
    );

    const top30Count = Math.min(30, total);
    const top30 = wcslRanked.slice(0, top30Count);
    const outsideTop30 = wcslRanked.slice(top30Count);

    // 500-point WCSL Overall rule hook (placed immediately at Bib 31+)
    const overall500Group = outsideTop30
      .filter((e) => e.wcslOverall >= WCSL_OVERALL_500_THRESHOLD)
      .sort(
        (a, b) =>
          (b.wcslOverall - a.wcslOverall) ||
          (a.fisPoints - b.fisPoints) ||
          (a.tieKey - b.tieKey)
      );
    const overall500Ids = new Set(overall500Group.map((e) => e.athleteId));

    const remainingFis = outsideTop30
      .filter((e) => !overall500Ids.has(e.athleteId))
      .sort((a, b) => (a.fisPoints - b.fisPoints) || (a.tieKey - b.tieKey));

    if (!isSpeed) {
      // TECH (SL / GS): Top 7 -> 1-7; 8-15 -> 8-15; 16-30 -> WCSL order
      const g1 = deterministicShuffle(top30.slice(0, Math.min(7, top30Count)), rand);
      const g2 = deterministicShuffle(top30.slice(7, Math.min(15, top30Count)), rand);
      const g3 = top30.slice(15, top30Count);

      let bib = 1;
      for (const e of g1) assigned.push({ ...e, bibNumber: bib++, seedGroup: 'WCSL_TOP_7' });
      for (const e of g2) assigned.push({ ...e, bibNumber: bib++, seedGroup: 'WCSL_8_15' });
      for (const e of g3) assigned.push({ ...e, bibNumber: bib++, seedGroup: 'WCSL_16_30' });
      for (const e of overall500Group) assigned.push({ ...e, bibNumber: bib++, seedGroup: 'WCSL_500_RULE' });
      for (const e of remainingFis) assigned.push({ ...e, bibNumber: bib++, seedGroup: 'FIS_ORDER' });
    } else {
      // SPEED (DH / SG): Top 10 -> bibs 6-15; 11-20 -> bibs 1-5 & 16-20; 21-30 -> WCSL order
      const bibSlots = new Array(top30Count).fill(null);

      if (top30Count >= 20) {
        const g1 = deterministicShuffle(top30.slice(0, 10), rand);
        const g2 = deterministicShuffle(top30.slice(10, 20), rand);
        const g3 = top30.slice(20, top30Count);

        const g1Bibs = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
        const g2Bibs = [1, 2, 3, 4, 5, 16, 17, 18, 19, 20];

        g1.forEach((e, idx) => {
          bibSlots[g1Bibs[idx] - 1] = { ...e, bibNumber: g1Bibs[idx], seedGroup: 'WCSL_SPEED_TOP_10' };
        });
        g2.forEach((e, idx) => {
          bibSlots[g2Bibs[idx] - 1] = { ...e, bibNumber: g2Bibs[idx], seedGroup: 'WCSL_SPEED_11_20' };
        });
        g3.forEach((e, idx) => {
          const bib = 21 + idx;
          bibSlots[bib - 1] = { ...e, bibNumber: bib, seedGroup: 'WCSL_21_30' };
        });
      } else {
        // Graceful fallback for small custom fields (< 20 racers) with contiguous bibs 1..N
        const g1Count = Math.min(10, top30Count);
        const g1 = deterministicShuffle(top30.slice(0, g1Count), rand);
        const g2 = deterministicShuffle(top30.slice(g1Count), rand);
        const prefixCount = Math.min(5, g2.length);
        const ordered = [
          ...g2.slice(0, prefixCount).map((e) => ({ ...e, seedGroup: 'WCSL_SPEED_11_20' })),
          ...g1.map((e) => ({ ...e, seedGroup: 'WCSL_SPEED_TOP_10' })),
          ...g2.slice(prefixCount).map((e) => ({ ...e, seedGroup: 'WCSL_SPEED_11_20' })),
        ];
        ordered.forEach((e, idx) => {
          bibSlots[idx] = { ...e, bibNumber: idx + 1 };
        });
      }

      assigned = [...bibSlots];
      let nextBib = top30Count + 1;
      for (const e of overall500Group) {
        assigned.push({ ...e, bibNumber: nextBib++, seedGroup: 'WCSL_500_RULE' });
      }
      for (const e of remainingFis) {
        assigned.push({ ...e, bibNumber: nextBib++, seedGroup: 'FIS_ORDER' });
      }
    }
  }

  // Strip internal tieKey and sort strictly by bibNumber ascending
  const entries = assigned
    .map(({ tieKey, ...clean }) => clean)
    .sort((a, b) => a.bibNumber - b.bibNumber);

  return {
    discipline: d,
    tier: tierId,
    seed,
    count: entries.length,
    entries,
  };
}

/**
 * Builds the official FIS Run 2 Start List for 2-run Technical events (SL / GS):
 * - Top 30 Run 1 finishers (+ exact 0.01s ties for 30th place) qualify.
 * - Remaining Run 1 finishers are marked DNQ.
 * - Reverse-30 Bib Flip: slowest qualifier runs Run 2 Start Order #1; Run 1 leader runs last.
 * - Ties on Run 1 time: higher original Run 1 bib starts earlier in Run 2 (FIS ICR 621.11.2.1).
 * - Athletes keep their original physical `bibNumber` while `run2StartOrder` drives start order & ruts.
 */
export function buildRun2StartList(run1Results = [], { qualifierLimit = RUN2_QUALIFIER_LIMIT, run2Format = null, reverseTopN = RUN2_QUALIFIER_LIMIT } = {}) {
  const finishers = run1Results
    .filter((r) => r && r.status === 'FINISHED' && Number.isFinite(r.timeSec))
    .map((r) => ({
      ...r,
      run1TimeSec: round2(r.timeSec),
    }))
    // Fast to slow; tie-breaker: lower bib listed earlier in Run 1 standings
    .sort((a, b) => (a.run1TimeSec - b.run1TimeSec) || ((a.bibNumber ?? 999) - (b.bibNumber ?? 999)));

  const leaderTimeSec = finishers.length > 0 ? finishers[0].run1TimeSec : null;

  // Assign Run 1 ranks (tie-aware)
  for (let i = 0; i < finishers.length; i++) {
    if (i > 0 && finishers[i].run1TimeSec === finishers[i - 1].run1TimeSec) {
      finishers[i].run1Rank = finishers[i - 1].run1Rank;
    } else {
      finishers[i].run1Rank = i + 1;
    }
    finishers[i].run1GapSec = round2(finishers[i].run1TimeSec - leaderTimeSec);
  }

  let cutoffTimeSec = null;
  let qualifiedRaw = [];
  let dnqList = [];

  const effectiveFormat = run2Format || RUN2_FORMATS.STANDARD_30;
  const effectiveLimit = effectiveFormat === RUN2_FORMATS.OWG_ALL
    ? Number.POSITIVE_INFINITY
    : (effectiveFormat === RUN2_FORMATS.WSC_60 ? 60 : qualifierLimit);

  if (finishers.length <= effectiveLimit) {
    cutoffTimeSec = finishers.length > 0 ? finishers[finishers.length - 1].run1TimeSec : null;
    qualifiedRaw = finishers;
    dnqList = [];
  } else {
    cutoffTimeSec = finishers[effectiveLimit - 1].run1TimeSec;
    qualifiedRaw = finishers.filter((r) => r.run1TimeSec <= cutoffTimeSec);
    dnqList = finishers
      .filter((r) => r.run1TimeSec > cutoffTimeSec)
      .map((r) => ({
        ...r,
        status: 'DNQ',
      }));
  }

  // Standard WC/COC/FIS: Reverse all qualifiers (Top 30 -> 1).
  // Opt-in WSC_60 / OWG_ALL: Reverse Top 30 (30 -> 1), then 31st+ in ascending Run 1 order (31 -> 60 / N).
  let reversed;
  if (effectiveFormat === RUN2_FORMATS.WSC_60 || effectiveFormat === RUN2_FORMATS.OWG_ALL) {
    const revN = Math.max(1, reverseTopN);
    let topGroup = qualifiedRaw;
    let tailGroup = [];
    if (qualifiedRaw.length > revN) {
      const flipCutoff = qualifiedRaw[revN - 1].run1TimeSec;
      topGroup = qualifiedRaw.filter((r) => r.run1TimeSec <= flipCutoff);
      tailGroup = qualifiedRaw.filter((r) => r.run1TimeSec > flipCutoff);
    }
    const flippedTop = [...topGroup]
      .sort((a, b) => (b.run1TimeSec - a.run1TimeSec) || ((b.bibNumber ?? 0) - (a.bibNumber ?? 0)));
    const orderedTail = [...tailGroup]
      .sort((a, b) => (a.run1TimeSec - b.run1TimeSec) || ((a.bibNumber ?? 999) - (b.bibNumber ?? 999)));
    reversed = [...flippedTop, ...orderedTail].map((r, idx) => ({
      ...r,
      run2StartOrder: idx + 1,
    }));
  } else {
    // Reverse-30 sort: slowest Run 1 time starts first; ties broken by HIGHER original bib first
    reversed = [...qualifiedRaw]
      .sort((a, b) => (b.run1TimeSec - a.run1TimeSec) || ((b.bibNumber ?? 0) - (a.bibNumber ?? 0)))
      .map((r, idx) => ({
        ...r,
        run2StartOrder: idx + 1,
      }));
  }

  const nonFinishers = run1Results
    .filter((r) => !r || r.status !== 'FINISHED' || !Number.isFinite(r.timeSec))
    .map((r) => ({
      ...r,
      status: r.status === 'DNF' ? 'DNF1' : (r.status || 'DNS'),
    }));

  return {
    leaderTimeSec,
    cutoffTimeSec,
    qualifiedCount: reversed.length,
    dnqCount: dnqList.length,
    startList: reversed,
    dnq: dnqList,
    nonFinishers,
  };
}
