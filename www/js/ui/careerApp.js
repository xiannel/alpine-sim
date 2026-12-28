// Step 6A Landscape App Shell, Title Screen, Router & Minimal Step 6B Hub Header Shell

import {
  getPlayerAthlete,
  buildCareerSummary,
} from '../engine/career/careerState.js';
import { getEligibleEventsForPlayer } from '../engine/career/careerLoop.js';
import { getDefaultSaveStore } from '../engine/career/saveStore.js';
import {
  escapeHtml,
  flagImgHtml,
  formatAthleteNameHtml,
} from './fisFormat.js';
import { getNationInfo } from './nationCatalog.js';
import { SaveManagerModal } from './saveManagerModal.js';
import { CharacterCreator } from './characterCreator.js';
import { audioHaptics } from './audioHaptics.js';

const ACTIVE_SLOT_KEY = 'alpine_sim_active_slot_v1';

const TIER_LABELS = {
  entry: 'ENL',
  fis: 'FIS',
  ec: 'COC',
  wc: 'WC',
};

function formatEur(val) {
  const n = Math.round(Number(val) || 0);
  const sign = n < 0 ? '-' : '';
  return `${sign}€${Math.abs(n).toLocaleString()}`; }  function formatShortDate(iso) { if (!iso) return '—'; const d = new Date(`${iso}T12:00:00Z`);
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
    this.modalEl = document.getElementById('saveModalRoot');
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
            <div class="title-stat-chip"><small>FIS Venues</small><strong>106 Mountains</strong></div>
            <div class="title-stat-chip"><small>Federations</small><strong>95+ Nations</strong></div>
          </div>
          <div class="title-footer-bar">
            <button type="button" id="btnToggleSfx" class="fis-btn fis-btn-ghost fis-btn-sm">
              ${sfxOn ? '🔊 SFX On' : '🔇 SFX Off'}
            </button>
            <button type="button" id="btnToggleHaptics" class="fis-btn fis-btn-ghost fis-btn-sm">
              ${hapOn ? '📳 Haptics On' : '📴 Haptics Off'}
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
    this.activeCareer = state;
    this.activeSlotId = slotId || state.slotId || 'slot_1';
    this._setLastActiveSlot(this.activeSlotId);

    const accent = state.playerCustomization?.helmetColor || '#0072CE';
    this.shellEl?.style.setProperty('--player-accent', accent);

    this.showView('hub');
    this.renderHubShell();
  }

  renderHubShell() {
    const state = this.activeCareer;
    if (!state) return;

    const player = getPlayerAthlete(state);
    const summary = buildCareerSummary(state);
    const nat = getNationInfo(player?.nationality || 'AUT');
    const accent = state.playerCustomization?.helmetColor || '#0072CE';
    const tierTag = TIER_LABELS[player?.tier] || String(player?.tier || 'ENL').toUpperCase();

    const fatigue = Math.round(Number(player?.condition?.acuteFatigue ?? 0));
    const fatigueClass = fatigue >= 65 ? 'kpi-red' : fatigue >= 35 ? 'kpi-amber' : 'kpi-green';
    const balance = player?.finances?.balanceEur ?? 0;
    const unreadCount = countUnreadInbox(state);
    const inboxItems = buildInboxPreview(state);
    const nextRaceInfo = findNextRace(state);

    const fisPts = summary?.player?.fisPoints || player?.fis?.points || {};
    const visLabel = String(state.visibilityMode || 'authentic').replace('_', ' ').toUpperCase();

    const nextRaceHtml = nextRaceInfo?.event
      ? `
        <div class="hub-next-race-box">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
            <span class="fis-badge fis-badge-blue">${escapeHtml(nextRaceInfo.event.category || 'FIS')} ·${escapeHtml(nextRaceInfo.event.discipline || 'GS')}</span>
            <span class="fis-mono" style="font-size:12px; font-weight:700;">${escapeHtml(formatShortDate(nextRaceInfo.event.date))}</span>
          </div>
          <div class="fis-display" style="font-size:17px; margin-top:4px; color:var(--fis-navy-950);">
            ${escapeHtml(nextRaceInfo.event.venueName || nextRaceInfo.event.name || nextRaceInfo.event.venueId || 'Scheduled Race')}
          </div>
          <div style="font-size:11.5px; color:var(--fis-ink-muted); margin-top:2px;">
            ${nextRaceInfo.entered ? '✓ Confirmed on your race schedule' : 'Next eligible calendar event · Entry opens in Step 6B Calendar'}
          </div>
        </div>
      `
      : `
        <div class="hub-next-race-box">
          <div class="fis-display" style="font-size:15px;">No Upcoming Race Scheduled</div>
          <div style="font-size:11.5px; color:var(--fis-ink-muted);">Calendar scheduling activates in Step 6B.</div>
        </div>
      `;

    this.hubEl.innerHTML = `
      <div class="hub-shell">
        <!-- Step 6B Hub Header Shell -->
        <header class="hub-header-bar fis-navy-bar" style="border-bottom-color:${accent};">
          <div class="hub-id-block">
            <div class="hub-accent-pip" style="background:${accent};"></div>
            ${flagImgHtml(player?.nationality || 'AUT', 'fis-flag fis-flag-lg')}
            <div style="min-width:0;">
              <div class="hub-athlete-name">${formatAthleteNameHtml(player || { name: 'Racer' })}</div>
              <div class="hub-athlete-sub">
                <span>${escapeHtml(nat.code)} · ${player?.gender === 'W' ? 'Women' : 'Men'} · Age ${player?.age ?? 17}</span>
                <span class="fis-badge fis-badge-blue">${escapeHtml(tierTag)}</span>
                <span class="fis-badge" style="background:rgba(255,255,255,0.14);">${escapeHtml(visLabel)}</span>
              </div>
            </div>
          </div>

          <div class="hub-telemetry">
            <div class="hub-kpi">
              <small>${escapeHtml(summary.seasonLabel || '2026/27')}</small>
              <strong>${escapeHtml(formatShortDate(state.currentDate))}</strong>
            </div>
            <div class="hub-kpi">
              <small>Balance</small>
              <strong class="kpi-green">${formatEur(balance)}</strong>
            </div>
            <div class="hub-kpi">
              <small>Fatigue</small>
              <strong class="${fatigueClass}">${fatigue}%</strong>
            </div>
            <div class="hub-kpi">
              <small>Inbox</small>
              <strong>${unreadCount} Unread</strong>
            </div>
          </div>
        </header>

        <!-- Minimal Verification Body (Ready for Step 6B Hub Modules) -->
        <div class="hub-body-grid">
          <section class="hub-card fis-panel-strong fis-panel-dual">
            <div class="creator-section-title">
              <span>Next Scheduled Race</span>
              <span class="fis-mono" style="font-size:11px; color:var(--fis-ink-muted);">Slot: ${escapeHtml(this.activeSlotId)}</span>
            </div>
            ${nextRaceHtml}

            <div class="creator-section-title" style="margin-top:2px;">
              <span>Current FIS Points (Published List)</span>
              <span style="font-size:11px; color:var(--fis-ink-muted);">${summary.activeRosterCount.toLocaleString()} Active Skiers</span>
            </div>
            <div class="fis-grid-4">
              ${['DH', 'SG', 'GS', 'SL'].map((d) => {
                const v = Number(fisPts[d] ?? 999.99);
                return `
                  <div class="fis-disc-cell">
                    <small>${d}</small>
                    <strong>${v >= 999 ? '999.0' : v.toFixed(2)}</strong>
                  </div>
                `;
              }).join('')}
            </div>

            <div style="margin-top:auto; display:flex; flex-wrap:wrap; gap:8px; padding-top:6px; border-top:1px solid var(--fis-glass-divider);">
              <button type="button" id="hubBtnSaveNow" class="fis-btn fis-btn-primary fis-btn-sm">💾 Save Now</button>
              <button type="button" id="hubBtnSaves" class="fis-btn fis-btn-sm">📂 Manage Saves</button>
              <a href="./broadcast.html" class="fis-btn fis-btn-navy fis-btn-sm">📺 Quick Broadcast</a>
              <button type="button" id="hubBtnTitle" class="fis-btn fis-btn-sm" style="margin-left:auto;">← Title Screen</button>
            </div>
          </section>

          <aside class="hub-card fis-panel-strong">
            <div class="creator-section-title">
              <span>Career Inbox &amp; Persistence Check</span>
              <span class="fis-badge fis-badge-green">${unreadCount} New</span>
            </div>
            <div class="hub-inbox-list">
              ${inboxItems.map((it) => `
                <div class="hub-inbox-item">
                  <div style="display:flex; justify-content:space-between; gap:6px; margin-bottom:2px;">
                    <strong class="fis-display" style="font-size:12px; color:var(--fis-longines-navy);">${escapeHtml(it.tag)}</strong>
                    <span style="font-size:10.5px; color:var(--fis-ink-muted);">${escapeHtml(it.detail)}</span>
                  </div>
                  <div style="font-weight:600;">${escapeHtml(it.title)}</div>
                </div>
              `).join('')}
            </div>
            <div style="margin-top:auto; font-size:11.5px; color:var(--fis-ink-muted); background:rgba(10,22,40,0.05); padding:7px 9px; border-radius:2px;">
              <strong>Step 6A Ready:</strong> Reload this page now to confirm automatic IndexedDB reload straight back into this Hub shell. Step 6B will mount the Day Loop, Training, Sponsors &amp; Calendar directly inside this workspace.
            </div>
          </aside>
        </div>
      </div>
    `;

    this.hubEl.querySelector('#hubBtnSaveNow')?.addEventListener('click', async () => {
      audioHaptics.playClick();
      this.setBusy(true, 'Saving Career...', `Writing ${this.activeSlotId} to IndexedDB`);
      try {
        await this.store.saveCareer(this.activeCareer, { slotId: this.activeSlotId });
        await this.refreshSavesList();
        audioHaptics.playFinish(true);
        this.showToast(`Saved "${this.activeSlotId}" to IndexedDB.`);
      } catch (err) {
        this.showToast(`Save failed: ${err.message}`, true);
      } finally {
        this.setBusy(false);
      }
    });

    this.hubEl.querySelector('#hubBtnSaves')?.addEventListener('click', async () => {
      audioHaptics.playClick();
      await this.saveModal.open();
    });

    this.hubEl.querySelector('#hubBtnTitle')?.addEventListener('click', async () => {
      audioHaptics.playClick();
      await this.refreshSavesList();
      this.showView('title');
    });
  }
}

const app = new CareerApp();
app.init().catch((err) => { console.error(err); if (window.__alpineBootTrap) window.__alpineBootTrap(err && err.stack ? err.stack : err); });
