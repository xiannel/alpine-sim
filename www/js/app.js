/**
 * alpine-sim — Step 2.4 Interactive Mobile Race Sandbox Controller
 * Wires Step 1 Physics + Step 2 Models + Downward 2D Canvas Viewer.
 */

import {
  // Step 1
  loadCourseTerrain,
  generateCourse,
  simulateRun,
  // Step 2
  FLUORO_FREE_WAX_CATALOG,
  GEAR_TIER_SPECS,
  SKI_TECH_SPECS,
  WEATHER_PRESETS,
  buildPhysicalSkier,
  buildRaceConditionsForBib,
  createPresetAthlete,
  createSkiPair,
  evaluatePostRunInjury,
  evolveWeatherToRun2,
  generateAiAthlete,
  generateRaceWeather,
  getPublicProfile,
  recordScoutingEvent,
  suggestRaceSetup,
} from './engine/index.js';
import { RaceViewer2D } from './ui/raceViewer2D.js';

const VENUE_FILES = [
  './data/venues/kitzbuehel.json',
  './data/venues/schladming.json',
];

const PRESET_OPTIONS = [
  { id: 'wc_ice_specialist', label: 'WC Ice Specialist (M. Eisner — AUT)' },
  { id: 'wc_slush_bruiser', label: 'WC Slush Bruiser (T. Solbakken — NOR)' },
  { id: 'wc_speed_daredevil', label: 'WC Speed Daredevil (B. Vonlanthen — SUI)' },
  { id: 'wc_composed_technician', label: 'WC Ice-Cold Tech (E. Cavalli — ITA)' },
  { id: 'glass_knees_phenom', label: 'Glass Knees Phenom (C. Vance — USA)' },
  { id: 'iron_knees_grinder', label: 'Iron Knees Grinder (S. Lindner — GER)' },
  { id: 'entry_rookie_15', label: 'Age-15 Entry Rookie (K. Delgado — PHI)' },
];

const GHOST_MODES = [
  { id: 'none', label: 'No Ghost' },
  { id: 'bib55', label: 'Same Skier @ Late Bib #55 (Ruts)' },
  { id: 'cheap_gear', label: 'Same Skier on Used Club Gear + Bulk Wax' },
  { id: 'wrong_wax', label: 'Same Skier with Wrong Fluoro-Free Wax' },
  { id: 'wc_benchmark', label: 'WC Benchmark (Service Course + Optimal Wax)' },
  { id: 'temperament_rival', label: 'Temperament Rival (Daredevil vs Ice-Cold)' },
];

const state = {
  venues: [],
  courseCatalog: [],
  athlete: createPresetAthlete('wc_ice_specialist'),
  revealFog: false,
  weatherBundle: null,
  lastBuilt: null,
  lastSim: null,
  lastGhostSim: null,
  lastInjury: null,
  lastAdvice: null,
  aiCounter: 1,
};

const $ = (id) => document.getElementById(id);

let viewer = null;

function formatTime(sec) {
  if (!Number.isFinite(sec)) return '--.--';
  const m = Math.floor(sec / 60);
  const rem = sec - m * 60;
  return m > 0 ? `${m}:${rem.toFixed(2).padStart(5, '0')}` : `${rem.toFixed(2)}s`;
}

function formatDelta(sec) {
  if (sec === null || !Number.isFinite(sec)) return '--';
  const sign = sec > 0 ? '+' : '';
  return `${sign}${sec.toFixed(2)}s`;
}

function getSelectedCourseEntry() {
  const idx = Number($('courseSelect').value || 0);
  return state.courseCatalog[idx] || state.courseCatalog[0];
}

function getSelectedDiscipline() {
  const entry = getSelectedCourseEntry();
  return entry?.course?.disciplines?.[0] || 'GS';
}

