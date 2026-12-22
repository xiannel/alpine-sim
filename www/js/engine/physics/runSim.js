import { DT, GRAVITY } from './constants.js';
import { createRng } from './prng.js';
import {
  normalizePhysicalSkier,
  normalizeRaceConditions,
  buildRutField,
  computeAeroForce,
  computeSnowAndTurnForces,
  evaluateCrashOutcome,
} from './forces.js';

function clamp(val, min, max) {
  return val < min ? min : val > max ? max : val;
}

/**
 * Builds the skier's inspected racing line d_plan(s) as a smooth C1 cubic Hermite spline
 * peaking cleanly inside each gate corridor without artificial cubic overshoot.
 */
function buildRacingLine(coursePlan, skier) {
  const discipline = coursePlan.discipline;
  const gates = coursePlan.gates;
  const finishS = coursePlan.finishS;
  const line = skier.tactics.lineChoice;
  const risk = skier.tactics.riskLevel;

  const baseClearance =
    discipline === 'SL'
      ? 0.45
      : discipline === 'GS'
      ? 0.95
      : discipline === 'SG'
      ? 1.55
      : 2.20;
  const lineMult = line === 'tight' ? 0.86 : line === 'round' ? 1.16 : 1.0;
  const riskTrim = 1.0 - 0.10 * (risk - 0.5);

  const knots = [{ s: 0, d: 0, forcedSlope: 0 }];

  for (let i = 0; i < gates.length; i += 1) {
    const g = gates[i];
    if (g.orientation === 'closed') {
      const push = line === 'tight' ? 0.25 : line === 'round' ? 0.50 : 0.35;
      knots.push({
        s: g.s,
        d: g.innerPole.d + g.crossDir * push,
        forcedSlope: g.crossDir * 0.22,
      });
    } else {
      const clearance = clamp(baseClearance * lineMult * riskTrim, 0.30, g.widthM * 0.45);
      const dirIntoGate = g.turnDir === -1 ? 1 : -1;
      const targetD = g.innerPole.d + dirIntoGate * clearance;
      knots.push({
        s: g.s,
        d: targetD,
        forcedSlope: null,
      });
    }
  }

  knots.push({ s: finishS, d: 0, forcedSlope: 0 });

  // Natural Catmull-Rom tangents (zero slope at alternating peaks -> true sinusoidal racing arc)
  const n = knots.length;
  const slopes = new Array(n).fill(0);
  const earlyBias =
    (0.03 + 0.04 * skier.skills.lineIQ) *
    (line === 'round' ? 1.25 : line === 'tight' ? 0.75 : 1.0);

  for (let i = 1; i < n - 1; i += 1) {
    if (knots[i].forcedSlope !== null) {
      slopes[i] = knots[i].forcedSlope;
      continue;
    }
    const prev = knots[i - 1];
    const curr = knots[i];
    const next = knots[i + 1];
    const dsSpan = Math.max(0.5, next.s - prev.s);
    const dsNext = Math.max(0.5, next.s - curr.s);

    const catmull = (next.d - prev.d) / dsSpan;
    const towardNext = (next.d - curr.d) / dsNext;
    const rawSlope = catmull * (1 - earlyBias) + towardNext * earlyBias;
    const maxSlope = discipline === 'SL' ? 0.55 : discipline === 'GS' ? 0.42 : 0.30;
    slopes[i] = clamp(rawSlope, -maxSlope, maxSlope);
  }

  function evalAt(sRaw) {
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
    const dx = Math.max(1e-4, k1.s - k0.s);
    const t = clamp((s - k0.s) / dx, 0, 1);
    const t2 = t * t;
    const t3 = t2 * t;

    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;

    const d = h00 * k0.d + h10 * dx * slopes[i] + h01 * k1.d + h11 * dx * slopes[i + 1];

    const dh00 = (6 * t2 - 6 * t) / dx;
    const dh10 = 3 * t2 - 4 * t + 1;
    const dh01 = (-6 * t2 + 6 * t) / dx;
    const dh11 = 3 * t2 - 2 * t;
    const dPrime = dh00 * k0.d + dh10 * slopes[i] + dh01 * k1.d + dh11 * slopes[i + 1];

    const d2h00 = (12 * t - 6) / (dx * dx);
    const d2h10 = (6 * t - 4) / dx;
    const d2h01 = (-12 * t + 6) / (dx * dx);
    const d2h11 = (6 * t - 2) / dx;
    const dDoublePrime =
      d2h00 * k0.d + d2h10 * slopes[i] + d2h01 * k1.d + d2h11 * slopes[i + 1];

    const curvature = dDoublePrime / Math.pow(1 + dPrime * dPrime, 1.5);
    return { d, dPrime, dDoublePrime, curvature };
  }

  return { evalAt };
}

