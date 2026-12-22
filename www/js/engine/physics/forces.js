import {
  GRAVITY,
  DEG_TO_RAD,
  DISCIPLINE_RULES,
  SNOW_SURFACES,
  computeAirDensity,
} from './constants.js';

function clamp(val, min, max) {
  return val < min ? min : val > max ? max : val;
}

/**
 * Normalizes a plain-JS physicalSkier input into a complete physics-ready object.
 * All skill & equipment multipliers live in [0, 1] (0.50 = Entry League, 0.90+ = World Cup elite).
 */
export function normalizePhysicalSkier(input = {}, discipline = 'GS') {
  const gender = input.gender === 'W' ? 'W' : 'M';
  const reg = DISCIPLINE_RULES[discipline]?.skiRegulations?.[gender] || {
    minLengthM: 1.93,
    minRadiusM: 30,
  };

  const defaultMass = gender === 'W' ? 68 : 84;
  const defaultHeight = gender === 'W' ? 1.70 : 1.82;

  const s = input.skills || {};
  const e = input.equipment || {};
  const t = input.tactics || {};

  const massKg = clamp(Number(input.massKg ?? defaultMass), 45, 115);
  const heightM = clamp(Number(input.heightM ?? defaultHeight), 1.45, 2.08);
  const defaultDin = clamp(Math.round((massKg / 6.2) * 2) / 2, 7, 20);

  return {
    id: input.id ?? 'skier_default',
    name: input.name ?? 'Test Skier',
    gender,
    massKg,
    heightM,
    skills: {
      carving: clamp(s.carving ?? 0.80, 0.1, 1.0),
      gliding: clamp(s.gliding ?? 0.80, 0.1, 1.0),
      agility: clamp(s.agility ?? 0.80, 0.1, 1.0),
      strength: clamp(s.strength ?? 0.80, 0.1, 1.0),
      endurance: clamp(s.endurance ?? 0.80, 0.1, 1.0),
      balance: clamp(s.balance ?? 0.80, 0.1, 1.0),
      airSense: clamp(s.airSense ?? 0.80, 0.1, 1.0),
      lineIQ: clamp(s.lineIQ ?? 0.80, 0.1, 1.0),
      composure: clamp(s.composure ?? 0.80, 0.1, 1.0),
      startExplosiveness: clamp(s.startExplosiveness ?? 0.80, 0.1, 1.0),
    },
    equipment: {
      skiLengthM: clamp(e.skiLengthM ?? reg.minLengthM, 1.40, 2.30),
      skiRadiusM: clamp(e.skiRadiusM ?? reg.minRadiusM, 10, 60),
      stiffness: clamp(e.stiffness ?? 0.78, 0.1, 1.0),
      edgeSharpness: clamp(e.edgeSharpness ?? 0.88, 0.1, 1.0),
      waxMatch: clamp(e.waxMatch ?? 0.88, 0.1, 1.0),
      suitAero: clamp(e.suitAero ?? 0.85, 0.1, 1.0),
      dinSetting: clamp(e.dinSetting ?? defaultDin, 6, 22),
    },
    tactics: {
      riskLevel: clamp(t.riskLevel ?? 0.55, 0.0, 1.0),
      lineChoice: ['tight', 'balanced', 'round'].includes(t.lineChoice)
        ? t.lineChoice
        : 'balanced',
      tuckAggression: clamp(t.tuckAggression ?? 0.70, 0.0, 1.0),
      jumpAbsorption: clamp(t.jumpAbsorption ?? 0.65, 0.0, 1.0),
    },
  };
}

/**
 * Normalizes race day weather, bib number, and surface conditions.
 */
export function normalizeRaceConditions(input = {}, terrain) {
  const climate = terrain.venue.climate || {};
  const airTempC = Number(input.airTempC ?? climate.typicalAirTempC ?? -5);
  return {
    bibNumber: Math.max(1, Math.round(Number(input.bibNumber ?? 1))),
    airTempC,
    snowTempC: Number(input.snowTempC ?? airTempC - 1.5),
    windSpeedMs: Math.max(0, Number(input.windSpeedMs ?? 0)),
    windHeadingDeg: Number(input.windHeadingDeg ?? 0), // compass deg wind blows FROM
    visibility: clamp(Number(input.visibility ?? 1.0), 0.25, 1.0),
    surfaceOverride:
      input.surfaceOverride && SNOW_SURFACES[input.surfaceOverride]
        ? input.surfaceOverride
        : null,
    rutMultiplier: clamp(Number(input.rutMultiplier ?? 1.0), 0.0, 3.0),
  };
}

