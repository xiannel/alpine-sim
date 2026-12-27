/**
 * Macro-Driven 2D Replay Synthesizer (v2.1 — Physics-Coupled + Monotone PCHIP + Causal Mistake Budget).
 * Converts an official Macro race run (exact finish time, terrain-profiled splits,
 * mistake sector, and DNF gate) into a smooth 5 Hz curvilinear trace[] along the
 * real course's terrain & FIS gates with:
 *   - Clean attribute-coupled 1D momentum (explosiveness, gliding/wax, carving, stamina/ruts)
 *   - Fritsch-Carlson monotone cubic (PCHIP) split alignment (0.00s parity, C1 smooth, zero overshoot)
 *   - Strictly time-budgeted causal mistake pulses (lost time stays lost — zero pre/post rubber-banding)
 *   - Grade- & skill-calibrated DNF timing anchor + de-cluttered broadcast events[]
 *
 * Pure headless ES Module (zero DOM dependencies).
 */

import { createRng } from '../physics/prng.js';

const GRAVITY = 9.81;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function r2(v) {
  return Math.round(v * 100) / 100;
}

function r3(v) {
  return Math.round(v * 1000) / 1000;
}

function makeRand(seed) {
  const rng = createRng(seed);
  if (typeof rng === 'function') return rng;
  if (rng && typeof rng.next === 'function') return () => rng.next();
  if (rng && typeof rng.float === 'function') return () => rng.float();
  if (rng && typeof rng.random === 'function') return () => rng.random();
  throw new Error('Unsupported PRNG returned by createRng');
}

function sampleTerrainAtS(terrain, sTarget) {
  if (terrain && typeof terrain.sample === 'function') {
    const pt = terrain.sample(sTarget, 0);
    if (pt) {
      const pitchRad = Number.isFinite(pt.pitchRad) ? Math.abs(pt.pitchRad) : 0.25;
      const widthLeftM = Number.isFinite(pt.widthLeftM) ? pt.widthLeftM : 18;
      const widthRightM = Number.isFinite(pt.widthRightM) ? pt.widthRightM : 18;
      return {
        s: sTarget,
        x: pt.x ?? 0,
        y: pt.y ?? sTarget,
        z: pt.z ?? 1500 - sTarget * 0.25,
        widthLeftM,
        widthRightM,
        widthM: widthLeftM + widthRightM,
        pitchRad,
        slopeRatio: clamp(Math.sin(pitchRad), 0.03, 0.85),
        curvatureV: pt.curvatureV ?? 0,
      };
    }
  }

  const stations = terrain?.stations;
  if (Array.isArray(stations) && stations.length >= 2) {
    const stepM = terrain.stepM || 2;
    const fIdx = clamp(sTarget / stepM, 0, stations.length - 1);
    const lo = Math.floor(fIdx);
    const hi = Math.min(stations.length - 1, lo + 1);
    const u = fIdx - lo;
    const a = stations[lo];
    const b = stations[hi];
    const pitchRad = Math.abs(lerp(a.pitchRad ?? 0.25, b.pitchRad ?? 0.25, u));
    const widthLeftM = lerp(a.widthLeftM ?? 18, b.widthLeftM ?? 18, u);
    const widthRightM = lerp(a.widthRightM ?? 18, b.widthRightM ?? 18, u);
    return {
      s: sTarget,
      x: lerp(a.x ?? 0, b.x ?? 0, u),
      y: lerp(a.y ?? sTarget, b.y ?? sTarget, u),
      z: lerp(a.z ?? 1500, b.z ?? 1495, u),
      widthLeftM,
      widthRightM,
      widthM: widthLeftM + widthRightM,
      pitchRad,
      slopeRatio: clamp(Math.sin(pitchRad), 0.03, 0.85),
      curvatureV: lerp(a.curvatureV ?? 0, b.curvatureV ?? 0, u),
    };
  }

  return {
    s: sTarget,
    x: 0,
    y: sTarget,
    z: 1500 - sTarget * 0.25,
    widthLeftM: 18,
    widthRightM: 18,
    widthM: 36,
    pitchRad: 0.25,
    slopeRatio: 0.25,
    curvatureV: 0,
  };
}

/**
 * Builds smooth C1 Hermite racing-line knots passing cleanly through every FIS gate
 * using Step 1 courseGenerator's real innerPole.d / turnDir / orientation geometry.
 */
