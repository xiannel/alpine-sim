/**
 * alpine-sim — Live Audi FIS / Longines TV Broadcast Director
 * Zero permanent game chrome • Pure 7-state real TV choreography over zoomed 2D Follow-Cam
 */

import {
  suggestRaceSetup,
  stepRun1Next,
  prepareRun2,
  stepRun2Next,
  finalizeRaceWeekend,
  replayRunFromState,
} from '../engine/index.js';
import { audioHaptics } from './audioHaptics.js';
import { FisCourseSvg } from './fisCourseSvg.js';
import {
  BroadcastOverlay,
  isSpeedDiscipline,
  assignTieRanks,
  formatOfficialTime,
  formatTimeDelta,
} from './broadcastOverlay.js';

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

/**
 * Guarantees exactly 4 cumulative sector times [S1, S2, S3, Finish] for any course
 * so the 4-sector spline & finish matrix always sum cleanly to total leg time.
 */
function extractFourSectorTimes(simResult) {
  const trace = simResult?.trace || [];
  const totalTime = Number.isFinite(simResult?.timeSec)
    ? simResult.timeSec
    : (trace.length ? trace[trace.length - 1].t : 0);
  const totalDist = trace.length ? trace[trace.length - 1].s : 1000;

  const rawSplits = (simResult?.splits || [])
    .filter((sp) => Number.isFinite(sp?.timeSec) && sp.timeSec > 0 && sp.timeSec < totalTime - 0.05)
    .sort((a, b) => a.timeSec - b.timeSec);

  const times = [];
  if (rawSplits.length >= 3) {
    times.push(rawSplits[0].timeSec, rawSplits[1].timeSec, rawSplits[2].timeSec);
  } else {
    for (let i = 1; i <= 3; i++) {
      const sp = rawSplits[i - 1];
      if (sp && Number.isFinite(sp.timeSec)) {
        times.push(sp.timeSec);
      } else {
        const interp = interpolateTimeAtDistance(trace, totalDist * (i * 0.25));
        times.push(interp !== null ? interp : totalTime * (i * 0.25));
      }
    }
    times.sort((a, b) => a - b);
  }
  times.push(totalTime);
  return times;
}

function toIndividualLegs(cumFour) {
  return [
    cumFour[0],
    Math.max(0.01, cumFour[1] - cumFour[0]),
    Math.max(0.01, cumFour[2] - cumFour[1]),
    Math.max(0.01, cumFour[3] - cumFour[2]),
  ];
}

function extractSpeedTrapSample(simResult) {
  const trace = simResult?.trace || [];
  if (!trace.length) return { t: 0, s: 0, speedKmh: 0 };
  // Real speed traps sit around the fastest gliding pitch (~55-75% down course)
  const startIdx = Math.floor(trace.length * 0.45);
  const endIdx = Math.max(startIdx + 1, Math.floor(trace.length * 0.80));
  let best = trace[startIdx];
  for (let i = startIdx; i < endIdx; i++) {
    if ((trace[i].speedMs || 0) > (best.speedMs || 0)) best = trace[i];
  }
  return {
    t: best.t,
    s: best.s,
    speedKmh: (best.speedMs || 0) * 3.6,
  };
}

const TACTIC_MAP = Object.freeze({
  safe:        { riskLevel: 0.30, lineChoice: 'safe',       tuckAggression: 0.42, jumpAbsorption: 0.78 },
  balanced:    { riskLevel: 0.54, lineChoice: 'balanced',   tuckAggression: 0.62, jumpAbsorption: 0.56 },
  'full-send': { riskLevel: 0.80, lineChoice: 'aggressive', tuckAggression: 0.86, jumpAbsorption: 0.34 },
});

const SETTER_NAMES = [
  { name: 'MARCO VIALE', country: 'ITA' },
  { name: 'RETO NYDEGGER', country: 'SUI' },
  { name: 'SEPP BRUNNER', country: 'AUT' },
  { name: 'FABIAN MUNZ', country: 'GER' },
  { name: 'OLA MASDAL', country: 'NOR' },
  { name: 'JEAN-NOEL MARTIN', country: 'FRA' },
];

export class FisBroadcastView {
  constructor(rootEl, { onRequestSwitchRace = null, onSwitchDiscipline = null, onQueryCourses = null } = {}) {
    this.rootEl = rootEl;
    this.onRequestSwitchRace = onRequestSwitchRace || ((opts) => onSwitchDiscipline?.(opts.discipline));
    this.onQueryCourses = onQueryCourses;

    this.state = null;
    this.meta = {};
    this.playbackSpeed = 1;
    this.isPaused = false;
    this.camMode = 'follow';
    this.playerTacticId = 'balanced';

    this.activeRun = null;
    this.rafId = null;
    this.lastRafTs = 0;
    this.seqTimer = null;

    // Live per-run telemetry registries (sector legs + speed traps across field)
    this.sectorHistoryByRun = { 1: [], 2: [] };
    this.speedTrapHistory = [];

    // Smooth Follow-Cam SVG viewBox state
    this._baseViewBox = null;
    this._camBox = null;

    this._mountDom();
  }

  _mountDom() {
    this.rootEl.innerHTML = '';

    this.courseViewport = document.createElement('div');
    this.courseViewport.className = 'fis-course-viewport';
    this.rootEl.appendChild(this.courseViewport);

    this.courseSvg = new FisCourseSvg(this.courseViewport);

    this.bootStatusEl = document.createElement('div');
    this.bootStatusEl.className = 'fis-boot-status fis-glass';
    this.bootStatusEl.textContent = 'INITIALIZING FIS BROADCAST FEED...';
    this.rootEl.appendChild(this.bootStatusEl);

    this.overlayHost = document.createElement('div');
    this.rootEl.appendChild(this.overlayHost);

    this.overlay = new BroadcastOverlay(this.overlayHost, {
      flagBasePath: './assets/flags',
      callbacks: {
        onTogglePause: (paused) => this.setPaused(paused),
        onSpeedChange: (spd) => this.setPlaybackSpeed(spd),
        onSkipToMyBib: () => this.handleSkipToPlayer(),
        onSimRestOfRun: () => this.handleSimRestOfRun(),
        onCameraChange: (mode) => this.setCameraMode(mode),
        onToggleAudio: (enabled) => {
          audioHaptics.prefs.sfx = enabled;
        },
        onOpenInspector: () => this.openInspectorModal(),
        onSwitchVenue: () => this.openVenueSwitcherModal(),
      },
    });

    this._buildDrawerModals();

    // Tap empty slope during intro slates or results to fast-advance cleanly
    this.courseViewport.addEventListener('click', () => this._handleCanvasTap());
  }

