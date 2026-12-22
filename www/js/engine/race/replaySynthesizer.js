/**
 * Macro-Driven 2D Replay Synthesizer.
 * Converts an official Macro race run (exact finish time, splits, and DNF gate)
 * into a smooth 5 Hz curvilinear trace[] along the real course's terrain & FIS gates
 * so RaceViewer2D renders authentic carving lines, jumps, ruts, and ghosts
 * with 100% time parity and zero 50 Hz physics drift.
 *
 * Pure headless ES Module (zero DOM dependencies).
 */

import { createRng } from '../physics/prng.js';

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
  const stations = terrain?.stations;
  if (!Array.isArray(stations) || stations.length === 0) {
    return { s: sTarget, x: 0, y: sTarget, z: 1500 - sTarget * 0.25, widthM: 36, slopeRatio: 0.25, isJump: false };
  }
  if (sTarget <= stations[0].s) {
    const st = stations[0];
    return {
      s: sTarget,
      x: st.x ?? 0,
      y: st.y ?? sTarget,
      z: st.elevationM ?? st.z ?? 1500,
      widthM: st.widthM ?? 36,
      slopeRatio: Math.abs(Math.sin(st.pitchRad ?? 0.25)),
      isJump: Boolean(st.isJump || st.jumpZone || st.feature === 'jump'),
    };
  }
  const last = stations[stations.length - 1];
  if (sTarget >= last.s) {
    return {
      s: sTarget,
      x: last.x ?? 0,
      y: last.y ?? sTarget,
      z: last.elevationM ?? last.z ?? 1000,
      widthM: last.widthM ?? 36,
      slopeRatio: Math.abs(Math.sin(last.pitchRad ?? 0.22)),
      isJump: Boolean(last.isJump || last.jumpZone || last.feature === 'jump'),
    };
  }

  let lo = 0;
  let hi = stations.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (stations[mid].s <= sTarget) lo = mid;
    else hi = mid;
  }
  const a = stations[lo];
  const b = stations[hi];
  const ds = Math.max(1e-6, b.s - a.s);
  const u = clamp((sTarget - a.s) / ds, 0, 1);
  const elevA = a.elevationM ?? a.z ?? 1500;
  const elevB = b.elevationM ?? b.z ?? 1495;
  const slopeRatio = clamp(Math.abs(elevA - elevB) / ds, 0.04, 0.75);

  return {
    s: sTarget,
    x: lerp(a.x ?? 0, b.x ?? 0, u),
    y: lerp(a.y ?? a.s, b.y ?? b.s, u),
    z: lerp(elevA, elevB, u),
    widthM: lerp(a.widthM ?? 36, b.widthM ?? 36, u),
    slopeRatio,
    isJump: Boolean(a.isJump || b.isJump || a.jumpZone || b.jumpZone || a.feature === 'jump'),
  };
}

/**
 * Builds smooth gate-to-gate control anchors (s, d) passing cleanly outside
 * each FIS gate's turning pole while staying inside piste bounds.
 */
function buildLineAnchors(terrain, coursePlan, discipline, lineChoice, rand) {
  const finishS = Math.max(
    100,
    coursePlan?.finishS ?? terrain?.totalLengthM ?? 1200
  );
  const lineBias = lineChoice === 'tight' ? 0.65 : lineChoice === 'round' ? 1.45 : 1.0;
  const baseClearance =
    discipline === 'SL' ? 0.85 :
    discipline === 'GS' ? 1.55 :
    discipline === 'SG' ? 2.35 : 2.90;
  const clearance = baseClearance * lineBias;

  const anchors = [{ s: 0, d: 0 }];
  const gates = Array.isArray(coursePlan?.gates) ? coursePlan.gates : [];

  for (let i = 0; i < gates.length; i++) {
    const g = gates[i];
    if (!Number.isFinite(g?.s) || g.s <= 4 || g.s >= finishS - 4) continue;
    const innerD = g.d ?? g.innerD ?? g.centerD ?? 0;
    const sideSign =
      g.side === 'left' ? -1 :
      g.side === 'right' ? 1 :
      (innerD < 0 ? -1 : innerD > 0 ? 1 : (i % 2 === 0 ? -1 : 1));
    const st = sampleTerrainAtS(terrain, g.s);
    const halfW = Math.max(6, (st.widthM ?? 34) * 0.44);
    const jitter = (rand() - 0.5) * 0.45;
    const targetD = clamp(innerD + sideSign * clearance + jitter, -halfW, halfW);
    anchors.push({ s: g.s, d: targetD });
  }

  anchors.push({ s: finishS, d: 0 });
  return { anchors, finishS };
}

