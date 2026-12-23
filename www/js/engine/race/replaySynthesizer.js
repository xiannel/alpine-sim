/**
 * Macro-Driven 2D Replay Synthesizer.
 * Converts an official Macro race run (exact finish time, splits, and DNF gate)
 * into a smooth 5 Hz curvilinear trace[] along the real course's terrain & FIS gates
 * with realistic start acceleration, slope/aero/turn momentum, jumps, ruts, and ghosts
 * while maintaining 100% official time parity.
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
    const curr = knots[i];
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

/**
 * Maps a spatial distance s to official Macro elapsed time t(s)
 * using 1D slope/aero/turn momentum integration warped smoothly onto official splits.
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
  const lineChoice = preRunTactics?.lineChoice || 'balanced';
  const riskLevel = preRunTactics?.riskLevel ?? 0.58;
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
    jumpZones.push({ takeoffS, len, h, triggered: false });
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

  // Piecewise time-warp onto exact Macro sector splits and official finish time
  const rawEndT = Math.max(0.1, rawTGrid[numSteps]);
  const checkpoints = [{ rawT: 0, officialT: 0 }];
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
        checkpoints.push({ rawT: rawAtSplit, officialT: sp.timeSec });
      }
    }
  }
  checkpoints.push({ rawT: rawEndT, officialT: targetTotalTime });

  const tGrid = new Float64Array(numSteps + 1);
  const scaleGrid = new Float64Array(numSteps + 1);
  let cpIdx = 0;
  for (let i = 0; i <= numSteps; i++) {
    const rt = rawTGrid[i];
    while (cpIdx < checkpoints.length - 2 && rt > checkpoints[cpIdx + 1].rawT) cpIdx++;
    const c0 = checkpoints[cpIdx];
    const c1 = checkpoints[cpIdx + 1];
    const dRaw = Math.max(1e-6, c1.rawT - c0.rawT);
    const dOff = Math.max(1e-6, c1.officialT - c0.officialT);
    const u = clamp((rt - c0.rawT) / dRaw, 0, 1);
    tGrid[i] = lerp(c0.officialT, c1.officialT, u);
    // Analytical speed multiplier so official speed matches ds/dt cleanly without finite-diff jitter
    scaleGrid[i] = dRaw / dOff;
  }

  // Resample at fixed traceHz (default 5 Hz) ending at exact targetTotalTime
  const dt = 1 / Math.max(1, traceHz);
  const trace = [];
  let maxSpeedMs = 0;
  let skidSum = 0;
  let curJumpM = 0;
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
      : clamp(0.08 + turnInt * 0.38 + rutSeverity * 0.14 - (carving01 - 0.65) * 0.22, 0.04, 0.88);
    let stability = clamp(0.97 - turnInt * 0.15 - rutSeverity * 0.08, 0.42, 1.0);
    let d = dBase;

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

    if (speedMs > maxSpeedMs) maxSpeedMs = speedMs;
    skidSum += skidRatio;

    if (airborne) {
      curJumpM += speedMs * dt;
      if (curJumpM > longestJumpM) longestJumpM = curJumpM;
    } else {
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

  const avgSpeedMs = targetEndS / Math.max(0.1, targetTotalTime);
  return {
    trace,
    telemetrySummary: {
      maxSpeedKmh: r2(maxSpeedMs * 3.6),
      avgSpeedKmh: r2(avgSpeedMs * 3.6),
      longestJumpM: r2(longestJumpM),
      avgSkidRatio: r3(trace.length ? skidSum / trace.length : 0.22),
    },
  };
}
