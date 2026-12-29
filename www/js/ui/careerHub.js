import { isActionableSquadOffer } from '../engine/career/federations.js';
// Step 6B — Main Career Hub Controller
// Coordinates Header Shell, 5 Tabs, Daily Loop, Fast-Forward, Race Bridge,
// Racer's Handbook & 4-Phase Off-Season Wizard with IndexedDB Auto-Persistence.

import { getPlayerAthlete, buildCareerSummary, getEventById } from '../engine/career/careerState.js';
import {
  advanceOneDay,
  fastForward,
  autoPlanPlayerSchedule,
} from '../engine/career/careerLoop.js';
import {
  DRYLAND_FOCUSES,
  PHASE3_CAMP_MODES,
  runCompleteOffSeason,
} from '../engine/career/offSeason.js';
import { loadVenue, loadVenueIndex } from '../engine/index.js';
import { HubDashboardTab } from './hubDashboard.js';
import { HubCalendarTab } from './hubCalendar.js';
import { HubProfileTab } from './hubProfile.js';
import { HubGearEconomyTab } from './hubGearEconomy.js';
import { HubWorldTab } from './hubWorld.js';
import { HubRaceBridge } from './hubRaceBridge.js';
import { RacersHandbookModal } from './racersHandbookModal.js';
import { RaceResultsModal } from './raceResultsModal.js';
import { ActionTelemetry } from './actionTelemetry.js';
import { getNationInfo } from './nationCatalog.js';
import { escapeHtml, flagImgHtml, formatAthleteNameHtml } from './fisFormat.js';
import { audioHaptics } from './audioHaptics.js';

const TIER_LABELS = {
  entry: 'ENL',
  fis: 'FIS',
  ec: 'COC',
  wc: 'WC',
};

const AUTOSAVE_PREF_KEY = 'alpine_sim_autosave_enabled';

