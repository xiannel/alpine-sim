import { DISCIPLINE_RULES } from './constants.js';
import { createRng } from './prng.js';

function clamp(val, min, max) {
  return val < min ? min : val > max ? max : val;
}

export const SETTER_PROFILES = Object.freeze({
  classic: Object.freeze({
    id: 'classic',
    name: 'Classic Balanced',
    spacingBias: 0.0,
    offsetScale: 1.0,
    tempoVariance: 0.14,
    comboRate: 1.0,
  }),
  turny: Object.freeze({
    id: 'turny',
    name: 'Technical / Turny',
    spacingBias: -0.45,
    offsetScale: 1.20,
    tempoVariance: 0.16,
    comboRate: 1.25,
  }),
  fast: Object.freeze({
    id: 'fast',
    name: 'Fast / Gliding',
    spacingBias: 0.50,
    offsetScale: 0.78,
    tempoVariance: 0.10,
    comboRate: 0.70,
  }),
  rhythmic_trap: Object.freeze({
    id: 'rhythmic_trap',
    name: 'Rhythmic Trap',
    spacingBias: -0.10,
    offsetScale: 1.08,
    tempoVariance: 0.28,
    comboRate: 1.35,
  }),
});

// Half-offsets from fall-line corridor center (gate-to-gate lateral swing ≈ 2 * baseOffsetM)
const DISCIPLINE_CONFIG = Object.freeze({
  DH: {
    startBufferM: 52,
    finishBufferM: 58,
    safetyMarginM: 4.0,
    spacingMinM: 50,
    spacingMaxM: 145,
    widthMinM: 8.5,
    widthMaxM: 11.5,
    baseOffsetM: 4.5,
    minOffsetM: 1.6,
    maxOffsetM: 7.4,
    apexMarginM: 1.5,
  },
  SG: {
    startBufferM: 36,
    finishBufferM: 46,
    safetyMarginM: 3.5,
    spacingMinM: 32,
    spacingMaxM: 70,
    widthMinM: 6.2,
    widthMaxM: 7.8,
    baseOffsetM: 4.2,
    minOffsetM: 1.8,
    maxOffsetM: 6.6,
    apexMarginM: 1.2,
  },
  GS: {
    startBufferM: 22,
    finishBufferM: 28,
    safetyMarginM: 2.5,
    spacingMinM: 19.5,
    spacingMaxM: 31.5,
    widthMinM: 4.5,
    widthMaxM: 7.2,
    baseOffsetM: 4.3,
    minOffsetM: 2.0,
    maxOffsetM: 6.2,
    apexMarginM: 0.85,
  },
  SL: {
    startBufferM: 11,
    finishBufferM: 16,
    safetyMarginM: 2.0,
    spacingMinM: 6.8,
    spacingMaxM: 12.6,
    widthMinM: 4.2,
    widthMaxM: 5.5,
    baseOffsetM: 1.50,
    minOffsetM: 0.75,
    maxOffsetM: 2.55,
    apexMarginM: 0.42,
  },
});

function findJumpHazard(features, s, discipline) {
  if (discipline !== 'DH' && discipline !== 'SG') return null;
  const landingClearM = discipline === 'DH' ? 58 : 40;
  for (let i = 0; i < features.length; i += 1) {
    const f = features[i];
    if (f.type !== 'jump') continue;
    const dangerStart = f.centerS - 10;
    const dangerEnd = f.centerS + landingClearM;
    if (s >= dangerStart && s <= dangerEnd) {
      return { feature: f, dangerStart, dangerEnd };
    }
  }
  return null;
}

function getSafeInnerBounds(samplePt, turnDir, gateWidthM, baseMarginM) {
  const camberDeg = samplePt.camberDeg;
  const leftMargin = baseMarginM + (camberDeg < -6 ? Math.min(2.5, (-camberDeg - 6) * 0.25) : 0);
  const rightMargin = baseMarginM + (camberDeg > 6 ? Math.min(2.5, (camberDeg - 6) * 0.25) : 0);

  const pisteMinD = -samplePt.widthLeftM + leftMargin;
  const pisteMaxD = samplePt.widthRightM - rightMargin;

  let minInnerD;
  let maxInnerD;
  if (turnDir === -1) {
    minInnerD = pisteMinD;
    maxInnerD = pisteMaxD - gateWidthM;
  } else {
    minInnerD = pisteMinD + gateWidthM;
    maxInnerD = pisteMaxD;
  }

  if (minInnerD > maxInnerD) {
    const mid = 0.5 * (pisteMinD + pisteMaxD);
    return { minInnerD: mid, maxInnerD: mid, pisteMinD, pisteMaxD };
  }
  return { minInnerD, maxInnerD, pisteMinD, pisteMaxD };
}

