// Step 6B — World Standings (WC / WCSL / COC), Official Published FIS Points List,
// Searchable 5,001-Skier Fog-of-War Scouting Database (+ Rival Inspector Modal),
// and Full Tour Wire / Player Season Results Log.

import { getPlayerAthlete } from '../engine/career/careerState.js';
import { getPublicProfile } from '../engine/models/athlete.js';
import {
  COC_TOURS, getPublishedFisPoints, getPublishedWcslOverall, getWcStandings, getWcslStandings, getCocStandings, } from '../engine/career/fisRegistry.js';
import { escapeHtml, flagImgHtml, formatMoney } from './fisFormat.js';
import { audioHaptics } from './audioHaptics.js';
import { TrophyRoomView, buildHardwareCatalog } from './trophyRoomView.js';

const DISCIPLINES = ['DH', 'SG', 'GS', 'SL'];
const STANDING_DISCS = ['overall', 'DH', 'SG', 'GS', 'SL'];
const CIRCUITS = [
  { id: 'WC', label: 'World Cup' },
  { id: 'WCSL', label: 'WCSL' },
  ...COC_TOURS.map((t) => ({ id: `COC_${t}`, label: `COC ${t}` })),
];

function fmtKey(key) {
  return String(key || '')
    .replace(/([A-Z])/g, ' $1')
    .replace(/_/g, ' ')
    .replace(/^\w/, (c) => c.toUpperCase())
    .trim();
}

function fmtFis(pts) {
  const n = Number(pts);
  if (!Number.isFinite(n) || n >= 999) return '999.00';
  return n.toFixed(2);
}

function fmtEur(val) {
  return formatMoney(val);
}

function isActiveAthlete(a) {
  return Boolean(a) && !a.retired && !a.health?.retired;
}

function qualitativeBandPct(label) {
  const s = String(label || '').toLowerCase();
  if (!s || s.includes('unknown') || s.includes('?')) return 0;
  if (s.includes('generational') || s.includes('elite') || s.includes('iron') || s.includes('ice-cold') || s.includes('fearless') || s.includes('explosive')) return 88;
  if (s.includes('high') || s.includes('strong') || s.includes('fast') || s.includes('bold') || s.includes('durable') || s.includes('driven')) return 72;
  if (s.includes('above')) return 64;
  if (s.includes('average') || s.includes('balanced') || s.includes('moderate') || s.includes('steady') || s.includes('mixed')) return 52;
  if (s.includes('below') || s.includes('cautious') || s.includes('fragile') || s.includes('low') || s.includes('slow') || s.includes('endurance')) return 32;
  return 55;
}

function formatTraitEntry(entry) {
  if (entry == null) return { text: '???', pct: 0, obscured: true };
  if (typeof entry === 'number') {
    return { text: String(Math.round(entry)), pct: Math.min(100, Math.max(0, entry)), obscured: false };
  }
  if (typeof entry === 'string') {
    return { text: entry, pct: entry.includes('?') ? 0 : 50, obscured: entry.includes('?') };
  }
  if (entry.status === 'unknown') {
    return { text: entry.display || '???', pct: 0, obscured: true };
  }
  if (entry.status === 'exact' || (entry.value != null && typeof entry.value === 'number')) {
    const v = Math.round(Number(entry.value ?? entry.exact ?? 0));
    const text = entry.display ? String(entry.display) : String(v);
    return { text, pct: Math.min(100, Math.max(0, v)), obscured: false };
  }
  if (entry.status === 'range' || (Array.isArray(entry.range) && entry.range.length === 2)) {
    const lo = Number(entry.range[0]);
    const hi = Number(entry.range[1]);
    const mid = (lo + hi) / 2;
    const text = entry.display ? String(entry.display) : `${Math.round(lo)}–${Math.round(hi)}`;
    return { text, pct: Math.min(100, Math.max(0, mid)), obscured: false };
  }
  if (entry.status === 'qualitative' || entry.label || entry.band || entry.tierLabel) {
    const txt = String(entry.display || entry.label || entry.band || entry.tierLabel);
    const obscure = txt.includes('?') || txt.toLowerCase().includes('unknown');
    return { text: txt, pct: obscure ? 0 : qualitativeBandPct(txt), obscured: obscure };
  }
  if (entry.display) {
    const obscure = String(entry.display).includes('?') || entry.tier === 'unknown';
    return { text: String(entry.display), pct: obscure ? 0 : qualitativeBandPct(entry.display), obscured: obscure };
  }
  return { text: '???', pct: 0, obscured: true };
}

function getBestFis(registry, athleteId) {
  let best = 999.99;
  for (const d of DISCIPLINES) {
    const v = getPublishedFisPoints(registry, athleteId, d);
    if (Number.isFinite(v) && v < best) best = v;
  }
  return best;
}

