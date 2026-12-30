// Step 6C.3 — Trophy Room, 3D Hardware Cabinet & Multi-Season Career Sparkline Graph

import { getPlayerAthlete } from '../engine/career/careerState.js';
import { getPublishedFisPoints, getPublishedWcslOverall } from '../engine/career/fisRegistry.js';
import { TrophyViewer3D } from './trophyViewer3d.js';
import { escapeHtml, formatMoney } from './fisFormat.js';
import { audioHaptics } from './audioHaptics.js';

const DISC_NAMES = {
  overall: 'Overall',
  DH: 'Downhill',
  SG: 'Super-G',
  GS: 'Giant Slalom',
  SL: 'Slalom',
};

const COC_TOUR_NAMES = {
  EC: 'Europa Cup',
  NAC: 'Nor-Am Cup',
  FEC: 'Far East Cup',
  SAC: 'South American Cup',
  ANC: 'Australia/NZ Cup',
};

const SPARK_METRICS = [
  { id: 'wcsl', label: 'WCSL Pts', invert: false },
  { id: 'bestFis', label: 'Best FIS', invert: true },
  { id: 'wcPodiums', label: 'WC Podiums', invert: false },
  { id: 'balance', label: 'Balance', invert: false },
];

function seasonLbl(year) {
  const y = Number(year) || 2026;
  return `${String(y).slice(-2)}/${String(y + 1).slice(-2)}`;
}

