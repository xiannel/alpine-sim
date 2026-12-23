import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  // Step 1 re-exports via engine/index.js
  loadCourseTerrain,
  generateCourse,
  simulateRun,
  // Step 2 / v2.0 re-exports via engine/index.js
  ALPINE_NATURES,
  AGING_CURVES,
  ATHLETE_TIERS,
  CAREER_DNA_KEYS,
  DISCIPLINE_CRAFT_KEYS,
  EXTRINSIC_RATING_KEYS,
  INTRINSIC_RATING_KEYS,
  PRESET_ATHLETE_IDS,
  SKI_TECH_SPECS,
  SKI_TECH_TIERS,
  WEATHER_PRESETS,
  applyRunWear,
  buildPhysicalSkier,
  buildRaceConditionsForBib,
  computeCurrentHeight,
  computeExtrinsicCeilings,
  createPlayerAthlete,
  createPresetAthlete,
  createSkiPair,
  createStarterQuiver,
  evaluatePostRunInjury,
  evaluateServicemanFeelRoi,
  evaluateSkiStiffnessMatch,
  evolveWeatherToRun2,
  formatNatureLabel,
  generateAiAthlete,
  generateRookie,
  generateRookieClass,
  generateRaceWeather,
  getAgingCurvePhase,
  getNatureModifiers,
  getPublicProfile,
  recordScoutingEvent,
  suggestRaceSetup,
  tuneSki,
  validateAthlete,
  validateSki,
} from '../www/js/engine/index.js';

console.log('=== alpine-sim Step 2 / Athlete v2.0 Verification Suite ===\n');

function loadCourseCompat(venuePath, courseId) {
  const venueJson = JSON.parse(fs.readFileSync(venuePath, 'utf8'));
  try {
    const t = loadCourseTerrain(venueJson, courseId);
    if (t) return t;
  } catch (_) {}
  try {
    const t = loadCourseTerrain({ venueData: venueJson, venue: venueJson, courseId });
    if (t) return t;
  } catch (_) {}
  const courseObj = Array.isArray(venueJson.courses)
    ? venueJson.courses.find((c) => c.id === courseId)
    : venueJson.courses?.[courseId];
  return loadCourseTerrain(courseObj, venueJson);
}

function generateCourseCompat(terrain, opts = {}) {
  try {
    const cp = generateCourse({ terrain, ...opts });
    if (cp && cp.gates) return cp;
  } catch (_) {}
  return generateCourse(terrain, opts);
}

// =========================================================================
// PART A: ATHLETE v2.0 SCHEMA, NATURES, FOG OF WAR & CEILING REGRESSION
// =========================================================================
assert.equal(ALPINE_NATURES.length, 13, 'Must have exactly 13 Alpine Natures');
assert.equal(INTRINSIC_RATING_KEYS.length, 7, 'Must have exactly 7 Intrinsic ratings');
assert.equal(CAREER_DNA_KEYS.length, 4, 'Must have exactly 4 Career DNA ratings');
assert.equal(EXTRINSIC_RATING_KEYS.length, 14, 'Must have exactly 14 core Extrinsic ratings (+ massKg + 4 disciplineCraft)');
assert.equal(AGING_CURVES.length, 3, 'Must have 3 symmetrical aging curves');

// Alpine Nature tier math (±5% / ±10% / ±15%) and formatting
assert.equal(getNatureModifiers('fierce', 1).deltas.attack, +0.05);
assert.equal(getNatureModifiers('fierce', 2).deltas.composure, -0.10);
assert.equal(getNatureModifiers('fearless', 3).deltas.nerve, +0.15);
assert.equal(getNatureModifiers('composed', 2).magnitude, 0);
assert.equal(formatNatureLabel('fierce', 2, 'roman'), 'Fierce II');
assert.equal(formatNatureLabel('fierce', 2, 'dots'), 'Fierce ●●○');
assert.equal(formatNatureLabel('composed', 1, 'dots'), 'Composed');