function buildRacingLineSpline(terrain, coursePlan, discipline, lineChoice, riskLevel, rand) {
  const finishS = Math.max(
    100,
    coursePlan?.finishS ?? terrain?.course?.lengthM ?? terrain?.totalLengthM ?? 1200
  );
  const lineMult = lineChoice === 'tight' ? 0.72 : lineChoice === 'round' ? 1.40 : 1.0;
  const riskTrim = 1.0 - 0.14 * (clamp(riskLevel ?? 0.55, 0.1, 1.0) - 0.5);
  const baseClearance =
    discipline === 'SL' ? 0.55 :
    discipline === 'GS' ? 1.10 :
    discipline === 'SG' ? 1.75 : 2.35;

  const knots = [{ s: 0, d: 0, forcedSlope: 0 }];
  const gates = Array.isArray(coursePlan?.gates) ? coursePlan.gates : [];

  for (let i = 0; i < gates.length; i++) {
    const g = gates[i];
    const gS = Number.isFinite(g?.s) ? g.s : g?.innerPole?.s;
    if (!Number.isFinite(gS) || gS <= 4 || gS >= finishS - 4) continue;

    const st = sampleTerrainAtS(terrain, gS);
    const minD = -(st.widthLeftM - 1.5);
    const maxD = st.widthRightM - 1.5;
    const jitter = (rand() - 0.5) * (discipline === 'SL' ? 0.18 : 0.45);

    const innerD = Number.isFinite(g?.innerPole?.d)
      ? g.innerPole.d
      : (g.d ?? g.innerD ?? g.centerD ?? 0);

    let targetD;
    let forcedSlope = null;

    if (g.orientation === 'closed') {
      const push = lineChoice === 'tight' ? 0.28 : lineChoice === 'round' ? 0.52 : 0.38;
      const crossDir = Number.isFinite(g.crossDir) ? g.crossDir : (i % 2 === 0 ? 1 : -1);
      targetD = innerD + crossDir * push + jitter;
      forcedSlope = crossDir * 0.22;
    } else {
      const gateWidth = Number.isFinite(g.widthM) ? g.widthM : (discipline === 'DH' ? 10 : 6);
      const clearance = clamp(baseClearance * lineMult * riskTrim, 0.35, gateWidth * 0.44);
      let dirIntoGate;
      if (Number.isFinite(g.turnDir)) {
        dirIntoGate = g.turnDir === -1 ? 1 : -1;
      } else if (Number.isFinite(g?.outerPole?.d) && Math.abs(g.outerPole.d - innerD) > 0.1) {
        dirIntoGate = Math.sign(g.outerPole.d - innerD);
      } else if (g.side === 'left') {
        dirIntoGate = 1;
      } else if (g.side === 'right') {
        dirIntoGate = -1;
      } else {
        dirIntoGate = innerD >= 0 ? -1 : 1;
      }
      targetD = innerD + dirIntoGate * clearance + jitter;
    }

    const prevS = knots[knots.length - 1].s;
    if (gS > prevS + 0.5) {
      knots.push({
        s: gS,
        d: clamp(targetD, minD, maxD),
        forcedSlope,
      });
    }
  }

  knots.push({ s: finishS, d: 0, forcedSlope: 0 });

  const n = knots.length;
  const slopes = new Array(n).fill(0);
  const maxSlope =
    discipline === 'SL' ? 0.58 :
    discipline === 'GS' ? 0.44 :
    discipline === 'SG' ? 0.34 : 0.28;

  for (let i = 1; i < n - 1; i++) {
    if (knots[i].forcedSlope !== null) {
      slopes[i] = knots[i].forcedSlope;
      continue;
    }
    const prev = knots[i - 1];
    const next = knots[i + 1];
    const dsSpan = Math.max(0.5, next.s - prev.s);
    const rawSlope = (next.d - prev.d) / dsSpan;
    slopes[i] = clamp(rawSlope, -maxSlope, maxSlope);
  }

  function evalAt(sRaw) {
    if (n <= 1) return { d: 0, curvature: 0, turnIntensity: 0 };
    const s = clamp(sRaw, 0, finishS);
    let lo = 0;
    let hi = n - 2;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (s < knots[mid].s) hi = mid - 1;
      else if (s > knots[mid + 1].s) lo = mid + 1;
      else {
        lo = mid;
        break;
      }
    }
    const i = clamp(lo, 0, n - 2);
    const k0 = knots[i];
    const k1 = knots[i + 1];
    const dx = Math.max(1e-3, k1.s - k0.s);
    const t = clamp((s - k0.s) / dx, 0, 1);
    const t2 = t * t;
    const t3 = t2 * t;

    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    const d = h00 * k0.d + h10 * dx * slopes[i] + h01 * k1.d + h11 * dx * slopes[i + 1];

    const d2h00 = (12 * t - 6) / (dx * dx);
    const d2h10 = (6 * t - 4) / dx;
    const d2h01 = (-12 * t + 6) / (dx * dx);
    const d2h11 = (6 * t - 2) / dx;
    const d2 = d2h00 * k0.d + d2h10 * slopes[i] + d2h01 * k1.d + d2h11 * slopes[i + 1];

    const maxCurv =
      discipline === 'SL' ? 0.11 :
      discipline === 'GS' ? 0.052 :
      discipline === 'SG' ? 0.030 : 0.020;
    const curvature = clamp(Math.abs(d2), 0, maxCurv);
    const turnIntensity = clamp(curvature / (maxCurv * 0.65), 0, 1.5);
    return { d, curvature, turnIntensity };
  }

  return { evalAt, finishS };
}

const DISC_DYNAMICS = Object.freeze({
  DH: { vStart: 6.2, vMin: 8.0, vMax: 42.5, vHudCap: 44.5, cAero: 0.00205, cTurn: 0.0055, mu: 0.038, pushDist: 42, pushAcc: 3.4, refMs: 31.60, refGrade: 0.258, gradeExp: 0.34, spread: 0.095, maxRut: 0.0085 },
  SG: { vStart: 5.8, vMin: 7.0, vMax: 36.0, vHudCap: 37.5, cAero: 0.00315, cTurn: 0.0085, mu: 0.042, pushDist: 36, pushAcc: 3.2, refMs: 26.42, refGrade: 0.275, gradeExp: 0.30, spread: 0.105, maxRut: 0.0120 },
  GS: { vStart: 5.2, vMin: 5.5, vMax: 27.5, vHudCap: 29.4, cAero: 0.00540, cTurn: 0.0135, mu: 0.046, pushDist: 28, pushAcc: 3.0, refMs: 19.86, refGrade: 0.305, gradeExp: 0.24, spread: 0.115, maxRut: 0.0220 },
  SL: { vStart: 4.5, vMin: 4.0, vMax: 18.8, vHudCap: 20.5, cAero: 0.01550, cTurn: 0.0210, mu: 0.052, pushDist: 18, pushAcc: 2.8, refMs: 11.00, refGrade: 0.335, gradeExp: 0.18, spread: 0.125, maxRut: 0.0320 },
});

const SURFACE_DNF_MULT = Object.freeze({
  injected_ice: 0.986,
  icy_hard: 0.992,
  hard_packed: 1.000,
  packed_powder: 1.014,
  fresh_snow: 1.028,
  salted_spring: 1.024,
  soft_spring: 1.038,
  slush: 1.050,
});