export class HubWorldTab {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.subTab = 'standings'; // 'standings' | 'fislist' | 'scouting' | 'news'
    this.gender = null;
    this.circuit = 'WC';
    this.standingDisc = 'overall';
    this.fisDisc = 'GS';
    this.fisQuery = '';
    this.scoutQuery = '';
    this.scoutTier = 'ALL';
    this.scoutNation = 'ALL';
    this.scoutSort = 'fis'; // 'fis' | 'wcsl' | 'age' | 'name'
    this.newsFilter = 'ALL';
    this.inspectedAthleteId = null;
    this.inspectorViewMode = 'profile';
    this.rivalTrophyView = null;
  }

  _syncDefaults(state) {
    const player = getPlayerAthlete(state);
    if (!this.gender) this.gender = player?.gender || 'M';
  }

  _buildAthleteMap(state) {
    const map = new Map();
    for (const a of (state.athletes || [])) {
      if (a && a.id) map.set(a.id, a);
    }
    return map;
  }

  dispose() {
    if (this.rivalTrophyView) {
      this.rivalTrophyView.dispose();
      this.rivalTrophyView = null;
    }
  }

  render(container, state) {
    this.dispose();
    const player = getPlayerAthlete(state);
    if (!player) return;
    this._syncDefaults(state);

    const athleteMap = this._buildAthleteMap(state);

    let bodyHtml = '';
    if (this.subTab === 'standings') {
      bodyHtml = this._renderStandings(state, player, athleteMap);
    } else if (this.subTab === 'fislist') {
      bodyHtml = this._renderFisList(state, player);
    } else if (this.subTab === 'scouting') {
      bodyHtml = this._renderScouting(state, player);
    } else if (this.subTab === 'hof') {
      bodyHtml = this._renderHallOfFame(state, player);
    } else {
      bodyHtml = this._renderNewsAndResults(state, player);
    }

    const totalActive = (state.athletes || []).filter(isActiveAthlete).length;
    const newsCount = (state.newsFeed || []).length;

    container.innerHTML = `
      <div class="hub6b-world-shell">
        <div class="hub6b-world-body ${this.subTab === 'news' || this.subTab === 'hof' ? 'is-scroll' : ''}">
          ${bodyHtml}
        </div>
        <div data-world-inspector-host="1"></div>
      </div>
    `;

    this._bindEvents(container, state, player, athleteMap);
    if (this.inspectedAthleteId) {
      this._renderInspectorModal(container, state, athleteMap.get(this.inspectedAthleteId));
    }
  }

  _renderGenderToggleHtml() {
    return `
      <div class="hub6b-chip-row hub6b-gender-toggle" style="flex-wrap:nowrap;">
        <button type="button" class="hub6b-chip ${this.gender === 'M' ? 'is-active' : ''}" data-world-gender="M">Men</button>
        <button type="button" class="hub6b-chip ${this.gender === 'W' ? 'is-active' : ''}" data-world-gender="W">Women</button>
      </div>
    `;
  }

  _fetchStandingsRows(state) {
    const reg = state.fisRegistry;
    if (!reg) return [];
    if (this.circuit === 'WC') {
      return getWcStandings(reg, this.gender, this.standingDisc) || [];
    }
    if (this.circuit === 'WCSL') {
      return getWcslStandings(reg, this.gender, this.standingDisc) || [];
    }
    if (this.circuit.startsWith('COC_')) {
      const tour = this.circuit.slice(4);
      return getCocStandings(reg, tour, this.gender, this.standingDisc) || [];
    }
    return [];
  }

  _renderStandings(state, player, athleteMap) {
    const rawRows = this._fetchStandingsRows(state);
    let playerRankStr = player.gender === this.gender ? 'Unranked' : 'Other gender';
    const enriched = rawRows.map((row, idx) => {
      const athId = row.athleteId || row.id;
      const ath = athleteMap.get(athId);
      const rank = row.rank ?? (idx + 1);
      const pts = Number(row.points ?? row.wcslPoints ?? row.score ?? row.total ?? 0);
      if (athId === player.id) playerRankStr = `#${rank} (${Math.round(pts).toLocaleString()} pts)`;
      return { athId, ath, rank, pts, row };
    });

    const shown = enriched.slice(0, 100);
    const tableRows = shown.length === 0
      ? '<tr><td colspan="7" style="text-align:center; padding:16px; color:var(--fis-ink-muted);">No points scored on this circuit yet this season.</td></tr>'
      : shown.map(({ athId, ath, rank, pts, row }) => {
          const isPlayer = athId === player.id;
          const nat = ath?.nationality || row.nationality || 'FIS';
          const name = ath?.name || row.name || athId;
          const age = ath?.age ?? '—';
          const tier = ath?.tier ? ath.tier.toUpperCase() : '—';
          const bestFis = ath ? fmtFis(getBestFis(state.fisRegistry, ath.id)) : '—';
          return `
            <tr class="${isPlayer ? 'is-player' : ''}" data-inspect-ath="${escapeHtml(athId)}" style="cursor:pointer;">
              <td class="fis-mono" style="font-weight:800;">${rank}</td>
              <td>${flagImgHtml(nat, 'fis-flag')} <span class="fis-mono" style="font-size:10.5px;">${escapeHtml(nat)}</span></td>
              <td><strong>${escapeHtml(name)}</strong> ${isPlayer ? '<span class="fis-badge fis-badge-blue" style="margin-left:4px;">YOU</span>' : ''}</td>
              <td class="fis-mono">${age}</td>
              <td><span class="fis-badge" style="background:rgba(10,22,40,0.08); color:var(--fis-navy-900); font-size:9.5px;">${escapeHtml(tier)}</span></td>
              <td class="fis-mono" style="text-align:right; color:var(--fis-ink-muted);">${bestFis}</td>
              <td class="fis-mono" style="text-align:right; font-weight:800; color:var(--fis-navy-950);">${Math.round(pts).toLocaleString()}</td>
            </tr>
          `;
        }).join('');

    return `
      <section class="hub6b-panel hub6b-world-panel fis-panel-strong fis-panel-dual">
        <div class="hub6b-world-toolbar">
          ${this._renderGenderToggleHtml()}
          <select class="fis-select" style="width:auto; padding:3px 8px; font-size:11.5px; font-weight:700;" data-st-circuit-select="1">
            ${CIRCUITS.map((c) => `<option value="${c.id}" ${this.circuit === c.id ? 'selected' : ''}>${escapeHtml(c.label)}</option>`).join('')}
          </select>
          <div class="hub6b-chip-row" style="flex-wrap:nowrap;">
            ${STANDING_DISCS.map((d) => `
              <button type="button" class="hub6b-chip ${this.standingDisc === d ? 'is-active' : ''}" data-st-disc="${d}">${d === 'overall' ? 'ALL' : d}</button>
            `).join('')}
          </div>
          <span class="fis-badge fis-badge-blue" style="margin-left:auto;">You: ${escapeHtml(playerRankStr)}</span>
          <span style="font-size:10.5px; color:var(--fis-ink-muted); white-space:nowrap;">Top ${shown.length}/${enriched.length}</span>
        </div>

        <div class="hub6b-table-wrap">
          <table class="hub6b-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Nation</th>
                <th>Athlete</th>
                <th>Age</th>
                <th>Tier</th>
                <th style="text-align:right;">Best FIS</th>
                <th style="text-align:right;">Points</th>
              </tr>
            </thead>
            <tbody>${tableRows}</tbody>
          </table>
        </div>
      </section>
    `;
  }

  _buildFisListRowsHtml(state, player) {
    const q = this.fisQuery.trim().toLowerCase();
    const pool = (state.athletes || [])
      .filter((a) => isActiveAthlete(a) && a.gender === this.gender)
      .map((a) => ({
        a,
        pts: getPublishedFisPoints(state.fisRegistry, a.id, this.fisDisc),
      }))
      .sort((x, y) => x.pts - y.pts);

    let playerSummary = 'Not in this gender list';
    const filtered = [];
    for (let i = 0; i < pool.length; i++) {
      const rank = i + 1;
      const { a, pts } = pool[i];
      if (a.id === player.id) {
        playerSummary = `World #${rank} (${fmtFis(pts)} pts)`;
      }
      if (q) {
        const hay = `${a.name} ${a.nationality} ${a.club || ''}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      if (filtered.length < 100) {
        filtered.push({ a, pts, rank });
      }
    }

    const rowsHtml = filtered.length === 0
      ? '<tr><td colspan="7" style="text-align:center; padding:16px; color:var(--fis-ink-muted);">No athletes match that filter.</td></tr>'
      : filtered.map(({ a, pts, rank }) => {
          const isPlayer = a.id === player.id;
          const wcsl = Math.round(getPublishedWcslOverall(state.fisRegistry, a.id));
          return `
            <tr class="${isPlayer ? 'is-player' : ''}" data-inspect-ath="${escapeHtml(a.id)}" style="cursor:pointer;">
              <td class="fis-mono" style="font-weight:800;">${rank}</td>
              <td>${flagImgHtml(a.nationality, 'fis-flag')} <span class="fis-mono" style="font-size:10.5px;">${escapeHtml(a.nationality)}</span></td>
              <td><strong>${escapeHtml(a.name)}</strong> ${isPlayer ? '<span class="fis-badge fis-badge-blue" style="margin-left:4px;">YOU</span>' : ''}</td>
              <td class="fis-mono">${a.age}</td>
              <td><span class="fis-badge" style="background:rgba(10,22,40,0.08); color:var(--fis-navy-900); font-size:9.5px;">${escapeHtml(String(a.tier || '').toUpperCase())}</span></td>
              <td class="fis-mono" style="text-align:right; color:var(--fis-ink-muted);">${wcsl}</td>
              <td class="fis-mono" style="text-align:right; font-weight:800; color:var(--fis-navy-950);">${fmtFis(pts)}</td>
            </tr>
          `;
        }).join('');

    return { rowsHtml, playerSummary, matchCount: filtered.length, totalCount: pool.length };
  }

  _renderFisList(state, player) {
    const { rowsHtml, playerSummary, matchCount, totalCount } = this._buildFisListRowsHtml(state, player);
    const lastPubDate = (state.publishedListDates || []).slice(-1)[0] || state.fisRegistry?.activeListDate || 'Pre-Season Base List';
    const listId = state.fisRegistry?.currentListId;
    const lastPub = listId ? `List #${listId} · ${lastPubDate}` : lastPubDate;

    return `
      <section class="hub6b-panel hub6b-world-panel fis-panel-strong fis-panel-dual">
        <div class="hub6b-world-toolbar">
          ${this._renderGenderToggleHtml()}
          <div class="hub6b-chip-row" style="flex-wrap:nowrap;">
            ${DISCIPLINES.map((d) => `
              <button type="button" class="hub6b-chip ${this.fisDisc === d ? 'is-active' : ''}" data-fis-disc="${d}">${d}</button>
            `).join('')}
            <input
              type="search"
              class="fis-input"
              style="width:180px; padding:3px 8px; font-size:12px;"
              placeholder="Filter name / nation..."
              value="${escapeHtml(this.fisQuery)}"
              data-fis-search="1"
            />
          </div>
          <div style="display:flex; align-items:center; gap:6px;">
            <span class="fis-mono" style="font-size:10.5px; color:var(--fis-ink-muted);">Published: ${escapeHtml(lastPub)}</span>
            <span class="fis-badge fis-badge-blue" data-fis-player-badge="1">${escapeHtml(playerSummary)}</span>
          </div>
        </div>

        <div class="hub6b-table-wrap">
          <table class="hub6b-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Nation</th>
                <th>Athlete</th>
                <th>Age</th>
                <th>Tier</th>
                <th style="text-align:right;">WCSL</th>
                <th style="text-align:right;">${this.fisDisc} FIS Pts</th>
              </tr>
            </thead>
            <tbody data-fis-tbody="1">${rowsHtml}</tbody>
          </table>
        </div>
        <div style="font-size:10.5px; color:var(--fis-ink-muted);" data-fis-footer="1">
          Showing ${matchCount} of ${totalCount.toLocaleString()} active ${this.gender === 'W' ? "Women's" : "Men's"} FIS profiles · Lower FIS points = stronger seed
        </div>
      </section>
    `;
  }

  _buildScoutRowsHtml(state, player) {
    const q = this.scoutQuery.trim().toLowerCase();
    const visMode = state.visibilityMode || 'authentic';

    const filtered = (state.athletes || []).filter((a) => {
      if (!isActiveAthlete(a)) return false;
      if (a.gender !== this.gender) return false;
      if (this.scoutTier !== 'ALL' && a.tier !== this.scoutTier) return false;
      if (this.scoutNation !== 'ALL' && a.nationality !== this.scoutNation) return false;
      if (q) {
        const hay = `${a.name} ${a.nationality} ${a.club || ''} ${a.disciplineBias || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const enriched = filtered.map((a) => ({
      a,
      bestFis: getBestFis(state.fisRegistry, a.id),
      wcsl: getPublishedWcslOverall(state.fisRegistry, a.id),
    }));

    if (this.scoutSort === 'fis') enriched.sort((x, y) => x.bestFis - y.bestFis);
    else if (this.scoutSort === 'wcsl') enriched.sort((x, y) => y.wcsl - x.wcsl);
    else if (this.scoutSort === 'age') enriched.sort((x, y) => (x.a.age || 99) - (y.a.age || 99));
    else enriched.sort((x, y) => String(x.a.name || '').localeCompare(String(y.a.name || '')));

    const shown = enriched.slice(0, 80);
    const rowsHtml = shown.length === 0
      ? '<tr><td colspan="7" style="text-align:center; padding:16px; color:var(--fis-ink-muted);">No skiers match your scouting filters.</td></tr>'
      : shown.map(({ a, bestFis, wcsl }) => {
          const isPlayer = a.id === player.id;
          const pub = getPublicProfile(a, { visibilityMode: visMode });
          const intelCount = Object.values(pub.intrinsicView || {}).concat(Object.values(pub.careerDnaView || {}))
            .filter((e) => e && e.status !== 'unknown').length;
          return `
            <tr class="${isPlayer ? 'is-player' : ''}" data-inspect-ath="${escapeHtml(a.id)}" style="cursor:pointer;">
              <td>${flagImgHtml(a.nationality, 'fis-flag')} <span class="fis-mono" style="font-size:10.5px;">${escapeHtml(a.nationality)}</span></td>
              <td><strong>${escapeHtml(a.name)}</strong> ${isPlayer ? '<span class="fis-badge fis-badge-blue" style="margin-left:4px;">YOU</span>' : ''}</td>
              <td class="fis-mono">${a.age}</td>
              <td><span class="fis-badge" style="background:rgba(10,22,40,0.08); color:var(--fis-navy-900); font-size:9.5px;">${escapeHtml(String(a.tier || '').toUpperCase())}</span></td>
              <td style="font-size:11px;">${escapeHtml(pub.natureLabel)}</td>
              <td class="fis-mono" style="text-align:right;">${fmtFis(bestFis)}</td>
              <td class="fis-mono" style="text-align:right;">${Math.round(wcsl)} ${intelCount > 0 ? `<span title="Scouted Traits" style="color:#0369a1;">· 👁${intelCount}</span>` : ''}</td>
            </tr>
          `;
        }).join('');

    return { rowsHtml, shownCount: shown.length, totalMatched: filtered.length };
  }

  _renderScouting(state, player) {
    const nations = Array.from(new Set((state.athletes || []).filter(isActiveAthlete).map((a) => a.nationality).filter(Boolean))).sort();
    const { rowsHtml, shownCount, totalMatched } = this._buildScoutRowsHtml(state, player);

    return `
      <section class="hub6b-panel hub6b-world-panel fis-panel-strong fis-panel-dual">
        <div class="hub6b-world-toolbar">
          ${this._renderGenderToggleHtml()}
          <div class="hub6b-chip-row">
            <input
              type="search"
              class="fis-input"
              style="width:170px; padding:3px 8px; font-size:12px;"
              placeholder="Search name, nation, club..."
              value="${escapeHtml(this.scoutQuery)}"
              data-scout-search="1"
            />
            <select class="fis-select" style="width:auto; padding:3px 7px; font-size:11.5px;" data-scout-nation="1">
              <option value="ALL">All Nations (${nations.length})</option>
              ${nations.map((n) => `<option value="${escapeHtml(n)}" ${this.scoutNation === n ? 'selected' : ''}>${escapeHtml(n)}</option>`).join('')}
            </select>
            <select class="fis-select" style="width:auto; padding:3px 7px; font-size:11.5px;" data-scout-tier="1">
              <option value="ALL" ${this.scoutTier === 'ALL' ? 'selected' : ''}>All Tiers</option>
              <option value="wc" ${this.scoutTier === 'wc' ? 'selected' : ''}>WC</option>
              <option value="ec" ${this.scoutTier === 'ec' ? 'selected' : ''}>COC / EC</option>
              <option value="fis" ${this.scoutTier === 'fis' ? 'selected' : ''}>FIS</option>
              <option value="entry" ${this.scoutTier === 'entry' ? 'selected' : ''}>Entry</option>
            </select>
            <select class="fis-select" style="width:auto; padding:3px 7px; font-size:11.5px;" data-scout-sort="1">
              <option value="fis" ${this.scoutSort === 'fis' ? 'selected' : ''}>Sort: Best FIS</option>
              <option value="wcsl" ${this.scoutSort === 'wcsl' ? 'selected' : ''}>Sort: WCSL</option>
              <option value="age" ${this.scoutSort === 'age' ? 'selected' : ''}>Sort: Youngest</option>
              <option value="name" ${this.scoutSort === 'name' ? 'selected' : ''}>Sort: Name</option>
            </select>
          </div>
          <span style="font-size:10.5px; color:var(--fis-ink-muted);" data-scout-count="1">
            ${shownCount} / ${totalMatched.toLocaleString()} matches
          </span>
        </div>

        <div class="hub6b-table-wrap">
          <table class="hub6b-table">
            <thead>
              <tr>
                <th>Nation</th>
                <th>Athlete</th>
                <th>Age</th>
                <th>Tier</th>
                <th>Nature (Fog-of-War)</th>
                <th style="text-align:right;">Best FIS</th>
                <th style="text-align:right;">WCSL</th>
              </tr>
            </thead>
            <tbody data-scout-tbody="1">${rowsHtml}</tbody>
          </table>
        </div>
      </section>
    `;
  }

  _renderNewsAndResults(state, player) {
    const allNews = [...(state.newsFeed || [])].reverse();
    const types = ['ALL', ...Array.from(new Set(allNews.map((n) => n.type).filter(Boolean))).slice(0, 6)];
    if (!types.includes(this.newsFilter)) this.newsFilter = 'ALL';
    const shownNews = this.newsFilter === 'ALL'
      ? allNews
      : allNews.filter((n) => n.type === this.newsFilter);

    const results = [...(state.playerSchedule?.completedPlayerEvents || [])].reverse();

    return `
      <div class="hub6b-grid-equal">
        <section class="hub6b-panel fis-panel-strong fis-panel-dual">
          <div class="hub6b-section-head">
            <span>FIS Tour Wire &amp; Inbox</span>
            <span class="fis-mono" style="font-size:10.5px; color:var(--fis-ink-muted);">${shownNews.length} Stories</span>
          </div>
          <div class="hub6b-chip-row">
            ${types.map((t) => `
              <button type="button" class="hub6b-chip ${this.newsFilter === t ? 'is-active' : ''}" data-news-type="${escapeHtml(t)}">${escapeHtml(t.replace(/_/g, ' '))}</button>
            `).join('')}
          </div>
          <div style="display:flex; flex-direction:column; gap:5px; overflow-y:auto;">
            ${shownNews.length === 0
              ? '<div style="font-size:12px; color:var(--fis-ink-muted);">No news stories recorded yet.</div>'
              : shownNews.slice(0, 80).map((n) => `
                  <div class="hub-inbox-item" ${n.eventId && state.raceResultsByEventId?.[n.eventId] ? `data-world-race-result="${escapeHtml(n.eventId)}" style="cursor:pointer;" title="Open Official FIS Results Sheet"` : ''}>
                    <div style="display:flex; justify-content:space-between; gap:6px; font-size:10px; color:var(--fis-ink-muted);">
                      <strong class="fis-display" style="color:var(--fis-navy-900);">${escapeHtml(String(n.type || 'FIS WIRE').replace(/_/g, ' '))}</strong>
                      <span class="fis-mono">${n.eventId && state.raceResultsByEventId?.[n.eventId] ? '<span class="fis-badge fis-badge-blue" style="font-size:9px; margin-right:5px;">📊 Sheet</span>' : ''}${escapeHtml(n.date || '')}</span>
                    </div>
                    <div style="font-size:12px; margin-top:2px;">${escapeHtml(n.headline || '')}</div>
                  </div>
                `).join('')}
          </div>
        </section>

        <section class="hub6b-panel fis-panel-strong">
          <div class="hub6b-section-head">
            <span>${escapeHtml(player.name)} · Season Race Log</span>
            <span class="fis-mono" style="font-size:10.5px; color:var(--fis-ink-muted);">${results.length} Starts</span>
          </div>
          <div class="hub6b-table-wrap">
            <table class="hub6b-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Event</th>
                  <th>Cat / Disc</th>
                  <th style="text-align:right;">Result</th>
                  <th style="text-align:right;">Earnings</th>
                </tr>
              </thead>
              <tbody>
                ${results.length === 0
                  ? '<tr><td colspan="5" style="text-align:center; padding:16px; color:var(--fis-ink-muted);">No completed races yet this season.</td></tr>'
                  : results.map((r) => {
                  const hasSheet = Boolean(r.eventId && state.raceResultsByEventId?.[r.eventId]);
                      const resLabel = r.status === 'FINISHED' && r.rank != null ? `P${r.rank}` : (r.status || 'DNS');
                      const earned = (r.prizeEur || 0) + (r.sponsorBonusEur || 0);
                      const isPod = r.status === 'FINISHED' && r.rank != null && r.rank <= 3;
                      return `
                        <tr ${hasSheet ? `data-world-race-result="${escapeHtml(r.eventId)}" style="cursor:pointer;" title="Open Official FIS Results Sheet"` : ''}>
                          <td class="fis-mono">${escapeHtml(r.date || '—')}</td>
                          <td style="white-space:normal;"><strong>${escapeHtml(r.name || r.eventId)}</strong></td>
                          <td class="fis-mono">${escapeHtml(r.category || '')} ${escapeHtml(r.discipline || '')}</td>
                          <td class="fis-mono" style="text-align:right; font-weight:800; color:${isPod ? '#047857' : (r.status === 'DNF' || r.status === 'DSQ' ? '#be123c' : 'var(--fis-navy-950)')};">${escapeHtml(resLabel)}${hasSheet ? ' <span class="fis-badge fis-badge-blue" style="margin-left:4px; font-size:9px;">📊</span>' : ''}</td>
                          <td class="fis-mono" style="text-align:right; color:${earned > 0 ? '#047857' : 'var(--fis-ink-muted)'};">${earned > 0 ? `+${fmtEur(earned)}` : '—'}</td>
                        </tr>
                      `;
                    }).join('')}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    `;
  }

  _renderInspectorModal(container, state, athlete) {
    this.dispose();
    const host = container.querySelector('[data-world-inspector-host="1"]');
    if (!host) return;
    if (!athlete) {
      this.inspectorViewMode = 'profile';
      host.innerHTML = '';
      return;
    }
    const earnedHardware = buildHardwareCatalog(state, athlete, { includeTargets: false });
    const hasHardware = earnedHardware.length > 0;
    if (!hasHardware && this.inspectorViewMode === 'trophies') {
      this.inspectorViewMode = 'profile';
    }
    const isTrophyMode = hasHardware && this.inspectorViewMode === 'trophies';

    const visMode = state.visibilityMode || 'authentic';
    const pub = getPublicProfile(athlete, { visibilityMode: visMode });
    const wcsl = Math.round(getPublishedWcslOverall(state.fisRegistry, athlete.id));
    const cs = athlete.careerStats || {};
    const wcStarts = Number(cs.wcStarts || 0);
    const wcWins = cs._palmaresSeeded
      ? Number(cs.wcWins || 0)
      : Math.max(Number(athlete.fis?.careerWins || 0), Number(cs.wcWins || 0));
    const wcPodiums = cs._palmaresSeeded
      ? Number(cs.wcPodiums || 0)
      : Math.max(Number(athlete.fis?.careerPodiums || 0), Number(cs.wcPodiums || 0));
    const totalWins = wcWins + Math.max(0, Number(cs.wins || 0) - Number(cs.wcWins || 0));
    const totalPodiums = wcPodiums + Math.max(0, Number(cs.podiums || 0) - Number(cs.wcPodiums || 0));
    const globes = Array.isArray(cs.globesWon) ? cs.globesWon : [];
    const medals = Array.isArray(cs.medals) ? cs.medals : [];
    const cocTitles = Array.isArray(cs.cocTitles) ? cs.cocTitles : [];
    const globesCount = globes.length;
    const medalsCount = medals.length;
    const honorsStr = (globesCount > 0 || medalsCount > 0)
      ? ` · ${globesCount > 0 ? `🌐${globesCount}` : ''}${globesCount > 0 && medalsCount > 0 ? ' ' : ''}${medalsCount > 0 ? `🏅${medalsCount}` : ''}`
      : '';

    const fmtMedalTally = (arr) => {
      if (!arr.length) return '';
      const g = arr.filter((m) => m.medal === 'GOLD').length;
      const s = arr.filter((m) => m.medal === 'SILVER').length;
      const b = arr.filter((m) => m.medal === 'BRONZE').length;
      return [g ? `🥇${g}` : '', s ? `🥈${s}` : '', b ? `🥉${b}` : ''].filter(Boolean).join(' ');
    };
    const bigGlobes = globes.filter((g) => String(g.discipline || '').toLowerCase() === 'overall').length;
    const discGlobes = globes.length - bigGlobes;
    const owgM = medals.filter((m) => String(m.category).toUpperCase() === 'OWG');
    const wscM = medals.filter((m) => String(m.category).toUpperCase() === 'WSC');
    const jwscM = medals.filter((m) => ['JWSC', 'WJC'].includes(String(m.category).toUpperCase()));
    const palmaresChips = [];
    if (wcStarts > 0 || wcWins > 0 || wcPodiums > 0) {
      palmaresChips.push(`<span class="fis-badge" style="background:rgba(10,22,40,0.08); color:var(--fis-navy-950);">WC: ${wcStarts} Starts · ${wcWins}W · ${wcPodiums}P</span>`);
    }
    if (bigGlobes > 0) {
      palmaresChips.push(`<span class="fis-badge" style="background:rgba(234,179,8,0.18); color:#854d0e;">🌐 Big Globe ×${bigGlobes}</span>`);
    }
    if (discGlobes > 0) {
      palmaresChips.push(`<span class="fis-badge" style="background:rgba(14,165,233,0.15); color:#075985;">🔮 Disc. Globe ×${discGlobes}</span>`);
    }
    if (owgM.length > 0) {
      palmaresChips.push(`<span class="fis-badge" style="background:rgba(0,114,206,0.14); color:#004a8f;">OWG ${fmtMedalTally(owgM)}</span>`);
    }
    if (wscM.length > 0) {
      palmaresChips.push(`<span class="fis-badge" style="background:rgba(220,38,38,0.12); color:#991b1b;">WSC ${fmtMedalTally(wscM)}</span>`);
    }
    if (jwscM.length > 0) {
      palmaresChips.push(`<span class="fis-badge" style="background:rgba(16,185,129,0.14); color:#065f46;">JWSC ${fmtMedalTally(jwscM)}</span>`);
    }
    if (cocTitles.length > 0) {
      const byTour = {};
      for (const c of cocTitles) {
        const t = String(c.tour || 'EC').toUpperCase();
        byTour[t] = (byTour[t] || 0) + 1;
      }
      const cocLabel = Object.entries(byTour).map(([t, n]) => `${t} ×${n}`).join(', ');
      palmaresChips.push(`<span class="fis-badge" style="background:rgba(100,116,139,0.14); color:#334155;">🏆 COC: ${escapeHtml(cocLabel)}</span>`);
    }
    const palmaresHtml = palmaresChips.length > 0
      ? `<div class="hub6b-wear-card" style="display:flex; flex-direction:column; gap:5px;">
           <div class="fis-display" style="font-size:11.5px; color:var(--fis-navy-950);">CAREER PALMARÈS &amp; HARDWARE</div>
           <div style="display:flex; flex-wrap:wrap; gap:5px;">${palmaresChips.join('')}</div>
         </div>`
      : '';
    const heightCm = (Number(pub.body?.currentHeightM || 1.75) * 100).toFixed(0);
    const massKg = Number(pub.body?.massKg || 72).toFixed(0);
    const fisCells = DISCIPLINES.map((d) => {
      const pts = getPublishedFisPoints(state.fisRegistry, athlete.id, d);
      return `<div class="fis-disc-cell"><small>${d}</small><strong>${fmtFis(pts)}</strong></div>`;
    }).join('');

    const intrinsicRows = Object.entries(pub.intrinsicView || {}).map(([k, entry]) => {
      const f = formatTraitEntry(entry);
      return `
        <div class="hub6b-meter-row">
          <span style="font-weight:600;">${escapeHtml(fmtKey(k))}</span>
          <div class="hub6b-meter-track"><div class="hub6b-meter-fill ${f.obscured ? '' : 'navy'}" style="width:${f.pct}%;"></div></div>
          <span class="fis-mono" style="text-align:right; font-size:10.5px; font-weight:700;">${escapeHtml(f.text)}</span>
        </div>
      `;
    }).join('');

    const dnaEntries = Object.entries(pub.careerDnaView || {});
    const agingBadge = pub.agingCurve && pub.agingCurve !== 'unknown'
      ? `<div style="font-size:10.5px; color:var(--fis-ink-muted); margin-bottom:2px;">Aging Curve: <strong style="color:var(--fis-navy-900); text-transform:capitalize;">${escapeHtml(fmtKey(pub.agingCurve))}</strong></div>`
      : '';
    const dnaRows = agingBadge + dnaEntries.map(([k, entry]) => {
      const f = formatTraitEntry(entry);
      return `
        <div class="hub6b-meter-row">
          <span style="font-weight:600;">${escapeHtml(fmtKey(k))}</span>
          <div class="hub6b-meter-track"><div class="hub6b-meter-fill ${f.obscured ? '' : 'good'}" style="width:${f.pct}%;"></div></div>
          <span class="fis-mono" style="text-align:right; font-size:10.5px; font-weight:700;">${escapeHtml(f.text)}</span>
        </div>
      `;
    }).join('');

    const notes = (pub.scoutingNotes || athlete.scoutingIntel?.notes || []).slice(-6).reverse();

    host.innerHTML = `
      <div class="hub6b-modal-backdrop" data-inspect-close-bg="1">
        <div class="hub6b-modal-card fis-panel-strong" style="width:min(${isTrophyMode ? '920px' : '700px'}, 96vw);" role="dialog" aria-modal="true">
          <div class="hub6b-modal-head">
            <div style="display:flex; align-items:center; gap:8px;">
              ${flagImgHtml(athlete.nationality, 'fis-flag')}
              <div>
                <div class="fis-display" style="font-size:17px;">${escapeHtml(athlete.name)} ${athlete.isPlayer ? '(YOU)' : ''}</div>
                <div style="font-size:11px; color:rgba(255,255,255,0.75);">
                  ${escapeHtml(athlete.nationality)} · Age ${athlete.age} · ${escapeHtml(String(athlete.tier || '').toUpperCase())} · ${escapeHtml(athlete.club || 'National Program')}
                </div>
              </div>
            </div>
            <div style="display:flex; align-items:center; gap:6px;">
              ${hasHardware ? `<button type="button" class="fis-btn fis-btn-sm" data-inspect-trophies="1" style="background:${isTrophyMode ? 'rgba(255,255,255,0.22)' : 'rgba(234,179,8,0.28)'}; color:#fff; border-color:rgba(255,255,255,0.35);">${isTrophyMode ? '← Profile' : `🏆 3D Cabinet (${earnedHardware.length})`}</button>` : ''}
              <button type="button" class="fis-btn fis-btn-sm" data-inspect-close="1" style="background:rgba(255,255,255,0.14); color:#fff; border-color:rgba(255,255,255,0.3);">✕ Close</button>
            </div>
          </div>

          <div class="hub6b-modal-body">
            ${isTrophyMode ? '<div data-inspect-trophy-host="1" style="min-height:360px;"></div>' : `
            <div style="display:grid; grid-template-columns:repeat(4, 1fr); gap:6px; font-size:11px;">
              <div class="hub6b-wear-card"><small style="color:var(--fis-ink-muted); display:block;">NATURE</small><strong>${escapeHtml(pub.natureLabel)}</strong></div>
              <div class="hub6b-wear-card"><small style="color:var(--fis-ink-muted); display:block;">BODY</small><strong class="fis-mono">${heightCm}cm · ${massKg}kg</strong></div>
              <div class="hub6b-wear-card"><small style="color:var(--fis-ink-muted); display:block;">WCSL OVERALL</small><strong class="fis-mono">${wcsl.toLocaleString()} pts</strong></div>
              <div class="hub6b-wear-card"><small style="color:var(--fis-ink-muted); display:block;">CAREER W / POD</small><strong class="fis-mono">${totalWins} / ${totalPodiums}${honorsStr}</strong></div>
            </div>

            <div class="fis-grid-4">${fisCells}</div>

            ${palmaresHtml}

            <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
              <div class="hub6b-wear-card" style="display:flex; flex-direction:column; gap:4px;">
                <div class="fis-display" style="font-size:12px; color:var(--fis-navy-950);">INTRINSIC INTEL (${escapeHtml(visMode.replace('_', ' ').toUpperCase())})</div>
                ${intrinsicRows}
              </div>
              <div class="hub6b-wear-card" style="display:flex; flex-direction:column; gap:4px;">
                <div class="fis-display" style="font-size:12px; color:var(--fis-navy-950);">CAREER DNA &amp; SCOUT NOTES</div>
                ${dnaRows}
                <div style="margin-top:6px; padding-top:5px; border-top:1px solid var(--fis-glass-divider); font-size:11px; color:var(--fis-ink-muted);">
                  ${notes.length === 0
                    ? 'Race head-to-head or schedule Film &amp; Mental Prep to uncover hidden rival traits.'
                    : notes.map((n) => `<div>• ${escapeHtml(typeof n === 'string' ? n : (n.detail || n.note || JSON.stringify(n)))}</div>`).join('')}
                </div>
              </div>
            </div>`}
          </div>
        </div>
      </div>
    `;

    if (isTrophyMode) {
      const trophyHost = host.querySelector('[data-inspect-trophy-host="1"]');
      if (trophyHost) {
        this.rivalTrophyView = new TrophyRoomView();
        this.rivalTrophyView.render(trophyHost, state, { athlete, isRival: !athlete.isPlayer });
      }
    }

    host.querySelector('[data-inspect-trophies="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this.inspectorViewMode = isTrophyMode ? 'profile' : 'trophies';
      this._renderInspectorModal(container, state, athlete);
    });

    const closeModal = () => {
      audioHaptics.playClick();
      this.dispose();
      this.inspectorViewMode = 'profile';
      this.inspectedAthleteId = null;
      host.innerHTML = '';
    };
    host.querySelector('[data-inspect-close="1"]')?.addEventListener('click', closeModal);
    host.querySelector('[data-inspect-close-bg="1"]')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) closeModal();
    });
  }

  _wireRowInspectors(root, container, state, athleteMap) {
    root.querySelectorAll('[data-inspect-ath]').forEach((row) => {
      row.addEventListener('click', () => {
        audioHaptics.playClick();
        const id = row.getAttribute('data-inspect-ath');
        this.inspectedAthleteId = id;
        this.inspectorViewMode = 'profile';
        this._renderInspectorModal(container, state, athleteMap.get(id));
      });
    });
  }

  _bindEvents(container, state, player, athleteMap) {
    container.querySelectorAll('[data-world-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.subTab = btn.getAttribute('data-world-tab');
        this.inspectedAthleteId = null;
        this.render(container, state);
      });
    });

    container.querySelectorAll('[data-world-gender]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.gender = btn.getAttribute('data-world-gender');
        this.render(container, state);
      });
    });

    // Standings filters
    container.querySelector('[data-st-circuit-select="1"]')?.addEventListener('change', (ev) => {
      audioHaptics.playClick();
      this.circuit = ev.target.value;
      this.render(container, state);
    });
    container.querySelectorAll('[data-st-circuit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.circuit = btn.getAttribute('data-st-circuit');
        this.render(container, state);
      });
    });
    container.querySelectorAll('[data-st-disc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.standingDisc = btn.getAttribute('data-st-disc');
        this.render(container, state);
      });
    });

    // FIS List filters (live search without losing input focus)
    container.querySelectorAll('[data-fis-disc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.fisDisc = btn.getAttribute('data-fis-disc');
        this.render(container, state);
      });
    });
    container.querySelector('[data-fis-search="1"]')?.addEventListener('input', (e) => {
      this.fisQuery = e.target.value || '';
      const { rowsHtml, matchCount, totalCount } = this._buildFisListRowsHtml(state, player);
      const tbody = container.querySelector('[data-fis-tbody="1"]');
      const foot = container.querySelector('[data-fis-footer="1"]');
      if (tbody) {
        tbody.innerHTML = rowsHtml;
        this._wireRowInspectors(tbody, container, state, athleteMap);
      }
      if (foot) {
        foot.textContent = `Showing ${matchCount} of ${totalCount.toLocaleString()} active ${this.gender === 'W' ? "Women's" : "Men's"} FIS profiles · Lower FIS points = stronger seed`;
      }
    });

    // Scouting live search & dropdowns
    const refreshScoutTable = () => {
      const { rowsHtml, shownCount, totalMatched } = this._buildScoutRowsHtml(state, player);
      const tbody = container.querySelector('[data-scout-tbody="1"]');
      const cnt = container.querySelector('[data-scout-count="1"]');
      if (tbody) {
        tbody.innerHTML = rowsHtml;
        this._wireRowInspectors(tbody, container, state, athleteMap);
      }
      if (cnt) cnt.textContent = `${shownCount} / ${totalMatched.toLocaleString()} matches`;
    };
    container.querySelector('[data-scout-search="1"]')?.addEventListener('input', (e) => {
      this.scoutQuery = e.target.value || '';
      refreshScoutTable();
    });
    container.querySelector('[data-scout-nation="1"]')?.addEventListener('change', (e) => {
      audioHaptics.playClick();
      this.scoutNation = e.target.value;
      refreshScoutTable();
    });
    container.querySelector('[data-scout-tier="1"]')?.addEventListener('change', (e) => {
      audioHaptics.playClick();
      this.scoutTier = e.target.value;
      refreshScoutTable();
    });
    container.querySelector('[data-scout-sort="1"]')?.addEventListener('change', (e) => {
      audioHaptics.playClick();
      this.scoutSort = e.target.value;
      refreshScoutTable();
    });

    // Hall of Fame mode & sort controls
    container.querySelectorAll('[data-hof-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.hofMode = btn.getAttribute('data-hof-mode');
        this.render(container, state);
      });
    });
    container.querySelector('[data-hof-sort="1"]')?.addEventListener('change', (e) => {
      audioHaptics.playClick();
      this.hofSort = e.target.value;
      this.render(container, state);
    });

    // News filter
    container.querySelectorAll('[data-news-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.newsFilter = btn.getAttribute('data-news-type');
        this.render(container, state);
      });
    });

    container.querySelectorAll('[data-world-race-result]').forEach((el) => {
      el.addEventListener('click', () => {
        audioHaptics.playClick();
        this.callbacks.onOpenRaceResults?.(el.getAttribute('data-world-race-result'));
      });
    });

    // Row click -> Fog-of-War Rival Inspector Modal
    this._wireRowInspectors(container, container, state, athleteMap);
  }
}
