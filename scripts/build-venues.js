import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DISCIPLINE_RULES, SNOW_SURFACES } from '../www/js/engine/physics/constants.js';
import { createRng } from '../www/js/engine/physics/prng.js';
import { loadCourseTerrain } from '../www/js/engine/physics/terrain.js';
import { generateCourse, SETTER_PROFILES } from '../www/js/engine/physics/courseGenerator.js';
import { applyCourseExpansions } from './data/venues/courseExpansions.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const BLUEPRINT_DIR = path.join(__dirname, 'data', 'venues');
const OUT_DIR = path.join(ROOT_DIR, 'www', 'data', 'venues');

const BATCH_FILES = ['wc.js', 'wcExtra.js', 'coc.js', 'cocExtra.js', 'fis.js', 'fisExtra1.js', 'fisExtra2.js', 'enl.js', 'enlExtra1.js', 'enlExtra2.js'];
const VALID_SURFACES = new Set(Object.keys(SNOW_SURFACES));
const SETTER_IDS = Object.keys(SETTER_PROFILES);

const TIER_TO_HOMOLOGATION = Object.freeze({
  WC: 'WC',
  COC: 'EC',
  FIS: 'FIS',
  ENL: 'ENTRY',
});

// Safe length / verticalDrop ratios that satisfy FIS-legal gate bands across all 4 setter profiles
const DISC_GEOM_DEFAULTS = Object.freeze({
  DH: {
    ratioMin: 3.70,
    ratioTarget: 4.00,
    ratioMax: 4.45,
    waypoints: 14,
    widthMin: 17,
    widthMax: 24,
    camberMax: 11,
    jumps: 3,
    rollers: 2,
    reserveFrac: 0.20,
    minSin: 0.085,
    maxSin: 0.50,
  },
  SG: {
    ratioMin: 3.72,
    ratioTarget: 4.00,
    ratioMax: 4.30,
    waypoints: 10,
    widthMin: 19,
    widthMax: 25,
    camberMax: 10,
    jumps: 2,
    rollers: 2,
    reserveFrac: 0.18,
    minSin: 0.095,
    maxSin: 0.48,
  },
  GS: {
    ratioMin: 3.08,
    ratioTarget: 3.30,
    ratioMax: 3.55,
    waypoints: 8,
    widthMin: 21,
    widthMax: 27,
    camberMax: 8,
    jumps: 0,
    rollers: 2,
    reserveFrac: 0.15,
    minSin: 0.125,
    maxSin: 0.50,
  },
  SL: {
    ratioMin: 2.70,
    ratioTarget: 2.88,
    ratioMax: 3.06,
    waypoints: 6,
    widthMin: 20,
    widthMax: 26,
    camberMax: 6,
    jumps: 0,
    rollers: 1,
    reserveFrac: 0,
    minSin: 0.16,
    maxSin: 0.54,
  },
});

