// Step 6B — Hub Dashboard & Daily Action Picker (wired to dailyActions.js)

import { getPlayerAthlete, getEventById } from '../engine/career/careerState.js';
import {
  getAvailableDailyActions,
  getDailyActionPreview,
  computeTravelPlan,
  isAthleteInjured,
  isAthleteIll,
  canRaceHurt,
} from '../engine/career/dailyActions.js';
import { getFundingPolicy, isActionableSquadOffer } from '../engine/career/federations.js';
import { getPublishedFisPoints, diffDaysIso } from '../engine/career/fisRegistry.js';
import { escapeHtml } from './fisFormat.js';
import { audioHaptics } from './audioHaptics.js';

const DISCIPLINES = ['SL', 'GS', 'SG', 'DH'];

function fmtEur(val) {
  const n = Math.round(Number(val) || 0);
  return `${n < 0 ? '-' : ''}€${Math.abs(n).toLocaleString()}`;
}

function fmtDateLong(iso) {
  if (!iso) return '—';
  const d = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function getNextEnteredEvent(state) {
  const today = state.currentDate;
  const entered = state.playerSchedule?.enteredEventIds || [];
  const completed = new Set(state.completedEventIds || []);
  return entered
    .map((id) => getEventById(state, id))
    .filter((e) => e && e.date >= today && !completed.has(e.id))
    .sort((a, b) => a.date.localeCompare(b.date))[0] || null;
}

export class HubDashboardTab {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.selectedActionId = 'on_snow';
    this.selectedDiscipline = 'GS';
    this._previewState = null;
  }

  _getPreviewDeltas(actionId) {
    const st = this._previewState;
    const player = st ? getPlayerAthlete(st) : null;
    return getDailyActionPreview(actionId, player, {
      jetLagDays: st?.travel?.jetLagDays || 0,
    });
  }

  _ensureValidSelection(actions) {
    const cur = actions.find((a) => a.id === this.selectedActionId);
    if (!cur || !cur.allowed) {
      const firstAllowed = actions.find((a) => a.allowed);
      this.selectedActionId = firstAllowed ? firstAllowed.id : 'active_rest';
    }
  }

  render(container, state) {
    this._previewState = state;
    const player = getPlayerAthlete(state);
    if (!player) return;

    const today = state.currentDate;
    const isTravelDay = (state.travel?.travelDaysRemaining || 0) > 0;
    const actions = getAvailableDailyActions(player, {
      currentDate: today,
      isTravelDay,
      lastSponsorMediaDate: state.economy?.lastSponsorMediaDate || null,
    });
    this._ensureValidSelection(actions);

    const policy = getFundingPolicy(player.finances?.fundingTier, player.nationality);
    const covPct = Math.max(0, Math.min(1, Number(policy?.costCoveragePct || 0)));

    const nextEntered = getNextEnteredEvent(state);
    const completedSet = new Set(state.completedEventIds || []);
    const activeValidId = state.activeRaceEventId && !completedSet.has(state.activeRaceEventId)
      ? state.activeRaceEventId
      : null;
    const isRaceToday = Boolean(nextEntered && nextEntered.date === today) || Boolean(activeValidId);
    const raceTodayEvent = activeValidId
      ? getEventById(state, activeValidId)
      : (isRaceToday ? nextEntered : null);
    const daysToNext = nextEntered ? diffDaysIso(today, nextEntered.date) : null;

    const injured = isAthleteInjured(player);
    const ill = isAthleteIll(player);
    const hurtEligible = canRaceHurt(player);

    // Condition & readiness metrics (exact engine fields & thresholds)
    const c = player.condition || {};
    const r1 = (v) => Math.round((Number(v) || 0) * 10) / 10;
    const fatigue = r1(c.acuteFatigue ?? 0);
    const load = r1(c.chronicLoad ?? 30);
    const sharpness = r1(c.sharpness ?? 50);
    const form = r1(c.form ?? 50);
    const morale = r1(c.morale ?? 60);
    const prep = Math.max(0, Math.min(2, Math.round(c.equipmentPrep ?? 0)));
    const yips = Math.round(c.crashYips ?? 0);
    const supercompPct = Math.round(Math.max(0, Math.min(1, Number(c.supercompBonus ?? 0))) * 100);
    const inTaperWindow = !ill && !injured && load >= 42 && load <= 74 && fatigue <= 22;
    const isPeaked = !ill && !injured && (supercompPct >= 30 || inTaperWindow);
    const isOverloaded = !ill && !injured && (fatigue >= 65 || load >= 75);

    // Published FIS points
    const fisCells = ['DH', 'SG', 'GS', 'SL'].map((disc) => {
      const pts = getPublishedFisPoints(state.fisRegistry, player.id, disc);
      return `
        <div class="fis-disc-cell">
          <small>${disc}</small>
          <strong>${pts >= 999 ? '999.0' : pts.toFixed(2)}</strong>
        </div>
      `;
    }).join('');

    // Next race / race day hero card
    let raceHeroHtml = '';
    if (raceTodayEvent) {
      const hurtWarn = injured
        ? (hurtEligible
            ? `<div style="font-size:11px; color:#fcd34d; font-weight:700;">⚠ Minor ${escapeHtml(player.health.injury.bodyPart)} injury (${player.health.injury.recoveryDays}d left) — Painkiller Gamble available in Briefing</div>`
            : `<div style="font-size:11px; color:#fca5a5; font-weight:700;">⛔ Medically blocked from starting (${escapeHtml(player.health.injury.bodyPart)} injury, ${player.health.injury.recoveryDays}d left)</div>`)
        : '';
      raceHeroHtml = `
        <div class="hub6b-race-hero is-raceday">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
            <span class="hub6b-pill hub6b-pill-peak">RACE DAY TODAY · ${escapeHtml(raceTodayEvent.category)} ${escapeHtml(raceTodayEvent.discipline)}</span>
            <span class="fis-mono" style="font-size:11px; opacity:0.85;">${escapeHtml(fmtDateLong(raceTodayEvent.date))}</span>
          </div>
          <div class="fis-display" style="font-size:19px; letter-spacing:0.03em;">
            ${escapeHtml(raceTodayEvent.venueName || raceTodayEvent.name)}
          </div>
          <div style="font-size:11.5px; opacity:0.82;">
            ${escapeHtml(raceTodayEvent.name)} · Region: ${escapeHtml(raceTodayEvent.macroRegion || 'ALPS')}
            ${raceTodayEvent.nightRace ? ' · 🌙 Night Race' : ''}
          </div>
          ${hurtWarn}
          <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:2px;">
            <button type="button" class="fis-btn fis-btn-primary fis-btn-sm" data-dash-launch-race="1">
              🎿 Open Team Captains' Briefing &amp; Race
            </button>
            <button type="button" class="fis-btn fis-btn-sm" data-dash-go-tab="calendar" style="background:rgba(255,255,255,0.14); color:#fff; border-color:rgba(255,255,255,0.28);">
              📅 Calendar
            </button>
          </div>
        </div>
      `;
    } else if (nextEntered) {
      const tp = computeTravelPlan(state.travel?.currentRegion || 'ALPS', nextEntered.macroRegion || 'ALPS');
      const travelLine = tp.travelDays > 0
        ? `✈ Travel required: ${tp.travelDays}d (${state.travel?.currentRegion || 'ALPS'} → ${nextEntered.macroRegion})`
        : `📍 Regional stop (${nextEntered.macroRegion || 'ALPS'})`;
      raceHeroHtml = `
        <div class="hub6b-race-hero">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
            <span class="hub6b-pill hub6b-pill-cyan">NEXT ENTERED RACE · IN ${daysToNext}D</span>
            <span class="fis-mono" style="font-size:11px; opacity:0.85;">${escapeHtml(fmtDateLong(nextEntered.date))}</span>
          </div>
          <div class="fis-display" style="font-size:17px;">
            ${escapeHtml(nextEntered.venueName || nextEntered.name)}
            <span class="hub6b-pill hub6b-pill-glass" style="margin-left:5px;">${escapeHtml(nextEntered.category)} · ${escapeHtml(nextEntered.discipline)}</span>
          </div>
          <div style="font-size:11px; opacity:0.8;">${escapeHtml(travelLine)}</div>
          <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:2px;">
            <button type="button" class="fis-btn fis-btn-primary fis-btn-sm" data-dash-ff="NEXT_RACE">
              ⏩ Advance to Race Day (${daysToNext}d)
            </button>
            <button type="button" class="fis-btn fis-btn-sm" data-dash-go-tab="calendar" style="background:rgba(255,255,255,0.14); color:#fff; border-color:rgba(255,255,255,0.28);">
              📅 Manage Schedule
            </button>
          </div>
        </div>
      `;
    } else {
      raceHeroHtml = `
        <div class="hub6b-race-hero">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
            <span class="hub6b-pill hub6b-pill-warn">NO UPCOMING RACES ENTERED</span>
            <span class="fis-mono" style="font-size:11px; opacity:0.85;">${escapeHtml(fmtDateLong(today))}</span>
          </div>
          <div class="fis-display" style="font-size:16px;">Your Race Calendar Is Currently Open</div>
          <div style="font-size:11.5px; opacity:0.82;">Enter upcoming ENL/FIS/COC/WC races in the Calendar or let your coach auto-plan a slate.</div>
          <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:2px;">
            <button type="button" class="fis-btn fis-btn-primary fis-btn-sm" data-dash-autoplan="1">⚡ Auto-Plan Season Races</button>
            <button type="button" class="fis-btn fis-btn-sm" data-dash-go-tab="calendar" style="background:rgba(255,255,255,0.14); color:#fff; border-color:rgba(255,255,255,0.28);">📅 Browse Calendar</button>
          </div>
        </div>
      `;
    }

    // Build daily action cards
    const actionCardsHtml = actions.map((act) => {
      const selected = act.id === this.selectedActionId;
      const netCost = Math.round((act.baseCostEur || 0) * (1 - covPct));
      const deltas = this._getPreviewDeltas(act.id) || [];
      const costChip = act.baseCostEur > 0
        ? `<span class="hub6b-delta-chip cost">${netCost === 0 ? 'Covered (€0)' : `-${fmtEur(netCost)}`}</span>`
        : `<span class="hub6b-delta-chip pos">${act.id === 'sponsor_media' ? 'Paid Day' : 'Free'}</span>`;
      return `
        <button
          type="button"
          class="hub6b-action-card ${selected ? 'is-selected' : ''} ${act.allowed ? '' : 'is-disabled'}"
          data-act-id="${act.id}"
          ${act.allowed ? '' : 'disabled'}
        >
          <div class="hub6b-action-title">
            <span>${escapeHtml(act.label)}</span>
            ${selected ? '<span class="fis-badge fis-badge-blue">SELECTED</span>' : ''}
          </div>
          <div class="hub6b-action-desc">${escapeHtml(act.allowed ? act.description : act.reason)}</div>
          <div class="hub6b-action-deltas">
            ${deltas.map((d) => `<span class="hub6b-delta-chip ${d.cls}">${escapeHtml(d.text)}</span>`).join('')}
            ${costChip}
          </div>
        </button>
      `;
    }).join('');

    // Build Inbox & News highlights
    const inboxCards = [];
    if (isActionableSquadOffer(state.pendingSquadOffer)) {
      const o = state.pendingSquadOffer;
      inboxCards.push({
        tag: 'NATIONAL SQUAD',
        tagCls: 'fis-badge-blue',
        title: `Federation Offer: ${String(o.offeredTier || 'squad').replace(/_/g, ' ').toUpperCase()}`,
        sub: 'Accept team funding or declare Privateer Pro in Gear & Finances.',
        gotoTab: 'gear',
      });
    }
    const pendingOffers = state.pendingSponsorOffers?.offersBySlot;
    if (pendingOffers) {
      const openSlots = Object.entries(pendingOffers).filter(([, list]) => Array.isArray(list) && list.length > 0);
      if (openSlots.length > 0) {
        const prospectCount = openSlots.reduce(
          (acc, [, list]) => acc + list.filter((x) => x.contractType === 'prospect').length,
          0
        );
        inboxCards.push({
          tag: prospectCount > 0 ? `SPONSORS · ${prospectCount} PROSPECT` : 'SPONSOR OFFERS',
          tagCls: 'fis-badge-green',
          title: `${openSlots.length} Commercial Slot${openSlots.length === 1 ? '' : 's'} Ready to Negotiate`,
          sub: openSlots.map(([s, l]) => `${s.toUpperCase()} (${l.length})`).join(' · '),
          gotoTab: 'gear',
        });
      }
    }
    const recentNews = [...(state.newsFeed || [])].reverse().slice(0, 6);

    const discPickerHtml = this.selectedActionId === 'on_snow'
      ? `
        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; padding:5px 8px; background:rgba(10,22,40,0.05); border-radius:2px;">
          <span class="fis-display" style="font-size:11.5px; color:var(--fis-navy-900);">GATE DISCIPLINE:</span>
          ${DISCIPLINES.map((d) => `
            <button type="button" class="hub6b-chip ${this.selectedDiscipline === d ? 'is-active' : ''}" data-act-disc="${d}">${d}</button>
          `).join('')}
        </div>
      `
      : '';

    const travelBanner = isTravelDay || (state.travel?.jetLagDays || 0) > 0
      ? `
        <div style="font-size:11px; padding:5px 8px; border-radius:2px; background:rgba(245,158,11,0.14); border:1px solid rgba(245,158,11,0.4); color:#92400e;">
          ${isTravelDay ? `✈ <strong>Travel Day</strong> (${state.travel.travelDaysRemaining}d remaining → ${escapeHtml(state.travel.targetRegion || 'Next Venue')}). ` : ''}
          ${(state.travel?.jetLagDays || 0) > 0 ? `🕒 <strong>Jet Lag</strong> (${state.travel.jetLagDays}d remaining — sleep recovery reduced).` : ''}
        </div>
      `
      : '';

    container.innerHTML = `
      <div class="hub6b-grid-2">
        <!-- Left: Race Hero & Daily Action Picker -->
        <section class="hub6b-panel fis-panel-strong fis-panel-dual">
          ${raceHeroHtml}
          ${travelBanner}
          <div class="hub6b-section-head">
            <span>Daily Schedule · ${escapeHtml(fmtDateLong(today))}</span>
            <span style="font-size:10.5px; color:var(--fis-ink-muted);">Fed Coverage: ${Math.round(covPct * 100)}%</span>
          </div>
          ${discPickerHtml}
          <div class="hub6b-action-grid">
            ${actionCardsHtml}
          </div>
          <div style="margin-top:auto; padding-top:6px; border-top:1px solid var(--fis-glass-divider); display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
            <span style="font-size:11px; color:var(--fis-ink-muted);">
              ${isRaceToday
                ? 'Race Day takes priority — open Briefing above or click Execute to launch.'
                : `Selected: <strong>${escapeHtml(actions.find((a) => a.id === this.selectedActionId)?.label || 'Active Rest')}</strong>${this.selectedActionId === 'on_snow' ? ` (${this.selectedDiscipline})` : ''}`}
            </span>
            <div style="display:flex; gap:6px;">
              <button type="button" class="fis-btn fis-btn-sm" data-dash-ff="NEXT_MONDAY">Next Monday</button>
              <button type="button" class="fis-btn fis-btn-primary fis-btn-sm" data-dash-run-day="1">
                ${isRaceToday ? '🎿 Go To Race Briefing' : '▶ Execute Day (+1d)'}
              </button>
            </div>
          </div>
        </section>

        <!-- Right: Form Telemetry, FIS Points & Inbox Highlights -->
        <aside class="hub6b-panel fis-panel-strong">
          <div class="hub6b-section-head">
            <span>Readiness &amp; Physiological Load</span>
            <span class="hub6b-pill ${injured || ill || isOverloaded ? 'hub6b-pill-red' : (isPeaked ? 'hub6b-pill-peak' : 'hub6b-pill-cyan')}" style="color:${injured || ill || isOverloaded ? '#be123c' : (isPeaked ? '#047857' : '#0369a1')};">
              ${injured ? 'INJURED' : (ill ? 'FLU / ILL' : (isOverloaded ? 'OVERLOADED' : (isPeaked ? `PEAKED${supercompPct > 0 ? ` ${supercompPct}%` : ' WINDOW'}` : 'ACTIVE')))}
            </span>
          </div>
          <div style="display:flex; flex-direction:column; gap:5px;">
            ${this._meterRow('Acute Fatigue', fatigue, fatigue >= 65 ? 'bad' : fatigue >= 40 ? 'warn' : 'good', `${fatigue.toFixed(1)}%`)}
            ${this._meterRow('Chronic Load', load, load >= 75 ? 'bad' : load > 60 ? 'warn' : load >= 42 ? 'good' : 'navy', `${load.toFixed(1)}`)}
            ${this._meterRow('Race Sharpness', sharpness, sharpness >= 65 ? 'good' : 'warn', `${sharpness.toFixed(1)}`)}
            ${this._meterRow('Race Form', form, form >= 60 ? 'good' : form <= 40 ? 'bad' : 'warn', `${form.toFixed(1)}`)}
            ${this._meterRow('Morale', morale, morale >= 65 ? 'good' : morale <= 35 ? 'bad' : 'warn', `${morale.toFixed(1)}`)}
            ${this._meterRow('Ski Setup Prep', (prep / 2) * 100, prep >= 1 ? 'good' : 'navy', `${prep}/2`)}
            ${supercompPct > 0 ? this._meterRow('Peak Taper', supercompPct, 'good', `${supercompPct}%`) : ''}
            ${yips > 0 ? this._meterRow('Post-Crash Yips', yips, 'bad', `${yips}%`) : ''}
          </div>

          <div class="hub6b-section-head" style="margin-top:4px;">
            <span>Published FIS Points</span>
            <span class="fis-mono" style="font-size:10.5px; color:var(--fis-ink-muted);">Region: ${escapeHtml(state.travel?.currentRegion || 'ALPS')}</span>
          </div>
          <div class="fis-grid-4">${fisCells}</div>

          <div class="hub6b-section-head" style="margin-top:4px;">
            <span>Priority Inbox &amp; Tour Wire</span>
            <button type="button" class="hub6b-chip" data-dash-go-tab="world">All News →</button>
          </div>
          <div style="display:flex; flex-direction:column; gap:5px;">
            ${inboxCards.map((it) => `
              <div class="hub-inbox-item" style="cursor:pointer; border-left:3px solid var(--player-accent, var(--fis-cyan-500));" data-dash-go-tab="${it.gotoTab}">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:2px;">
                  <span class="fis-badge ${it.tagCls}">${escapeHtml(it.tag)}</span>
                  <span style="font-size:10.5px; color:var(--fis-navy-900); font-weight:700;">Review →</span>
                </div>
                <div style="font-weight:700; font-size:12px;">${escapeHtml(it.title)}</div>
                <div style="font-size:11px; color:var(--fis-ink-muted);">${escapeHtml(it.sub)}</div>
              </div>
            `).join('')}
            ${recentNews.map((n) => `
              <div class="hub-inbox-item">
                <div style="display:flex; justify-content:space-between; gap:6px; font-size:10px; color:var(--fis-ink-muted);">
                  <strong class="fis-display" style="color:var(--fis-navy-900);">${escapeHtml(n.type || 'FIS NEWS')}</strong>
                  <span class="fis-mono">${escapeHtml(n.date || '')}</span>
                </div>
                <div style="font-size:11.5px; margin-top:1px;">${escapeHtml(n.headline || '')}</div>
              </div>
            `).join('')}
          </div>
        </aside>
      </div>
    `;

    // Wire interactions
    container.querySelectorAll('[data-act-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.selectedActionId = btn.getAttribute('data-act-id');
        this.render(container, state);
      });
    });

    container.querySelectorAll('[data-act-disc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.selectedDiscipline = btn.getAttribute('data-act-disc');
        this.render(container, state);
      });
    });

    container.querySelector('[data-dash-run-day="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      if (isRaceToday) {
        this.callbacks.onOpenRaceBriefing?.();
      } else {
        this.callbacks.onAdvanceDay?.({
          actionId: this.selectedActionId,
          actionDiscipline: this.selectedDiscipline,
        });
      }
    });

    container.querySelector('[data-dash-launch-race="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this.callbacks.onOpenRaceBriefing?.();
    });

    container.querySelectorAll('[data-dash-ff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.callbacks.onFastForward?.(btn.getAttribute('data-dash-ff'));
      });
    });

    container.querySelector('[data-dash-autoplan="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this.callbacks.onAutoPlan?.();
    });

    container.querySelectorAll('[data-dash-go-tab]').forEach((el) => {
      el.addEventListener('click', () => {
        audioHaptics.playClick();
        this.callbacks.onSwitchTab?.(el.getAttribute('data-dash-go-tab'));
      });
    });
  }

  _meterRow(label, pct, fillCls, valueText) {
    const w = Math.max(0, Math.min(100, Number(pct) || 0));
    return `
      <div class="hub6b-meter-row">
        <span style="font-weight:600; color:var(--fis-navy-900);">${escapeHtml(label)}</span>
        <div class="hub6b-meter-track"><div class="hub6b-meter-fill ${fillCls}" style="width:${w}%;"></div></div>
        <span class="fis-mono" style="text-align:right; font-weight:700;">${escapeHtml(valueText)}</span>
      </div>
    `;
  }
}
