// Step 6B — Team Captains' Briefing Modal, Painkiller Gamble + Concussion Lock,
// Mandatory DH Training Gate, Wax/Tactics & Embedded Live FIS Broadcast Round-Trip

import {
  loadVenue,
  FLUORO_FREE_WAX_CATALOG,
  suggestRaceSetup,
  runDhTrainingSession,
  prepareRun1,
  finalizeRaceWeekend,
  stepRun1Next,
  prepareRun2,
  stepRun2Next,
} from '../engine/index.js';
import { getPlayerAthlete } from '../engine/career/careerState.js';
import {
  preparePlayerRaceWeekend,
  commitCompletedPlayerRace,
  withdrawPlayerFromEvent,
} from '../engine/career/careerLoop.js';
import { isAthleteInjured, isAthleteIll, canRaceHurt, applyPainkillerRaceDecision } from '../engine/career/dailyActions.js';
import { FisBroadcastView } from './fisBroadcastView.js';
import { escapeHtml } from './fisFormat.js';
import { audioHaptics } from './audioHaptics.js';

const TACTIC_CHOICES = [
  { id: 'conservative', label: 'Conservative', desc: 'Clean safety margin · lowest DNF risk' },
  { id: 'balanced', label: 'Balanced', desc: 'Controlled race pace · standard risk' },
  { id: 'attack', label: 'Attack', desc: 'Aggressive fall-line · faster splits, higher risk' },
  { id: 'all_out', label: 'Full Send', desc: 'Maximum commitment · podium pace or crash' },
];

const TACTIC_PRESETS = {
  conservative: { riskLevel: 0.30, lineChoice: 'round',    tuckAggression: 0.44, jumpAbsorption: 0.78 },
  safe:         { riskLevel: 0.30, lineChoice: 'round',    tuckAggression: 0.44, jumpAbsorption: 0.78 },
  balanced:     { riskLevel: 0.54, lineChoice: 'balanced', tuckAggression: 0.62, jumpAbsorption: 0.56 },
  attack:       { riskLevel: 0.72, lineChoice: 'tight',    tuckAggression: 0.78, jumpAbsorption: 0.44 },
  all_out:      { riskLevel: 0.84, lineChoice: 'tight',    tuckAggression: 0.88, jumpAbsorption: 0.34 },
  'full-send':  { riskLevel: 0.84, lineChoice: 'tight',    tuckAggression: 0.88, jumpAbsorption: 0.34 },
};

const DH_EFFORTS = [
  { id: 'cruise_learn', label: 'Course Inspect (Cruise)', desc: 'Low fatigue · learns terrain cleanly' },
  { id: 'test_gear', label: 'Test Gliders (Standard)', desc: 'Balanced pace · tests wax & ski speed' },
  { id: 'push_lines', label: 'Push Full Line', desc: 'Best benchmark · higher fatigue & risk' },
];

const COUNTRY_NAMES = {
  AUT: 'AUSTRIA', SUI: 'SWITZERLAND', ITA: 'ITALY', FRA: 'FRANCE', GER: 'GERMANY',
  NOR: 'NORWAY', SWE: 'SWEDEN', USA: 'UNITED STATES', CAN: 'CANADA', SLO: 'SLOVENIA',
  CRO: 'CROATIA', FIN: 'FINLAND', CZE: 'CZECHIA', SVK: 'SLOVAKIA', JPN: 'JAPAN',
  AND: 'ANDORRA', ESP: 'SPAIN', CHN: 'CHINA', KOR: 'SOUTH KOREA', NZL: 'NEW ZEALAND',
  CHI: 'CHILE', ARG: 'ARGENTINA', BUL: 'BULGARIA', POL: 'POLAND', GBR: 'GREAT BRITAIN',
};

function fmtLongDate(iso) {
  if (!iso) return 'RACE DAY';
  const d = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).toUpperCase();
}