const EVENT_PRIORITY = Object.freeze({
  DNF: 5,
  JUMP: 4,
  EDGE_SLIP: 3,
  WIDE_LINE: 3,
  LATE_GATE: 3,
  SPEED_TRAP: 2,
  AERO_TUCK: 1,
  CLEAN_CARVE: 1,
});

function formatDnfLabel(reason) {
  switch (String(reason || '').toUpperCase()) {
    case 'STRADDLE': return 'STRADDLE DNF';
    case 'MISSED_GATE': return 'MISSED GATE';
    case 'CRASH':
    case 'FALL': return 'CRASH DNF';
    case 'LOST_SKI': return 'LOST SKI DNF';
    default: return 'DNF';
  }
}

function estimateAthleteSkill01(athlete, discipline) {
  const ext = athlete?.extrinsic || {};
  const inn = athlete?.intrinsic || {};
  const vals = discipline === 'DH'
    ? [ext.glidingAero, ext.jumpTerrainTech, ext.carvingEdgeFeel, ext.courseLineIQ, inn.speedNerve]
    : discipline === 'SG'
      ? [ext.glidingAero, ext.carvingEdgeFeel, ext.courseLineIQ, ext.jumpTerrainTech, ext.legStrength]
      : discipline === 'GS'
        ? [ext.carvingEdgeFeel, ext.legStrength, ext.courseLineIQ, ext.coreStability, ext.stamina]
        : [ext.quickFeetRhythm, ext.carvingEdgeFeel, ext.coreStability, ext.courseLineIQ, inn.agility];
  let sum = 0;
  let cnt = 0;
  for (const v of vals) {
    if (Number.isFinite(v)) {
      sum += v;
      cnt++;
    }
  }
  return cnt > 0 ? clamp((sum / cnt) / 100, 0.30, 0.99) : 0.72;
}

/**
 * Fritsch-Carlson Monotone Piecewise Cubic Hermite Interpolator (PCHIP)
 * mapping raw physical time -> exact official Macro time across sector checkpoints.
 * Guarantees:
 *   - 0.000s exact passage through every official split beam & finish line
 *   - C1-continuous derivative (no velocity kinks at sector beams)
 *   - Strict monotonicity & zero mathematical overshoot
 */
function buildPchipSplitMap(checkpoints) {
  const n = checkpoints.length;
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    x[i] = checkpoints[i].rawT;
    y[i] = checkpoints[i].officialT;
  }

  const m = n - 1;
  const h = new Float64Array(m);
  const d = new Float64Array(m);
  for (let k = 0; k < m; k++) {
    h[k] = Math.max(1e-6, x[k + 1] - x[k]);
    d[k] = Math.max(0.25, (y[k + 1] - y[k]) / h[k]);
  }

  const tangents = new Float64Array(n);
  if (m === 1) {
    tangents[0] = d[0];
    tangents[1] = d[0];
  } else {
    for (let k = 1; k < m; k++) {
      const w1 = 2 * h[k] + h[k - 1];
      const w2 = h[k] + 2 * h[k - 1];
      const rawSlope = (w1 + w2) / (w1 / d[k - 1] + w2 / d[k]);
      const lo = Math.min(d[k - 1], d[k]);
      const hi = Math.max(d[k - 1], d[k]);
      tangents[k] = clamp(rawSlope, lo, hi);
    }

    const m0Raw = ((2 * h[0] + h[1]) * d[0] - h[0] * d[1]) / (h[0] + h[1]);
    tangents[0] = clamp(m0Raw, d[0] * 0.92, d[0] * 1.08);

    const mLastRaw = ((2 * h[m - 1] + h[m - 2]) * d[m - 1] - h[m - 1] * d[m - 2]) / (h[m - 1] + h[m - 2]);
    tangents[m] = clamp(mLastRaw, d[m - 1] * 0.92, d[m - 1] * 1.08);
  }

  let cursor = 0;
  function evalAtRawT(rt) {
    if (rt <= x[0]) return { officialT: y[0], dtOffPerRaw: tangents[0], secIdx: 0, u: 0 };
    if (rt >= x[m]) return { officialT: y[m], dtOffPerRaw: tangents[m], secIdx: m - 1, u: 1 };
    while (cursor < m - 1 && rt > x[cursor + 1]) cursor++;
    while (cursor > 0 && rt < x[cursor]) cursor--;

    const k = cursor;
    const hk = h[k];
    const u = clamp((rt - x[k]) / hk, 0, 1);
    const u2 = u * u;
    const u3 = u2 * u;

    const h00 = 2 * u3 - 3 * u2 + 1;
    const h10 = u3 - 2 * u2 + u;
    const h01 = -2 * u3 + 3 * u2;
    const h11 = u3 - u2;

    const officialT = h00 * y[k] + h10 * hk * tangents[k] + h01 * y[k + 1] + h11 * hk * tangents[k + 1];
    const dtOffPerRaw = Math.max(
      0.55,
      6 * u * (1 - u) * d[k] + (3 * u2 - 4 * u + 1) * tangents[k] + (3 * u2 - 2 * u) * tangents[k + 1]
    );
    return { officialT, dtOffPerRaw, secIdx: k, u };
  }

  return { evalAtRawT, h, d };
}

function filterBroadcastEvents(rawEvents, minGapSec = 3.2) {
  if (!rawEvents.length) return [];
  const sorted = [...rawEvents].sort((a, b) => a.t - b.t);
  const kept = [];
  for (const ev of sorted) {
    if (!kept.length) {
      kept.push(ev);
      continue;
    }
    const prev = kept[kept.length - 1];
    if (ev.t - prev.t >= minGapSec) {
      kept.push(ev);
    } else if ((EVENT_PRIORITY[ev.type] ?? 0) > (EVENT_PRIORITY[prev.type] ?? 0)) {
      kept[kept.length - 1] = ev;
    }
  }
  return kept;
}

