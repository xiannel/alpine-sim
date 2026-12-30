import { backStack } from './backStack.js';
// Step 6B — 1-Tap Racer's Handbook Reference Modal
// Explains Alpine Natures, Ski Flex & Gear Tiers, 2026+ Fluoro-Free Wax Windows,
// FIS Points / WCSL Quotas, and Fatigue / 4-Zone Anatomical Wear / Painkiller Protocol.

import {
  NATURE_SPECS,
  NATURE_TIER_MAGNITUDES,
} from '../engine/models/athlete.js';
import {
  GEAR_TIER_SPECS,
  SKI_TECH_SPECS,
  FLUORO_FREE_WAX_CATALOG,
} from '../engine/models/equipment.js';
import { FIS_CATEGORY_SPECS } from '../engine/career/fisRegistry.js';
import { escapeHtml } from './fisFormat.js';
import { audioHaptics } from './audioHaptics.js';

const TABS = [
  { id: 'natures', label: 'Natures & Axes' },
  { id: 'gear', label: 'Ski Flex & Gear' },
  { id: 'wax', label: 'Wax Windows' },
  { id: 'fis', label: 'FIS Points & Quotas' },
  { id: 'health', label: 'Fatigue & 4-Zone Wear' },
];

function fmtPct(v) {
  if (!v) return '0%';
  const pct = Math.round(v * 100);
  return pct > 0 ? `+${pct}%` : `${pct}%`;
}

export class RacersHandbookModal {
  constructor(rootEl) {
    this.rootEl = rootEl;
    this.activeTab = 'natures';
    this.isOpen = false;
  }

  open(initialTab = null) {
    if (initialTab && TABS.some((t) => t.id === initialTab)) {
      this.activeTab = initialTab;
    }
    this.isOpen = true;
    backStack.push('alpine-handbook-modal', () => this.close({ fromBack: true }));
    this.render();
  }

  close({ fromBack = false, silentHistory = false } = {}) {
    if (!this.isOpen) return;
    this.isOpen = false;
    if (!fromBack) backStack.pop('alpine-handbook-modal', { silentHistory });
    if (this.rootEl) {
      this.rootEl.innerHTML = '';
      this.rootEl.classList.add('hidden');
    }
  }

