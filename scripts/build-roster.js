/**
 * alpine-sim — Step 4B.3: Oct 1, 2026 Real FIS 5,000-Skier Roster Compiler
 *
 * Reads scripts/data/raw/fis-2026-10-01.csv (14th FIS Points List 2026/27)
 * + optional scripts/data/roster/wikidata-bios.json
 * + scripts/data/roster/overrides.js
 * and compiles 5,000 validated Athlete v2.0 skiers (2,500 Men / 2,500 Women)
 * into www/data/roster/{manifest.json, index.json, men.json, women.json}.
 *
 * Pure Node.js ES Module (zero external npm dependencies).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createRng } from '../www/js/engine/physics/prng.js';
import {
  ALPINE_NATURES,
  ATHLETE_SCHEMA_VERSION,
  DISCIPLINE_CRAFT_KEYS,
  EXTRINSIC_RATING_KEYS,
  computeCurrentHeight,
  computeDisciplineRatings,
  computeExtrinsicCeilings,
  createInitialScoutingIntel,
  getAgingCurvePhase,
  getHealthyMassBounds,
  getNatureModifiers,
  validateAthlete,
} from '../www/js/engine/models/athlete.js';
import {
  ALL_OVERRIDES,
  MARQUEE_OVERRIDES,
  RETIRED_OR_EXCLUDED_NAMES,
  normalizeSkierName,
} from './data/roster/overrides.js';

const _overrideClipWarnings = [];
const _matchedOverrideKeys = new Set();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CSV_PATH = path.join(__dirname, 'data', 'raw', 'fis-2026-10-01.csv');
const WIKI_BIOS_PATH = path.join(__dirname, 'data', 'roster', 'wikidata-bios.json');
const WCSL_PATH = path.join(__dirname, 'data', 'raw', 'wcsl-2026.json');
const OUT_DIR = path.join(__dirname, '..', 'www', 'data', 'roster');

const ANCHOR_DATE = '2026-10-01';
const ANCHOR_YEAR = 2026;
const TARGET_PER_SEX = 2500;

// Tier budget per sex (total 2,500 per sex = 5,000 skiers)
const TIER_QUOTAS = Object.freeze({
  wc: 180,
  ec: 500, // COC (EC / Nor-Am / FEC / SAC / ANC)
  fis: 900,
  entry: 920, // ENL
});

// Nation funding strength (shapes starting finances & equipment ONLY — never penalizes raw genetics!)
const BIG_NATIONS = new Set(['AUT', 'SUI', 'NOR', 'ITA', 'FRA', 'USA', 'GER', 'CAN', 'SWE']);
const MID_NATIONS = new Set(['SLO', 'CRO', 'JPN', 'FIN', 'CZE', 'GBR', 'SVK', 'NZL', 'POL', 'AND', 'ESP', 'BEL', 'BUL', 'KOR']);

function clamp(v, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function clampRating(v) {
  return Math.round(clamp(v, 1, 99));
}

function clampPct(v) {
  return Math.round(clamp(v, 0, 100));
}

function clampCraft(v) {
  return Math.round(clamp(v, 0, 99));
}

function roundTo(v, decimals = 2) {
  const p = 10 ** decimals;
  return Math.round(v * p) / p;
}

function makeRng(seed) {
  const raw = createRng(seed);
  const next =
    typeof raw === 'function'
      ? () => raw()
      : typeof raw?.next === 'function'
        ? () => raw.next()
        : () => raw.random();
  return {
    next,
    range(min, max) {
      return min + next() * (max - min);
    },
    pick(arr) {
      return arr[Math.floor(next() * arr.length)];
    },
    gaussian(mean = 0, sd = 1) {
      const u1 = Math.max(1e-12, next());
      const u2 = next();
      const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      return mean + z * sd;
    },
  };
}

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function parseFisPts(rawVal) {
  if (rawVal === '' || rawVal == null) return null;
  const n = Number(rawVal);
  if (!Number.isFinite(n) || n >= 999.9) return null;
  return roundTo(Math.max(0, n), 2);
}

function parsePos(rawVal) {
  if (rawVal === '' || rawVal == null) return null;
  const n = Number(rawVal);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n);
}

function formatDisplayName(lastname, firstname) {
  const capWord = (w) => {
    if (!w) return '';
    return w
      .split('-')
      .map((part) => (part ? part[0].toUpperCase() + part.slice(1).toLowerCase() : ''))
      .join('-');
  };
  const first = String(firstname || '').trim();
  const last = String(lastname || '')
    .trim()
    .split(/\s+/)
    .map(capWord)
    .join(' ');
  return `${first} ${last}`.replace(/\s+/g, ' ').trim();
}

function computeAgeOnAnchor(birthDate) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(birthDate || '').trim());
  if (!m) return 21;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  let age = ANCHOR_YEAR - y;
  if (mo > 10 || (mo === 10 && d > 1)) age -= 1;
  return clamp(age, 15, 45);
}

/**
 * Nonlinear piecewise/log FIS-points -> target effective pace [24..94].
 * Calibrated for compressed WC top end (0–6 pts) and wide FIS/ENL tail:
 *   0 pts -> 93.5 | 3 pts -> 89.2 | 6 pts -> 86.2 | 15 pts -> 79.4
 *  35 pts -> 69.8 | 80 pts -> 58.6 | 180 pts -> 46.5 | 450+ pts -> 33.5
 */
function fisPointsToTargetPace(pts, wcslPts = 0, hasRealWcsl = false) {
  if (pts == null) return null;
  const p = Math.max(0, pts);
  let fp = clamp(93.5 - 10.4 * Math.log1p(p / 3.8) - 0.011 * Math.min(p, 500), 24, 94);
  if (hasRealWcsl) {
    if (wcslPts > 0) {
      // Real 2025-26 WCSL anchor: 1080 -> 97.4 | 750 -> 95.6 | 550 -> 94.1 | 350 -> 92.0 | 120 -> 87.8
      const wp = clamp(80.8 + 4.35 * Math.log1p(wcslPts / 25), 81.5, 98.5);
      const w = clamp(wcslPts / (wcslPts + 55), 0.15, 0.92);
      return clamp(fp * (1 - w) + wp * w, 24, 98.5);
    }
    if (p < 12) {
      // Returning/injured 0.00–12 FIS-pt skiers stay strong (~89–91) without outranking active WC leaders
      fp -= 2.4 * (1 - p / 12);
    }
  }
  return clamp(fp, 24, 94);
}

