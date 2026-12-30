import { SettingsModal } from './settingsModal.js';
// Step 6A Landscape App Shell, Title Screen, Router & Minimal Step 6B Hub Header Shell

import { getPlayerAthlete, buildCareerSummary, migrateCareerPalmares } from '../engine/career/careerState.js';
import { getEligibleEventsForPlayer } from '../engine/career/careerLoop.js';
import { getDefaultSaveStore } from '../engine/career/saveStore.js';
import {
  escapeHtml, flagImgHtml, formatAthleteNameHtml, formatMoney } from './fisFormat.js';
import { getNationInfo } from './nationCatalog.js';
import { SaveManagerModal } from './saveManagerModal.js';
import { CharacterCreator } from './characterCreator.js';
import { CareerHub } from './careerHub.js';
import { audioHaptics } from './audioHaptics.js';

const ACTIVE_SLOT_KEY = 'alpine_sim_active_slot_v1';

const TIER_LABELS = {
  entry: 'ENL',
  fis: 'FIS',
  ec: 'COC',
  wc: 'WC',
};

function formatEur(val) {
  return formatMoney(val);
}  function formatShortDate(iso) { if (!iso) return '—'; const d = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function countUnreadInbox(state) {
  let count = 0;
  if (state?.pendingSquadOffer) count += 1;
  const offersBySlot = state?.pendingSponsorOffers?.offersBySlot;
  if (offersBySlot && typeof offersBySlot === 'object') {
    for (const list of Object.values(offersBySlot)) {
      if (Array.isArray(list) && list.length > 0) count += 1;
    }
  }
  const news = Array.isArray(state?.newsFeed) ? state.newsFeed : [];
  count += Math.min(news.length, 5);
  return count;
}

function buildInboxPreview(state) {
  const items = [];
  if (state?.pendingSquadOffer) {
    const o = state.pendingSquadOffer;
    items.push({
      tag: 'FEDERATION',
      title: `National Squad Offer: ${o.offeredTier || o.tier || 'Team Selection'}`,
      detail: 'Review funding & calendar terms in Step 6B Hub.',
    });
  }
  const offersBySlot = state?.pendingSponsorOffers?.offersBySlot;
  if (offersBySlot) {
    const slots = Object.entries(offersBySlot).filter(([, list]) => Array.isArray(list) && list.length > 0);
    if (slots.length > 0) {
      items.push({
        tag: 'SPONSORS',
        title: `${slots.length} Equipment / Sponsor Slot${slots.length === 1 ? '' : 's'} Open`,
        detail: slots.map(([slot, list]) => `${slot} (${list.length} offers)`).join(' · '),
      });
    }
  }
  const news = Array.isArray(state?.newsFeed) ? [...state.newsFeed].reverse().slice(0, 3) : [];
  for (const n of news) {
    items.push({
      tag: n.type || 'FIS NEWS',
      title: n.headline || 'Season update',
      detail: formatShortDate(n.date),
    });
  }
  return items;
}

function findNextRace(state) {
  if (!state) return null;
  const today = state.currentDate || '2026-10-01';
  const player = getPlayerAthlete(state);
  const entered = new Set(state.playerSchedule?.enteredEventIds || []);
  const allEvents = state.calendar?.inSeasonEvents || state.calendar?.events || [];

  // 1. Next entered race on or after currentDate
  const nextEntered = allEvents
    .filter((e) => entered.has(e.id) && e.date >= today)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))[0];
  if (nextEntered) return { event: nextEntered, entered: true };

  // 2. Next eligible race via careerLoop selector
  try {
    const eligible = getEligibleEventsForPlayer(state, { includeEntered: true });
    const nextElig = (eligible || [])
      .filter((e) => e.date >= today)
      .sort((a, b) => String(a.date).localeCompare(String(b.date)))[0];
    if (nextElig) return { event: nextElig, entered: false };
  } catch {
    // Fallback below
  }

  // 3. Fallback: next gender-matching race on calendar
  const gender = player?.gender;
  const nextAny = allEvents
    .filter((e) => e.date >= today && (!gender || !e.gender || e.gender === gender))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))[0];
  return nextAny ? { event: nextAny, entered: false } : null;
}

