/**
 * alpine-sim — Stride 3A (Part 2): Fast Season-Standings Globe & COC Enricher
 * Pulls official FIS season standings (WC, EC, NAC, FEC, SAC, ANC) <= 2025/26,
 * matches Rank #1 winners to our 361 active WC + Hirscher targets, merges with
 * scripts/.cache/palmares.jsonl, and writes www/data/career/historicalPalmares.js.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CACHE_DIR = path.join(ROOT, 'scripts', '.cache');
const PALMARES_JSONL = path.join(CACHE_DIR, 'palmares.jsonl');
const STANDINGS_JSONL = path.join(CACHE_DIR, 'standings.jsonl');
const OUT_PATH = path.join(ROOT, 'www', 'data', 'career', 'historicalPalmares.js');

const CUTOFF_ISO = '2026-10-01';
const BASE_GAP_MS = 1400;
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml',
  'Accept-Language': 'en-US,en;q=0.9',
};

// Season spans (FIS seasoncode = ending year, e.g. 2026 = 2025/26)
const TOUR_WINDOWS = [
  { cup: 'WC', start: 2009, end: 2026 },
  { cup: 'EC', start: 2008, end: 2026 },
  { cup: 'NAC', start: 2010, end: 2026 },
  { cup: 'FEC', start: 2012, end: 2026 },
  { cup: 'SAC', start: 2012, end: 2026 },
  { cup: 'ANC', start: 2012, end: 2026 },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let gapMs = BASE_GAP_MS;
let lastReqAt = 0;
let totalReqs = 0;

async function fetchHtml(url, attempt = 1) {
  const wait = Math.max(0, lastReqAt + gapMs - Date.now());
  if (wait > 0) await sleep(wait);
  lastReqAt = Date.now();
  totalReqs++;

  try {
    const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(20000) });
    if (res.status === 429) {
      gapMs = Math.min(2400, gapMs + 200);
      const backoff = [15000, 30000, 60000, 90000][Math.min(attempt - 1, 3)];
      process.stdout.write(`\n⏳ 429 — cooling down ${backoff / 1000}s (gap:${gapMs}ms)...\n`);
      if (attempt < 6) {
        await sleep(backoff);
        return fetchHtml(url, attempt + 1);
      }
      throw new Error('HTTP 429 (exhausted retries)');
    }
    if (!res.ok) {
      if (res.status >= 500 && attempt < 4) {
        await sleep(2000 * attempt);
        return fetchHtml(url, attempt + 1);
      }
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.text();
  } catch (err) {
    if (attempt < 5 && !/exhausted retries/.test(err.message)) {
      await sleep(2500 * attempt);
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

function normTokens(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss').replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/å/g, 'a')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function canonicalKey(name) {
  return normTokens(name).sort().join(' ');
}

function compactKey(name) {
  return normTokens(name).sort().join('');
}

function parseStandingsWinners(html) {
  const parts = html.split(/(?=<(?:a|div)[^>]+class="[^"]*\btable-row\b[^"]*")/i);
  const winners = [];
  const patterns = [
    ['overall', /\bOverall\s+(?:ALL\s+)?=?(\d+)\s+([\d']+)/i],
    ['DH', /\bDownhill\s+(?:DH\s+)?=?(\d+)\s+([\d']+)/i],
    ['SG', /\bSuper[\s-]*G\s+(?:SG\s+)?=?(\d+)\s+([\d']+)/i],
    ['GS', /\bGiant\s+Slalom\s+(?:GS\s+)?=?(\d+)\s+([\d']+)/i],
    ['SL', /(?<!Giant\s)\bSlalom\s+(?:SL\s+)?=?(\d+)\s+([\d']+)/i],
  ];

  for (let i = 1; i < parts.length; i++) {
    let chunk = parts[i];
    const stopIdx = chunk.search(/<(?:footer|\/section)\b/i);
    if (stopIdx > 0) chunk = chunk.slice(0, stopIdx);
    const txt = cleanText(chunk);
    if (!txt || /no data (?:found|available)/i.test(txt)) continue;

    const headMatch = txt.match(/^(.*?)\s+([A-Z]{3})\s+Overall\b/i);
    if (!headMatch) continue;
    const rawName = headMatch[1].trim();
    const nat = headMatch[2].toUpperCase();
    const compId = (chunk.match(/competitorid=(\d+)/i) || [])[1] || null;

    for (const [disc, rx] of patterns) {
      const m = txt.match(rx);
      if (!m) continue;
      const rank = Number(m[1]);
      const pts = Number(m[2].replace(/'/g, ''));
      if (rank === 1 && Number.isFinite(pts) && pts > 0) {
        winners.push({ rawName, nat, compId, discipline: disc, points: pts });
      }
    }
  }
  return winners;
}

// ── Load roster targets & build fuzzy-safe name matcher ──
const men = JSON.parse(fs.readFileSync(path.join(ROOT, 'www/data/roster/men.json'), 'utf8'));
const women = JSON.parse(fs.readFileSync(path.join(ROOT, 'www/data/roster/women.json'), 'utf8'));
const targets = [
  ...men.filter((a) => a.tier === 'wc' || a.id === 'fis_53831'),
  ...women.filter((a) => a.tier === 'wc'),
];

const byExact = new Map();
const byCompact = new Map();
const byGenderList = { M: [], W: [] };

for (const a of targets) {
  const g = a.gender === 'W' ? 'W' : 'M';
  const tk = normTokens(a.name);
  byExact.set(`${g}|${canonicalKey(a.name)}`, a);
  byCompact.set(`${g}|${compactKey(a.name)}`, a);
  byGenderList[g].push({ a, tkSet: new Set(tk), tk });
}

const subsetMatchesLogged = new Set();
function matchTarget(rawName, gender) {
  const g = gender === 'W' ? 'W' : 'M';
  const exact = byExact.get(`${g}|${canonicalKey(rawName)}`);
  if (exact) return exact;
  const comp = byCompact.get(`${g}|${compactKey(rawName)}`);
  if (comp) return comp;

  // Subset fallback for historical marriage/double-surname changes (e.g. BRAATHEN Lucas -> Lucas Pinheiro Braathen)
  const qTokens = normTokens(rawName);
  if (qTokens.length >= 2) {
    const hits = byGenderList[g].filter(({ tkSet }) => qTokens.every((t) => tkSet.has(t)));
    if (hits.length === 1) {
      const tag = `${rawName} -> ${hits[0].a.name}`;
      if (!subsetMatchesLogged.has(tag)) {
        subsetMatchesLogged.add(tag);
        console.log(`  ↪ matched historical name: ${tag}`);
      }
      return hits[0].a;
    }
  }
  return null;
}

// ── Load already-cached palmares.jsonl ──
if (!fs.existsSync(PALMARES_JSONL)) {
  console.error('❌ Missing scripts/.cache/palmares.jsonl — run scripts/build-palmares.js first.');
  process.exit(1);
}
const palmares = {};
for (const line of fs.readFileSync(PALMARES_JSONL, 'utf8').split('\n')) {
  if (!line.trim()) continue;
  try {
    const obj = JSON.parse(line);
    if (obj?.id && obj?.data) palmares[obj.id] = obj.data;
  } catch { /* ignore truncated tail */ }
}
console.log(`Loaded ${Object.keys(palmares).length} athletes from scripts/.cache/palmares.jsonl`);