/**
 * Infers lightweight `disciplineBias` and legacy `archetype` from real 4-discipline FIS points.
 */
function inferDisciplineBias(pts) {
  const sl = pts.SL ?? 999;
  const gs = pts.GS ?? 999;
  const sg = pts.SG ?? 999;
  const dh = pts.DH ?? 999;

  const bestTech = Math.min(sl, gs);
  const bestSpeed = Math.min(sg, dh);

  const techStrong = bestTech < 999;
  const speedStrong = bestSpeed < 999;

  if (techStrong && speedStrong) {
    const gap = bestSpeed - bestTech; // positive => better at tech
    if (Math.abs(gap) <= 14 || (bestTech <= 22 && bestSpeed <= 28)) {
      return { bias: 'all_round', archetype: 'all_rounder' };
    }
    if (gap > 14) {
      if (sl + 12 < gs) return { bias: 'sl', archetype: 'slalom_specialist' };
      if (gs + 12 < sl) return { bias: 'gs', archetype: 'tech' };
      return { bias: 'tech', archetype: 'tech' };
    }
    if (dh + 10 < sg) return { bias: 'dh', archetype: 'downhill_specialist' };
    if (sg + 12 < dh) return { bias: 'sg', archetype: 'speed' };
    return { bias: 'speed', archetype: 'speed' };
  }

  if (techStrong) {
    if (sl < 999 && (gs >= 999 || sl + 10 < gs)) return { bias: 'sl', archetype: 'slalom_specialist' };
    if (gs < 999 && (sl >= 999 || gs + 10 < sl)) return { bias: 'gs', archetype: 'tech' };
    return { bias: 'tech', archetype: 'tech' };
  }

  if (dh < 999 && (sg >= 999 || dh + 8 < sg)) return { bias: 'dh', archetype: 'downhill_specialist' };
  if (sg < 999 && (dh >= 999 || sg + 8 < dh)) return { bias: 'sg', archetype: 'speed' };
  return { bias: 'speed', archetype: 'speed' };
}

/**
 * Derives starting end-of-2025/26 WCSL points smoothly from real FIS discipline rank + points.
 * Only top ~50 ranked skiers per discipline hold WCSL points (everyone else starts at 0).
 */
function deriveStartingWcsl(discPts, discPos) {
  if (discPts == null || discPos == null || discPos > 55 || discPts > 24) return 0;
  const rankScore = Math.max(0, 680 * Math.exp(-0.072 * (discPos - 1)));
  const ptsFactor = clamp(1.06 - discPts * 0.028, 0.25, 1.06);
  const val = Math.round(rankScore * ptsFactor);
  return val >= 5 ? val : 0;
}

function buildFinancesAndTech(tier, nation, rng) {
  const natLevel = BIG_NATIONS.has(nation) ? 'big' : MID_NATIONS.has(nation) ? 'mid' : 'small';

  if (tier === 'wc') {
    const fundingTier = natLevel === 'big' ? 'national_a_team' : natLevel === 'mid' ? 'national_b_team' : 'wc_privateer';
    const balanceEur = Math.round(
      natLevel === 'big' ? rng.range(95000, 320000) : natLevel === 'mid' ? rng.range(45000, 150000) : rng.range(18000, 75000)
    );
    const skiTechTier = natLevel === 'small' ? 'national_pool_tech' : 'dedicated_wc_serviceman';
    return {
      finances: {
        balanceEur,
        monthlyExpenseEur: natLevel === 'big' ? 14500 : 10500,
        fundingTier,
        sponsors: [{ name: 'Alpine Ski Brand Pool', annualEur: Math.round(rng.range(25000, 175000)) }],
      },
      skiTechTier,
    };
  }

  if (tier === 'ec') {
    const fundingTier = natLevel === 'big' ? 'national_b_team' : natLevel === 'mid' ? 'national_c_team' : 'regional_squad';
    const balanceEur = Math.round(
      natLevel === 'big' ? rng.range(22000, 68000) : natLevel === 'mid' ? rng.range(12000, 38000) : rng.range(6000, 22000)
    );
    const skiTechTier = natLevel === 'big' ? 'national_pool_tech' : 'club_tech';
    return {
      finances: {
        balanceEur,
        monthlyExpenseEur: 5800,
        fundingTier,
        sponsors: [{ name: 'Regional Equipment Bonus', annualEur: Math.round(rng.range(3500, 14000)) }],
      },
      skiTechTier,
    };
  }

  if (tier === 'fis') {
    const fundingTier = natLevel === 'big' ? 'regional_squad' : 'club_support';
    return {
      finances: {
        balanceEur: Math.round(rng.range(6000, 24000)),
        monthlyExpenseEur: 3000,
        fundingTier,
        sponsors: [],
      },
      skiTechTier: 'club_tech',
    };
  }

  return {
    finances: {
      balanceEur: Math.round(rng.range(2200, 11000)),
      monthlyExpenseEur: 1700,
      fundingTier: 'self_funded',
      sponsors: [],
    },
    skiTechTier: 'self_tuned',
  };
}

/**
 * Compiles one clean CSV row into a fully validated Athlete v2.0 object.
 * Deterministically seeded strictly from `fisCode`.
 */
