/**
 * alpine-sim — 2026–27 Audi FIS / Longines Broadcast Overlay Renderer
 * Pure Vanilla ES Module • Zero External Dependencies • 60–120 fps rAF Safe
 *
 * Implements all 7 broadcast states + translucent top-right control drawer +
 * Start-House Pre-Run Tactics modal for the player's own bib.
 */

// --- Complete FIS / IOC 3-Letter Code -> ISO-2 Mapping (www/assets/flags/{iso2}.svg) ---
const IOC_TO_ISO2 = Object.freeze({
  ALB: 'al', AND: 'ad', ARG: 'ar', ARM: 'am', AUS: 'au', AUT: 'at', AZE: 'az',
  BEL: 'be', BIH: 'ba', BLR: 'by', BOL: 'bo', BRA: 'br', BUL: 'bg', CAN: 'ca',
  CHI: 'cl', CHN: 'cn', COL: 'co', CRO: 'hr', CYP: 'cy', CZE: 'cz', DEN: 'dk',
  ECU: 'ec', ERI: 'er', ESP: 'es', EST: 'ee', FIN: 'fi', FRA: 'fr', GBR: 'gb',
  GEO: 'ge', GER: 'de', GHA: 'gh', GRE: 'gr', HAI: 'ht', HKG: 'hk', HUN: 'hu',
  IND: 'in', IRI: 'ir', IRL: 'ie', ISL: 'is', ISR: 'il', ITA: 'it', JAM: 'jm',
  JPN: 'jp', KAZ: 'kz', KEN: 'ke', KGZ: 'kg', KOR: 'kr', KOS: 'xk', KSA: 'sa',
  LAT: 'lv', LBN: 'lb', LIE: 'li', LTU: 'lt', LUX: 'lu', MAD: 'mg', MAR: 'ma',
  MAS: 'my', MDA: 'md', MEX: 'mx', MGL: 'mn', MKD: 'mk', MLT: 'mt', MNE: 'me',
  MON: 'mc', NED: 'nl', NOR: 'no', NZL: 'nz', PAK: 'pk', PER: 'pe', PHI: 'ph',
  POL: 'pl', POR: 'pt', PUR: 'pr', ROU: 'ro', RSA: 'za', RUS: 'ru', SGP: 'sg',
  SLO: 'si', SMR: 'sm', SRB: 'rs', SUI: 'ch', SVK: 'sk', SWE: 'se', THA: 'th',
  TLS: 'tl', TPE: 'tw', TTO: 'tt', TUR: 'tr', UKR: 'ua', USA: 'us', UZB: 'uz',
  VEN: 've',
});

const TIER_LOCKUPS = Object.freeze({
  WC:  { eyebrowHtml: '<span class="fis-tour-brand-audi">Audi</span> <span>FIS</span>', title: 'SKI WORLD CUP' },
  WSC: { eyebrowHtml: '<span>FIS</span>', title: 'ALPINE WORLD SKI CHAMPIONSHIPS' },
  OWG: { eyebrowHtml: '<span>OLYMPIC</span>', title: 'WINTER GAMES' },
  COC: { eyebrowHtml: '<span>FIS</span>', title: 'CONTINENTAL CUP' },
  FIS: { eyebrowHtml: '<span>FIS</span>', title: 'ALPINE SKIING' },
  ENL: { eyebrowHtml: '<span>FIS</span>', title: 'ALPINE SKIING' },
});

const DISCIPLINE_LABELS = Object.freeze({
  DH: 'DOWNHILL',
  SG: 'SUPER-G',
  GS: 'GIANT SLALOM',
  SL: 'SLALOM',
});

const SPEED_DISCIPLINES = new Set(['DH', 'SG']);

// --- Formatting & Broadcast Data Helpers ---

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function isSpeedDiscipline(discipline) {
  return SPEED_DISCIPLINES.has(String(discipline || '').toUpperCase());
}

export function splitAthleteName(fullName, firstName, lastName) {
  if (firstName && lastName) {
    return { first: String(firstName).trim(), last: String(lastName).trim() };
  }
  const raw = String(fullName || '').trim();
  if (!raw) return { first: '', last: '' };
  const parts = raw.split(/\s+/);
  if (parts.length === 1) return { first: '', last: parts[0] };
  return { first: parts[0], last: parts.slice(1).join(' ') };
}

/**
 * Deterministic FIS narrow-column surname truncation:
 * Max 9 chars total including trailing period (e.g. WEIDLE-W., SWENN LA., MONDINEL.).
 */
export function truncateSurname(surname) {
  const upper = String(surname || '').trim().toUpperCase();
  if (upper.length <= 9) return upper;
  return `${upper.slice(0, 8).trimEnd()}.`;
}

/** Running clock: 1 decimal (tenths) — e.g., 0.0, 58.1, 1:16.8 */
export function formatRunningTime(sec) {
  const val = Math.max(0, Number(sec) || 0);
  const rounded = Math.floor(val * 10) / 10;
  if (rounded >= 60) {
    const mins = Math.floor(rounded / 60);
    const rem = (rounded - mins * 60).toFixed(1).padStart(4, '0');
    return `${mins}:${rem}`;
  }
  return rounded.toFixed(1);
}

/** Official / target / frozen split time: 2 decimals (hundredths) — e.g., 49.03, 1:16.84 */
export function formatOfficialTime(sec) {
  const val = Math.max(0, Number(sec) || 0);
  const rounded = Math.round(val * 100) / 100;
  if (rounded >= 60) {
    const mins = Math.floor(rounded / 60);
    const rem = (rounded - mins * 60).toFixed(2).padStart(5, '0');
    return `${mins}:${rem}`;
  }
  return rounded.toFixed(2);
}

/** Time delta: 2 decimals; <= 0.00 renders green (0.00 has no sign and renders green) */
export function formatTimeDelta(deltaSec) {
  const n = Math.round((Number(deltaSec) || 0) * 100) / 100;
  if (Math.abs(n) < 0.005) return '0.00';
  return `${n > 0 ? '+' : '-'}${Math.abs(n).toFixed(2)}`;
}

export function isDeltaAhead(deltaSec) {
  return Math.round((Number(deltaSec) || 0) * 100) / 100 <= 0;
}

/** Live Speed Trap: 1 decimal (`97.9`, `+6.6`, `-9.3`) */
export function formatLiveSpeed(kmh) {
  return (Number(kmh) || 0).toFixed(1);
}

export function formatSpeedDelta(deltaKmh) {
  const n = Math.round((Number(deltaKmh) || 0) * 10) / 10;
  if (Math.abs(n) < 0.05) return '0.0';
  return `${n > 0 ? '+' : '-'}${Math.abs(n).toFixed(1)}`;
}

/** Top Speed Top-3 Table: 2 decimals (`98.16`) */
export function formatTopSpeed(kmh) {
  return (Number(kmh) || 0).toFixed(2);
}

/**
 * Official FIS tie-skipping rank assignment:
 * Equal hundredth-rounded times share identical rank; next rank skips (e.g. 7, 7, 9).
 */
export function assignTieRanks(entries, timeKey = 'timeSec') {
  const sorted = [...entries].sort((a, b) => (a[timeKey] ?? 9e9) - (b[timeKey] ?? 9e9));
  let prevCentis = null;
  let prevRank = 0;
  return sorted.map((entry, idx) => {
    const centis = Math.round((Number(entry[timeKey]) || 0) * 100);
    const rank = centis === prevCentis ? prevRank : idx + 1;
    prevCentis = centis;
    prevRank = rank;
    return { ...entry, rank };
  });
}

function flagSrc(ioc, flagBasePath) {
  const iso2 = IOC_TO_ISO2[String(ioc || '').toUpperCase()] || 'xx';
  return `${flagBasePath}/${iso2}.svg`;
}

function renderFlagImg(ioc, flagBasePath, sizeClass = '') {
  const code = String(ioc || '').toUpperCase();
  return `<img class="fis-flag ${sizeClass}" src="${esc(flagSrc(code, flagBasePath))}" alt="${esc(code)}" loading="eager" decoding="async" />`;
}

function renderNatStack(ioc, flagBasePath) {
  const code = String(ioc || '').toUpperCase();
  return `
    <span class="fis-nat-stack">
      ${renderFlagImg(code, flagBasePath)}
      <span class="fis-nat-ioc">${esc(code)}</span>
    </span>
  `;
}

function renderTourLockup(tier) {
  const key = TIER_LOCKUPS[tier] ? tier : 'WC';
  const cfg = TIER_LOCKUPS[key];
  return `
    <div class="fis-tour-lockup">
      <div class="fis-tour-eyebrow">${cfg.eyebrowHtml}</div>
      <div class="fis-tour-title">${esc(cfg.title)}</div>
    </div>
  `;
}

function renderGlobeWatermark() {
  return `
    <svg class="fis-globe-watermark" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
      <circle cx="32" cy="32" r="28" />
      <ellipse cx="32" cy="32" rx="14" ry="28" />
      <line x1="4" y1="32" x2="60" y2="32" />
      <path d="M9 18 C20 23, 44 23, 55 18" />
      <path d="M9 46 C20 41, 44 41, 55 46" />
    </svg>
  `;
}

function renderLonginesPlate(extraClass = '') {
  return `<div class="fis-longines-plate ${extraClass}" data-role="longines">LONGINES</div>`;
}

/**
 * Run 2 Rank-Movement Chevron Glyphs (NOT solid triangles):
 * Gains: green upward chevron + count underneath
 * Drops: dark muted downward chevron + count underneath
 * Unchanged: sideways `<` chevron with no number
 */
function renderMovementChevron(rankDelta) {
  if (rankDelta === null || rankDelta === undefined) {
    return '<span class="fis-move-glyph"></span>';
  }
  const d = Number(rankDelta) || 0;
  if (d > 0) {
    return `
      <span class="fis-move-glyph fis-move-glyph--up" aria-label="Up ${d}">
        <svg width="10" height="6" viewBox="0 0 10 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square">
          <polyline points="1,5 5,1 9,5" />
        </svg>
        <span class="fis-move-num">${d}</span>
      </span>
    `;
  }
  if (d < 0) {
    const lost = Math.abs(d);
    return `
      <span class="fis-move-glyph fis-move-glyph--down" aria-label="Down ${lost}">
        <svg width="10" height="6" viewBox="0 0 10 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square">
          <polyline points="1,1 5,5 9,1" />
        </svg>
        <span class="fis-move-num">${lost}</span>
      </span>
    `;
  }
  return `
    <span class="fis-move-glyph fis-move-glyph--same" aria-label="Unchanged">
      <svg width="7" height="10" viewBox="0 0 7 10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square">
        <polyline points="5.5,1 1.5,5 5.5,9" />
      </svg>
    </span>
  `;
}