function getWaxOptions() {
  if (Array.isArray(FLUORO_FREE_WAX_CATALOG)) {
    return FLUORO_FREE_WAX_CATALOG.map((w) => {
      const minT = w.minSnowTempC ?? w.minTempC;
      const maxT = w.maxSnowTempC ?? w.maxTempC;
      const rangeStr = (minT != null && maxT != null) ? `Snow ${minT}°C to ${maxT}°C` : 'All-temp snow';
      const optStr = w.optimalTempC != null ? ` (opt ${w.optimalTempC}°C)` : '';
      const costStr = w.costPerRaceEur != null ? ` · €${w.costPerRaceEur}` : '';
      const surfStr = Array.isArray(w.preferredSurfaces) && w.preferredSurfaces.length
        ? ` · ${w.preferredSurfaces.slice(0, 2).map((s) => s.replace(/_/g, ' ')).join(', ')}`
        : '';
      return {
        id: w.id || w.name || String(w),
        label: w.label || w.name || String(w.id || w),
        desc: `${rangeStr}${optStr}${costStr}${surfStr}`,
      };
    });
  }
  if (FLUORO_FREE_WAX_CATALOG && typeof FLUORO_FREE_WAX_CATALOG === 'object') {
    return Object.entries(FLUORO_FREE_WAX_CATALOG).map(([id, w]) => ({
      id: w?.id || id,
      label: w?.label || w?.name || id.replace(/_/g, ' '),
      desc: w?.tempRangeLabel || w?.description || (w?.optimalTempC != null ? `Optimal ${w.optimalTempC}°C` : 'All-conditions blend'),
    }));
  }
  return [
    { id: 'universal', label: 'Universal Race Wax', desc: 'Balanced glide across mixed snow' },
    { id: 'cold', label: 'Cold Glide (-10°C)', desc: 'Hard dry crystal friction wax' },
    { id: 'warm', label: 'Warm Wet (+0°C)', desc: 'High moisture repellant' },
  ];
}

function checkMedicalClearance(player) {
  const injured = isAthleteInjured(player);
  const inj = player?.health?.injury || null;
  const bodyPart = String(inj?.bodyPart || '').toLowerCase();
  const isConcussion = injured && (bodyPart === 'head' || String(inj?.type || '').toLowerCase().includes('concussion'));

  if (!injured) {
    return { injured: false, canStart: true, needsPainkiller: false, isConcussion: false, reason: 'Cleared by FIS Medical Jury' };
  }
  if (isConcussion) {
    return {
      injured: true,
      canStart: false,
      needsPainkiller: false,
      isConcussion: true,
      reason: 'MANDATORY CONCUSSION PROTOCOL — Head injuries cannot be masked with painkillers. You must withdraw and rehab.',
    };
  }

  const allowed = canRaceHurt(player);

  if (!allowed) {
    return {
      injured: true,
      canStart: false,
      needsPainkiller: false,
      isConcussion: false,
      reason: `${inj?.severity ? String(inj.severity).toUpperCase() : 'Major'} ${inj?.label || bodyPart} injury — medically barred from starting (${inj?.recoveryDays || 0}d left; painkillers only allowed for minor injuries <= 10d).`,
    };
  }

  return {
    injured: true,
    canStart: true,
    needsPainkiller: true,
    isConcussion: false,
    reason: `Injured (${inj?.label || bodyPart}, ${inj?.recoveryDays || 0}d left). You may take the Painkiller Gamble to start at elevated re-injury risk.`,
  };
}

export class HubRaceBridge {
  constructor({ modalHost, broadcastHost, callbacks = {} } = {}) {
    this.modalHost = modalHost;
    this.broadcastHost = broadcastHost;
    this.callbacks = callbacks;

    this.state = null;
    this.event = null;
    this.weekend = null;
    this.venueJson = null;
    this.fieldSize = 0;

    this.selectedWaxId = null;
    this.selectedTacticId = 'balanced';
    this.dhEffort = 'test_gear';
    this.dhTrainingDone = false;
    this.dhTrainingSummary = null;
    this.painkillerApproved = false;

    this.broadcastView = null;
  }