export function buildHardwareCatalog(state, player, { includeTargets = true } = {}) {
  const cs = player?.careerStats || (player?.isPlayer ? state?.careerStats : null) || {};
  const earned = [];

  // 1. Earned Crystal Globes
  (cs.globesWon || []).forEach((g, idx) => {
    const isOvr = String(g.discipline || '').toLowerCase() === 'overall';
    earned.push({
      id: `earned_globe_${idx}`,
      kind: isOvr ? 'globe_overall' : 'globe_discipline',
      discipline: g.discipline || 'overall',
      title: isOvr ? 'Big Crystal Globe' : `${DISC_NAMES[g.discipline] || g.discipline} Globe`,
      subtitle: `${g.seasonYear}/${String((g.seasonYear || 2026) + 1).slice(-2)} FIS World Cup`,
      plaque: isOvr ? 'OVERALL WORLD CUP CHAMPION' : `${String(g.discipline || '').toUpperCase()} DISCIPLINE CHAMPION`,
      icon: isOvr ? '🌐' : '🔮',
      earned: true,
    });
  });

  // 2. Earned Olympic, World Championship & Junior World Medals
  (cs.medals || []).forEach((m, idx) => {
    const cat = String(m.category || 'WSC').toUpperCase();
    const isOwg = cat === 'OWG';
    const isJwsc = cat === 'JWSC' || cat === 'WJC';
    const med = String(m.medal || 'GOLD').toUpperCase();
    const medNice = med[0] + med.slice(1).toLowerCase();
    const emoji = med === 'GOLD' ? '🥇' : med === 'SILVER' ? '🥈' : '🥉';
    const kind = isOwg ? 'medal_owg' : (isJwsc ? 'medal_jwsc' : 'medal_wsc');
    const titlePrefix = isOwg ? 'Olympic' : (isJwsc ? 'Junior World' : 'World Champ');
    const plaqueOrg = isOwg
      ? 'OLYMPIC WINTER GAMES'
      : (isJwsc ? 'FIS JUNIOR WORLD CHAMPIONSHIPS' : 'FIS WORLD SKI CHAMPIONSHIPS');
    earned.push({
      id: `earned_medal_${idx}`,
      kind,
      medal: med,
      discipline: m.discipline,
      title: `${titlePrefix} ${medNice}`,
      subtitle: `${Number.isFinite(Number(m.year)) ? Number(m.year) : (Number.isFinite(Number(m.seasonYear)) ? Number(m.seasonYear) + 1 : '')} · ${m.discipline || ''}${m.venue ? ' · ' + m.venue : ''}`,
      plaque: `${plaqueOrg} · ${med}`,
      icon: emoji,
      earned: true,
    });
  });

  // 3. Earned Tour-Specific Continental Cup Titles (Overall + Discipline)
  const cocSeen = new Set();
  const pushCocHardware = (seasonYear, tourRaw, discRaw, points, idxKey) => {
    const tour = String(tourRaw || 'EC').toUpperCase();
    const disc = String(discRaw || 'overall');
    const isOvr = disc.toLowerCase() === 'overall';
    const dedupeKey = `${seasonYear}:${tour}:${isOvr ? 'overall' : disc.toUpperCase()}`;
    if (cocSeen.has(dedupeKey)) return;
    cocSeen.add(dedupeKey);
    const tourName = COC_TOUR_NAMES[tour] || `${tour} Cup`;
    const discLabel = isOvr ? 'Overall' : (DISC_NAMES[disc.toUpperCase()] || disc.toUpperCase());
    earned.push({
      id: `earned_coc_${idxKey}`,
      kind: isOvr ? 'trophy_coc_overall' : 'trophy_coc_discipline',
      tour,
      discipline: isOvr ? 'overall' : disc.toUpperCase(),
      title: `${tourName} ${discLabel}`,
      subtitle: `${seasonLbl(seasonYear)} · ${tour}${points ? ` · ${Math.round(points)} pts` : ''}`,
      plaque: `${tourName.toUpperCase()} · ${isOvr ? 'OVERALL CHAMPION' : `${disc.toUpperCase()} DISCIPLINE CHAMPION`}`,
      icon: isOvr ? '🏆' : '🏅',
      earned: true,
    });
  };

  (cs.cocTitles || []).forEach((c, idx) => {
    pushCocHardware(c.seasonYear, c.tour, c.discipline, c.points, `cs_${idx}`);
  });

  // Legacy save fallback: also scan seasonArchives for any COC overall/discipline wins
  (state?.seasonArchives || []).forEach((arch, aIdx) => {
    const g = player?.gender === 'W' ? 'W' : 'M';
    for (const [tour, winner] of Object.entries(arch?.cocTitles?.[g] || {})) {
      if (winner?.athleteId === player?.id) {
        pushCocHardware(arch.seasonYear, tour, 'overall', winner.points, `arch_ovr_${aIdx}_${tour}`);
      }
    }
    for (const [tour, discMap] of Object.entries(arch?.cocDisciplineTitles?.[g] || {})) {
      for (const [disc, winner] of Object.entries(discMap || {})) {
        if (winner?.athleteId === player?.id) {
          pushCocHardware(arch.seasonYear, tour, disc, winner.points, `arch_disc_${aIdx}_${tour}_${disc}`);
        }
      }
    }
  });

  // 4. World Cup Race Victory Milestone
  if ((cs.wcWins || 0) > 0) {
    earned.push({
      id: 'earned_wc_wins',
      kind: 'trophy_wc_win',
      title: `World Cup Winner (×${cs.wcWins})`,
      subtitle: `${cs.wcPodiums || 0} career WC podiums`,
      plaque: `FIS WORLD CUP VICTORY TROPHY · ${cs.wcWins} WINS`,
      icon: '🥇',
      earned: true,
    });
  }

  if (!includeTargets) return earned;

  // Target Showcase items — complete 19-trophy checklist (all 4 WC discs, 3 major golds, all 5 COC tours x Overall & Disc)
  const wcDiscTargets = ['DH', 'SG', 'GS', 'SL'].map((disc) => ({
    id: `target_globe_${disc}`,
    kind: 'globe_discipline',
    discipline: disc,
    title: `${DISC_NAMES[disc]} Globe`,
    subtitle: `Top the FIS World Cup ${DISC_NAMES[disc]} Standing`,
    plaque: `CAREER TARGET · ${DISC_NAMES[disc].toUpperCase()} CRYSTAL GLOBE`,
    icon: '🔮',
    earned: false,
  }));

  const cocTargets = Object.entries(COC_TOUR_NAMES).flatMap(([tour, tourName]) => ([
    {
      id: `target_coc_${tour.toLowerCase()}_overall`,
      kind: 'trophy_coc_overall',
      tour,
      discipline: 'overall',
      title: `${tourName} Overall`,
      subtitle: `Win the ${tourName} (${tour}) Overall Title`,
      plaque: `CAREER TARGET · ${tourName.toUpperCase()} OVERALL`,
      icon: '🏆',
      earned: false,
    },
    {
      id: `target_coc_${tour.toLowerCase()}_disc`,
      kind: 'trophy_coc_discipline',
      tour,
      discipline: 'discipline',
      title: `${tourName} Discipline`,
      subtitle: `Top a ${tourName} (${tour}) Discipline Standing`,
      plaque: `CAREER TARGET · ${tourName.toUpperCase()} DISCIPLINE`,
      icon: '🏅',
      earned: false,
    },
  ]));

  const targets = [
    {
      id: 'target_big_globe',
      kind: 'globe_overall',
      discipline: 'overall',
      title: 'Big Crystal Globe',
      subtitle: 'Win the FIS World Cup Overall Title',
      plaque: 'CAREER TARGET · OVERALL CRYSTAL GLOBE',
      icon: '🌐',
      earned: false,
    },
    ...wcDiscTargets,
    {
      id: 'target_wc_win',
      kind: 'trophy_wc_win',
      title: 'World Cup Victory',
      subtitle: 'Claim 1st place in a FIS World Cup race',
      plaque: 'CAREER TARGET · WORLD CUP WINNER',
      icon: '🥇',
      earned: false,
    },
    {
      id: 'target_owg_gold',
      kind: 'medal_owg',
      medal: 'GOLD',
      title: 'Olympic Gold Medal',
      subtitle: 'Win Gold at the Olympic Winter Games',
      plaque: 'CAREER TARGET · OLYMPIC CHAMPION',
      icon: '🥇',
      earned: false,
    },
    {
      id: 'target_wsc_gold',
      kind: 'medal_wsc',
      medal: 'GOLD',
      title: 'World Championships Gold',
      subtitle: 'Win Gold at the FIS World Championships',
      plaque: 'CAREER TARGET · WORLD CHAMPION',
      icon: '🏅',
      earned: false,
    },
    {
      id: 'target_jwsc_gold',
      kind: 'medal_jwsc',
      medal: 'GOLD',
      title: 'Junior Worlds Gold',
      subtitle: 'Win Gold at the U21 Junior World Championships',
      plaque: 'CAREER TARGET · JUNIOR WORLD CHAMPION',
      icon: '🥇',
      earned: false,
    },
    ...cocTargets,
  ];

  // Per-discipline / per-tour completion key so winning EC Overall only checks off EC Overall
  const goalKey = (item) => {
    if (item.kind === 'globe_discipline') return `globe_discipline:${String(item.discipline || '').toUpperCase()}`;
    if (item.kind === 'trophy_coc_overall' || item.kind === 'trophy_coc_discipline') {
      return `${item.kind}:${String(item.tour || '').toUpperCase()}`;
    }
    if (item.kind?.startsWith('medal_')) return `${item.kind}:${String(item.medal || '').toUpperCase()}`;
    return String(item.kind || '');
  };

  const earnedKeys = new Set(earned.map(goalKey));
  const remainingTargets = targets.filter((t) => !earnedKeys.has(goalKey(t)));
  return [...earned, ...remainingTargets];
}

