// Step 6B — Action Receipt Pop-Up & Console Click/State-Delta Telemetry
// Snapshots core career numbers before/after mutations, logs every click + diff
// to the console, and shows a dismissible "Result Summary" pop-up card.

import { getPlayerAthlete } from '../engine/career/careerState.js';
import { getActiveSponsorsList } from '../engine/career/economy.js';
import { getPublishedFisPoints } from '../engine/career/fisRegistry.js';
import { escapeHtml } from './fisFormat.js';
import { audioHaptics } from './audioHaptics.js';

const PREF_POPUP_KEY = 'alpine_sim_receipt_popup_v1';
const DISCS = ['DH', 'SG', 'GS', 'SL'];

function safeGetPref(key, fallback) {
  try {
    const v = globalThis.localStorage?.getItem(key);
    if (v === null || v === undefined) return fallback;
    return v === '1' || v === 'true';
  } catch {
    return fallback;
  }
}

function safeSetPref(key, val) {
  try {
    globalThis.localStorage?.setItem(key, val ? '1' : '0');
  } catch {}
}

function r1(v) {
  return Math.round((Number(v) || 0) * 10) / 10;
}

function r2(v) {
  return Math.round((Number(v) || 0) * 100) / 100;
}

function fmtEur(v) {
  const n = Math.round(Number(v) || 0);
  return `${n < 0 ? '-' : ''}€${Math.abs(n).toLocaleString()}`;
}

function fmtSignedEur(v) {
  const n = Math.round(Number(v) || 0);
  if (n === 0) return '€0';
  return `${n > 0 ? '+' : '-'}€${Math.abs(n).toLocaleString()}`;
}

