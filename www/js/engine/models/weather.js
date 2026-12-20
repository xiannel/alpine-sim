/**
 * alpine-sim — Step 2.2: Seeded Venue Climate, Pre-Run Forecast Uncertainty,
 * Actual Step 1 raceConditions & Run 1 -> Run 2 Weather Evolution.
 *
 * Pure headless ES Module (zero DOM dependencies).
 */

import { SNOW_SURFACES } from '../physics/constants.js';
import { createRng } from '../physics/prng.js';

export const WEATHER_PRESETS = Object.freeze([
  'bluebird_cold',
  'high_clouds',
  'flat_light_overcast',
  'light_snowfall',
  'heavy_snow_wind',
  'warm_foehn_spring',
]);

function clamp(v, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function roundTo(v, decimals = 2) {
  const p = 10 ** decimals;
  return Math.round(v * p) / p;
}

function makeRng(seed) {
  const raw = createRng(seed);
  const next =
    typeof raw === 'function'
      ? () => raw()
      : typeof raw?.next === 'function'
        ? () => raw.next()
        : () => raw.random();
  return {
    next,
    range(min, max) {
      return min + next() * (max - min);
    },
    gaussian(mean = 0, sd = 1) {
      const u1 = Math.max(1e-12, next());
      const u2 = next();
      const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      return mean + z * sd;
    },
    pick(arr) {
      return arr[Math.floor(next() * arr.length) % arr.length];
    },
  };
}

/**
 * Safely picks an existing SNOW_SURFACES key from Step 1 constants.js
 * matching the desired physical snow archetype.
 */
function resolveSurfaceKey(preferredCandidates = []) {
  const validKeys = Object.keys(SNOW_SURFACES || {});
  for (const cand of preferredCandidates) {
    if (cand && SNOW_SURFACES?.[cand]) return cand;
  }
  return validKeys.includes('hard_packed') ? 'hard_packed' : validKeys[0] || null;
}

function pickSurfaceOverride(weatherType, snowTempC, discipline, isWorldCup = true) {
  if (weatherType === 'warm_foehn_spring' || snowTempC > -1.2) {
    return resolveSurfaceKey(['soft_spring', 'wet_slush', 'salted_spring', 'soft_snow', 'hard_packed']);
  }
  if (weatherType === 'heavy_snow_wind' || weatherType === 'light_snowfall') {
    return resolveSurfaceKey(['fresh_snow', 'packed_powder', 'soft_snow', 'grippy_winter', 'hard_packed']);
  }
  if (isWorldCup && snowTempC <= -4.5 && (discipline === 'DH' || discipline === 'GS' || discipline === 'SL')) {
    return resolveSurfaceKey(['injected_ice', 'icy_hard', 'hard_packed']);
  }
  return resolveSurfaceKey(['hard_packed', 'compact_dry', 'grippy_winter']);
}

function computeSnowMoisture(weatherType, airTempC, snowTempC, surfaceKey) {
  let m = 0.25;
  if (snowTempC <= -11) m = 0.10;
  else if (snowTempC <= -6) m = 0.20;
  else if (snowTempC <= -2.5) m = 0.36;
  else if (snowTempC <= -0.8) m = 0.62;
  else m = 0.82;

  if (weatherType === 'warm_foehn_spring' || airTempC > 1.5) m += 0.16;
  if (weatherType === 'bluebird_cold' && airTempC < -6) m -= 0.06;
  if (weatherType === 'light_snowfall' && snowTempC < -4) m -= 0.04;
  if (String(surfaceKey).includes('ice') && snowTempC < -3) m -= 0.05;
  if (String(surfaceKey).includes('soft') || String(surfaceKey).includes('slush')) m += 0.12;

  return roundTo(clamp(m, 0.05, 0.95), 2);
}

const WEATHER_SPECS = Object.freeze({
  bluebird_cold: {
    label: 'Bluebird & Crisp',
    airTempShiftC: -2.5,
    snowOffsetC: -2.0,
    windRangeMs: [0.5, 4.0],
    visibilityRange: [0.95, 1.0],
    rutMultBase: 0.88,
    forecastUncertaintyC: 1.0,
  },
  high_clouds: {
    label: 'High Alpine Clouds',
    airTempShiftC: -0.5,
    snowOffsetC: -1.6,
    windRangeMs: [1.5, 6.5],
    visibilityRange: [0.82, 0.94],
    rutMultBase: 0.96,
    forecastUncertaintyC: 1.4,
  },
  flat_light_overcast: {
    label: 'Flat Light / Low Ceiling',
    airTempShiftC: +0.5,
    snowOffsetC: -1.2,
    windRangeMs: [2.0, 7.5],
    visibilityRange: [0.58, 0.76],
    rutMultBase: 1.05,
    forecastUncertaintyC: 1.8,
  },
  light_snowfall: {
    label: 'Light Snowfall',
    airTempShiftC: +0.8,
    snowOffsetC: -1.0,
    windRangeMs: [2.5, 8.5],
    visibilityRange: [0.50, 0.70],
    rutMultBase: 1.24,
    forecastUncertaintyC: 2.1,
  },
  heavy_snow_wind: {
    label: 'Storm Squalls & Wind',
    airTempShiftC: -1.0,
    snowOffsetC: -1.3,
    windRangeMs: [6.5, 14.0],
    visibilityRange: [0.30, 0.52],
    rutMultBase: 1.42,
    forecastUncertaintyC: 2.8,
  },
  warm_foehn_spring: {
    label: 'Warm Foehn / Soft Snow',
    airTempShiftC: +6.5,
    snowOffsetC: -1.4,
    windRangeMs: [3.0, 10.5],
    visibilityRange: [0.80, 0.96],
    rutMultBase: 1.55,
    forecastUncertaintyC: 2.2,
  },
});

/**
 * Generates both the actual physical weather (`actual` -> Step 1 `raceConditions`)
 * and an imperfect pre-run meteorologist `forecast` for a race day.
 */
export function generateRaceWeather({
  terrain = null,
  venueClimate = null,
  discipline = 'GS',
  bibNumber = 1,
  seed = 'weather-seed-1',
  weatherPreset = null,
  isWorldCup = true,
  forceSurfaceOverride = null,
} = {}) {
  const rng = makeRng(`weather:${seed}`);
  const climate = venueClimate || terrain?.venue?.climate || {};
  const typicalAirC = Number(climate.typicalAirTempC ?? -5.5);

  // Weighted alpine winter weather selection unless preset explicitly chosen
  let weatherType = WEATHER_SPECS[weatherPreset] ? weatherPreset : null;
  if (!weatherType) {
    const r = rng.next();
    if (r < 0.26) weatherType = 'bluebird_cold';
    else if (r < 0.50) weatherType = 'high_clouds';
    else if (r < 0.68) weatherType = 'flat_light_overcast';
    else if (r < 0.82) weatherType = 'light_snowfall';
    else if (r < 0.91) weatherType = 'warm_foehn_spring';
    else weatherType = 'heavy_snow_wind';
  }

  const spec = WEATHER_SPECS[weatherType];
  const airTempC = roundTo(clamp(typicalAirC + spec.airTempShiftC + rng.gaussian(0, 2.2), -24, 9), 1);
  // Snow surface cannot exceed 0.0°C physically
  const snowTempC = roundTo(clamp(airTempC + spec.snowOffsetC + rng.gaussian(0, 0.9), -24, -0.1), 1);
  const windSpeedMs = roundTo(rng.range(spec.windRangeMs[0], spec.windRangeMs[1]), 1);
  const windHeadingDeg = Math.round(rng.range(0, 359));
  const visibility = roundTo(clamp(rng.range(spec.visibilityRange[0], spec.visibilityRange[1]), 0.25, 1.0), 2);

  const surfaceOverride =
    forceSurfaceOverride && SNOW_SURFACES?.[forceSurfaceOverride]
      ? forceSurfaceOverride
      : pickSurfaceOverride(weatherType, snowTempC, discipline, isWorldCup);

  const snowMoisture = computeSnowMoisture(weatherType, airTempC, snowTempC, surfaceOverride);

  // Warm wet snow deteriorates faster under ski traffic
  const tempRutBoost = snowTempC > -2.5 ? 1.25 : snowTempC < -9 ? 0.85 : 1.0;
  const rutMultiplier = roundTo(clamp(spec.rutMultBase * tempRutBoost, 0.55, 2.5), 2);

  const actual = {
    bibNumber: Math.max(1, Math.round(bibNumber)),
    airTempC,
    snowTempC,
    windSpeedMs,
    windHeadingDeg,
    visibility,
    surfaceOverride,
    rutMultiplier,
  };

  // Pre-run forecast includes realistic alpine valley/mountain uncertainty
  const unc = spec.forecastUncertaintyC;
  const predictedAirTempC = roundTo(airTempC + rng.gaussian(0, unc * 0.6), 1);
  const predictedSnowTempC = roundTo(
    clamp(snowTempC + rng.gaussian(0, unc * 0.55), -24, -0.1),
    1
  );
  const predictedMoisture = roundTo(
    clamp(snowMoisture + rng.gaussian(0, 0.08 + unc * 0.02), 0.05, 0.95),
    2
  );
  const predictedWindMs = roundTo(clamp(windSpeedMs + rng.gaussian(0, 1.5), 0, 18), 1);

  const forecast = {
    weatherType,
    label: spec.label,
    confidence: roundTo(clamp(1 - unc * 0.14, 0.45, 0.92), 2),
    predictedAirTempC,
    airTempRangeC: [roundTo(predictedAirTempC - unc, 1), roundTo(predictedAirTempC + unc, 1)],
    predictedSnowTempC,
    snowTempRangeC: [
      roundTo(clamp(predictedSnowTempC - unc * 0.85, -26, -0.1), 1),
      roundTo(clamp(predictedSnowTempC + unc * 0.85, -24, 0), 1),
    ],
    predictedMoisture,
    predictedSurface: surfaceOverride,
    predictedWindMs,
    windHeadingDeg,
    expectedVisibility: roundTo(clamp(visibility + rng.gaussian(0, 0.06), 0.25, 1.0), 2),
    summary: `${spec.label} • Snow ~${predictedSnowTempC.toFixed(1)}°C (${Math.round(
      predictedMoisture * 100
    )}% moisture) • Wind ~${predictedWindMs.toFixed(1)} m/s`,
  };

  return {
    runNumber: 1,
    weatherType,
    label: spec.label,
    snowMoisture,
    dominantSurface: surfaceOverride,
    actual,
    forecast,
  };
}

/**
 * Evolves Run 1 weather ~3 hours later into Run 2 conditions:
 * - Sun warms snow OR late-afternoon shadow freezes slush into boilerplate glaze
 * - Wind & visibility can shift
 * - Base rutMultiplier increases due to earlier Run 1 traffic & re-slipping
 */
export function evolveWeatherToRun2(
  run1Weather,
  { seed = 'run2-shift', hoursLater = 3.0, discipline = 'GS', isNightRace = false } = {}
) {
  const rng = makeRng(`weather-run2:${seed}`);
  const prev = run1Weather.actual;

  // Afternoon sun warms day races; night races (like Schladming Night SL) cool & glaze over
  const diurnalShiftC = isNightRace
    ? -rng.range(1.2, 3.2)
    : run1Weather.weatherType === 'bluebird_cold' || run1Weather.weatherType === 'warm_foehn_spring'
      ? rng.range(1.4, 3.8) * (hoursLater / 3.0)
      : rng.range(-1.0, 2.0) * (hoursLater / 3.0);

  const airTempC = roundTo(clamp(prev.airTempC + diurnalShiftC, -24, 11), 1);
  const snowTempC = roundTo(clamp(prev.snowTempC + diurnalShiftC * 0.72, -24, -0.1), 1);
  const windSpeedMs = roundTo(clamp(prev.windSpeedMs + rng.gaussian(0, 1.8), 0, 16), 1);
  const windHeadingDeg = (prev.windHeadingDeg + Math.round(rng.gaussian(0, 20)) + 360) % 360;
  const visibilityShift = isNightRace ? 0.04 : rng.gaussian(-0.04, 0.08);
  const visibility = roundTo(clamp(prev.visibility + visibilityShift, 0.25, 1.0), 2);

  // Surface transition: warm day softens snow; night freeze turns wet snow to hard ice
  let surfaceOverride = prev.surfaceOverride;
  if (!isNightRace && snowTempC > -1.3) {
    surfaceOverride = resolveSurfaceKey(['soft_spring', 'wet_slush', 'salted_spring', 'hard_packed']);
  } else if (isNightRace && snowTempC <= -4.0) {
    surfaceOverride = resolveSurfaceKey(['injected_ice', 'icy_hard', 'hard_packed']);
  }

  const snowMoisture = computeSnowMoisture(
    run1Weather.weatherType,
    airTempC,
    snowTempC,
    surfaceOverride
  );
  // Run 2 starts on already-stressed snow (higher base wear)
  const rutMultiplier = roundTo(
    clamp(prev.rutMultiplier * (discipline === 'SL' || discipline === 'GS' ? 1.18 : 1.10), 0.65, 2.8),
    2
  );

  const actual = {
    ...prev,
    airTempC,
    snowTempC,
    windSpeedMs,
    windHeadingDeg,
    visibility,
    surfaceOverride,
    rutMultiplier,
  };

  // Run 2 forecast is tighter because teams already skied Run 1 on the hill
  const unc = 0.85;
  const predictedAirTempC = roundTo(airTempC + rng.gaussian(0, 0.45), 1);
  const predictedSnowTempC = roundTo(clamp(snowTempC + rng.gaussian(0, 0.4), -24, -0.1), 1);
  const predictedMoisture = roundTo(clamp(snowMoisture + rng.gaussian(0, 0.05), 0.05, 0.95), 2);

  const shiftLabel =
    diurnalShiftC >= 1.2
      ? 'Warming into Run 2'
      : diurnalShiftC <= -1.0
        ? 'Refreezing / Glazing for Run 2'
        : 'Steady into Run 2';

  return {
    runNumber: 2,
    weatherType: run1Weather.weatherType,
    label: `${run1Weather.label} (${shiftLabel})`,
    snowMoisture,
    dominantSurface: surfaceOverride,
    deltaFromRun1: {
      airTempDeltaC: roundTo(airTempC - prev.airTempC, 1),
      snowTempDeltaC: roundTo(snowTempC - prev.snowTempC, 1),
      rutMultDelta: roundTo(rutMultiplier - prev.rutMultiplier, 2),
    },
    actual,
    forecast: {
      ...run1Weather.forecast,
      label: `${run1Weather.label} (${shiftLabel})`,
      confidence: 0.86,
      predictedAirTempC,
      airTempRangeC: [roundTo(predictedAirTempC - unc, 1), roundTo(predictedAirTempC + unc, 1)],
      predictedSnowTempC,
      snowTempRangeC: [
        roundTo(clamp(predictedSnowTempC - unc * 0.75, -26, -0.1), 1),
        roundTo(clamp(predictedSnowTempC + unc * 0.75, -24, 0), 1),
      ],
      predictedMoisture,
      predictedSurface: surfaceOverride,
      predictedWindMs: windSpeedMs,
      windHeadingDeg,
      expectedVisibility: visibility,
      summary: `${shiftLabel} • Snow ~${predictedSnowTempC.toFixed(1)}°C (${Math.round(
        predictedMoisture * 100
      )}% moisture)`,
    },
  };
}

/**
 * Convenience helper to clone `actual` with a specific bibNumber for Step 1's simulateRun().
 */
export function buildRaceConditionsForBib(weatherBundle, bibNumber = 1) {
  return {
    ...weatherBundle.actual,
    bibNumber: Math.max(1, Math.round(bibNumber)),
  };
}
