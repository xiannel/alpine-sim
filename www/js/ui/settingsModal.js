// Step 6C.1: Player QoL Settings Modal (Units, Currency, Default Broadcast Speed, Audio, Haptics, Auto-Save)

import { audioHaptics, BROADCAST_SPEED_OPTIONS } from './audioHaptics.js';
import { formatMoney, formatSpeedKmh, EUR_TO_CHF_RATE } from './fisFormat.js';
import { backStack } from './backStack.js';

const BACK_ID = 'alpine-settings-modal';

export class SettingsModal {
  constructor(hostEl, { onChanged = null, showAutosave = true } = {}) {
    this.hostEl = hostEl;
    this.onChanged = onChanged;
    this.showAutosave = showAutosave;
    this.isOpen = false;
  }

  open({ showAutosave = null } = {}) {
    if (!this.hostEl) return;
    if (showAutosave !== null) this.showAutosave = Boolean(showAutosave);
    this.isOpen = true;
    backStack.push(BACK_ID, () => this.close({ fromBack: true }));
    this.render();
  }

  close({ fromBack = false, silentHistory = false } = {}) {
    if (!this.isOpen) return;
    this.isOpen = false;
    if (!fromBack) backStack.pop(BACK_ID, { silentHistory });
    if (this.hostEl) this.hostEl.innerHTML = '';
  }