function computeSkierControl({
  s,
  d,
  vS,
  vD,
  speed,
  racingLine,
  terrainPt,
  rutDepth,
  fatigue,
  stability,
  skier,
  discipline,
  visibility,
  rng,
}) {
  const lookAheadS =
    discipline === 'SL'
      ? clamp(speed * 0.08, 0.6, 1.4)
      : discipline === 'GS'
      ? clamp(speed * 0.10, 1.2, 2.5)
      : discipline === 'SG'
      ? clamp(speed * 0.12, 2.0, 3.8)
      : clamp(speed * 0.14, 2.8, 5.5);

  const nowRef = racingLine.evalAt(s);
  const aheadRef = racingLine.evalAt(s + lookAheadS);

  const composureShield = 0.45 + 0.55 * skier.skills.composure;
  const rattle = (1 - stability) * (1.2 - composureShield);
  const noiseScale =
    (0.14 * (1 - skier.skills.lineIQ) +
      0.16 * (1 - visibility) +
      0.18 * fatigue +
      0.32 * rattle) *
    (discipline === 'SL' ? 0.30 : 0.65);

  const perceivedErrD = (nowRef.d - d) + rng.gaussian(0, noiseScale * 0.20);
  const vDRef = vS * (0.70 * nowRef.dPrime + 0.30 * aheadRef.dPrime);

  const curvatureBlend = 0.60 * nowRef.dDoublePrime + 0.40 * aheadRef.dDoublePrime;
  const ffScale = 0.92 + 0.12 * skier.skills.lineIQ;
  const aDFeedforward = vS * vS * curvatureBlend * ffScale;

  const agilityResp = 0.84 + 0.34 * skier.skills.agility - 0.16 * fatigue;
  const kp = (discipline === 'SL' ? 18.0 : discipline === 'GS' ? 12.0 : discipline === 'SG' ? 7.5 : 5.0) * agilityResp;
  const kd = (discipline === 'SL' ? 8.0 : discipline === 'GS' ? 6.2 : discipline === 'SG' ? 4.8 : 3.8) * agilityResp;

  const camberComp =
    -GRAVITY * Math.sin(terrainPt.camberRad) * Math.cos(terrainPt.pitchRad) * (0.75 + 0.22 * skier.skills.lineIQ);
  const curveComp = vS * vS * terrainPt.curvatureH * (0.80 + 0.18 * skier.skills.lineIQ);

  const aDTrack =
    aDFeedforward +
    kp * perceivedErrD +
    kd * (vDRef - vD) +
    camberComp +
    curveComp;

  const phiCurrent = Math.atan2(vD, Math.max(0.5, vS));
  const rawLatAccel = aDTrack / Math.max(0.45, Math.cos(phiCurrent));

  const maxCmdG =
    (discipline === 'SL' ? 2.85 : discipline === 'GS' ? 2.60 : discipline === 'SG' ? 2.25 : 1.95) *
    (0.86 + 0.26 * skier.tactics.riskLevel);
  const desiredLatAccel = clamp(rawLatAccel, -maxCmdG * GRAVITY, maxCmdG * GRAVITY);

  // Lookahead curvature speed control
  const previewSpan =
    discipline === 'SL' ? 12 : discipline === 'GS' ? 28 : discipline === 'SG' ? 44 : 65;
  let peakKappa = Math.abs(nowRef.curvature);
  for (let k = 1; k <= 5; k += 1) {
    const p = racingLine.evalAt(s + (previewSpan * k) / 5);
    const kpAbs = Math.abs(p.curvature);
    if (kpAbs > peakKappa) peakKappa = kpAbs;
  }

  const safeLatG =
    (discipline === 'SL' ? 1.64 : discipline === 'GS' ? 2.05 : discipline === 'SG' ? 1.82 : 1.68) * Math.cos(terrainPt.pitchRad) *
    (0.93 + 0.12 * skier.tactics.riskLevel) *
    (0.90 + 0.18 * skier.skills.carving) *
    (1.0 - 0.08 * rutDepth - 0.07 * fatigue);

  const vCurveSafe = peakKappa > 1e-4 ? Math.sqrt((safeLatG * GRAVITY) / peakKappa) : 99;
  const lineSlip = Math.abs(nowRef.d - d);
  const slipThreshold = discipline === 'SL' ? 0.65 : discipline === 'GS' ? 1.35 : 2.4;

  let intentionalBrakeG = 0;
  if (speed > vCurveSafe) {
    const overspeed = (speed - vCurveSafe) / Math.max(5, vCurveSafe);
    intentionalBrakeG = clamp(overspeed * (discipline === 'SL' ? 1.15 : 1.00), 0, 0.85);
  }
  if (lineSlip > slipThreshold) {
    intentionalBrakeG = clamp(
      intentionalBrakeG + ((lineSlip - slipThreshold) / slipThreshold) * 0.38,
      0,
      0.95
    );
  }

  const turnIntensity = clamp(Math.abs(desiredLatAccel) / (1.35 * GRAVITY), 0, 1);
  let tuckFactor = 0;
  if (discipline === 'DH') {
    tuckFactor = clamp(
      (0.90 - 0.52 * turnIntensity - 0.45 * intentionalBrakeG) * (0.84 + 0.20 * skier.tactics.tuckAggression),
      0.10,
      1.0
    );
  } else if (discipline === 'SG') {
    tuckFactor = clamp(
      (0.76 - 0.56 * turnIntensity - 0.45 * intentionalBrakeG) * (0.80 + 0.24 * skier.tactics.tuckAggression),
      0.05,
      0.95
    );
  } else if (discipline === 'GS') {
    tuckFactor = clamp(
      (0.32 - 0.42 * turnIntensity) * (0.65 + 0.40 * skier.tactics.tuckAggression),
      0.0,
      0.50
    );
  } else {
    tuckFactor = 0.05;
  }

  return {
    desiredLatAccel,
    intentionalBrakeG,
    tuckFactor,
  };
}

