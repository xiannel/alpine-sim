import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { computeAirDensity, DISCIPLINE_RULES, GRAVITY } from '../www/js/engine/physics/constants.js';
import { createRng } from '../www/js/engine/physics/prng.js';
import { loadCourseTerrain } from '../www/js/engine/physics/terrain.js';

function dot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function len(v) {
  return Math.hypot(v.x, v.y, v.z);
}

// 1. PRNG determinism check
const r1 = createRng('kitzbuehel-2027-dh');
const r2 = createRng('kitzbuehel-2027-dh');
for (let i = 0; i < 20; i += 1) {
  assert.equal(r1.next(), r2.next(), 'PRNG must be deterministic');
}
assert.notEqual(r1.fork('gates').next(), r1.fork('weather').next(), 'Forks must diverge');
console.log('PASS: PRNG determinism & stream forking verified.');

// 2. Barometric air density sanity check
const rhoSea = computeAirDensity(0, 15);
const rhoKitz = computeAirDensity(1665, -6);
assert(Math.abs(rhoSea - 1.225) < 0.005, `Unexpected sea-level density: ${rhoSea}`);
assert(rhoKitz < 1.15 && rhoKitz > 0.95, `Unexpected Kitzbuehel density: ${rhoKitz}`);
console.log(
  `PASS: Air density verified (sea level 15C: ${rhoSea.toFixed(3)} kg/m^3, 1665m -6C: ${rhoKitz.toFixed(3)} kg/m^3).`
);

// 3. Load and verify all 4 benchmark courses
const venueFiles = [
  'www/data/venues/kitzbuehel.json',
  'www/data/venues/schladming.json',
];

for (const file of venueFiles) {
  const venue = JSON.parse(await fs.readFile(file, 'utf8'));

  for (const courseDef of venue.courses) {
    const t = loadCourseTerrain(venue, courseDef.id);
    const c = t.course;
    const disc = c.disciplines[0];
    const dropRule = DISCIPLINE_RULES[disc].verticalDropM[c.homologationTier];

    assert(
      c.verticalDropM >= dropRule.min && c.verticalDropM <= dropRule.max,
      `${c.id} vertical drop ${c.verticalDropM.toFixed(1)}m outside ${disc} ${c.homologationTier} legal [${dropRule.min}, ${dropRule.max}]`
    );

    // Check orthonormal frames and exact (s,d) <-> (x,y,z) round-trip across the entire course
    let maxRoundTripErr = 0;
    const testOffsets = [-10, -4, 0, 5, 11];
    for (let s = 20; s < c.lengthM - 20; s += Math.max(25, c.lengthM / 25)) {
      for (const d of testOffsets) {
        const pt = t.sample(s, d);
        assert(Math.abs(len(pt.tangent) - 1) < 1e-6, 'T must be unit length');
        assert(Math.abs(len(pt.right) - 1) < 1e-6, 'R must be unit length');
        assert(Math.abs(len(pt.normal) - 1) < 1e-6, 'N must be unit length');
        assert(Math.abs(dot(pt.tangent, pt.right)) < 1e-6, 'T perp R');
        assert(Math.abs(dot(pt.tangent, pt.normal)) < 1e-6, 'T perp N');
        assert(Math.abs(dot(pt.right, pt.normal)) < 1e-6, 'R perp N');
        assert(pt.normal.z > 0, 'Normal must point upward out of snow');

        const inv = t.worldToTrack(pt.x, pt.y, s);
        const err = Math.hypot(inv.s - s, inv.d - d, inv.z - pt.z);
        if (err > maxRoundTripErr) maxRoundTripErr = err;
      }
    }

    assert(maxRoundTripErr < 0.02, `Round-trip error too large on ${c.id}: ${maxRoundTripErr}m`);

    // Check Mausefalle takeoff physics threshold specifically on Streif DH
    let extraNote = '';
    if (c.id === 'streif_dh') {
      const lip = t.sample(148, 0);
      assert(lip.curvatureV > 0.015, `Expected convex jump lip at Mausefalle, got ${lip.curvatureV}`);
      const takeoffSpeedKmh =
        Math.sqrt((GRAVITY * Math.cos(lip.pitchRad)) / lip.curvatureV) * 3.6;
      extraNote = ` | Mausefalle takeoff threshold: ${takeoffSpeedKmh.toFixed(1)} km/h`;
    }

    console.log(
      `PASS [${disc}] ${venue.name} / ${c.id}: len=${c.lengthM}m, drop=${c.verticalDropM.toFixed(0)}m, ` +
      `avgPitch=${c.avgPitchDeg.toFixed(1)}°, maxPitch=${c.maxPitchDeg.toFixed(1)}°, ` +
      `maxCamber=${c.maxCamberDeg.toFixed(1)}°, roundTripErr=${(maxRoundTripErr * 1000).toFixed(2)}mm${extraNote}`
    );
  }
}

console.log('\nALL STEP 1.1 TERRAIN CHECKS PASSED.');
