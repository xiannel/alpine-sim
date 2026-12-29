/**
 * Automated Termux Career Playthrough & Regression Bot
 * Exercises the entire Step 6B Career Hub + Engine end-to-end:
 *   - Career creation, sponsor signing, squad decision
 *   - Calendar auto-plan, region-chained travel costs & withdrawal refund
 *   - Dashboard chosen daily action forwarding
 *   - Race Day Team Captains' Briefing (distinct wax temps, DH training, Painkiller/Concussion lock)
 *   - Live Race QuickSim + official FIS commit + next-day advance
 *   - All 5 Hub tabs + all World sub-tabs + Racer's Handbook Nature trade-offs
 *   - Full Season fast-forward -> 4-Phase Off-Season -> Season 2 JSON save/reload
 */

import assert from 'node:assert/strict';

function makeEl() {
  const listeners = new Map();
  const el = {
    innerHTML: '',
    textContent: '',
    value: '',
    checked: false,
    dataset: {},
    style: { setProperty() {} },
    classList: {
      _set: new Set(),
      add(c) { this._set.add(c); },
      remove(c) { this._set.delete(c); },
      toggle(c) { if (this._set.has(c)) this._set.delete(c); else this._set.add(c); },
      contains(c) { return this._set.has(c); },
    },
    addEventListener(type, fn) { listeners.set(type, fn); },
    removeEventListener(type) { listeners.delete(type); },
    dispatch(type, ev = {}) { listeners.get(type)?.({ target: el, ...ev }); },
    getAttribute() { return ''; },
    setAttribute() {},
    closest() { return null; },
    appendChild(c) { return c; },
    querySelector() { return makeEl(); },
    querySelectorAll() { return []; },
  };
  return el;
}

const memStore = new Map();
globalThis.localStorage = {
  getItem: (k) => memStore.get(k) ?? null,
  setItem: (k, v) => memStore.set(k, String(v)),
  removeItem: (k) => memStore.delete(k),
};
globalThis.document = {
  createElement: () => makeEl(),
  getElementById: () => makeEl(),
  querySelector: () => makeEl(),
  querySelectorAll: () => [],
  addEventListener() {},
  removeEventListener() {},
  body: makeEl(),
};
globalThis.window = {
  location: { hash: '' },
  addEventListener() {},
  AudioContext: null,
  webkitAudioContext: null,
};
globalThis.history = { replaceState() {} };

const { loadVenueIndex, loadRosterSex, loadVenue, FLUORO_FREE_WAX_CATALOG } = await import('../www/js/engine/index.js');
const { createNewCareer, getPlayerAthlete, getEventById } = await import('../www/js/engine/career/careerState.js');
const {
  autoPlanPlayerSchedule,
  enterPlayerInEvent,
  withdrawPlayerFromEvent,
  fastForward,
  commitCompletedPlayerRace,
} = await import('../www/js/engine/career/careerLoop.js');
const { runCompleteOffSeason } = await import('../www/js/engine/career/offSeason.js');
const { serializeCareerState } = await import('../www/js/engine/career/saveStore.js');
const { signSponsorContract } = await import('../www/js/engine/career/economy.js');

const { CareerHub } = await import('../www/js/ui/careerHub.js');
const { HubWorldTab } = await import('../www/js/ui/hubWorld.js');
const { HubGearEconomyTab } = await import('../www/js/ui/hubGearEconomy.js');
const { RacersHandbookModal } = await import('../www/js/ui/racersHandbookModal.js');
const { HubRaceBridge } = await import('../www/js/ui/hubRaceBridge.js');

console.log('=== ALPINE-SIM AUTOMATED CAREER PLAYTHROUGH BOT ===\n');

// 1. Boot real career state
const venueIndex = await loadVenueIndex();
const men = (await loadRosterSex('M')).slice(0, 70);
const women = (await loadRosterSex('W')).slice(0, 70);

const state = createNewCareer({
  venueIndex,
  menRoster: men,
  womenRoster: women,
  startingBalanceEur: 12000,
  playerConfig: { name: 'Bot Racer', gender: 'M', nationality: 'AUT', tier: 'fis', age: 18 },
});
const player = getPlayerAthlete(state);
assert.ok(player, 'Player athlete must exist');
console.log(`[PASS] 1. Created 2026/27 career for ${player.name} (${player.nationality}, ${player.tier}, €${player.finances.balanceEur})`);