class CareerApp {
  constructor() {
    this.store = getDefaultSaveStore();
    this.saves = [];
    this.activeCareer = null;
    this.activeSlotId = null;
    this.currentView = 'title';
    this.toastTimer = null;

    this.shellEl = document.getElementById('alpineShell');
    this.titleEl = document.getElementById('viewTitle');
    this.creatorEl = document.getElementById('viewCreator');
    this.hubEl = document.getElementById('viewHub');
    this.broadcastEl = document.getElementById('viewBroadcast');
    this.modalEl = document.getElementById('saveModalRoot');
    this.settingsModalEl = document.getElementById('settingsModalRoot');
    this.busyEl = document.getElementById('busyOverlay');
    this.busyTitleEl = document.getElementById('busyTitle');
    this.busySubEl = document.getElementById('busySub');
    this.toastEl = document.getElementById('shellToast');

    this.saveModal = new SaveManagerModal(this.modalEl, {
      onLoadSlot: async (state, slotId) => {
        await this.enterHub(state, slotId);
      },
      onSavesChanged: async () => {
        await this.refreshSavesList();
        if (this.currentView === 'title') this.renderTitle();
      },
      onToast: (msg, isError) => this.showToast(msg, isError),
      onBusy: (on, title, sub) => this.setBusy(on, title, sub),
    });

    this.settingsModal = new SettingsModal(this.settingsModalEl, {
      onChanged: () => {
        this.careerHub?.syncPrefsAndRender?.();
        if (this.currentView === 'title') this.renderTitle();
      },
    });

    this.careerHub = new CareerHub(this.hubEl, {
      broadcastEl: this.broadcastEl,
      callbacks: {
        onToast: (msg, isError) => this.showToast(msg, isError),
        onBusy: (on, title, sub) => this.setBusy(on, title, sub),
        onOpenSettings: () => this.settingsModal?.open({ showAutosave: true }),
        onAutosave: async (state, slotId) => {
          try {
            await this.store.saveCareer(state, { slotId });
          } catch (err) {
            console.warn('Autosave warning:', err);
          }
        },
        onManualSave: async (state, slotId) => {
          this.setBusy(true, 'Saving Career...', `Writing ${slotId} to IndexedDB`);
          try {
            await this.store.saveCareer(state, { slotId });
            await this.refreshSavesList();
            audioHaptics.playFinish(true);
            this.showToast(`Saved "${slotId}" to IndexedDB.`);
          } catch (err) {
            this.showToast(`Save failed: ${err.message}`, true);
          } finally {
            this.setBusy(false);
          }
        },
        onOpenSaves: async () => {
          await this.saveModal.open();
        },
        onExitToTitle: async ({ save = true } = {}) => {
          if (this.activeCareer && this.activeSlotId) {
            if (save) { try { await this.store.saveCareer(this.activeCareer, { slotId: this.activeSlotId }); } catch {} }
          }
          await this.refreshSavesList();
          this.showView('title');
        },
      },
    });

    this.creator = new CharacterCreator(this.creatorEl, {
      onCancel: () => {
        this.showView('title');
      },
      onCareerCreated: async (state, slotId) => {
        await this.refreshSavesList();
        await this.enterHub(state, slotId);
        this.showToast('Career saved to "' + slotId + '".');
      },
      onToast: (msg, isError) => this.showToast(msg, isError),
      onBusy: (on, title, sub) => this.setBusy(on, title, sub),
    });
  }

  async init() {
    // Request landscape lock on Capacitor / Android WebView
    audioHaptics.lockLandscape();
    document.addEventListener('pointerdown', () => audioHaptics.lockLandscape(), { once: true });

    await this.refreshSavesList();

    // Support reload persistence: if user reloaded while on #hub, restore last active slot
    const hash = window.location.hash;
    const savedActiveSlot = this._getLastActiveSlot();
    if (hash === '#hub' && savedActiveSlot) {
      const exists = this.saves.some((s) => s.slotId === savedActiveSlot);
      if (exists) {
        await this.loadAndEnterHub(savedActiveSlot, { silent: true });
        return;
      }
    }

    this.showView('title');
  }

  _getLastActiveSlot() {
    try {
      return localStorage.getItem(ACTIVE_SLOT_KEY) || null;
    } catch {
      return null;
    }
  }

  _setLastActiveSlot(slotId) {
    try {
      if (slotId) localStorage.setItem(ACTIVE_SLOT_KEY, slotId);
      else localStorage.removeItem(ACTIVE_SLOT_KEY);
    } catch {}
  }