function compileSkier(row, tier, wikiBio, override, wcslEntry = null, hasRealWcsl = false) {
  const rng = makeRng(`fis2026:${row.fisCode}`);
  const g = row.gender;
  const age = row.age;
  const { bias, archetype } = inferDisciplineBias(row.pts);
  const isSpeed = bias === 'dh' || bias === 'sg' || bias === 'speed';
  const isTech = bias === 'sl' || bias === 'gs' || bias === 'tech';
  const isSmallNation = !BIG_NATIONS.has(row.nation) && !MID_NATIONS.has(row.nation);

  // Real 2025-26 WCSL points (or fallback formula if wcsl-2026.json absent)
  const wcsl = hasRealWcsl
    ? {
        DH: wcslEntry?.points?.DH ?? 0,
        SG: wcslEntry?.points?.SG ?? 0,
        GS: wcslEntry?.points?.GS ?? 0,
        SL: wcslEntry?.points?.SL ?? 0,
      }
    : {
        DH: deriveStartingWcsl(row.pts.DH, row.pos.DH),
        SG: deriveStartingWcsl(row.pts.SG, row.pos.SG),
        GS: deriveStartingWcsl(row.pts.GS, row.pos.GS),
        SL: deriveStartingWcsl(row.pts.SL, row.pos.SL),
      };
  const bestWcsl = Math.max(wcsl.DH, wcsl.SG, wcsl.GS, wcsl.SL);
  const noiseScale = bestWcsl >= 350 ? 0.35 : bestWcsl >= 120 ? 0.62 : 1.0;

  // Target paces per raced discipline
  const paceDH = fisPointsToTargetPace(row.pts.DH, wcsl.DH, hasRealWcsl);
  const paceSG = fisPointsToTargetPace(row.pts.SG, wcsl.SG, hasRealWcsl);
  const paceGS = fisPointsToTargetPace(row.pts.GS, wcsl.GS, hasRealWcsl);
  const paceSL = fisPointsToTargetPace(row.pts.SL, wcsl.SL, hasRealWcsl);
  const racedPaces = [paceDH, paceSG, paceGS, paceSL].filter((x) => x != null);
  const bestPace = Math.max(...racedPaces);
  const racedCount = racedPaces.length;

  // Age-adjusted current vs ceiling split:
  // Young racers with strong FIS points have higher trainability & genetic ceiling headroom
  const youthPotentialLift = clamp((23 - age) * 1.15, -4, 9.5);
  const vetCraftShift = clamp((age - 24) * 0.65, -4.5, 5.5);

  // 1. Body & Frame (Wikidata / Override -> Discipline-Constrained Roll)
  // Non-WC guardrails strictly gated behind isNonWc so curated WC groups (01-08) stay bit-for-bit frozen
  const isNonWc = tier !== 'wc';
  const baseH = g === 'W' ? 1.69 : 1.81;
  const hShift = bias === 'dh' ? +0.036 : bias === 'speed' || bias === 'sg' ? +0.022 : bias === 'sl' ? -0.020 : 0;
  const hSd = isNonWc ? 0.036 : 0.048;
  const hMin = isNonWc ? (g === 'W' ? 1.58 : 1.70) : (g === 'W' ? 1.54 : 1.66);
  const hMax = isNonWc ? (g === 'W' ? 1.80 : 1.93) : (g === 'W' ? 1.86 : 1.98);
  let adultHeightM = roundTo(
    clamp(rng.gaussian(baseH + hShift, hSd), hMin, hMax),
    3
  );
  if (wikiBio?.heightM) adultHeightM = wikiBio.heightM;
  const ovHeight = override?.heightM ?? override?.adultHeightM;
  if (ovHeight != null) adultHeightM = ovHeight;
  const currentHeightM = computeCurrentHeight(adultHeightM, age, g);

  let safeWikiMassKg = wikiBio?.massKg ?? null;
  if (isNonWc && safeWikiMassKg && currentHeightM) {
    const wBmi = safeWikiMassKg / (currentHeightM * currentHeightM);
    const okWikiBmi = g === 'W' ? (wBmi >= 19.8 && wBmi <= 24.4) : (wBmi >= 21.8 && wBmi <= 27.4);
    if (!okWikiBmi) safeWikiMassKg = null;
  }

  let skeletalFrame = null;
  if (!skeletalFrame) {
    if (safeWikiMassKg && currentHeightM) {
      const bmi = safeWikiMassKg / (currentHeightM * currentHeightM);
      skeletalFrame =
        g === 'W'
          ? bmi < 21.8 ? 'compact' : bmi > 24.4 ? 'heavy' : 'medium'
          : bmi < 24.0 ? 'compact' : bmi > 26.8 ? 'heavy' : 'medium';
    } else if (isNonWc) {
      const fRaw = rng.next();
      if (isTech) {
        const compactCut = bias === 'sl' ? 0.48 : 0.34;
        const heavyCut = g === 'W' ? 1.01 : 0.98;
        skeletalFrame = fRaw < compactCut ? 'compact' : fRaw >= heavyCut ? 'heavy' : 'medium';
      } else if (isSpeed) {
        const compactCut = g === 'W' ? 0.16 : 0.10;
        const heavyCut = g === 'W' ? 0.88 : 0.72;
        skeletalFrame = fRaw < compactCut ? 'compact' : fRaw >= heavyCut ? 'heavy' : 'medium';
      } else {
        const heavyCut = g === 'W' ? 0.94 : 0.85;
        skeletalFrame = fRaw < 0.28 ? 'compact' : fRaw >= heavyCut ? 'heavy' : 'medium';
      }
    } else {
      const fRoll = rng.next() + (isSpeed ? 0.18 : isTech ? -0.14 : 0);
      skeletalFrame = fRoll < 0.28 ? 'compact' : fRoll > 0.72 ? 'heavy' : 'medium';
    }
  }
  const ovFrame = override?.frame ?? override?.skeletalFrame ?? null;
  if (ovFrame != null) skeletalFrame = ovFrame;

  const massBounds = getHealthyMassBounds(currentHeightM, skeletalFrame, g);
  const massBias = isNonWc
    ? (bias === 'dh' ? 0.66 : bias === 'speed' || bias === 'sg' ? 0.58 : bias === 'sl' ? 0.42 : bias === 'tech' ? 0.46 : 0.50)
    : (bias === 'dh' ? 0.78 : bias === 'speed' || bias === 'sg' ? 0.66 : bias === 'sl' ? 0.26 : bias === 'tech' ? 0.38 : 0.50);
  const massFactor = isNonWc
    ? clamp(massBias + rng.gaussian(0, 0.10), 0.24, skeletalFrame === 'heavy' ? (g === 'W' ? 0.42 : 0.54) : 0.78)
    : clamp(massBias + rng.gaussian(0, 0.12), 0.08, 0.92);
  let massKg = roundTo(
    clamp(
      massBounds.minKg + (massBounds.maxKg - massBounds.minKg) * massFactor,
      massBounds.minKg,
      massBounds.maxKg
    ),
    1
  );
  if (safeWikiMassKg) massKg = roundTo(clamp(safeWikiMassKg, massBounds.minKg - 3, massBounds.maxKg + 3), 1);
  if (override?.massKg != null) massKg = override.massKg;

  // 2. Alpine Nature + Tier & Aging Curve
  const defaultNature = rng.next() < 0.14 ? 'composed' : rng.pick(ALPINE_NATURES);
  const nature = override?.nature || defaultNature;
  const tierRoll = rng.next();
  const t3Cut = tier === 'ec' ? 0.97 : tier === 'fis' ? 0.985 : 0.99;
  const natureTier =
    override?.natureTier ??
    (nature === 'composed'
      ? 1
      : isNonWc
        ? (tierRoll < 0.62 ? 1 : tierRoll < t3Cut ? 2 : 3)
        : (tierRoll < 0.50 ? 1 : tierRoll < 0.85 ? 2 : 3));
  const nMods = getNatureModifiers(nature, natureTier);

  const curveRoll = rng.next();
  const defaultAgingCurve = isNonWc
    ? (age >= 27
        ? (curveRoll < 0.70 ? 'normal' : 'late_bloomer')
        : age <= 20
          ? (tier === 'ec'
              ? (curveRoll < 0.28 ? 'early_bloomer' : curveRoll < 0.95 ? 'normal' : 'late_bloomer')
              : (curveRoll < 0.18 ? 'early_bloomer' : curveRoll < 0.90 ? 'normal' : 'late_bloomer'))
          : (curveRoll < 0.20 ? 'early_bloomer' : curveRoll > 0.80 ? 'late_bloomer' : 'normal'))
    : (curveRoll < 0.22 ? 'early_bloomer' : curveRoll > 0.78 ? 'late_bloomer' : 'normal');
  const agingCurve = override?.agingCurve || defaultAgingCurve;

  // 3. Intrinsic Genetics anchored ABOVE bestPace so ceilings never crush real FIS rankings
  // Zero double-penalty for small nations: small-fed racers with strong FIS pts get a slight resilience/grit lift
  const smallNatGrit = isSmallNation && row.bestPts <= 45 ? +3.5 : 0;
  const geneticBase = clamp(bestPace + 6.5 + Math.max(0, youthPotentialLift * 0.65) + smallNatGrit * 0.4, 38, 99);

  const bestDisc = [
    ['SL', paceSL ?? -1],
    ['GS', paceGS ?? -1],
    ['SG', paceSG ?? -1],
    ['DH', paceDH ?? -1],
  ].sort((a, b) => b[1] - a[1])[0][0];

  const fiberCenter = isNonWc
    ? (bestDisc === 'SL' ? 74 : bestDisc === 'GS' ? 62 : bestDisc === 'SG' ? 54 : bestDisc === 'DH' ? 48 : 58)
    : (bestDisc === 'SL' ? 78 : bestDisc === 'GS' ? 63 : bestDisc === 'SG' ? 54 : bestDisc === 'DH' ? 50 : 58);
  const ageFiberShift = bestWcsl >= 150 ? 0 : (age <= 21 ? +3 : age >= 30 ? -3 : 0);
  const ovI = override?.intrinsic || {};
  const fiberBiasRaw = isNonWc
    ? clampPct(clamp(rng.gaussian(fiberCenter + ageFiberShift, 7.5), 32, 90))
    : clampPct(rng.gaussian(fiberCenter + ageFiberShift, 11 * Math.max(0.35, noiseScale)));
  const fiberBias = ovI.fiberBias != null ? clampPct(ovI.fiberBias) : fiberBiasRaw;

  const isTopSpeed = bestDisc === 'DH' || bestDisc === 'SG';
  const isTopTech = bestDisc === 'SL' || bestDisc === 'GS';
  const speedBonus = isSpeed || isTopSpeed ? +6 : isTech ? -4 : 0;
  const techBonus = isTech || isTopTech ? +6 : isSpeed ? -3 : 0;
  const multiDiscBonus = racedCount >= 3 ? +3.5 : 0;
  const trYouth = bestWcsl >= 100 ? Math.max(0, youthPotentialLift) : youthPotentialLift;

  const dnaCap = tier === 'ec' ? 94 : tier === 'fis' ? 92 : 90;
  const dnaFloor = tier === 'ec' ? 56 : tier === 'fis' ? 52 : 50;
  const persBase = geneticBase * 0.45 + 70 * 0.55;

  const rawAerobic = clampRating(geneticBase + (isSpeed || bias === 'all_round' ? +3 : 0) + nMods.deltas.drive * 28 + rng.gaussian(0, 4.5 * Math.max(0.45, noiseScale)));
  const rawReflex = clampRating(geneticBase + techBonus * 0.7 + multiDiscBonus * 0.5 + rng.gaussian(0, 4.0 * Math.max(0.35, noiseScale)));
  const rawStruct = isNonWc
    ? clampRating(clamp(68 + (bestPace - 50) * 0.25 + (isSpeed || isTopSpeed ? +3 : 0) + smallNatGrit * 0.6 + rng.gaussian(0, 6.5), 54, dnaCap))
    : clampRating(64 + (bestPace - 45) * 0.56 + (isSpeed || isTopSpeed ? +3 : 0) + smallNatGrit + rng.gaussian(0, 10 * Math.max(0.35, noiseScale)));
  const rawNerve = clampRating(geneticBase + speedBonus + nMods.deltas.nerve * 45 + rng.gaussian(0, 5.5 * Math.max(0.45, noiseScale)));
  const rawRisk = isNonWc
    ? clampRating(clamp((tier === 'entry' ? 58 : 60) + (isSpeed ? +5 : 0) + nMods.deltas.attack * 55 - nMods.deltas.composure * 15 + rng.gaussian(0, 7.5), tier === 'entry' ? 44 : 46, 88))
    : clampRating(54 + (isSpeed ? +6 : 0) + nMods.deltas.attack * 75 - nMods.deltas.composure * 35 + rng.gaussian(0, 12));
  const rawTrain = clampRating(geneticBase + trYouth * 0.8 + multiDiscBonus + nMods.deltas.drive * 20 + rng.gaussian(0, 5.0 * Math.max(0.4, noiseScale)));
  const rawWorkEthic = isNonWc
    ? clamp(persBase + smallNatGrit * 0.8 + nMods.deltas.drive * 42 + rng.gaussian(0, 6.0), dnaFloor, dnaCap)
    : geneticBase - 4 + smallNatGrit + nMods.deltas.drive * 65 + rng.gaussian(0, 9);
  const rawBigStage = isNonWc
    ? clamp(persBase - 2 + (nMods.deltas.nerve + nMods.deltas.composure) * 28 + rng.gaussian(0, 6.5), dnaFloor, dnaCap)
    : geneticBase - 5 + (nMods.deltas.nerve + nMods.deltas.composure) * 40 + rng.gaussian(0, 10);
  const rawMentalRes = isNonWc
    ? clamp(persBase + smallNatGrit * 0.8 + nMods.deltas.composure * 34 + rng.gaussian(0, 6.0), dnaFloor, dnaCap)
    : geneticBase - 4 + smallNatGrit + nMods.deltas.composure * 50 + rng.gaussian(0, 9);
  const rawAmbition = isNonWc
    ? clamp(persBase + 1 + (age <= 22 ? +4 : 0) + rng.gaussian(0, 6.5), dnaFloor, dnaCap)
    : geneticBase - 2 + (age <= 22 ? +5 : 0) + rng.gaussian(0, 10);
  const ovDna = override?.careerDna || ovI.careerDna || {};

  const intrinsic = {
    adultHeightM,
    currentHeightM,
    skeletalFrame,
    fiberBias,
    aerobicCeiling: ovI.aerobicCeiling != null ? clampRating(ovI.aerobicCeiling) : rawAerobic,
    reflexProprioception: ovI.reflexProprioception != null ? clampRating(ovI.reflexProprioception) : rawReflex,
    structuralResilience: ovI.structuralResilience != null ? clampRating(ovI.structuralResilience) : rawStruct,
    speedNerve: ovI.speedNerve != null ? clampRating(ovI.speedNerve) : rawNerve,
    riskAppetite: ovI.riskAppetite != null ? clampRating(ovI.riskAppetite) : rawRisk,
    trainability: ovI.trainability != null ? clampRating(ovI.trainability) : rawTrain,
    nature,
    natureTier,
    careerDna: {
      workEthic: clampRating(ovDna.workEthic ?? rawWorkEthic),
      bigStageNerve: clampRating(ovDna.bigStageNerve ?? rawBigStage),
      mentalResilience: clampRating(ovDna.mentalResilience ?? rawMentalRes),
      ambition: clampRating(ovDna.ambition ?? rawAmbition),
    },
    agingCurve,
  };

  // 4. Constrained Inverse Solve + Zero-Sum Seeded Flavor
  const ceilings = computeExtrinsicCeilings(intrinsic, g);
  const clock = getAgingCurvePhase(age, agingCurve);

  // Zero-sum paired trade-offs (±4..6 pts) so equal-point skiers feel distinct on snow
  const zIceVsSlush = clamp(rng.gaussian(0, 5.5 * Math.max(0.6, noiseScale)), -9, 9);
  const zCarveVsGlide = clamp(rng.gaussian(0, 4.0 * noiseScale), -7, 7);
  const zIqVsQuick = clamp(rng.gaussian(0, 3.8 * noiseScale), -7, 7);
  const zRutFlavor = clamp(rng.gaussian(0, 4.5 * Math.max(0.6, noiseScale)), -8, 8);

  // Floor off-discipline paces so a 500-pt hobby start never crushes core athleticism
  const slPace = Math.max(paceSL ?? 0, bestPace - 15, 24);
  const gsPace = Math.max(paceGS ?? 0, bestPace - 12, 24);
  const sgPace = Math.max(paceSG ?? 0, bestPace - 14, 24);
  const dhPace = Math.max(paceDH ?? 0, bestPace - 16, 24);
  const techPace = Math.max(paceSL ?? 0, paceGS ?? 0, bestPace - 14, 24);
  const speedPace = Math.max(paceDH ?? 0, paceSG ?? 0, bestPace - 16, 24);

  // Active WC stars' Oct-1 WCSL points already reflect their current age speed; aging hits in future seasons
  const effQuickShift = bestWcsl >= 120 ? Math.max(0, (clock.quickness - 0.92) * 10) : (clock.quickness - 0.92) * 14;
  const effStrShift = bestWcsl >= 120 ? Math.max(0, (clock.strength - 0.92) * 10) : (clock.strength - 0.92) * 14;
  const extNoise = Math.max(0.4, noiseScale);

  const ovE = override?.extrinsic || {};
  const ovCraft = override?.disciplineCraft || ovE.disciplineCraft || {};
  const bounded = (key, rawVal) => {
    const val = ovE[key] != null ? ovE[key] : rawVal;
    const out = clampRating(Math.min(ceilings[key], Math.max(14, val)));
    if (ovE[key] != null && out < clampRating(ovE[key])) {
      _overrideClipWarnings.push(`${row.displayName}.extrinsic.${key}: req ${ovE[key]} -> ceil ${out}`);
    }
    return out;
  };
  const boundedCraft = (discKey, rawVal) => {
    const val = ovCraft[discKey] != null ? ovCraft[discKey] : rawVal;
    const out = clampCraft(Math.min(ceilings.disciplineCraft[discKey], val));
    if (ovCraft[discKey] != null && out < clampCraft(ovCraft[discKey])) {
      _overrideClipWarnings.push(`${row.displayName}.craft.${discKey}: req ${ovCraft[discKey]} -> ceil ${out}`);
    }
    return out;
  };

  const extrinsic = {
    massKg,
    // Physical
    legStrength: bounded('legStrength', bestPace * 0.99 + (isSpeed || isTopSpeed || bestDisc === 'GS' ? +2.5 : 0) + effStrShift + rng.gaussian(0, 2.4 * extNoise)),
    coreStability: bounded('coreStability', bestPace * 0.98 + multiDiscBonus * 0.7 + rng.gaussian(0, 2.4 * extNoise)),
    stamina: bounded('stamina', bestPace * 0.96 + (100 - fiberBias) * 0.06 + rng.gaussian(0, 2.8 * extNoise)),

    // Technical
    carvingEdgeFeel: bounded('carvingEdgeFeel', (techPace * 0.65 + bestPace * 0.35) + zCarveVsGlide * 0.6 + rng.gaussian(0, 2.0 * extNoise)),
    glidingAero: bounded('glidingAero', (speedPace * 0.72 + bestPace * 0.28) - zCarveVsGlide * 0.6 + (isSpeed || isTopSpeed ? +2.5 : -3.0) + rng.gaussian(0, 2.2 * extNoise)),
    quickFeetRhythm: bounded('quickFeetRhythm', (slPace * 0.72 + bestPace * 0.28) - zIqVsQuick * 0.6 + effQuickShift + rng.gaussian(0, 2.0 * extNoise)),
    jumpTerrainTech: bounded('jumpTerrainTech', (speedPace * 0.72 + bestPace * 0.28) + (isSpeed || isTopSpeed ? +2.5 : -3.5) + rng.gaussian(0, 2.4 * extNoise)),
    recoverySave: bounded('recoverySave', bestPace * 0.98 + (bestDisc === 'SL' || bias === 'tech' ? +2.0 : 0) + rng.gaussian(0, 2.6 * extNoise)),

    // Snow Mastery (Surface Retention Multipliers — zero-sum ice vs slush diversity)
    iceGrip: bounded('iceGrip', bestPace * 0.98 + vetCraftShift * 0.45 + zIceVsSlush + rng.gaussian(0, 2.4 * extNoise)),
    softSlushFeel: bounded('softSlushFeel', bestPace * 0.98 + vetCraftShift * 0.30 - zIceVsSlush + rng.gaussian(0, 2.4 * extNoise)),
    rutRoughHandling: bounded('rutRoughHandling', bestPace * 0.97 + (bestDisc === 'SL' || bias === 'tech' ? +2.0 : 0) + zRutFlavor + rng.gaussian(0, 2.4 * extNoise)),

    // Racecraft (vets tilt sharper here; young phenoms start rawer)
    courseLineIQ: bounded('courseLineIQ', bestPace * 0.97 + vetCraftShift * 0.8 + zIqVsQuick * 0.6 + multiDiscBonus * 0.4 + rng.gaussian(0, 2.2 * extNoise)),
    raceComposure: bounded('raceComposure', bestPace * 0.96 + vetCraftShift * 0.75 + nMods.deltas.composure * 28 + rng.gaussian(0, 2.6 * extNoise)),
    consistency: bounded('consistency', bestPace * 0.96 + vetCraftShift * 0.65 + nMods.deltas.composure * 20 - nMods.deltas.attack * 12 + rng.gaussian(0, 2.8 * extNoise)),

    // Discipline Craft: raced disciplines track exact FIS pace; unraced get 18–25 floor
    disciplineCraft: {
      sl: boundedCraft('sl', paceSL != null ? paceSL * 0.99 + rng.gaussian(0, 1.4 * noiseScale) : rng.range(18, 25)),
      gs: boundedCraft('gs', paceGS != null ? paceGS * 0.99 + rng.gaussian(0, 1.4 * noiseScale) : rng.range(18, 25)),
      sg: boundedCraft('sg', paceSG != null ? paceSG * 0.99 + rng.gaussian(0, 1.4 * noiseScale) : rng.range(18, 25)),
      dh: boundedCraft('dh', paceDH != null ? paceDH * 0.99 + rng.gaussian(0, 1.4 * noiseScale) : rng.range(18, 25)),
    },
  };

  // 5. Oct 1 Health & Age/Discipline Starting Wear Baseline (injury.active === null!)
  const yrs = Math.max(0, age - 16);
  const spdMult = isSpeed ? 1.18 : 0.96;
  const resProtect = 1.12 - (intrinsic.structuralResilience / 100) * 0.52;
  const calcWear = (rate, floor) =>
    clampPct(clamp(100 - yrs * rate * spdMult * resProtect - rng.range(0, 3.5), floor, 100));

  const { finances, skiTechTier } = buildFinancesAndTech(tier, row.nation, rng);

  // Starting scouting confidence: established WC vets higher than young ENL rookies
  const scoutIntel = createInitialScoutingIntel({ isPlayer: false, tier });
  const ageBoost = clamp((age - 18) * 0.015, 0, 0.18);
  for (const k of Object.keys(scoutIntel.traits)) {
    scoutIntel.traits[k] = roundTo(clamp(scoutIntel.traits[k] + ageBoost, 0.05, 0.92), 2);
  }
  if (tier === 'wc' && age >= 23) {
    scoutIntel.natureKnown = true;
    scoutIntel.temperamentKnown = true;
    scoutIntel.natureTierKnown = age >= 26;
  }

  const athlete = {
    schemaVersion: ATHLETE_SCHEMA_VERSION,
    id: `fis_${row.fisCode}`,
    name: isNonWc ? row.displayName.replace(/\b([A-Z]{2,})\b/g, (w) => (/^(II|III|IV|VI|VII|VIII)$/.test(w) ? w : w[0] + w.slice(1).toLowerCase())) : row.displayName,
    gender: g,
    nationality: row.nation,
    club: row.club || null,
    birthDate: row.birthDate,
    age,
    isPlayer: false,
    tier,
    disciplineBias: override?.disciplineBias || bias,
    archetype: override?.archetype || archetype,
    bioSource: (override?.heightM != null || override?.adultHeightM != null || override?.massKg != null || override?.frame || override?.skeletalFrame) ? 'override' : wikiBio ? 'wikidata' : 'inferred',
    intrinsic,
    extrinsic,
    condition: {
      acuteFatigue: roundTo(rng.range(4, 12), 1),
      chronicLoad: roundTo(rng.range(16, 36), 1),
      sharpness: roundTo(rng.range(54, 74), 1),
      form: roundTo(rng.range(46, 58), 1),
      morale: roundTo(rng.range(54, 72), 1),
      crashYips: 0,
    },
    health: {
      wear: (() => {
        const ovW = override?.wear || override?.health?.wear || {};
        const dKnees = calcWear(1.05, 72);
        const dBack = calcWear(0.80, 76);
        const dUpper = calcWear(0.55, 82);
        const dHead = calcWear(0.32, 88);
        return {
          knees: ovW.knees != null ? clampPct(ovW.knees) : dKnees,
          back: ovW.back != null ? clampPct(ovW.back) : dBack,
          upperBody: ovW.upperBody != null ? clampPct(ovW.upperBody) : dUpper,
          head: ovW.head != null ? clampPct(ovW.head) : dHead,
        };
      })(),
      injury: {
        active: null,
        bodyPart: null,
        severity: null,
        recoveryDays: 0,
        history: [],
      },
      retired: false,
      retirementReason: null,
    },
    finances,
    fis: {
      fisCode: row.fisCode,
      listId: 466,
      anchorDate: ANCHOR_DATE,
      points: {
        DH: row.pts.DH ?? 990.0,
        SG: row.pts.SG ?? 990.0,
        GS: row.pts.GS ?? 990.0,
        SL: row.pts.SL ?? 990.0,
      },
      ranks: {
        DH: row.pos.DH,
        SG: row.pos.SG,
        GS: row.pos.GS,
        SL: row.pos.SL,
      },
      wcslPoints: wcsl,
      // Pre-Sölden Fresh Slate: 0 current-season points
      wcPoints: { DH: 0, SG: 0, GS: 0, SL: 0, overall: 0 },
      cocPoints: { DH: 0, SG: 0, GS: 0, SL: 0, overall: 0 },
      careerStarts: tier === 'wc' ? Math.round(rng.range(45, 220)) : tier === 'ec' ? Math.round(rng.range(25, 110)) : tier === 'fis' ? Math.round(rng.range(10, 65)) : Math.round(rng.range(2, 24)),
      careerWins: tier === 'wc' && row.bestPts <= 3.0 ? Math.round(rng.range(1, 18)) : 0,
      careerPodiums: tier === 'wc' && row.bestPts <= 6.0 ? Math.round(rng.range(1, 35)) : 0,
      careerDnfs: Math.round(rng.range(2, 28)),
    },
    equipmentSlots: {
      quiverIds: [],
      activeByDiscipline: { DH: null, SG: null, GS: null, SL: null },
      skiTechTier,
    },
    scoutingIntel: scoutIntel,
  };

  return athlete;
}

