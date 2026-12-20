import {
  PRESET_ATHLETE_IDS,
  createPresetAthlete,
  generateAiAthlete,
  FLUORO_FREE_WAX_CATALOG,
  WEATHER_PRESETS,
  suggestRaceSetup,
  DH_TRAINING_EFFORTS,
  createRaceWeekend,
  runDhTrainingSession,
  prepareRun1,
  stepRun1Next,
  prepareRun2,
  stepRun2Next,
  finalizeRaceWeekend,
  replayRunFromState,
  solveMacroRace,
} from '../engine/index.js';
import { RaceViewer2D } from './raceViewer2D.js';

const EVENTS = [
  {
    id: 'schlad_sl',
    label: 'Schladming — Planai Night SL (2-Run Rev-30)',
    venueUrl: './data/venues/schladming.json',
    courseId: 'planai_sl',
    discipline: 'SL',
    isNightRace: true,
  },
  {
    id: 'schlad_gs',
    label: 'Schladming — Planai GS (2-Run Rev-30)',
    venueUrl: './data/venues/schladming.json',
    courseId: 'planai_gs',
    discipline: 'GS',
    isNightRace: false,
  },
  {
    id: 'kitz_sg',
    label: 'Kitzbühel — Streifalm SG (1-Run Speed)',
    venueUrl: './data/venues/kitzbuehel.json',
    courseId: 'streifalm_sg',
    discipline: 'SG',
    isNightRace: false,
  },
  {
    id: 'kitz_dh',
    label: 'Kitzbühel — Streif DH (Training + 1-Run)',
    venueUrl: './data/venues/kitzbuehel.json',
    courseId: 'streif_dh',
    discipline: 'DH',
    isNightRace: false,
  },
];

const venueCache = new Map();

