/**
 * 250-Venue Multi-Season Calendar Generator & Two-Layer Hosting Engine.
 *
 * - 4 downward-compatible homologation tiers: WC (4) >= COC (3) >= FIS (2) >= ENL (1)
 * - Fixed core WC staples + deterministic yearly rotation across all 54 WC venues
 * - Confirmed WSC/OWG cycle: 2027 Crans-Montana WSC, 2029 Narvik WSC,
 *   2030 Courchevel/Val d'Isère OWG, 2031 Val Gardena WSC, 2034 Snowbasin OWG
 *   + deterministic future rotation
 * - Full 5-Tour COC: EC (16), NAC (10), FEC (7) in winter + SAC (6) & ANC (5) in Off-Season Phase 3
 * - Small/non-alpine nations host late-March NC on shared regional alpine hills
 *
 * Pure headless ES Module (zero DOM dependencies).
 */

import { addDaysIso, getDayOfWeekIso, parseIsoDate } from './fisRegistry.js';

export const HOMOLOGATION_RANK = Object.freeze({
  ENTRY: 1,
  ENL: 1,
  FIS: 2,
  EC: 3,
  COC: 3,
  WC: 4,
});

export const CATEGORY_REQUIRED_HOMOLOGATION = Object.freeze({
  OWG: 4,
  WSC: 4,
  WC: 4,
  WC_FINALS: 4,
  COC: 3,
  JWSC: 2,
  NC: 2,
  FIS: 2,
  NJC: 2,
  NJR: 2,
  UNI: 2,
  ENL: 1,
});

/**
 * Confirmed real-world FIS Championship & Olympic Winter Games schedule
 * keyed by championship calendar year (`seasonStartYear + 1`).
 */
export const CONFIRMED_CHAMPIONSHIPS = Object.freeze({
  2027: Object.freeze({
    type: 'WSC',
    name: '2027 FIS Alpine World Ski Championships — Crans-Montana',
    primaryVenueId: 'crans_montana',
    partnerVenueIds: Object.freeze(['adelboden', 'wengen', 'st_moritz']),
    country: 'SUI',
    macroRegion: 'ALPS',
  }),
  2029: Object.freeze({
    type: 'WSC',
    name: '2029 FIS Alpine World Ski Championships — Narvik',
    primaryVenueId: 'narvik',
    partnerVenueIds: Object.freeze(['kvitfjell', 'hafjell', 'are']),
    country: 'NOR',
    macroRegion: 'SCANDINAVIA',
  }),
  2030: Object.freeze({
    type: 'OWG',
    name: '2030 Olympic Winter Games — French Alps (Courchevel / Val d\'Isère)',
    primaryVenueId: 'courchevel',
    partnerVenueIds: Object.freeze(['val_disere', 'meribel', 'chamonix']),
    country: 'FRA',
    macroRegion: 'ALPS',
  }),
  2031: Object.freeze({
    type: 'WSC',
    name: '2031 FIS Alpine World Ski Championships — Val Gardena',
    primaryVenueId: 'val_gardena',
    partnerVenueIds: Object.freeze(['alta_badia', 'cortina_dampezzo', 'bormio']),
    country: 'ITA',
    macroRegion: 'ALPS',
  }),
  2034: Object.freeze({
    type: 'OWG',
    name: '2034 Olympic Winter Games — Salt Lake City / Snowbasin',
    primaryVenueId: 'snowbasin',
    partnerVenueIds: Object.freeze(['beaver_creek', 'sun_valley', 'copper_mountain']),
    country: 'USA',
    macroRegion: 'NORTH_AMERICA',
  }),
});

const FUTURE_WSC_ROTATION = Object.freeze([
  { primaryVenueId: 'saalbach', partnerVenueIds: ['kitzbuehel', 'schladming'], label: 'Saalbach-Hinterglemm', country: 'AUT', macroRegion: 'ALPS' },
  { primaryVenueId: 'beaver_creek', partnerVenueIds: ['copper_mountain', 'sun_valley'], label: 'Vail / Beaver Creek', country: 'USA', macroRegion: 'NORTH_AMERICA' },
  { primaryVenueId: 'st_moritz', partnerVenueIds: ['lenzerheide', 'adelboden'], label: 'St. Moritz', country: 'SUI', macroRegion: 'ALPS' },
  { primaryVenueId: 'are', partnerVenueIds: ['kvitfjell', 'levi'], label: 'Åre', country: 'SWE', macroRegion: 'SCANDINAVIA' },
  { primaryVenueId: 'soldeu', partnerVenueIds: ['val_disere', 'chamonix'], label: 'Grandvalira Soldeu', country: 'AND', macroRegion: 'PYRENEES' },
  { primaryVenueId: 'garmisch_partenkirchen', partnerVenueIds: ['ofterschwang', 'kitzbuehel'], label: 'Garmisch-Partenkirchen', country: 'GER', macroRegion: 'ALPS' },
]);