/** Small red discipline-leader racing-bib vest icon (white outline when on green P1 bar) */
function renderDisciplineLeaderVest(onGreenRow = false) {
  const stroke = onGreenRow ? '#FFFFFF' : 'rgba(10, 22, 40, 0.35)';
  return `
    <svg class="fis-leader-vest" viewBox="0 0 16 16" aria-label="Discipline Leader">
      <path d="M4.2 2 L6.1 2 C6.5 3.3 9.5 3.3 9.9 2 L11.8 2 L14 4.8 L12 6.3 L12 14 L4 14 L4 6.3 L2 4.8 Z"
            fill="#D91E2A" stroke="${stroke}" stroke-width="1.1" stroke-linejoin="miter" />
    </svg>
  `;
}

/** Semicircular Speed Trap Tachometer SVG (DH/SG ONLY) */
function renderTachometerSvg(speedKmh, deltaKmh) {
  const minKmh = 60;
  const maxKmh = 145;
  const pct = Math.max(0.06, Math.min(1, (speedKmh - minKmh) / (maxKmh - minKmh)));
  const r = 38;
  const cx = 48;
  const cy = 44;
  const arcLen = Math.PI * r;
  const dashOffset = arcLen * (1 - pct);
  const angle = Math.PI * (1 - pct);
  const tipX = cx + r * Math.cos(angle);
  const tipY = cy - r * Math.sin(angle);
  const tipColor = (Number(deltaKmh) || 0) >= 0 ? '#00B853' : '#E11D48';

  return `
    <svg class="fis-tacho-svg" viewBox="0 0 96 52" aria-hidden="true">
      <path d="M 10 44 A 38 38 0 0 1 86 44" fill="none" stroke="rgba(10,22,40,0.16)" stroke-width="6" />
      <path d="M 10 44 A 38 38 0 0 1 86 44" fill="none" stroke="#0E1C36" stroke-width="6"
            stroke-dasharray="${arcLen.toFixed(2)}" stroke-dashoffset="${dashOffset.toFixed(2)}" />
      <circle cx="${tipX.toFixed(1)}" cy="${tipY.toFixed(1)}" r="4.2" fill="${tipColor}" stroke="#FFFFFF" stroke-width="1.4" />
    </svg>
  `;
}

// ============================================================================
// MAIN BROADCAST OVERLAY CONTROLLER
// ============================================================================

export class BroadcastOverlay {
  /**
   * @param {HTMLElement} mountEl - Container element (usually document.body or #broadcast-root)
   * @param {object} [options]
   * @param {string} [options.flagBasePath='assets/flags']
   * @param {object} [options.callbacks] - Drawer & tactics callbacks
   */
  constructor(mountEl, options = {}) {
    this.mountEl = mountEl;
    this.flagBasePath = (options.flagBasePath || 'assets/flags').replace(/\/$/, '');
    this.callbacks = options.callbacks || {};

    this.race = null;
    this.state = 'IDLE';
    this.simSpeed = 1;
    this.paused = false;
    this.camMode = 'follow';
    this.audioMuted = false;

    // Active run cached references (zero DOM thrashing at 60–120 fps)
    this._activeRunData = null;
    this._liveRefs = null;
    this._splineNodes = [];
    this._splitFreezeTimer = null;
    this._speedTrapTimer = null;
    this._eventPillTimer = null;
    this._finishStandingsTimer = null;
    this._resultsPage = 0;
    this._resultsCache = null;

    this._buildRoot();
  }

  _buildRoot() {
    this.root = document.createElement('div');
    this.root.className = 'fis-broadcast-root';
    this.root.dataset.tier = 'WC';

    this.stageEl = document.createElement('div');
    this.stageEl.className = 'fis-broadcast-stage';

    this.tacticsEl = document.createElement('div');
    this.tacticsEl.className = 'fis-tactics-host';

    const _ctorOpts = arguments[1] || {};
    this.showVenueSwitcher = _ctorOpts.showVenueSwitcher !== undefined
      ? Boolean(_ctorOpts.showVenueSwitcher)
      : (_ctorOpts.standalone !== undefined ? Boolean(_ctorOpts.standalone) : Boolean(this.callbacks?.onSwitchVenue));
    this._exitArmed = false;
    this._exitArmTimer = null;
    this._outsideClickHandler = null;

    this.drawerEl = document.createElement('div');
    this.drawerEl.className = 'fis-drawer-shell';
    this.drawerEl.innerHTML = this._buildDrawerHtml();

    this.root.appendChild(this.stageEl);
    this.root.appendChild(this.tacticsEl);
    this.root.appendChild(this.drawerEl);
    this.mountEl.appendChild(this.root);

    this._bindDrawerEvents();
  }

  destroy() {
    this._clearAllTimers();
    this.cancelPlayerTactics?.();
    clearTimeout(this._exitArmTimer);
    if (this._outsideClickHandler) {
      document.removeEventListener('click', this._outsideClickHandler);
      this._outsideClickHandler = null;
    }
    if (this.root && this.root.parentNode) {
      this.root.parentNode.removeChild(this.root);
    }
  }

  _clearAllTimers() {
    clearTimeout(this._splitFreezeTimer);
    clearTimeout(this._speedTrapTimer);
    clearTimeout(this._eventPillTimer);
    clearTimeout(this._finishStandingsTimer);
    this._splitFreezeTimer = null;
    this._speedTrapTimer = null;
    this._eventPillTimer = null;
    this._finishStandingsTimer = null;
  }

  // --- Race Context Setup ---

  setRaceContext(race) {
    this.race = {
      sex: 'WOMEN\'S',
      discipline: 'SG',
      tier: 'WC',
      runNumber: 1,
      venueName: '',
      courseName: '',
      country: '',
      countryName: '',
      date: '',
      startElevationM: 0,
      finishElevationM: 0,
      verticalDropM: 0,
      courseLengthM: 0,
      gatesCount: 0,
      turningGates: 0,
      gradients: { max: 0, min: 0, avg: 0 },
      setter: { name: '', country: '' },
      landmarks: [],
      weather: { startTempC: 0, finishTempC: 0 },
      ...race,
    };
    this.root.dataset.tier = String(this.race.tier || 'WC').toUpperCase();
  }

  _eventTitleLine() {
    const sex = String(this.race?.sex || '').toUpperCase();
    const disc = DISCIPLINE_LABELS[String(this.race?.discipline || '').toUpperCase()] || this.race?.discipline || '';
    return `${sex} ${disc}`.trim();
  }

  _isTechRun1() {
    return !isSpeedDiscipline(this.race?.discipline) && Number(this.race?.runNumber) === 1;
  }

  _isTechRun2() {
    return !isSpeedDiscipline(this.race?.discipline) && Number(this.race?.runNumber) === 2;
  }

  // ==========================================================================
  // STATE 1: RACE INTRO SLATE (Left-Edge Frosted Column, ~25-33% Width)
  // ==========================================================================

  showIntroSlate() {
    this._clearAllTimers();
    this.state = 'INTRO';
    const r = this.race;
    const discLabel = DISCIPLINE_LABELS[String(r.discipline).toUpperCase()] || r.discipline;
    const isRun2 = this._isTechRun2();
    const isRun1 = this._isTechRun1();

    // Speed & Run 1 show FIS + www.fis-app.com footer; Run 2 omits footer & extra timing lockup
    const runLineHtml = isRun1
      ? '<div class="fis-intro-run-label">RUN 1</div>'
      : isRun2
        ? '<div class="fis-intro-run-label">RUN 2</div>'
        : '';

    const footerHtml = !isRun2
      ? `<div class="fis-intro-footer"><span>FIS</span><span class="fis-intro-footer-url">www.fis-app.com</span></div>`
      : '<div></div>';

    this.stageEl.innerHTML = `
      <aside class="fis-left-column fis-glass fis-glass--tall-edges fis-anim-left">
        ${renderGlobeWatermark()}
        <div>${renderTourLockup(r.tier)}</div>
        <div class="fis-intro-body">
          <div>
            <div class="fis-intro-sex">${esc(r.sex)}</div>
            <div class="fis-intro-disc">${esc(discLabel)}</div>
            ${isRun1 ? runLineHtml : ''}
          </div>
          <div class="fis-intro-venue-block">
            <div class="fis-intro-venue-row">
              ${renderFlagImg(r.country, this.flagBasePath)}
              <span class="fis-intro-venue">${esc(r.venueName)}</span>
            </div>
            <div class="fis-intro-country">${esc(r.countryName || r.country)}</div>
            ${isRun2 ? runLineHtml : ''}
            <div class="fis-intro-date">${esc(r.date)}</div>
          </div>
        </div>
        ${footerHtml}
      </aside>
    `;
  }

  // ==========================================================================
  // STATE 2A: COURSE PROFILE SLATE (Left-Edge Frosted Column)
  // ==========================================================================

  showCourseProfile() {
    this._clearAllTimers();
    this.state = 'COURSE_PROFILE';
    const r = this.race;
    const landmarks = (r.landmarks || []).slice(0, 7);

    this.stageEl.innerHTML = `
      <aside class="fis-left-column fis-glass fis-glass--tall-edges fis-anim-left">
        ${renderGlobeWatermark()}
        <div>
          ${renderTourLockup(r.tier)}
          <div class="fis-course-head">
            <div class="fis-course-name">${esc(r.courseName || r.venueName)}</div>
            <div class="fis-course-loc">
              ${renderFlagImg(r.country, this.flagBasePath, 'fis-flag--sm')}
              <span>${esc(r.venueName)} ${esc(r.country)}</span>
            </div>
          </div>
          <div class="fis-elev-band">
            <span class="fis-elev-tag">START</span>
            <span class="fis-elev-vals fis-num">
              <span>${Math.round(r.startElevationM)}m</span>
              <span>${Math.round(r.weather?.startTempC ?? 0)}°C</span>
            </span>
          </div>
        </div>

        <ol class="fis-landmarks-list">
          ${landmarks.map((lm, i) => `
            <li>
              <span class="fis-landmark-idx">${i + 1}.</span>
              <span>${esc(typeof lm === 'string' ? lm : lm.name)}</span>
            </li>
          `).join('')}
        </ol>

        <div class="fis-elev-band">
          <span class="fis-elev-tag">FINISH</span>
          <span class="fis-elev-vals fis-num">
            <span>${Math.round(r.finishElevationM)}m</span>
            <span>${Math.round(r.weather?.finishTempC ?? 0)}°C</span>
          </span>
        </div>
      </aside>
    `;
  }

  // ==========================================================================
  // STATE 2B: COURSE TECH SPECS SLATE (Left-Edge Frosted Column)
  // ==========================================================================

