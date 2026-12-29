// Step 6B — Ski Quiver, Flex-Force Sweet Spot, Ski Tech, National Squad / Privateer,
// 342-Brand Sponsor Offers (with Prospect Deals & Styled Plaques) & Financial Ledger

import { getPlayerAthlete } from '../engine/career/careerState.js';
import {
  GEAR_TIER_SPECS,
  SKI_TECH_SPECS,
  createStarterQuiver,
  tuneSki,
} from '../engine/models/equipment.js';
import {
  ALL_SPONSOR_SLOTS,
  GEAR_TIER_RANK,
  SQUAD_SUPPLIED_GEAR_TIER,
  SKI_TECH_MONTHLY_COST_EUR,
  BANKRUPTCY_FLOOR_EUR,
  resolveEffectiveGearTier,
  buildRaceEquipmentForAthlete,
  getEquipmentProgramCatalog,
  setEquipmentProgramTier,
  setAthleteSkiTech,
  computeOutOfPocketGearMonthlyEur,
  computeMonthlyCashflowProjection,
  generateSponsorOffers,
  signSponsorContract,
  getActiveSponsorsList,
  computePrestigeBreakdown,
  inferCommercialTier,
} from '../engine/career/economy.js';
import { getMaxOtherSponsorSlots } from '../engine/career/brands.js';
import { getFundingPolicy, applyPlayerSquadDecision, isActionableSquadOffer } from '../engine/career/federations.js';
import { escapeHtml } from './fisFormat.js';
import { audioHaptics } from './audioHaptics.js';

const DISCIPLINES = ['DH', 'SG', 'GS', 'SL'];

function fmtEur(val) {
  const n = Math.round(Number(val) || 0);
  return `${n < 0 ? '-' : ''}€${Math.abs(n).toLocaleString()}`;
}

function wordmarkClass(style) {
  const s = String(style || '').toLowerCase();
  if (s.includes('italic') || s.includes('slant') || s.includes('sport')) return 'ws-italic';
  if (s.includes('serif')) return 'ws-serif';
  if (s.includes('wide') || s.includes('luxury') || s.includes('heritage')) return 'ws-wide';
  if (s.includes('mono') || s.includes('tech')) return 'ws-mono';
  return '';
}

function ensurePlayerQuiver(state, player) {
  const built = buildRaceEquipmentForAthlete(player, state.economy);
  return built?.skis || player.equipmentSlots?.quiverByDiscipline || {};
}

function evaluateFlexMatch(player, ski) {
  const mass = Number(player.extrinsic?.massKg ?? 72);
  const leg = Number(player.extrinsic?.legStrength ?? 60);
  const carve = Number(player.extrinsic?.carvingEdgeFeel ?? 60);
  const idealMass = player.gender === 'W' ? 68 : 84;
  // Normalize athlete flex-driving force into ~0.45..0.98 range
  const flexForce = Math.max(0.45, Math.min(0.98, 0.50 + ((mass / idealMass) - 0.8) * 0.25 + ((leg + carve) / 200) * 0.38));
  const stiff = Number(ski?.stiffness ?? 0.72);
  const delta = stiff - flexForce;
  if (delta > 0.09) return { status: 'TOO STIFF', cls: 'neg', detail: `Ski ${Math.round(stiff * 100)} vs Force ${Math.round(flexForce * 100)} (chatter risk on ice)` };
  if (delta < -0.10) return { status: 'TOO SOFT', cls: 'cost', detail: `Ski ${Math.round(stiff * 100)} vs Force ${Math.round(flexForce * 100)} (washout at high G)` };
  return { status: 'SWEET SPOT', cls: 'pos', detail: `Ski ${Math.round(stiff * 100)} matches Force ${Math.round(flexForce * 100)}` };
}

function formatLedgerRow(item) {
  const type = String(item.type || item.category || 'LEDGER');
  if (type === 'MONTHLY_SETTLEMENT') {
    const amt = Math.round(Number(item.netMonthlyEur ?? 0));
    const parts = [];
    if (item.stipendEur > 0) parts.push(`Stipend +${fmtEur(item.stipendEur)}`);
    if (item.netSponsorRetainerEur > 0) parts.push(`Sponsors +${fmtEur(item.netSponsorRetainerEur)}`);
    if (item.playerExpensesEur > 0) parts.push(`Costs -${fmtEur(item.playerExpensesEur)}`);
    return {
      type: 'MONTHLY',
      label: `Monthly Settlement (${parts.join(' · ') || 'Balanced'})`,
      amountEur: amt,
    };
  }
  if (type === 'SPONSOR_RACE_BONUS') {
    const amt = Math.round(Number(item.netEur ?? item.grossEur ?? 0));
    const cutNote = item.fedCutEur > 0 ? ` · Fed cut -${fmtEur(item.fedCutEur)}` : '';
    return {
      type: 'RACE BONUS',
      label: `${item.category || 'FIS'} P${item.rank ?? '—'} Sponsor Bonus${cutNote}`,
      amountEur: amt,
    };
  }
  if (type === 'BANKRUPTCY_BRIDGE_GRANT') {
    const amt = Math.round(Number(item.rescueGrantEur ?? 0));
    return {
      type: 'RESCUE',
      label: `Emergency Club Bridge Grant (${fmtEur(item.beforeEur)} → ${fmtEur(item.afterEur)})`,
      amountEur: amt,
    };
  }
  return {
    type,
    label: item.label || item.note || item.description || 'Transaction',
    amountEur: Math.round(Number(item.amountEur ?? item.netEur ?? item.netMonthlyEur ?? item.amount ?? 0)),
  };
}