  render() {
    if (!this.isOpen || !this.hostEl) return;
    const p = audioHaptics.prefs;
    const autosaveOn = audioHaptics.getAutosaveEnabled();
    const speedPreview = formatSpeedKmh(138.4);
    const moneyPreview = formatMoney(25000);

    this.hostEl.innerHTML = `
      <div class="hub6b-modal-backdrop" data-set-backdrop="1">
        <div class="hub6b-modal-card fis-panel-strong set6c-modal" role="dialog" aria-modal="true" aria-label="Settings & Preferences">
          <div class="hub6b-modal-head">
            <div>
              <div style="font-size:10px; letter-spacing:0.1em; opacity:0.82;">ALPINE-SIM · PLAYER PREFERENCES</div>
              <div class="fis-display" style="font-size:18px; margin-top:2px;">⚙ Settings &amp; Display QoL</div>
            </div>
            <button type="button" class="fis-btn fis-btn-sm" data-set-close="1" style="background:rgba(255,255,255,0.14); color:#fff; border-color:rgba(255,255,255,0.3);">✕ Done</button>
          </div>

          <div class="hub6b-modal-body set6c-body">
            <div class="set6c-grid">
              <!-- Speed Units -->
              <div class="set6c-card">
                <div class="set6c-card-head">
                  <span class="set6c-title">Speed Units</span>
                  <span class="set6c-preview fis-mono">${speedPreview}</span>
                </div>
                <div class="set6c-desc">Applied to Live FIS Broadcast speed traps, Top-3 trap boards &amp; run telemetry.</div>
                <div class="set6c-seg">
                  <button type="button" class="set6c-opt ${p.speedUnit === 'kmh' ? 'is-active' : ''}" data-set-speedunit="kmh">km/h (FIS)</button>
                  <button type="button" class="set6c-opt ${p.speedUnit === 'mph' ? 'is-active' : ''}" data-set-speedunit="mph">mph</button>
                </div>
              </div>

              <!-- Currency Display -->
              <div class="set6c-card">
                <div class="set6c-card-head">
                  <span class="set6c-title">Display Currency</span>
                  <span class="set6c-preview fis-mono">${moneyPreview}</span>
                </div>
                <div class="set6c-desc">Display conversion (1 EUR = ${EUR_TO_CHF_RATE.toFixed(2)} CHF). Underlying FIS ledger stays canonical EUR.</div>
                <div class="set6c-seg">
                  <button type="button" class="set6c-opt ${p.currency === 'EUR' ? 'is-active' : ''}" data-set-currency="EUR">EUR (€)</button>
                  <button type="button" class="set6c-opt ${p.currency === 'CHF' ? 'is-active' : ''}" data-set-currency="CHF">CHF (Fr.)</button>
                </div>
              </div>

              <!-- Default Broadcast Speed -->
              <div class="set6c-card">
                <div class="set6c-card-head">
                  <span class="set6c-title">Default Broadcast Speed</span>
                  <span class="set6c-preview fis-mono">${p.broadcastSpeed}x</span>
                </div>
                <div class="set6c-desc">Initial playback rate when entering a live race broadcast (adjustable mid-run).</div>
                <div class="set6c-seg set6c-seg-4">
                  ${BROADCAST_SPEED_OPTIONS.map((spd) => `
                    <button type="button" class="set6c-opt ${p.broadcastSpeed === spd ? 'is-active' : ''}" data-set-bspeed="${spd}">${spd}x</button>
                  `).join('')}
                </div>
              </div>

              <!-- Audio & Haptics -->
              <div class="set6c-card">
                <div class="set6c-card-head">
                  <span class="set6c-title">Audio &amp; Haptics</span>
                  <span class="set6c-preview fis-mono">${p.sfx ? 'SFX ON' : 'MUTED'} · ${p.haptics ? 'HAP ON' : 'OFF'}</span>
                </div>
                <div class="set6c-desc">FIS start gate 5-beep cadence, Longines split chimes &amp; tactile vibration feedback.</div>
                <div class="set6c-seg">
                  <button type="button" class="set6c-opt ${p.sfx ? 'is-active' : ''}" data-set-sfx="1">${p.sfx ? '🔊 Audio On' : '🔇 Audio Off'}</button>
                  <button type="button" class="set6c-opt ${p.haptics ? 'is-active' : ''}" data-set-haptics="1">${p.haptics ? '📳 Haptics On' : '📴 Haptics Off'}</button>
                </div>
              </div>

              ${this.showAutosave ? `
              <!-- Auto-Save -->
              <div class="set6c-card set6c-card-wide">
                <div class="set6c-card-head">
                  <span class="set6c-title">Career Auto-Save</span>
                  <span class="set6c-preview fis-mono">${autosaveOn ? 'AUTOMATIC' : 'MANUAL ONLY'}</span>
                </div>
                <div class="set6c-desc">Automatically writes IndexedDB snapshots after daily actions, races, and off-season phases.</div>
                <div class="set6c-seg">
                  <button type="button" class="set6c-opt ${autosaveOn ? 'is-active' : ''}" data-set-autosave="1">💾 Auto-Save On</button>
                  <button type="button" class="set6c-opt ${!autosaveOn ? 'is-active' : ''}" data-set-autosave="0">Manual Save Only</button>
                </div>
              </div>` : ''}
            </div>
          </div>
        </div>
      </div>
    `;

    this.hostEl.querySelector('[data-set-backdrop="1"]')?.addEventListener('click', (e) => {
      if (e.target?.getAttribute('data-set-backdrop') === '1') {
        audioHaptics.playClick();
        this.close();
      }
    });
    this.hostEl.querySelector('[data-set-close="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this.close();
    });
    this.hostEl.querySelectorAll('[data-set-speedunit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.setSpeedUnit(btn.getAttribute('data-set-speedunit'));
        audioHaptics.playClick();
        this.onChanged?.('speedUnit');
        this.render();
      });
    });
    this.hostEl.querySelectorAll('[data-set-currency]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.setCurrency(btn.getAttribute('data-set-currency'));
        audioHaptics.playClick();
        this.onChanged?.('currency');
        this.render();
      });
    });
    this.hostEl.querySelectorAll('[data-set-bspeed]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.setBroadcastSpeed(Number(btn.getAttribute('data-set-bspeed')));
        audioHaptics.playClick();
        this.onChanged?.('broadcastSpeed');
        this.render();
      });
    });
    this.hostEl.querySelector('[data-set-sfx="1"]')?.addEventListener('click', () => {
      const next = !audioHaptics.prefs.sfx;
      audioHaptics.setSfxEnabled(next);
      if (next) audioHaptics.playSectorBeam(true);
      this.onChanged?.('sfx');
      this.render();
    });
    this.hostEl.querySelector('[data-set-haptics="1"]')?.addEventListener('click', () => {
      const next = !audioHaptics.prefs.haptics;
      audioHaptics.setHapticsEnabled(next);
      if (next) audioHaptics.haptic('medium');
      this.onChanged?.('haptics');
      this.render();
    });
    this.hostEl.querySelectorAll('[data-set-autosave]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.setAutosaveEnabled(btn.getAttribute('data-set-autosave') === '1');
        audioHaptics.playClick();
        this.onChanged?.('autosave');
        this.render();
      });
    });
  }
}
