import assert from 'node:assert/strict';
import { DISCIPLINE_RULES, SNOW_SURFACES } from '../www/js/engine/physics/constants.js';
import { loadCourseTerrain } from '../www/js/engine/physics/terrain.js';
import { generateCourse, SETTER_PROFILES } from '../www/js/engine/physics/courseGenerator.js';
import { simulateRun } from '../www/js/engine/physics/runSim.js';
import { buildReserveStartVenue } from '../www/js/engine/race/raceWeekend.js';
import {
  clearVenueCache,
  loadVenueIndex,
  loadVenue,
  loadCourse,
  queryVenues,
  queryCourses,
  getRegistrySummary,
} from '../www/js/engine/data/venueRegistry.js';

const SETTER_IDS = Object.keys(SETTER_PROFILES);
const VALID_SURFACES = new Set(Object.keys(SNOW_SURFACES));

function makeBenchmarkSkier(tier) {
  const scale = tier === 'WC' ? 0.90 : tier === 'COC' ? 0.80 : tier === 'FIS' ? 0.72 : 0.64;
  return {
    id: `probe_${tier}`,
    name: `Probe Skier (${tier})`,
    gender: 'M',
    massKg: 82,
    heightM: 1.80,
    skills: {
      carving: scale,
      gliding: scale,
      agility: scale,
      strength: scale,
      endurance: scale,
      balance: scale,
      airSense: scale,
      lineIQ: scale,
      composure: scale,
      startExplosiveness: scale,
    },
    equipment: {
      stiffness: 0.78,
      edgeSharpness: 0.92,
      waxMatch: 0.92,
      suitAero: 0.85,
    },
    tactics: {
      riskLevel: 0.20,
      lineChoice: 'round',
      tuckAggression: 0.72,
      jumpAbsorption: 0.75,
    },
  };
}

// Plausible single-run physics windows (seconds) per discipline across all tiers (ENL -> WC)
const SINGLE_RUN_TIME_BOUNDS = Object.freeze({
  DH: { min: 45, max: 185 },
  SG: { min: 35, max: 130 },
  GS: { min: 30, max: 105 },
  SL: { min: 22, max: 78 },
});