/**
 * Selects exactly TARGET_PER_SEX (2,500) active skiers for one gender:
 *  - Ranks all clean skiers by best FIS points, gently prioritizing active
 *    development cohorts (born >= 1986) over 45+ masters racers for ENL slots.
 *  - Assigns tiers strictly according to TIER_QUOTAS (180 WC / 500 EC / 900 FIS / 920 ENL).
 */
function selectAndCompileSex(candidates, wikiBios, wcslByFisCode = null) {
  const hasRealWcsl = Boolean(wcslByFisCode && Object.keys(wcslByFisCode).length > 0);
  // Sort by selection score: active WCSL scorers first, then real best FIS points; gentle age>40 penalty in deep ENL slots
  const ranked = [...candidates].sort((a, b) => {
    if (hasRealWcsl) {
      const wa = wcslByFisCode[a.fisCode]?.points?.ALL ?? 0;
      const wb = wcslByFisCode[b.fisCode]?.points?.ALL ?? 0;
      if ((wa > 0) !== (wb > 0)) return wb > 0 ? 1 : -1;
      if (wa > 0 && wb > 0 && wa !== wb) return wb - wa;
    }
    const scoreA = a.bestPts + (a.age > 40 ? (a.age - 40) * 35 : 0);
    const scoreB = b.bestPts + (b.age > 40 ? (b.age - 40) * 35 : 0);
    if (scoreA !== scoreB) return scoreA - scoreB;
    return a.fisCode.localeCompare(b.fisCode);
  });

  const selected = ranked.slice(0, TARGET_PER_SEX);
  const compiled = [];

  for (let i = 0; i < selected.length; i += 1) {
    const row = selected[i];
    const tier =
      i < TIER_QUOTAS.wc
        ? 'wc'
        : i < TIER_QUOTAS.wc + TIER_QUOTAS.ec
          ? 'ec'
          : i < TIER_QUOTAS.wc + TIER_QUOTAS.ec + TIER_QUOTAS.fis
            ? 'fis'
            : 'entry';

    const wikiBio = wikiBios[row.fisCode] || null;
    const override = ALL_OVERRIDES[row.normName] || null;
    if (override) _matchedOverrideKeys.add(row.normName);
    const wcslEntry = hasRealWcsl ? (wcslByFisCode[row.fisCode] || null) : null;
    const athlete = compileSkier(row, tier, wikiBio, override, wcslEntry, hasRealWcsl);

    const check = validateAthlete(athlete);
    if (!check.valid) {
      throw new Error(`Compiled skier ${athlete.id} (${athlete.name}) failed validation: ${check.errors.join('; ')}`);
    }
    compiled.push(athlete);
  }

  return compiled;
}

