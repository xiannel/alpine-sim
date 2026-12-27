/**
 * Step 6.0.3 — Full Landscape Audi FIS / Swiss Timing Live Broadcast Controller.
 * Continuous real-time TV auto-flow (zero emojis, auto-pauses only for Player's Start Gate).
 */

import {
  FLUORO_FREE_WAX_CATALOG,
  suggestRaceSetup,
  stepRun1Next,
  prepareRun2,
  stepRun2Next,
  finalizeRaceWeekend,
  replayRunFromState,
} from '../engine/index.js';
import { flagImgHtml, formatAthleteNameHtml, formatClock, formatDelta } from './fisFormat.js';
import { audioHaptics } from './audioHaptics.js';
import { FisCourseSvg } from './fisCourseSvg.js';

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function interpolateTraceAtTime(trace, t) {
  if (!trace || !trace.length) return null;
  if (t <= trace[0].t) return { ...trace[0], idx: 0 };
  const last = trace[trace.length - 1];
  if (t >= last.t) return { ...last, idx: trace.length - 1 };

  let lo = 0;
  let hi = trace.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (trace[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = trace[lo];
  const b = trace[hi];
  const u = b.t > a.t ? clamp((t - a.t) / (b.t - a.t), 0, 1) : 0;
  return {
    t,
    s: lerp(a.s, b.s, u),
    d: lerp(a.d, b.d, u),
    x: lerp(a.x, b.x, u),
    y: lerp(a.y, b.y, u),
    z: lerp(a.z, b.z, u),
    speedMs: lerp(a.speedMs, b.speedMs, u),
    gLoad: lerp(a.gLoad ?? 1.0, b.gLoad ?? 1.0, u),
    stability: lerp(a.stability ?? 0.9, b.stability ?? 0.9, u),
    airborne: Boolean(a.airborne || b.airborne),
    idx: lo,
  };
}

function interpolateTimeAtDistance(trace, sTarget) {
  if (!trace || trace.length < 2) return null;
  if (sTarget <= trace[0].s) return trace[0].t;
  const last = trace[trace.length - 1];
  if (sTarget >= last.s) return last.t;

  let lo = 0;
  let hi = trace.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (trace[mid].s <= sTarget) lo = mid;
    else hi = mid;
  }
  const a = trace[lo];
  const b = trace[hi];
  const u = b.s > a.s ? clamp((sTarget - a.s) / (b.s - a.s), 0, 1) : 0;
  return lerp(a.t, b.t, u);
}

const DEFAULT_SPEED_BY_DISC = Object.freeze({
  DH: 2,
  SG: 2,
  GS: 1,
  SL: 1,
});

export class FisBroadcastView {
  constructor(rootEl, { onSwitchDiscipline = null } = {}) {
    this.rootEl = rootEl;
    this.onSwitchDiscipline = onSwitchDiscipline;

    this.state = null;
    this.meta = null;
    this.courseSvg = null;

    this.playbackSpeed = 1;
    this.isPaused = false;
    this.rafId = null;
    this.lastRafTs = 0;
    this.nextBibTimer = null;
    this.activeRun = null;
    this.flashTimer = null;
    this.calloutTimer = null;

    this.playerTactics = {
      riskLevel: 0.62,
      lineChoice: 'balanced',
      tuckAggression: 0.72,
      jumpAbsorption: 0.70,
      waxId: null,
    };

    this.renderShell();
    this.bindControls();
  }

  setStatusText(text) {
    if (this.els?.venueTitle) this.els.venueTitle.textContent = text;
  }

  renderShell() {
    this.rootEl.innerHTML = `
      <div class="fis-portrait-guard">
        <span class="fis-event-badge">FIS LIVE</span>
        <h2>Rotate Phone to Landscape</h2>
        <p>Turn your device sideways for the Audi FIS World Cup TV broadcast.</p>
      </div>

      <div class="bc-shell">
        <header class="bc-topbar">
          <div class="bc-top-left">
            <span class="fis-event-badge" id="bc-disc-badge">DH</span>
            <span class="bc-venue-title" id="bc-venue-title">INITIALIZING FEED...</span>
            <span class="bc-venue-meta" id="bc-venue-meta">AUDI FIS SKI WORLD CUP</span>
          </div>
          <div class="bc-top-actions">
            <div class="bc-disc-group" id="bc-disc-switch">
              <button class="bc-disc-btn" data-disc="DH">DH</button>
              <button class="bc-disc-btn" data-disc="SG">SG</button>
              <button class="bc-disc-btn" data-disc="GS">GS</button>
              <button class="bc-disc-btn" data-disc="SL">SL</button>
            </div>
            <button class="fis-btn bc-btn-sm fis-btn-primary" id="bc-btn-theme">DAY</button>
            <button class="fis-btn bc-btn-sm" id="bc-btn-unit">KM/H</button>
            <button class="fis-btn bc-btn-sm" id="bc-btn-sfx">SFX</button>
          </div>
        </header>

        <main class="bc-main">
          <aside class="fis-card bc-tower-card">
            <div class="fis-card-header">
              <span id="bc-tower-title">LIVE STANDINGS</span>
              <span id="bc-run-tag" style="opacity:0.9;">RUN 1</span>
            </div>
            <div class="bc-tower-scroll" id="bc-tower-list"></div>
          </aside>

          <section class="bc-stage">
            <div class="bc-svg-host" id="bc-svg-host"></div>

            <div class="bc-chair" id="bc-chair">LEADER'S CHAIR — RUN 1 OPENING</div>
            <div class="bc-ondeck" id="bc-ondeck">NEXT UP —</div>

            <div class="bc-flash" id="bc-flash">
              <span class="bc-flash-lbl" id="bc-flash-lbl">INT 1</span>
              <span class="bc-flash-val fis-num" id="bc-flash-val">-0.14</span>
            </div>

            <div class="bc-chyron" id="bc-chyron">
              <div class="bc-chyron-top">
                <div class="bc-bib" id="bc-bib">-</div>
                <div class="bc-athlete" id="bc-athlete">START GATE OPEN</div>
                <div class="bc-clock fis-num" id="bc-clock">0:00.00</div>
              </div>
              <div class="bc-chyron-sub">
                <span id="bc-sector-lbl" style="font-family:var(--font-display);font-weight:700;letter-spacing:0.05em;">LIVE BROADCAST</span>
                <span class="fis-delta fis-delta-even" id="bc-delta">LIVE</span>
              </div>
            </div>

            <div class="bc-telemetry">
              <div class="bc-callout" id="bc-callout">SPEED TRAP</div>
              <div class="bc-speed-box">
                <span class="bc-speed-val fis-num" id="bc-speed-val">0.0</span>
                <span class="bc-speed-unit" id="bc-speed-unit">KM/H</span>
              </div>
              <div class="bc-micro-row fis-num">
                <span id="bc-gload">1.0G</span>
                <span>/</span>
                <span id="bc-stab">STAB 98%</span>
              </div>
            </div>

            <!-- Pre-Run Tactics Modal -->
            <div class="bc-modal-backdrop" id="bc-tactics-modal">
              <div class="bc-modal">
                <div class="fis-card-header fis-card-header-cobalt">
                  <span id="bc-tac-header">YOUR BIB IS IN THE START GATE</span>
                  <span>PRE-RUN SETUP</span>
                </div>
                <div class="bc-modal-body">
                  <div id="bc-tac-athlete" style="display:flex;align-items:center;gap:6px;font-size:13px;"></div>
                  <div>
                    <div style="font-size:10px;font-weight:700;color:var(--fis-ink-soft);margin-bottom:3px;">ATTACK / RISK PROFILE</div>
                    <div class="bc-opt-row" id="bc-tac-risk">
                      <button class="bc-opt-btn" data-val="0.38">SAFE (38%)</button>
                      <button class="bc-opt-btn is-active" data-val="0.62">BALANCED (62%)</button>
                      <button class="bc-opt-btn" data-val="0.86">FULL SEND (86%)</button>
                    </div>
                  </div>
                  <div>
                    <div style="font-size:10px;font-weight:700;color:var(--fis-ink-soft);margin-bottom:3px;">RACING LINE</div>
                    <div class="bc-opt-row" id="bc-tac-line">
                      <button class="bc-opt-btn" data-val="round">ROUND / CLEAN</button>
                      <button class="bc-opt-btn is-active" data-val="balanced">BALANCED</button>
                      <button class="bc-opt-btn" data-val="tight">TIGHT / DIRECT</button>
                    </div>
                  </div>
                  <div>
                    <div style="font-size:10px;font-weight:700;color:var(--fis-ink-soft);margin-bottom:3px;">FLUORO-FREE WAX</div>
                    <select id="bc-tac-wax" class="fis-btn" style="width:100%;justify-content:flex-start;text-transform:none;font-family:var(--font-ui);font-size:12px;"></select>
                  </div>
                  <button class="fis-btn fis-btn-danger" id="bc-tac-drop" style="width:100%;min-height:34px;font-size:14px;">
                    DROP INTO COURSE
                  </button>
                </div>
              </div>
            </div>

            <!-- Official Podium Modal -->
            <div class="bc-modal-backdrop" id="bc-podium-modal">
              <div class="bc-modal">
                <div class="fis-card-header">
                  <span id="bc-pod-title">OFFICIAL RESULTS</span>
                  <span id="bc-pod-sub">FIS WORLD CUP</span>
                </div>
                <div class="bc-modal-body" id="bc-pod-body"></div>
              </div>
            </div>
          </section>
        </main>

        <footer class="bc-controls">
          <div class="bc-ctrl-group">
            <button class="fis-btn bc-btn-sm fis-btn-navy" id="bc-btn-pause">PAUSE</button>
            <button class="fis-btn bc-btn-sm" id="bc-btn-skip">SKIP BIB</button>
            <button class="fis-btn bc-btn-sm fis-btn-primary" id="bc-btn-player">TO MY BIB</button>
            <button class="fis-btn bc-btn-sm" id="bc-btn-simrest">SIM RUN</button>
          </div>
          <div class="bc-ctrl-group" id="bc-speed-btns">
            <button class="fis-btn bc-btn-sm" data-spd="1">1X</button>
            <button class="fis-btn bc-btn-sm" data-spd="2">2X</button>
            <button class="fis-btn bc-btn-sm" data-spd="4">4X</button>
            <button class="fis-btn bc-btn-sm" data-spd="8">8X</button>
          </div>
        </footer>
      </div>
    `;

    this.els = {
      discBadge: this.rootEl.querySelector('#bc-disc-badge'),
      venueTitle: this.rootEl.querySelector('#bc-venue-title'),
      venueMeta: this.rootEl.querySelector('#bc-venue-meta'),
      towerTitle: this.rootEl.querySelector('#bc-tower-title'),
      runTag: this.rootEl.querySelector('#bc-run-tag'),
      towerList: this.rootEl.querySelector('#bc-tower-list'),
      svgHost: this.rootEl.querySelector('#bc-svg-host'),
      chair: this.rootEl.querySelector('#bc-chair'),
      ondeck: this.rootEl.querySelector('#bc-ondeck'),
      flash: this.rootEl.querySelector('#bc-flash'),
      flashLbl: this.rootEl.querySelector('#bc-flash-lbl'),
      flashVal: this.rootEl.querySelector('#bc-flash-val'),
      bib: this.rootEl.querySelector('#bc-bib'),
      athlete: this.rootEl.querySelector('#bc-athlete'),
      clock: this.rootEl.querySelector('#bc-clock'),
      sectorLbl: this.rootEl.querySelector('#bc-sector-lbl'),
      delta: this.rootEl.querySelector('#bc-delta'),
      callout: this.rootEl.querySelector('#bc-callout'),
      speedVal: this.rootEl.querySelector('#bc-speed-val'),
      speedUnit: this.rootEl.querySelector('#bc-speed-unit'),
      gload: this.rootEl.querySelector('#bc-gload'),
      stab: this.rootEl.querySelector('#bc-stab'),
      btnTheme: this.rootEl.querySelector('#bc-btn-theme'),
      btnUnit: this.rootEl.querySelector('#bc-btn-unit'),
      btnSfx: this.rootEl.querySelector('#bc-btn-sfx'),
      btnPause: this.rootEl.querySelector('#bc-btn-pause'),
      btnSkip: this.rootEl.querySelector('#bc-btn-skip'),
      btnPlayer: this.rootEl.querySelector('#bc-btn-player'),
      btnSimRest: this.rootEl.querySelector('#bc-btn-simrest'),
      tacticsModal: this.rootEl.querySelector('#bc-tactics-modal'),
      tacHeader: this.rootEl.querySelector('#bc-tac-header'),
      tacAthlete: this.rootEl.querySelector('#bc-tac-athlete'),
      tacWax: this.rootEl.querySelector('#bc-tac-wax'),
      tacDrop: this.rootEl.querySelector('#bc-tac-drop'),
      podiumModal: this.rootEl.querySelector('#bc-podium-modal'),
      podTitle: this.rootEl.querySelector('#bc-pod-title'),
      podSub: this.rootEl.querySelector('#bc-pod-sub'),
      podBody: this.rootEl.querySelector('#bc-pod-body'),
    };

    this.courseSvg = new FisCourseSvg(this.els.svgHost);
  }

  bindControls() {
    this.rootEl.querySelectorAll('#bc-disc-switch .bc-disc-btn').forEach((btn) => {
      btn.onclick = () => {
        audioHaptics.playClick();
        if (this.onSwitchDiscipline) this.onSwitchDiscipline(btn.dataset.disc);
      };
    });

    this.els.btnTheme.onclick = () => {
      const isNight = document.body.classList.toggle('fis-stage-night');
      document.body.classList.toggle('fis-stage-day', !isNight);
      this.els.btnTheme.textContent = isNight ? 'NIGHT' : 'DAY';
      audioHaptics.playClick();
    };

    this.els.btnUnit.onclick = () => {
      const next = audioHaptics.prefs.speedUnit === 'kmh' ? 'mph' : 'kmh';
      audioHaptics.setSpeedUnit(next);
      this.els.btnUnit.textContent = next.toUpperCase();
      this.els.speedUnit.textContent = next.toUpperCase();
      audioHaptics.playClick();
    };

    this.els.btnSfx.onclick = () => {
      audioHaptics.setSfxEnabled(!audioHaptics.prefs.sfx);
      this.els.btnSfx.textContent = audioHaptics.prefs.sfx ? 'SFX' : 'MUTE';
      audioHaptics.playClick();
    };

    this.rootEl.querySelectorAll('#bc-speed-btns button').forEach((btn) => {
      btn.onclick = () => {
        this.setPlaybackSpeed(Number(btn.dataset.spd));
        audioHaptics.playClick();
      };
    });

    this.els.btnPause.onclick = () => this.handleTogglePause();
    this.els.btnSkip.onclick = () => this.handleSkipCurrentBib();
    this.els.btnPlayer.onclick = () => this.handleSkipToPlayer();
    this.els.btnSimRest.onclick = () => this.handleSimRestOfRun();

    this.rootEl.querySelectorAll('#bc-tac-risk .bc-opt-btn').forEach((btn) => {
      btn.onclick = () => {
        this.rootEl.querySelectorAll('#bc-tac-risk .bc-opt-btn').forEach((b) => b.classList.remove('is-active'));
        btn.classList.add('is-active');
        this.playerTactics.riskLevel = Number(btn.dataset.val);
        audioHaptics.playClick();
      };
    });
    this.rootEl.querySelectorAll('#bc-tac-line .bc-opt-btn').forEach((btn) => {
      btn.onclick = () => {
        this.rootEl.querySelectorAll('#bc-tac-line .bc-opt-btn').forEach((b) => b.classList.remove('is-active'));
        btn.classList.add('is-active');
        this.playerTactics.lineChoice = btn.dataset.val;
        audioHaptics.playClick();
      };
    });
    this.els.tacDrop.onclick = () => {
      this.playerTactics.waxId = this.els.tacWax.value || null;
      this.els.tacticsModal.classList.remove('is-open');
      this.isPaused = false;
      this.els.btnPause.textContent = 'PAUSE';
      this.stepAndBroadcastOne({ bypassPlayerModal: true });
    };
  }

  setPlaybackSpeed(spd) {
    this.playbackSpeed = spd;
    this.rootEl.querySelectorAll('#bc-speed-btns button').forEach((b) => {
      b.classList.toggle('fis-btn-primary', Number(b.dataset.spd) === spd);
    });
  }

  loadWeekend(state, meta = {}) {
    this.stopAllTimers();
    this.state = state;
    this.meta = meta;
    this.activeRun = null;
    this.isPaused = false;
    this.els.btnPause.textContent = 'PAUSE';
    this.els.podiumModal.classList.remove('is-open');
    this.els.tacticsModal.classList.remove('is-open');

    const disc = state.discipline;
    this.els.discBadge.textContent = disc;
    this.els.venueTitle.textContent = `${meta.venueName || state.venueName || 'ALPINE'} — ${meta.courseName || state.courseName || disc}`;

    const wx = this.getActiveRunObj()?.weather;
    const temp = wx?.airTempC ?? wx?.tempC ?? -4;
    const snow = wx?.dominantSurface || wx?.snowType || wx?.surface || 'INJECTED';
    this.els.venueMeta.textContent = `${Math.round(temp)}C ${String(snow).replaceAll('_', ' ').toUpperCase()} / AUDI FIS WORLD CUP`;

    this.rootEl.querySelectorAll('#bc-disc-switch .bc-disc-btn').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.disc === disc);
    });

    const isNight = Boolean(meta.isNightRace || state.isNightRace);
    document.body.classList.toggle('fis-stage-night', isNight);
    document.body.classList.toggle('fis-stage-day', !isNight);
    this.els.btnTheme.textContent = isNight ? 'NIGHT' : 'DAY';

    this.els.btnUnit.textContent = audioHaptics.prefs.speedUnit.toUpperCase();
    this.els.speedUnit.textContent = audioHaptics.prefs.speedUnit.toUpperCase();
    this.els.btnSfx.textContent = audioHaptics.prefs.sfx ? 'SFX' : 'MUTE';

    this.setPlaybackSpeed(DEFAULT_SPEED_BY_DISC[disc] || 1);
    this.populateWaxSelect();
    this.rebuildCourseSvg();
    this.refreshBroadcastHud();

    // Auto-start continuous real-time TV broadcast
    this.scheduleNextBib(450);
  }

  populateWaxSelect() {
    const waxes = Array.isArray(FLUORO_FREE_WAX_CATALOG)
      ? FLUORO_FREE_WAX_CATALOG
      : Object.values(FLUORO_FREE_WAX_CATALOG || {});
    const wx = this.getActiveRunObj()?.weather;
    let suggestedId = waxes[0]?.id || null;
    try {
      const sug = suggestRaceSetup({
        discipline: this.state.discipline,
        weather: wx,
      });
      if (sug?.waxId) suggestedId = sug.waxId;
    } catch (_) { /* optional */ }
    this.playerTactics.waxId = suggestedId;

    this.els.tacWax.innerHTML = waxes.map((w) => `
      <option value="${w.id}" ${w.id === suggestedId ? 'selected' : ''}>
        ${w.name || w.id}${w.id === suggestedId ? ' (RECOMMENDED)' : ''}
      </option>
    `).join('');
  }

  getActiveRunNumber() {
    if (!this.state) return 1;
    if (this.activeRun && !this.activeRun.finished) {
      return this.activeRun.runNumber;
    }
    if (this.state.isTwoRun) {
      const hasRun2Prepared = Boolean(this.state.run2?.startListMeta?.startList?.length);
      const hasRun2Results = Boolean(this.state.run2?.results?.length);
      if (hasRun2Prepared || hasRun2Results) {
        return 2;
      }
    }
    return 1;
  }

  getActiveRunObj(runNumber = this.getActiveRunNumber()) {
    if (!this.state) return null;
    return runNumber === 2 ? this.state.run2 : this.state.run1;
  }

  /**
   * Engine-accurate start list accessor:
   * - Run 1 lives at state.startList.entries
   * - Run 2 lives at state.run2.startListMeta.startList
   */
  getStartListForRun(runNumber = this.getActiveRunNumber()) {
    if (!this.state) return [];
    if (runNumber === 2) {
      return this.state.run2?.startListMeta?.startList || [];
    }
    return this.state.startList?.entries || [];
  }

  getNextStartEntry(runNumber = this.getActiveRunNumber()) {
    const runObj = this.getActiveRunObj(runNumber);
    const list = this.getStartListForRun(runNumber);
    if (!runObj || !list.length) return null;
    const idx = Number.isFinite(runObj.nextIndex) ? runObj.nextIndex : (runObj.results?.length || 0);
    return list[idx] || null;
  }

  rebuildCourseSvg() {
    const runObj = this.getActiveRunObj();
    if (!runObj?.terrain) return;
    this.courseSvg.setCourse({
      terrain: runObj.terrain,
      coursePlan: runObj.coursePlan,
      discipline: this.state.discipline,
      splits: runObj.results?.[0]?.splits || [],
    });
  }

  getPlayerConfig() {
    return {
      waxId: this.playerTactics.waxId,
      preRunTactics: {
        riskLevel: this.playerTactics.riskLevel,
        lineChoice: this.playerTactics.lineChoice,
        tuckAggression: this.playerTactics.tuckAggression,
        jumpAbsorption: this.playerTactics.jumpAbsorption,
      },
    };
  }

  getSortedStandings(runNumber = this.getActiveRunNumber()) {
    const runObj = this.getActiveRunObj(runNumber);
    const raw = Array.isArray(runObj?.results) ? runObj.results : [];

    const mapped = raw.map((r) => {
      const combinedTime = runNumber === 2
        ? (Number.isFinite(r.totalTimeSec)
            ? r.totalTimeSec
            : (Number.isFinite(r.timeSec)
                ? r.timeSec
                : (Number.isFinite(r.run1TimeSec) && Number.isFinite(r.run2TimeSec)
                    ? Number((r.run1TimeSec + r.run2TimeSec).toFixed(2))
                    : null)))
        : (Number.isFinite(r.timeSec) ? r.timeSec : null);
      const isFin = r.status === 'FINISHED' && Number.isFinite(combinedTime);
      return {
        ...r,
        isFin,
        displayTime: isFin ? combinedTime : null,
      };
    });

    const finished = mapped.filter((x) => x.isFin).sort((a, b) => a.displayTime - b.displayTime);
    const dnfs = mapped.filter((x) => !x.isFin);
    const leadTime = finished[0]?.displayTime ?? null;

    return {
      leader: finished[0] || null,
      leadTime,
      rows: [
        ...finished.map((x, idx) => ({
          ...x,
          rank: idx + 1,
          diff: leadTime !== null ? x.displayTime - leadTime : 0,
        })),
        ...dnfs.map((x) => ({ ...x, rank: 'DNF', diff: null })),
      ],
    };
  }

  refreshBroadcastHud() {
    if (!this.state) return;
    const runNum = this.getActiveRunNumber();
    const r2ListLen = this.state.run2?.startListMeta?.startList?.length || 0;
    const r2Done = runNum === 2 && r2ListLen > 0 && (this.state.run2?.nextIndex ?? 0) >= r2ListLen;
    this.els.runTag.textContent = runNum === 2
      ? (r2Done ? 'FINAL · R1+R2' : 'RUN 2 · R1+R2')
      : 'RUN 1';

    const { rows } = this.getSortedStandings(runNum);
    const activeId = this.activeRun && !this.activeRun.finished ? this.activeRun.record.athleteId : null;

    const visibleRows = activeId
      ? rows.filter((r) => r.athleteId !== activeId)
      : rows;

    const finVis = visibleRows.filter((r) => r.isFin);
    const visLeader = finVis[0] || null;
    const visLead = visLeader?.displayTime ?? null;

    if (visLeader) {
      this.els.chair.innerHTML = `LEAD P1 ${flagImgHtml(visLeader.country)} ${formatAthleteNameHtml(visLeader.name, { compact: true })} <span class="fis-num">${formatClock(visLeader.displayTime)}</span>`;
    } else {
      this.els.chair.textContent = `LEADER'S CHAIR — RUN ${runNum} OPENING`;
    }

    const nextEntry = this.getNextStartEntry(runNum);
    if (nextEntry) {
      const comp = this.state.competitors.get(nextEntry.athleteId);
      const isMe = nextEntry.athleteId === this.state.playerAthleteId;
      this.els.ondeck.innerHTML = `<span style="font-family:var(--font-display);font-weight:700;opacity:0.85;">${isMe ? 'YOU' : 'NEXT'} #${nextEntry.bibNumber}</span> ${flagImgHtml(comp?.country || nextEntry.country)} ${formatAthleteNameHtml(comp?.name || nextEntry.name, { compact: true })}`;
    } else {
      this.els.ondeck.textContent = `RUN ${runNum} COMPLETE`;
    }

    let rankCounter = 0;
    let html = '';
    if (activeId) {
      const rec = this.activeRun.record;
      html += `
        <div class="fis-tower-row is-active">
          <span class="fis-tower-rank">ON</span>
          ${flagImgHtml(rec.country)}
          ${formatAthleteNameHtml(rec.name)}
          <span class="fis-tower-time">${this.activeRun.isInstantReplay ? 'REPLAY' : 'LIVE'}</span>
        </div>
      `;
    }

    html += visibleRows.map((r) => {
      if (r.isFin) rankCounter += 1;
      const isLead = r.isFin && rankCounter === 1;
      const cls = isLead ? 'is-leader' : (r.isPlayer ? 'is-player' : '');
      const timeStr = !r.isFin
        ? `<span style="color:var(--fis-red);">DNF</span>`
        : (isLead ? formatClock(r.displayTime) : formatDelta(r.displayTime - visLead));
      return `
        <div class="fis-tower-row bc-tower-row-click ${cls}" data-aid="${r.athleteId}" data-run="${runNum}">
          <span class="fis-tower-rank">${r.isFin ? rankCounter : 'DNF'}</span>
          ${flagImgHtml(r.country)}
          ${formatAthleteNameHtml(r.name)}
          <span class="fis-tower-time">${timeStr}</span>
        </div>
      `;
    }).join('');

    if (!html) {
      html = `<div style="padding:14px 10px;font-size:11.5px;color:var(--fis-ink-soft);text-align:center;">Start gate open. Live feed starting...</div>`;
    }

    this.els.towerList.innerHTML = html;
    this.els.towerList.querySelectorAll('.bc-tower-row-click').forEach((row) => {
      row.onclick = () => {
        audioHaptics.playClick();
        this.launchReplayById(row.dataset.aid, Number(row.dataset.run), true);
      };
    });
  }

  scheduleNextBib(delayMs) {
    clearTimeout(this.nextBibTimer);
    if (this.isPaused) return;
    this.nextBibTimer = setTimeout(() => {
      if (this.isPaused) return;
      this.stepAndBroadcastOne();
    }, delayMs);
  }

  handleTogglePause() {
    if (!this.state) return;
    audioHaptics.playClick();
    if (this.activeRun?.finished && !this.isPaused) {
      this.stepAndBroadcastOne();
      return;
    }
    this.isPaused = !this.isPaused;
    this.els.btnPause.textContent = this.isPaused ? 'RESUME' : 'PAUSE';
    if (this.isPaused) {
      clearTimeout(this.nextBibTimer);
    } else {
      this.lastRafTs = performance.now();
      if (!this.activeRun || this.activeRun.finished) {
        this.scheduleNextBib(200);
      }
    }
  }

  handleSkipCurrentBib() {
    if (!this.state) return;
    audioHaptics.playClick();
    clearTimeout(this.nextBibTimer);
    if (this.activeRun && !this.activeRun.finished) {
      this.finishCurrentBroadcast(true);
    }
    if (!this.isPaused) {
      this.stepAndBroadcastOne();
    }
  }

  openPlayerTacticsModal(nextEntry) {
    clearTimeout(this.nextBibTimer);
    const comp = this.state.competitors.get(nextEntry.athleteId);
    this.els.tacHeader.textContent = `BIB #${nextEntry.bibNumber} — START GATE`;
    this.els.tacAthlete.innerHTML = `${flagImgHtml(comp?.country || nextEntry.country, 'fis-flag fis-flag-lg')} ${formatAthleteNameHtml(comp?.name || nextEntry.name)} <span class="fis-pill fis-pill-peaked" style="margin-left:auto;">YOUR RUN</span>`;
    this.els.tacticsModal.classList.add('is-open');
  }

  handleSkipToPlayer() {
    if (!this.state) return;
    audioHaptics.playClick();
    this.stopAllTimers();

    const runNum = this.getActiveRunNumber();
    const runObj = this.getActiveRunObj(runNum);
    const list = this.getStartListForRun(runNum);
    const startIdx = Number.isFinite(runObj?.nextIndex) ? runObj.nextIndex : 0;
    const playerIdx = list.findIndex((e, idx) => idx >= startIdx && e.athleteId === this.state.playerAthleteId);

    if (playerIdx === -1) {
      this.showFlash('YOUR RUN COMPLETE', 'TAP ROW TO REPLAY', 'gold');
      return;
    }

    const aheadCount = playerIdx - startIdx;
    if (aheadCount > 0) {
      if (runNum === 2) stepRun2Next(this.state, { count: aheadCount, stopBeforePlayer: true, playerConfig: this.getPlayerConfig() });
      else stepRun1Next(this.state, { count: aheadCount, stopBeforePlayer: true, playerConfig: this.getPlayerConfig() });
    }

    this.activeRun = null;
    this.refreshBroadcastHud();
    const nextEntry = this.getNextStartEntry(runNum);
    if (nextEntry && nextEntry.athleteId === this.state.playerAthleteId) {
      this.openPlayerTacticsModal(nextEntry);
    }
  }

  handleSimRestOfRun() {
    if (!this.state) return;
    audioHaptics.playClick();
    this.stopAllTimers();
    const runNum = this.getActiveRunNumber();
    const runObj = this.getActiveRunObj(runNum);
    const list = this.getStartListForRun(runNum);
    const remaining = Math.max(0, list.length - (runObj?.nextIndex ?? 0));
    if (remaining > 0) {
      if (runNum === 2) stepRun2Next(this.state, { count: remaining, playerConfig: this.getPlayerConfig() });
      else stepRun1Next(this.state, { count: remaining, playerConfig: this.getPlayerConfig() });
    }
    this.activeRun = null;
    this.refreshBroadcastHud();
    this.handleEndOfRunTransition();
  }

  handleEndOfRunTransition() {
    clearTimeout(this.nextBibTimer);
    const hasRun2Prepared = Boolean(this.state.run2?.startListMeta?.startList?.length);
    if (this.state.isTwoRun && !hasRun2Prepared) {
      const prep2 = prepareRun2(this.state);
      if (prep2?.canStart !== false && this.state.run2?.startListMeta?.startList?.length) {
        this.activeRun = null;
        this.rebuildCourseSvg();
        this.refreshBroadcastHud();
        this.showFlash('RUN 2 — TOP 30 REVERSED', 'COMBINED TIME BATTLE', 'gold');
        this.scheduleNextBib(1600);
        return;
      }
    }
    this.showPodiumModal();
  }

  showPodiumModal() {
    try {
      finalizeRaceWeekend(this.state);
    } catch (_) { /* already finalized */ }
    this.activeRun = null;
    this.refreshBroadcastHud();
    const isCombined = Boolean(this.state.isTwoRun && this.state.run2?.results?.length);
    const runNum = isCombined ? 2 : 1;
    const { rows } = this.getSortedStandings(runNum);
    const topRows = rows.slice(0, 8);
    const playerRow = rows.find((r) => r.isPlayer);
    const playerR1 = this.state.run1?.results?.find((r) => r.isPlayer);

    this.els.podTitle.textContent = `${this.meta.venueName || 'FIS WORLD CUP'} — FINAL RESULTS`;
    this.els.podSub.textContent = isCombined
      ? `${this.state.discipline} · COMBINED (R1 + R2)`
      : this.state.discipline;

    const podiumHtml = topRows.map((r, i) => {
      const legs = isCombined && r.isFin && Number.isFinite(r.run1TimeSec) && Number.isFinite(r.run2TimeSec)
        ? `<span class="fis-num" style="font-size:10px;opacity:0.72;margin-right:6px;">${formatClock(r.run1TimeSec)} + ${formatClock(r.run2TimeSec)}</span>`
        : '';
      return `
      <div class="fis-tower-row ${i === 0 ? 'is-leader' : (r.isPlayer ? 'is-player' : '')}">
        <span class="fis-tower-rank">${r.rank}</span>
        ${flagImgHtml(r.country)}
        ${formatAthleteNameHtml(r.name)}
        <span style="margin-left:auto;display:flex;align-items:center;">
          ${legs}
          <span class="fis-tower-time">${r.isFin ? (i === 0 ? formatClock(r.displayTime) : formatDelta(r.diff)) : (r.status || 'DNF')}</span>
        </span>
      </div>
    `;
    }).join('');

    let playerBanner = '';
    if (playerRow) {
      const legText = isCombined && playerRow.isFin && Number.isFinite(playerRow.run1TimeSec) && Number.isFinite(playerRow.run2TimeSec)
        ? ` (${formatClock(playerRow.run1TimeSec)} + ${formatClock(playerRow.run2TimeSec)})`
        : '';
      playerBanner = `<div style="padding:6px 8px;background:#E6F0FA;border-left:3px solid var(--fis-cobalt);font-weight:700;display:flex;justify-content:space-between;gap:8px;">
           <span>YOUR FINISH: ${playerRow.isFin ? `P${playerRow.rank}` : (playerRow.status || 'DNF')}</span>
           <span class="fis-num">${playerRow.isFin ? `${formatClock(playerRow.displayTime)}${legText}` : (playerRow.status || 'DNF')}</span>
         </div>`;
    } else if (isCombined && playerR1) {
      const label = playerR1.status === 'FINISHED' ? 'DNQ (MISSED TOP 30)' : (playerR1.status || 'DNF1');
      playerBanner = `<div style="padding:6px 8px;background:#FEF2F2;border-left:3px solid #D61A2E;font-weight:700;display:flex;justify-content:space-between;">
           <span>YOUR FINISH: ${label}</span>
           <span class="fis-num">${playerR1.status === 'FINISHED' ? `R1 ${formatClock(playerR1.timeSec)}` : 'OUT R1'}</span>
         </div>`;
    }

    this.els.podBody.innerHTML = `
      ${playerBanner}
      <div style="border:1px solid #E2E8F0;border-radius:2px;overflow:hidden;">${podiumHtml}</div>
      <div style="display:flex;gap:6px;margin-top:4px;">
        <button class="fis-btn fis-btn-primary" id="bc-pod-close" style="flex:1;">INSPECT / REPLAY</button>
        <button class="fis-btn fis-btn-navy" id="bc-pod-new" style="flex:1;">NEW RACE</button>
      </div>
    `;
    this.els.podiumModal.classList.add('is-open');
    this.els.podBody.querySelector('#bc-pod-close').onclick = () => {
      this.els.podiumModal.classList.remove('is-open');
    };
    this.els.podBody.querySelector('#bc-pod-new').onclick = () => {
      this.els.podiumModal.classList.remove('is-open');
      if (this.onSwitchDiscipline) this.onSwitchDiscipline(this.state.discipline);
    };
  }

  stepAndBroadcastOne({ bypassPlayerModal = false } = {}) {
    clearTimeout(this.nextBibTimer);
    const runNum = this.getActiveRunNumber();
    const nextEntry = this.getNextStartEntry(runNum);
    if (!nextEntry) {
      this.handleEndOfRunTransition();
      return;
    }

    if (!bypassPlayerModal && nextEntry.athleteId === this.state.playerAthleteId) {
      this.openPlayerTacticsModal(nextEntry);
      return;
    }

    const priorStanding = this.getSortedStandings(runNum);
    const priorLeader = priorStanding.leader;

    if (runNum === 2) stepRun2Next(this.state, { count: 1, playerConfig: this.getPlayerConfig() });
    else stepRun1Next(this.state, { count: 1, playerConfig: this.getPlayerConfig() });

    this.launchReplayById(nextEntry.athleteId, runNum, false, priorLeader);
  }

  launchReplayById(athleteId, runNumber, isInstantReplay = false, overrideRefLeader = null) {
    this.stopAllTimers();
    const runObj = this.getActiveRunObj(runNumber);
    const record = (runObj?.results || []).find((r) => r.athleteId === athleteId);
    if (!record) return;

    const replay = replayRunFromState(this.state, {
      athleteId,
      runNumber,
      traceHz: 5,
    });

    let refLeader = overrideRefLeader;
    if (!refLeader) {
      const st = this.getSortedStandings(runNumber);
      refLeader = st.leader && st.leader.athleteId !== athleteId ? st.leader : null;
    }

    let leaderReplay = null;
    if (refLeader && refLeader.athleteId !== athleteId) {
      try {
        leaderReplay = replayRunFromState(this.state, {
          athleteId: refLeader.athleteId,
          runNumber,
          traceHz: 5,
        });
      } catch (_) { leaderReplay = null; }
    }

    let run1GapVsLeader = 0;
    if (runNumber === 2 && refLeader) {
      const r1Rec = this.state.run1?.results?.find((r) => r.athleteId === athleteId);
      const r1Lead = this.state.run1?.results?.find((r) => r.athleteId === refLeader.athleteId);
      if (Number.isFinite(r1Rec?.timeSec) && Number.isFinite(r1Lead?.timeSec)) {
        run1GapVsLeader = r1Rec.timeSec - r1Lead.timeSec;
      }
    }

    this.courseSvg.setCourse({
      terrain: replay.terrain,
      coursePlan: replay.coursePlan,
      discipline: this.state.discipline,
      splits: replay.simResult?.splits || [],
    });
    this.courseSvg.resetRun();

    this.activeRun = {
      record,
      replay,
      refLeader,
      leaderReplay,
      runNumber,
      run1GapVsLeader,
      isInstantReplay,
      clockSec: 0,
      durationSec: replay.simResult.trace?.[replay.simResult.trace.length - 1]?.t || replay.simResult.timeSec || 45,
      firedSplits: new Set(),
      firedEvents: new Set(),
      trailPts: [],
      lastTrailS: -1,
      finished: false,
    };

    this.els.bib.textContent = record.bibNumber;
    this.els.athlete.innerHTML = `${flagImgHtml(record.country)} ${formatAthleteNameHtml(record.name)}`;
    this.els.clock.textContent = '0:00.00';
    this.els.sectorLbl.textContent = refLeader
      ? `VS ${refLeader.name.split(' ').slice(-1)[0].toUpperCase()}${isInstantReplay ? ' (REPLAY)' : ''}`
      : (isInstantReplay ? 'INSTANT REPLAY' : 'PACE SETTER — FIRST ON COURSE');
    this.els.delta.textContent = 'START';
    this.els.delta.className = 'fis-delta fis-delta-even';

    this.refreshBroadcastHud();
    try { audioHaptics.playStartCountdown(); } catch (_) { /* autoplay policy */ }

    this.isPaused = false;
    this.els.btnPause.textContent = 'PAUSE';
    this.lastRafTs = performance.now();
    this.rafId = requestAnimationFrame((ts) => this.tick(ts));
  }

  tick(now) {
    if (!this.activeRun) return;
    if (!this.isPaused) {
      const dtReal = Math.min(0.08, (now - this.lastRafTs) / 1000);
      this.activeRun.clockSec += dtReal * this.playbackSpeed;
      this.renderBroadcastFrame();
    }
    this.lastRafTs = now;
    if (this.activeRun && !this.activeRun.finished) {
      this.rafId = requestAnimationFrame((ts) => this.tick(ts));
    }
  }

  renderBroadcastFrame() {
    const ar = this.activeRun;
    if (!ar) return;
    const sim = ar.replay.simResult;
    const trace = sim.trace || [];
    const t = Math.min(ar.clockSec, ar.durationSec);
    const cur = interpolateTraceAtTime(trace, t);
    if (!cur) return;

    let liveDelta = null;
    let ghostPos = null;
    if (ar.leaderReplay?.simResult?.trace?.length) {
      const leadTrace = ar.leaderReplay.simResult.trace;
      const leadTimeAtS = interpolateTimeAtDistance(leadTrace, cur.s);
      if (leadTimeAtS !== null) {
        liveDelta = (t - leadTimeAtS) + ar.run1GapVsLeader;
      }
      const ghostClock = clamp(t + ar.run1GapVsLeader, 0, leadTrace[leadTrace.length - 1].t);
      ghostPos = interpolateTraceAtTime(leadTrace, ghostClock);
    }

    const isAhead = liveDelta === null ? null : liveDelta <= 0.004;
    const trailColor = isAhead === null ? '#004C97' : (isAhead ? '#009B48' : '#D61A2E');

    if (cur.s - ar.lastTrailS >= 4 || ar.trailPts.length === 0) {
      ar.trailPts.push({ x: cur.x, y: cur.y, color: trailColor });
      ar.lastTrailS = cur.s;
    }

    const isDnf = sim.status !== 'FINISHED';
    const reachedEnd = t >= ar.durationSec - 1e-4;

    this.courseSvg.updateFrame({
      tracePoints: ar.trailPts,
      currentPos: cur,
      aheadColor: trailColor,
      airborne: cur.airborne,
      ghostPos,
      isDnfEnd: isDnf && reachedEnd,
    });

    this.els.clock.textContent = formatClock(t);
    if (liveDelta !== null) {
      this.els.delta.textContent = formatDelta(liveDelta);
      this.els.delta.className = `fis-delta ${isAhead ? 'fis-delta-ahead' : 'fis-delta-behind'}`;
    } else {
      this.els.delta.textContent = 'PACE';
      this.els.delta.className = 'fis-delta fis-delta-even';
    }

    const unit = audioHaptics.prefs.speedUnit;
    const spdVal = unit === 'mph' ? cur.speedMs * 2.23694 : cur.speedMs * 3.6;
    this.els.speedVal.textContent = spdVal.toFixed(1);
    this.els.speedUnit.textContent = unit.toUpperCase();
    this.els.gload.textContent = `${cur.gLoad.toFixed(1)}G`;
    this.els.stab.textContent = cur.airborne ? 'AIRBORNE' : `STAB ${Math.round(cur.stability * 100)}%`;

    const splits = sim.splits || [];
    for (let i = 0; i < splits.length; i++) {
      const sp = splits[i];
      if (!ar.firedSplits.has(i) && Number.isFinite(sp?.timeSec) && t >= sp.timeSec) {
        ar.firedSplits.add(i);
        const leadSplit = ar.leaderReplay?.simResult?.splits?.[i];
        if (leadSplit && Number.isFinite(leadSplit.timeSec)) {
          const spDelta = (sp.timeSec - leadSplit.timeSec) + ar.run1GapVsLeader;
          const spAhead = spDelta <= 0.004;
          this.els.sectorLbl.textContent = `INT ${i + 1} / ${formatClock(sp.timeSec)}`;
          this.showFlash(`INT ${i + 1}`, formatDelta(spDelta), spAhead ? 'ahead' : 'behind');
          try { audioHaptics.playSectorBeam(spAhead); } catch (_) {}
        } else {
          this.els.sectorLbl.textContent = `INT ${i + 1} / ${formatClock(sp.timeSec)}`;
          this.showFlash(`INT ${i + 1}`, formatClock(sp.timeSec), 'gold');
          try { audioHaptics.playSectorBeam(true); } catch (_) {}
        }
      }
    }

    const events = sim.events || [];
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (!ar.firedEvents.has(i) && t >= ev.t) {
        ar.firedEvents.add(i);
        const text = ev.detail ? `${ev.label} / ${ev.detail}` : ev.label;
        this.showCallout(text, ev.severity || 'info');
      }
    }

    if (reachedEnd) {
      this.finishCurrentBroadcast(false);
    }
  }

  finishCurrentBroadcast(snapped = false) {
    const ar = this.activeRun;
    if (!ar || ar.finished) return;
    ar.finished = true;
    this.stopAnimation();

    const sim = ar.replay.simResult;
    const isDnf = sim.status !== 'FINISHED';

    if (isDnf) {
      this.els.delta.textContent = 'DNF';
      this.els.delta.className = 'fis-delta fis-delta-dnf';
      this.els.sectorLbl.textContent = sim.dnf?.reason ? `OUT / ${sim.dnf.reason}` : 'DID NOT FINISH';
      this.showFlash('DID NOT FINISH', sim.dnf?.reason || 'DNF', 'dnf');
      if (!snapped) try { audioHaptics.playDnf(); } catch (_) {}
    } else {
      const st = this.getSortedStandings(ar.runNumber);
      const myRow = st.rows.find((r) => r.athleteId === ar.record.athleteId);
      const isNewLeader = myRow && myRow.rank === 1;
      const finTime = myRow?.displayTime ?? sim.timeSec;
      this.els.clock.textContent = formatClock(finTime);
      this.els.sectorLbl.textContent = ar.runNumber === 2 && Number.isFinite(ar.record?.run2TimeSec)
        ? `R2 ${formatClock(ar.record.run2TimeSec)} · TOTAL P${myRow?.rank ?? 1}`
        : `FINISH / RANK P${myRow?.rank ?? 1}`;

      if (isNewLeader) {
        this.els.delta.textContent = 'P1 LEAD';
        this.els.delta.className = 'fis-delta fis-delta-gold';
        this.showFlash('NEW LEADER', formatClock(finTime), 'gold');
      } else if (myRow) {
        this.els.delta.textContent = formatDelta(myRow.diff);
        this.els.delta.className = 'fis-delta fis-delta-behind';
        this.showFlash(`FINISH P${myRow.rank}`, formatDelta(myRow.diff), 'behind');
      }
      if (!snapped) try { audioHaptics.playFinish(isNewLeader); } catch (_) {}
    }

    this.refreshBroadcastHud();

    // Real-time TV auto-flow to next bib
    if (!snapped && !ar.isInstantReplay && !this.isPaused) {
      const holdMs = Math.round(clamp(1750 / Math.sqrt(this.playbackSpeed), 450, 1750));
      this.scheduleNextBib(holdMs);
    }
  }

  showFlash(label, val, tone = 'ahead') {
    this.els.flashLbl.textContent = label;
    this.els.flashVal.textContent = val;
    this.els.flash.className = `bc-flash is-visible is-${tone}`;
    clearTimeout(this.flashTimer);
    this.flashTimer = setTimeout(() => {
      this.els.flash.classList.remove('is-visible');
    }, 2400);
  }

  showCallout(text, severity = 'info') {
    this.els.callout.textContent = text;
    this.els.callout.className = `bc-callout is-visible sev-${severity}`;
    clearTimeout(this.calloutTimer);
    this.calloutTimer = setTimeout(() => {
      this.els.callout.classList.remove('is-visible');
    }, 2600);
  }

  stopAnimation() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  stopAllTimers() {
    this.stopAnimation();
    clearTimeout(this.nextBibTimer);
    this.nextBibTimer = null;
  }
}