// Symmetrical aging curve check (pure window shift, never inflates peak above 1.0)
const early21 = getAgingCurvePhase(21, 'early_bloomer');
const late21 = getAgingCurvePhase(21, 'late_bloomer');
const early33 = getAgingCurvePhase(33, 'early_bloomer');
const late33 = getAgingCurvePhase(33, 'late_bloomer');
assert.ok(early21.quickness > late21.quickness, 'Early bloomer peaks earlier at age 21');
assert.ok(late33.strength > early33.strength, 'Late bloomer holds strength longer at age 33');
assert.ok(early21.quickness <= 1.0 && late33.racecraft <= 1.0, 'Aging curve never inflates ceiling above 1.0');

for (const presetId of PRESET_ATHLETE_IDS) {
  const p = createPresetAthlete(presetId);
  const v = validateAthlete(p);
  assert.equal(v.valid, true, `Preset ${presetId} failed validation: ${v.errors.join(', ')}`);
  assert.equal(p.health.injury.active, null, 'Healthy baseline must have health.injury.active === null');
}
assert.equal(computeCurrentHeight(1.85, 19, 'M'), 1.85);
assert.deepEqual(
  generateAiAthlete({ seed: 'det-42', tier: 'ec', gender: 'M' }),
  generateAiAthlete({ seed: 'det-42', tier: 'ec', gender: 'M' })
);

for (const tier of ATHLETE_TIERS) {
  for (let i = 0; i < 25; i += 1) {
    const a = generateAiAthlete({ seed: `ceil-${tier}-${i}`, tier, gender: i % 2 === 0 ? 'M' : 'W' });
    const v = validateAthlete(a);
    assert.equal(v.valid, true, `Generated AI failed validation: ${v.errors.join(', ')}`);
    const ceilings = computeExtrinsicCeilings(a.intrinsic, a.gender);
    for (const k of EXTRINSIC_RATING_KEYS) {
      assert.ok(a.extrinsic[k] <= ceilings[k], `AI ceiling breach on ${k}`);
    }
    for (const ck of DISCIPLINE_CRAFT_KEYS) {
      assert.ok(a.extrinsic.disciplineCraft[ck] <= ceilings.disciplineCraft[ck], `AI craft ceiling breach on ${ck}`);
    }
  }
}

// Fog of War 3 modes: authentic vs balanced vs open_sheet
const rookie = createPresetAthlete('entry_rookie_15');
const profAuth = getPublicProfile(rookie, { visibilityMode: 'authentic' });
const profBal = getPublicProfile(rookie, { visibilityMode: 'balanced' });
const profOpen = getPublicProfile(rookie, { visibilityMode: 'open_sheet' });

assert.equal(profAuth.intrinsicView.structuralResilience.status, 'unknown');
assert.equal(profAuth.nature, 'unknown');
assert.equal(profBal.nature, 'obsessive');
assert.equal(profOpen.intrinsicView.structuralResilience.value, 74);
assert.equal(profOpen.careerDnaView.workEthic.value, 88);
assert.equal(profOpen.natureLabel, 'Obsessive II');

recordScoutingEvent(rookie, 'crash_survived');
recordScoutingEvent(rookie, 'injury_suffered');
assert.ok(getPublicProfile(rookie).intrinsicView.structuralResilience.confidence >= 0.70);

// Equipment & Weather regression checks
const wcTech = createPresetAthlete('wc_ice_specialist');
const wcQuiver = createStarterQuiver(wcTech);
const freshGs = createSkiPair({ discipline: 'GS', tier: 'fis_race_stock', gender: 'M' });
assert.equal(validateSki(freshGs).valid, true);
const wornIce = applyRunWear(freshGs, { surface: 'injected_ice', discipline: 'GS' });
assert.ok(tuneSki(wornIce, 'dedicated_wc_serviceman').ski.edgeSharpness > tuneSki(wornIce, 'self_tuned').ski.edgeSharpness);

for (const preset of WEATHER_PRESETS) {
  const w = generateRaceWeather({ weatherPreset: preset, discipline: 'GS', seed: `w-${preset}` });
  assert.ok(w.actual.snowTempC <= -0.1);
}
const r1 = generateRaceWeather({ weatherPreset: 'bluebird_cold', discipline: 'GS', seed: 'r1-test' });
const r2 = evolveWeatherToRun2(r1, { seed: 'r2-test', discipline: 'GS', isNightRace: false });
assert.ok(r2.actual.snowTempC > r1.actual.snowTempC && r2.actual.rutMultiplier > r1.actual.rutMultiplier);