/** Smooth cosine-interpolated lateral position d(s) and approximate curvature |d'(s)|. */
function evalLateralLine(anchors, sTarget) {
  if (anchors.length <= 1) return { d: 0, turnIntensity: 0 };
  if (sTarget <= anchors[0].s) return { d: anchors[0].d, turnIntensity: 0 };
  const last = anchors[anchors.length - 1];
  if (sTarget >= last.s) return { d: last.d, turnIntensity: 0 };

  let lo = 0;
  let hi = anchors.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (anchors[mid].s <= sTarget) lo = mid;
    else hi = mid;
  }
  const a = anchors[lo];
  const b = anchors[hi];
  const span = Math.max(1e-3, b.s - a.s);
  const u = clamp((sTarget - a.s) / span, 0, 1);
  // Smoothstep cosine blend gives C1 continuous apex carving
  const c = 0.5 - 0.5 * Math.cos(Math.PI * u);
  const d = a.d + (b.d - a.d) * c;

  // Apex turn intensity peaks near gates (u near 0 or 1) and scales with lateral swing
  const lateralSwing = Math.abs(b.d - a.d) / Math.max(8, span);
  const apexWeight = Math.abs(Math.cos(Math.PI * u));
  const turnIntensity = clamp(lateralSwing * (0.45 + 0.95 * apexWeight), 0, 1.5);
  return { d, turnIntensity };
}

