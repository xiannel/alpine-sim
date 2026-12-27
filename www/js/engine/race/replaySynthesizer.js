/**
 * Macro-Driven 2D Replay Synthesizer (Step 6.0.2 — Telemetry Heartbeat Edition).
 * Converts an official Macro race run (exact finish time, splits, and DNF gate)
 * into a smooth 5 Hz curvilinear trace[] + broadcast events[] along the real course's
 * terrain & FIS gates with realistic start acceleration, slope/aero/turn momentum,
 * intra-sector heartbeat waves, localized micro-bobbles, jumps, ruts, and ghosts
 * while maintaining 100% official 0.00s split & finish time parity.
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
  // Prefer Step 1's official O(1) terrain.sample(s, 0) API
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

  // Fallback for lightweight mock terrains without sample()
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

    // Second derivative d''(s) gives true geometric carving curvature (1/R)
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
  DH: { vStart: 6.2, vMin: 8.0, vMax: 42.5, cAero: 0.00205, cTurn: 0.0055, mu: 0.038, pushDist: 42, pushAcc: 3.4 },
  SG: { vStart: 5.8, vMin: 7.0, vMax: 36.0, cAero: 0.00315, cTurn: 0.0085, mu: 0.042, pushDist: 36, pushAcc: 3.2 },
  GS: { vStart: 5.2, vMin: 5.5, vMax: 27.5, cAero: 0.00540, cTurn: 0.0135, mu: 0.046, pushDist: 28, pushAcc: 3.0 },
  SL: { vStart: 4.5, vMin: 4.0, vMax: 18.8, cAero: 0.01550, cTurn: 0.0210, mu: 0.052, pushDist: 18, pushAcc: 2.8 },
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

/**
 * Builds deterministic intra-sector heartbeat models (exact 0 at u=0 and u=1,
 * strictly monotonic dt/du > 0) plus optional localized micro-bobbles.
 */