const suggestTest = suggestRaceSetup({
  skiTechTier: SKI_TECH_TIERS[3],
  forecast: r1.forecast,
  discipline: 'GS',
  athlete: wcTech,
  ski: wcQuiver.skis.GS,
  seed: 'sug-1',
});
assert.ok(suggestTest.recommendedWaxId && SKI_TECH_SPECS.dedicated_wc_serviceman.monthlyCostEur > 0);

// Synergy checks: Body-to-Ski Stiffness Match & Serviceman Feel ROI
const lightOnStiff = evaluateSkiStiffnessMatch({ massKg: 60, legStrength: 45, gender: 'M', skiStiffness: 0.94, discipline: 'GS' });
const heavyOnSoft = evaluateSkiStiffnessMatch({ massKg: 98, legStrength: 92, gender: 'M', skiStiffness: 0.52, discipline: 'DH', snowProfile: { iceWeight: 0.9 } });
const matchedSki = evaluateSkiStiffnessMatch({ massKg: 82, legStrength: 82, gender: 'M', skiStiffness: 0.76, discipline: 'GS' });
assert.equal(lightOnStiff.status, 'too_stiff');
assert.equal(heavyOnSoft.status, 'too_soft');
assert.equal(matchedSki.status, 'sweet_spot');
assert.ok(matchedSki.carvingDelta > lightOnStiff.carvingDelta && matchedSki.carvingDelta > heavyOnSoft.carvingDelta);

const rawWcRoi = evaluateServicemanFeelRoi({ skiTechTier: 'dedicated_wc_serviceman', carvingEdgeFeel: 35, courseLineIQ: 35 });
const eliteWcRoi = evaluateServicemanFeelRoi({ skiTechTier: 'dedicated_wc_serviceman', carvingEdgeFeel: 95, courseLineIQ: 92 });
const rawSelfRoi = evaluateServicemanFeelRoi({ skiTechTier: 'self_tuned', carvingEdgeFeel: 35, courseLineIQ: 35 });
const eliteSelfRoi = evaluateServicemanFeelRoi({ skiTechTier: 'self_tuned', carvingEdgeFeel: 95, courseLineIQ: 92 });
assert.ok(eliteWcRoi.carvingDelta > rawWcRoi.carvingDelta, 'Elite-feel skier must extract higher ROI from WC serviceman');
assert.ok(eliteSelfRoi.carvingDelta < rawSelfRoi.carvingDelta, 'Elite-feel skier must drop sharper on dull self-tuned skis');

console.log('[PASS] Athlete v2.0 schema, natures, fog of war, stiffness match & serviceman ROI green.');

// =========================================================================
// PART B: COMPLETE v2.0 SENSITIVITY AUDIT (ALL INTRINSIC + EXTRINSIC + HOOKS)
// =========================================================================
const baseAthlete = createPlayerAthlete({
  id: 'audit_base',
  name: 'Audit Baseline',
  age: 23,
  gender: 'M',
  intrinsic: {
    adultHeightM: 1.80,
    skeletalFrame: 'medium',
    fiberBias: 50,
    aerobicCeiling: 60,
    reflexProprioception: 60,
    structuralResilience: 60,
    speedNerve: 60,
    riskAppetite: 60,
    trainability: 60,
    nature: 'composed',
    natureTier: 1,
    careerDna: { workEthic: 60, bigStageNerve: 60, mentalResilience: 60, ambition: 60 },
  },
  extrinsic: {
    massKg: 80,
    legStrength: 60,
    coreStability: 60,
    stamina: 60,
    carvingEdgeFeel: 60,
    glidingAero: 60,
    quickFeetRhythm: 60,
    jumpTerrainTech: 60,
    recoverySave: 60,
    iceGrip: 60,
    softSlushFeel: 60,
    rutRoughHandling: 60,
    courseLineIQ: 60,
    raceComposure: 60,
    consistency: 60,
    disciplineCraft: { sl: 60, gs: 60, sg: 60, dh: 60 },
  },
});

const auditCond = {
  bibNumber: 25,
  airTempC: -4,
  snowTempC: -5,
  windSpeedMs: 3,
  windHeadingDeg: 180,
  visibility: 0.85,
  surfaceOverride: 'hard_packed',
  rutMultiplier: 1.1,
};