  async refreshSavesList() {
    try {
      this.saves = await this.store.listSaves();
    } catch (err) {
      console.error('listSaves error:', err);
      this.saves = [];
    }
  }

  setBusy(on, title = 'Working...', sub = '') {
    if (!this.busyEl) return;
    if (on) {
      if (this.busyTitleEl) this.busyTitleEl.textContent = title;
      if (this.busySubEl) this.busySubEl.textContent = sub;
      this.busyEl.classList.remove('hidden');
    } else {
      this.busyEl.classList.add('hidden');
    }
  }

  showToast(message, isError = false) {
    if (!this.toastEl) return;
    clearTimeout(this.toastTimer);
    this.toastEl.textContent = message;
    this.toastEl.classList.toggle('toast-error', Boolean(isError));
    this.toastEl.classList.remove('hidden');
    this.toastTimer = setTimeout(() => {
      this.toastEl.classList.add('hidden');
    }, 2800);
  }

  showView(viewName) {
    this.currentView = viewName;
    this.titleEl.classList.toggle('hidden', viewName !== 'title');
    this.creatorEl.classList.toggle('hidden', viewName !== 'creator');
    this.hubEl.classList.toggle('hidden', viewName !== 'hub');

    const nextHash = '#' + viewName;
    if (window.location.hash !== nextHash) {
      history.replaceState(null, '', nextHash);
    }

    if (viewName === 'title') {
      this.shellEl?.style.setProperty('--player-accent', '#0072CE');
      this.renderTitle();
    }
  }

