/**
 * alpine-sim — Step 4B.5: Mobile Venue (106 Venues / 246 Courses)
 * & Real Oct 1, 2026 Roster (5,000 Skiers) Picker Controller.
 */
import {
  PRESET_ATHLETE_IDS,
  createPresetAthlete,
  queryCourses,
  loadVenue,
  loadRosterIndex,
  getRosterAthleteById,
  buildRosterRaceField,
} from '../engine/index.js';

const $ = (id) => document.getElementById(id);

function esc(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function norm(str) {
  return String(str ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function courseKey(c) {
  return `${c.venueId}::${c.id}`;
}

function fmtSurface(s) {
  return String(s || 'packed').replaceAll('_', ' ');
}

function fmtPts(p) {
  if (p === null || p === undefined || Number(p) >= 900) return '—';
  return Number(p).toFixed(2);
}

function fmtNature(n) {
  if (!n) return 'Balanced';
  return String(n)
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function tierBadgeClass(tier) {
  const t = String(tier || '').toLowerCase();
  if (t === 'wc') return 'tier-wc';
  if (t === 'coc' || t === 'ec') return 'tier-coc';
  if (t === 'fis') return 'tier-fis';
  return 'tier-enl';
}

function tierLabel(tier) {
  const t = String(tier || '').toLowerCase();
  if (t === 'wc') return 'WC';
  if (t === 'ec' || t === 'coc') return 'COC';
  if (t === 'fis') return 'FIS';
  return 'ENL';
}

function rosterAllowedTiers(raceTier) {
  if (raceTier === 'WC') return new Set(['wc', 'ec']);
  if (raceTier === 'COC') return new Set(['ec', 'fis']);
  if (raceTier === 'FIS') return new Set(['fis', 'entry']);
  return new Set(['entry']);
}

export class PickerController {
  constructor({ onConfigChanged = null } = {}) {
    this.onConfigChanged = onConfigChanged;
    this.gender = 'M';
    this.rosterMode = 'real'; // 'real' | 'preset'
    this.allCourses = [];
    this.filteredCourses = [];
    this.selectedCourseKey = 'soelden::rettenbach_gs';

    this.rosterIndex = [];
    this.filteredAthletes = [];
    this.selectedRealId = null;
    this.ready = false;
  }

  async init() {
    this.bindEvents();
    const [courses, rosterIndex] = await Promise.all([
      queryCourses({}),
      loadRosterIndex('./data/roster'),
    ]);

    this.allCourses = courses;
    this.rosterIndex = rosterIndex;
    this.ready = true;

    this.refreshCourses({ keepSelection: true });
    this.refreshRoster({ keepSelection: false });
  }

  bindEvents() {
    $('wkGenderM')?.addEventListener('click', () => this.setGender('M'));
    $('wkGenderW')?.addEventListener('click', () => this.setGender('W'));

    $('wkRosterModeReal')?.addEventListener('click', () => this.setRosterMode('real'));
    $('wkRosterModePreset')?.addEventListener('click', () => this.setRosterMode('preset'));

    $('wkTierSelect')?.addEventListener('change', () => {
      this.refreshCourses({ keepSelection: true });
      this.refreshRoster({ keepSelection: false });
      this.notifyChanged('tier');
    });

    $('wkVenueTierFilter')?.addEventListener('change', () => {
      this.refreshCourses({ keepSelection: true });
    });

    $('wkCircuitFilter')?.addEventListener('change', () => {
      this.refreshCourses({ keepSelection: true });
    });

    $('wkDiscFilter')?.addEventListener('change', () => {
      this.refreshCourses({ keepSelection: true });
      this.refreshRoster({ keepSelection: true });
    });

    $('wkVenueSearch')?.addEventListener('input', () => {
      this.refreshCourses({ keepSelection: true });
    });

    $('wkCourseSelect')?.addEventListener('change', (e) => {
      this.selectedCourseKey = e.target.value;
      this.renderCourseMeta();
      this.refreshRoster({ keepSelection: true });
      this.notifyChanged('course');
    });

    $('wkRosterSearch')?.addEventListener('input', () => {
      this.refreshRoster({ keepSelection: true });
    });

    $('wkRealAthleteSelect')?.addEventListener('change', (e) => {
      this.selectedRealId = e.target.value;
      this.renderAthletePreview();
      this.notifyChanged('athlete');
    });

    $('wkPresetSelect')?.addEventListener('change', () => this.notifyChanged('athlete'));
  }

  notifyChanged(reason) {
    if (this.ready && typeof this.onConfigChanged === 'function') {
      this.onConfigChanged(reason);
    }
  }

  setGender(g) {
    const next = g === 'W' ? 'W' : 'M';
    if (this.gender === next) return;
    this.gender = next;
    $('wkGenderM')?.classList.toggle('active', next === 'M');
    $('wkGenderW')?.classList.toggle('active', next === 'W');
    this.refreshCourses({ keepSelection: true });
    this.refreshRoster({ keepSelection: false });
    this.notifyChanged('gender');
  }

  setRosterMode(mode) {
    const next = mode === 'preset' ? 'preset' : 'real';
    this.rosterMode = next;
    $('wkRosterModeReal')?.classList.toggle('active', next === 'real');
    $('wkRosterModePreset')?.classList.toggle('active', next === 'preset');
    $('wkRealPickerWrap')?.classList.toggle('hidden', next !== 'real');
    $('wkPresetPickerWrap')?.classList.toggle('hidden', next !== 'preset');
    this.notifyChanged('rosterMode');
  }

  getRaceTier() {
    return $('wkTierSelect')?.value || 'WC';
  }

  getSelectedCourse() {
    return (
      this.filteredCourses.find((c) => courseKey(c) === this.selectedCourseKey) ||
      this.filteredCourses[0] ||
      this.allCourses[0] ||
      null
    );
  }

  refreshCourses({ keepSelection = true } = {}) {
    const raceTier = this.getRaceTier();
    const venueTierMode = $('wkVenueTierFilter')?.value || 'MATCH';
    const circuit = $('wkCircuitFilter')?.value || 'ALL';
    const disc = $('wkDiscFilter')?.value || 'ALL';
    const q = norm($('wkVenueSearch')?.value || '');

    const wantedTier = venueTierMode === 'MATCH' ? raceTier : venueTierMode;

    const list = this.allCourses.filter((c) => {
      const cg = String(c.gender || 'X').toUpperCase();
      if (cg !== 'X' && cg !== this.gender) return false;
      if (wantedTier !== 'ALL' && String(c.tier).toUpperCase() !== wantedTier) return false;
      if (circuit !== 'ALL' && String(c.circuit).toUpperCase() !== circuit) return false;
      if (disc !== 'ALL' && String(c.discipline).toUpperCase() !== disc) return false;
      if (q) {
        const hay = norm(`${c.venueName} ${c.name} ${c.country} ${c.region} ${c.circuit} ${c.discipline}`);
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    this.filteredCourses = list;
    const countEl = $('wkCourseCount');
    if (countEl) {
      countEl.textContent = `${list.length} / ${this.allCourses.length} courses`;
    }

    const sel = $('wkCourseSelect');
    if (!sel) return;

    if (list.length === 0) {
      sel.innerHTML = `<option value="">No matching courses — relax filters</option>`;
      this.renderCourseMeta();
      return;
    }

    const prevKey = keepSelection ? this.selectedCourseKey : null;
    const hasPrev = prevKey && list.some((c) => courseKey(c) === prevKey);
    const chosen = hasPrev
      ? list.find((c) => courseKey(c) === prevKey)
      : list.find((c) => courseKey(c) === 'soelden::rettenbach_gs') || list[0];

    this.selectedCourseKey = courseKey(chosen);

    sel.innerHTML = list
      .map((c) => {
        const k = courseKey(c);
        const nightTag = c.nightRace ? ' 🌙' : '';
        const hostTag = c.isOlympicHost ? ' 🏅' : c.isWscHost ? ' 🏆' : '';
        const label = `[${c.tier}/${c.discipline}] ${c.venueName} — ${c.name} (${c.country} · ${c.verticalDropM}m)${nightTag}${hostTag}`;
        return `<option value="${esc(k)}"${k === this.selectedCourseKey ? ' selected' : ''}>${esc(label)}</option>`;
      })
      .join('');

    this.renderCourseMeta();
  }

  renderCourseMeta() {
    const el = $('wkCourseMeta');
    if (!el) return;
    const c = this.getSelectedCourse();
    if (!c) {
      el.innerHTML = `<span class="note-muted">No course selected. Clear search or switch Venue Tier to "All 106 Venues".</span>`;
      return;
    }

    const badges = [
      `<span class="wk-badge ${tierBadgeClass(c.tier)}">${esc(c.tier)} · ${esc(c.circuit)}</span>`,
      `<span class="wk-badge">${esc(c.discipline)}</span>`,
      `<span class="wk-badge">${esc(c.country)}</span>`,
    ];
    if (c.nightRace) badges.push(`<span class="wk-badge special-night">🌙 Night</span>`);
    if (c.isOlympicHost) {
      const yrs = (c.olympicYears || []).join('/');
      badges.push(`<span class="wk-badge special-gold">🏅 OWG${yrs ? ' ' + esc(yrs) : ''}</span>`);
    }
    if (c.isWscHost) {
      const yrs = (c.wscYears || []).slice(-2).join('/');
      badges.push(`<span class="wk-badge special-gold">🏆 WSC${yrs ? ' ' + esc(yrs) : ''}</span>`);
    }

    el.innerHTML = `
      <div class="wk-badge-row">${badges.join('')}</div>
      <div><b>${esc(c.venueName)}</b> · ${esc(c.region)} — Drop <b>${c.verticalDropM}m</b> · Len <b>${c.lengthM}m</b> · Max <b>${Number(c.maxPitchDeg || 0).toFixed(1)}°</b> · ${esc(fmtSurface(c.defaultSurface))}</div>
    `;
  }

  refreshRoster({ keepSelection = true } = {}) {
    const course = this.getSelectedCourse();
    const disc = course?.discipline || ($('wkDiscFilter')?.value !== 'ALL' ? $('wkDiscFilter')?.value : 'GS');
    const raceTier = this.getRaceTier();
    const q = norm($('wkRosterSearch')?.value || '');
    const allowed = rosterAllowedTiers(raceTier);

    let list = this.rosterIndex.filter((row) => row.g === this.gender);

    if (q) {
      list = list.filter((row) => {
        const hay = norm(`${row.name} ${row.nat} ${row.fisCode}`);
        return hay.includes(q);
      });
    } else {
      const tierFiltered = list.filter((row) => allowed.has(row.tier) && (row.pts?.[disc] ?? 990) < 900);
      if (tierFiltered.length > 0) list = tierFiltered;
    }

    list = list.slice().sort((a, b) => {
      if (raceTier === 'WC') {
        const wa = a.wcsl?.[disc] ?? 0;
        const wb = b.wcsl?.[disc] ?? 0;
        if (wa !== wb) return wb - wa;
      }
      const pa = a.pts?.[disc] ?? 990;
      const pb = b.pts?.[disc] ?? 990;
      if (pa !== pb) return pa - pb;
      return (b.ovr?.[disc] ?? 0) - (a.ovr?.[disc] ?? 0);
    });

    const capped = list.slice(0, 120);
    this.filteredAthletes = capped;

    const sel = $('wkRealAthleteSelect');
    if (!sel) return;

    if (capped.length === 0) {
      sel.innerHTML = `<option value="">No matching skiers</option>`;
      this.selectedRealId = null;
      this.renderAthletePreview();
      return;
    }

    const keepOk = keepSelection && this.selectedRealId && capped.some((r) => r.id === this.selectedRealId);
    this.selectedRealId = keepOk ? this.selectedRealId : capped[0].id;

    sel.innerHTML = capped
      .map((r) => {
        const pts = fmtPts(r.pts?.[disc]);
        const wcsl = r.wcsl?.[disc] ? ` · WCSL ${r.wcsl[disc]}` : '';
        const ovr = r.ovr?.[disc] ?? '—';
        const label = `${r.name} (${r.nat} · ${tierLabel(r.tier)} · OVR ${ovr} · ${disc} ${pts} pts${wcsl})`;
        return `<option value="${esc(r.id)}"${r.id === this.selectedRealId ? ' selected' : ''}>${esc(label)}</option>`;
      })
      .join('');

    this.renderAthletePreview();
  }

  renderAthletePreview() {
    const el = $('wkAthletePreview');
    if (!el) return;
    const row = this.filteredAthletes.find((r) => r.id === this.selectedRealId) || this.filteredAthletes[0];
    if (!row) {
      el.innerHTML = `<span class="note-muted">No skier matched. Try clearing the search box.</span>`;
      return;
    }

    const disc = this.getSelectedCourse()?.discipline || 'GS';
    const pts = fmtPts(row.pts?.[disc]);
    const wcsl = row.wcsl?.[disc] ?? 0;
    const ovr = row.ovr?.[disc] ?? '—';

    el.innerHTML = `
      <div class="wk-athlete-top">
        <span class="wk-athlete-name">${esc(row.name)} (${esc(row.nat)})</span>
        <div class="wk-badge-row">
          <span class="wk-badge ${tierBadgeClass(row.tier)}">${tierLabel(row.tier)}</span>
          <span class="wk-badge">${esc(fmtNature(row.natr))}</span>
        </div>
      </div>
      <div class="wk-athlete-stats">
        <span>Age <b>${row.age}</b></span>
        <span>${esc(disc)} OVR <b>${ovr}</b></span>
        <span>${esc(disc)} FIS <b>${pts}</b></span>
        <span>WCSL <b>${wcsl}</b></span>
        <span>FIS# <b>${esc(row.fisCode)}</b></span>
      </div>
    `;
  }

  async resolveRaceConfig() {
    const course = this.getSelectedCourse();
    if (!course) {
      throw new Error('Select a valid venue & course first.');
    }

    const tier = this.getRaceTier();
    const fieldSize = Number($('wkFieldSize')?.value || 60);
    const weatherPreset = $('wkWeatherSelect')?.value || null;
    const seed = ($('wkSeedInput')?.value || 'fis-2026').trim() || 'fis-2026';
    const skipJuryCancel = Boolean($('wkNoCancel')?.checked);
    const playerUnderdog = Boolean($('wkUnderdog')?.checked);
    const discipline = course.discipline;

    const [venueJson, player] = await Promise.all([
      loadVenue(course.venueId),
      this.resolvePlayerAthlete({ discipline, tier, playerUnderdog }),
    ]);

    const athletes = await buildRosterRaceField({
      gender: this.gender,
      discipline,
      raceTier: tier,
      fieldSize,
      playerAthlete: player,
      baseUrl: './data/roster',
    });

    return {
      venueJson,
      courseMeta: course,
      courseId: course.id,
      discipline,
      tier,
      gender: this.gender,
      isNightRace: Boolean(course.nightRace),
      athletes,
      player,
      fieldSize: athletes.length,
      weatherPreset,
      seed,
      skipJuryCancel,
    };
  }

  async resolvePlayerAthlete({ discipline, tier, playerUnderdog }) {
    let player = null;

    if (this.rosterMode === 'real' && this.selectedRealId) {
      const full = await getRosterAthleteById(this.selectedRealId, {
        gender: this.gender,
        baseUrl: './data/roster',
      });
      if (full) {
        player = structuredClone(full);
      }
    }

    if (!player) {
      const presetId = $('wkPresetSelect')?.value || PRESET_ATHLETE_IDS[0];
      player = createPresetAthlete(presetId);
      player.gender = this.gender;
      const customName = ($('wkCustomNameInput')?.value || '').trim();
      if (customName) player.name = customName;
      if (!playerUnderdog && tier === 'WC' && (player.fis?.wcslPoints?.[discipline] ?? 0) === 0) {
        player.fis.wcslPoints[discipline] = 180;
        player.fis.points[discipline] = Math.min(player.fis.points?.[discipline] ?? 12, 9.5);
      }
    }

    if (playerUnderdog) {
      player.fis.wcslPoints[discipline] = 0;
      player.fis.points[discipline] =
        tier === 'WC' ? 28.5 : tier === 'COC' ? 48.0 : tier === 'FIS' ? 88.0 : 165.0;
    }

    return player;
  }
}