const baseBuilt = buildPhysicalSkier({
  athlete: baseAthlete,
  discipline: 'DH',
  raceConditions: auditCond,
  preRunTactics: { riskLevel: 0.55, lineChoice: 'balanced', tuckAggression: 0.70, jumpAbsorption: 0.65 },
  raceContext: { stakesPressure: 0.85, isBigStage: true },
  seed: 'audit-seed',
});

for (const [k, v] of Object.entries(baseBuilt.physicalSkier.skills)) {
  assert.ok(v >= 0.10 && v <= 1.00, `Skill ${k} out of Step 1 [0.10, 1.00]: ${v}`);
}

const serializeSnap = (built) => JSON.stringify(built.physicalSkier);
const baseSnap = serializeSnap(baseBuilt);

const intrinsicTests = [
  ['currentHeightM', (a) => { a.intrinsic.currentHeightM = 1.94; }],
  ['skeletalFrame', (a) => { a.intrinsic.skeletalFrame = 'heavy'; }],
  ['nature', (a) => { a.intrinsic.nature = 'fierce'; a.intrinsic.natureTier = 3; }],
  ['bigStageNerve', (a) => { a.intrinsic.careerDna.bigStageNerve = 94; }],
  ['crashYips', (a) => { a.condition.crashYips = 45; }],
  ['health.wear.knees', (a) => { a.health.wear.knees = 45; }],
  ...INTRINSIC_RATING_KEYS.map((k) => [k, (a) => { a.intrinsic[k] = 92; }]),
];

for (const [label, mutate] of intrinsicTests) {
  const clone = structuredClone(baseAthlete);
  mutate(clone);
  const built = buildPhysicalSkier({
    athlete: clone,
    discipline: 'DH',
    raceConditions: auditCond,
    preRunTactics: { riskLevel: 0.55, lineChoice: 'balanced', tuckAggression: 0.70, jumpAbsorption: 0.65 },
    raceContext: { stakesPressure: 0.85, isBigStage: true },
    seed: 'audit-seed',
  });
  assert.notEqual(
    serializeSnap(built),
    baseSnap,
    `v2.0 intrinsic/hook "${label}" had ZERO effect on physicalSkier!`
  );
}

const extrinsicTests = [
  ['massKg', (a) => { a.extrinsic.massKg = 92; }],
  ['disciplineCraft.dh', (a) => { a.extrinsic.disciplineCraft.dh = 92; }],
  ...EXTRINSIC_RATING_KEYS.map((k) => [k, (a) => { a.extrinsic[k] = 92; }]),
];

for (const [label, mutate] of extrinsicTests) {
  const clone = structuredClone(baseAthlete);
  mutate(clone);
  const built = buildPhysicalSkier({
    athlete: clone,
    discipline: 'DH',
    raceConditions: auditCond,
    preRunTactics: { riskLevel: 0.55, lineChoice: 'balanced', tuckAggression: 0.70, jumpAbsorption: 0.65 },
    raceContext: { stakesPressure: 0.85, isBigStage: true },
    seed: 'audit-seed',
  });
  assert.notEqual(
    serializeSnap(built),
    baseSnap,
    `v2.0 extrinsic "${label}" had ZERO effect on physicalSkier!`
  );
}
console.log('[PASS] Sensitivity audit: ALL v2.0 Intrinsic, Nature, BigStage, Yips, Wear & Extrinsic stats drive physicalSkier.');

// =========================================================================
// PART C: END-TO-END STEP 1 PHYSICS VERIFICATION (KITZBÜHEL & SCHLADMING)
// =========================================================================
const streifTerrain = loadCourseCompat('www/data/venues/kitzbuehel.json', 'streif_dh');
const planaiGsTerrain = loadCourseCompat('www/data/venues/schladming.json', 'planai_gs');

const streifCourse = generateCourseCompat(streifTerrain, { seed: 'streif-step23', setterProfile: 'classic' });
const planaiGsCourse = generateCourseCompat(planaiGsTerrain, { seed: 'planai-gs-step23', setterProfile: 'classic' });