  showCourseTechSpecs() {
    this._clearAllTimers();
    this.state = 'COURSE_SPECS';
    const r = this.race;
    const g = r.gradients || {};
    const setter = r.setter || {};

    this.stageEl.innerHTML = `
      <aside class="fis-left-column fis-glass fis-glass--tall-edges fis-anim-left">
        ${renderGlobeWatermark()}
        <div>
          ${renderTourLockup(r.tier)}
          <div class="fis-course-head">
            <div class="fis-course-name">${esc(r.courseName || r.venueName)}</div>
            <div class="fis-course-loc">
              ${renderFlagImg(r.country, this.flagBasePath, 'fis-flag--sm')}
              <span>${esc(r.venueName)} ${esc(r.country)}</span>
            </div>
          </div>
          <div class="fis-elev-band">
            <span class="fis-elev-tag">START</span>
            <span class="fis-elev-vals fis-num">
              <span>${Math.round(r.startElevationM)}m</span>
              <span>${Math.round(r.weather?.startTempC ?? 0)}°C</span>
            </span>
          </div>
        </div>

        <div class="fis-specs-body">
          <div class="fis-spec-row">
            <span class="fis-spec-label">COURSE SETTER</span>
            <span class="fis-spec-val">
              ${setter.country ? renderFlagImg(setter.country, this.flagBasePath, 'fis-flag--sm') : ''}
              <span>${esc(setter.name || 'FIS TECHNICAL')}</span>
            </span>
          </div>

          <div class="fis-spec-grid-2">
            <div class="fis-spec-row">
              <span class="fis-spec-label">GATES / TURNING</span>
              <span class="fis-spec-val fis-num">${r.gatesCount}/${r.turningGates}</span>
            </div>
            <div class="fis-spec-row">
              <span class="fis-spec-label">VERTICAL DROP</span>
              <span class="fis-spec-val fis-num">${Math.round(r.verticalDropM)}m</span>
            </div>
          </div>

          <div class="fis-spec-row">
            <span class="fis-spec-label">COURSE LENGTH</span>
            <span class="fis-spec-val fis-num">${Math.round(r.courseLengthM)}m</span>
          </div>

          <div class="fis-spec-row">
            <span class="fis-spec-label">GRADIENTS</span>
            <div class="fis-spec-gradients">
              <div class="fis-spec-grad-cell">
                <span class="fis-spec-label">MAX.</span>
                <span class="fis-spec-val fis-num">${Math.round(g.max ?? 0)}%</span>
              </div>
              <div class="fis-spec-grad-cell">
                <span class="fis-spec-label">MIN.</span>
                <span class="fis-spec-val fis-num">${Math.round(g.min ?? 0)}%</span>
              </div>
              <div class="fis-spec-grad-cell">
                <span class="fis-spec-label">AVG.</span>
                <span class="fis-spec-val fis-num">${Math.round(g.avg ?? 0)}%</span>
              </div>
            </div>
          </div>
        </div>

        <div class="fis-elev-band">
          <span class="fis-elev-tag">FINISH</span>
          <span class="fis-elev-vals fis-num">
            <span>${Math.round(r.finishElevationM)}m</span>
            <span>${Math.round(r.weather?.finishTempC ?? 0)}°C</span>
          </span>
        </div>
      </aside>
    `;
  }

  // ==========================================================================
  // STATE 3: BETWEEN-BIBS (SINGLE STACKED LEFT COLUMN)
  // ==========================================================================

  /**
   * @param {object} payload
   * @param {Array}  payload.standings - Sorted finishers [{ name, country, timeSec, deltaSec, rank }]
   * @param {object} payload.nextUp    - Upcoming skier { name, country, age, starts, victories, winRatio }
   */
  showBetweenBibs({ standings = [], nextUp }) {
    this._clearAllTimers();
    this.state = 'BETWEEN_BIBS';
    const r = this.race;
    const top3 = assignTieRanks(standings, 'timeSec').slice(0, 3);
    const leaderTime = top3[0]?.timeSec ?? 0;

    // Header grammar: Speed = STANDINGS | TOP 3; Tech Run 1 = STANDINGS/RUN 1 (no TOP 3); Tech Run 2 = STANDINGS | TOP 3
    const headerLeft = this._isTechRun1() ? 'STANDINGS/RUN 1' : 'STANDINGS';
    const headerRight = this._isTechRun1() ? '' : 'TOP 3';

    const nextName = splitAthleteName(nextUp?.name, nextUp?.firstName, nextUp?.lastName);
    const winRatioStr = typeof nextUp?.winRatio === 'number'
      ? `${nextUp.winRatio.toFixed(1)}%`
      : esc(nextUp?.winRatio ?? '0.0%');

    const rowsHtml = top3.length
      ? top3.map((row, i) => {
          const { last } = splitAthleteName(row.name, row.firstName, row.lastName);
          const timeText = i === 0
            ? formatOfficialTime(row.timeSec)
            : `+${(row.timeSec - leaderTime).toFixed(2)}`;
          return `
            <div class="fis-compact-row ${row.rank === 1 ? 'fis-compact-row--p1' : ''}">
              <span class="fis-compact-rank">${row.rank}</span>
              ${renderFlagImg(row.country, this.flagBasePath, 'fis-flag--sm')}
              <span class="fis-compact-name">${esc(truncateSurname(last))}</span>
              <span class="fis-compact-time fis-num">${esc(timeText)}</span>
            </div>
          `;
        }).join('')
      : '<div class="fis-spec-label" style="padding:8px 2px;">FIRST STARTER ON COURSE</div>';

    this.stageEl.innerHTML = `
      <aside class="fis-between-col fis-glass fis-glass--tall-edges fis-anim-left">
        ${renderGlobeWatermark()}
        <div class="fis-between-top">
          ${renderTourLockup(r.tier)}
          <div class="fis-event-subline">${esc(this._eventTitleLine())}</div>
          <div class="fis-event-venue-line">
            ${renderFlagImg(r.country, this.flagBasePath, 'fis-flag--sm')}
            <span>${esc(r.venueName)} ${esc(r.country)}</span>
          </div>
          <div class="fis-standings-head">
            <span>${esc(headerLeft)}</span>
            ${headerRight ? `<span class="fis-standings-sub">${esc(headerRight)}</span>` : ''}
          </div>
          <div class="fis-compact-rows">${rowsHtml}</div>
        </div>

        <div class="fis-nextup-bar">NEXT UP</div>
        <div class="fis-nextup-body">
          <div class="fis-nextup-athlete">
            <div class="fis-name-stack">
              <span class="fis-name-first">${esc(nextName.first)}</span>
              <span class="fis-name-last">${esc(nextName.last)}</span>
            </div>
            <!-- NEXT UP shows flag ONLY (no IOC text) -->
            ${renderFlagImg(nextUp?.country, this.flagBasePath, 'fis-flag--lg')}
          </div>
          <div class="fis-stats-label">STATS</div>
          <div class="fis-stats-grid">
            <div class="fis-stat-cell">
              <span class="fis-stat-key">AGE</span>
              <span class="fis-stat-val">${esc(nextUp?.age ?? '—')}</span>
            </div>
            <div class="fis-stat-cell">
              <span class="fis-stat-key">STARTS</span>
              <span class="fis-stat-val">${esc(nextUp?.starts ?? 0)}</span>
            </div>
            <div class="fis-stat-cell">
              <span class="fis-stat-key">VICTORIES</span>
              <span class="fis-stat-val">${esc(nextUp?.victories ?? 0)}</span>
            </div>
            <div class="fis-stat-cell">
              <span class="fis-stat-key">WIN RATIO</span>
              <span class="fis-stat-val">${winRatioStr}</span>
            </div>
          </div>
        </div>
      </aside>
    `;
  }

  // ==========================================================================
  // STATE 4: START GATE LOWER-THIRD (NO LONGINES PLATE)
  // Speed/R1: Unboxed bib far left | Tech R2: Split bar + ADV AT START
  // ==========================================================================

  /**
   * @param {object} skier
   * @param {number} skier.bibNumber
   * @param {string} skier.name
   * @param {string} skier.country
   * @param {string[]} [skier.factoids]
   * @param {number} [skier.run1Rank]
   * @param {number} [skier.run1TimeSec]
   * @param {number} [skier.gapToRun1Leader]
   * @param {number|null} [skier.advAtStart] - Omit/null for first Run 2 starter
   * @param {boolean} [skier.hasClubhouseLeader]
   */
  showStartGate(skier) {
    this._clearAllTimers();
    this.state = 'START_GATE';
    const { first, last } = splitAthleteName(skier.name, skier.firstName, skier.lastName);
    const factoids = (skier.factoids || []).slice(0, 2);

    if (this._isTechRun2()) {
      const showAdv = Boolean(skier.hasClubhouseLeader) && skier.advAtStart !== null && skier.advAtStart !== undefined;
      const advAhead = isDeltaAhead(skier.advAtStart);
      const r1GapText = formatTimeDelta(skier.gapToRun1Leader ?? 0);
      const startClockText = formatRunningTime(skier.run1TimeSec ?? 0);

      this.stageEl.innerHTML = `
        <div class="fis-start-gate-wrap fis-anim-bottom">
          <div class="fis-r2-start-left fis-glass">
            <div class="fis-r1-rank-badge">
              <span class="fis-r1-rank-tag">RUN 1</span>
              <span class="fis-r1-rank-num">${esc(skier.run1Rank ?? '—')}</span>
            </div>
            <div class="fis-start-main">
              <div class="fis-name-stack">
                <span class="fis-name-first">${esc(first)}</span>
                <span class="fis-name-last-row">
                  <span class="fis-name-last">${esc(last)}</span>
                  <span class="fis-bib-box">${esc(skier.bibNumber)}</span>
                </span>
              </div>
              ${renderNatStack(skier.country, this.flagBasePath)}
              ${factoids.length ? `
                <div class="fis-start-factoids">
                  ${factoids.map(f => `<span class="fis-factoid-line">${esc(f)}</span>`).join('')}
                </div>
              ` : ''}
            </div>
            <div class="fis-r2-gap-block">
              <span class="fis-r2-gap-label">GAP TO RUN 1<br/>LEADER</span>
              <span class="fis-r2-gap-val fis-num">${esc(r1GapText)}</span>
            </div>
          </div>

          <div class="fis-r2-start-right">
            ${showAdv ? `
              <div class="fis-adv-bar fis-glass">
                <span class="fis-adv-label">ADV AT START</span>
                <span class="fis-adv-val fis-num ${advAhead ? 'fis-is-green' : 'fis-is-red'}">
                  ${esc(formatTimeDelta(skier.advAtStart))}
                </span>
              </div>
            ` : ''}
            <div class="fis-clock-box fis-r2-start-clock fis-num">${esc(startClockText)}</div>
          </div>
        </div>
      `;
      return;
    }

    // Speed / Tech Run 1 Start Gate (Plain unboxed bib far left, NO LONGINES plate)
    this.stageEl.innerHTML = `
      <div class="fis-start-gate-wrap fis-anim-bottom">
        <div class="fis-start-bar fis-glass">
          <div class="fis-start-main">
            <span class="fis-bib-plain">${esc(skier.bibNumber)}</span>
            <div class="fis-name-stack">
              <span class="fis-name-first">${esc(first)}</span>
              <span class="fis-name-last">${esc(last)}</span>
            </div>
            ${renderNatStack(skier.country, this.flagBasePath)}
            ${factoids.length ? `
              <div class="fis-start-factoids">
                ${factoids.map(f => `<span class="fis-factoid-line">${esc(f)}</span>`).join('')}
              </div>
            ` : ''}
          </div>
          <div class="fis-clock-box fis-num">0.0</div>
        </div>
      </div>
    `;
  }