/**
 * Precomputes a fast rut-depth field along the centerline (0 = fresh groom, 1+ = deep ruts).
 * Ruts accumulate bib-by-bib mainly in gate turning zones, amplified by warm/soft snow.
 */
export function buildRutField(terrain, coursePlan, conditions) {
  const n = terrain.stationCount;
  const stepM = terrain.stepM;
  const ruts = new Float32Array(n);

  const priorTraffic = Math.max(0, conditions.bibNumber - 1);
  if (priorTraffic === 0 || conditions.rutMultiplier <= 0) {
    return {
      stepM,
      values: ruts,
      sample(s) {
        const idx = clamp(Math.round(s / stepM), 0, n - 1);
        return ruts[idx];
      },
    };
  }

  // Non-linear saturation: first 30 bibs carve quickly, later bibs deepen existing ruts
  const trafficFactor = Math.log1p(priorTraffic * 0.14) / Math.log1p(8.4); // ~1.0 around Bib 55
  const discWearScale =
    coursePlan.discipline === 'SL'
      ? 1.35
      : coursePlan.discipline === 'GS'
      ? 1.15
      : coursePlan.discipline === 'SG'
      ? 0.72
      : 0.55;

  // Warmer air softens snow and accelerates rutting
  const tempFactor = clamp(1.0 + (conditions.airTempC + 5) * 0.055, 0.55, 1.65);

  // Baseline piste wear
  for (let i = 0; i < n; i += 1) {
    const s = i * stepM;
    const pt = terrain.sample(s, 0);
    const surfName = conditions.surfaceOverride || pt.surface;
    const surf = SNOW_SURFACES[surfName] || SNOW_SURFACES.hard_packed;
    const baseWear =
      0.16 * trafficFactor * surf.wearRate * discWearScale * tempFactor * conditions.rutMultiplier;
    ruts[i] = baseWear;
  }

  // Concentrated rutting around every gate turn / braking zone
  const gateInfluenceM =
    coursePlan.discipline === 'SL'
      ? 4.2
      : coursePlan.discipline === 'GS'
      ? 8.5
      : coursePlan.discipline === 'SG'
      ? 13.0
      : 16.0;

  for (let gIdx = 0; gIdx < coursePlan.gates.length; gIdx += 1) {
    const g = coursePlan.gates[gIdx];
    const pt = terrain.sample(g.s, 0);
    const surfName = conditions.surfaceOverride || pt.surface;
    const surf = SNOW_SURFACES[surfName] || SNOW_SURFACES.hard_packed;
    const pitchBoost = clamp(1 + (pt.pitchDeg - 15) * 0.025, 0.75, 1.5);
    const peakRut =
      0.78 *
      trafficFactor *
      surf.wearRate *
      discWearScale *
      tempFactor *
      pitchBoost *
      conditions.rutMultiplier;

    const iStart = Math.max(0, Math.floor((g.s - gateInfluenceM) / stepM));
    const iEnd = Math.min(n - 1, Math.ceil((g.s + gateInfluenceM * 0.8) / stepM));
    for (let i = iStart; i <= iEnd; i += 1) {
      const dist = Math.abs(i * stepM - g.s);
      const w = Math.max(0, 1 - dist / gateInfluenceM);
      ruts[i] += peakRut * w * w;
    }
  }

  // Cap extreme rut severity for numerical stability
  for (let i = 0; i < n; i += 1) {
    if (ruts[i] > 1.5) ruts[i] = 1.5;
  }

  return {
    stepM,
    values: ruts,
    sample(s) {
      const idx = clamp(Math.round(s / stepM), 0, n - 1);
      return ruts[idx];
    },
  };
}

/**
 * Computes aerodynamic drag force vector (fS, fD) in local track coordinates (T, R).
 * Accounts for altitude barometric density, head/tail/crosswind, body size, suit, and tuck level.
 */
