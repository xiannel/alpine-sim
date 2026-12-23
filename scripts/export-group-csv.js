#!/usr/bin/env node
/**
 * alpine-sim — Export one of the 16 Athlete Curation Groups as a flat CSV
 * Auto-saves directly into Android/Termux Downloads folder.
 *
 * Usage:
 *   node scripts/export-group-csv.js 1
 *   node scripts/export-group-csv.js wc-m-dh
 *   node scripts/export-group-csv.js 9 --all
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { computeDisciplineRatings } from '../www/js/engine/models/athlete.js';
import {
  CURATED_NAMES,
  MARQUEE_OVERRIDES,
  normalizeSkierName,
} from './data/roster/overrides.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROSTER_DIR = path.join(__dirname, '..', 'www', 'data', 'roster');

const GROUPS = [
  { num: 1,  slug: 'wc-m-dh',  tier: 'wc', sex: 'M', disc: 'DH' },
  { num: 2,  slug: 'wc-m-sg',  tier: 'wc', sex: 'M', disc: 'SG' },
  { num: 3,  slug: 'wc-m-gs',  tier: 'wc', sex: 'M', disc: 'GS' },
  { num: 4,  slug: 'wc-m-sl',  tier: 'wc', sex: 'M', disc: 'SL' },
  { num: 5,  slug: 'wc-w-dh',  tier: 'wc', sex: 'W', disc: 'DH' },
  { num: 6,  slug: 'wc-w-sg',  tier: 'wc', sex: 'W', disc: 'SG' },
  { num: 7,  slug: 'wc-w-gs',  tier: 'wc', sex: 'W', disc: 'GS' },
  { num: 8,  slug: 'wc-w-sl',  tier: 'wc', sex: 'W', disc: 'SL' },
  { num: 9,  slug: 'coc-m-dh', tier: 'ec', sex: 'M', disc: 'DH' },
  { num: 10, slug: 'coc-m-sg', tier: 'ec', sex: 'M', disc: 'SG' },
  { num: 11, slug: 'coc-m-gs', tier: 'ec', sex: 'M', disc: 'GS' },
  { num: 12, slug: 'coc-m-sl', tier: 'ec', sex: 'M', disc: 'SL' },
  { num: 13, slug: 'coc-w-dh', tier: 'ec', sex: 'W', disc: 'DH' },
  { num: 14, slug: 'coc-w-sg', tier: 'ec', sex: 'W', disc: 'SG' },
  { num: 15, slug: 'coc-w-gs', tier: 'ec', sex: 'W', disc: 'GS' },
  { num: 16, slug: 'coc-w-sl', tier: 'ec', sex: 'W', disc: 'SL' },
];

const COLUMNS = [
  'rank', 'curated_flag', 'fisCode', 'name', 'nation', 'age', 'bioSource',
  'wcsl_disc', 'pts_disc', 'ovr_disc', 'disciplineBias',
  'heightM', 'massKg', 'frame', 'nature', 'natureTier', 'agingCurve',
  'fiberBias', 'aerobicCeiling', 'reflexProprioception', 'structuralResilience',
  'speedNerve', 'riskAppetite', 'trainability',
  'workEthic', 'bigStageNerve', 'mentalResilience', 'ambition',
  'legStrength', 'coreStability', 'stamina',
  'carvingEdgeFeel', 'glidingAero', 'quickFeetRhythm', 'jumpTerrainTech', 'recoverySave',
  'iceGrip', 'softSlushFeel', 'rutRoughHandling',
  'courseLineIQ', 'raceComposure', 'consistency',
  'craft_dh', 'craft_sg', 'craft_gs', 'craft_sl',
  'wear_knees', 'wear_back', 'wear_upper', 'wear_head',
];

function tokenKey(name) {
  return normalizeSkierName(name).split(' ').filter(Boolean).sort().join(' ');
}

function resolveDownloadsDir() {
  const home = os.homedir();
  const candidates = [
    path.join(home, 'storage', 'downloads'),
    path.join(home, 'storage', 'download'),
    '/storage/emulated/0/Download',
    path.join(home, 'Downloads'),
  ];
  for (const dir of candidates) {
    try {
      if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) return dir;
    } catch {}
  }
  return path.join(__dirname, '..');
}

function csvCell(v) {
  if (v == null) return '';
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function bestDiscipline(a) {
  const pts = a.fis?.points || {};
  const entries = ['DH', 'SG', 'GS', 'SL']
    .map((d) => [d, pts[d] ?? 990])
    .sort((x, y) => x[1] - y[1]);
  return entries[0][1] < 990 ? entries[0][0] : null;
}

function main() {
  const args = process.argv.slice(2);
  const query = args.find((a) => !a.startsWith('--'));
  const includeAll = args.includes('--all');

  if (!query) {
    console.log('Usage: node scripts/export-group-csv.js <1..16 | slug> [--all]');
    for (const g of GROUPS) {
      console.log(`  ${String(g.num).padStart(2, '0')}  ${g.slug}`);
    }
    process.exit(1);
  }

  const group = GROUPS.find(
    (g) => String(g.num) === query || g.slug === query.toLowerCase()
  );
  if (!group) {
    console.error(`Unknown group "${query}". Use 1..16 or slug (e.g. wc-m-dh).`);
    process.exit(1);
  }

  const file = group.sex === 'M' ? 'men.json' : 'women.json';
  const raw = JSON.parse(fs.readFileSync(path.join(ROSTER_DIR, file), 'utf8'));
  const athletes = Array.isArray(raw) ? raw : raw.athletes || [];

  const curatedTokens = new Set([...CURATED_NAMES].map(tokenKey));
  const marqueeTokens = new Set(Object.keys(MARQUEE_OVERRIDES).map(tokenKey));
  const ptsCutoff = group.tier === 'wc' ? 60 : 65;

  const filtered = athletes
    .filter((a) => a.tier === group.tier)
    .filter((a) => {
      const wcsl = a.fis?.wcslPoints?.[group.disc] ?? 0;
      const pts = a.fis?.points?.[group.disc] ?? 990;
      if (includeAll) return pts < 990 || wcsl > 0;
      return wcsl > 0 || pts <= ptsCutoff || bestDiscipline(a) === group.disc;
    })
    .map((a) => {
      const ratings = computeDisciplineRatings(a);
      const ovr = ratings?.[group.disc] ?? ratings?.[group.disc.toLowerCase()] ?? ratings?.byDiscipline?.[group.disc] ?? ratings?.byDiscipline?.[group.disc.toLowerCase()] ?? "";
      const wcsl = a.fis?.wcslPoints?.[group.disc] ?? 0;
      const pts = a.fis?.points?.[group.disc] ?? 990;
      const tk = tokenKey(a.name);
      const curatedFlag = curatedTokens.has(tk)
        ? 'YES'
        : marqueeTokens.has(tk)
          ? 'MARQUEE'
          : 'NO';
      return { a, ovr, wcsl, pts, curatedFlag };
    })
    .sort((x, y) => {
      if (y.wcsl !== x.wcsl) return y.wcsl - x.wcsl;
      if (x.pts !== y.pts) return x.pts - y.pts;
      if (y.ovr !== x.ovr) return y.ovr - x.ovr;
      return x.a.name.localeCompare(y.a.name);
    });

  const lines = [COLUMNS.join(',')];
  filtered.forEach(({ a, ovr, wcsl, pts, curatedFlag }, idx) => {
    const i = a.intrinsic;
    const d = i.careerDna;
    const e = a.extrinsic;
    const c = e.disciplineCraft;
    const w = a.health.wear;
    const row = [
      idx + 1, curatedFlag, a.fis.fisCode, a.name, a.nationality, a.age, a.bioSource,
      wcsl, Number(pts).toFixed(2), ovr, a.disciplineBias,
      i.adultHeightM, e.massKg, i.skeletalFrame, i.nature, i.natureTier, i.agingCurve,
      i.fiberBias, i.aerobicCeiling, i.reflexProprioception, i.structuralResilience,
      i.speedNerve, i.riskAppetite, i.trainability,
      d.workEthic, d.bigStageNerve, d.mentalResilience, d.ambition,
      e.legStrength, e.coreStability, e.stamina,
      e.carvingEdgeFeel, e.glidingAero, e.quickFeetRhythm, e.jumpTerrainTech, e.recoverySave,
      e.iceGrip, e.softSlushFeel, e.rutRoughHandling,
      e.courseLineIQ, e.raceComposure, e.consistency,
      c.dh, c.sg, c.gs, c.sl,
      w.knees, w.back, w.upperBody, w.head,
    ];
    lines.push(row.map(csvCell).join(','));
  });

  const numPad = String(group.num).padStart(2, '0');
  const filename = `curate-${numPad}-${group.slug}.csv`;
  const outDir = resolveDownloadsDir();
  const outPath = path.join(outDir, filename);
  fs.writeFileSync(outPath, lines.join('\n') + '\n', 'utf8');

  const yesCount = filtered.filter((x) => x.curatedFlag === 'YES').length;
  const mqCount = filtered.filter((x) => x.curatedFlag === 'MARQUEE').length;
  console.log(`[EXPORTED] Group ${numPad} (${group.slug.toUpperCase()}) -> ${outPath}`);
  console.log(`  Rows: ${filtered.length} | Curated(YES): ${yesCount} | Marquee stub: ${mqCount} | Uncurated(NO): ${filtered.length - yesCount - mqCount}`);
  console.log(`  Top 10 preview:`);
  for (const r of filtered.slice(0, 10)) {
    console.log(
      `    ${String(r.wcsl).padStart(4)} WCSL | ${Number(r.pts).toFixed(2).padStart(6)} pts | OVR ${r.ovr} | ${r.a.nationality} | ${r.a.name} (${r.curatedFlag})`
    );
  }
}

main();