function buildSectorHeartbeats({
  checkpoints,
  discipline,
  riskLevel,
  rutSeverity,
  balance01,
  consistency01,
  isDnf,
  mistakeSector = null,
  rand,
}) {
  const numSectors = Math.max(1, checkpoints.length - 1);
  const models = [];
  const vol = clamp(
    0.58 + 0.48 * (riskLevel - 0.5) + 0.28 * rutSeverity + 0.36 * (1 - consistency01),
    0.34,
    1.32
  );
  const baseBobbleProb = clamp(
    0.18 + 0.28 * (riskLevel - 0.5) + 0.18 * rutSeverity + 0.22 * (1 - balance01),
    0.08,
    0.58
  );

  for (let sec = 0; sec < numSectors; sec++) {
    const c0 = checkpoints[sec];
    const c1 = checkpoints[sec + 1];
    const dOff = c1.officialT - c0.officialT;
    const isFinalDnfSector = isDnf && sec === numSectors - 1;
    const paceRel = Number.isFinite(c1.sectorPaceRel) ? c1.sectorPaceRel : 0;
    const isMacroMistake = Boolean(
      c1.isMistakeSector ||
      (mistakeSector && Number.isFinite(mistakeSector.sEnd) && Math.abs(mistakeSector.sEnd - c1.s) < 35)
    );
    const isChargeSector = !isMacroMistake && paceRel <= -0.016;

    if (dOff < 2.6) {
      models.push({ a1: 0, a2: 0, a3: 0, bobble: null, surgeU: null });
      continue;
    }

    let a1 = (rand() * 2 - 1) * 0.030 * vol;
    let a2 = (rand() * 2 - 1) * 0.020 * vol;
    let a3 = (rand() * 2 - 1) * 0.010 * vol;

    const maxWaveDeriv = Math.PI * (Math.abs(a1) + 2 * Math.abs(a2) + 3 * Math.abs(a3));
    if (maxWaveDeriv > 0.19) {
      const k = 0.19 / maxWaveDeriv;
      a1 *= k;
      a2 *= k;
      a3 *= k;
    }

    let bobble = null;
    const secBobbleProb = isChargeSector
      ? baseBobbleProb * 0.30
      : clamp(baseBobbleProb + Math.max(0, paceRel) * 3.5, 0.06, 0.78);

    if (!isFinalDnfSector && dOff >= 4.2 && (isMacroMistake || rand() < secBobbleProb)) {
      const u0 = 0.22 + rand() * 0.56;
      const sigma = isMacroMistake ? 0.088 : 0.080;
      const amp = isMacroMistake
        ? (0.018 + rand() * 0.011)
        : (0.012 + rand() * 0.008);
      const t0Val = Math.tanh((0 - u0) / sigma);
      const t1Val = Math.tanh((1 - u0) / sigma);
      const dir = rand() < 0.5 ? -1 : 1;
      const driftScale = isMacroMistake ? 1.45 : 1.0;
      const driftM = (
        discipline === 'DH' ? 1.6 + rand() * 1.2 :
        discipline === 'SG' ? 1.3 + rand() * 1.0 :
        discipline === 'GS' ? 1.0 + rand() * 0.75 : 0.55 + rand() * 0.50
      ) * driftScale;
      const skidBoost = (0.20 + rand() * 0.15) * (isMacroMistake ? 1.35 : 1.0);
      const stabDrop = (0.18 + rand() * 0.16) * (isMacroMistake ? 1.35 : 1.0);

      let kind = 'WIDE_LINE';
      const roll = rand();
      if (discipline === 'SL' && roll < 0.56) kind = 'LATE_GATE';
      else if (rutSeverity > 0.38 || skidBoost > 0.26 || roll < 0.48) kind = 'EDGE_SLIP';

      bobble = { u0, sigma, amp, t0Val, t1Val, dir, driftM, skidBoost, stabDrop, kind };
    }

    let surgeU = null;
    if (!bobble && !isFinalDnfSector && dOff >= 5.2) {
      let bestU = null;
      let minD = 0;
      for (let k = 2; k <= 8; k++) {
        const uu = k / 10;
        const dw = Math.PI * (
          a1 * Math.cos(Math.PI * uu) +
          2 * a2 * Math.cos(2 * Math.PI * uu) +
          3 * a3 * Math.cos(3 * Math.PI * uu)
        );
        if (dw < minD) {
          minD = dw;
          bestU = uu;
        }
      }
      if (isChargeSector && rand() < 0.78) {
        surgeU = bestU ?? (0.35 + rand() * 0.30);
      } else if (bestU !== null && minD <= -0.055 && rand() < 0.58) {
        surgeU = bestU;
      }
    }

    models.push({ a1, a2, a3, bobble, surgeU });
  }

  return models;
}

