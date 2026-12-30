// Headless UI smoke test — actually executes TrophyRoomView, HubWorldTab (all 5 sub-tabs),
// Rival Inspector -> 3D Cabinet chain, fake-placeholder rejection, and old-save migration.
import fs from 'node:fs';
import { loadVenueIndex } from '../www/js/engine/index.js';
import { createNewCareer, migrateCareerPalmares } from '../www/js/engine/career/careerState.js';
import { TrophyRoomView, buildHardwareCatalog } from '../www/js/ui/trophyRoomView.js';
import { HubWorldTab } from '../www/js/ui/hubWorld.js';

function makeMockEl(childrenMap = {}) {
  const el = {
    innerHTML: '',
    textContent: '',
    value: '',
    classList: { toggle: () => {}, add: () => {}, remove: () => {} },
    addEventListener: () => {},
    querySelector: (sel) => childrenMap[sel] || null,
    querySelectorAll: () => [],
    getAttribute: () => null,
  };
  return el;
}

const men = JSON.parse(fs.readFileSync('www/data/roster/men.json', 'utf8'));
const women = JSON.parse(fs.readFileSync('www/data/roster/women.json', 'utf8'));
const venueIndex = await loadVenueIndex();
const state = createNewCareer({
  slotId: 'slot_ui_smoke',
  careerName: 'UI Smoke',
  seasonYear: 2026,
  playerConfig: { name: 'Smoke Tester', gender: 'M', nationality: 'AUT' },
  menRoster: men,
  womenRoster: women,
  venueIndex,
});

const byId = new Map(state.athletes.map((a) => [a.id, a]));
const oder = byId.get('fis_512269');
const shif = byId.get('fis_6535237');
const hirs = byId.get('fis_53831');

// 1. Player TrophyRoomView.render() (Season 1 + archived season)
{
  const tr = new TrophyRoomView();
  const host = makeMockEl();
  tr.render(host, state);
  if (!host.innerHTML.includes('Career Trajectory') || !host.innerHTML.includes('tr6c-spark-svg')) {
    throw new Error('Player TrophyRoomView missing sparkline');
  }
  if (!host.innerHTML.includes('GOAL')) throw new Error('Player TrophyRoomView missing target goals');
  if (host.innerHTML.includes('NaN') || host.innerHTML.includes('undefined')) {
    throw new Error('Player TrophyRoomView contains NaN/undefined');
  }
  tr.dispose();
  console.log('✅ 1. Player TrophyRoomView.render() green (sparkline + goals, zero TDZ/NaN)');
}

// 2. Rival TrophyRoomView.render() for Odermatt, Shiffrin, Hirscher
for (const [ath, expStarts, expWins, expPod] of [
  [oder, '199', '54', '102'],
  [shif, '304', '110', '168'],
  [hirs, '248', '67', '138'],
]) {
  const tr = new TrophyRoomView();
  const host = makeMockEl();
  tr.render(host, state, { athlete: ath, isRival: true });
  if (host.innerHTML.includes('Career Trajectory') || host.innerHTML.includes('tr6c-spark-svg')) {
    throw new Error(`Rival TrophyRoomView leaked sparkline for ${ath.name}`);
  }
  if (!host.innerHTML.includes(`>${expStarts}<`) || !host.innerHTML.includes(`>${expWins}<`) || !host.innerHTML.includes(`>${expPod}<`)) {
    throw new Error(`Rival TrophyRoomView wrong KPIs for ${ath.name}`);
  }
  tr.dispose();
}
console.log('✅ 2. Rival TrophyRoomView.render() green for Odermatt, Shiffrin, Hirscher');

// 3. HubWorldTab.render() across ALL 5 sub-tabs x BOTH genders
{
  const wt = new HubWorldTab({});
  for (const tab of ['standings', 'fislist', 'scouting', 'hof', 'news']) {
    for (const gender of ['M', 'W']) {
      wt.subTab = tab;
      wt.gender = gender;
      const box = makeMockEl();
      wt.render(box, state);
      if (!box.innerHTML || box.innerHTML.length < 100) {
        throw new Error(`HubWorldTab empty render on ${tab}/${gender}`);
      }
      if (tab === 'hof' && (!box.innerHTML.includes('HALL OF FAME') || !box.innerHTML.includes('All-Time Legends'))) {
        throw new Error(`Hall of Fame render incomplete for ${gender}`);
      }
    }
  }
  wt.dispose();
  console.log('✅ 3. HubWorldTab all 5 sub-tabs (incl. Hall of Fame) x M/W green');
}