function makeOpenGate(terrain, { index, color, kind, s, turnDir, dInner, widthM, apexMarginM, prevGate }) {
  const dOuter = turnDir === -1 ? dInner + widthM : dInner - widthM;
  const innerPt = terrain.sample(s, dInner);
  const outerPt = terrain.sample(s, dOuter);

  const apexD = turnDir === -1
    ? dInner + Math.min(apexMarginM, widthM * 0.35)
    : dInner - Math.min(apexMarginM, widthM * 0.35);

  const spacingFromPrevM = prevGate
    ? Math.hypot(innerPt.x - prevGate.innerPole.x, innerPt.y - prevGate.innerPole.y, innerPt.z - prevGate.innerPole.z)
    : s;
  const offsetFromPrevM = prevGate ? Math.abs(dInner - prevGate.innerPole.d) : Math.abs(dInner);

  return {
    index,
    color,
    kind,
    comboId: null,
    orientation: 'open',
    s,
    turnDir,
    widthM,
    innerPole: { s, d: dInner, x: innerPt.x, y: innerPt.y, z: innerPt.z },
    outerPole: { s, d: dOuter, x: outerPt.x, y: outerPt.y, z: outerPt.z },
    passMinD: Math.min(dInner, dOuter),
    passMaxD: Math.max(dInner, dOuter),
    apexS: s,
    apexD,
    spacingFromPrevM,
    offsetFromPrevM,
    sectorId: innerPt.sector?.id ?? null,
  };
}

function makeClosedGate(terrain, { index, color, kind, comboId, sCenter, dLine, widthM, crossDir, prevGate }) {
  const halfW = widthM * 0.5;
  const sUp = clamp(sCenter - halfW, 0, terrain.course.lengthM);
  const sDown = clamp(sCenter + halfW, 0, terrain.course.lengthM);

  const upPt = terrain.sample(sUp, dLine);
  const downPt = terrain.sample(sDown, dLine);
  const midPt = terrain.sample(sCenter, dLine);

  const turnDir = crossDir === 1 ? -1 : 1;

  const spacingFromPrevM = prevGate
    ? Math.hypot(midPt.x - prevGate.innerPole.x, midPt.y - prevGate.innerPole.y, midPt.z - prevGate.innerPole.z)
    : sCenter;

  return {
    index,
    color,
    kind,
    comboId,
    orientation: 'closed',
    s: sCenter,
    turnDir,
    crossDir,
    widthM,
    innerPole: { s: sUp, d: dLine, x: upPt.x, y: upPt.y, z: upPt.z },
    outerPole: { s: sDown, d: dLine, x: downPt.x, y: downPt.y, z: downPt.z },
    passMinD: dLine - 2.5,
    passMaxD: dLine + 2.5,
    apexS: sCenter,
    apexD: dLine + crossDir * 0.45,
    spacingFromPrevM,
    offsetFromPrevM: prevGate ? Math.abs(dLine - prevGate.innerPole.d) : Math.abs(dLine),
    sectorId: midPt.sector?.id ?? null,
  };
}

function getTargetGateBand(discipline, terrain) {
  const drop = terrain.course.verticalDropM;
  const usableLen =
    terrain.course.lengthM -
    DISCIPLINE_CONFIG[discipline].startBufferM -
    DISCIPLINE_CONFIG[discipline].finishBufferM;

  if (discipline === 'SL') {
    const min = Math.max(24, Math.floor(drop * 0.30) - 3);
    const max = Math.max(min + 4, Math.ceil(drop * 0.35) + 3);
    return { min, max };
  }
  if (discipline === 'GS') {
    const min = Math.max(18, Math.floor(drop * 0.11));
    const max = Math.max(min + 4, Math.ceil(drop * 0.15));
    return { min, max };
  }
  if (discipline === 'SG') {
    // FIS ICR SG: >=6-7% of vertical drop (~35-48 gates at WC, always fewer than GS)
    const min = Math.max(16, Math.floor(drop * 0.062));
    const max = Math.max(min + 6, Math.ceil(drop * 0.088));
    return { min, max };
  }
  // FIS ICR DH: open gliding stretches + speed-control corners (~32-44 gates at WC)
  const min = Math.max(14, Math.floor(usableLen / 112));
  const max = Math.max(min + 8, Math.ceil(usableLen / 66));
  return { min, max };
}

