import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { loadCourseTerrain } from '../www/js/engine/physics/terrain.js';
import { generateCourse, SETTER_PROFILES } from '../www/js/engine/physics/courseGenerator.js';

const kitz = JSON.parse(await fs.readFile('www/data/venues/kitzbuehel.json', 'utf8'));
const schlad = JSON.parse(await fs.readFile('www/data/venues/schladming.json', 'utf8'));

// Synthetic Entry League / Local FIS venue using the EXACT same Tier-1 format
const entryHillVenue = {
  schemaVersion: 1,
  id: "local_entry_alps",
  name: "Obertauern Local FIS Hill",
  country: "AUT",
  climate: { typicalAirTempC: -5, typicalSnowSurface: "hard_packed" },
  courses: [
    {
      id: "entry_sl",
      name: "Entry League Slalom",
      disciplines: ["SL"],
      gender: "M",
      homologationTier: "ENTRY",
      defaultSurface: "hard_packed",
      waypoints: [
        { s: 0,   elevationM: 1730, headingDeg: 10, widthLeftM: 18, widthRightM: 18, camberDeg: 2 },
        { s: 180, elevationM: 1672, headingDeg: 20, widthLeftM: 20, widthRightM: 18, camberDeg: -4 },
        { s: 380, elevationM: 1600, headingDeg: 12, widthLeftM: 20, widthRightM: 20, camberDeg: 0 },
      ],
    },
  ],
};

const targets = [
  { venue: kitz, courseId: 'streif_dh' },
  { venue: kitz, courseId: 'streifalm_sg' },
  { venue: schlad, courseId: 'planai_gs' },
  { venue: schlad, courseId: 'planai_sl' },
  { venue: entryHillVenue, courseId: 'entry_sl' },
];

const profiles = Object.keys(SETTER_PROFILES);

// 1. Verify determinism and Run 1 vs Run 2 divergence
const slTerrain = loadCourseTerrain(schlad, 'planai_sl');
const run1a = generateCourse(slTerrain, { seed: 'wc-2027', setterProfile: 'classic', runNumber: 1 });
const run1b = generateCourse(slTerrain, { seed: 'wc-2027', setterProfile: 'classic', runNumber: 1 });
const run2 = generateCourse(slTerrain, { seed: 'wc-2027', setterProfile: 'turny', runNumber: 2 });

assert.deepEqual(run1a.gates, run1b.gates, 'Course generation must be 100% deterministic for same seed');
assert.notDeepEqual(run1a.gates, run2.gates, 'Run 2 must produce a distinct course set');
console.log('PASS: Course generator determinism & Run 1/Run 2 reset verified.\n');

// 2. Verify FIS legality, bounds, spacing, and combos across all venues & setter profiles
for (const { venue, courseId } of targets) {
  const terrain = loadCourseTerrain(venue, courseId);
  const disc = terrain.course.disciplines[0];

  for (const profileId of profiles) {
    const plan = generateCourse(terrain, {
      seed: 'benchmark-2027',
      setterProfile: profileId,
      runNumber: 1,
    });

    if (!plan.stats.fisLegal) {
      console.error(`FAIL [${disc}] ${courseId} (${profileId}):`, plan.stats.violations);
      process.exit(1);
    }

    const comboInfo =
      disc === 'SL'
        ? ` | combos: H=${plan.combos.hairpins} F=${plan.combos.flushes} D=${plan.combos.delays}`
        : '';

    console.log(
      `PASS [${disc}] ${courseId.padEnd(13)} | ${profileId.padEnd(13)} | ` +
      `gates=${String(plan.stats.gateCount).padStart(2)} [${plan.stats.targetBand.min}-${plan.stats.targetBand.max}] | ` +
      `spacing=${plan.stats.minSpacingM.toFixed(1)}-${plan.stats.maxSpacingM.toFixed(1)}m (avg ${plan.stats.avgSpacingM.toFixed(1)}m)${comboInfo}`
    );
  }
}

console.log('\nALL STEP 1.2 COURSE GENERATOR CHECKS PASSED.');