export class HubGearEconomyTab {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.subTab = 'quiver'; // 'quiver' | 'sponsors' | 'finances'
    this.sponsorSlotFilter = 'ALL';
  }

  _ensureOffers(state, player) {
    if (!state.pendingSponsorOffers || !state.pendingSponsorOffers.offersBySlot) {
      state.pendingSponsorOffers = generateSponsorOffers(player, state.fisRegistry, {
        seasonYear: state.seasonYear,
        seed: `${state.seed}:offers:${state.currentDate.slice(0, 7)}`,
        economyState: state.economy,
      });
    }
    return state.pendingSponsorOffers;
  }

  render(container, state) {
    const player = getPlayerAthlete(state);
    if (!player) return;

    const hasSquadOffer = isActionableSquadOffer(state.pendingSquadOffer);
    let bodyHtml = '';
    if (this.subTab === 'quiver') bodyHtml = this._renderQuiver(state, player);
    else if (this.subTab === 'sponsors') bodyHtml = this._renderSponsors(state, player);
    else bodyHtml = this._renderFinances(state, player);

    container.innerHTML = `
      <div style="height:100%; display:grid; grid-template-rows:auto 1fr; gap:8px; min-height:0;">
        <div class="fis-panel-strong" style="padding:5px 8px; border-radius:3px; display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
          <div class="hub6b-tabs">
            <button type="button" class="hub6b-tab-btn ${this.subTab === 'quiver' ? 'is-active' : ''}" data-ge-tab="quiver">🎿 Ski Quiver &amp; Tech</button>
            <button type="button" class="hub6b-tab-btn ${this.subTab === 'sponsors' ? 'is-active' : ''}" data-ge-tab="sponsors">
              🤝 Sponsors &amp; Squads ${hasSquadOffer ? '<span class="hub6b-tab-badge">!</span>' : ''}
            </button>
            <button type="button" class="hub6b-tab-btn ${this.subTab === 'finances' ? 'is-active' : ''}" data-ge-tab="finances">💶 Finances &amp; Ledger</button>
          </div>
          <button type="button" class="hub6b-chip" data-ge-handbook="gear">📘 Ski Flex &amp; Gear Guide</button>
        </div>
        <div style="min-height:0; overflow:hidden;">
          ${bodyHtml}
        </div>
      </div>
    `;

    this._bindEvents(container, state, player);
  }

  _renderQuiver(state, player) {
    const quiver = ensurePlayerQuiver(state, player);
    const effTier = resolveEffectiveGearTier(state.economy, player);
    const programTier = state.economy?.equipmentProgramTier || effTier;
    const policy = getFundingPolicy(player.finances?.fundingTier, player.nationality);
    const skiTechTier = player.equipmentSlots?.skiTechTier || policy.defaultSkiTechTier || 'self_tuned';
    const catalog = getEquipmentProgramCatalog();
    const gearPrograms = Array.isArray(catalog?.gearPrograms) ? catalog.gearPrograms : [];
    const sponsorGear = state.economy?.sponsorSlots?.skis?.suppliedGearTier || null;
    const squadGear = SQUAD_SUPPLIED_GEAR_TIER?.[player.finances?.fundingTier] || null;
    const freeTierRank = Math.max(GEAR_TIER_RANK[sponsorGear] || 1, GEAR_TIER_RANK[squadGear] || 1);
    const oopGear = computeOutOfPocketGearMonthlyEur(state.economy, player);
    const techSpec = SKI_TECH_SPECS[skiTechTier] || SKI_TECH_SPECS.self_tuned;

    const skiCards = DISCIPLINES.map((d) => {
      const ski = quiver[d];
      if (!ski) return '';
      const edgePct = Math.round((ski.edgeSharpness || 0.8) * 100);
      const wearPct = Math.round((ski.baseWear || 0) * 100);
      const flex = evaluateFlexMatch(player, ski);
      const tunePreview = tuneSki(ski, skiTechTier);
      const canTune = tunePreview.sharpnessGain > 0.0005;
      const tuneBtnHtml = canTune
        ? `<button type="button" class="fis-btn fis-btn-sm" data-tune-disc="${d}">🔧 Tune Edges (+${Math.round(tunePreview.sharpnessGain * 100)}% · ${fmtEur(tunePreview.costEur)})</button>`
        : `<button type="button" class="fis-btn fis-btn-sm" disabled title="Edges already at max sharpness for your Ski Tech tier">✓ Max Sharp (${edgePct}%)</button>`;
      return `
        <div class="hub6b-wear-card" style="display:flex; flex-direction:column; gap:5px;">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:6px;">
            <strong class="fis-display" style="font-size:15px; color:var(--fis-navy-950);">${d} · ${escapeHtml(ski.brand || 'Atomic')}</strong>
            <span class="hub6b-delta-chip ${flex.cls}">${escapeHtml(flex.status)}</span>
          </div>
          <div style="font-size:11px; color:var(--fis-ink-muted);">
            ${escapeHtml(ski.tierLabel || ski.tier)} · ${ski.skiLengthM}m / R${ski.skiRadiusM}m · DIN ${ski.dinSetting}
          </div>
          <div style="font-size:10.5px; color:var(--fis-navy-900);">${escapeHtml(flex.detail)}</div>
          <div class="hub6b-meter-row">
            <span>Edge Sharpness</span>
            <div class="hub6b-meter-track"><div class="hub6b-meter-fill ${edgePct >= 86 ? 'good' : edgePct >= 72 ? 'warn' : 'bad'}" style="width:${edgePct}%;"></div></div>
            <span class="fis-mono" style="text-align:right; font-weight:700;">${edgePct}%</span>
          </div>
          <div class="hub6b-meter-row">
            <span>Camber / Base Wear</span>
            <div class="hub6b-meter-track"><div class="hub6b-meter-fill ${wearPct <= 35 ? 'good' : wearPct <= 70 ? 'warn' : 'bad'}" style="width:${wearPct}%;"></div></div>
            <span class="fis-mono" style="text-align:right; font-weight:700;">${wearPct}%</span>
          </div>
          <div style="display:flex; justify-content:space-between; align-items:center; padding-top:4px; border-top:1px solid var(--fis-glass-divider);">
            <span class="fis-mono" style="font-size:10.5px; color:var(--fis-ink-muted);">Glide ${(ski.baseGlideFactor * 100).toFixed(1)}% · ${ski.runsLogged || 0} runs</span>
            ${tuneBtnHtml}
          </div>
        </div>
      `;
    }).join('');

    const gearCatalogHtml = gearPrograms.map((g) => {
      const id = g.gearTier || g.id;
      const spec = GEAR_TIER_SPECS[id] || {};
      const isSelected = programTier === id;
      const isEffective = effTier === id;
      const coveredFree = (GEAR_TIER_RANK[id] || 1) <= freeTierRank;
      const costChip = coveredFree
        ? '<span class="hub6b-delta-chip pos">€0/mo (Included)</span>'
        : `<span class="hub6b-delta-chip cost">${fmtEur(g.monthlySelfFundedEur ?? 0)}/mo self-funded</span>`;
      return `
        <button type="button" class="hub6b-action-card ${isSelected ? 'is-selected' : ''}" data-set-gear="${escapeHtml(id)}">
          <div class="hub6b-action-title">
            <span>${escapeHtml(g.label || id)}</span>
            ${isEffective ? '<span class="fis-badge fis-badge-green">ACTIVE</span>' : ''}
          </div>
          <div class="hub6b-action-desc">Stiffness ${Math.round((spec.baseStiffness || 0.7) * 100)} · Max Edge ${Math.round((g.maxEdgeSharpness || spec.maxEdgeSharpness || 0.85) * 100)}% · Glide ${Math.round((g.baseGlideFactor || spec.baseGlideFactor || 0.95) * 100)}%</div>
          <div class="hub6b-action-deltas">${costChip}</div>
        </button>
      `;
    }).join('');

    const techCatalogHtml = Object.values(SKI_TECH_SPECS).map((t) => {
      const isSelected = skiTechTier === t.id;
      const isLocked = !policy.techFreedom && t.id !== policy.defaultSkiTechTier;
      const monthly = SKI_TECH_MONTHLY_COST_EUR?.[t.id] ?? t.monthlyCostEur ?? 0;
      const tuneBonusPct = Math.round((t.tuneSharpnessBonus || 0) * 100);
      const tuneSign = tuneBonusPct > 0 ? `+${tuneBonusPct}%` : `${tuneBonusPct}%`;
      return `
        <button type="button" class="hub6b-action-card ${isSelected ? 'is-selected' : ''}" data-set-tech="${escapeHtml(t.id)}" ${isLocked ? 'disabled style="opacity:0.55; cursor:not-allowed;" title="National squad athletes use federation-assigned ski tech. Go Privateer Pro for tech freedom."' : ''}>
          <div class="hub6b-action-title">
            <span>${escapeHtml(t.label || t.id)}</span>
            ${isSelected ? '<span class="fis-badge fis-badge-blue">HIRED</span>' : (isLocked ? '<span class="fis-badge" style="background:rgba(10,22,40,0.08); color:var(--fis-ink-muted);">🔒 FED</span>' : '')}
          </div>
          <div class="hub6b-action-desc">Tune ${tuneSign} · Wax eff ${Math.round((t.waxExecutionEfficiency || 0.9) * 100)}% · Per-tune ${fmtEur(t.perRaceTuneCostEur || 0)}</div>
          <div class="hub6b-action-deltas">
            <span class="hub6b-delta-chip cost">${fmtEur(monthly)}/mo${policy.costCoveragePct > 0 ? ` (${Math.round(policy.costCoveragePct * 100)}% fed covered)` : ''}</span>
          </div>
        </button>
      `;
    }).join('');

    return `
      <div class="hub6b-grid-equal">
        <!-- Left: 4-Discipline Quiver -->
        <section class="hub6b-panel fis-panel-strong fis-panel-dual">
          <div class="hub6b-section-head">
            <span>Active 4-Discipline Ski Quiver</span>
            <span class="fis-mono" style="font-size:11px; color:var(--fis-ink-muted);">Effective Tier: ${escapeHtml(effTier.replace(/_/g, ' ').toUpperCase())}</span>
          </div>
          <div style="display:grid; grid-template-columns:1fr; gap:6px;">
            ${skiCards}
          </div>
        </section>

        <!-- Right: Equipment Program & Ski Tech Serviceman -->
        <section class="hub6b-panel fis-panel-strong">
          <div class="hub6b-section-head">
            <span>Equipment Program</span>
            <span class="fis-mono" style="font-size:11px; color:#92400e;">Out-of-Pocket: ${fmtEur(oopGear)}/mo</span>
          </div>
          <div style="font-size:11px; color:var(--fis-ink-muted);">
            Your effective race gear automatically uses the highest tier between your Equipment Program, National Squad supply, and active Ski Sponsor.
          </div>
          <div class="hub6b-action-grid" style="grid-template-columns:repeat(2, minmax(0, 1fr));">
            ${gearCatalogHtml}
          </div>

          <div class="hub6b-section-head" style="margin-top:4px;">
            <span>Ski Tech / Serviceman Staff</span>
            <span class="fis-mono" style="font-size:11px;">${escapeHtml(techSpec.label || skiTechTier)}</span>
          </div>
          <div class="hub6b-action-grid" style="grid-template-columns:repeat(2, minmax(0, 1fr));">
            ${techCatalogHtml}
          </div>
        </section>
      </div>
    `;
  }

  _renderSponsors(state, player) {
    const offersPack = this._ensureOffers(state, player);
    const breakdown = offersPack.prestigeBreakdown || computePrestigeBreakdown(player, state.fisRegistry, { economyState: state.economy });
    const marketTier = offersPack.marketTier || inferCommercialTier(player, state.fisRegistry);
    const maxOther = offersPack.maxOtherSlots ?? getMaxOtherSponsorSlots(marketTier, breakdown.total, { isPrivateer: breakdown.isPrivateer });
    const policy = getFundingPolicy(player.finances?.fundingTier, player.nationality);
    const activeSponsors = getActiveSponsorsList(state.economy);
    const activeIds = new Set(activeSponsors.map((s) => s.brandId));

    // Pending National Squad / Privateer Offer Banner (only shown for real offers or Privateer Pro unlock)
    let squadHtml = '';
    const actionableOffer = isActionableSquadOffer(state.pendingSquadOffer) ? state.pendingSquadOffer : null;
    if (actionableOffer) {
      const o = actionableOffer;
      const isFundedOffer = o.offeredTier !== 'self_funded';
      const sqCov = Math.round((o.squadPolicy?.costCoveragePct || 0) * 100);
      const sqCut = Math.round((o.squadPolicy?.fedSponsorCutPct ?? o.squadPolicy?.sponsorCutPct ?? 0) * 100);
      squadHtml = `
        <div class="hub6b-race-hero" style="margin-bottom:4px;">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span class="hub6b-pill hub6b-pill-gold">${isFundedOffer ? 'OFFICIAL FEDERATION OFFER' : 'PRIVATEER PRO UNLOCKED'} · ${escapeHtml(o.nation || player.nationality)}</span>
            <span class="fis-mono" style="font-size:11px;">${escapeHtml(String(o.federationTier || '').toUpperCase())} FED</span>
          </div>
          <div class="fis-display" style="font-size:16px;">
            ${isFundedOffer
              ? `Invited to ${escapeHtml(String(o.offeredTier).replace(/_/g, ' ').toUpperCase())}`
              : 'Eligible to Declare Privateer Pro'}
          </div>
          <div style="font-size:11.5px; opacity:0.86;">
            ${isFundedOffer
              ? `Squad covers <strong>${sqCov}%</strong> of travel/training costs (takes <strong>${sqCut}%</strong> sponsor cut).`
              : `Not selected for ${escapeHtml(o.nation || player.nationality)} National Squad yet, but your ≤60 FIS points unlock Privateer Pro.`}
            ${o.canTogglePrivateer ? ' Declare <strong>Privateer Pro</strong> for 0% sponsor cut + 12% clean-gear payout bonus &amp; full tech freedom (0% fed cost coverage).' : ''}
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:2px;">
            <button type="button" class="fis-btn fis-btn-primary fis-btn-sm" data-squad-decision="squad">${isFundedOffer ? '✓ Accept National Squad' : 'Keep Self-Funded'}</button>
            ${o.canTogglePrivateer ? '<button type="button" class="fis-btn fis-btn-sm" data-squad-decision="privateer" style="background:rgba(255,255,255,0.16); color:#fff; border-color:rgba(255,255,255,0.35);">🦅 Go Privateer Pro</button>' : ''}
          </div>
        </div>
      `;
    } else {
      const fedStatus = state.playerSquadStatus || state.pendingSquadOffer || null;
      const tierKey = String(player.finances?.fundingTier || 'self_funded');
      const totalCaps = fedStatus?.squadCaps
        ? (fedStatus.squadCaps.A || 0) + (fedStatus.squadCaps.B || 0) + (fedStatus.squadCaps.C || 0)
        : 0;
      const statusDetail = (tierKey === 'self_funded' && fedStatus?.nationRank && totalCaps > 0)
        ? ` · ${escapeHtml(fedStatus.nation || player.nationality)} Squad: Not Selected Yet (#${fedStatus.nationRank} of ${fedStatus.nationTotal || '—'}; top ${totalCaps} earn funded A/B/C spots)`
        : '';
      const cutPct = Math.round((policy?.fedSponsorCutPct ?? policy?.sponsorCutPct ?? 0) * 100);
      squadHtml = `
        <div class="hub6b-wear-card" style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; font-size:11.5px;">
          <div>
            <strong>Federation Status:</strong> ${escapeHtml(tierKey.replace(/_/g, ' ').toUpperCase())}${statusDetail}
            · Travel/Action Coverage: <strong>${Math.round((policy?.costCoveragePct || 0) * 100)}%</strong>
            · Fed Sponsor Cut: <strong>${cutPct}%</strong>
          </div>
          <span class="fis-mono" style="font-size:11px; color:var(--fis-navy-900);">
            Prestige ${breakdown.total.toFixed(1)} · Other Cap ${maxOther}
          </span>
        </div>
      `;
    }

    // Collect offers filtered by slot with live replacement / conflict resolution
    const activeOthers = Array.isArray(state.economy?.sponsorSlots?.other) ? state.economy.sponsorSlots.other : [];
    const slotsToShow = this.sponsorSlotFilter === 'ALL' ? ALL_SPONSOR_SLOTS : [this.sponsorSlotFilter];
    const offerCards = [];
    for (const slot of slotsToShow) {
      const list = offersPack.offersBySlot?.[slot] || [];
      for (const offer of list) {
        const isSigned = activeIds.has(offer.brandId);
        const isProspect = offer.contractType === 'prospect';
        const color = offer.brandColor || '#0b2545';
        const wmCls = wordmarkClass(offer.wordmarkStyle);
        const scoutLabel = String(offer.scoutingProfile || 'commercial').replace(/_/g, ' ');

        let replaceNote = '';
        if (!isSigned) {
          if (slot !== 'other') {
            const cur = state.economy?.sponsorSlots?.[slot];
            if (cur && cur.brandId !== offer.brandId) {
              replaceNote = `Replaces ${cur.brandName}`;
            }
          } else {
            const conflict = offer.conflictGroup
              ? activeOthers.find((sp) => sp.conflictGroup && sp.conflictGroup === offer.conflictGroup && sp.brandId !== offer.brandId)
              : null;
            if (conflict) {
              replaceNote = `⚠ Category conflict: replaces ${conflict.brandName}`;
            } else if (activeOthers.length >= maxOther && activeOthers.length > 0) {
              const lowest = [...activeOthers].sort((a, b) => (a.annualEur || 0) - (b.annualEur || 0))[0];
              if (lowest) replaceNote = `Slots full (${activeOthers.length}/${maxOther}): replaces ${lowest.brandName}`;
            }
          }
        }

        offerCards.push(`
          <div class="hub6b-brand-plaque" style="--brand-color:${escapeHtml(color)};">
            <div style="display:flex; align-items:center; justify-content:space-between; gap:4px;">
              <span class="fis-badge" style="background:rgba(10,22,40,0.08); color:var(--fis-navy-900); font-size:9.5px;">${escapeHtml(slot.toUpperCase())}</span>
              ${isProspect
                ? '<span class="hub6b-prospect-badge">PROSPECT DEAL</span>'
                : `<span class="fis-mono" style="font-size:9.5px; color:var(--fis-ink-muted);">${escapeHtml(String(offer.tier || '').toUpperCase())}</span>`}
            </div>
            <div class="hub6b-brand-wordmark ${wmCls}" style="color:${escapeHtml(color)}; margin-top:2px;">${escapeHtml(offer.brandName)}</div>
            <div style="font-size:10px; color:var(--fis-ink-muted); text-transform:capitalize;">${escapeHtml(scoutLabel)}</div>
            <div style="font-size:11px; margin-top:2px; display:flex; flex-direction:column; gap:1px;">
              <strong class="fis-mono" style="color:#047857;">${fmtEur(offer.annualEur)}/yr (${fmtEur(offer.monthlyRetainerEur)}/mo)</strong>
              <span class="fis-mono" style="font-size:10px; color:var(--fis-navy-900);">Podium ${fmtEur(offer.podiumBonusEur)} · Win ${fmtEur(offer.winBonusEur)}</span>
              ${offer.suppliedGearTier ? `<span style="font-size:10px; color:#0369a1;">Supplies: <strong>${escapeHtml(offer.suppliedGearTier.replace(/_/g, ' '))}</strong></span>` : ''}
              <span style="font-size:10px; color:var(--fis-ink-muted);">Media req: ${offer.minMediaDaysPerSeason || 2}d/season</span>
              ${replaceNote ? `<span style="font-size:10px; color:#be123c;">${escapeHtml(replaceNote)}</span>` : ''}
            </div>
            <div style="margin-top:auto; padding-top:5px;">
              ${isSigned
                ? '<span class="fis-badge fis-badge-green" style="width:100%; text-align:center;">✓ SIGNED</span>'
                : `<button type="button" class="fis-btn fis-btn-primary fis-btn-sm" style="width:100%;" data-sign-offer="${escapeHtml(offer.id)}">Sign Contract</button>`}
            </div>
          </div>
        `);
      }
    }

    return `
      <section class="hub6b-panel fis-panel-strong fis-panel-dual" style="height:100%;">
        ${squadHtml}
        <div class="hub6b-cal-toolbar" style="padding-bottom:4px; border-bottom:1px solid var(--fis-glass-divider);">
          <div class="hub6b-chip-row">
            <button type="button" class="hub6b-chip ${this.sponsorSlotFilter === 'ALL' ? 'is-active' : ''}" data-sp-slot="ALL">All Slots</button>
            ${ALL_SPONSOR_SLOTS.map((s) => `
              <button type="button" class="hub6b-chip ${this.sponsorSlotFilter === s ? 'is-active' : ''}" data-sp-slot="${s}">${s.toUpperCase()}</button>
            `).join('')}
          </div>
          <button type="button" class="fis-btn fis-btn-sm" data-sp-refresh="1">🔄 Refresh Market Offers</button>
        </div>
        <div class="hub6b-sponsor-grid" style="grid-template-columns:repeat(auto-fill, minmax(185px, 1fr));">
          ${offerCards.join('') || '<div style="font-size:12px; color:var(--fis-ink-muted);">No offers available for this slot yet.</div>'}
        </div>
      </section>
    `;
  }

  _renderFinances(state, player) {
    const balance = Math.round(player.finances?.balanceEur || 0);
    const proj = computeMonthlyCashflowProjection(state.economy, player, { registry: state.fisRegistry });
    const fedCutPct = Math.round(proj.fedSponsorCutPct * 100);
    const covPct = Math.round(proj.costCoveragePct * 100);

    const ledger = [...(state.economy?.ledger || [])].reverse().slice(0, 60);
    const ledgerRows = ledger.length === 0
      ? '<tr><td colspan="4" style="text-align:center; color:var(--fis-ink-muted); padding:14px;">No financial transactions recorded yet. Monthly settlements post on the 1st of each month.</td></tr>'
      : ledger.map((item) => {
          const row = formatLedgerRow(item);
          const amt = row.amountEur;
          return `
            <tr>
              <td class="fis-mono">${escapeHtml(item.date || '—')}</td>
              <td><span class="fis-badge" style="background:rgba(10,22,40,0.08); color:var(--fis-navy-900); font-size:9.5px;">${escapeHtml(row.type)}</span></td>
              <td style="white-space:normal;">${escapeHtml(row.label)}</td>
              <td class="fis-mono" style="text-align:right; font-weight:700; color:${amt >= 0 ? '#047857' : '#be123c'};">${amt >= 0 ? `+${fmtEur(amt)}` : fmtEur(amt)}</td>
            </tr>
          `;
        }).join('');

    return `
      <div class="hub6b-grid-equal">
        <section class="hub6b-panel fis-panel-strong fis-panel-dual">
          <div class="hub6b-section-head">
            <span>Monthly Cashflow Projection</span>
            <span class="fis-mono" style="font-size:14px; font-weight:800; color:${balance >= 0 ? '#047857' : '#be123c'};">${fmtEur(balance)}</span>
          </div>

          <div style="display:grid; grid-template-columns:repeat(2, 1fr); gap:6px; font-size:11.5px;">
            <div class="hub6b-wear-card">
              <small style="color:var(--fis-ink-muted); display:block;">SPONSOR RETAINERS (NET${fedCutPct > 0 ? ` · -${fedCutPct}% FED` : ''})</small>
              <strong class="fis-mono" style="color:#047857;">+${fmtEur(proj.netSponsorRetainerEur)}/mo</strong>
            </div>
            <div class="hub6b-wear-card">
              <small style="color:var(--fis-ink-muted); display:block;">FEDERATION STIPEND</small>
              <strong class="fis-mono" style="color:${proj.stipendEur > 0 ? '#047857' : 'var(--fis-ink-muted)'};">+${fmtEur(proj.stipendEur)}/mo</strong>
            </div>
            <div class="hub6b-wear-card">
              <small style="color:var(--fis-ink-muted); display:block;">GROSS COSTS (${escapeHtml(proj.marketTier.toUpperCase())} BASE + GEAR + TECH)</small>
              <strong class="fis-mono" style="color:#be123c;">-${fmtEur(proj.grossExpensesEur)}/mo</strong>
              <div style="font-size:10px; color:var(--fis-ink-muted);">Living ${fmtEur(proj.grossLivingEur)} · Gear ${fmtEur(proj.grossGearProgramEur)} · Tech ${fmtEur(proj.grossTechEur)}</div>
            </div>
            <div class="hub6b-wear-card">
              <small style="color:var(--fis-ink-muted); display:block;">FED COST COVERAGE (${covPct}%)</small>
              <strong class="fis-mono" style="color:${proj.coveredExpensesEur > 0 ? '#047857' : 'var(--fis-ink-muted)'};">+${fmtEur(proj.coveredExpensesEur)}/mo</strong>
              <div style="font-size:10px; color:var(--fis-ink-muted);">Your OOP Costs: ${fmtEur(proj.playerExpensesEur)}/mo</div>
            </div>
          </div>

          <div class="hub6b-wear-card" style="display:flex; justify-content:space-between; align-items:center;">
            <strong class="fis-display" style="font-size:13px;">PROJECTED MONTHLY NET</strong>
            <strong class="fis-mono" style="font-size:15px; color:${proj.netMonthlyEur >= 0 ? '#047857' : '#be123c'};">${proj.netMonthlyEur >= 0 ? `+${fmtEur(proj.netMonthlyEur)}` : fmtEur(proj.netMonthlyEur)} / mo</strong>
          </div>

          <div style="font-size:11px; color:var(--fis-ink-muted); line-height:1.45;">
            <strong>Bankruptcy Guardrail:</strong> If balance drops below <strong>${fmtEur(BANKRUPTCY_FLOOR_EUR)}</strong>,
            the federation / club emergency rescue triggers automatically (rescues used: <strong>${state.economy?.bankruptcyRescuesCount || 0}</strong>).
            Prize money &amp; podium bonuses post immediately after races.
          </div>
        </section>

        <section class="hub6b-panel fis-panel-strong">
          <div class="hub6b-section-head">
            <span>Financial Ledger</span>
            <span class="fis-mono" style="font-size:10.5px; color:var(--fis-ink-muted);">${ledger.length} Recent Entries</span>
          </div>
          <div class="hub6b-table-wrap">
            <table class="hub6b-table">
              <thead><tr><th>Date</th><th>Type</th><th>Description</th><th style="text-align:right;">Amount</th></tr></thead>
              <tbody>${ledgerRows}</tbody>
            </table>
          </div>
        </section>
      </div>
    `;
  }

  _bindEvents(container, state, player) {
    container.querySelectorAll('[data-ge-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.subTab = btn.getAttribute('data-ge-tab');
        this.render(container, state);
      });
    });

    container.querySelector('[data-ge-handbook]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this.callbacks.onOpenHandbook?.('gear');
    });

    // Tune single ski
    container.querySelectorAll('[data-tune-disc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        const disc = btn.getAttribute('data-tune-disc');
        const quiver = ensurePlayerQuiver(state, player);
        const ski = quiver[disc];
        if (!ski) return;
        const techTier = player.equipmentSlots?.skiTechTier || 'self_tuned';
        const res = tuneSki(ski, techTier);
        if (res.sharpnessGain <= 0.0005) {
          this.callbacks.onToast?.(`${disc} edges already at max sharpness for your ski tech tier.`);
          return;
        }
        Object.assign(ski, res.ski);
        if (res.costEur > 0 && player.finances) {
          player.finances.balanceEur = Math.round((player.finances.balanceEur || 0) - res.costEur);
          state.economy?.ledger?.push({
            date: state.currentDate,
            type: 'SKI_TUNE',
            label: `${disc} Edge Tune (${techTier})`,
            amountEur: -res.costEur,
          });
        }
        this.callbacks.onToast?.(`Tuned ${disc} edges (+${Math.round(res.sharpnessGain * 100)}%, cost ${fmtEur(res.costEur)}).`);
        this.callbacks.onStateMutated?.();
      });
    });

    // Equipment program tier
    container.querySelectorAll('[data-set-gear]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        const tier = btn.getAttribute('data-set-gear');
        setEquipmentProgramTier(state.economy, player, tier);
        ensurePlayerQuiver(state, player);
        this.callbacks.onToast?.(`Equipment program set to ${tier.replace(/_/g, ' ')}.`);
        this.callbacks.onStateMutated?.();
      });
    });

    // Ski tech tier
    container.querySelectorAll('[data-set-tech]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        const tier = btn.getAttribute('data-set-tech');
        const res = setAthleteSkiTech(state.economy, player, tier);
        if (!res?.changed) {
          this.callbacks.onToast?.(res?.reason || 'Ski tech selection is locked by your National Squad.');
          return;
        }
        ensurePlayerQuiver(state, player);
        this.callbacks.onToast?.(`Ski tech updated to ${(SKI_TECH_SPECS[tier]?.label || tier)}.`);
        this.callbacks.onStateMutated?.();
      });
    });

    // National Squad / Privateer decision
    container.querySelectorAll('[data-squad-decision]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        const goPrivateer = btn.getAttribute('data-squad-decision') === 'privateer';
        const res = applyPlayerSquadDecision(player, state.pendingSquadOffer, { goPrivateer });
        state.pendingSquadOffer = null;
        resolveEffectiveGearTier(state.economy, player);
        ensurePlayerQuiver(state, player);
        // Regenerate offers so privateer spotlight / 3rd slot threshold reflects immediately
        state.pendingSponsorOffers = generateSponsorOffers(player, state.fisRegistry, {
          seasonYear: state.seasonYear,
          seed: `${state.seed}:offers:${state.currentDate}:squad`,
          economyState: state.economy,
        });
        this.callbacks.onToast?.(
          goPrivateer
            ? 'Declared Privateer Pro! 0% federation sponsor cut & 12% clean-gear bonus active.'
            : `Joined ${String(res.fundingTier).replace(/_/g, ' ').toUpperCase()}!`
        );
        this.callbacks.onStateMutated?.();
      });
    });

    // Sponsor slot filter
    container.querySelectorAll('[data-sp-slot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.sponsorSlotFilter = btn.getAttribute('data-sp-slot');
        this.render(container, state);
      });
    });

    // Refresh market offers
    container.querySelector('[data-sp-refresh="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      state.pendingSponsorOffers = generateSponsorOffers(player, state.fisRegistry, {
        seasonYear: state.seasonYear,
        seed: `${state.seed}:offers:${state.currentDate}:${Date.now()}`,
        economyState: state.economy,
      });
      this.callbacks.onToast?.('Refreshed sponsor market offers for your current Prestige & Hype.');
      this.callbacks.onStateMutated?.();
    });

    // Sign sponsor offer
    container.querySelectorAll('[data-sign-offer]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        const offerId = btn.getAttribute('data-sign-offer');
        const offersBySlot = state.pendingSponsorOffers?.offersBySlot || {};
        let found = null;
        for (const list of Object.values(offersBySlot)) {
          const hit = (list || []).find((o) => o.id === offerId);
          if (hit) { found = hit; break; }
        }
        if (!found) return;
        const signed = signSponsorContract(state.economy, player, found, {
          replaceBrandId: found.replacesBrandId || null,
          registry: state.fisRegistry,
        });
        ensurePlayerQuiver(state, player);
        audioHaptics.playFinish(true);
        this.callbacks.onToast?.(`Signed ${signed.brandName} (${signed.slot.toUpperCase()}) for ${fmtEur(signed.annualEur)}/yr!`);
        this.callbacks.onStateMutated?.();
      });
    });
  }
}
