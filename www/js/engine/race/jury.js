/**
 * Official FIS Race Jury & Weather Decision Engine (2026+ Rules).
 * Evaluates wind, visibility, snow surface & thermal safety before Run 1 / Run 2 / DH Training.
 * Possible decisions: 'GREEN_LIGHT' | 'DELAYED' | 'LOWERED_RESERVE_START' | 'CANCELLED'
 * Pure headless ES Module (zero DOM dependencies).
 */

import { createRng } from '../physics/prng.js';
import { assertDiscipline, round2 } from './fisPoints.js';

export const JURY_STATUS = Object.freeze({
  GREEN_LIGHT: 'GREEN_LIGHT',
  DELAYED: 'DELAYED',
  LOWERED_RESERVE_START: 'LOWERED_RESERVE_START',
  CANCELLED: 'CANCELLED',
});

/** Discipline sensitivity multipliers (Speed events are far more sensitive to wind & visibility). */
const DISCIPLINE_JURY_PROFILE = Object.freeze({
  DH: Object.freeze({
    windWarnMs: 11.5,
    windCancelMs: 18.5,
    visWarn: 0.58,
    visCancel: 0.28,
    allowReserveStart: true,
    reserveStartFracMin: 0.16,
    reserveStartFracMax: 0.28,
    cancelBaseBoost: 0.045,
  }),
  SG: Object.freeze({
    windWarnMs: 12.5,
    windCancelMs: 19.5,
    visWarn: 0.55,
    visCancel: 0.26,
    allowReserveStart: true,
    reserveStartFracMin: 0.14,
    reserveStartFracMax: 0.24,
    cancelBaseBoost: 0.035,
  }),
  GS: Object.freeze({
    windWarnMs: 14.5,
    windCancelMs: 22.0,
    visWarn: 0.48,
    visCancel: 0.22,
    allowReserveStart: true,
    reserveStartFracMin: 0.12,
    reserveStartFracMax: 0.20,
    cancelBaseBoost: 0.015,
  }),
  SL: Object.freeze({
    windWarnMs: 17.5,
    windCancelMs: 25.0,
    visWarn: 0.42,
    visCancel: 0.18,
    allowReserveStart: false,
    reserveStartFracMin: 0.0,
    reserveStartFracMax: 0.0,
    cancelBaseBoost: 0.0,
  }),
});

