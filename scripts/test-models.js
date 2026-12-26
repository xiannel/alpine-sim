import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  loadCourseTerrain,
  generateCourse,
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
  buildRaceConditionsForBib,
  computeCurrentHeight,
  computeExtrinsicCeilings,
  createPlayerAthlete,
  createPresetAthlete,
  createSkiPair,
  createStarterQuiver,
  evaluatePostRunInjury,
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

console.log('[PASS] Athlete v2.0 schema, natures, fog of war, equipment & weather green.');

// =========================================================================
// PART B: POST-RUN INJURY MODEL (injury.js)
// =========================================================================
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
console.log(`[PASS] evaluatePostRunInjury verified: Glass Knees severe=${glassSevere}% (${glassDays}d) vs Iron Knees severe=${ironSevere}% (${ironDays}d)`);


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