function fmtDateShort(iso) {
  if (!iso) return '—';
  const d = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function fmtSignedNum(v, decimals = 0, suffix = '') {
  const n = Number(v) || 0;
  const absStr = decimals > 0 ? Math.abs(n).toFixed(decimals) : String(Math.round(Math.abs(n)));
  return `${n > 0 ? '+' : n < 0 ? '-' : ''}${absStr}${suffix}`;
}

function formatInjury(h) {
  const inj = h?.injury;
  const days = Number(inj?.recoveryDays || 0);
  if (!inj?.active || days <= 0) return 'Healthy';
  return `${String(inj.active).replace(/_/g, ' ')} (${days}d)`;
}

function formatIllness(h) {
  const ill = h?.illness;
  const days = Number(ill?.daysRemaining ?? ill?.recoveryDays ?? 0);
  if (!ill?.active || days <= 0) return 'Healthy';
  return `${String(ill.active).replace(/_/g, ' ')} (${days}d)`;
}

export function captureTelemetrySnapshot(state) {
  if (!state) return null;
  const player = getPlayerAthlete(state);
  if (!player) return null;

  const c = player.condition || {};
  const w = player.health?.wear || {};
  const sponsors = getActiveSponsorsList(state.economy);
  const fis = {};
  for (const d of DISCS) {
    fis[d] = r2(getPublishedFisPoints(state.fisRegistry, player.id, d));
  }

  return {
    date: state.currentDate || '',
    seasonYear: state.seasonYear || 2026,
    phase: state.phase || 'IN_SEASON',
    region: state.travel?.currentRegion || 'ALPS',
    balanceEur: Math.round(Number(player.finances?.balanceEur || 0)),
    fundingTier: player.finances?.fundingTier || 'self_funded',
    monthlyExpenseEur: Math.round(Number(player.finances?.monthlyExpenseEur || 0)),
    acuteFatigue: r1(c.acuteFatigue ?? 0),
    chronicLoad: r1(c.chronicLoad ?? 0),
    sharpness: r1(c.sharpness ?? 50),
    morale: r1(c.morale ?? 50),
    form: r1(c.form ?? 50),
    supercompPct: Math.round(Math.max(0, Math.min(1, Number(c.supercompBonus ?? 0))) * 100),
    equipmentPrep: r1(c.equipmentPrep ?? 0),
    momentumStreak: Math.round(Number(c.momentumStreak ?? 0)),
    injury: formatInjury(player.health),
    illness: formatIllness(player.health),
    wearKnees: r1(w.knees ?? 100),
    wearBack: r1(w.back ?? 100),
    wearUpper: r1(w.upperBody ?? 100),
    wearHead: r1(w.head ?? 100),
    gearTier: player.equipmentSlots?.gearTier || 'used_club',
    skiTechTier: player.equipmentSlots?.skiTechTier || 'self_tuned',
    sponsorsCount: sponsors.length,
    sponsorNames: sponsors.map((s) => s.brandName || s.name || s.id).join(', '),
    enteredRaces: (state.playerSchedule?.enteredEventIds || []).length,
    completedRaces: (state.playerSchedule?.completedPlayerEvents || []).length,
    ledgerLen: (state.economy?.ledger || []).length,
    dailyLogLen: (state.dailyLog || []).length,
    fis,
  };
}

export function diffTelemetrySnapshots(before, after, state) {
  if (!before || !after) return { changes: [], settlements: [], latestRace: null, dailyActions: [] };

  const changes = [];
  const pushNum = (key, label, category, bVal, aVal, {
    higherIsGood = true,
    neutral = false,
    decimals = 0,
    suffix = '',
    isEur = false,
    minDelta = 0.05,
  } = {}) => {
    const factor = 10 ** decimals;
    const bDisp = isEur ? Math.round(Number(bVal) || 0) : Math.round((Number(bVal) || 0) * factor) / factor;
    const aDisp = isEur ? Math.round(Number(aVal) || 0) : Math.round((Number(aVal) || 0) * factor) / factor;
    const delta = isEur ? (aDisp - bDisp) : Math.round((aDisp - bDisp) * factor) / factor;
    if (Math.abs(delta) < minDelta || delta === 0) return;
    const tone = neutral
      ? 'neutral'
      : ((delta > 0 && higherIsGood) || (delta < 0 && !higherIsGood) ? 'pos' : 'neg');
    changes.push({
      key,
      label,
      category,
      beforeStr: isEur ? fmtEur(bDisp) : `${decimals > 0 ? bDisp.toFixed(decimals) : Math.round(bDisp)}${suffix}`,
      afterStr: isEur ? fmtEur(aDisp) : `${decimals > 0 ? aDisp.toFixed(decimals) : Math.round(aDisp)}${suffix}`,
      deltaStr: isEur ? fmtSignedEur(delta) : fmtSignedNum(delta, decimals, suffix),
      tone,
    });
  };

  const pushText = (key, label, category, bVal, aVal, tone = 'neutral') => {
    if (String(bVal) === String(aVal)) return;
    changes.push({
      key,
      label,
      category,
      beforeStr: String(bVal),
      afterStr: String(aVal),
      deltaStr: String(aVal),
      tone,
    });
  };

  // Clock & Travel
  if (before.date !== after.date) {
    const t0 = Date.parse(`${before.date}T12:00:00Z`);
    const t1 = Date.parse(`${after.date}T12:00:00Z`);
    const dayDiff = Number.isFinite(t0) && Number.isFinite(t1) ? Math.round((t1 - t0) / 86400000) : null;
    changes.push({
      key: 'date',
      label: 'Calendar',
      category: 'Clock',
      beforeStr: fmtDateShort(before.date),
      afterStr: fmtDateShort(after.date),
      deltaStr: dayDiff ? `${dayDiff > 0 ? '+' : ''}${dayDiff}d` : fmtDateShort(after.date),
      tone: 'neutral',
    });
  }
  pushText('phase', 'Season Phase', 'Clock', before.phase, after.phase, 'neutral');
  pushText('region', 'Travel Region', 'Travel', before.region, after.region, 'neutral');

  // Finances & Contracts
  pushNum('balanceEur', 'Bank Balance', 'Money', before.balanceEur, after.balanceEur, { isEur: true, minDelta: 1 });
  pushText('fundingTier', 'Federation Funding', 'Money', before.fundingTier.replace(/_/g, ' '), after.fundingTier.replace(/_/g, ' '), 'pos');
  pushNum('sponsorsCount', 'Active Sponsors', 'Money', before.sponsorsCount, after.sponsorsCount, { minDelta: 1 });
  if (before.sponsorNames !== after.sponsorNames && before.sponsorsCount === after.sponsorsCount) {
    pushText('sponsorNames', 'Sponsors', 'Money', before.sponsorNames || 'None', after.sponsorNames || 'None', 'pos');
  }

  // Fitness & Form
  pushNum('acuteFatigue', 'Acute Fatigue', 'Fitness', before.acuteFatigue, after.acuteFatigue, { higherIsGood: false, decimals: 1, suffix: '%', minDelta: 0.1 });
  pushNum('chronicLoad', 'Chronic Load', 'Fitness', before.chronicLoad, after.chronicLoad, { neutral: true, decimals: 1, minDelta: 0.1 });
  pushNum('sharpness', 'Sharpness', 'Fitness', before.sharpness, after.sharpness, { higherIsGood: true, decimals: 1, minDelta: 0.1 });
  pushNum('form', 'Race Form', 'Fitness', before.form, after.form, { higherIsGood: true, decimals: 1, minDelta: 0.1 });
  pushNum('morale', 'Morale', 'Fitness', before.morale, after.morale, { higherIsGood: true, decimals: 1, minDelta: 0.1 });
  pushNum('supercompPct', 'Peak Taper', 'Fitness', before.supercompPct, after.supercompPct, { higherIsGood: true, suffix: '%', minDelta: 1 });
  pushNum('momentumStreak', 'Momentum Streak', 'Fitness', before.momentumStreak, after.momentumStreak, { higherIsGood: true, minDelta: 1 });

  // Health & 4-Zone Wear
  if (before.injury !== after.injury) {
    pushText('injury', 'Injury Status', 'Health', before.injury, after.injury, after.injury === 'Healthy' ? 'pos' : 'neg');
  }
  if (before.illness !== after.illness) {
    pushText('illness', 'Illness Status', 'Health', before.illness, after.illness, after.illness === 'Healthy' ? 'pos' : 'neg');
  }
  pushNum('wearKnees', 'Knee Condition', 'Health', before.wearKnees, after.wearKnees, { higherIsGood: true, decimals: 1, suffix: '%', minDelta: 0.1 });
  pushNum('wearBack', 'Back Condition', 'Health', before.wearBack, after.wearBack, { higherIsGood: true, decimals: 1, suffix: '%', minDelta: 0.1 });
  pushNum('wearUpper', 'Upper Body Cond.', 'Health', before.wearUpper, after.wearUpper, { higherIsGood: true, decimals: 1, suffix: '%', minDelta: 0.1 });
  pushNum('wearHead', 'Head Condition', 'Health', before.wearHead, after.wearHead, { higherIsGood: true, decimals: 1, suffix: '%', minDelta: 0.1 });

  // Gear & Tech
  pushText('gearTier', 'Ski Tier', 'Gear', before.gearTier.replace(/_/g, ' '), after.gearTier.replace(/_/g, ' '), 'pos');
  pushText('skiTechTier', 'Ski Tech', 'Gear', before.skiTechTier.replace(/_/g, ' '), after.skiTechTier.replace(/_/g, ' '), 'pos');
  pushNum('equipmentPrep', 'Ski Edge Prep', 'Gear', before.equipmentPrep, after.equipmentPrep, { higherIsGood: true, decimals: 1, minDelta: 0.1 });

  // Schedule & FIS Points
  pushNum('enteredRaces', 'Entered Races', 'Racing', before.enteredRaces, after.enteredRaces, { neutral: true, minDelta: 1 });
  pushNum('completedRaces', 'Race Starts', 'Racing', before.completedRaces, after.completedRaces, { higherIsGood: true, minDelta: 1 });

  for (const d of DISCS) {
    const bPts = before.fis?.[d] ?? 999.99;
    const aPts = after.fis?.[d] ?? 999.99;
    if (Math.abs(aPts - bPts) >= 0.01) {
      pushNum(`fis_${d}`, `${d} FIS Points`, 'Racing', bPts, aPts, { higherIsGood: false, decimals: 2, minDelta: 0.01 });
    }
  }

  // Extract any new Monthly Settlements or Ledger events
  const settlements = [];
  const ledger = state?.economy?.ledger || [];
  if (after.ledgerLen > before.ledgerLen) {
    for (let i = Math.max(0, before.ledgerLen); i < ledger.length; i++) {
      settlements.push(ledger[i]);
    }
  }

  // Extract newly logged daily actions
  const dailyActions = [];
  const dlog = state?.dailyLog || [];
  if (after.dailyLogLen > before.dailyLogLen) {
    const addedCount = after.dailyLogLen - before.dailyLogLen;
    for (const item of dlog.slice(-addedCount)) {
      dailyActions.push(item);
    }
  }

  // Extract newly completed player race
  let latestRace = null;
  if (after.completedRaces > before.completedRaces) {
    const completed = state?.playerSchedule?.completedPlayerEvents || [];
    latestRace = completed[completed.length - 1] || null;
  }

  return { changes, settlements, latestRace, dailyActions };
}

export class ActionTelemetry {
  constructor() {
    this.hostEl = null;
    this.lastSnapshot = null;
    this.lastClick = null;
    this.history = []; // newest first, capped at 80
    this.autoPopup = safeGetPref(PREF_POPUP_KEY, true);
    this._attachedRoot = null;
    this._keyHandler = null;
  }

  syncBaseline(state) {
    this.lastSnapshot = captureTelemetrySnapshot(state);
  }

  attachClickTracker(rootEl) {
    if (!rootEl || this._attachedRoot === rootEl) return;
    this._attachedRoot = rootEl;
    rootEl.addEventListener('click', (ev) => {
      const target = ev.target?.closest?.('button, a, [data-cal-date], [data-inspect-ath], [data-action-id], [data-gear-sub], [data-hub-tab]');
      if (!target) return;
      const text = String(target.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 64);
      const dataAttrs = [];
      if (target.attributes) {
        for (const attr of Array.from(target.attributes)) {
          if (attr.name.startsWith('data-')) dataAttrs.push(`${attr.name}=${attr.value}`);
        }
      }
      this.lastClick = {
        label: text || target.id || target.tagName,
        attrs: dataAttrs.join(' '),
        ts: Date.now(),
      };
      try {
        console.log(`[ALPINE CLICK] ${this.lastClick.label}${this.lastClick.attrs ? ` (${this.lastClick.attrs})` : ''}`);
      } catch {}
    }, true);
  }

  recordMutation(state, { title = null, subtitle = null, forcePopup = false, suppressPopup = false } = {}) {
    const after = captureTelemetrySnapshot(state);
    if (!after) return null;

    if (!this.lastSnapshot) {
      this.lastSnapshot = after;
      return null;
    }

    const before = this.lastSnapshot;
    const diff = diffTelemetrySnapshots(before, after, state);
    this.lastSnapshot = after;

    const clickLabel = (this.lastClick && (Date.now() - this.lastClick.ts) < 15000)
      ? this.lastClick.label
      : null;

    if (diff.changes.length === 0 && diff.settlements.length === 0 && !diff.latestRace) {
      try {
        console.log(`[ALPINE STATE] ${title || clickLabel || 'Action'} -> 0 variable changes`);
      } catch {}
      return null;
    }

    // Derive friendly headline & icon
    let resolvedTitle = title || clickLabel || 'Career Update';
    let icon = '📊';
    let resolvedSub = subtitle || '';

    if (diff.latestRace) {
      icon = '🏁';
      const r = diff.latestRace;
      const resLabel = r.status === 'FINISHED' && r.rank != null ? `Finished P${r.rank}` : (r.status || 'Finished');
      resolvedTitle = `${r.name || 'Race Complete'} · ${resLabel}`;
      resolvedSub = `${r.category || 'FIS'} ${r.discipline || ''} · ${fmtDateShort(r.date)}`;
    } else if (diff.settlements.some((s) => s.type === 'MONTHLY_SETTLEMENT')) {
      icon = '💶';
      resolvedTitle = title || 'Monthly Settlement & Day Update';
    } else if (diff.dailyActions.length === 1) {
      icon = '⛷';
      const act = String(diff.dailyActions[0].actionId || '').replace(/_/g, ' ');
      resolvedTitle = title || `Daily Action: ${act.replace(/\b\w/g, (c) => c.toUpperCase())}`;
    } else if (diff.dailyActions.length > 1) {
      icon = '⏩';
      resolvedTitle = title || `Simulated ${diff.dailyActions.length} Days`;
    } else if (diff.changes.some((c) => c.key === 'sponsorsCount' || c.key === 'fundingTier')) {
      icon = '🤝';
      resolvedTitle = title || 'Contract Signed';
    } else if (diff.changes.some((c) => c.key === 'enteredRaces')) {
      icon = '📅';
      resolvedTitle = title || 'Schedule Updated';
    } else if (diff.changes.some((c) => c.category === 'Gear')) {
      icon = '🎿';
      resolvedTitle = title || 'Equipment Updated';
    }

    const receipt = {
      id: `rcpt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      ts: new Date().toISOString(),
      icon,
      title: resolvedTitle,
      subtitle: resolvedSub || `${fmtDateShort(after.date)} · Balance ${fmtEur(after.balanceEur)}`,
      clickSource: clickLabel,
      changes: diff.changes,
      settlements: diff.settlements,
      latestRace: diff.latestRace,
    };

    this.history.unshift(receipt);
    if (this.history.length > 80) this.history.length = 80;

    // Structured console audit output
    try {
      const grp = `[ALPINE DELTA] ${receipt.icon} ${receipt.title} (${receipt.changes.length} change${receipt.changes.length === 1 ? '' : 's'})`;
      if (typeof console.groupCollapsed === 'function') {
        console.groupCollapsed(grp);
        console.table(receipt.changes.map((c) => ({
          Field: c.label,
          Category: c.category,
          Before: c.beforeStr,
          After: c.afterStr,
          Delta: c.deltaStr,
        })));
        if (receipt.settlements.length) console.log('Ledger entries:', receipt.settlements);
        console.groupEnd();
      } else {
        console.log(grp, receipt.changes.map((c) => `${c.label}: ${c.beforeStr} -> ${c.afterStr} (${c.deltaStr})`).join(' | '));
      }
    } catch {}

    if (!suppressPopup && (forcePopup || this.autoPopup)) {
      this.showReceiptPopup(receipt);
    }

    return receipt;
  }

  closeModal() {
    if (this.hostEl) {
      this.hostEl.innerHTML = '';
    }
    if (this._keyHandler && typeof globalThis.window?.removeEventListener === 'function') {
      globalThis.window.removeEventListener('keydown', this._keyHandler);
      this._keyHandler = null;
    }
  }

  _bindEscClose() {
    if (typeof globalThis.window?.addEventListener !== 'function') return;
    if (this._keyHandler) globalThis.window?.removeEventListener?.('keydown', this._keyHandler);
    this._keyHandler = (e) => {
      if (e.key === 'Escape') this.closeModal();
    };
    globalThis.window.addEventListener('keydown', this._keyHandler);
  }

  showReceiptPopup(receipt) {
    if (!this.hostEl || !receipt) return;

    const settlementsHtml = (receipt.settlements || [])
      .filter((s) => s.type === 'MONTHLY_SETTLEMENT')
      .map((s) => `
        <div class="hub6b-receipt-ledger">
          <div style="font-weight:800; font-size:11px; color:var(--fis-navy-950); margin-bottom:3px;">
            💶 MONTHLY SETTLEMENT (${escapeHtml(s.date || '')})
          </div>
          <div class="hub6b-receipt-ledger-grid">
            <span>Fed Stipend:</span><strong class="fis-mono" style="color:#047857;">+${fmtEur(s.stipendEur)}</strong>
            <span>Sponsors (Net):</span><strong class="fis-mono" style="color:#047857;">+${fmtEur(s.netSponsorRetainerEur)}</strong>
            <span>Expenses (After Coverage):</span><strong class="fis-mono" style="color:#be123c;">-${fmtEur(s.playerExpensesEur)}</strong>
            <span>Net Monthly:</span><strong class="fis-mono">${fmtSignedEur(s.netMonthlyEur)}</strong>
          </div>
        </div>
      `).join('');

    const raceBoxHtml = receipt.latestRace
      ? `
        <div class="hub6b-receipt-ledger" style="border-left-color:#0284c7;">
          <div style="font-weight:800; font-size:11px; color:var(--fis-navy-950);">
            🏆 RACE RESULT: ${escapeHtml(receipt.latestRace.status === 'FINISHED' && receipt.latestRace.rank ? `P${receipt.latestRace.rank}` : (receipt.latestRace.status || 'DONE'))}
            ${receipt.latestRace.prizeEur ? ` · Prize +${fmtEur(receipt.latestRace.prizeEur)}` : ''}
            ${receipt.latestRace.sponsorBonusEur ? ` · Sponsor Bonus +${fmtEur(receipt.latestRace.sponsorBonusEur)}` : ''}
          </div>
        </div>
      `
      : '';

    const changesHtml = receipt.changes.map((c) => `
      <div class="hub6b-receipt-row tone-${c.tone}">
        <div class="hub6b-receipt-label">${escapeHtml(c.label)}</div>
        <div class="hub6b-receipt-vals fis-mono">
          <span class="hub6b-receipt-before">${escapeHtml(c.beforeStr)}</span>
          <span style="opacity:0.45;">→</span>
          <strong>${escapeHtml(c.afterStr)}</strong>
        </div>
        <span class="hub6b-receipt-badge tone-${c.tone} fis-mono">${escapeHtml(c.deltaStr)}</span>
      </div>
    `).join('');

    this.hostEl.innerHTML = `
      <div class="hub6b-modal-backdrop hub6b-receipt-backdrop" data-rcpt-backdrop="1">
        <div class="hub6b-modal-card fis-panel-strong hub6b-receipt-card" role="dialog" aria-modal="true">
          <div class="hub6b-modal-head" style="padding:8px 12px;">
            <div style="min-width:0;">
              <div style="font-size:9.5px; letter-spacing:0.1em; opacity:0.78; text-transform:uppercase;">ACTION SUMMARY</div>
              <div class="fis-display" style="font-size:16px; line-height:1.2; margin-top:1px;">
                ${receipt.icon} ${escapeHtml(receipt.title)}
              </div>
              <div style="font-size:10.5px; opacity:0.82;">${escapeHtml(receipt.subtitle)}</div>
            </div>
            <button type="button" class="fis-btn fis-btn-sm" data-rcpt-close="1" style="background:rgba(255,255,255,0.16); color:#fff; border-color:rgba(255,255,255,0.3);">✕</button>
          </div>

          <div class="hub6b-modal-body" style="padding:9px 12px; gap:7px;">
            ${raceBoxHtml}
            ${settlementsHtml}
            <div class="hub6b-receipt-list">
              ${changesHtml}
            </div>
            <div class="hub6b-receipt-foot">
              <button type="button" class="fis-btn fis-btn-sm" data-rcpt-toggle="1" title="Toggle automatic result pop-ups">
                ${this.autoPopup ? '🔔 Pop-ups: ON' : '🔕 Pop-ups: OFF'}
              </button>
              <button type="button" class="fis-btn fis-btn-sm" data-rcpt-history="1">
                🧾 Log (${this.history.length})
              </button>
              <button type="button" class="fis-btn fis-btn-primary fis-btn-sm" data-rcpt-close="1" style="margin-left:auto;">
                ✓ Got It
              </button>
            </div>
          </div>
        </div>
      </div>
    `;

    this._bindEscClose();
    this.hostEl.querySelector('[data-rcpt-backdrop="1"]')?.addEventListener('click', (e) => {
      if (e.target?.getAttribute?.('data-rcpt-backdrop') === '1') {
        audioHaptics.playClick();
        this.closeModal();
      }
    });
    this.hostEl.querySelectorAll('[data-rcpt-close="1"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.closeModal();
      });
    });
    this.hostEl.querySelector('[data-rcpt-toggle="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this.autoPopup = !this.autoPopup;
      safeSetPref(PREF_POPUP_KEY, this.autoPopup);
      this.showReceiptPopup(receipt);
    });
    this.hostEl.querySelector('[data-rcpt-history="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this.openHistoryModal();
    });
  }

  openHistoryModal(onToast = null) {
    if (!this.hostEl) return;

    const listHtml = this.history.length === 0
      ? '<div style="text-align:center; padding:18px; font-size:12px; color:var(--fis-ink-muted);">No state changes recorded yet this session. Perform a daily action, book a race, or sign a sponsor!</div>'
      : this.history.map((r) => `
          <div class="hub6b-wear-card" style="padding:7px 9px;">
            <div style="display:flex; justify-content:space-between; gap:8px; align-items:center;">
              <strong style="font-size:12px; color:var(--fis-navy-950);">${r.icon} ${escapeHtml(r.title)}</strong>
              <span class="fis-mono" style="font-size:10px; color:var(--fis-ink-muted);">${escapeHtml(r.subtitle)}</span>
            </div>
            <div style="display:flex; flex-wrap:wrap; gap:4px; margin-top:4px;">
              ${r.changes.map((c) => `
                <span class="hub6b-receipt-badge tone-${c.tone} fis-mono" style="font-size:10px;">
                  ${escapeHtml(c.label)}: ${escapeHtml(c.deltaStr)}
                </span>
              `).join('')}
            </div>
          </div>
        `).join('');

    this.hostEl.innerHTML = `
      <div class="hub6b-modal-backdrop hub6b-receipt-backdrop" data-rcpt-backdrop="1">
        <div class="hub6b-modal-card fis-panel-strong" style="width:min(620px, 94vw);" role="dialog" aria-modal="true">
          <div class="hub6b-modal-head" style="padding:8px 12px;">
            <div>
              <div style="font-size:9.5px; letter-spacing:0.1em; opacity:0.78;">SESSION TELEMETRY &amp; AUDIT LOG</div>
              <div class="fis-display" style="font-size:16px;">🧾 Action Receipts (${this.history.length})</div>
            </div>
            <button type="button" class="fis-btn fis-btn-sm" data-rcpt-close="1" style="background:rgba(255,255,255,0.16); color:#fff; border-color:rgba(255,255,255,0.3);">Close</button>
          </div>
          <div class="hub6b-modal-body" style="padding:9px 12px; gap:7px;">
            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
              <button type="button" class="fis-btn fis-btn-sm" data-rcpt-toggle="1">
                ${this.autoPopup ? '🔔 Auto-Popups: ON' : '🔕 Auto-Popups: OFF'}
              </button>
              <button type="button" class="fis-btn fis-btn-sm" data-rcpt-copy="1">📋 Copy Text Log</button>
              <button type="button" class="fis-btn fis-btn-sm" data-rcpt-clear="1" style="margin-left:auto;">🗑 Clear</button>
            </div>
            <div style="display:flex; flex-direction:column; gap:6px; max-height:54vh; overflow-y:auto;">
              ${listHtml}
            </div>
          </div>
        </div>
      </div>
    `;

    this._bindEscClose();
    this.hostEl.querySelector('[data-rcpt-backdrop="1"]')?.addEventListener('click', (e) => {
      if (e.target?.getAttribute?.('data-rcpt-backdrop') === '1') {
        audioHaptics.playClick();
        this.closeModal();
      }
    });
    this.hostEl.querySelector('[data-rcpt-close="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this.closeModal();
    });
    this.hostEl.querySelector('[data-rcpt-toggle="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this.autoPopup = !this.autoPopup;
      safeSetPref(PREF_POPUP_KEY, this.autoPopup);
      this.openHistoryModal(onToast);
    });
    this.hostEl.querySelector('[data-rcpt-clear="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this.history = [];
      this.openHistoryModal(onToast);
    });
    this.hostEl.querySelector('[data-rcpt-copy="1"]')?.addEventListener('click', async () => {
      audioHaptics.playClick();
      const text = this.formatPlainTextLog();
      try {
        await globalThis.navigator?.clipboard?.writeText(text);
        onToast?.('Copied session telemetry log to clipboard!');
      } catch {
        console.log(text);
        onToast?.('Telemetry log printed to browser console.');
      }
    });
  }

  formatPlainTextLog() {
    return this.history.map((r) => {
      const diffs = r.changes.map((c) => `${c.label}: ${c.beforeStr} -> ${c.afterStr} (${c.deltaStr})`).join(' | ');
      return `[${r.subtitle}] ${r.title} :: ${diffs}`;
    }).join('\n');
  }
}
