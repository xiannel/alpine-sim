import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {
  loadCourseTerrain,
  generateCourse,
  simulateRun,
  DISCIPLINES,
} from '../www/js/engine/index.js';

const kitz = JSON.parse(await fs.readFile('www/data/venues/kitzbuehel.json', 'utf8'));
const schlad = JSON.parse(await fs.readFile('www/data/venues/schladming.json', 'utf8'));

// Synthetic Entry League / Age-15 hill using identical Unified Tier-1 format
const entryVenue = {
  schemaVersion: 1,
  id: 'entry_alps',
  name: 'Obertauern Local FIS Hill',
  country: 'AUT',
  climate: { typicalAirTempC: -5, typicalSnowSurface: 'hard_packed' },
  courses: [
    {
      id: 'entry_sl',
      name: 'Entry League Slalom',
      disciplines: ['SL'],
      gender: 'M',
      homologationTier: 'ENTRY',
      defaultSurface: 'hard_packed',
      sectors: [
        { id: 'e1', name: 'Upper Pitch', startS: 0, endS: 190 },
        { id: 'e2', name: 'Finish Flats', startS: 190, endS: 380 },
      ],
      waypoints: [
        { s: 0,   elevationM: 1730, headingDeg: 10, widthLeftM: 18, widthRightM: 18, camberDeg: 2 },
        { s: 180, elevationM: 1672, headingDeg: 20, widthLeftM: 20, widthRightM: 18, camberDeg: -4 },
        { s: 380, elevationM: 1600, headingDeg: 12, widthLeftM: 20, widthRightM: 20, camberDeg: 0 },
      ],
    },
  ],
};

const wcElite = {
  id: 'wc_elite_m',
  name: 'WC Elite Benchmark',
  gender: 'M',
  massKg: 85,
  heightM: 1.82,
  skills: {
    carving: 0.92,
    gliding: 0.90,
    agility: 0.90,
    strength: 0.92,
    endurance: 0.88,
    balance: 0.90,
    airSense: 0.90,
    lineIQ: 0.92,
    composure: 0.90,
    startExplosiveness: 0.88,
  },
  equipment: {
    stiffness: 0.85,
    edgeSharpness: 0.94,
    waxMatch: 0.93,
    suitAero: 0.92,
  },
  tactics: {
    riskLevel: 0.58,
    lineChoice: 'balanced',
    tuckAggression: 0.80,
    jumpAbsorption: 0.70,
  },
};

const youthRookie = {
  id: 'youth_15_m',
  name: 'Age-15 Entry Prospect',
  gender: 'M',
  massKg: 62,
  heightM: 1.68,
  skills: {
    carving: 0.55,
    gliding: 0.52,
    agility: 0.60,
    strength: 0.48,
    endurance: 0.55,
    balance: 0.58,
    airSense: 0.50,
    lineIQ: 0.54,
    composure: 0.55,
    startExplosiveness: 0.56,
  },
  equipment: {
    stiffness: 0.55,
    edgeSharpness: 0.78,
    waxMatch: 0.75,
    suitAero: 0.65,
  },
  tactics: {
    riskLevel: 0.45,
    lineChoice: 'balanced',
    tuckAggression: 0.60,
    jumpAbsorption: 0.55,
  },
};

console.log('=== STEP 1.4 PHYSICS BENCHMARK SUITE ===\n');

// 1. Strict 4-discipline check
assert.deepEqual(DISCIPLINES, ['DH', 'SG', 'GS', 'SL']);

// 2. Determinism check (exact replay to 0.001s)
const dhTerrain = loadCourseTerrain(kitz, 'streif_dh');
const dhPlan = generateCourse(dhTerrain, { seed: 'det-2027', setterProfile: 'classic' });
const repA = simulateRun({ terrain: dhTerrain, coursePlan: dhPlan, physicalSkier: wcElite, seed: 'same' });
const repB = simulateRun({ terrain: dhTerrain, coursePlan: dhPlan, physicalSkier: wcElite, seed: 'same' });
assert.deepEqual(repA, repB, 'Identical inputs + seed must produce bit-identical simulation results');
console.log('PASS: 50 Hz run simulation determinism verified.');