function runAvgFinishedTime(terrain, coursePlan, buildFn, raceConditions, runs = 5) {
  let sum = 0;
  let finished = 0;
  let dnfs = 0;
  for (let i = 0; i < runs; i += 1) {
    const built = buildFn(`sim-seed-${i}`);
    const res = simulateRun({
      terrain,
      coursePlan,
      physicalSkier: built.physicalSkier,
      raceConditions,
      seed: `phys-seed-${i}`,
      recordTrace: false,
    });
    if (res.status === 'FINISHED') {
      sum += res.timeSec;
      finished += 1;
    } else {
      dnfs += 1;
    }
  }
  return { avgTime: finished > 0 ? sum / finished : Infinity, finished, dnfs };
}

// --- Experiment 1: Ice Retention Specialist vs Slush Retention Specialist (Planai GS) ---
const iceTwin = createPlayerAthlete({
  id: 'twin_ice',
  name: 'Ice Specialist',
  age: 26,
  tier: 'wc',
  intrinsic: {
    adultHeightM: 1.80, skeletalFrame: 'medium', fiberBias: 62, aerobicCeiling: 80,
    reflexProprioception: 85, structuralResilience: 78, speedNerve: 78, trainability: 80, riskAppetite: 55,
    nature: 'composed', natureTier: 1,
  },
  extrinsic: {
    massKg: 82, legStrength: 86, coreStability: 86, stamina: 84, carvingEdgeFeel: 88,
    glidingAero: 84, quickFeetRhythm: 85, jumpTerrainTech: 80, recoverySave: 84,
    iceGrip: 98, softSlushFeel: 35, rutRoughHandling: 82, courseLineIQ: 86, raceComposure: 88, consistency: 95,
    disciplineCraft: { sl: 84, gs: 90, sg: 80, dh: 74 },
  },
  skiTechTier: 'dedicated_wc_serviceman',
});

const slushTwin = createPlayerAthlete({
  id: 'twin_slush',
  name: 'Slush Specialist',
  age: 26,
  tier: 'wc',
  intrinsic: structuredClone(iceTwin.intrinsic),
  extrinsic: {
    ...structuredClone(iceTwin.extrinsic),
    iceGrip: 35,
    softSlushFeel: 98,
  },
  skiTechTier: 'dedicated_wc_serviceman',
});

const gsSki = createSkiPair({ discipline: 'GS', gender: 'M', tier: 'wc_service_course', athleteMassKg: 82 });
const safeTactics = { riskLevel: 0.48, lineChoice: 'balanced', tuckAggression: 0.65, jumpAbsorption: 0.72 };

const iceWeather = generateRaceWeather({
  weatherPreset: 'bluebird_cold',
  discipline: 'GS',
  seed: 'ice-battle',
  forceSurfaceOverride: 'injected_ice',
});
const slushWeather = generateRaceWeather({
  weatherPreset: 'warm_foehn_spring',
  discipline: 'GS',
  seed: 'slush-battle',
});

const iceSpecOnIce = runAvgFinishedTime(
  planaiGsTerrain,
  planaiGsCourse,
  (s) => buildPhysicalSkier({ athlete: iceTwin, discipline: 'GS', ski: gsSki, waxId: 'ff_wc_powder_cold', raceConditions: buildRaceConditionsForBib(iceWeather, 5), weatherMeta: iceWeather, preRunTactics: safeTactics, seed: s }),
  buildRaceConditionsForBib(iceWeather, 5),
  3
);
const slushSpecOnIce = runAvgFinishedTime(
  planaiGsTerrain,
  planaiGsCourse,
  (s) => buildPhysicalSkier({ athlete: slushTwin, discipline: 'GS', ski: gsSki, waxId: 'ff_wc_powder_cold', raceConditions: buildRaceConditionsForBib(iceWeather, 5), weatherMeta: iceWeather, preRunTactics: safeTactics, seed: s }),
  buildRaceConditionsForBib(iceWeather, 5),
  3
);

const iceSpecOnSlush = runAvgFinishedTime(
  planaiGsTerrain,
  planaiGsCourse,
  (s) => buildPhysicalSkier({ athlete: iceTwin, discipline: 'GS', ski: gsSki, waxId: 'ff_wc_powder_warm', raceConditions: buildRaceConditionsForBib(slushWeather, 5), weatherMeta: slushWeather, preRunTactics: safeTactics, seed: s }),
  buildRaceConditionsForBib(slushWeather, 5),
  3
);
const slushSpecOnSlush = runAvgFinishedTime(
  planaiGsTerrain,
  planaiGsCourse,
  (s) => buildPhysicalSkier({ athlete: slushTwin, discipline: 'GS', ski: gsSki, waxId: 'ff_wc_powder_warm', raceConditions: buildRaceConditionsForBib(slushWeather, 5), weatherMeta: slushWeather, preRunTactics: safeTactics, seed: s }),
  buildRaceConditionsForBib(slushWeather, 5),
  3
);