  _buildDrawerModals() {
    this.inspectorBackdrop = document.createElement('div');
    this.inspectorBackdrop.className = 'fis-drawer-modal-backdrop';
    this.inspectorBackdrop.innerHTML = `
      <div class="fis-drawer-modal fis-glass">
        <div class="fis-drawer-modal-head">
          <span data-role="insp-title">STANDINGS &amp; INSTANT REPLAY</span>
          <button type="button" class="fis-drawer-modal-close" data-close="1">CLOSE</button>
        </div>
        <div class="fis-drawer-modal-body" data-role="insp-list"></div>
      </div>
    `;
    this.inspectorBackdrop.addEventListener('click', (e) => {
      if (e.target === this.inspectorBackdrop || e.target.closest('[data-close]')) {
        this.inspectorBackdrop.classList.remove('is-open');
      }
      const btn = e.target.closest('[data-replay-aid]');
      if (btn) {
        this.inspectorBackdrop.classList.remove('is-open');
        const aid = btn.dataset.replayAid;
        const rn = Number(btn.dataset.replayRun) || this.getActiveRunNumber();
        this.launchReplayById(aid, rn, true);
      }
    });
    this.rootEl.appendChild(this.inspectorBackdrop);

    this.switcherBackdrop = document.createElement('div');
    this.switcherBackdrop.className = 'fis-drawer-modal-backdrop';
    this.switcherBackdrop.innerHTML = `
      <div class="fis-drawer-modal fis-glass">
        <div class="fis-drawer-modal-head">
          <span>SWITCH BROADCAST FEED</span>
          <button type="button" class="fis-drawer-modal-close" data-close="1">CLOSE</button>
        </div>
        <div class="fis-drawer-modal-body">
          <div class="fis-switcher-grid">
            <div class="fis-switcher-field">
              <label for="sw-sex">CATEGORY</label>
              <select id="sw-sex">
                <option value="W">WOMEN'S</option>
                <option value="M">MEN'S</option>
              </select>
            </div>
            <div class="fis-switcher-field">
              <label for="sw-disc">DISCIPLINE</label>
              <select id="sw-disc">
                <option value="DH">DOWNHILL (DH)</option>
                <option value="SG">SUPER-G (SG)</option>
                <option value="GS">GIANT SLALOM (GS)</option>
                <option value="SL">SLALOM (SL)</option>
              </select>
            </div>
            <div class="fis-switcher-field">
              <label for="sw-tier">TOUR / TIER</label>
              <select id="sw-tier">
                <option value="WC">AUDI FIS WORLD CUP (WC)</option>
                <option value="WSC">WORLD CHAMPIONSHIPS (WSC)</option>
                <option value="OWG">OLYMPIC WINTER GAMES (OWG)</option>
                <option value="COC">CONTINENTAL CUP (COC)</option>
                <option value="FIS">FIS ALPINE SKIING (FIS)</option>
              </select>
            </div>
            <div class="fis-switcher-field">
              <label for="sw-venue">VENUE</label>
              <select id="sw-venue"></select>
            </div>
          </div>
          <button type="button" class="fis-tactics-launch" data-apply-switch="1">TUNE LIVE FEED</button>
        </div>
      </div>
    `;

    const discSel = this.switcherBackdrop.querySelector('#sw-disc');
    discSel.addEventListener('change', () => this._populateVenueSelect(discSel.value));

    this.switcherBackdrop.addEventListener('click', (e) => {
      if (e.target === this.switcherBackdrop || e.target.closest('[data-close]')) {
        this.switcherBackdrop.classList.remove('is-open');
      }
      if (e.target.closest('[data-apply-switch]')) {
        const sex = this.switcherBackdrop.querySelector('#sw-sex').value;
        const discipline = this.switcherBackdrop.querySelector('#sw-disc').value;
        const tier = this.switcherBackdrop.querySelector('#sw-tier').value;
        const venueId = this.switcherBackdrop.querySelector('#sw-venue').value || null;
        this.switcherBackdrop.classList.remove('is-open');
        this.onRequestSwitchRace?.({ sex, discipline, tier, venueId });
      }
    });
    this.rootEl.appendChild(this.switcherBackdrop);
  }

  async _populateVenueSelect(disc, selectedVenueId = null) {
    const sel = this.switcherBackdrop.querySelector('#sw-venue');
    if (!sel || !this.onQueryCourses) return;
    sel.innerHTML = '<option value="">AUTO (PREFERRED)</option>';
    try {
      const list = await this.onQueryCourses(disc);
      const seen = new Set();
      list.slice(0, 60).forEach((c) => {
        if (seen.has(c.venueId)) return;
        seen.add(c.venueId);
        const opt = document.createElement('option');
        opt.value = c.venueId;
        opt.textContent = `${(c.venueName || c.venueId).toUpperCase()} (${c.country || 'FIS'})`;
        if (selectedVenueId && c.venueId === selectedVenueId) opt.selected = true;
        sel.appendChild(opt);
      });
    } catch (_) {}
  }

  setStatusText(text) {
    if (!this.bootStatusEl) return;
    this.bootStatusEl.textContent = text;
    this.bootStatusEl.classList.remove('is-hidden');
  }

  // --- Controls ---