export function computeAeroForce({
  terrainPt,
  vS,
  vD,
  tuckFactor,
  skier,
  conditions,
  discipline,
}) {
  const rho = computeAirDensity(terrainPt.z, conditions.airTempC);

  // Wind blows FROM windHeadingDeg -> velocity vector points opposite (windHeadingDeg + 180)
  const windToRad = (conditions.windHeadingDeg + 180) * DEG_TO_RAD;
  // Surface boundary-layer shear (~1m skier height vs 10m ridge mast) + piste/tree-line shelter
  const effWindMs = conditions.windSpeedMs * 0.28;
  const wx = effWindMs * Math.sin(windToRad);
  const wy = effWindMs * Math.cos(windToRad);

  // Project horizontal wind onto local track tangent T and right R
  const windS = wx * terrainPt.tangent.x + wy * terrainPt.tangent.y;
  const windD = wx * terrainPt.right.x + wy * terrainPt.right.y;

  const relS = vS - windS;
  const relD = vD - windD;
  const relSpeed = Math.hypot(relS, relD);

  if (relSpeed < 1e-4) {
    return { fS: 0, fD: 0, rho, cdA: 0 };
  }

  // Frontal area scales slightly with skier height & mass
  const sizeScale = (skier.heightM / 1.80) * Math.pow(skier.massKg / 82, 0.33);

  // Discipline baseline upright vs tucked CdA (m^2)
  const tuckCdA = discipline === 'DH' ? 0.175 : discipline === 'SG' ? 0.215 : 0.28;
  const uprightCdA = discipline === 'SL' ? 0.48 : discipline === 'GS' ? 0.41 : 0.36;

  const baseCdA = uprightCdA + (tuckCdA - uprightCdA) * clamp(tuckFactor, 0, 1);
  const skillSuitFactor =
    1.0 - 0.08 * (skier.equipment.suitAero - 0.5) - 0.07 * (skier.skills.gliding - 0.5);

  const cdA = Math.max(0.14, baseCdA * sizeScale * skillSuitFactor);
  const mag = 0.5 * rho * cdA * relSpeed * relSpeed;

  return {
    fS: -mag * (relS / relSpeed),
    fD: -mag * (relD / relSpeed),
    rho,
    cdA,
  };
}

/**
 * Computes snow glide friction, lateral carving grip limit, skidding/washout ratio,
 * and resulting tangential braking & lateral turning forces.
 */
export function computeSnowAndTurnForces({
  normalForceN,
  speed,
  desiredLatAccel,
  terrainPt,
  rutDepth,
  fatigue,
  skier,
  conditions,
  discipline,
}) {
  const surfName = conditions.surfaceOverride || terrainPt.surface;
  const surf = SNOW_SURFACES[surfName] || SNOW_SURFACES.hard_packed;

  // 1. Kinetic snow-ski glide friction (mu)
  const waxPenalty = (1 - skier.equipment.waxMatch) * 0.022;
  const glideBonus = (skier.skills.gliding - 0.5) * 0.008;
  const rutFriction = rutDepth * (discipline === 'SL' || discipline === 'GS' ? 0.0075 : 0.0055);
  const muGlide = clamp(surf.baseMu + waxPenalty - glideBonus + rutFriction, 0.014, 0.14);
  const glideDragN = muGlide * normalForceN;

  // 2. Maximum available lateral edge grip force (N)
  // On hard snow / ice, edged skis generate high normal-proportional lateral bite (1.5G - 2.9G)
  const iceFactor =
    surf.hardness > 0.88
      ? 0.84 + 0.20 * skier.equipment.edgeSharpness + 0.10 * skier.equipment.stiffness
      : 0.94 + 0.10 * skier.equipment.edgeSharpness;

  const skillGrip =
    0.82 +
    0.26 * skier.skills.carving +
    0.14 * skier.skills.strength -
    0.18 * fatigue;

  const rutGripPenalty = 1.0 - Math.min(0.20, rutDepth * (0.14 - 0.06 * skier.skills.balance));
  const discGripBase =
    discipline === 'SL'
      ? 2.65
      : discipline === 'GS'
      ? 2.45
      : discipline === 'SG'
      ? 2.15
      : 1.85;

  const maxLatMu = discGripBase * surf.edgeGrip * iceFactor * skillGrip * rutGripPenalty;
  // Soft aerodynamic/mechanical ceiling so extreme G-loads stay physically bounded
  const maxGripForceN = Math.max(80, normalForceN * clamp(maxLatMu, 0.75, 3.15));

  // 3. Evaluate requested turn force vs carving threshold and edge grip limit
  const reqLatForceN = skier.massKg * Math.abs(desiredLatAccel);
  const turnSign = desiredLatAccel >= 0 ? 1 : -1;

  // Ski sidecut compatibility: turning much tighter than the ski's natural radius induces skidding
  const reqCurvature = speed > 1.5 ? Math.abs(desiredLatAccel) / (speed * speed) : 0;
  const effectiveCarveRadius =
    skier.equipment.skiRadiusM * (0.58 - 0.14 * skier.skills.carving + 0.10 * skier.equipment.stiffness);
  const maxCleanCurvature = 1.0 / Math.max(4.5, effectiveCarveRadius);
  const radiusSkid =
    reqCurvature > maxCleanCurvature
      ? clamp((reqCurvature - maxCleanCurvature) / (maxCleanCurvature * 1.4), 0, 0.85)
      : 0;

  // Load ratio relative to grip limit
  const loadRatio = reqLatForceN / maxGripForceN;
  const carveThreshold = 0.62 + 0.14 * skier.skills.carving - 0.08 * rutDepth;
  const loadSkid =
    loadRatio > carveThreshold
      ? clamp((loadRatio - carveThreshold) / (1.05 - carveThreshold), 0, 1.0)
      : 0;

  const skidRatio = clamp(Math.max(loadSkid, radiusSkid), 0, 1.0);

  // Achieved lateral force (saturates at maxGripForceN; heavy washout slightly drops bite)
  const washoutLoss = loadRatio > 1.0 ? clamp((loadRatio - 1.0) * 0.25, 0, 0.20) : 0;
  const achievedLatMag = Math.min(reqLatForceN, maxGripForceN * (1 - washoutLoss));
  const latForceN = turnSign * achievedLatMag;

  // 4. Turning speed bleed: clean carving edge-plowing + skidding braking drag
  const edgeLoadG = achievedLatMag / Math.max(100, normalForceN);
  // Clean carving loses energy proportional to edge pressure squared (snow deformation)
  const carveDragCoeff =
    (discipline === 'SL' ? 0.095 : discipline === 'GS' ? 0.072 : discipline === 'SG' ? 0.048 : 0.036) *
    (1.14 - 0.24 * skier.skills.carving);
  const carveDragN = normalForceN * carveDragCoeff * edgeLoadG * edgeLoadG;

  // Skidding scrapes sideways across snow, bleeding speed noticeably
  const skidDragCoeff =
    (discipline === 'SL' ? 0.34 : discipline === 'GS' ? 0.28 : 0.22) *
    (1.0 + 0.16 * rutDepth);
  const skidDragN = normalForceN * skidDragCoeff * skidRatio * (0.35 + 0.65 * Math.min(1.6, edgeLoadG));

  return {
    latForceN,
    totalTangentialDragN: glideDragN + carveDragN + skidDragN,
    glideDragN,
    carveDragN,
    skidDragN,
    loadRatio,
    skidRatio,
    maxGripForceN,
    muGlide,
  };
}

