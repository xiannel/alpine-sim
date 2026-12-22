/**
 * alpine-sim — Step 4B.3: Dual Node/Browser Runtime Roster Loader & Field Sampler
 *
 * Loads the compiled Oct 1, 2026 5,000-skier roster from www/data/roster/
 * cleanly in both Node.js (headless tests / Termux) and Browser / Capacitor WebView.
 */

const isNode = typeof process !== 'undefined' && Boolean(process.versions?.node);

const cache = {
  manifest: null,
  index: null,
  M: null,
  W: null,
  byId: new Map(),
};

async function readJsonResource(relFile, baseUrl = './data/roster') {
  if (isNode) {
    const [{ default: fs }, { default: path }, { fileURLToPath }] = await Promise.all([
      import('node:fs'),
      import('node:path'),
      import('node:url'),
    ]);
    const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../data/roster');
    const fullPath = path.join(dir, relFile);
    return JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  }

  const url = `${String(baseUrl).replace(/\/$/, '')}/${relFile}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load roster file ${url} (HTTP ${res.status})`);
  return res.json();
}

export async function loadRosterManifest(baseUrl = './data/roster') {
  if (!cache.manifest) {
    cache.manifest = await readJsonResource('manifest.json', baseUrl);
  }
  return cache.manifest;
}

export async function loadRosterIndex(baseUrl = './data/roster') {
  if (!cache.index) {
    cache.index = await readJsonResource('index.json', baseUrl);
  }
  return cache.index;
}

export async function loadRosterSex(gender = 'M', baseUrl = './data/roster') {
  const g = gender === 'W' ? 'W' : 'M';
  if (!cache[g]) {
    const list = await readJsonResource(g === 'W' ? 'women.json' : 'men.json', baseUrl);
    cache[g] = list;
    for (const a of list) {
      cache.byId.set(a.id, a);
    }
  }
  return cache[g];
}

export async function getRosterAthleteById(id, { gender = null, baseUrl = './data/roster' } = {}) {
  if (cache.byId.has(id)) return structuredClone(cache.byId.get(id));
  if (gender === 'M' || gender === 'W') {
    await loadRosterSex(gender, baseUrl);
    return cache.byId.has(id) ? structuredClone(cache.byId.get(id)) : null;
  }
  await Promise.all([loadRosterSex('M', baseUrl), loadRosterSex('W', baseUrl)]);
  return cache.byId.has(id) ? structuredClone(cache.byId.get(id)) : null;
}

/**
 * Fast mobile-friendly search over the lightweight index.json (5,000 skiers).
 */
export async function searchRoster({
  query = '',
  gender = null,
  tier = null,
  nationality = null,
  discipline = null,
  limit = 60,
  baseUrl = './data/roster',
} = {}) {
  const index = await loadRosterIndex(baseUrl);
  const q = String(query || '').trim().toLowerCase();
  const nat = nationality ? String(nationality).toUpperCase() : null;
  const disc = discipline ? String(discipline).toUpperCase() : null;

  let filtered = index.filter((row) => {
    if (gender && row.g !== gender) return false;
    if (tier && row.tier !== tier) return false;
    if (nat && row.nat !== nat) return false;
    if (q) {
      const hit =
        row.name.toLowerCase().includes(q) ||
        row.nat.toLowerCase().includes(q) ||
        String(row.fisCode).includes(q);
      if (!hit) return false;
    }
    return true;
  });

  if (disc && ['DH', 'SG', 'GS', 'SL'].includes(disc)) {
    filtered = filtered.sort((a, b) => (a.pts?.[disc] ?? 990) - (b.pts?.[disc] ?? 990));
  }

  return filtered.slice(0, limit);
}

/**
 * Samples a realistic race start field from the real Oct 1, 2026 5,000-skier roster
 * for any race tier (WC / COC / FIS / ENL), gender, and discipline.
 * Returns fresh cloned Athlete v2.0 objects so race mutations never pollute cache.
 */
export async function buildRosterRaceField({
  gender = 'M',
  discipline = 'GS',
  raceTier = 'WC',
  fieldSize = 60,
  playerAthlete = null,
  baseUrl = './data/roster',
} = {}) {
  const g = gender === 'W' ? 'W' : 'M';
  const disc = ['DH', 'SG', 'GS', 'SL'].includes(String(discipline).toUpperCase())
    ? String(discipline).toUpperCase()
    : 'GS';
  const list = await loadRosterSex(g, baseUrl);

  const allowedTiers =
    raceTier === 'WC'
      ? new Set(['wc', 'ec'])
      : raceTier === 'COC'
        ? new Set(['ec', 'fis'])
        : raceTier === 'FIS'
          ? new Set(['fis', 'entry'])
          : new Set(['entry']);

  // Filter to tier-eligible skiers with real points in this discipline (< 900)
  const raced = list
    .filter((a) => allowedTiers.has(a.tier) && (a.fis?.points?.[disc] ?? 990) < 900)
    .sort((a, b) => {
      const wa = a.fis?.wcslPoints?.[disc] ?? 0;
      const wb = b.fis?.wcslPoints?.[disc] ?? 0;
      if (raceTier === 'WC' && wa !== wb) return wb - wa;
      return (a.fis?.points?.[disc] ?? 990) - (b.fis?.points?.[disc] ?? 990);
    });

  let pool;
  if (raceTier === 'WC') {
    // Top discipline specialists (World Cup depth)
    pool = raced.slice(0, Math.max(fieldSize + 10, 75));
  } else if (raceTier === 'COC') {
    // Europa Cup / Nor-Am: top EC/FIS specialists (no WC A-team ringers)
    pool = raced.slice(0, Math.max(fieldSize + 20, 120));
  } else if (raceTier === 'FIS') {
    // FIS races: FIS/entry band
    const startIdx = Math.min(Math.floor(raced.length * 0.15), Math.max(0, raced.length - fieldSize - 10));
    pool = raced.slice(startIdx, startIdx + Math.max(fieldSize + 25, 140));
  } else {
    // ENL: strictly entry-tier development cohort (~120-250+ FIS pts)
    const startIdx = Math.min(Math.floor(raced.length * 0.60), Math.max(0, raced.length - fieldSize - 10));
    pool = raced.slice(startIdx, startIdx + Math.max(fieldSize + 25, 140));
  }

  const picked = [];
  const seen = new Set();

  if (playerAthlete) {
    picked.push(structuredClone(playerAthlete));
    seen.add(playerAthlete.id);
  }

  for (const a of pool) {
    if (picked.length >= fieldSize) break;
    if (seen.has(a.id)) continue;
    picked.push(structuredClone(a));
    seen.add(a.id);
  }

  // Fallback if discipline pool was smaller than fieldSize (e.g. deep ENL DH)
  if (picked.length < fieldSize) {
    for (const a of list) {
      if (picked.length >= fieldSize) break;
      if (seen.has(a.id)) continue;
      picked.push(structuredClone(a));
      seen.add(a.id);
    }
  }

  return picked;
}

export function clearRosterCache() {
  cache.manifest = null;
  cache.index = null;
  cache.M = null;
  cache.W = null;
  cache.byId.clear();
}
