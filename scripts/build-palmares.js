/**
 * alpine-sim — Stride 3A: Fast, Crash-Proof Official FIS Palmarès Compiler
 * - Append-only .jsonl cache (immune to mid-write truncation / Termux kills)
 * - type=podiums gate skips empty OWG/WSC/WJC/COC fetches (~60% fewer requests)
 * - Strict <= 2026-10-01 cutoff, individual events only, WC roster + Hirscher
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CACHE_DIR = path.join(ROOT, 'scripts', '.cache');
const JSONL_PATH = path.join(CACHE_DIR, 'palmares.jsonl');
const LEGACY_JSON_PATH = path.join(CACHE_DIR, 'palmares-cache.json');
const OUT_PATH = path.join(ROOT, 'www', 'data', 'career', 'historicalPalmares.js');

const CUTOFF_ISO = '2026-10-01';
const CUTOFF_FIS_SEASON = 2026;
const CONCURRENCY = 2;
const MIN_GAP_MS = 300;
const MAX_GAP_MS = 1200;

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml',
  'Accept-Language': 'en-US,en;q=0.9',
};

const COC_SPECS = [
  { code: 'EC', heading: /European Cup Standings/i },
  { code: 'NAC', heading: /Nor-Am Cup Standings/i },
  { code: 'FEC', heading: /Far East Cup Standings/i },
  { code: 'SAC', heading: /South American Cup Standings/i },
  { code: 'ANC', heading: /Australia New Zealand Cup Standings/i },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── Shared serialized pacer + shared 429 cooldown + automatic speed recovery ──
let currentGapMs = MIN_GAP_MS;
let lastReqAt = 0;
let cooldownUntil = 0;
let cleanStreak = 0;
let totalReqs = 0;
let hit429Count = 0;
let rateChain = Promise.resolve();

function acquireSlot() {
  const p = rateChain.then(async () => {
    const target = Math.max(lastReqAt + currentGapMs, cooldownUntil);
    const wait = Math.max(0, target - Date.now());
    if (wait > 0) await sleep(wait);
    lastReqAt = Date.now();
  });
  rateChain = p.catch(() => {});
  return p;
}

async function fetchHtml(url, attempt = 1) {
  await acquireSlot();
  totalReqs++;

  try {
    const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(20000) });
    if (res.status === 429) {
      hit429Count++;
      cleanStreak = 0;
      currentGapMs = Math.min(MAX_GAP_MS, currentGapMs + 150);
      const retryHdr = Number(res.headers.get('retry-after'));
      const backoffMs = Number.isFinite(retryHdr) && retryHdr > 0
        ? Math.min(90000, retryHdr * 1000 + 1000)
        : [12000, 25000, 45000, 75000][Math.min(attempt - 1, 3)];
      cooldownUntil = Math.max(cooldownUntil, Date.now() + backoffMs);
      process.stdout.write(`\n⏳ 429 (#${hit429Count}) — pausing ${(backoffMs / 1000).toFixed(0)}s (gap:${currentGapMs}ms)...\n`);
      if (attempt < 6) {
        await sleep(backoffMs);
        return fetchHtml(url, attempt + 1);
      }
      throw new Error('HTTP 429 (exhausted retries)');
    }
    if (!res.ok) {
      if (res.status >= 500 && attempt < 4) {
        await sleep(1500 * attempt);
        return fetchHtml(url, attempt + 1);
      }
      throw new Error(`HTTP ${res.status}`);
    }
    cleanStreak++;
    if (cleanStreak >= 20 && currentGapMs > MIN_GAP_MS) {
      currentGapMs = Math.max(MIN_GAP_MS, currentGapMs - 50);
      cleanStreak = 0;
    }
    return await res.text();
  } catch (err) {
    if (attempt < 5 && !/exhausted retries/.test(err.message)) {
      await sleep(2000 * attempt);
      return fetchHtml(url, attempt + 1);
    }
    throw err;
  }
}

const cleanText = (s) =>
  String(s || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();

function extractTableRows(html) {
  const parts = html.split(/(?=<(?:a|div)[^>]+class="[^"]*\btable-row\b[^"]*")/i);
  const out = [];
  for (let i = 1; i < parts.length; i++) {
    let chunk = parts[i].slice(0, 4000);
    const stopIdx = chunk.search(/<(?:footer|\/section)\b/i);
    if (stopIdx > 0) chunk = chunk.slice(0, stopIdx);
    const txt = cleanText(chunk);
    if (!txt || /no data (?:found|available)/i.test(txt)) continue;
    out.push(txt);
  }
  return out;
}

// Reads ONLY the athlete's personal podium category selector right after "Podiums Individual"
function extractPodiumCategories(podiumsHtml) {
  const idx = podiumsHtml.search(/Podiums\s+Individual/i);
  if (idx === -1) return { foundSection: false, cats: new Set(), sample: '' };
  let slice = podiumsHtml.slice(idx, idx + 14000);
  const rowIdx = slice.search(/class="[^"]*\btable-row\b/i);
  if (rowIdx > 0) slice = slice.slice(0, rowIdx);
  const txt = cleanText(slice);

  const cats = new Set();
  if (/\bWorld\s+Cup\b/i.test(txt)) cats.add('WC');
  if (/\bOlympic\s+Winter\s+Games\b/i.test(txt)) cats.add('OWG');
  if (/(?<!Junior\s)\bWorld\s+Championships\b/i.test(txt)) cats.add('WSC');
  if (/\bJunior\s+World\s+Ski\s+Championships\b/i.test(txt)) cats.add('WJC');
  if (/\bEuropean\s+Cup\b/i.test(txt)) cats.add('EC');
  if (/\bNor-Am\s+Cup\b/i.test(txt)) cats.add('NAC');
  if (/\bFar\s+East\s+Cup\b/i.test(txt)) cats.add('FEC');
  if (/\bSouth\s+American\s+Cup\b/i.test(txt)) cats.add('SAC');
  if (/\bAustralia\s+New\s+Zealand\s+Cup\b/i.test(txt)) cats.add('ANC');
  return { foundSection: true, cats, sample: txt.slice(0, 260) };
}

function parseCupTitles(html, headingRegex, tourCode) {
  if (!headingRegex.test(html)) return [];
  const rows = extractTableRows(html);
  const found = [];
  const seen = new Set();

  const patterns = [
    ['overall', /\bOverall\s+(\d+)\s+([\d']+)/i],
    ['DH', /\bDownhill\s+(\d+)\s+([\d']+)/i],
    ['SG', /\bSuper[\s-]*G\s+(\d+)\s+([\d']+)/i],
    ['GS', /\bGiant\s+Slalom\s+(\d+)\s+([\d']+)/i],
    ['SL', /(?<!Giant\s)\bSlalom\s+(\d+)\s+([\d']+)/i],
  ];

  for (const row of rows) {
    const ym = row.match(/^\s*(19\d{2}|20\d{2})\b/);
    if (!ym) continue;
    const fisSeason = Number(ym[1]);
    if (fisSeason > CUTOFF_FIS_SEASON) continue;
    const seasonYear = fisSeason - 1;

    for (const [disc, rx] of patterns) {
      const m = row.match(rx);
      if (!m) continue;
      const rank = Number(m[1]);
      const pts = Number(m[2].replace(/'/g, ''));
      if (rank === 1 && Number.isFinite(pts) && pts > 0) {
        const key = `${seasonYear}|${tourCode || 'WC'}|${disc}`;
        if (seen.has(key)) continue;
        seen.add(key);
        found.push(
          tourCode
            ? { seasonYear, tour: tourCode, discipline: disc, points: pts }
            : { seasonYear, discipline: disc, points: pts }
        );
      }
    }
  }
  return found.sort((a, b) => a.seasonYear - b.seasonYear || a.discipline.localeCompare(b.discipline));
}

function mapDiscipline(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/team|training|qualif/i.test(s)) return null;
  if (/^Downhill$/i.test(s)) return 'DH';
  if (/^Super[\s-]*G$/i.test(s)) return 'SG';
  if (/^Giant\s+Slalom$/i.test(s)) return 'GS';
  if (/^Slalom$|^K\.?O\.?\s*Slalom$/i.test(s)) return 'SL';
  if (/Combined/i.test(s)) return 'AC';
  if (/Parallel|City\s+Event/i.test(s)) return 'PR';
  return null;
}

function cleanVenue(rawBeforeNat, rawDisc) {
  let s = String(rawBeforeNat || '').trim();
  if (rawDisc) {
    const idx = s.toLowerCase().lastIndexOf(rawDisc.toLowerCase());
    if (idx > 0) s = s.slice(0, idx).trim();
  }
  const tokens = s.split(/\s+/);
  if (tokens.length >= 2 && tokens.length % 2 === 0) {
    const half = tokens.length / 2;
    const a = tokens.slice(0, half).join(' ');
    const b = tokens.slice(half).join(' ');
    if (a.toLowerCase() === b.toLowerCase()) return a;
  }
  return s;
}

function parseResultRows(html, categoryCode) {
  const labelMap = {
    WC: 'World Cup',
    OWG: 'Olympic Winter Games',
    WSC: 'World Championships',
    WJC: 'FIS Junior World Ski Championships',
  };
  const catLabel = labelMap[categoryCode];
  const rows = extractTableRows(html);
  const parsed = [];
  const seen = new Set();

  for (const row of rows) {
    const dm = row.match(/^(\d{2})-(\d{2})-(\d{4})\s+(.+)$/);
    if (!dm) continue;
    const [, dd, mm, yyyy, rest] = dm;
    const isoDate = `${yyyy}-${mm}-${dd}`;
    if (isoDate > CUTOFF_ISO) continue;

    const catIdx = rest.indexOf(catLabel);
    if (catIdx === -1) continue;
    const afterCat = rest.slice(catIdx + catLabel.length).trim();

    const rm = afterCat.match(/^([A-Za-z][A-Za-z0-9\s./-]*?)\s+(=?\d+|DNF\d*|DSQ\d*|DNQ\d*|DNS\d*|NPS)\b/i);
    if (!rm) continue;
    const rawDisc = rm[1].trim();
    const rawStatus = rm[2].replace(/^=/, '').toUpperCase();

    if (/^(DNS\d*|NPS)$/i.test(rawStatus)) continue;
    const disc = mapDiscipline(rawDisc);
    if (!disc) continue;

    const beforeNatMatch = rest.match(new RegExp(`^(.*?)\\s+[A-Z]{3}\\s+${categoryCode}\\s+${categoryCode}\\b`));
    const venue = cleanVenue(beforeNatMatch ? beforeNatMatch[1] : '', rawDisc);

    const key = `${isoDate}|${categoryCode}|${disc}|${venue}|${rawStatus}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const month = Number(mm);
    const year = Number(yyyy);
    const seasonYear = month >= 7 ? year : year - 1;
    const rankNum = /^\d+$/.test(rawStatus) ? Number(rawStatus) : null;

    parsed.push({ isoDate, seasonYear, discipline: disc, venue, rank: rankNum, status: rawStatus });
  }
  return parsed;
}

async function fetchAthletePalmares(athlete) {
  const fisCode = String(athlete.id).replace(/^fis_/, '');
  const base = `https://www.fis-ski.com/DB/general/athlete-biography.html?sectorcode=AL&fiscode=${fisCode}`;

  // Always just 2 base requests: exact pre-Oct 1 WC log + personal podiums gate
  const wcResHtml = await fetchHtml(`${base}&type=result&categorycode=WC&limit=1000`);
  const podiumsHtml = await fetchHtml(`${base}&type=podiums`);

  const wcRows = parseResultRows(wcResHtml, 'WC');
  let wcStarts = 0;
  let wcWins = 0;
  let wcPodiums = 0;
  for (const r of wcRows) {
    wcStarts++;
    if (r.rank === 1) wcWins++;
    if (r.rank != null && r.rank <= 3) wcPodiums++;
  }

  const { cats } = extractPodiumCategories(podiumsHtml);

  // Globes: only fetch if skier actually has >= 1 pre-Oct 1 WC podium
  let globesWon = [];
  if (wcPodiums > 0) {
    const wcCupsHtml = await fetchHtml(`${base}&type=cups&cupcode=WC`);
    globesWon = parseCupTitles(wcCupsHtml, /World Cup Standings/i, null);
  }

  // COC titles: only fetch tours where skier has actually podiumed
  const cocTitles = [];
  for (const spec of COC_SPECS) {
    if (!cats.has(spec.code)) continue;
    const html = await fetchHtml(`${base}&type=cups&cupcode=${spec.code}`);
    cocTitles.push(...parseCupTitles(html, spec.heading, spec.code));
  }
  cocTitles.sort((a, b) => a.seasonYear - b.seasonYear || a.tour.localeCompare(b.tour) || a.discipline.localeCompare(b.discipline));

  // OWG / WSC / JWSC medals: only fetch categories where skier has actually medaled/podiumed
  const medals = [];
  for (const [rawCat, canonicalCat] of [['OWG', 'OWG'], ['WSC', 'WSC'], ['WJC', 'JWSC']]) {
    if (!cats.has(rawCat)) continue;
    const html = await fetchHtml(`${base}&type=result&categorycode=${rawCat}&limit=120`);
    for (const r of parseResultRows(html, rawCat)) {
      if (r.rank != null && r.rank <= 3) {
        medals.push({
          seasonYear: r.seasonYear,
          category: canonicalCat,
          discipline: r.discipline,
          rank: r.rank,
          medal: r.rank === 1 ? 'GOLD' : (r.rank === 2 ? 'SILVER' : 'BRONZE'),
          venue: r.venue,
        });
      }
    }
  }
  medals.sort((a, b) => a.seasonYear - b.seasonYear || a.category.localeCompare(b.category) || a.rank - b.rank);

  return {
    name: athlete.name,
    gender: athlete.gender,
    nationality: athlete.nationality,
    wcStarts,
    wcWins,
    wcPodiums,
    globesWon,
    medals,
    cocTitles,
  };
}

// ── Crash-proof append-only cache loader (also rescues legacy JSON if intact) ──
fs.mkdirSync(CACHE_DIR, { recursive: true });
const cache = {};
let rescuedLegacy = 0;

if (fs.existsSync(JSONL_PATH)) {
  const lines = fs.readFileSync(JSONL_PATH, 'utf8').split('\n');
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      const obj = JSON.parse(line);
      if (obj?.id && obj?.data) cache[obj.id] = obj.data;
    } catch {
      // Ignore only a single truncated tail line; keep all earlier lines intact
    }
  }
}

if (fs.existsSync(LEGACY_JSON_PATH)) {
  try {
    const legacy = JSON.parse(fs.readFileSync(LEGACY_JSON_PATH, 'utf8'));
    for (const [id, data] of Object.entries(legacy || {})) {
      if (!cache[id] && data) {
        cache[id] = data;
        fs.appendFileSync(JSONL_PATH, JSON.stringify({ id, data }) + '\n');
        rescuedLegacy++;
      }
    }
  } catch {
    // Legacy file was truncated; ignore without deleting anything
  }
}

// ── 2-second self-test on Odermatt's podiums gate before looping ──
const selfTestHtml = await fetchHtml('https://www.fis-ski.com/DB/general/athlete-biography.html?sectorcode=AL&fiscode=512269&type=podiums');
const selfTest = extractPodiumCategories(selfTestHtml);
if (!selfTest.foundSection || !selfTest.cats.has('OWG') || !selfTest.cats.has('WSC') || !selfTest.cats.has('WJC')) {
  console.error('❌ Podiums gate self-test failed on Odermatt:', {
    foundSection: selfTest.foundSection,
    cats: [...selfTest.cats],
    sample: selfTest.sample,
  });
  process.exit(1);
}
console.log(`✅ Podiums gate verified (Odermatt cats: ${[...selfTest.cats].join(', ')})`);

// ── Build target list (all active WC skiers + Marcel Hirscher) ──
const men = JSON.parse(fs.readFileSync(path.join(ROOT, 'www/data/roster/men.json'), 'utf8'));
const women = JSON.parse(fs.readFileSync(path.join(ROOT, 'www/data/roster/women.json'), 'utf8'));
const targets = [
  ...men.filter((a) => a.tier === 'wc' || a.id === 'fis_53831'),
  ...women.filter((a) => a.tier === 'wc'),
];

const pending = targets.filter((a) => !cache[a.id]);
console.log(
  `Targets: ${targets.length} | cached: ${targets.length - pending.length}${rescuedLegacy ? ` (rescued ${rescuedLegacy} from legacy)` : ''} | remaining: ${pending.length}`
);

const startedAt = Date.now();
let sessionDone = 0;
let idx = 0;
const failed = [];

async function worker() {
  while (idx < pending.length) {
    const a = pending[idx++];
    try {
      const data = await fetchAthletePalmares(a);
      cache[a.id] = data;
      fs.appendFileSync(JSONL_PATH, JSON.stringify({ id: a.id, data }) + '\n');
      sessionDone++;
      const totalDone = targets.length - pending.length + sessionDone;
      const elapsedSec = (Date.now() - startedAt) / 1000;
      const etaMin = ((pending.length - sessionDone) * (elapsedSec / sessionDone)) / 60;
      process.stdout.write(
        `\r[${String(totalDone).padStart(3)}/${targets.length}] ${a.name.slice(0, 22).padEnd(22)} | reqs:${totalReqs} | gap:${currentGapMs}ms | ETA:${etaMin.toFixed(1)}m   `
      );
    } catch (err) {
      failed.push({ id: a.id, name: a.name, error: err.message });
      console.error(`\n❌ Failed ${a.id} (${a.name}): ${err.message}`);
    }
  }
}

if (pending.length > 0) {
  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  console.log('');
}

if (failed.length > 0) {
  console.error(`\n⚠️ ${failed.length} athletes failed (progress saved safely in palmares.jsonl). Re-run "node scripts/build-palmares.js" to finish just those.`);
  process.exit(1);
}

// ── Emit compact offline ES module ──
const outputMap = {};
const stats = { seeded: 0, withGlobes: 0, totalGlobes: 0, withOwg: 0, withWsc: 0, withJwsc: 0, withCoc: 0, totalCoc: 0, withWcWins: 0 };

for (const a of targets.slice().sort((x, y) => x.id.localeCompare(y.id))) {
  const rec = cache[a.id];
  if (!rec) continue;
  const hasAny =
    rec.wcStarts > 0 ||
    rec.wcWins > 0 ||
    rec.wcPodiums > 0 ||
    rec.globesWon.length > 0 ||
    rec.medals.length > 0 ||
    rec.cocTitles.length > 0;
  if (!hasAny) continue;

  const compact = {
    wcStarts: rec.wcStarts,
    wcWins: rec.wcWins,
    wcPodiums: rec.wcPodiums,
  };
  if (rec.globesWon.length) compact.globesWon = rec.globesWon;
  if (rec.medals.length) compact.medals = rec.medals;
  if (rec.cocTitles.length) compact.cocTitles = rec.cocTitles;
  outputMap[a.id] = compact;

  stats.seeded++;
  if (rec.wcWins > 0) stats.withWcWins++;
  if (rec.globesWon.length) { stats.withGlobes++; stats.totalGlobes += rec.globesWon.length; }
  if (rec.medals.some((m) => m.category === 'OWG')) stats.withOwg++;
  if (rec.medals.some((m) => m.category === 'WSC')) stats.withWsc++;
  if (rec.medals.some((m) => m.category === 'JWSC')) stats.withJwsc++;
  if (rec.cocTitles.length) { stats.withCoc++; stats.totalCoc += rec.cocTitles.length; }
}

const fileContent = `/**
 * Verified FIS Historical Career Palmarès (Cutoff: ${CUTOFF_ISO} — strictly pre-2026/27).
 * Generated from official fis-ski.com biographies for active WC roster + Marcel Hirscher.
 * Individual events only (excludes Team / Team Combined / Mixed Team).
 * Auto-generated by scripts/build-palmares.js — do not hand-edit.
 */