function generateSlalomGates(terrain, rng, profile, gender) {
  const cfg = DISCIPLINE_CONFIG.SL;
  const lengthM = terrain.course.lengthM;
  const endS = lengthM - cfg.finishBufferM;
  const usableLen = endS - cfg.startBufferM;

  const band = getTargetGateBand('SL', terrain);
  const genderShift = gender === 'W' ? -0.10 : 0.0;
  const genderOffsetMult = gender === 'W' ? 0.94 : 1.0;
  const targetRatio = clamp(0.5 - profile.spacingBias * 0.35 + genderShift, 0.15, 0.85);
  const targetGates = Math.round(band.min + (band.max - band.min) * targetRatio);

  const scaleFactor = clamp(usableLen / 550, 0.5, 1.2);
  const maxHairpins = Math.max(1, Math.round(2 * scaleFactor * profile.comboRate));
  const maxFlushes = Math.max(1, Math.round(1.5 * scaleFactor * profile.comboRate));
  const maxDelays = Math.max(1, Math.round(2 * scaleFactor * profile.comboRate));

  const gates = [];
  let s = cfg.startBufferM;
  let turnDir = rng.chance(0.5) ? -1 : 1;
  let color = rng.chance(0.5) ? 'red' : 'blue';
  let comboCounter = 0;
  let hairpinsPlaced = 0;
  let flushesPlaced = 0;
  let delaysPlaced = 0;
  let gatesSinceCombo = 5;

  const flipColor = () => {
    color = color === 'red' ? 'blue' : 'red';
  };

  while (s < endS - 5) {
    const remainingDist = endS - s;
    const remainingTarget = Math.max(1, targetGates - gates.length);
    const idealStep = clamp(remainingDist / remainingTarget, 7.2, 12.2);

    const pt = terrain.sample(s, 0);
    const pitchFactor = clamp((pt.pitchDeg - 18) / 16, -0.25, 0.50);

    const canCombo =
      gates.length >= 6 &&
      remainingDist > 55 &&
      gatesSinceCombo >= 8 &&
      Math.abs(pt.camberDeg) < 7 &&
      pt.totalWidthM >= 16;

    if (canCombo && rng.chance(0.16 * profile.comboRate)) {
      const choices = [];
      if (hairpinsPlaced < maxHairpins) choices.push('hairpin');
      if (flushesPlaced < maxFlushes) choices.push('flush');
      if (delaysPlaced < maxDelays) choices.push('delay');

      const chosen = rng.pick(choices);

      if (chosen === 'hairpin' || chosen === 'flush') {
        const count = chosen === 'hairpin' ? 2 : 3;
        const verticalSpan = 4.4;
        const stepVertical = 5.4;
        const neededLen = (count - 1) * stepVertical + verticalSpan;

        if (remainingDist > neededLen + 20) {
          comboCounter += 1;
          const comboId = `${chosen}_${comboCounter}`;
          const prevGate = gates[gates.length - 1];
          const maxLineD = Math.min(pt.widthLeftM, pt.widthRightM) - cfg.safetyMarginM - 3.5;
          const dLine = clamp(
            prevGate ? prevGate.apexD * 0.25 + rng.range(-0.6, 0.6) : 0,
            -maxLineD,
            maxLineD
          );

          let crossDir = prevGate && prevGate.apexD > dLine ? -1 : 1;

          for (let k = 0; k < count; k += 1) {
            const gateS = s + k * stepVertical;
            const g = makeClosedGate(terrain, {
              index: gates.length + 1,
              color,
              kind: chosen,
              comboId,
              sCenter: gateS,
              dLine,
              widthM: verticalSpan,
              crossDir,
              prevGate: gates[gates.length - 1] || null,
            });
            gates.push(g);
            flipColor();
            crossDir = -crossDir;
          }

          if (chosen === 'hairpin') hairpinsPlaced += 1;
          else flushesPlaced += 1;

          const lastClosed = gates[gates.length - 1];
          turnDir = lastClosed.crossDir === 1 ? -1 : 1;
          s = lastClosed.s + clamp(rng.range(8.5, 10.6), 8.0, 11.2);
          gatesSinceCombo = 0;
          continue;
        }
      } else if (chosen === 'delay' && remainingDist > 34) {
        const delaySpacing = clamp(rng.range(12.2, 14.8), 12.0, 15.2);
        const delayS = s + delaySpacing - idealStep;
        if (delayS < endS - 18) {
          const delayPt = terrain.sample(delayS, 0);
          const widthM = rng.range(cfg.widthMinM, cfg.widthMaxM);
          const bounds = getSafeInnerBounds(delayPt, turnDir, widthM, cfg.safetyMarginM);
          const rawOffset = clamp(rng.range(1.65, 2.55) * profile.offsetScale * genderOffsetMult, 1.2, 2.85);
          const targetInner = turnDir === -1 ? rawOffset : -rawOffset;
          const dInner = clamp(targetInner, bounds.minInnerD, bounds.maxInnerD);

          gates.push(
            makeOpenGate(terrain, {
              index: gates.length + 1,
              color,
              kind: 'delay',
              s: delayS,
              turnDir,
              dInner,
              widthM,
              apexMarginM: cfg.apexMarginM,
              prevGate: gates[gates.length - 1] || null,
            })
          );
          flipColor();
          turnDir = -turnDir;
          delaysPlaced += 1;
          gatesSinceCombo = 0;
          s = delayS + clamp(rng.range(8.4, 10.6), 7.8, 11.2);
          continue;
        }
      }
    }

    // Standard open Slalom gate: realistic FIS lateral swing ~2.4-4.5m pole-to-pole
    const widthM = rng.range(cfg.widthMinM, cfg.widthMaxM);
    const bounds = getSafeInnerBounds(pt, turnDir, widthM, cfg.safetyMarginM);

    const baseLateral = (cfg.baseOffsetM + pitchFactor * 0.65) * profile.offsetScale * genderOffsetMult;
    const jitter = rng.range(-0.35, 0.40) * (1 + profile.tempoVariance);
    const desiredOffset = clamp(baseLateral + jitter, cfg.minOffsetM, cfg.maxOffsetM);

    const edgeFactor = gates.length === 0 || remainingDist < 22 ? 0.55 : 1.0;
    const targetInner = (turnDir === -1 ? desiredOffset : -desiredOffset) * edgeFactor;
    const dInner = clamp(targetInner, bounds.minInnerD, bounds.maxInnerD);

    gates.push(
      makeOpenGate(terrain, {
        index: gates.length + 1,
        color,
        kind: 'open',
        s,
        turnDir,
        dInner,
        widthM,
        apexMarginM: cfg.apexMarginM,
        prevGate: gates[gates.length - 1] || null,
      })
    );

    flipColor();
    turnDir = -turnDir;
    gatesSinceCombo += 1;

    const variance = rng.range(-profile.tempoVariance, profile.tempoVariance) * idealStep;
    const stepS = clamp(idealStep + variance, cfg.spacingMinM, cfg.spacingMaxM);
    s += stepS;
  }

  return {
    gates,
    combos: {
      hairpins: hairpinsPlaced,
      flushes: flushesPlaced,
      delays: delaysPlaced,
    },
  };
}