  // ==========================================================================
  // STATE 5: ACTIVE RUN LIVE GRAPHICS (>=78% Clean Viewport)
  // ==========================================================================

  /**
   * Mounts active run HUD once at wand break; subsequent frames call updateLiveFrame().
   * @param {object} run
   * @param {number} run.bibNumber
   * @param {string} run.name
   * @param {string} run.country
   * @param {number} [run.run1TimeSec=0] - Base Run 1 time for Tech Run 2 combined clock
   * @param {number} [run.totalGates=60] - Gate count for Slalom moving counter
   */
  startActiveRun(run) {
    this._clearAllTimers();
    this.state = 'ACTIVE_RUN';
    const sectorCount = Math.max(2, Math.min(7, Number(run.sectorCount) || 4));
    const splitFractions = Array.isArray(run.splitFractions) && run.splitFractions.length === sectorCount
      ? run.splitFractions
      : Array.from({ length: sectorCount }, (_, i) => (i + 1) / sectorCount);

    this._activeRunData = {
      ...run,
      sectorCount,
      splitFractions,
      isSpeed: isSpeedDiscipline(this.race?.discipline),
      isRun2: this._isTechRun2(),
      run1TimeSec: this._isTechRun2() ? (Number(run.run1TimeSec) || 0) : 0,
      completedSplits: {},
      isFrozenBeat: false,
      isDnf: false,
    };

    const { first, last } = splitAthleteName(run.name, run.firstName, run.lastName);
    const initialClock = formatRunningTime(this._activeRunData.run1TimeSec);

    this.stageEl.innerHTML = `
      <!-- Right-Edge Course Spline (NOT a boxed table) -->
      <div class="fis-spline-rail fis-anim-right" data-role="spline-rail">
        ${this._buildCourseSplineSvg(this._activeRunData.isSpeed, sectorCount, splitFractions)}
      </div>

      <!-- Mid-run Event Micro-Tag -->
      <div class="fis-event-pill fis-glass" data-role="event-pill" style="display:none;"></div>

      <!-- Speed Trap Top-3 Pop-Up (DH/SG ONLY, bottom-left) -->
      <div class="fis-top-speed-card fis-glass" data-role="top-speed-card" style="display:none;"></div>

      <!-- Bottom-Center Live Chyron -->
      <div class="fis-live-chyron-wrap fis-anim-bottom">
        <!-- Speed Trap Tachometer (DH/SG ONLY, directly above LONGINES) -->
        <div class="fis-speed-trap-module" data-role="speed-trap" style="display:none;"></div>

        <!-- Approaching Target Time Chip -->
        <div class="fis-target-chip fis-num is-hidden" data-role="target-chip"></div>

        <!-- State-Driven LONGINES Plate (hides during frozen target/split beat) -->
        ${renderLonginesPlate('fis-live-longines')}

        <div class="fis-live-bar fis-glass">
          <div class="fis-live-identity">
            <div class="fis-name-stack">
              <span class="fis-name-first">${esc(first)}</span>
              <span class="fis-name-last-row">
                <span class="fis-name-last">${esc(last)}</span>
                <span class="fis-bib-box">${esc(run.bibNumber)}</span>
              </span>
            </div>
            ${renderNatStack(run.country, this.flagBasePath)}
          </div>
          <div class="fis-live-clock-slot" data-role="clock-slot">
            <div class="fis-clock-box fis-num" data-role="live-clock">${esc(initialClock)}</div>
          </div>
        </div>
      </div>
    `;

    this._cacheLiveRefs();
  }

  _buildCourseSplineSvg(isSpeed, sectorCount = 4, splitFractions = null) {
    const yTop = 26;
    const ySpan = 228;
    const fracs = Array.isArray(splitFractions) && splitFractions.length === sectorCount
      ? splitFractions
      : Array.from({ length: sectorCount }, (_, i) => (i + 1) / sectorCount);

    const speedNodeXs = [56, 51, 58, 52, 57, 53, 54];
    const segPaths = [];
    const splitPts = [];

    let prevX = 54;
    let prevY = yTop;
    for (let i = 0; i < sectorCount; i++) {
      const isFinish = i === sectorCount - 1;
      const nextY = isFinish ? (yTop + ySpan) : Number((yTop + fracs[i] * ySpan).toFixed(1));
      const nextX = (!isSpeed || isFinish) ? 54 : speedNodeXs[i % speedNodeXs.length];

      if (isSpeed) {
        const dy = nextY - prevY;
        const swing = (i % 2 === 0) ? 14 : -13;
        const c1x = Number((prevX + swing).toFixed(1));
        const c1y = Number((prevY + dy * 0.34).toFixed(1));
        const c2x = Number((nextX - swing).toFixed(1));
        const c2y = Number((prevY + dy * 0.68).toFixed(1));
        segPaths.push(`M ${prevX} ${prevY} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${nextX} ${nextY}`);
      } else {
        segPaths.push(`M 54 ${prevY} L 54 ${nextY}`);
      }

      splitPts.push({ idx: i + 1, x: nextX, y: nextY, frac: fracs[i] });
      prevX = nextX;
      prevY = nextY;
    }

    this._splineMeta = { isSpeed, sectorCount, segPaths, splitPts, fracs };

    const trackStroke = isSpeed ? 'rgba(255,255,255,0.92)' : 'url(#fisSlalomGrad)';

    return `
      <svg class="fis-spline-svg" viewBox="0 0 110 280" preserveAspectRatio="xMidYMid meet">
        <defs>
          <linearGradient id="fisSlalomGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#F59E0B" />
            <stop offset="100%" stop-color="#84CC16" />
          </linearGradient>
        </defs>

        <!-- Subtle drop shadow spine for daylight snow legibility -->
        ${segPaths.map((d) => `
          <path d="${d}" fill="none" stroke="rgba(8,18,36,0.28)" stroke-width="5.5" stroke-linecap="round" />
        `).join('')}

        <!-- Base course spline segments -->
        ${segPaths.map((d, i) => `
          <path data-seg="${i + 1}" d="${d}" fill="none" stroke="${trackStroke}" stroke-width="3.2" stroke-linecap="round" />
        `).join('')}

        <!-- Split Nodes + BEST Pill (Left) + Individual Leg Delta (Right) -->
        ${splitPts.map((pt) => `
          <g data-split-node="${pt.idx}">
            <circle cx="${pt.x}" cy="${pt.y}" r="3.4" fill="#FFFFFF" stroke="#081224" stroke-width="1.5" />
            <g data-best="${pt.idx}" style="display:none;">
              <rect class="fis-spline-best-bg" x="2" y="${pt.y - 8}" width="34" height="15" rx="1.5" />
              <text class="fis-spline-best-txt" x="19" y="${pt.y + 3}" text-anchor="middle">BEST</text>
            </g>
            <text class="fis-spline-delta-label" data-leg-delta="${pt.idx}"
                  x="${pt.x + 11}" y="${pt.y + 3.5}" text-anchor="start" fill="#52627A" opacity="0.82">S${pt.idx}</text>
          </g>
        `).join('')}

        <!-- Start Circular Navy Up-Arrow Icon -->
        <g transform="translate(54, 16)">
          <circle r="10" fill="#081224" stroke="#FFFFFF" stroke-width="1.4" />
          <path d="M 0 -4.5 L 0 4.5 M -3.5 1 L 0 4.5 L 3.5 1"
                fill="none" stroke="#FFFFFF" stroke-width="1.7" stroke-linecap="square" />
        </g>

        <!-- Finish Circular Navy Turn/Flag Icon -->
        <g transform="translate(54, 264)">
          <circle r="10" fill="#081224" stroke="#FFFFFF" stroke-width="1.4" />
          <rect x="-4.5" y="-4.5" width="4.5" height="4.5" fill="#FFFFFF" />
          <rect x="0" y="0" width="4.5" height="4.5" fill="#FFFFFF" />
        </g>

        <!-- Moving Live Skier Dot + Speed Cumulative Bar OR Slalom Gate Triangle -->
        <g data-role="live-marker" transform="translate(54, 26)">
          <circle r="5" fill="#081224" stroke="#FFFFFF" stroke-width="2" />
          ${isSpeed ? `
            <g data-role="spline-cum-bar" style="display:none;" transform="translate(-48, -9)">
              <rect data-role="spline-cum-rect" width="40" height="17" rx="1.5" fill="#00B853" />
              <text data-role="spline-cum-txt" x="20" y="12" text-anchor="middle"
                    font-family="JetBrains Mono, monospace" font-weight="700" font-size="10" fill="#FFFFFF"></text>
            </g>
          ` : `
            <g data-role="slalom-gate-badge" transform="translate(0, 14)">
              <polygon points="0,-7 12,11 -12,11" fill="#081224" stroke="#FFFFFF" stroke-width="1" />
              <text class="fis-spline-gate-txt" data-role="slalom-gate-num" x="0" y="8" text-anchor="middle">1</text>
            </g>
          `}
        </g>
      </svg>
    `;
  }

  _cacheLiveRefs() {
    const q = (sel) => this.stageEl.querySelector(sel);
    this._liveRefs = {
      splineRail: q('[data-role="spline-rail"]'),
      eventPill: q('[data-role="event-pill"]'),
      topSpeedCard: q('[data-role="top-speed-card"]'),
      speedTrap: q('[data-role="speed-trap"]'),
      targetChip: q('[data-role="target-chip"]'),
      longines: q('[data-role="longines"]'),
      clockSlot: q('[data-role="clock-slot"]'),
      liveClock: q('[data-role="live-clock"]'),
      liveMarker: q('[data-role="live-marker"]'),
      splineCumBar: q('[data-role="spline-cum-bar"]'),
      splineCumRect: q('[data-role="spline-cum-rect"]'),
      splineCumTxt: q('[data-role="spline-cum-txt"]'),
      slalomGateNum: q('[data-role="slalom-gate-num"]'),
      segPaths: Array.from({ length: this._activeRunData?.sectorCount || 4 }, (_, i) => q(`[data-seg="${i + 1}"]`)),
      bestBadges: Array.from({ length: this._activeRunData?.sectorCount || 4 }, (_, i) => q(`[data-best="${i + 1}"]`)),
      legDeltas: Array.from({ length: this._activeRunData?.sectorCount || 4 }, (_, i) => q(`[data-leg-delta="${i + 1}"]`)),
    };
  }

