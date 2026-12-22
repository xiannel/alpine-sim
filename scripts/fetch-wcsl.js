import fs from 'node:fs';
import path from 'node:path';

const SEASON = '2026';
const CSV_PATH = path.resolve('scripts/data/raw/fis-2026-10-01.csv');
const OUT_PATH = path.resolve('scripts/data/raw/wcsl-2026.json');

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function loadCsvIndex(csvPath) {
  const raw = fs.readFileSync(csvPath, 'utf8').split(/\r?\n/).filter(Boolean);
  const headers = parseCsvLine(raw[0]);
  const idx = Object.fromEntries(headers.map((h, i) => [h.trim(), i]));
  const byCompId = new Map();
  for (let i = 1; i < raw.length; i++) {
    const cols = parseCsvLine(raw[i]);
    const compId = (cols[idx.Competitorid] || '').trim();
    if (!compId) continue;
    byCompId.set(compId, {
      competitorId: compId,
      fisCode: (cols[idx.Fiscode] || '').trim(),
      name: (cols[idx.Competitorname] || '').trim(),
      nation: (cols[idx.Nationcode] || '').trim(),
      gender: (cols[idx.Gender] || '').trim(),
      status: (cols[idx.Status] || '').trim(),
      published: (cols[idx.Published] || '').trim(),
    });
  }
  return byCompId;
}

async function fetchWithRetry(url, label, retries = 3) {
  let lastErr = null;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; alpine-sim/1.0)' },
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const html = await res.text();
      if (html.length < 50000) {
        throw new Error(`Response too small (${html.length} bytes) — likely truncated`);
      }
      return html;
    } catch (err) {
      lastErr = err;
      console.warn(`[${label}] attempt ${attempt}/${retries} failed: ${err.message}`);
      await new Promise((r) => setTimeout(r, 1200 * attempt));
    }
  }
  throw new Error(`[${label}] failed after ${retries} attempts: ${lastErr?.message}`);
}

function cleanText(html) {
  return html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}

function parsePoints(str) {
  const cleaned = cleanText(str).replace(/['’,\s]/g, '');
  if (!cleaned || cleaned === '---' || cleaned === '-') return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function parseRank(str) {
  const cleaned = cleanText(str);
  if (!cleaned || !/^\d+$/.test(cleaned)) return null;
  return Number(cleaned);
}

function parseWcslHtml(html, gender) {
  const rawAnchorMatches = html.match(/<a\b[^>]*class="[^"]*table-row[^"]*"[^>]*competitorid=\d+[^>]*>/gi) || [];
  const rowRegex = /<a\b([^>]*class="[^"]*table-row[^"]*"[^>]*)>([\s\S]*?)<\/a>/gi;

  const entries = [];
  const seenIds = new Set();
  let m;

  while ((m = rowRegex.exec(html)) !== null) {
    const attrs = m[1];
    const body = m[2];
    const cidMatch = attrs.match(/competitorid=(\d+)/i);
    if (!cidMatch) continue;
    const competitorId = cidMatch[1];

    const nameMatch = body.match(/align-xs-top"[^>]*>([\s\S]*?)<\/div>/i);
    const natMatch = body.match(/country__name-short"[^>]*>([^<]+)<\/span>/i);
    const name = nameMatch ? cleanText(nameMatch[1]) : '';
    const nation = natMatch ? cleanText(natMatch[1]) : '';

    const points = { ALL: 0, DH: 0, SG: 0, GS: 0, SL: 0 };
    const ranks = { ALL: null, DH: null, SG: null, GS: null, SL: null };

    const discBlocks = body.split(/<div class="g-xs-24 g-sm-24 g-md">/i).slice(1);
    for (const block of discBlocks) {
      const codeMatch = block.match(/hidden-sm-up[^>]*>\s*(ALL|DH|SG|GS|SL|AC)\s*<\/div>/i);
      if (!codeMatch) continue;
      const disc = codeMatch[1].toUpperCase();
      if (!(disc in points)) continue;

      const rightCells = [...block.matchAll(/justify-right[^"]*"[^>]*>([\s\S]*?)<\/div>/gi)].map((x) => x[1]);
      if (rightCells.length >= 2) {
        ranks[disc] = parseRank(rightCells[0]);
        points[disc] = parsePoints(rightCells[1]);
      }
    }

    if (!name) {
      throw new Error(`[${gender}] Empty name for competitorId=${competitorId}`);
    }
    if (seenIds.has(competitorId)) {
      throw new Error(`[${gender}] Duplicate competitorId=${competitorId} (${name})`);
    }
    seenIds.add(competitorId);

    entries.push({ competitorId, name, nation, gender, points, ranks });
  }

  if (entries.length !== rawAnchorMatches.length) {
    throw new Error(
      `[${gender}] Row count mismatch! rawAnchors=${rawAnchorMatches.length} vs parsed=${entries.length}`
    );
  }
  if (entries.length < 100) {
    throw new Error(`[${gender}] Suspiciously few WCSL rows parsed: ${entries.length}`);
  }

  return entries;
}

async function main() {
  const csvIndex = loadCsvIndex(CSV_PATH);
  const genders = ['M', 'W'];
  const lists = { M: [], W: [] };
  const byCompetitorId = {};
  const byFisCode = {};

  for (const g of genders) {
    const url = `https://www.fis-ski.com/DB/alpine-skiing/cup-standings.html?sectorcode=AL&seasoncode=${SEASON}&cupcode=WCSL&disciplinecode=ALL&gendercode=${g}&nationcode=`;
    const html = await fetchWithRetry(url, `WCSL-${g}`);
    const entries = parseWcslHtml(html, g);

    let matched = 0;
    const unmatched = [];
    for (const e of entries) {
      const csvRow = csvIndex.get(e.competitorId);
      if (csvRow) {
        matched++;
        e.fisCode = csvRow.fisCode;
        byFisCode[csvRow.fisCode] = e;
      } else {
        e.fisCode = null;
        unmatched.push(`${e.name} (${e.nation}, cid=${e.competitorId}, ALL=${e.points.ALL})`);
      }
      byCompetitorId[e.competitorId] = e;
    }

    lists[g] = entries;
    console.log(`\n=== WCSL ${SEASON} (${g}) ===`);
    console.log(`Parsed: ${entries.length} rows (0 dropped) | Matched Oct-1 CSV: ${matched}/${entries.length}`);
    if (unmatched.length) {
      console.log(`Not in Oct-1 active CSV (${unmatched.length}, typically retired/inactive): ${unmatched.slice(0, 12).join('; ')}`);
    }

    for (const d of ['DH', 'SG', 'GS', 'SL']) {
      const top = entries
        .filter((e) => e.points[d] > 0)
        .sort((a, b) => b.points[d] - a.points[d]);
      const top5 = top.slice(0, 5).map((e) => `${e.name} (${e.points[d]})`).join(', ');
      console.log(`  ${d} (${top.length} pts-holders): ${top5}`);
    }
  }

  const payload = {
    meta: {
      source: 'fis-ski.com official WCSL standings',
      seasonCode: SEASON,
      fetchedAt: new Date().toISOString(),
      counts: { M: lists.M.length, W: lists.W.length },
    },
    lists,
    byCompetitorId,
    byFisCode,
  };

  fs.writeFileSync(OUT_PATH, JSON.stringify(payload, null, 2));
  console.log(`\nSaved ${OUT_PATH} (${(fs.statSync(OUT_PATH).size / 1024).toFixed(1)} KB).`);
}

main().catch((err) => {
  console.error('ERROR:', err.message);
  process.exit(1);
});
