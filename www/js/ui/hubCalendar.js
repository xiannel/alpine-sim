import { formatMoney } from './fisFormat.js';
import { backStack } from './backStack.js';
// Step 6B — Interactive 7-Column FIS Season Month Calendar
// Browse Oct–Apr month-by-month, filter by Tier & Discipline, inspect eligibility & travel cost,
// Enter / Withdraw from races, and run Coach Auto-Plan.

import { getPlayerAthlete } from '../engine/career/careerState.js';
import {
  enterPlayerInEvent,
  withdrawPlayerFromEvent,
  autoPlanPlayerSchedule,
  previewEventTravelCost,
} from '../engine/career/careerLoop.js';
import { evaluatePlayerEventEligibility } from '../engine/career/federations.js';
import { escapeHtml } from './fisFormat.js';
import { audioHaptics } from './audioHaptics.js';

const TIER_FILTERS = [
  { id: 'ALL', label: 'All', dot: null },
  { id: 'OWG', label: 'OWG', dot: 'hub6b-cat-OWG' },
  { id: 'WSC', label: 'WSC', dot: 'hub6b-cat-WSC' },
  { id: 'WC_FINALS', label: 'WCF', dot: 'hub6b-cat-WC_FINALS' },
  { id: 'WC', label: 'WC', dot: 'hub6b-cat-WC' },
  { id: 'COC', label: 'COC', dot: 'hub6b-cat-COC' },
  { id: 'COC_EC', label: 'EC', dot: 'hub6b-cat-COC-EC' },
  { id: 'COC_NAC', label: 'NAC', dot: 'hub6b-cat-COC-NAC' },
  { id: 'COC_FEC', label: 'FEC', dot: 'hub6b-cat-COC-FEC' },
  { id: 'COC_SAC', label: 'SAC', dot: 'hub6b-cat-COC-SAC' },
  { id: 'COC_ANC', label: 'ANC', dot: 'hub6b-cat-COC-ANC' },
  { id: 'JWSC', label: 'JWSC', dot: 'hub6b-cat-JWSC' },
  { id: 'NC', label: 'NC', dot: 'hub6b-cat-NC' },
  { id: 'FIS', label: 'FIS', dot: 'hub6b-cat-FIS' },
  { id: 'NJC', label: 'NJC', dot: 'hub6b-cat-NJC' },
  { id: 'NJR', label: 'NJR', dot: 'hub6b-cat-NJR' },
  { id: 'UNI', label: 'UNI', dot: 'hub6b-cat-UNI' },
  { id: 'ENL', label: 'ENL', dot: 'hub6b-cat-ENL' },
];

