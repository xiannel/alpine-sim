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
  { id: 'ALL', label: 'All Tiers' },
  { id: 'WC', label: 'WC / Finals' },
  { id: 'MAJORS', label: 'WSC / OWG' },
  { id: 'COC', label: 'COC' },
  { id: 'FIS', label: 'FIS / NC / WJC' },
  { id: 'ENL', label: 'ENL' },
];

const DISC_FILTERS = ['ALL', 'DH', 'SG', 'GS', 'SL'];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function fmtMonthTitle(ym) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, (m || 1) - 1, 1));
  return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function shiftMonth(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, (m || 1) - 1 + delta, 1));
  const yy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${yy}-${mm}`;
}

function matchesTier(evt, filter) {
  if (filter === 'ALL') return true;
  if (filter === 'WC') return evt.category === 'WC' || evt.category === 'WC_FINALS';
  if (filter === 'MAJORS') return evt.category === 'WSC' || evt.category === 'OWG';
  if (filter === 'FIS') return evt.category === 'FIS' || evt.category === 'NC' || evt.category === 'WJC';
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
    this.showAllOnSelectedDay = false;
    this._lastSeasonYear = null;
  }

  _syncDefaults(state) {
    const today = state.currentDate || '2026-10-01';
    const seasonYear = state.seasonYear ?? null;
    if (this._lastSeasonYear !== null && seasonYear !== this._lastSeasonYear) {
      this.viewMonth = today.slice(0, 7);
      this.selectedDate = today;
      this.showAllOnSelectedDay = false;
    }
    this._lastSeasonYear = seasonYear;
    if (!this.viewMonth) this.viewMonth = today.slice(0, 7);
    if (!this.selectedDate) this.selectedDate = today;
  }

  render(container, state) {
    const player = getPlayerAthlete(state);
    if (!player) return;
    this._syncDefaults(state);

    const today = state.currentDate;
    const allEvents = (state.calendar?.inSeasonEvents || state.calendar?.events || [])
      .filter((e) => e.gender === player.gender);
    const enteredSet = new Set(state.playerSchedule?.enteredEventIds || []);
    const completedSet = new Set(state.completedEventIds || []);

    // Map FIS publish dates (Wednesdays)
    const fisPubDates = new Set(
      (state.calendar?.fisListDates || state.calendar?.fisPublishSchedule || [])
        .map((x) => (typeof x === 'string' ? x : x?.publishDate || x?.date))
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

    const cells = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push('<div class="hub6b-cal-cell is-empty"></div>');
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${this.viewMonth}-${String(day).padStart(2, '0')}`;
      const dayEvents = eventsByDate.get(iso) || [];
      const isToday = iso === today;
      const isPast = iso < today;
      const isSelected = iso === this.selectedDate;
      const isFisPub = fisPubDates.has(iso);

      const shown = dayEvents.slice(0, 2);
      const moreCount = dayEvents.length - shown.length;

      const pillsHtml = shown.map((evt) => {
        const isEntered = enteredSet.has(evt.id);
        const tag = `${evt.category === 'WC_FINALS' ? 'WCF' : evt.category} ${evt.discipline}`;
        return `
          <div class="hub6b-cal-evt-pill hub6b-cat-${escapeHtml(evt.category)} ${isEntered ? 'is-entered' : ''}" title="${escapeHtml(evt.venueName || evt.name)}">
            ${isEntered ? '✓ ' : ''}${escapeHtml(tag)}
          </div>
        `;
      }).join('');

      cells.push(`
        <div
          class="hub6b-cal-cell ${isToday ? 'is-today' : ''} ${isPast ? 'is-past' : ''} ${isSelected ? 'is-selected' : ''}"
          data-cal-date="${iso}"
        >
          <div class="hub6b-cal-daynum">
            <span>${day}</span>
            ${isFisPub ? '<span title="Weekly FIS Points List Published" style="font-size:9px; color:#0369a1;">FIS</span>' : ''}
          </div>
          ${pillsHtml}
          ${moreCount > 0 ? `<div style="font-size:9px; font-weight:700; color:var(--fis-navy-900);">+${moreCount} more</div>` : ''}
        </div>
      `);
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
              : `<button type="button" class="fis-btn fis-btn-sm" data-cal-withdraw="${escapeHtml(evt.id)}" style="color:#be123c; border-color:rgba(225,29,72,0.4);">Withdraw${paidEur > 0 ? ` (+€${paidEur.toLocaleString()})` : ''}</button>`;
          } else if (dateConflict) {
            btnHtml = '<span class="fis-badge" style="background:rgba(245,158,11,0.18); color:#92400e;">DATE CONFLICT</span>';
          } else if (elig.eligible) {
            btnHtml = `<button type="button" class="fis-btn fis-btn-primary fis-btn-sm" data-cal-enter="${escapeHtml(evt.id)}">+ Enter${netTravel > 0 ? ` (€${netTravel.toLocaleString()})` : ''}</button>`;
          } else {
            btnHtml = '<span class="fis-badge" style="background:rgba(225,29,72,0.12); color:#be123c;">INELIGIBLE</span>';
          }

          const travelReadout = isEntered && !isDone && !isPast
            ? `Paid deposit: €${paidEur.toLocaleString()} (refundable)`
            : `Travel: ${tp.travelDays > 0 ? `${tp.travelDays}d` : 'Local'}${originTag} · ${netTravel > 0 ? `€${netTravel.toLocaleString()}` : '€0'}`;

          return `
            <div class="hub-inbox-item" style="display:flex; flex-direction:column; gap:5px; ${isEntered ? 'border-left:3px solid #10b981;' : ''}">
              <div style="display:flex; align-items:center; justify-content:space-between; gap:6px;">
                <span class="hub6b-cal-evt-pill hub6b-cat-${escapeHtml(evt.category)}" style="padding:2px 6px; font-size:10.5px;">
                  ${escapeHtml(evt.category)} · ${escapeHtml(evt.discipline)}${evt.tour ? ` (${escapeHtml(evt.tour)})` : ''}
                </span>
                ${isEntered ? '<span class="fis-badge fis-badge-green">ENTERED</span>' : ''}
              </div>
              <div class="fis-display" style="font-size:15px; color:var(--fis-navy-950);">
                ${escapeHtml(evt.venueName || evt.name)}
              </div>
              <div style="font-size:11px; color:var(--fis-ink-muted); line-height:1.35;">
                ${escapeHtml(evt.name)}<br/>
                Region: <strong>${escapeHtml(evt.macroRegion || 'ALPS')}</strong>
                ${evt.nightRace ? ' · 🌙 Night Race' : ''}
                ${evt.run2Format && evt.run2Format !== 'STANDARD_30' ? ` · ${escapeHtml(evt.run2Format)}` : ''}<br/>
                ${isDone && resSnap
                  ? (resSnap.cancelled
                      ? '<span style="color:#be123c; font-weight:700;">✕ Cancelled by FIS Jury</span>'
                      : `<span style="color:#0f2442; font-weight:700;">🏆 ${escapeHtml(winRow ? `${winRow.n} (${winRow.c})` : 'Official Result')}${pSnapRow ? ` · You: ${pSnapRow.s === 'FINISHED' && pSnapRow.r != null ? `P${pSnapRow.r}` : pSnapRow.s}` : ''}</span>`)
                  : `<span style="color:${elig.eligible ? '#047857' : '#be123c'}; font-weight:600;">${elig.eligible ? '✓ ' : '🔒 '}${escapeHtml(elig.note)}</span>`}
                ${dateConflict ? `<br/><span style="color:#92400e; font-weight:600;">⚠ Already entered in ${escapeHtml(dateConflict.venueName || dateConflict.name)} on this date.</span>` : ''}
              </div>
              <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; padding-top:4px; border-top:1px solid var(--fis-glass-divider);">
                <span class="fis-mono" style="font-size:10.5px; color:var(--fis-ink-muted);">
                  ${escapeHtml(travelReadout)}
                </span>
                ${btnHtml}
              </div>
            </div>
          `;
        }).join('');

    const enteredCount = (state.playerSchedule?.enteredEventIds || [])
      .filter((id) => !completedSet.has(id)).length;

    container.innerHTML = `
      <div class="hub6b-grid-cal">
        <!-- Left: 7-Column Interactive Month Grid -->
        <section class="hub6b-panel fis-panel-strong fis-panel-dual">
          <div class="hub6b-cal-toolbar">
            <div style="display:flex; align-items:center; gap:5px;">
              <button type="button" class="fis-btn fis-btn-sm" data-cal-month="-1">◀</button>
              <strong class="fis-display" style="font-size:16px; min-width:136px; text-align:center; color:var(--fis-navy-950);">
                ${escapeHtml(fmtMonthTitle(this.viewMonth))}
              </strong>
              <button type="button" class="fis-btn fis-btn-sm" data-cal-month="1">▶</button>
              <button type="button" class="hub6b-chip" data-cal-today="1">Today</button>
            </div>
            <div style="display:flex; align-items:center; gap:5px;">
              <span class="fis-badge fis-badge-green">${enteredCount} Scheduled</span>
              <button type="button" class="fis-btn fis-btn-navy fis-btn-sm" data-cal-autoplan="1">⚡ Auto-Plan</button>
            </div>
          </div>

          <div class="hub6b-cal-toolbar" style="padding-bottom:4px; border-bottom:1px solid var(--fis-glass-divider);">
            <div class="hub6b-chip-row">
              ${TIER_FILTERS.map((t) => `
                <button type="button" class="hub6b-chip ${this.tierFilter === t.id ? 'is-active' : ''}" data-cal-tier="${t.id}">${escapeHtml(t.label)}</button>
              `).join('')}
            </div>
            <div class="hub6b-chip-row">
              ${DISC_FILTERS.map((d) => `
                <button type="button" class="hub6b-chip ${this.discFilter === d ? 'is-active' : ''}" data-cal-disc="${d}">${d}</button>
              `).join('')}
            </div>
          </div>

          <div class="hub6b-cal-weekdays">
            ${WEEKDAYS.map((w) => `<div>${w}</div>`).join('')}
          </div>
          <div class="hub6b-cal-grid">
            ${cells.join('')}
          </div>
        </section>

        <!-- Right: Selected Day Event Inspector -->
        <aside class="hub6b-panel fis-panel-strong">
          <div class="hub6b-section-head">
            <span>Schedule · ${escapeHtml(this.selectedDate)}</span>
            <span class="fis-mono" style="font-size:11px; color:var(--fis-ink-muted);">${selectedDayEvents.length} Event${selectedDayEvents.length === 1 ? '' : 's'}</span>
          </div>
          <div style="display:flex; flex-direction:column; gap:7px;">
            ${inspectorListHtml}
          </div>
        </aside>
      </div>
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
        this.selectedDate = cell.getAttribute('data-cal-date');
        this.showAllOnSelectedDay = false;
        this.render(container, state);
      });
    });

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
          this.callbacks.onToast?.(`Entered ${res.event.venueName || res.event.name} (Travel: €${res.playerTravelCostEur || 0}).`);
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
          this.callbacks.onToast?.(`Withdrew from ${res.event.venueName || res.event.name}${res.refundedEur > 0 ? ` (+€${res.refundedEur.toLocaleString()} travel refunded)` : ""}.`);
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
      const costNote = spent > 0 ? ` · Travel deposits: €${spent.toLocaleString()} (refunded on withdrawal)` : '';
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
