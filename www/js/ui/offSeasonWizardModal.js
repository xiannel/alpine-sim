// Step 6C.2 — Interactive 4-Phase FIS Off-Season Wizard (Apr 16 – Sep 30)
// Drives runOffSeasonPhase1 -> Phase2 -> Phase3 -> Phase4 individually with per-phase persistence,
// squad offer decisions, dryland focus selection, SAC/ANC/Glacier cost previews, sponsor signing,
// and an optional Fast-Run shortcut.

import { getPlayerAthlete } from '../engine/career/careerState.js';
import {
  DRYLAND_FOCUSES,
  PHASE3_CAMP_MODES,
  runOffSeasonPhase1,
  runOffSeasonPhase2,
  runOffSeasonPhase3,
  runOffSeasonPhase4,
  runCompleteOffSeason,
} from '../engine/career/offSeason.js';
import {
  isActionableSquadOffer,
  applyPlayerSquadDecision,
  getFundingPolicy,
} from '../engine/career/federations.js';
import {
  syncSponsorsToAthlete,
  resolveEffectiveGearTier,
} from '../engine/career/economy.js';
import { loadVenue, loadVenueIndex } from '../engine/index.js';
import {
  escapeHtml,
  flagImgHtml,
  formatAthleteNameHtml,
  formatMoney,
} from './fisFormat.js';
import { audioHaptics } from './audioHaptics.js';
import { backStack } from './backStack.js';

const BACK_KEY = 'alpine-offseason-wizard';

const PHASE_STEPS = [
  { key: 'OFF_SEASON_PHASE_1', num: 1, title: 'Season Wrap', dates: 'Apr 16 – May 15' },
  { key: 'OFF_SEASON_PHASE_2', num: 2, title: 'Dryland Block', dates: 'May 16 – Jul 31' },
  { key: 'OFF_SEASON_PHASE_3', num: 3, title: 'Summer Snow', dates: 'Aug 01 – Sep 15' },
  { key: 'OFF_SEASON_PHASE_4', num: 4, title: 'Launch Season', dates: 'Sep 16 – Oct 01' },
];

const DRYLAND_META = {
  balanced: {
    label: 'Balanced Conditioning',
    desc: 'Even build across legs, core, stamina, rhythm & saves.',
    tags: ['+1.0 Core/Leg/Stam', '+5.5 Wear Heal', '76d Rehab'],
  },
  strength_power: {
    label: 'Strength & Power',
    desc: 'Heavy lower-body force, core bracing & jump stability.',
    tags: ['+1.7 Legs', '+1.4 Core', '+1.1 Jump', '+3.5 Wear Heal'],
  },
  aerobic_base: {
    label: 'Aerobic Base & Consistency',
    desc: 'Endurance capacity for marathon seasons & cleaner late splits.',
    tags: ['+1.8 Stamina', '+1.0 Consist.', '+5.0 Wear Heal'],
  },
  agility_tech: {
    label: 'Agility & Technical Feel',
    desc: 'Quick feet, edge feel, recovery saves & tactical line IQ.',
    tags: ['+1.7 Rhythm', '+1.4 Save', '+1.0 Edge', '+4.5 Wear Heal'],
  },
  rehab_longevity: {
    label: 'Rehab & Longevity',
    desc: 'Accelerated injury recovery & joint wear restoration.',
    tags: ['115d Rehab', '+12.0 Wear Heal', 'Light Maint.'],
  },
};

const CAMP_META = {
  glacier_camp: {
    label: 'European Glacier Camp',
    grossEur: 900,
    region: 'Alps',
    desc: 'Focused gate mileage at home elevation. Sharpness +12, Form +6.',
  },
  sac_tour: {
    label: 'South American Cup (SAC)',
    grossEur: 2400,
    region: 'South America',
    desc: 'Travel south for Aug–Sep FIS snow races & real ranking points.',
  },
  anc_tour: {
    label: 'Australia–NZ Cup (ANC)',
    grossEur: 2850,
    region: 'Oceania',
    desc: 'High-volume southern winter block chasing pre-season FIS drops.',
  },
};

