import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  // Step 1 re-exports via engine/index.js
  loadCourseTerrain,
  generateCourse,
  simulateRun,
  // Step 2 re-exports via engine/index.js
  ATHLETE_TIERS,
  INTRINSIC_RATING_KEYS,
  EXTRINSIC_RATING_KEYS,
  PRESET_ATHLETE_IDS,
  SKI_TECH_TIERS,
  SKI_TECH_SPECS,
  WEATHER_PRESETS,
  applyRunWear,
  buildPhysicalSkier,
  buildRaceConditionsForBib,
  computeCurrentHeight,
  computeExtrinsicCeilings,
  computeWaxMatch,
  createPlayerAthlete,
  createPresetAthlete,
  createSkiPair,
  createStarterQuiver,
  evaluatePostRunInjury,
  evolveWeatherToRun2,
  generateAiAthlete,
  generateRaceWeather,
  getPublicProfile,
  recordScoutingEvent,
  suggestRaceSetup,
  tuneSki,
  validateAthlete,
  validateSki,
} from '../www/js/engine/index.js';

console.log('=== alpine-sim Step 2 Full Verification Suite (2.1 + 2.2 + 2.3 Physics Integration) ===\n');

// Compatibility helpers for Step 1 terrain/course loaders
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
// PART A: STEP 2.1 + 2.2 REGRESSION CHECKS
// =========================================================================
for (const presetId of PRESET_ATHLETE_IDS) {
  assert.equal(validateAthlete(createPresetAthlete(presetId)).valid, true);
}
assert.equal(computeCurrentHeight(1.85, 19, 'M'), 1.85);
assert.deepEqual(
  generateAiAthlete({ seed: 'det-42', tier: 'ec', gender: 'M' }),
  generateAiAthlete({ seed: 'det-42', tier: 'ec', gender: 'M' })
);
for (const tier of ATHLETE_TIERS) {
  for (let i = 0; i < 25; i += 1) {
    const a = generateAiAthlete({ seed: `ceil-${tier}-${i}`, tier, gender: i % 2 === 0 ? 'M' : 'W' });
    const ceilings = computeExtrinsicCeilings(a.intrinsic, a.gender);
    for (const k of EXTRINSIC_RATING_KEYS) {
      assert.ok(a.extrinsic[k] <= ceilings[k], `AI ceiling breach on ${k}`);
    }
  }
}

const rookie = createPresetAthlete('entry_rookie_15');
assert.equal(getPublicProfile(rookie).intrinsicView.structuralResilience.status, 'unknown');
recordScoutingEvent(rookie, 'crash_survived');
recordScoutingEvent(rookie, 'injury_suffered');
assert.ok(getPublicProfile(rookie).intrinsicView.structuralResilience.confidence >= 0.70);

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
console.log('[PASS] Step 2.1 + 2.2 regression checks green via www/js/engine/index.js.');

// =========================================================================
// PART B: COMPLETE 8 INTRINSIC + 16 EXTRINSIC SENSITIVITY AUDIT
// =========================================================================
const baseAthlete = createPlayerAthlete({
  id: 'audit_base',
  name: 'Audit Baseline',
  age: 23,
  gender: 'M',
  intrinsic: {
    adultHeightM: 1.80,
    skeletalFrame: 'medium',
    fastTwitch: 60,
    slowTwitch: 60,
    reflexProprioception: 60,
    structuralResilience: 60,
    fearThreshold: 60,
    trainability: 60,
    riskAppetite: 60,
  },
  extrinsic: {
    massKg: 80,
    legStrength: 60,
    coreStability: 60,
    stamina: 60,
    carvingEdgeFeel: 60,
    glidingAero: 60,
    quickFeetRhythm: 60,
    startPush: 60,
    jumpTerrainTech: 60,
    recoverySave: 60,
    iceGrip: 60,
    softSlushFeel: 60,
    rutRoughHandling: 60,
    courseLineIQ: 60,
    raceComposure: 60,
    consistency: 60,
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
  seed: 'audit-seed',
});

// Verify Step 1 bounds strictly
for (const [k, v] of Object.entries(baseBuilt.physicalSkier.skills)) {
  assert.ok(v >= 0.10 && v <= 1.00, `Skill ${k} out of Step 1 [0.10, 1.00]: ${v}`);
}

const serializeSnap = (built) => JSON.stringify(built.physicalSkier);
const baseSnap = serializeSnap(baseBuilt);

// Test every Intrinsic attribute (height, frame + 7 ratings)
const intrinsicTests = [
  ['currentHeightM', (a) => { a.intrinsic.currentHeightM = 1.94; }],
  ['skeletalFrame', (a) => { a.intrinsic.skeletalFrame = 'heavy'; }],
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
    seed: 'audit-seed',
  });
  assert.notEqual(
    serializeSnap(built),
    baseSnap,
    `Intrinsic attribute "${label}" had ZERO effect on physicalSkier!`
  );
}