const FUTURE_OWG_ROTATION = Object.freeze([
  { primaryVenueId: 'st_moritz', partnerVenueIds: ['crans_montana', 'wengen', 'adelboden'], label: 'Swiss Alps', country: 'SUI', macroRegion: 'ALPS' },
  { primaryVenueId: 'whistler', partnerVenueIds: ['lake_louise', 'tremblant'], label: 'Vancouver / Whistler', country: 'CAN', macroRegion: 'NORTH_AMERICA' },
  { primaryVenueId: 'cortina_dampezzo', partnerVenueIds: ['bormio', 'val_gardena', 'alta_badia'], label: 'Dolomites / Lombardy', country: 'ITA', macroRegion: 'ALPS' },
  { primaryVenueId: 'are', partnerVenueIds: ['kvitfjell', 'narvik'], label: 'Scandinavia', country: 'SWE', macroRegion: 'SCANDINAVIA' },
]);

/** Core World Cup staples fixed on the calendar every single season. */
export const CORE_WC_STAPLES = Object.freeze([
  { venueId: 'soelden', monthDay: '10-25', disciplines: ['GS'], genders: ['W', 'M'], label: 'Sölden Glacier Opener' },
  { venueId: 'levi', monthDay: '11-15', disciplines: ['SL'], genders: ['W', 'M'], label: 'Levi Black Slalom' },
  { venueId: 'beaver_creek', monthDay: '12-05', disciplines: ['DH', 'SG', 'GS'], genders: ['M'], label: 'Birds of Prey' },
  { venueId: 'val_gardena', monthDay: '12-18', disciplines: ['SG', 'DH'], genders: ['M'], label: 'Saslong Classic' },
  { venueId: 'alta_badia', monthDay: '12-20', disciplines: ['GS', 'SL'], genders: ['M'], label: 'Gran Risa' },
  { venueId: 'adelboden', monthDay: '01-09', disciplines: ['GS', 'SL'], genders: ['M'], label: 'Chuenisbärgli' },
  { venueId: 'wengen', monthDay: '01-15', disciplines: ['SG', 'DH', 'SL'], genders: ['M'], label: 'Lauberhorn' },
  { venueId: 'cortina_dampezzo', monthDay: '01-16', disciplines: ['DH', 'SG'], genders: ['W'], label: 'Olimpia delle Tofane' },
  { venueId: 'kitzbuehel', monthDay: '01-22', disciplines: ['SG', 'DH', 'SL'], genders: ['M'], label: 'Hahnenkamm' },
  { venueId: 'schladming', monthDay: '01-26', disciplines: ['GS', 'SL'], genders: ['M'], label: 'The Nightrace' },
  { venueId: 'kvitfjell', monthDay: '03-06', disciplines: ['DH', 'SG'], genders: ['M', 'W'], label: 'Olympiabakken' },
]);

/** Non-alpine / small nations hosted on shared regional alpine hills for late-March NC. */
export const SHARED_NC_HOST_MAP = Object.freeze([
  { nation: 'GBR', preferCountry: 'FRA', fallbackMacro: 'ALPS' },
  { nation: 'NED', preferCountry: 'AUT', fallbackMacro: 'ALPS' },
  { nation: 'BEL', preferCountry: 'AUT', fallbackMacro: 'ALPS' },
  { nation: 'DEN', preferCountry: 'NOR', fallbackMacro: 'SCANDINAVIA' },
  { nation: 'IRL', preferCountry: 'ITA', fallbackMacro: 'ALPS' },
  { nation: 'BRA', preferCountry: 'ITA', fallbackMacro: 'ALPS' },
  { nation: 'MEX', preferCountry: 'USA', fallbackMacro: 'NORTH_AMERICA' },
  { nation: 'ALB', preferCountry: 'ITA', fallbackMacro: 'ALPS' },
  { nation: 'HUN', preferCountry: 'SVK', fallbackMacro: 'EASTERN_EUROPE' },
]);

// ─────────────────────────────────────────────────────────────────────────────
// Self-Contained Deterministic PRNG (FNV-1a + Mulberry32)
// ─────────────────────────────────────────────────────────────────────────────