const ARCHETYPE_PROFILES = Object.freeze({
  classic_downhill: {
    pitchFn: (u) => (u < 0.22 ? 1.28 : u < 0.45 ? 1.12 : u < 0.65 ? 0.68 : u < 0.88 ? 1.18 : 0.85),
    turnAmp: 1.05,
    camberScale: 1.05,
    widthScale: 0.96,
    sectorTemplates: [
      { name: 'Upper Start Pitch', character: 'steep_jump' },
      { name: 'Technical Upper Turns', character: 'technical_ice' },
      { name: 'Mid Gliding Flats', character: 'gliding_flat' },
      { name: 'Flowing Speed Section', character: 'flowing_speed' },
      { name: 'Final Pitch & Finish Sprint', character: 'off_camber_sprint' },
    ],
  },
  glider_speed: {
    pitchFn: (u) => (u < 0.20 ? 1.18 : u < 0.58 ? 0.82 : u < 0.85 ? 1.15 : 0.92),
    turnAmp: 0.65,
    camberScale: 0.78,
    widthScale: 1.08,
    sectorTemplates: [
      { name: 'Start Ramp', character: 'steep_rhythm' },
      { name: 'Long Gliding Flats', character: 'gliding_flat' },
      { name: 'Rolling Speed Sweep', character: 'flowing_speed' },
      { name: 'Finish Schuss', character: 'off_camber_sprint' },
    ],
  },
  technical_speed: {
    pitchFn: (u) => (u < 0.30 ? 1.22 : u < 0.55 ? 0.94 : u < 0.82 ? 1.20 : 0.78),
    turnAmp: 1.35,
    camberScale: 1.22,
    widthScale: 0.92,
    sectorTemplates: [
      { name: 'Steep Upper Chute', character: 'steep_technical' },
      { name: 'Off-Camber Mid Traverse', character: 'technical_ice' },
      { name: 'Fallaway Speed Wall', character: 'steep_jump' },
      { name: 'Arena Finish Turn', character: 'off_camber_sprint' },
    ],
  },
  steep_wall: {
    pitchFn: (u) => (u < 0.25 ? 0.95 : u < 0.78 ? 1.26 : 0.76),
    turnAmp: 0.90,
    camberScale: 1.05,
    widthScale: 1.00,
    sectorTemplates: [
      { name: 'Upper Approach Pitch', character: 'steep_rhythm' },
      { name: 'Main Steep Wall', character: 'technical_ice' },
      { name: 'Finish Stadium Run-Out', character: 'steep_ice_finish' },
    ],
  },
  rolling_tech: {
    pitchFn: (u) => 1.0 + 0.24 * Math.sin(u * Math.PI * 3.0 + 0.4),
    turnAmp: 1.00,
    camberScale: 0.95,
    widthScale: 1.02,
    sectorTemplates: [
      { name: 'Opening Rhythm Pitch', character: 'steep_rhythm' },
      { name: 'Rolling Terrain Mid', character: 'rolling_fallaway' },
      { name: 'Final Pitch & Finish', character: 'steep_ice_finish' },
    ],
  },
  glacier_sustained: {
    pitchFn: (u) => (u < 0.28 ? 0.84 : u < 0.76 ? 1.22 : 0.78),
    turnAmp: 0.72,
    camberScale: 0.82,
    widthScale: 1.12,
    sectorTemplates: [
      { name: 'Glacier Start Flats', character: 'gliding_flat' },
      { name: 'Sustained Glacier Wall', character: 'technical_ice' },
      { name: 'Arena Run-Out', character: 'flowing_camber' },
    ],
  },
  night_stadium: {
    pitchFn: (u) => (u < 0.28 ? 1.12 : u < 0.56 ? 0.82 : 1.22),
    turnAmp: 0.82,
    camberScale: 0.88,
    widthScale: 1.06,
    sectorTemplates: [
      { name: 'Floodlit Start Pitch', character: 'steep_rhythm' },
      { name: 'Mid Arena Transition', character: 'rolling_fallaway' },
      { name: 'Stadium Zielhang', character: 'steep_ice_finish' },
    ],
  },
  club_homologated: {
    pitchFn: (u) => (u < 0.30 ? 1.08 : u < 0.65 ? 0.96 : 0.98),
    turnAmp: 0.92,
    camberScale: 0.85,
    widthScale: 0.95,
    sectorTemplates: [
      { name: 'Upper Club Pitch', character: 'steep_rhythm' },
      { name: 'Mid Forest Corridor', character: 'flowing_camber' },
      { name: 'Club Finish Slope', character: 'steep_ice_finish' },
    ],
  },
});

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function round1(v) {
  return Math.round(v * 10) / 10;
}

function round2(v) {
  return Math.round(v * 100) / 100;
}

function wrapDeg(deg) {
  const w = deg % 360;
  return w < 0 ? w + 360 : w;
}

function defaultArchetype(disc, venue) {
  if (venue.tier === 'ENL') return 'club_homologated';
  if (venue.nightRace && (disc === 'SL' || disc === 'GS')) return 'night_stadium';
  if (disc === 'DH') return 'classic_downhill';
  if (disc === 'SG') return 'technical_speed';
  if (disc === 'GS') return 'steep_wall';
  return 'rolling_tech';
}

function resolveSecondarySurface(primary) {
  switch (primary) {
    case 'injected_ice':
      return 'hard_packed';
    case 'hard_packed':
      return 'packed_powder';
    case 'packed_powder':
      return 'hard_packed';
    case 'granular_salted':
      return 'hard_packed';
    case 'spring_slush':
      return 'granular_salted';
    default:
      return 'hard_packed';
  }
}

