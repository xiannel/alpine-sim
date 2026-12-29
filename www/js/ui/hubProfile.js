// Step 6B — Athlete Profile, Fog-of-War Sheet, 4-Zone Anatomical Wear,
// Venue Familiarity, 3-Pillar Prestige Breakdown & Styled Sponsor Wall

import { getPlayerAthlete } from '../engine/career/careerState.js';
import {
  getPublicProfile,
  getNatureModifiers,
  computeDisciplineRatings,
  EXTRINSIC_GROUPS,
} from '../engine/models/athlete.js';
import {
  computePrestigeBreakdown,
  getActiveSponsorsList,
  inferCommercialTier,
} from '../engine/career/economy.js';
import { getMaxOtherSponsorSlots } from '../engine/career/brands.js';
import { isAthleteInjured, isAthleteIll } from '../engine/career/dailyActions.js';
import { getPublishedWcslOverall } from '../engine/career/fisRegistry.js';
import { escapeHtml, flagImgHtml } from './fisFormat.js';
import { audioHaptics } from './audioHaptics.js';

const WEAR_LABELS = {
  knees: 'Knees (ACL / Meniscus)',
  back: 'Lower Back / Spine',
  upperBody: 'Shoulders & Core',
  head: 'Head (Concussion Lock)',
};

const TAG_META = {
  PRODIGY_BUZZ: { label: 'PRODIGY BUZZ', cls: 'hub6b-pill-red' },
  HOT_STREAK: { label: 'HOT STREAK', cls: 'hub6b-pill-warn' },
  TRAILBLAZER: { label: 'TRAILBLAZER', cls: 'hub6b-pill-cyan' },
  PRIVATEER_SPOTLIGHT: { label: 'PRIVATEER SPOTLIGHT', cls: 'hub6b-pill-gold' },
  HERITAGE_ICON: { label: 'HERITAGE ICON', cls: 'hub6b-pill-peak' },
};

function fmtKey(key) {
  return String(key || '')
    .replace(/([A-Z])/g, ' $1')
    .replace(/_/g, ' ')
    .replace(/^\w/, (c) => c.toUpperCase())
    .trim();
}

const CANONICAL_EXTRINSIC_GROUPS = [
  { key: 'physical', title: 'Physical Conditioning' },
  { key: 'technical', title: 'Technical Craft' },
  { key: 'snowMastery', title: 'Snow Surface Mastery' },
  { key: 'racecraft', title: 'Racecraft & Mental' },
  { key: 'disciplineCraft', title: 'Discipline Craft' },
];

const DISC_CRAFT_LABELS = {
  dh: 'Downhill (DH) Craft',
  sg: 'Super-G (SG) Craft',
  gs: 'Giant Slalom (GS) Craft',
  sl: 'Slalom (SL) Craft',
};

function qualitativeBandPct(label) {
  const s = String(label || '').toLowerCase();
  if (s.includes('elite') || s.includes('generational') || s.includes('explosive') || s.includes('fast')) return 86;
  if (s.includes('high') || s.includes('strong') || s.includes('quick')) return 72;
  if (s.includes('above')) return 64;
  if (s.includes('balanced') || s.includes('moderate') || s.includes('solid') || s.includes('average')) return 52;
  if (s.includes('below') || s.includes('cautious')) return 36;
  if (s.includes('low') || s.includes('fragile') || s.includes('slow') || s.includes('endurance')) return 24;
  return 50;
}