export const PALMARES_CUTOFF_DATE = '${CUTOFF_ISO}';

export const HISTORICAL_PALMARES = Object.freeze(${JSON.stringify(outputMap, null, 2)});
`;

fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
fs.writeFileSync(OUT_PATH, fileContent, 'utf8');

console.log(`\n✅ Wrote www/data/career/historicalPalmares.js (${(Buffer.byteLength(fileContent) / 1024).toFixed(1)} KB)`);
console.log('=== SUMMARY ===', stats);

const SPOT = [
  'fis_6535237', 'fis_512269', 'fis_53831', 'fis_422304', 'fis_422729',
  'fis_512471', 'fis_298323', 'fis_705423', 'fis_422139', 'fis_291459',
  'fis_53980', 'fis_512182', 'fis_422732', 'fis_299624', 'fis_56416',
  'fis_507168', 'fis_6535455', 'fis_516280', 'fis_385116',
];
console.log('\n=== MARQUEE SPOT-CHECK (STRICT <= 2026-10-01) ===');
for (const id of SPOT) {
  const r = cache[id];
  if (!r) continue;
  const owg = r.medals.filter((m) => m.category === 'OWG').length;
  const wsc = r.medals.filter((m) => m.category === 'WSC').length;
  const jwsc = r.medals.filter((m) => m.category === 'JWSC').length;
  const cocStr = r.cocTitles.map((c) => `${c.tour}:${c.discipline}(${c.seasonYear + 1})`).join(',');
  console.log(
    `${r.name.padEnd(25)} | WC:${String(r.wcStarts).padStart(3)}st ${String(r.wcWins).padStart(3)}W ${String(r.wcPodiums).padStart(3)}P | Globes:${String(r.globesWon.length).padStart(2)} | OWG:${owg} WSC:${wsc} JWSC:${jwsc}${cocStr ? ' | COC:' + cocStr : ''}`
  );
}