/**
 * Generates strictly decreasing elevations with exact startAltM -> finishAltM
 * and segment gradients strictly bounded inside [minSin, maxSin].
 */
function buildSegmentDrops(dsList, totalDrop, rawWeights, minSin, maxSin) {
  const n = dsList.length;
  const mins = dsList.map((ds) => ds * minSin);
  const maxs = dsList.map((ds) => ds * maxSin);

  const minSum = mins.reduce((a, b) => a + b, 0);
  const maxSum = maxs.reduce((a, b) => a + b, 0);
  if (totalDrop < minSum || totalDrop > maxSum) {
    throw new Error(
      `Drop ${totalDrop}m infeasible for length ${dsList.reduce((a, b) => a + b, 0)}m (allowed [${minSum.toFixed(1)}, ${maxSum.toFixed(1)}])`
    );
  }

  let dz = new Array(n).fill(0);
  const weightSum = rawWeights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < n; i += 1) {
    dz[i] = totalDrop * (rawWeights[i] / weightSum);
  }

  // Iterative water-filling clamp to guarantee exact sum and gradient bounds
  for (let iter = 0; iter < 40; iter += 1) {
    let deficit = 0;
    const freeIdx = [];
    for (let i = 0; i < n; i += 1) {
      if (dz[i] < mins[i]) {
        deficit -= mins[i] - dz[i];
        dz[i] = mins[i];
      } else if (dz[i] > maxs[i]) {
        deficit += dz[i] - maxs[i];
        dz[i] = maxs[i];
      } else {
        freeIdx.push(i);
      }
    }
    if (Math.abs(deficit) < 1e-6 || freeIdx.length === 0) break;
    const freeWeightSum = freeIdx.reduce((acc, idx) => acc + rawWeights[idx], 0);
    for (const idx of freeIdx) {
      dz[idx] += deficit * (rawWeights[idx] / freeWeightSum);
    }
  }

  return dz;
}

