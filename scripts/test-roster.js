/**
 * alpine-sim — Step 4B.4: Oct 1, 2026 Roster Integrity & WC Field-Spread Calibration Suite
 *
 * Verifies:
 *  1. Compiled 5,000-skier roster integrity (schema v2.0, zero dupes, retirees excluded, clean slate).
 *  2. Runtime rosterLoader search + tier sampling (WC / COC / FIS / ENL).
 *  3. Real WC field-spread calibration via macroSolver across DH, SG, GS, SL for Men & Women
 *     (15 Monte Carlo seeds each = 120 simulated WC races).
 *  4. Tier speed separation (WC < COC < FIS < ENL) on the same course.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ATHLETE_SCHEMA_VERSION,
  validateAthlete,
} from '../www/js/engine/models/athlete.js';
import {
  loadRosterManifest,
  loadRosterIndex,
  loadRosterSex,
  searchRoster,
  buildRosterRaceField,
} from '../www/js/engine/data/rosterLoader.js';
import { solveMacroRace } from '../www/js/engine/race/macroSolver.js';
import {
  RETIRED_OR_EXCLUDED_NAMES,
  normalizeSkierName,
} from './data/roster/overrides.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const VENUES_DIR = path.join(__dirname, '..', 'www', 'data', 'venues');

function loadAllVenues() {
  const found = [];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full);
      } else if (ent.name.endsWith('.json')) {
        try {
          const obj = JSON.parse(fs.readFileSync(full, 'utf8'));
          if (obj && obj.id && Array.isArray(obj.courses) && obj.courses.length > 0) {
            found.push(obj);
          }
        } catch {
          // skip non-venue JSON
        }
      }
    }
  };
  walk(VENUES_DIR);
  return found;
}

function pickVenueCourse(venues, discipline, preferredIds) {
  for (const [vid, cid] of preferredIds) {
    const v = venues.find((x) => x.id === vid);
    const c = v?.courses?.find((x) => x.id === cid);
    if (v && c) return { venue: v, course: c };
  }
  for (const v of venues) {
    if (v.tier && v.tier !== 'WC') continue;
    const c = v.courses.find((x) => Array.isArray(x.disciplines) && x.disciplines.includes(discipline));
    if (c) return { venue: v, course: c };
  }
  for (const v of venues) {
    const c = v.courses.find((x) => Array.isArray(x.disciplines) && x.disciplines.includes(discipline));
    if (c) return { venue: v, course: c };
  }
  throw new Error(`No course found for discipline ${discipline}`);
}

function isExcludedRetiree(displayName) {
  const norm = normalizeSkierName(displayName);
  if (RETIRED_OR_EXCLUDED_NAMES.has(norm)) return true;
  const parts = norm.split(' ');
  if (parts.length >= 2) {
    const lastFirst = `${parts.slice(1).join(' ')} ${parts[0]}`;
    const lastOnlyFirst = `${parts[parts.length - 1]} ${parts.slice(0, -1).join(' ')}`;
    if (RETIRED_OR_EXCLUDED_NAMES.has(lastFirst) || RETIRED_OR_EXCLUDED_NAMES.has(lastOnlyFirst)) {
      return true;
    }
  }
  return false;
}

function extractStats(res) {
  const off = res?.officialResults || res || {};
  const rows = Array.isArray(off.standings)
    ? off.standings
    : Array.isArray(res?.standings)
      ? res.standings
      : [];
  const timeOf = (r) =>
    r?.totalTimeSec ?? r?.combinedTimeSec ?? r?.totalTime ?? r?.timeSec ?? r?.run1TimeSec;
  const isFin = (r) => {
    const st = String(r?.status || '');
    if (st !== 'FINISHED') return false;
    const t = timeOf(r);
    return Number.isFinite(t) && t > 0;
  };
  const finishers = rows.filter(isFin).sort((a, b) => timeOf(a) - timeOf(b));
  const starts = rows.filter((r) => r?.status !== 'DNS').length || rows.length;
  const dnfs = rows.filter((r) => String(r?.status || '').startsWith('DNF')).length;
  const rawPen =
    off?.racePenalty ??
    off?.penaltyInfo?.finalPenalty ??
    off?.penaltyInfo?.appliedPenalty ??
    off?.penalty?.finalPenalty ??
    off?.penalty?.racePenalty ??
    off?.penalty?.appliedPenalty ??
    off?.penalty?.calculated ??
    off?.racePenalty ??
    off?.fisPenalty ??
    off?.penalty;
  const penalty = typeof rawPen === 'number' && Number.isFinite(rawPen) ? rawPen : null;
  return { finishers, starts, dnfs, timeOf, penalty };
}

function avg(arr) {
  if (!arr.length) return NaN;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

async function main() {
  console.log('=== Step 4B.4: Oct 1, 2026 Roster Integrity & WC Calibration ===');
  const t0 = Date.now();

  // 1. Manifest + Index + Full Roster Validation
  const [manifest, index, men, women] = await Promise.all([
    loadRosterManifest(),
    loadRosterIndex(),
    loadRosterSex('M'),
    loadRosterSex('W'),
  ]);

  assert.equal(manifest.totalAthletes, 5000, 'Expected 5,000 total athletes');
  assert.equal(men.length, 2500, 'Expected 2,500 men');
  assert.equal(women.length, 2500, 'Expected 2,500 women');
  assert.equal(index.length, 5000, 'Expected 5,000 index entries');
  assert.equal(manifest.anchorDate, '2026-10-01');

  const ids = new Set();
  const fisCodes = new Set();
  for (const a of [...men, ...women]) {
    assert.ok(!ids.has(a.id), `Duplicate ID: ${a.id}`);
    assert.ok(!fisCodes.has(a.fis.fisCode), `Duplicate FIS code: ${a.fis.fisCode}`);
    ids.add(a.id);
    fisCodes.add(a.fis.fisCode);

    assert.ok(!isExcludedRetiree(a.name), `Excluded retiree leaked into roster: ${a.name}`);
    assert.equal(a.schemaVersion, ATHLETE_SCHEMA_VERSION, `Wrong schemaVersion on ${a.id}`);
    assert.equal(a.health.injury.active, null, `Skier should start healthy on Oct 1: ${a.name}`);
    assert.equal(a.fis.wcPoints.overall, 0, `Pre-Sölden WC points should be 0: ${a.name}`);

    const check = validateAthlete(a);
    assert.ok(check.valid, `Invalid athlete ${a.id}: ${check.errors.join('; ')}`);
  }
  console.log(
    `PASS  5,000 v2.0 skiers validated in ${Date.now() - t0} ms | Nations=${manifest.uniqueNations} | Bios=${JSON.stringify(manifest.bioSources)}`
  );

  // 2. Search API check
  const od = await searchRoster({ query: 'odermatt', gender: 'M', limit: 5 });
  assert.ok(od.some((r) => /odermatt/i.test(r.name)), 'searchRoster should find Odermatt');
  const sh = await searchRoster({ query: 'shiffrin', gender: 'W', limit: 5 });
  assert.ok(sh.some((r) => /shiffrin/i.test(r.name)), 'searchRoster should find Shiffrin');
  const norSl = await searchRoster({ nationality: 'NOR', gender: 'M', discipline: 'SL', limit: 5 });
  assert.ok(norSl.length >= 3, 'searchRoster NOR M SL should return skiers');
  console.log(`PASS  searchRoster verified (NOR M SL top 3: ${norSl.slice(0, 3).map((r) => r.name).join(', ')})`);

  // 3. WC Field-Spread Calibration across DH / SG / GS / SL (15 seeds each)
  const venues = loadAllVenues();
  assert.ok(venues.length >= 20, `Expected >=20 venue JSONs in ${VENUES_DIR}, found ${venues.length}`);

  const targets = [
    ['DH', [['copper_mountain', 'copper_speed_dh'], ['kitzbuehel', 'streif_dh']]],
    ['SG', [['copper_mountain', 'copper_speed_sg'], ['kitzbuehel', 'streifalm_sg']]],
    ['GS', [['soelden', 'rettenbach_gs']]],
    ['SL', [['levi', 'levi_black_sl']]],
  ];

  console.log('\nWC Field-Spread Calibration (15 seeds x 60 skiers per event, Oct 1 List 466):');
  console.log('  G  Disc Venue/Course                  Win(s)  #1->3   #1->10  #1->30   DNF%   Pen   Top Winners');
  console.log('  -- ---- ----------------------------- ------- ------- ------- ------- ------ ----- --------------------------------');

  const SEEDS = 15;
  for (const [disc, prefs] of targets) {
    const { venue, course } = pickVenueCourse(venues, disc, prefs);
    for (const gender of ['M', 'W']) {
      const field = await buildRosterRaceField({
        gender,
        discipline: disc,
        raceTier: 'WC',
        fieldSize: 60,
      });
      assert.equal(field.length, 60, `Expected 60 starters for ${gender} ${disc}`);

      const winTimes = [];
      const gap3 = [];
      const gap10 = [];
      const gap30 = [];
      const dnfRates = [];
      const penalties = [];
      const winCount = new Map();

      for (let i = 0; i < SEEDS; i++) {
        const res = solveMacroRace({
          venueJson: venue,
          courseId: course.id,
          discipline: disc,
          tier: 'WC',
          athletes: field,
          seed: `cal-${gender}-${disc}-${i}`,
          weatherPreset: 'clear_cold',
          skipJuryCancel: true,
        });
        const st = extractStats(res);
        if (st.finishers.length === 0) {
          throw new Error(`No finishers in ${gender} ${disc} seed ${i}; keys=${Object.keys(res).join(',')}`);
        }
        const t1 = st.timeOf(st.finishers[0]);
        winTimes.push(t1);
        if (st.finishers[2]) gap3.push(st.timeOf(st.finishers[2]) - t1);
        if (st.finishers[9]) gap10.push(st.timeOf(st.finishers[9]) - t1);
        const cutIdx = Math.min(29, st.finishers.length - 1); if (cutIdx >= 15) gap30.push(st.timeOf(st.finishers[cutIdx]) - t1);
        dnfRates.push((st.dnfs / Math.max(1, st.starts)) * 100);
        if (st.penalty != null) penalties.push(st.penalty);

        const wName = st.finishers[0].name;
        winCount.set(wName, (winCount.get(wName) || 0) + 1);
      }

      const avgWin = avg(winTimes);
      const avgG3 = avg(gap3);
      const avgG10 = avg(gap10);
      const avgG30 = avg(gap30);
      const avgDnf = avg(dnfRates);
      const avgPen = penalties.length ? avg(penalties).toFixed(2) : ' n/a ';
      const topWinners = [...winCount.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([n, c]) => `${n.split(' ').slice(-1)[0]}(${c})`)
        .join(', ');

      const label = `${venue.id}/${course.id}`.slice(0, 29).padEnd(29);
      console.log(
        `  ${gender}  ${disc}   ${label} ${avgWin.toFixed(2).padStart(7)} ${avgG3.toFixed(2).padStart(7)} ${avgG10.toFixed(2).padStart(7)} ${avgG30.toFixed(2).padStart(7)} ${avgDnf.toFixed(1).padStart(5)}% ${String(avgPen).padStart(5)} ${topWinners}`
      );

      assert.ok(Number.isFinite(avgWin) && avgWin > 25, `Bad winning time ${gender} ${disc}`);
      assert.ok(avgG30 > 0.4 && avgG30 < 16.0, `Top-30 gap out of envelope (${avgG30.toFixed(2)}s) for ${gender} ${disc}`);
      assert.ok(avgDnf >= 1 && avgDnf <= 42, `DNF% out of envelope (${avgDnf.toFixed(1)}%) for ${gender} ${disc}`);
    }
  }

  // 4. Tier Speed Separation (WC < COC < FIS < ENL on same hill)
  const { venue: gsVenue, course: gsCourse } = pickVenueCourse(venues, 'GS', [['soelden', 'rettenbach_gs']]);
  const tierTimes = {};
  for (const tier of ['WC', 'COC', 'FIS', 'ENL']) {
    const field = await buildRosterRaceField({ gender: 'M', discipline: 'GS', raceTier: tier, fieldSize: 40 });
    const wins = [];
    for (let s = 0; s < 5; s++) {
      const res = solveMacroRace({
        venueJson: gsVenue,
        courseId: gsCourse.id,
        discipline: 'GS',
        tier,
        athletes: field,
        seed: `tier-check-${tier}-${s}`,
        weatherPreset: 'clear_cold',
        forceSurfaceOverride: 'hard_packed',
        forceJuryDecision: 'GREEN_LIGHT',
        setterProfileRun1: 'classic',
        setterProfileRun2: 'classic',
        skipJuryCancel: true,
      });
      const st = extractStats(res);
      assert.ok(st.finishers.length >= 10, `Too few finishers for tier ${tier}`);
      wins.push(st.timeOf(st.finishers[0]));
    }
    tierTimes[tier] = avg(wins);
  }
  console.log(
    `\nTier Winner Time Separation (M GS ${gsVenue.id}/${gsCourse.id}): ` +
      Object.entries(tierTimes).map(([k, v]) => `${k}=${v.toFixed(2)}s`).join(' < ')
  );
  assert.ok(tierTimes.WC < tierTimes.COC, 'WC must beat COC');
  assert.ok(tierTimes.COC < tierTimes.FIS, 'COC must beat FIS');
  assert.ok(tierTimes.FIS < tierTimes.ENL, 'FIS must beat ENL');

  console.log('\nPASS  ALL ROSTER & WC CALIBRATION CHECKS PASSED.');
}

main().catch((err) => {
  console.error('\nFAIL  test-roster:', err);
  process.exit(1);
});