async function runTests() {
  clearVenueCache();
  const index = await loadVenueIndex();
  assert.ok(index && Array.isArray(index.venues), 'venues-index.json must contain venues[]');
  assert.ok(index.venues.length > 0, 'venues-index.json must have at least 1 venue');

  const summary = await getRegistrySummary();
  console.log(`Loaded venue registry: ${summary.venues} venues, ${summary.courses} courses`);
  console.log('  Tiers:      ', JSON.stringify(summary.byTier));
  console.log('  Circuits:   ', JSON.stringify(summary.byCircuit));
  console.log('  Disciplines:', JSON.stringify(summary.byDiscipline));

  // 1. Validate every venue & every course thoroughly
  const seenVenueIds = new Set();
  const seenCourseKeys = new Set();
  let totalCoursesChecked = 0;
  let totalGateSetsChecked = 0;
  let totalReserveChecks = 0;
  let maxRoundTripErrMm = 0;

  const sampleByTierDisc = new Map();

  for (const meta of index.venues) {
    assert.ok(!seenVenueIds.has(meta.id), `Duplicate venue ID in index: ${meta.id}`);
    seenVenueIds.add(meta.id);

    const venue = await loadVenue(meta.id);
    assert.equal(venue.schemaVersion, 1, `${meta.id}: schemaVersion must be 1`);
    assert.equal(venue.id, meta.id, `${meta.id}: file id mismatch`);
    assert.ok(VALID_SURFACES.has(venue.climate.typicalSnowSurface), `${meta.id}: invalid climate surface`);
    assert.ok(Array.isArray(venue.courses) && venue.courses.length >= 1, `${meta.id}: must have courses`);

    for (const course of venue.courses) {
      const courseKey = `${venue.id}/${course.id}`;
      assert.ok(!seenCourseKeys.has(courseKey), `Duplicate course key: ${courseKey}`);
      seenCourseKeys.add(courseKey);

      const disc = course.disciplines[0];
      assert.ok(DISCIPLINE_RULES[disc], `${courseKey}: invalid discipline ${disc}`);
      assert.ok(VALID_SURFACES.has(course.defaultSurface), `${courseKey}: invalid defaultSurface`);

      const dropBounds = DISCIPLINE_RULES[disc].verticalDropM[course.homologationTier];
      assert.ok(dropBounds, `${courseKey}: invalid homologationTier ${course.homologationTier}`);

      // Load terrain & verify round-trip coordinate accuracy
      const terrain = loadCourseTerrain(venue, course.id);
      assert.ok(
        terrain.course.verticalDropM >= dropBounds.min && terrain.course.verticalDropM <= dropBounds.max,
        `${courseKey}: drop ${terrain.course.verticalDropM}m outside ${disc}/${course.homologationTier} [${dropBounds.min}-${dropBounds.max}]`
      );

      for (const frac of [0.15, 0.5, 0.85]) {
        const sProbe = terrain.course.lengthM * frac;
        const dProbe = (frac - 0.5) * 6;
        const world = terrain.trackToWorld(sProbe, dProbe);
        const back = terrain.worldToTrack(world.x, world.y, sProbe);
        const errMm = Math.hypot(back.s - sProbe, back.d - dProbe) * 1000;
        if (errMm > maxRoundTripErrMm) maxRoundTripErrMm = errMm;
        assert.ok(errMm < 50, `${courseKey}: round-trip error ${errMm.toFixed(2)}mm >= 50mm`);
      }

      // Verify FIS-legal gate generation across all 4 setter profiles
      for (const setterProfile of SETTER_IDS) {
        const plan = generateCourse(terrain, {
          seed: `test-venues:${courseKey}`,
          setterProfile,
          runNumber: 1,
        });
        assert.ok(
          plan.stats.fisLegal,
          `${courseKey} (${setterProfile}): FIS illegal -> ${JSON.stringify(plan.stats.violations)}`
        );
        totalGateSetsChecked += 1;
      }

      // Verify distinct Run 2 course set for 2-run tech disciplines (GS & SL)
      if (disc === 'GS' || disc === 'SL') {
        const r1 = generateCourse(terrain, { seed: `r12:${courseKey}`, setterProfile: 'classic', runNumber: 1 });
        const r2 = generateCourse(terrain, { seed: `r12:${courseKey}`, setterProfile: 'turny', runNumber: 2 });
        assert.ok(r2.stats.fisLegal, `${courseKey} Run 2 FIS illegal`);
        assert.notDeepEqual(r1.gates, r2.gates, `${courseKey}: Run 2 must differ from Run 1`);
      }

      // Verify Reserve Start slicing on all DH, SG, and GS courses
      if (disc === 'DH' || disc === 'SG' || disc === 'GS') {
        const cutS = course.reserveStartS || Math.round(terrain.course.lengthM * 0.20);
        const { venueJson: slicedVenue, reserveStartS } = buildReserveStartVenue(venue, course.id, cutS);
        assert.ok(reserveStartS > 10, `${courseKey}: reserveStartS must be > 10m`);
        const slicedTerrain = loadCourseTerrain(slicedVenue, course.id);
        assert.ok(slicedTerrain.course.lengthM < terrain.course.lengthM, `${courseKey}: sliced terrain must be shorter`);
        const slicedPlan = generateCourse(slicedTerrain, {
          seed: `reserve:${courseKey}`,
          setterProfile: 'classic',
          runNumber: 1,
        });
        assert.ok(slicedPlan.gates.length >= 6, `${courseKey}: reserve start generated too few gates`);
        totalReserveChecks += 1;
      }

      const sampleKey = `${venue.tier}:${disc}`;
      if (!sampleByTierDisc.has(sampleKey)) {
        sampleByTierDisc.set(sampleKey, { venueId: venue.id, courseId: course.id, tier: venue.tier, disc });
      }

      totalCoursesChecked += 1;
    }
  }

  console.log(
    `\nPASS: All ${index.venues.length} venues / ${totalCoursesChecked} courses loaded cleanly ` +
    `(max round-trip err ${maxRoundTripErrMm.toFixed(2)}mm).`
  );
  console.log(`PASS: ${totalGateSetsChecked} FIS-legal gate sets verified across all 4 setter profiles.`);
  console.log(`PASS: ${totalReserveChecks} Reserve Start slices verified for DH/SG/GS.`);

  // 2. Benchmark preservation check (Kitzbühel & Schladming)
  if (seenVenueIds.has('kitzbuehel')) {
    const { terrain: streif } = await loadCourse('kitzbuehel', 'streif_dh');
    const { terrain: streifalm } = await loadCourse('kitzbuehel', 'streifalm_sg');
    assert.equal(Math.round(streif.course.lengthM), 3312, 'streif_dh length changed');
    assert.equal(Math.round(streif.course.verticalDropM), 860, 'streif_dh drop changed');
    assert.equal(Math.round(streifalm.course.lengthM), 2150, 'streifalm_sg length changed');
    assert.equal(Math.round(streifalm.course.verticalDropM), 540, 'streifalm_sg drop changed');
    console.log('PASS: Kitzbühel benchmark geometry (streif_dh, streifalm_sg) preserved identically.');
  }
  if (seenVenueIds.has('schladming')) {
    const { terrain: pSl } = await loadCourse('schladming', 'planai_sl');
    const { terrain: pGs } = await loadCourse('schladming', 'planai_gs');
    assert.equal(Math.round(pSl.course.lengthM), 590, 'planai_sl length changed');
    assert.equal(Math.round(pSl.course.verticalDropM), 215, 'planai_sl drop changed');
    assert.equal(Math.round(pGs.course.lengthM), 1280, 'planai_gs length changed');
    assert.equal(Math.round(pGs.course.verticalDropM), 405, 'planai_gs drop changed');
    console.log('PASS: Schladming benchmark geometry (planai_sl, planai_gs) preserved identically.');
  }

  // 3. Registry query smoke tests
  const wcVenues = await queryVenues({ tier: 'WC' });
  assert.equal(wcVenues.length, summary.byTier.WC || 0, 'queryVenues(tier: WC) mismatch');
  const slCoursesM = await queryCourses({ discipline: 'SL', sex: 'M' });
  assert.ok(slCoursesM.length > 0, 'Expected Men SL courses');
  console.log(`PASS: Registry query API verified (WC=${wcVenues.length} venues, Men SL=${slCoursesM.length} courses).`);

  // 4. 50 Hz Physics Simulation check across EVERY present Tier × Discipline
  console.log('\n50 Hz Physics Sampling Across Tiers & Disciplines:');
  for (const sample of sampleByTierDisc.values()) {
    const { venue, course, terrain } = await loadCourse(sample.venueId, sample.courseId);
    const plan = generateCourse(terrain, {
      seed: `sim:${sample.venueId}:${sample.courseId}`,
      setterProfile: 'classic',
      runNumber: 1,
    });
    const skier = makeBenchmarkSkier(sample.tier);
    let res = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      res = simulateRun({
        terrain,
        coursePlan: plan,
        physicalSkier: skier,
        raceConditions: {
          bibNumber: 3,
          airTempC: venue.climate.typicalAirTempC,
          snowTempC: venue.climate.typicalAirTempC - 2,
          windSpeedMs: 1.5,
          windHeadingDeg: 0,
          visibility: 0.92,
          surfaceOverride: course.defaultSurface,
          rutMultiplier: 1.0,
        },
        seed: `run:${sample.venueId}:${sample.courseId}:${attempt}`,
        recordTrace: false,
      });
      if (res.finished || res.status === 'FINISHED' || (res.dnf && res.dnf.reason !== 'STRADDLE')) break;
    }

    assert.equal(
      Boolean(res.finished || res.status === 'FINISHED'),
      true,
      `Physics probe DNF on ${sample.venueId}/${sample.courseId}: ${JSON.stringify(res.dnf)}`
    );
    const bounds = SINGLE_RUN_TIME_BOUNDS[sample.disc];
    assert.ok(
      (res.timeSec ?? res.finishTimeSec) >= bounds.min && (res.timeSec ?? res.finishTimeSec) <= bounds.max,
      `${sample.venueId}/${sample.courseId} (${sample.disc}) time ${(res.timeSec ?? res.finishTimeSec).toFixed(2)}s outside [${bounds.min}, ${bounds.max}]`
    );

    const maxKmh = res.telemetrySummary?.maxSpeedKmh ?? 0;
    console.log(
      `  PASS [${sample.tier.padEnd(3)} ${sample.disc}] ${(sample.venueId + '/' + sample.courseId).padEnd(34)} ` +
      `drop=${String(Math.round(terrain.course.verticalDropM)).padStart(4)}m | len=${String(Math.round(terrain.course.lengthM)).padStart(4)}m | ` +
      `time=${(res.timeSec ?? res.finishTimeSec).toFixed(2).padStart(6)}s | vmax=${maxKmh.toFixed(1).padStart(5)} km/h`
    );
  }

  console.log('\nALL VENUE LIBRARY CHECKS PASSED.');
}

runTests().catch((err) => {
  console.error('\nVENUE TEST FAILED:', err);
  process.exit(1);
});