// 4. HubWorldTab Inspector -> 3D Cabinet chain + fake athlete.fis rejection
{
  const trophyHost = makeMockEl();
  const inspectorHost = makeMockEl({ '[data-inspect-trophy-host="1"]': trophyHost });
  const container = makeMockEl({ '[data-world-inspector-host="1"]': inspectorHost });
  const wt = new HubWorldTab({});

  // Profile mode for Odermatt
  wt.inspectorViewMode = 'profile';
  wt._renderInspectorModal(container, state, oder);
  if (!inspectorHost.innerHTML.includes('WC: 199 Starts · 54W · 102P')) {
    throw new Error('Odermatt Inspector WC stats mismatch');
  }
  if (!inspectorHost.innerHTML.includes('🏆 3D Cabinet (29)')) {
    throw new Error('Odermatt Inspector missing 3D Cabinet (29)');
  }

  // Live 3D Cabinet toggle chain inside Inspector
  wt.inspectorViewMode = 'trophies';
  wt._renderInspectorModal(container, state, oder);
  if (!trophyHost.innerHTML.includes('Big Crystal Globe') || trophyHost.innerHTML.includes('tr6c-spark-svg')) {
    throw new Error('Odermatt Inspector 3D Cabinet body invalid');
  }
  wt.dispose();

  // Unseeded rookie with injected fake athlete.fis placeholder MUST show 0 / 0
  const rookie = state.athletes.find((a) => !a.isPlayer && a.tier === 'entry');
  const savedFis = rookie.fis;
  rookie.fis = { ...(rookie.fis || {}), careerWins: 999, careerPodiums: 888 };
  wt.inspectorViewMode = 'profile';
  wt._renderInspectorModal(container, state, rookie);
  rookie.fis = savedFis;
  if (inspectorHost.innerHTML.includes('999 / 888')) {
    throw new Error('Fake athlete.fis placeholder leaked into Inspector!');
  }
  if (inspectorHost.innerHTML.includes('data-inspect-trophies="1"')) {
    throw new Error('0-hardware rookie should not show 3D Cabinet button');
  }
  console.log('✅ 4. Inspector -> 3D Cabinet chain & fake-placeholder rejection green');
}

// 5. Simulated legacy pre-palmarès save migration (additive + medal preserve + idempotent)
{
  const oldSave = createNewCareer({
    slotId: 'slot_legacy',
    careerName: 'Legacy Save',
    seasonYear: 2026,
    playerConfig: { name: 'Old Save Player', gender: 'M', nationality: 'AUT' },
    menRoster: men,
    womenRoster: women,
    venueIndex,
  });
  const o = oldSave.athletes.find((a) => a.id === 'fis_512269');
  o.careerStats = {
    racesStarted: 5, wins: 1, podiums: 2,
    wcStarts: 3, wcWins: 1, wcPodiums: 2,
    dnfs: 0, dnqs: 0, prizeEur: 50000,
    globesWon: [],
    medals: [{ seasonYear: 2026, category: 'WSC', discipline: 'GS', medal: 'GOLD', venue: 'Crans-Montana' }],
    cocTitles: [],
    bestFisByDisc: { DH: 1, SG: 1, GS: 0, SL: 50 },
  };
  const firstRun = migrateCareerPalmares(oldSave);
  if (firstRun < 1) throw new Error('Expected migrateCareerPalmares to migrate >= 1 athlete');
  if (o.careerStats.wcStarts !== 202 || o.careerStats.wcWins !== 55 || o.careerStats.wcPodiums !== 104) {
    throw new Error(`Wrong additive migration counts: ${JSON.stringify({ s: o.careerStats.wcStarts, w: o.careerStats.wcWins, p: o.careerStats.wcPodiums })}`);
  }
  if (o.careerStats.racesStarted !== 204) throw new Error(`Expected racesStarted 204, got ${o.careerStats.racesStarted}`);
  if (!o.careerStats.medals.some((m) => m.venue === 'Crans-Montana')) {
    throw new Error('Existing mid-save medal was wiped during migration!');
  }
  if (o.careerStats.globesWon.length !== 16) throw new Error(`Expected 16 globes, got ${o.careerStats.globesWon.length}`);
  const secondRun = migrateCareerPalmares(oldSave);
  if (secondRun !== 0 || o.careerStats.wcStarts !== 202) {
    throw new Error('migrateCareerPalmares is not idempotent!');
  }
  console.log('✅ 5. Legacy save migration green (additive + preserves mid-save medals + idempotent)');
}

// 6. Full 19-trophy Player Goal Checklist & per-tour / per-discipline dedupe
{
  const player = state.athletes.find((a) => a.isPlayer);
  const freshCatalog = buildHardwareCatalog(state, player, { includeTargets: true });
  if (freshCatalog.length !== 19) {
    throw new Error(`Expected 19 career goals for fresh player, got ${freshCatalog.length}`);
  }
  const origCoc = player.careerStats.cocTitles;
  const origGlobes = player.careerStats.globesWon;
  player.careerStats.cocTitles = [{ seasonYear: 2026, tour: 'EC', discipline: 'overall', points: 920 }];
  player.careerStats.globesWon = [{ seasonYear: 2026, discipline: 'GS' }];
  const afterWin = buildHardwareCatalog(state, player, { includeTargets: true });
  player.careerStats.cocTitles = origCoc;
  player.careerStats.globesWon = origGlobes;

  const earnedIds = new Set(afterWin.filter((i) => i.earned).map((i) => i.id));
  const goalIds = new Set(afterWin.filter((i) => !i.earned).map((i) => i.id));
  if (earnedIds.size !== 2 || goalIds.size !== 17) {
    throw new Error(`Expected 2 earned + 17 remaining goals, got ${earnedIds.size} earned + ${goalIds.size} goals`);
  }
  if (goalIds.has('target_coc_ec_overall') || !goalIds.has('target_coc_ec_disc') || !goalIds.has('target_coc_nac_overall') || !goalIds.has('target_coc_fec_overall')) {
    throw new Error('COC per-tour / per-discipline goal dedupe failed');
  }
  if (goalIds.has('target_globe_GS') || !goalIds.has('target_globe_SL') || !goalIds.has('target_big_globe')) {
    throw new Error('WC discipline globe goal dedupe failed');
  }
  console.log('✅ 6. All 19 career goals (4 WC discs + 5 COC tours x Ovr/Disc + 3 Majors) & per-tour dedupe green');
}

console.log('\n=== ALL 6 UI & MIGRATION SMOKE CHECKS PASSED ===');