function readAutosavePref() {
  try {
    const raw = globalThis?.localStorage?.getItem(AUTOSAVE_PREF_KEY);
    if (raw === '0' || raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

function writeAutosavePref(enabled) {
  try {
    globalThis?.localStorage?.setItem(AUTOSAVE_PREF_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore restricted/headless storage
  }
}

function fmtEur(val) {
  const n = Math.round(Number(val) || 0);
  return `${n < 0 ? '-' : ''}€${Math.abs(n).toLocaleString()}`;
}

function fmtShortDate(iso) {
  if (!iso) return '—';
  const d = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function countUnread(state) {
  let c = 0;
  if (isActionableSquadOffer(state?.pendingSquadOffer)) c += 1;
  const offers = state?.pendingSponsorOffers?.offersBySlot || {};
  for (const list of Object.values(offers)) {
    if (Array.isArray(list) && list.length > 0) { c += 1; break; }
  }
  return c + Math.min((state?.newsFeed || []).length, 5);
}

export class CareerHub {
  constructor(hubEl, { broadcastEl, callbacks = {} } = {}) {
    this.hubEl = hubEl;
    this.broadcastEl = broadcastEl;
    this.callbacks = callbacks;

    this.state = null;
    this.slotId = null;
    this.activeTab = 'dashboard'; // 'dashboard' | 'calendar' | 'profile' | 'gear' | 'world'
    this.modalHost = null;
    this.telemetryHost = null;
    this.handbook = null;
    this.resultsModal = null;
    this.raceBridge = null;
    this.telemetry = new ActionTelemetry();
    this.autosaveEnabled = readAutosavePref();
    this.hasUnsavedChanges = false;

    // Off-season choices
    this.drylandFocus = 'balanced';
    this.campMode = 'glacier_standard';

    const sharedCb = {
      onStateMutated: () => this.onStateMutated(),
      onToast: (msg, err) => this.callbacks.onToast?.(msg, err),
      onBusy: (on, t, s) => this.callbacks.onBusy?.(on, t, s),
      onSwitchTab: (tab) => this.switchTab(tab),
      onOpenHandbook: (topic) => this.openHandbook(topic),
      onOpenRaceResults: (eventId, opts) => this.openRaceResults(eventId, opts),
      onOpenRaceBriefing: (ev) => this.handleOpenTodayBriefing(ev),
    };

    this.tabs = {
      dashboard: new HubDashboardTab({
        ...sharedCb,
        onAdvanceDay: (opts) => this.handleAdvanceDay(opts),
        onFastForward: (mode) => this.handleFastForward(mode),
        onStartRaceToday: (ev) => this.handleOpenTodayBriefing(ev),
        onAutoPlan: () => this.handleAutoPlan(),
      }),
      calendar: new HubCalendarTab(sharedCb),
      profile: new HubProfileTab(sharedCb),
      gear: new HubGearEconomyTab(sharedCb),
      world: new HubWorldTab(sharedCb),
    };
  }

  mount(state, slotId) {
    this.state = state;
    this.slotId = slotId || state.slotId || 'slot_1';
    this.activeTab = 'dashboard';
    this.hasUnsavedChanges = false;
    this.telemetry.attachClickTracker(this.hubEl);
    this.telemetry.syncBaseline(this.state);
    this.render();
  }

  switchTab(tabName) {
    if (!this.tabs[tabName]) return;
    this.activeTab = tabName;
    this.render();
  }

  async onStateMutated({ persist = true, telemetryTitle = null, telemetrySubtitle = null, suppressPopup = false, forcePopup = false } = {}) {
    if (persist && this.state && this.slotId) {
      this.hasUnsavedChanges = !this.autosaveEnabled;
    }
    this.render();
    this.telemetry.recordMutation(this.state, {
      title: telemetryTitle,
      subtitle: telemetrySubtitle,
      suppressPopup,
      forcePopup,
    });
    if (persist && this.autosaveEnabled && this.state && this.slotId) {
      await this.callbacks.onAutosave?.(this.state, this.slotId);
      this.hasUnsavedChanges = false;
    }
  }

  openHandbook(topicId = 'calendar') {
    if (!this.handbook && this.modalHost) {
      this.handbook = new RacersHandbookModal(this.modalHost);
    }
    this.handbook?.open(topicId);
  }

  openRaceResults(eventId, opts = {}) {
    if (!eventId || !this.state) return;
    const snap = this.state.raceResultsByEventId?.[eventId];
    if (!snap) {
      const evt = getEventById(this.state, eventId);
      const label = evt?.name ? `"${evt.name}"` : 'this race';
      this.callbacks.onToast?.(`Official FIS results sheet is not archived for ${label}.`, true);
      opts?.onClose?.();
      return;
    }
    if (!this.resultsModal && this.modalHost) {
      this.resultsModal = new RaceResultsModal(this.modalHost);
    }
    if (!this.resultsModal) return;
    const playerOutcome = opts?.playerOutcome
      ?? (this.state.playerSchedule?.completedPlayerEvents || []).find((e) => e.eventId === eventId)
      ?? null;
    this.resultsModal.open(snap, {
      playerOutcome,
      closeLabel: opts?.closeLabel || 'CLOSE',
      onClose: opts?.onClose || null,
    });
  }

  async openRaceBriefing(event, existingWeekend = null) {
    if (!this.raceBridge && this.modalHost) {
      this.raceBridge = new HubRaceBridge({
        modalHost: this.modalHost,
        broadcastHost: this.broadcastEl,
        callbacks: {
          onToast: (m, e) => this.callbacks.onToast?.(m, e),
          onBusy: (on, t, s) => this.callbacks.onBusy?.(on, t, s),
          onRaceFinished: async (outcome = null, opts = {}) => {
            const wantsSheet = Boolean(opts?.showResultsModal && outcome?.eventId && this.state?.raceResultsByEventId?.[outcome.eventId]);
            await this.onStateMutated({ persist: true, suppressPopup: wantsSheet });
            const maybeOffSeason = () => {
              if (this.state?.phase && this.state.phase !== 'IN_SEASON') {
                this._openOffSeasonModal();
              }
            };
            if (wantsSheet) {
              this.openRaceResults(outcome.eventId, {
                closeLabel: opts?.closeLabel || 'CONTINUE TO HUB',
                onClose: maybeOffSeason,
              });
            } else {
              maybeOffSeason();
            }
          },
        },
      });
    }
    await this.raceBridge?.openBriefing(this.state, event, existingWeekend);
  }

  async handleAutoPlan() {
    if (!this.state) return;
    const player = getPlayerAthlete(this.state);
    const balBefore = Number(player?.finances?.balanceEur || 0);
    const added = autoPlanPlayerSchedule(this.state, { maxEvents: 22 });
    const spent = Math.max(0, Math.round(balBefore - Number(player?.finances?.balanceEur || 0)));
    const costNote = spent > 0 ? ` · Travel deposits: €${spent.toLocaleString()} (refunded on withdrawal)` : '';
    this.callbacks.onToast?.(
      added.length > 0
        ? `Coach auto-planned ${added.length} race${added.length === 1 ? '' : 's'}${costNote}.`
        : 'Schedule already full or no additional eligible events found.'
    );
    await this.onStateMutated({ persist: true, telemetryTitle: 'Coach Auto-Plan' });
  }

    async handleOpenTodayBriefing(explicitEvent = null) {
    if (!this.state) return;
    const completed = new Set(this.state.completedEventIds || []);
    let ev = explicitEvent || null;
    let existingWk = null;

    if (!ev && this.state.activeRaceEventId && !completed.has(this.state.activeRaceEventId)) {
      ev = getEventById(this.state, this.state.activeRaceEventId);
      existingWk = this.state.activeRaceWeekend || null;
    }
    if (!ev) {
      const today = this.state.currentDate;
      const entered = this.state.playerSchedule?.enteredEventIds || [];
      ev = entered
        .map((id) => getEventById(this.state, id))
        .find((e) => e && e.date === today && !completed.has(e.id)) || null;
    }
    if (!ev || completed.has(ev.id)) {
      this.state.activeRaceEventId = null;
      this.state.activeRaceWeekend = null;
      this.callbacks.onToast?.('No pending race scheduled for today.');
      this.render();
      return;
    }
    await this.openRaceBriefing(ev, existingWk);
  }

  async handleAdvanceDay(opts = {}) {
    if (!this.state) return;
    if (this.state.phase !== 'IN_SEASON') {
      this._openOffSeasonModal();
      return;
    }

    const actionId = opts?.actionId || this.tabs.dashboard?.selectedActionId || null;
    const actionDiscipline = opts?.actionDiscipline || this.tabs.dashboard?.selectedDiscipline || 'GS';

    this.callbacks.onBusy?.(true, 'Advancing Career Day...', `Simulating ${fmtShortDate(this.state.currentDate)}`);
    let step = null;
    try {
      step = await advanceOneDay(this.state, {
        actionId,
        actionDiscipline,
        interactivePlayerRaces: true,
        venueLoader: loadVenue,
      });
    } catch (err) {
      console.error('advanceOneDay error:', err);
      this.callbacks.onToast?.(`Advance day failed: ${err.message}`, true);
      return;
    } finally {
      this.callbacks.onBusy?.(false);
    }

    if (step?.status === 'PLAYER_RACE_READY' && step.event) {
      this.render();
      await this.openRaceBriefing(step.event, step.weekend);
      return;
    }

    await this.onStateMutated({ persist: true });

    if (step?.status === 'OFF_SEASON_STARTED' || this.state.phase !== 'IN_SEASON') {
      this._openOffSeasonModal();
    } else if (step?.dailyAction?.actionId) {
      const bg = step.backgroundRacesSimulated || 0;
      this.callbacks.onToast?.(
        `Advanced to ${fmtShortDate(this.state.currentDate)}${bg > 0 ? ` · ${bg} FIS race${bg === 1 ? '' : 's'} simulated` : ''}.`
      );
    }
  }

  async handleFastForward(mode) {
    if (!this.state) return;
    if (this.state.phase !== 'IN_SEASON') {
      this._openOffSeasonModal();
      return;
    }

    const labelMap = {
      NEXT_RACE: 'Fast-Forwarding to Next Entered Race...',
      NEXT_MONDAY: 'Fast-Forwarding to Next Monday...',
      SEASON_END: 'Simulating Remainder of Season...',
    };
    this.callbacks.onBusy?.(true, labelMap[mode] || 'Fast-Forwarding...', 'Resolving background FIS calendar & daily recovery');
    let res = null;
    try {
      res = await fastForward(this.state, mode, {
        interactivePlayerRaces: true,
        venueLoader: loadVenue,
        autoRunOffSeason: false,
      });
    } catch (err) {
      console.error('fastForward error:', err);
      this.callbacks.onToast?.(`Fast-forward failed: ${err.message}`, true);
      return;
    } finally {
      this.callbacks.onBusy?.(false);
    }

    const arrivedAtRace = Boolean(res?.stopReason === 'PLAYER_RACE_READY' && res.pendingRace?.event);
    await this.onStateMutated({
      persist: true,
      telemetryTitle: arrivedAtRace ? `Arrived: ${res.pendingRace.event.name}` : `Fast-Forward (${res?.daysAdvanced || 0}d)`,
      suppressPopup: arrivedAtRace,
    });

    if (arrivedAtRace) {
      this.callbacks.onToast?.(`Arrived at Race Day: ${res.pendingRace.event.name}!`);
      await this.openRaceBriefing(res.pendingRace.event, res.pendingRace.weekend);
      return;
    }

    if (res?.stopReason === 'OFF_SEASON_STARTED' || this.state.phase !== 'IN_SEASON') {
      this.callbacks.onToast?.(`Season finished (${res?.daysAdvanced || 0} days simulated). Welcome to the Off-Season!`);
      this._openOffSeasonModal();
      return;
    }

    this.callbacks.onToast?.(
      `Advanced ${res?.daysAdvanced || 0} day${res?.daysAdvanced === 1 ? '' : 's'} · ${res?.racesSimulated || 0} FIS races simulated.`
    );
  }

  _openOffSeasonModal() {
    if (!this.modalHost || !this.state) return;
    const player = getPlayerAthlete(this.state);
    const nextYear = (this.state.seasonYear || 2026) + 1;
    const focuses = Array.isArray(DRYLAND_FOCUSES) ? DRYLAND_FOCUSES : Object.values(DRYLAND_FOCUSES || {});
    const camps = Array.isArray(PHASE3_CAMP_MODES) ? PHASE3_CAMP_MODES : Object.values(PHASE3_CAMP_MODES || {});

    const normOpt = (x) => (typeof x === 'string' ? { id: x, label: x.replace(/_/g, ' ') } : { id: x.id || x.key, label: x.label || x.name || x.id, desc: x.description || x.desc || '' });
    const focusList = focuses.map(normOpt);
    const campList = camps.map(normOpt);
    if (!focusList.some((f) => f.id === this.drylandFocus) && focusList[0]) this.drylandFocus = focusList[0].id;
    if (!campList.some((c) => c.id === this.campMode) && campList[0]) this.campMode = campList[0].id;

    const starts = this.state.playerSchedule?.completedPlayerEvents?.length || 0;

    this.modalHost.innerHTML = `
      <div class="hub6b-modal-backdrop">
        <div class="hub6b-modal-card fis-panel-strong" style="width:min(680px, 94vw);" role="dialog" aria-modal="true">
          <div class="hub6b-modal-head">
            <div>
              <div style="font-size:10px; letter-spacing:0.1em; opacity:0.8;">APRIL 16 – SEPTEMBER 30 · 4-PHASE FIS OFF-SEASON</div>
              <div class="fis-display" style="font-size:18px; margin-top:2px;">
                ${this.state.seasonYear}/${String(nextYear).slice(-2)} Season Complete · Prepare for ${nextYear}/${String(nextYear + 1).slice(-2)}
              </div>
            </div>
            <button type="button" class="fis-btn fis-btn-sm" data-os-close="1" style="background:rgba(255,255,255,0.14); color:#fff; border-color:rgba(255,255,255,0.3);">Later</button>
          </div>

          <div class="hub6b-modal-body">
            <div class="hub6b-wear-card" style="font-size:12px;">
              <strong>${escapeHtml(player?.name || 'Athlete')}</strong> logged <strong>${starts}</strong> race starts this season.
              Completing the Off-Season executes all 4 official phases:
              <strong>1)</strong> Season Awards &amp; FIS Base List Rollover,
              <strong>2)</strong> Federation Squad Selection &amp; Sponsor Reviews,
              <strong>3)</strong> Summer Dryland &amp; Southern Hemisphere Glacier Camp, and
              <strong>4)</strong> World Aging, Retirements, Youth Intakes &amp; ${nextYear}/${String(nextYear + 1).slice(-2)} Calendar Generation.
            </div>

            <div>
              <div class="fis-display" style="font-size:12.5px; color:var(--fis-navy-950); margin-bottom:5px;">1. SUMMER DRYLAND TRAINING FOCUS</div>
              <div class="hub6b-action-grid" style="grid-template-columns:repeat(auto-fill, minmax(150px, 1fr));">
                ${focusList.map((f) => `
                  <button type="button" class="hub6b-action-card ${this.drylandFocus === f.id ? 'is-selected' : ''}" data-os-focus="${escapeHtml(f.id)}">
                    <div class="hub6b-action-title" style="text-transform:capitalize;">${escapeHtml(f.label)}</div>
                    ${f.desc ? `<div class="hub6b-action-desc">${escapeHtml(f.desc)}</div>` : ''}
                  </button>
                `).join('')}
              </div>
            </div>

            <div>
              <div class="fis-display" style="font-size:12.5px; color:var(--fis-navy-950); margin-bottom:5px;">2. AUGUST–SEPTEMBER GLACIER / SOUTHERN HEMISPHERE CAMP</div>
              <div class="hub6b-action-grid" style="grid-template-columns:repeat(auto-fill, minmax(180px, 1fr));">
                ${campList.map((c) => `
                  <button type="button" class="hub6b-action-card ${this.campMode === c.id ? 'is-selected' : ''}" data-os-camp="${escapeHtml(c.id)}">
                    <div class="hub6b-action-title" style="text-transform:capitalize;">${escapeHtml(c.label)}</div>
                    ${c.desc ? `<div class="hub6b-action-desc">${escapeHtml(c.desc)}</div>` : ''}
                  </button>
                `).join('')}
              </div>
            </div>

            <div style="display:flex; justify-content:flex-end; gap:8px; padding-top:6px; border-top:1px solid var(--fis-glass-divider);">
              <button type="button" class="fis-btn fis-btn-primary" data-os-launch="1">🚀 Execute Off-Season &amp; Start ${nextYear}/${String(nextYear + 1).slice(-2)} Season</button>
            </div>
          </div>
        </div>
      </div>
    `;

    this.modalHost.querySelector('[data-os-close="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this.modalHost.innerHTML = '';
    });
    this.modalHost.querySelectorAll('[data-os-focus]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.drylandFocus = btn.getAttribute('data-os-focus');
        this._openOffSeasonModal();
      });
    });
    this.modalHost.querySelectorAll('[data-os-camp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.campMode = btn.getAttribute('data-os-camp');
        this._openOffSeasonModal();
      });
    });
    this.modalHost.querySelector('[data-os-launch="1"]')?.addEventListener('click', async () => {
      audioHaptics.playClick();
      this.modalHost.innerHTML = '';
      this.callbacks.onBusy?.(true, 'Running 4-Phase FIS Off-Season...', `Rolling FIS Base List & generating ${nextYear}/${String(nextYear + 1).slice(-2)} tour`);
      try {
        const venueIndex = await loadVenueIndex();
        await runCompleteOffSeason(this.state, {
          venueIndex,
          venueLoader: loadVenue,
          drylandFocus: this.drylandFocus,
          campMode: this.campMode,
        });
        audioHaptics.playFinish(true);
        await this.onStateMutated({ persist: true });
        this.callbacks.onToast?.(`Welcome to the ${this.state.seasonYear}/${String(this.state.seasonYear + 1).slice(-2)} FIS Season!`);
      } catch (err) {
        console.error('Off-season error:', err);
        this.callbacks.onToast?.(`Off-season transition error: ${err.message}`, true);
      } finally {
        this.callbacks.onBusy?.(false);
      }
    });
  }

  render() {
    const state = this.state;
    if (!state || !this.hubEl) return;

    const player = getPlayerAthlete(state);
    const summary = buildCareerSummary(state);
    const nat = getNationInfo(player?.nationality || 'AUT');
    const accent = state.playerCustomization?.helmetColor || '#0072CE';
    const tierTag = TIER_LABELS[player?.tier] || String(player?.tier || 'ENL').toUpperCase();
    const fatigue = Math.round(Number(player?.condition?.acuteFatigue ?? 0));
    const fatigueClass = fatigue >= 65 ? 'kpi-red' : fatigue >= 35 ? 'kpi-amber' : 'kpi-green';
    const balance = player?.finances?.balanceEur ?? 0;
    const unread = countUnread(state);
    const isOffSeason = state.phase !== 'IN_SEASON';

    this.hubEl.innerHTML = `
      <div class="hub6b-shell">
        <!-- 1. Persistent Broadcast Header -->
        <header class="hub-header-bar fis-navy-bar" style="border-bottom-color:${accent};">
          <div class="hub-id-block">
            <div class="hub-accent-pip" style="background:${accent};"></div>
            ${flagImgHtml(player?.nationality || 'AUT', 'fis-flag fis-flag-lg')}
            <div style="min-width:0;">
              <div class="hub-athlete-name">${formatAthleteNameHtml(player || { name: 'Racer' })}</div>
              <div class="hub-athlete-sub">
                <span>${escapeHtml(nat.code)} · ${player?.gender === 'W' ? 'Women' : 'Men'} · Age ${player?.age ?? 17}</span>
                <span class="fis-badge fis-badge-blue">${escapeHtml(tierTag)}</span>
                <span class="fis-badge" style="background:rgba(255,255,255,0.14);">${escapeHtml(String(state.travel?.currentRegion || 'EUROPE').toUpperCase())}</span>
              </div>
            </div>
          </div>

          <div class="hub-telemetry">
            <div class="hub-kpi">
              <small>${escapeHtml(summary.seasonLabel || `${state.seasonYear}/${String((state.seasonYear || 2026) + 1).slice(-2)}`)}</small>
              <strong>${escapeHtml(fmtShortDate(state.currentDate))}</strong>
            </div>
            <div class="hub-kpi">
              <small>Balance</small>
              <strong class="${balance >= 0 ? 'kpi-green' : 'kpi-red'}">${fmtEur(balance)}</strong>
            </div>
            <div class="hub-kpi">
              <small>Fatigue</small>
              <strong class="${fatigueClass}">${fatigue}%</strong>
            </div>
            <div class="hub-kpi">
              <small>Inbox</small>
              <strong>${unread}</strong>
            </div>
          </div>
        </header>

        <!-- 2. Main Tab & Utility Bar -->
        <nav class="hub6b-nav-bar fis-panel-strong" aria-label="Career Hub Sections">
          <div class="hub6b-tabs">
            <button type="button" class="hub6b-tab-btn ${this.activeTab === 'dashboard' ? 'is-active' : ''}" data-hub-tab="dashboard">🏠 Dashboard</button>
            <button type="button" class="hub6b-tab-btn ${this.activeTab === 'calendar' ? 'is-active' : ''}" data-hub-tab="calendar">📅 Calendar</button>
            <button type="button" class="hub6b-tab-btn ${this.activeTab === 'profile' ? 'is-active' : ''}" data-hub-tab="profile">⛷ Profile</button>
            <button type="button" class="hub6b-tab-btn ${this.activeTab === 'gear' ? 'is-active' : ''}" data-hub-tab="gear">
              🎿 Gear &amp; Finances ${isActionableSquadOffer(state?.pendingSquadOffer) ? '<span class="hub6b-tab-badge">!</span>' : ''}
            </button>
            <button type="button" class="hub6b-tab-btn ${this.activeTab === 'world' ? 'is-active' : ''}" data-hub-tab="world">🌍 World &amp; Wire</button>
          </div>

          <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
            ${isOffSeason ? '<button type="button" class="fis-btn fis-btn-primary fis-btn-sm" data-hub-offseason="1">☀ Start Off-Season</button>' : ''}
            <button type="button" class="fis-btn fis-btn-sm" data-hub-log="1">🧾 Log</button>
            <button type="button" class="fis-btn fis-btn-sm" data-hub-handbook="1">📘 Handbook</button>
            <button type="button" class="fis-btn ${this.hasUnsavedChanges ? 'fis-btn-primary ' : ''}fis-btn-sm" data-hub-save="1">${this.hasUnsavedChanges ? '💾 Save*' : '💾 Save'}</button>
          <button type="button" class="fis-btn fis-btn-sm" data-hub-autosave="1" title="Toggle automatic saving after actions &amp; races">${this.autosaveEnabled ? '🔄 Auto: ON' : '⏸ Auto: OFF'}</button>
            <button type="button" class="fis-btn fis-btn-sm" data-hub-saves="1">📂 Saves</button>
            <button type="button" class="fis-btn fis-btn-sm" data-hub-title="1">← Title</button>
          </div>
        </nav>

        <!-- 3. Active Tab Workspace -->
        <div class="hub6b-workspace" data-hub-workspace="1"></div>

        <!-- 4. Modal Host (Handbook, Briefing, Off-Season) -->
        <div data-hub-modal-host="1"></div>
        <!-- 5. Action Receipt Telemetry Host -->
        <div data-hub-telemetry-host="1"></div>
      </div>
    `;

    this.modalHost = this.hubEl.querySelector('[data-hub-modal-host="1"]');
    this.telemetryHost = this.hubEl.querySelector('[data-hub-telemetry-host="1"]');
    this.telemetry.hostEl = this.telemetryHost;
    // Rebind modal host on helper instances when hub shell re-renders
    if (this.handbook) this.handbook.hostEl = this.modalHost;
    if (this.resultsModal) this.resultsModal.hostEl = this.modalHost;
    if (this.raceBridge) this.raceBridge.modalHost = this.modalHost;

    // Render active tab into workspace
    const workspace = this.hubEl.querySelector('[data-hub-workspace="1"]');
    this.tabs[this.activeTab]?.render(workspace, state);

    // Wire shell chrome
    this.hubEl.querySelectorAll('[data-hub-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.switchTab(btn.getAttribute('data-hub-tab'));
      });
    });

    this.hubEl.querySelector('[data-hub-offseason="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this._openOffSeasonModal();
    });

    this.hubEl.querySelector('[data-hub-log="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this.telemetry.openHistoryModal((m, e) => this.callbacks.onToast?.(m, e));
    });

    this.hubEl.querySelector('[data-hub-handbook="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this.openHandbook('calendar');
    });

    this.hubEl.querySelector('[data-hub-save="1"]')?.addEventListener('click', async () => {
      audioHaptics.playClick();
      await this.callbacks.onManualSave?.(this.state, this.slotId);
      this.hasUnsavedChanges = false;
      this.render();
    });

    this.hubEl.querySelector('[data-hub-autosave="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this.autosaveEnabled = !this.autosaveEnabled;
      writeAutosavePref(this.autosaveEnabled);
      this.callbacks.onToast?.(
        this.autosaveEnabled
          ? 'Auto-Save ON — progress saves automatically.'
          : 'Auto-Save OFF — use 💾 Save manually (reload to undo mistakes).'
      );
      this.render();
    });

    this.hubEl.querySelector('[data-hub-saves="1"]')?.addEventListener('click', async () => {
      audioHaptics.playClick();
      await this.callbacks.onOpenSaves?.();
    });

    this.hubEl.querySelector('[data-hub-title="1"]')?.addEventListener('click', async () => {
      audioHaptics.playClick();
      await this.callbacks.onExitToTitle?.({ save: this.autosaveEnabled });
    });
  }
}