  /**
   * 60–120 fps rAF telemetry updater (pure attribute/textContent mutations).
   * @param {object} frame
   * @param {number} frame.elapsedSec      - Current leg elapsed time from wand break
   * @param {number} frame.progress        - Normalized course progress [0..1]
   * @param {number} [frame.currentGate]   - Active gate index (for Slalom/Tech moving counter)
   * @param {number|null} [frame.approachingTargetSec] - Leader's split time when within ~2.2s of beam
   */
  updateLiveFrame(frame) {
    if (this.state !== 'ACTIVE_RUN' || !this._liveRefs || this._activeRunData?.isDnf) return;

    const refs = this._liveRefs;
    const progress = Math.max(0, Math.min(1, Number(frame.progress) || 0));

    // 1. Live Clock in Tenths (paused visually during frozen target/split beat)
    if (!this._activeRunData.isFrozenBeat && refs.liveClock) {
      const displaySec = this._activeRunData.run1TimeSec + (Number(frame.elapsedSec) || 0);
      refs.liveClock.textContent = formatRunningTime(displaySec);
    }

    // 2. Approaching Target Time Chip (Hundredths)
    if (!this._activeRunData.isFrozenBeat && refs.targetChip) {
      if (frame.approachingTargetSec !== null && frame.approachingTargetSec !== undefined) {
        refs.targetChip.textContent = formatOfficialTime(frame.approachingTargetSec);
        refs.targetChip.classList.remove('is-hidden');
      } else {
        refs.targetChip.classList.add('is-hidden');
      }
    }

    // 3. Move Live Marker Smoothly Along Right-Edge Spline (exact splitFractions sync)
    if (refs.liveMarker) {
      const fracs = this._splineMeta?.fracs || [0.25, 0.5, 0.75, 1.0];
      let segIdx = fracs.length - 1;
      let prevFrac = 0;
      for (let i = 0; i < fracs.length; i++) {
        if (progress <= fracs[i] || i === fracs.length - 1) {
          segIdx = i;
          break;
        }
        prevFrac = fracs[i];
      }
      const span = Math.max(1e-4, fracs[segIdx] - prevFrac);
      const localT = Math.max(0, Math.min(1, (progress - prevFrac) / span));
      const pathEl = refs.segPaths[segIdx];
      if (pathEl && typeof pathEl.getTotalLength === 'function') {
        const len = pathEl.getTotalLength();
        const pt = pathEl.getPointAtLength(len * localT);
        refs.liveMarker.setAttribute('transform', `translate(${pt.x.toFixed(1)}, ${pt.y.toFixed(1)})`);
      } else {
        const y = 26 + progress * 228;
        refs.liveMarker.setAttribute('transform', `translate(54, ${y.toFixed(1)})`);
      }
    }

    // 4. Update Slalom/Tech Moving Gate Counter
    if (!this._activeRunData.isSpeed && refs.slalomGateNum && frame.currentGate) {
      refs.slalomGateNum.textContent = String(Math.round(frame.currentGate));
    }
  }

  /**
   * Fires when skier crosses a timing beam (S1–S3).
   * IMMEDIATELY preempts any active split freeze so rapid Slalom sectors or 4x/8x never queue stale overlays.
   *
   * @param {object} split
   * @param {number} split.sectorIndex    - 1, 2, or 3
   * @param {number} split.legDeltaSec    - INDIVIDUAL sector leg delta (renders on right spline)
   * @param {number} split.cumDeltaSec    - CUMULATIVE delta vs leader (renders on bottom chyron)
   * @param {number} split.splitTimeSec   - Skier's frozen split time (hundredths)
   * @param {number} [split.targetTimeSec]- Leader's target split time (hundredths)
   * @param {boolean} [split.isBestLeg]   - True if fastest individual leg rank === 1
   * @param {number} [split.holdMs=2800]  - Freeze duration before returning to live clock
   */
  triggerSectorSplit(split) {
    if (this.state !== 'ACTIVE_RUN' || !this._liveRefs || this._activeRunData?.isDnf) return;

    // Immediate fast-sector preemption
    clearTimeout(this._splitFreezeTimer);
    this._splitFreezeTimer = null;

    const refs = this._liveRefs;
    const maxSec = this._activeRunData?.sectorCount || 4;
    const idx = Math.max(1, Math.min(maxSec, Number(split.sectorIndex) || 1));
    const hasLegDelta = split.legDeltaSec !== null && split.legDeltaSec !== undefined;
    const hasCumDelta = split.cumDeltaSec !== null && split.cumDeltaSec !== undefined;
    const legAhead = hasLegDelta ? isDeltaAhead(split.legDeltaSec) : false;
    const cumAhead = hasCumDelta ? isDeltaAhead(split.cumDeltaSec) : false;
    const legColor = !hasLegDelta ? '#0072CE' : (legAhead ? '#00B853' : '#E11D48');

    const segPath = refs.segPaths[idx - 1];
    if (segPath) segPath.setAttribute('stroke', legColor);

    const legLabel = refs.legDeltas[idx - 1];
    if (legLabel) {
      if (hasLegDelta) {
        legLabel.textContent = formatTimeDelta(split.legDeltaSec);
        legLabel.setAttribute('fill', legAhead ? '#009944' : '#E11D48');
      } else {
        legLabel.textContent = Number.isFinite(split.legTimeSec) ? formatOfficialTime(split.legTimeSec) : `S${idx}`;
        legLabel.setAttribute('fill', '#0F172A');
      }
      legLabel.setAttribute('opacity', '0.94');
    }

    const bestBadge = refs.bestBadges[idx - 1];
    if (bestBadge) {
      bestBadge.style.display = (hasLegDelta && split.isBestLeg) ? '' : 'none';
    }

    if (this._activeRunData.isSpeed && refs.splineCumBar) {
      if (hasCumDelta) {
        refs.splineCumBar.style.display = '';
        refs.splineCumRect.setAttribute('fill', cumAhead ? '#00B853' : '#E11D48');
        refs.splineCumTxt.textContent = formatTimeDelta(split.cumDeltaSec);
      } else {
        refs.splineCumBar.style.display = 'none';
      }
    }

    this._activeRunData.isFrozenBeat = true;
    refs.longines?.classList.add('is-hidden');

    if (refs.targetChip && split.targetTimeSec !== undefined && split.targetTimeSec !== null) {
      refs.targetChip.textContent = formatOfficialTime(split.targetTimeSec);
      refs.targetChip.classList.remove('is-hidden');
    }

    if (refs.clockSlot) {
      refs.clockSlot.innerHTML = hasCumDelta
        ? `
          <div class="fis-live-delta-box fis-num ${cumAhead ? 'fis-is-green' : 'fis-is-red'}">
            ${esc(formatTimeDelta(split.cumDeltaSec))}
          </div>
        `
        : `
          <div class="fis-clock-box fis-num">${esc(formatOfficialTime(split.splitTimeSec))}</div>
        `;
    }

    // Scale hold duration gently with sim speed while keeping readable floor
    const effectiveHold = Math.max(900, Math.round((split.holdMs ?? 2800) / Math.sqrt(this.simSpeed)));
    this._splitFreezeTimer = setTimeout(() => {
      if (this.state !== 'ACTIVE_RUN' || !this._liveRefs || this._activeRunData?.isDnf) return;
      this._activeRunData.isFrozenBeat = false;
      refs.longines?.classList.remove('is-hidden');
      refs.targetChip?.classList.add('is-hidden');
      if (refs.clockSlot) {
        refs.clockSlot.innerHTML = `<div class="fis-clock-box fis-num" data-role="live-clock"></div>`;
        refs.liveClock = refs.clockSlot.querySelector('[data-role="live-clock"]');
      }
    }, effectiveHold);
  }

  /**
   * Speed Trap overlay (DH/SG ONLY — strictly ignored in GS/SL).
   * @param {object} trap
   * @param {number} trap.speedKmh     - Skier's live speed (1 decimal on tachometer)
   * @param {number} trap.deltaKmh     - Speed delta vs leader (1 decimal, >= 0 green)
   * @param {Array}  trap.topSpeeds    - Top 3 [{ name, country, speedKmh }] (2 decimals)
   * @param {number} [trap.holdMs=4500]
   */
  triggerSpeedTrap(trap) {
    if (this.state !== 'ACTIVE_RUN' || !this._activeRunData?.isSpeed || !this._liveRefs) return;

    clearTimeout(this._speedTrapTimer);
    const refs = this._liveRefs;
    const hasDelta = trap.deltaKmh !== null && trap.deltaKmh !== undefined && Number.isFinite(trap.deltaKmh);
    const deltaPositive = hasDelta ? trap.deltaKmh >= 0 : true;

    if (refs.speedTrap) {
      refs.speedTrap.style.display = 'flex';
      refs.speedTrap.innerHTML = `
        <div class="fis-speed-trap-card fis-glass fis-anim-bottom">
          ${renderTachometerSvg(trap.speedKmh, hasDelta ? trap.deltaKmh : 0)}
          ${hasDelta ? `
            <span class="fis-tacho-delta-pill fis-num ${deltaPositive ? 'fis-is-green' : 'fis-is-red'}">
              ${esc(formatSpeedDelta(trap.deltaKmh))}
            </span>
          ` : ''}
          <div class="fis-tacho-readout">
            <span class="fis-tacho-unit">km/h</span>
            <span class="fis-tacho-val fis-num">${esc(formatLiveSpeed(trap.speedKmh))}</span>
          </div>
        </div>
      `;
    }

    if (!this._activeRunData.isFrozenBeat) {
      refs.longines?.classList.remove('is-hidden');
    }

    // TOP SPEED | KM/H Top-3 docked bottom-left with 2 decimals
    const top3 = (trap.topSpeeds || []).slice(0, 3);
    if (refs.topSpeedCard && top3.length) {
      refs.topSpeedCard.style.display = 'block';
      refs.topSpeedCard.classList.add('fis-anim-left');
      refs.topSpeedCard.innerHTML = `
        <div class="fis-event-venue-line" style="margin-bottom:3px;">
          ${renderFlagImg(this.race?.country, this.flagBasePath, 'fis-flag--sm')}
          <span>${esc(this.race?.venueName)} ${esc(this.race?.country)}</span>
        </div>
        <div class="fis-standings-head">
          <span>TOP SPEED</span>
          <span class="fis-standings-sub">KM/H</span>
        </div>
        <div class="fis-compact-rows">
          ${top3.map((row, idx) => {
            const { last } = splitAthleteName(row.name, row.firstName, row.lastName);
            return `
              <div class="fis-compact-row ${idx === 0 ? 'fis-compact-row--p1' : ''}">
                <span class="fis-compact-rank">${idx + 1}</span>
                ${renderFlagImg(row.country, this.flagBasePath, 'fis-flag--sm')}
                <span class="fis-compact-name">${esc(truncateSurname(last))}</span>
                <span class="fis-compact-time fis-num">${esc(formatTopSpeed(row.speedKmh))}</span>
              </div>
            `;
          }).join('')}
        </div>
      `;
    }

    const effectiveHold = Math.max(1800, Math.round((trap.holdMs ?? 4500) / Math.sqrt(this.simSpeed)));
    this._speedTrapTimer = setTimeout(() => {
      if (!this._liveRefs) return;
      if (this._liveRefs.speedTrap) this._liveRefs.speedTrap.style.display = 'none';
      if (this._liveRefs.topSpeedCard) this._liveRefs.topSpeedCard.style.display = 'none';
    }, effectiveHold);
  }