function expandCourseBlueprint(venue, bp) {
  // Preserve Step 1-3 benchmark courses byte-for-byte
  if (bp.verbatim) {
    const cloned = JSON.parse(JSON.stringify(bp.verbatim));
    if (typeof bp.nightRace === 'boolean') {
      cloned.nightRace = bp.nightRace;
    }
    return cloned;
  }

  const disc = bp.discipline;
  if (!DISCIPLINE_RULES[disc]) {
    throw new Error(`Venue "${venue.id}" course "${bp.id}" has invalid discipline "${disc}"`);
  }

  const geom = DISC_GEOM_DEFAULTS[disc];
  const homologationTier = bp.homologationTier || TIER_TO_HOMOLOGATION[venue.tier] || 'FIS';
  const dropRules = DISCIPLINE_RULES[disc].verticalDropM[homologationTier];
  if (!dropRules) {
    throw new Error(`Invalid homologationTier "${homologationTier}" on ${venue.id}/${bp.id}`);
  }

  const startAltM = Math.round(bp.startAltM);
  const finishAltM = Math.round(bp.finishAltM ?? venue.baseAltitudeM);
  const drop = startAltM - finishAltM;
  if (drop < dropRules.min || drop > dropRules.max) {
    throw new Error(
      `Course ${venue.id}/${bp.id} (${disc} ${homologationTier}) drop=${drop}m outside FIS rules [${dropRules.min}, ${dropRules.max}]`
    );
  }

  const _r = createRng(`alpine-sim:venue:${venue.id}:${bp.id}`); const rng = typeof _r === typeof Math.random ? _r : () => (_r.next ? _r.next() : _r.nextFloat ? _r.nextFloat() : _r.float ? _r.float() : _r.random());
  const archetypeId = bp.archetype || defaultArchetype(disc, venue);
  const arch = ARCHETYPE_PROFILES[archetypeId] || ARCHETYPE_PROFILES.rolling_tech;

  const minLen = Math.ceil(drop * geom.ratioMin);
  const maxLen = Math.floor(drop * geom.ratioMax);
  const targetLen = bp.lengthM
    ? Math.round(clamp(bp.lengthM, minLen, maxLen))
    : Math.round(clamp(drop * (geom.ratioTarget + (rng() - 0.5) * 0.16), minLen, maxLen));

  const defaultSurface = bp.defaultSurface || venue.climate.typicalSnowSurface || 'hard_packed';
  if (!VALID_SURFACES.has(defaultSurface)) {
    throw new Error(`Invalid snow surface "${defaultSurface}" on ${venue.id}/${bp.id}`);
  }

  // 1. Waypoints
  const wpCount = bp.waypointCount || geom.waypoints;
  const sArr = [0];
  for (let i = 1; i < wpCount - 1; i += 1) {
    const baseFrac = i / (wpCount - 1);
    const jitter = (rng() - 0.5) * (0.28 / (wpCount - 1));
    sArr.push(Math.round(targetLen * clamp(baseFrac + jitter, 0.04, 0.96)));
  }
  sArr.push(targetLen);
  for (let i = 1; i < sArr.length; i += 1) {
    if (sArr[i] <= sArr[i - 1] + 25) {
      sArr[i] = Math.min(targetLen - (sArr.length - 1 - i) * 25, sArr[i - 1] + 30);
    }
  }
  sArr[sArr.length - 1] = targetLen;

  const dsList = [];
  const rawWeights = [];
  for (let i = 0; i < sArr.length - 1; i += 1) {
    const ds = sArr[i + 1] - sArr[i];
    const uMid = ((sArr[i] + sArr[i + 1]) * 0.5) / targetLen;
    dsList.push(ds);
    const jitter = 0.88 + rng() * 0.24;
    rawWeights.push(ds * Math.max(0.45, arch.pitchFn(uMid)) * jitter);
  }

  const dzList = buildSegmentDrops(dsList, drop, rawWeights, geom.minSin, geom.maxSin);
  const elevArr = [startAltM];
  let curAlt = startAltM;
  for (let i = 0; i < dzList.length; i += 1) {
    curAlt -= dzList[i];
    elevArr.push(i === dzList.length - 1 ? finishAltM : Math.round(curAlt));
  }
  // Ensure strict monotonic decrease after rounding
  for (let i = 1; i < elevArr.length - 1; i += 1) {
    if (elevArr[i] >= elevArr[i - 1]) elevArr[i] = elevArr[i - 1] - 2;
    if (elevArr[i] <= elevArr[i + 1]) elevArr[i] = elevArr[i + 1] + 2;
  }

  const headingBase = bp.headingStartDeg ?? Math.round(rng() * 360);
  const turnScale = (bp.turniness ?? 0.7) * arch.turnAmp;
  const camberIntensity = (bp.camberIntensity ?? 0.75) * arch.camberScale;
  const [wMin, wMax] = bp.widthProfile || [
    Math.round(geom.widthMin * arch.widthScale),
    Math.round(geom.widthMax * arch.widthScale),
  ];

  let heading = headingBase;
  let turnDir = rng() > 0.5 ? 1 : -1;
  const waypoints = [];
  for (let i = 0; i < sArr.length; i += 1) {
    const isStart = i === 0;
    const isEnd = i === sArr.length - 1;
    if (!isStart) {
      if (rng() < 0.62) turnDir *= -1;
      const maxDelta = disc === 'DH' ? 32 : disc === 'SG' ? 28 : disc === 'GS' ? 20 : 14;
      const delta = turnDir * (4 + rng() * maxDelta * turnScale);
      heading = wrapDeg(Math.round(heading + delta));
    }

    const baseHalfW = isEnd
      ? Math.max(wMax + 2, 24)
      : Math.round(wMin + rng() * Math.max(2, wMax - wMin));
    const widthLeftM = clamp(baseHalfW + Math.round((rng() - 0.5) * 3), 15, 30);
    const widthRightM = clamp(baseHalfW + Math.round((rng() - 0.5) * 3), 15, 30);

    const rawCamber =
      isStart || isEnd
        ? 0
        : Math.round((rng() * 2 - 1) * geom.camberMax * camberIntensity);
    const camberDeg = clamp(rawCamber, -13, 13);

    waypoints.push({
      s: sArr[i],
      elevationM: elevArr[i],
      headingDeg: heading,
      widthLeftM,
      widthRightM,
      camberDeg,
    });
  }

  // 2. Sectors
  const sectorSrc =
    Array.isArray(bp.sectors) && bp.sectors.length >= 2
      ? bp.sectors
      : arch.sectorTemplates;
  const sectorPrefix = disc.toLowerCase();
  const sectors = sectorSrc.map((sec, idx) => {
    const startS = Math.round((targetLen * idx) / sectorSrc.length);
    const endS =
      idx === sectorSrc.length - 1
        ? targetLen
        : Math.round((targetLen * (idx + 1)) / sectorSrc.length);
    return {
      id: `${sectorPrefix}${idx + 1}`,
      name: sec.name,
      startS,
      endS,
      character: sec.character || 'flowing_speed',
    };
  });

  // 3. Features (jumps for DH/SG + rollers for all disciplines)
  const features = [];
  const usedCenters = [];
  const canPlaceFeature = (centerS, minGap) =>
    centerS >= 110 &&
    centerS <= targetLen - 105 &&
    usedCenters.every((c) => Math.abs(c - centerS) >= minGap);

  if (Array.isArray(bp.namedFeatures)) {
    bp.namedFeatures.forEach((nf, idx) => {
      const fType = nf.type === 'jump' && (disc === 'DH' || disc === 'SG') ? 'jump' : 'roller';
      const centerS = Math.round(
        clamp(nf.centerS ?? targetLen * (nf.fracS ?? 0.5), 115, targetLen - 110)
      );
      if (canPlaceFeature(centerS, fType === 'jump' ? 220 : 120)) {
        usedCenters.push(centerS);
        features.push({
          id: nf.id || `${bp.id}_feat_${idx + 1}`,
          name: nf.name,
          type: fType,
          centerS,
          lengthM: nf.lengthM || (fType === 'jump' ? 38 : 34),
          heightM: round2(nf.heightM ?? (fType === 'jump' ? 1.05 : 0.60)),
        });
      }
    });
  }

  const targetJumps =
    disc === 'DH' || disc === 'SG'
      ? (bp.jumpCount ?? (venue.tier === 'ENL' ? Math.min(1, geom.jumps) : geom.jumps))
      : 0;
  let currentJumps = features.filter((f) => f.type === 'jump').length;
  for (let attempt = 0; attempt < 24 && currentJumps < targetJumps; attempt += 1) {
    const frac = 0.14 + ((currentJumps + 0.35 + rng() * 0.35) / Math.max(1, targetJumps)) * 0.74;
    const centerS = Math.round(targetLen * clamp(frac, 0.12, 0.88));
    if (canPlaceFeature(centerS, 280)) {
      usedCenters.push(centerS);
      currentJumps += 1;
      features.push({
        id: `${bp.id}_jump_${currentJumps}`,
        name: currentJumps === targetJumps ? 'Finish Jump' : `Terrain Jump ${currentJumps}`,
        type: 'jump',
        centerS,
        lengthM: Math.round(34 + rng() * 12),
        heightM: round2(0.80 + rng() * 0.48),
      });
    }
  }

  const targetRollers = bp.rollerCount ?? geom.rollers;
  let currentRollers = features.filter((f) => f.type === 'roller').length;
  for (let attempt = 0; attempt < 20 && currentRollers < targetRollers; attempt += 1) {
    const frac = 0.22 + rng() * 0.60;
    const centerS = Math.round(targetLen * frac);
    if (canPlaceFeature(centerS, disc === 'SL' ? 110 : 190)) {
      usedCenters.push(centerS);
      currentRollers += 1;
      features.push({
        id: `${bp.id}_roller_${currentRollers}`,
        name: `Terrain Roller ${currentRollers}`,
        type: 'roller',
        centerS,
        lengthM: Math.round(28 + rng() * 14),
        heightM: round2(0.45 + rng() * 0.32),
      });
    }
  }
  features.sort((a, b) => a.centerS - b.centerS);

  // 4. Snow zones
  const altSurface = resolveSecondarySurface(defaultSurface);
  const split1 = Math.round(targetLen * (0.42 + rng() * 0.18));
  const baseRough =
    defaultSurface === 'injected_ice'
      ? 0.24
      : defaultSurface === 'hard_packed'
        ? 0.17
        : defaultSurface === 'packed_powder'
          ? 0.14
          : 0.22;

  const snowZones =
    disc === 'DH'
      ? [
          { startS: 0, endS: Math.round(targetLen * 0.36), surface: defaultSurface, roughness: round2(baseRough) },
          {
            startS: Math.round(targetLen * 0.36),
            endS: Math.round(targetLen * 0.72),
            surface: altSurface,
            roughness: round2(baseRough * 0.82),
          },
          {
            startS: Math.round(targetLen * 0.72),
            endS: targetLen,
            surface: defaultSurface,
            roughness: round2(baseRough + 0.05),
          },
        ]
      : [
          { startS: 0, endS: split1, surface: altSurface, roughness: round2(baseRough * 0.85) },
          { startS: split1, endS: targetLen, surface: defaultSurface, roughness: round2(baseRough + 0.03) },
        ];

  // 5. Optional Reserve Start station for DH / SG / GS
  const reserveFrac = bp.reserveStartFrac ?? geom.reserveFrac;
  const reserveStartS =
    reserveFrac > 0 && targetLen >= 650 ? Math.round(targetLen * reserveFrac) : undefined;

  const courseObj = {
    id: bp.id,
    name: bp.name,
    disciplines: [disc],
    gender: bp.gender || 'X',
    homologationTier,
    defaultSurface,
    nightRace: Boolean(bp.nightRace ?? (venue.nightRace && (disc === 'SL' || disc === 'GS'))),
    ...(reserveStartS ? { reserveStartS } : {}),
    sectors,
    features,
    snowZones,
    waypoints,
  };

  return courseObj;
}