function checkGateCrossing({ gate, prevS, prevD, s, d, discipline, rutDepth, fatigue, skier, rng }) {
  if (gate.orientation === 'open') {
    if (prevS < gate.s && s >= gate.s) {
      const frac = clamp((gate.s - prevS) / Math.max(1e-6, s - prevS), 0, 1);
      const dCross = prevD + (d - prevD) * frac;

      const outerTol = discipline === 'SL' ? 0.35 : 0.55;
      const minOk =
        gate.turnDir === -1 ? gate.innerPole.d - 0.08 : gate.outerPole.d - outerTol;
      const maxOk =
        gate.turnDir === -1 ? gate.outerPole.d + outerTol : gate.innerPole.d + 0.08;

      if (dCross < minOk || dCross > maxOk) {
        return { event: 'missed', dCross };
      }

      const distToInner = Math.abs(dCross - gate.innerPole.d);
      const slPushRut = discipline === 'SL' ? (Math.max(0, skier.tactics.riskLevel - 0.58) * 0.18 + Math.max(0, rutDepth - 0.08) * 0.16) : 0;
      const straddleZone = discipline === 'SL' ? (0.120 + slPushRut) : discipline === 'GS' ? 0.060 : 0.0;
      if (straddleZone > 0 && distToInner < straddleZone) {
        const proximity = 1 - distToInner / straddleZone;
        const riskFactor = 0.001 + 0.028 * Math.max(0, skier.tactics.riskLevel - 0.30) + 0.16 * Math.max(0, skier.tactics.riskLevel - 0.58) + 0.022 * rutDepth + 0.12 * Math.max(0, rutDepth - 0.08) + 0.018 * fatigue;
        const skillResist = 0.60 + 0.58 * skier.skills.agility;
        const straddleProb = clamp((proximity * riskFactor) / skillResist, 0.0002, 0.12);
        if (rng.chance(straddleProb)) {
          return { event: 'straddle', dCross };
        }
      }

      return { event: 'cleared', dCross };
    }
    return { event: 'pending' };
  }

  // Closed (vertical) SL gate
  const dLine = gate.innerPole.d;
  const sMin = gate.innerPole.s - 0.8;
  const sMax = gate.outerPole.s + 1.0;

  if (s >= sMin && prevS <= sMax) {
    const prevSide = (prevD - dLine) * gate.crossDir;
    const currSide = (d - dLine) * gate.crossDir;
    if ((prevSide <= 0.30 && currSide > -0.10) || (s >= gate.s && currSide > 0.02)) {
      const poleDist = Math.min(Math.abs(s - gate.innerPole.s), Math.abs(s - gate.outerPole.s));
      if (poleDist < 0.18) {
        const prob = clamp(
          (0.003 + 0.021 * skier.tactics.riskLevel + 0.10 * Math.max(0, skier.tactics.riskLevel - 0.58) + 0.019 * rutDepth + 0.08 * Math.max(0, rutDepth - 0.08)) / (0.62 + 0.54 * skier.skills.agility),
          0.006,
          0.22
        );
        if (rng.chance(prob)) {
          return { event: 'straddle', dCross: dLine };
        }
      }
      return { event: 'cleared', dCross: dLine };
    }
  }

  if (s > sMax) {
    return { event: 'missed', dCross: d };
  }

  return { event: 'pending' };
}