function formatTraitEntry(entry) {
  if (entry == null) return { text: '???', pct: 0, obscured: true, qualitative: false };
  if (typeof entry === 'number') {
    return { text: String(Math.round(entry)), pct: Math.min(100, Math.max(0, entry)), obscured: false, qualitative: false };
  }
  if (typeof entry === 'string') {
    return { text: entry, pct: entry.includes('?') ? 0 : 50, obscured: entry.includes('?'), qualitative: true };
  }
  if (entry.status === 'unknown' || entry.tier === 'unknown') {
    return { text: '???', pct: 0, obscured: true, qualitative: false };
  }
  if (entry.status === 'exact' || entry.exact != null || (typeof entry.value === 'number' && !Number.isNaN(entry.value))) {
    const v = Math.round(Number(entry.exact ?? entry.value));
    const text = entry.display ? String(entry.display) : String(v);
    return { text, pct: Math.min(100, Math.max(0, v)), obscured: false, qualitative: false };
  }
  if (entry.status === 'range' || (Array.isArray(entry.range) && entry.range.length === 2)) {
    const lo = Number(entry.range[0]);
    const hi = Number(entry.range[1]);
    const mid = Math.min(100, Math.max(0, (lo + hi) / 2));
    return {
      text: entry.display ? String(entry.display) : `${Math.round(lo)}–${Math.round(hi)}`,
      pct: mid,
      obscured: false,
      qualitative: false,
    };
  }
  if (entry.status === 'qualitative' || entry.band || entry.tierLabel || entry.label || entry.display) {
    const txt = String(entry.display || entry.band || entry.tierLabel || entry.label || 'Unknown');
    const obscure = txt.includes('?') || txt.toLowerCase().includes('unknown');
    return { text: txt, pct: obscure ? 0 : qualitativeBandPct(txt), obscured: obscure, qualitative: true };
  }
  return { text: '???', pct: 0, obscured: true, qualitative: false };
}

function wordmarkClass(style) {
  const s = String(style || '').toLowerCase();
  if (s.includes('italic') || s.includes('slant') || s.includes('sport')) return 'ws-italic';
  if (s.includes('serif')) return 'ws-serif';
  if (s.includes('wide') || s.includes('luxury') || s.includes('heritage')) return 'ws-wide';
  if (s.includes('mono') || s.includes('tech')) return 'ws-mono';
  return '';
}

