import { OffSeasonWizardModal } from './offSeasonWizardModal.js';
import { backStack } from './backStack.js';
import { isActionableSquadOffer } from '../engine/career/federations.js';
// Step 6B — Main Career Hub Controller
// Coordinates Header Shell, 5 Tabs, Daily Loop, Fast-Forward, Race Bridge, // Racer's Handbook & 4-Phase Off-Season Wizard with IndexedDB Auto-Persistence.

import { getPlayerAthlete, buildCareerSummary, getEventById } from '../engine/career/careerState.js';
import {
  advanceOneDay, fastForward, autoPlanPlayerSchedule, } from '../engine/career/careerLoop.js';
import {
  DRYLAND_FOCUSES, PHASE3_CAMP_MODES, runCompleteOffSeason, } from '../engine/career/offSeason.js';
import { loadVenue, loadVenueIndex } from '../engine/index.js';
import { HubDashboardTab } from './hubDashboard.js';
import { HubCalendarTab } from './hubCalendar.js';
import { HubProfileTab } from './hubProfile.js';
import { HubGearEconomyTab } from './hubGearEconomy.js';
import { HubWorldTab } from './hubWorld.js';
import { HubRaceBridge } from './hubRaceBridge.js';
import { RacersHandbookModal } from './racersHandbookModal.js';
import { RaceResultsModal } from './raceResultsModal.js';
import {
  buildSeasonLoreJson,
  buildSeasonExportFilename,
  copyJsonToClipboard,
  exportJsonFile,
  estimateJsonBytes,
  formatCompactBytes,
} from './loreExporter.js';
import { ActionTelemetry } from './actionTelemetry.js';
import { getNationInfo } from './nationCatalog.js';
import { escapeHtml, flagImgHtml, formatAthleteNameHtml, formatMoney } from './fisFormat.js';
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
  return formatMoney(val);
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
    this.drawerOpen = false;
    this._onDrawerKeyDown = (e) => {
      if (e.key === 'Escape' && this.drawerOpen) this._setDrawerOpen(false);
    };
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
      onSwitchTab: (tab, subTab = null) => this.switchTab(tab, subTab),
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

  switchTab(tabName, subTab = null) {
    if (!this.tabs[tabName]) return;
    if (this.activeTab === 'calendar' && tabName !== 'calendar') {
      this.tabs.calendar?.closeDayModal?.({ silentHistory: true });
    }
    if (this.activeTab === 'profile' && (tabName !== 'profile' || (subTab && subTab !== 'trophies'))) {
      this.tabs.profile?.dispose?.();
      this.tabs.world?.dispose?.();
    }
    this.activeTab = tabName;
    if (subTab && this.tabs[tabName]) {
      this.tabs[tabName].subTab = subTab;
    }
    this.drawerOpen = false;
    this._detachDrawerKey();
    this.render();
  }

  _detachDrawerKey() {
    if (typeof window !== 'undefined' && this._onDrawerKeyDown) {
      if (typeof window !== "undefined" && typeof window.removeEventListener === "function") window.removeEventListener('keydown', this._onDrawerKeyDown);
    }
  }

  _getContextualHandbookTopic() {
    if (this.activeTab === 'profile') return 'natures';
    if (this.activeTab === 'gear') return 'gear';
    if (this.activeTab === 'world') return 'fis_points';
    return 'calendar';
  }

  _getActiveSectionLabel() {
    if (this.activeTab === 'dashboard') return 'Dashboard';
    if (this.activeTab === 'calendar') return 'Calendar';
    if (this.activeTab === 'profile') {
      const sub = this.tabs.profile?.subTab || 'overview';
      const map = { overview: 'Bio & Wear', attributes: 'Skills', sponsors: 'Sponsors', trophies: 'Trophy Room' };
      return `Profile · ${map[sub] || 'Overview'}`;
    }
    if (this.activeTab === 'gear') {
      const sub = this.tabs.gear?.subTab || 'quiver';
      const map = { quiver: 'Ski Quiver', sponsors: 'Sponsors', finances: 'Finances' };
      return `Gear · ${map[sub] || 'Quiver'}`;
    }
    if (this.activeTab === 'world') {
      const sub = this.tabs.world?.subTab || 'standings';
      const map = { standings: 'Standings', fislist: 'FIS List', scouting: 'Scouting', news: 'Wire', hof: 'Hall of Fame' };
      return `World · ${map[sub] || 'Standings'}`;
    }
    return 'Hub';
  }

  _setDrawerOpen(open, { fromBack = false, silentHistory = false } = {}) {
    const next = Boolean(open);
    if (this.drawerOpen === next && !next) return;
    this.drawerOpen = next;
    const host = this.hubEl?.querySelector('[data-hub-drawer-host="1"]');
    const trigger = this.hubEl?.querySelector('[data-hub-menu-open="1"]');
    if (trigger) trigger.setAttribute('aria-expanded', this.drawerOpen ? 'true' : 'false');
    if (this.drawerOpen) {
      backStack.push('alpine-hub-drawer', () => this._setDrawerOpen(false, { fromBack: true }));
      if (host) this._renderDrawer(host);
    } else {
      if (!fromBack) backStack.pop('alpine-hub-drawer', { silentHistory });
      this._detachDrawerKey();
      if (host) host.innerHTML = '';
    }
  }

  syncPrefsAndRender() {
    this.autosaveEnabled = audioHaptics.getAutosaveEnabled();
    if (this.state && this.hubEl) {
      this.render();
    }
  }

  _renderDrawer(host) {
    if (!host || !this.state) return;
    const state = this.state;
    const player = getPlayerAthlete(state);
    const nat = getNationInfo(player?.nationality || 'AUT');
    const accent = state.playerCustomization?.helmetColor || '#0072CE';
    const tierTag = TIER_LABELS[player?.tier] || String(player?.tier || 'ENL').toUpperCase();
    const isOffSeason = state.phase !== 'IN_SEASON';
    const hasSquadOffer = isActionableSquadOffer(state?.pendingSquadOffer);
    const activeSponsorCount = Object.values(state.economy?.sponsorSlots || {}).filter(Boolean).length
      + (Array.isArray(state.economy?.otherSponsors) ? state.economy.otherSponsors.length : 0);
    const totalActive = (state.athletes || []).filter((a) => a && !a.retired).length;
    const newsCount = (state.newsFeed || []).length;
    const visMode = String(state.visibilityMode || 'authentic').replace('_', ' ').toUpperCase();

    const profSub = this.tabs.profile?.subTab || 'overview';
    const gearSub = this.tabs.gear?.subTab || 'quiver';
    const worldSub = this.tabs.world?.subTab || 'standings';

    const subItem = (tab, sub, label, badgeHtml = '') => {
      const active = this.activeTab === tab && (
        (tab === 'profile' && profSub === sub) ||
        (tab === 'gear' && gearSub === sub) ||
        (tab === 'world' && worldSub === sub)
      );
      return `
        <button type="button" class="hub6b-drawer-subitem ${active ? 'is-active' : ''}" data-drawer-nav="${tab}" data-drawer-sub="${sub}">
          <span>${label}</span>
          ${badgeHtml}
        </button>
      `;
    };

    host.innerHTML = `
      <div class="hub6b-drawer-backdrop" data-drawer-backdrop="1">
        <aside class="hub6b-drawer-panel fis-panel-strong" role="dialog" aria-modal="true" aria-label="Career Hub Navigation">
          <div class="hub6b-drawer-head" style="border-bottom-color:${accent};">
            <div style="display:flex; align-items:center; gap:8px; min-width:0;">
              ${flagImgHtml(player?.nationality || 'AUT', 'fis-flag')}
              <div style="min-width:0;">
                <div class="hub6b-drawer-name">${formatAthleteNameHtml(player || { name: 'Racer' })}</div>
                <div class="hub6b-drawer-sub">${escapeHtml(nat.code)} · ${escapeHtml(tierTag)} · ${escapeHtml(String(state.travel?.currentRegion || 'ALPS').toUpperCase())}</div>
              </div>
            </div>
            <button type="button" class="hub6b-drawer-close" data-drawer-close="1" aria-label="Close Menu">✕</button>
          </div>

          <div class="hub6b-drawer-body">
            <div class="hub6b-drawer-section-label">Navigation</div>

            <button type="button" class="hub6b-drawer-item ${this.activeTab === 'dashboard' ? 'is-active' : ''}" data-drawer-nav="dashboard">
              <span>🏠 Dashboard</span>
            </button>
            <button type="button" class="hub6b-drawer-item ${this.activeTab === 'calendar' ? 'is-active' : ''}" data-drawer-nav="calendar">
              <span>📅 Calendar</span>
            </button>

            <div class="hub6b-drawer-group">
              <div class="hub6b-drawer-group-title ${this.activeTab === 'profile' ? 'is-active' : ''}">⛷ Profile</div>
              <div class="hub6b-drawer-sublist">
                ${subItem('profile', 'overview', '👤 Bio, Health &amp; Wear')}
                ${subItem('profile', 'attributes', '📊 Skills &amp; Genetics', `<span class="hub6b-drawer-meta">${escapeHtml(visMode)}</span>`)}
                ${subItem('profile', 'sponsors', '💎 Prestige &amp; Sponsor Wall', `<span class="hub6b-drawer-meta">${activeSponsorCount}</span>`)}
                ${subItem('profile', 'trophies', '🏆 Trophy Room &amp; Career', `<span class="hub6b-drawer-meta">${((player?.careerStats?.globesWon?.length || 0) + (player?.careerStats?.medals?.length || 0))}</span>`)}
              </div>
            </div>

            <div class="hub6b-drawer-group">
              <div class="hub6b-drawer-group-title ${this.activeTab === 'gear' ? 'is-active' : ''}">
                <span>🎿 Gear &amp; Finances</span>
                ${hasSquadOffer ? '<span class="hub6b-tab-badge">!</span>' : ''}
              </div>
              <div class="hub6b-drawer-sublist">
                ${subItem('gear', 'quiver', '🎿 Ski Quiver &amp; Tech')}
                ${subItem('gear', 'sponsors', '🤝 Sponsors &amp; Squads', hasSquadOffer ? '<span class="hub6b-tab-badge">!</span>' : '')}
                ${subItem('gear', 'finances', '💶 Finances &amp; Ledger')}
              </div>
            </div>

            <div class="hub6b-drawer-group">
              <div class="hub6b-drawer-group-title ${this.activeTab === 'world' ? 'is-active' : ''}">🌍 World &amp; Wire</div>
              <div class="hub6b-drawer-sublist">
                ${subItem('world', 'standings', '🏆 WC / WCSL / COC')}
                ${subItem('world', 'fislist', '📋 FIS Points List')}
                ${subItem('world', 'scouting', '🔎 Scouting', `<span class="hub6b-drawer-meta">${totalActive.toLocaleString()}</span>`)}
                ${subItem('world', 'news', '📰 Wire &amp; Results', `<span class="hub6b-drawer-meta">${newsCount}</span>`)}
                ${subItem('world', 'hof', '🏛 Hall of Fame &amp; Archives', `<span class="hub6b-drawer-meta">${(state.hallOfFame || []).length}</span>`)}
              </div>
            </div>

            <div class="hub6b-drawer-section-label" style="margin-top:6px;">Utilities &amp; System</div>
            <div class="hub6b-drawer-utils">
              ${isOffSeason ? `<button type="button" class="fis-btn fis-btn-primary fis-btn-sm" style="grid-column:1/-1;" data-hub-offseason="1">☀ ${state?.phase && state.phase !== "IN_SEASON" && state.phase !== "OFF_SEASON_PHASE_1" ? "Resume Off-Season (" + state.phase.replace("OFF_SEASON_PHASE_", "Phase ") + "/4)" : "Start Off-Season"}</button>` : ""}
              <button type="button" class="fis-btn fis-btn-sm" data-hub-autosave="1" title="Toggle automatic saving after actions &amp; races">${this.autosaveEnabled ? '🔄 Auto: ON' : '⏸ Auto: OFF'}</button>
              <button type="button" class="fis-btn fis-btn-sm" data-hub-saves="1">📂 Saves</button>
              <button type="button" class="fis-btn fis-btn-sm" data-hub-log="1">🧾 Activity Log</button>
              <button type="button" class="fis-btn fis-btn-sm" data-hub-season-lore="1" title="Copy or save compact Season Lore JSON">📜 Season Lore JSON</button>
              <button type="button" class="fis-btn fis-btn-sm" data-hub-handbook="1">📘 Handbook</button>
              <button type="button" class="fis-btn fis-btn-sm" data-hub-settings="1">⚙ Settings &amp; Units</button>
              <button type="button" class="fis-btn fis-btn-sm hub6b-drawer-exit" style="grid-column:1/-1;" data-hub-title="1">← Return to Title Screen</button>
            </div>
          </div>
        </aside>
      </div>
    `;

    host.querySelector('[data-drawer-backdrop="1"]')?.addEventListener('click', (e) => {
      if (e.target?.getAttribute('data-drawer-backdrop') === '1') {
        audioHaptics.playClick();
        this._setDrawerOpen(false);
      }
    });
    host.querySelector('[data-drawer-close="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this._setDrawerOpen(false);
    });
    host.querySelectorAll('[data-drawer-nav]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        const tab = btn.getAttribute('data-drawer-nav');
        const sub = btn.getAttribute('data-drawer-sub') || null;
        this.switchTab(tab, sub);
      });
    });
    host.querySelector('[data-hub-offseason="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this._setDrawerOpen(false);
      this._openOffSeasonModal();
    });
    host.querySelector('[data-hub-log="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this._setDrawerOpen(false);
      this.telemetry.openHistoryModal((m, e) => this.callbacks.onToast?.(m, e));
    });
    host.querySelector('[data-hub-season-lore="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this._setDrawerOpen(false);
      this._openSeasonLoreModal();
    });
    host.querySelector('[data-hub-handbook="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this._setDrawerOpen(false);
      this.openHandbook(this._getContextualHandbookTopic());
    });
    host.querySelector('[data-hub-settings="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this._setDrawerOpen(false);
      this.callbacks.onOpenSettings?.();
    });
    host.querySelector('[data-hub-autosave="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this.autosaveEnabled = !this.autosaveEnabled;
      writeAutosavePref(this.autosaveEnabled);
      audioHaptics.setAutosaveEnabled(this.autosaveEnabled);
      this.callbacks.onToast?.(
        this.autosaveEnabled
          ? 'Auto-Save ON — progress saves automatically.'
          : 'Auto-Save OFF — use 💾 Save manually (reload to undo mistakes).'
      );
      this._renderDrawer(host);
    });
    host.querySelector('[data-hub-saves="1"]')?.addEventListener('click', async () => {
      audioHaptics.playClick();
      this._setDrawerOpen(false);
      await this.callbacks.onOpenSaves?.();
    });
    host.querySelector('[data-hub-title="1"]')?.addEventListener('click', async () => {
      audioHaptics.playClick();
      this._setDrawerOpen(false);
      this.tabs.profile?.dispose?.();
      this.tabs.world?.dispose?.();
      await this.callbacks.onExitToTitle?.({ save: this.autosaveEnabled });
    });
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
      state: this.state,
      playerOutcome,
      closeLabel: opts?.closeLabel || 'CLOSE',
      onClose: opts?.onClose || null,
      onToast: (m, e) => this.callbacks.onToast?.(m, e),
    });
  }

  _openSeasonLoreModal() {
    if (!this.state) return;
    const mount = this.modalHost || document.body;
    if (!mount) return;

    const existing = mount.querySelector('[data-season-lore-modal="1"]');
    if (existing) existing.remove();

    const payload = buildSeasonLoreJson(this.state);
    if (!payload) {
      this.callbacks.onToast?.('Unable to build season lore export.', true);
      return;
    }
    const jsonStr = JSON.stringify(payload, null, 2);
    const sizeLabel = formatCompactBytes(estimateJsonBytes(jsonStr));
    const filename = buildSeasonExportFilename(this.state);
    const seasonLabel = payload.career?.seasonLabel || String(this.state.seasonYear || '');
    const playerName = payload.player?.bio?.name || this.state.careerName || 'Career';
    const raceCount = payload.playerRaces?.length || 0;
    const podiumCount = payload.majorTourPodiums?.length || 0;
    const newsCount = payload.newsFeed?.length || 0;
    const hofCount = payload.hallOfFame?.length || 0;

    const overlay = document.createElement('div');
    overlay.setAttribute('data-season-lore-modal', '1');
    overlay.className = 'fis-modal-backdrop';
    overlay.style.zIndex = '9800';
    overlay.innerHTML = `
      <div class="fis-modal fis-panel-strong fis-panel-dual" role="dialog" aria-modal="true" aria-label="Season Lore JSON Export" style="max-width:440px; width:92vw;">
        <div class="fis-modal-head fis-navy-bar">
          <div>
            <div class="fis-display" style="font-size:17px; font-weight:800;">📜 Season Lore JSON</div>
            <div style="font-size:11px; color:rgba(255,255,255,0.74);">
              ${escapeHtml(playerName)} · ${escapeHtml(seasonLabel)} · <span class="fis-mono">${escapeHtml(sizeLabel)}</span>
            </div>
          </div>
          <button type="button" class="fis-btn fis-btn-sm" data-lore-close="1">Close</button>
        </div>
        <div style="padding:14px; display:flex; flex-direction:column; gap:12px;">
          <div style="font-size:12px; color:var(--fis-ink-muted, #475569); line-height:1.45;">
            Compact, storytelling-ready recap for Gemini (excludes the 5,000-skier roster):
          </div>
          <div style="display:grid; grid-template-columns:repeat(2, minmax(0,1fr)); gap:6px; font-size:11.5px;">
            <div class="fis-panel-soft" style="padding:7px 9px; border-radius:4px;">
              <div style="color:var(--fis-ink-muted); font-size:10px; text-transform:uppercase;">Payload Size</div>
              <div class="fis-mono" style="font-weight:800; font-size:14px;">${escapeHtml(sizeLabel)}</div>
            </div>
            <div class="fis-panel-soft" style="padding:7px 9px; border-radius:4px;">
              <div style="color:var(--fis-ink-muted); font-size:10px; text-transform:uppercase;">Your Races</div>
              <div class="fis-mono" style="font-weight:800; font-size:14px;">${raceCount}</div>
            </div>
            <div class="fis-panel-soft" style="padding:7px 9px; border-radius:4px;">
              <div style="color:var(--fis-ink-muted); font-size:10px; text-transform:uppercase;">Major Podiums</div>
              <div class="fis-mono" style="font-weight:800; font-size:14px;">${podiumCount}</div>
            </div>
            <div class="fis-panel-soft" style="padding:7px 9px; border-radius:4px;">
              <div style="color:var(--fis-ink-muted); font-size:10px; text-transform:uppercase;">Wire / HoF</div>
              <div class="fis-mono" style="font-weight:800; font-size:14px;">${newsCount} / ${hofCount}</div>
            </div>
          </div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
            <button type="button" class="fis-btn fis-btn-primary" data-lore-copy="1">📋 Copy Season JSON</button>
            <button type="button" class="fis-btn fis-btn-navy" data-lore-save="1">💾 Save .json</button>
          </div>
        </div>
      </div>
    `;

    const closeModal = ({ fromBack = false } = {}) => {
      if (!overlay.isConnected) return;
      overlay.remove();
      if (!fromBack) backStack.pop('alpine-season-lore-modal');
    };

    backStack.push('alpine-season-lore-modal', () => closeModal({ fromBack: true }));

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) {
        audioHaptics.playClick();
        closeModal();
      }
    });
    overlay.querySelector('[data-lore-close="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      closeModal();
    });

    const copyBtn = overlay.querySelector('[data-lore-copy="1"]');
    copyBtn?.addEventListener('click', async () => {
      audioHaptics.playClick();
      const res = await copyJsonToClipboard(jsonStr, {
        hostEl: mount,
        title: 'Copy Season Lore JSON',
      });
      if (res.ok) {
        copyBtn.textContent = '✓ Copied!';
        this.callbacks.onToast?.(`Copied season lore JSON (${sizeLabel})`);
        setTimeout(() => { if (copyBtn.isConnected) copyBtn.textContent = '📋 Copy Season JSON'; }, 1800);
      } else if (res.method === 'manual_modal') {
        this.callbacks.onToast?.('Select All & Copy from the dialog.');
      } else {
        this.callbacks.onToast?.('Clipboard unavailable on this device.', true);
      }
    });

    const saveBtn = overlay.querySelector('[data-lore-save="1"]');
    saveBtn?.addEventListener('click', async () => {
      audioHaptics.playClick();
      const res = await exportJsonFile(filename, jsonStr);
      if (res.ok) {
        saveBtn.textContent = res.method === 'share' ? '✓ Shared!' : '✓ Saved!';
        this.callbacks.onToast?.(`${res.method === 'share' ? 'Shared' : 'Saved'} ${filename} (${sizeLabel})`);
        setTimeout(() => { if (saveBtn.isConnected) saveBtn.textContent = '💾 Save .json'; }, 1800);
      } else if (!res.cancelled) {
        this.callbacks.onToast?.('File export is unavailable on this browser.', true);
      }
    });

    mount.appendChild(overlay);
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
    const costNote = spent > 0 ? ` · Travel deposits: ${formatMoney(spent)} (refunded on withdrawal)` : '';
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
    if (!this.offSeasonWizard) {
      this.offSeasonWizard = new OffSeasonWizardModal(this.modalHost, {
        onToast: (msg, isErr) => this.callbacks.onToast?.(msg, isErr),
        onBusy: (on, t, s) => this.callbacks.onBusy?.(on, t, s),
        onPersistStep: async ({ telemetryTitle } = {}) => {
          await this.onStateMutated({
            persist: true,
            suppressPopup: true,
            telemetryTitle: telemetryTitle || 'Off-Season Update',
          });
        },
        onSeasonLaunched: async () => {
          await this.onStateMutated({
            persist: true,
            suppressPopup: true,
            telemetryTitle: 'New Season Launched',
          });
          this.callbacks.onToast?.(`Welcome to the ${this.state.seasonYear}/${String(this.state.seasonYear + 1).slice(-2)} FIS Season!`);
        },
      });
    }
    this.offSeasonWizard.hostEl = this.modalHost;
    this.offSeasonWizard.open(this.state);
  }

  render() {
    const state = this.state;
    if (!state || !this.hubEl) return;

    // Preserve active off-season wizard DOM if a background persist re-renders the hub shell
    const prevModalHost = this.modalHost;
    const preserveWizardDom = Boolean(
      this.offSeasonWizard &&
      prevModalHost &&
      prevModalHost.childNodes.length > 0 &&
      (this.offSeasonWizard.isOpen || prevModalHost.querySelector('[data-os-close], [data-os-phase], .os-wizard, .hub6b-modal'))
    );
    const preservedWizardNodes = preserveWizardDom ? Array.from(prevModalHost.childNodes) : [];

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
    const hasSquadOffer = isActionableSquadOffer(state?.pendingSquadOffer);
    const hasMenuAlert = hasSquadOffer || isOffSeason;
    const locLabel = this._getActiveSectionLabel();

    this.hubEl.innerHTML = `
      <div class="hub6b-shell">
        <!-- 1. Single-Row Persistent Broadcast Header -->
        <header class="hub-header-bar fis-navy-bar" style="border-bottom-color:${accent};">
          <div class="hub-id-block">
            <button
              type="button"
              class="hub6b-menu-trigger"
              data-hub-menu-open="1"
              aria-label="Open Career Navigation Menu"
              aria-expanded="${this.drawerOpen ? 'true' : 'false'}"
              title="Navigation &amp; Utilities"
            >
              <span class="hub6b-hamburger-icon" aria-hidden="true">
                <span></span><span></span><span></span>
              </span>
              ${hasMenuAlert ? '<span class="hub6b-menu-dot" aria-hidden="true"></span>' : ''}
            </button>
            <div class="hub-accent-pip" style="background:${accent};"></div>
            ${flagImgHtml(player?.nationality || 'AUT', 'fis-flag fis-flag-lg')}
            <div style="min-width:0;">
              <div class="hub-athlete-name">${formatAthleteNameHtml(player || { name: 'Racer' })}</div>
              <div class="hub-athlete-sub">
                <span>${escapeHtml(nat.code)} · ${player?.gender === 'W' ? 'W' : 'M'} · ${player?.age ?? 17}y</span>
                <span class="fis-badge fis-badge-blue">${escapeHtml(tierTag)}</span>
                <span class="fis-badge hub6b-region-badge" style="background:rgba(255,255,255,0.14);">${escapeHtml(String(state.travel?.currentRegion || 'ALPS').toUpperCase())}</span>
                <span class="hub6b-loc-pill">${escapeHtml(locLabel)}</span>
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
            <button type="button" class="hub-kpi hub-kpi-btn" data-hub-inbox="1" title="Open Wire &amp; Results">
              <small>Inbox</small>
              <strong>${unread}</strong>
            </button>

            <div class="hub6b-header-actions">
              ${isOffSeason ? '<button type="button" class="fis-btn fis-btn-primary fis-btn-sm" data-hub-offseason="1">☀ Off-Season</button>' : ''}
              <button type="button" class="fis-btn ${this.hasUnsavedChanges ? 'fis-btn-primary ' : 'hub6b-btn-header '}fis-btn-sm" data-hub-save="1">${this.hasUnsavedChanges ? '💾 Save*' : '💾 Save'}</button>
            </div>
          </div>
        </header>

        <!-- 2. Active Tab Workspace -->
        <div class="hub6b-workspace" data-hub-workspace="1"></div>

        <!-- 3. Slide-Over Navigation & Utility Drawer Host -->
        <div data-hub-drawer-host="1"></div>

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
    if (this.offSeasonWizard) this.offSeasonWizard.hostEl = this.modalHost;
    if (preservedWizardNodes.length > 0 && this.modalHost) {
      for (const node of preservedWizardNodes) this.modalHost.appendChild(node);
    }

    // Render active tab into workspace
    const workspace = this.hubEl.querySelector('[data-hub-workspace="1"]');
    this.tabs[this.activeTab]?.render(workspace, state);

    // Sync drawer if currently open
    if (this.drawerOpen) {
      this._renderDrawer(this.hubEl.querySelector('[data-hub-drawer-host="1"]'));
    }

    // Wire single-header chrome
    this.hubEl.querySelector('[data-hub-menu-open="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this._setDrawerOpen(!this.drawerOpen);
    });

    this.hubEl.querySelector('[data-hub-inbox="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this.switchTab('world', 'news');
    });

    this.hubEl.querySelector('[data-hub-offseason="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this._openOffSeasonModal();
    });

    this.hubEl.querySelector('[data-hub-save="1"]')?.addEventListener('click', async () => {
      audioHaptics.playClick();
      await this.callbacks.onManualSave?.(this.state, this.slotId);
      this.hasUnsavedChanges = false;
      this.render();
    });
  }
}