const DISC_FILTERS = ['ALL', 'DH', 'SG', 'GS', 'SL'];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function fmtMonthTitle(ym) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, (m || 1) - 1, 1));
  return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function fmtModalDate(iso) {
  if (!iso) return '—';
  const d = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).toUpperCase();
}
function shiftMonth(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, (m || 1) - 1 + delta, 1));
  const yy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${yy}-${mm}`;
}

const COC_TOUR_SET = new Set(['EC', 'NAC', 'FEC', 'SAC', 'ANC']);

function getEventBadgeInfo(evt) {
  const cat = String(evt?.category || 'FIS').toUpperCase();
  if (cat === 'COC') {
    const tour = String(evt?.tour || '').toUpperCase();
    if (COC_TOUR_SET.has(tour)) {
      return {
        cssClass: `hub6b-cat-COC-${tour}`,
        gridLabel: tour,
        modalLabel: `COC · ${tour}`,
      };
    }
    return { cssClass: 'hub6b-cat-COC', gridLabel: 'COC', modalLabel: 'COC' };
  }
  if (cat === 'WC_FINALS') {
    return { cssClass: 'hub6b-cat-WC_FINALS', gridLabel: 'WCF', modalLabel: 'WC FINALS' };
  }
  if (cat === 'WJC') {
    return { cssClass: 'hub6b-cat-JWSC', gridLabel: 'JWSC', modalLabel: 'JWSC' };
  }
  return { cssClass: `hub6b-cat-${cat}`, gridLabel: cat, modalLabel: cat };
}

function matchesTier(evt, filter) {
  if (filter === 'ALL') return true;
  if (filter.startsWith('COC_')) {
    const tour = filter.slice(4);
    return evt.category === 'COC' && String(evt.tour || '').toUpperCase() === tour;
  }
  if (filter === 'JWSC') return evt.category === 'JWSC' || evt.category === 'WJC';
  return evt.category === filter;
}

function checkEventEligibility(state, player, evt, eligCache = null) {
  const res = evaluatePlayerEventEligibility({
    athletes: state.athletes,
    registry: state.fisRegistry,
    player,
    event: evt,
    seasonYear: state.seasonYear,
    olympicDelegations: state.olympicDelegationsByGender?.[evt.gender] || state.olympicDelegations || null,
    cache: eligCache,
  });
  return {
    eligible: Boolean(res.eligible),
    code: res.code || 'OK',
    note: res.reason || '',
  };
}

export class HubCalendarTab {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.viewMonth = null;
    this.selectedDate = null;
    this.tierFilter = 'ALL';
    this.discFilter = 'ALL';
    this.dayModalOpen = false;
    this._historyPushed = false;
    this._ignoringOwnBack = false;
    this._listenersAttached = false;
    this._boundKeyDown = null;
    this._boundPopState = null;
    this._lastContainer = null;
    this._lastState = null;
    this._lastSeasonYear = null;
    this.showAllOnSelectedDay = false;
    this._lastSeasonYear = null;
  }

  _syncDefaults(state) {
    const today = state.currentDate || '2026-10-01';
    const seasonYear = state.seasonYear ?? null;
    if (this._lastSeasonYear != null && seasonYear != null && this._lastSeasonYear !== seasonYear) {
      this.viewMonth = today.slice(0, 7);
      this.selectedDate = today;
      this.dayModalOpen = false;
    }
    this._lastSeasonYear = seasonYear;
    if (!this.viewMonth) this.viewMonth = today.slice(0, 7);
    if (!this.selectedDate) this.selectedDate = today;
  }

  _ensureListeners() {
    this._listenersAttached = true;
  }

  _removeListeners() {
    this._listenersAttached = false;
  }

  openDayModal(iso) {
    if (!iso) return;
    this.selectedDate = iso;
    this.showAllOnSelectedDay = false;
    this.dayModalOpen = true;
    backStack.push('alpine-cal-day-modal', () => this.closeDayModal({ fromPopState: true }));
    if (this._lastContainer && this._lastState) {
      this.render(this._lastContainer, this._lastState);
    }
  }

  closeDayModal({ fromPopState = false, silentHistory = false } = {}) {
    if (!this.dayModalOpen && !silentHistory) return;
    const wasOpen = this.dayModalOpen;
    this.dayModalOpen = false;
    if (!fromPopState) {
      backStack.pop('alpine-cal-day-modal', { silentHistory });
    }
    if (wasOpen && !silentHistory && this._lastContainer && this._lastState) {
      this.render(this._lastContainer, this._lastState);
    }
  }

  render(container, state) {
    const player = getPlayerAthlete(state);
    if (!player) return;
    this._syncDefaults(state);
    this._lastContainer = container;
    this._lastState = state;
    this._ensureListeners();

    const today = state.currentDate;
    const allEvents = (state.calendar?.inSeasonEvents || state.calendar?.events || [])
      .filter((e) => e.gender === player.gender);
    const enteredSet = new Set(state.playerSchedule?.enteredEventIds || []);
    const completedSet = new Set(state.completedEventIds || []);

    // Map FIS publish dates (Wednesdays)
    const rawFisSchedule =
      state.calendar?.fisListSchedule?.inSeasonWeeklyLists ||
      state.calendar?.fisListDates ||
      state.calendar?.fisPublishSchedule ||
      [];
    const fisPubDates = new Set(
      rawFisSchedule
        .map((x) => (typeof x === 'string' ? x : x?.publishedDate || x?.publishDate || x?.date))
        .filter(Boolean)
    );

    // Filtered events grouped by date
    const eventsByDate = new Map();
    for (const evt of allEvents) {
      if (!matchesTier(evt, this.tierFilter)) continue;
      if (this.discFilter !== 'ALL' && evt.discipline !== this.discFilter) continue;
      if (!eventsByDate.has(evt.date)) eventsByDate.set(evt.date, []);
      eventsByDate.get(evt.date).push(evt);
    }

    // Build month calendar matrix (Monday = col 0 .. Sunday = col 6)
    const [yearNum, monthNum] = this.viewMonth.split('-').map(Number);
    const firstUtc = new Date(Date.UTC(yearNum, monthNum - 1, 1));
    const daysInMonth = new Date(Date.UTC(yearNum, monthNum, 0)).getUTCDate();
    const startOffset = (firstUtc.getUTCDay() + 6) % 7;

    const numRows = Math.ceil((startOffset + daysInMonth) / 7);
    const trailingEmpty = numRows * 7 - (startOffset + daysInMonth);
    const cells = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push('<div class="hub6b-cal-cell is-empty"></div>');
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${this.viewMonth}-${String(day).padStart(2, '0')}`;
      const dayEvents = eventsByDate.get(iso) || [];
      const isToday = iso === today;
      const isPast = iso < today;
      const isSelected = this.dayModalOpen && iso === this.selectedDate;
      const isFisPub = fisPubDates.has(iso);
      const hasEntered = dayEvents.some((e) => enteredSet.has(e.id) && !completedSet.has(e.id));

      const ordered = [...dayEvents].sort((a, b) => Number(enteredSet.has(b.id)) - Number(enteredSet.has(a.id)));
      const shown = ordered.slice(0, 2);
      const moreCount = ordered.length - shown.length;

      const pillsHtml = shown.map((evt) => {
        const isEntered = enteredSet.has(evt.id);
        const badge = getEventBadgeInfo(evt);
        const tag = `${badge.gridLabel} ${evt.discipline}`;
        const tip = `${badge.modalLabel} ${evt.discipline} · ${evt.venueName || evt.name}`;
        return `<div class="hub6b-cal-evt-pill ${escapeHtml(badge.cssClass)} ${isEntered ? 'is-entered' : ''}" title="${escapeHtml(tip)}">${isEntered ? '✓ ' : ''}${escapeHtml(tag)}</div>`;
      }).join('');

      const cellClasses = [
        'hub6b-cal-cell',
        isToday ? 'is-today' : '',
        isPast ? 'is-past' : '',
        hasEntered ? 'is-entered-day' : '',
        isSelected ? 'is-selected' : '',
      ].filter(Boolean).join(' ');

      cells.push(`
        <div class="${cellClasses}" data-cal-date="${iso}" role="button" tabindex="0">
          <div class="hub6b-cal-daynum">
            <span>${day}</span>
            <span class="hub6b-cal-cell-meta">
              ${moreCount > 0 ? `<span class="hub6b-cal-more">+${moreCount}</span>` : ''}
              ${isFisPub ? '<span class="hub6b-cal-fis-tag" title="Weekly FIS Points List Published">FIS</span>' : ''}
            </span>
          </div>
          ${shown.length > 0 ? `<div class="hub6b-cal-pills ${shown.length === 1 ? 'is-single' : ''}">${pillsHtml}</div>` : ''}
        </div>
      `);
    }
    for (let i = 0; i < trailingEmpty; i++) {
      cells.push('<div class="hub6b-cal-cell is-empty"></div>');
    }

    // Selected Day Inspector (respects active Tier/Disc filters while always surfacing entered races)
    const allSelectedDayEvents = allEvents.filter((e) => e.date === this.selectedDate);
    const hasActiveFilter = this.tierFilter !== 'ALL' || this.discFilter !== 'ALL';
    const filteredDayEvents = (!hasActiveFilter || this.showAllOnSelectedDay)
      ? allSelectedDayEvents
      : allSelectedDayEvents.filter((e) =>
          enteredSet.has(e.id) ||
          (matchesTier(e, this.tierFilter) && (this.discFilter === 'ALL' || e.discipline === this.discFilter))
        );
    const hiddenByFilterCount = Math.max(0, allSelectedDayEvents.length - filteredDayEvents.length);
    const selectedDayEvents = filteredDayEvents;
    const sameDayEnteredEvent = allSelectedDayEvents.find((e) => enteredSet.has(e.id)) || null;
    const eligCache = new Map();

    const filterNoteHtml = hiddenByFilterCount > 0
      ? `<div style="display:flex; align-items:center; justify-content:space-between; gap:6px; font-size:11px; color:var(--fis-ink-muted); padding:4px 6px; background:rgba(10,22,40,0.05); border-radius:2px;">
           <span>${hiddenByFilterCount} other race${hiddenByFilterCount === 1 ? '' : 's'} hidden by active filter</span>
           <button type="button" class="hub6b-chip" data-cal-show-all="1">Show All (${allSelectedDayEvents.length})</button>
         </div>`
      : (hasActiveFilter && this.showAllOnSelectedDay && allSelectedDayEvents.length > 0
          ? `<div style="display:flex; align-items:center; justify-content:space-between; gap:6px; font-size:11px; color:var(--fis-ink-muted); padding:4px 6px; background:rgba(10,22,40,0.05); border-radius:2px;">
               <span>Showing all ${allSelectedDayEvents.length} races on this date</span>
               <button type="button" class="hub6b-chip" data-cal-show-all="0">Apply Filter</button>
             </div>`
          : '');

    const inspectorListHtml = selectedDayEvents.length === 0
      ? `${filterNoteHtml}<div style="font-size:12px; color:var(--fis-ink-muted); padding:14px 4px;">No matching ${player.gender === 'W' ? "Women's" : "Men's"} FIS races on <strong>${escapeHtml(this.selectedDate)}</strong>.${fisPubDates.has(this.selectedDate) ? '<br/><br/>📋 Official <strong>Weekly FIS Points List</strong> publishes on this Wednesday.' : ''}</div>`
      : filterNoteHtml + selectedDayEvents.map((evt) => {
          const isEntered = enteredSet.has(evt.id);
          const isDone = completedSet.has(evt.id);
          const isPast = evt.date < today;
          const dateConflict = !isEntered && sameDayEnteredEvent && sameDayEnteredEvent.id !== evt.id
            ? sameDayEnteredEvent
            : null;
          const elig = checkEventEligibility(state, player, evt, eligCache);
          const preview = previewEventTravelCost(state, evt);
          const tp = preview.travelPlan;
          const netTravel = preview.playerTravelCostEur;
          const paidEur = preview.paidDepositEur ?? netTravel;
          const originTag = preview.fromRegion !== (state.travel?.currentRegion || 'ALPS')
            ? ` (from ${preview.fromRegion})`
            : '';

          let btnHtml = '';
          const resSnap = state.raceResultsByEventId?.[evt.id] || null;
          const winRow = resSnap?.rows?.find((r) => r.s === 'FINISHED') || null;
          const pSnapRow = resSnap?.rows?.find((r) => r.p === 1) || null;
          if (isDone && resSnap) {
            btnHtml = `<button type="button" class="fis-btn fis-btn-navy fis-btn-sm" data-cal-results="${escapeHtml(evt.id)}">📊 Results</button>`;
          } else if (isDone) {
            btnHtml = '<span class="fis-badge" style="background:#cbd5e1; color:#1e293b;">COMPLETED</span>';
          } else if (isPast) {
            btnHtml = '<span class="fis-badge" style="background:#e2e8f0; color:#475569;">PASSED</span>';
          } else if (isEntered) {
            btnHtml = evt.date === today
              ? `<button type="button" class="fis-btn fis-btn-primary fis-btn-sm" data-cal-launch="${escapeHtml(evt.id)}">🎿 Race Briefing</button>`
              : `<button type="button" class="fis-btn fis-btn-sm" data-cal-withdraw="${escapeHtml(evt.id)}" style="color:#be123c; border-color:rgba(225,29,72,0.4);">Withdraw${paidEur > 0 ? ` (+${formatMoney(paidEur)})` : ''}</button>`;
          } else if (dateConflict) {
            btnHtml = '<span class="fis-badge" style="background:rgba(245,158,11,0.18); color:#92400e;">DATE CONFLICT</span>';
          } else if (elig.eligible) {
            btnHtml = `<button type="button" class="fis-btn fis-btn-primary fis-btn-sm" data-cal-enter="${escapeHtml(evt.id)}">+ Enter${netTravel > 0 ? ` (${formatMoney(netTravel)})` : ''}</button>`;
          } else {
            btnHtml = '<span class="fis-badge" style="background:rgba(225,29,72,0.12); color:#be123c;">INELIGIBLE</span>';
          }

          const travelReadout = isEntered && !isDone && !isPast
            ? `Paid deposit: ${formatMoney(paidEur)} (refundable)`
            : `Travel: ${tp.travelDays > 0 ? `${tp.travelDays}d` : 'Local'}${originTag} · ${formatMoney(netTravel)}`;

          return `
          <div class="hub6b-cal-evt-row ${isEntered ? 'is-entered' : ''}">
            <div class="hub6b-cal-evt-main">
              <div class="hub6b-cal-evt-top">
                ${(() => {
                  const badge = getEventBadgeInfo(evt);
                  return `<span class="hub6b-cal-evt-pill ${escapeHtml(badge.cssClass)}" style="padding:2px 6px; font-size:10px;">${escapeHtml(badge.modalLabel)} · ${escapeHtml(evt.discipline)}</span>`;
                })()}
                <strong class="fis-display hub6b-cal-evt-venue">${escapeHtml(evt.venueName || evt.name)}</strong>
                ${isEntered ? '<span class="fis-badge fis-badge-green">ENTERED</span>' : ''}
              </div>
              <div class="hub6b-cal-evt-meta">
                ${escapeHtml(evt.name)} · Region: <strong>${escapeHtml(evt.macroRegion || 'ALPS')}</strong>
                ${evt.nightRace ? ' · 🌙 Night Race' : ''}
                ${evt.run2Format && evt.run2Format !== 'STANDARD_30' ? ` · ${escapeHtml(evt.run2Format)}` : ''}
              </div>
              <div class="hub6b-cal-evt-status">
                ${isDone && resSnap
                  ? (resSnap.cancelled
                      ? '<span style="color:#be123c; font-weight:700;">✕ Cancelled by FIS Jury</span>'
                      : `<span style="color:#0f2442; font-weight:700;">🏆 ${escapeHtml(winRow ? `${winRow.n} (${winRow.c})` : 'Official Result')}${pSnapRow ? ` · You: ${pSnapRow.s === 'FINISHED' && pSnapRow.r != null ? `P${pSnapRow.r}` : pSnapRow.s}` : ''}</span>`)
                  : `<span style="color:${elig.eligible ? '#047857' : '#be123c'}; font-weight:600;">${elig.eligible ? '✓ ' : '🔒 '}${escapeHtml(elig.note)}</span>`}
                ${dateConflict ? ` · <span style="color:#92400e; font-weight:600;">⚠ Conflict: ${escapeHtml(dateConflict.venueName || dateConflict.name)}</span>` : ''}
              </div>
            </div>
            <div class="hub6b-cal-evt-side">
              <span class="fis-mono hub6b-cal-evt-travel">${escapeHtml(travelReadout)}</span>
              ${btnHtml}
            </div>
          </div>
        `;
      }).join('');

    const enteredCount = (state.playerSchedule?.enteredEventIds || [])
      .filter((id) => !completedSet.has(id)).length;

    const modalHtml = this.dayModalOpen ? `
      <div class="hub6b-cal-modal-backdrop" data-cal-modal-backdrop="1">
        <div class="hub6b-cal-modal" role="dialog" aria-modal="true" aria-label="Schedule for ${escapeHtml(this.selectedDate)}">
          <div class="hub6b-cal-modal-head">
            <div style="display:flex; align-items:center; gap:8px; min-width:0;">
              <span class="fis-display" style="font-size:15px; letter-spacing:0.06em; font-weight:800;">${escapeHtml(fmtModalDate(this.selectedDate))}</span>
              <span class="hub6b-cal-modal-count fis-mono">${selectedDayEvents.length} EVENT${selectedDayEvents.length === 1 ? '' : 'S'}</span>
            </div>
            <button type="button" class="hub6b-cal-modal-close" data-cal-modal-close="1" aria-label="Close day schedule">✕</button>
          </div>
          <div class="hub6b-cal-modal-body">
            ${inspectorListHtml}
          </div>
        </div>
      </div>
    ` : '';

    container.innerHTML = `
      <section class="hub6b-cal-screen fis-panel-strong fis-panel-dual">
        <div class="hub6b-cal-topbar">
          <div class="hub6b-cal-navgroup">
            <button type="button" class="fis-btn fis-btn-sm hub6b-cal-navbtn" data-cal-month="-1" aria-label="Previous month">◀</button>
            <strong class="fis-display hub6b-cal-monthtitle">${escapeHtml(fmtMonthTitle(this.viewMonth))}</strong>
            <button type="button" class="fis-btn fis-btn-sm hub6b-cal-navbtn" data-cal-month="1" aria-label="Next month">▶</button>
            <button type="button" class="hub6b-chip" data-cal-today="1">Today</button>
          </div>
          <div class="hub6b-cal-navgroup">
            <span class="fis-badge fis-badge-green">${enteredCount} Scheduled</span>
            <button type="button" class="fis-btn fis-btn-navy fis-btn-sm hub6b-cal-navbtn" data-cal-autoplan="1">⚡ Auto-Plan</button>
          </div>
        </div>

        <div class="hub6b-cal-weekdays">
          ${WEEKDAYS.map((w) => `<div>${w}</div>`).join('')}
        </div>

        <div class="hub6b-cal-grid" style="--cal-rows:${numRows};">
          ${cells.join('')}
        </div>

        <div class="hub6b-cal-filterbar">
          <div class="hub6b-chip-row hub6b-cal-tier-row">
            ${TIER_FILTERS.map((t) => `
              <button type="button" class="hub6b-chip hub6b-cal-filter-chip ${this.tierFilter === t.id ? 'is-active' : ''}" data-cal-tier="${t.id}">${t.dot ? `<span class="hub6b-cat-dot ${t.dot}" aria-hidden="true"></span>` : ''}${escapeHtml(t.label)}</button>
            `).join('')}
          </div>
          <span class="hub6b-cal-filter-sep" aria-hidden="true"></span>
          <div class="hub6b-chip-row">
            ${DISC_FILTERS.map((d) => `
              <button type="button" class="hub6b-chip ${this.discFilter === d ? 'is-active' : ''}" data-cal-disc="${d}">${d}</button>
            `).join('')}
          </div>
        </div>
      </section>
      ${modalHtml}
    `;

    // Wire month nav & filters
    container.querySelectorAll('[data-cal-month]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.viewMonth = shiftMonth(this.viewMonth, Number(btn.getAttribute('data-cal-month')));
        this.render(container, state);
      });
    });

    container.querySelector('[data-cal-today="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this.viewMonth = today.slice(0, 7);
      this.selectedDate = today;
      this.render(container, state);
    });

    container.querySelectorAll('[data-cal-tier]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.tierFilter = btn.getAttribute('data-cal-tier');
        this.render(container, state);
      });
    });

    container.querySelectorAll('[data-cal-disc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.discFilter = btn.getAttribute('data-cal-disc');
        this.render(container, state);
      });
    });

    container.querySelectorAll('[data-cal-date]').forEach((cell) => {
      cell.addEventListener('click', () => {
        audioHaptics.playClick();
        this.openDayModal(cell.getAttribute('data-cal-date'));
      });
      cell.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          audioHaptics.playClick();
          this.openDayModal(cell.getAttribute('data-cal-date'));
        }
      });
    });

    container.querySelector('[data-cal-modal-close="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this.closeDayModal();
    });

    const modalBackdrop = container.querySelector('[data-cal-modal-backdrop="1"]');
    if (modalBackdrop) {
      modalBackdrop.addEventListener('click', (e) => {
        if (e.target === modalBackdrop) {
          audioHaptics.playClick();
          this.closeDayModal();
        }
      });
    }

    container.querySelectorAll('[data-cal-show-all]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.showAllOnSelectedDay = btn.getAttribute('data-cal-show-all') === '1';
        this.render(container, state);
      });
    });

    container.querySelectorAll('[data-cal-enter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        const eventId = btn.getAttribute('data-cal-enter');
        const res = enterPlayerInEvent(state, eventId);
        if (res.entered) {
          this.callbacks.onToast?.(`Entered ${res.event.venueName || res.event.name} (Travel: ${formatMoney(res.playerTravelCostEur || 0)}).`);
          this.callbacks.onStateMutated?.();
        } else {
          this.callbacks.onToast?.(res.reason || 'Could not enter race.', true);
        }
      });
    });

    container.querySelectorAll('[data-cal-withdraw]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        const eventId = btn.getAttribute('data-cal-withdraw');
        const res = withdrawPlayerFromEvent(state, eventId);
        if (res.withdrawn) {
          this.callbacks.onToast?.(`Withdrew from ${res.event.venueName || res.event.name}${res.refundedEur > 0 ? ` (+${formatMoney(res.refundedEur)} travel refunded)` : ""}.`);
          this.callbacks.onStateMutated?.();
        } else {
          this.callbacks.onToast?.(res.reason || 'Could not withdraw.', true);
        }
      });
    });

    container.querySelector('[data-cal-autoplan="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      const balBefore = Number(player?.finances?.balanceEur || 0);
      const added = autoPlanPlayerSchedule(state, { maxEvents: 22 });
      const spent = Math.max(0, Math.round(balBefore - Number(player?.finances?.balanceEur || 0)));
      const costNote = spent > 0 ? ` · Travel deposits: ${formatMoney(spent)} (refunded on withdrawal)` : '';
      this.callbacks.onToast?.(
        added.length > 0
          ? `Coach auto-planned ${added.length} race${added.length === 1 ? '' : 's'}${costNote}.`
          : 'Schedule already full or no additional eligible events found.'
      );
      this.callbacks.onStateMutated?.();
    });

    container.querySelectorAll('[data-cal-launch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        const evId = btn.getAttribute('data-cal-launch');
        const ev = allEvents.find((e) => e.id === evId) || null;
        this.callbacks.onOpenRaceBriefing?.(ev);
      });
    });

      container.querySelectorAll('[data-cal-results]').forEach((btn) => {
        btn.addEventListener('click', () => {
          audioHaptics.playClick();
          this.callbacks.onOpenRaceResults?.(btn.getAttribute('data-cal-results'));
        });
      });
  }
}