function buildSparklineSeries(state, player) {
  const pts = [];
  const archives = state?.seasonArchives || [];
  for (const arch of archives) {
    const snap = arch?.playerSnapshot;
    if (!snap) continue;
    const fisVals = Object.values(snap.fisPoints || {}).map(Number).filter((n) => Number.isFinite(n));
    const bestFis = fisVals.length ? Math.min(...fisVals) : 999;
    pts.push({
      label: seasonLbl(arch.seasonYear),
      wcsl: Math.round(Number(snap.wcslOverall) || 0),
      bestFis: Number(bestFis.toFixed(2)),
      wcPodiums: Number(snap.seasonStats?.wcPodiums || 0),
      balance: Math.round(Number(snap.balanceEur) || 0),
      isLive: false,
    });
  }

  // Append current live season point
  const liveFisVals = ['DH', 'SG', 'GS', 'SL'].map((d) => getPublishedFisPoints(state.fisRegistry, player.id, d)).filter((n) => Number.isFinite(n));
  const liveBestFis = liveFisVals.length ? Math.min(...liveFisVals) : 999;
  const livePoint = {
    label: `${seasonLbl(state.seasonYear)}*`,
    wcsl: Math.round(Number(getPublishedWcslOverall(state.fisRegistry, player.id)) || 0),
    bestFis: Number(liveBestFis.toFixed(2)),
    wcPodiums: Number(state.currentSeasonStats?.wcPodiums || 0),
    balance: Math.round(Number(player?.finances?.balanceEur) || 0),
    isLive: true,
  };

  // If Season 1 with no archived seasons yet, prepend a Day-1 baseline node so the sparkline draws cleanly
  if (pts.length === 0) {
    pts.push({
      label: 'Start',
      wcsl: 0,
      bestFis: Math.max(livePoint.bestFis, Number(player?.careerStats?.bestFisByDisc?.GS ?? livePoint.bestFis)),
      wcPodiums: 0,
      balance: Math.round(Number(state.economy?.startingBalanceEur ?? livePoint.balance)),
      isLive: false,
    });
  }
  pts.push(livePoint);
  return pts;
}