assert.ok(
  iceSpecOnIce.avgTime < slushSpecOnIce.avgTime,
  `Ice specialist (${iceSpecOnIce.avgTime.toFixed(2)}s) must beat Slush specialist (${slushSpecOnIce.avgTime.toFixed(2)}s) on injected ice`
);
assert.ok(
  slushSpecOnSlush.avgTime < iceSpecOnSlush.avgTime,
  `Slush specialist (${slushSpecOnSlush.avgTime.toFixed(2)}s) must beat Ice specialist (${iceSpecOnSlush.avgTime.toFixed(2)}s) in warm spring snow`
);

// --- Experiment 2: Cheap Club Skis vs WC Service Course Skis (Streif DH) ---
const dhWeather = generateRaceWeather({
  weatherPreset: 'bluebird_cold',
  discipline: 'DH',
  seed: 'streif-gear',
  forceSurfaceOverride: 'injected_ice',
});
const dhCond = buildRaceConditionsForBib(dhWeather, 3);
const dhTester = createPresetAthlete('wc_composed_technician');
const cheapDhSki = createSkiPair({ discipline: 'DH', gender: 'W', tier: 'used_club', athleteMassKg: dhTester.extrinsic.massKg });
const wcDhSki = createSkiPair({ discipline: 'DH', gender: 'W', tier: 'wc_service_course', athleteMassKg: dhTester.extrinsic.massKg });

const cheapGearRun = runAvgFinishedTime(
  streifTerrain,
  streifCourse,
  (s) => buildPhysicalSkier({
    athlete: dhTester, discipline: 'DH', ski: cheapDhSki,
    suit: { suitAero: 0.62 }, waxId: 'ff_universal_bulk', skiTechTier: 'self_tuned',
    raceConditions: dhCond, weatherMeta: dhWeather, preRunTactics: safeTactics, seed: s,
  }),
  dhCond,
  3
);
const wcGearRun = runAvgFinishedTime(
  streifTerrain,
  streifCourse,
  (s) => buildPhysicalSkier({
    athlete: dhTester, discipline: 'DH', ski: wcDhSki,
    suit: { suitAero: 0.97 }, waxId: 'ff_wc_powder_cold', skiTechTier: 'dedicated_wc_serviceman',
    raceConditions: dhCond, weatherMeta: dhWeather, preRunTactics: safeTactics, seed: s,
  }),
  dhCond,
  3
);
assert.ok(
  wcGearRun.avgTime < cheapGearRun.avgTime - 1.5,
  `WC gear (${wcGearRun.avgTime.toFixed(2)}s) should beat used club setup (${cheapGearRun.avgTime.toFixed(2)}s) by >1.5s on the Streif`
);

// --- Experiment 3: Wax Hit vs Wax Miss (Streif DH Warm Slush) ---
const warmDhWeather = generateRaceWeather({
  weatherPreset: 'warm_foehn_spring',
  discipline: 'DH',
  seed: 'streif-warm-wax',
});
const warmDhCond = buildRaceConditionsForBib(warmDhWeather, 4);

const waxHitRun = runAvgFinishedTime(
  streifTerrain,
  streifCourse,
  (s) => buildPhysicalSkier({
    athlete: dhTester, discipline: 'DH', ski: wcDhSki,
    waxId: 'ff_wc_powder_warm', skiTechTier: 'dedicated_wc_serviceman',
    raceConditions: warmDhCond, weatherMeta: warmDhWeather, preRunTactics: safeTactics, seed: s,
  }),
  warmDhCond,
  3
);
const waxMissRun = runAvgFinishedTime(
  streifTerrain,
  streifCourse,
  (s) => buildPhysicalSkier({
    athlete: dhTester, discipline: 'DH', ski: wcDhSki,
    waxId: 'ff_arctic_polar', skiTechTier: 'dedicated_wc_serviceman',
    raceConditions: warmDhCond, weatherMeta: warmDhWeather, preRunTactics: safeTactics, seed: s,
  }),
  warmDhCond,
  3
);
assert.ok(
  waxHitRun.avgTime < waxMissRun.avgTime - 0.8,
  `Wax Hit (${waxHitRun.avgTime.toFixed(2)}s) must decisively beat Wax Miss (${waxMissRun.avgTime.toFixed(2)}s)`
);

