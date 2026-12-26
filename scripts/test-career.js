/**
 * Step 5 End-to-End Verification Suite:
 * 1. SaveStore round-trip tests (Memory, Node FS, and Mocked IndexedDB codepath + JSON export/import).
 * 2. Full 2026/27 Season Physics Test:
 *    - Custom player creation, weekly Wednesday FIS list publication, monthly settlement,
 *      all 4 fast-forward modes, interactive raceWeekend.js handoff, mid-season Save/Reload/Resume,
 *      and all 4 Off-Season phases including SAC summer snow camp participation.
 * 3. 10-Season Living-World Stress Test (2026 -> 2036):
 *    - Validates WSC (2027/29/31/33/35) & OWG (2030/34) cadence, Base List rollovers,
 *      teen height growth, 3-clock aging, AI retirements, rookie replenishment (~5,000 balance),
 *      Hall of Fame growth, zero NaN corruption, and 10-season mature save file round-trip.
 *
 * Usage:
 *   node scripts/test-career.js
 *   node scripts/test-career.js --full-sim   (simulates every single background race across all 10 seasons)
 */

import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';

import { loadVenueIndex } from '../www/js/engine/data/venueRegistry.js';
import { loadRosterSex } from '../www/js/engine/data/rosterLoader.js';
import { createNewCareer, getPlayerAthlete, buildCareerSummary } from '../www/js/engine/career/careerState.js';
import {
  autoPlanPlayerSchedule,
  fastForward,
  commitCompletedPlayerRace,
  simulateCalendarEvent,
} from '../www/js/engine/career/careerLoop.js';
import { runCompleteOffSeason } from '../www/js/engine/career/offSeason.js';
import { createSaveStore } from '../www/js/engine/career/saveStore.js';
import {
  prepareRun1,
  stepRun1Next,
  prepareRun2,
  stepRun2Next,
  finalizeRaceWeekend,
} from '../www/js/engine/race/raceWeekend.js';
import {
  getPublishedFisPoints,
  getPublishedWcslOverall,
  publishWeeklyList,
} from '../www/js/engine/career/fisRegistry.js';
import { VALID_DISCIPLINES } from '../www/js/engine/race/fisPoints.js';

const FULL_SIM_10Y = process.argv.includes('--full-sim');

/** Minimal spec-compliant IndexedDB mock to test the real IndexedDB driver in headless Node. */
function createMockIndexedDbFactory() {
  const dbs = new Map();
  return {
    open(name) {
      const req = { result: null, error: null, onupgradeneeded: null, onsuccess: null, onerror: null };
      queueMicrotask(() => {
        let stores = dbs.get(name);
        const isNew = !stores;
        if (!stores) {
          stores = new Map();
          dbs.set(name, stores);
        }
        const db = {
          objectStoreNames: { contains: (s) => stores.has(s) },
          createObjectStore(s) {
            if (!stores.has(s)) stores.set(s, new Map());
          },
          transaction(names) {
            const tx = {
              oncomplete: null,
              onerror: null,
              onabort: null,
              objectStore(s) {
                const map = stores.get(s);
                return {
                  put(obj) {
                    map.set(obj.slotId, structuredClone(obj));
                    const r = { result: obj.slotId, onsuccess: null, onerror: null };
                    queueMicrotask(() => r.onsuccess?.());
                    return r;
                  },
                  get(key) {
                    const r = { result: map.has(key) ? structuredClone(map.get(key)) : undefined, onsuccess: null, onerror: null };
                    queueMicrotask(() => r.onsuccess?.());
                    return r;
                  },
                  getAll() {
                    const r = { result: [...map.values()].map((v) => structuredClone(v)), onsuccess: null, onerror: null };
                    queueMicrotask(() => r.onsuccess?.());
                    return r;
                  },
                  delete(key) {
                    map.delete(key);
                    const r = { result: undefined, onsuccess: null, onerror: null };
                    queueMicrotask(() => r.onsuccess?.());
                    return r;
                  },
                };
              },
            };
            queueMicrotask(() => tx.oncomplete?.());
            return tx;
          },
          close() {},
        };
        req.result = db;
        if (isNew && req.onupgradeneeded) req.onupgradeneeded();
        req.onsuccess?.();
      });
      return req;
    },
  };
}