// 3. All 4 WC Disciplines + Bib #1 vs Bib #55 Rut Degradation
console.log('\n--- World Cup 4-Discipline Benchmark (Bib #1 vs Bib #55) ---');
const wcTargets = [
  { venue: kitz, courseId: 'streif_dh', timeRange: [100, 128], speedRange: [95, 160], expectJump: true },
  { venue: kitz, courseId: 'streifalm_sg', timeRange: [65, 95], speedRange: [80, 130], expectJump: false },
  { venue: schlad, courseId: 'planai_gs', timeRange: [60, 84], speedRange: [55, 92], expectJump: false },
  { venue: schlad, courseId: 'planai_sl', timeRange: [44, 68], speedRange: [32, 66], expectJump: false },
];

for (const cfg of wcTargets) {
  const terrain = loadCourseTerrain(cfg.venue, cfg.courseId);
  const plan = generateCourse(terrain, { seed: 'bench-2027', setterProfile: 'classic' });
  assert(plan.stats.fisLegal, `${cfg.courseId} generated course must be FIS-legal`);

  const r1 = simulateRun({
    terrain,
    coursePlan: plan,
    physicalSkier: wcElite,
    raceConditions: { bibNumber: 1 },
    seed: 'wc-run',
    recordTrace: cfg.courseId === 'streif_dh',
    traceHz: 5,
  });

  // For Bib #55 rut comparison, use a calm line so we measure clean snow-degradation delta
  const calmSkier = { ...wcElite, tactics: { ...wcElite.tactics, riskLevel: 0.45 } };
  const c1 = simulateRun({
    terrain,
    coursePlan: plan,
    physicalSkier: calmSkier,
    raceConditions: { bibNumber: 1, airTempC: -2 },
    seed: 'rut-cmp',
  });
  const c55 = simulateRun({
    terrain,
    coursePlan: plan,
    physicalSkier: calmSkier,
    raceConditions: { bibNumber: 55, airTempC: -2 },
    seed: 'rut-cmp',
  });

  assert.equal(r1.status, 'FINISHED', `${cfg.courseId} Bib #1 elite should finish (got ${r1.dnf?.reason})`);
  assert(
    r1.timeSec >= cfg.timeRange[0] && r1.timeSec <= cfg.timeRange[1],
    `${cfg.courseId} time ${r1.timeSec}s outside realistic [${cfg.timeRange}]`
  );
  assert(
    r1.telemetrySummary.maxSpeedKmh >= cfg.speedRange[0] &&
      r1.telemetrySummary.maxSpeedKmh <= cfg.speedRange[1],
    `${cfg.courseId} max speed ${r1.telemetrySummary.maxSpeedKmh} outside [${cfg.speedRange}]`
  );
  if (cfg.expectJump) {
    assert(r1.telemetrySummary.jumpsCount >= 1, `${cfg.courseId} expected ballistic jump(s)`);
  }
  assert(r1.splits.length > 0, `${cfg.courseId} should emit sector splits`);

  if (cfg.courseId === 'streif_dh') {
    assert(Array.isArray(r1.trace) && r1.trace.length > 200, 'Expected 5 Hz telemetry trace for 2D viewer');
  }

  let rutDeltaStr = '';
  if (c1.status === 'FINISHED' && c55.status === 'FINISHED') {
    const delta = c55.timeSec - c1.timeSec;
    assert(delta > 0.15, `${cfg.courseId} expected Bib #55 rut penalty > 0.15s, got ${delta.toFixed(3)}s`);
    assert(
      c55.telemetrySummary.avgRutDepth > c1.telemetrySummary.avgRutDepth,
      `${cfg.courseId} expected higher rut depth for Bib #55`
    );
    rutDeltaStr = `Bib#55 rut penalty: +${delta.toFixed(2)}s (rut=${c55.telemetrySummary.avgRutDepth.toFixed(2)})`;
  } else {
    rutDeltaStr = `Bib#55 DNF (${c55.dnf?.reason})`;
  }

  console.log(
    `PASS [${plan.discipline}] ${cfg.courseId.padEnd(13)} | ` +
    `time=${r1.timeSec.toFixed(2)}s | avg=${r1.telemetrySummary.avgSpeedKmh} max=${r1.telemetrySummary.maxSpeedKmh}km/h | ` +
    `maxG=${r1.telemetrySummary.maxGLoad} | jumps=${r1.telemetrySummary.jumpsCount}(${r1.telemetrySummary.longestJumpM}m) | ${rutDeltaStr}`
  );
}

