import { loadCourseTerrain } from '../physics/terrain.js';

const isNodeRuntime =
  typeof process !== 'undefined' && Boolean(process.versions && process.versions.node);

const state = {
  baseUrl: './data/venues',
  customLoader: null,
  indexCache: null,
  venueCache: new Map(),
};

function normalizeArrayFilter(val) {
  if (val === undefined || val === null) return null;
  const arr = Array.isArray(val) ? val : [val];
  return arr.map((v) => String(v).trim().toUpperCase()).filter(Boolean);
}

function matchesGender(courseGender, wantedSex) {
  if (!wantedSex) return true;
  const w = String(wantedSex).trim().toUpperCase();
  const g = String(courseGender || 'X').trim().toUpperCase();
  if (w === 'X' || w === 'ALL' || g === 'X') return true;
  return g === w;
}

async function defaultJsonLoader(filename) {
  if (isNodeRuntime) {
    const [{ readFile }, { fileURLToPath }] = await Promise.all([
      import('node:fs/promises'),
      import('node:url'),
    ]);
    const fileUrl = new URL(`../../../data/venues/${filename}`, import.meta.url);
    const raw = await readFile(fileURLToPath(fileUrl), 'utf8');
    return JSON.parse(raw);
  }

  const base = state.baseUrl.replace(/\/+$/, '');
  const res = await fetch(`${base}/${filename}`);
  if (!res.ok) {
    throw new Error(`Failed to fetch venue data "${filename}" (HTTP ${res.status})`);
  }
  return res.json();
}

async function readVenueJsonFile(filename) {
  const loader = state.customLoader || defaultJsonLoader;
  return loader(filename);
}

/**
 * Configures custom baseUrl (Browser/Capacitor) or custom async JSON loader.
 */
export function configureVenueRegistry({ baseUrl, loader } = {}) {
  if (typeof baseUrl === 'string' && baseUrl.length > 0) {
    state.baseUrl = baseUrl;
  }
  if (loader !== undefined) {
    state.customLoader = loader;
  }
}

/**
 * Clears cached index and lazy-loaded venue JSON objects.
 */
export function clearVenueCache() {
  state.indexCache = null;
  state.venueCache.clear();
}

/**
 * Loads (and caches) the lightweight venues-index.json manifest.
 */
export async function loadVenueIndex({ forceReload = false } = {}) {
  if (!forceReload && state.indexCache) {
    return state.indexCache;
  }
  const index = await readVenueJsonFile('venues-index.json');
  state.indexCache = index;
  return index;
}

/**
 * Returns the cached venue index synchronously (or null if not loaded yet).
 */
export function getVenueIndexSync() {
  return state.indexCache;
}

/**
 * Returns lightweight venue metadata from the index without loading the full terrain file.
 */
export async function getVenueMeta(venueId) {
  const index = await loadVenueIndex();
  return index.venues.find((v) => v.id === venueId) || null;
}

/**
 * Lazy-loads and caches a single full Tier-1 venue JSON file by venueId.
 */
export async function loadVenue(venueId, { forceReload = false } = {}) {
  if (!venueId) {
    throw new Error('loadVenue requires a venueId');
  }
  if (!forceReload && state.venueCache.has(venueId)) {
    return state.venueCache.get(venueId);
  }
  const venueJson = await readVenueJsonFile(`${venueId}.json`);
  state.venueCache.set(venueId, venueJson);
  return venueJson;
}

/**
 * Lazy-loads a venue and builds the O(1)-queryable Step 1 physics terrain for a course.
 */
export async function loadCourse(venueId, courseId, { stepM, forceReload = false } = {}) {
  const venue = await loadVenue(venueId, { forceReload });
  const course = courseId
    ? venue.courses.find((c) => c.id === courseId)
    : venue.courses[0];
  if (!course) {
    throw new Error(`Course "${courseId}" not found in venue "${venueId}"`);
  }
  const terrain = loadCourseTerrain(venue, course.id, stepM);
  return { venue, course, terrain };
}

/**
 * Filters venues from the lightweight manifest.
 * Supports: tier, circuit, region, macroRegion, country/nation, discipline, sex/gender,
 * isOlympicHost, olympicYear, isWscHost, wscYear, nightRace, search.
 */