  /** Subtle mid-run event micro-tag (JUMP / WIDE LINE / EDGE SLIP) */
  triggerRunEvent(label, holdMs = 2000) {
    if (this.state !== 'ACTIVE_RUN' || !this._liveRefs?.eventPill) return;
    clearTimeout(this._eventPillTimer);
    const el = this._liveRefs.eventPill;
    el.textContent = String(label || '').toUpperCase();
    el.style.display = 'block';
    this._eventPillTimer = setTimeout(() => {
      el.style.display = 'none';
    }, Math.max(800, Math.round(holdMs / Math.sqrt(this.simSpeed))));
  }

  /** Authentic instant clock freeze + flat crimson DNF strip */
  triggerDnf(reason = 'STRADDLED GATE') {
    if (this.state !== 'ACTIVE_RUN' || !this._liveRefs || !this._activeRunData) return;
    this._clearAllTimers();
    this._activeRunData.isDnf = true;
    this._liveRefs.splineRail?.classList.add('is-dimmed');
    this._liveRefs.targetChip?.classList.add('is-hidden');
    if (this._liveRefs.speedTrap) this._liveRefs.speedTrap.style.display = 'none';
    if (this._liveRefs.topSpeedCard) this._liveRefs.topSpeedCard.style.display = 'none';
    if (this._liveRefs.clockSlot) {
      this._liveRefs.clockSlot.innerHTML = `
        <div class="fis-live-dnf-box">
          <span class="fis-live-dnf-code">DNF</span>
          <span class="fis-live-dnf-reason">${esc(reason)}</span>
        </div>
      `;
    }
  }

  // ==========================================================================
  // STATE 6: FINISH CORRAL + CONTEXTUAL POP-IN STANDINGS
  // ==========================================================================

  /**
   * @param {object} finish
   * @param {object} finish.skier        - { bibNumber, name, country, provisionalRank, finalDeltaSec, run2LegRank, sectors: [{ deltaSec, rank }] }
   * @param {Array}  finish.standings    - Updated full standings [{ bibNumber, name, country, timeSec, rankDelta }]
   * @param {number} [finish.standingsDelayMs=1100] - Delay before standings pop in cleanly
   */
  showFinishCorral({ skier, standings = [], standingsDelayMs = 1100 }) {
    this._clearAllTimers();
    this.state = 'FINISH_CORRAL';

    const r = this.race;
    const isRun2 = this._isTechRun2();
    const isTechR1 = this._isTechRun1();
    const isSpeed = isSpeedDiscipline(r?.discipline);

    const { first, last } = splitAthleteName(skier.name, skier.firstName, skier.lastName);
    const ranked = assignTieRanks(standings, 'timeSec');
    const isNewLeader = Number(skier.provisionalRank) === 1;
    const hasFinalDelta = skier.finalDeltaSec !== null && skier.finalDeltaSec !== undefined && Number.isFinite(skier.finalDeltaSec);
    const finalAhead = hasFinalDelta ? isDeltaAhead(skier.finalDeltaSec) : true;

    const showSlalomFinishLongines = isTechR1;

    const sectors = (skier.sectors || []).slice(0, 7);
    const isDenseMatrix = sectors.length >= 5;
    const matrixHtml = sectors.map((s, idx) => {
      const hasLegDelta = s.deltaSec !== null && s.deltaSec !== undefined && Number.isFinite(s.deltaSec);
      const ahead = hasLegDelta ? isDeltaAhead(s.deltaSec) : false;
      const cellClass = !hasLegDelta ? 'fis-is-neutral' : (ahead ? 'fis-is-green' : 'fis-is-red');
      const cellText = hasLegDelta
        ? formatTimeDelta(s.deltaSec)
        : (Number.isFinite(s.legTimeSec) ? formatOfficialTime(s.legTimeSec) : '—');
      return `
        <div class="fis-sector-cell">
          <div class="fis-sector-top">
            <span>S${idx + 1}</span>
            <span class="fis-sector-rank ${hasLegDelta && Number(s.rank) === 1 ? 'fis-sector-rank--1' : ''}">${esc(hasLegDelta ? (s.rank ?? '—') : '1')}</span>
          </div>
          <div class="fis-sector-delta fis-num ${cellClass}">
            ${esc(cellText)}
          </div>
        </div>
      `;
    }).join('');

    this.stageEl.innerHTML = `
      <!-- Bare discipline/venue label floats bottom-left before standings slide in -->
      <div class="fis-bare-event-label fis-glass fis-anim-fade" data-role="bare-label">
        <div class="fis-event-subline">${esc(this._eventTitleLine())}</div>
        <div class="fis-event-venue-line" style="margin-bottom:0;">
          ${renderFlagImg(r.country, this.flagBasePath, 'fis-flag--sm')}
          <span>${esc(r.venueName)} ${esc(r.country)}</span>
        </div>
      </div>

      <!-- Contextual Standings Slot (populated after delay) -->
      <div data-role="finish-standings-slot"></div>

      <!-- Bottom-Right Finish Corral Chyron + 4-Sector Matrix (NO absolute finish time here) -->
      <div class="fis-finish-corral-wrap fis-anim-bottom">
        ${isRun2 ? `
          <div class="fis-r2-leg-strip fis-glass">
            <span>RUN 2</span>
            <span class="fis-r2-leg-rank">${esc(skier.run2LegRank ?? '—')}</span>
          </div>
        ` : ''}

        <div class="fis-sector-matrix fis-glass ${isDenseMatrix ? 'fis-sector-matrix--dense' : ''}">${matrixHtml}</div>

        <div class="fis-finish-bar-row">
          ${showSlalomFinishLongines ? renderLonginesPlate() : ''}
          <div class="fis-finish-chyron fis-glass">
            <div class="fis-finish-rank-box ${isNewLeader ? 'fis-finish-rank-box--p1' : ''}">
              ${esc(skier.provisionalRank)}
            </div>
            <div class="fis-finish-athlete">
              <div class="fis-name-stack">
                <span class="fis-name-first">${esc(first)}</span>
                <span class="fis-name-last-row">
                  <span class="fis-name-last">${esc(last)}</span>
                  <span class="fis-bib-box">${esc(skier.bibNumber)}</span>
                </span>
              </div>
              ${renderNatStack(skier.country, this.flagBasePath)}
            </div>
            <div class="fis-finish-delta-box fis-num ${hasFinalDelta ? (finalAhead ? 'fis-is-green' : 'fis-is-red') : 'fis-is-p1-time'}">
              ${esc(hasFinalDelta ? formatTimeDelta(skier.finalDeltaSec) : formatOfficialTime(skier.finalTimeSec))}
            </div>
          </div>
        </div>
      </div>
    `;

    const delay = Math.max(350, Math.round(standingsDelayMs / Math.sqrt(this.simSpeed)));
    this._finishStandingsTimer = setTimeout(() => {
      if (this.state !== 'FINISH_CORRAL') return;
      const slot = this.stageEl.querySelector('[data-role="finish-standings-slot"]');
      const bare = this.stageEl.querySelector('[data-role="bare-label"]');
      if (!slot) return;
      if (bare) bare.style.display = 'none';

      if (isRun2) {
        slot.innerHTML = this._renderFinishRun2Standings(ranked, skier.bibNumber);
      } else if (isNewLeader && (isSpeed || isTechR1)) {
        slot.innerHTML = this._renderFinishNewLeaderColumn(ranked);
      } else {
        slot.innerHTML = this._renderFinishCompactTop5(ranked, skier.bibNumber);
      }
    }, delay);
  }