function generateFlowCourseGates(discipline, terrain, rng, profile, gender) {
  const cfg = DISCIPLINE_CONFIG[discipline];
  const lengthM = terrain.course.lengthM;
  const endS = lengthM - cfg.finishBufferM;
  const features = terrain.course.features || [];
  const band = getTargetGateBand(discipline, terrain);

  const isSpeed = discipline === 'DH' || discipline === 'SG';
  const genderShift = gender === 'W' ? (isSpeed ? 0.08 : -0.08) : 0.0;
  const genderOffsetMult = gender === 'W' ? 0.94 : 1.0;

  const targetRatio = clamp(0.5 - profile.spacingBias * 0.38 + genderShift, 0.12, 0.88);
  const targetGates = Math.round(band.min + (band.max - band.min) * targetRatio);

  const gates = [];
  let s = cfg.startBufferM;
  let turnDir = rng.chance(0.5) ? -1 : 1;
  let color = discipline === 'DH' ? 'red' : (rng.chance(0.5) ? 'red' : 'blue');

  while (s <= endS) {
    let kind = 'open';
    const hazard = findJumpHazard(features, s, discipline);
    if (hazard) {
      if (
        s < hazard.feature.centerS + 4 &&
        hazard.dangerStart - 10 > (gates[gates.length - 1]?.s ?? 0) + cfg.spacingMinM * 0.85
      ) {
        s = hazard.dangerStart - 8;
        kind = 'jump_control';
      } else {
        s = hazard.dangerEnd + 10;
        kind = 'jump_control';
        if (s > endS) break;
      }
    }

    const pt = terrain.sample(s, 0);
    const remainingDist = Math.max(1, endS - s);
    const remainingTarget = Math.max(1, targetGates - gates.length);
    const widthM = rng.range(cfg.widthMinM, cfg.widthMaxM);
    const bounds = getSafeInnerBounds(pt, turnDir, widthM, cfg.safetyMarginM);

    const pitchNorm = clamp((pt.pitchDeg - 12) / 16, -0.35, 0.65);

    let offsetM = cfg.baseOffsetM * profile.offsetScale * genderOffsetMult * (0.90 + 0.28 * pitchNorm);
    if (pt.pitchDeg < 10 && discipline === 'DH') {
      offsetM *= 0.36; // Straight gliding tuck through flats
    } else if (pt.pitchDeg < 10 && discipline === 'SG') {
      offsetM *= 0.55;
    }
    if (kind === 'jump_control' || gates.length === 0 || remainingDist < cfg.spacingMinM * 1.3) {
      offsetM *= 0.35;
    }

    const jitterM = rng.range(-0.85, 0.85) * (1 + profile.tempoVariance);
    const clampedOffsetM = clamp(offsetM + jitterM, cfg.minOffsetM, cfg.maxOffsetM);

    // Subtle corridor shift following natural mountain bends
    const curveShiftM = clamp(pt.curvatureH * 220, -3.2, 3.2);
    const rawTarget = (-turnDir) * clampedOffsetM + curveShiftM;
    const dInner = clamp(rawTarget, bounds.minInnerD, bounds.maxInnerD);

    // Authentic FIS DH gate coloring: predominantly RED, with BLUE only for contrast on steep off-camber or jump markers
    const gateColor =
      discipline === 'DH'
        ? (kind === 'jump_control' || Math.abs(pt.camberDeg) >= 9 ? 'blue' : 'red')
        : color;

    gates.push(
      makeOpenGate(terrain, {
        index: gates.length + 1,
        color: gateColor,
        kind,
        s,
        turnDir,
        dInner,
        widthM,
        apexMarginM: cfg.apexMarginM,
        prevGate: gates[gates.length - 1] || null,
      })
    );

    if (discipline !== 'DH') {
      color = color === 'red' ? 'blue' : 'red';
    }
    turnDir = -turnDir;

    const idealStep = remainingDist / Math.max(1, remainingTarget - 0.5);
    const baseStep = clamp(idealStep, cfg.spacingMinM, cfg.spacingMaxM);

    // Gliding flats open up (especially DH), while steeps tighten for speed control
    const hasSlack = remainingDist / Math.max(1, remainingTarget) > cfg.spacingMinM * 1.12;
    let flatBonus = 0;
    if (hasSlack) {
      if (discipline === 'DH' && pt.pitchDeg < 10.5) {
        flatBonus = gender === 'W' ? 24 : 32;
      } else if (discipline === 'SG' && pt.pitchDeg < 11) {
        flatBonus = 8;
      }
    }

    const steepTrim =
      discipline === 'DH' && pt.pitchDeg > 20 ? -12 :
      discipline === 'SG' && pt.pitchDeg > 21 ? -5 :
      discipline === 'GS' && pt.pitchDeg > 24 ? -1.8 : 0;

    const variance = rng.range(-profile.tempoVariance, profile.tempoVariance) * baseStep;

    const nextStep = clamp(
      baseStep + flatBonus + steepTrim + variance,
      cfg.spacingMinM,
      cfg.spacingMaxM
    );
    s += nextStep;
  }

  return {
    gates,
    combos: { hairpins: 0, flushes: 0, delays: 0 },
  };
}