function compileVenue(bp) {
  const courses = bp.courses.map((c) => expandCourseBlueprint(bp, c));
  const lowestFinish = Math.min(
    ...courses.map((c) => c.waypoints[c.waypoints.length - 1].elevationM)
  );

  const venueJson = {
    schemaVersion: 1,
    id: bp.id,
    name: bp.name,
    country: bp.country,
    region: bp.region,
    macroRegion: bp.macroRegion,
    tier: bp.tier,
    circuit: bp.circuit,
    baseAltitudeM: bp.baseAltitudeM ?? lowestFinish,
    nightRace: Boolean(bp.nightRace),
    isOlympicHost: Boolean(bp.isOlympicHost),
    olympicYears: bp.olympicYears || [],
    isWscHost: Boolean(bp.isWscHost),
    wscYears: bp.wscYears || [],
    climate: {
      typicalAirTempC: bp.climate.typicalAirTempC,
      typicalSnowSurface: bp.climate.typicalSnowSurface,
      windRisk: bp.climate.windRisk,
      flatLightRisk: bp.climate.flatLightRisk,
    },
    courses,
  };

  // Compile-time physics & FIS gate verification across all 4 setter profiles
  const courseSummaries = [];
  for (const course of venueJson.courses) {
    const terrain = loadCourseTerrain(venueJson, course.id);
    const disc = course.disciplines[0];

    for (const setterProfile of SETTER_IDS) {
      const plan = generateCourse(terrain, {
        seed: `build-verify:${venueJson.id}:${course.id}`,
        setterProfile,
        runNumber: 1,
      });
      if (!plan.stats.fisLegal) {
        throw new Error(
          `FIS gate check FAILED for ${venueJson.id}/${course.id} (${disc}, ${setterProfile}): ${JSON.stringify(plan.stats.violations)}`
        );
      }
    }

    const startWp = course.waypoints[0];
    const endWp = course.waypoints[course.waypoints.length - 1];
    courseSummaries.push({
      id: course.id,
      name: course.name,
      discipline: disc,
      disciplines: course.disciplines,
      gender: course.gender,
      homologationTier: course.homologationTier,
      defaultSurface: course.defaultSurface,
      nightRace: Boolean(course.nightRace),
      lengthM: Math.round(terrain.course.lengthM),
      verticalDropM: Math.round(terrain.course.verticalDropM),
      startAltitudeM: Math.round(startWp.elevationM),
      finishAltitudeM: Math.round(endWp.elevationM),
      avgPitchDeg: round1(terrain.course.avgPitchDeg),
      maxPitchDeg: round1(terrain.course.maxPitchDeg),
      jumpCount: (course.features || []).filter((f) => f.type === 'jump').length,
      reserveStartS: course.reserveStartS ?? null,
    });
  }

  const disciplines = [...new Set(courseSummaries.map((c) => c.discipline))];
  const genders = [...new Set(courseSummaries.map((c) => c.gender))];

  const indexEntry = {
    id: venueJson.id,
    file: `${venueJson.id}.json`,
    name: venueJson.name,
    country: venueJson.country,
    region: venueJson.region,
    macroRegion: venueJson.macroRegion,
    tier: venueJson.tier,
    circuit: venueJson.circuit,
    baseAltitudeM: venueJson.baseAltitudeM,
    nightRace: venueJson.nightRace,
    isOlympicHost: venueJson.isOlympicHost,
    olympicYears: venueJson.olympicYears,
    isWscHost: venueJson.isWscHost,
    wscYears: venueJson.wscYears,
    disciplines,
    genders,
    climate: venueJson.climate,
    courses: courseSummaries,
  };

  return { venueJson, indexEntry };
}