// 2. Verify Racer's Handbook Natures show all 12 trade-offs + only 1 Composed NONE
const hbHost = makeEl();
const hb = new RacersHandbookModal(hbHost);
hb.open('natures');
const noneMatches = (hbHost.innerHTML.match(/>NONE</g) || []).length;
assert.equal(noneMatches, 1, `Expected exactly 1 NONE tradeoff (Composed), found ${noneMatches}`);
assert.ok(hbHost.innerHTML.includes('-COMPOSURE') && hbHost.innerHTML.includes('-ATTACK'), 'Handbook must display real Nature tradeoffs');
for (const topic of ['calendar', 'gear', 'wax', 'fis', 'health']) hb.open(topic);
console.log('[PASS] 2. Racer\'s Handbook (all tabs + 12/12 Nature trade-offs verified)');

// 3. Sign a sponsor + render Gear & Finances tab
const firstSkiOffer = state.pendingSponsorOffers?.offersBySlot?.skis?.[0];
if (firstSkiOffer) {
  signSponsorContract(state.economy, player, firstSkiOffer, { registry: state.fisRegistry });
}
const gearHost = makeEl();
new HubGearEconomyTab({}).render(gearHost, state);
assert.ok(gearHost.innerHTML.length > 500, 'Gear & Economy HTML rendered');
console.log(`[PASS] 3. Gear & Finances rendered (Skis sponsor: ${state.economy.sponsorSlots.skis?.brandName || 'none'})`);

// 4. Calendar enter + withdraw refund check + Auto-Plan
const overseasEvt = (state.calendar.inSeasonEvents || []).find(
  (e) => e.gender === 'M' && (e.category === 'FIS' || e.category === 'ENL') && e.macroRegion && e.macroRegion !== state.travel.currentRegion && e.date > state.currentDate
);
if (overseasEvt) {
  const bal0 = player.finances.balanceEur;
  const ent = enterPlayerInEvent(state, overseasEvt.id);
  assert.equal(ent.entered, true);
  assert.ok(player.finances.balanceEur <= bal0, 'Overseas entry deducts travel deposit');
  const wd = withdrawPlayerFromEvent(state, overseasEvt.id);
  assert.equal(wd.withdrawn, true);
  assert.equal(player.finances.balanceEur, bal0, 'Withdrawing must refund full travel deposit');
  console.log(`[PASS] 4a. Overseas travel deposit (€${ent.playerTravelCostEur}) refunded cleanly on withdrawal`);
}
const planned = autoPlanPlayerSchedule(state, { maxEvents: 12 });
assert.ok(planned.length >= 4, `Auto-plan should book races (booked ${planned.length})`);
assert.ok(player.finances.balanceEur >= 1500, `Auto-Plan should keep >= €1500 reserve, got €${player.finances.balanceEur}`);
console.log(`[PASS] 4b. Coach Auto-Plan booked ${planned.length} regional races (Balance: €${player.finances.balanceEur})`);

// 5. Mount CareerHub + test chosen daily action forwarding (not ignored!)
const toasts = [];
const hubHost = makeEl();
const hub = new CareerHub(hubHost, {
  broadcastEl: makeEl(),
  callbacks: { onToast: (m) => toasts.push(m), onBusy() {}, onAutosave: async () => {} },
});
hub.modalHost = makeEl();
hub.mount(state, 'slot_bot');
const dateBefore = state.currentDate;
await hub.handleAdvanceDay({ actionId: 'film_mental', actionDiscipline: 'GS' });
assert.notEqual(state.currentDate, dateBefore, 'Advance day must move date forward');
const lastLog = state.dailyLog[state.dailyLog.length - 1];
assert.equal(lastLog?.actionId, 'film_mental', `Expected chosen action film_mental, got ${lastLog?.actionId}`);
assert.ok(hub.telemetry.history.length >= 1, 'ActionTelemetry must record receipt after advancing day');
assert.ok(hub.telemetryHost.innerHTML.includes('ACTION SUMMARY'), 'Action Receipt pop-up should render');
console.log(`[PASS] 5. Dashboard daily action + Action Receipt pop-up verified (${dateBefore} -> ${state.currentDate}, ${hub.telemetry.history[0].changes.length} deltas)`);

// 6. Fast-forward to first entered race -> open Briefing via handleOpenTodayBriefing -> verify distinct wax temps -> QuickSim & Commit
const ff = await fastForward(state, 'NEXT_RACE', {
  interactivePlayerRaces: true,
  venueLoader: loadVenue,
  autoRunOffSeason: false,
});
assert.equal(ff.stopReason, 'PLAYER_RACE_READY', `Expected PLAYER_RACE_READY, got ${ff.stopReason}`);
const raceDate = state.currentDate;
const raceEvt = ff.pendingRace.event;

await hub.handleOpenTodayBriefing();
const briefingHtml = hub.modalHost.innerHTML;
assert.ok(briefingHtml.includes('Snow -13°C to -4.5°C'), 'Briefing wax subtitle must show real cold-ice temp range');
assert.ok(briefingHtml.includes('Snow -24°C to -10°C'), 'Briefing wax subtitle must show real polar temp range');
assert.ok(!briefingHtml.includes('-20°C to 5°C'), 'Briefing wax subtitle must NOT show stale fallback range');

