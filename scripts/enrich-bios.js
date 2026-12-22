/**
 * alpine-sim — Step 4B.3: Optional Wikidata Bio Enricher (P2772 -> Height / Weight)
 *
 * Queries Wikidata SPARQL in polite batches for top active FIS codes from
 * scripts/data/raw/fis-2026-10-01.csv and saves verified heightM / massKg to
 * scripts/data/roster/wikidata-bios.json.
 *
 * Pure Node.js ES Module (native fetch, zero npm dependencies).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CSV_PATH = path.join(__dirname, 'data', 'raw', 'fis-2026-10-01.csv');
const OUT_PATH = path.join(__dirname, 'data', 'roster', 'wikidata-bios.json');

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

function parsePts(v) {
  if (v === '' || v == null) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n >= 999.9) return null;
  return n;
}

function loadTopFisCodes(maxPerSex = 600) {
  const raw = fs.readFileSync(CSV_PATH, 'utf8');
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const headers = parseCsvLine(lines[0]);
  const idx = Object.fromEntries(headers.map((h, i) => [h.trim(), i]));

  const bySex = { M: [], W: [] };
  for (let i = 1; i < lines.length; i += 1) {
    const cols = parseCsvLine(lines[i]);
    if (cols[idx.Sectorcode] !== 'AL' || cols[idx.Status] !== 'O' || cols[idx.Published] !== '1') {
      continue;
    }
    const g = cols[idx.Gender];
    if (g !== 'M' && g !== 'W') continue;
    const pts = [
      parsePts(cols[idx.DHpoints]),
      parsePts(cols[idx.SGpoints]),
      parsePts(cols[idx.GSpoints]),
      parsePts(cols[idx.SLpoints]),
    ].filter((x) => x != null);
    if (!pts.length) continue;
    const bestPts = Math.min(...pts);
    const fisCode=String(cols[idx.Fiscode]||"").trim(),compId=String(cols[idx.Competitorid]||"").trim();
    if(fisCode&&compId)bySex[g].push({fisCode,compId,bestPts});
  }

  bySex.M.sort((a, b) => a.bestPts - b.bestPts);
  bySex.W.sort((a, b) => a.bestPts - b.bestPts);

  return [
    ...bySex.M.slice(0, maxPerSex),
    ...bySex.W.slice(0, maxPerSex),
  ];
}

async function queryWikidataBatch(fisCodes) {
  const values = fisCodes.map((c) => `"${c}"`).join(' ');
  const sparql = `
SELECT ?fis ?heightVal ?heightUnit ?massVal ?massUnit WHERE {
  VALUES ?fis { ${values} }
  ?item wdt:P2772 ?fis .
  OPTIONAL {
    ?item p:P2048/psn:P2048 [ wikibase:quantityAmount ?heightVal ; wikibase:quantityUnit ?heightUnit ] .
  }
  OPTIONAL {
    ?item p:P2067/psn:P2067 [ wikibase:quantityAmount ?massVal ; wikibase:quantityUnit ?massUnit ] .
  }
}`;

  const url = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`;
  const res = await fetch(url, {
    headers: {
      Accept: 'application/sparql-results+json',
      'User-Agent': 'alpine-sim-roster-builder/1.0 (https://github.com/local/alpine-sim)',
    },
  });
  if (!res.ok) {
    throw new Error(`Wikidata HTTP ${res.status}`);
  }
  const json = await res.json();
  return json?.results?.bindings || [];
}

async function main() {
  if (!fs.existsSync(CSV_PATH)) {
    throw new Error(`Missing FIS CSV at ${CSV_PATH}`);
  }
  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });

  const codes = loadTopFisCodes(600);
  console.log(`Querying Wikidata P2772 for top ${codes.length} active FIS skiers...`);

  const bios = {};
  const batchSize = 150;
  for (let i = 0; i < codes.length; i += batchSize) {
    const batchObjs=codes.slice(i,i+batchSize),compToFis=Object.fromEntries(batchObjs.map(x=>[x.compId,x.fisCode])),batch=batchObjs.map(x=>x.compId);
    try {
      const rows = await queryWikidataBatch(batch);
      for (const r of rows) {
        const fis = compToFis[r.fis?.value];
        if (!fis) continue;
        const entry = bios[fis] || {};
        if (r.heightVal?.value) {
          let hm = Number(r.heightVal.value);
          if (hm > 3) hm = hm / 100; // cm -> m safety
          if (hm >= 1.48 && hm <= 2.08) entry.heightM = Math.round(hm * 1000) / 1000;
        }
        if (r.massVal?.value) {
          const kg = Number(r.massVal.value);
          if (kg >= 45 && kg <= 120) entry.massKg = Math.round(kg * 10) / 10;
        }
        if (entry.heightM || entry.massKg) {
          bios[fis] = entry;
        }
      }
      process.stdout.write(`  Batch ${Math.floor(i / batchSize) + 1}/${Math.ceil(codes.length / batchSize)}: matched ${Object.keys(bios).length} bios so far\n`);
      await new Promise((r) => setTimeout(r, 650));
    } catch (err) {
      console.warn(`  Batch ${Math.floor(i / batchSize) + 1} skipped (${err.message})`);
    }
  }

  const out = {
    source: 'Wikidata SPARQL P2772',
    fetchedAt: new Date().toISOString(),
    matchedCount: Object.keys(bios).length,
    bios,
  };
  fs.writeFileSync(OUT_PATH, JSON.stringify(out, null, 2));
  console.log(`Saved ${out.matchedCount} verified Wikidata bios -> ${OUT_PATH}`);
}

main().catch((err) => {
  console.error('enrich-bios failed:', err.message);
  process.exit(1);
});