// ── Load crash-proof standings cache ──
const standingsCache = {};
if (fs.existsSync(STANDINGS_JSONL)) {
  for (const line of fs.readFileSync(STANDINGS_JSONL, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const obj = JSON.parse(line);
      if (obj?.key && Array.isArray(obj?.winners)) standingsCache[obj.key] = obj.winners;
    } catch { /* ignore truncated tail */ }
  }
}

// ── 2-second self-test on 2026 M WC & 2019 M WC ──
async function getPageWinners(cup, seasonCode, gender) {
  const key = `${cup}|${seasonCode}|${gender}`;
  if (standingsCache[key]) return standingsCache[key];
  const url = `https://www.fis-ski.com/DB/alpine-skiing/cup-standings.html?sectorcode=AL&seasoncode=${seasonCode}&cupcode=${cup}&disciplinecode=ALL&gendercode=${gender}`;
  const html = await fetchHtml(url);
  const winners = parseStandingsWinners(html);
  standingsCache[key] = winners;
  fs.appendFileSync(STANDINGS_JSONL, JSON.stringify({ key, winners }) + '\n');
  return winners;
}

const st2026 = await getPageWinners('WC', 2026, 'M');
const st2019 = await getPageWinners('WC', 2019, 'M');
const oder26 = st2026.filter((w) => matchTarget(w.rawName, 'M')?.id === 'fis_512269').map((w) => w.discipline);
const hirsch19 = st2019.filter((w) => matchTarget(w.rawName, 'M')?.id === 'fis_53831').map((w) => w.discipline);
if (oder26.length < 3 || hirsch19.length < 3) {
  console.error('❌ Self-test failed!', { oder26, hirsch19, sample2026: st2026, sample2019: st2019 });
  process.exit(1);
}
console.log(`✅ Self-test passed! Odermatt 2026 WC globes: [${oder26.join(', ')}] | Hirscher 2019 WC globes: [${hirsch19.join(', ')}]`);