function refreshWeather() {
  const entry = getSelectedCourseEntry();
  if (!entry) return;
  const disc = getSelectedDiscipline();
  const preset = $('weatherSelect').value;
  const runNum = Number($('runNumberSelect').value || 1);
  const bib = Number($('bibInput').value || 1);
  const seed = $('seedInput').value.trim() || 'alpine-sandbox-1';

  const run1 = generateRaceWeather({
    venueClimate: entry.venue.climate,
    discipline: disc,
    bibNumber: bib,
    seed: `${seed}:${entry.course.id}`,
    weatherPreset: preset === 'auto' ? null : preset,
    isWorldCup: entry.course.homologationTier === 'WC',
  });

  state.weatherBundle =
    runNum === 2
      ? evolveWeatherToRun2(run1, {
          seed: `${seed}:${entry.course.id}:r2`,
          discipline: disc,
          isNightRace: entry.course.id.includes('sl') && entry.venue.id.includes('schladming'),
        })
      : run1;

  const w = state.weatherBundle;
  $('weatherSummary').textContent =
    `Forecast: ${w.forecast.summary} | Actual Snow: ${w.actual.snowTempC}°C (${w.dominantSurface}, Rut ×${w.actual.rutMultiplier})`;
}

function renderAthleteCard() {
  const pub = getPublicProfile(state.athlete, { revealAll: state.revealFog });
  const a = state.athlete;
  const r = pub.disciplineRatings;

  $('athleteHeader').innerHTML = `
    <div class="ath-title">
      <strong>${pub.name}</strong>
      <span class="pill">${pub.nationality}</span>
      <span class="pill tier-${pub.tier}">${pub.tier.toUpperCase()}</span>
      <span class="pill">${pub.gender} • Age ${pub.age}</span>
    </div>
    <div class="ath-meta">
      ${pub.body.currentHeightM.toFixed(2)}m (${pub.body.skeletalFrame}) • ${pub.body.massKg}kg •
      Temp: <strong>${pub.temperament}</strong> •
      €${pub.finances.balanceEur.toLocaleString()} (${pub.finances.fundingTier})
    </div>
    <div class="disc-grid">
      <div><span>DH</span><strong>${r.DH}</strong></div>
      <div><span>SG</span><strong>${r.SG}</strong></div>
      <div><span>GS</span><strong>${r.GS}</strong></div>
      <div><span>SL</span><strong>${r.SL}</strong></div>
      <div><span>OVR</span><strong>${r.overall}</strong></div>
    </div>
  `;

  // Fog of War Intrinsic Table
  const intRows = Object.entries(pub.intrinsicView)
    .map(([k, v]) => {
      const cls =
        v.status === 'confirmed'
          ? 'intel-high'
          : v.status === 'unknown'
            ? 'intel-unknown'
            : 'intel-mid';
      return `<div class="stat-row"><span>${k}</span><strong class="${cls}">${v.label}</strong></div>`;
    })
    .join('');

  $('intrinsicBox').innerHTML = `
    <div class="subhead">
      Intrinsic Genetics (${state.revealFog ? 'DEBUG REVEALED' : `Fog of War • ${Math.round(pub.scoutingSummary.avgConfidence * 100)}% Conf`})
    </div>
    <div class="stat-grid">${intRows}</div>
  `;

  // Key Extrinsic Snapshot
  const e = a.extrinsic;
  const extPairs = [
    ['Carving', e.carvingEdgeFeel],
    ['Gliding', e.glidingAero],
    ['QuickFeet', e.quickFeetRhythm],
    ['JumpTech', e.jumpTerrainTech],
    ['IceGrip', e.iceGrip],
    ['SlushFeel', e.softSlushFeel],
    ['RutHandle', e.rutRoughHandling],
    ['LineIQ', e.courseLineIQ],
    ['Composure', e.raceComposure],
    ['Consistency', e.consistency],
    ['LegStr', e.legStrength],
    ['Stamina', e.stamina],
  ];
  $('extrinsicBox').innerHTML = `
    <div class="subhead">Extrinsic Skills (1–99)</div>
    <div class="stat-grid compact">
      ${extPairs.map(([lbl, val]) => `<div class="stat-row"><span>${lbl}</span><strong>${val}</strong></div>`).join('')}
    </div>
  `;
}