function renderSparklineSvg(series, metricDef) {
  if (!Array.isArray(series) || series.length === 0) return '';
  const W = 380;
  const H = 112;
  const padL = 42;
  const padR = 14;
  const padT = 14;
  const padB = 22;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const vals = series.map((d) => Number(d[metricDef.id]) || 0);
  let minV = Math.min(...vals);
  let maxV = Math.max(...vals);
  if (Math.abs(maxV - minV) < 0.01) {
    minV = Math.max(0, minV - 5);
    maxV = maxV + 5;
  }

  const xAt = (i) => (series.length <= 1 ? padL + plotW / 2 : padL + (i / (series.length - 1)) * plotW);
  const yAt = (v) => {
    const t = (v - minV) / (maxV - minV);
    const norm = metricDef.invert ? t : 1 - t;
    return padT + norm * plotH;
  };

  const coords = series.map((d, i) => ({ x: xAt(i), y: yAt(Number(d[metricDef.id]) || 0), d }));
  const linePts = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaPts = `${coords[0].x.toFixed(1)},${(padT + plotH).toFixed(1)} ${linePts} ${coords[coords.length - 1].x.toFixed(1)},${(padT + plotH).toFixed(1)}`;

  const fmtAxis = (v) => {
    if (metricDef.id === 'balance') return formatMoney(v);
    if (metricDef.id === 'bestFis') return Number(v).toFixed(1);
    return String(Math.round(v));
  };

  const topAxis = metricDef.invert ? fmtAxis(minV) : fmtAxis(maxV);
  const botAxis = metricDef.invert ? fmtAxis(maxV) : fmtAxis(minV);

  return `
    <svg viewBox="0 0 ${W} ${H}" class="tr6c-spark-svg" role="img" aria-label="Career ${escapeHtml(metricDef.label)} progression">
      <defs>
        <linearGradient id="tr6cAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#0072CE" stop-opacity="0.34" />
          <stop offset="100%" stop-color="#0072CE" stop-opacity="0.02" />
        </linearGradient>
      </defs>
      <line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" stroke="rgba(15,23,42,0.10)" stroke-dasharray="3 3" />
      <line x1="${padL}" y1="${padT + plotH / 2}" x2="${W - padR}" y2="${padT + plotH / 2}" stroke="rgba(15,23,42,0.08)" stroke-dasharray="3 3" />
      <line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" stroke="rgba(15,23,42,0.16)" />

      <text x="${padL - 5}" y="${padT + 4}" text-anchor="end" class="tr6c-axis-lbl">${escapeHtml(topAxis)}</text>
      <text x="${padL - 5}" y="${padT + plotH + 3}" text-anchor="end" class="tr6c-axis-lbl">${escapeHtml(botAxis)}</text>

      <polygon points="${areaPts}" fill="url(#tr6cAreaGrad)" />
      <polyline points="${linePts}" fill="none" stroke="#0072CE" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" />

      ${coords.map((c, idx) => {
        const showLbl = series.length <= 7 || idx === 0 || idx === series.length - 1 || idx % 2 === 0;
        return `
          <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="${c.d.isLive ? 4.2 : 3.2}"
            fill="${c.d.isLive ? '#f59e0b' : '#0072CE'}" stroke="#ffffff" stroke-width="1.5" />
          ${showLbl ? `<text x="${c.x.toFixed(1)}" y="${H - 5}" text-anchor="middle" class="tr6c-axis-lbl">${escapeHtml(c.d.label)}</text>` : ''}
        `;
      }).join('')}
    </svg>
  `;
}