// 4. Entry League / Age-15 Unified Tier-1 Check
const entryTerrain = loadCourseTerrain(entryVenue, 'entry_sl');
const entryPlan = generateCourse(entryTerrain, { seed: 'entry-2027', setterProfile: 'classic' });
const entryRun = simulateRun({
  terrain: entryTerrain,
  coursePlan: entryPlan,
  physicalSkier: youthRookie,
  raceConditions: { bibNumber: 12 },
  seed: 'youth-1',
});
assert.equal(entryRun.status, 'FINISHED', 'Entry League rookie run should finish cleanly');
console.log(
  `\nPASS [ENTRY SL] ${entryVenue.id} | age-15 rookie time=${entryRun.timeSec.toFixed(2)}s ` +
  `avg=${entryRun.telemetrySummary.avgSpeedKmh}km/h gates=${entryRun.telemetrySummary.gatesCleared}/${entryRun.telemetrySummary.totalGates}`
);

// 5. Risk / DNF / Crash / Injury Verification (Low Risk vs Reckless on Icy Rutted Course)
console.log('\n--- Risk & Failure Mode Verification (30-run batch) ---');
const slTerrain = loadCourseTerrain(schlad, 'planai_sl');
const slPlan = generateCourse(slTerrain, { seed: 'dnf-test', setterProfile: 'turny' });

const conservativeSkier = {
  ...wcElite,
  tactics: { riskLevel: 0.25, lineChoice: 'round', tuckAggression: 0.5, jumpAbsorption: 0.8 },
};
const recklessSkier = {
  ...youthRookie,
  skills: { ...youthRookie.skills, balance: 0.35, agility: 0.42, lineIQ: 0.40 },
  equipment: { ...youthRookie.equipment, edgeSharpness: 0.55, dinSetting: 16 },
  tactics: { riskLevel: 0.98, lineChoice: 'tight', tuckAggression: 0.95, jumpAbsorption: 0.15 },
};

let safeFinishes = 0;
let recklessDnfs = 0;
const dnfReasons = {};
let injuriesTriggered = 0;

for (let i = 0; i < 30; i += 1) {
  const safeRes = simulateRun({
    terrain: slTerrain,
    coursePlan: slPlan,
    physicalSkier: conservativeSkier,
    raceConditions: { bibNumber: 5 },
    seed: `safe-${i}`,
  });
  if (safeRes.status === 'FINISHED') safeFinishes += 1;

  // Test reckless skier across both SL (straddles/missed gates) and DH (high-speed crashes/injuries)
  const useDh = i >= 15;
  const reckRes = simulateRun({
    terrain: useDh ? dhTerrain : slTerrain,
    coursePlan: useDh ? dhPlan : slPlan,
    physicalSkier: recklessSkier,
    raceConditions: { bibNumber: 48, airTempC: -1, surfaceOverride: 'injected_ice' },
    seed: `reckless-${i}`,
  });
  if (reckRes.status === 'DNF') {
    recklessDnfs += 1;
    const key = reckRes.dnf.crashType || reckRes.dnf.reason;
    dnfReasons[key] = (dnfReasons[key] || 0) + 1;
    if (reckRes.dnf.injury?.injured) injuriesTriggered += 1;
  }
}

assert(safeFinishes >= 26, `Conservative elite should finish almost all runs (finished ${safeFinishes}/30)`);
assert(recklessDnfs >= 5, `Reckless low-balance skier on rutted ice should produce DNFs (got ${recklessDnfs}/30)`);
console.log(
  `PASS: Conservative elite finished ${safeFinishes}/30 | Reckless rookie DNF'd ${recklessDnfs}/30 ` +
  `(reasons: ${JSON.stringify(dnfReasons)}, injuries: ${injuriesTriggered})`
);

console.log('\nALL STEP 1.4 PHYSICS BENCHMARKS PASSED.');