async function loadBlueprints() {
  const all = [];
  const loadedBatches = [];

  for (const filename of BATCH_FILES) {
    const fullPath = path.join(BLUEPRINT_DIR, filename);
    try {
      await fs.access(fullPath);
    } catch {
      console.log(`  [skip] ${filename} not present yet`);
      continue;
    }

    const mod = await import(pathToFileURL(fullPath).href);
    const list =
      mod.default ||
      mod.WC_VENUES ||
      mod.COC_VENUES ||
      mod.FIS_VENUES ||
      mod.ENL_VENUES ||
      mod.VENUES;
    if (!Array.isArray(list)) {
      throw new Error(`Blueprint file ${filename} must export an array of venues`);
    }
    loadedBatches.push(`${filename} (${list.length})`);
    all.push(...list);
  }

  return { all, loadedBatches };
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const { all: blueprints, loadedBatches } = await loadBlueprints();

  if (blueprints.length === 0) {
    console.log('No venue blueprint batches found in scripts/data/venues/ yet.');
    return;
  }

  console.log(`Compiling venue batches: ${loadedBatches.join(', ')}`);

  const seenVenueIds = new Set();
  const indexVenues = [];
  const byTier = {};
  const byCircuit = {};
  const byDiscipline = { DH: 0, SG: 0, GS: 0, SL: 0 };
  let totalCourses = 0;

  for (const bp of blueprints) {
    if (seenVenueIds.has(bp.id)) {
      throw new Error(`Duplicate venue id "${bp.id}"`);
    }
    seenVenueIds.add(bp.id);

    const { venueJson, indexEntry } = compileVenue(applyCourseExpansions(bp));
    const outPath = path.join(OUT_DIR, `${venueJson.id}.json`);
    await fs.writeFile(outPath, `${JSON.stringify(venueJson, null, 2)}\n`, 'utf8');

    indexVenues.push(indexEntry);
    byTier[venueJson.tier] = (byTier[venueJson.tier] || 0) + 1;
    byCircuit[venueJson.circuit] = (byCircuit[venueJson.circuit] || 0) + 1;
    for (const c of indexEntry.courses) {
      byDiscipline[c.discipline] = (byDiscipline[c.discipline] || 0) + 1;
      totalCourses += 1;
    }
  }

  const manifest = {
    schemaVersion: 1,
    counts: {
      venues: indexVenues.length,
      courses: totalCourses,
      byTier,
      byCircuit,
      byDiscipline,
    },
    venues: indexVenues,
  };

  await fs.writeFile(
    path.join(OUT_DIR, 'venues-index.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8'
  );

  console.log(`\nBuilt ${indexVenues.length} venues / ${totalCourses} courses -> www/data/venues/`);
  console.log('  By Tier:      ', JSON.stringify(byTier));
  console.log('  By Circuit:   ', JSON.stringify(byCircuit));
  console.log('  By Discipline:', JSON.stringify(byDiscipline));
}

main().catch((err) => {
  console.error('\nBUILD VENUES FAILED:', err.message);
  process.exit(1);
});