export class TrophyRoomView {
  constructor() {
    this.viewer = null;
    this.selectedId = null;
    this.sparkMetric = 'wcsl';
    this.autoSpin = true;
    this.lightTheme = 'ice';
    this.shelfFilter = 'all';
  }

  render(container, state, options = {}) {
    const player = options?.athlete || getPlayerAthlete(state);
    if (!container || !player) return;
    const isRival = options?.isRival != null ? Boolean(options.isRival) : !player.isPlayer;

    this.dispose();

    const catalog = buildHardwareCatalog(state, player, { includeTargets: !isRival });
    if (!catalog.some((i) => i.id === this.selectedId)) {
      this.selectedId = catalog[0]?.id || null;
    }
    const activeItem = catalog.find((i) => i.id === this.selectedId) || catalog[0];
    const cs = player.careerStats || (!isRival ? state.careerStats : null) || {};
    const earnedCount = catalog.filter((i) => i.earned).length;
    const series = isRival ? [] : buildSparklineSeries(state, player);
    const metricDef = SPARK_METRICS.find((m) => m.id === this.sparkMetric) || SPARK_METRICS[0];
    const latestVal = series[series.length - 1]?.[metricDef.id] ?? 0;
    const latestStr = metricDef.id === 'balance'
      ? formatMoney(latestVal)
      : metricDef.id === 'bestFis'
        ? Number(latestVal).toFixed(2)
        : String(Math.round(latestVal));

    const kpiHtml = isRival
      ? `
            <div class="tr6c-kpi"><small>WC Starts</small><strong class="fis-mono">${cs.wcStarts || 0}</strong></div>
            <div class="tr6c-kpi"><small>WC Wins</small><strong class="fis-mono">${cs.wcWins || 0}</strong></div>
            <div class="tr6c-kpi"><small>WC Pods</small><strong class="fis-mono">${cs.wcPodiums || 0}</strong></div>
            <div class="tr6c-kpi"><small>Globes</small><strong class="fis-mono">${(cs.globesWon || []).length}</strong></div>
            <div class="tr6c-kpi"><small>Medals</small><strong class="fis-mono">${(cs.medals || []).length}</strong></div>
            <div class="tr6c-kpi"><small>COC Titles</small><strong class="fis-mono">${(cs.cocTitles || []).length}</strong></div>
        `
      : `
            <div class="tr6c-kpi"><small>Seasons</small><strong class="fis-mono">${(state.seasonArchives?.length || 0) + 1}</strong></div>
            <div class="tr6c-kpi"><small>Starts</small><strong class="fis-mono">${cs.racesStarted || 0}</strong></div>
            <div class="tr6c-kpi"><small>WC Wins</small><strong class="fis-mono">${cs.wcWins || 0}</strong></div>
            <div class="tr6c-kpi"><small>WC Pods</small><strong class="fis-mono">${cs.wcPodiums || 0}</strong></div>
            <div class="tr6c-kpi"><small>Globes</small><strong class="fis-mono">${(cs.globesWon || []).length}</strong></div>
            <div class="tr6c-kpi"><small>Medals</small><strong class="fis-mono">${(cs.medals || []).length}</strong></div>
            <div class="tr6c-kpi"><small>Career Prize</small><strong class="fis-mono">${formatMoney(cs.prizeEur || 0)}</strong></div>
        `;

    const renderShelfCards = () => {
      const visible = isRival || this.shelfFilter === 'all'
        ? catalog
        : this.shelfFilter === 'earned'
          ? catalog.filter((i) => i.earned)
          : catalog.filter((i) => !i.earned);
      if (visible.length === 0) {
        return '<div style="grid-column:1/-1; font-size:11.5px; color:var(--fis-ink-muted); padding:8px 2px;">No hardware in this filter yet — win races, globes, medals, or Continental Cup titles to fill your cabinet!</div>';
      }
      return visible.map((item) => `
        <button type="button" class="tr6c-card ${item.id === this.selectedId ? 'is-selected' : ''} ${item.earned ? 'is-earned' : 'is-locked'}" data-tr-select="${escapeHtml(item.id)}">
          <span class="tr6c-card-icon">${item.icon}</span>
          <div class="tr6c-card-meta">
            <div class="tr6c-card-name">${escapeHtml(item.title)}</div>
            <div class="tr6c-card-sub">${escapeHtml(item.subtitle)}</div>
          </div>
          <span class="tr6c-card-tag">${item.earned ? 'OWNED' : 'GOAL'}</span>
        </button>
      `).join('');
    };

    const formatMetricVal = (mDef) => {
      const v = series[series.length - 1]?.[mDef.id] ?? 0;
      if (mDef.id === 'balance') return formatMoney(v);
      if (mDef.id === 'bestFis') return Number(v).toFixed(2);
      return String(Math.round(v));
    };

    const sparkBlockHtml = isRival
      ? ''
      : `
          <!-- Multi-Season Career Sparkline -->
          <div class="tr6c-block">
            <div class="hub6b-section-head">
              <span data-tr-spark-head="1">Career Trajectory (${escapeHtml(metricDef.label)}: <strong class="fis-mono">${escapeHtml(latestStr)}</strong>)</span>
              <div class="hub6b-chip-row" style="gap:3px;">
                ${SPARK_METRICS.map((m) => `
                  <button type="button" class="hub6b-chip ${this.sparkMetric === m.id ? 'is-active' : ''}" data-tr-metric="${m.id}">${escapeHtml(m.label)}</button>
                `).join('')}
              </div>
            </div>
            <div class="tr6c-spark-box" data-tr-spark-box="1">
              ${renderSparklineSvg(series, metricDef)}
            </div>
          </div>
        `;

    container.innerHTML = `
      <div class="tr6c-grid">
        <!-- Top: Full-Width 3D Hardware Pedestal -->
        <section class="hub6b-panel fis-panel-strong tr6c-stage-panel">
          <div class="tr6c-stage-top">
            <div>
              <div class="tr6c-kicker" data-tr-kicker="1">${activeItem?.earned ? 'EARNED HARDWARE' : 'CAREER TARGET PREVIEW'}</div>
              <div class="fis-display tr6c-stage-title" data-tr-title="1">${escapeHtml(activeItem?.title || 'Trophy Room')}</div>
            </div>
            <div class="tr6c-stage-tools">
              <button type="button" class="hub6b-chip ${this.autoSpin ? 'is-active' : ''}" data-tr-spin="1" title="Toggle Auto-Turntable">⟳ Spin</button>
              <button type="button" class="hub6b-chip" data-tr-light="1" title="Switch Studio Lighting">${this.lightTheme === 'gold' ? '☀ Gold' : '❄ Ice'}</button>
              <button type="button" class="hub6b-chip" data-tr-reset="1" title="Reset Camera">⌖</button>
            </div>
          </div>

          <div class="tr6c-canvas-wrap">
            <div class="tr6c-canvas-host" data-tr-viewer-host="1"></div>
            <div class="tr6c-drag-hint">Drag to rotate · <span data-tr-src-badge="1">3D PBR</span></div>
          </div>

          <div class="tr6c-plaque ${activeItem?.earned ? 'is-earned' : 'is-locked'}" data-tr-plaque="1">
            <div class="tr6c-plaque-main" data-tr-plaque-main="1">${escapeHtml(activeItem?.plaque || '')}</div>
            <div class="tr6c-plaque-sub" data-tr-plaque-sub="1">${escapeHtml(activeItem?.subtitle || '')}</div>
          </div>
        </section>

        <!-- Below: Career KPIs + Hardware Cabinet + Multi-Season Sparkline -->
        <section class="hub6b-panel fis-panel-strong tr6c-right-panel">
          <div class="tr6c-kpi-strip">${kpiHtml}</div>

          <!-- Hardware Cabinet -->
          <div class="tr6c-block">
            <div class="hub6b-section-head">
              <span>Hardware Cabinet (${earnedCount} Earned${!isRival ? ` · ${catalog.length - earnedCount} Goals` : ''})</span>
              ${!isRival ? `
                <div class="hub6b-chip-row" style="gap:3px;">
                  <button type="button" class="hub6b-chip ${this.shelfFilter === 'all' ? 'is-active' : ''}" data-tr-filter="all">All (${catalog.length})</button>
                  <button type="button" class="hub6b-chip ${this.shelfFilter === 'earned' ? 'is-active' : ''}" data-tr-filter="earned">Owned (${earnedCount})</button>
                  <button type="button" class="hub6b-chip ${this.shelfFilter === 'goals' ? 'is-active' : ''}" data-tr-filter="goals">Goals (${catalog.length - earnedCount})</button>
                </div>
              ` : '<span style="font-size:10px; color:var(--fis-ink-muted);">Tap any piece to inspect in 3D</span>'}
            </div>
            <div class="tr6c-shelf" data-tr-shelf="1">
              ${renderShelfCards()}
            </div>
          </div>

          ${sparkBlockHtml}
        </section>
      </div>
    `;

    const badgeEl = container.querySelector('[data-tr-src-badge="1"]');
    const updateBadge = (mode) => {
      if (!badgeEl) return;
      badgeEl.textContent = mode === 'glb' ? '3D GLB' : mode === 'webp' ? 'HD ART' : mode === 'procedural' ? '3D PBR' : '2D';
    };

    // Boot / re-attach persistent Three.js viewer once per view open
    const host = container.querySelector('[data-tr-viewer-host="1"]');
    if (host && activeItem && typeof document !== 'undefined') {
      this.viewer = new TrophyViewer3D(host);
      this.viewer.setAutoSpin(this.autoSpin);
      this.viewer.setLightTheme(this.lightTheme);
      this.viewer.showItem(activeItem, { onSourceResolved: updateBadge });
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => this.viewer?._resize?.());
      }
    }

    const getScrollHost = () => {
      const modalBody = container.closest?.('.hub6b-modal-body');
      return modalBody || container.querySelector('.tr6c-grid');
    };

    // In-place trophy swap (zero WebGL teardown/rebuild)
    const selectItemInPlace = (nextId) => {
      const nextItem = catalog.find((i) => i.id === nextId);
      if (!nextItem) return;
      this.selectedId = nextItem.id;

      const kickerEl = container.querySelector('[data-tr-kicker="1"]');
      const titleEl = container.querySelector('[data-tr-title="1"]');
      const plaqueEl = container.querySelector('[data-tr-plaque="1"]');
      const plaqueMainEl = container.querySelector('[data-tr-plaque-main="1"]');
      const plaqueSubEl = container.querySelector('[data-tr-plaque-sub="1"]');
      if (kickerEl) kickerEl.textContent = nextItem.earned ? 'EARNED HARDWARE' : 'CAREER TARGET PREVIEW';
      if (titleEl) titleEl.textContent = nextItem.title || 'Trophy Room';
      if (plaqueEl) {
        plaqueEl.classList.toggle('is-earned', Boolean(nextItem.earned));
        plaqueEl.classList.toggle('is-locked', !nextItem.earned);
      }
      if (plaqueMainEl) plaqueMainEl.textContent = nextItem.plaque || '';
      if (plaqueSubEl) plaqueSubEl.textContent = nextItem.subtitle || '';

      container.querySelectorAll('[data-tr-select]').forEach((card) => {
        card.classList.toggle('is-selected', card.getAttribute('data-tr-select') === nextItem.id);
      });

      this.viewer?.showItem(nextItem, { onSourceResolved: updateBadge });
      getScrollHost()?.scrollTo?.({ top: 0, behavior: 'smooth' });
    };

    const bindShelfClicks = () => {
      container.querySelectorAll('[data-tr-select]').forEach((btn) => {
        btn.addEventListener('click', () => {
          audioHaptics.playClick();
          selectItemInPlace(btn.getAttribute('data-tr-select'));
        });
      });
    };
    bindShelfClicks();

    // In-place filter swap (3D viewer keeps spinning uninterrupted)
    container.querySelectorAll('[data-tr-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.shelfFilter = btn.getAttribute('data-tr-filter') || 'all';
        container.querySelectorAll('[data-tr-filter]').forEach((b) => {
          b.classList.toggle('is-active', b.getAttribute('data-tr-filter') === this.shelfFilter);
        });
        const shelfEl = container.querySelector('[data-tr-shelf="1"]');
        if (shelfEl) {
          shelfEl.innerHTML = renderShelfCards();
          bindShelfClicks();
        }
      });
    });

    // In-place sparkline metric swap (3D viewer keeps spinning uninterrupted)
    container.querySelectorAll('[data-tr-metric]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.sparkMetric = btn.getAttribute('data-tr-metric');
        const nextMetric = SPARK_METRICS.find((m) => m.id === this.sparkMetric) || SPARK_METRICS[0];
        container.querySelectorAll('[data-tr-metric]').forEach((b) => {
          b.classList.toggle('is-active', b.getAttribute('data-tr-metric') === nextMetric.id);
        });
        const headEl = container.querySelector('[data-tr-spark-head="1"]');
        const boxEl = container.querySelector('[data-tr-spark-box="1"]');
        if (headEl) {
          headEl.innerHTML = `Career Trajectory (${escapeHtml(nextMetric.label)}: <strong class="fis-mono">${escapeHtml(formatMetricVal(nextMetric))}</strong>)`;
        }
        if (boxEl) {
          boxEl.innerHTML = renderSparklineSvg(series, nextMetric);
        }
      });
    });

    container.querySelector('[data-tr-spin="1"]')?.addEventListener('click', (e) => {
      audioHaptics.playClick();
      this.autoSpin = !this.autoSpin;
      this.viewer?.setAutoSpin(this.autoSpin);
      e.currentTarget.classList.toggle('is-active', this.autoSpin);
    });
    container.querySelector('[data-tr-light="1"]')?.addEventListener('click', (e) => {
      audioHaptics.playClick();
      this.lightTheme = this.lightTheme === 'ice' ? 'gold' : 'ice';
      this.viewer?.setLightTheme(this.lightTheme);
      e.currentTarget.textContent = this.lightTheme === 'gold' ? '☀ Gold' : '❄ Ice';
    });
    container.querySelector('[data-tr-reset="1"]')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this.viewer?.resetView();
    });
  }

  dispose() {
    if (this.viewer) {
      this.viewer.dispose();
      this.viewer = null;
    }
  }
}