  setPlaybackSpeed(spd) {
    this.playbackSpeed = Math.max(1, Number(spd) || 1);
    this.overlay.simSpeed = this.playbackSpeed;
  }

  setPaused(paused) {
    this.isPaused = Boolean(paused);
    if (this.isPaused) {
      clearTimeout(this.seqTimer);
      this.seqTimer = null;
    } else if (this.activeRun && !this.activeRun.finished) {
      this.lastRafTs = performance.now();
    } else if (this._pendingSeqFn) {
      const fn = this._pendingSeqFn;
      this._scheduleSeq(fn, 350);
    } else {
      this._scheduleSeq(() => this.advanceToNextBib(), 400);
    }
  }

  setCameraMode(mode) {
    this.camMode = mode === 'full' ? 'full' : 'follow';
    if (!this.courseSvg?.svg) return;
    if (this.camMode === 'full') {
      this._resetCameraFullCourse();
    } else {
      const pos = this._lastCamPos || this.activeRun?.replay?.simResult?.trace?.[0];
      if (pos) this._updateFollowCamera(pos, true);
    }
  }

  stopAnimation() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  stopAllTimers() {
    this.stopAnimation();
    clearTimeout(this.seqTimer);
    this.seqTimer = null;
  }

  _scheduleSeq(fn, realMs) {
    clearTimeout(this.seqTimer);
    const scaled = Math.max(320, Math.round(realMs / Math.sqrt(this.playbackSpeed)));
    this._pendingSeqFn = fn;
    this.seqTimer = setTimeout(() => {
      this.seqTimer = null;
      this._pendingSeqFn = null;
      if (!this.isPaused) fn();
    }, scaled);
  }

  _handleCanvasTap() {
    // Allow clean tap-to-advance during pre-race intro slates or between bibs without adding chrome
    if (this._pendingSeqFn && !this.isPaused && (!this.activeRun || this.activeRun.finished)) {
      const fn = this._pendingSeqFn;
      clearTimeout(this.seqTimer);
      this.seqTimer = null;
      this._pendingSeqFn = null;
      fn();
    }
  }

  // --- Engine State Helpers ---

  getActiveRunNumber() {
    if (!this.state) return 1;
    if (this.state.phase === 'RUN2_READY' || this.state.phase === 'RUN2_ACTIVE' || this.state.phase === 'RUN2_COMPLETE') {
      return 2;
    }
    if (this.state.run2 && (this.state.run2.nextIndex > 0 || (this.state.run2.results?.length || 0) > 0)) {
      return 2;
    }
    return 1;
  }

  getActiveRunObj(runNumber = this.getActiveRunNumber()) {
    return runNumber === 2 ? this.state?.run2 : this.state?.run1;
  }

  getStartListForRun(runNumber = this.getActiveRunNumber()) {
    if (runNumber === 2) {
      return this.state?.run2?.startListMeta?.startList || this.state?.run2?.startList || [];
    }
    return (
      this.state?.startList?.entries ||
      this.state?.run1?.startListMeta?.startList ||
      this.state?.run1?.startList ||
      []
    );
  }

  getNextStartEntry(runNumber = this.getActiveRunNumber()) {
    const runObj = this.getActiveRunObj(runNumber);
    const list = this.getStartListForRun(runNumber);
    const idx = runObj?.nextIndex ?? 0;
    return list[idx] || null;
  }