export async function queryVenues(filters = {}) {
  const index = await loadVenueIndex();
  const tiers = normalizeArrayFilter(filters.tier);
  const circuits = normalizeArrayFilter(filters.circuit);
  const countries = normalizeArrayFilter(filters.country ?? filters.nation);
  const disciplines = normalizeArrayFilter(filters.discipline);
  const macroRegions = normalizeArrayFilter(filters.macroRegion);
  const regionQuery = filters.region ? String(filters.region).trim().toLowerCase() : null;
  const searchQuery = filters.search ? String(filters.search).trim().toLowerCase() : null;
  const wantedSex = filters.sex ?? filters.gender ?? null;

  return index.venues.filter((v) => {
    if (tiers && !tiers.includes(String(v.tier).toUpperCase())) return false;
    if (circuits && !circuits.includes(String(v.circuit).toUpperCase())) return false;
    if (countries && !countries.includes(String(v.country).toUpperCase())) return false;
    if (macroRegions && !macroRegions.includes(String(v.macroRegion).toUpperCase())) return false;
    if (regionQuery && !String(v.region || '').toLowerCase().includes(regionQuery)) return false;

    if (typeof filters.isOlympicHost === 'boolean' && Boolean(v.isOlympicHost) !== filters.isOlympicHost) {
      return false;
    }
    if (Number.isFinite(filters.olympicYear) && !(v.olympicYears || []).includes(filters.olympicYear)) {
      return false;
    }
    if (typeof filters.isWscHost === 'boolean' && Boolean(v.isWscHost) !== filters.isWscHost) {
      return false;
    }
    if (Number.isFinite(filters.wscYear) && !(v.wscYears || []).includes(filters.wscYear)) {
      return false;
    }
    if (typeof filters.nightRace === 'boolean' && Boolean(v.nightRace) !== filters.nightRace) {
      return false;
    }

    if (disciplines || wantedSex) {
      const hasMatchingCourse = (v.courses || []).some((c) => {
        const discOk = !disciplines || disciplines.includes(String(c.discipline).toUpperCase());
        const sexOk = matchesGender(c.gender, wantedSex);
        return discOk && sexOk;
      });
      if (!hasMatchingCourse) return false;
    }

    if (searchQuery) {
      const hay = [
        v.id,
        v.name,
        v.country,
        v.region,
        v.macroRegion,
        ...(v.courses || []).map((c) => `${c.id} ${c.name}`),
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(searchQuery)) return false;
    }

    return true;
  });
}

/**
 * Returns flat course entries enriched with parent venue metadata.
 * Supports all venue filters plus homologationTier, minDropM, maxDropM, courseNightRace.
 */
export async function queryCourses(filters = {}) {
  const venues = await queryVenues({
    ...filters,
    nightRace: undefined,
  });

  const disciplines = normalizeArrayFilter(filters.discipline);
  const homologationTiers = normalizeArrayFilter(filters.homologationTier);
  const wantedSex = filters.sex ?? filters.gender ?? null;
  const out = [];

  for (const v of venues) {
    for (const c of v.courses || []) {
      if (disciplines && !disciplines.includes(String(c.discipline).toUpperCase())) continue;
      if (!matchesGender(c.gender, wantedSex)) continue;
      if (
        homologationTiers &&
        !homologationTiers.includes(String(c.homologationTier).toUpperCase())
      ) {
        continue;
      }
      if (typeof filters.nightRace === 'boolean' && Boolean(c.nightRace) !== filters.nightRace) {
        continue;
      }
      if (Number.isFinite(filters.minDropM) && c.verticalDropM < filters.minDropM) continue;
      if (Number.isFinite(filters.maxDropM) && c.verticalDropM > filters.maxDropM) continue;

      out.push({
        venueId: v.id,
        venueName: v.name,
        country: v.country,
        region: v.region,
        macroRegion: v.macroRegion,
        tier: v.tier,
        circuit: v.circuit,
        isOlympicHost: v.isOlympicHost,
        olympicYears: v.olympicYears,
        isWscHost: v.isWscHost,
        wscYears: v.wscYears,
        ...c,
      });
    }
  }

  return out;
}

/**
 * Returns quick summary counts from the loaded manifest.
 */
export async function getRegistrySummary() {
  const index = await loadVenueIndex();
  const olympicHosts = index.venues.filter((v) => v.isOlympicHost).map((v) => v.id);
  const wscHosts = index.venues.filter((v) => v.isWscHost).map((v) => v.id);
  const nightVenues = index.venues.filter((v) => v.nightRace).map((v) => v.id);
  return {
    ...index.counts,
    olympicHosts,
    wscHosts,
    nightVenues,
  };
}