export class HubProfileTab {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.subTab = 'overview'; // 'overview' | 'attributes' | 'sponsors'
  }

  render(container, state) {
    const player = getPlayerAthlete(state);
    if (!player) return;

    const visMode = state.visibilityMode || 'authentic';
    const profile = getPublicProfile(player, { visibilityMode: visMode });
    const discRatings = computeDisciplineRatings(player);
    const natureMods = profile.nature && profile.nature !== 'unknown'
      ? getNatureModifiers(profile.nature, profile.natureTier ?? 1)
      : null;
    const breakdown = computePrestigeBreakdown(player, state.fisRegistry, { economyState: state.economy });
    const marketTier = inferCommercialTier(player, state.fisRegistry);
    const maxOtherSlots = getMaxOtherSponsorSlots(marketTier, breakdown.total, {
      isPrivateer: breakdown.isPrivateer,
    });
    const activeSponsors = getActiveSponsorsList(state.economy);
    const wcsl = getPublishedWcslOverall(state.fisRegistry, player.id);

    let contentHtml = '';
    if (this.subTab === 'overview') {
      contentHtml = this._renderOverview(state, player, profile, discRatings, natureMods, breakdown, wcsl);
    } else if (this.subTab === 'attributes') {
      contentHtml = this._renderAttributes(player, profile, visMode);
    } else {
      contentHtml = this._renderSponsorWall(state, player, breakdown, marketTier, maxOtherSlots, activeSponsors);
    }

    container.innerHTML = `
      <div style="height:100%; display:grid; grid-template-rows:auto 1fr; gap:8px; min-height:0;">
        <div class="fis-panel-strong" style="padding:5px 8px; border-radius:3px; display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
          <div class="hub6b-tabs">
            <button type="button" class="hub6b-tab-btn ${this.subTab === 'overview' ? 'is-active' : ''}" data-prof-tab="overview">👤 Bio, Health &amp; Wear</button>
            <button type="button" class="hub6b-tab-btn ${this.subTab === 'attributes' ? 'is-active' : ''}" data-prof-tab="attributes">📊 Skills &amp; Genetics (${escapeHtml(visMode.replace('_', ' '))})</button>
            <button type="button" class="hub6b-tab-btn ${this.subTab === 'sponsors' ? 'is-active' : ''}" data-prof-tab="sponsors">🏆 Prestige &amp; Sponsor Wall (${activeSponsors.length})</button>
          </div>
          <button type="button" class="hub6b-chip" data-prof-handbook="natures">📘 Nature &amp; Wear Guide</button>
        </div>
        <div style="min-height:0; overflow:hidden;">
          ${contentHtml}
        </div>
      </div>
    `;

    container.querySelectorAll('[data-prof-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.subTab = btn.getAttribute('data-prof-tab');
        this.render(container, state);
      });
    });

    container.querySelector('[data-prof-handbook]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this.callbacks.onOpenHandbook?.('natures');
    });

    container.querySelector('[data-prof-goto-gear="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this.callbacks.onSwitchTab?.('gear');
    });
  }

  _renderOverview(state, player, profile, discRatings, natureMods, breakdown, wcsl) {
    const injured = isAthleteInjured(player);
    const ill = isAthleteIll(player);
    const wear = player.health?.wear || { knees: 100, back: 100, upperBody: 100, head: 100 };
    const c = player.condition || {};
    const cs = player.careerStats || {};
    const bounds = profile.body?.healthyMassBounds || { minKg: 55, maxKg: 95 };

    const tierKnown = profile?.natureTier != null;
    const axisRows = !natureMods || profile?.nature === 'unknown'
      ? '<span class="hub6b-delta-chip">Hidden under Fog of War</span>'
      : profile.nature === 'composed'
        ? '<span class="hub6b-delta-chip">BALANCED · All 4 Axes 0%</span>'
        : tierKnown
          ? ['attack', 'composure', 'drive', 'nerve'].map((ax) => {
              const rawDelta = natureMods.deltas?.[ax] ?? 0;
              const pct = Math.round(rawDelta * 100);
              const cls = pct > 0 ? 'pos' : pct < 0 ? 'neg' : '';
              return `<span class="hub6b-delta-chip ${cls}">${ax.toUpperCase()} ${pct > 0 ? `+${pct}%` : `${pct}%`}</span>`;
            }).join('')
          : [
              natureMods.boostAxis ? `<span class="hub6b-delta-chip pos">${natureMods.boostAxis.toUpperCase()} ↑</span>` : '',
              natureMods.penaltyAxis ? `<span class="hub6b-delta-chip neg">${natureMods.penaltyAxis.toUpperCase()} ↓</span>` : '',
              '<span class="hub6b-delta-chip">Tier: ???</span>',
            ].filter(Boolean).join('');

    const wearCards = Object.entries(WEAR_LABELS).map(([k, label]) => {
      const val = Math.round(Number(wear[k] ?? 100) * 10) / 10;
      const cls = val >= 75 ? 'good' : val >= 55 ? 'warn' : 'bad';
      const penTag = (k === 'knees' || k === 'back') && val < 75
        ? ' · ⚠ Stability drag'
        : (k === 'head' && val < 75 ? ' · ⚠ Concussion risk' : '');
      return `
        <div class="hub6b-wear-card">
          <div style="display:flex; justify-content:space-between; font-size:11px; margin-bottom:4px;">
            <strong style="color:var(--fis-navy-950);">${escapeHtml(label)}${penTag}</strong>
            <span class="fis-mono" style="font-weight:700;">${val.toFixed(1)}%</span>
          </div>
          <div class="hub6b-meter-track"><div class="hub6b-meter-fill ${cls}" style="width:${Math.max(0, Math.min(100, val))}%;"></div></div>
        </div>
      `;
    }).join('');

    const allVenues = Object.entries(player.venueFamiliarity || {})
      .filter(([, lvl]) => Number(lvl) > 0)
      .sort((a, b) => Number(b[1]) - Number(a[1]));
    const venues = allVenues.slice(0, 8);

    const venueHtml = venues.length === 0
      ? '<div style="font-size:11.5px; color:var(--fis-ink-muted);">No course laps logged yet. Finishing runs builds permanent venue familiarity (0–10).</div>'
      : venues.map(([vid, lvl]) => {
          const v = Math.min(10, Math.max(0, Number(lvl) || 0));
          return `
            <div class="hub6b-meter-row">
              <span style="font-weight:600; text-transform:capitalize;">${escapeHtml(vid.replace(/_/g, ' '))}</span>
              <div class="hub6b-meter-track"><div class="hub6b-meter-fill good" style="width:${v * 10}%;"></div></div>
              <span class="fis-mono" style="text-align:right; font-weight:700;">${v.toFixed(1)}/10</span>
            </div>
          `;
        }).join('');

    const streak = Number(c.momentumStreak ?? 0);
    const streakLabel = streak >= 1.5 ? `🔥 Hot (+${streak.toFixed(1)})` : streak <= -1.2 ? `❄ Cold (${streak.toFixed(1)})` : `Steady (${streak.toFixed(1)})`;

    return `
      <div class="hub6b-grid-equal">
        <!-- Left: Bio, Discipline Ratings, Nature & Career Resume -->
        <section class="hub6b-panel fis-panel-strong fis-panel-dual">
          <div class="hub6b-section-head">
            <span style="display:flex; align-items:center; gap:6px;">
              ${flagImgHtml(player.nationality, 'fis-flag')}
              ${escapeHtml(player.name)}
            </span>
            <span class="fis-mono" style="font-size:11px; color:var(--fis-ink-muted);">Prestige ${breakdown.total.toFixed(1)} · WCSL ${Math.round(wcsl)}</span>
          </div>

          <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:6px; font-size:11.5px;">
            <div class="hub6b-wear-card"><small style="color:var(--fis-ink-muted); display:block;">HEIGHT / MASS</small><strong class="fis-mono">${(profile.body.currentHeightM * 100).toFixed(0)}cm · ${Number(profile.body.massKg || 72).toFixed(1)}kg</strong></div>
            <div class="hub6b-wear-card"><small style="color:var(--fis-ink-muted); display:block;">HEALTHY BAND</small><strong class="fis-mono">${bounds.minKg.toFixed(0)}–${bounds.maxKg.toFixed(0)}kg (${escapeHtml(profile.body.skeletalFrame)})</strong></div>
            <div class="hub6b-wear-card"><small style="color:var(--fis-ink-muted); display:block;">FUNDING TIER</small><strong>${escapeHtml(String(player.finances?.fundingTier || 'self_funded').replace(/_/g, ' ').toUpperCase())}</strong></div>
          </div>

          <div class="hub6b-wear-card" style="display:flex; flex-direction:column; gap:5px;">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <strong class="fis-display" style="font-size:13px; color:var(--fis-navy-950);">ALPINE NATURE: ${escapeHtml(profile.natureLabel)}</strong>
              <span class="fis-mono" style="font-size:11px; color:var(--fis-ink-muted);">Momentum: ${escapeHtml(streakLabel)}</span>
            </div>
            <div style="display:flex; flex-wrap:wrap; gap:4px;">${axisRows}</div>
          </div>

          <div class="hub6b-section-head" style="margin-top:2px;">
            <span>Discipline Craft Ratings</span>
            <span style="font-size:10.5px; color:var(--fis-ink-muted);">Bias: ${escapeHtml(String(player.disciplineBias || 'all_rounder').replace(/_/g, ' '))}</span>
          </div>
          <div class="fis-grid-4">
            ${['DH', 'SG', 'GS', 'SL'].map((d) => {
              const val = Math.round(discRatings?.[d] ?? discRatings?.[d.toLowerCase()] ?? 55);
              return `
                <div class="fis-disc-cell">
                  <small>${d}</small>
                  <strong>${val}</strong>
                </div>
              `;
            }).join('')}
          </div>

          <div class="hub6b-section-head" style="margin-top:2px;">
            <span>Career Record</span>
            <span class="fis-mono" style="font-size:10.5px;">Age ${player.age} · ${escapeHtml(player.club || 'Independent Ski Club')}</span>
          </div>
          <div style="display:grid; grid-template-columns:repeat(4, 1fr); gap:6px; font-size:11px;">
            <div class="hub6b-wear-card"><small style="color:var(--fis-ink-muted); display:block;">STARTS</small><strong class="fis-mono">${cs.starts || 0}</strong></div>
            <div class="hub6b-wear-card"><small style="color:var(--fis-ink-muted); display:block;">WINS / POD</small><strong class="fis-mono">${cs.wins || 0} / ${cs.podiums || 0}</strong></div>
            <div class="hub6b-wear-card"><small style="color:var(--fis-ink-muted); display:block;">WC WINS</small><strong class="fis-mono">${cs.wcWins || 0}</strong></div>
            <div class="hub6b-wear-card"><small style="color:var(--fis-ink-muted); display:block;">DNF / DNQ</small><strong class="fis-mono">${cs.dnfs || 0} / ${cs.dnqs || 0}</strong></div>
          </div>
        </section>

        <!-- Right: Medical Status, 4-Zone Wear & Venue Familiarity -->
        <section class="hub6b-panel fis-panel-strong">
          <div class="hub6b-section-head">
            <span>Medical Status &amp; 4-Zone Anatomical Wear</span>
            <span class="fis-badge ${injured || ill ? '' : 'fis-badge-green'}" style="${injured || ill ? 'background:#e11d48;color:#fff;' : ''}">
              ${injured ? `INJURED (${player.health.injury.recoveryDays}d)` : ill ? `ILL (${player.health.illness.daysRemaining}d)` : 'CLEARED TO RACE'}
            </span>
          </div>

          ${injured ? `
            <div style="padding:7px 9px; border-radius:3px; background:rgba(225,29,72,0.12); border:1px solid rgba(225,29,72,0.45); font-size:11.5px; color:#9f1239;">
              <strong>Active Injury:</strong> ${escapeHtml(player.health.injury.label || player.health.injury.bodyPart)} (${escapeHtml(player.health.injury.severity || 'minor')}, ${player.health.injury.recoveryDays}d left).
              Use <em>Physio &amp; Rehab</em> for 2x recovery speed.
            </div>
          ` : ''}

          ${ill ? `
            <div style="padding:7px 9px; border-radius:3px; background:rgba(245,158,11,0.14); border:1px solid rgba(245,158,11,0.45); font-size:11.5px; color:#92400e;">
              <strong>Active Illness:</strong> ${escapeHtml(player.health.illness.label || 'Flu / Respiratory')} (${player.health.illness.daysRemaining}d remaining). Rest recommended.
            </div>
          ` : ''}

          <div class="hub6b-wear-grid">${wearCards}</div>

          <div class="hub6b-section-head" style="margin-top:4px;">
            <span>Venue Familiarity (Course Memory)</span>
            <span style="font-size:10.5px; color:var(--fis-ink-muted);">${allVenues.length > 8 ? `Top 8 of ${allVenues.length}` : `${allVenues.length} Venue${allVenues.length === 1 ? '' : 's'} Logged`}</span>
          </div>
          <div style="display:flex; flex-direction:column; gap:5px;">
            ${venueHtml}
          </div>
        </section>
      </div>
    `;
  }

  _renderAttributes(player, profile, visMode) {
    const ext = player.extrinsic || {};
    const craft = ext.disciplineCraft || {};
    const bounds = profile.body?.healthyMassBounds || { minKg: 55, maxKg: 95 };

    const groupCards = CANONICAL_EXTRINSIC_GROUPS.map(({ key: groupName, title }) => {
      const keys = EXTRINSIC_GROUPS?.[groupName] || [];
      const rows = keys.map((k) => {
        if (k === 'massKg') {
          const mass = Number(ext.massKg ?? 72);
          const inBand = mass >= bounds.minKg && mass <= bounds.maxKg;
          const bandSpan = Math.max(1, bounds.maxKg - bounds.minKg);
          const relPct = Math.max(5, Math.min(100, ((mass - (bounds.minKg - 10)) / (bandSpan + 20)) * 100));
          return `
            <div class="hub6b-meter-row">
              <span style="font-weight:600;">Body Mass (${bounds.minKg.toFixed(0)}–${bounds.maxKg.toFixed(0)}kg)</span>
              <div class="hub6b-meter-track"><div class="hub6b-meter-fill ${inBand ? 'good' : 'warn'}" style="width:${relPct.toFixed(0)}%;"></div></div>
              <span class="fis-mono" style="text-align:right; font-weight:700;">${mass.toFixed(1)}kg</span>
            </div>
          `;
        }
        const raw = groupName === 'disciplineCraft' ? craft[k] : ext[k];
        const val = Math.round(Number(raw ?? 50));
        const cls = val >= 80 ? 'good' : val >= 60 ? 'navy' : 'warn';
        const label = groupName === 'disciplineCraft' ? (DISC_CRAFT_LABELS[k] || k.toUpperCase()) : fmtKey(k);
        return `
          <div class="hub6b-meter-row">
            <span style="font-weight:600;">${escapeHtml(label)}</span>
            <div class="hub6b-meter-track"><div class="hub6b-meter-fill ${cls}" style="width:${Math.max(0, Math.min(100, val))}%;"></div></div>
            <span class="fis-mono" style="text-align:right; font-weight:700;">${val}</span>
          </div>
        `;
      }).join('');
      return `
        <div class="hub6b-wear-card" style="display:flex; flex-direction:column; gap:4px;">
          <div class="fis-display" style="font-size:12px; color:var(--fis-navy-950); border-bottom:1px solid var(--fis-glass-divider); padding-bottom:3px; margin-bottom:2px;">
            ${escapeHtml(title)}
          </div>
          ${rows}
        </div>
      `;
    }).join('');

    const intrinsicEntries = Object.entries(profile.intrinsicView || {}).map(([k, entry]) => {
      const f = formatTraitEntry(entry);
      const fillCls = f.obscured ? '' : (k === 'fiberBias' ? 'navy' : (f.qualitative ? 'warn' : 'navy'));
      return `
        <div class="hub6b-meter-row">
          <span style="font-weight:600;">${escapeHtml(fmtKey(k))}</span>
          <div class="hub6b-meter-track"><div class="hub6b-meter-fill ${fillCls}" style="width:${f.pct}%;${f.qualitative && !f.obscured ? ' opacity:0.65;' : ''}"></div></div>
          <span class="fis-mono" style="text-align:right; font-weight:700; font-size:10.5px;">${escapeHtml(f.text)}</span>
        </div>
      `;
    }).join('');

    const agingLabel = profile.agingCurve && profile.agingCurve !== 'unknown'
      ? fmtKey(profile.agingCurve)
      : '???';
    const dnaEntries = [
      ...Object.entries(profile.careerDnaView || {}).map(([k, entry]) => {
        const f = formatTraitEntry(entry);
        const fillCls = f.obscured ? '' : (f.qualitative ? 'warn' : 'good');
        return `
          <div class="hub6b-meter-row">
            <span style="font-weight:600;">${escapeHtml(fmtKey(k))}</span>
            <div class="hub6b-meter-track"><div class="hub6b-meter-fill ${fillCls}" style="width:${f.pct}%;${f.qualitative && !f.obscured ? ' opacity:0.65;' : ''}"></div></div>
            <span class="fis-mono" style="text-align:right; font-weight:700; font-size:10.5px;">${escapeHtml(f.text)}</span>
          </div>
        `;
      }),
      `<div style="display:flex; justify-content:space-between; align-items:center; font-size:11px; padding-top:4px; margin-top:2px; border-top:1px solid var(--fis-glass-divider);">
         <span style="font-weight:600; color:var(--fis-ink-muted);">Aging Curve</span>
         <span class="fis-mono" style="font-weight:700;">${escapeHtml(agingLabel)}</span>
       </div>`,
    ].join('');

    return `
      <div class="hub6b-grid-equal">
        <section class="hub6b-panel fis-panel-strong fis-panel-dual">
          <div class="hub6b-section-head">
            <span>Trainable Ski &amp; Physical Craft</span>
            <span class="fis-badge fis-badge-blue">LIVE RATINGS</span>
          </div>
          <div style="display:flex; flex-direction:column; gap:7px;">
            ${groupCards}
          </div>
        </section>

        <section class="hub6b-panel fis-panel-strong">
          <div class="hub6b-section-head">
            <span>Intrinsic Genetics &amp; Career DNA</span>
            <span class="fis-badge" style="background:rgba(10,22,40,0.1); color:var(--fis-navy-900);">${escapeHtml(visMode.replace('_', ' ').toUpperCase())}</span>
          </div>
          <div style="font-size:11px; color:var(--fis-ink-muted);">
            Visibility honors your Fog-of-War setting. In Authentic / Balanced modes, hidden genetic traits reveal progressively over big races and training seasons.
          </div>
          <div class="hub6b-wear-card" style="display:flex; flex-direction:column; gap:4px;">
            <div class="fis-display" style="font-size:12px; color:var(--fis-navy-950); margin-bottom:2px;">INTRINSIC TRAITS</div>
            ${intrinsicEntries || '<div style="font-size:11px; color:var(--fis-ink-muted);">Hidden under current visibility mode.</div>'}
          </div>
          <div class="hub6b-wear-card" style="display:flex; flex-direction:column; gap:4px;">
            <div class="fis-display" style="font-size:12px; color:var(--fis-navy-950); margin-bottom:2px;">CAREER DNA</div>
            ${dnaEntries || '<div style="font-size:11px; color:var(--fis-ink-muted);">Hidden under current visibility mode.</div>'}
          </div>
        </section>
      </div>
    `;
  }

  _renderSponsorWall(state, player, breakdown, marketTier, maxOtherSlots, activeSponsors) {
    const slots = state.economy?.sponsorSlots || {};
    const otherActive = Array.isArray(slots.other) ? slots.other.filter(Boolean) : [];
    const unlockThreshold = breakdown.isPrivateer ? 65 : 75;
    const thirdSlotUnlocked = marketTier === 'wc' && maxOtherSlots >= 3;

    const tagsHtml = (breakdown.tags || []).length > 0
      ? breakdown.tags.map((t) => {
          const meta = TAG_META[t] || { label: t, cls: 'hub6b-pill-cyan' };
          return `<span class="hub6b-pill ${meta.cls}" style="color:var(--fis-navy-950);">${escapeHtml(meta.label)}</span>`;
        }).join('')
      : '<span style="font-size:11px; color:var(--fis-ink-muted);">Build momentum, high-bib giant-killer runs, or WC points to trigger Scout Buzz tags.</span>';

    const plaquesHtml = activeSponsors.length === 0
      ? '<div style="font-size:12px; color:var(--fis-ink-muted); padding:10px 0;">No active sponsor contracts yet. Open <strong>Gear &amp; Finances → Sponsors</strong> to sign deals.</div>'
      : activeSponsors.map((sp) => {
          const color = sp.brandColor || '#0b2545';
          const wmCls = wordmarkClass(sp.wordmarkStyle);
          const isProspect = sp.contractType === 'prospect';
          const sat = Math.round(sp.satisfaction ?? 74);
          return `
            <div class="hub6b-brand-plaque" style="--brand-color:${escapeHtml(color)};">
              <div style="display:flex; align-items:center; justify-content:space-between; gap:4px;">
                <span class="fis-mono" style="font-size:9.5px; text-transform:uppercase; color:var(--fis-ink-muted);">${escapeHtml(sp.slot)}</span>
                ${isProspect ? '<span class="hub6b-prospect-badge">PROSPECT</span>' : `<span class="fis-mono" style="font-size:9.5px; color:var(--fis-ink-muted);">${escapeHtml(String(sp.tier || '').toUpperCase())}</span>`}
              </div>
              <div class="hub6b-brand-wordmark ${wmCls}" style="color:${escapeHtml(color)};">${escapeHtml(sp.brandName)}</div>
              <div class="fis-mono" style="font-size:11px; font-weight:700; color:#047857;">€${Math.round(sp.annualEur || 0).toLocaleString()}/yr</div>
              <div style="font-size:10px; color:var(--fis-ink-muted);">
                Media: ${sp.completedMediaDays || 0}/${sp.minMediaDaysPerSeason || 2}d · Sat ${sat}%
              </div>
              <div class="hub6b-meter-track" style="height:5px;">
                <div class="hub6b-meter-fill ${sat >= 70 ? 'good' : sat >= 45 ? 'warn' : 'bad'}" style="width:${sat}%;"></div>
              </div>
            </div>
          `;
        }).join('');

    const highlights = [...(state.economy?.breakoutHighlights || [])].reverse().slice(0, 6);

    return `
      <div class="hub6b-grid-equal">
        <!-- Left: 3-Pillar Prestige Breakdown & Breakout Highlights -->
        <section class="hub6b-panel fis-panel-strong fis-panel-dual">
          <div class="hub6b-section-head">
            <span>3-Pillar Commercial Prestige</span>
            <span class="fis-mono" style="font-size:15px; font-weight:800; color:var(--fis-navy-950);">${breakdown.total.toFixed(1)} / 100</span>
          </div>

          ${(() => {
            const rawSum = breakdown.pedigree + breakdown.hype + breakdown.market;
            const scale = rawSum > 100 ? (100 / rawSum) : 1;
            const wPed = (breakdown.pedigree * scale).toFixed(2);
            const wHyp = (breakdown.hype * scale).toFixed(2);
            const wMkt = (breakdown.market * scale).toFixed(2);
            return `
              <div class="hub6b-prestige-bar" title="Pedigree (${breakdown.pedigree}) + Breakout Hype (${breakdown.hype}) + Market Appeal (${breakdown.market})">
                <div class="hub6b-prestige-seg-ped" style="width:${wPed}%;"></div>
                <div class="hub6b-prestige-seg-hyp" style="width:${wHyp}%;"></div>
                <div class="hub6b-prestige-seg-mkt" style="width:${wMkt}%;"></div>
              </div>
            `;
          })()}

          <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:6px; font-size:11px;">
            <div class="hub6b-wear-card" style="border-left:3px solid #0f294a;">
              <small style="color:var(--fis-ink-muted); display:block;">PEDIGREE (0–65)</small>
              <strong class="fis-mono" style="font-size:14px;">${breakdown.pedigree.toFixed(1)}</strong>
              <div style="font-size:10px; color:var(--fis-ink-muted);">WCSL, FIS, Wins &amp; Medals</div>
            </div>
            <div class="hub6b-wear-card" style="border-left:3px solid #e11d48;">
              <small style="color:var(--fis-ink-muted); display:block;">HYPE (0–25)</small>
              <strong class="fis-mono" style="font-size:14px;">${breakdown.hype.toFixed(1)}</strong>
              <div style="font-size:10px; color:var(--fis-ink-muted);">Age Curve, Streaks &amp; Buzz</div>
            </div>
            <div class="hub6b-wear-card" style="border-left:3px solid #0284c7;">
              <small style="color:var(--fis-ink-muted); display:block;">MARKET (0–15)</small>
              <strong class="fis-mono" style="font-size:14px;">${breakdown.market.toFixed(1)}</strong>
              <div style="font-size:10px; color:var(--fis-ink-muted);">Nation, Media &amp; Story</div>
            </div>
          </div>

          <div style="display:flex; flex-wrap:wrap; gap:5px; align-items:center;">
            ${tagsHtml}
          </div>

          <div class="hub6b-wear-card" style="font-size:11.5px;">
            <strong>Other Sponsor Slots:</strong> ${otherActive.length} / ${maxOtherSlots} active
            (Market Tier: <strong>${escapeHtml(marketTier.toUpperCase())}</strong>).
            ${marketTier === 'wc'
              ? (thirdSlotUnlocked
                  ? ' ✓ <strong>3rd World Cup Other Slot Unlocked!</strong>'
                  : ` Reach Prestige <strong>${unlockThreshold}+</strong>${breakdown.isPrivateer ? ' (Privateer Pro discount)' : ''} to unlock the 3rd WC Other slot.`)
              : ' Climb to World Cup tier to unlock 2–3 Other sponsor slots.'}
          </div>

          <div class="hub6b-section-head" style="margin-top:2px;">
            <span>Season Breakout Highlights</span>
            <span class="fis-mono" style="font-size:10.5px;">Hype Bonus: +${Number(state.economy?.breakoutHypeBonus || 0).toFixed(1)}/8.0</span>
          </div>
          <div style="display:flex; flex-direction:column; gap:4px; font-size:11.5px;">
            ${highlights.length === 0
              ? '<div style="color:var(--fis-ink-muted);">No breakout sparks logged yet. High-bib Top-15 runs, maiden WC points, and JWSC medals ignite instant scout hype.</div>'
              : highlights.map((h) => `
                  <div class="hub-inbox-item" style="display:flex; justify-content:space-between; align-items:center;">
                    <span><strong>${escapeHtml(String(h.type || 'BREAKOUT').replace(/_/g, ' '))}</strong> · ${escapeHtml(h.category)} P${h.rank}${h.bib ? ` (Bib ${h.bib})` : ''}</span>
                    <span class="fis-mono" style="color:#be123c; font-weight:700;">+${Number(h.delta || 0).toFixed(1)} Hype</span>
                  </div>
                `).join('')}
          </div>
        </section>

        <!-- Right: Active Sponsor Wall Plaques -->
        <section class="hub6b-panel fis-panel-strong">
          <div class="hub6b-section-head">
            <span>Active Sponsor Wall</span>
            <button type="button" class="fis-btn fis-btn-primary fis-btn-sm" data-prof-goto-gear="1">Negotiate Deals →</button>
          </div>
          <div class="hub6b-sponsor-grid">
            ${plaquesHtml}
          </div>
        </section>
      </div>
    `;
  }
}