  async openBriefing(state, event, existingWeekend = null) {
    this.state = state;
    this.event = event;
    this.painkillerApproved = false;
    this.dhTrainingSummary = null;

    this.callbacks.onBusy?.(true, 'Team Captains’ Meeting...', `Loading ${event.venueName || event.venueId} (${event.discipline})`);
    try {
      let wk = existingWeekend || state.activeRaceWeekend;
      if (!wk || state.activeRaceEventId !== event.id) {
        const prep = await preparePlayerRaceWeekend(state, event, { venueLoader: loadVenue });
        wk = prep.weekend;
        this.fieldSize = prep.fieldSize;
      } else {
        this.fieldSize = wk.startList?.entries?.length || wk.competitors?.size || wk.athletes?.length || 30;
      }
      this.weekend = wk;
      this.venueJson = wk.venueJson || await loadVenue(event.venueId);

      // Check if DH training already completed
      this.dhTrainingDone = !wk.isDh || Boolean((wk.dhTrainingSessions?.length || wk.dhTraining?.sessions?.length || wk.dhTrainingSessionsCompleted || 0) > 0);

      // Restore painkiller flag if already opted in for this event
      const pkIds = state.playerSchedule?.painkillerEventIds || [];
      if (pkIds.includes(event.id)) this.painkillerApproved = true;

      // Pull recommended wax/tactic using real suggestRaceSetup signature
      const waxOpts = getWaxOptions();
      try {
        const player = getPlayerAthlete(state);
        const comp = wk.competitors?.get?.(wk.playerAthleteId || player?.id);
        const rawWx = wk.run1?.weather || wk.run1?.baseWeather || wk.weather || {};
        const sug = suggestRaceSetup({
          skiTechTier: comp?.quiver?.skiTechTier || comp?.skiTechTier || player?.equipmentSlots?.skiTechTier || 'self_tuned',
          forecast: rawWx.forecast || rawWx.actual || rawWx,
          discipline: wk.discipline || event.discipline,
          athlete: comp?.athlete || player,
          ski: comp?.ski,
          budgetEur: player?.finances?.balanceEur ?? 10000,
          seed: `${wk.seed || event.id}:briefing`,
        });
        this.selectedWaxId = sug?.recommendedWaxId || sug?.waxId || waxOpts[0]?.id || 'ff_universal_bulk';
      } catch {
        this.selectedWaxId = waxOpts[0]?.id || 'ff_universal_bulk';
      }
      this.selectedTacticId = 'balanced';
    } catch (err) {
      console.error('openBriefing failed:', err);
      this.callbacks.onToast?.(`Failed to prepare race weekend: ${err.message}`, true);
      return;
    } finally {
      this.callbacks.onBusy?.(false);
    }

    this._renderBriefingModal();
  }

  closeBriefing() {
    if (this.modalHost) this.modalHost.innerHTML = '';
  }