  getPlayerConfig() {
    let waxId = 'ff_universal_bulk';
    try {
      const comp = this.state?.competitors?.get(this.state.playerAthleteId);
      const runObj = this.getActiveRunObj();
      const wx = runObj?.weather || runObj?.baseWeather;
      if (comp && wx) {
        const advice = suggestRaceSetup({
          skiTechTier: comp.quiver?.skiTechTier || comp.skiTechTier || 'wc_tech',
          forecast: wx.forecast || wx.actual || wx,
          discipline: this.state.discipline,
          athlete: comp.athlete,
          ski: comp.ski,
          budgetEur: comp.athlete?.finances?.balanceEur ?? 10000,
          seed: `${this.state.seed}:bc-tech:${this.getActiveRunNumber()}`,
        });
        if (advice?.recommendedWaxId || advice?.waxId) {
          waxId = advice.recommendedWaxId || advice.waxId;
        }
      }
    } catch (_) {}

    const tactics = TACTIC_MAP[this.playerTacticId] || TACTIC_MAP.balanced;
    return { waxId, preRunTactics: { ...tactics } };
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
      return { ...r, isFin, displayTime: isFin ? combinedTime : null };
    });

    const finished = mapped.filter((x) => x.isFin).sort((a, b) => a.displayTime - b.displayTime);
    const dnfs = mapped.filter((x) => !x.isFin);
    const rankedFin = assignTieRanks(finished, 'displayTime');
    const leadTime = rankedFin[0]?.displayTime ?? null;

    // Attach Run 1 ranks & rankDelta for Run 2 chevrons
    const r1RankMap = this._getRun1RankMap();
    const rows = rankedFin.map((x) => {
      const r1Rank = r1RankMap.get(x.athleteId) ?? null;
      return {
        ...x,
        timeSec: x.displayTime,
        diff: leadTime !== null ? x.displayTime - leadTime : 0,
        run1Rank: r1Rank,
        rankDelta: runNumber === 2 && r1Rank !== null ? (r1Rank - x.rank) : null,
      };
    });

    return {
      leader: rows[0] || null,
      leadTime,
      finished: rows,
      dnfs: dnfs.map((x) => ({ ...x, rank: 'DNF', diff: null })),
      rows: [...rows, ...dnfs.map((x) => ({ ...x, rank: 'DNF', diff: null }))],
    };
  }

  _getRun1RankMap() {
    const map = new Map();
    const r1 = this.state?.run1?.results || [];
    const fin = r1.filter((r) => r.status === 'FINISHED' && Number.isFinite(r.timeSec));
    assignTieRanks(fin, 'timeSec').forEach((r) => map.set(r.athleteId, r.rank));
    return map;
  }

  // --- Weekend Boot & Pre-Race Choreography ---

  loadWeekend(state, meta = {}) {
    this.stopAllTimers();
    this.state = state;
    this.meta = meta;
    this.activeRun = null;
    this.isPaused = false;
    this.sectorHistoryByRun = { 1: [], 2: [] };
    this.speedTrapHistory = [];

    const isNight = Boolean(meta.isNightRace || state.isNightRace);
    document.body.classList.toggle('fis-stage-night', isNight);
    document.body.classList.toggle('fis-stage-day', !isNight);

    this.bootStatusEl.classList.add('is-hidden');

    this._syncCourseBackground();
    this._syncOverlayRaceContext(1);

    // State 1 -> 2A -> 2B -> State 3 (Between-Bibs)
    this.overlay.showIntroSlate();
    this._scheduleSeq(() => {
      this.overlay.showCourseProfile();
      this._scheduleSeq(() => {
        this.overlay.showCourseTechSpecs();
        this._scheduleSeq(() => this.advanceToNextBib(), 3200);
      }, 3400);
    }, 3000);
  }

  _syncOverlayRaceContext(runNumber = this.getActiveRunNumber()) {
    const runObj = this.getActiveRunObj(runNumber);
    const terrain = runObj?.terrain || this.state?.run1?.terrain;
    const plan = runObj?.coursePlan || this.state?.run1?.coursePlan;
    const cObj = this.meta.courseObj || {};
    const wx = runObj?.weather?.actual || runObj?.weather || {};

    const startElev = Math.round(terrain?.startElevationM ?? cObj.startElevationM ?? cObj.startAltitudeM ?? 2420);
    const drop = Math.round(terrain?.verticalDropM ?? cObj.verticalDropM ?? 540);
    const finishElev = Math.round(terrain?.finishElevationM ?? cObj.finishElevationM ?? (startElev - drop));
    const lengthM = Math.round(terrain?.totalLengthM ?? terrain?.lengthM ?? cObj.lengthM ?? 1850);

    const gatesTotal = plan?.gates?.length || cObj.gates || (isSpeedDiscipline(this.state.discipline) ? 38 : 58);
    const turningGates = Math.max(10, Math.round(gatesTotal * 0.94));

    const startTemp = Math.round(wx.airTempC ?? wx.tempC ?? -4);
    const finishTemp = startTemp + 3;

    const rawLandmarks = cObj.landmarks || cObj.sections || terrain?.landmarks || [];
    const landmarks = rawLandmarks.length
      ? rawLandmarks.slice(0, 7).map((lm) => (typeof lm === 'string' ? lm : (lm.name || lm.label || 'PITCH')))
      : ['START PITCH', 'UPPER FLATS', 'STEEP HEADWALL', 'TRAVERSE', 'COMPRESSION', 'LOWER SCHUSS', 'FINISH STADIUM'];

    const setterIdx = (String(this.meta.venueName || '').length + runNumber) % SETTER_NAMES.length;
    const setter = cObj.setter || SETTER_NAMES[setterIdx];

    this.overlay.setRaceContext({
      sex: this.meta.sex || "WOMEN'S",
      discipline: this.state.discipline,
      tier: this.meta.tier || this.state.tier || 'WC',
      runNumber,
      venueName: this.meta.venueName || this.state.venueName || 'ALPINE',
      courseName: this.meta.courseName || this.state.courseName || this.state.discipline,
      country: this.meta.country || 'SUI',
      countryName: this.meta.countryName || this.meta.country || 'SWITZERLAND',
      date: this.meta.date || 'SATURDAY, 16 JANUARY 2027',
      startElevationM: startElev,
      finishElevationM: finishElev,
      verticalDropM: drop,
      courseLengthM: lengthM,
      gatesCount: gatesTotal,
      turningGates,
      gradients: {
        max: Math.round(cObj.maxGradientPct ?? terrain?.maxGradePct ?? 52),
        min: Math.round(cObj.minGradientPct ?? terrain?.minGradePct ?? 8),
        avg: Math.round(cObj.avgGradientPct ?? terrain?.avgGradePct ?? 31),
      },
      setter,
      landmarks,
      weather: { startTempC: startTemp, finishTempC: finishTemp },
    });
  }

  _syncCourseBackground(runNumber = this.getActiveRunNumber()) {
    const runObj = this.getActiveRunObj(runNumber);
    if (!runObj?.terrain || !runObj?.coursePlan) return;
    this.courseSvg.setCourse({
      terrain: runObj.terrain,
      coursePlan: runObj.coursePlan,
      discipline: this.state.discipline,
      splits: runObj.splits || [],
    });
    this.courseSvg.resetRun();
    this._captureBaseViewBox();
  }

  _captureBaseViewBox() {
    const svg = this.courseSvg?.svg;
    if (!svg) return;
    const raw = (svg.getAttribute('viewBox') || '').trim().split(/\s+/).map(Number);
    if (raw.length === 4 && raw.every(Number.isFinite)) {
      this._baseViewBox = { x: raw[0], y: raw[1], w: raw[2], h: raw[3] };
      this._camBox = { ...this._baseViewBox };
    }
  }

  _updateFollowCamera(currentPos, snap = false) {
    if (!currentPos) return;
    this._lastCamPos = currentPos;
    if (this.camMode !== 'follow' || !this._baseViewBox || !this.courseSvg?.svg || !this.courseSvg?.proj) {
      return;
    }

    const b = this._baseViewBox;
    const pt = this.courseSvg.proj(currentPos.x, currentPos.y);
    const vpW = Math.max(1, this.courseViewport.clientWidth);
    const vpH = Math.max(1, this.courseViewport.clientHeight);
    const aspect = vpW / vpH;

    // Size viewBox directly to skierDot radius so the skier renders at ~20px diameter (⚪)
    const dotR = parseFloat(this.courseSvg.skierDot?.getAttribute('r')) || 5.5;
    const targetDotDiameterPx = 20;
    const svgUnitsPerPx = (dotR * 2) / targetDotDiameterPx;

    let targetH = clamp(vpH * svgUnitsPerPx, Math.min(85, b.h * 0.10), b.h * 0.34);
    let targetW = targetH * aspect;

    // Center horizontally on skier and lead down-course so oncoming gates rush cleanly into frame
    const targetX = pt.px - targetW * 0.50;
    const targetY = pt.py - targetH * 0.38;

    if (snap || !this._camBox) {
      this._camBox = { x: targetX, y: targetY, w: targetW, h: targetH };
    } else {
      const k = 0.14;
      this._camBox.x = lerp(this._camBox.x, targetX, k);
      this._camBox.y = lerp(this._camBox.y, targetY, k);
      this._camBox.w = lerp(this._camBox.w, targetW, k);
      this._camBox.h = lerp(this._camBox.h, targetH, k);
    }

    const c = this._camBox;
    this.courseSvg.svg.setAttribute('preserveAspectRatio', 'xMidYMid slice');
    this.courseSvg.svg.setAttribute(
      'viewBox',
      `${c.x.toFixed(1)} ${c.y.toFixed(1)} ${c.w.toFixed(1)} ${c.h.toFixed(1)}`
    );
  }

  _resetCameraFullCourse() {
    if (!this._baseViewBox || !this.courseSvg?.svg) return;
    const b = this._baseViewBox;
    this._camBox = { ...b };
    this.courseSvg.svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    this.courseSvg.svg.setAttribute('viewBox', `${b.x} ${b.y} ${b.w} ${b.h}`);
  }

  // --- Skier Metadata Builders ---

  _buildSkierMeta(entry, runNumber) {
    const comp = this.state?.competitors?.get(entry.athleteId);
    const ath = comp?.athlete || {};
    const disc = this.state.discipline;

    const starts = ath.career?.starts ?? ath.stats?.starts ?? (40 + ((Number((entry.bibNumber ?? entry.run1Bib ?? 1)) || 1) * 7) % 160);
    const victories = ath.career?.victories ?? ath.stats?.wins ?? ((entry.bibNumber ?? entry.run1Bib ?? 1) <= 7 ? (9 - (entry.bibNumber ?? entry.run1Bib ?? 1)) : 0);
    const winRatio = starts > 0 ? (victories / starts) * 100 : 0;
    const age = ath.age ?? (ath.birthYear ? (2026 - ath.birthYear) : (22 + ((Number((entry.bibNumber ?? entry.run1Bib ?? 1)) || 1) % 10)));

    const wcslPts = ath.fis?.wcslPoints?.[disc] ?? ath.wcslPoints?.[disc] ?? 0;
    const factoids = [];
    if (wcslPts > 0) {
      factoids.push(`${Math.round(wcslPts)} ${disc} WORLD CUP START LIST POINTS`);
    } else {
      factoids.push(`${this.meta.tier || 'WC'} ${disc} BIB ${(entry.bibNumber ?? entry.run1Bib ?? 1)} STARTER`);
    }
    if (victories > 0) {
      factoids.push(`${victories} CAREER WORLD CUP ${victories === 1 ? 'VICTORY' : 'VICTORIES'}`);
    } else {
      factoids.push(`SEEKING FIRST ${this.meta.venueName || 'WORLD CUP'} PODIUM`);
    }

    // Run 2 specific context
    let run1Rank = null;
    let run1TimeSec = 0;
    let gapToRun1Leader = 0;
    let advAtStart = null;
    let hasClubhouseLeader = false;

    if (runNumber === 2) {
      const r1List = this.state.run1?.results || [];
      const r1Ranked = assignTieRanks(
        r1List.filter((x) => x.status === 'FINISHED' && Number.isFinite(x.timeSec)),
        'timeSec'
      );
      const r1Me = r1Ranked.find((x) => x.athleteId === entry.athleteId);
      const r1Lead = r1Ranked[0];

      run1Rank = r1Me?.rank ?? null;
      run1TimeSec = r1Me?.timeSec ?? 0;
      gapToRun1Leader = (r1Me && r1Lead) ? (r1Me.timeSec - r1Lead.timeSec) : 0;

      const r2Stand = this.getSortedStandings(2);
      if (r2Stand.leader) {
        hasClubhouseLeader = true;
        const r1ClubLead = r1Ranked.find((x) => x.athleteId === r2Stand.leader.athleteId);
        if (r1Me && r1ClubLead) {
          advAtStart = r1Me.timeSec - r1ClubLead.timeSec;
        }
      }
    }

    return {
      athleteId: entry.athleteId,
      bibNumber: (entry.bibNumber ?? entry.run1Bib ?? 1),
      name: comp?.name || ath.name || entry.name || `BIB ${(entry.bibNumber ?? entry.run1Bib ?? 1)}`,
      country: comp?.country || ath.country || entry.country || 'FIS',
      age,
      starts,
      victories,
      winRatio,
      factoids,
      run1Rank,
      run1TimeSec,
      gapToRun1Leader,
      advAtStart,
      hasClubhouseLeader,
      isDisciplineLeader: (entry.bibNumber ?? entry.run1Bib ?? 1) === 1,
    };
  }

  // --- Choreographed Per-Bib Flow (State 3 -> Tactics -> State 4 -> State 5 -> State 6) ---

  async advanceToNextBib() {
    if (!this.state) return;
    const runNum = this.getActiveRunNumber();
    const nextEntry = this.getNextStartEntry(runNum);
    if (!nextEntry) {
      this.handleEndOfRunTransition();
      return;
    }

    const st = this.getSortedStandings(runNum);
    const skierMeta = this._buildSkierMeta(nextEntry, runNum);

    // State 3: Between-Bibs (Standings Top 3 + Next Up Stats)
    this._resetCameraFullCourse();
    this.overlay.showBetweenBibs({
      standings: st.finished,
      nextUp: skierMeta,
    });

    // If Player's own bib -> pause in Start House for Pre-Run Tactics
    if (nextEntry.athleteId === this.state.playerAthleteId) {
      const { tactic } = await this.overlay.showPlayerTactics(skierMeta);
      this.playerTacticId = tactic || 'balanced';
      this._enterStartGateAndRun(nextEntry, skierMeta, runNum, st.leader);
      return;
    }

    this._scheduleSeq(() => {
      this._enterStartGateAndRun(nextEntry, skierMeta, runNum, st.leader);
    }, 2800);
  }

  _enterStartGateAndRun(entry, skierMeta, runNum, priorLeader) {
    // State 4: Clean Viewport + Start Gate Lower-Third (NO LONGINES plate)
    this.overlay.showStartGate(skierMeta);
    try { audioHaptics.playStartCountdown(); } catch (_) {}

    this._scheduleSeq(() => {
      if (runNum === 2) stepRun2Next(this.state, { count: 1, playerConfig: this.getPlayerConfig() });
      else stepRun1Next(this.state, { count: 1, playerConfig: this.getPlayerConfig() });

      this.launchReplayById(entry.athleteId, runNum, false, priorLeader, skierMeta);
    }, 2000);
  }

  launchReplayById(athleteId, runNumber, isInstantReplay = false, overrideRefLeader = null, skierMeta = null) {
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
    let refCumSplits = null;
    let refLegs = null;
    let refTrapSpeed = null;

    if (refLeader && refLeader.athleteId !== athleteId) {
      try {
        leaderReplay = replayRunFromState(this.state, {
          athleteId: refLeader.athleteId,
          runNumber,
          traceHz: 5,
        });
        refCumSplits = extractFourSectorTimes(leaderReplay.simResult);
        refLegs = toIndividualLegs(refCumSplits);
        refTrapSpeed = extractSpeedTrapSample(leaderReplay.simResult).speedKmh;
      } catch (_) {
        leaderReplay = null;
      }
    }

    let advAtStart = 0;
    let run1TimeSec = 0;
    if (runNumber === 2) {
      const r1Rec = this.state.run1?.results?.find((r) => r.athleteId === athleteId);
      run1TimeSec = Number.isFinite(r1Rec?.timeSec) ? r1Rec.timeSec : 0;
      if (refLeader) {
        const r1Lead = this.state.run1?.results?.find((r) => r.athleteId === refLeader.athleteId);
        if (Number.isFinite(r1Rec?.timeSec) && Number.isFinite(r1Lead?.timeSec)) {
          advAtStart = r1Rec.timeSec - r1Lead.timeSec;
        }
      }
    }

    this.courseSvg.setCourse({
      terrain: replay.terrain,
      coursePlan: replay.coursePlan,
      discipline: this.state.discipline,
      splits: replay.simResult?.splits || [],
    });
    this.courseSvg.resetRun();
    this._captureBaseViewBox();

    const sim = replay.simResult;
    const cumFour = extractFourSectorTimes(sim);
    const legsFour = toIndividualLegs(cumFour);
    const trapSample = extractSpeedTrapSample(sim);
    const trace = sim.trace || [];
    const totalDist = trace.length ? trace[trace.length - 1].s : 1000;
    const totalGates = replay.coursePlan?.gates?.length || (isSpeedDiscipline(this.state.discipline) ? 38 : 58);

    this.activeRun = {
      record,
      skierMeta: skierMeta || this._buildSkierMeta({ athleteId, bibNumber: record.bibNumber, name: record.name, country: record.country }, runNumber),
      replay,
      refLeader,
      leaderReplay,
      runNumber,
      run1TimeSec,
      advAtStart,
      isInstantReplay,
      cumFour,
      legsFour,
      refCumSplits,
      refLegs,
      trapSample,
      refTrapSpeed,
      trapFired: false,
      totalDist,
      totalGates,
      clockSec: 0,
      durationSec: trace.length ? trace[trace.length - 1].t : (sim.timeSec || 45),
      firedSplits: new Set(),
      firedEvents: new Set(),
      trailPts: [],
      lastTrailS: -1,
      finished: false,
    };

    // State 5: Active Run Live Graphics (Clean Viewport + Zoomed Follow-Cam)
    this.overlay.startActiveRun({
      bibNumber: record.bibNumber,
      name: record.name,
      country: record.country,
      run1TimeSec,
      totalGates,
    });

    if (trace.length) {
      this._updateFollowCamera(trace[0], true);
    }

    this.isPaused = false;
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

    // Live ghost & trail coloring
    let liveDelta = null;
    let ghostPos = null;
    if (ar.leaderReplay?.simResult?.trace?.length) {
      const leadTrace = ar.leaderReplay.simResult.trace;
      const leadTimeAtS = interpolateTimeAtDistance(leadTrace, cur.s);
      if (leadTimeAtS !== null) {
        liveDelta = (t - leadTimeAtS) + ar.advAtStart;
      }
      const ghostClock = clamp(t + ar.advAtStart, 0, leadTrace[leadTrace.length - 1].t);
      ghostPos = interpolateTraceAtTime(leadTrace, ghostClock);
    }

    const isAhead = liveDelta === null ? null : liveDelta <= 0.004;
    const trailColor = isAhead === null ? '#0072CE' : (isAhead ? '#00B853' : '#E11D48');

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
    this._updateFollowCamera(cur, false);

    // Approaching Target Time Chip (~2.2s before next S1-S3 beam)
    let approachingTargetSec = null;
    if (ar.refCumSplits) {
      for (let i = 0; i < 3; i++) {
        if (!ar.firedSplits.has(i)) {
          const timeToBeam = ar.cumFour[i] - t;
          if (timeToBeam <= 2.2 && timeToBeam > 0) {
            approachingTargetSec = ar.runNumber === 2
              ? (ar.run1TimeSec - ar.advAtStart + ar.refCumSplits[i])
              : ar.refCumSplits[i];
          }
          break;
        }
      }
    }

    const progress = clamp(cur.s / Math.max(1, ar.totalDist), 0, 1);
    const currentGate = Math.max(1, Math.min(ar.totalGates, Math.ceil(progress * ar.totalGates)));

    this.overlay.updateLiveFrame({
      elapsedSec: t,
      progress,
      currentGate,
      approachingTargetSec,
    });

    // Sector Splits S1–S3 (Individual Leg Delta on Spline, Cumulative Delta on Bottom Chyron)
    for (let i = 0; i < 3; i++) {
      const splitTime = ar.cumFour[i];
      if (!ar.firedSplits.has(i) && t >= splitTime && (!isDnf || t < ar.durationSec - 0.1)) {
        ar.firedSplits.add(i);

        const legTime = ar.legsFour[i];
        const legDeltaSec = ar.refLegs ? (legTime - ar.refLegs[i]) : 0;
        const cumDeltaSec = ar.refCumSplits
          ? ((splitTime - ar.refCumSplits[i]) + ar.advAtStart)
          : 0;

        // Check if fastest individual leg so far -> BEST badge
        const priorLegs = this.sectorHistoryByRun[ar.runNumber] || [];
        const isBestLeg = priorLegs.every((entry) => legTime <= entry.legs[i] + 0.001);

        const shownSplitClock = ar.run1TimeSec + splitTime;
        const targetTimeSec = ar.refCumSplits
          ? (ar.runNumber === 2 ? (ar.run1TimeSec - ar.advAtStart + ar.refCumSplits[i]) : ar.refCumSplits[i])
          : null;

        this.overlay.triggerSectorSplit({
          sectorIndex: i + 1,
          legDeltaSec,
          cumDeltaSec,
          splitTimeSec: shownSplitClock,
          targetTimeSec,
          isBestLeg,
        });

        try { audioHaptics.playSectorBeam(cumDeltaSec <= 0.004); } catch (_) {}
      }
    }

    // Speed Trap (DH / SG ONLY — strictly skipped in GS / SL)
    if (isSpeedDiscipline(this.state.discipline) && !ar.trapFired && t >= ar.trapSample.t && !reachedEnd) {
      ar.trapFired = true;
      const spd = ar.trapSample.speedKmh;
      const deltaKmh = ar.refTrapSpeed !== null ? (spd - ar.refTrapSpeed) : 0;

      if (!ar.isInstantReplay) {
        this.speedTrapHistory = this.speedTrapHistory.filter((x) => x.athleteId !== ar.record.athleteId);
        this.speedTrapHistory.push({
          athleteId: ar.record.athleteId,
          name: ar.record.name,
          country: ar.record.country,
          speedKmh: spd,
        });
        this.speedTrapHistory.sort((a, b) => b.speedKmh - a.speedKmh);
      }

      this.overlay.triggerSpeedTrap({
        speedKmh: spd,
        deltaKmh,
        topSpeeds: this.speedTrapHistory.slice(0, 3),
      });
    }

    // Mid-Run Events (JUMP / WIDE LINE / EDGE SLIP)
    const events = sim.events || [];
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (!ar.firedEvents.has(i) && t >= ev.t) {
        ar.firedEvents.add(i);
        this.overlay.triggerRunEvent(ev.label || 'EVENT');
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
      this.overlay.triggerDnf(sim.dnf?.reason || 'DID NOT FINISH');
      if (!snapped) try { audioHaptics.playDnf(); } catch (_) {}

      if (!snapped && !ar.isInstantReplay && !this.isPaused) {
        this._scheduleSeq(() => this.advanceToNextBib(), 2600);
      }
      return;
    }

    // Record completed skier's 4 individual sector leg durations for true sector rankings
    const hist = this.sectorHistoryByRun[ar.runNumber];
    if (!ar.isInstantReplay) {
      const existingIdx = hist.findIndex((x) => x.athleteId === ar.record.athleteId);
      const entry = {
        athleteId: ar.record.athleteId,
        legs: ar.legsFour,
        legTotal: ar.cumFour[3],
      };
      if (existingIdx >= 0) hist[existingIdx] = entry;
      else hist.push(entry);
    }

    const st = this.getSortedStandings(ar.runNumber);
    const myRow = st.finished.find((r) => r.athleteId === ar.record.athleteId);
    const isNewLeader = myRow?.rank === 1;

    // Exact 4-sector matrix (individual deltas vs prior leader + true sector rank 1..N)
    const sectors = [0, 1, 2, 3].map((i) => {
      const legVal = ar.legsFour[i];
      const deltaSec = ar.refLegs ? (legVal - ar.refLegs[i]) : 0;
      const rank = hist.filter((x) => x.legs[i] < legVal - 0.001).length + 1;
      return { deltaSec, rank };
    });

    // Final delta: if new leader, show negative margin over previous leader (or 0.00 for Bib 1)
    let finalDeltaSec = 0;
    if (ar.refCumSplits) {
      finalDeltaSec = (ar.cumFour[3] - ar.refCumSplits[3]) + ar.advAtStart;
    } else if (myRow && !isNewLeader) {
      finalDeltaSec = myRow.diff;
    }

    const run2LegRank = ar.runNumber === 2
      ? (hist.filter((x) => x.legTotal < ar.cumFour[3] - 0.001).length + 1)
      : null;

    if (!snapped) try { audioHaptics.playFinish(isNewLeader); } catch (_) {}

    // State 6: Finish Corral Matrix + Delayed Contextual Pop-In Standings
    this.overlay.showFinishCorral({
      skier: {
        bibNumber: ar.record.bibNumber,
        name: ar.record.name,
        country: ar.record.country,
        provisionalRank: myRow?.rank ?? 1,
        finalDeltaSec,
        run2LegRank,
        sectors,
      },
      standings: st.finished,
      standingsDelayMs: 1100,
    });

    if (!snapped && !ar.isInstantReplay && !this.isPaused) {
      this._scheduleSeq(() => this.advanceToNextBib(), 4800);
    }
  }

  // --- Drawer Actions: Skip to My Bib / Sim Rest / End-of-Run / Results / Podium ---

  handleSkipToPlayer() {
    if (!this.state) return;
    this.stopAllTimers();
    this.activeRun = null;

    const runNum = this.getActiveRunNumber();
    let safety = 120;
    while (safety-- > 0) {
      const next = this.getNextStartEntry(runNum);
      if (!next) {
        this.handleEndOfRunTransition();
        return;
      }
      if (next.athleteId === this.state.playerAthleteId) {
        this.advanceToNextBib();
        return;
      }
      if (runNum === 2) stepRun2Next(this.state, { count: 1, playerConfig: this.getPlayerConfig() });
      else stepRun1Next(this.state, { count: 1, playerConfig: this.getPlayerConfig() });
      this._ingestSilentResult(next.athleteId, runNum);
    }
  }

  handleSimRestOfRun() {
    if (!this.state) return;
    this.stopAllTimers();
    this.activeRun = null;

    const runNum = this.getActiveRunNumber();
    let safety = 120;
    while (safety-- > 0) {
      const next = this.getNextStartEntry(runNum);
      if (!next) break;
      if (runNum === 2) stepRun2Next(this.state, { count: 1, playerConfig: this.getPlayerConfig() });
      else stepRun1Next(this.state, { count: 1, playerConfig: this.getPlayerConfig() });
      this._ingestSilentResult(next.athleteId, runNum);
    }
    this.handleEndOfRunTransition();
  }

  _ingestSilentResult(athleteId, runNumber) {
    try {
      const replay = replayRunFromState(this.state, { athleteId, runNumber, traceHz: 2 });
      const sim = replay?.simResult;
      if (!sim || sim.status !== 'FINISHED') return;
      const cumFour = extractFourSectorTimes(sim);
      const legs = toIndividualLegs(cumFour);
      const hist = this.sectorHistoryByRun[runNumber];
      if (!hist.some((x) => x.athleteId === athleteId)) {
        hist.push({ athleteId, legs, legTotal: cumFour[3] });
      }
      if (isSpeedDiscipline(this.state.discipline)) {
        const rec = (this.getActiveRunObj(runNumber)?.results || []).find((r) => r.athleteId === athleteId);
        const trap = extractSpeedTrapSample(sim);
        if (rec && trap.speedKmh > 0) {
          this.speedTrapHistory.push({ athleteId, name: rec.name, country: rec.country, speedKmh: trap.speedKmh });
          this.speedTrapHistory.sort((a, b) => b.speedKmh - a.speedKmh);
        }
      }
    } catch (_) {}
  }

  handleEndOfRunTransition() {
    this.stopAllTimers();
    this._resetCameraFullCourse();

    const runNum = this.getActiveRunNumber();
    const st = this.getSortedStandings(runNum);
    const resultsList = st.finished.map((r) => ({
      ...r,
      isDisciplineLeader: r.bibNumber === 1,
    }));

    // State 7A: Official Results 10-Row Sheet
    this.overlay.showOfficialResults(resultsList, 0);

    const needsRun2 = !isSpeedDiscipline(this.state.discipline) && runNum === 1;
    if (needsRun2) {
      this._scheduleSeq(() => {
        prepareRun2(this.state);
        this.sectorHistoryByRun[2] = [];
        this._syncCourseBackground(2);
        this._syncOverlayRaceContext(2);
        // Authentic Run 2 Intro Slate -> Run 2 Start Order
        this.overlay.showIntroSlate();
        this._scheduleSeq(() => this.advanceToNextBib(), 3000);
      }, 5500);
      return;
    }

    // Final Results -> Podium Lower-Third (2nd Left, 1st Center Elevated, 3rd Right)
    this._scheduleSeq(() => {
      try { finalizeRaceWeekend(this.state); } catch (_) {}
      this.overlay.showPodium(resultsList.slice(0, 3));
    }, 6000);
  }

  // --- Drawer Modals ---

  openInspectorModal() {
    if (!this.state) return;
    const runNum = this.getActiveRunNumber();
    const st = this.getSortedStandings(runNum);
    const titleEl = this.inspectorBackdrop.querySelector('[data-role="insp-title"]');
    const listEl = this.inspectorBackdrop.querySelector('[data-role="insp-list"]');
    if (titleEl) {
      titleEl.textContent = `${this.meta.venueName || 'RACE'} — RUN ${runNum} STANDINGS & REPLAY`;
    }

    if (!st.rows.length) {
      listEl.innerHTML = '<div class="fis-spec-label" style="padding:12px 4px;">NO FINISHERS YET — TAP TO WATCH LIVE RUN</div>';
    } else {
      listEl.innerHTML = st.rows.map((r) => {
        const timeStr = r.isFin
          ? (r.rank === 1 ? formatOfficialTime(r.displayTime) : formatTimeDelta(r.diff))
          : 'DNF';
        return `
          <div class="fis-inspector-row">
            <span class="fis-res-rank">${r.rank}</span>
            <span class="fis-bib-box">${r.bibNumber}</span>
            <span class="fis-res-name"><span class="fis-res-name-last">${r.name}</span></span>
            <span class="fis-res-ioc">${r.country}</span>
            <span class="fis-res-time fis-num">${timeStr}</span>
            <button type="button" class="fis-page-btn" data-replay-aid="${r.athleteId}" data-replay-run="${runNum}">REPLAY</button>
          </div>
        `;
      }).join('');
    }
    this.inspectorBackdrop.classList.add('is-open');
  }

  openVenueSwitcherModal() {
    const sexSel = this.switcherBackdrop.querySelector('#sw-sex');
    const discSel = this.switcherBackdrop.querySelector('#sw-disc');
    const tierSel = this.switcherBackdrop.querySelector('#sw-tier');
    if (sexSel) sexSel.value = this.meta.sexCode || 'W';
    if (discSel) discSel.value = this.state?.discipline || 'SG';
    if (tierSel) tierSel.value = this.meta.tier || 'WC';
    this._populateVenueSelect(discSel.value, this.meta.venueId);
    this.switcherBackdrop.classList.add('is-open');
  }
}