// --- Experiment 4: Fearless III vs Calculated III Autonomous Tactical Override ---
const daredevil = createPresetAthlete('wc_speed_daredevil');
const composed = createPresetAthlete('wc_composed_technician');
const identicalConservativePlan = { riskLevel: 0.35, lineChoice: 'round', tuckAggression: 0.60, jumpAbsorption: 0.80 };

const dareBuilt = buildPhysicalSkier({
  athlete: daredevil,
  discipline: 'DH',
  raceConditions: dhCond,
  weatherMeta: dhWeather,
  preRunTactics: identicalConservativePlan,
  raceContext: { stakesPressure: 0.9 },
  seed: 'override-test',
});
const compBuilt = buildPhysicalSkier({
  athlete: composed,
  discipline: 'DH',
  raceConditions: dhCond,
  weatherMeta: dhWeather,
  preRunTactics: identicalConservativePlan,
  raceContext: { stakesPressure: 0.9 },
  seed: 'override-test',
});

assert.ok(
  dareBuilt.physicalSkier.tactics.riskLevel > compBuilt.physicalSkier.tactics.riskLevel + 0.15,
  'Fearless III daredevil must autonomously push far higher risk than Calculated III technician'
);
assert.notEqual(
  dareBuilt.physicalSkier.tactics.lineChoice,
  identicalConservativePlan.lineChoice,
  'Fearless III daredevil should autonomously tighten line choice off a conservative round plan'
);

// --- Experiment 5: Glass Knees (18 + 58% wear) vs Iron Knees (96 + 94% wear) 100 DH Crashes ---
const glassKnees = createPresetAthlete('glass_knees_phenom');
const ironKnees = createPresetAthlete('iron_knees_grinder');
const crankedSki = createSkiPair({ discipline: 'DH', tier: 'wc_service_course', dinSetting: 19, athleteMassKg: 84 });
const safeSki = createSkiPair({ discipline: 'DH', tier: 'fis_race_stock', dinSetting: 14, athleteMassKg: 91 });

const mockCrashSim = {
  status: 'DNF',
  dnf: { reason: 'edge_catch_crash', injury: { severity: 'moderate' } },
  telemetrySummary: { maxSpeedKmh: 118, peakGLoad: 3.9 },
};

let glassSevere = 0;
let glassDays = 0;
let ironSevere = 0;
let ironDays = 0;
for (let i = 0; i < 100; i += 1) {
  const gInj = evaluatePostRunInjury(mockCrashSim, glassKnees, { ski: crankedSki, discipline: 'DH', seed: `inj-${i}` });
  const iInj = evaluatePostRunInjury(mockCrashSim, ironKnees, { ski: safeSki, discipline: 'DH', seed: `inj-${i}` });
  glassDays += gInj.recoveryDays;
  ironDays += iInj.recoveryDays;
  if (gInj.severity === 'severe_ligament' || gInj.severity === 'season_ending_acl') glassSevere += 1;
  if (iInj.severity === 'severe_ligament' || iInj.severity === 'season_ending_acl') ironSevere += 1;
}
assert.ok(glassSevere > ironSevere + 30, `Glass Knees severe injuries (${glassSevere}%) should vastly exceed Iron Knees (${ironSevere}%)`);
assert.ok(glassDays > ironDays * 4, 'Glass Knees average recovery days should dwarf Iron Knees');