async function loadVenue(url) {
  if (venueCache.has(url)) return venueCache.get(url);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load venue: ${url}`);
  const data = await res.json();
  venueCache.set(url, data);
  return data;
}

const $ = (id) => document.getElementById(id);

function fmtSec(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  const n = Number(val);
  if (n >= 60) {
    const mins = Math.floor(n / 60);
    const rem = (n - mins * 60).toFixed(2).padStart(5, '0');
    return `${mins}:${rem}`;
  }
  return `${n.toFixed(2)}s`;
}

function fmtDiff(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '';
  const n = Number(val);
  if (Math.abs(n) < 0.005) return 'LEAD';
  return `+${n.toFixed(2)}`;
}

function fmtEur(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '€0';
  const n = Math.round(Number(val));
  const sign = n < 0 ? '-' : '';
  return `${sign}€${Math.abs(n).toLocaleString('en-US')}`;
}

function esc(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function buildField({ discipline, tier, fieldSize, presetId, seed, playerUnderdog }) {
  const player = createPresetAthlete(presetId);
  const tierKey = tier === 'WC' ? 'wc' : tier === 'COC' ? 'ec' : tier === 'FIS' ? 'fis' : 'entry';

  if (playerUnderdog) {
    player.fis.wcslPoints[discipline] = 0;
    player.fis.points[discipline] = tier === 'WC' ? 28.5 : tier === 'COC' ? 42.0 : 85.0;
  } else if (tier === 'WC' && (player.fis.wcslPoints?.[discipline] ?? 0) === 0) {
    player.fis.wcslPoints[discipline] = 240;
    player.fis.points[discipline] = Math.min(player.fis.points?.[discipline] ?? 12, 8.5);
  }

  const athletes = [player];
  const aiCount = Math.max(11, fieldSize - 1);
  for (let i = 0; i < aiCount; i++) {
    let aiTier = tierKey;
    if (tier === 'WC') aiTier = i < 28 ? 'wc' : i < 48 ? 'ec' : 'fis';
    else if (tier === 'COC') aiTier = i < 18 ? 'ec' : 'fis';
    else if (tier === 'FIS') aiTier = i < 24 ? 'fis' : 'entry';

    const a = generateAiAthlete({
      seed: `${seed}:ai_${discipline}_${i}`,
      tier: aiTier,
      gender: 'M',
    });

    if (tier === 'WC') {
      a.fis.wcslPoints[discipline] = i < 32 ? Math.max(10, (32 - i) * 24) : 0;
      a.fis.points[discipline] = i < 30 ? Number((0.4 + i * 0.55).toFixed(2)) : Number((18 + i * 0.7).toFixed(2));
    } else if (tier === 'COC') {
      a.fis.wcslPoints[discipline] = 0;
      a.fis.points[discipline] = Number((12 + i * 1.15).toFixed(2));
    } else if (tier === 'FIS') {
      a.fis.wcslPoints[discipline] = 0;
      a.fis.points[discipline] = Number((22 + i * 1.6).toFixed(2));
    } else {
      a.fis.wcslPoints[discipline] = 0;
      a.fis.points[discipline] = Number((58 + i * 2.4).toFixed(2));
    }
    athletes.push(a);
  }

  return { athletes, player };
}

class WeekendController {
  constructor() {
    this.state = null;
    this.summary = null;
    this.macroResult = null;
    this.macroMs = null;
    this.isStepping = false;
    this.activeTab = 'results';
    this.resultFilter = 'all';
    this.lastWatched = null;

    this.viewer = new RaceViewer2D($('wkCanvas'), {
      onFrame: (f) => this.updateHud(f),
    });

    this.bindEvents();
    try {
      this.populateControls();
      this.startWeekend().catch((err) => {
        $('wkTicker').textContent = `Init error: ${err.message}`;
      });
    } catch (err) {
      $('wkTicker').textContent = `UI error: ${err.message}`;
    }
  }

  populateControls() {
    $('wkEventSelect').innerHTML = EVENTS.map(
      (e) => `<option value="${e.id}">${esc(e.label)}</option>`
    ).join('');

    $('wkPresetSelect').innerHTML = PRESET_ATHLETE_IDS.map((id) => {
      const p = createPresetAthlete(id);
      const nm = p.name || id;
      const nat = p.nationality || p.country || 'FIS';
      const tr = String(p.tier || 'wc').toUpperCase();
      return `<option value="${esc(id)}">${esc(nm)} (${esc(nat)} · ${esc(tr)})</option>`;
    }).join('');

    const presets = Array.isArray(WEATHER_PRESETS) ? WEATHER_PRESETS : Object.values(WEATHER_PRESETS || {});
    $('wkWeatherSelect').innerHTML =
      `<option value="">Auto (Venue Climate)</option>` +
      presets.map((w) => {
        const id = typeof w === 'string' ? w : w.id;
        const label = typeof w === 'string' ? w : (w.label || w.name || w.id);
        return `<option value="${esc(id)}">${esc(label)}</option>`;
      }).join('');

    $('wkWaxSelect').innerHTML = FLUORO_FREE_WAX_CATALOG.map((w) => {
      const price = w.costPerRaceEur ?? w.pricePerRaceEur ?? w.costEur ?? w.priceEur;
      const costStr = price != null ? ` · €${price}` : '';
      return `<option value="${esc(w.id)}">${esc(w.name)} (${w.minSnowTempC}..${w.maxSnowTempC}°C${costStr})</option>`;
    }).join('');

    const efforts = Object.entries(DH_TRAINING_EFFORTS || {});
    $('wkDhEffortSelect').innerHTML = efforts.map(
      ([k, v]) => `<option value="${esc(k)}"${k === 'test_gear' ? ' selected' : ''}>${esc(v.label || k)}</option>`
    ).join('');
  }

  bindEvents() {
    $('btnModeWeekend').addEventListener('click', () => this.switchMode('weekend'));
    $('btnModeSandbox').addEventListener('click', () => this.switchMode('sandbox'));

    $('wkBtnStart').addEventListener('click', () =>
      this.startWeekend().catch((e) => { $('wkTicker').textContent = `Start error: ${e.message}`; })
    );
    $('wkBtnMacro').addEventListener('click', () =>
      this.runQuickMacro().catch((e) => { $('wkTicker').textContent = `Macro error: ${e.message}`; })
    );

    // Changing Event or Tier starts a fresh weekend automatically so users don't get stuck on stale state
    $('wkEventSelect').addEventListener('change', () =>
      this.startWeekend().catch((e) => { $('wkTicker').textContent = `Load error: ${e.message}`; })
    );
    $('wkTierSelect').addEventListener('change', () =>
      this.startWeekend().catch((e) => { $('wkTicker').textContent = `Load error: ${e.message}`; })
    );

    $('wkBtnDhTrain').addEventListener('click', () => this.handleDhTraining());
    $('wkBtnTechSuggest').addEventListener('click', () => this.applyTechSuggestion());

    $('wkRiskInput').addEventListener('input', (e) => { $('wkRiskVal').textContent = `${e.target.value}%`; });
    $('wkTuckInput').addEventListener('input', (e) => { $('wkTuckVal').textContent = `${e.target.value}%`; });
    $('wkJumpInput').addEventListener('input', (e) => { $('wkJumpVal').textContent = `${e.target.value}%`; });

    $('wkBtnStep1').addEventListener('click', () => this.stepSync(1));
    $('wkBtnStep5').addEventListener('click', () => this.stepChunked({ maxBibs: 5 }));
    $('wkBtnToPlayer').addEventListener('click', () => this.stepChunked({ stopBeforePlayer: true }));
    $('wkBtnSkiMine').addEventListener('click', () => this.runPlayerBibAndWatch());
    $('wkBtnToFinal5').addEventListener('click', () => this.stepChunked({ stopBeforeFinalN: 5 }));
    $('wkBtnFinishRun').addEventListener('click', () => this.stepChunked({ finishRun: true }));
    $('wkBtnNextPhase').addEventListener('click', () => this.advancePhase());

    $('wkBtnPlayPause').addEventListener('click', () => {
      if (!this.lastWatched) return;
      this.viewer.togglePlay();
      this.syncPlayButton();
    });
    $('wkBtnReplay').addEventListener('click', () => {
      if (!this.lastWatched) return;
      this.viewer.replay();
      this.syncPlayButton();
    });
    $('wkScrubSlider').addEventListener('input', (e) => {
      if (!this.lastWatched) return;
      this.viewer.pause();
      this.viewer.seekFraction(Number(e.target.value) / 1000);
      this.syncPlayButton();
    });
    document.querySelectorAll('.wk-spd-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.wk-spd-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.viewer.setSpeed(Number(btn.dataset.speed));
      });
    });

    document.querySelectorAll('.wk-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeTab = btn.dataset.wktab;
        document.querySelectorAll('.wk-tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
        this.renderRaceCenter();
      });
    });

    document.querySelectorAll('.wk-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        this.resultFilter = chip.dataset.filter;
        document.querySelectorAll('.wk-chip').forEach((c) => c.classList.toggle('active', c === chip));
        this.renderRaceCenter();
      });
    });

    $('wkCenterBody').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-replay-id]');
      if (!btn) return;
      this.watchReplay({
        athleteId: btn.dataset.replayId,
        runNumber: Number(btn.dataset.replayRun || 1),
        sessionType: btn.dataset.replaySession || 'RACE',
        trainingSessionNumber: Number(btn.dataset.replayTrain || 1),
      });
    });
  }

  switchMode(mode) {
    const isWk = mode === 'weekend';
    $('weekendView').classList.toggle('hidden', !isWk);
    $('sandboxView').classList.toggle('hidden', isWk);
    $('btnModeWeekend').classList.toggle('active', isWk);
    $('btnModeSandbox').classList.toggle('active', !isWk);
    if (!isWk) this.viewer.pause();
    setTimeout(() => {
      window.dispatchEvent(new Event('resize'));
      if (isWk && this.lastWatched) this.viewer.render();
    }, 30);
  }

  getPlayerConfig() {
    return {
      waxId: $('wkWaxSelect').value || 'ff_universal_bulk',
      preRunTactics: {
        riskLevel: Number($('wkRiskInput').value) / 100,
        lineChoice: $('wkLineSelect').value || 'balanced',
        tuckAggression: Number($('wkTuckInput').value) / 100,
        jumpAbsorption: Number($('wkJumpInput').value) / 100,
      },
    };
  }

  getActiveWeatherBundle() {
    if (!this.state) return null;
    if (this.state.phase === 'RUN2_ACTIVE' || this.state.phase === 'RUN2_READY') {
      return this.state.run2?.weather || this.state.run1?.weather || this.state.run1?.baseWeather;
    }
    return this.state.run1?.weather || this.state.run1?.baseWeather;
  }

  applyTechSuggestion() {
    if (!this.state) return;
    const comp = this.state.competitors.get(this.state.playerAthleteId);
    const weather = this.getActiveWeatherBundle();
    if (!comp || !weather) return;
    try {
      const advice = suggestRaceSetup({
        skiTechTier: comp.quiver?.skiTechTier || comp.skiTechTier || 'club_tech',
        forecast: weather.forecast || weather.actual,
        discipline: this.state.discipline,
        athlete: comp.athlete,
        ski: comp.ski,
        budgetEur: comp.athlete?.finances?.balanceEur ?? 10000,
        seed: `${this.state.seed}:tech:${this.state.phase}`,
      });
      const recWax = advice?.recommendedWaxId || advice?.waxId;
      if (recWax) $('wkWaxSelect').value = recWax;
      const line = advice?.summary || advice?.explanation || advice?.notes?.join(' · ') || `Recommended wax: ${recWax || 'auto'}`;
      $('wkTechNote').textContent = `🔧 ${line}`;
    } catch (err) {
      $('wkTechNote').textContent = `Tech note: ${err.message}`;
    }
  }

  clearViewerOverlay(show, message = '') {
    const el = $('wkCanvasEmpty');
    if (!el) return;
    el.classList.toggle('hidden', !show);
    if (message) {
      el.innerHTML = message;
    }
  }

  async startWeekend() {
    if (this.isStepping) return;
    const ev = EVENTS.find((e) => e.id === $('wkEventSelect').value) || EVENTS[0];
    const tier = $('wkTierSelect').value || 'WC';
    const fieldSize = Number($('wkFieldSize').value || 45);
    const presetId = $('wkPresetSelect').value || PRESET_ATHLETE_IDS[0];
    const weatherPreset = $('wkWeatherSelect').value || null;
    const seed = ($('wkSeedInput').value || 'fis-2026').trim();
    const skipJuryCancel = $('wkNoCancel').checked;
    const playerUnderdog = $('wkUnderdog').checked;

    $('wkTicker').textContent = `Loading ${ev.label}...`;
    const venueJson = await loadVenue(ev.venueUrl);
    const { athletes, player } = buildField({
      discipline: ev.discipline,
      tier,
      fieldSize,
      presetId,
      seed,
      playerUnderdog,
    });

    this.viewer.pause();
    this.macroResult = null;
    this.macroMs = null;
    this.summary = null;
    this.lastWatched = null;

    this.state = createRaceWeekend({
      venueJson,
      courseId: ev.courseId,
      discipline: ev.discipline,
      tier,
      athletes,
      playerAthleteId: player.id,
      seed,
      weatherPreset,
      isNightRace: ev.isNightRace,
      dhTrainingSessionsPlanned: ev.discipline === 'DH' ? 1 : 0,
      skipJuryCancel,
      mutateAthletes: true,
    });

    if (!this.state.isDh) {
      const prep = prepareRun1(this.state);
      if (!prep.canStart) {
        this.summary = finalizeRaceWeekend(this.state);
      }
    }

    this.applyTechSuggestion();

    if (this.state.isDh) {
      $('wkTicker').textContent = `Step 1: Run mandatory DH Training at ${venueJson.name} before Race Day.`;
      this.clearViewerOverlay(
        true,
        `<strong>⛷ Streif DH Training Day</strong><span>FIS requires at least 1 completed training run before DH Race Day.</span><span>Tap <b>🎿 Run DH Training</b> above to qualify &amp; watch your run!</span>`
      );
    } else if (this.state.cancelled) {
      $('wkTicker').textContent = `FIS Jury Cancelled Race: ${this.state.cancellationReason || 'Severe Weather'}. Check "No Jury Cancel" or change Seed to retry.`;
      this.clearViewerOverlay(
        true,
        `<strong>⛔ Race Cancelled by FIS Jury</strong><span>${esc(this.state.cancellationReason || 'Severe alpine weather')}</span><span>Tick <b>No Jury Cancel</b> or pick another Seed to restart.</span>`
      );
    } else {
      $('wkTicker').textContent = `${venueJson.name} ${ev.discipline} ready (${fieldSize} skiers). Tap "⚡ Sim to My Bib" or "▶ +1 Bib" to start!`;
      this.clearViewerOverlay(
        true,
        `<strong>🏁 ${esc(venueJson.name)} · ${esc(ev.discipline)} Ready</strong><span>Tap <b>⚡ Sim to My Bib</b> (or <b>▶ +1 Bib</b>) above to start Run 1.</span><span>Your 2D run replays automatically here when you drop!</span>`
      );
    }

    $('wkRunReport').innerHTML = `<span class="note-muted">No run replayed yet. Tap <b>Ski My Run</b> or click <b>▶</b> on any skier in the leaderboard.</span>`;
    this.renderAll();
  }

  async runQuickMacro() {
    if (this.isStepping) return;
    const ev = EVENTS.find((e) => e.id === $('wkEventSelect').value) || EVENTS[0];
    const tier = $('wkTierSelect').value || 'WC';
    const fieldSize = Number($('wkFieldSize').value || 45);
    const presetId = $('wkPresetSelect').value || PRESET_ATHLETE_IDS[0];
    const weatherPreset = $('wkWeatherSelect').value || null;
    const seed = ($('wkSeedInput').value || 'fis-2026').trim();
    const skipJuryCancel = $('wkNoCancel').checked;
    const playerUnderdog = $('wkUnderdog').checked;

    const venueJson = await loadVenue(ev.venueUrl);
    const { athletes, player } = buildField({
      discipline: ev.discipline,
      tier,
      fieldSize,
      presetId,
      seed,
      playerUnderdog,
    });

    const t0 = performance.now();
    const res = solveMacroRace({
      venueJson,
      courseId: ev.courseId,
      discipline: ev.discipline,
      tier,
      athletes,
      playerAthleteId: player.id,
      seed,
      weatherPreset,
      isNightRace: ev.isNightRace,
      dhTrainingSessionsPlanned: ev.discipline === 'DH' ? 1 : 0,
      skipJuryCancel,
      mutateAthletes: true,
    });
    const dt = performance.now() - t0;

    this.viewer.pause();
    this.state = null;
    this.summary = null;
    this.lastWatched = null;
    this.macroResult = res;
    this.macroMs = dt;
    this.activeTab = 'results';
    document.querySelectorAll('.wk-tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.wktab === 'results'));

    this.clearViewerOverlay(
      true,
      `<strong>⚡ Instant Macro Race Finished (${dt.toFixed(2)} ms)</strong><span>Macro mode simulates full ${fieldSize}-skier FIS races without 2D traces for Career Mode speed.</span><span>Tap <b>🏁 Start Race Weekend</b> for interactive 2D replays.</span>`
    );

    $('wkTicker').textContent = res.cancelled
      ? `⚡ Macro Sim (${dt.toFixed(2)} ms): Cancelled by FIS Jury.`
      : `⚡ Macro Sim (${dt.toFixed(2)} ms): Winner ${res.officialResults?.standings?.[0]?.name || '—'} (${fmtSec(res.officialResults?.winnerTimeSec)})`;
    $('wkRunReport').innerHTML = `<span class="note-ok">⚡ Full ${fieldSize}-skier ${ev.discipline} solved in <b>${dt.toFixed(2)} ms</b>. See official standings &amp; FIS Penalty below.</span>`;

    this.renderAll();
  }

  hasCompletedDhTraining() {
    if (!this.state?.isDh) return true;
    return (this.state.dhTrainingSessions || []).some((s) => !s.cancelled && (s.results || []).length > 0);
  }

  handleDhTraining() {
    if (!this.state || !this.state.isDh || this.isStepping) return;
    const effort = $('wkDhEffortSelect').value || 'test_gear';
    const waxId = $('wkWaxSelect').value || null;

    const sess = runDhTrainingSession(this.state, {
      playerEffort: effort,
      playerWaxId: waxId,
      playerTuneAfter: true,
    });

    const comp = this.state.competitors.get(this.state.playerAthleteId);
    const famPct = ((comp?.dhFamiliarityBonus || 0) * 100).toFixed(1);

    if (sess?.cancelled) {
      $('wkTicker').textContent = `⚠ DH Training #${sess.sessionNumber} cancelled by weather — tap "Run DH Training" again for Training #${sess.sessionNumber + 1}!`;
    } else {
      const pRow = (sess.results || []).find((r) => r.athleteId === this.state.playerAthleteId);
      const statusTxt = pRow
        ? (pRow.status === 'FINISHED' ? `Finished in ${fmtSec(pRow.timeSec)}` : pRow.status)
        : 'Skipped (you will get DNS!)';
      $('wkTicker').textContent = `✅ DH Training #${sess.sessionNumber} complete · You: ${statusTxt} · Familiarity +${famPct}% · Ready for Race Day!`;

      if (pRow && pRow.status !== 'DNS') {
        this.watchReplay({
          athleteId: this.state.playerAthleteId,
          runNumber: 1,
          sessionType: 'DH_TRAINING',
          trainingSessionNumber: sess.sessionNumber,
        });
      } else {
        const leader = (sess.results || []).find((r) => r.status === 'FINISHED');
        if (leader) {
          this.watchReplay({
            athleteId: leader.athleteId,
            runNumber: 1,
            sessionType: 'DH_TRAINING',
            trainingSessionNumber: sess.sessionNumber,
          });
        }
      }
    }

    this.renderAll();
  }

  isPlayerUpNext() {
    if (!this.state) return false;
    if (this.state.phase === 'RUN1_ACTIVE') {
      return this.state.startList.entries[this.state.run1.nextIndex]?.athleteId === this.state.playerAthleteId;
    }
    if (this.state.phase === 'RUN2_ACTIVE') {
      return this.state.run2?.startListMeta?.startList?.[this.state.run2.nextIndex]?.athleteId === this.state.playerAthleteId;
    }
    return false;
  }

  stepSync(count = 1) {
    if (!this.state || this.isStepping) return;
    const cfg = this.getPlayerConfig();
    const wasR2 = this.state.phase === 'RUN2_ACTIVE' || this.state.phase === 'RUN2_READY';
    const res = wasR2
      ? stepRun2Next(this.state, { count, playerConfig: cfg })
      : stepRun1Next(this.state, { count, playerConfig: cfg });
    this.handleStepOutcome(res);
    this.maybeAutoLoadFirstReplay(wasR2 ? 2 : 1);
    this.renderAll();
  }

  runPlayerBibAndWatch() {
    if (!this.state || this.isStepping) return;
    const isR2 = this.state.phase === 'RUN2_ACTIVE';
    const runNum = isR2 ? 2 : 1;
    const cfg = this.getPlayerConfig();
    const res = isR2
      ? stepRun2Next(this.state, { count: 1, playerConfig: cfg })
      : stepRun1Next(this.state, { count: 1, playerConfig: cfg });

    this.handleStepOutcome(res);
    const pRec = (res?.newlySimulated || []).find((r) => r.athleteId === this.state.playerAthleteId);
    if (pRec && pRec.status !== 'DNS') {
      this.watchReplay({ athleteId: this.state.playerAthleteId, runNumber: runNum, sessionType: 'RACE' });
    } else if (pRec?.status === 'DNS') {
      $('wkRunReport').innerHTML = `<span class="badge-dnf">DNS</span> <span class="note-danger">${esc(pRec.dnsReason || 'Did Not Start')}</span>`;
    }
    this.renderAll();
  }

  async stepChunked({ maxBibs = 999, stopBeforePlayer = false, stopBeforeFinalN = 0, finishRun = false } = {}) {
    if (!this.state || this.isStepping) return;
    this.isStepping = true;
    this.renderPacingControls();

    const cfg = this.getPlayerConfig();
    let remaining = maxBibs;
    let lastRes = null;
    const startedRunNum = this.state.phase.startsWith('RUN2') ? 2 : 1;

    try {
      while (remaining > 0 && this.state) {
        const chunk = Math.min(2, remaining);
        if (this.state.phase === 'RUN1_READY' || this.state.phase === 'RUN1_ACTIVE') {
          lastRes = stepRun1Next(this.state, { count: chunk, stopBeforePlayer, playerConfig: cfg });
        } else if (this.state.phase === 'RUN2_READY' || this.state.phase === 'RUN2_ACTIVE') {
          lastRes = stepRun2Next(this.state, { count: chunk, stopBeforePlayer, stopBeforeFinalN, playerConfig: cfg });
        } else {
          break;
        }

        const stepped = lastRes?.newlySimulated?.length || 0;
        remaining -= stepped;
        this.handleStepOutcome(lastRes);
        this.renderHeaderAndBanner();
        this.renderRaceCenter();

        if (lastRes?.done || lastRes?.cancelled || lastRes?.stoppedBeforePlayer || lastRes?.stoppedBeforeFinalN || stepped === 0) {
          break;
        }
        await new Promise((r) => setTimeout(r, 0));
      }

      if (finishRun && this.state) {
        if (this.state.phase === 'RUN1_DONE' && !this.state.isTwoRun) {
          this.summary = finalizeRaceWeekend(this.state);
        } else if (this.state.phase === 'RUN2_DONE') {
          this.summary = finalizeRaceWeekend(this.state);
        }
      }

      this.maybeAutoLoadFirstReplay(startedRunNum);
    } finally {
      this.isStepping = false;
      this.renderAll();
    }
  }

  maybeAutoLoadFirstReplay(runNumber = 1) {
    if (this.lastWatched || !this.state || this.state.cancelled) return;
    const leaderId = this.findRunLeaderId(runNumber, 'RACE', 1, null);
    if (leaderId) {
      this.watchReplay({ athleteId: leaderId, runNumber, sessionType: 'RACE', autoPlay: false });
    }
  }

  advancePhase() {
    if (!this.state || this.isStepping) return;
    if (this.state.phase === 'DH_TRAINING') {
      if (!this.hasCompletedDhTraining()) {
        $('wkTicker').textContent = '⚠ Complete at least 1 DH Training run first so skiers qualify for Race Day!';
        return;
      }
      const prep = prepareRun1(this.state);
      this.applyTechSuggestion();
      if (!prep.canStart) {
        this.summary = finalizeRaceWeekend(this.state);
      } else {
        $('wkTicker').textContent = '🏁 DH Race Day open! Tap "⚡ Sim to My Bib" or "▶ +1 Bib" to start.';
      }
    } else if (this.state.phase === 'RUN1_DONE' || this.state.phase === 'RUN2_READY') {
      if (this.state.isTwoRun) {
        const prep = prepareRun2(this.state);
        this.applyTechSuggestion();
        if (!prep.canStart) {
          this.summary = finalizeRaceWeekend(this.state);
        } else {
          const inR2 = this.state.run2?.startListMeta?.startList?.some((e) => e.athleteId === this.state.playerAthleteId);
          $('wkTicker').textContent = inR2
            ? '🔄 Run 2 (Reverse-30) open! You qualified — tap "⚡ Sim to My Bib"!'
            : '🔄 Run 2 (Reverse-30) open! You missed the Top-30 cut (DNQ) — tap "🔥 To Final 5" to watch the podium!';
        }
      } else {
        this.summary = finalizeRaceWeekend(this.state);
      }
    } else if (this.state.phase === 'RUN2_DONE') {
      this.summary = finalizeRaceWeekend(this.state);
    }
    this.renderAll();
  }

  handleStepOutcome(res) {
    if (!res) return;
    const latest = res.newlySimulated?.[res.newlySimulated.length - 1];
    if (res.cancelled) {
      this.summary = finalizeRaceWeekend(this.state);
      $('wkTicker').textContent = `⛔ Race CANCELLED by FIS Jury: ${this.state.cancellationReason || 'Weather'}`;
      return;
    }
    if (res.stoppedBeforePlayer) {
      $('wkTicker').textContent = `⛷ YOU ARE IN THE START GATE! Adjust wax/risk if needed, then tap green "⛷ SKI MY RUN".`;
      return;
    }
    if (res.stoppedBeforeFinalN) {
      $('wkTicker').textContent = `🔥 FINAL 5 IN RUN 2! Tap "+1 Bib" to watch the podium battle.`;
      return;
    }
    if (latest) {
      const tVal = latest.totalTimeSec ?? latest.timeSec;
      const stat = latest.status === 'FINISHED' ? fmtSec(tVal) : `${latest.status}${latest.dnfReason ? ` (${latest.dnfReason})` : ''}`;
      $('wkTicker').textContent = `Bib #${latest.bibNumber} ${latest.name} (${latest.country || ''}) → ${stat}`;
    }
    if (this.state?.phase === 'RUN1_DONE' && !this.state.isTwoRun) {
      this.summary = finalizeRaceWeekend(this.state);
      $('wkTicker').textContent = `🏆 Race Official! Tap any skier's ▶ button to replay or check "FIS & Money".`;
    } else if (this.state?.phase === 'RUN2_DONE') {
      this.summary = finalizeRaceWeekend(this.state);
      $('wkTicker').textContent = `🏆 2-Run Race Official! Check podium & "FIS & Money" tab below.`;
    }
  }

  findRunLeaderId(runNumber, sessionType, trainingSessionNumber, excludeId) {
    if (!this.state) return null;
    if (sessionType === 'DH_TRAINING') {
      const sess = this.state.dhTrainingSessions.find((s) => s.sessionNumber === trainingSessionNumber);
      const leader = (sess?.results || [])
        .filter((r) => r.status === 'FINISHED' && r.athleteId !== excludeId)
        .sort((a, b) => a.timeSec - b.timeSec)[0];
      return leader?.athleteId || null;
    }
    if (runNumber === 2) {
      const leader = (this.state.run2?.results || [])
        .filter((r) => r.status === 'FINISHED' && r.athleteId !== excludeId)
        .sort((a, b) => (a.run2TimeSec ?? 9999) - (b.run2TimeSec ?? 9999))[0];
      return leader?.athleteId || null;
    }
    const leader = (this.state.run1?.results || [])
      .filter((r) => r.status === 'FINISHED' && r.athleteId !== excludeId)
      .sort((a, b) => a.timeSec - b.timeSec)[0];
    return leader?.athleteId || null;
  }

  watchReplay({ athleteId, runNumber = 1, sessionType = 'RACE', trainingSessionNumber = 1, autoPlay = true }) {
    if (!this.state) return;
    try {
      const rep = replayRunFromState(this.state, {
        athleteId,
        runNumber,
        sessionType,
        trainingSessionNumber,
        traceHz: 5,
      });

      let ghostRep = null;
      if ($('wkGhostLeader').checked) {
        const leaderId = this.findRunLeaderId(runNumber, sessionType, trainingSessionNumber, athleteId);
        if (leaderId) {
          try {
            ghostRep = replayRunFromState(this.state, {
              athleteId: leaderId,
              runNumber,
              sessionType,
              trainingSessionNumber,
              traceHz: 5,
            });
          } catch {
            ghostRep = null;
          }
        }
      }

      const tag = sessionType === 'DH_TRAINING' ? `Train #${trainingSessionNumber}` : `Run ${runNumber}`;
      this.clearViewerOverlay(false);
      if (typeof this.viewer.resize === 'function') this.viewer.resize();

      this.viewer.setRaceData({
        terrain: rep.terrain,
        courseMeta: rep.terrain?.course,
        coursePlan: rep.coursePlan,
        primaryResult: rep.simResult,
        primaryLabel: `#${rep.bibNumber} ${rep.name}`,
        primaryBib: rep.bibNumber,
        rutMultiplier: rep.raceConditions?.rutMultiplier ?? 1.0,
        ghostResult: ghostRep ? ghostRep.simResult : null,
        ghostLabel: ghostRep ? `Leader: ${ghostRep.name}` : 'Leader',
      });

      this.lastWatched = { rep, ghostRep, tag };
      if (autoPlay) {
        this.viewer.play();
      } else if (typeof this.viewer.render === 'function') {
        this.viewer.render();
      }
      this.syncPlayButton();
      this.renderRunReport(rep, ghostRep, tag);
      if (autoPlay) {
        $('wkCanvas').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    } catch (err) {
      $('wkRunReport').innerHTML = `<span class="note-danger">Replay error: ${esc(err.message)}</span>`;
    }
  }

  renderRunReport(rep, ghostRep, tag) {
    const sim = rep.simResult;
    const isFin = sim.status === 'FINISHED';
    const badge = isFin
      ? `<span class="badge-ok">FINISHED ${fmtSec(sim.timeSec)}</span>`
      : `<span class="badge-dnf">${esc(sim.status)} ${esc(sim.dnf?.reason || '')}</span>`;

    const ghostTxt = ghostRep?.simResult?.timeSec && isFin
      ? `<span class="${sim.timeSec <= ghostRep.simResult.timeSec ? 'note-ok' : 'note-danger'}">vs ${esc(ghostRep.name)}: ${sim.timeSec <= ghostRep.simResult.timeSec ? '-' : '+'}${Math.abs(sim.timeSec - ghostRep.simResult.timeSec).toFixed(2)}s</span>`
      : '';

    const wax = rep.waxReport;
    const waxTxt = wax ? `Wax: <b>${esc(wax.waxName || wax.waxId)}</b> (${Math.round((wax.waxMatch || 0) * 100)}% fit)` : '';
    const auto = rep.autonomyReport;
    const autoTxt = auto?.overrode
      ? `<div class="note-warn">⚡ Autonomy: ${esc(auto.summary || auto.reason || 'Skier adjusted your tactical call on course.')}</div>`
      : '';
    const injTxt = sim.dnf?.injury?.injured
      ? `<div class="note-danger">🏥 Injury: ${esc(sim.dnf.injury.severity)} ${esc(sim.dnf.injury.bodyPart)} (${sim.dnf.injury.recoveryDays}d recovery)</div>`
      : '';

    const splitsHtml = (sim.splits || []).length
      ? `<div class="splits-row">${sim.splits.map((sp, i) => `<span>S${i + 1}: <b>${fmtSec(sp.timeSec)}</b> (${Math.round(sp.speedKmh)} km/h)</span>`).join('')}</div>`
      : '';

    $('wkRunReport').innerHTML = `
      <div class="report-top">
        <div><b>#${rep.bibNumber} ${esc(rep.name)}</b> · <span class="note-muted">${esc(tag)}</span></div>
        ${badge}
      </div>
      <div class="report-top">
        <span class="note-muted">${waxTxt}</span>
        ${ghostTxt}
      </div>
      ${autoTxt}
      ${injTxt}
      ${splitsHtml}
    `;
  }

  updateHud(frame) {
    if (!frame) return;
    $('wkHudTime').textContent = `${(frame.t || 0).toFixed(2)}s`;
    $('wkHudSpeed').textContent = `${((frame.speedMs || 0) * 3.6).toFixed(1)} km/h`;
    $('wkHudGLoad').textContent = `${(frame.gLoad || 1).toFixed(2)} G`;
    $('wkHudStab').textContent = `${Math.round((frame.stability ?? 1) * 100)}%`;

    const deltaEl = $('wkHudDelta');
    if (frame.ghostDeltaSec !== null && frame.ghostDeltaSec !== undefined && !Number.isNaN(frame.ghostDeltaSec)) {
      const d = frame.ghostDeltaSec;
      deltaEl.textContent = `${d <= 0 ? '' : '+'}${d.toFixed(2)}s`;
      deltaEl.className = `hud-val ${d <= 0 ? 'delta-fast' : 'delta-slow'}`;
    } else {
      deltaEl.textContent = '--';
      deltaEl.className = 'hud-val';
    }

    if (this.viewer.maxTime > 0) {
      $('wkScrubSlider').value = Math.round((frame.t / this.viewer.maxTime) * 1000);
    }
    this.syncPlayButton();
  }

  syncPlayButton() {
    $('wkBtnPlayPause').textContent = this.viewer.playing ? '⏸ Pause' : '▶ Play';
  }

  renderAll() {
    this.renderHeaderAndBanner();
    this.renderPacingControls();
    this.renderRaceCenter();
  }

  renderHeaderAndBanner() {
    const banner = $('wkJuryBanner');
    if (this.macroResult) {
      const m = this.macroResult;
      const status = m.cancelled ? 'CANCELLED' : (m.juryRun2?.finalDecision?.status || m.juryRun1?.finalDecision?.status || 'GREEN_LIGHT');
      banner.className = `wk-jury-banner ${this.juryCss(status)}`;
      banner.innerHTML = `
        <div class="wk-jury-top">
          <span class="wk-phase-pill">MACRO OFFICIAL</span>
          <span class="pill">${esc(m.tier)} ${esc(m.discipline)}</span>
        </div>
        <div class="wk-jury-headline">${m.cancelled ? 'FIS Jury: Race Cancelled' : `Macro Race Official · ${this.macroMs.toFixed(2)} ms`}</div>
        <div class="wk-jury-meta">Penalty: ${m.officialResults?.penalty?.finalPenalty?.toFixed?.(2) ?? '—'} · Finishers: ${m.officialResults?.finisherCount ?? 0}</div>
      `;
      $('wkProgressFill').style.width = '100%';
      return;
    }

    if (!this.state) return;
    const s = this.state;
    const jury = (s.phase.startsWith('RUN2') && s.run2?.jury) ? s.run2.jury : (s.run1?.jury || null);
    const jStatus = s.cancelled ? 'CANCELLED' : (jury?.finalDecision?.status || 'GREEN_LIGHT');
    const weather = this.getActiveWeatherBundle();
    const act = weather?.actual || {};
    const reserveS = s.phase.startsWith('RUN2') ? (s.run2?.reserveStartS || 0) : (s.run1?.reserveStartS || 0);

    banner.className = `wk-jury-banner ${this.juryCss(jStatus)}`;
    const headline = s.cancelled
      ? `CANCELLED: ${s.cancellationReason || jury?.finalDecision?.headline || 'Severe alpine weather'}`
      : (jury?.finalDecision?.headline || (s.phase === 'DH_TRAINING' ? 'Step 1 of 2: Complete Mandatory DH Training' : 'FIS Jury: Green Light'));

    const resTag = reserveS > 0 ? ` · ⚠ Reserve Start (-${Math.round(reserveS)}m)` : '';
    const wMeta = `Air ${act.airTempC ?? '—'}°C · Snow ${act.snowTempC ?? '—'}°C · Wind ${act.windSpeedMs ?? '—'} m/s · Vis ${Math.round((act.visibility ?? 1) * 100)}% · ${esc(weather?.dominantSurface || act.surfaceOverride || 'packed')}${resTag}`;

    let podiumHtml = '';
    const st = this.summary?.officialResults?.standings;
    if (st && st.length >= 3 && !s.cancelled) {
      const top3 = st.filter((r) => r.status === 'FINISHED').slice(0, 3);
      if (top3.length) {
        const medals = ['🥇', '🥈', '🥉'];
        podiumHtml = `<div class="wk-podium-strip">${top3.map((r, i) => `
          <div class="wk-podium-slot">
            <span>${medals[i]} #${r.bibNumber}</span>
            <b>${esc(r.name)}</b>
            <span class="wk-mono note-muted">${fmtSec(r.timeSec)}</span>
          </div>
        `).join('')}</div>`;
      }
    }

    banner.innerHTML = `
      <div class="wk-jury-top">
        <span class="wk-phase-pill">${esc(s.phase.replaceAll('_', ' '))}</span>
        <span class="pill">${esc(s.tier)} ${esc(s.discipline)} · ${esc(s.venueJson?.name || '')}</span>
      </div>
      <div class="wk-jury-headline">${esc(headline)}</div>
      <div class="wk-jury-meta">${wMeta}</div>
      ${podiumHtml}
    `;

    let pct = 0;
    if (s.phase === 'OFFICIAL' || s.phase === 'CANCELLED') pct = 100;
    else if (s.phase === 'RUN1_ACTIVE' || s.phase === 'RUN1_DONE') {
      pct = (s.run1.results.length / Math.max(1, s.startList.entries.length)) * (s.isTwoRun ? 50 : 100);
    } else if (s.phase === 'RUN2_ACTIVE' || s.phase === 'RUN2_DONE') {
      pct = 50 + (s.run2.results.length / Math.max(1, s.run2?.startListMeta?.startList?.length || 30)) * 50;
    }
    $('wkProgressFill').style.width = `${Math.min(100, Math.round(pct))}%`;
  }

  juryCss(status) {
    if (status === 'CANCELLED') return 'jury-cancel';
    if (status === 'LOWERED_RESERVE_START') return 'jury-reserve';
    if (status === 'DELAYED') return 'jury-delay';
    return 'jury-green';
  }

  renderPacingControls() {
    const s = this.state;
    const isDhTrain = Boolean(s && s.phase === 'DH_TRAINING');
    const isRunActive = Boolean(s && (s.phase === 'RUN1_ACTIVE' || s.phase === 'RUN2_ACTIVE'));
    const isPhaseTransition = Boolean(s && (s.phase === 'DH_TRAINING' || s.phase === 'RUN1_DONE' || s.phase === 'RUN2_READY' || s.phase === 'RUN2_DONE'));

    $('wkDhPanel').classList.toggle('hidden', !isDhTrain);
    $('wkPlayerPrepCard').classList.toggle('hidden', !s || s.phase === 'OFFICIAL' || s.phase === 'CANCELLED');

    // Hide the 6 Run pacing buttons when not actively running a race heat (no clutter of dead buttons!)
    const paceGrid = document.querySelector('.wk-pace-grid');
    if (paceGrid) {
      const showGrid = isRunActive || isPhaseTransition;
      paceGrid.classList.toggle('hidden', !showGrid);
    }

    const playerUp = this.isPlayerUpNext();
    const playerAlreadyRan = (() => {
      if (!s) return true;
      if (s.phase === 'RUN1_ACTIVE') return s.run1.results.some((r) => r.athleteId === s.playerAthleteId);
      if (s.phase === 'RUN2_ACTIVE') {
        const inR2 = s.run2?.startListMeta?.startList?.some((e) => e.athleteId === s.playerAthleteId);
        return !inR2 || s.run2.results.some((r) => r.athleteId === s.playerAthleteId);
      }
      return true;
    })();

    if (s) {
      const comp = s.competitors.get(s.playerAthleteId);
      const entry = s.startList.entries.find((e) => e.athleteId === s.playerAthleteId);
      const r2Entry = s.run2?.startListMeta?.startList?.find((e) => e.athleteId === s.playerAthleteId);
      const bibLabel = s.phase.startsWith('RUN2') && r2Entry
        ? `R2 Order #${r2Entry.run2StartOrder} (R1 #${r2Entry.run1Rank})`
        : `Bib #${entry?.bibNumber ?? '—'} (${entry?.seedGroup || 'DRAW'})`;
      const dhBadge = s.isDh
        ? (comp?.dhEligible ? ` · ✅ DH Qualified (+${((comp.dhFamiliarityBonus || 0) * 100).toFixed(1)}%)` : ` · ⚠ Must Run DH Training`)
        : '';
      $('wkPlayerGateInfo').innerHTML = `
        <b>${esc(comp?.name || 'Player')}</b> · ${esc(bibLabel)}${esc(dhBadge)}
        <span class="note-muted"> · ${fmtEur(comp?.athlete?.finances?.balanceEur)}</span>
      `;
    }

    $('wkBtnStep1').classList.toggle('hidden', !isRunActive);
    $('wkBtnStep5').classList.toggle('hidden', !isRunActive);
    $('wkBtnToPlayer').classList.toggle('hidden', !isRunActive || playerUp || playerAlreadyRan);
    $('wkBtnSkiMine').classList.toggle('hidden', !isRunActive || !playerUp);
    $('wkBtnSkiMine').classList.toggle('span-2', isRunActive && playerUp);
    $('wkBtnToFinal5').classList.toggle('hidden', !(s && s.phase === 'RUN2_ACTIVE'));
    $('wkBtnFinishRun').classList.toggle('hidden', !isRunActive);

    $('wkBtnStep1').disabled = !isRunActive || this.isStepping;
    $('wkBtnStep5').disabled = !isRunActive || this.isStepping;
    $('wkBtnToPlayer').disabled = !isRunActive || playerUp || playerAlreadyRan || this.isStepping;
    $('wkBtnSkiMine').disabled = !playerUp || this.isStepping;
    $('wkBtnToFinal5').disabled = !(s && s.phase === 'RUN2_ACTIVE') || this.isStepping;
    $('wkBtnFinishRun').disabled = !isRunActive || this.isStepping;

    const nextBtn = $('wkBtnNextPhase');
    nextBtn.classList.toggle('hidden', !isPhaseTransition);
    if (s?.phase === 'DH_TRAINING') {
      const done = this.hasCompletedDhTraining();
      nextBtn.disabled = !done || this.isStepping;
      nextBtn.textContent = done
        ? '🏁 Advance to DH Race Day →'
        : '🔒 Run DH Training Above First (0/1 Done)';
    } else if (s?.phase === 'RUN1_DONE' && s.isTwoRun) {
      nextBtn.disabled = this.isStepping;
      nextBtn.textContent = '🔄 Start Run 2 (Reverse-30) →';
    } else if (s?.phase === 'RUN1_DONE' || s?.phase === 'RUN2_DONE') {
      nextBtn.disabled = this.isStepping;
      nextBtn.textContent = '🏆 Finalize Official Results →';
    }
  }

  renderRaceCenter() {
    const body = $('wkCenterBody');
    $('wkFilterBar').classList.toggle('hidden', this.activeTab !== 'results');
    if (this.activeTab === 'startlist') body.innerHTML = this.buildStartListHtml();
    else if (this.activeTab === 'official') body.innerHTML = this.buildPenaltyAndEconomyHtml();
    else body.innerHTML = this.buildLeaderboardHtml();
  }

  buildLeaderboardHtml() {
    if (this.macroResult) {
      if (this.macroResult.cancelled) {
        return `<div class="weather-banner note-danger">Race cancelled by FIS Jury: ${esc(this.macroResult.cancellationReason)}</div>`;
      }
      return this.renderOfficialStandingsTable(this.macroResult.officialResults, false);
    }
    if (!this.state) return '';
    const s = this.state;

    if (this.summary?.officialResults) {
      return this.renderOfficialStandingsTable(this.summary.officialResults, true);
    }
    if (s.cancelled) {
      return `<div class="weather-banner note-danger">Race cancelled by FIS Jury: ${esc(s.cancellationReason)}</div>`;
    }

    if (s.phase === 'DH_TRAINING') {
      const latest = s.dhTrainingSessions[s.dhTrainingSessions.length - 1];
      if (!latest) {
        return `<div class="weather-banner">Tap <b>🎿 Run DH Training</b> above to complete mandatory Downhill training.</div>`;
      }
      if (latest.cancelled) {
        return `<div class="weather-banner note-danger">DH Training #${latest.sessionNumber} cancelled by weather — run Training #${latest.sessionNumber + 1}!</div>`;
      }
      const rows = this.filterRows(
        [...(latest.results || [])].sort((a, b) => {
          if (a.status === 'FINISHED' && b.status === 'FINISHED') return a.timeSec - b.timeSec;
          if (a.status === 'FINISHED') return -1;
          if (b.status === 'FINISHED') return 1;
          return a.bibNumber - b.bibNumber;
        })
      );
      const leadTime = rows.find((r) => r.status === 'FINISHED')?.timeSec ?? null;
      return `
        <div class="wk-table-wrap">
          <table class="wk-table">
            <thead><tr><th>Rk</th><th>Bib</th><th>Skier</th><th>Time</th><th>Diff</th><th></th></tr></thead>
            <tbody>
              ${rows.map((r, idx) => {
                const isFin = r.status === 'FINISHED';
                const btn = r.status !== 'DNS'
                  ? `<button class="wk-replay-btn" data-replay-id="${esc(r.athleteId)}" data-replay-session="DH_TRAINING" data-replay-train="${latest.sessionNumber}">▶</button>`
                  : '';
                return `<tr class="${r.isPlayer ? 'is-player' : ''}">
                  <td class="wk-mono">${isFin ? idx + 1 : '—'}</td>
                  <td class="wk-mono">#${r.bibNumber}</td>
                  <td>${esc(r.name)} <span class="note-muted">${esc(r.country || '')}</span></td>
                  <td class="wk-mono">${isFin ? fmtSec(r.timeSec) : `<span class="wk-status-dnf">${esc(r.status)}</span>`}</td>
                  <td class="wk-mono">${isFin && leadTime ? fmtDiff(r.timeSec - leadTime) : esc(r.status)}</td>
                  <td>${btn}</td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      `;
    }

    if (s.phase === 'RUN2_ACTIVE' || s.phase === 'RUN2_DONE') {
      const rows = this.filterRows(
        [...(s.run2.results || [])].sort((a, b) => {
          if (a.status === 'FINISHED' && b.status === 'FINISHED') return a.totalTimeSec - b.totalTimeSec;
          if (a.status === 'FINISHED') return -1;
          if (b.status === 'FINISHED') return 1;
          return a.run2StartOrder - b.run2StartOrder;
        })
      );
      if (!rows.length) {
        return `<div class="weather-banner">Run 2 (Reverse-30) ready! 30th from Run 1 drops first.</div>`;
      }
      const lead = rows.find((r) => r.status === 'FINISHED')?.totalTimeSec ?? null;
      return `
        <div class="wk-table-wrap">
          <table class="wk-table">
            <thead><tr><th>Rk</th><th>Bib</th><th>Skier</th><th>R1</th><th>R2</th><th>Total</th><th>Watch</th></tr></thead>
            <tbody>
              ${rows.map((r, idx) => {
                const isFin = r.status === 'FINISHED';
                return `<tr class="${r.isPlayer ? 'is-player' : ''}">
                  <td class="wk-mono">${isFin ? idx + 1 : '—'}</td>
                  <td class="wk-mono">#${r.bibNumber}</td>
                  <td>${esc(r.name)}</td>
                  <td class="wk-mono">${fmtSec(r.run1TimeSec)}</td>
                  <td class="wk-mono">${r.run2TimeSec ? fmtSec(r.run2TimeSec) : `<span class="wk-status-dnf">${esc(r.status)}</span>`}</td>
                  <td class="wk-mono">${isFin ? `${fmtSec(r.totalTimeSec)} <span class="note-muted">${fmtDiff(r.totalTimeSec - lead)}</span>` : '—'}</td>
                  <td><div class="wk-replay-group">
                    <button class="wk-replay-btn" data-replay-id="${esc(r.athleteId)}" data-replay-run="1">R1</button>
                    <button class="wk-replay-btn" data-replay-id="${esc(r.athleteId)}" data-replay-run="2">R2</button>
                  </div></td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      `;
    }

    const rows = this.filterRows(
      [...(s.run1.results || [])].sort((a, b) => {
        if (a.status === 'FINISHED' && b.status === 'FINISHED') return a.timeSec - b.timeSec;
        if (a.status === 'FINISHED') return -1;
        if (b.status === 'FINISHED') return 1;
        return a.bibNumber - b.bibNumber;
      })
    );
    if (!rows.length) {
      return `<div class="weather-banner">Gate open! Tap <b>⚡ Sim to My Bib</b> or <b>▶ +1 Bib</b> above to begin Run 1.</div>`;
    }
    const lead = rows.find((r) => r.status === 'FINISHED')?.timeSec ?? null;
    return `
      <div class="wk-table-wrap">
        <table class="wk-table">
          <thead><tr><th>Rk</th><th>Bib</th><th>Skier</th><th>Time</th><th>Diff</th><th></th></tr></thead>
          <tbody>
            ${rows.map((r, idx) => {
              const isFin = r.status === 'FINISHED';
              const isCut = s.isTwoRun && isFin && idx === 29;
              const btn = r.status !== 'DNS'
                ? `<button class="wk-replay-btn" data-replay-id="${esc(r.athleteId)}" data-replay-run="1">▶</button>`
                : '';
              return `<tr class="${r.isPlayer ? 'is-player' : ''} ${isCut ? 'cut-line' : ''}">
                <td class="wk-mono">${isFin ? idx + 1 : '—'}</td>
                <td class="wk-mono">#${r.bibNumber}</td>
                <td>${esc(r.name)} <span class="note-muted">${esc(r.country || '')}</span></td>
                <td class="wk-mono">${isFin ? fmtSec(r.timeSec) : `<span class="wk-status-dnf">${esc(r.status)}</span>`}</td>
                <td class="wk-mono">${isFin && lead ? fmtDiff(r.timeSec - lead) : esc(r.dnfReason || '')}</td>
                <td>${btn}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  renderOfficialStandingsTable(official, allowReplay) {
    const standings = this.filterRows(official?.standings || []);
    const isTwoRun = Boolean(this.state?.isTwoRun ?? this.macroResult?.isTwoRun);
    return `
      <div class="wk-table-wrap">
        <table class="wk-table">
          <thead>
            <tr>
              <th>Rk</th><th>Bib</th><th>Skier</th>
              ${isTwoRun ? '<th>R1/R2</th>' : ''}
              <th>Time</th><th>Pts</th><th>€</th>
              ${allowReplay ? '<th>▶</th>' : ''}
            </tr>
          </thead>
          <tbody>
            ${standings.map((r) => {
              const isFin = r.status === 'FINISHED';
              const stClass = isFin ? 'wk-status-ok' : r.status === 'DNQ' ? 'wk-status-dnq' : 'wk-status-dnf';
              const cupPts = r.cupPoints || 0;
              const cutTag = r.exceededWcCutoff ? ' <span class="note-warn" title="Outside 8% WC Time Limit">8%!</span>' : '';
              const r12 = isTwoRun
                ? `<td class="wk-mono" style="font-size:10px">${fmtSec(r.run1TimeSec)}<br>${r.run2TimeSec ? fmtSec(r.run2TimeSec) : '—'}</td>`
                : '';
              const replayCell = allowReplay
                ? `<td><div class="wk-replay-group">
                    ${r.status !== 'DNS' ? `<button class="wk-replay-btn" data-replay-id="${esc(r.athleteId)}" data-replay-run="1">R1</button>` : ''}
                    ${isTwoRun && (r.run2TimeSec || r.status === 'DNF2') ? `<button class="wk-replay-btn" data-replay-id="${esc(r.athleteId)}" data-replay-run="2">R2</button>` : ''}
                  </div></td>`
                : '';
              return `<tr class="${r.isPlayer ? 'is-player' : ''}">
                <td class="wk-mono">${r.rank ?? '—'}</td>
                <td class="wk-mono">#${r.bibNumber}</td>
                <td>${esc(r.name)} <span class="note-muted">${esc(r.country || '')}</span></td>
                ${r12}
                <td class="wk-mono">${isFin ? `${fmtSec(r.timeSec)}<br><span class="note-muted">${fmtDiff(r.diffSec)}</span>` : `<span class="${stClass}">${esc(r.status)}</span>`}</td>
                <td class="wk-mono">${cupPts > 0 ? `<b>${cupPts}</b>` : '0'}${cutTag}<br><span class="note-muted">${r.fisRacePoints != null ? r.fisRacePoints.toFixed(1) : '—'}</span></td>
                <td class="wk-mono">${r.prizeMoneyEur > 0 ? fmtEur(r.prizeMoneyEur) : '—'}</td>
                ${replayCell}
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  filterRows(rows) {
    if (this.resultFilter === 'top15') return rows.slice(0, 15);
    if (this.resultFilter === 'out') return rows.filter((r) => r.status !== 'FINISHED');
    return rows;
  }

  buildStartListHtml() {
    if (this.macroResult) {
      const entries = this.macroResult.startList?.entries || [];
      return `
        <div class="wk-table-wrap">
          <table class="wk-table">
            <thead><tr><th>Bib</th><th>Skier</th><th>Nat</th><th>Seed</th><th>FIS</th></tr></thead>
            <tbody>
              ${entries.map((e) => `<tr class="${e.athleteId === this.macroResult.playerAthleteId ? 'is-player' : ''}">
                <td class="wk-mono">#${e.bibNumber}</td>
                <td>${esc(e.name)}</td>
                <td>${esc(e.country || '')}</td>
                <td><span class="pill">${esc(e.seedGroup || 'DRAW')}</span></td>
                <td class="wk-mono">${Number(e.fisPoints ?? 0).toFixed(2)}</td>
              </tr>`).join('')}
            </tbody>
          </table>
        </div>
      `;
    }
    if (!this.state) return '';
    const s = this.state;
    const isR2 = s.isTwoRun && (s.phase === 'RUN2_ACTIVE' || s.phase === 'RUN2_DONE' || s.phase === 'RUN2_READY') && s.run2?.startListMeta?.startList?.length;

    if (isR2) {
      const list = s.run2.startListMeta.startList;
      return `
        <div class="subhead">Run 2 Reverse-30 Start Order (${list.length} qualified)</div>
        <div class="wk-table-wrap">
          <table class="wk-table">
            <thead><tr><th>Ord</th><th>Bib</th><th>Skier</th><th>R1 Rk</th><th>R1 Time</th></tr></thead>
            <tbody>
              ${list.map((e, i) => `<tr class="${e.athleteId === s.playerAthleteId ? 'is-player' : ''}">
                <td class="wk-mono">${i + 1}${i === s.run2.nextIndex ? ' ◀' : ''}</td>
                <td class="wk-mono">#${e.bibNumber}</td>
                <td>${esc(e.name)}</td>
                <td class="wk-mono">#${e.run1Rank}</td>
                <td class="wk-mono">${fmtSec(e.run1TimeSec)}</td>
              </tr>`).join('')}
            </tbody>
          </table>
        </div>
      `;
    }

    const entries = s.startList.entries;
    return `
      <div class="subhead">Run 1 Official FIS Draw (${entries.length} skiers)</div>
      <div class="wk-table-wrap">
        <table class="wk-table">
          <thead><tr><th>Bib</th><th>Skier</th><th>Nat</th><th>Group</th><th>WCSL / FIS</th></tr></thead>
          <tbody>
            ${entries.map((e, i) => `<tr class="${e.athleteId === s.playerAthleteId ? 'is-player' : ''}">
              <td class="wk-mono">#${e.bibNumber}${i === s.run1.nextIndex && s.phase === 'RUN1_ACTIVE' ? ' ◀' : ''}</td>
              <td>${esc(e.name)}</td>
              <td>${esc(e.country || '')}</td>
              <td><span class="pill">${esc(e.seedGroup || 'DRAW')}</span></td>
              <td class="wk-mono">${Math.round(e.wcslPoints || 0)} / ${Number(e.fisPoints ?? 0).toFixed(1)}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  buildPenaltyAndEconomyHtml() {
    const official = this.summary?.officialResults || this.macroResult?.officialResults || null;
    const finMap = this.summary?.financesByAthlete || this.macroResult?.financesByAthlete || {};
    const pid = this.state?.playerAthleteId || this.macroResult?.playerAthleteId;

    if (!official) {
      return `<div class="weather-banner">Complete the race to generate the official FIS Penalty Sheet &amp; Race-Day Ledger.</div>`;
    }

    const p = official.penalty || {};
    const pRow = (official.standings || []).find((r) => r.athleteId === pid);
    const fin = finMap[pid] || null;
    const comp = this.state?.competitors?.get(pid);

    return `
      <div class="subhead">Official 2026+ FIS Race Penalty Sheet</div>
      <div class="wk-kv-grid">
        <div class="wk-kv"><span>Final FIS Penalty</span><b>${Number(p.finalPenalty ?? 0).toFixed(2)} pts</b></div>
        <div class="wk-kv"><span>Raw (A + B - C) / 10</span><b>${Number(p.rawPenalty ?? 0).toFixed(2)} (A=${Number(p.sumA ?? 0).toFixed(1)} B=${Number(p.sumB ?? 0).toFixed(1)} C=${Number(p.sumC ?? 0).toFixed(1)})</b></div>
        <div class="wk-kv"><span>Winner Time / F-Value</span><b>${fmtSec(official.winnerTimeSec)} · F=${official.fValue ?? '—'}</b></div>
        <div class="wk-kv"><span>Finishers / 8% Cutoff</span><b>${official.finisherCount ?? 0} fin · ${official.wcCutoffSec ? fmtSec(official.wcCutoffSec) : 'N/A'}</b></div>
      </div>

      <div class="subhead" style="margin-top:10px;">Your Athlete Race-Day Settlement</div>
      <div class="wk-kv-grid">
        <div class="wk-kv"><span>Official Finish</span><b>${pRow ? (pRow.rank ? `#${pRow.rank} (${fmtSec(pRow.timeSec)})` : pRow.status) : '—'}</b></div>
        <div class="wk-kv"><span>Cup / FIS Points</span><b>${pRow?.cupPoints ?? 0} Cup · ${pRow?.fisTotalPoints != null ? pRow.fisTotalPoints.toFixed(2) : '—'} FIS</b></div>
        <div class="wk-kv"><span>Prize Money</span><b class="note-ok">${fmtEur(fin?.prizeMoneyEur ?? pRow?.prizeMoneyEur ?? 0)}</b></div>
        <div class="wk-kv"><span>Race Expenses</span><b class="note-danger">${fmtEur(-(fin?.totalExpensesEur ?? 0))}</b></div>
        <div class="wk-kv"><span>Net Race-Day €</span><b class="${(fin?.netEur ?? 0) >= 0 ? 'note-ok' : 'note-danger'}">${fmtEur(fin?.netEur ?? 0)}</b></div>
        <div class="wk-kv"><span>Balance After Race</span><b>${fmtEur(fin?.balanceAfterEur ?? comp?.athlete?.finances?.balanceEur ?? 0)}</b></div>
      </div>
    `;
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__weekendApp = new WeekendController();
});