function assertNoNansInState(state, label) {
  const player = getPlayerAthlete(state);
  assert.ok(player, `[${label}] player must exist`);
  assert.ok(Number.isFinite(player.age), `[${label}] player.age finite`);
  assert.ok(Number.isFinite(player.finances?.balanceEur), `[${label}] player balance finite`);
  for (const d of VALID_DISCIPLINES) {
    const pts = getPublishedFisPoints(state.fisRegistry, player.id, d);
    assert.ok(Number.isFinite(pts) && pts >= 0 && pts <= 999.99, `[${label}] valid FIS pts for ${d}: ${pts}`);
  }
  const wcsl = getPublishedWcslOverall(state.fisRegistry, player.id);
  assert.ok(Number.isFinite(wcsl) && wcsl >= 0, `[${label}] valid WCSL overall: ${wcsl}`);
}

async function runSuite() {
  const tStart = Date.now();
  console.log('Loading 250-venue registry & 5,000-athlete roster...');
  const venueIndex = await loadVenueIndex();
  const [menRoster, womenRoster] = await Promise.all([loadRosterSex('M'), loadRosterSex('W')]);

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 1: Full 2026/27 Physics Season + Mid-Season Save/Load/Resume + SAC Camp
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n[1/3] Running Full 2026/27 Season + Interactive Handoff + Save/Reload/Resume...');
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'alpine-sim-save-'));
  const fsStore = createSaveStore({ backend: 'node_fs', storageDir: tmpDir });
  const idbStore = createSaveStore({ backend: 'indexeddb', indexedDbFactory: createMockIndexedDbFactory() });

  let state = createNewCareer({
    slotId: 'slot_main',
    careerName: 'Lukas Bauer Pro Career',
    seasonYear: 2026,
    seed: 'career-suite-2026',
    playerConfig: {
      name: 'Lukas Bauer',
      gender: 'M',
      nationality: 'AUT',
      age: 17,
      tier: 'fis',
      disciplineBias: 'tech',
    },
    menRoster,
    womenRoster,
    venueIndex,
    autoSignInitialSponsors: true,
  });

  const booked = autoPlanPlayerSchedule(state, { maxEvents: 10 });
  assert.ok(booked.length >= 5, `Booked >= 5 races (${booked.length})`);

  // Verify ONE_DAY & NEXT_MONDAY
  const ffDay = await fastForward(state, 'ONE_DAY');
  assert.equal(ffDay.daysAdvanced, 1);
  const ffMon = await fastForward(state, 'NEXT_MONDAY');
  assert.equal(ffMon.stopReason, 'REACHED_MONDAY');

  // Verify NEXT_RACE interactive handoff into raceWeekend.js & commit
  const ffRace = await fastForward(state, 'NEXT_RACE', { interactivePlayerRaces: true });
  assert.equal(ffRace.stopReason, 'PLAYER_RACE_READY');
  const wk = ffRace.pendingRace.weekend;
  prepareRun1(wk);
  stepRun1Next(wk, { count: 999 });
  if (wk.isTwoRun) {
    prepareRun2(wk);
    stepRun2Next(wk, { count: 999 });
  }
  const finalized = finalizeRaceWeekend(wk);
  const committed = commitCompletedPlayerRace(state, finalized);
  assert.ok(committed.standingsCount >= 3, 'Interactive race standings committed');
  assert.ok(committed.playerOutcome, 'Interactive player outcome recorded');

  // Mid-season Save -> Reload (both Node FS & Mocked IndexedDB) -> Resume!
  const midDate = state.currentDate;
  const midRosterLen = state.athletes.length;
  const fsMeta = await fsStore.saveCareer(state, { slotId: 'slot_main' });
  const idbMeta = await idbStore.saveCareer(state, { slotId: 'slot_idb' });
  assert.ok(fsMeta.sizeBytes > 100000, `Save payload written (${(fsMeta.sizeBytes / 1024 / 1024).toFixed(2)} MB)`);
  assert.equal(idbMeta.playerName, 'Lukas Bauer');

  const idbList = await idbStore.listSaves();
  assert.equal(idbList.length, 1);
  const exportedJson = await idbStore.exportCareerJson('slot_idb');
  await idbStore.importCareerJson(exportedJson, { slotId: 'slot_backup' });
  assert.equal((await idbStore.listSaves()).length, 2);
  await idbStore.deleteSave('slot_backup');
  assert.equal((await idbStore.listSaves()).length, 1);

  const reloaded = await fsStore.loadCareer('slot_main');
  assert.ok(reloaded, 'Reloaded career from disk');
  assert.equal(reloaded.currentDate, midDate);
  assert.equal(reloaded.athletes.length, midRosterLen);
  assert.equal(reloaded.playerId, state.playerId);
  assert.equal(reloaded.activeRaceWeekend, null, 'Transient activeRaceWeekend scrubbed on save');
  state = reloaded;

  // Finish 2026/27 In-Season ONLY first so we can verify weekly FIS lists published before off-season reset
  const ffToApr15 = await fastForward(state, 'SEASON_END', {
    interactivePlayerRaces: false,
    venueIndex,
    autoRunOffSeason: false,
  });
  assert.equal(ffToApr15.stopReason, 'OFF_SEASON_STARTED');
  assert.ok(state.publishedListDates.length >= 15, `Weekly Wednesday FIS lists published (${state.publishedListDates.length})`);
  const season1Lists = state.publishedListDates.length;

  // Run all 4 Off-Season Phases with SAC summer snow tour
  const off1 = await runCompleteOffSeason(state, {
    venueIndex,
    drylandFocus: 'agility_tech',
    campMode: 'sac_tour',
    autoSignBestSponsors: true,
  });
  assert.equal(state.seasonYear, 2027);
  assert.equal(state.currentDate, '2027-10-01');
  assert.ok(off1.p3.simulatedEventsCount >= 20, `SAC/ANC summer events simulated (${off1.p3.simulatedEventsCount})`);
  assert.ok(off1.p3.playerResults.length >= 1, `Player raced in Phase 3 SAC camp (${off1.p3.playerResults.length} starts)`);
  assertNoNansInState(state, 'S1_END');

  console.log(
    `  PASS Season 1 (2026/27): ${season1Lists} weekly FIS lists, ${off1.p3.playerResults.length} SAC summer starts, ` +
    `retired=${off1.p1.retiredCount}, rookies=${off1.p1.rookiesAddedCount}, saveSize=${(fsMeta.sizeBytes / 1024 / 1024).toFixed(2)} MB`
  );

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 2: 10-Season Living-World Evolution (2026 -> 2036, Seasons 2..10)
  // ───────────────────────────────────────────────────────────────────────────
  console.log(`\n[2/3] Running Living-World Seasons 2..10 (2027 -> 2036) [${FULL_SIM_10Y ? 'FULL-SIM' : 'FAST-MULTI-SEASON'}]...`);
  const expectedChampionships = {
    2026: 'WSC', // 2027 Crans-Montana WSC
    2028: 'WSC', // 2029 Narvik WSC
    2029: 'OWG', // 2030 French Alps OWG
    2030: 'WSC', // 2031 Soldeu WSC
    2032: 'WSC', // 2033 WSC
    2033: 'OWG', // 2034 Utah OWG
    2034: 'WSC', // 2035 WSC
  };
  const observedChamps = { 2026: state.seasonArchives[0]?.championship?.type || null };
  const heightByAge = [{ age: getPlayerAthlete(state).age, heightM: getPlayerAthlete(state).intrinsic.currentHeightM }];

  for (let s = 2; s <= 10; s++) {
    const sy = state.seasonYear;
    observedChamps[sy] = state.calendar?.championship?.type || null;

    if (FULL_SIM_10Y) {
      autoPlanPlayerSchedule(state, { maxEvents: 12 });
      await fastForward(state, 'SEASON_END', {
        interactivePlayerRaces: false,
        venueIndex,
        autoRunOffSeason: true,
        offSeasonOptions: {
          drylandFocus: s % 2 === 0 ? 'strength_power' : 'balanced',
          campMode: s % 3 === 0 ? 'anc_tour' : 'glacier_camp',
          autoSignBestSponsors: true,
        },
      });
    } else {
      // Simulate real-physics representative slate (WC openers, Championship/Finals, & Player races)
      // plus full 4-phase off-season lifecycle so all 10 living-world years complete quickly on mobile
      const inSeason = state.calendar.inSeasonEvents || [];
      const player = getPlayerAthlete(state);
      const sampleEvents = [
        ...inSeason.filter((e) => e.category === 'WC' && e.gender === 'M').slice(0, 4),
        ...inSeason.filter((e) => e.category === 'WC' && e.gender === 'W').slice(0, 4),
        ...inSeason.filter((e) => e.category === 'WSC' || e.category === 'OWG').slice(0, 4),
        ...inSeason.filter((e) => e.gender === player.gender && (e.category === 'FIS' || e.category === 'COC')).slice(0, 4),
      ];
      const seen = new Set();
      for (const evt of sampleEvents) {
        if (seen.has(evt.id)) continue;
        seen.add(evt.id);
        const isPlayerEvt = evt.gender === player.gender && (evt.category === 'FIS' || evt.category === 'COC');
        await simulateCalendarEvent(state, evt, { includePlayer: isPlayerEvt });
      }
      publishWeeklyList(state.fisRegistry, `${sy + 1}-03-15`, { athletes: state.athletes });
      state.phase = 'OFF_SEASON_PHASE_1';
      await runCompleteOffSeason(state, {
        venueIndex,
        drylandFocus: s % 2 === 0 ? 'strength_power' : 'balanced',
        campMode: 'glacier_camp',
        autoSignBestSponsors: true,
      });
    }

    const pNow = getPlayerAthlete(state);
    heightByAge.push({ age: pNow.age, heightM: pNow.intrinsic.currentHeightM });
    assertNoNansInState(state, `S${s}_END`);

    // Roster stability guardrail across every single season
    assert.ok(
      state.athletes.length >= 4980 && state.athletes.length <= 5030,
      `Season ${s} roster stayed balanced near 5,000 (got ${state.athletes.length})`
    );
  }

  assert.equal(state.seasonYear, 2036, 'Reached 2036/37 season launch');
  assert.equal(state.currentDate, '2036-10-01');
  assert.equal(state.seasonArchives.length, 10, '10 season archives recorded');
  assert.equal(getPlayerAthlete(state).age, 27, 'Player aged 17 -> 27 across 10 seasons');
  assert.ok(state.hallOfFame.length >= 20, `Hall of Fame populated with retired stars (${state.hallOfFame.length})`);

  // Verify teen height monotonically reached adult height and stabilized
  for (let i = 1; i < heightByAge.length; i++) {
    assert.ok(
      heightByAge[i].heightM >= heightByAge[i - 1].heightM,
      `Height non-decreasing (${heightByAge[i - 1].heightM} -> ${heightByAge[i].heightM})`
    );
  }

  // Verify WSC & OWG calendar cycle across 10 years
  for (const [sy, expectedType] of Object.entries(expectedChampionships)) {
    assert.equal(
      observedChamps[sy],
      expectedType,
      `Season ${sy}/${String(Number(sy) + 1).slice(-2)} championship should be ${expectedType} (got ${observedChamps[sy]})`
    );
  }

  // ───────────────────────────────────────────────────────────────────────────
  // TEST 3: Mature 10-Season Save/Load Round-Trip
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n[3/3] Verifying 10-Season Mature Save/Load Persistence...');
  const matureMeta = await fsStore.saveCareer(state, { slotId: 'slot_10y' });
  const matureReloaded = await fsStore.loadCareer('slot_10y');
  assert.equal(matureReloaded.seasonYear, 2036);
  assert.equal(matureReloaded.seasonArchives.length, 10);
  assert.equal(matureReloaded.athletes.length, state.athletes.length);
  assert.equal(matureReloaded.hallOfFame.length, state.hallOfFame.length);

  await fsStore.close();
  await idbStore.close();
  await fs.rm(tmpDir, { recursive: true, force: true });

  const totalSec = ((Date.now() - tStart) / 1000).toFixed(2);
  console.log(`\nALL STEP 5C CAREER SUITE TESTS PASSED in ${totalSec}s!`);
  console.log(JSON.stringify({
    finalSummary: buildCareerSummary(matureReloaded),
    hallOfFameCount: matureReloaded.hallOfFame.length,
    championshipsObserved: observedChamps,
    matureSaveSizeMB: Number((matureMeta.sizeBytes / 1024 / 1024).toFixed(2)),
    playerHeightProgression: heightByAge.slice(0, 5),
  }, null, 2));
}

runSuite().catch((err) => {
  console.error('STEP 5C SUITE FAILED:', err);
  process.exit(1);
});