function buildCompactIndexRow(a) {
  const ovr = computeDisciplineRatings(a);
  return {
    id: a.id,
    fisCode: a.fis.fisCode,
    name: a.name,
    g: a.gender,
    nat: a.nationality,
    age: a.age,
    tier: a.tier,
    bias: a.disciplineBias,
    natr: a.intrinsic.nature,
    nTier: a.intrinsic.natureTier,
    pts: a.fis.points,
    wcsl: a.fis.wcslPoints,
    ovr,
  };
}

function main() {
  const t0 = Date.now();
  if (!fs.existsSync(CSV_PATH)) {
    throw new Error(`Missing raw FIS CSV: ${CSV_PATH}`);
  }

  let wikiBios = {};
  if (fs.existsSync(WIKI_BIOS_PATH)) {
    const parsed = JSON.parse(fs.readFileSync(WIKI_BIOS_PATH, 'utf8'));
    wikiBios = parsed.bios || {};
    console.log(`Loaded ${Object.keys(wikiBios).length} verified Wikidata bios.`);
  } else {
    console.log('No wikidata-bios.json found yet — using marquee overrides + discipline-constrained body inference.');
  }

  let wcslByFisCode = null;
  if (fs.existsSync(WCSL_PATH)) {
    const parsedWcsl = JSON.parse(fs.readFileSync(WCSL_PATH, 'utf8'));
    wcslByFisCode = parsedWcsl.byFisCode || {};
    console.log(`Loaded ${Object.keys(wcslByFisCode).length} official 2025-26 WCSL entries from wcsl-2026.json.`);
  } else {
    console.log('No wcsl-2026.json found — falling back to FIS-point WCSL estimation.');
  }

  const rawCsv = fs.readFileSync(CSV_PATH, 'utf8');
  const lines = rawCsv.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const headers = parseCsvLine(lines[0]);
  const idx = Object.fromEntries(headers.map((h, i) => [h.trim(), i]));

  const pool = { M: [], W: [] };
  let excludedRetired = 0;

  for (let i = 1; i < lines.length; i += 1) {
    const cols = parseCsvLine(lines[i]);
    if (cols[idx.Sectorcode] !== 'AL') continue;
    if (cols[idx.Status] !== 'O') continue;
    if (cols[idx.Published] !== '1') continue;

    const gender = cols[idx.Gender];
    if (gender !== 'M' && gender !== 'W') continue;

    const pts = {
      DH: parseFisPts(cols[idx.DHpoints]),
      SG: parseFisPts(cols[idx.SGpoints]),
      GS: parseFisPts(cols[idx.GSpoints]),
      SL: parseFisPts(cols[idx.SLpoints]),
    };
    const validPts = Object.values(pts).filter((v) => v != null);
    if (!validPts.length) continue;

    const lastname = cols[idx.Lastname] || '';
    const firstname = cols[idx.Firstname] || '';
    const compName = cols[idx.Competitorname] || `${lastname} ${firstname}`;
    const normName = normalizeSkierName(compName);

    if (RETIRED_OR_EXCLUDED_NAMES.has(normName)) {
      excludedRetired += 1;
      continue;
    }

    const fisCode = String(cols[idx.Fiscode] || '').trim();
    if (!fisCode) continue;

    const birthDate = String(cols[idx.Birthdate] || '').trim();
    pool[gender].push({
      fisCode,
      displayName: formatDisplayName(lastname, firstname),
      normName,
      nation: String(cols[idx.Nationcode] || 'FIS').trim(),
      gender,
      birthDate,
      age: computeAgeOnAnchor(birthDate),
      club: String(cols[idx.Skiclub] || '').trim() || null,
      pts,
      pos: {
        DH: parsePos(cols[idx.DHpos]),
        SG: parsePos(cols[idx.SGpos]),
        GS: parsePos(cols[idx.GSpos]),
        SL: parsePos(cols[idx.SLpos]),
      },
      bestPts: Math.min(...validPts),
    });
  }

  console.log(`Clean active pool: ${pool.M.length} Men, ${pool.W.length} Women (excluded ${excludedRetired} pre-Oct retirees).`);

  const men = selectAndCompileSex(pool.M, wikiBios, wcslByFisCode);
  const women = selectAndCompileSex(pool.W, wikiBios, wcslByFisCode);

  fs.mkdirSync(OUT_DIR, { recursive: true });

  const indexRows = [...men.map(buildCompactIndexRow), ...women.map(buildCompactIndexRow)];
  const nations = new Set([...men, ...women].map((a) => a.nationality));

  const countBy = (arr, fn) => {
    const map = {};
    for (const x of arr) {
      const k = fn(x);
      map[k] = (map[k] || 0) + 1;
    }
    return map;
  };

  const manifest = {
    schemaVersion: ATHLETE_SCHEMA_VERSION,
    rosterVersion: '2026-10-01-fis-list-466',
    anchorDate: ANCHOR_DATE,
    sourceCsv: 'FIS-points-list-AL-2027-466.csv',
    totalAthletes: men.length + women.length,
    counts: { M: men.length, W: women.length },
    tiersBySex: {
      M: countBy(men, (a) => a.tier),
      W: countBy(women, (a) => a.tier),
    },
    bioSources: countBy([...men, ...women], (a) => a.bioSource),
    uniqueNations: nations.size,
    excludedRetirees: excludedRetired,
    builtAt: new Date().toISOString(),
  };

  fs.writeFileSync(path.join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2));
  fs.writeFileSync(path.join(OUT_DIR, 'index.json'), JSON.stringify(indexRows));
  fs.writeFileSync(path.join(OUT_DIR, 'men.json'), JSON.stringify(men));
  fs.writeFileSync(path.join(OUT_DIR, 'women.json'), JSON.stringify(women));

  const sizeMb = (file) => (fs.statSync(path.join(OUT_DIR, file)).size / (1024 * 1024)).toFixed(2);
  console.log(`\nBuilt 5,000-skier Oct 1, 2026 roster in ${Date.now() - t0} ms:`);
  console.log(`  manifest.json : ${sizeMb('manifest.json')} MB`);
  console.log(`  index.json    : ${sizeMb('index.json')} MB (${indexRows.length} entries)`);
  console.log(`  men.json      : ${sizeMb('men.json')} MB (${men.length} skiers)`);
  console.log(`  women.json    : ${sizeMb('women.json')} MB (${women.length} skiers)`);
  console.log(`  Nations       : ${nations.size} | Bio sources: ${JSON.stringify(manifest.bioSources)}`);
  const unmatched = Object.keys(ALL_OVERRIDES).filter((k) => !_matchedOverrideKeys.has(k));
  if (unmatched.length) console.warn(`  [WARN] Unmatched override keys (${unmatched.length}): ${unmatched.join(", ")}`);
  if (_overrideClipWarnings.length) console.warn(`  [WARN] Ceiling-clipped overrides (${_overrideClipWarnings.length}):\n    - ${_overrideClipWarnings.join("\n    - ")}`);
  console.log(`  Top 5 Men     : ${men.slice(0, 5).map((a) => `${a.name} (${a.nationality})`).join(', ')}`);
  console.log(`  Top 5 Women   : ${women.slice(0, 5).map((a) => `${a.name} (${a.nationality})`).join(', ')}`);
}

main();