function createDeterministicRng(seedStr) {
  let h = 2166136261 >>> 0;
  const str = String(seedStr);
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let state = h >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function deterministicShuffle(arr, rand) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// ─────────────────────────────────────────────────────────────────────────────
// Venue & Course Compatibility Helpers (Two-Layer Hosting)
// ─────────────────────────────────────────────────────────────────────────────

export function getCourseHomologationRank(course, venue) {
  const tier = String(course?.homologationTier || venue?.tier || 'ENL').toUpperCase();
  return HOMOLOGATION_RANK[tier] || 1;
}

export function canVenueHostEvent(venue, { discipline, gender = 'X', category = 'FIS' }) {
  const reqRank = CATEGORY_REQUIRED_HOMOLOGATION[String(category).toUpperCase()] || 1;
  const course = findCompatibleCourse(venue, { discipline, gender, minRank: reqRank });
  return Boolean(course);
}

export function findCompatibleCourse(venue, { discipline, gender = 'X', minRank = 1 }) {
  if (!venue || !Array.isArray(venue.courses)) return null;
  const d = String(discipline).toUpperCase();
  const g = String(gender).toUpperCase();

  // Prefer exact gender + highest compatible homologation match, then gender 'X'
  const matches = venue.courses.filter((c) => {
    const discOk = c.discipline === d || (Array.isArray(c.disciplines) && c.disciplines.includes(d));
    if (!discOk) return false;
    const rankOk = getCourseHomologationRank(c, venue) >= minRank;
    if (!rankOk) return false;
    const cg = String(c.gender || 'X').toUpperCase();
    return g === 'X' || cg === 'X' || cg === g;
  });

  if (matches.length === 0) return null;
  matches.sort((a, b) => {
    const aExact = a.gender === g ? 0 : 1;
    const bExact = b.gender === g ? 0 : 1;
    if (aExact !== bExact) return aExact - bExact;
    return getCourseHomologationRank(b, venue) - getCourseHomologationRank(a, venue);
  });
  return matches[0];
}

function seasonDate(seasonYear, monthDay) {
  const [mm, dd] = monthDay.split('-').map(Number);
  const year = mm >= 10 ? seasonYear : (seasonYear + 1);
  return `${year}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

export function getChampionshipForSeason(seasonStartYear) {
  const champYear = seasonStartYear + 1;
  if (CONFIRMED_CHAMPIONSHIPS[champYear]) {
    return {
      year: champYear,
      seasonYear: seasonStartYear,
      confirmed: true,
      ...CONFIRMED_CHAMPIONSHIPS[champYear],
    };
  }
  if (champYear >= 2038 && champYear % 4 === 2) {
    const idx = Math.floor((champYear - 2038) / 4) % FUTURE_OWG_ROTATION.length;
    const pick = FUTURE_OWG_ROTATION[idx];
    return {
      year: champYear,
      seasonYear: seasonStartYear,
      confirmed: false,
      type: 'OWG',
      name: `${champYear} Olympic Winter Games — ${pick.label}`,
      ...pick,
    };
  }
  if (champYear >= 2033 && champYear % 2 === 1) {
    const idx = Math.floor((champYear - 2033) / 2) % FUTURE_WSC_ROTATION.length;
    const pick = FUTURE_WSC_ROTATION[idx];
    return {
      year: champYear,
      seasonYear: seasonStartYear,
      confirmed: false,
      type: 'WSC',
      name: `${champYear} FIS Alpine World Ski Championships — ${pick.label}`,
      ...pick,
    };
  }
  return null;
}

/**
 * Generates every Weekly FIS Points List publication Thursday & Sunday cutoff
 * across the winter season (Oct 1 – Apr 15), plus the Off-Season Base List rollover (Apr 16)
 * and Pre-Season Southern Hemisphere list update (Sep 24).
 */
export function buildWeeklyFisListDates(seasonYear) {
  const lists = [];
  let cursor = `${seasonYear}-10-01`;
  const endIso = `${seasonYear + 1}-04-15`;
  const endMs = parseIsoDate(endIso);

  // Advance to first Thursday after Oct 28 (after Sölden opener)
  cursor = `${seasonYear}-10-29`;
  while (getDayOfWeekIso(cursor) !== 4) {
    cursor = addDaysIso(cursor, 1);
  }

  let weekIndex = 1;
  while (parseIsoDate(cursor) <= endMs) {
    lists.push({
      weekIndex: weekIndex++,
      type: 'WEEKLY_LIST',
      publishedDate: cursor, // Thursday
      cutoffDate: addDaysIso(cursor, -4), // Prior Sunday
    });
    cursor = addDaysIso(cursor, 7);
  }

  // Southern Hemisphere end-of-winter / pre-season update (Phase 3 close)
  let shDate = `${seasonYear + 1}-09-24`;
  while (getDayOfWeekIso(shDate) !== 4) shDate = addDaysIso(shDate, 1);

  return {
    inSeasonWeeklyLists: lists,
    baseListRolloverDate: `${seasonYear + 1}-04-16`,
    preSeasonListDate: shDate,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Main Multi-Season Calendar Generator
// ─────────────────────────────────────────────────────────────────────────────

export function generateSeasonCalendar(venueList = [], {
  seasonYear = 2026,
  seed = null,
} = {}) {
  const venues = Array.isArray(venueList) ? venueList : (venueList?.venues || []);
  const venueById = new Map(venues.map((v) => [v.id, v]));
  const rand = createDeterministicRng(seed || `alpine-calendar-${seasonYear}`);

  const events = [];
  let seq = 1;

  // Track occupied (venueId, date) pairs so Two-Layer Hosting never double-books the exact same hill on the same day
  const bookedVenueDates = new Set();
  const book = (venueId, date) => bookedVenueDates.add(`${venueId}:${date}`);
  const isFree = (venueId, date) => !bookedVenueDates.has(`${venueId}:${date}`);
  const findNextFreeDate = (venueId, startDate, maxShift = 8) => {
    for (let s = 0; s <= maxShift; s++) {
      const cand = addDaysIso(startDate, s);
      if (isFree(venueId, cand)) return cand;
    }
    return null;
  };

  // Weighted Tech-first discipline selector (eliminates speed-first venue.disciplines[0] bias)
  const pickWeightedDisciplines = (venue, { count = 1, weights, minRank = 1 }) => {
    const supported = ['SL', 'GS', 'SG', 'DH'].filter((d) =>
      findCompatibleCourse(venue, { discipline: d, gender: 'M', minRank }) ||
      findCompatibleCourse(venue, { discipline: d, gender: 'W', minRank })
    );
    if (supported.length === 0) return [];
    const pool = [...supported];
    const picked = [];
    const target = Math.min(count, pool.length);

    // For 2-race weekends, keep coherent Tech (GS+SL) or Speed (DH+SG) pairings when both exist
    if (target === 2) {
      const hasTechPair = pool.includes('GS') && pool.includes('SL');
      const hasSpeedPair = pool.includes('DH') && pool.includes('SG');
      if (hasTechPair && hasSpeedPair) {
        const techW = (weights.SL || 0) + (weights.GS || 0);
        const speedW = (weights.DH || 0) + (weights.SG || 0);
        return (rand() * (techW + speedW)) < techW ? ['GS', 'SL'] : ['DH', 'SG'];
      }
    }

    while (picked.length < target && pool.length > 0) {
      const totalW = pool.reduce((s, d) => s + (weights[d] ?? 1), 0);
      let r = rand() * totalW;
      let chosenIdx = pool.length - 1;
      for (let i = 0; i < pool.length; i++) {
        r -= (weights[pool[i]] ?? 1);
        if (r <= 0) {
          chosenIdx = i;
          break;
        }
      }
      picked.push(pool.splice(chosenIdx, 1)[0]);
    }
    return picked;
  };

  function pushEvent({
    date,
    category,
    tier,
    tour = null,
    discipline,
    gender,
    venue,
    course,
    name = null,
    isFinals = false,
    phase = 'IN_SEASON',
    nationalTitleCountry = null,
  }) {
    const run2Format = category === 'WSC'
      ? 'WSC_60'
      : (category === 'OWG' ? 'OWG_ALL' : 'STANDARD_30');

    const id = `evt_${seasonYear}_${String(seq++).padStart(4, '0')}_${category}_${discipline}_${gender}`;
    book(venue.id, date);

    events.push({
      id,
      seasonYear,
      date,
      phase,
      category,
      tier: tier || (category === 'WC_FINALS' ? 'WC' : (category === 'NC' || category === 'JWSC' || category === 'NJC' || category === 'NJR' || category === 'UNI' ? 'FIS' : category)),
      tour,
      discipline,
      gender,
      isFinals,
      run2Format,
      dhTrainingDays: discipline === 'DH' ? (category === 'WC' || category === 'WSC' || category === 'OWG' || category === 'WC_FINALS' ? 2 : 1) : 0,
      venueId: venue.id,
      venueName: venue.name,
      courseId: course.id,
      courseName: course.name,
      country: venue.country,
      macroRegion: venue.macroRegion,
      homologationTier: course.homologationTier || venue.tier,
      nightRace: Boolean(course.nightRace || venue.nightRace),
      nationalTitleCountry,
      name: name || `${venue.name} ${category}${tour ? ` (${tour})` : ''} ${discipline} (${gender})`,
    });
  }

  const wcVenues = venues.filter((v) => v.tier === 'WC' || v.circuit === 'WC');
  const stapleIds = new Set(CORE_WC_STAPLES.map((s) => s.venueId));
  const rotatingWcVenues = deterministicShuffle(
    wcVenues.filter((v) => !stapleIds.has(v.id)),
    rand
  );

  // ── 1. WORLD CUP CORE STAPLES (Fixed Every Season) ────────────────────────
  const wcUsedVenueIds = new Set();

  for (const staple of CORE_WC_STAPLES) {
    const venue = venueById.get(staple.venueId);
    if (!venue) continue;
    wcUsedVenueIds.add(venue.id);

    let dayOffset = 0;
    for (const gender of staple.genders) {
      for (const discipline of staple.disciplines) {
        const course = findCompatibleCourse(venue, { discipline, gender, minRank: 4 });
        if (!course) continue;
        const date = addDaysIso(seasonDate(seasonYear, staple.monthDay), dayOffset);
        dayOffset += 1;
        pushEvent({
          date,
          category: 'WC',
          tier: 'WC',
          discipline,
          gender,
          venue,
          course,
          name: `${staple.label} — ${discipline} (${gender})`,
        });
      }
    }
  }

  // ── 2. WORLD CUP ROTATING STOPS (Deterministic Yearly Rotation Across 54 WC Venues) ──
  const rotatingSlots = [
    // November–December Tech & NA Swing
    { monthDay: '11-21', genders: ['W', 'M'], disciplines: ['SL'] },
    { monthDay: '11-28', genders: ['W'], disciplines: ['GS', 'SL'] },
    { monthDay: '12-06', genders: ['W'], disciplines: ['DH', 'SG'] },
    { monthDay: '12-12', genders: ['M', 'W'], disciplines: ['GS', 'SL'] },
    { monthDay: '12-13', genders: ['W'], disciplines: ['DH', 'SG'] },
    { monthDay: '12-22', genders: ['M'], disciplines: ['SL'] },
    { monthDay: '12-28', genders: ['M'], disciplines: ['DH', 'SG'] },
    { monthDay: '12-28', genders: ['W'], disciplines: ['GS', 'SL'] },
    // January Circuit
    { monthDay: '01-03', genders: ['W'], disciplines: ['GS', 'SL'] },
    { monthDay: '01-05', genders: ['M'], disciplines: ['SL'] },
    { monthDay: '01-12', genders: ['W'], disciplines: ['SL'] },
    { monthDay: '01-19', genders: ['W'], disciplines: ['GS'] },
    { monthDay: '01-23', genders: ['W'], disciplines: ['DH', 'SG'] },
    { monthDay: '01-29', genders: ['W'], disciplines: ['DH', 'SG'] },
    { monthDay: '01-30', genders: ['M'], disciplines: ['DH', 'SL'] },
    // February (pre/post Championship) & March Push
    { monthDay: '02-20', genders: ['M', 'W'], disciplines: ['DH', 'SG'] },
    { monthDay: '02-27', genders: ['M', 'W'], disciplines: ['GS', 'SL'] },
    { monthDay: '03-12', genders: ['W'], disciplines: ['GS', 'SL'] },
    { monthDay: '03-13', genders: ['M'], disciplines: ['GS', 'SL'] },
    { monthDay: '11-29', genders: ['W'], disciplines: ['SL'] },
    { monthDay: '02-01', genders: ['W'], disciplines: ['GS', 'SL'] },
    { monthDay: '03-01', genders: ['W'], disciplines: ['DH', 'SG'] },
  ];

  // Rotate starting offset deterministically by seasonYear so all rotating WC venues cycle in over time
  const rotatedPool = rotatingWcVenues;
  const usedInRotation = new Set();

  for (const slot of rotatingSlots) {
    let dayOffset = 0;
    for (const gender of slot.genders) {
      // Pick ONE host venue for this (slot, gender) weekend that supports all disciplines in the slot
      let weekendVenue = null;
      let weekendCourses = null;

      for (const pass of [0, 1]) {
        for (const v of rotatedPool) {
          if (pass === 0 && usedInRotation.has(v.id)) continue;
          const courses = [];
          let allFreeAndValid = true;
          for (let i = 0; i < slot.disciplines.length; i++) {
            const d = slot.disciplines[i];
            const dateCand = addDaysIso(seasonDate(seasonYear, slot.monthDay), dayOffset + i);
            if (!isFree(v.id, dateCand)) { allFreeAndValid = false; break; }
            const c = findCompatibleCourse(v, { discipline: d, gender, minRank: 4 });
            if (!c) { allFreeAndValid = false; break; }
            courses.push({ discipline: d, course: c, date: dateCand });
          }
          if (allFreeAndValid && courses.length === slot.disciplines.length) {
            weekendVenue = v;
            weekendCourses = courses;
            break;
          }
        }
        if (weekendVenue) break;
      }

      if (weekendVenue && weekendCourses) {
        usedInRotation.add(weekendVenue.id);
        wcUsedVenueIds.add(weekendVenue.id);
        for (const item of weekendCourses) {
          pushEvent({
            date: item.date,
            category: 'WC',
            tier: 'WC',
            discipline: item.discipline,
            gender,
            venue: weekendVenue,
            course: item.course,
          });
        }
        dayOffset += weekendCourses.length;
      } else {
        // Fallback: assign per-discipline if no single hill holds all disciplines in this slot
        for (const discipline of slot.disciplines) {
          let chosenVenue = null;
          let chosenCourse = null;
          for (const pass of [0, 1]) {
            for (const v of rotatedPool) {
              if (pass === 0 && usedInRotation.has(v.id)) continue;
              const dateCandidate = addDaysIso(seasonDate(seasonYear, slot.monthDay), dayOffset);
              if (!isFree(v.id, dateCandidate)) continue;
              const course = findCompatibleCourse(v, { discipline, gender, minRank: 4 });
              if (course) { chosenVenue = v; chosenCourse = course; break; }
            }
            if (chosenVenue) break;
          }
          if (chosenVenue && chosenCourse) {
            usedInRotation.add(chosenVenue.id);
            wcUsedVenueIds.add(chosenVenue.id);
            const date = addDaysIso(seasonDate(seasonYear, slot.monthDay), dayOffset);
            dayOffset += 1;
            pushEvent({
              date,
              category: 'WC',
              tier: 'WC',
              discipline,
              gender,
              venue: chosenVenue,
              course: chosenCourse,
            });
          }
        }
      }
    }
  }


  // ── 3. WORLD CUP FINALS (Mid-March — 4 disciplines M/W, Top-25 + 500pt + JWSC) ──
  const finalsCandidates = rotatedPool.filter((v) =>
    ['DH', 'SG', 'GS', 'SL'].filter((d) => findCompatibleCourse(v, { discipline: d, gender: 'X', minRank: 4 })).length >= 3
  );
  const finalsPrimary = finalsCandidates[0] || venueById.get('saalbach') || wcVenues[0];
  const finalsFallback = finalsCandidates[1] || venueById.get('lenzerheide') || wcVenues[1];

  const finalsSchedule = [
    { offset: 0, discipline: 'DH', genders: ['M', 'W'] },
    { offset: 1, discipline: 'SG', genders: ['W', 'M'] },
    { offset: 3, discipline: 'GS', genders: ['M', 'W'] },
    { offset: 4, discipline: 'SL', genders: ['W', 'M'] },
  ];
  for (const item of finalsSchedule) {
    for (const gender of item.genders) {
      let host = finalsPrimary;
      let course = findCompatibleCourse(host, { discipline: item.discipline, gender, minRank: 4 });
      if (!course && finalsFallback) {
        host = finalsFallback;
        course = findCompatibleCourse(host, { discipline: item.discipline, gender, minRank: 4 });
      }
      if (!course) {
        host = wcVenues.find((v) => findCompatibleCourse(v, { discipline: item.discipline, gender, minRank: 4 }));
        course = host ? findCompatibleCourse(host, { discipline: item.discipline, gender, minRank: 4 }) : null;
      }
      if (host && course) {
        wcUsedVenueIds.add(host.id);
        pushEvent({
          date: addDaysIso(`${seasonYear + 1}-03-19`, item.offset),
          category: 'WC_FINALS',
          tier: 'WC',
          discipline: item.discipline,
          gender,
          venue: host,
          course,
          isFinals: true,
          name: `World Cup Finals (${finalsPrimary.name}) — ${item.discipline} (${gender})`,
        });
      }
    }
  }

  // ── 4. CHAMPIONSHIPS (WSC or OWG — Feb 4–17) ──────────────────────────────
  const championship = getChampionshipForSeason(seasonYear);
  if (championship) {
    const hostChain = [
      venueById.get(championship.primaryVenueId),
      ...(championship.partnerVenueIds || []).map((id) => venueById.get(id)),
      ...wcVenues,
    ].filter(Boolean);

    const champPlan = [
      { offset: 0, discipline: 'SG', gender: 'W' },
      { offset: 1, discipline: 'SG', gender: 'M' },
      { offset: 3, discipline: 'DH', gender: 'W' },
      { offset: 4, discipline: 'DH', gender: 'M' },
      { offset: 7, discipline: 'GS', gender: 'W' },
      { offset: 8, discipline: 'GS', gender: 'M' },
      { offset: 10, discipline: 'SL', gender: 'W' },
      { offset: 11, discipline: 'SL', gender: 'M' },
    ];

    for (const ev of champPlan) {
      let chosenVenue = null;
      let chosenCourse = null;
      for (const candidate of hostChain) {
        const c = findCompatibleCourse(candidate, { discipline: ev.discipline, gender: ev.gender, minRank: 4 });
        if (c) {
          chosenVenue = candidate;
          chosenCourse = c;
          break;
        }
      }
      if (chosenVenue && chosenCourse) {
        pushEvent({
          date: addDaysIso(`${seasonYear + 1}-02-05`, ev.offset),
          category: championship.type,
          tier: championship.type,
          discipline: ev.discipline,
          gender: ev.gender,
          venue: chosenVenue,
          course: chosenCourse,
          name: `${championship.name} — ${ev.discipline} (${ev.gender})`,
        });
      }
    }
  }

  // ── 5. JUNIOR WORLD SKI CHAMPIONSHIPS (JWSC — Early March, Two-Layer Hosting) ──
  const jwscPool = deterministicShuffle(
    venues.filter((v) => HOMOLOGATION_RANK[v.tier] >= 2),
    rand
  );
  const jwscPrimary = jwscPool.find((v) =>
    ['DH', 'SG', 'GS', 'SL'].every((d) => findCompatibleCourse(v, { discipline: d, gender: 'X', minRank: 2 }))
  ) || jwscPool[0];

  const jwscPlan = [
    { offset: 0, discipline: 'DH', genders: ['M', 'W'] },
    { offset: 2, discipline: 'SG', genders: ['M', 'W'] },
    { offset: 4, discipline: 'GS', genders: ['M', 'W'] },
    { offset: 6, discipline: 'SL', genders: ['M', 'W'] },
  ];
  for (const item of jwscPlan) {
    for (const gender of item.genders) {
      let v = jwscPrimary;
      let c = v ? findCompatibleCourse(v, { discipline: item.discipline, gender, minRank: 2 }) : null;
      if (!c) {
        v = jwscPool.find((x) => findCompatibleCourse(x, { discipline: item.discipline, gender, minRank: 2 }));
        c = v ? findCompatibleCourse(v, { discipline: item.discipline, gender, minRank: 2 }) : null;
      }
      if (v && c) {
        pushEvent({
          date: addDaysIso(`${seasonYear + 1}-03-01`, item.offset),
          category: 'JWSC',
          tier: 'FIS',
          discipline: item.discipline,
          gender,
          venue: v,
          course: c,
          name: `${seasonYear + 1} FIS Junior World Championships — ${item.discipline} (${gender})`,
        });
      }
    }
  }

  // ── 6. FULL 5-TOUR CONTINENTAL CUP (Winter: EC, NAC, FEC | Off-Season Phase 3: SAC, ANC) ──
  const cocConfigs = [
    { tour: 'EC', phase: 'IN_SEASON', startDate: `${seasonYear}-11-26`, spacingDays: 6 },
    { tour: 'NAC', phase: 'IN_SEASON', startDate: `${seasonYear}-11-22`, spacingDays: 10 },
    { tour: 'FEC', phase: 'IN_SEASON', startDate: `${seasonYear}-12-10`, spacingDays: 13 },
    { tour: 'SAC', phase: 'OFF_SEASON_PHASE_3', startDate: `${seasonYear + 1}-08-08`, spacingDays: 7 },
    { tour: 'ANC', phase: 'OFF_SEASON_PHASE_3', startDate: `${seasonYear + 1}-08-18`, spacingDays: 6 },
  ];

  const cocVenuesByTour = {};
  for (const cfg of cocConfigs) {
    const tourVenues = deterministicShuffle(
      venues.filter((v) => v.circuit === cfg.tour),
      rand
    );
    cocVenuesByTour[cfg.tour] = tourVenues.map((v) => v.id);

    const cocWeights = { SL: 34, GS: 34, SG: 18, DH: 14 };
    tourVenues.forEach((venue, idx) => {
      const baseDate = addDaysIso(cfg.startDate, idx * cfg.spacingDays);
      const discList = pickWeightedDisciplines(venue, { count: 2, weights: cocWeights, minRank: 3 });
      if (discList.length === 0) return;

      let cursorDate = baseDate;
      const genderOrder = idx % 2 === 0 ? ['M', 'W'] : ['W', 'M'];
      for (const discipline of discList) {
        for (const gender of genderOrder) {
          const course = findCompatibleCourse(venue, { discipline, gender, minRank: 3 });
          if (!course) continue;
          const date = findNextFreeDate(venue.id, cursorDate, 6);
          if (!date) continue;
          cursorDate = addDaysIso(date, 1);
          pushEvent({
            date,
            category: 'COC',
            tier: 'COC',
            tour: cfg.tour,
            discipline,
            gender,
            venue,
            course,
            phase: cfg.phase,
          });
        }
      }
    });
  }

  // ── 7. FIS, NJC, NJR, UNI & ENL (Including Two-Layer Hosting on Off-Week WC/COC Hills) ──
  const fisVenues = deterministicShuffle(venues.filter((v) => v.tier === 'FIS' || v.circuit === 'FIS'), rand);
  const enlVenues = deterministicShuffle(venues.filter((v) => v.tier === 'ENL' || v.circuit === 'ENL'), rand);
  const offWeekHighTier = deterministicShuffle(venues.filter((v) => v.tier === 'WC' || v.tier === 'COC'), rand);

  // Schedule FIS + NJC + NJR + UNI across Nov 15 – Apr 5 (Tech-heavy ~74% SL/GS, full M/W parity)
  const fisPool = [...fisVenues, ...offWeekHighTier.slice(0, 20)];
  const fisSubCats = ['FIS', 'FIS', 'FIS', 'NJR', 'NJC', 'UNI'];
  const fisWeights = { SL: 38, GS: 38, SG: 15, DH: 9 };

  fisPool.forEach((venue, idx) => {
    const dateBase = addDaysIso(`${seasonYear}-11-18`, (idx * 3) % 126);
    const subCat = fisSubCats[idx % fisSubCats.length];
    const discs = pickWeightedDisciplines(venue, { count: 2, weights: fisWeights, minRank: 2 });
    if (discs.length === 0) return;

    let cursorDate = dateBase;
    const genderOrder = idx % 2 === 0 ? ['M', 'W'] : ['W', 'M'];
    for (const d of discs) {
      for (const gender of genderOrder) {
        const course = findCompatibleCourse(venue, { discipline: d, gender, minRank: 2 });
        if (!course) continue;
        const date = findNextFreeDate(venue.id, cursorDate, 8);
        if (!date) continue;
        cursorDate = addDaysIso(date, 1);
        pushEvent({
          date,
          category: subCat,
          tier: 'FIS',
          discipline: d,
          gender,
          venue,
          course,
        });
      }
    }
  });

  // Schedule ENL (Entry League) across Nov 15 – Apr 10 (~86% Tech SL/GS, rare Speed, full M/W parity)
  const enlPool = [...enlVenues, ...offWeekHighTier.slice(20, 36)];
  const enlWeights = { SL: 48, GS: 42, SG: 7, DH: 3 };
  enlPool.forEach((venue, idx) => {
    const dateBase = addDaysIso(`${seasonYear}-11-20`, (idx * 2) % 128);
    const discs = pickWeightedDisciplines(venue, { count: 1, weights: enlWeights, minRank: 1 });
    if (discs.length === 0) return;

    let cursorDate = dateBase;
    const genderOrder = idx % 2 === 0 ? ['M', 'W'] : ['W', 'M'];
    for (const disc of discs) {
      for (const gender of genderOrder) {
        const course = findCompatibleCourse(venue, { discipline: disc, gender, minRank: 1 });
        if (!course) continue;
        const date = findNextFreeDate(venue.id, cursorDate, 8);
        if (!date) continue;
        cursorDate = addDaysIso(date, 1);
        pushEvent({
          date,
          category: 'ENL',
          tier: 'ENL',
          discipline: disc,
          gender,
          venue,
          course,
        });
      }
    }
  });

  // ── 8. NATIONAL CHAMPIONSHIPS (Late March: Home Alpine Nations + Shared Regional Hills for Small Nations) ──
  const majorNcCountries = ['AUT', 'SUI', 'ITA', 'FRA', 'NOR', 'USA', 'CAN', 'GER', 'SWE', 'SLO', 'JPN', 'FIN', 'CZE', 'POL', 'SVK', 'CRO'];
  const allFisOrHigher = venues.filter((v) => HOMOLOGATION_RANK[v.tier] >= 2);

  majorNcCountries.forEach((nation, idx) => {
    const hostVenue = allFisOrHigher.find((v) => v.country === nation) || allFisOrHigher[idx % allFisOrHigher.length];
    if (!hostVenue) return;
    const baseDate = addDaysIso(`${seasonYear + 1}-03-26`, idx % 6);
    const ncDiscs = ['GS', 'SL', 'SG'].filter((d) => findCompatibleCourse(hostVenue, { discipline: d, gender: 'X', minRank: 2 }));
    const finalDiscs = ncDiscs.length > 0 ? ncDiscs : (hostVenue.disciplines || ['GS']).slice(0, 2);

    finalDiscs.forEach((d, dIdx) => {
      const date = addDaysIso(baseDate, dIdx);
      for (const gender of ['M', 'W']) {
        const course = findCompatibleCourse(hostVenue, { discipline: d, gender, minRank: 2 });
        if (!course) continue;
        pushEvent({
          date,
          category: 'NC',
          tier: 'FIS',
          discipline: d,
          gender,
          venue: hostVenue,
          course,
          nationalTitleCountry: nation,
          name: `${nation} National Championships (${hostVenue.name}) — ${d} (${gender})`,
        });
      }
    });
  });

  // Shared regional hills for small / non-alpine nations
  SHARED_NC_HOST_MAP.forEach((spec, idx) => {
    const hostVenue =
      allFisOrHigher.find((v) => v.country === spec.preferCountry && (v.tier === 'FIS' || v.tier === 'COC')) ||
      allFisOrHigher.find((v) => v.macroRegion === spec.fallbackMacro) ||
      allFisOrHigher[0];
    if (!hostVenue) return;
    const baseDate = addDaysIso(`${seasonYear + 1}-03-28`, idx % 8);
    for (const d of ['GS', 'SL']) {
      const course = findCompatibleCourse(hostVenue, { discipline: d, gender: 'X', minRank: 2 });
      if (!course) continue;
      for (const gender of ['M', 'W']) {
        pushEvent({
          date: addDaysIso(baseDate, d === 'GS' ? 0 : 1),
          category: 'NC',
          tier: 'FIS',
          discipline: d,
          gender,
          venue: hostVenue,
          course,
          nationalTitleCountry: spec.nation,
          name: `${spec.nation} National Championships (Shared Hill: ${hostVenue.name}) — ${d} (${gender})`,
        });
      }
    }
  });

  // Sort chronologically, then by category priority
  const catPriority = { OWG: 1, WSC: 1, WC_FINALS: 2, WC: 3, JWSC: 4, COC: 5, NC: 6, FIS: 7, NJC: 8, NJR: 9, UNI: 10, ENL: 11 };
  events.sort((a, b) =>
    a.date.localeCompare(b.date) ||
    ((catPriority[a.category] ?? 99) - (catPriority[b.category] ?? 99)) ||
    a.id.localeCompare(b.id)
  );

  const inSeasonEvents = events.filter((e) => e.phase === 'IN_SEASON');
  const offSeasonPhase3Events = events.filter((e) => e.phase === 'OFF_SEASON_PHASE_3');
  const fisListSchedule = buildWeeklyFisListDates(seasonYear);

  // Two-Layer Hosting audit: count lower-category events hosted on higher-homologation hills
  const twoLayerHostedCount = events.filter((e) => {
    const req = CATEGORY_REQUIRED_HOMOLOGATION[e.category] || 1;
    const actual = HOMOLOGATION_RANK[e.homologationTier] || 1;
    return actual > req;
  }).length;

  return {
    seasonYear,
    seasonLabel: `${seasonYear}/${String(seasonYear + 1).slice(-2)}`,
    seasonStartDate: `${seasonYear}-10-01`,
    inSeasonEndDate: `${seasonYear + 1}-04-15`,
    offSeasonStartDate: `${seasonYear + 1}-04-16`,
    seasonEndDate: `${seasonYear + 1}-09-30`,
    championship,
    events,
    inSeasonEvents,
    offSeasonPhase3Events,
    fisListSchedule,
    stats: {
      totalEvents: events.length,
      inSeasonCount: inSeasonEvents.length,
      offSeasonPhase3Count: offSeasonPhase3Events.length,
      wcEventsCount: events.filter((e) => e.category === 'WC' || e.category === 'WC_FINALS').length,
      wcUniqueVenuesUsed: wcUsedVenueIds.size,
      cocVenuesByTour: Object.fromEntries(
        Object.entries(cocVenuesByTour).map(([k, v]) => [k, v.length])
      ),
      twoLayerHostedCount,
      uniqueVenuesUsed: new Set(events.map((e) => e.venueId)).size,
    },
  };
}