// ── Build full standings job list ──
const jobs = [];
for (const { cup, start, end } of TOUR_WINDOWS) {
  for (let sc = start; sc <= end; sc++) {
    for (const gender of ['M', 'W']) {
      jobs.push({ cup, seasonCode: sc, gender, key: `${cup}|${sc}|${gender}` });
    }
  }
}

const pending = jobs.filter((j) => !standingsCache[j.key]);
console.log(`Standings pages: ${jobs.length} | cached: ${jobs.length - pending.length} | fetching: ${pending.length}`);

const startedAt = Date.now();
let done = 0;
for (const job of pending) {
  await getPageWinners(job.cup, job.seasonCode, job.gender);
  done++;
  const elapsed = (Date.now() - startedAt) / 1000;
  const etaMin = ((pending.length - done) * (elapsed / done)) / 60;
  process.stdout.write(
    `\r[${String(jobs.length - pending.length + done).padStart(3)}/${jobs.length}] ${job.cup.padEnd(3)} ${job.seasonCode} ${job.gender} | reqs:${totalReqs} | gap:${gapMs}ms | ETA:${etaMin.toFixed(1)}m   `
  );
}
if (pending.length > 0) console.log('');

// ── Reset & populate globesWon / cocTitles from verified standings ──
const globesByAth = new Map();
const cocByAth = new Map();

for (const job of jobs) {
  const winners = standingsCache[job.key] || [];
  const seasonYear = job.seasonCode - 1; // engine convention: 2025 = 2025/26
  for (const w of winners) {
    const ath = matchTarget(w.rawName, job.gender);
    if (!ath) continue;
    if (job.cup === 'WC') {
      if (!globesByAth.has(ath.id)) globesByAth.set(ath.id, []);
      const arr = globesByAth.get(ath.id);
      if (!arr.some((x) => x.seasonYear === seasonYear && x.discipline === w.discipline)) {
        arr.push({ seasonYear, discipline: w.discipline, points: w.points });
      }
    } else {
      if (!cocByAth.has(ath.id)) cocByAth.set(ath.id, []);
      const arr = cocByAth.get(ath.id);
      if (!arr.some((x) => x.seasonYear === seasonYear && x.tour === job.cup && x.discipline === w.discipline)) {
        arr.push({ seasonYear, tour: job.cup, discipline: w.discipline, points: w.points });
      }
    }
  }
}