function runTechSuggest() {
  refreshWeather();
  const disc = getSelectedDiscipline();
  const gearTier = $('gearTierSelect').value;
  const skiTechTier = $('skiTechSelect').value;
  const ski = createSkiPair({
    discipline: disc,
    gender: state.athlete.gender,
    tier: gearTier,
    athleteMassKg: state.athlete.extrinsic.massKg,
  });

  const advice = suggestRaceSetup({
    skiTechTier,
    forecast: state.weatherBundle.forecast,
    discipline: disc,
    athlete: state.athlete,
    ski,
    seed: `${$('seedInput').value}:advice`,
  });
  state.lastAdvice = advice;

  $('waxSelect').value = advice.recommendedWaxId;
  $('dinInput').value = advice.recommendedDin;
  $('dinVal').textContent = advice.recommendedDin.toFixed(1);
  $('techAdviceBox').innerHTML = `
    <strong>Tech Advice (${Math.round(advice.advisorConfidence * 100)}% conf • Est. €${advice.estimatedRaceCostEur}):</strong>
    ${advice.rationale}
  `;
}

function buildRunAndSimulate() {
  const entry = getSelectedCourseEntry();
  if (!entry) return;
  refreshWeather();

  const disc = getSelectedDiscipline();
  const seed = $('seedInput').value.trim() || 'alpine-sandbox-1';
  const setterProfile = $('setterSelect').value;
  const runNumber = Number($('runNumberSelect').value || 1);
  const bibNumber = Number($('bibInput').value || 1);
  const gearTier = $('gearTierSelect').value;
  const skiTechTier = $('skiTechSelect').value;
  const waxId = $('waxSelect').value;
  const dinSetting = Number($('dinInput').value || 13);

  const preRunTactics = {
    riskLevel: Number($('riskInput').value) / 100,
    lineChoice: $('lineSelect').value,
    tuckAggression: Number($('tuckInput').value) / 100,
    jumpAbsorption: Number($('jumpInput').value) / 100,
  };

  const terrain = loadCourseTerrain(entry.venue, entry.course.id);
  const coursePlan = generateCourse(terrain, {
    discipline: disc,
    seed: `${seed}:course:${entry.course.id}:r${runNumber}`,
    setterProfile,
    runNumber,
  });

  const ski = createSkiPair({
    discipline: disc,
    gender: state.athlete.gender,
    tier: gearTier,
    dinSetting,
    athleteMassKg: state.athlete.extrinsic.massKg,
  });

  const raceConditions = buildRaceConditionsForBib(state.weatherBundle, bibNumber);
  const built = buildPhysicalSkier({
    athlete: state.athlete,
    discipline: disc,
    ski,
    waxId,
    skiTechTier,
    raceConditions,
    weatherMeta: state.weatherBundle,
    preRunTactics,
    raceContext: { runNumber, stakesPressure: entry.course.homologationTier === 'WC' ? 0.85 : 0.4 },
    seed: `${seed}:primary`,
  });

  const simResult = simulateRun({
    terrain,
    coursePlan,
    physicalSkier: built.physicalSkier,
    raceConditions,
    seed: `${seed}:sim:primary`,
    recordTrace: true,
    traceHz: 25,
  });

  const injuryReport = evaluatePostRunInjury(simResult, state.athlete, {
    ski,
    discipline: disc,
    seed: `${seed}:inj`,
  });

  // Optional Ghost Comparison Run
  const ghostMode = $('ghostSelect').value;
  let ghostSim = null;
  let ghostLabel = '';

  if (ghostMode !== 'none') {
    let gAthlete = state.athlete;
    let gSki = ski;
    let gWaxId = waxId;
    let gTech = skiTechTier;
    let gCond = { ...raceConditions };

    if (ghostMode === 'bib55') {
      gCond = buildRaceConditionsForBib(state.weatherBundle, 55);
      ghostLabel = 'Bib #55 (Ruts)';
    } else if (ghostMode === 'cheap_gear') {
      gSki = createSkiPair({ discipline: disc, gender: state.athlete.gender, tier: 'used_club', athleteMassKg: state.athlete.extrinsic.massKg });
      gWaxId = 'ff_universal_bulk';
      gTech = 'self_tuned';
      ghostLabel = 'Used Club + Bulk Wax';
    } else if (ghostMode === 'wrong_wax') {
      gWaxId = state.weatherBundle.actual.snowTempC > -2.5 ? 'ff_arctic_polar' : 'ff_warm_wet_liquid';
      ghostLabel = 'Wrong Wax';
    } else if (ghostMode === 'wc_benchmark') {
      gAthlete = createPresetAthlete(disc === 'DH' || disc === 'SG' ? 'wc_speed_daredevil' : 'wc_ice_specialist');
      gSki = createSkiPair({ discipline: disc, gender: gAthlete.gender, tier: 'wc_service_course', athleteMassKg: gAthlete.extrinsic.massKg });
      gWaxId = state.weatherBundle.actual.snowTempC > -2.5 ? 'ff_wc_powder_warm' : 'ff_wc_powder_cold';
      gTech = 'dedicated_wc_serviceman';
      gCond = buildRaceConditionsForBib(state.weatherBundle, 1);
      ghostLabel = 'WC Benchmark';
    } else if (ghostMode === 'temperament_rival') {
      const rivalId =
        state.athlete.intrinsic.temperament === 'daredevil'
          ? 'wc_composed_technician'
          : 'wc_speed_daredevil';
      gAthlete = createPresetAthlete(rivalId);
      gSki = createSkiPair({ discipline: disc, gender: gAthlete.gender, tier: gearTier, athleteMassKg: gAthlete.extrinsic.massKg });
      ghostLabel = gAthlete.name;
    }

    const gBuilt = buildPhysicalSkier({
      athlete: gAthlete,
      discipline: disc,
      ski: gSki,
      waxId: gWaxId,
      skiTechTier: gTech,
      raceConditions: gCond,
      weatherMeta: state.weatherBundle,
      preRunTactics,
      raceContext: { runNumber, stakesPressure: 0.85 },
      seed: `${seed}:ghost`,
    });

    ghostSim = simulateRun({
      terrain,
      coursePlan,
      physicalSkier: gBuilt.physicalSkier,
      raceConditions: gCond,
      seed: `${seed}:sim:ghost`,
      recordTrace: true,
      traceHz: 25,
    });
  }

  state.lastBuilt = built;
  state.lastSim = simResult;
  state.lastGhostSim = ghostSim;
  state.lastInjury = injuryReport;

  // Render Run Diagnostics & Splits
  renderPostRunReport({ built, simResult, ghostSim, ghostLabel, injuryReport });

  // Load into 2D Canvas Viewer and start playback
  viewer.setRaceData({
    terrain,
    courseMeta: entry.course,
    coursePlan,
    primaryResult: simResult,
    primaryLabel: state.athlete.name,
    primaryBib: bibNumber,
    rutMultiplier: raceConditions.rutMultiplier,
    ghostResult: ghostSim,
    ghostLabel,
  });
  viewer.play();
}

