import { backStack } from './backStack.js';
// Official FIS Broadcast Results Sheet Modal
// Mirrors 2026-27 Audi FIS / Longines Broadcast aesthetics for Quick Sim, // Calendar completed events, and World Season Race Log inspection.

import { escapeHtml, flagImgHtml, formatSignedMoney } from './fisFormat.js';
import { audioHaptics } from './audioHaptics.js';
import {
  buildRaceLoreJson,
  buildRaceExportFilename,
  copyJsonToClipboard,
  exportJsonFile,
  estimateJsonBytes,
  formatCompactBytes,
} from './loreExporter.js';

const TOUR_META = {
  WC: { brand: 'AUDI FIS', tour: 'SKI WORLD CUP', accent: '#d4a017', cupLabel: 'WC' },
  WC_FINALS: { brand: 'AUDI FIS', tour: 'WORLD CUP FINALS', accent: '#d4a017', cupLabel: 'WC' },
  OWG: { brand: 'OLYMPIC', tour: 'WINTER GAMES', accent: '#d4a017', cupLabel: '' },
  WSC: { brand: 'FIS ALPINE', tour: 'WORLD CHAMPIONSHIPS', accent: '#d4a017', cupLabel: '' },
  COC: { brand: 'FIS ALPINE', tour: 'CONTINENTAL CUP', accent: '#00a3e0', cupLabel: 'COC' },
  WJC: { brand: 'FIS JUNIOR', tour: 'WORLD CHAMPIONSHIPS', accent: '#1d4ed8', cupLabel: '' },
  NC: { brand: 'FIS ALPINE', tour: 'NATIONAL CHAMPIONSHIPS', accent: '#1d4ed8', cupLabel: '' },
  FIS: { brand: 'FIS ALPINE', tour: 'OFFICIAL FIS RACE', accent: '#1e40af', cupLabel: '' },
  ENL: { brand: 'FIS ALPINE', tour: 'ENTRY LEAGUE', accent: '#475569', cupLabel: '' },
};

const COC_TOUR_NAMES = {
  EC: 'EUROPA CUP',
  NAC: 'NOR-AM CUP',
  FEC: 'FAR EAST CUP',
  SAC: 'SOUTH AMERICAN CUP',
  ANC: 'AUSTRALIA NEW ZEALAND CUP',
};

const DISC_FULL = {
  DH: 'DOWNHILL',
  SG: 'SUPER-G',
  GS: 'GIANT SLALOM',
  SL: 'SLALOM',
};

function splitAthleteName(fullName = '') {
  const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return { first: '', last: (parts[0] || 'ATHLETE').toUpperCase() };
  return {
    first: parts.slice(0, -1).join(' '),
    last: parts[parts.length - 1].toUpperCase(),
  };
}

function fmtOfficialTime(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '—';
  const totalHundredths = Math.round(sec * 100);
  const mins = Math.floor(totalHundredths / 6000);
  const rem = totalHundredths - mins * 6000;
  const whole = Math.floor(rem / 100);
  const hund = rem % 100;
  const ss = `${String(whole).padStart(mins > 0 ? 2 : 1, '0')}.${String(hund).padStart(2, '0')}`;
  return mins > 0 ? `${mins}:${ss}` : ss;
}