/**
 * Maps a spatial distance s to official Macro elapsed time t(s)
 * using sector splits when available, with slope/turn speed modulation.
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
  const { anchors, finishS } = buildLineAnchors(terrain, coursePlan, discipline, lineChoice, rand);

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

  // Build spatial grid at 4m intervals up to targetEndS to integrate realistic slope/turn speeds
  const stepM = 4.0;
  const numSteps = Math.max(20, Math.ceil(targetEndS / stepM));
  const sGrid = new Float64Array(numSteps + 1);
  const rawTGrid = new Float64Array(numSteps + 1);
  const rawVGrid = new Float64Array(numSteps + 1);
  const dGrid = new Float64Array(numSteps + 1);
  const turnGrid = new Float64Array(numSteps + 1);
  const jumpGrid = new Uint8Array(numSteps + 1);

  const isSpeed = discipline === 'DH' || discipline === 'SG';
  const carving01 = clamp((athlete?.extrinsic?.carvingEdgeFeel ?? 70) / 100, 0.2, 1.0);
  const rutSeverity = clamp(((bibNumber - 1) / 50) * (raceConditions?.rutMultiplier ?? 1.0), 0, 1.6);

  let prevSlope = sampleTerrainAtS(terrain, 0).slopeRatio;
  let airRemainM = 0;

  for (let i = 0; i <= numSteps; i++) {
    const s = (i === numSteps) ? targetEndS : (i / numSteps) * targetEndS;
    sGrid[i] = s;
    const st = sampleTerrainAtS(terrain, s);
    const lat = evalLateralLine(anchors, s);
    dGrid[i] = lat.d;
    turnGrid[i] = lat.turnIntensity;

    // Detect rollers/jumps on speed events from explicit jump tags or sudden crest drops
    const slopeDrop = st.slopeRatio - prevSlope;
    prevSlope = st.slopeRatio;
    if (isSpeed && airRemainM <= 0 && (st.isJump || (slopeDrop > 0.085 && s > 120 && s < finishS - 80))) {
      airRemainM = discipline === 'DH' ? (18 + rand() * 22) : (12 + rand() * 14);
    }
    if (airRemainM > 0) {
      jumpGrid[i] = 1;
      airRemainM -= stepM;
    }

    // Relative speed profile shaped by start ramp, slope, and turn tightness
    const startRamp = s < 32 ? (0.42 + 0.58 * (s / 32)) : 1.0;
    const slopeFactor = clamp(0.84 + st.slopeRatio * 0.72, 0.76, 1.24);
    const turnSlowdown = clamp(1.0 - lat.turnIntensity * (isSpeed ? 0.08 : 0.14), 0.78, 1.02);
    rawVGrid[i] = nominalAvgMs * startRamp * slopeFactor * turnSlowdown;

    if (i > 0) {
      const ds = sGrid[i] - sGrid[i - 1];
      const vMid = Math.max(2.5, 0.5 * (rawVGrid[i - 1] + rawVGrid[i]));
      rawTGrid[i] = rawTGrid[i - 1] + ds / vMid;
    }
  }

  // Piecewise time-warp to match exact Macro sector splits (if finished) and exact targetTotalTime
  const rawEndT = Math.max(0.1, rawTGrid[numSteps]);
  const checkpoints = [{ rawT: 0, officialT: 0 }];
  if (!isDnf && Array.isArray(macroSim.splits) && macroSim.splits.length > 0) {
    for (const sp of macroSim.splits) {
      if (!Number.isFinite(sp?.s) || !Number.isFinite(sp?.timeSec)) continue;
      if (sp.s <= 10 || sp.s >= targetEndS - 10 || sp.timeSec <= 0.5 || sp.timeSec >= targetTotalTime - 0.3) continue;
      const idx = clamp(Math.round((sp.s / targetEndS) * numSteps), 1, numSteps - 1);
      const rawAtSplit = rawTGrid[idx];
      if (rawAtSplit > checkpoints[checkpoints.length - 1].rawT + 0.05 &&
          sp.timeSec > checkpoints[checkpoints.length - 1].officialT + 0.05) {
        checkpoints.push({ rawT: rawAtSplit, officialT: sp.timeSec });
      }
    }
  }
  checkpoints.push({ rawT: rawEndT, officialT: targetTotalTime });

  // Map rawTGrid -> warped official time grid
  const tGrid = new Float64Array(numSteps + 1);
  let cpIdx = 0;
  for (let i = 0; i <= numSteps; i++) {
    const rt = rawTGrid[i];
    while (cpIdx < checkpoints.length - 2 && rt > checkpoints[cpIdx + 1].rawT) cpIdx++;
    const c0 = checkpoints[cpIdx];
    const c1 = checkpoints[cpIdx + 1];
    const u = clamp((rt - c0.rawT) / Math.max(1e-6, c1.rawT - c0.rawT), 0, 1);
    tGrid[i] = lerp(c0.officialT, c1.officialT, u);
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
    const t0 = tGrid[gIdx];
    const t1 = tGrid[Math.min(numSteps, gIdx + 1)];
    const u = t1 > t0 ? clamp((t - t0) / (t1 - t0), 0, 1) : 0;

    const s = isFinalSample ? targetEndS : lerp(sGrid[gIdx], sGrid[Math.min(numSteps, gIdx + 1)], u);
    const dBase = lerp(dGrid[gIdx], dGrid[Math.min(numSteps, gIdx + 1)], u);
    const dsStep = Math.max(0.1, sGrid[Math.min(numSteps, gIdx + 1)] - sGrid[gIdx]);
    const dtStep = Math.max(0.02, t1 - t0);
    const speedMs = clamp(dsStep / dtStep, 2.0, 44.5);
    const turnInt = lerp(turnGrid[gIdx], turnGrid[Math.min(numSteps, gIdx + 1)], u);
    const airborne = jumpGrid[gIdx] === 1 && !isFinalSample;

    const st = sampleTerrainAtS(terrain, s);
    let skidRatio = airborne
      ? 0
      : clamp(0.10 + turnInt * 0.42 + rutSeverity * 0.14 - (carving01 - 0.65) * 0.25, 0.04, 0.88);
    let stability = clamp(0.96 - turnInt * 0.16 - rutSeverity * 0.08, 0.42, 1.0);
    let d = dBase;

    // Dramatic visual wobble/washout in the final 1.2s before a DNF
    if (isDnf && t > targetTotalTime - 1.2) {
      const failFrac = clamp((t - (targetTotalTime - 1.2)) / 1.2, 0, 1);
      skidRatio = clamp(skidRatio + failFrac * 0.55, 0.15, 0.98);
      stability = clamp(stability * (1 - failFrac * 0.88), 0.05, 0.95);
      d += (macroSim.dnf?.reason === 'MISSED_GATE' ? 3.8 : 2.1) * failFrac;
    }

    const gLoad = airborne
      ? 0.0
      : r2(clamp(1.0 + turnInt * (speedMs / 20) * 1.15, 0.95, 3.25));

    if (speedMs > maxSpeedMs) maxSpeedMs = speedMs;
    skidSum += skidRatio;

    if (airborne) {
      curJumpM += speedMs * dt;
      if (curJumpM > longestJumpM) longestJumpM = curJumpM;
    } else {
      curJumpM = 0;
    }

    trace.push({
      t: r2(t),
      s: r2(s),
      d: r2(d),
      x: r2(st.x + d),
      y: r2(st.y),
      z: r2(st.z),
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