function renderPostRunReport({ built, simResult, ghostSim, ghostLabel, injuryReport }) {
  const sum = simResult.telemetrySummary || {};
  const auto = built.autonomyReport;
  const wax = built.waxReport;

  const statusHtml =
    simResult.status === 'FINISHED'
      ? `<span class="badge-ok">FINISHED ${formatTime(simResult.timeSec)}</span>`
      : `<span class="badge-dnf">DNF • ${simResult.dnf?.reason || 'CRASH'} @ ${Math.round(simResult.dnf?.s || 0)}m</span>`;

  let ghostHtml = '';
  if (ghostSim) {
    if (simResult.status === 'FINISHED' && ghostSim.status === 'FINISHED') {
      const diff = simResult.timeSec - ghostSim.timeSec;
      const cls = diff <= 0 ? 'delta-fast' : 'delta-slow';
      ghostHtml = `<div>vs ${ghostLabel}: <strong class="${cls}">${formatDelta(diff)}</strong> (${formatTime(ghostSim.timeSec)})</div>`;
    } else {
      ghostHtml = `<div>vs ${ghostLabel}: <strong>${ghostSim.status}</strong> ${ghostSim.status === 'FINISHED' ? formatTime(ghostSim.timeSec) : ''}</div>`;
    }
  }

  const autonomyHtml = auto.overrideNotes.length
    ? `<div class="note-warn"><strong>Autonomous Override:</strong> ${auto.overrideNotes.join(' ')}</div>`
    : `<div class="note-ok">Skier executed pre-run plan (Risk ${Math.round(auto.effective.riskLevel * 100)}%, Line: ${auto.effective.lineChoice}).</div>`;

  const injuryHtml = injuryReport.injured
    ? `<div class="note-danger"><strong>Medical:</strong> ${injuryReport.summary} (${injuryReport.bodyPart}, ${injuryReport.recoveryDays}d)</div>`
    : `<div class="note-muted">Medical: ${injuryReport.summary}</div>`;

  const splitsHtml = (simResult.splits || [])
    .map((sp, i) => {
      const lbl = sp.name || sp.label || `S${i + 1}`;
      const t = sp.timeSec ?? sp.elapsedSec ?? sp.t ?? 0;
      return `<span><strong>${lbl}:</strong> ${formatTime(t)}</span>`;
    })
    .join('');

  $('runReportBox').innerHTML = `
    <div class="report-top">
      ${statusHtml}
      <span>Max ${Math.round(sum.maxSpeedKmh || 0)} km/h • Avg ${Math.round(sum.avgSpeedKmh || 0)} km/h • Max ${Number(sum.maxGLoad || 0).toFixed(2)}G • Jumps ${sum.jumpsCount || 0}</span>
    </div>
    ${ghostHtml}
    <div class="note-muted">Wax Match: <strong>${Math.round(wax.waxMatch * 100)}%</strong> (€${wax.costEur}) — ${wax.diagnosis}</div>
    ${autonomyHtml}
    ${injuryHtml}
    ${splitsHtml ? `<div class="splits-row">${splitsHtml}</div>` : ''}
  `;
}