function makeRand(seed) {
  const rng = createRng(seed);
  if (typeof rng === 'function') return rng;
  if (rng && typeof rng.next === 'function') return () => rng.next();
  if (rng && typeof rng.float === 'function') return () => rng.float();
  if (rng && typeof rng.random === 'function') return () => rng.random();
  throw new Error('Unsupported PRNG returned by createRng');
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function cloneObj(obj) {
  return obj ? JSON.parse(JSON.stringify(obj)) : {};
}

/**
 * Extracts normalized weather metrics from either a Step 2 weatherBundle or flat raceConditions.
 */
export function extractWeatherMetrics(weatherBundle) {
  const actual = weatherBundle?.actual ?? weatherBundle ?? {};
  const windSpeedMs = Number.isFinite(actual.windSpeedMs)
    ? actual.windSpeedMs
    : Number.isFinite(actual.windMs)
      ? actual.windMs
      : Number.isFinite(actual.windSpeedKmh)
        ? actual.windSpeedKmh / 3.6
        : 3.0;

  const visibility = Number.isFinite(actual.visibility)
    ? actual.visibility
    : Number.isFinite(actual.visibilityFactor)
      ? actual.visibilityFactor
      : 0.9;

  const snowTempC = Number.isFinite(actual.snowTempC)
    ? actual.snowTempC
    : Number.isFinite(actual.snowTemperatureC)
      ? actual.snowTemperatureC
      : -4.0;

  const airTempC = Number.isFinite(actual.airTempC)
    ? actual.airTempC
    : snowTempC + 1.5;

  const surface = String(
    weatherBundle?.dominantSurface ?? actual.surface ?? actual.snowSurface ?? 'packed_powder'
  ).toLowerCase();

  const weatherType = String(
    weatherBundle?.weatherType ?? actual.weatherType ?? 'clear'
  ).toLowerCase();

  const isStorm =
    weatherType.includes('storm') ||
    weatherType.includes('blizzard') ||
    weatherType.includes('heavy_snow') ||
    weatherType.includes('gale') ||
    weatherType.includes('whiteout');

  const isFogOrFlatLight =
    weatherType.includes('fog') ||
    weatherType.includes('flat') ||
    weatherType.includes('mist') ||
    visibility < 0.55;

  const isRainOrMeltdown =
    weatherType.includes('rain') ||
    (snowTempC >= 0.8 && (surface.includes('slush') || surface.includes('wet'))) ||
    airTempC >= 6.5;

  return {
    windSpeedMs: round2(windSpeedMs),
    visibility: round2(clamp(visibility, 0.05, 1.0)),
    snowTempC: round2(snowTempC),
    airTempC: round2(airTempC),
    surface,
    weatherType,
    isStorm,
    isFogOrFlatLight,
    isRainOrMeltdown,
  };
}

/**
 * Infers course length (m) and optional configured reserve start distance `s` (m) from terrain/venue.
 */
function resolveReserveStartDistance(terrain, venue, profile, rand) {
  const totalLen =
    terrain?.course?.lengthM ??
    terrain?.totalLengthM ??
    terrain?.lengthM ??
    terrain?.courseLengthM ??
    (Array.isArray(terrain?.stations) && terrain.stations.length > 0
      ? terrain.stations[terrain.stations.length - 1].s
      : Array.isArray(terrain?.points) && terrain.points.length > 0
        ? terrain.points[terrain.points.length - 1].s
        : 2000);

  const configured =
    terrain?.reserveStartS ??
    terrain?.reserveStartM ??
    venue?.reserveStartS ??
    venue?.reserveStartM ??
    null;

  if (Number.isFinite(configured) && configured > 0 && configured < totalLen * 0.5) {
    return {
      reserveStartS: Math.round(configured),
      dropPct: round2((configured / totalLen) * 100),
    };
  }

  const frac =
    profile.reserveStartFracMin +
    rand() * (profile.reserveStartFracMax - profile.reserveStartFracMin);
  const reserveStartS = Math.round(totalLen * frac);
  return {
    reserveStartS,
    dropPct: round2(frac * 100),
  };
}

/**
 * Applies a Jury delay (30–90 min) to a weather bundle:
 * wind gusts can ease or persist, visibility shifts, and daytime solar warming / evening cooling ticks snowTempC.
 */
export function applyDelayToWeather(weatherBundle, {
  delayMinutes = 45,
  isNightRace = false,
  runNumber = 1,
  seed = 'jury-delay',
} = {}) {
  const rand = makeRand(`${seed}:delay:${delayMinutes}`);
  const next = cloneObj(weatherBundle);
  const target = next.actual ?? next;

  const hours = delayMinutes / 60;
  // Wind generally settles slightly on a hold, with variance
  const windDelta = (-1.8 + rand() * 3.0) * hours;
  if (Number.isFinite(target.windSpeedMs)) {
    target.windSpeedMs = round2(Math.max(0.5, target.windSpeedMs + windDelta));
  } else if (Number.isFinite(target.windMs)) {
    target.windMs = round2(Math.max(0.5, target.windMs + windDelta));
  }

  // Visibility tends to open slightly after fog/squall holds
  const visDelta = (-0.04 + rand() * 0.22) * hours;
  if (Number.isFinite(target.visibility)) {
    target.visibility = round2(clamp(target.visibility + visDelta, 0.12, 1.0));
  } else if (Number.isFinite(target.visibilityFactor)) {
    target.visibilityFactor = round2(clamp(target.visibilityFactor + visDelta, 0.12, 1.0));
  }

  // Thermal drift: daytime warms slightly, night race cools slightly
  const tempDrift = (isNightRace ? -0.9 : (runNumber === 2 ? 0.9 : 0.6)) * hours;
  if (Number.isFinite(target.snowTempC)) {
    target.snowTempC = round2(clamp(target.snowTempC + tempDrift, -22, 2.0));
  }
  if (Number.isFinite(target.airTempC)) {
    target.airTempC = round2(clamp(target.airTempC + tempDrift * 1.2, -25, 10.0));
  }

  // Slight rut softening if warm hold
  if (Number.isFinite(target.rutMultiplier) && (target.snowTempC ?? -4) > -1.0) {
    target.rutMultiplier = round2(target.rutMultiplier * (1 + 0.08 * hours));
  }

  next.juryDelayMinutes = (next.juryDelayMinutes || 0) + delayMinutes;
  return next;
}

/**
 * Evaluates a FIS Jury weather decision before Run 1, Run 2, or a DH Training run.
 * Calibrated for ~8–12% overall cancellation rate across realistic alpine weather distributions
 * while remaining deterministic per seed.
 */
export function evaluateJuryDecision({
  weather,
  discipline,
  terrain = null,
  venue = null,
  runNumber = 1,
  sessionType = 'RACE', // 'RACE' | 'DH_TRAINING'
  isNightRace = false,
  alreadyDelayed = false,
  seed = 'fis-jury-2026',
}) {
  const d = assertDiscipline(discipline);
  const profile = DISCIPLINE_JURY_PROFILE[d];
  const metrics = extractWeatherMetrics(weather);
  const rand = makeRand(`${seed}:${d}:r${runNumber}:${sessionType}:${alreadyDelayed ? 'd1' : 'd0'}`);

  const reasons = [];

  // 1. Compute normalized hazard sub-scores [0..1.5]
  const windRatio = metrics.windSpeedMs <= profile.windWarnMs
    ? Math.max(0, (metrics.windSpeedMs - 7.0) / Math.max(1, profile.windWarnMs - 7.0)) * 0.35
    : 0.35 + ((metrics.windSpeedMs - profile.windWarnMs) / Math.max(1, profile.windCancelMs - profile.windWarnMs)) * 0.85;

  const visRatio = metrics.visibility >= profile.visWarn
    ? Math.max(0, (0.82 - metrics.visibility) / Math.max(0.1, 0.82 - profile.visWarn)) * 0.30
    : 0.30 + ((profile.visWarn - metrics.visibility) / Math.max(0.05, profile.visWarn - profile.visCancel)) * 0.90;

  let surfaceHazard = 0;
  if (metrics.isRainOrMeltdown) {
    surfaceHazard = 0.65;
    reasons.push(`Warm snow breakdown (${metrics.snowTempC}°C / ${metrics.surface})`);
  } else if (metrics.snowTempC >= 0.0) {
    surfaceHazard = 0.25;
  }

  if (metrics.windSpeedMs >= profile.windWarnMs) {
    reasons.push(`High ridge gusts (${metrics.windSpeedMs} m/s)`);
  }
  if (metrics.visibility <= profile.visWarn) {
    reasons.push(`Reduced visibility (${Math.round(metrics.visibility * 100)}%)`);
  }
  if (metrics.isStorm) {
    reasons.push(`Active alpine storm (${metrics.weatherType})`);
  }

  // Combined severity score [0..1.5+]
  const stormBonus = metrics.isStorm ? 0.28 : (metrics.isFogOrFlatLight ? 0.10 : 0.0);
  const severityScore = round2(
    Math.max(windRatio, visRatio, surfaceHazard) +
    0.25 * Math.min(windRatio, visRatio) +
    stormBonus
  );

  // 2. Hard safety cancellation thresholds (impossible to race safely)
  const hardUnsafe =
    metrics.windSpeedMs >= profile.windCancelMs + 3.0 ||
    metrics.visibility <= profile.visCancel - 0.07 ||
    (metrics.windSpeedMs >= profile.windCancelMs && metrics.visibility <= profile.visCancel + 0.06);

  // 3. Probabilistic Jury outcome calibrated to realistic FIS Alpine statistics:
  //    - Calm/normal weather (severity < 0.38): ~94% GREEN, ~4% DELAY, ~1% RESERVE, ~1% freak fog/wind CANCEL
  //    - Marginal weather (0.38..0.75): mix of GREEN, DELAY, LOWERED_RESERVE_START, and ~10-18% CANCEL
  //    - Severe weather (0.75..1.15): high DELAY / RESERVE_START / CANCEL (~30-55%)
  //    - Extreme (> 1.15 or hardUnsafe): CANCELLED or RESERVE_START if wind-only at top
  let pCancel = 0.015 + profile.cancelBaseBoost;
  let pReserve = 0;
  let pDelay = 0.04;

  if (hardUnsafe) {
    pCancel = profile.allowReserveStart && metrics.visibility > profile.visCancel ? 0.72 : 0.94;
    pReserve = profile.allowReserveStart && metrics.visibility > profile.visCancel ? 0.22 : 0;
    pDelay = alreadyDelayed ? 0 : 0.06;
  } else if (severityScore >= 1.05) {
    pCancel = 0.52 + profile.cancelBaseBoost;
    pReserve = profile.allowReserveStart ? 0.24 : 0;
    pDelay = alreadyDelayed ? 0.05 : 0.18;
  } else if (severityScore >= 0.72) {
    pCancel = 0.26 + profile.cancelBaseBoost;
    pReserve = profile.allowReserveStart ? 0.28 : 0;
    pDelay = alreadyDelayed ? 0.06 : 0.26;
  } else if (severityScore >= 0.42) {
    pCancel = 0.15 + profile.cancelBaseBoost;
    pReserve = profile.allowReserveStart ? 0.16 : 0;
    pDelay = alreadyDelayed ? 0.04 : 0.18;
  } else if (severityScore >= 0.18) {
    pCancel = Math.max(0.008, 0.026 + profile.cancelBaseBoost * 0.6);
    pReserve = profile.allowReserveStart && windRatio > 0.12 ? 0.06 : 0;
    pDelay = alreadyDelayed ? 0.015 : 0.07;
  } else {
    // Crisp clear / calm weather: cancellations are extreme rarities (~0.2%–1.1%)
    pCancel = Math.max(0.002, 0.004 + profile.cancelBaseBoost * 0.25);
    pReserve = 0;
    pDelay = alreadyDelayed ? 0.005 : 0.025;
  }

  // DH training runs are cancelled slightly more conservatively than race day
  if (sessionType === 'DH_TRAINING') {
    pCancel = Math.min(0.95, pCancel * 1.12);
  }

  pCancel = clamp(pCancel, 0, 0.96);
  pReserve = clamp(pReserve, 0, Math.max(0, 0.98 - pCancel));
  pDelay = clamp(pDelay, 0, Math.max(0, 0.98 - pCancel - pReserve));

  const roll = rand();
  let status = JURY_STATUS.GREEN_LIGHT;
  if (roll < pCancel) {
    status = JURY_STATUS.CANCELLED;
  } else if (roll < pCancel + pReserve) {
    status = JURY_STATUS.LOWERED_RESERVE_START;
  } else if (roll < pCancel + pReserve + pDelay) {
    status = JURY_STATUS.DELAYED;
  }

  // Build outcome payload
  let delayMinutes = 0;
  let reserveStartS = 0;
  let reserveStartDropPct = 0;
  let adjustedWeather = cloneObj(weather);
  let headline = `FIS Jury: Green light for ${d} Run ${runNumber}.`;

  if (status === JURY_STATUS.DELAYED) {
    const delayChoices = [30, 45, 60, 90];
    delayMinutes = delayChoices[Math.floor(rand() * delayChoices.length)];
    adjustedWeather = applyDelayToWeather(weather, {
      delayMinutes,
      isNightRace,
      runNumber,
      seed: `${seed}:${d}:r${runNumber}`,
    });
    if (reasons.length === 0) reasons.push('Course maintenance & passing weather cell');
    headline = `FIS Jury: ${d} Run ${runNumber} delayed ${delayMinutes} min (${reasons[0]}).`;
  } else if (status === JURY_STATUS.LOWERED_RESERVE_START) {
    const res = resolveReserveStartDistance(terrain, venue, profile, rand);
    reserveStartS = res.reserveStartS;
    reserveStartDropPct = res.dropPct;
    // Lower start avoids the worst upper-ridge wind & cloud ceiling
    const target = adjustedWeather.actual ?? adjustedWeather;
    if (Number.isFinite(target.windSpeedMs)) {
      target.windSpeedMs = round2(target.windSpeedMs * 0.74);
    }
    if (Number.isFinite(target.visibility)) {
      target.visibility = round2(clamp(target.visibility + 0.14, 0.25, 1.0));
    }
    if (reasons.length === 0) reasons.push('Upper ridge wind & cloud ceiling');
    headline = `FIS Jury: Start lowered to Reserve Start (-${reserveStartS}m / -${reserveStartDropPct}%).`;
  } else if (status === JURY_STATUS.CANCELLED) {
    if (reasons.length === 0) reasons.push(severityScore < 0.18 ? 'Sudden upper-ridge fog cell / course safety hold' : 'Unsafe visibility / surface deterioration');
    headline = `FIS Jury: ${d} ${sessionType === 'DH_TRAINING' ? 'Training' : `Run ${runNumber}`} CANCELLED (${reasons[0]}).`;
  }

  return {
    status,
    discipline: d,
    runNumber,
    sessionType,
    severityScore,
    metrics,
    reasons,
    headline,
    delayMinutes,
    reserveStartS,
    reserveStartDropPct,
    adjustedWeather,
  };
}

/**
 * Convenience helper that resolves a Jury check including a post-delay re-inspection
 * so callers get both the initial bulletin and the final runnable status.
 */
export function resolveJuryForSession(options) {
  const initial = evaluateJuryDecision({ ...options, alreadyDelayed: false });
  if (initial.status !== JURY_STATUS.DELAYED) {
    return {
      initialDecision: initial,
      finalDecision: initial,
      history: [initial],
      canStart: initial.status !== JURY_STATUS.CANCELLED,
      effectiveWeather: initial.adjustedWeather,
      reserveStartS: initial.reserveStartS,
    };
  }

  // Re-inspect after the delay window
  const followUp = evaluateJuryDecision({
    ...options,
    weather: initial.adjustedWeather,
    alreadyDelayed: true,
    seed: `${options.seed || 'fis-jury-2026'}:recheck`,
  });

  // Never infinite-loop delays: if still DELAYED on 2nd check, settle to RESERVE_START (if allowed) or GREEN_LIGHT
  let finalDecision = followUp;
  if (followUp.status === JURY_STATUS.DELAYED) {
    const profile = DISCIPLINE_JURY_PROFILE[assertDiscipline(options.discipline)];
    const fallbackStatus = profile.allowReserveStart && followUp.severityScore >= 0.55
      ? JURY_STATUS.LOWERED_RESERVE_START
      : JURY_STATUS.GREEN_LIGHT;
    const rand = makeRand(`${options.seed || 'fis-jury-2026'}:settle`);
    const res = fallbackStatus === JURY_STATUS.LOWERED_RESERVE_START
      ? resolveReserveStartDistance(options.terrain, options.venue, profile, rand)
      : { reserveStartS: 0, dropPct: 0 };

    finalDecision = {
      ...followUp,
      status: fallbackStatus,
      delayMinutes: initial.delayMinutes,
      reserveStartS: res.reserveStartS,
      reserveStartDropPct: res.dropPct,
      headline: fallbackStatus === JURY_STATUS.LOWERED_RESERVE_START
        ? `FIS Jury (post-${initial.delayMinutes}m delay): Lowered to Reserve Start (-${res.reserveStartS}m).`
        : `FIS Jury (post-${initial.delayMinutes}m delay): Weather window cleared — GREEN LIGHT.`,
    };
  } else {
    finalDecision = {
      ...followUp,
      delayMinutes: initial.delayMinutes,
    };
  }

  return {
    initialDecision: initial,
    finalDecision,
    history: [initial, finalDecision],
    canStart: finalDecision.status !== JURY_STATUS.CANCELLED,
    effectiveWeather: finalDecision.adjustedWeather,
    reserveStartS: finalDecision.reserveStartS,
  };
}