export function validateCoursePlan(coursePlan, terrain) {
  const violations = [];
  const disc = coursePlan.discipline;
  const gates = coursePlan.gates;
  const band = getTargetGateBand(disc, terrain);
  const rules = DISCIPLINE_RULES[disc];

  if (gates.length < band.min || gates.length > band.max) {
    violations.push(
      `Gate count ${gates.length} outside ${disc} target band [${band.min}, ${band.max}]`
    );
  }

  let minSpacingM = Infinity;
  let maxSpacingM = 0;
  let sumSpacingM = 0;
  let spacingSamples = 0;

  for (let i = 0; i < gates.length; i += 1) {
    const g = gates[i];

    const inInner = terrain.sample(g.innerPole.s, g.innerPole.d);
    const inOuter = terrain.sample(g.outerPole.s, g.outerPole.d);
    if (!inInner.inBounds) {
      violations.push(`Gate #${g.index} inner pole out of piste bounds at s=${g.innerPole.s.toFixed(1)}m`);
    }
    if (!inOuter.inBounds) {
      violations.push(`Gate #${g.index} outer pole out of piste bounds at s=${g.outerPole.s.toFixed(1)}m`);
    }

    if (g.widthM < rules.gateWidthM.min - 0.01 || g.widthM > rules.gateWidthM.max + 0.01) {
      violations.push(`Gate #${g.index} width ${g.widthM.toFixed(2)}m outside FIS [${rules.gateWidthM.min}, ${rules.gateWidthM.max}]`);
    }

    const hazard = findJumpHazard(terrain.course.features || [], g.s, disc);
    if (hazard) {
      violations.push(`Gate #${g.index} at s=${g.s.toFixed(1)}m sits inside jump hazard "${hazard.feature.name}"`);
    }

    if (i > 0) {
      const prev = gates[i - 1];
      const sp = g.spacingFromPrevM;
      if (sp < minSpacingM) minSpacingM = sp;
      if (sp > maxSpacingM) maxSpacingM = sp;
      sumSpacingM += sp;
      spacingSamples += 1;

      const isComboStep = g.comboId && prev.comboId === g.comboId;
      const isDelay = g.kind === 'delay';
      const isJumpBridge = g.kind === 'jump_control' || prev.kind === 'jump_control';

      if (disc === 'SL') {
        const minOk = isComboStep ? 3.8 : 5.8;
        const maxOk = isDelay ? 18.5 : 15.8;
        if (sp < minOk || sp > maxOk) {
          violations.push(`SL Gate #${g.index} (${g.kind}) spacing ${sp.toFixed(2)}m outside [${minOk}, ${maxOk}]`);
        }
      } else if (!isJumpBridge) {
        const minOk = rules.gateSpacingM.min * 0.85;
        const maxOk = rules.gateSpacingM.max * 1.25;
        if (sp < minOk || sp > maxOk) {
          violations.push(`${disc} Gate #${g.index} spacing ${sp.toFixed(2)}m outside [${minOk.toFixed(1)}, ${maxOk.toFixed(1)}]`);
        }
      }
    }
  }

  return {
    gateCount: gates.length,
    targetBand: band,
    verticalDropM: terrain.course.verticalDropM,
    minSpacingM: spacingSamples > 0 ? minSpacingM : 0,
    maxSpacingM: spacingSamples > 0 ? maxSpacingM : 0,
    avgSpacingM: spacingSamples > 0 ? sumSpacingM / spacingSamples : 0,
    fisLegal: violations.length === 0,
    violations,
  };
}

