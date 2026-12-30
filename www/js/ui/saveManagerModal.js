import { backStack } from './backStack.js';
// Step 6A Multi-Slot Save Manager + Plain JSON Export / Import wired to saveStore.js

import { getDefaultSaveStore } from '../engine/career/saveStore.js';
import { escapeHtml, flagImgHtml, formatAthleteNameHtml, formatMoney } from './fisFormat.js';
import { audioHaptics } from './audioHaptics.js';

const TIER_LABELS = {
  entry: 'ENL',
  fis: 'FIS',
  ec: 'COC',
  wc: 'WC',
};

function formatBytes(bytes) {
  const b = Number(bytes) || 0;
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

function formatUpdated(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatEur(amount) {
  return formatMoney(amount);
}

export class SaveManagerModal {
  constructor(rootEl, { onLoadSlot, onSavesChanged, onToast, onBusy } = {}) {
    this.rootEl = rootEl;
    this.onLoadSlot = onLoadSlot || (() => {});
    this.onSavesChanged = onSavesChanged || (() => {});
    this.onToast = onToast || (() => {});
    this.onBusy = onBusy || (() => {});
    this.store = getDefaultSaveStore();
    this.saves = [];
    this.pendingDeleteId = null;
    this.isOpen = false;
  }

  async open() {
    this.isOpen = true;
    this.pendingDeleteId = null;
    backStack.push('alpine-save-manager-modal', () => this.close({ fromBack: true }));
    await this.refresh();
    this.rootEl.classList.remove('hidden');
  }

  close({ fromBack = false, silentHistory = false } = {}) {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.pendingDeleteId = null;
    if (!fromBack) backStack.pop('alpine-save-manager-modal', { silentHistory });
    this.rootEl.classList.add('hidden');
    this.rootEl.innerHTML = '';
  }

  async refresh() {
    try {
      this.saves = await this.store.listSaves();
    } catch (err) {
      this.saves = [];
      this.onToast(`Failed to read saves: ${err.message}`, true);
    }
    this.render();
  }

  render() {
    if (!this.isOpen) return;

    const listHtml = this.saves.length === 0
      ? `<div class="fis-panel" style="padding:16px; text-align:center; color:var(--fis-ink-muted);">
           <div class="fis-display" style="font-size:16px; color:var(--fis-ink-navy);">No Saved Careers Yet</div>
           <div style="margin-top:4px; font-size:12px;">Start a New Career or import a JSON backup below.</div>
         </div>`
      : this.saves.map((meta) => {
          const tierTag = TIER_LABELS[meta.playerTier] || String(meta.playerTier || 'ENL').toUpperCase();
          const confirming = this.pendingDeleteId === meta.slotId;
          return `
            <div class="save-slot-row" data-slot="${escapeHtml(meta.slotId)}">
              <div class="save-slot-info">
                <div class="save-slot-title">
                  ${flagImgHtml(meta.playerNationality, 'fis-flag')}
                  ${formatAthleteNameHtml(meta.playerName)}
                  <span class="fis-badge fis-badge-blue">${escapeHtml(tierTag)}</span>
                  <span class="fis-badge fis-badge-soft">${escapeHtml(meta.seasonLabel || '2026/27')}</span>
                </div>
                <div class="save-slot-meta">
                  <span>Date: <strong class="fis-mono">${escapeHtml(meta.currentDate || '—')}</strong></span>
                  <span>Balance: <strong class="fis-mono">${formatEur(meta.balanceEur)}</strong></span>
                  <span>WCSL: <strong class="fis-mono">${Math.round(meta.wcslOverall || 0)}</strong></span>
                  <span>Slot: <span class="fis-mono">${escapeHtml(meta.slotId)}</span></span>
                  <span>${formatBytes(meta.sizeBytes)} · ${escapeHtml(formatUpdated(meta.updatedAt))}</span>
                </div>
              </div>
              <div class="save-slot-actions">
                <button type="button" class="fis-btn fis-btn-primary fis-btn-sm" data-act="load" data-slot="${escapeHtml(meta.slotId)}">Load</button>
                <button type="button" class="fis-btn fis-btn-sm" data-act="export" data-slot="${escapeHtml(meta.slotId)}" title="Export plain JSON">Export</button>
                <button type="button" class="fis-btn ${confirming ? 'fis-btn-danger' : ''} fis-btn-sm" data-act="delete" data-slot="${escapeHtml(meta.slotId)}">
                  ${confirming ? 'Confirm?' : 'Delete'}
                </button>
              </div>
            </div>
          `;
        }).join('');

    this.rootEl.innerHTML = `
      <div class="fis-modal-backdrop" data-act="backdrop">
        <div class="fis-modal fis-panel-strong fis-panel-dual" role="dialog" aria-modal="true" aria-label="Manage Career Saves">
          <div class="fis-modal-head fis-navy-bar">
            <div>
              <div class="fis-display" style="font-size:18px; font-weight:800;">Load / Manage Career Saves</div>
              <div style="font-size:11px; color:rgba(255,255,255,0.72);">
                IndexedDB Local Storage · ${this.saves.length} slot${this.saves.length === 1 ? '' : 's'}
              </div>
            </div>
            <button type="button" class="fis-btn fis-btn-ghost fis-btn-sm" data-act="close">✕ Close</button>
          </div>

          <div class="fis-modal-body">
            ${listHtml}
          </div>

          <div class="fis-modal-foot">
            <div style="display:flex; align-items:center; gap:8px;">
              <button type="button" class="fis-btn fis-btn-navy fis-btn-sm" data-act="import">⤓ Import JSON Backup</button>
              <input type="file" id="saveImportFileInput" accept=".json,application/json" class="hidden" />
              <span style="font-size:11px; color:var(--fis-ink-muted);">Plain JSON compatible with saveStore.js</span>
            </div>
            <button type="button" class="fis-btn fis-btn-sm" data-act="close">Done</button>
          </div>
        </div>
      </div>
    `;

    this._bindEvents();
  }

  _bindEvents() {
    const backdrop = this.rootEl.querySelector('[data-act="backdrop"]');
    const fileInput = this.rootEl.querySelector('#saveImportFileInput');

    backdrop?.addEventListener('click', (e) => {
      if (e.target === backdrop) {
        audioHaptics.playClick();
        this.close();
      }
    });

    this.rootEl.querySelectorAll('[data-act]').forEach((btn) => {
      const act = btn.getAttribute('data-act');
      if (act === 'backdrop') return;
      btn.addEventListener('click', async () => {
        audioHaptics.playClick();
        const slotId = btn.getAttribute('data-slot');
        if (act === 'close') {
          this.close();
          return;
        }
        if (act === 'load' && slotId) {
          await this._handleLoad(slotId);
          return;
        }
        if (act === 'export' && slotId) {
          await this._handleExport(slotId);
          return;
        }
        if (act === 'delete' && slotId) {
          await this._handleDelete(slotId);
          return;
        }
        if (act === 'import') {
          fileInput?.click();
        }
      });
    });

    fileInput?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      await this._handleImport(file);
    });
  }

  async _handleLoad(slotId) {
    this.onBusy(true, 'Loading Career...', `Restoring ${slotId} from IndexedDB`);
    try {
      const state = await this.store.loadCareer(slotId);
      if (!state) {
        this.onToast(`Save slot "${slotId}" not found.`, true);
        return;
      }
      this.close();
      await this.onLoadSlot(state, slotId);
    } catch (err) {
      this.onToast(`Load failed: ${err.message}`, true);
    } finally {
      this.onBusy(false);
    }
  }

  async _handleExport(slotId) {
    this.onBusy(true, 'Exporting Backup...', `Serializing ${slotId} as JSON`);
    try {
      const jsonStr = await this.store.exportCareerJson(slotId);
      if (!jsonStr) {
        this.onToast(`Save slot "${slotId}" is empty.`, true);
        return;
      }
      const meta = this.saves.find((s) => s.slotId === slotId);
      const safeName = String(meta?.playerName || slotId)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '') || slotId;
      const dateStamp = (meta?.currentDate || new Date().toISOString().slice(0, 10)).replace(/[^0-9-]/g, '');
      const fileName = `alpine-sim_${safeName}_${dateStamp}.json`;

      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      this.onToast(`Exported ${fileName}`);
    } catch (err) {
      this.onToast(`Export failed: ${err.message}`, true);
    } finally {
      this.onBusy(false);
    }
  }

  async _handleDelete(slotId) {
    if (this.pendingDeleteId !== slotId) {
      this.pendingDeleteId = slotId;
      this.render();
      return;
    }
    try {
      await this.store.deleteSave(slotId);
      this.pendingDeleteId = null;
      await this.refresh();
      await this.onSavesChanged();
      this.onToast(`Deleted save slot "${slotId}".`);
    } catch (err) {
      this.onToast(`Delete failed: ${err.message}`, true);
    }
  }

  async _handleImport(file) {
    this.onBusy(true, 'Importing JSON Save...', file.name);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const existingIds = new Set(this.saves.map((s) => s.slotId));
      let targetSlot = parsed?.slotId || `import_${Date.now().toString(36)}`;
      if (existingIds.has(targetSlot)) {
        targetSlot = `${targetSlot}_imp_${Date.now().toString(36).slice(-4)}`;
      }
      const meta = await this.store.importCareerJson(parsed, { slotId: targetSlot });
      await this.refresh();
      await this.onSavesChanged();
      this.onToast(`Imported ${meta.playerName} into "${meta.slotId}".`);
    } catch (err) {
      this.onToast(`Import failed: ${err.message}`, true);
    } finally {
      this.onBusy(false);
    }
  }
}