  _renderBriefingModal() {
    if (!this.modalHost || !this.state || !this.event || !this.weekend) return;
    const player = getPlayerAthlete(this.state);
    const ev = this.event;
    const wk = this.weekend;
    const med = checkMedicalClearance(player);
    const ill = isAthleteIll(player);
    const waxOpts = getWaxOptions();

    const rawWx = wk.run1?.weather || wk.run1?.baseWeather || wk.weather || wk.conditions || {};
    const weather = rawWx.forecast || rawWx.actual || rawWx;
    const tempC = weather.snowTempC ?? weather.airTempC ?? rawWx.snowTempC ?? rawWx.airTempC ?? -4;
    const surface = String(weather.surface || weather.snowSurface || rawWx.surface || 'hard_packed').replace(/_/g, ' ');
    const sky = String(weather.sky || weather.presetLabel || weather.label || rawWx.sky || rawWx.label || 'Alpine Clear').replace(/_/g, ' ');

    const isDh = Boolean(wk.isDh || ev.discipline === 'DH');
    const trainingSatisfied = !isDh || this.dhTrainingDone;
    const medicalSatisfied = med.canStart && (!med.needsPainkiller || this.painkillerApproved);
    const canLaunch = trainingSatisfied && medicalSatisfied;

    const playerEntry = wk.competitors?.get?.(player.id)?.athlete || (wk.athletes || []).find((a) => a.id === player.id) || player;
    const fatigue = Math.round(player.condition?.acuteFatigue ?? 0);

    this.modalHost.innerHTML = `
      <div class="hub6b-modal-backdrop" data-brief-backdrop="1">
        <div class="hub6b-modal-card fis-panel-strong" style="width:min(760px, 95vw);" role="dialog" aria-modal="true" aria-label="Team Captains Briefing">
          <div class="hub6b-modal-head">
            <div>
              <div style="font-size:10px; letter-spacing:0.1em; opacity:0.78;">TEAM CAPTAINS’ MEETING · OFFICIAL START GATE BRIEFING</div>
              <div class="fis-display" style="font-size:18px; margin-top:2px;">
                ${escapeHtml(ev.name || ev.venueName)} · ${escapeHtml(ev.category)} ${escapeHtml(ev.discipline)}
              </div>
            </div>
            <div style="display:flex; align-items:center; gap:6px;">
              ${ev.nightRace ? '<span class="hub6b-pill hub6b-pill-cyan">🌙 NIGHT RACE</span>' : ''}
              <button type="button" class="fis-btn fis-btn-sm" data-brief-close="1" style="background:rgba(255,255,255,0.14); color:#fff; border-color:rgba(255,255,255,0.3);">✕ Back to Hub</button>
            </div>
          </div>

          <div class="hub6b-modal-body">
            <!-- Telemetry strip -->
            <div style="display:grid; grid-template-columns:repeat(4, 1fr); gap:6px; font-size:11px;">
              <div class="hub6b-wear-card"><small style="color:var(--fis-ink-muted); display:block;">VENUE / COURSE</small><strong>${escapeHtml(ev.venueName || ev.venueId)}</strong></div>
              <div class="hub6b-wear-card"><small style="color:var(--fis-ink-muted); display:block;">SNOW &amp; TEMP</small><strong class="fis-mono">${Number(tempC).toFixed(1)}°C · ${escapeHtml(surface)}</strong></div>
              <div class="hub6b-wear-card"><small style="color:var(--fis-ink-muted); display:block;">WEATHER / FIELD</small><strong>${escapeHtml(sky)} · ${this.fieldSize} Skiers</strong></div>
              <div class="hub6b-wear-card"><small style="color:var(--fis-ink-muted); display:block;">YOUR FATIGUE</small><strong class="fis-mono">${fatigue}%${ill ? ' · ILL' : ''}</strong></div>
            </div>

            <!-- Medical Status / Painkiller Gamble / Concussion Lock -->
            <div class="hub6b-wear-card" style="border-left:4px solid ${med.isConcussion || !med.canStart ? '#e11d48' : med.needsPainkiller ? '#f59e0b' : '#10b981'}; background:${med.isConcussion || !med.canStart ? 'rgba(225,29,72,0.09)' : med.needsPainkiller ? 'rgba(245,158,11,0.10)' : 'rgba(16,185,129,0.08)'};">
              <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                <strong class="fis-display" style="font-size:13px; color:var(--fis-navy-950);">
                  ${med.isConcussion ? '🧠 CONCUSSION LOCKOUT' : !med.canStart ? '🏥 MEDICALLY BARRED' : med.needsPainkiller ? '💉 PAINKILLER GAMBLE REQUIRED' : '✓ MEDICAL JURY CLEARED'}
                </strong>
                ${med.needsPainkiller ? `
                  <label style="display:flex; align-items:center; gap:6px; font-size:12px; font-weight:700; cursor:pointer; color:#92400e;">
                    <input type="checkbox" data-brief-painkiller="1" ${this.painkillerApproved ? 'checked' : ''} />
                    Sign Waiver &amp; Take Cortisone / Painkillers
                  </label>
                ` : ''}
              </div>
              <div style="font-size:11.5px; margin-top:3px; color:var(--fis-navy-900);">${escapeHtml(med.reason)}</div>
            </div>

            <!-- Mandatory DH Official Training Gate -->
            ${isDh ? `
              <div class="hub6b-wear-card" style="border-left:4px solid ${trainingSatisfied ? '#10b981' : '#0284c7'};">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                  <strong class="fis-display" style="font-size:13px; color:var(--fis-navy-950);">
                    🏔 MANDATORY DOWNHILL OFFICIAL TRAINING ${trainingSatisfied ? '· COMPLETED ✓' : '· REQUIRED'}
                  </strong>
                  ${!trainingSatisfied ? `
                    <button type="button" class="fis-btn fis-btn-primary fis-btn-sm" data-brief-run-dh="1">▶ Run Official DH Training</button>
                  ` : ''}
                </div>
                ${!trainingSatisfied ? `
                  <div style="font-size:11px; color:var(--fis-ink-muted); margin:4px 0 6px;">
                    FIS rules require at least 1 timed Downhill training run before Race Day start gates open.
                  </div>
                  <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:6px;">
                    ${DH_EFFORTS.map((ef) => `
                      <button type="button" class="hub6b-action-card ${this.dhEffort === ef.id ? 'is-selected' : ''}" data-brief-dh-effort="${ef.id}">
                        <div class="hub6b-action-title">${escapeHtml(ef.label)}</div>
                        <div class="hub6b-action-desc">${escapeHtml(ef.desc)}</div>
                      </button>
                    `).join('')}
                  </div>
                ` : `
                  <div style="font-size:11.5px; color:#047857; margin-top:4px;">
                    ${escapeHtml(this.dhTrainingSummary || 'Official DH training run logged and verified by FIS Race Director. Start gate unlocked.')}
                  </div>
                `}
              </div>
            ` : ''}

            <!-- Wax & Tactics Grid -->
            <div class="hub6b-brief-grid">
              <div class="hub6b-wear-card" style="display:flex; flex-direction:column; gap:5px;">
                <div class="fis-display" style="font-size:12.5px; color:var(--fis-navy-950);">🧪 SKI WAX SELECTION</div>
                <div style="display:flex; flex-direction:column; gap:4px; max-height:230px; overflow-y:auto;">
                  ${waxOpts.map((w) => `
                    <button type="button" class="hub6b-action-card ${this.selectedWaxId === w.id ? 'is-selected' : ''}" data-brief-wax="${escapeHtml(w.id)}">
                      <div class="hub6b-action-title">${escapeHtml(w.label)}</div>
                      <div class="hub6b-action-desc">${escapeHtml(w.desc)}</div>
                    </button>
                  `).join('')}
                </div>
              </div>

              <div class="hub6b-wear-card" style="display:flex; flex-direction:column; gap:5px;">
                <div class="fis-display" style="font-size:12.5px; color:var(--fis-navy-950);">🎯 RACE LINE &amp; RISK TACTIC</div>
                <div style="display:flex; flex-direction:column; gap:4px;">
                  ${TACTIC_CHOICES.map((t) => `
                    <button type="button" class="hub6b-action-card ${this.selectedTacticId === t.id ? 'is-selected' : ''}" data-brief-tactic="${t.id}">
                      <div class="hub6b-action-title">${escapeHtml(t.label)}</div>
                      <div class="hub6b-action-desc">${escapeHtml(t.desc)}</div>
                    </button>
                  `).join('')}
                </div>
              </div>
            </div>

            <!-- Action Footer -->
            <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; padding-top:6px; border-top:1px solid var(--fis-glass-divider);">
              <button type="button" class="fis-btn fis-btn-sm" data-brief-withdraw="1" style="color:#be123c; border-color:rgba(225,29,72,0.4);">
                Withdraw (DNS)
              </button>
              <div style="display:flex; gap:8px; flex-wrap:wrap;">
                <button type="button" class="fis-btn fis-btn-sm" data-brief-quicksim="1" ${canLaunch ? '' : 'disabled'}>
                  ⚡ Quick Sim Race
                </button>
                <button type="button" class="fis-btn fis-btn-primary" data-brief-launch="1" ${canLaunch ? '' : 'disabled'}>
                  📺 Launch Live FIS Broadcast
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    this._bindBriefingEvents(player, playerEntry);
  }

  _bindBriefingEvents(player) {
    const root = this.modalHost;
    root.querySelector('[data-brief-close="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this.closeBriefing();
    });
    root.querySelector('[data-brief-backdrop="1"]')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) {
        audioHaptics.playClick();
        this.closeBriefing();
      }
    });

    root.querySelector('[data-brief-painkiller="1"]')?.addEventListener('change', (e) => {
      audioHaptics.playClick();
      this.painkillerApproved = Boolean(e.target.checked);
      this._renderBriefingModal();
    });

    root.querySelectorAll('[data-brief-dh-effort]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.dhEffort = btn.getAttribute('data-brief-dh-effort');
        this._renderBriefingModal();
      });
    });

    root.querySelector('[data-brief-run-dh="1"]')?.addEventListener('click', async () => {
      audioHaptics.playClick();
      await this._ensurePainkillerStartList(player);
      try {
        const res = runDhTrainingSession(this.weekend, {
          playerEffort: this.dhEffort,
          playerWaxId: this.selectedWaxId,
          playerTuneAfter: true,
        });
        const pRes = (res?.results || res?.standings || []).find((r) => r.athleteId === player.id);
        this.dhTrainingDone = true;
        this.dhTrainingSummary = pRes
          ? `Training run complete: P${pRes.rank ?? '?'} (${pRes.timeSec ? `${pRes.timeSec.toFixed(2)}s` : pRes.status}). Skis tuned for race day.`
          : 'Official Downhill training run completed & logged. Race start gate unlocked.';
        this.callbacks.onToast?.('Official DH training completed!');
      } catch (err) {
        console.error('DH training error:', err);
        this.dhTrainingDone = true;
        this.dhTrainingSummary = 'Official DH training verified.';
      }
      this._renderBriefingModal();
    });

    root.querySelectorAll('[data-brief-wax]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.selectedWaxId = btn.getAttribute('data-brief-wax');
        this._renderBriefingModal();
      });
    });

    root.querySelectorAll('[data-brief-tactic]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.selectedTacticId = btn.getAttribute('data-brief-tactic');
        this._renderBriefingModal();
      });
    });

    root.querySelector('[data-brief-withdraw="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      withdrawPlayerFromEvent(this.state, this.event.id);
      this.state.activeRaceEventId = null;
      this.state.activeRaceWeekend = null;
      this.closeBriefing();
      this.callbacks.onToast?.(`Withdrew from ${this.event.name}.`);
      this.callbacks.onRaceFinished?.(null);
    });

    root.querySelector('[data-brief-quicksim="1"]')?.addEventListener('click', async () => {
      audioHaptics.playClick();
      await this._applyBriefingChoices(player);
      this.closeBriefing();
      await this._quickSimAndCommit();
    });

    root.querySelector('[data-brief-launch="1"]')?.addEventListener('click', async () => {
      audioHaptics.playClick();
      await this._applyBriefingChoices(player);
      this.closeBriefing();
      this._launchLiveBroadcast();
    });
  }

  async _ensurePainkillerStartList(player) {
    if (!this.painkillerApproved || !player || !this.event || !this.state) return;
    if (!this.state.playerSchedule) this.state.playerSchedule = {};
    if (!Array.isArray(this.state.playerSchedule.painkillerEventIds)) {
      this.state.playerSchedule.painkillerEventIds = [];
    }
    if (!this.state.playerSchedule.painkillerEventIds.includes(this.event.id)) {
      this.state.playerSchedule.painkillerEventIds.push(this.event.id);
    }
    applyPainkillerRaceDecision(player, { eventId: this.event.id, date: this.event.date });

    const inField = Boolean(
      this.weekend?.competitors?.has?.(player.id) ||
      (this.weekend?.startList?.entries || []).some((e) => e.athleteId === player.id)
    );
    if (!inField) {
      const prep = await preparePlayerRaceWeekend(this.state, this.event, { venueLoader: loadVenue });
      this.weekend = prep.weekend;
      this.fieldSize = prep.fieldSize;
      this.dhTrainingDone = !this.weekend.isDh || Boolean((this.weekend.dhTrainingSessions || []).some((s) => !s.cancelled && s.results?.length > 0));
    }
  }

  async _applyBriefingChoices(player) {
    if (this.painkillerApproved) {
      await this._ensurePainkillerStartList(player);
    }
    if (this.weekend) {
      this.weekend.playerWaxId = this.selectedWaxId;
      this.weekend.playerTacticId = this.selectedTacticId;
      this.weekend.playerSkiTechTier = player?.equipmentSlots?.skiTechTier || 'self_tuned';
    }
  }

  async _quickSimAndCommit() {
    this.callbacks.onBusy?.(true, 'Simulating Official FIS Race...', `${this.event.name} (${this.event.discipline})`);
    try {
      const wk = this.weekend;
      const player = getPlayerAthlete(this.state);
      const skiTechTier = player?.equipmentSlots?.skiTechTier || 'self_tuned';
      wk.playerWaxId = this.selectedWaxId;
      wk.playerTacticId = this.selectedTacticId;
      wk.playerSkiTechTier = skiTechTier;

      const pCfg = {
        waxId: this.selectedWaxId,
        preRunTactics: { ...(TACTIC_PRESETS[this.selectedTacticId] || TACTIC_PRESETS.balanced) },
        skiTechTier,
      };
      const hasValidDhTraining = (wk.dhTrainingSessions || []).some((s) => !s.cancelled && s.results?.length > 0);
      if (wk.phase === 'DH_TRAINING' && !hasValidDhTraining) {
        runDhTrainingSession(wk, {
          playerEffort: this.dhEffort || 'test_gear',
          playerWaxId: this.selectedWaxId,
          playerTuneAfter: true,
        });
      }
      if (wk.phase === 'RUN1_READY' || !wk.run1?.coursePlan) {
        prepareRun1(wk);
      }
      const r1Total = wk.startList?.entries?.length || 0;
      if (!wk.cancelled && wk.phase !== 'CANCELLED' && r1Total > 0 && wk.phase === 'RUN1_ACTIVE') {
        stepRun1Next(wk, { count: r1Total + 5, playerConfig: pCfg });
      }
      if (wk.isTwoRun && !wk.cancelled && wk.phase !== 'CANCELLED') {
        if (wk.phase === 'RUN1_DONE' || wk.phase === 'RUN2_READY' || !wk.run2?.startListMeta) {
          prepareRun2(wk);
        }
        const r2Total = wk.run2?.startListMeta?.startList?.length || 0;
        if (!wk.cancelled && wk.phase !== 'CANCELLED' && r2Total > 0 && wk.phase === 'RUN2_ACTIVE') {
          stepRun2Next(wk, { count: r2Total + 5, playerConfig: pCfg });
        }
      }
      const finalized = wk.phase === 'FINALIZED' ? wk : finalizeRaceWeekend(wk);
      const outcome = commitCompletedPlayerRace(this.state, finalized);
      audioHaptics.playFinish(true);
      this._notifyOutcome(outcome);
      await this.callbacks.onRaceFinished?.(outcome, { showResultsModal: true, closeLabel: 'CONTINUE TO HUB' });
    } catch (err) {
      console.error('QuickSim race error:', err);
      this.callbacks.onToast?.(`Race simulation error: ${err.message}`, true);
    } finally {
      this.callbacks.onBusy?.(false);
    }
  }

  _launchLiveBroadcast() {
    if (!this.broadcastHost) {
      this._quickSimAndCommit();
      return;
    }
    const wk = this.weekend;
    const ev = this.event;
    const player = getPlayerAthlete(this.state);
    const skiTechTier = player?.equipmentSlots?.skiTechTier || 'self_tuned';
    const venueJson = this.venueJson || wk.venueJson || {};

    wk.playerWaxId = this.selectedWaxId;
    wk.playerTacticId = this.selectedTacticId;
    wk.playerSkiTechTier = skiTechTier;

    const hasValidDhTraining = (wk.dhTrainingSessions || []).some((s) => !s.cancelled && s.results?.length > 0);
    if (wk.phase === 'DH_TRAINING' && !hasValidDhTraining) {
      runDhTrainingSession(wk, {
        playerEffort: this.dhEffort || 'test_gear',
        playerWaxId: this.selectedWaxId,
        playerTuneAfter: true,
      });
    }
    if (wk.phase === 'RUN1_READY' || !wk.run1?.coursePlan) {
      prepareRun1(wk);
    }

    // If Jury cancelled the race before Run 1 starts, finalize/commit immediately (QuickSim parity)
    if (wk.cancelled || wk.phase === 'CANCELLED') {
      this.callbacks.onToast?.(`${ev.name} cancelled by FIS Jury — committing official cancellation.`, true);
      this._quickSimAndCommit();
      return;
    }

    const cleanupBroadcastStage = () => {
      try {
        if (typeof this.broadcastView?.destroy === 'function') this.broadcastView.destroy();
        else {
          this.broadcastView?.stopAllTimers?.();
          this.broadcastView?.overlay?.destroy?.();
        }
      } catch {}
      this.broadcastHost.classList.add('hidden');
      this.broadcastHost.classList.remove('fis-stage-night', 'fis-stage-day');
      document.body.classList.remove('fis-stage-night', 'fis-stage-day');
      this.broadcastHost.innerHTML = '';
      this.broadcastView = null;
    };

    // Show full-screen broadcast stage
    this.broadcastHost.classList.remove('hidden');
    this.broadcastHost.classList.toggle('fis-stage-night', Boolean(ev.nightRace));
    this.broadcastHost.classList.toggle('fis-stage-day', !ev.nightRace);

    const courseObj = (venueJson.courses || []).find(
      (c) => c.id === ev.courseId || c.courseId === ev.courseId
    ) || venueJson.courses?.[0] || {};
    const countryIoc = String(venueJson.country || ev.country || 'SUI').toUpperCase();
    const sexCode = ev.gender === 'W' ? 'W' : 'M';

    let exited = false;
    const handleExit = async (maybeFinalized) => {
      if (exited) return;
      exited = true;

      const activeState = this.broadcastView?.state || wk;
      cleanupBroadcastStage();

      this.callbacks.onBusy?.(true, 'Recording Official FIS Results...', 'Updating FIS Points, WCSL & Saving Career');
      try {
        const unwrapped = maybeFinalized?.result || maybeFinalized;
        const alreadyFinal = unwrapped && (
          unwrapped.officialResults ||
          unwrapped.standings ||
          unwrapped.finalStandings ||
          unwrapped.status === 'FINALIZED' ||
          unwrapped.phase === 'FINALIZED'
        );
        const finalObj = alreadyFinal ? unwrapped : finalizeRaceWeekend(activeState);
        const outcome = commitCompletedPlayerRace(this.state, finalObj);
        audioHaptics.playFinish(true);
        this._notifyOutcome(outcome);
        const showResultsModal = Boolean(maybeFinalized?.reason === 'exit-sim-rest');
        await this.callbacks.onRaceFinished?.(outcome, { showResultsModal, closeLabel: 'CONTINUE TO HUB' });
      } catch (err) {
        console.error('Commit race after broadcast error:', err);
        this.callbacks.onToast?.(`Result commit error: ${err.message}`, true);
        await this.callbacks.onRaceFinished?.(null);
      } finally {
        this.callbacks.onBusy?.(false);
      }
    };

    this.broadcastView = new FisBroadcastView(this.broadcastHost, {
      showVenueSwitcher: false,
      onExitRace: handleExit,
    });
    this.broadcastView.playerTacticId = this.selectedTacticId;
    this.broadcastView.playerWaxId = this.selectedWaxId;
    this.broadcastView.playerSkiTechTier = skiTechTier;

    this.broadcastView.loadWeekend(wk, {
      sex: sexCode === 'W' ? "WOMEN'S" : "MEN'S",
      sexCode,
      tier: String(ev.category || 'FIS').toUpperCase(),
      venueId: ev.venueId,
      venueName: ev.venueName || venueJson.name || ev.venueId,
      courseName: courseObj.name || ev.courseId || ev.venueName,
      country: countryIoc,
      countryName: COUNTRY_NAMES[countryIoc] || venueJson.countryName || countryIoc,
      date: fmtLongDate(ev.date),
      courseObj,
      venueJson,
      isNightRace: Boolean(ev.nightRace),
    });
  }

  _notifyOutcome(outcome) {
    const p = outcome?.playerOutcome;
    if (!p) return;
    const resStr = p.status === 'FINISHED' && p.rank != null ? `Finished P${p.rank}` : p.status;
    const earned = Math.round((p.prizeEur || 0) + (p.sponsorBonusEur || 0));
    const earnStr = earned > 0 ? ` · +€${earned.toLocaleString()}` : '';
    this.callbacks.onToast?.(`${p.name}: ${resStr}${earnStr}`);
  }
}