export function simulateRun({
  terrain,
  coursePlan,
  physicalSkier,
  raceConditions = {},
  seed = 'run-1',
  recordTrace = false,
  traceHz = 5,
}) {
  const discipline = coursePlan.discipline;
  const skier = normalizePhysicalSkier(physicalSkier, discipline);
  const conditions = normalizeRaceConditions(raceConditions, terrain);
  const rng = createRng(`${seed}:${coursePlan.seed}:${skier.id}:bib${conditions.bibNumber}`);
  const rutField = buildRutField(terrain, coursePlan, conditions);
  const racingLine = buildRacingLine(coursePlan, skier);

  const gates = coursePlan.gates;
  const finishS = coursePlan.finishS;
  const sectors = terrain.course.sectors || [];

  let t = 0;
  let s = 0;
  let d = 0;
  let vS = 2.6 + 1.5 * skier.skills.startExplosiveness;
  let vD = 0;

  let airborne = false;
  let zAir = terrain.sample(0, 0).z;
  let vzAir = 0;
  let jumpStartS = 0;
  let jumpAirTime = 0;

  let fatigue = 0;
  let stability = 1.0;

  let gateIdx = 0;
  let nextSectorIdx = 0;
  const splits = [];

  let maxSpeedMs = vS;
  let maxGLoad = 1.0;
  let sumSkid = 0;
  let snowTicks = 0;
  let sumRut = 0;
  let jumpsCount = 0;
  let longestJumpM = 0;
  let totalAirTimeSec = 0;
  let minStability = 1.0;

  const trace = recordTrace ? [] : null;
  const traceEveryTicks = Math.max(1, Math.round((1 / DT) / traceHz));

  const maxTicks = Math.ceil(360 / DT);
  let dnf = null;
  let finishTimeSec = null;

  for (let tick = 0; tick < maxTicks; tick += 1) {
    const prevS = s;
    const prevD = d;
    const prevT = t;

    const pt = terrain.sample(s, d);
    const rutDepth = rutField.sample(s);
    const speed = Math.hypot(vS, vD);

    if (speed > maxSpeedMs) maxSpeedMs = speed;
    sumRut += rutDepth;

    if (!pt.inBounds) {
      const outcome = evaluateCrashOutcome({
        crashType: 'OUT_OF_BOUNDS',
        speedMs: speed,
        gLoad: Math.max(2.5, speed * 0.14),
        skier,
        discipline,
        rng,
      });
      dnf = {
        reason: 'CRASH',
        crashType: 'OUT_OF_BOUNDS',
        gateIndex: gateIdx + 1,
        s: Number(s.toFixed(1)),
        d: Number(d.toFixed(2)),
        speedKmh: Number((speed * 3.6).toFixed(1)),
        ...outcome,
      };
      break;
    }

    const ctrl = computeSkierControl({
      s,
      d,
      vS,
      vD,
      speed,
      racingLine,
      terrainPt: pt,
      rutDepth,
      fatigue,
      stability,
      skier,
      discipline,
      visibility: conditions.visibility,
      rng,
    });

    const aero = computeAeroForce({
      terrainPt: pt,
      vS,
      vD,
      tuckFactor: airborne ? Math.max(0.35, ctrl.tuckFactor * 0.8) : ctrl.tuckFactor,
      skier,
      conditions,
      discipline,
    });

    let gLoad = 1.0;
    let tickSkid = 0;

    if (!airborne) {
      const gNormal = GRAVITY * Math.cos(pt.pitchRad) * Math.cos(pt.camberRad);
      const absorbBonus =
        pt.curvatureV > 0
          ? 1.4 + 2.6 * skier.tactics.jumpAbsorption * skier.skills.airSense
          : 0;
      const normalAccel = gNormal - vS * vS * pt.curvatureV + absorbBonus;

      if (normalAccel <= 0 && pt.curvatureV > 0.006 && vS > 11.0) {
        airborne = true;
        zAir = pt.z + 0.04;
        const lipVz = vS * pt.tangent.z + vD * pt.right.z;
        const absorptionDrop = 0.65 * skier.tactics.jumpAbsorption * skier.skills.airSense;
        vzAir = lipVz - absorptionDrop;
        jumpStartS = s;
        jumpAirTime = 0;
        jumpsCount += 1;
      } else {
        const normalForceN = Math.max(40, skier.massKg * Math.max(0.4, normalAccel));
        gLoad = normalForceN / (skier.massKg * GRAVITY);

        const snow = computeSnowAndTurnForces({
          normalForceN,
          speed,
          desiredLatAccel: ctrl.desiredLatAccel,
          terrainPt: pt,
          rutDepth,
          fatigue,
          skier,
          conditions,
          discipline,
        });

        tickSkid = snow.skidRatio;
        sumSkid += tickSkid;
        snowTicks += 1;

        const brakeDragN = ctrl.intentionalBrakeG * skier.massKg * GRAVITY;
        const totalDragN = snow.totalTangentialDragN + brakeDragN;

        const invSpd = speed > 1e-4 ? 1 / speed : 0;
        const uS = speed > 1e-4 ? vS * invSpd : 1;
        const uD = speed > 1e-4 ? vD * invSpd : 0;
        const pS = -uD;
        const pD = uS;

        const startPushN =
          t < 1.4
            ? skier.massKg * (2.6 + 2.2 * skier.skills.startExplosiveness) * (1 - t / 1.4)
            : 0;
        const flatPoleN =
          pt.pitchDeg < 4.5 && speed < 14
            ? skier.massKg * (1.2 + 1.0 * skier.skills.strength)
            : 0;

        const gS = GRAVITY * Math.sin(pt.pitchRad);
        const gD = GRAVITY * Math.sin(pt.camberRad) * Math.cos(pt.pitchRad);

        const totalFS =
          skier.massKg * gS +
          aero.fS +
          startPushN +
          flatPoleN -
          totalDragN * uS +
          snow.latForceN * pS;

        const totalFD =
          skier.massKg * gD +
          aero.fD -
          totalDragN * uD +
          snow.latForceN * pD;

        const omegaTrack = vS * pt.curvatureH;
        const aS = totalFS / skier.massKg + vD * omegaTrack;
        const aD = totalFD / skier.massKg - vS * omegaTrack;

        vS += aS * DT;
        vD += aD * DT;
        if (vS < 0.25) vS = 0.25;

        const latG = Math.abs(snow.latForceN) / (skier.massKg * GRAVITY);
        gLoad = Math.hypot(gLoad, latG);
        if (gLoad > maxGLoad) maxGLoad = gLoad;

        const endurScale = 1.35 - 0.70 * skier.skills.endurance;
        const stiffCost = 0.90 + 0.22 * skier.equipment.stiffness;
        const baseDrain =
          discipline === 'DH'
            ? 0.0020
            : discipline === 'SG'
            ? 0.0026
            : discipline === 'GS'
            ? 0.0032
            : 0.0038;
        fatigue = clamp(
          fatigue + DT * baseDrain * (0.45 + 0.35 * gLoad * gLoad) * endurScale * stiffCost,
          0,
          1
        );

        const normalG = clamp(normalForceN / (skier.massKg * GRAVITY), 0.15, 1.35);
        const overload = clamp(snow.loadRatio - (0.85 - 0.12 * rutDepth), 0, 1.5);
        const rutShock =
          rutDepth *
          (speed / (discipline === 'SL' ? 18 : 34)) *
          Math.max(0, 1.05 - skier.skills.balance) *
          (0.6 + 0.8 * skier.tactics.riskLevel);

        const chatterHit =
          overload > 0
            ? overload * normalG * (2.0 + 2.0 * skier.tactics.riskLevel + 1.2 * fatigue) * (1.25 - 0.55 * skier.skills.balance)
            : 0;

        let microBump =
          rutShock > 0.18 && rng.chance(DT * (0.18 + 0.65 * skier.tactics.riskLevel) * rutDepth)
            ? rng.range(0.08, 0.24) * (1.15 - 0.55 * skier.skills.balance)
            : 0;

        // Dynamic edge-catch / washout bobble under real turn load or high-speed compression
        if (latG > 0.72 || (speed > 23 && gLoad > 1.25)) {
          const pushRutMult =
            discipline === 'DH' ? 1.0
              : (1.0
                + (discipline === 'SG' ? 6.8 : discipline === 'GS' ? 4.4 : 9.0) * Math.max(0, skier.tactics.riskLevel - 0.58)
                + (discipline === 'SG' ? 6.0 : discipline === 'GS' ? 3.2 : 6.5) * Math.max(0, rutDepth - 0.08));
          const discHazard =
            (discipline === 'SG' ? 0.0145 : discipline === 'DH' ? 0.0110 : discipline === 'GS' ? 0.0155 : 0.0036) * pushRutMult;
          const loadDrive = clamp(
            Math.max(0, latG - 0.55) * 0.65 + snow.skidRatio * 1.15 + Math.max(0, speed - 24) * 0.032,
            0.18,
            2.4
          );
          const riskDrive = 0.40 + 1.25 * Math.pow(skier.tactics.riskLevel, 1.35);
          const skillVuln =
            clamp(1.38 - 0.72 * skier.skills.balance - 0.24 * skier.skills.composure, 0.34, 1.25) *
            (1.0 + Math.max(0, 0.90 - skier.equipment.edgeSharpness) * 1.5);
          const envMult =
            (1.0 + 0.55 * rutDepth + 0.45 * fatigue) *
            (1.0 + Math.max(0, 0.85 - conditions.visibility) * 0.75);
          const bobbleProb = DT * discHazard * loadDrive * riskDrive * skillVuln * envMult;
          if (rng.chance(bobbleProb)) {
            const severity = rng.range(0.32, 0.66) * (1.18 - 0.42 * skier.skills.balance);
            microBump += severity;
            // Realistic recovery scrub on a saved bobble
            vS *= 1.0 - clamp(severity * 0.045, 0.008, 0.035);
            // Unrecoverable edge-catch / washout if already destabilized or critical blow-out
            const critProb = clamp(
              0.16 + 0.26 * skier.tactics.riskLevel + 0.24 * snow.skidRatio + 0.14 * rutDepth - 0.22 * skier.skills.balance,
              0.05,
              0.78
            );
            if (stability - microBump < 0.22 || rng.chance(critProb)) {
              microBump = stability + 0.05;
            }
          }
        }

        const recommendedDin = clamp(skier.massKg / 6.2, 8, 18);
        if (
          skier.equipment.dinSetting < recommendedDin - 2.5 &&
          gLoad > 2.2 &&
          rutDepth > 0.35 &&
          rng.chance(DT * 0.04 * (recommendedDin - skier.equipment.dinSetting))
        ) {
          dnf = {
            reason: 'BINDING_PRERELEASE',
            crashType: 'BINDING_PRERELEASE',
            gateIndex: gateIdx + 1,
            s: Number(s.toFixed(1)),
            d: Number(d.toFixed(2)),
            speedKmh: Number((speed * 3.6).toFixed(1)),
            bindingReleased: true,
            impactG: Number(gLoad.toFixed(2)),
            injury: { injured: false, severity: 'none', bodyPart: null, recoveryDays: 0 },
          };
          break;
        }

        const recoverRate =
          (0.30 + 0.26 * skier.skills.balance + 0.15 * skier.skills.composure) * (1 - 0.35 * fatigue);
        stability = clamp(
          stability + (recoverRate - chatterHit - rutShock * 0.55) * DT - microBump,
          0,
          1
        );

        if (stability < minStability) minStability = stability;

        if (stability <= 0.001) {
          const crashType = snow.skidRatio > 0.72 ? 'WASHOUT' : 'EDGE_CATCH';
          const outcome = evaluateCrashOutcome({
            crashType,
            speedMs: speed,
            gLoad,
            skier,
            discipline,
            rng,
          });
          dnf = {
            reason: 'CRASH',
            crashType,
            gateIndex: gateIdx + 1,
            s: Number(s.toFixed(1)),
            d: Number(d.toFixed(2)),
            speedKmh: Number((speed * 3.6).toFixed(1)),
            ...outcome,
          };
          break;
        }
      }
    }

    if (airborne) {
      const aS = aero.fS / skier.massKg;
      const aD = aero.fD / skier.massKg;
      vS = Math.max(2.0, vS + aS * DT);
      vD += aD * DT;

      vzAir -= GRAVITY * DT;
      zAir += vzAir * DT;
      jumpAirTime += DT;
      totalAirTimeSec += DT;
      gLoad = 0;
    }

    const lameScale = clamp(1 - d * pt.curvatureH, 0.55, 1.45);
    s += (vS / lameScale) * DT;
    d += vD * DT;
    t += DT;

    if (airborne) {
      const landPt = terrain.sample(s, d);
      if (zAir <= landPt.z && jumpAirTime > 0.06) {
        airborne = false;
        const jumpDistM = Math.max(0, s - jumpStartS);
        if (jumpDistM > longestJumpM) longestJumpM = jumpDistM;

        const surfaceVz = vS * landPt.tangent.z + vD * landPt.right.z;
        const verticalImpact = Math.max(0, surfaceVz - vzAir);
        const normalImpact = verticalImpact * landPt.normal.z;

        const impactG = 1.0 + normalImpact * (0.48 - 0.16 * skier.skills.airSense);
        if (impactG > maxGLoad) maxGLoad = impactG;

        const speedScrub = clamp(normalImpact * (0.022 - 0.008 * skier.skills.airSense), 0, 0.14);
        vS *= 1 - speedScrub;
        vD *= 1 - speedScrub * 0.5;

        const landShock =
          Math.max(0, normalImpact - (2.8 + 2.2 * skier.skills.airSense)) *
          (0.11 - 0.04 * skier.skills.strength);
        stability = clamp(stability - landShock, 0, 1);
        if (stability < minStability) minStability = stability;

        if (stability <= 0.001) {
          const outcome = evaluateCrashOutcome({
            crashType: 'LANDING_IMPACT',
            speedMs: Math.hypot(vS, vD),
            gLoad: impactG,
            skier,
            discipline,
            rng,
          });
          dnf = {
            reason: 'CRASH',
            crashType: 'LANDING_IMPACT',
            gateIndex: gateIdx + 1,
            s: Number(s.toFixed(1)),
            d: Number(d.toFixed(2)),
            speedKmh: Number((Math.hypot(vS, vD) * 3.6).toFixed(1)),
            ...outcome,
          };
          break;
        }
      }
    }

    while (gateIdx < gates.length) {
      const check = checkGateCrossing({
        gate: gates[gateIdx],
        prevS,
        prevD,
        s,
        d,
        discipline,
        rutDepth,
        fatigue,
        skier,
        rng,
      });

      if (check.event === 'cleared') {
        gateIdx += 1;
        continue;
      }
      if (check.event === 'missed' || check.event === 'straddle') {
        dnf = {
          reason: check.event === 'straddle' ? 'STRADDLE' : 'MISSED_GATE',
          crashType: null,
          gateIndex: gates[gateIdx].index,
          s: Number(gates[gateIdx].s.toFixed(1)),
          d: Number(check.dCross.toFixed(2)),
          speedKmh: Number((Math.hypot(vS, vD) * 3.6).toFixed(1)),
          bindingReleased: false,
          impactG: 0,
          injury: { injured: false, severity: 'none', bodyPart: null, recoveryDays: 0 },
        };
        break;
      }
      break;
    }

    if (dnf) break;

    while (nextSectorIdx < sectors.length && s >= sectors[nextSectorIdx].endS) {
      const sec = sectors[nextSectorIdx];
      const frac = clamp((sec.endS - prevS) / Math.max(1e-6, s - prevS), 0, 1);
      const splitTime = prevT + frac * DT;
      splits.push({
        sectorId: sec.id,
        sectorName: sec.name,
        s: sec.endS,
        timeSec: Number(splitTime.toFixed(3)),
        speedKmh: Number((Math.hypot(vS, vD) * 3.6).toFixed(1)),
      });
      nextSectorIdx += 1;
    }

    if (recordTrace && tick % traceEveryTicks === 0) {
      const pos = terrain.sample(s, d);
      trace.push({
        t: Number(t.toFixed(2)),
        s: Number(s.toFixed(2)),
        d: Number(d.toFixed(2)),
        x: Number(pos.x.toFixed(2)),
        y: Number(pos.y.toFixed(2)),
        z: Number((airborne ? zAir : pos.z).toFixed(2)),
        speedMs: Number(Math.hypot(vS, vD).toFixed(2)),
        airborne,
        skidRatio: Number(tickSkid.toFixed(2)),
        gLoad: Number(gLoad.toFixed(2)),
        stability: Number(stability.toFixed(2)),
      });
    }

    if (s >= finishS) {
      const frac = clamp((finishS - prevS) / Math.max(1e-6, s - prevS), 0, 1);
      finishTimeSec = prevT + frac * DT;
      break;
    }
  }

  if (!dnf && finishTimeSec === null) {
    dnf = {
      reason: 'STALLED',
      crashType: null,
      gateIndex: gateIdx + 1,
      s: Number(s.toFixed(1)),
      d: Number(d.toFixed(2)),
      speedKmh: Number((Math.hypot(vS, vD) * 3.6).toFixed(1)),
      bindingReleased: false,
      impactG: 0,
      injury: { injured: false, severity: 'none', bodyPart: null, recoveryDays: 0 },
    };
  }

  const finished = !dnf && finishTimeSec !== null;
  const elapsedSec = finished ? finishTimeSec : t;
  const avgSpeedKmh = elapsedSec > 0 ? ((finished ? finishS : s) / elapsedSec) * 3.6 : 0;

  return {
    status: finished ? 'FINISHED' : 'DNF',
    discipline,
    venueId: terrain.venue.id,
    courseId: terrain.course.id,
    skierId: skier.id,
    bibNumber: conditions.bibNumber,
    timeSec: finished ? Number(finishTimeSec.toFixed(3)) : null,
    dnf,
    splits,
    telemetrySummary: {
      avgSpeedKmh: Number(avgSpeedKmh.toFixed(1)),
      maxSpeedKmh: Number((maxSpeedMs * 3.6).toFixed(1)),
      maxGLoad: Number(maxGLoad.toFixed(2)),
      avgSkidRatio: snowTicks > 0 ? Number((sumSkid / snowTicks).toFixed(3)) : 0,
      gatesCleared: gateIdx,
      totalGates: gates.length,
      jumpsCount,
      longestJumpM: Number(longestJumpM.toFixed(1)),
      totalAirTimeSec: Number(totalAirTimeSec.toFixed(2)),
      minStability: Number(minStability.toFixed(2)),
      endFatigue: Number(fatigue.toFixed(2)),
      avgRutDepth: snowTicks > 0 ? Number((sumRut / Math.max(1, snowTicks)).toFixed(3)) : 0,
    },
    trace,
  };
}