// Test every Extrinsic attribute (massKg + 15 ratings)
const extrinsicTests = [
  ['massKg', (a) => { a.extrinsic.massKg = 92; }],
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
    seed: 'audit-seed',
  });
  assert.notEqual(
    serializeSnap(built),
    baseSnap,
    `Extrinsic attribute "${label}" had ZERO effect on physicalSkier!`
  );
}
console.log('[PASS] Sensitivity audit: ALL 8 Intrinsic pillars & ALL 16 Extrinsic stats measurably drive physicalSkier.');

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

// --- Experiment 1: Ice Specialist vs Slush Bruiser on Injected Ice vs Warm Slush (Planai GS) ---
// Create matched-overall twin athletes differing primarily on Ice vs Slush + Rut Mastery
const iceTwin = createPlayerAthlete({
  id: 'twin_ice',
  name: 'Ice Specialist',
  age: 26,
  tier: 'wc',
  intrinsic: {
    adultHeightM: 1.80, skeletalFrame: 'medium', fastTwitch: 82, slowTwitch: 80,
    reflexProprioception: 85, structuralResilience: 78, fearThreshold: 78, trainability: 80, riskAppetite: 55,
  },
  extrinsic: {
    massKg: 82, legStrength: 86, coreStability: 86, stamina: 84, carvingEdgeFeel: 88,
    glidingAero: 84, quickFeetRhythm: 85, startPush: 84, jumpTerrainTech: 80, recoverySave: 84,
    iceGrip: 98, softSlushFeel: 35, rutRoughHandling: 82, courseLineIQ: 86, raceComposure: 88, consistency: 95,
  },
  skiTechTier: 'dedicated_wc_serviceman',
});

const slushTwin = createPlayerAthlete({
  id: 'twin_slush',
  name: 'Slush Specialist',
  age: 26,
  tier: 'wc',
  intrinsic: { ...iceTwin.intrinsic },
  extrinsic: {
    ...iceTwin.extrinsic,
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

// --- Experiment 3: Wax Hit vs Wax Miss (Same Athlete, Same WC Skis, Streif DH Warm Slush) ---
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

// --- Experiment 4: Reckless Daredevil vs Composed Ice-Cold Autonomous Tactical Override ---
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
  'Daredevil must autonomously push far higher risk than Ice-Cold technician under identical conservative coaching'
);
assert.notEqual(
  dareBuilt.physicalSkier.tactics.lineChoice,
  identicalConservativePlan.lineChoice,
  'Daredevil should autonomously tighten line choice off a conservative round plan'
);

// --- Experiment 5: Glass Knees (18) vs Iron Knees (96) Post-Crash Injury Audit (100 Crashes) ---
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

console.log('[PASS] All 5 Step 1 + Step 2 live physics integration experiments verified:');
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
    sideA: `Daredevil: risk ${dareBuilt.physicalSkier.tactics.riskLevel} (${dareBuilt.physicalSkier.tactics.lineChoice})`,
    sideB: `Ice-Cold: risk ${compBuilt.physicalSkier.tactics.riskLevel} (${compBuilt.physicalSkier.tactics.lineChoice})`,
    delta: `+${(dareBuilt.physicalSkier.tactics.riskLevel - compBuilt.physicalSkier.tactics.riskLevel).toFixed(2)} autonomous risk`,
  },
  {
    experiment: '5. 100 DH Crashes (Resilience)',
    sideA: `Glass Knees (18): ${glassSevere}% ACL, ${(glassDays / 100).toFixed(0)}d avg`,
    sideB: `Iron Knees (96): ${ironSevere}% ACL, ${(ironDays / 100).toFixed(0)}d avg`,
    delta: `${(glassDays / Math.max(1, ironDays)).toFixed(1)}x rehab burden`,
  },
]);

console.log('\nALL STEP 2.1 + 2.2 + 2.3 CHECKS PASSED.');