  renderTitle() {
    const latest = this.saves[0] || null;
    const sfxOn = audioHaptics.prefs.sfx;
    const hapOn = audioHaptics.prefs.haptics;

    const continueHtml = latest
      ? `
        <button type="button" id="btnContinueCareer" class="title-continue-card">
          <div class="title-continue-top">
            <span class="title-continue-label">▶ Continue Most Recent Career</span>
            <span class="fis-badge fis-badge-blue">${escapeHtml(TIER_LABELS[latest.playerTier] || String(latest.playerTier || 'ENL').toUpperCase())}</span>
          </div>
          <div class="title-continue-athlete">
            ${flagImgHtml(latest.playerNationality, 'fis-flag fis-flag-lg')}
            <span>${formatAthleteNameHtml(latest.playerName)}</span>
          </div>
          <div class="title-continue-meta">
            <span>${escapeHtml(latest.seasonLabel || '2026/27')}</span>
            <span>·</span>
            <span class="fis-mono">${escapeHtml(formatShortDate(latest.currentDate))}</span>
            <span>·</span>
            <span class="fis-mono">${formatEur(latest.balanceEur)}</span>
          </div>
        </button>
      `
      : `
        <div class="fis-panel" style="padding:10px 12px; background:rgba(8,18,36,0.06); border-left:3px solid var(--fis-alpine-blue);">
          <div class="fis-display" style="font-size:13px; color:var(--fis-longines-navy);">No Career Save Found</div>
          <div style="font-size:11.5px; color:var(--fis-ink-muted); margin-top:2px;">
            Start a New Career below or import a JSON backup in Manage Saves.
          </div>
        </div>
      `;

    this.titleEl.innerHTML = `
      <div class="title-layout">
        <!-- Left Hero -->
        <section class="title-hero">
          <div class="title-kicker">2026–27 Audi FIS Alpine Ski World Cup · Longines Timing</div>
          <h1 class="title-wordmark">ALPINE<span>-SIM</span></h1>
          <p class="title-subtitle">
            Full-career alpine ski racing simulation powered by the v2.0 Forward Sector Physics Engine,
            Oct 1, 2026 FIS List 466 roster, and live broadcast timing.
          </p>
          <div class="title-telemetry-strip">
            <div class="title-stat-chip"><small>Active Roster</small><strong>5,001 Skiers</strong></div>
            <div class="title-stat-chip"><small>FIS Venues</small><strong>250 Mountains</strong></div>
            <div class="title-stat-chip"><small>Federations</small><strong>95+ Nations</strong></div>
          </div>
          <div class="title-footer-bar">
            <button type="button" id="btnToggleSfx" class="fis-btn fis-btn-ghost fis-btn-sm">
              ${sfxOn ? '🔊 SFX On' : '🔇 SFX Off'}
            </button>
            <button type="button" id="btnToggleHaptics" class="fis-btn fis-btn-ghost fis-btn-sm">
              ${hapOn ? '📳 Haptics On' : '📴 Haptics Off'}
            </button>
            <button type="button" id="btnTitleSettings" class="fis-btn fis-btn-ghost fis-btn-sm">
              ⚙ Settings
            </button>
            <a href="./weekend.html" class="fis-btn fis-btn-ghost fis-btn-sm" style="margin-left:auto; opacity:0.82;">
              Sandbox
            </a>
          </div>
        </section>

        <!-- Right Frosted Command Panel -->
        <nav class="title-menu-card fis-panel-strong fis-panel-dual" aria-label="Main Menu">
          ${continueHtml}

          <div class="title-menu-grid">
            <button type="button" id="btnNewCareer" class="fis-btn fis-btn-primary title-menu-btn span-2">
              <span>⛷ New Career</span>
              <span class="title-btn-sub">Custom or Real 2026 Skier</span>
            </button>

            <button type="button" id="btnManageSaves" class="fis-btn title-menu-btn">
              <span>💾 Load / Saves</span>
              <span class="title-btn-sub">${this.saves.length}</span>
            </button>

            <a href="./broadcast.html" id="btnQuickBroadcast" class="fis-btn fis-btn-navy title-menu-btn">
              <span>📺 Quick Race</span>
              <span class="title-btn-sub">Broadcast</span>
            </a>
          </div>
        </nav>
      </div>
    `;

    this.titleEl.querySelector('#btnContinueCareer')?.addEventListener('click', async () => {
      audioHaptics.playClick();
      if (latest?.slotId) {
        await this.loadAndEnterHub(latest.slotId);
      }
    });

    this.titleEl.querySelector('#btnNewCareer')?.addEventListener('click', async () => {
      audioHaptics.playClick();
      this.showView('creator');
      await this.creator.open();
    });

    this.titleEl.querySelector('#btnManageSaves')?.addEventListener('click', async () => {
      audioHaptics.playClick();
      await this.saveModal.open();
    });

    this.titleEl.querySelector('#btnQuickBroadcast')?.addEventListener('click', () => {
      audioHaptics.playClick();
    });

    this.titleEl.querySelector('#btnToggleSfx')?.addEventListener('click', () => {
      audioHaptics.setSfxEnabled(!audioHaptics.prefs.sfx);
      audioHaptics.playClick();
      this.renderTitle();
    });

    this.titleEl.querySelector('#btnToggleHaptics')?.addEventListener('click', () => {
      audioHaptics.setHapticsEnabled(!audioHaptics.prefs.haptics);
      audioHaptics.playClick();
      this.renderTitle();
    });

    this.titleEl.querySelector('#btnTitleSettings')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this.settingsModal?.open({ showAutosave: false });
    });
  }

  async loadAndEnterHub(slotId, { silent = false } = {}) {
    if (!silent) {
      this.setBusy(true, 'Loading Career...', `Restoring ${slotId} from IndexedDB`);
    }
    try {
      const state = await this.store.loadCareer(slotId);
      if (!state) {
        this.showToast(`Could not load save slot "${slotId}".`, true);
        this.showView('title');
        return;
      }
      await this.enterHub(state, slotId);
    } catch (err) {
      console.error(err);
      this.showToast(`Load error: ${err.message}`, true);
      this.showView('title');
    } finally {
      this.setBusy(false);
    }
  }

  async enterHub(state, slotId) {
    migrateCareerPalmares(state);
    this.activeCareer = state;
    this.activeSlotId = slotId || state.slotId || 'slot_1';
    this._setLastActiveSlot(this.activeSlotId);

    const accent = state.playerCustomization?.helmetColor || '#0072CE';
    this.shellEl?.style.setProperty('--player-accent', accent);

    this.showView('hub');
    this.renderHubShell();
  }

  renderHubShell() {
    if (!this.activeCareer) return;
    this.careerHub.mount(this.activeCareer, this.activeSlotId);
  }
}

const app = new CareerApp();
app.init().catch((err) => { console.error(err); if (window.__alpineBootTrap) window.__alpineBootTrap(err && err.stack ? err.stack : err); });