/**
 * Resolves binding release and injury severity when a physics-triggered crash occurs.
 */
export function evaluateCrashOutcome({
  crashType,
  speedMs,
  gLoad,
  skier,
  discipline,
  rng,
}) {
  const speedKmh = speedMs * 3.6;

  // Higher DIN settings resist release (fewer pre-releases, higher knee torque in crashes)
  const recommendedDin = clamp(skier.massKg / 6.2, 8, 18);
  const dinExcess = skier.equipment.dinSetting - recommendedDin;
  const releaseProb = clamp(0.86 - dinExcess * 0.045, 0.35, 0.96);
  const bindingReleased = rng.chance(releaseProb);

  // Impact energy score
  const discScale = discipline === 'DH' ? 1.25 : discipline === 'SG' ? 1.10 : 0.85;
  const typeScale =
    crashType === 'OUT_OF_BOUNDS'
      ? 1.35
      : crashType === 'LANDING_IMPACT'
      ? 1.25
      : crashType === 'EDGE_CATCH'
      ? 1.05
      : 0.80; // WASHOUT slide is generally less violent

  const severityIndex =
    (speedKmh / 115) * discScale * typeScale * (bindingReleased ? 0.82 : 1.28) * rng.range(0.75, 1.25);

  let injury = {
    injured: false,
    severity: 'none',
    bodyPart: null,
    recoveryDays: 0,
  };

  if (severityIndex > 0.72) {
    if (severityIndex > 1.45) {
      const part = !bindingReleased ? 'knee_acl' : rng.pick(['knee_acl', 'concussion', 'clavicle', 'tibia']);
      injury = {
        injured: true,
        severity: 'severe',
        bodyPart: part,
        recoveryDays: part === 'knee_acl' ? rng.int(180, 270) : rng.int(45, 110),
      };
    } else if (severityIndex > 1.08) {
      const part = !bindingReleased ? 'knee_mcl' : rng.pick(['shoulder', 'knee_mcl', 'ribs', 'concussion']);
      injury = {
        injured: true,
        severity: 'moderate',
        bodyPart: part,
        recoveryDays: rng.int(14, 42),
      };
    } else {
      injury = {
        injured: true,
        severity: 'minor',
        bodyPart: rng.pick(['bruising', 'thumb', 'back_strain', 'ankle']),
        recoveryDays: rng.int(3, 12),
      };
    }
  }

  return {
    bindingReleased,
    impactG: Number(gLoad.toFixed(2)),
    injury,
  };
}