function updateLiveHud(frame) {
  const p = frame.primaryState;
  $('hudTime').textContent = formatTime(frame.simTime);
  $('hudSpeed').textContent = p ? `${((p.speedMs || 0) * 3.6).toFixed(1)} km/h` : '0.0 km/h';
  $('hudGLoad').textContent = p ? `${(p.gLoad || 1).toFixed(2)} G` : '1.00 G';
  $('hudStab').textContent = p ? `${Math.round((p.stability ?? 1) * 100)}%` : '100%';
  $('hudDelta').textContent = frame.ghostDeltaSec !== null ? formatDelta(frame.ghostDeltaSec) : '--';
  $('hudDelta').className =
    frame.ghostDeltaSec === null
      ? 'hud-val'
      : frame.ghostDeltaSec <= 0
        ? 'hud-val delta-fast'
        : 'hud-val delta-slow';

  $('scrubSlider').value = Math.round(frame.progressFrac * 1000);
  $('btnPlayPause').textContent = frame.playing ? '⏸ Pause' : '▶ Play';
}

async function init() {
  // Load Tier-1 Venue JSONs
  const loaded = await Promise.all(
    VENUE_FILES.map(async (url) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Failed to load ${url}`);
      return res.json();
    })
  );
  state.venues = loaded;
  state.courseCatalog = [];
  for (const venue of loaded) {
    for (const course of venue.courses || []) {
      state.courseCatalog.push({ venue, course });
    }
  }

  // Populate Course dropdown
  $('courseSelect').innerHTML = state.courseCatalog
    .map(
      (item, idx) =>
        `<option value="${idx}">${item.venue.name} — ${item.course.name} (${(item.course.disciplines || []).join('/')})</option>`
    )
    .join('');

  // Populate Presets dropdown
  $('presetSelect').innerHTML = PRESET_OPTIONS.map(
    (p) => `<option value="${p.id}">${p.label}</option>`
  ).join('');

  // Populate Gear Tier, Ski Tech, Wax, Weather & Ghost dropdowns
  $('gearTierSelect').innerHTML = Object.values(GEAR_TIER_SPECS)
    .map((g) => `<option value="${g.id}" ${g.id === 'wc_service_course' ? 'selected' : ''}>${g.label} (~€${g.priceEur.GS})</option>`)
    .join('');

  $('skiTechSelect').innerHTML = Object.values(SKI_TECH_SPECS)
    .map((t) => `<option value="${t.id}" ${t.id === 'dedicated_wc_serviceman' ? 'selected' : ''}>${t.label} (€${t.monthlyCostEur}/mo)</option>`)
    .join('');

  $('waxSelect').innerHTML = FLUORO_FREE_WAX_CATALOG.map(
    (w) => `<option value="${w.id}" ${w.id === 'ff_wc_powder_cold' ? 'selected' : ''}>${w.name} (€${w.costPerRaceEur})</option>`
  ).join('');

  $('weatherSelect').innerHTML =
    `<option value="auto">Venue Climate Auto</option>` +
    WEATHER_PRESETS.map((p) => `<option value="${p}">${p.replaceAll('_', ' ')}</option>`).join('');

  $('ghostSelect').innerHTML = GHOST_MODES.map(
    (g) => `<option value="${g.id}" ${g.id === 'bib55' ? 'selected' : ''}>${g.label}</option>`
  ).join('');

  // Initialize Canvas Viewer
  viewer = new RaceViewer2D($('raceCanvas'), { onFrame: updateLiveHud });

  // Bind UI Events
  $('courseSelect').addEventListener('change', refreshWeather);
  $('weatherSelect').addEventListener('change', refreshWeather);
  $('runNumberSelect').addEventListener('change', refreshWeather);
  $('bibInput').addEventListener('input', () => {
    $('bibVal').textContent = $('bibInput').value;
    refreshWeather();
  });

  $('presetSelect').addEventListener('change', () => {
    state.athlete = createPresetAthlete($('presetSelect').value);
    renderAthleteCard();
  });

  $('btnGenAi').addEventListener('click', () => {
    const tier = $('aiTierSelect').value;
    state.aiCounter += 1;
    state.athlete = generateAiAthlete({
      seed: `sandbox-ai-${tier}-${state.aiCounter}`,
      tier,
      gender: state.aiCounter % 2 === 0 ? 'W' : 'M',
    });
    renderAthleteCard();
  });

  $('btnToggleFog').addEventListener('click', () => {
    state.revealFog = !state.revealFog;
    $('btnToggleFog').textContent = state.revealFog ? '👁 Debug: Revealed' : '🌫 Fog of War: ON';
    renderAthleteCard();
  });

  $('btnScoutEvent').addEventListener('click', () => {
    recordScoutingEvent(state.athlete, 'training_camp', 'Sandbox camp');
    recordScoutingEvent(state.athlete, 'speed_race', 'Race telemetry');
    renderAthleteCard();
  });

  $('btnTechSuggest').addEventListener('click', runTechSuggest);
  $('btnSimulate').addEventListener('click', buildRunAndSimulate);

  $('btnPlayPause').addEventListener('click', () => viewer.togglePlay());
  $('btnReplay').addEventListener('click', () => viewer.replay());
  $('scrubSlider').addEventListener('input', () => {
    viewer.pause();
    viewer.seekFraction(Number($('scrubSlider').value) / 1000);
  });

  document.querySelectorAll('.speed-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.speed-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      viewer.setSpeed(Number(btn.dataset.speed));
    });
  });

  // Live slider readouts
  for (const [inputId, valId, suffix] of [
    ['riskInput', 'riskVal', '%'],
    ['tuckInput', 'tuckVal', '%'],
    ['jumpInput', 'jumpVal', '%'],
    ['dinInput', 'dinVal', ''],
  ]) {
    $(inputId).addEventListener('input', () => {
      $(valId).textContent = `${$(inputId).value}${suffix}`;
    });
  }

  renderAthleteCard();
  refreshWeather();
  runTechSuggest();
  buildRunAndSimulate();
}

init().catch((err) => {
  console.error(err);
  $('runReportBox').innerHTML = `<div class="note-danger">Init error: ${err.message}</div>`;
});