/**
 * Maps spatial distance s to official Macro elapsed time t(s) using attribute-coupled
 * 1D slope/aero/turn momentum integration, monotone PCHIP split alignment, and
 * strictly time-budgeted causal mistake pulses (zero pre/post rubber-banding).
 */
export function synthesizeMacroReplay({
  terrain,
  coursePlan,
  macroSim,
  discipline = 'GS',
  athlete = null,
  bibNumber = 1,
  raceConditions = null,
  preRunTactics = null,
  seed = 'macro-replay',
  traceHz = 5,
}) {
  const rand = makeRand(`${seed}:synth`);
  const evRand = makeRand(`${seed}:events`);
  const lineChoice = preRunTactics?.lineChoice || 'balanced';
  const riskLevel = clamp(preRunTactics?.riskLevel ?? 0.58, 0.1, 1.0);
  const tuckAgg = clamp(preRunTactics?.tuckAggression ?? 0.72, 0.1, 1.0);
  const jumpAbsorb = clamp(preRunTactics?.jumpAbsorption ?? 0.70, 0.1, 1.0);

  const { evalAt, finishS } = buildRacingLineSpline(
    terrain,
    coursePlan,
    discipline,
    lineChoice,
    riskLevel,
    rand
  );

  const isDnf = macroSim.status !== 'FINISHED';
  const targetEndS = isDnf
    ? clamp(Number(macroSim?.dnf?.s ?? finishS * 0.55), 35, Math.max(40, finishS - 15))
    : finishS;

  const dyn = DISC_DYNAMICS[discipline] || DISC_DYNAMICS.GS;
  const isSpeed = discipline === 'DH' || discipline === 'SG';

  const start01 = clamp((athlete?.intrinsic?.explosiveness ?? 70) / 100, 0.25, 1.0);
  const glide01 = clamp((athlete?.extrinsic?.glidingAero ?? 70) / 100, 0.25, 1.0);
  const carving01 = clamp((athlete?.extrinsic?.carvingEdgeFeel ?? 70) / 100, 0.25, 1.0);
  const quick01 = clamp((athlete?.extrinsic?.quickFeetRhythm ?? athlete?.intrinsic?.agility ?? 70) / 100, 0.25, 1.0);
  const balance01 = clamp((athlete?.intrinsic?.balance ?? athlete?.extrinsic?.recoveryBalance ?? 70) / 100, 0.25, 1.0);
  const stamina01 = clamp((athlete?.extrinsic?.stamina ?? athlete?.intrinsic?.stamina ?? 70) / 100, 0.25, 1.0);
  const massKg = Number(athlete?.extrinsic?.massKg ?? athlete?.intrinsic?.massKg ?? 78);
  const massRel = clamp((massKg - 75) / 15, -1.0, 1.2);
  const waxMatch = clamp(Number(macroSim?.waxMatch ?? 0.88), 0.5, 1.05);
  const rutSeverity = clamp(((bibNumber - 1) / 50) * (raceConditions?.rutMultiplier ?? 1.0), 0, 1.6);

  // Extract explicit jump / big-roller zones from Step 1 terrain.course.features
  const jumpZones = [];
  const features = Array.isArray(terrain?.course?.features) ? terrain.course.features : [];
  for (const f of features) {
    if (!Number.isFinite(f?.centerS)) continue;
    const isRealJump = f.type === 'jump' || (isSpeed && f.type === 'roller' && (f.heightM ?? 0) >= 0.9);
    if (!isRealJump) continue;
    const len = Number.isFinite(f.lengthM) ? f.lengthM : 34;
    const h = Number.isFinite(f.heightM) ? f.heightM : 1.0;
    const takeoffS = Math.max(25, f.centerS - len * 0.18);
    jumpZones.push({
      takeoffS,
      centerS: f.centerS,
      name: f.name || f.label || '',
      len,
      h,
      triggered: false,
    });
  }

  // Sample spatial terrain & racing line along 4m grid
  const stepM = 4.0;
  const numSteps = Math.max(24, Math.ceil(targetEndS / stepM));
  const sGrid = new Float64Array(numSteps + 1);
  const dGrid = new Float64Array(numSteps + 1);
  const curvGrid = new Float64Array(numSteps + 1);
  const turnGrid = new Float64Array(numSteps + 1);
  const pitchGrid = new Float64Array(numSteps + 1);
  const slopeGrid = new Float64Array(numSteps + 1);
  const curvVGrid = new Float64Array(numSteps + 1);

  for (let i = 0; i <= numSteps; i++) {
    const s = i === numSteps ? targetEndS : (i / numSteps) * targetEndS;
    sGrid[i] = s;
    const st = sampleTerrainAtS(terrain, s);
    const lat = evalAt(s);
    dGrid[i] = lat.d;
    curvGrid[i] = lat.curvature;
    turnGrid[i] = lat.turnIntensity;
    pitchGrid[i] = st.pitchRad;
    slopeGrid[i] = st.slopeRatio;
    curvVGrid[i] = st.curvatureV;
  }

  // Pass 1: Clean attribute-coupled 1D momentum profile (ZERO artificial mistake spikes!)
  const rawTGrid = new Float64Array(numSteps + 1);
  const rawVGrid = new Float64Array(numSteps + 1);
  const jumpGrid = new Uint8Array(numSteps + 1);

  const startPushMult = clamp(1.0 + (start01 - 0.65) * 0.16 + (riskLevel - 0.55) * 0.06, 0.88, 1.14);
  const aeroFactor = clamp(
    (1.04 - 0.08 * tuckAgg) * (1.0 - (glide01 - 0.65) * 0.07 - (isSpeed ? massRel * 0.025 : 0)),
    0.88,
    1.12
  );
  const fricFactor = clamp(1.0 + (1.0 - waxMatch) * 0.14 - (glide01 - 0.65) * 0.05, 0.90, 1.16);
  const turnSkillFactor = clamp(
    1.05 - 0.10 * carving01 - 0.05 * (quick01 - 0.65) + rutSeverity * 0.025,
    0.88,
    1.14
  );
  const lateFadeAmp = clamp((0.68 - stamina01) * 0.07 + rutSeverity * 0.02, -0.025, 0.085);

  let v = dyn.vStart * clamp(1.0 + (start01 - 0.65) * 0.05, 0.95, 1.05);
  let airRemainM = 0;

  for (let i = 0; i <= numSteps; i++) {
    const s = sGrid[i];

    if (isSpeed && airRemainM <= 0 && s < finishS - 45) {
      for (const jz of jumpZones) {
        if (!jz.triggered && s >= jz.takeoffS && s <= jz.takeoffS + 16) {
          jz.triggered = true;
          const speedRatio = clamp(v / (discipline === 'DH' ? 31 : 25), 0.65, 1.35);
          const absorbMult = 1.15 - 0.35 * jumpAbsorb;
          airRemainM = clamp(jz.len * 0.85 * speedRatio * (0.75 + 0.28 * jz.h) * absorbMult, 14, 58);
          break;
        }
      }
      if (airRemainM <= 0 && curvVGrid[i] > 0.011 && v > 23 && s > 100) {
        airRemainM = clamp((v - 18) * 1.45, 12, 34);
      }
    }

    const inAir = airRemainM > 0;
    if (inAir) {
      jumpGrid[i] = 1;
      airRemainM -= stepM;
    }

    // DNF wash-out deceleration in the final ~24m before the DNF point
    let aDnfWash = 0;
    if (isDnf && s > targetEndS - 24) {
      const f = clamp((s - (targetEndS - 24)) / 24, 0, 1);
      aDnfWash = f * f * (isSpeed ? 4.2 : 3.2);
    }

    rawVGrid[i] = v;

    if (i > 0) {
      const ds = s - sGrid[i - 1];
      const vMid = Math.max(2.5, 0.5 * (rawVGrid[i - 1] + rawVGrid[i]));
      rawTGrid[i] = rawTGrid[i - 1] + ds / vMid;
    }

    if (i < numSteps) {
      const dsNext = sGrid[i + 1] - s;
      const pitch = clamp(pitchGrid[i], 0.03, 0.95);
      const sinP = Math.sin(pitch);
      const cosP = Math.cos(pitch);
      const posFrac = clamp(s / Math.max(100, finishS), 0, 1);
      const lateMult = 1.0 + Math.max(0, posFrac - 0.55) * lateFadeAmp;

      const aPush = s < dyn.pushDist ? dyn.pushAcc * startPushMult * (1 - s / dyn.pushDist) : 0;
      const aGrav = GRAVITY * sinP;
      const aFric = inAir ? 0 : GRAVITY * dyn.mu * fricFactor * cosP;
      const aAero = dyn.cAero * aeroFactor * v * v;
      const aTurn = inAir ? 0 : dyn.cTurn * turnGrid[i] * turnSkillFactor * lateMult * v * v;

      const aNet = aGrav + aPush - aFric - aAero - aTurn - aDnfWash;
      const vSqNext = Math.max(dyn.vMin * dyn.vMin, v * v + 2 * aNet * dsNext);
      v = clamp(Math.sqrt(vSqNext), dyn.vMin, dyn.vMax);
    }
  }

  // Grade-, skill-, and gender-calibrated DNF time anchor (matches Macro tier/course pace)
  const rawEndT = Math.max(0.1, rawTGrid[numSteps]);
  let targetTotalTime;
  if (isDnf) {
    let rawFullT = rawEndT;
    let vTail = rawVGrid[numSteps];
    for (let sTail = targetEndS; sTail < finishS; sTail += stepM) {
      const dsNext = Math.min(stepM, finishS - sTail);
      const stT = sampleTerrainAtS(terrain, sTail);
      const latT = evalAt(sTail);
      const pitch = clamp(stT.pitchRad, 0.03, 0.95);
      const aNet = GRAVITY * Math.sin(pitch)
        - GRAVITY * dyn.mu * fricFactor * Math.cos(pitch)
        - dyn.cAero * aeroFactor * vTail * vTail
        - dyn.cTurn * latT.turnIntensity * turnSkillFactor * vTail * vTail;
      const vNext = clamp(Math.sqrt(Math.max(dyn.vMin * dyn.vMin, vTail * vTail + 2 * aNet * dsNext)), dyn.vMin, dyn.vMax);
      rawFullT += dsNext / Math.max(2.5, 0.5 * (vTail + vNext));
      vTail = vNext;
    }

    const startSt = sampleTerrainAtS(terrain, 0);
    const endSt = sampleTerrainAtS(terrain, finishS);
    const dropM = Math.max(40, Number(terrain?.course?.verticalDropM ?? (startSt.z - endSt.z)));
    const avgGrade = clamp(dropM / Math.max(100, finishS), 0.12, 0.55);
    const refAvgMs = dyn.refMs * Math.pow(avgGrade / dyn.refGrade, dyn.gradeExp);
    const skill01 = estimateAthleteSkill01(athlete, discipline);
    const isWomen = athlete?.gender === 'W';
    const surfKey = raceConditions?.surfaceOverride || terrain?.course?.defaultSurface || "hard_packed";
    const surfMult = SURFACE_DNF_MULT[surfKey] ?? 1.0;
    const ww = macroSim?.weatherWindow || {};
    const weatherPct = (Number(ww.windPacePct) || 0) + (Number(ww.visPacePct) || 0) + (Number(ww.warmDragPct) || 0);
    const warmFallback = (!(Number(ww.warmDragPct) > 0) && Number(raceConditions?.snowTempC) > -1.5) ? 0.022 : 0;
    const waxPen = Math.max(0, 1.0 - waxMatch) * 0.045;
    const rutPen = clamp(rutSeverity * dyn.maxRut, 0, 0.045);
    const paceMult = (1.03 + (0.88 - skill01) * dyn.spread * 1.55 + (isWomen ? 0.035 : 0) + weatherPct + warmFallback + waxPen + rutPen) * surfMult;
    const estFullOfficialT = (finishS / Math.max(4.0, refAvgMs)) * clamp(paceMult, 0.96, 1.40);
    const scaleToOfficial = estFullOfficialT / Math.max(1.0, rawFullT);
    targetTotalTime = r2(Math.max(2.5, rawEndT * scaleToOfficial));
  } else {
    targetTotalTime = Math.max(5.0, Number(macroSim.timeSec));
  }

  // Build exact checkpoints from official Macro splits (exact linear interpolation on rawTGrid)
  const splitList = (!isDnf && Array.isArray(macroSim.splits)) ? macroSim.splits : [];
  const checkpoints = [{ rawT: 0, officialT: 0, s: 0, paceRel: 0, isMacroMistake: false }];
  if (!isDnf && splitList.length > 0) {
    for (const sp of splitList) {
      if (!Number.isFinite(sp?.s) || !Number.isFinite(sp?.timeSec)) continue;
      if (sp.s <= 10 || sp.s >= targetEndS - 10 || sp.timeSec <= 0.5 || sp.timeSec >= targetTotalTime - 0.25) continue;
      const fIdx = clamp((sp.s / targetEndS) * numSteps, 0, numSteps);
      const i0 = Math.floor(fIdx);
      const i1 = Math.min(numSteps, i0 + 1);
      const rawAtSplit = lerp(rawTGrid[i0], rawTGrid[i1], fIdx - i0);
      if (
        rawAtSplit > checkpoints[checkpoints.length - 1].rawT + 0.05 &&
        sp.timeSec > checkpoints[checkpoints.length - 1].officialT + 0.05
      ) {
        const isMacroMistake = Boolean(
          sp.isMistakeSector ||
          (macroSim?.mistakeSector && Number.isFinite(macroSim.mistakeSector.sEnd) && Math.abs(macroSim.mistakeSector.sEnd - sp.s) < 35)
        );
        checkpoints.push({
          rawT: rawAtSplit,
          officialT: sp.timeSec,
          s: sp.s,
          paceRel: Number.isFinite(sp.sectorPaceRel) ? sp.sectorPaceRel : 0,
          isMacroMistake,
        });
      }
    }
  }
  const lastSp = splitList.length > 0 ? splitList[splitList.length - 1] : null;
  const lastIsMistake = Boolean(
    lastSp?.isMistakeSector ||
    (macroSim?.mistakeSector && Number.isFinite(macroSim.mistakeSector.sEnd) && Math.abs(macroSim.mistakeSector.sEnd - targetEndS) < 35)
  );
  checkpoints.push({
    rawT: rawEndT,
    officialT: targetTotalTime,
    s: targetEndS,
    paceRel: Number.isFinite(lastSp?.sectorPaceRel) ? lastSp.sectorPaceRel : 0,
    isMacroMistake: lastIsMistake,
  });

  // Pass 2: Monotone PCHIP split warp (C1 smooth, 0.000s parity, zero overshoot)
  const pchip = buildPchipSplitMap(checkpoints);
  const runAvgScale = targetTotalTime / Math.max(0.1, rawEndT);
  const numSectors = checkpoints.length - 1;

  // Pass 3: Strictly time-budgeted CAUSAL mistake pulses & clean surge callouts per sector
  const sectorOverlays = new Array(numSectors).fill(null);
  const cleanSurges = [];

  for (let k = 0; k < numSectors; k++) {
    const c0 = checkpoints[k];
    const c1 = checkpoints[k + 1];
    const dRaw = Math.max(1e-6, c1.rawT - c0.rawT);
    const dOff = Math.max(1e-6, c1.officialT - c0.officialT);
    const spanLen = c1.s - c0.s;
    if (isDnf || dOff < 3.5 || spanLen < 60) continue;

    const excessSec = dOff - dRaw * runAvgScale;
    const isFinalSector = k === numSectors - 1;
    const minorSlipProb = c1.paceRel >= 0.025
      ? clamp(0.16 + (c1.paceRel - 0.025) * 4.0 + (1 - balance01) * 0.14, 0.10, 0.45)
      : 0;

    if (c1.isMacroMistake || (minorSlipProb > 0 && evRand() < minorSlipProb)) {
      const sLo = c0.s + spanLen * 0.24;
      const sHi = c1.s - spanLen * 0.24;
      let bestIdx = -1;
      let bestScore = -1;
      for (let i = 1; i < numSteps; i++) {
        const s = sGrid[i];
        if (s < sLo || s > sHi) continue;
        const score = turnGrid[i] * 0.65 + slopeGrid[i] * 0.85 + evRand() * 0.20;
        if (score > bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }

      if (bestIdx > 0) {
        const u0 = clamp((rawTGrid[bestIdx] - c0.rawT) / dRaw, 0.24, 0.76);
        const sigma = 0.072;
        const th0 = Math.tanh((0 - u0) / sigma);
        const th1 = Math.tanh((1 - u0) / sigma);
        const thSpan = Math.max(1e-6, th1 - th0);

        const maxDipBySpeed = 0.16 * sigma * thSpan * dOff;
        const maxLossCap = isFinalSector ? 0.11 : 0.18;
        const lossSec = excessSec > 0.05
          ? clamp(excessSec * 0.72, 0.0, Math.min(maxLossCap, maxDipBySpeed))
          : 0.0;

        const severity = c1.isMacroMistake ? 1.0 : 0.65;
        const dir = evRand() < 0.5 ? -1 : 1;
        const driftM = (
          discipline === 'DH' ? 1.50 :
          discipline === 'SG' ? 1.20 :
          discipline === 'GS' ? 0.90 : 0.50
        ) * severity * (0.85 + evRand() * 0.30);
        const skidBoost = (0.24 + evRand() * 0.12) * severity;
        const stabDrop = (0.22 + evRand() * 0.14) * severity;

        let kind = 'WIDE_LINE';
        const roll = evRand();
        if (discipline === 'SL' && roll < 0.55) kind = 'LATE_GATE';
        else if (rutSeverity > 0.38 || slopeGrid[bestIdx] > 0.32 || roll < 0.46) kind = 'EDGE_SLIP';

        sectorOverlays[k] = {
          secIdx: k,
          idx: bestIdx,
          s: sGrid[bestIdx],
          u0,
          sigma,
          th0,
          thSpan,
          lossSec,
          dir,
          driftM,
          skidBoost,
          stabDrop,
          kind,
        };
      }
    } else if (c1.paceRel <= -0.016 && evRand() < 0.65) {
      const sLo = c0.s + spanLen * 0.22;
      const sHi = c1.s - spanLen * 0.22;
      let bestIdx = -1;
      let bestScore = -1;
      for (let i = 1; i < numSteps; i++) {
        const s = sGrid[i];
        if (s < sLo || s > sHi) continue;
        const score = isSpeed
          ? (1.0 - slopeGrid[i]) * 0.6 + (1.0 - turnGrid[i]) * 0.5 + evRand() * 0.15
          : turnGrid[i] * 0.75 + slopeGrid[i] * 0.45 + evRand() * 0.15;
        if (score > bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }
      if (bestIdx > 0) {
        cleanSurges.push({ secIdx: k, idx: bestIdx, s: sGrid[bestIdx] });
      }
    }
  }

  // Evaluate final official tGrid, analytical speed scaleGrid, and visual bobble envelopes
  const tGrid = new Float64Array(numSteps + 1);
  const scaleGrid = new Float64Array(numSteps + 1);
  const bobbleDGrid = new Float64Array(numSteps + 1);
  const bobbleSkidGrid = new Float64Array(numSteps + 1);
  const bobbleStabGrid = new Float64Array(numSteps + 1);

  for (let i = 0; i <= numSteps; i++) {
    const ev = pchip.evalAtRawT(rawTGrid[i]);
    let offT = ev.officialT;
    let dtOffPerRaw = ev.dtOffPerRaw;
    const ov = sectorOverlays[ev.secIdx];

    if (ov) {
      const z = (ev.u - ov.u0) / ov.sigma;
      const th = Math.tanh(z);
      const sech2 = Math.max(0, 1 - th * th);
      const S = (th - ov.th0) / ov.thSpan;
      const dSdu = sech2 / (ov.sigma * ov.thSpan);

      if (ov.lossSec > 1e-4) {
        const dRawSec = Math.max(1e-6, pchip.h[ev.secIdx]);
        offT += ov.lossSec * (S - ev.u);
        dtOffPerRaw = Math.max(0.55, dtOffPerRaw + (ov.lossSec / dRawSec) * (dSdu - 1.0));
      }

      if (sech2 > 0.02) {
        bobbleDGrid[i] = ov.dir * ov.driftM * sech2;
        bobbleSkidGrid[i] = ov.skidBoost * sech2;
        bobbleStabGrid[i] = ov.stabDrop * sech2;
      }
    }

    if (i > 0 && offT <= tGrid[i - 1] + 1e-5) {
      offT = tGrid[i - 1] + 1e-5;
    }
    tGrid[i] = i === numSteps ? targetTotalTime : offT;
    scaleGrid[i] = 1.0 / dtOffPerRaw;
  }

  // Emit authentic causal broadcast events synced to actual station timestamps
  const rawEvents = [];
  for (const ov of sectorOverlays) {
    if (!ov) continue;
    const label =
      ov.kind === 'LATE_GATE' ? 'LATE ON GATE' :
      ov.kind === 'EDGE_SLIP' ? 'EDGE SLIP' : 'WIDE LINE';
    rawEvents.push({
      t: r2(tGrid[ov.idx]),
      s: r2(ov.s),
      type: ov.kind,
      label,
      severity: 'warn',
      detail: `SECTOR ${ov.secIdx + 1}`,
      value: null,
    });
  }
  for (const cs of cleanSurges) {
    rawEvents.push({
      t: r2(tGrid[cs.idx]),
      s: r2(cs.s),
      type: isSpeed ? 'AERO_TUCK' : 'CLEAN_CARVE',
      label: isSpeed ? 'FAST GLIDE' : 'CLEAN CARVE',
      severity: 'positive',
      detail: `SECTOR ${cs.secIdx + 1}`,
      value: null,
    });
  }

  // Resample at fixed traceHz (default 5 Hz) ending at exact targetTotalTime
  const dt = 1 / Math.max(1, traceHz);
  const trace = [];
  let maxSpeedMs = 0;
  let maxSpeedT = 0;
  let maxSpeedS = 0;
  let skidSum = 0;
  let curJumpM = 0;
  let curJumpStartT = 0;
  let curJumpStartS = 0;
  let longestJumpM = 0;

  let gIdx = 0;
  for (let step = 0; ; step++) {
    const t = Math.min(targetTotalTime, step * dt);
    const isFinalSample = t >= targetTotalTime - 1e-6;

    while (gIdx < numSteps - 1 && tGrid[gIdx + 1] < t) gIdx++;
    const nextIdx = Math.min(numSteps, gIdx + 1);
    const t0 = tGrid[gIdx];
    const t1 = tGrid[nextIdx];
    const u = t1 > t0 ? clamp((t - t0) / (t1 - t0), 0, 1) : 0;

    const s = isFinalSample ? targetEndS : lerp(sGrid[gIdx], sGrid[nextIdx], u);
    const dBase = lerp(dGrid[gIdx], dGrid[nextIdx], u);
    const bDrift = lerp(bobbleDGrid[gIdx], bobbleDGrid[nextIdx], u);
    const bSkid = lerp(bobbleSkidGrid[gIdx], bobbleSkidGrid[nextIdx], u);
    const bStab = lerp(bobbleStabGrid[gIdx], bobbleStabGrid[nextIdx], u);

    const rawV = lerp(rawVGrid[gIdx], rawVGrid[nextIdx], u);
    const localScale = lerp(scaleGrid[gIdx], scaleGrid[nextIdx], u);
    const speedMs = clamp(rawV * localScale, 2.5, dyn.vHudCap);

    const curvature = lerp(curvGrid[gIdx], curvGrid[nextIdx], u);
    const turnInt = lerp(turnGrid[gIdx], turnGrid[nextIdx], u);
    const pitchRad = lerp(pitchGrid[gIdx], pitchGrid[nextIdx], u);
    const airborne = jumpGrid[gIdx] === 1 && !isFinalSample;

    const st = sampleTerrainAtS(terrain, s);
    let skidRatio = airborne
      ? 0
      : clamp(0.08 + turnInt * 0.38 + rutSeverity * 0.14 - (carving01 - 0.65) * 0.22 + bSkid, 0.04, 0.94);
    let stability = clamp(0.97 - turnInt * 0.15 - rutSeverity * 0.08 - bStab, 0.28, 1.0);
    let d = clamp(dBase + bDrift, -(st.widthLeftM - 1.0), st.widthRightM - 1.0);

    if (isDnf && t > targetTotalTime - 1.2) {
      const failFrac = clamp((t - (targetTotalTime - 1.2)) / 1.2, 0, 1);
      skidRatio = clamp(skidRatio + failFrac * 0.55, 0.15, 0.98);
      stability = clamp(stability * (1 - failFrac * 0.88), 0.05, 0.95);
      d += (macroSim.dnf?.reason === 'MISSED_GATE' ? 3.8 : 2.1) * failFrac;
    }

    const normalG = Math.cos(clamp(pitchRad, 0, 1.0));
    const latG = (speedMs * speedMs * curvature) / GRAVITY;
    const gLoad = airborne
      ? 0.0
      : r2(clamp(Math.hypot(normalG, latG), 0.85, 3.45));

    if (speedMs > maxSpeedMs) {
      maxSpeedMs = speedMs;
      maxSpeedT = t;
      maxSpeedS = s;
    }
    skidSum += skidRatio;

    if (airborne) {
      if (curJumpM === 0) {
        curJumpStartT = t;
        curJumpStartS = s;
      }
      curJumpM += speedMs * dt;
      if (curJumpM > longestJumpM) longestJumpM = curJumpM;
    } else if (curJumpM > 0) {
      if (curJumpM >= 14) {
        const nearZone = jumpZones.find((jz) => Math.abs(jz.centerS - curJumpStartS) < 85);
        const distM = Math.round(curJumpM);
        rawEvents.push({
          t: r2(curJumpStartT + 0.35),
          s: r2(curJumpStartS),
          type: 'JUMP',
          label: `JUMP ${distM}m`,
          severity: 'info',
          detail: nearZone?.name ? String(nearZone.name).toUpperCase() : '',
          value: distM,
        });
      }
      curJumpM = 0;
    }

    let worldX = st.x + d;
    let worldY = st.y;
    let worldZ = st.z;
    if (terrain && typeof terrain.trackToWorld === 'function') {
      const wp = terrain.trackToWorld(s, d);
      if (wp && Number.isFinite(wp.x) && Number.isFinite(wp.y)) {
        worldX = wp.x;
        worldY = wp.y;
        worldZ = Number.isFinite(wp.z) ? wp.z : worldZ;
      }
    }

    trace.push({
      t: r2(t),
      s: r2(s),
      d: r2(d),
      x: r2(worldX),
      y: r2(worldY),
      z: r2(worldZ),
      speedMs: r2(speedMs),
      airborne,
      skidRatio: r3(skidRatio),
      gLoad,
      stability: r3(stability),
    });

    if (isFinalSample) break;
  }

  if ((isSpeed || maxSpeedMs * 3.6 >= 88) && maxSpeedT > 4 && maxSpeedT < targetTotalTime - 2) {
    rawEvents.push({
      t: r2(maxSpeedT),
      s: r2(maxSpeedS),
      type: 'SPEED_TRAP',
      label: 'SPEED TRAP',
      severity: 'info',
      detail: `${(maxSpeedMs * 3.6).toFixed(1)} KM/H`,
      value: r2(maxSpeedMs),
    });
  }

  if (isDnf) {
    rawEvents.push({
      t: r2(targetTotalTime),
      s: r2(targetEndS),
      type: 'DNF',
      label: formatDnfLabel(macroSim.dnf?.reason),
      severity: 'danger',
      detail: Number.isFinite(macroSim.dnf?.gate) ? `GATE #${macroSim.dnf.gate}` : '',
      value: null,
    });
  }

  const events = filterBroadcastEvents(rawEvents, 3.2);
  const avgSpeedMs = targetEndS / Math.max(0.1, targetTotalTime);

  return {
    trace,
    events,
    telemetrySummary: {
      maxSpeedKmh: r2(maxSpeedMs * 3.6),
      avgSpeedKmh: r2(avgSpeedMs * 3.6),
      longestJumpM: r2(longestJumpM),
      avgSkidRatio: r3(trace.length ? skidSum / trace.length : 0.22),
      eventCount: events.length,
    },
  };
}