  /** New Leader (Speed / Run 1): Full-height left frosted column + tour lockup + DARK NAVY time ink on green P1 */
  _renderFinishNewLeaderColumn(ranked) {
    const r = this.race;
    const top3 = ranked.slice(0, 3);
    const leaderTime = top3[0]?.timeSec ?? 0;
    const headLeft = this._isTechRun1() ? 'STANDINGS/RUN 1' : 'STANDINGS';

    return `
      <aside class="fis-finish-leader-col fis-glass fis-glass--tall-edges fis-anim-left">
        ${renderGlobeWatermark()}
        <div>
          ${renderTourLockup(r.tier)}
          <div class="fis-event-subline">${esc(this._eventTitleLine())}</div>
          <div class="fis-event-venue-line">
            ${renderFlagImg(r.country, this.flagBasePath, 'fis-flag--sm')}
            <span>${esc(r.venueName)} ${esc(r.country)}</span>
          </div>
          <div class="fis-standings-head">
            <span>${esc(headLeft)}</span>
            <span class="fis-standings-sub">TOP 3</span>
          </div>
        </div>

        <div class="fis-top3-panel-list">
          ${top3.map((row, idx) => {
            const { first, last } = splitAthleteName(row.name, row.firstName, row.lastName);
            const timeText = idx === 0
              ? formatOfficialTime(row.timeSec)
              : `+${(row.timeSec - leaderTime).toFixed(2)}`;
            return `
              <div class="fis-top3-card ${row.rank === 1 ? 'fis-top3-card--p1' : ''}">
                <span class="fis-top3-rank">${row.rank}</span>
                <div class="fis-name-stack">
                  <span class="fis-name-first">${esc(first)}</span>
                  <span class="fis-name-last">${esc(last)}</span>
                </div>
                <div class="fis-top3-right">
                  ${renderNatStack(row.country, this.flagBasePath)}
                  <span class="fis-top3-time fis-num">${esc(timeText)}</span>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </aside>
    `;
  }

  /** Non-Leader (Speed / Run 1): Compact bottom-left 5-row surname card, NO tour lockup, white P1 ink, navy active row */
  _renderFinishCompactTop5(ranked, activeBib) {
    const r = this.race;
    const leaderTime = ranked[0]?.timeSec ?? 0;
    const headText = this._isTechRun1() ? 'STANDINGS/RUN 1' : 'STANDINGS';

    // Always include Top 4 + active finisher if outside Top 5
    let slice = ranked.slice(0, 5);
    const activeEntry = ranked.find((x) => Number(x.bibNumber) === Number(activeBib));
    if (activeEntry && !slice.some((x) => Number(x.bibNumber) === Number(activeBib))) {
      slice = [...ranked.slice(0, 4), activeEntry];
    }

    return `
      <aside class="fis-finish-compact-wrap fis-anim-left">
        <div class="fis-finish-compact-header fis-glass">
          <div class="fis-event-subline">${esc(this._eventTitleLine())}</div>
          <div class="fis-event-venue-line" style="margin-bottom:0;">
            ${renderFlagImg(r.country, this.flagBasePath, 'fis-flag--sm')}
            <span>${esc(r.venueName)} ${esc(r.country)}</span>
          </div>
        </div>
        <div class="fis-finish-compact-card fis-glass">
          <div class="fis-standings-head" style="margin-top:0;">
            <span>${esc(headText)}</span>
          </div>
          <div class="fis-compact-rows">
            ${slice.map((row) => {
              const { last } = splitAthleteName(row.name, row.firstName, row.lastName);
              const isP1 = row.rank === 1;
              const isActive = !isP1 && Number(row.bibNumber) === Number(activeBib);
              const timeText = isP1
                ? formatOfficialTime(row.timeSec)
                : `+${(row.timeSec - leaderTime).toFixed(2)}`;
              return `
                <div class="fis-compact-row ${isP1 ? 'fis-compact-row--p1' : ''} ${isActive ? 'fis-compact-row--active' : ''}">
                  <span class="fis-compact-rank">${row.rank}</span>
                  ${renderFlagImg(row.country, this.flagBasePath, 'fis-flag--sm')}
                  <span class="fis-compact-name">${esc(truncateSurname(last))}</span>
                  <span class="fis-compact-time fis-num">${esc(timeText)}</span>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      </aside>
    `;
  }

  /** Tech Run 2 Finish: Compact left 10-row STANDINGS card, bare header above, NO tour lockup, movement chevrons */
  _renderFinishRun2Standings(ranked, activeBib) {
    const r = this.race;
    const leaderTime = ranked[0]?.timeSec ?? 0;
    const slice = ranked.slice(0, 10);

    return `
      <aside class="fis-finish-compact-wrap fis-anim-left">
        <div class="fis-finish-compact-header fis-glass">
          <div class="fis-event-subline">${esc(this._eventTitleLine())}</div>
          <div class="fis-event-venue-line" style="margin-bottom:0;">
            ${renderFlagImg(r.country, this.flagBasePath, 'fis-flag--sm')}
            <span>${esc(r.venueName)} ${esc(r.country)}</span>
          </div>
        </div>
        <div class="fis-finish-compact-card fis-glass">
          <div class="fis-standings-head" style="margin-top:0;">
            <span>STANDINGS</span>
          </div>
          <div class="fis-compact-rows">
            ${slice.map((row) => {
              const { last } = splitAthleteName(row.name, row.firstName, row.lastName);
              const isP1 = row.rank === 1;
              const isActive = !isP1 && Number(row.bibNumber) === Number(activeBib);
              const timeText = isP1
                ? formatOfficialTime(row.timeSec)
                : `+${(row.timeSec - leaderTime).toFixed(2)}`;
              return `
                <div class="fis-r2-standings-row ${isP1 ? 'fis-r2-standings-row--p1' : ''} ${isActive ? 'fis-r2-standings-row--active' : ''}">
                  <span class="fis-compact-rank">${row.rank}</span>
                  ${renderMovementChevron(row.rankDelta)}
                  ${renderFlagImg(row.country, this.flagBasePath, 'fis-flag--sm')}
                  <span class="fis-compact-name">${esc(truncateSurname(last))}</span>
                  <span class="fis-compact-time fis-num">${esc(timeText)}</span>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      </aside>
    `;
  }

  // ==========================================================================
  // STATE 7A: OFFICIAL RESULTS (SPLIT 2-COLUMN LAYOUT + STANDALONE LONGINES)
  // ==========================================================================

  /**
   * @param {Array} results - Full finishers [{ bibNumber, name, country, timeSec, rankDelta, isDisciplineLeader }]
   * @param {number} [page=0]
   */
  showOfficialResults(results = [], page = 0) {
    this._clearAllTimers();
    this.state = 'RESULTS';

    const ranked = assignTieRanks(results, 'timeSec');
    const totalPages = Math.max(1, Math.ceil(ranked.length / 10));
    this._resultsPage = Math.max(0, Math.min(totalPages - 1, page));
    this._resultsCache = ranked;

    const r = this.race;
    const winner = ranked[0];
    const winnerName = splitAthleteName(winner?.name, winner?.firstName, winner?.lastName);
    const leaderTime = winner?.timeSec ?? 0;

    const isRun1 = this._isTechRun1();
    const isRun2Final = this._isTechRun2();
    const sheetTitle = isRun1 ? 'RESULTS / RUN 1' : 'RESULTS';

    const pageSlice = ranked.slice(this._resultsPage * 10, this._resultsPage * 10 + 10);

    this.stageEl.innerHTML = `
      <section class="fis-results-layout fis-anim-fade">
        <!-- Left Tall Winner Strip (Flag ONLY, no IOC text) -->
        <aside class="fis-results-winner-strip fis-glass fis-glass--tall-edges">
          ${renderGlobeWatermark()}
          <div>
            ${renderTourLockup(r.tier)}
            <div class="fis-event-subline">${esc(this._eventTitleLine())}</div>
            <div class="fis-event-venue-line">
              ${renderFlagImg(r.country, this.flagBasePath, 'fis-flag--sm')}
              <span>${esc(r.venueName)} ${esc(r.country)}</span>
            </div>
          </div>

          ${winner ? `
            <div class="fis-winner-identity">
              ${renderFlagImg(winner.country, this.flagBasePath, 'fis-flag--lg')}
              <div class="fis-name-stack">
                <span class="fis-name-first">${esc(winnerName.first)}</span>
                <span class="fis-name-last">${esc(winnerName.last)}</span>
              </div>
            </div>
          ` : ''}
        </aside>

        <!-- Right 10-Row Frosted Sheet + Standalone Dark-Navy LONGINES Bar -->
        <div class="fis-results-right-col">
          <div class="fis-results-sheet fis-glass fis-glass--tall-edges">
            <div class="fis-results-sheet-head">
              <span>${esc(sheetTitle)}</span>
              <span>TIME</span>
            </div>

            <div class="fis-results-rows">
              ${pageSlice.map((row) => {
                const { first, last } = splitAthleteName(row.name, row.firstName, row.lastName);
                const isP1 = row.rank === 1;
                const timeText = isP1
                  ? formatOfficialTime(row.timeSec)
                  : `+${(row.timeSec - leaderTime).toFixed(2)}`;
                return `
                  <div class="fis-results-row ${isP1 ? 'fis-results-row--p1' : ''} ${!isRun2Final ? 'fis-results-row--no-move' : ''}">
                    <span class="fis-res-rank">${row.rank}</span>
                    ${isRun2Final ? renderMovementChevron(row.rankDelta) : ''}
                    ${renderFlagImg(row.country, this.flagBasePath, 'fis-flag--sm')}
                    <span class="fis-res-name">
                      <span class="fis-res-name-first">${esc(first)}</span>
                      <span class="fis-res-name-last">${esc(last)}</span>
                    </span>
                    <span class="fis-res-ioc">${esc(row.country)}</span>
                    <span class="fis-bib-box">${esc(row.bibNumber)}</span>
                    <span>${row.isDisciplineLeader ? renderDisciplineLeaderVest(isP1) : ''}</span>
                    <span class="fis-res-time fis-num">${esc(timeText)}</span>
                  </div>
                `;
              }).join('')}
            </div>
          </div>

          <div class="fis-results-footer-bar">
            <div class="fis-results-page-controls">
              ${totalPages > 1 ? `
                <button class="fis-page-btn" data-page-delta="-1" ${this._resultsPage === 0 ? 'disabled' : ''}>PREV</button>
                <span class="fis-spec-label fis-num" style="background:var(--fis-glass-white);padding:3px 6px;border-radius:2px;">
                  ${this._resultsPage + 1}/${totalPages}
                </span>
                <button class="fis-page-btn" data-page-delta="1" ${this._resultsPage >= totalPages - 1 ? 'disabled' : ''}>NEXT</button>
              ` : ''}
            </div>
            ${renderLonginesPlate('fis-results-longines')}
          </div>
        </div>
      </section>
    `;

    this.stageEl.querySelectorAll('[data-page-delta]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const delta = Number(btn.dataset.pageDelta) || 0;
        this.showOfficialResults(this._resultsCache, this._resultsPage + delta);
      });
    });
  }

  // ==========================================================================
  // STATE 7B: PODIUM LOWER-THIRD
  // 2nd (Left) — 1st (Center elevated 12px, emerald wash) — 3rd (Right)
  // ONLY Rank, stacked FIRST/LAST, Flag over IOC (NO bib boxes, NO times)
  // ==========================================================================

  showPodium(top3 = []) {
    this._clearAllTimers();
    this.state = 'PODIUM';
    const [p1, p2, p3] = top3;
    const ordered = [
      { rank: 2, skier: p2 },
      { rank: 1, skier: p1 },
      { rank: 3, skier: p3 },
    ];

    this.stageEl.innerHTML = `
      <div class="fis-podium-wrap fis-anim-bottom">
        ${ordered.map(({ rank, skier }) => {
          if (!skier) return '<div></div>';
          const { first, last } = splitAthleteName(skier.name, skier.firstName, skier.lastName);
          return `
            <div class="fis-podium-slot fis-glass ${rank === 1 ? 'fis-podium-slot--1' : ''}">
              <span class="fis-podium-rank">${rank}</span>
              <div class="fis-name-stack">
                <span class="fis-name-first">${esc(first)}</span>
                <span class="fis-name-last">${esc(last)}</span>
              </div>
              ${renderNatStack(skier.country, this.flagBasePath)}
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  clearStage() {
    this._clearAllTimers();
    this.state = 'IDLE';
    this.stageEl.innerHTML = '';
  }

  // ==========================================================================
  // STATE 8A: TRANSLUCENT TOP-RIGHT HAMBURGER CONTROL DRAWER
  // ==========================================================================

  _pauseIconSvg(paused) {
    return paused
      ? '<svg width="10" height="11" viewBox="0 0 10 11" fill="currentColor" aria-hidden="true"><polygon points="2,1 9.5,5.5 2,10"/></svg>'
      : '<svg width="10" height="11" viewBox="0 0 10 11" fill="currentColor" aria-hidden="true"><rect x="1.2" y="1" width="2.8" height="9" rx="0.5"/><rect x="6" y="1" width="2.8" height="9" rx="0.5"/></svg>';
  }

  _buildDrawerHtml() {
    const venueRow = this.showVenueSwitcher
      ? `
        <div class="fis-drawer-row">
          <button class="fis-ctrl-btn" type="button" data-action="switch-venue">DISCIPLINE / VENUE</button>
        </div>
      `
      : '';

    return `
      <div class="fis-corner-controls">
        <button class="fis-corner-pill fis-pause-pill" type="button" data-action="pause" aria-label="Pause or Resume">
          ${this._pauseIconSvg(this.paused)}
        </button>
        <button class="fis-corner-pill fis-speed-pill fis-num" type="button" data-action="cycle-speed" aria-label="Cycle Broadcast Speed">
          ${this.simSpeed || 1}x
        </button>
        <button class="fis-hamburger-btn" type="button" data-action="toggle-drawer" aria-label="Live Race Menu">
          <svg width="15" height="11" viewBox="0 0 16 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" aria-hidden="true">
            <line x1="1" y1="1.5" x2="15" y2="1.5" />
            <line x1="1" y1="6" x2="15" y2="6" />
            <line x1="1" y1="10.5" x2="15" y2="10.5" />
          </svg>
        </button>
      </div>

      <div class="fis-drawer-panel fis-glass" role="menu">
        <div class="fis-drawer-title">LIVE RACE MENU</div>

        <div class="fis-drawer-row">
          <button class="fis-ctrl-btn fis-ctrl-btn--primary" type="button" data-action="skip-my-bib">SKIP TO MY BIB</button>
          <button class="fis-ctrl-btn" type="button" data-action="sim-rest">SIM REST OF RUN</button>
        </div>

        <div class="fis-drawer-row">
          <button class="fis-ctrl-btn" type="button" data-action="toggle-cam">CAM: FOLLOW</button>
          <button class="fis-ctrl-btn" type="button" data-action="audio">AUDIO: ON</button>
        </div>

        <div class="fis-drawer-row">
          <button class="fis-ctrl-btn" type="button" data-action="open-inspector">STANDINGS / REPLAY</button>
        </div>

        ${venueRow}

        <div class="fis-drawer-divider"></div>

        <div class="fis-drawer-row">
          <button class="fis-ctrl-btn fis-ctrl-btn--danger" type="button" data-action="exit-race">SIM &amp; EXIT TO MENU</button>
        </div>
      </div>
    `;
  }

  _disarmExitButton() {
    this._exitArmed = false;
    clearTimeout(this._exitArmTimer);
    this._exitArmTimer = null;
    const exitBtn = this.drawerEl?.querySelector('[data-action="exit-race"]');
    if (exitBtn) {
      exitBtn.classList.remove('is-armed');
      exitBtn.textContent = this._drawerState?.exitLabel || 'SIM & EXIT TO MENU';
    }
  }

  setPausedState(paused) {
    this.paused = Boolean(paused);
    const pill = this.drawerEl?.querySelector('[data-action="pause"]');
    if (pill) {
      pill.innerHTML = this._pauseIconSvg(this.paused);
      pill.classList.toggle('is-paused', this.paused);
      pill.setAttribute('aria-label', this.paused ? 'Resume Broadcast' : 'Pause Broadcast');
    }
  }

  setSpeedState(speed) {
    this.simSpeed = Number(speed) || 1;
    const pill = this.drawerEl?.querySelector('[data-action="cycle-speed"]');
    if (pill) {
      pill.textContent = `${this.simSpeed}x`;
      pill.classList.toggle('is-boosted', this.simSpeed > 1);
    }
  }

  setDrawerState(ds = {}) {
    this._drawerState = { ...ds };
    const skipBtn = this.drawerEl?.querySelector('[data-action="skip-my-bib"]');
    if (skipBtn) {
      if (typeof ds.skipLabel === 'string') skipBtn.textContent = ds.skipLabel;
      skipBtn.disabled = Boolean(ds.skipDisabled);
      skipBtn.style.opacity = skipBtn.disabled ? '0.45' : '';
    }
    const simBtn = this.drawerEl?.querySelector('[data-action="sim-rest"]');
    if (simBtn) {
      if (typeof ds.simLabel === 'string') simBtn.textContent = ds.simLabel;
      simBtn.disabled = Boolean(ds.simDisabled);
      simBtn.style.opacity = simBtn.disabled ? '0.45' : '';
    }
    const exitBtn = this.drawerEl?.querySelector('[data-action="exit-race"]');
    if (exitBtn && !this._exitArmed && typeof ds.exitLabel === 'string') {
      exitBtn.textContent = ds.exitLabel;
    }
  }

  refreshDrawerState() {
    const ds = this.callbacks?.onQueryDrawerState?.();
    if (ds) this.setDrawerState(ds);
  }

  showPodiumReturnButton(label = 'CONTINUE TO HUB', onClick = null) {
    if (!this.stageEl) return;
    this.stageEl.querySelector('[data-role="podium-return"]')?.remove();
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.role = 'podium-return';
    btn.textContent = label;
    btn.style.cssText = [
      'position:fixed',
      'right:20px',
      'bottom:22px',
      'z-index:60',
      'pointer-events:auto',
      'padding:12px 20px',
      'border:1px solid rgba(255,255,255,0.35)',
      'border-radius:10px',
      'background:linear-gradient(135deg,#0072CE,#004B8D)',
      'color:#fff',
      'font-weight:800',
      'font-size:13px',
      'letter-spacing:0.08em',
      'box-shadow:0 8px 24px rgba(0,0,0,0.45)',
      'cursor:pointer',
    ].join(';');
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      btn.disabled = true;
      onClick?.();
    });
    this.stageEl.appendChild(btn);
  }

  _bindDrawerEvents() {
    const SPEEDS = [1, 2, 4, 8];

    this._outsideClickHandler = (ev) => {
      if (!this.drawerEl.classList.contains('is-open')) return;
      if (!this.drawerEl.contains(ev.target)) {
        this.drawerEl.classList.remove('is-open');
        this._disarmExitButton();
      }
    };
    document.addEventListener('click', this._outsideClickHandler);

    this.drawerEl.addEventListener('click', (ev) => {
      const btn = ev.target.closest('button');
      if (!btn) return;
      ev.stopPropagation();

      if (btn.dataset.action === 'toggle-drawer') {
        const opening = !this.drawerEl.classList.contains('is-open');
        this.drawerEl.classList.toggle('is-open', opening);
        if (!opening) this._disarmExitButton();
        return;
      }

      if (btn.dataset.action === 'cycle-speed') {
        const curIdx = SPEEDS.indexOf(this.simSpeed);
        const nextSpeed = SPEEDS[(curIdx + 1) % SPEEDS.length];
        this.setSpeedState(nextSpeed);
        this.callbacks.onSpeedChange?.(this.simSpeed);
        return;
      }

      if (btn.disabled) return;
      switch (btn.dataset.action) {
        case 'pause':
          this.setPausedState(!this.paused);
          this.callbacks.onTogglePause?.(this.paused);
          break;
        case 'audio':
          this.audioMuted = !this.audioMuted;
          btn.textContent = this.audioMuted ? 'AUDIO: OFF' : 'AUDIO: ON';
          btn.classList.toggle('is-active', this.audioMuted);
          this.callbacks.onToggleAudio?.(!this.audioMuted);
          break;
        case 'toggle-cam':
          this.camMode = this.camMode === 'follow' ? 'full' : 'follow';
          btn.textContent = this.camMode === 'follow' ? 'CAM: FOLLOW' : 'CAM: FULL COURSE';
          this.callbacks.onCameraChange?.(this.camMode);
          break;
        case 'skip-my-bib':
          this.drawerEl.classList.remove('is-open');
          this._disarmExitButton();
          this.callbacks.onSkipToMyBib?.();
          break;
        case 'sim-rest':
          this.drawerEl.classList.remove('is-open');
          this._disarmExitButton();
          this.callbacks.onSimRestOfRun?.();
          break;
        case 'open-inspector':
          this.drawerEl.classList.remove('is-open');
          this._disarmExitButton();
          this.callbacks.onOpenInspector?.();
          break;
        case 'switch-venue':
          this.drawerEl.classList.remove('is-open');
          this._disarmExitButton();
          this.callbacks.onSwitchVenue?.();
          break;
        case 'exit-race':
          if (this._drawerState?.skipConfirmExit) {
            this.drawerEl.classList.remove('is-open');
            this._disarmExitButton();
            this.callbacks.onExitRace?.();
            break;
          }
          if (!this._exitArmed) {
            this._exitArmed = true;
            btn.classList.add('is-armed');
            btn.textContent = 'TAP AGAIN TO SIM & EXIT';
            clearTimeout(this._exitArmTimer);
            this._exitArmTimer = setTimeout(() => this._disarmExitButton(), 4000);
          } else {
            this.drawerEl.classList.remove('is-open');
            this._disarmExitButton();
            this.callbacks.onExitRace?.({ simRest: true });
          }
          break;
      }
    });
  }

  // ==========================================================================
  // STATE 8B: START-HOUSE PRE-RUN TACTICS MODAL (PLAYER'S OWN BIB ONLY)
  // ==========================================================================

  /**
   * Opens only when the player's own bib enters the Start House.
   * Resolves with `{ aggression, line }` when the player pushes out of the gate.
   */
  showPlayerTactics(playerSkier, opts = {}) {
    this.cancelPlayerTactics?.();
    return new Promise((resolve) => {
      this._pendingTacticsResolve = resolve;
      const rawInit = opts?.initialTactic || null;
      const highlightMap = {
        conservative: 'safe',
        safe: 'safe',
        balanced: 'balanced',
        attack: 'full-send',
        all_out: 'full-send',
        'full-send': 'full-send',
      };
      let selected = highlightMap[rawInit] || 'balanced';
      let userPicked = false;
      const { first, last } = splitAthleteName(playerSkier.name, playerSkier.firstName, playerSkier.lastName);
      const runTag = opts?.runNumber ? `RUN ${esc(opts.runNumber)} — ` : '';

      const presets = [
        { id: 'safe',       name: 'CONTROLLED',  desc: 'Clean round line. Lowest DNF risk; protects solid World Cup points.' },
        { id: 'balanced',   name: 'RACE PACE',   desc: 'Direct racing line through technical pitches. Balanced speed & grip.' },
        { id: 'full-send',  name: 'FULL ATTACK', desc: 'Tight straight line & late tuck release. Max green splits, high edge-slip risk.' },
      ];

      this.tacticsEl.innerHTML = `
        <div class="fis-tactics-backdrop fis-anim-fade">
          <div class="fis-tactics-modal fis-glass">
            <div class="fis-tactics-head">
              <span>START HOUSE — ${runTag}BIB ${esc(playerSkier.bibNumber)} ${esc(first)} ${esc(last)}</span>
              <span>${esc(this._eventTitleLine())}</span>
            </div>
            <div class="fis-tactics-body">
              <div class="fis-tactics-grid">
                ${presets.map((p) => `
                  <button type="button" class="fis-tactic-option ${p.id === selected ? 'is-selected' : ''}" data-tactic="${p.id}">
                    <span class="fis-tactic-name">${p.name}</span>
                    <span class="fis-tactic-desc">${p.desc}</span>
                  </button>
                `).join('')}
              </div>
              <button type="button" class="fis-tactics-launch" data-launch="1">DROP INTO START GATE</button>
            </div>
          </div>
        </div>
      `;

      this.tacticsEl.querySelectorAll('[data-tactic]').forEach((btn) => {
        btn.addEventListener('click', () => {
          userPicked = true;
          selected = btn.dataset.tactic;
          this.tacticsEl.querySelectorAll('[data-tactic]').forEach((b) => {
            b.classList.toggle('is-selected', b.dataset.tactic === selected);
          });
        });
      });

      this.tacticsEl.querySelector('[data-launch]')?.addEventListener('click', () => {
        this.tacticsEl.innerHTML = '';
        this._pendingTacticsResolve = null;
        resolve({ tactic: userPicked ? selected : (rawInit || selected) });
      });
    });
  }

  cancelPlayerTactics() {
    if (this.tacticsEl) this.tacticsEl.innerHTML = '';
    const fn = this._pendingTacticsResolve;
    this._pendingTacticsResolve = null;
    if (typeof fn === 'function') fn({ cancelled: true });
  }
}