  _renderNaturesTab() {
    const rows = Object.entries(NATURE_SPECS).map(([key, spec]) => {
      const label = spec.label || key;
      const boost = spec.boost || spec.plus || '—';
      const cut = spec.penalty || spec.cut || spec.minus || '—';
      const note = spec.summary || spec.description || (boost === cut ? 'Neutral baseline across all 4 axes.' : `Boosts ${boost} (+5/10/15%), trades off ${cut} (−5/10/15%).`);
      return `
        <tr>
          <td><strong>${escapeHtml(label)}</strong></td>
          <td class="fis-mono" style="color:#047857;">${boost !== '—' && boost !== cut ? `+${escapeHtml(String(boost).toUpperCase())}` : 'BALANCED'}</td>
          <td class="fis-mono" style="color:#be123c;">${cut !== '—' && boost !== cut ? `-${escapeHtml(String(cut).toUpperCase())}` : 'NONE'}</td>
          <td style="white-space:normal; font-size:11px; color:var(--fis-ink-muted);">${escapeHtml(note)}</td>
        </tr>
      `;
    }).join('');

    const tiers = Object.entries(NATURE_TIER_MAGNITUDES)
      .map(([t, mag]) => `<strong>Tier ${t === '1' ? 'I' : t === '2' ? 'II' : 'III'}:</strong> ±${Math.round(mag * 100)}%`)
      .join(' &nbsp;·&nbsp; ');

    return `
      <div style="font-size:12px; line-height:1.45; color:var(--fis-navy-900);">
        Every racer carries one of <strong>13 Alpine Natures</strong> across 3 intensity tiers (${tiers}).
        Natures shift <strong>4 psychological axes</strong>: <strong>Attack</strong> (line aggression &amp; risk), <strong>Composure</strong> (recovery &amp; mistake resistance),
        <strong>Drive</strong> (training ceiling &amp; late-season grit), and <strong>Nerve</strong> (high-speed DH/SG &amp; championship poise).
      </div>
      <div class="hub6b-table-wrap" style="max-height:46vh;">
        <table class="hub6b-table">
          <thead>
            <tr><th>Nature</th><th>Boost Axis</th><th>Tradeoff Axis</th><th>On-Snow Tendency</th></tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
  }

  _renderGearTab() {
    const gearRows = Object.values(GEAR_TIER_SPECS).map((g) => `
      <tr>
        <td><strong>${escapeHtml(g.label)}</strong></td>
        <td class="fis-mono">${Math.round((g.baseStiffness || 0.7) * 100)}</td>
        <td class="fis-mono">${Math.round((g.maxEdgeSharpness || 0.85) * 100)}%</td>
        <td class="fis-mono">${((g.baseGlideFactor || 0.95) * 100).toFixed(1)}%</td>
        <td class="fis-mono">${g.maxFreshRuns || 40} runs</td>
        <td class="fis-mono">€${g.priceEur?.GS ?? 800}–€${g.priceEur?.DH ?? 1200}</td>
      </tr>
    `).join('');

    const techRows = Object.values(SKI_TECH_SPECS).map((t) => `
      <tr>
        <td><strong>${escapeHtml(t.label || t.id)}</strong></td>
        <td class="fis-mono">${Math.round((t.tuneQuality ?? t.edgeRestore ?? 0.85) * 100)}%</td>
        <td class="fis-mono">${Math.round((t.waxAccuracy ?? t.forecastSkill ?? 0.7) * 100)}%</td>
        <td style="white-space:normal; font-size:11px; color:var(--fis-ink-muted);">${escapeHtml(t.description || 'Race-day waxing, bevel geometry, and edge finish.')}</td>
      </tr>
    `).join('');

    return `
      <div style="font-size:12px; line-height:1.45;">
        <strong>Ski Flex Sweet Spot:</strong> Your athlete's <em>flex-force</em> (body mass + leg strength + carving power) must match ski stiffness.
        Skis <strong>too stiff</strong> chatter on boilerplate ice and resist turn initiation; skis <strong>too soft</strong> wash out at high G-load in GS/SG/DH.
        Keep edge sharpness above <strong>85%</strong> before World Cup injected-ice starts using Ski Testing &amp; Tuning or manual quiver tuning.
      </div>
      <div class="hub6b-table-wrap">
        <table class="hub6b-table">
          <thead><tr><th>Gear Tier</th><th>Stiffness</th><th>Max Edge</th><th>Base Glide</th><th>Fresh Life</th><th>Pair Cost</th></tr></thead>
          <tbody>${gearRows}</tbody>
        </table>
      </div>
      <div class="hub6b-table-wrap">
        <table class="hub6b-table">
          <thead><tr><th>Ski Tech / Serviceman</th><th>Edge Tune</th><th>Wax Read</th><th>Notes</th></tr></thead>
          <tbody>${techRows}</tbody>
        </table>
      </div>
    `;
  }

  _renderWaxTab() {
    const waxRows = (FLUORO_FREE_WAX_CATALOG || []).map((w) => {
      const minT = w.minSnowTempC ?? w.minTempC ?? -15;
      const maxT = w.maxSnowTempC ?? w.maxTempC ?? 0;
      const surfaces = Array.isArray(w.preferredSurfaces)
        ? w.preferredSurfaces.map((s) => s.replace(/_/g, ' ')).join(', ')
        : Array.isArray(w.idealSurfaces)
          ? w.idealSurfaces.join(', ')
          : (w.surface || 'All-round');
      const cost = w.costPerRaceEur ?? w.costEur ?? 0;
      return `
        <tr>
          <td><strong>${escapeHtml(w.label || w.name || w.id)}</strong></td>
          <td class="fis-mono">${minT}°C to ${maxT}°C</td>
          <td style="font-size:11px;">${escapeHtml(String(surfaces))}</td>
          <td class="fis-mono">€${cost}</td>
        </tr>
      `;
    }).join('');

    return `
      <div style="font-size:12px; line-height:1.45;">
        <strong>2026+ FIS Fluoro-Free Wax Mandate:</strong> Fluorinated waxes are banned. Matching air/snow temperature, humidity, and snow crystal structure
        (<em>injected ice</em>, <em>packed powder</em>, <em>spring slush</em>, <em>salted</em>) can swing glide speed by <strong>0.15–0.45s</strong> on DH/SG flats.
        Higher-tier Ski Techs narrow weather forecast error in the Team Captains' Briefing.
      </div>
      <div class="hub6b-table-wrap" style="max-height:46vh;">
        <table class="hub6b-table">
          <thead><tr><th>Fluoro-Free Compound</th><th>Temp Window</th><th>Ideal Snow / Conditions</th><th>Run Cost</th></tr></thead>
          <tbody>${waxRows}</tbody>
        </table>
      </div>
    `;
  }

  _renderFisTab() {
    const catKeys = ['WC', 'WC_FINALS', 'WSC', 'OWG', 'COC', 'WJC', 'NC', 'FIS', 'ENL'];
    const rows = catKeys
      .map((k) => [k, FIS_CATEGORY_SPECS?.[k]])
      .filter(([, s]) => Boolean(s))
      .map(([k, s]) => `
        <tr>
          <td><strong>${escapeHtml(k)}</strong></td>
          <td class="fis-mono">${s.minPenalty ?? s.minRacePenalty ?? '—'}</td>
          <td class="fis-mono">${s.maxPenalty ?? s.maxRacePenalty ?? '—'}</td>
          <td style="white-space:normal; font-size:11px; color:var(--fis-ink-muted);">${escapeHtml(s.label || s.name || k)}</td>
        </tr>
      `).join('');

    return `
      <div style="font-size:12px; line-height:1.45;">
        <strong>Lower FIS Points = Better (0.00 = World #1, 999.99 = Unranked).</strong>
        Official Race Points = <code>(Time / WinnerTime - 1) × F + RacePenalty</code>, where <strong>F-Factors</strong> are
        <code>SL 730 · GS 1010 · SG 1190 · DH 1250</code>. Your published discipline FIS score is the average of your <strong>best 2 results</strong>
        updated on official <strong>Wednesday FIS Lists</strong>.
        <br /><strong>World Cup Quotas:</strong> Nations earn 1 Basic Quota + Top-60 WCSL spots (max 8) + Continental Cup personal spots (EC Top-3, NAC Top-2, FEC/SAC/ANC #1; max 9 total).
        Scoring <strong>500+ Overall WCSL</strong> unlocks starts in any WC discipline.
      </div>
      <div class="hub6b-table-wrap">
        <table class="hub6b-table">
          <thead><tr><th>Category</th><th>Min Penalty</th><th>Max Penalty</th><th>Circuit</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
  }

  _renderHealthTab() {
    return `
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; font-size:12px; line-height:1.45;">
        <div class="hub6b-wear-card">
          <strong class="fis-display" style="color:var(--fis-navy-950); font-size:13px;">FATIGUE, LOAD &amp; SUPERCOMPENSATION</strong>
          <ul style="margin:5px 0 0; padding-left:16px; display:flex; flex-direction:column; gap:4px;">
            <li><strong>Acute Fatigue (0–100):</strong> Spikes from racing (+16–18) &amp; intense blocks. High fatigue increases DNF/injury risk.</li>
            <li><strong>Chronic Load &amp; Peaking:</strong> Sustained training builds fitness; tapering via <em>Active Rest</em> before major stops triggers the <strong>PEAKED</strong> supercomp window.</li>
            <li><strong>Crash Yips:</strong> DNF/DSQ crashes add +12 Yips, dampening aggression until cleared with <em>Film &amp; Mental Prep</em>.</li>
          </ul>
        </div>
        <div class="hub6b-wear-card">
          <strong class="fis-display" style="color:var(--fis-navy-950); font-size:13px;">4-ZONE ANATOMICAL WEAR &amp; PAINKILLERS</strong>
          <ul style="margin:5px 0 0; padding-left:16px; display:flex; flex-direction:column; gap:4px;">
            <li><strong>4 Zones:</strong> <em>Knees, Back, Upper Body, Head</em>. Racing erodes knees &amp; back; <em>Physio &amp; Rehab</em> protects wear and doubles injury healing.</li>
            <li><strong>Painkiller Gamble:</strong> Minor non-head injuries (≤ 10d recovery) can be masked for a start — at the cost of pace/DNF penalty, +3d recovery, and a <strong>28% aggravation risk</strong>.</li>
            <li><strong>Concussion Lock:</strong> Any <strong>Head</strong> injury strictly blocks racing and painkillers under FIS concussion protocol.</li>
          </ul>
        </div>
      </div>
    `;
  }

  render() {
    if (!this.rootEl || !this.isOpen) return;
    this.rootEl.classList.remove('hidden');

    let bodyHtml = '';
    if (this.activeTab === 'natures') bodyHtml = this._renderNaturesTab();
    else if (this.activeTab === 'gear') bodyHtml = this._renderGearTab();
    else if (this.activeTab === 'wax') bodyHtml = this._renderWaxTab();
    else if (this.activeTab === 'fis') bodyHtml = this._renderFisTab();
    else bodyHtml = this._renderHealthTab();

    this.rootEl.innerHTML = `
      <div class="hub6b-modal-backdrop" data-close-backdrop="1">
        <div class="hub6b-modal-card fis-panel-strong" role="dialog" aria-modal="true" aria-label="Racer's Handbook">
          <div class="hub6b-modal-head">
            <div>
              <div class="fis-display" style="font-size:16px; letter-spacing:0.06em;">📘 FIS RACER'S HANDBOOK</div>
              <div style="font-size:11px; color:rgba(255,255,255,0.72);">2026–27 Technical Regulations, Biomechanics &amp; Wax Reference</div>
            </div>
            <button type="button" class="fis-btn fis-btn-sm" data-close-btn="1" style="background:rgba(255,255,255,0.14); color:#fff; border-color:rgba(255,255,255,0.3);">✕ Close</button>
          </div>
          <div style="padding:7px 12px; border-bottom:1px solid var(--fis-glass-divider); background:rgba(255,255,255,0.55);">
            <div class="hub6b-tabs">
              ${TABS.map((t) => `
                <button type="button" class="hub6b-tab-btn ${t.id === this.activeTab ? 'is-active' : ''}" data-hb-tab="${t.id}">
                  ${escapeHtml(t.label)}
                </button>
              `).join('')}
            </div>
          </div>
          <div class="hub6b-modal-body">${bodyHtml}</div>
        </div>
      </div>
    `;

    this.rootEl.querySelector('[data-close-backdrop="1"]')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) {
        audioHaptics.playClick();
        this.close();
      }
    });
    this.rootEl.querySelector('[data-close-btn="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this.close();
    });
    this.rootEl.querySelectorAll('[data-hb-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.activeTab = btn.getAttribute('data-hb-tab');
        this.render();
      });
    });
  }
}