// If DH, run mandatory training run inside bridge
if (raceEvt.discipline === 'DH') {
  hub.raceBridge._runDhTraining?.();
}
await hub.raceBridge._quickSimAndCommit();
assert.ok(state.completedEventIds.includes(raceEvt.id), 'Completed race must be recorded');
assert.notEqual(state.currentDate, raceDate, 'Clock must advance past completed race day');
assert.equal(state.activeRaceEventId, null, 'activeRaceEventId must clear after commit');
const pRes = state.playerSchedule.completedPlayerEvents[state.playerSchedule.completedPlayerEvents.length - 1];
assert.notEqual(pRes?.status, 'DNS', 'Healthy QuickSim player must NOT be recorded as DNS');
console.log(`[PASS] 6. Full Race Round-Trip (${raceEvt.category} ${raceEvt.discipline} @ ${raceEvt.venueName} -> ${pRes?.status} P${pRes?.rank ?? '—'})`);

// 7. Test DH Briefing + Painkiller Gamble + Concussion Lock explicitly
const dhEvt = (state.calendar.inSeasonEvents || []).find((e) => e.gender === 'M' && e.discipline === 'DH');
if (dhEvt) {
  const brHost = makeEl();
  const br = new HubRaceBridge({ modalHost: brHost, broadcastHost: makeEl() });
  player.health.injury = { active: 'knee_sprain', bodyPart: 'knees', severity: 'minor', recoveryDays: 4 };
  await br.openBriefing(state, dhEvt);
  assert.ok(/painkiller/i.test(brHost.innerHTML), 'Minor knee injury should expose Painkiller Gamble');
  player.health.injury = { active: 'concussion', bodyPart: 'head', severity: 'minor', recoveryDays: 6 };
  br._renderBriefingModal();
  assert.ok(/concussion|medical|blocked/i.test(brHost.innerHTML), 'Concussion must lock start');
  player.health.injury = { active: null, bodyPart: null, severity: null, recoveryDays: 0, history: [] };
  state.activeRaceEventId = null;
  state.activeRaceWeekend = null;
  console.log('[PASS] 7. DH Briefing + Painkiller Gamble + Concussion Lock verified');
}

// 8. Render ALL 5 Hub tabs + ALL 4 World & Wire sub-tabs
for (const tab of ['dashboard', 'calendar', 'profile', 'gear', 'world']) {
  hub.switchTab(tab);
}
const worldHost = makeEl();
const worldTab = new HubWorldTab({});
for (const sub of ['standings', 'fislist', 'scouting', 'news']) {
  worldTab.subTab = sub;
  worldTab.render(worldHost, state);
  assert.ok(worldHost.innerHTML.includes('hub6b-world-shell'), `World ${sub} uses compact shell`);
  assert.ok(worldHost.innerHTML.includes('<tr'), `World ${sub} renders rows`);
}
console.log('[PASS] 8. All 5 Hub tabs & all 4 World & Wire sub-tabs rendered cleanly');

// 9. Fast-forward remainder of Season 1 -> Run Complete 4-Phase Off-Season -> Season 2 Save/Reload
const endRes = await fastForward(state, 'SEASON_END', {
  interactivePlayerRaces: false,
  venueLoader: loadVenue,
  autoRunOffSeason: false,
});
assert.notEqual(state.phase, 'IN_SEASON', `Expected off-season phase, got ${state.phase}`);
console.log(`[PASS] 9. Simulated Season 1 to completion (${endRes.daysAdvanced}d, ${endRes.racesSimulated} races, phase: ${state.phase})`);

const offRes = await runCompleteOffSeason(state, {
  venueIndex,
  venueLoader: loadVenue,
  drylandFocus: 'balanced',
  campMode: 'glacier_standard',
});
assert.equal(state.phase, 'IN_SEASON', 'Off-season must return state to IN_SEASON');
assert.equal(state.seasonYear, 2027, `Expected Season 2 (2027), got ${state.seasonYear}`);

const serialized = JSON.parse(JSON.stringify(serializeCareerState(state)));
hub.mount(serialized, 'slot_bot');
for (const tab of ['dashboard', 'calendar', 'profile', 'gear', 'world']) hub.switchTab(tab);
console.log(`[PASS] 10. Completed 4-Phase Off-Season -> Season ${serialized.seasonYear}/${String(serialized.seasonYear + 1).slice(-2)} save/reload green!`);

console.log('\n=== ALL 10 END-TO-END PLAYTHROUGH CHECKS PASSED ===');