// ── Emit final www/data/career/historicalPalmares.js ──
const outputMap = {};
const stats = {
  seeded: 0,
  withWcWins: 0,
  withGlobes: 0,
  totalGlobes: 0,
  withOwg: 0,
  withWsc: 0,
  withJwsc: 0,
  withCoc: 0,
  totalCoc: 0,
};

for (const a of targets.slice().sort((x, y) => x.id.localeCompare(y.id))) {
  const rec = palmares[a.id] || { wcStarts: 0, wcWins: 0, wcPodiums: 0, medals: [] };
  const globesWon = (globesByAth.get(a.id) || []).sort(
    (x, y) => x.seasonYear - y.seasonYear || (x.discipline === 'overall' ? -1 : y.discipline === 'overall' ? 1 : x.discipline.localeCompare(y.discipline))
  );
  const cocTitles = (cocByAth.get(a.id) || []).sort(
    (x, y) => x.seasonYear - y.seasonYear || x.tour.localeCompare(y.tour) || (x.discipline === 'overall' ? -1 : y.discipline === 'overall' ? 1 : x.discipline.localeCompare(y.discipline))
  );
  const medals = Array.isArray(rec.medals) ? rec.medals : [];

  const hasAny =
    rec.wcStarts > 0 ||
    rec.wcWins > 0 ||
    rec.wcPodiums > 0 ||
    globesWon.length > 0 ||
    medals.length > 0 ||
    cocTitles.length > 0;
  if (!hasAny) continue;

  const compact = {
    wcStarts: rec.wcStarts || 0,
    wcWins: rec.wcWins || 0,
    wcPodiums: rec.wcPodiums || 0,
  };
  if (globesWon.length) compact.globesWon = globesWon;
  if (medals.length) compact.medals = medals;
  if (cocTitles.length) compact.cocTitles = cocTitles;
  outputMap[a.id] = compact;

  stats.seeded++;
  if (compact.wcWins > 0) stats.withWcWins++;
  if (globesWon.length) { stats.withGlobes++; stats.totalGlobes += globesWon.length; }
  if (medals.some((m) => m.category === 'OWG')) stats.withOwg++;
  if (medals.some((m) => m.category === 'WSC')) stats.withWsc++;
  if (medals.some((m) => m.category === 'JWSC')) stats.withJwsc++;
  if (cocTitles.length) { stats.withCoc++; stats.totalCoc += cocTitles.length; }
}

const fileContent = `/**
 * Verified FIS Historical Career Palmarès (Cutoff: ${CUTOFF_ISO} — strictly pre-2026/27).
 * Generated from official fis-ski.com biographies & season standings for active WC roster + Marcel Hirscher.
 * Individual events only (excludes Team / Team Combined / Mixed Team).
 * Auto-generated by scripts/build-palmares.js + scripts/enrich-cups.js — do not hand-edit.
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
  'fis_507168', 'fis_6535455', 'fis_516280', 'fis_385116', 'fis_512588',
];
console.log('\n=== MARQUEE SPOT-CHECK (STRICT <= 2026-10-01) ===');
for (const id of SPOT) {
  const a = targets.find((t) => t.id === id);
  const r = outputMap[id];
  if (!a || !r) continue;
  const gList = r.globesWon || [];
  const mList = r.medals || [];
  const cList = r.cocTitles || [];
  const owg = mList.filter((m) => m.category === 'OWG').length;
  const wsc = mList.filter((m) => m.category === 'WSC').length;
  const jwsc = mList.filter((m) => m.category === 'JWSC').length;
  const cocStr = cList.map((c) => `${c.tour}:${c.discipline}(${c.seasonYear + 1})`).join(',');
  console.log(
    `${a.name.padEnd(25)} | WC:${String(r.wcStarts).padStart(3)}st ${String(r.wcWins).padStart(3)}W ${String(r.wcPodiums).padStart(3)}P | Globes:${String(gList.length).padStart(2)} | OWG:${owg} WSC:${wsc} JWSC:${jwsc}${cocStr ? ' | COC:' + cocStr : ''}`
  );
}