function fmtGap(diffSec) {
  if (!Number.isFinite(diffSec)) return '—';
  const rounded = Math.round(diffSec * 100) / 100;
  if (Math.abs(rounded) < 0.005) return '0.00';
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(2)}`;
}

function fmtDateNice(iso) {
  if (!iso) return '';
  const d = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).toUpperCase();
}

function fmtEur(val) {
  return formatSignedMoney(val);
}

function renderGlobeWatermark() {
  return `
    <svg class="fis-globe-watermark" viewBox="0 0 120 120" aria-hidden="true">
      <g fill="none" stroke="currentColor" stroke-width="2.2">
        <circle cx="60" cy="60" r="46" />
        <ellipse cx="60" cy="60" rx="22" ry="46" />
        <line x1="14" y1="60" x2="106" y2="60" />
        <path d="M22 36 Q60 48 98 36" />
        <path d="M22 84 Q60 72 98 84" />
      </g>
    </svg>
  `;
}

function renderLonginesBar(rightTag = 'OFFICIAL FIS RESULTS') {
  return `
    <div class="hub6b-res-longines">
      <div class="hub6b-res-longines-brand">
        <svg width="20" height="14" viewBox="0 0 28 18" aria-hidden="true" style="opacity:0.92;">
          <path d="M2 5 L10 8 L2 11 Z M26 5 L18 8 L26 11 Z" fill="currentColor" opacity="0.72"/>
          <path d="M11 3 H17 L14 8.5 Z M11 15 H17 L14 9.5 Z" fill="currentColor"/>
        </svg>
        <span class="hub6b-res-longines-word">LONGINES</span>
      </div>
      <span class="hub6b-res-longines-tag">${escapeHtml(rightTag)}</span>
    </div>
  `;
}

function renderMovementBadge(delta) {
  if (!Number.isFinite(delta) || delta === 0) {
    return '<span class="hub6b-res-move is-flat">–</span>';
  }
  if (delta > 0) {
    return `<span class="hub6b-res-move is-up" title="Climbed ${delta} from Run 1">▲${delta}</span>`;
  }
  return `<span class="hub6b-res-move is-down" title="Dropped ${Math.abs(delta)} from Run 1">▼${Math.abs(delta)}</span>`;
}

export class RaceResultsModal {
  constructor(hostEl) {
    this.hostEl = hostEl;
    this.isOpen = false;
    this.state = null;
    this.snapshot = null;
    this.playerOutcome = null;
    this.viewMode = 'FINAL'; // 'FINAL' | 'RUN1' | 'RUN2'
    this.statusFilter = 'ALL'; // 'ALL' | 'FINISHED' | 'OUT'
    this.searchQuery = '';
    this.closeLabel = 'CLOSE';
    this.onClose = null;
    this.onToast = null;
    this._keyHandler = null;
  }

  open(snapshot, { state = null, playerOutcome = null, closeLabel = 'CLOSE', onClose = null, onToast = null } = {}) {
    if (!this.hostEl || !snapshot) return;
    this.state = state || null;
    this.snapshot = snapshot;
    this.playerOutcome = playerOutcome;
    this.viewMode = 'FINAL';
    this.statusFilter = 'ALL';
    this.searchQuery = '';
    this.closeLabel = closeLabel || 'CLOSE';
    this.onClose = typeof onClose === 'function' ? onClose : null;
    this.onToast = typeof onToast === 'function' ? onToast : null;
    this.isOpen = true;

    this._detachKeyHandler();
    backStack.push('alpine-race-results-modal', () => this.close({ fromBack: true }));
    this.render();
  }

  close({ fromBack = false, silentHistory = false } = {}) {
    if (!this.isOpen) return;
    this._detachKeyHandler();
    this.isOpen = false;
    if (!fromBack) backStack.pop('alpine-race-results-modal', { silentHistory });
    const cb = this.onClose;
    this.onClose = null;
    if (this.hostEl) {
      const existing = this.hostEl.querySelector('[data-race-results-modal="1"]');
      if (existing) { if (typeof existing.remove === 'function') existing.remove(); else existing.parentNode?.removeChild?.(existing); }
    }
    if (cb) cb();
  }

  _detachKeyHandler() {
    if (this._keyHandler) {
      window.removeEventListener('keydown', this._keyHandler);
      this._keyHandler = null;
    }
  }

  _getTourMeta(snap) {
    const base = TOUR_META[snap.category] || TOUR_META.FIS;
    const tourName = snap.category === 'COC' && snap.tour && COC_TOUR_NAMES[snap.tour]
      ? COC_TOUR_NAMES[snap.tour]
      : base.tour;
    return { ...base, tour: tourName };
  }

  _buildViewRows(snap) {
    const allRows = Array.isArray(snap.rows) ? snap.rows : [];
    const isTwoRun = Boolean(snap.isTwoRun);

    if (this.viewMode === 'RUN1' && isTwoRun) {
      const r1Finished = allRows
        .filter((r) => Number.isFinite(r.r1))
        .map((r) => ({ ...r }))
        .sort((a, b) => a.r1 - b.r1 || (a.b || 999) - (b.b || 999));

      let prevT = null;
      let prevR = 0;
      r1Finished.forEach((row, idx) => {
        const t = Math.round(row.r1 * 100);
        row._viewRank = (prevT !== null && t === prevT) ? prevR : (idx + 1);
        prevT = t;
        prevR = row._viewRank;
        row._viewTime = row.r1;
        row._viewStatus = 'FINISHED';
      });
      const leaderTime = r1Finished[0]?.r1 ?? null;
      const r1Out = allRows
        .filter((r) => !Number.isFinite(r.r1))
        .map((r) => ({
          ...r,
          _viewRank: null,
          _viewTime: null,
          _viewStatus: r.s === 'DNS' || r.s === 'DSQ' ? r.s : 'DNF1',
        }));
      return { rows: [...r1Finished, ...r1Out], leaderTime, showCutLine: r1Finished.length > 30 };
    }

    if (this.viewMode === 'RUN2' && isTwoRun) {
      const r2Finished = allRows
        .filter((r) => Number.isFinite(r.r2))
        .map((r) => ({ ...r }))
        .sort((a, b) => a.r2 - b.r2 || (a.r || 999) - (b.r || 999));

      let prevT = null;
      let prevR = 0;
      r2Finished.forEach((row, idx) => {
        const t = Math.round(row.r2 * 100);
        row._viewRank = (prevT !== null && t === prevT) ? prevR : (idx + 1);
        prevT = t;
        prevR = row._viewRank;
        row._viewTime = row.r2;
        row._viewStatus = 'FINISHED';
      });
      const leaderTime = r2Finished[0]?.r2 ?? null;
      const r2Out = allRows
        .filter((r) => r.s === 'DNF2')
        .map((r) => ({
          ...r,
          _viewRank: null,
          _viewTime: null,
          _viewStatus: 'DNF2',
        }));
      return { rows: [...r2Finished, ...r2Out], leaderTime, showCutLine: false };
    }

    // FINAL view
    const mapped = allRows.map((r) => ({
      ...r,
      _viewRank: r.s === 'FINISHED' ? r.r : null,
      _viewTime: r.s === 'FINISHED' ? r.t : null,
      _viewStatus: r.s || 'DNS',
    }));
    const leaderTime = mapped.find((r) => r._viewStatus === 'FINISHED' && Number.isFinite(r._viewTime))?._viewTime ?? null;
    return { rows: mapped, leaderTime, showCutLine: false };
  }

  _filterRows(rows) {
    let out = rows;
    if (this.statusFilter === 'FINISHED') {
      out = out.filter((r) => r._viewStatus === 'FINISHED');
    } else if (this.statusFilter === 'OUT') {
      out = out.filter((r) => r._viewStatus !== 'FINISHED');
    }
    const q = this.searchQuery.trim().toLowerCase();
    if (q) {
      out = out.filter((r) =>
        String(r.n || '').toLowerCase().includes(q) ||
        String(r.c || '').toLowerCase().includes(q) ||
        String(r.b || '').includes(q)
      );
    }
    return out;
  }

  render() {
    if (!this.hostEl || !this.snapshot) return;
    const snap = this.snapshot;
    const meta = this._getTourMeta(snap);
    const isTwoRun = Boolean(snap.isTwoRun);
    const allRows = Array.isArray(snap.rows) ? snap.rows : [];
    const finishers = allRows.filter((r) => r.s === 'FINISHED');
    const podium = finishers.slice(0, 3);
    const winner = podium[0] || null;
    const winnerName = winner ? splitAthleteName(winner.n) : null;
    const winnerTime = winner?.t ?? null;

    const playerRow = allRows.find((r) => r.p === 1 || (snap.playerId && r.id === snap.playerId)) || null;
    const isCupCat = ['WC', 'WC_FINALS', 'COC'].includes(String(snap?.category || '').toUpperCase());
    const hasCupPts = isCupCat && (Boolean(meta.cupLabel) || allRows.some((r) => (r.cp || 0) > 0));
    const hasFisPts = allRows.some((r) => Number.isFinite(r.fp));

    const { rows: viewRows, leaderTime, showCutLine } = this._buildViewRows(snap);
    const filteredRows = this._filterRows(viewRows);

    const genderLabel = snap.gender === 'W' ? "WOMEN'S" : "MEN'S";
    const discLabel = DISC_FULL[snap.discipline] || snap.discipline || 'ALPINE';
    const eventTitleLine = `${genderLabel} ${discLabel}`;

    const sheetTitle = this.viewMode === 'RUN1'
      ? 'OFFICIAL RUN 1 CLASSIFICATION'
      : (this.viewMode === 'RUN2' ? 'RUN 2 FASTEST SPLITS' : 'OFFICIAL RESULTS');

    // Player summary card in left strip
    let playerCardHtml = '';
    if (playerRow) {
      const pFinished = playerRow.s === 'FINISHED' && playerRow.r != null;
      const pRankTxt = pFinished ? `P${playerRow.r}` : (playerRow.s || 'DNS');
      const pGapTxt = pFinished
        ? (playerRow.r === 1 ? fmtOfficialTime(playerRow.t) : fmtGap((playerRow.t || 0) - (winnerTime || 0)))
        : (Number.isFinite(playerRow.r1) ? `R1 ${fmtOfficialTime(playerRow.r1)}` : 'No Time');
      const earnings = (this.playerOutcome?.prizeEur || 0) + (this.playerOutcome?.sponsorBonusEur || 0);
      const pillBits = [];
      if (isTwoRun && pFinished && Number.isFinite(playerRow.m) && playerRow.m !== 0) {
        pillBits.push(playerRow.m > 0 ? `▲ +${playerRow.m} in R2` : `▼ ${playerRow.m} in R2`);
      }
      if (Number.isFinite(playerRow.fp)) {
        pillBits.push(`${playerRow.fp.toFixed(2)} FIS`);
      }
      if ((playerRow.cp || 0) > 0) {
        pillBits.push(`+${playerRow.cp} ${meta.cupLabel || 'Cup'} pts`);
      }
      if (earnings > 0) {
        pillBits.push(fmtEur(earnings));
      }

      playerCardHtml = `
        <div class="hub6b-res-player-card ${pFinished && playerRow.r <= 3 ? 'is-podium' : (!pFinished ? 'is-dnf' : '')}">
          <div class="hub6b-res-player-top">
            <span class="hub6b-res-player-eyebrow">YOUR RESULT · BIB ${escapeHtml(String(playerRow.b ?? '—'))}</span>
            <button type="button" class="hub6b-res-jump-btn" data-res-jump-player="1">↓ Jump to Me</button>
          </div>
          <div class="hub6b-res-player-main">
            <span class="hub6b-res-player-rank fis-display">${escapeHtml(pRankTxt)}</span>
            <span class="hub6b-res-player-gap fis-num">${escapeHtml(pGapTxt)}</span>
          </div>
          ${pillBits.length > 0 ? `
            <div class="hub6b-res-player-pills">
              ${pillBits.map((txt) => `<span>${escapeHtml(txt)}</span>`).join('')}
            </div>
          ` : ''}
        </div>
      `;
    }

    // Podium mini-strip (1st / 2nd / 3rd)
    const podiumHtml = podium.length > 0 ? `
      <div class="hub6b-res-podium-list">
        ${podium.map((row, idx) => {
          const rank = row.r ?? (idx + 1);
          const nm = splitAthleteName(row.n);
          const timeStr = rank === 1 ? fmtOfficialTime(row.t) : fmtGap((row.t || 0) - (winnerTime || 0));
          return `
            <div class="hub6b-res-pod-row is-r${rank} ${row.p === 1 ? 'is-player' : ''}">
              <span class="hub6b-res-pod-medal">${rank}</span>
              ${flagImgHtml(row.c || 'FIS', 'fis-flag--sm')}
              <span class="hub6b-res-pod-name">
                <span class="hub6b-res-first">${escapeHtml(nm.first)}</span>
                <strong class="hub6b-res-last">${escapeHtml(nm.last)}</strong>
              </span>
              <span class="hub6b-res-pod-time fis-num">${escapeHtml(timeStr)}</span>
            </div>
          `;
        }).join('')}
      </div>
    ` : '';

    // Table body rows
    let bodyContentHtml = '';
    if (snap.cancelled) {
      bodyContentHtml = `
        <div class="hub6b-res-empty">
          <div class="fis-display" style="font-size:20px; color:#be123c; margin-bottom:4px;">RACE CANCELLED BY FIS JURY</div>
          <div>Hazardous weather or course conditions prevented an official classification for ${escapeHtml(snap.name || snap.venueName || 'this event')}.</div>
        </div>
      `;
    } else if (filteredRows.length === 0) {
      bodyContentHtml = `
        <div class="hub6b-res-empty">
          No athletes match the current filter.
        </div>
      `;
    } else {
      const showSplitsCols = isTwoRun && this.viewMode === 'FINAL';
      const showMoveCol = isTwoRun && this.viewMode === 'FINAL';
      const showPtsCols = this.viewMode === 'FINAL' && (hasCupPts || hasFisPts);
      const qCutUnfiltered = showCutLine && this.statusFilter === 'ALL' && !this.searchQuery.trim();

      let cutInserted = false;
      const rowsHtml = filteredRows.map((row) => {
        let cutDivider = '';
        if (qCutUnfiltered && !cutInserted && row._viewRank != null && row._viewRank > 30) {
          cutInserted = true;
          cutDivider = `
            <tr class="hub6b-res-cut-row">
              <td colspan="${showSplitsCols ? 10 : 8}">
                <span>TOP 30 QUALIFY FOR RUN 2 (REVERSE ORDER)</span>
              </td>
            </tr>
          `;
        }

        const isP1 = row._viewStatus === 'FINISHED' && row._viewRank === 1;
        const isPodium = row._viewStatus === 'FINISHED' && row._viewRank != null && row._viewRank <= 3;
        const isPlayer = row.p === 1 || (snap.playerId && row.id === snap.playerId);
        const nm = splitAthleteName(row.n);

        let timeText = '—';
        if (row._viewStatus === 'FINISHED' && Number.isFinite(row._viewTime)) {
          timeText = isP1
            ? fmtOfficialTime(row._viewTime)
            : fmtGap(row._viewTime - (leaderTime ?? row._viewTime));
        } else {
          timeText = row._viewStatus;
        }

        const rankCell = row._viewRank != null
          ? `<span class="hub6b-res-rank-num ${isPodium ? `is-top${row._viewRank}` : ''}">${row._viewRank}</span>`
          : `<span class="hub6b-res-status-tag is-${escapeHtml(String(row._viewStatus).toLowerCase())}">${escapeHtml(row._viewStatus)}</span>`;

        const trCls = [
          'hub6b-res-tr',
          isP1 ? 'is-p1' : '',
          isPlayer ? 'is-player' : '',
          row._viewStatus !== 'FINISHED' ? 'is-out' : '',
        ].filter(Boolean).join(' ');

        return `${cutDivider}
          <tr class="${trCls}" ${isPlayer ? 'data-res-player-row="1"' : ''}>
            <td class="hub6b-res-col-rank fis-num">${rankCell}</td>
            ${showMoveCol ? `<td class="hub6b-res-col-move fis-num">${row._viewStatus === 'FINISHED' ? renderMovementBadge(row.m) : ''}</td>` : ''}
            <td class="hub6b-res-col-nat">
              <span class="hub6b-res-nat-wrap">${flagImgHtml(row.c || 'FIS', 'fis-flag--sm')}
              <span class="hub6b-res-ioc fis-num">${escapeHtml(row.c || 'FIS')}</span></span>
            </td>
            <td class="hub6b-res-col-name">
              <span class="hub6b-res-first">${escapeHtml(nm.first)}</span>
              <strong class="hub6b-res-last">${escapeHtml(nm.last)}</strong>
              ${isPlayer ? '<span class="hub6b-res-you-pill">YOU</span>' : ''}
            </td>
            <td class="hub6b-res-col-bib"><span class="fis-bib-box">${escapeHtml(String(row.b ?? '—'))}</span></td>
            ${showSplitsCols ? `
              <td class="hub6b-res-col-split fis-num">${Number.isFinite(row.r1) ? fmtOfficialTime(row.r1) : '—'}</td>
              <td class="hub6b-res-col-split fis-num">${Number.isFinite(row.r2) ? fmtOfficialTime(row.r2) : '—'}</td>
            ` : ''}
            <td class="hub6b-res-col-time fis-num ${isP1 ? 'is-leader' : ''}">${escapeHtml(timeText)}</td>
            ${showPtsCols && hasCupPts ? `
              <td class="hub6b-res-col-pts fis-num">${(row.cp || 0) > 0 ? `<span class="hub6b-res-cup-pill">+${row.cp}</span>` : ''}</td>
            ` : ''}
            ${showPtsCols && hasFisPts ? `
              <td class="hub6b-res-col-fis fis-num">${Number.isFinite(row.fp) ? row.fp.toFixed(2) : ''}</td>
            ` : ''}
          </tr>
        `;
      }).join('');

      bodyContentHtml = `
        <table class="hub6b-res-table">
          <thead>
            <tr>
              <th style="width:42px; text-align:center;">RK</th>
              ${showMoveCol ? '<th style="width:36px; text-align:center;">+/-</th>' : ''}
              <th style="width:62px;">NAT</th>
              <th>ATHLETE</th>
              <th style="width:38px; text-align:center;">BIB</th>
              ${showSplitsCols ? '<th style="width:62px; text-align:right;">RUN 1</th><th style="width:62px; text-align:right;">RUN 2</th>' : ''}
              <th style="width:76px; text-align:right;">${this.viewMode === 'RUN2' ? 'R2 TIME' : 'TIME / DIFF'}</th>
              ${showPtsCols && hasCupPts ? `<th style="width:46px; text-align:right;">${escapeHtml(meta.cupLabel || 'PTS')}</th>` : ''}
              ${showPtsCols && hasFisPts ? '<th style="width:52px; text-align:right;">FIS</th>' : ''}
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      `;
    }

    const existing = this.hostEl.querySelector('[data-race-results-modal="1"]');
    if (existing) { if (typeof existing.remove === 'function') existing.remove(); else existing.parentNode?.removeChild?.(existing); }

    const overlay = document.createElement('div');
    overlay.className = 'hub6b-res-backdrop';
    overlay.setAttribute('data-race-results-modal', '1');
    overlay.style.setProperty('--fis-tier-accent', meta.accent);

    const starters = snap.starterCount ?? allRows.length;
    const finCount = snap.finisherCount ?? finishers.length;
    const dnfCount = snap.dnfCount ?? allRows.filter((r) => String(r.s || '').startsWith('DNF') || r.s === 'DSQ').length;
    const dnqCount = snap.dnqCount ?? allRows.filter((r) => r.s === 'DNQ').length;
    const penText = Number.isFinite(snap.penalty) ? `PEN ${snap.penalty.toFixed(2)}` : '';

    overlay.innerHTML = `
      <div class="hub6b-res-stage" role="dialog" aria-modal="true" aria-label="Official FIS Race Results">
        <!-- Left Tall Broadcast Winner Strip -->
        <aside class="hub6b-res-winner-strip fis-glass fis-glass--tall-edges">
          ${renderGlobeWatermark()}
          <div class="hub6b-res-brand-block">
            <div class="hub6b-res-tour-lockup">
              <span class="hub6b-res-tour-brand">${escapeHtml(meta.brand)}</span>
              <span class="hub6b-res-tour-name">${escapeHtml(meta.tour)}</span>
            </div>
            <div class="hub6b-res-event-sub">${escapeHtml(eventTitleLine)}</div>
            <div class="hub6b-res-venue-line">
              ${flagImgHtml(snap.country || 'SUI', 'fis-flag--sm')}
              <span>${escapeHtml(snap.venueName || snap.name || 'FIS Venue')} ${escapeHtml(snap.country || '')}</span>
              ${snap.nightRace ? '<span title="Night Race">🌙</span>' : ''}
            </div>
            <div class="hub6b-res-date-line fis-num">
              ${escapeHtml(fmtDateNice(snap.date))}${penText ? ` · ${escapeHtml(penText)}` : ''}
            </div>
          </div>

          ${winner && winnerName ? `
            <div class="hub6b-res-winner-hero">
              <div class="hub6b-res-winner-eyebrow">RACE WINNER · ${escapeHtml(fmtOfficialTime(winnerTime))}</div>
              <div class="hub6b-res-winner-id">
                ${flagImgHtml(winner.c || 'FIS', 'fis-flag--lg')}
                <div class="fis-name-stack">
                  <span class="fis-name-first">${escapeHtml(winnerName.first)}</span>
                  <span class="fis-name-last">${escapeHtml(winnerName.last)}</span>
                </div>
              </div>
            </div>
          ` : ''}

          ${podiumHtml}
          ${playerCardHtml}

          <div class="hub6b-res-tech-footer fis-num">
            <span><strong>${starters}</strong> Started</span>
            <span><strong>${finCount}</strong> Fin</span>
            ${dnqCount > 0 ? `<span><strong>${dnqCount}</strong> DNQ</span>` : ''}
            <span><strong>${dnfCount}</strong> DNF/DSQ</span>
          </div>
        </aside>

        <!-- Right Official Results Sheet + Standalone LONGINES Footer -->
        <div class="hub6b-res-right-col">
          <div class="hub6b-res-sheet fis-glass fis-glass--tall-edges">
            <div class="hub6b-res-sheet-head">
              <div class="hub6b-res-sheet-title-wrap">
                <span class="hub6b-res-sheet-title">${escapeHtml(sheetTitle)}</span>
                <span class="hub6b-res-count-pill fis-num">${filteredRows.length} / ${viewRows.length}</span>
              </div>
              <div class="hub6b-res-head-actions">
                ${isTwoRun && !snap.cancelled ? `
                  <div class="hub6b-res-seg">
                    <button type="button" class="${this.viewMode === 'FINAL' ? 'is-active' : ''}" data-res-view="FINAL">FINAL</button>
                    <button type="button" class="${this.viewMode === 'RUN1' ? 'is-active' : ''}" data-res-view="RUN1">RUN 1</button>
                    <button type="button" class="${this.viewMode === 'RUN2' ? 'is-active' : ''}" data-res-view="RUN2">RUN 2</button>
                  </div>
                ` : ''}
                <div class="hub6b-res-export-group">
                  <button type="button" class="hub6b-res-export-btn" data-res-copy-json="1" title="Copy Race Lore JSON to clipboard">Copy JSON</button>
                  <button type="button" class="hub6b-res-export-btn" data-res-save-json="1" title="Save or share Race Lore .json file">Save .json</button>
                </div>
                <button type="button" class="hub6b-res-close-btn" data-res-close="1">${escapeHtml(this.closeLabel)}</button>
              </div>
            </div>

            ${!snap.cancelled ? `
              <div class="hub6b-res-toolbar">
                <input
                  type="search"
                  class="hub6b-res-search"
                  placeholder="Search athlete, nation (AUT, SUI…), or bib…"
                  value="${escapeHtml(this.searchQuery)}"
                  data-res-search="1"
                />
                <div class="hub6b-chip-row">
                  <button type="button" class="hub6b-chip ${this.statusFilter === 'ALL' ? 'is-active' : ''}" data-res-filter="ALL">All</button>
                  <button type="button" class="hub6b-chip ${this.statusFilter === 'FINISHED' ? 'is-active' : ''}" data-res-filter="FINISHED">Finishers</button>
                  <button type="button" class="hub6b-chip ${this.statusFilter === 'OUT' ? 'is-active' : ''}" data-res-filter="OUT">DNF / DNQ</button>
                </div>
              </div>
            ` : ''}

            <div class="hub6b-res-scroll" data-res-scroll="1">
              ${bodyContentHtml}
            </div>
          </div>

          ${renderLonginesBar(`${snap.category || 'FIS'} · ${snap.discipline || 'ALPINE'} · OFFICIAL CLASSIFICATION`)}
        </div>
      </div>
    `;

    this.hostEl.appendChild(overlay);

    // Wire events
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) {
        audioHaptics.playClick();
        this.close();
      }
    });

    overlay.querySelectorAll('[data-res-close="1"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.close();
      });
    });

    const flashBtn = (btn, doneLabel, origLabel) => {
      if (!btn) return;
      btn.textContent = doneLabel;
      btn.classList.add('is-done');
      clearTimeout(btn._flashTimer);
      btn._flashTimer = setTimeout(() => {
        btn.textContent = origLabel;
        btn.classList.remove('is-done');
      }, 1800);
    };

    const copyBtn = overlay.querySelector('[data-res-copy-json="1"]');
    copyBtn?.addEventListener('click', async () => {
      audioHaptics.playClick();
      try {
        const payload = buildRaceLoreJson(this.state, this.snapshot, { playerOutcome: this.playerOutcome });
        const jsonStr = JSON.stringify(payload, null, 2);
        const sizeLabel = formatCompactBytes(estimateJsonBytes(jsonStr));
        const res = await copyJsonToClipboard(jsonStr, {
          hostEl: this.hostEl,
          title: 'Copy Race Lore JSON',
        });
        if (res.ok) {
          flashBtn(copyBtn, 'Copied!', 'Copy JSON');
          this.onToast?.(`Copied race lore JSON (${sizeLabel})`);
        } else if (res.method === 'manual_modal') {
          this.onToast?.('Select All & Copy from the dialog.');
        } else {
          this.onToast?.('Clipboard unavailable on this device.', true);
        }
      } catch (err) {
        this.onToast?.(`Race JSON export failed: ${err.message}`, true);
      }
    });

    const saveBtn = overlay.querySelector('[data-res-save-json="1"]');
    saveBtn?.addEventListener('click', async () => {
      audioHaptics.playClick();
      try {
        const payload = buildRaceLoreJson(this.state, this.snapshot, { playerOutcome: this.playerOutcome });
        const jsonStr = JSON.stringify(payload, null, 2);
        const filename = buildRaceExportFilename(this.snapshot);
        const sizeLabel = formatCompactBytes(estimateJsonBytes(jsonStr));
        const res = await exportJsonFile(filename, jsonStr);
        if (res.ok) {
          flashBtn(saveBtn, res.method === 'share' ? 'Shared!' : 'Saved!', 'Save .json');
          this.onToast?.(`${res.method === 'share' ? 'Shared' : 'Saved'} ${filename} (${sizeLabel})`);
        } else if (!res.cancelled) {
          this.onToast?.('File export is unavailable on this browser.', true);
        }
      } catch (err) {
        this.onToast?.(`Race JSON save failed: ${err.message}`, true);
      }
    });

    overlay.querySelectorAll('[data-res-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.viewMode = btn.getAttribute('data-res-view') || 'FINAL';
        this.render();
      });
    });

    overlay.querySelectorAll('[data-res-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.statusFilter = btn.getAttribute('data-res-filter') || 'ALL';
        this.render();
      });
    });

    const searchInput = overlay.querySelector('[data-res-search="1"]');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        this.searchQuery = e.target.value || '';
        const caret = e.target.selectionStart;
        this.render();
        const nextInput = this.hostEl.querySelector('[data-res-search="1"]');
        if (nextInput) {
          nextInput.focus();
          try { nextInput.setSelectionRange(caret, caret); } catch {}
        }
      });
    }

    overlay.querySelector('[data-res-jump-player="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      if (this.statusFilter !== 'ALL' || this.searchQuery) {
        this.statusFilter = 'ALL';
        this.searchQuery = '';
        this.render();
      }
      const pRowEl = this.hostEl.querySelector('[data-res-player-row="1"]');
      if (pRowEl) {
        pRowEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        pRowEl.classList.remove('is-pulse');
        void pRowEl.offsetWidth;
        pRowEl.classList.add('is-pulse');
      }
    });
  }
}