function evalSectorWarp(model, u) {
  const wave =
    model.a1 * Math.sin(Math.PI * u) +
    model.a2 * Math.sin(2 * Math.PI * u) +
    model.a3 * Math.sin(3 * Math.PI * u);
  const dWave = Math.PI * (
    model.a1 * Math.cos(Math.PI * u) +
    2 * model.a2 * Math.cos(2 * Math.PI * u) +
    3 * model.a3 * Math.cos(3 * Math.PI * u)
  );

  let bob = 0;
  let dBob = 0;
  let bobbleIntensity = 0;

  if (model.bobble) {
    const { u0, sigma, amp, t0Val, t1Val } = model.bobble;
    const z = (u - u0) / sigma;
    const th = Math.tanh(z);
    const sech2 = Math.max(0, 1 - th * th);
    bob = amp * (th - lerp(t0Val, t1Val, u));
    dBob = amp * (sech2 / sigma - (t1Val - t0Val));
    bobbleIntensity = sech2;
  }

  const uWarped = clamp(u + wave + bob, 0, 1);
  const duDtRatio = Math.max(0.70, 1 + dWave + dBob);
  return { uWarped, duDtRatio, bobbleIntensity };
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
 * Maps a spatial distance s to official Macro elapsed time t(s)
 * using 1D slope/aero/turn momentum integration warped smoothly onto official splits
 * with deterministic intra-sector heartbeat & broadcast events.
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
  const hbRand = makeRand(`${seed}:heartbeat`);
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

  const nominalAvgMs =
    discipline === 'DH' ? 30.5 :
    discipline === 'SG' ? 25.5 :
    discipline === 'GS' ? 19.2 : 10.8;

  const targetTotalTime = isDnf
    ? r2(Math.max(3.5, targetEndS / nominalAvgMs))
    : Math.max(5.0, Number(macroSim.timeSec));

  const dyn = DISC_DYNAMICS[discipline] || DISC_DYNAMICS.GS;
  const isSpeed = discipline === 'DH' || discipline === 'SG';
  const carving01 = clamp((athlete?.extrinsic?.carvingEdgeFeel ?? 70) / 100, 0.2, 1.0);
  const balance01 = clamp((athlete?.intrinsic?.balance ?? athlete?.extrinsic?.recoveryBalance ?? 70) / 100, 0.2, 1.0);
  const consistency01 = clamp((athlete?.intrinsic?.consistency ?? 70) / 100, 0.2, 1.0);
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

  // Integrate realistic 1D momentum profile along 4m spatial grid
  const stepM = 4.0;
  const numSteps = Math.max(24, Math.ceil(targetEndS / stepM));
  const sGrid = new Float64Array(numSteps + 1);
  const rawTGrid = new Float64Array(numSteps + 1);
  const rawVGrid = new Float64Array(numSteps + 1);
  const dGrid = new Float64Array(numSteps + 1);
  const curvGrid = new Float64Array(numSteps + 1);
  const turnGrid = new Float64Array(numSteps + 1);
  const pitchGrid = new Float64Array(numSteps + 1);
  const jumpGrid = new Uint8Array(numSteps + 1);

  const aeroFactor = 1.08 - 0.16 * tuckAgg;
  let v = dyn.vStart;
  let airRemainM = 0;

  for (let i = 0; i <= numSteps; i++) {
    const s = i === numSteps ? targetEndS : (i / numSteps) * targetEndS;
    sGrid[i] = s;

    const st = sampleTerrainAtS(terrain, s);
    const lat = evalAt(s);
    dGrid[i] = lat.d;
    curvGrid[i] = lat.curvature;
    turnGrid[i] = lat.turnIntensity;
    pitchGrid[i] = st.pitchRad;

    // Trigger jump flight from venue jump features or sharp convex speed crests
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
      if (airRemainM <= 0 && st.curvatureV > 0.011 && v > 23 && s > 100) {
        airRemainM = clamp((v - 18) * 1.45, 12, 34);
      }
    }

    const inAir = airRemainM > 0;
    if (inAir) {
      jumpGrid[i] = 1;
      airRemainM -= stepM;
    }

    rawVGrid[i] = v;

    if (i > 0) {
      const ds = sGrid[i] - sGrid[i - 1];
      const vMid = Math.max(2.5, 0.5 * (rawVGrid[i - 1] + rawVGrid[i]));
      rawTGrid[i] = rawTGrid[i - 1] + ds / vMid;
    }

    // Advance velocity to next spatial station via energy balance (v_next^2 = v^2 + 2 * a * ds)
    if (i < numSteps) {
      const dsNext = (i + 1 === numSteps ? targetEndS : ((i + 1) / numSteps) * targetEndS) - s;
      const sinP = Math.sin(clamp(st.pitchRad, 0.03, 0.95));
      const cosP = Math.cos(clamp(st.pitchRad, 0.03, 0.95));
      const aPush = s < dyn.pushDist ? dyn.pushAcc * (1 - s / dyn.pushDist) : 0;
      const aGrav = GRAVITY * sinP;
      const aFric = inAir ? 0 : GRAVITY * dyn.mu * cosP;
      const aAero = dyn.cAero * aeroFactor * v * v;
      const aTurn = inAir ? 0 : dyn.cTurn * lat.turnIntensity * (1.12 - 0.22 * carving01) * v * v;

      const aNet = aGrav + aPush - aFric - aAero - aTurn;
      const vSqNext = Math.max(dyn.vMin * dyn.vMin, v * v + 2 * aNet * dsNext);
      v = clamp(Math.sqrt(vSqNext), dyn.vMin, dyn.vMax);
    }
  }

  // Piecewise time-warp onto exact Macro sector splits + intra-sector heartbeat waves
  const rawEndT = Math.max(0.1, rawTGrid[numSteps]);
  const checkpoints = [{ rawT: 0, officialT: 0, s: 0 }];
  if (!isDnf && Array.isArray(macroSim.splits) && macroSim.splits.length > 0) {
    for (const sp of macroSim.splits) {
      if (!Number.isFinite(sp?.s) || !Number.isFinite(sp?.timeSec)) continue;
      if (sp.s <= 10 || sp.s >= targetEndS - 10 || sp.timeSec <= 0.5 || sp.timeSec >= targetTotalTime - 0.3) continue;
      const idx = clamp(Math.round((sp.s / targetEndS) * numSteps), 1, numSteps - 1);
      const rawAtSplit = rawTGrid[idx];
      if (
        rawAtSplit > checkpoints[checkpoints.length - 1].rawT + 0.05 &&
        sp.timeSec > checkpoints[checkpoints.length - 1].officialT + 0.05
      ) {
        checkpoints.push({
          rawT: rawAtSplit,
          officialT: sp.timeSec,
          s: sp.s,
          sectorPaceRel: sp.sectorPaceRel ?? 0,
          isMistakeSector: Boolean(sp.isMistakeSector),
        });
      }
    }
  }
  const finalSplitMeta = (!isDnf && Array.isArray(macroSim.splits) && macroSim.splits.length > 0)
    ? macroSim.splits[macroSim.splits.length - 1]
    : null;
  checkpoints.push({
    rawT: rawEndT,
    officialT: targetTotalTime,
    s: targetEndS,
    sectorPaceRel: finalSplitMeta?.sectorPaceRel ?? 0,
    isMistakeSector: Boolean(finalSplitMeta?.isMistakeSector),
  });

  const sectorModels = buildSectorHeartbeats({
    checkpoints,
    discipline,
    riskLevel,
    rutSeverity,
    balance01,
    consistency01,
    isDnf,
    mistakeSector: macroSim?.mistakeSector || null,
    rand: hbRand,
  });

  const tGrid = new Float64Array(numSteps + 1);
  const scaleGrid = new Float64Array(numSteps + 1);
  const bobbleDGrid = new Float64Array(numSteps + 1);
  const bobbleSkidGrid = new Float64Array(numSteps + 1);
  const bobbleStabGrid = new Float64Array(numSteps + 1);

  let cpIdx = 0;
  for (let i = 0; i <= numSteps; i++) {
    const rt = rawTGrid[i];
    while (cpIdx < checkpoints.length - 2 && rt > checkpoints[cpIdx + 1].rawT) cpIdx++;
    const c0 = checkpoints[cpIdx];
    const c1 = checkpoints[cpIdx + 1];
    const dRaw = Math.max(1e-6, c1.rawT - c0.rawT);
    const dOff = Math.max(1e-6, c1.officialT - c0.officialT);
    const u = clamp((rt - c0.rawT) / dRaw, 0, 1);

    const model = sectorModels[cpIdx];
    const { uWarped, duDtRatio, bobbleIntensity } = evalSectorWarp(model, u);

    tGrid[i] = lerp(c0.officialT, c1.officialT, uWarped);
    // Exact analytical speed scale: dt_raw / dt_official = (dRaw / dOff) / (1 + w'(u) + b'(u))
    scaleGrid[i] = (dRaw / dOff) / duDtRatio;

    if (model.bobble && bobbleIntensity > 0.02) {
      bobbleDGrid[i] = model.bobble.dir * model.bobble.driftM * bobbleIntensity;
      bobbleSkidGrid[i] = model.bobble.skidBoost * bobbleIntensity;
      bobbleStabGrid[i] = model.bobble.stabDrop * bobbleIntensity;
    }
  }

  // Build deterministic mid-sector broadcast events from bobbles & clean surges
  const rawEvents = [];
  for (let sec = 0; sec < sectorModels.length; sec++) {
    const model = sectorModels[sec];
    const c0 = checkpoints[sec];
    const c1 = checkpoints[sec + 1];
    if (model.bobble) {
      const { u0, kind } = model.bobble;
      const { uWarped } = evalSectorWarp(model, u0);
      const tEv = r2(lerp(c0.officialT, c1.officialT, uWarped));
      const sEv = r2(lerp(c0.s, c1.s, u0));
      const label =
        kind === 'LATE_GATE' ? 'LATE ON GATE' :
        kind === 'EDGE_SLIP' ? 'EDGE SLIP' : 'WIDE LINE';
      rawEvents.push({
        t: tEv,
        s: sEv,
        type: kind,
        label,
        severity: 'warn',
        detail: `SECTOR ${sec + 1}`,
        value: null,
      });
    } else if (model.surgeU !== null) {
      const { uWarped } = evalSectorWarp(model, model.surgeU);
      const tEv = r2(lerp(c0.officialT, c1.officialT, uWarped));
      const sEv = r2(lerp(c0.s, c1.s, model.surgeU));
      rawEvents.push({
        t: tEv,
        s: sEv,
        type: isSpeed ? 'AERO_TUCK' : 'CLEAN_CARVE',
        label: isSpeed ? 'FAST GLIDE' : 'CLEAN CARVE',
        severity: 'positive',
        detail: `SECTOR ${sec + 1}`,
        value: null,
      });
    }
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
    const speedMs = clamp(rawV * localScale, 2.5, 45.0);

    const curvature = lerp(curvGrid[gIdx], curvGrid[nextIdx], u);
    const turnInt = lerp(turnGrid[gIdx], turnGrid[nextIdx], u);
    const pitchRad = lerp(pitchGrid[gIdx], pitchGrid[nextIdx], u);
    const airborne = jumpGrid[gIdx] === 1 && !isFinalSample;

    const st = sampleTerrainAtS(terrain, s);
    let skidRatio = airborne
      ? 0
      : clamp(0.08 + turnInt * 0.38 + rutSeverity * 0.14 - (carving01 - 0.65) * 0.22 + bSkid, 0.04, 0.94);
    let stability = clamp(0.97 - turnInt * 0.15 - rutSeverity * 0.08 - bStab, 0.30, 1.0);
    let d = clamp(dBase + bDrift, -(st.widthLeftM - 1.0), st.widthRightM - 1.0);

    if (isDnf && t > targetTotalTime - 1.2) {
      const failFrac = clamp((t - (targetTotalTime - 1.2)) / 1.2, 0, 1);
      skidRatio = clamp(skidRatio + failFrac * 0.55, 0.15, 0.98);
      stability = clamp(stability * (1 - failFrac * 0.88), 0.05, 0.95);
      d += (macroSim.dnf?.reason === 'MISSED_GATE' ? 3.8 : 2.1) * failFrac;
    }

    // Real centripetal + normal G-load: sqrt(cos(pitch)^2 + (v^2 * kappa / g)^2)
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
        const nearZone = jumpZones.find(jz => Math.abs(jz.centerS - curJumpStartS) < 85);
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

  // Emit Speed Trap callout in Speed disciplines (or high-velocity GS traps)
  if ((isSpeed || maxSpeedMs * 3.6 >= 88) && maxSpeedT > 4 && maxSpeedT < targetTotalTime - 2) {
    rawEvents.push({
      t: r2(maxSpeedT),
      s: r2(maxSpeedS),
      type: 'SPEED_TRAP',
      label: `SPEED TRAP`,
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