console.log('[PASS] All 5 Step 1 + Athlete v2.0 live physics integration experiments verified:');
console.table([
  {
    experiment: '1a. Planai GS (Injected Ice)',
    sideA: `Ice Spec: ${iceSpecOnIce.avgTime.toFixed(2)}s`,
    sideB: `Slush Spec: ${slushSpecOnIce.avgTime.toFixed(2)}s`,
    delta: `${(slushSpecOnIce.avgTime - iceSpecOnIce.avgTime).toFixed(2)}s to Ice Spec`,
  },
  {
    experiment: '1b. Planai GS (Warm Spring)',
    sideA: `Slush Spec: ${slushSpecOnSlush.avgTime.toFixed(2)}s`,
    sideB: `Ice Spec: ${iceSpecOnSlush.avgTime.toFixed(2)}s`,
    delta: `${(iceSpecOnSlush.avgTime - slushSpecOnSlush.avgTime).toFixed(2)}s to Slush Spec`,
  },
  {
    experiment: '2. Streif DH (Gear Tier)',
    sideA: `WC Service: ${wcGearRun.avgTime.toFixed(2)}s`,
    sideB: `Used Club: ${cheapGearRun.avgTime.toFixed(2)}s`,
    delta: `${(cheapGearRun.avgTime - wcGearRun.avgTime).toFixed(2)}s faster on WC`,
  },
  {
    experiment: '3. Streif DH (Warm Wax)',
    sideA: `Wax Hit: ${waxHitRun.avgTime.toFixed(2)}s`,
    sideB: `Polar Miss: ${waxMissRun.avgTime.toFixed(2)}s`,
    delta: `${(waxMissRun.avgTime - waxHitRun.avgTime).toFixed(2)}s lost to bad wax`,
  },
  {
    experiment: '4. Tactical Override (Plan=0.35)',
    sideA: `Fearless III: risk ${dareBuilt.physicalSkier.tactics.riskLevel} (${dareBuilt.physicalSkier.tactics.lineChoice})`,
    sideB: `Calculated III: risk ${compBuilt.physicalSkier.tactics.riskLevel} (${compBuilt.physicalSkier.tactics.lineChoice})`,
    delta: `+${(dareBuilt.physicalSkier.tactics.riskLevel - compBuilt.physicalSkier.tactics.riskLevel).toFixed(2)} autonomous risk`,
  },
  {
    experiment: '5. 100 DH Crashes (Resilience + Wear)',
    sideA: `Glass Knees (18): ${glassSevere}% ACL, ${(glassDays / 100).toFixed(0)}d avg`,
    sideB: `Iron Knees (96): ${ironSevere}% ACL, ${(ironDays / 100).toFixed(0)}d avg`,
    delta: `${(glassDays / Math.max(1, ironDays)).toFixed(1)}x rehab burden`,
  },
]);

// 6. Dedicated Junior Intake Generator (generateRookie / generateRookieClass)
{
  const r1 = generateRookie({ seed: 'test-rookie-det', gender: 'W', seasonYear: 2027 });
  const r2 = generateRookie({ seed: 'test-rookie-det', gender: 'W', seasonYear: 2027 });
  assert.deepEqual(r1, r2, 'generateRookie must be deterministic');
  assert.equal(r1.tier, 'entry');
  assert.equal(r1.bioSource, 'generated_rookie');
  assert.ok(r1.age >= 15 && r1.age <= 18);
  assert.ok(r1.intrinsic.currentHeightM < r1.intrinsic.adultHeightM, 'teen rookie must still be growing');

  const batch = generateRookieClass({ seed: 'test-rookie-batch', count: 40, seasonYear: 2027 });
  assert.equal(batch.length, 40);
  for (const r of batch) {
    const chk = validateAthlete(r);
    assert.equal(chk.valid, true, `Rookie ${r.id} invalid: ${chk.errors.join('; ')}`);
    const ceils = computeExtrinsicCeilings(r.intrinsic, r.gender);
    for (const [k, v] of Object.entries(r.extrinsic)) {
      if (k === 'massKg' || k === 'disciplineCraft') continue;
      assert.ok(v <= ceils[k], `Rookie ceiling violation on ${k}: ${v} > ${ceils[k]}`);
    }
    for (const [ck, cv] of Object.entries(r.extrinsic.disciplineCraft)) {
      assert.ok(cv <= ceils.disciplineCraft[ck], `Rookie craft ceiling violation on ${ck}`);
    }
  }
  console.log('[PASS] generateRookie() & generateRookieClass() determinism, growth & AI ceilings verified.');
}

console.log('\nALL ATHLETE v2.0 + PHYSICS INTEGRATION CHECKS PASSED.');
