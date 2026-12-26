import assert from 'node:assert/strict';
import { DISCIPLINE_RULES, SNOW_SURFACES } from '../www/js/engine/physics/constants.js';
import { loadCourseTerrain } from '../www/js/engine/physics/terrain.js';
import { generateCourse, SETTER_PROFILES } from '../www/js/engine/physics/courseGenerator.js';
import { generateAiAthlete } from '../www/js/engine/models/athlete.js';
import { solveMacroRace } from '../www/js/engine/race/macroSolver.js';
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

  // 4. Macro Solver Simulation check across EVERY present Tier × Discipline
  console.log('\nMacro Solver Sampling Across Tiers & Disciplines:');
  const tierToAi = { WC: 'wc', COC: 'ec', FIS: 'fis', ENL: 'entry' };
  for (const sample of sampleByTierDisc.values()) {
    const { venue, terrain } = await loadCourse(sample.venueId, sample.courseId);
    const aiTier = tierToAi[sample.tier] || 'fis';
    const field = Array.from({ length: 12 }, (_, idx) => {
      const a = generateAiAthlete({ seed: `tv_${sample.tier}_${sample.disc}_${idx}`, tier: aiTier, gender: 'M' });
      a.fis.points[sample.disc] =
        sample.tier === 'WC' ? idx * 1.2 :
        sample.tier === 'COC' ? 18 + idx * 1.5 :
        sample.tier === 'FIS' ? 45 + idx * 2 :
        90 + idx * 3;
      return a;
    });
    const res = solveMacroRace({
      venueJson: venue,
      courseId: sample.courseId,
      discipline: sample.disc,
      tier: sample.tier,
      athletes: field,
      seed: `run:${sample.venueId}:${sample.courseId}`,
      skipJuryCancel: true,
      forceJuryDecision: 'GREEN_LIGHT',
      mutateAthletes: false,
    });

    assert.equal(res.cancelled, false, `Macro probe cancelled on ${sample.venueId}/${sample.courseId}`);
    const winner = res.officialResults.standings.find((s) => s.status === 'FINISHED');
    assert.ok(winner, `Macro probe had no finisher on ${sample.venueId}/${sample.courseId}`);

    const run1Sec = winner.run1TimeSec ?? winner.timeSec;
    const bounds = SINGLE_RUN_TIME_BOUNDS[sample.disc];
    assert.ok(
      run1Sec >= bounds.min && run1Sec <= bounds.max,
      `${sample.venueId}/${sample.courseId} (${sample.disc}) time ${run1Sec.toFixed(2)}s outside [${bounds.min}, ${bounds.max}]`
    );

    const dropM = terrain.verticalDropM ?? terrain.course?.verticalDropM ?? 0;
    const lenM = terrain.lengthM ?? terrain.course?.lengthM ?? 0;
    const avgKmh = (lenM / run1Sec) * 3.6;
    console.log(
      `  PASS [${sample.tier.padEnd(3)} ${sample.disc}] ${(sample.venueId + '/' + sample.courseId).padEnd(34)} ` +
      `drop=${String(Math.round(dropM)).padStart(4)}m | len=${String(Math.round(lenM)).padStart(4)}m | ` +
      `r1=${run1Sec.toFixed(2).padStart(6)}s | avg=${avgKmh.toFixed(1).padStart(5)} km/h`
    );
  }

  console.log('\nALL VENUE LIBRARY CHECKS PASSED.');
}

runTests().catch((err) => {
  console.error('\nVENUE TEST FAILED:', err);
  process.exit(1);
});