export function generateCourse(terrain, options = {}) {
  const discipline = options.discipline || terrain.course.disciplines[0];
  if (!DISCIPLINE_RULES[discipline]) {
    throw new Error(`Unsupported discipline "${discipline}". Must be one of DH, SG, GS, SL.`);
  }

  const profile = SETTER_PROFILES[options.setterProfile] || SETTER_PROFILES.classic;
  const runNumber = options.runNumber || 1;
  const rawGender = String(options.gender || terrain.course.gender || 'M').toUpperCase();
  const gender = rawGender === 'W' ? 'W' : 'M';
  const genderTag = options.gender ? `:${gender}` : '';
  const seedKey = `${options.seed ?? 'default'}:${terrain.venue.id}:${terrain.course.id}:${discipline}:R${runNumber}:${profile.id}${genderTag}`;
  const rng = createRng(seedKey);

  const result =
    discipline === 'SL'
      ? generateSlalomGates(terrain, rng, profile, gender)
      : generateFlowCourseGates(discipline, terrain, rng, profile, gender);

  const coursePlan = {
    seed: seedKey,
    discipline,
    gender,
    setterProfile: profile.id,
    runNumber,
    venueId: terrain.venue.id,
    courseId: terrain.course.id,
    startS: 0,
    finishS: terrain.course.lengthM,
    gates: result.gates,
    combos: result.combos,
  };

  coursePlan.stats = validateCoursePlan(coursePlan, terrain);
  return coursePlan;
}