const STAT_LABELS = {
  legStrength: 'Leg Strength',
  coreStability: 'Core Stability',
  stamina: 'Stamina',
  quickFeetRhythm: 'Quick Feet',
  recoverySave: 'Recovery Save',
  jumpTerrainTech: 'Jump / Terrain',
  consistency: 'Consistency',
  carvingEdgeFeel: 'Edge Feel',
  courseLineIQ: 'Line IQ',
};

const TIER_LABELS = {
  entry: 'ENL',
  fis: 'FIS',
  ec: 'COC',
  wc: 'WC',
};

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function seasonLabelFor(startYear) {
  const y = Number(startYear) || 2026;
  return `${y}/${String(y + 1).slice(-2)}`;
}

function formatStatLabel(key) {
  return STAT_LABELS[key] || String(key).replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
}

function formatFundingTier(tier) {
  if (!tier) return 'Self-Funded';
  return String(tier).replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function extractOfferName(offer) {
  return offer?.brandName || offer?.brand || offer?.name || offer?.company || offer?.sponsorName || 'Partner';
}

function extractOfferSlotLabel(slot) {
  return String(slot || 'other').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function extractSquadLabel(offer) {
  return offer?.offeredTierLabel || offer?.label || formatFundingTier(offer?.offeredTier || offer?.fundingTier || offer?.tier || offer?.squadTier || 'National Squad');
}

function countPhase3EventsFor(state, mode, gender) {
  const tour = mode === 'sac_tour' ? 'SAC' : mode === 'anc_tour' ? 'ANC' : null;
  if (!tour) return 0;
  const list = state?.calendar?.offSeasonPhase3Events || [];
  return list.filter((e) => e.tour === tour && (!gender || e.gender === gender)).length;
}

function estCampNetCost(player, mode) {
  const meta = CAMP_META[mode] || CAMP_META.glacier_camp;
  const policy = getFundingPolicy(player?.finances?.fundingTier, player?.nationality);
  const cov = clamp(Number(policy?.costCoveragePct) || 0, 0, 1);
  return {
    grossEur: meta.grossEur,
    netEur: Math.round(meta.grossEur * (1 - cov)),
    coveragePct: Math.round(cov * 100),
  };
}

function renderSettlementLine(settlements) {
  if (!Array.isArray(settlements) || settlements.length === 0) return '';
  let net = 0;
  let counted = 0;
  for (const s of settlements) {
    const val = Number(s?.netEur ?? s?.netDeltaEur ?? s?.deltaEur);
    if (Number.isFinite(val)) {
      net += val;
      counted += 1;
    }
  }
  if (!counted) return '';
  const sign = net > 0 ? '+' : '';
  const cls = net >= 0 ? 'os6c-pos' : 'os6c-neg';
  return `<span class="os6c-pill fis-mono ${cls}">Monthly Net: ${sign}${formatMoney(net)}</span>`;
}

export class OffSeasonWizardModal {
  constructor(hostEl, {
    onToast = null,
    onBusy = null,
    onPersistStep = null,
    onSeasonLaunched = null,
    onClose = null,
  } = {}) {
    this.hostEl = hostEl;
    this.onToast = onToast;
    this.onBusy = onBusy;
    this.onPersistStep = onPersistStep;
    this.onSeasonLaunched = onSeasonLaunched;
    this.onClose = onClose;

    this.state = null;
    this.isOpen = false;
    this.busy = false;
    this.drylandFocus = 'balanced';
    this.campMode = 'glacier_camp';
    this.goPrivateerOnLaunch = false;
    this.autoSignRemainingSponsors = false;
    this.lastP1 = null;
    this.lastP2 = null;
    this.lastP3 = null;
    this.launchSummary = null;
  }

  open(state) {
    if (!this.hostEl || !state) return;
    const isSameSeason = this.state === state && !this.launchSummary;
    this.state = state;
    if (!isSameSeason) {
      this.launchSummary = null;
      this.goPrivateerOnLaunch = false;
      this.autoSignRemainingSponsors = false;
    }
    this.isOpen = true;
    backStack.push(BACK_KEY, () => this.close({ fromBack: true }));
    this.render();
  }

  close({ fromBack = false, silentHistory = false } = {}) {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.launchSummary = null;
    if (!fromBack) backStack.pop(BACK_KEY, { silentHistory });
    if (this.hostEl) this.hostEl.innerHTML = '';
    this.onClose?.();
  }

  _currentStepNum() {
    if (this.launchSummary) return 5;
    const ph = this.state?.phase;
    const found = PHASE_STEPS.find((s) => s.key === ph);
    return found ? found.num : 1;
  }

  _renderStepper(stepNum) {
    return `
      <div class="os6c-stepper" role="tablist" aria-label="Off-Season Progress">
        ${PHASE_STEPS.map((s) => {
          const done = stepNum > s.num;
          const active = stepNum === s.num;
          return `
            <div class="os6c-step ${active ? 'is-active' : ''} ${done ? 'is-done' : ''}">
              <span class="os6c-step-num">${done ? '✓' : s.num}</span>
              <div class="os6c-step-text">
                <div class="os6c-step-title">${escapeHtml(s.title)}</div>
                <div class="os6c-step-dates">${escapeHtml(s.dates)}</div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  _renderSquadOfferCard(state, player) {
    const offer = state?.pendingSquadOffer;
    if (!isActionableSquadOffer(offer)) return '';
    const offeredLabel = extractSquadLabel(offer);
    const curLabel = formatFundingTier(player?.finances?.fundingTier);
    const covPct = offer?.costCoveragePct != null ? ` · ${Math.round(Number(offer.costCoveragePct) * 100)}% travel coverage` : '';
    const nat = offer?.nationCode || player?.nationality || 'AUT';
    return `
      <div class="os6c-callout os6c-callout-gold">
        <div class="os6c-callout-head">
          <div style="display:flex; align-items:center; gap:6px;">
            ${flagImgHtml(nat, 'fis-flag fis-flag-sm')}
            <strong>Federation Squad Offer</strong>
          </div>
          <span class="fis-badge fis-badge-blue">${escapeHtml(offeredLabel)}</span>
        </div>
        <div class="os6c-callout-body">
          Current status: <strong>${escapeHtml(curLabel)}</strong>${escapeHtml(covPct)}.
          Accept the national team assignment or decline to race as a self-funded Privateer.
        </div>
        <div class="os6c-btn-row">
          <button type="button" class="fis-btn fis-btn-primary fis-btn-sm" data-os-squad="accept">✓ Accept Squad</button>
          <button type="button" class="fis-btn fis-btn-sm" data-os-squad="privateer">Decline (Go Privateer)</button>
        </div>
      </div>
    `;
  }

  _renderPhase1Body(state, player) {
    const completedSeason = seasonLabelFor(state.seasonYear);
    const nextSeason = seasonLabelFor((state.seasonYear || 2026) + 1);
    const starts = state.playerSchedule?.completedPlayerEvents?.length || 0;
    const stats = state.currentSeasonStats || {};
    const podiums = Number(stats.wcPodiums ?? stats.podiums ?? 0);
    const wins = Number(stats.wcWins ?? stats.wins ?? 0);
    const bal = player?.finances?.balanceEur ?? 0;

    return `
      <div class="os6c-card">
        <div class="os6c-card-title">${escapeHtml(completedSeason)} Season Wrap-Up</div>
        <div class="os6c-kpi-row">
          <div class="os6c-kpi"><small>Starts</small><strong>${starts}</strong></div>
          <div class="os6c-kpi"><small>WC Wins</small><strong>${wins}</strong></div>
          <div class="os6c-kpi"><small>WC Podiums</small><strong>${podiums}</strong></div>
          <div class="os6c-kpi"><small>Tier</small><strong>${escapeHtml(TIER_LABELS[player?.tier] || String(player?.tier || 'ENL').toUpperCase())}</strong></div>
          <div class="os6c-kpi"><small>Balance</small><strong>${formatMoney(bal)}</strong></div>
        </div>
        <div class="os6c-note">
          Phase 1 archives Crystal Globes &amp; Continental Cup titles, rolls over the official May 1 FIS Base List,
          evaluates aging/retirements, drafts 16–18yo rookies to maintain roster equilibrium, reviews expiring sponsors,
          and issues national federation squad offers.
        </div>
      </div>

      <div class="os6c-actions-footer">
        <button type="button" class="fis-btn fis-btn-ghost fis-btn-sm" data-os-fast="1">⚡ Fast-Run All 4 Phases</button>
        <button type="button" class="fis-btn fis-btn-primary" data-os-p1="1">Start Phase 1 → Prepare ${escapeHtml(nextSeason)}</button>
      </div>
    `;
  }

  _renderArchiveGlobes(archive, gender) {
    const g = gender === 'W' ? 'W' : 'M';
    const globes = archive?.wcGlobes?.[g] || {};
    const entries = ['overall', 'DH', 'SG', 'GS', 'SL'].map((d) => ({ disc: d, w: globes[d] })).filter((e) => e.w);
    if (!entries.length) return '';
    return `
      <div class="os6c-globe-list">
        ${entries.map(({ disc, w }) => `
          <div class="os6c-globe-row">
            <span class="os6c-globe-disc">${disc === 'overall' ? 'OVR' : escapeHtml(disc)}</span>
            ${flagImgHtml(w.nationality, 'fis-flag fis-flag-sm')}
            <span class="os6c-globe-name">${formatAthleteNameHtml(w.name)}</span>
            <span class="os6c-globe-pts fis-mono">${Math.round(Number(w.points) || 0)}</span>
          </div>
        `).join('')}
      </div>
    `;
  }

  _renderPhase2Body(state, player) {
    const archive = this.lastP1?.archive || state.seasonArchives?.[state.seasonArchives.length - 1] || null;
    const p1 = this.lastP1;
    const focuses = (Array.isArray(DRYLAND_FOCUSES) ? DRYLAND_FOCUSES : Object.values(DRYLAND_FOCUSES || []));
    const activeInjury = player?.health?.injury?.active ? player.health.injury : null;
    const gender = player?.gender || 'M';
    const snap = archive?.playerSnapshot;

    return `
      ${this._renderSquadOfferCard(state, player)}

      <div class="os6c-card">
        <div class="os6c-card-head">
          <div class="os6c-card-title">Phase 1 Complete — Base List &amp; World Turnover</div>
          ${p1 ? `<span class="os6c-pill fis-mono">-${p1.retiredCount} Ret · +${p1.rookiesAddedCount} Rookies · ${p1.activeRosterCount} Active</span>` : ''}
        </div>
        ${archive ? `
          <div class="os6c-split-2">
            <div>
              <div class="os6c-subhead">${escapeHtml(archive.seasonLabel)} Crystal Globes (${gender === 'W' ? 'Women' : 'Men'})</div>
              ${this._renderArchiveGlobes(archive, gender)}
            </div>
            <div>
              <div class="os6c-subhead">Your Base List Snapshot</div>
              <div class="os6c-kpi-mini-grid">
                <div><small>WCSL</small><strong class="fis-mono">${Math.round(Number(snap?.wcslOverall) || 0)}</strong></div>
                <div><small>Age</small><strong>${player?.age ?? snap?.age ?? '—'}</strong></div>
                ${['DH', 'SG', 'GS', 'SL'].map((d) => `
                  <div><small>${d} FIS</small><strong class="fis-mono">${Number(snap?.fisPoints?.[d] ?? 999).toFixed(2)}</strong></div>
                `).join('')}
              </div>
            </div>
          </div>
        ` : '<div class="os6c-note">Base list rollover completed. Ready for dryland block.</div>'}
      </div>

      <div class="os6c-card">
        <div class="os6c-card-head">
          <div class="os6c-card-title">Select Summer Dryland Focus (May 16 – Jul 31)</div>
          ${activeInjury ? `<span class="os6c-pill os6c-warn">Injured: ${activeInjury.recoveryDays || 0}d left</span>` : ''}
        </div>
        <div class="os6c-option-grid os6c-cols-3">
          ${focuses.map((id) => {
            const meta = DRYLAND_META[id] || { label: id.replace(/_/g, ' '), desc: '', tags: [] };
            const sel = this.drylandFocus === id;
            return `
              <button type="button" class="os6c-option-card ${sel ? 'is-selected' : ''}" data-os-focus="${escapeHtml(id)}">
                <div class="os6c-option-title">${escapeHtml(meta.label)}</div>
                <div class="os6c-option-desc">${escapeHtml(meta.desc)}</div>
                <div class="os6c-tag-row">
                  ${meta.tags.map((t) => `<span class="os6c-tag">${escapeHtml(t)}</span>`).join('')}
                </div>
              </button>
            `;
          }).join('')}
        </div>
      </div>

      <div class="os6c-actions-footer">
        <button type="button" class="fis-btn fis-btn-ghost fis-btn-sm" data-os-close="1">Pause &amp; Save</button>
        <button type="button" class="fis-btn fis-btn-primary" data-os-p2="1">Run Phase 2: Complete Dryland →</button>
      </div>
    `;
  }

  _renderPhase3Body(state, player) {
    const p2 = this.lastP2;
    const camps = Array.isArray(PHASE3_CAMP_MODES) ? PHASE3_CAMP_MODES : Object.values(PHASE3_CAMP_MODES || []);
    const deltas = p2?.statDeltas ? Object.entries(p2.statDeltas).filter(([, v]) => Number(v) > 0) : [];
    const injured = Boolean(player?.health?.injury?.active && (player.health.injury.recoveryDays || 0) > 0);
    const bal = Number(player?.finances?.balanceEur ?? 0);

    return `
      ${this._renderSquadOfferCard(state, player)}

      ${p2 ? `
        <div class="os6c-card os6c-card-compact">
          <div class="os6c-card-head">
            <div class="os6c-card-title">Dryland Gains (${escapeHtml(DRYLAND_META[p2.focus]?.label || p2.focus)})</div>
            ${renderSettlementLine(p2.settlements)}
          </div>
          <div class="os6c-tag-row">
            ${deltas.length
              ? deltas.map(([k, v]) => `<span class="os6c-pill os6c-pos fis-mono">${escapeHtml(formatStatLabel(k))} +${Number(v).toFixed(2)}</span>`).join('')
              : '<span class="os6c-pill">Attributes at current ceiling — load reset &amp; joints healed.</span>'}
          </div>
        </div>
      ` : ''}

      <div class="os6c-card">
        <div class="os6c-card-head">
          <div class="os6c-card-title">August–September Snow Block (Aug 01 – Sep 15)</div>
          <span class="os6c-pill fis-mono">Balance: ${formatMoney(bal)}</span>
        </div>
        ${injured ? '<div class="os6c-callout os6c-callout-warn" style="margin-bottom:6px;">Active injury detected — you can still attend glacier rehab/camp, but Southern Hemisphere race starts require medical clearance.</div>' : ''}
        <div class="os6c-option-grid os6c-cols-3">
          ${camps.map((id) => {
            const meta = CAMP_META[id] || { label: id.replace(/_/g, ' '), desc: '', region: '' };
            const cost = estCampNetCost(player, id);
            const evCount = countPhase3EventsFor(state, id, player?.gender);
            const sel = this.campMode === id;
            return `
              <button type="button" class="os6c-option-card ${sel ? 'is-selected' : ''}" data-os-camp="${escapeHtml(id)}">
                <div class="os6c-option-top">
                  <div class="os6c-option-title">${escapeHtml(meta.label)}</div>
                  <span class="os6c-cost-badge fis-mono">${formatMoney(cost.netEur)}</span>
                </div>
                <div class="os6c-option-desc">${escapeHtml(meta.desc)}</div>
                <div class="os6c-tag-row">
                  <span class="os6c-tag">${escapeHtml(meta.region)}</span>
                  ${evCount > 0 ? `<span class="os6c-tag">${evCount} Events</span>` : '<span class="os6c-tag">No Race Risk</span>'}
                  ${cost.coveragePct > 0 ? `<span class="os6c-tag">${cost.coveragePct}% Fed Covered</span>` : ''}
                </div>
              </button>
            `;
          }).join('')}
        </div>
      </div>

      <div class="os6c-actions-footer">
        <button type="button" class="fis-btn fis-btn-ghost fis-btn-sm" data-os-close="1">Pause &amp; Save</button>
        <button type="button" class="fis-btn fis-btn-primary" data-os-p3="1">Run Phase 3: Summer Snow →</button>
      </div>
    `;
  }

  _renderSponsorPicker(state) {
    const slots = state.economy?.sponsorSlots || {};
    const offersBySlot = state.pendingSponsorOffers?.offersBySlot || {};
    const openEntries = Object.entries(offersBySlot).filter(([slot, list]) => !slots[slot] && Array.isArray(list) && list.length > 0);
    if (!openEntries.length) {
      return '<div class="os6c-note">All available sponsor slots are filled or no new offers are pending.</div>';
    }
    return `
      <div class="os6c-sponsor-grid">
        ${openEntries.map(([slot, list]) => `
          <div class="os6c-sponsor-slot">
            <div class="os6c-subhead">${escapeHtml(extractOfferSlotLabel(slot))} Slot — Open</div>
            <div class="os6c-sponsor-list">
              ${list.slice(0, 3).map((offer, idx) => `
                <button type="button" class="os6c-sponsor-btn" data-os-sponsor-slot="${escapeHtml(slot)}" data-os-sponsor-idx="${idx}">
                  <span class="os6c-sponsor-name">${escapeHtml(extractOfferName(offer))}</span>
                  <span class="os6c-sponsor-val fis-mono">${formatMoney(offer?.annualEur || 0)}/yr</span>
                </button>
              `).join('')}
            </div>
          </div>
        `).join('')}
      </div>
      <label class="os6c-check-row">
        <input type="checkbox" data-os-autosign="1" ${this.autoSignRemainingSponsors ? 'checked' : ''} />
        <span>Auto-sign top offer for any remaining empty slots on launch</span>
      </label>
    `;
  }

  _renderPhase4Body(state, player) {
    const p3 = this.lastP3;
    const nextYear = (state.seasonYear || 2026) + 1;
    const nextLabel = seasonLabelFor(nextYear);
    const p3Results = p3?.playerResults || [];

    return `
      ${this._renderSquadOfferCard(state, player)}

      ${p3 ? `
        <div class="os6c-card os6c-card-compact">
          <div class="os6c-card-head">
            <div class="os6c-card-title">Summer Snow Complete — ${escapeHtml(CAMP_META[p3.campMode]?.label || p3.campMode)}</div>
            <div style="display:flex; gap:5px; flex-wrap:wrap;">
              <span class="os6c-pill fis-mono">Cost: ${formatMoney(p3.campCostEur || 0)}</span>
              <span class="os6c-pill fis-mono">${p3.simulatedEventsCount || 0} Events Simmed</span>
              ${renderSettlementLine(p3.settlements)}
            </div>
          </div>
          ${p3Results.length ? `
            <div class="os6c-res-strip">
              ${p3Results.map((r) => `
                <span class="os6c-res-chip fis-mono">
                  <strong>${escapeHtml(r.tour)} ${escapeHtml(r.discipline)}</strong>
                  ${r.status && r.status !== 'FINISHED' ? escapeHtml(r.status) : `#${r.rank}`}
                </span>
              `).join('')}
            </div>
          ` : '<div class="os6c-note">No player race starts recorded in Aug–Sep (training camp completed).</div>'}
        </div>
      ` : ''}

      <div class="os6c-card">
        <div class="os6c-card-title">Pre-Season Sponsor Review</div>
        ${this._renderSponsorPicker(state)}
      </div>

      <div class="os6c-actions-footer">
        <button type="button" class="fis-btn fis-btn-ghost fis-btn-sm" data-os-close="1">Pause &amp; Save</button>
        <button type="button" class="fis-btn fis-btn-primary" data-os-p4="1">🚀 Launch ${escapeHtml(nextLabel)} Season (Oct 1)</button>
      </div>
    `;
  }

  _renderLaunchSummary() {
    const s = this.launchSummary;
    const champ = s?.championship?.name || s?.championship?.label || (s?.championship?.type ? String(s.championship.type).toUpperCase() : null);
    return `
      <div class="os6c-launch-hero">
        <div class="os6c-launch-kicker">OFFICIAL OCT 1 FIS LIST PUBLISHED</div>
        <div class="os6c-launch-title">Welcome to the ${escapeHtml(s.seasonLabel)} Season</div>
        <div class="os6c-kpi-row" style="justify-content:center; margin-top:8px;">
          <div class="os6c-kpi"><small>Launch Date</small><strong class="fis-mono">${escapeHtml(s.launchDate)}</strong></div>
          <div class="os6c-kpi"><small>Gear Tier</small><strong>${escapeHtml(formatFundingTier(s.effectiveGearTier))}</strong></div>
          ${champ ? `<div class="os6c-kpi"><small>Championship</small><strong>${escapeHtml(champ)}</strong></div>` : ''}
        </div>
        <div style="margin-top:8px;">${renderSettlementLine(s.settlements)}</div>
      </div>
      <div class="os6c-actions-footer" style="justify-content:center;">
        <button type="button" class="fis-btn fis-btn-primary" data-os-done="1">Enter ${escapeHtml(s.seasonLabel)} Career Hub</button>
      </div>
    `;
  }

  render() {
    if (!this.hostEl || !this.state || !this.isOpen) return;
    const state = this.state;
    const player = getPlayerAthlete(state);
    const stepNum = this._currentStepNum();
    const curSeason = seasonLabelFor(state.seasonYear);
    const nextSeason = seasonLabelFor((state.seasonYear || 2026) + 1);

    let bodyHtml = '';
    if (this.launchSummary) bodyHtml = this._renderLaunchSummary();
    else if (stepNum === 1) bodyHtml = this._renderPhase1Body(state, player);
    else if (stepNum === 2) bodyHtml = this._renderPhase2Body(state, player);
    else if (stepNum === 3) bodyHtml = this._renderPhase3Body(state, player);
    else bodyHtml = this._renderPhase4Body(state, player);

    this.hostEl.innerHTML = `
      <div class="hub6b-modal-backdrop" data-os-backdrop="1">
        <div class="hub6b-modal-card fis-panel-strong os6c-modal" role="dialog" aria-modal="true" aria-label="4-Phase FIS Off-Season">
          <div class="hub6b-modal-head os6c-head">
            <div>
              <div class="os6c-kicker">APRIL 16 – SEPTEMBER 30 · INTERACTIVE 4-PHASE FIS OFF-SEASON</div>
              <div class="fis-display os6c-head-title">
                ${this.launchSummary
                  ? `${escapeHtml(this.launchSummary.seasonLabel)} Ready`
                  : `${escapeHtml(curSeason)} → ${escapeHtml(nextSeason)} Off-Season`}
              </div>
            </div>
            <button type="button" class="fis-btn fis-btn-sm os6c-close-btn" data-os-close="1">${this.launchSummary ? 'Close' : 'Later'}</button>
          </div>
          ${this._renderStepper(stepNum)}
          <div class="hub6b-modal-body os6c-body">
            ${bodyHtml}
          </div>
        </div>
      </div>
    `;

    this._bindEvents();
  }

  _bindEvents() {
    const root = this.hostEl;
    if (!root) return;

    root.querySelector('[data-os-backdrop="1"]')?.addEventListener('click', (e) => {
      if (e.target?.getAttribute('data-os-backdrop') === '1' && !this.busy) {
        audioHaptics.playClick();
        this.close();
      }
    });
    root.querySelectorAll('[data-os-close="1"], [data-os-done="1"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (this.busy) return;
        audioHaptics.playClick();
        this.close();
      });
    });

    root.querySelectorAll('[data-os-focus]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.drylandFocus = btn.getAttribute('data-os-focus');
        this.render();
      });
    });

    root.querySelectorAll('[data-os-camp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.campMode = btn.getAttribute('data-os-camp');
        this.render();
      });
    });

    root.querySelector('[data-os-autosign="1"]')?.addEventListener('change', (e) => {
      this.autoSignRemainingSponsors = Boolean(e.target?.checked);
    });

    root.querySelectorAll('[data-os-squad]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const offer = this.state?.pendingSquadOffer;
        const player = getPlayerAthlete(this.state);
        if (!offer || !player) return;
        const goPrivateer = btn.getAttribute('data-os-squad') === 'privateer';
        audioHaptics.playClick();
        applyPlayerSquadDecision(player, offer, { goPrivateer });
        this.state.pendingSquadOffer = null;
        this.goPrivateerOnLaunch = goPrivateer;
        this.onToast?.(goPrivateer ? 'Declined offer — racing as Privateer.' : 'National Squad offer accepted!');
        await this.onPersistStep?.({ telemetryTitle: goPrivateer ? 'Declined Squad (Privateer)' : 'Accepted National Squad' });
        this.render();
      });
    });

    root.querySelectorAll('[data-os-sponsor-slot]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const slot = btn.getAttribute('data-os-sponsor-slot');
        const idx = Number(btn.getAttribute('data-os-sponsor-idx'));
        const offer = this.state?.pendingSponsorOffers?.offersBySlot?.[slot]?.[idx];
        const player = getPlayerAthlete(this.state);
        if (!slot || !offer || !player) return;
        audioHaptics.playClick();
        this.state.economy.sponsorSlots = this.state.economy.sponsorSlots || {};
        this.state.economy.sponsorSlots[slot] = { ...offer };
        syncSponsorsToAthlete(this.state.economy, player);
        resolveEffectiveGearTier(this.state.economy, player);
        this.onToast?.(`Signed ${extractOfferName(offer)} (${extractOfferSlotLabel(slot)} · ${formatMoney(offer.annualEur || 0)}/yr)!`);
        await this.onPersistStep?.({ telemetryTitle: `Signed Sponsor: ${extractOfferName(offer)}` });
        this.render();
      });
    });

    root.querySelector('[data-os-p1="1"]')?.addEventListener('click', async () => {
      await this._runStep('Phase 1: Rolling Base List & Roster...', 'Archiving trophies, aging athletes & drafting rookies', async () => {
        this.lastP1 = runOffSeasonPhase1(this.state);
        await this.onPersistStep?.({ telemetryTitle: 'Off-Season Phase 1: Base List & Draft' });
      });
    });

    root.querySelector('[data-os-p2="1"]')?.addEventListener('click', async () => {
      await this._runStep('Phase 2: Running Dryland Block...', 'Training attributes, joint recovery & Jun–Jul finances', async () => {
        this.lastP2 = runOffSeasonPhase2(this.state, { focus: this.drylandFocus });
        await this.onPersistStep?.({ telemetryTitle: 'Off-Season Phase 2: Dryland Complete' });
      });
    });

    root.querySelector('[data-os-p3="1"]')?.addEventListener('click', async () => {
      const modeLabel = CAMP_META[this.campMode]?.label || this.campMode;
      await this._runStep('Phase 3: Summer Snow Block...', `Simulating ${modeLabel} & publishing Sep 10 list`, async () => {
        this.lastP3 = await runOffSeasonPhase3(this.state, { campMode: this.campMode, venueLoader: loadVenue });
        await this.onPersistStep?.({ telemetryTitle: 'Off-Season Phase 3: Summer Snow Complete' });
      });
    });

    root.querySelector('[data-os-p4="1"]')?.addEventListener('click', async () => {
      await this._runStep('Phase 4: Launching New Season...', 'Generating FIS calendar & publishing Oct 1 list', async () => {
        const venueIndex = await loadVenueIndex();
        const p4 = runOffSeasonPhase4(this.state, {
          venueIndex,
          goPrivateer: this.goPrivateerOnLaunch,
          autoSignBestSponsors: this.autoSignRemainingSponsors,
        });
        this.launchSummary = p4;
        audioHaptics.playFinish(true);
        await this.onSeasonLaunched?.(p4);
      });
    });

    root.querySelector('[data-os-fast="1"]')?.addEventListener('click', async () => {
      await this._runStep('Running Full 4-Phase Off-Season...', 'Executing rollover, dryland, summer snow & new calendar', async () => {
        const venueIndex = await loadVenueIndex();
        const { p4 } = await runCompleteOffSeason(this.state, {
          venueIndex,
          venueLoader: loadVenue,
          drylandFocus: this.drylandFocus,
          campMode: this.campMode,
          goPrivateer: this.goPrivateerOnLaunch,
          autoSignBestSponsors: true,
        });
        this.launchSummary = p4;
        audioHaptics.playFinish(true);
        await this.onSeasonLaunched?.(p4);
      });
    });
  }

  async _runStep(busyTitle, busySub, fn) {
    if (this.busy) return;
    audioHaptics.playClick();
    this.busy = true;
    this.onBusy?.(true, busyTitle, busySub);
    try {
      await fn();
    } catch (err) {
      console.error('Off-season wizard error:', err);
      this.onToast?.(`Off-season error: ${err.message}`, true);
    } finally {
      this.busy = false;
      this.onBusy?.(false);
      if (this.isOpen) this.render();
    }
  }
}
